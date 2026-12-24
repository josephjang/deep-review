import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findingsToValue, hasOpenFact, openOf, reviewValueOf, valueOfFacts, type FindingValue, type ValueFacts } from '../../src/checkpoint/value-state.ts';
import { actionabilityValues, actionCostChecks, addedInformationValues, reviewValueTable, severities, type ActionCostCheck, type Actionability, type ReviewValue } from '../../src/review/vocabulary.ts';
import { answer, askDecision, fixAndAsk, formPullRequest, originOfValue, recordedValue, statedResult, valuedPullRequest, valuerAnswers, valuerFails } from '../helpers/review-history.ts';

const both = [recordedValue('RIPPLE-1'), recordedValue('SWEEP-1')];
const facts = (stated: boolean, actionability: Actionability, check: ActionCostCheck): ValueFacts => ({
  addedInformation: (stated ? statedResult() : { value: 'not-stated', basis: 'b' }) as unknown as ValueFacts['addedInformation'],
  actionability: { value: actionability, basis: 'b' },
  actionCost: { check, basis: 'b' },
});

// T1: R8, PD10, TD5 of the review value of a finding.
describe('the table of the review value', () => {
  /** Table 6 of the requirements, each row in the order of the columns `cited-lines`, `other-code` and `outside-fact`. */
  const table6: readonly (readonly ['major' | 'minor', Actionability, ReviewValue, ReviewValue, ReviewValue])[] = [
    ['major', 'removes', 'high', 'high', 'high'],
    ['major', 'limits', 'high', 'high', 'low'],
    ['minor', 'removes', 'high', 'high', 'low'],
    ['minor', 'limits', 'high', 'low', 'low'],
  ];

  it('has each cell of Table 6, and a cell for each combination', () => {
    for (const [severity, actionability, ...cells] of table6) {
      actionCostChecks.forEach((check, index) => assert.equal(valueOfFacts(severity, facts(false, actionability, check), reviewValueTable), cells[index], `${severity} ${actionability} ${check}`));
    }
    const rows = severities.filter((severity) => severity !== 'critical').flatMap((severity) => actionabilityValues.map((actionability) => [severity, actionability]));
    assert.deepEqual(table6.map(([severity, actionability]) => [severity, actionability]), rows, 'the test has a row for each severity below critical with each actionability');
    assert.deepEqual(Object.entries(reviewValueTable).flatMap(([severity, row]) => Object.entries(row).map(([actionability, cells]) => [severity, actionability, Object.keys(cells)])), rows.map((row) => [...row, [...actionCostChecks]]));
  });

  it('comes after 2 rules: a critical finding is high, and a result that the change already states is low', () => {
    for (const actionability of actionabilityValues) for (const check of actionCostChecks) {
      for (const stated of addedInformationValues.map((value) => value === 'already-stated')) assert.equal(valueOfFacts('critical', facts(stated, actionability, check)), 'high');
      for (const severity of ['major', 'minor'] as const) assert.equal(valueOfFacts(severity, facts(true, actionability, check)), 'low', `${severity} ${actionability} ${check}`);
    }
  });
});

// R5, R9, R10, TD4, TD14 of the review value of a finding.
describe('reviewValueOf', () => {
  it('gives the value of the facts, the 3 facts, the response, and no person', () => {
    const review = valuedPullRequest(valuerAnswers(both)).review();
    const { addedInformation, actionability, actionCost } = both[0]!;
    assert.deepEqual(reviewValueOf(review, 'RIPPLE-1'), { value: 'high', by: 'facts', fromFacts: 'high', facts: { addedInformation, actionability, actionCost }, refused: null, response: 'edit', person: null });
    assert.equal(reviewValueOf(review, 'SWEEP-1')?.response, 'answer');
  });

  it('gives the value of a person over the one of the facts, which it keeps', () => {
    const review = valuedPullRequest(valuerAnswers([recordedValue('RIPPLE-1', { addedInformation: statedResult() }), both[1]]))
      .add('value.judged', { id: 'RIPPLE-1', value: 'high', note: 'the text is wrong', read: 'low' }).review();
    const given = reviewValueOf(review, 'RIPPLE-1');
    assert.deepEqual([given?.value, given?.by, given?.fromFacts, given?.person?.note, given?.person?.at], ['high', 'person', 'low', 'the text is wrong', review.personValues['RIPPLE-1']!.at]);
  });

  it('gives a finding with a refused entry its reason, no facts, and no value until a person records one', () => {
    const history = valuedPullRequest(valuerAnswers([both[0]], [{ id: 'SWEEP-1', reason: 'the basis is blank' }]));
    assert.deepEqual(reviewValueOf(history.review(), 'SWEEP-1'), { value: null, by: null, fromFacts: null, facts: null, refused: 'the basis is blank', response: 'answer', person: null });
    const judged = reviewValueOf(history.add('value.judged', { id: 'SWEEP-1', value: 'low', note: null, read: null }).review(), 'SWEEP-1');
    assert.deepEqual([judged?.value, judged?.by, judged?.fromFacts, judged?.refused], ['low', 'person', null, 'the basis is blank']);
  });

  it('has either facts with their value or the reason of a refused entry, and never both or neither', () => {
    const rest = { value: null, by: null, response: 'edit', person: null } as const;
    const given = facts(false, 'removes', 'cited-lines');
    const shapes: FindingValue[] = [
      { ...rest, fromFacts: 'high', facts: given, refused: null },
      { ...rest, fromFacts: null, facts: null, refused: 'r' },
      // @ts-expect-error: a finding with facts has no refused entry
      { ...rest, fromFacts: 'high', facts: given, refused: 'r' },
      // @ts-expect-error: a finding with no facts always says why
      { ...rest, fromFacts: null, facts: null, refused: null },
      // @ts-expect-error: facts always have the value that code read from them
      { ...rest, fromFacts: null, facts: given, refused: null },
    ];
    assert.equal(shapes.length, 5);
  });

  it('is null in a run with no valuer, after its failure, and for a finding it did not get', () => {
    assert.equal(reviewValueOf(formPullRequest('report', {}, fixAndAsk).review(), 'RIPPLE-1'), null);
    assert.equal(reviewValueOf(valuedPullRequest(valuerFails).review(), 'RIPPLE-1'), null);
    assert.equal(reviewValueOf(valuedPullRequest(valuerAnswers(both)).review(), 'SCAN-1'), null);
  });

  it('reads the table it is given in place of the engine\'s, which does not touch the 2 rules', () => {
    const review = valuedPullRequest(valuerAnswers([both[0], recordedValue('SWEEP-1', { addedInformation: statedResult() })])).review();
    const low = { 'cited-lines': 'low', 'other-code': 'low', 'outside-fact': 'low' } as const;
    const high = { 'cited-lines': 'high', 'other-code': 'high', 'outside-fact': 'high' } as const;
    assert.equal(reviewValueOf(review, 'RIPPLE-1', { major: { removes: low, limits: low }, minor: { removes: high, limits: high } })?.value, 'low');
    assert.equal(reviewValueOf(review, 'SWEEP-1', { major: { removes: high, limits: high }, minor: { removes: high, limits: high } })?.value, 'low');
    const critical = valuedPullRequest(valuerAnswers(both), fixAndAsk, 'critical').review();
    assert.equal(reviewValueOf(critical, 'RIPPLE-1', { major: { removes: low, limits: low }, minor: { removes: low, limits: low } })?.value, 'high');
  });

  // T13: R5, TD14.
  it('reads the response from the demand as decided, so an answer that edits the code does not change it', () => {
    const asked = [{ ...askDecision('RIPPLE-1', false), settled: [], origin: originOfValue('introduced') }, fixAndAsk[1]!];
    const history = valuedPullRequest(valuerAnswers(both), asked);
    assert.equal(reviewValueOf(history.review(), 'RIPPLE-1')?.response, 'answer');
    const answered = history.add('answer.recorded', answer('RIPPLE-1', 1)).review();
    assert.equal(answered.answers.length, 1);
    assert.equal(reviewValueOf(answered, 'RIPPLE-1')?.response, 'answer');
  });
});

// R1 of the review value of a finding.
describe('findingsToValue', () => {
  it('is the findings that act as decided, in the order of the ranking, whatever a person recorded', () => {
    const history = valuedPullRequest(valuerAnswers(both));
    assert.deepEqual(findingsToValue(history.review()).map((finding) => finding.id), ['RIPPLE-1', 'SWEEP-1']);
    assert.deepEqual(findingsToValue(history.add('origin.judged', { id: 'RIPPLE-1', value: 'existing', note: null }).review()).map((finding) => finding.id), ['RIPPLE-1', 'SWEEP-1']);
  });
});

// R7, PD24, TD7 of the review value of a finding.
describe('openOf', () => {
  const verdict = { verdict: 'PLAUSIBLE', evidence: 'e', basis: null, runs: [], unconfirmed: null, authorChoice: null } as const;

  it('gives the note of a PLAUSIBLE verdict, and a fact with no words for one that has none', () => {
    for (const kind of ['fact', 'choice'] as const) assert.deepEqual(openOf({ ...verdict, unconfirmed: { kind, text: 't' } }), { kind, text: 't' });
    assert.deepEqual(openOf(verdict), { kind: 'fact', text: null });
  });

  it('is null for each other verdict, and for a candidate with none', () => {
    for (const other of ['CONFIRMED', 'REFUTED'] as const) assert.equal(openOf({ ...verdict, verdict: other }), null, other);
    assert.equal(openOf(null), null);
  });
});

// R7, PD24, TD7 of the review value of a finding.
describe('hasOpenFact', () => {
  const review = valuedPullRequest(valuerAnswers(both)).review();
  const finding = { id: 'RIPPLE-1', members: ['SWEEP-2'] };
  /** The candidates with the verdict of `id` changed. */
  const candidates = (id: string, verdict: object | null) => ({ candidates: { ...review.candidates, [id]: { ...review.candidates[id]!, verdict: verdict as never } } });
  const plausible = { verdict: 'PLAUSIBLE', evidence: 'e', basis: null, runs: [], authorChoice: null };

  it('needs a member with a recorded PLAUSIBLE verdict of the kind fact, the first member or another', () => {
    assert.equal(hasOpenFact(review, finding), false, 'RIPPLE-1 is CONFIRMED, and no verifier examined SWEEP-2');
    assert.equal(review.candidates['SWEEP-2']!.unverified, true);
    for (const id of ['RIPPLE-1', 'SWEEP-2']) {
      assert.equal(hasOpenFact(candidates(id, { ...plausible, unconfirmed: { kind: 'fact', text: 't' } }), finding), true, id);
      assert.equal(hasOpenFact(candidates(id, { ...plausible, unconfirmed: { kind: 'choice', text: 't' } }), finding), false, id);
      assert.equal(hasOpenFact(candidates(id, { ...plausible, verdict: 'REFUTED', unconfirmed: null }), finding), false, id);
    }
  });

  it('takes each PLAUSIBLE verdict of version 1 or 2, which has no note', () => {
    assert.equal(hasOpenFact(candidates('RIPPLE-1', { ...plausible, unconfirmed: null }), finding), true);
  });
});
