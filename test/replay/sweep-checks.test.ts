import assert from 'node:assert/strict';
import { cpSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { evidenceDirectoryName } from '../../src/checkpoint/checkpoint.ts';
import { checkFileNames } from '../../src/replay/sweep-checks.ts';
import { comparisonFileName, replaySweep, sweepFactsFileName, type SweepReplayFacts } from '../../src/replay/sweep.ts';
import type { Script } from '../helpers/fake-runtime.ts';
import { found, reviewScript } from '../helpers/fix-pass-fixture.ts';
import { baseEnvironment, fakeClaude } from '../helpers/launcher.ts';
import { writeRecordedCheckpoint } from '../helpers/recorded-checkpoint.ts';
import { ReviewSandbox, reportText } from '../helpers/review-sandbox.ts';

const swept = (file: string, line: number, summary: string): Record<string, unknown> => ({ ...found(file, line, summary), angle: 'DESIGN' });

const judged = (verdict: 'CONFIRMED' | 'REFUTED') => ({ verdicts: [{ index: 0, verdict, evidence: `read for ${verdict}` }] });

/** A sweep with three candidates, of which the deduplication folds the second into the first, so two groups are verified. */
const candidates = { candidates: [swept('src/a.ts', 5, 'other() passes null'), swept('src/a.ts', 6, 'parse(null) is called'), swept('src/b.ts', 1, 'b is unused')] };
const folded = { groups: [{ members: [0, 1], keep: 0, reason: 'both name the call with null' }] };
const checkedScript: Script = {
  sweep: { output: candidates },
  'deduplication:sweep-deduplication': { output: folded },
  'verifier:sweep-verification:g1': { output: judged('CONFIRMED') },
  'verifier:sweep-verification:g2': { output: judged('REFUTED') },
};

/** The edit of a worker that changes a reviewed file. */
const changesTree = { writes: { 'src/a.ts': 'export const changed = 1;\n' } };

describe('checkSweep', { timeout: 600_000 }, () => {
  let box: ReviewSandbox;
  let runId: string;
  let recordedRoot: string;
  let directories = 0;

  before(async () => {
    box = new ReviewSandbox();
    box.script(reviewScript);
    reportText(await box.review('claude'));
    runId = box.run().id;
    recordedRoot = join(box.directory, 'recorded');
    writeRecordedCheckpoint(recordedRoot, box.checkpoint.ledger.events(runId), box.checkpoint.root);
  });

  after(() => {
    box.close();
  });

  /** Replay the sweep with its checks in a copy of the reviewed tree, which the workers may change. */
  const verify = async (scriptOf: (tree: string) => Script, checkpoint = recordedRoot) => {
    const directory = join(box.directory, `replay-${String((directories += 1))}`);
    const [tree, output] = [join(directory, 'tree'), join(directory, 'out')];
    cpSync(box.repo, tree, { recursive: true });
    box.script(scriptOf(tree));
    const lines: string[] = [];
    const { facts, complete } = await replaySweep({
      checkpoint,
      run: runId,
      tree,
      output,
      runtime: 'claude',
      executable: process.execPath,
      executableArgs: [fakeClaude],
      rolesRoot: box.rolesRoot,
      engine: '0.0.0-test',
      verify: true,
      log: (line) => lines.push(line),
      environment: { ...baseEnvironment, FAKE_SCRIPT: box.scriptFile },
      scratchRoot: box.scratchRoot,
    });
    assert.deepEqual(facts, JSON.parse(readFileSync(join(output, sweepFactsFileName), 'utf8')) as SweepReplayFacts);
    const attempts = facts.checks!.attempts.map(({ unit, attempt, outcome, reason }) => ({ unit, attempt, outcome, reason })).sort((one, other) => one.unit.localeCompare(other.unit) || one.attempt - other.attempt);
    return { facts, complete, lines, attempts, output, comparison: readFileSync(join(output, comparisonFileName), 'utf8') };
  };

  /** Assert that the checks stopped on the changed file, and that both result files name it with the frozen bytes of the recorded run. */
  const assertStopped = ({ facts, complete, comparison }: Awaited<ReturnType<typeof verify>>): void => {
    assert.ok(!complete);
    const { stopped } = facts.checks!;
    const expected = /^the worktree differs from what the run expects: src\/a\.ts \(modified; expected at (.+)\)$/.exec(stopped!)?.[1];
    assert.ok(expected?.startsWith(join(recordedRoot, evidenceDirectoryName)) === true && existsSync(expected), stopped!);
    assert.match(comparison, /^The checks stopped before their end, .*src\/a\.ts/m);
  };

  const setAside = 'the answer was set aside, since the tree is no longer the one that the run reviewed: src/a.ts (modified)';

  it('launches no checker when the worker of the sweep changed a reviewed file, and keeps the candidates of its answer', async () => {
    const replayed = await verify(() => ({ ...checkedScript, sweep: { output: candidates, edits: [changesTree] } }));

    assertStopped(replayed);
    const { facts, attempts, output } = replayed;
    assert.deepEqual([attempts, facts.checks!.spend], [[], null]);
    assert.deepEqual(readdirSync(output).filter((name) => name.startsWith('sweep-')), [], 'no prompt and no answer of a checker');
    assert.deepEqual([facts.attempts.map(({ outcome }) => outcome), facts.replayed!.candidates, facts.replayed!.notJudged], [['accepted'], 3, 3]);
  });

  it('sets the answer of a deduplication that changed a reviewed file aside, counts what it spent, and launches no verifier', async () => {
    const replayed = await verify(() => ({ ...checkedScript, 'deduplication:sweep-deduplication': { output: folded, edits: [changesTree], costUsd: 0.125 } }));

    assertStopped(replayed);
    const { facts, attempts, lines } = replayed;
    assert.deepEqual(attempts, [{ unit: 'sweep-deduplication:sweep-deduplication', attempt: 1, outcome: 'refused', reason: setAside }]);
    assert.deepEqual([facts.checks!.spend!.workers, facts.replayed!.folded, facts.replayed!.notJudged], [1, 0, 3]);
    assert.ok(lines.some((line) => line.startsWith(`sweep-deduplication:sweep-deduplication, attempt 1 of 2: refused: ${setAside} (`)), lines.join('\n'));
  });

  it('sets the answer of each verifier in flight aside once one of them changed a reviewed file, and keeps the deduplication', async () => {
    const replayed = await verify((tree) => ({
      ...checkedScript,
      'verifier:sweep-verification:g1': { output: judged('CONFIRMED'), edits: [{ writes: { ...changesTree.writes, 'left.txt': 'left' } }] },
      'verifier:sweep-verification:g2': { output: judged('REFUTED'), edits: [{ waitFor: join(tree, 'left.txt') }] },
    }));

    assertStopped(replayed);
    const { facts, attempts } = replayed;
    assert.deepEqual(attempts.map(({ unit, outcome, reason }) => [unit, outcome, reason]), [
      ['sweep-deduplication:sweep-deduplication', 'accepted', null],
      ['sweep-verification:g1', 'refused', setAside],
      ['sweep-verification:g2', 'refused', setAside],
    ]);
    assert.deepEqual([facts.replayed!.folded, facts.replayed!.verdicts, facts.replayed!.notJudged], [1, { CONFIRMED: 0, PLAUSIBLE: 0, REFUTED: 0 }, 2]);
  });

  it('gives the fault of a refused answer without the prefix of a structural check, in the facts and in the log, and still names it to the next verifier', async () => {
    const { attempts, lines, output } = await verify(() => ({ ...checkedScript, 'verifier:sweep-verification:g1': [{ output: { verdicts: [] } }, { output: judged('CONFIRMED') }] }));

    const fault = 'No verdict for index 0 of the 1 candidates in the group';
    assert.deepEqual(attempts.filter(({ unit }) => unit === 'sweep-verification:g1').map(({ outcome, reason }) => [outcome, reason]), [['refused', fault], ['accepted', null]]);
    assert.ok(lines.some((line) => line.startsWith(`sweep-verification:g1, attempt 1 of 2: refused: ${fault} (`)), lines.join('\n'));
    assert.ok(readFileSync(join(output, checkFileNames({ phase: 'sweep-verification', key: 'g1' }, 2).prompt), 'utf8').includes(fault));
  });

  it('runs every checker for a run whose own budget is smaller than what the replay spends', async () => {
    const checkpoint = join(box.directory, 'small-budget');
    const rows = box.checkpoint.ledger.events(runId).map((row) => (row.kind === 'review.configured' ? { ...row, payload: JSON.stringify({ ...JSON.parse(row.payload) as object, runBudgetUsd: 0.01 }) } : row));
    writeRecordedCheckpoint(checkpoint, rows, box.checkpoint.root);
    const { facts, complete, attempts } = await verify(() => ({ ...checkedScript, sweep: { output: candidates, costUsd: 0.5 }, 'deduplication:sweep-deduplication': { output: folded, costUsd: 0.5 } }), checkpoint);

    assert.ok(complete);
    assert.deepEqual([facts.checks!.stopped, attempts.map(({ unit, outcome }) => [unit, outcome])], [null, [['sweep-deduplication:sweep-deduplication', 'accepted'], ['sweep-verification:g1', 'accepted'], ['sweep-verification:g2', 'accepted']]]);
  });
});
