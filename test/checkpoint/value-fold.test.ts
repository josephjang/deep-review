import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { InvalidHistoryError } from '../../src/checkpoint/errors.ts';
import { reviewValueOf } from '../../src/checkpoint/value-state.ts';
import type { ReviewConfigurationV28 } from '../../src/checkpoint/events.ts';
import {
  fixAndAsk,
  formPullRequest,
  leftExisting,
  ownersConfigured,
  recordedValue,
  reranked,
  statedResult,
  unconfirmedFact,
  valuedPullRequest,
  valuerAnswers,
  valuerFails,
  withForm,
  withValuer,
  worker,
  type History,
} from '../helpers/review-history.ts';

const refuses = (history: History, pattern: RegExp): void => {
  assert.throws(() => history.fold(), (error: unknown) => error instanceof InvalidHistoryError && pattern.test(error.message), pattern.source);
};

const both = [recordedValue('RIPPLE-1'), recordedValue('SWEEP-1')];
/** The run up to the valuer's unit, which is still open, in its running phase. */
const open = (): History => {
  const history = valuedPullRequest((same) => same);
  history.events.splice(history.events.findIndex((event) => event.kind === 'phase.finished' && (event.payload as { phase: string }).phase === 'explanation'));
  return history;
};

// R1, R16, TD2 of the review value of a finding.
describe('review.configured@28', () => {
  it('gives a run of a pull request the valuer, and leaves everything else as version 27 has it', () => {
    const before = formPullRequest('report', {}, fixAndAsk).review();
    const after = withValuer(formPullRequest('report', {}, fixAndAsk)).review();
    assert.deepEqual([before.valueStep, after.valueStep], [false, true]);
    assert.deepEqual({ ...after, valueStep: false }, before);
  });

  it('refuses a run that fixes, and one whose scope names no pull request', () => {
    const event = valuedPullRequest((same) => same).events.find((entry) => entry.kind === 'review.configured')!;
    const payload = event.payload as ReviewConfigurationV28;
    const local = ownersConfigured([], [], false);
    local.events.splice(local.events.findIndex((entry) => entry.kind === 'review.configured'));
    refuses(local.add('review.configured', payload, 28), /for a pull request, but its scope names none/);
    const fixing = { ...payload, fix: true, checks: { timeoutMs: 600_000 }, fixes: { batchSize: 4 }, settings: { ...payload.settings, values: { ...payload.settings.values, 'checks.build': null, 'checks.typecheck': null, 'checks.lint': null, 'checks.test': null } } };
    const pull = open();
    pull.events.splice(pull.events.findIndex((entry) => entry.kind === 'review.configured'));
    refuses(pull.add('review.configured', fixing, 28), /in a run that fixes, which records version 25/);
  });

  it('gives the run the phase related exactly as version 27 does', () => {
    for (const owners of [['github.com/acme'], []]) {
      const before = withForm(ownersConfigured(owners));
      assert.deepEqual(withValuer(before).review().related, before.review().related);
    }
  });
});

// R7, R9, TD3, TD6, TD7, TD15 of the review value of a finding.
describe('the facts of the valuer on the ledger', () => {
  it('are null until the unit settles, then the recorded answer, which answers the unit of the valuer and not the one of the writer', () => {
    const waiting = open().review();
    assert.deepEqual([waiting.values, waiting.units.explanation.value], [null, undefined]);
    const review = valuerAnswers(both)(open()).review();
    assert.deepEqual(review.values, { kind: 'recorded', values: { workerId: worker(90), entries: both, refused: [] } });
    assert.equal(review.units.explanation.value?.answeredBy, worker(90));
    assert.equal(review.units.explanation.explanation?.answeredBy, worker(60));
    assert.equal(review.explanationDegraded, false);
  });

  it('are the failure with its reason after a second failed attempt, which degrades no explanation', () => {
    const review = valuerFails(open()).review();
    assert.deepEqual(review.values, { kind: 'failed', reason: 'failed: The answer does not match the output schema' });
    assert.equal(review.units.explanation.value?.answeredBy, null);
    assert.equal(review.explanationDegraded, false);
  });

  it('are refused in a run with no valuer, outside the phase, and a second time, each way round', () => {
    const older = formPullRequest('report', {}, fixAndAsk);
    older.events.splice(older.events.findIndex((event) => event.kind === 'phase.finished' && (event.payload as { phase: string }).phase === 'explanation'));
    refuses(valuerAnswers(both)(older.clone()), /has values\.recorded, which only a run configured at review\.configured@28 has/);
    refuses(older.add('values.failed', { reason: 'r' }), /has values\.failed, which only a run configured/);
    refuses(valuedPullRequest((same) => same).add('values.failed', { reason: 'r' }), /for phase explanation while it is completed/);
    refuses(valuerAnswers(both)(open()).add('values.recorded', { workerId: worker(95), entries: both, refused: [] }), /explanation:value, which worker .* already answered/);
    refuses(valuerAnswers(both)(open()).add('values.failed', { reason: 'r' }), /already answered/);
    refuses(valuerAnswers(both)(valuerFails(open())), /after its valuer failed/);
    refuses(valuerFails(open()).add('values.failed', { reason: 'r' }), /after its valuer failed/);
  });

  it('name exactly the findings that act as decided, over the 2 lists together', () => {
    refuses(valuerAnswers([both[0]])(open()), /records no review value and no refused entry for SWEEP-1/);
    assert.doesNotThrow(() => valuerAnswers([both[0]], [{ id: 'SWEEP-1', reason: 'the basis is blank' }])(open()).fold());
    refuses(valuerAnswers([...both, recordedValue('SCAN-1')])(open()), /records the review value of SCAN-1, which the review does not ask about/);
    const oneAsks = valuedPullRequest(valuerAnswers(both), [fixAndAsk[0]!, leftExisting[1]!]);
    refuses(oneAsks, /records the review value of SWEEP-1, which the review does not ask about/);
  });

  it('take outside-fact only for a finding with a member whose verdict leaves a fact open', () => {
    const outside = [recordedValue('RIPPLE-1', { actionCost: { check: 'outside-fact', basis: 'Only the service says so.' } }), both[1]];
    const run = valuedPullRequest(valuerAnswers(outside));
    refuses(run, /records outside-fact for RIPPLE-1, whose verdicts leave no fact open/);
    const verdict = (unconfirmed: object) => (given: Record<string, unknown>): Record<string, unknown> => ({ ...given, verdict: 'PLAUSIBLE', unconfirmed });
    assert.doesNotThrow(() => reranked(run, (finding) => finding, verdict(unconfirmedFact)).fold());
    refuses(reranked(run, (finding) => finding, verdict({ kind: 'choice', text: 'which of the 2 forms the author wants' })), /whose verdicts leave no fact open/);
    const unverified = valuedPullRequest(valuerAnswers([both[0], recordedValue('SWEEP-1', { actionCost: { check: 'outside-fact', basis: 'Only the service says so.' } })]));
    refuses(unverified, /records outside-fact for SWEEP-1, whose verdicts leave no fact open/);
  });
});

// R10, TD3 of the review value of a finding.
describe('value.judged', () => {
  const judged = (change: Record<string, unknown> = {}): Record<string, unknown> => ({ id: 'RIPPLE-1', value: 'low', note: null, read: 'high', ...change });
  const complete = (entries: readonly unknown[] = both, refused: readonly unknown[] = []): History => valuedPullRequest(valuerAnswers(entries, refused));

  it('is the value of a person for one finding, the last one recorded, and moves nothing else', () => {
    const before = complete().review();
    const once = complete().add('value.judged', judged());
    const review = once.review();
    assert.deepEqual({ ...review, personValues: {} }, before);
    assert.deepEqual([review.personValues['RIPPLE-1']?.value, reviewValueOf(review, 'RIPPLE-1')?.by, reviewValueOf(review, 'SWEEP-1')?.by], ['low', 'person', 'facts']);
    const twice = once.add('value.judged', judged({ value: 'high', note: 'the caller is ours' })).review();
    assert.deepEqual([twice.personValues['RIPPLE-1']?.value, twice.personValues['RIPPLE-1']?.note], ['high', 'the caller is ours']);
    assert.deepEqual(twice.answers, [], 'it is no answer to a decision');
  });

  it('is permitted for a finding with a refused entry, with nothing read from its facts, and only there', () => {
    const history = complete([both[0]], [{ id: 'SWEEP-1', reason: 'the basis is blank' }]);
    assert.equal(reviewValueOf(history.clone().add('value.judged', judged({ id: 'SWEEP-1', read: null })).review(), 'SWEEP-1')?.value, 'low');
    refuses(history.clone().add('value.judged', judged({ id: 'SWEEP-1' })), /SWEEP-1 with a value read from its facts, though the engine refused its entry/);
    refuses(history.add('value.judged', judged({ read: null })), /RIPPLE-1 with no value read from its facts/);
  });

  it('is refused in a run with no valuer, with no answer of it, before the report, and for a finding the valuer did not get', () => {
    refuses(formPullRequest('report', {}, fixAndAsk).add('value.judged', judged()), /configured with no valuer/);
    refuses(valuedPullRequest(valuerFails).add('value.judged', judged()), /of a run with no answer of the valuer/);
    refuses(valuerAnswers(both)(open()).add('value.judged', judged()), /while its report is not written/);
    refuses(complete().add('value.judged', judged({ id: 'SCAN-1' })), /judges the review value of SCAN-1, which the valuer did not get/);
    const left = valuedPullRequest(valuerAnswers([both[0]]), [fixAndAsk[0]!, leftExisting[1]!]);
    refuses(left.add('value.judged', judged({ id: 'SWEEP-1' })), /SWEEP-1, which the valuer did not get/);
  });

  it('keeps what code read at that time, which a later engine with a different table does not refuse', () => {
    const stated = complete([recordedValue('RIPPLE-1', { addedInformation: statedResult() }), both[1]]);
    assert.equal(reviewValueOf(stated.review(), 'RIPPLE-1')?.fromFacts, 'low');
    const review = stated.add('value.judged', judged({ read: 'high' })).review();
    assert.equal(review.personValues['RIPPLE-1']?.read, 'high');
  });
});
