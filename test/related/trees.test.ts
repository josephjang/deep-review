import assert from 'node:assert/strict';
import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { RelatedEntry, RelatedNamed } from '../../src/checkpoint/events.ts';
import { emptyRelatedState, type RelatedState } from '../../src/checkpoint/related-state.ts';
import { RelatedRun } from '../../src/related/run.ts';
import { storePath } from '../../src/related/store.ts';
import { makeTree, relatedLockReason, removeTrees, treePath, treesDirectory } from '../../src/related/trees.ts';
import { relatedMachine, type RelatedMachine } from '../helpers/related.ts';
import { commitAll, createRepository, git, write } from '../helpers/repository.ts';

const runId = '00000000-0000-4000-8000-0000000000aa';
const identity = 'git.example.com/shop/billing-db';

/** An accepted entry of `repository` at `revision`. */
const accepted = (repository: string, revision: RelatedEntry['revision']): RelatedEntry => ({
  repository,
  revision,
  reason: 'The change ports a procedure from it.',
  source: { kind: 'pull-request', quote: 'Port close_month' },
  state: 'accepted',
  found: null,
});

/** A related part with `entries` named and nothing resolved. */
const named = (entries: readonly RelatedEntry[]): RelatedState => ({ ...emptyRelatedState([identity, 'github.com/fixture/**']), named: { workerId: '00000000-0000-4000-8000-000000000001', entries: [...entries], note: '' } satisfies RelatedNamed });

/** The related run of an invocation on `machine`, whose clone under review has no remote. */
function relatedRun(machine: RelatedMachine, clones: readonly string[] = []): { run: RelatedRun; logs: string[] } {
  const reviewed = createRepository(join(machine.directory, 'reviewed'));
  write(reviewed, 'a.txt', 'a\n');
  commitAll(reviewed, 'reviewed');
  const logs: string[] = [];
  return { run: new RelatedRun({ runId, checkpointRoot: machine.checkpointRoot, worktree: reviewed, environment: machine.environment, platform: process.platform, clones, log: (line) => logs.push(line), git: machine.git }), logs };
}

describe('the related trees of a run', () => {
  it('resolves each accepted entry, makes its tree at its place, and records a cause for the others', async (t) => {
    const machine = relatedMachine(t);
    const remote = machine.remote(identity, { 'sql/close_month.sql': 'select 1;\n' });
    git(remote, 'tag', 'v2.3.0');
    const commit = git(remote, 'rev-parse', 'HEAD');
    const { run } = relatedRun(machine);
    const related = named([
      accepted(identity, { kind: 'tag', name: 'v2.3.0' }),
      { ...accepted('github.com/fixture/gone', null), state: 'outside-list' },
      accepted('github.com/fixture/missing', { kind: 'branch', name: 'main' }),
    ]);
    const resolved = await run.resolve(related);
    assert.deepEqual(resolved.entries.map(({ place, commit: found, by, cause }) => [place, found, by, cause]), [[1, commit, 'remote', null], [3, null, null, 'unreachable']]);
    assert.deepEqual(resolved.fetches.map(({ place, from }) => [place, from]), [[1, 'remote']]);
    const tree = treePath(machine.checkpointRoot, runId, 1);
    assert.equal(readFileSync(join(tree, 'sql', 'close_month.sql'), 'utf8'), 'select 1;\n');
    assert.equal(existsSync(treePath(machine.checkpointRoot, runId, 3)), false);
    const listing = git(storePath(machine.checkpointRoot, identity), 'worktree', 'list', '--porcelain');
    assert.match(listing, new RegExp(`locked ${relatedLockReason(runId)}`), 'the tree is locked with the reason of the run');
  });

  it('prepares each tree once in an invocation: resets a changed tree, makes a removed one again, and gives a tree it cannot make again as lost', async (t) => {
    const machine = relatedMachine(t);
    const remote = machine.remote(identity, { 'sql/close_month.sql': 'select 1;\n' });
    const commit = git(remote, 'rev-parse', 'HEAD');
    const first = relatedRun(machine);
    const related = named([accepted(identity, { kind: 'commit', name: commit })]);
    const resolved = { ...related, resolved: await first.run.resolve(related) };
    assert.deepEqual(resolved.resolved.entries.map((entry) => [entry.by, entry.cause]), [['text', null]]);
    const tree = treePath(machine.checkpointRoot, runId, 1);
    assert.equal(await first.run.prepare(resolved, 'triage'), null, 'the invocation that made the trees prepares none');

    // A later invocation resets what a worker changed and removes what it added, an ignored file included.
    writeFileSync(join(tree, 'sql', 'close_month.sql'), 'changed\n');
    writeFileSync(join(tree, 'added.txt'), 'added\n');
    assert.equal(await relatedRun(machine).run.prepare(resolved, 'triage'), null);
    assert.equal(readFileSync(join(tree, 'sql', 'close_month.sql'), 'utf8'), 'select 1;\n');
    assert.equal(existsSync(join(tree, 'added.txt')), false);

    // A tree whose directory is gone is made again from the store.
    rmSync(tree, { recursive: true, force: true });
    assert.equal(await relatedRun(machine).run.prepare(resolved, 'verification'), null);
    assert.equal(readFileSync(join(tree, 'sql', 'close_month.sql'), 'utf8'), 'select 1;\n');

    // With the store and the remote gone, the tree is lost, with the phase of the next worker.
    rmSync(tree, { recursive: true, force: true });
    rmSync(storePath(machine.checkpointRoot, identity), { recursive: true, force: true });
    rmSync(remote, { recursive: true, force: true });
    const lost = await relatedRun(machine).run.prepare(resolved, 'decision');
    assert.equal(lost?.phase, 'decision');
    assert.deepEqual(lost?.entries.map((entry) => entry.place), [1]);
    assert.ok(lost!.entries[0]!.detail.length > 0);
  });

  it('lists the local sources in a later invocation only when a tree must be made again', async (t) => {
    const machine = relatedMachine(t);
    const remote = machine.remote(identity, { 'sql/close_month.sql': 'select 1;\n' });
    const commit = git(remote, 'rev-parse', 'HEAD');
    const related = named([accepted(identity, { kind: 'commit', name: commit })]);
    const resolved = { ...related, resolved: await relatedRun(machine).run.resolve(related) };
    const missing = join(machine.directory, 'no-clones');
    const tree = treePath(machine.checkpointRoot, runId, 1);

    // Each tree resets, so the invocation reads no path of related.clones and logs no note of it.
    writeFileSync(join(tree, 'sql', 'close_month.sql'), 'changed\n');
    const resumed = relatedRun(machine, [missing]);
    assert.equal(await resumed.run.prepare(resolved, 'triage'), null);
    assert.equal(readFileSync(join(tree, 'sql', 'close_month.sql'), 'utf8'), 'select 1;\n');
    assert.deepEqual(resumed.logs, [], 'no search of the clones');

    // A tree that is gone needs its commit, so the invocation lists the local sources, once.
    rmSync(tree, { recursive: true, force: true });
    const remade = relatedRun(machine, [missing]);
    assert.equal(await remade.run.prepare(resolved, 'triage'), null);
    assert.equal(readFileSync(join(tree, 'sql', 'close_month.sql'), 'utf8'), 'select 1;\n');
    assert.deepEqual(remade.logs, [`phase related: related.clones: ${missing} does not exist`]);
  });

  it('gives a changed tree that it can neither reset nor remove as lost, with the code of the removal', async (t) => {
    if (process.platform === 'win32' || process.getuid?.() === 0) return t.skip('file modes do not deny removing here');
    const machine = relatedMachine(t);
    const remote = machine.remote(identity, { 'sql/close_month.sql': 'select 1;\n' });
    const commit = git(remote, 'rev-parse', 'HEAD');
    const related = named([accepted(identity, { kind: 'commit', name: commit })]);
    const resolved = { ...related, resolved: await relatedRun(machine).run.resolve(related) };
    const tree = treePath(machine.checkpointRoot, runId, 1);
    // A directory with no write permission stands in for a file that a second process holds open on Windows: git cannot reset the file, and the removal cannot unlink it.
    writeFileSync(join(tree, 'sql', 'close_month.sql'), 'changed\n');
    chmodSync(join(tree, 'sql'), 0o555);
    let lost;
    try {
      lost = await relatedRun(machine).run.prepare(resolved, 'triage');
    } finally {
      chmodSync(join(tree, 'sql'), 0o755);
    }
    // The code of the refused removal depends on the system: EACCES on Linux, ENOTEMPTY on macOS.
    assert.equal(lost?.phase, 'triage');
    assert.deepEqual(lost.entries.map((entry) => entry.place), [1]);
    assert.match(lost.entries[0]!.detail, /^the related tree could not be removed: (EACCES|EPERM|ENOTEMPTY)$/);
  });

  it('gets a commit from a local clone of related.clones, and names no path of it in a detail', async (t) => {
    const machine = relatedMachine(t);
    const clone = createRepository(join(machine.directory, 'clones', 'billing-db'));
    write(clone, 'sql/close_month.sql', 'select 2;\n');
    const commit = commitAll(clone, 'local');
    git(clone, 'remote', 'add', 'origin', `https://${identity}.git`);
    git(clone, 'update-ref', 'refs/remotes/origin/main', commit);
    const { run } = relatedRun(machine, [join(machine.directory, 'clones')]);
    const resolved = await run.resolve(named([accepted(identity, { kind: 'commit', name: commit }), accepted('github.com/fixture/absent', { kind: 'commit', name: 'f'.repeat(40) })]));
    assert.deepEqual(resolved.fetches.map(({ place, from }) => [place, from]), [[1, 'local']]);
    assert.equal(readFileSync(join(treePath(machine.checkpointRoot, runId, 1), 'sql', 'close_month.sql'), 'utf8'), 'select 2;\n');
    for (const entry of resolved.entries) assert.ok(!(entry.detail ?? '').includes(join(machine.directory, 'clones')), entry.detail ?? '');
  });

  it('gives the cause of a tree git cannot write, and removes each tree and its entry once the report is written', async (t) => {
    const machine = relatedMachine(t);
    const remote = machine.remote(identity);
    const commit = git(remote, 'rev-parse', 'HEAD');
    const { run } = relatedRun(machine);
    const related = named([accepted(identity, { kind: 'commit', name: commit })]);
    const resolved = { ...related, resolved: await run.resolve(related) };
    const failed = await makeTree({ git: machine.git, checkpointRoot: machine.checkpointRoot, runId, hidden: [] }, { place: 2, repository: identity, commit: 'e'.repeat(40) });
    assert.equal(failed.kind, 'failed');
    await run.remove(resolved);
    assert.equal(existsSync(treesDirectory(machine.checkpointRoot, runId)), false);
    assert.doesNotMatch(git(storePath(machine.checkpointRoot, identity), 'worktree', 'list', '--porcelain'), /locked/, 'no entry of a tree is left in the store');
  });

  it('leaves a tree it cannot remove to the next removal, without failing the command that removes', async (t) => {
    if (process.platform === 'win32' || process.getuid?.() === 0) return t.skip('file modes do not deny removing here');
    const machine = relatedMachine(t);
    const remote = machine.remote(identity, { 'sql/close_month.sql': 'select 1;\n' });
    const commit = git(remote, 'rev-parse', 'HEAD');
    const { run } = relatedRun(machine);
    const related = named([accepted(identity, { kind: 'commit', name: commit })]);
    const resolved = { ...related, resolved: await run.resolve(related) };
    const tree = treePath(machine.checkpointRoot, runId, 1);
    // A directory with no write permission stands in for a file that a second process holds open on Windows.
    chmodSync(join(tree, 'sql'), 0o555);
    try {
      await run.remove(resolved);
    } finally {
      chmodSync(join(tree, 'sql'), 0o755);
    }
    assert.equal(existsSync(join(tree, 'sql', 'close_month.sql')), true, 'the tree it could not remove is left');
    await removeTrees({ git: machine.git, checkpointRoot: machine.checkpointRoot, runId }, [{ place: 1, repository: identity }]);
    assert.equal(existsSync(treesDirectory(machine.checkpointRoot, runId)), false, 'the next removal converges');
    assert.doesNotMatch(git(storePath(machine.checkpointRoot, identity), 'worktree', 'list', '--porcelain'), /locked/);
  });

  it('gives the identity under review from the pull request, else from origin, else none', async (t) => {
    const machine = relatedMachine(t);
    const { run } = relatedRun(machine);
    assert.equal(await run.reviewedIdentity({ host: 'github.com', owner: 'acme', repository: 'widgets' }), 'github.com/acme/widgets');
    assert.equal(await run.reviewedIdentity(null), null);
    const reviewed = createRepository(join(machine.directory, 'with-origin'));
    git(reviewed, 'remote', 'add', 'origin', 'git@git.example.com:shop/storefront.git');
    const withOrigin = new RelatedRun({ runId, checkpointRoot: machine.checkpointRoot, worktree: reviewed, environment: machine.environment, platform: process.platform, clones: [], log: () => {}, git: machine.git });
    assert.equal(await withOrigin.reviewedIdentity(null), 'git.example.com/shop/storefront');
  });
});
