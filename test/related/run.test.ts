import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { RelatedEntry, RelatedNamed } from '../../src/checkpoint/events.ts';
import { emptyRelatedState, type RelatedState } from '../../src/checkpoint/related-state.ts';
import { RelatedRun } from '../../src/related/run.ts';
import { storeLockPath, storePath } from '../../src/related/store.ts';
import { treePath, treesDirectory } from '../../src/related/trees.ts';
import { relatedMachine, type RelatedMachine } from '../helpers/related.ts';
import { commitAll, createRepository, git, write } from '../helpers/repository.ts';

const runId = '00000000-0000-4000-8000-0000000000ab';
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
function relatedRun(machine: RelatedMachine): RelatedRun {
  const reviewed = createRepository(join(machine.directory, 'reviewed'));
  write(reviewed, 'a.txt', 'a\n');
  commitAll(reviewed, 'reviewed');
  return new RelatedRun({ runId, checkpointRoot: machine.checkpointRoot, worktree: reviewed, environment: machine.environment, platform: process.platform, clones: [], log: () => {}, git: machine.git });
}

describe('the removal of the related trees of a run', () => {
  it('removes each tree that a resolve made before related.resolved was recorded, as abandon does after a stop in that window (R18)', async (t) => {
    const machine = relatedMachine(t);
    const remote = machine.remote(identity, { 'sql/close_month.sql': 'select 1;\n' });
    const commit = git(remote, 'rev-parse', 'HEAD');
    const related = named([{ ...accepted('github.com/fixture/gone', null), state: 'outside-list' }, accepted(identity, { kind: 'commit', name: commit })]);
    await relatedRun(machine).resolve(related);
    assert.equal(readFileSync(join(treePath(machine.checkpointRoot, runId, 2), 'sql', 'close_month.sql'), 'utf8'), 'select 1;\n');
    assert.match(git(storePath(machine.checkpointRoot, identity), 'worktree', 'list', '--porcelain'), /locked/);

    // The process stopped before `related.resolved@1`, so the state has the answer of the namer and no resolution.
    assert.equal(related.resolved, null);
    await relatedRun(machine).remove(related);
    assert.equal(existsSync(treesDirectory(machine.checkpointRoot, runId)), false);
    assert.doesNotMatch(git(storePath(machine.checkpointRoot, identity), 'worktree', 'list', '--porcelain'), /locked/, 'no entry of a tree is left in the store');
  });

  it('removes the directory of the trees of a run with no answer of the namer, and with no accepted entry', async (t) => {
    const machine = relatedMachine(t);
    const remote = machine.remote(identity);
    const commit = git(remote, 'rev-parse', 'HEAD');
    await relatedRun(machine).resolve(named([accepted(identity, { kind: 'commit', name: commit })]));
    assert.ok(existsSync(treesDirectory(machine.checkpointRoot, runId)));
    await relatedRun(machine).remove(emptyRelatedState([identity]));
    assert.equal(existsSync(treesDirectory(machine.checkpointRoot, runId)), false);
    await relatedRun(machine).remove(named([{ ...accepted(identity, null), state: 'outside-list' }]));
    assert.equal(existsSync(treesDirectory(machine.checkpointRoot, runId)), false, 'a second removal converges');
  });

  it('takes no lock for an accepted entry that has neither a tree nor a store', async (t) => {
    const machine = relatedMachine(t);
    const never = 'github.com/fixture/never-fetched';
    await relatedRun(machine).remove(named([accepted(never, null)]));
    assert.equal(existsSync(storeLockPath(machine.checkpointRoot, never)), false);
  });
});
