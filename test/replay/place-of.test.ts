import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { Checkpoint } from '../../src/checkpoint/checkpoint.ts';
import { ReplayRefusedError } from '../../src/replay/errors.ts';
import { placeOfRecorded } from '../../src/replay/place-of.ts';
import { minorValues } from '../../src/review/vocabulary.ts';

// The script that applies values of the settings of the minor findings to a posted review (R13, TD6 of the minor findings in the posted review), on the runs of the newest golden fixture.

const script = resolve(import.meta.dirname, '../../scripts/place-of.ts');
const fixturesRoot = resolve(import.meta.dirname, '../fixtures/checkpoints');
const newest = readdirSync(fixturesRoot).filter((name) => /^schema-1-\d+$/.test(name)).sort((a, b) => Number(a.split('-')[2]) - Number(b.split('-')[2])).at(-1)!;

describe('place-of', () => {
  let directory: string;
  const ids = new Map<string, string>();
  before(() => {
    directory = mkdtempSync(join(tmpdir(), 'deep-review-place-of-'));
    cpSync(join(fixturesRoot, newest), join(directory, 'checkpoint'), { recursive: true });
    const checkpoint = Checkpoint.open(join(directory, 'checkpoint'), { engine: 'place-of-test' });
    try {
      for (const run of checkpoint.foldRuns()) if ('worktree' in run) ids.set(run.worktree, run.id);
    } finally {
      checkpoint.close();
    }
  });
  after(() => {
    rmSync(directory, { recursive: true, force: true });
  });
  const of = (worktree: string, fix: string | null = null, ask: string | null = null) => placeOfRecorded({ checkpoint: join(directory, 'checkpoint'), run: ids.get(worktree)!, fix, ask });

  it('applies each pair of values to a run that recorded none, as individual: a minor question moves with the value of the questions, a major fix and a finding left as is keep their places', () => {
    for (const fix of minorValues) {
      for (const ask of minorValues) {
        const result = of('/fixture/pull-request', fix, ask);
        assert.deepEqual([result.recorded, result.given], [{ fix: 'individual', ask: 'individual' }, { fix, ask }]);
        const question = { individual: 'body', listed: 'minor-list', counted: 'not-in-the-review' }[ask];
        assert.deepEqual(result.places, [
          { finding: 'SCAN-1', reason: 'on-the-diff', recorded: 'line', given: 'line' },
          { finding: 'SCAN-2', reason: 'left', recorded: 'body', given: 'body' },
          { finding: 'DESIGN-1', reason: 'outside-the-diff', recorded: 'body', given: question },
        ], `${fix} ${ask}`);
        assert.deepEqual(result.counts, { comments: 1, list: ask === 'listed' ? 1 : 0, notInTheReview: ask === 'counted' ? 1 : 0 }, `${fix} ${ask}`);
      }
    }
  });

  it('applies individual to a run that recorded counted and listed, so each moved finding gets the place its reason gives, and the recorded values with no flag', () => {
    const individual = of('/fixture/minor-findings', 'individual', 'individual');
    assert.deepEqual(individual.recorded, { fix: 'counted', ask: 'listed' });
    assert.deepEqual(individual.places.map((place) => [place.finding, place.recorded, place.given]), [['SCAN-4', 'line', 'line'], ['SCAN-1', 'not-in-the-review', 'line'], ['SCAN-2', 'minor-list', 'line'], ['SCAN-3', 'minor-list', 'line']]);
    assert.deepEqual(individual.counts, { comments: 4, list: 0, notInTheReview: 0 });
    const recorded = of('/fixture/minor-findings');
    assert.deepEqual(recorded.given, recorded.recorded);
    assert.deepEqual(recorded.places.map((place) => place.given), recorded.places.map((place) => place.recorded));
    assert.deepEqual(recorded.counts, { comments: 1, list: 2, notInTheReview: 1 });
    // counted leaves out only the fix that is CONFIRMED; the fix on a PLAUSIBLE verdict stays in the list.
    assert.deepEqual(of('/fixture/minor-findings', 'counted', 'counted').places.map((place) => place.given), ['line', 'not-in-the-review', 'minor-list', 'not-in-the-review']);
    const result = spawnSync(process.execPath, [script, '--checkpoint', join(directory, 'checkpoint'), '--run', ids.get('/fixture/minor-findings')!, '--fix', 'individual'], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    const printed = JSON.parse(result.stdout) as { given: unknown; counts: unknown };
    assert.deepEqual([printed.given, printed.counts], [{ fix: 'individual', ask: 'listed' }, { comments: 3, list: 1, notInTheReview: 0 }]);
  });

  it('refuses a run with no posted review', () => {
    assert.throws(() => of('/fixture/decided'), (error: unknown) => error instanceof ReplayRefusedError && /has no posted review/.test(error.message));
  });

  it('refuses a value that is not a value of the settings', () => {
    assert.throws(() => of('/fixture/minor-findings', 'all'), (error: unknown) => error instanceof ReplayRefusedError && /--fix takes individual, listed or counted; not "all"/.test(error.message));
    assert.throws(() => of('/fixture/minor-findings', null, 'Counted'), (error: unknown) => error instanceof ReplayRefusedError && /--ask takes/.test(error.message));
  });
});
