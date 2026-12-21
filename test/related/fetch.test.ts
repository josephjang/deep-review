import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { localSources } from '../../src/related/clones.ts';
import { findCommit, getCommit, remoteAddressOf, resolveEntries, reviewedRemotes } from '../../src/related/fetch.ts';
import { parseAddress } from '../../src/related/identity.ts';
import { storeHas, storePath, withStoreLock } from '../../src/related/store.ts';
import { relatedMachine, repositoryState } from '../helpers/related.ts';
import { commitAll, createRepository, git, write } from '../helpers/repository.ts';

const address = (text: string) => parseAddress(text)!;

describe('the address of a related repository', () => {
  it('takes the form of a remote of the clone under review that gives the identity, else of origin on the same host, else https, and never a user or a token of HTTPS', () => {
    const fork = address('https://bot:glpat-secret@git.example.com/me/app.git');
    const upstream = address('https://bot:glpat-secret@git.example.com/shop/app.git');
    const reviewed = { remotes: [fork, upstream], origin: fork };
    assert.equal(remoteAddressOf('git.example.com/shop/app', reviewed), 'https://git.example.com/shop/app', 'the second remote gives the identity, without its user and token');
    assert.equal(remoteAddressOf('git.example.com/shop/api', reviewed), 'https://git.example.com/shop/api', 'the host of origin, in its form');
    const ssh = address('ssh://git@git.example.com:2222/shop/app.git');
    assert.equal(remoteAddressOf('git.example.com/shop/api', { remotes: [ssh], origin: ssh }), 'ssh://git@git.example.com:2222/shop/api', 'SSH keeps its user and its port');
    const scp = address('git@github.com:fixture/app.git');
    assert.equal(remoteAddressOf('github.com/fixture/lib', { remotes: [scp], origin: scp }), 'git@github.com:fixture/lib');
    assert.equal(remoteAddressOf('gitlab.com/other/lib', { remotes: [scp], origin: scp }), 'https://gitlab.com/other/lib', 'another host: https and the identity');
    assert.equal(remoteAddressOf('gitlab.com/other/lib', { remotes: [], origin: null }), 'https://gitlab.com/other/lib');
  });
});

describe('the commit of an entry and its fetch', () => {
  it('finds the commit of the default branch, a branch, an annotated tag, a pull request and a full name, and fetches it into the store', async (t) => {
    const machine = relatedMachine(t);
    const remote = machine.remote('git.example.com/shop/billing-db');
    const first = git(remote, 'rev-parse', 'HEAD');
    git(remote, 'tag', '-a', 'v2.3.0', '-m', 'release');
    git(remote, 'checkout', '-q', '-b', 'stable');
    write(remote, 'sql/close.sql', 'select 1;\n');
    const stable = commitAll(remote, 'on stable');
    git(remote, 'update-ref', 'refs/pull/17/head', stable);
    git(remote, 'checkout', '-q', 'main');
    const context = machine.context();
    const identity = 'git.example.com/shop/billing-db';
    assert.deepEqual(await findCommit(context, identity, null), { kind: 'commit', commit: first, by: 'remote' });
    assert.deepEqual(await findCommit(context, identity, { kind: 'branch', name: 'stable' }), { kind: 'commit', commit: stable, by: 'remote' });
    assert.deepEqual(await findCommit(context, identity, { kind: 'tag', name: 'v2.3.0' }), { kind: 'commit', commit: first, by: 'remote' }, 'the commit of the annotated tag, never the tag object');
    assert.deepEqual(await findCommit(context, identity, { kind: 'pull-request', name: '17' }), { kind: 'commit', commit: stable, by: 'remote' });
    assert.deepEqual(await findCommit(context, identity, { kind: 'commit', name: stable.toUpperCase() }), { kind: 'commit', commit: stable, by: 'text' }, 'a full name in upper case is its lower case, with no call');
    assert.deepEqual(await findCommit(context, identity, { kind: 'branch', name: 'gone' }), { kind: 'cause', cause: 'unresolved', detail: 'the remote has no branch gone' });
    const got = await getCommit(context, identity, stable);
    assert.equal(got.kind, 'fetched');
    assert.equal(got.kind === 'fetched' ? got.from : null, 'remote');
    assert.equal(await storeHas(machine.git, storePath(machine.checkpointRoot, identity), stable), true);
    assert.equal(git(storePath(machine.checkpointRoot, identity), 'rev-parse', `refs/related/${stable}`), stable, 'the store keeps the commit with a ref');
    assert.deepEqual(await getCommit(context, identity, stable), { kind: 'stored' }, 'a commit the store holds needs no fetch');
  });

  it('finds a short name at the head of a branch and of a tag as one commit, and none for 2 matches', async (t) => {
    const machine = relatedMachine(t);
    const remote = machine.remote('github.com/fixture/schema');
    const head = git(remote, 'rev-parse', 'HEAD');
    git(remote, 'tag', '-a', 'v1', '-m', 'release');
    const context = machine.context();
    assert.deepEqual(await findCommit(context, 'github.com/fixture/schema', { kind: 'commit', name: head.slice(0, 9).toUpperCase() }), { kind: 'commit', commit: head, by: 'remote' });
    // Among 17 commits two must share a leading hex digit. Pass that
    // digit directly to the lookup, below the revision grammar.
    const byPrefix = new Map([[head.slice(0, 1), head]]);
    for (let n = 1; n <= 16; n += 1) {
      const commit = git(remote, 'commit-tree', 'HEAD^{tree}', '-p', head, '-m', `candidate ${String(n)}`);
      const prefix = commit.slice(0, 1);
      const first = byPrefix.get(prefix);
      if (first === undefined) {
        byPrefix.set(prefix, commit);
        continue;
      }
      git(remote, 'branch', 'first', first);
      git(remote, 'branch', 'second', commit);
      const found = await findCommit(context, 'github.com/fixture/schema', { kind: 'commit', name: prefix });
      assert.deepEqual(found, { kind: 'cause', cause: 'unresolved', detail: `2 commits of the remote match commit ${prefix}` });
      return;
    }
    assert.fail('at least two of 17 commit names must start with the same hex digit');
  });

  it('gives not-found for a full name the remote does not give, and unreachable for a remote that does not exist', async (t) => {
    const machine = relatedMachine(t);
    machine.remote('git.example.com/shop/api');
    const context = machine.context();
    const missing = '1'.repeat(40);
    assert.deepEqual(await getCommit(context, 'git.example.com/shop/api', missing), { kind: 'cause', cause: 'not-found', detail: 'the remote does not give the commit 111111111111' });
    const gone = await getCommit(context, 'git.example.com/shop/nothing', missing);
    assert.equal(gone.kind === 'cause' ? gone.cause : null, 'unreachable');
    const listed = await findCommit(context, 'git.example.com/shop/nothing', null);
    assert.equal(listed.kind === 'cause' ? listed.cause : null, 'unreachable');
  });

  it('preserves a transfer timeout when the remote HEAD serves the requested commit', async (t) => {
    const machine = relatedMachine(t);
    const identity = 'git.example.com/shop/api';
    const remote = machine.remote(identity);
    const head = git(remote, 'rev-parse', 'HEAD');
    const context = machine.context();
    const run = machine.git.run.bind(machine.git);
    t.mock.method(machine.git, 'run', (path: string, args: readonly string[], onLine?: (line: string) => void) => {
      if (args[0] === 'fetch') return Promise.resolve({ ok: false, status: null, stdout: '', stderr: '', timedOut: true, stdoutOverflow: false, spawnError: null });
      return run(path, args, onLine);
    });
    assert.deepEqual(await findCommit(context, identity, null), { kind: 'commit', commit: head, by: 'remote' });
    const detail = 'git fetch ran past 60 seconds';
    assert.deepEqual(await getCommit(context, identity, head), { kind: 'cause', cause: 'timeout', detail });
    const resolved = await resolveEntries(context, [{ place: 1, repository: identity, revision: { kind: 'commit', name: head } }]);
    assert.deepEqual(resolved, { entries: [{ place: 1, commit: null, by: null, cause: 'timeout', detail }], fetches: [] });
  });

  it('reads the commits of the repository under review from its second remote when origin is a fork, and writes nothing in the clone under review', async (t) => {
    const machine = relatedMachine(t);
    const upstream = machine.remote('git.example.com/shop/app', { 'a.txt': 'upstream\n' });
    const upstreamHead = git(upstream, 'rev-parse', 'HEAD');
    const fork = machine.remote('git.example.com/me/app', { 'a.txt': 'fork\n' });
    const reviewed = createRepository(join(machine.directory, 'reviewed'));
    write(reviewed, 'a.txt', 'work\n');
    commitAll(reviewed, 'work');
    git(reviewed, 'remote', 'add', 'origin', 'https://git.example.com/me/app.git');
    git(reviewed, 'remote', 'add', 'upstream', 'https://bot:token@git.example.com/shop/app.git');
    // Each of these would change the call if the local configuration of the clone under review reached it.
    git(reviewed, 'config', 'http.extraheader', 'AUTHORIZATION: basic c2VjcmV0');
    git(reviewed, 'config', `url.file://${join(machine.directory, 'nowhere').replaceAll('\\', '/')}/.insteadOf`, 'https://git.example.com/');
    const before = repositoryState(reviewed);
    const remotes = await reviewedRemotes(machine.git, join(reviewed, '.git'));
    assert.deepEqual(remotes.origin?.identity, 'git.example.com/me/app');
    const context = machine.context(remotes);
    assert.deepEqual(await findCommit(context, 'git.example.com/shop/app', null), { kind: 'commit', commit: upstreamHead, by: 'remote' });
    assert.equal((await getCommit(context, 'git.example.com/shop/app', upstreamHead)).kind, 'fetched');
    assert.notEqual(git(fork, 'rev-parse', 'HEAD'), upstreamHead);
    assert.equal(repositoryState(reviewed), before, 'no new ref, object or worktree in the clone under review');
  });

  it('fails a call on a store directory that is no repository, and the clone under review does not change', async (t) => {
    const machine = relatedMachine(t);
    const remote = machine.remote('git.example.com/shop/api');
    const head = git(remote, 'rev-parse', 'HEAD');
    const reviewed = createRepository(join(machine.directory, 'reviewed'));
    write(reviewed, 'a.txt', 'a\n');
    commitAll(reviewed, 'a');
    const before = repositoryState(reviewed);
    mkdirSync(storePath(machine.checkpointRoot, 'git.example.com/shop/api'), { recursive: true });
    const got = await getCommit(machine.context(), 'git.example.com/shop/api', head);
    assert.equal(got.kind, 'cause');
    assert.equal(got.kind === 'cause' ? got.cause : null, 'unreachable');
    assert.equal(repositoryState(reviewed), before);
  });

  it('gets a commit from a local clone with no call to the network, writes nothing there, and names the setting in place of its path', async (t) => {
    const machine = relatedMachine(t);
    // A short name asks each local source first, and the store gets the commit from the clone.
    const upstream = machine.remote('git.example.com/shop/api');
    const clones = join(machine.directory, 'clones');
    git(machine.directory, 'clone', '-q', upstream, join(clones, 'api'));
    const local = join(clones, 'api');
    git(local, 'remote', 'set-url', 'origin', 'git@git.example.com:shop/api.git');
    const head = git(local, 'rev-parse', 'HEAD');
    const { sources } = await localSources(machine.git, null, [clones]);
    assert.deepEqual(sources.map((source) => [source.identity, source.remote]), [['git.example.com/shop/api', 'origin']]);
    const before = repositoryState(local);
    const context = machine.context(undefined, sources);
    const resolved = await resolveEntries(context, [{ place: 1, repository: 'git.example.com/shop/api', revision: { kind: 'commit', name: head.slice(0, 10) } }]);
    assert.deepEqual(resolved.entries, [{ place: 1, commit: head, by: 'local', cause: null, detail: null }]);
    assert.deepEqual(resolved.fetches.map((fetch) => [fetch.place, fetch.from]), [[1, 'local']]);
    assert.equal(repositoryState(local), before, 'no new ref, object or worktree in the local clone');
    // A call in the clone that fails names the setting, never the path.
    const failing = await resolveEntries(context, [{ place: 2, repository: 'git.example.com/shop/api', revision: { kind: 'branch', name: 'nowhere' } }]);
    assert.ok(!JSON.stringify(failing).includes(clones), JSON.stringify(failing));
  });

  it('does not read a commit that only a local clone has when a listed owner permitted the entry, and still reads it for an exact identity (R7 of the related repositories of a listed owner)', async (t) => {
    const machine = relatedMachine(t);
    const identity = 'git.example.com/shop/api';
    const upstream = machine.remote(identity);
    const clones = join(machine.directory, 'clones');
    const local = join(clones, 'api');
    git(machine.directory, 'clone', '-q', upstream, local);
    git(local, 'remote', 'set-url', 'origin', 'https://git.example.com/shop/api.git');
    // The clone has a commit that the repository on the host does not have, as the clone of a deleted private repository of the same name does.
    git(local, 'config', 'user.name', 'Test');
    git(local, 'config', 'user.email', 'test@example.invalid');
    write(local, 'secret.txt', 'private\n');
    const secret = commitAll(local, 'the private history');
    git(local, 'update-ref', 'refs/remotes/origin/main', secret);
    const published = git(upstream, 'rev-parse', 'HEAD');
    const { sources } = await localSources(machine.git, null, [clones]);
    const context = machine.context(undefined, sources);
    const asked: string[] = [];
    const unconfirmed = (repository: string, commit: string): string | null => {
      asked.push(`${repository} ${commit}`);
      return commit === published ? null : 'GitHub answered with status 404';
    };
    const at = (place: number, commit: string) => ({ place, repository: identity, revision: { kind: 'commit' as const, name: commit } });
    const refused = await resolveEntries(context, [at(1, secret)], { places: new Set([1]), unconfirmed });
    assert.deepEqual(refused, { entries: [{ place: 1, commit: null, by: null, cause: 'commit-not-confirmed', detail: 'GitHub answered with status 404' }], fetches: [] });
    assert.equal(await storeHas(machine.git, storePath(machine.checkpointRoot, identity), secret), false, 'the store gets no commit that GitHub did not confirm');
    // An exact identity permits the repository with no answer of GitHub, and the clone still saves the fetch of a commit that GitHub has.
    const read = await resolveEntries(context, [at(1, secret), at(2, published)], { places: new Set([2]), unconfirmed });
    assert.deepEqual(read.entries.map(({ place, commit, cause }) => [place, commit, cause]), [[1, secret, null], [2, published, null]]);
    assert.deepEqual(read.fetches.map(({ place, from }) => [place, from]), [[1, 'local'], [2, 'local']]);
    assert.deepEqual(asked, [`${identity} ${secret}`, `${identity} ${published}`], 'code asks GitHub only for the entries of a listed owner');
    // The store has the commit now, and an entry of a listed owner still does not get it.
    const stored = await resolveEntries(context, [at(1, secret)], { places: new Set([1]), unconfirmed });
    assert.equal(stored.entries[0]!.cause, 'commit-not-confirmed');
  });

  it('takes the commit of a branch from the ref of the remote that a local clone recorded when the remote fails, never from a local branch', async (t) => {
    const machine = relatedMachine(t);
    const upstream = machine.remote('git.example.com/shop/api');
    const local = join(machine.directory, 'clones', 'api');
    git(machine.directory, 'clone', '-q', upstream, local);
    const recorded = git(local, 'rev-parse', 'refs/remotes/origin/main');
    git(local, 'config', 'user.name', 'Test');
    git(local, 'config', 'user.email', 'test@example.invalid');
    write(local, 'local.txt', 'not pushed\n');
    commitAll(local, 'a local commit nobody pushed');
    git(local, 'remote', 'set-url', 'origin', 'https://git.example.com/shop/gone.git');
    const { sources } = await localSources(machine.git, null, [local]);
    const found = await findCommit(machine.context(undefined, sources), 'git.example.com/shop/gone', { kind: 'branch', name: 'main' });
    assert.deepEqual(found, { kind: 'commit', commit: recorded, by: 'local' });
  });

  it('waits for the lock of a store that a second holder has, and gives timeout when the wait ends', async (t) => {
    const machine = relatedMachine(t);
    let inner: unknown = null;
    await withStoreLock(machine.checkpointRoot, 'git.example.com/shop/api', async () => {
      inner = await withStoreLock(machine.checkpointRoot, 'git.example.com/shop/api', async () => 'second', 200).catch((error: unknown) => error);
    });
    assert.ok(inner instanceof Error && /a second process used the store/.test(inner.message), String(inner));
  });
});
