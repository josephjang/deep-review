import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, describe, it, type TestContext } from 'node:test';
import { Checkpoint, type NewEvent } from '../../src/checkpoint/checkpoint.ts';
import { ReplayRefusedError } from '../../src/replay/errors.ts';
import { placeOfRecorded } from '../../src/replay/place-of.ts';
import { minorValues } from '../../src/review/vocabulary.ts';
import { deciderAnswer } from '../helpers/fake-runtime.ts';
import { minorRun, minorScript, publishGh, publishSteps, publishWith } from '../helpers/publish-sandbox.ts';

// The script that applies values of the settings of the minor findings to a posted review (R13, TD6 of the minor findings in the posted review), on the runs of the newest golden fixture and on posted reviews in the form `requests`.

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

  /** The places of a posted review in the form `requests`, whose minor findings were individual: SCAN-1, a fix; SCAN-2, a question whose option 0 keeps the code; and SWEEP-1, left as is. A person recorded `record` before the post. */
  const requestsReview = async (t: TestContext, record: NewEvent) => {
    const script = { ...minorScript, decider: { output: deciderAnswer([{}, { decision: 'ask', edits: false }, { decision: 'leave' }]) } };
    const { box, runId } = await minorRun(t, { 'publish.form': 'requests', 'publish.minor.fix': 'individual', 'publish.minor.ask': 'individual', 'findings.existing.minor': 'leave' }, script);
    box.checkpoint.append(runId, box.checkpoint.fold(runId).lastSequence, [record]);
    const { outcome } = publishWith(box, publishGh(t, publishSteps(box)).gh);
    assert.equal(outcome.kind, 'posted');
    return {
      posted: outcome.kind === 'posted' ? outcome.comments : null,
      with: (fix: string | null, ask: string | null) => {
        const { places, counts } = placeOfRecorded({ checkpoint: box.checkpoint.root, run: runId, fix, ask });
        return { places: places.map((place) => [place.finding, place.reason, place.recorded, place.given]), counts };
      },
    };
  };

  it('keeps a minor question that a person answered with an option that keeps the code out of a review in the form requests, with each value', async (t) => {
    const review = await requestsReview(t, { kind: 'answer.recorded', version: 1, payload: { id: 'SCAN-2', answer: { kind: 'option', option: 0 }, note: null } });
    const places = (fix: string) => [['SCAN-1', 'on-the-diff', 'line', fix], ['SCAN-2', 'on-the-diff', 'not-in-the-review', 'not-in-the-review'], ['SWEEP-1', 'left', 'not-in-the-review', 'not-in-the-review']];
    assert.equal(review.posted, 1);
    assert.deepEqual(review.with(null, null), { places: places('line'), counts: { comments: 1, list: 0, notInTheReview: 2 } });
    for (const ask of minorValues) assert.deepEqual(review.with(null, ask), review.with(null, null), ask);
    assert.deepEqual(review.with('listed', 'listed'), { places: places('minor-list'), counts: { comments: 0, list: 1, notInTheReview: 2 } });
  });

  it('keeps a minor fix that a setting leaves after a person recorded the origin existing out of a review in the form requests, with each value', async (t) => {
    const review = await requestsReview(t, { kind: 'origin.judged', version: 1, payload: { id: 'SCAN-1', value: 'existing', note: null } });
    const places = (question: string) => [['SCAN-1', 'on-the-diff', 'not-in-the-review', 'not-in-the-review'], ['SCAN-2', 'on-the-diff', 'line', question], ['SWEEP-1', 'left', 'not-in-the-review', 'not-in-the-review']];
    assert.equal(review.posted, 1);
    assert.deepEqual(review.with(null, null), { places: places('line'), counts: { comments: 1, list: 0, notInTheReview: 2 } });
    for (const fix of minorValues) assert.deepEqual(review.with(fix, null), review.with(null, null), fix);
    assert.deepEqual(review.with('listed', 'listed'), { places: places('minor-list'), counts: { comments: 0, list: 1, notInTheReview: 2 } });
  });

  it('refuses a run with no posted review', () => {
    assert.throws(() => of('/fixture/decided'), (error: unknown) => error instanceof ReplayRefusedError && /has no posted review/.test(error.message));
  });

  it('refuses a value that is not a value of the settings', () => {
    assert.throws(() => of('/fixture/minor-findings', 'all'), (error: unknown) => error instanceof ReplayRefusedError && /--fix takes individual, listed or counted; not "all"/.test(error.message));
    assert.throws(() => of('/fixture/minor-findings', null, 'Counted'), (error: unknown) => error instanceof ReplayRefusedError && /--ask takes/.test(error.message));
  });
});
