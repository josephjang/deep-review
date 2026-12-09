import assert from 'node:assert/strict';
import { appendFileSync, chmodSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { findClones, gitBoolean, localSources, recordedRefOf, refsOfSource, sourceCommitsOf, sourceContains, sourceRecorded, type LocalSource } from '../../src/related/clones.ts';
import { maxCloneDirectories } from '../../src/related/limits.ts';
import { relatedMachine, repositoryState } from '../helpers/related.ts';
import { commitAll, createRepository, git, write } from '../helpers/repository.ts';

/** A clone with a worktree at `path` of a repository with one commit, whose origin is `address`. */
function cloneAt(path: string, address = 'https://git.example.com/shop/api.git'): string {
  createRepository(path);
  write(path, 'a.txt', `${path}\n`);
  commitAll(path, 'one');
  git(path, 'remote', 'add', 'origin', address);
  return path;
}

describe('the search for local clones', () => {
  it('finds the clones of 3 levels and a bare clone, and no clone below a clone, at a fourth level, behind a link or in a directory whose name starts with a dot', (t) => {
    const machine = relatedMachine(t);
    const root = join(machine.directory, 'src');
    const one = cloneAt(join(root, 'one'));
    const three = cloneAt(join(root, 'host', 'owner', 'three'));
    cloneAt(join(root, 'host', 'owner', 'deep', 'four'));
    cloneAt(join(one, 'inner'));
    cloneAt(join(root, '.hidden', 'dot'));
    const bare = join(root, 'bare.git');
    git(machine.directory, 'clone', '-q', '--bare', one, bare);
    let linked = true;
    try {
      symlinkSync(one, join(root, 'link'), 'dir');
    } catch {
      linked = false;
    }
    const found = findClones([root]);
    assert.deepEqual(found.clones.map((clone) => clone.path), [bare, one, three]);
    assert.deepEqual(found.notes, []);
    assert.ok(linked || process.platform === 'win32', 'the link exists, so the search had to skip it');
    assert.deepEqual(findClones([one]).clones.map((clone) => clone.path), [one], 'a path that is a clone is a source itself');
    assert.deepEqual(findClones([join(root, 'none')]).notes, [`related.clones: ${join(root, 'none')} does not exist`]);
  });

  it('takes a directory whose .git file cannot be read for no clone, and still finds the clone beside it', (t) => {
    if (process.platform === 'win32' || process.getuid?.() === 0) {
      t.skip('a mode of 000 keeps no reader out here');
      return;
    }
    const machine = relatedMachine(t);
    const root = join(machine.directory, 'src');
    const good = cloneAt(join(root, 'a-good'));
    const dotGit = join(root, 'b-worktree', '.git');
    mkdirSync(join(root, 'b-worktree'));
    writeFileSync(dotGit, `gitdir: ${join(good, '.git')}\n`);
    chmodSync(dotGit, 0o000);
    const found = findClones([root]);
    assert.deepEqual(found.clones.map((clone) => clone.path), [good]);
    assert.deepEqual(found.notes, []);
  });

  it('stops at 2000 directories and names the path it did not complete', (t) => {
    const machine = relatedMachine(t);
    const root = join(machine.directory, 'wide');
    for (let a = 0; a < 50; a += 1) for (let b = 0; b < 45; b += 1) mkdirSync(join(root, `a${String(a)}`, `b${String(b)}`), { recursive: true });
    const found = findClones([root]);
    assert.deepEqual(found.notes, [`related.clones: the search for clones stopped at ${String(maxCloneDirectories)} directories, before it completed ${root}`]);
  });
});

describe('the local sources', () => {
  it('gives a source for each remote whose local address gives an identity, none for a partial clone, and none from an address of the global configuration', async (t) => {
    const machine = relatedMachine(t, '[remote "origin"]\n\turl = https://git.example.com/shop/global.git\n');
    const root = join(machine.directory, 'src');
    const two = cloneAt(join(root, 'two'), 'https://git.example.com/me/api.git');
    git(two, 'remote', 'add', 'upstream', 'git@git.example.com:shop/api.git');
    const partial = cloneAt(join(root, 'partial'));
    git(partial, 'config', 'remote.origin.promisor', 'true');
    git(partial, 'config', 'extensions.partialClone', 'origin');
    const lonely = join(root, 'lonely');
    createRepository(lonely);
    const { sources, notes } = await localSources(machine.git, null, [root]);
    assert.deepEqual(sources.map((source) => [source.identity, source.remote, source.remotes]), [['git.example.com/me/api', 'origin', 2], ['git.example.com/shop/api', 'upstream', 2]]);
    assert.ok(notes.some((note) => note.includes(`${partial} is a partial clone`)), notes.join('\n'));
    assert.ok(notes.some((note) => note.includes(`no address of a remote of ${lonely}`)), 'the global remote.origin.url gives the clone no identity');
  });

  it('answers the 3 questions only from the refs of the remote, and from the tags of a clone with one remote and the branches of such a bare clone', async (t) => {
    const machine = relatedMachine(t);
    const upstream = machine.remote('git.example.com/shop/api');
    const pushed = git(upstream, 'rev-parse', 'HEAD');
    git(upstream, 'tag', '-a', 'v1', '-m', 'release');
    const clone = join(machine.directory, 'clones', 'api');
    git(machine.directory, 'clone', '-q', upstream, clone);
    git(clone, 'remote', 'set-url', 'origin', 'https://git.example.com/shop/api.git');
    git(clone, 'config', 'user.name', 'Test');
    git(clone, 'config', 'user.email', 'test@example.invalid');
    write(clone, 'local.txt', 'not pushed\n');
    const local = commitAll(clone, 'a local commit');
    const loose = git(clone, 'commit-tree', `${local}^{tree}`, '-m', 'no ref');
    const bare = join(machine.directory, 'clones', 'api.git');
    git(machine.directory, 'clone', '-q', '--bare', upstream, bare);
    git(bare, 'remote', 'set-url', 'origin', 'https://git.example.com/shop/api.git');
    const before = [repositoryState(clone), repositoryState(bare)];
    const { sources } = await localSources(machine.git, null, [clone, bare]);
    const [ofClone, ofBare] = sources as [LocalSource, LocalSource];
    assert.deepEqual([ofClone.bare, ofBare.bare], [false, true]);
    assert.deepEqual(refsOfSource(ofClone), ['refs/remotes/origin', 'refs/tags']);
    assert.deepEqual(refsOfSource(ofBare), ['refs/remotes/origin', 'refs/tags', 'refs/heads']);
    assert.equal(await sourceContains(machine.git, ofClone, pushed), true);
    assert.equal(await sourceContains(machine.git, ofClone, local), false, 'a local branch of a clone with a worktree is not the identity\'s');
    assert.equal(await sourceContains(machine.git, ofClone, loose), false, 'nor a commit of no ref');
    assert.equal(await sourceContains(machine.git, ofBare, pushed), true, 'the branches of a bare clone are the copy of the remote');
    assert.deepEqual(await sourceCommitsOf(machine.git, ofClone, pushed.slice(0, 8)), [pushed]);
    assert.deepEqual(await sourceCommitsOf(machine.git, ofClone, local.slice(0, 8)), []);
    assert.equal(await sourceRecorded(machine.git, ofClone, { kind: 'branch', name: 'main' }), pushed, 'the ref of the remote, never the local branch');
    assert.equal(await sourceRecorded(machine.git, ofClone, null), pushed);
    assert.equal(await sourceRecorded(machine.git, ofClone, { kind: 'tag', name: 'v1' }), pushed, 'the commit after the annotated tag');
    assert.equal(await sourceRecorded(machine.git, ofBare, { kind: 'branch', name: 'main' }), pushed);
    assert.equal(await sourceRecorded(machine.git, ofBare, null), pushed);
    assert.equal(recordedRefOf(ofClone, { kind: 'pull-request', name: '1' }), null);
    assert.deepEqual([repositoryState(clone), repositoryState(bare)], before, 'code writes in no local clone');
  });

  it('counts no tag of a clone with 2 remotes, nor a branch or HEAD of such a bare clone', async (t) => {
    const machine = relatedMachine(t);
    const upstream = machine.remote('git.example.com/shop/api');
    const head = git(upstream, 'rev-parse', 'HEAD');
    git(upstream, 'tag', 'v1');
    const bare = join(machine.directory, 'two.git');
    git(machine.directory, 'clone', '-q', '--bare', upstream, bare);
    git(bare, 'remote', 'set-url', 'origin', 'https://git.example.com/shop/api.git');
    appendFileSync(join(bare, 'config'), '[remote "fork"]\n\turl = https://git.example.com/me/api.git\n');
    const { sources } = await localSources(machine.git, null, [bare]);
    const ofApi = sources.find((source) => source.identity === 'git.example.com/shop/api')!;
    assert.equal(ofApi.remotes, 2);
    assert.deepEqual(refsOfSource(ofApi), ['refs/remotes/origin']);
    assert.equal(await sourceContains(machine.git, ofApi, head), false);
    assert.equal(await sourceRecorded(machine.git, ofApi, { kind: 'tag', name: 'v1' }), null);
    assert.equal(await sourceRecorded(machine.git, ofApi, { kind: 'branch', name: 'main' }), null);
    assert.equal(await sourceRecorded(machine.git, ofApi, null), null);
  });

  it('reads core.bare and a promisor as git reads a boolean, so a bare clone of `yes` is bare and a clone of promisor `no` is no partial clone', async (t) => {
    const machine = relatedMachine(t);
    const upstream = machine.remote('git.example.com/shop/api');
    const pushed = git(upstream, 'rev-parse', 'HEAD');
    const bare = join(machine.directory, 'clones', 'api.git');
    git(machine.directory, 'clone', '-q', '--bare', upstream, bare);
    git(bare, 'remote', 'set-url', 'origin', 'https://git.example.com/shop/api.git');
    git(bare, 'config', 'core.bare', 'yes');
    const unpromised = cloneAt(join(machine.directory, 'clones', 'unpromised'), 'https://git.example.com/shop/web.git');
    git(unpromised, 'config', 'remote.origin.promisor', 'no');
    const { sources, notes } = await localSources(machine.git, null, [bare, unpromised]);
    assert.deepEqual(notes, []);
    assert.deepEqual(sources.map((source) => [source.identity, source.bare]), [['git.example.com/shop/api', true], ['git.example.com/shop/web', false]]);
    assert.deepEqual(refsOfSource(sources[0]!), ['refs/remotes/origin', 'refs/tags', 'refs/heads']);
    assert.equal(await sourceRecorded(machine.git, sources[0]!, { kind: 'branch', name: 'main' }), pushed);
  });

  it('reads the words, the integers, the empty text and the missing value of a git boolean, and calls any other text no boolean', () => {
    for (const value of [null, 'true', 'YES', 'On', '1', '-2', '+7']) assert.equal(gitBoolean(value), true, String(value));
    for (const value of ['', 'false', 'No', 'OFF', '0', '-0']) assert.equal(gitBoolean(value), false, value);
    for (const value of ['maybe', '1.5', 'truthy', ' ']) assert.equal(gitBoolean(value), null, value);
  });

  it('gives the clone under review a source only through a remote whose address gives an identity, so a fork alone gives none for the repository under review', async (t) => {
    const machine = relatedMachine(t);
    const reviewed = cloneAt(join(machine.directory, 'reviewed'), 'https://git.example.com/me/app.git');
    const { sources, notes } = await localSources(machine.git, { path: reviewed, gitDir: join(reviewed, '.git') }, []);
    assert.deepEqual(sources.map((source) => source.identity), ['git.example.com/me/app']);
    assert.equal(sources.some((source) => source.identity === 'git.example.com/shop/app'), false);
    assert.deepEqual(notes, []);
  });
});
