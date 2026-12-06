import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { originOf } from '../../src/checkpoint/answer-state.ts';
import { InvalidHistoryError } from '../../src/checkpoint/errors.ts';
import { originFaultsV1 } from '../../src/checkpoint/events.ts';
import { leaveReasons, origins } from '../../src/review/vocabulary.ts';
import { askDecision, decidedOf, decisions, mergeRanked, originDecisions, originOfValue, readOnlyReported, withOrigins, type History } from '../helpers/review-history.ts';

/** A read-only run to its report with its decisions at version 3, `decided` and `addedLines` as given. */
const originReported = (decided: readonly unknown[] = originDecisions, addedLines: readonly string[] = []): History => withOrigins(readOnlyReported(), decided, addedLines);

/** The same decisions, each with the origin `value`. */
const allAt = (value: string): Record<string, unknown>[] => originDecisions.map((decision) => ({ ...decision, origin: originOfValue(value) }));

const refuses = (history: History, message: RegExp): void => {
  assert.throws(() => history.fold(), (error: unknown) => error instanceof InvalidHistoryError && message.test(error.message), String(message));
};

describe('originFaultsV1 (R6 of the origin of a finding)', () => {
  const leave = (reason: string) => ({ decision: 'leave' as const, leave: { reason: reason as (typeof leaveReasons)[number] } });

  it('accepts a fix, an ask and each leave but outside the change with each value, and outside the change with existing', () => {
    for (const value of origins) {
      const origin = { value, basis: 'src/a.ts:4 holds the same division before the change' };
      assert.deepEqual(originFaultsV1({ decision: 'fix', leave: null, origin }), [], `fix ${value}`);
      assert.deepEqual(originFaultsV1({ decision: 'ask', leave: null, origin }), [], `ask ${value}`);
      for (const reason of leaveReasons.filter((name) => name !== 'outside-change-not-regression')) assert.deepEqual(originFaultsV1({ ...leave(reason), origin }), [], `${reason} ${value}`);
    }
    assert.deepEqual(originFaultsV1({ ...leave('outside-change-not-regression'), origin: { value: 'existing', basis: 'src/b.ts:9 is the same at the base' } }), []);
  });

  it('refuses a leave outside the change with an origin that is not existing, and tells the decider to change the decision first', () => {
    for (const value of ['introduced', 'worsened'] as const) {
      const faults = originFaultsV1({ ...leave('outside-change-not-regression'), origin: { value, basis: 'the change adds the call at src/a.ts:12' } });
      assert.equal(faults.length, 1);
      assert.match(faults[0]!, new RegExp(`^is left as \`outside-change-not-regression\` with the origin \`${value}\`, and that reason needs \`existing\``));
      assert.match(faults[0]!, /change the decision first, to `fix` or `ask` or to a `leave` for another reason/);
      assert.match(faults[0]!, /give `existing` only where the basis cites the same defect in the base$/);
    }
  });

  it('refuses a basis of only whitespace and periods, with each other fault of the decision', () => {
    assert.deepEqual(originFaultsV1({ decision: 'fix', leave: null, origin: { value: 'introduced', basis: ' . ' } }), ['gives an origin whose basis is blank; state in one sentence what you compared, and cite it']);
    assert.equal(originFaultsV1({ ...leave('outside-change-not-regression'), origin: { value: 'worsened', basis: '...' } }).length, 2);
  });

  it('refuses a basis of only zero-width characters, which `\\s` does not cover, and accepts one they sit in', () => {
    const blank = ['gives an origin whose basis is blank; state in one sentence what you compared, and cite it'];
    for (const basis of ['​', '⁠', '﻿', ' ​.⁠ ']) assert.deepEqual(originFaultsV1({ decision: 'fix', leave: null, origin: { value: 'introduced', basis } }), blank, JSON.stringify(basis));
    assert.deepEqual(originFaultsV1({ decision: 'fix', leave: null, origin: { value: 'introduced', basis: '​src/a.ts:4 holds the same division before the change' } }), []);
  });
});

describe('decisions.recorded@3 (R1, R6, R7, R12 of the origin of a finding)', () => {
  it('folds each decision with its origin and the findings on an added line, in the ranking\'s order', () => {
    const review = withOrigins(decidedOf(mergeRanked()), [...originDecisions].reverse(), ['SWEEP-1']).review();
    assert.deepEqual(review.decisions, originDecisions.map((decision) => ({ ...decision, match: null })), 'with no match, which version 3 does not record');
    assert.deepEqual(review.addedLines, ['SWEEP-1']);
    assert.deepEqual(review.phases.decision, { status: 'completed', attempt: 1 });
  });

  it('folds versions 1 and 2 with the origin null and no added line', () => {
    const review = readOnlyReported().review();
    assert.deepEqual(review.decisions?.map((decision) => decision.origin), [null, null]);
    assert.deepEqual(review.addedLines, []);
    assert.equal(originOf(review, 'RIPPLE-1'), null);
  });

  const invalid: [string, () => History, RegExp][] = [
    ['a leave outside the change whose origin is introduced', () => withOrigins(decidedOf(mergeRanked()), allAt('introduced')), /records the decision of SWEEP-1, which is left as `outside-change-not-regression` with the origin `introduced`/],
    ['a blank basis', () => withOrigins(decidedOf(mergeRanked()), originDecisions.map((decision) => ({ ...decision, origin: originOfValue('introduced', '  ') }))), /records the decision of RIPPLE-1, which gives an origin whose basis is blank/],
    ['an added line of a finding that is not decided', () => withOrigins(decidedOf(mergeRanked()), originDecisions, ['SWEEP-2']), /names SWEEP-2 among the added lines, which is not a decided finding/],
    ['an added line named twice', () => withOrigins(decidedOf(mergeRanked()), originDecisions, ['SWEEP-1', 'SWEEP-1']), /each finding is named once among the added lines/],
    ['a decision with no origin', () => withOrigins(decidedOf(mergeRanked()), decisions.map((decision) => ({ ...decision, settled: [] }))), /decisions\.recorded@3/],
    ['a settled choice the case refuses', () => withOrigins(decidedOf(mergeRanked()), originDecisions.map((decision) => (decision.id === 'SWEEP-1' ? { ...decision, settled: [{ for: [], choice: 'c', by: 'shape', source: 's' }] } : decision))), /records the decision of SWEEP-1, which is a leave as outside-change-not-regression and settles a choice/],
  ];
  for (const [name, build, message] of invalid) {
    it(`refuses ${name}`, () => refuses(build(), message));
  }
});

describe('origin.judged@1 (R8, R9 of the origin of a finding)', () => {
  it('lets the last origin of a person apply, keeps each event on the ledger and the decider\'s origin beside it', () => {
    const history = originReported()
      .add('origin.judged', { id: 'SWEEP-1', value: 'worsened', note: null })
      .add('origin.judged', { id: 'SWEEP-1', value: 'introduced', note: 'the new caller reaches the division' });
    assert.equal(history.events.filter((event) => event.kind === 'origin.judged').length, 2);
    const review = history.review();
    const at = history.events.at(-1)!.recordedAt;
    assert.deepEqual(review.personOrigins, { 'SWEEP-1': { id: 'SWEEP-1', value: 'introduced', note: 'the new caller reaches the division', at } });
    assert.deepEqual(originOf(review, 'SWEEP-1'), {
      value: 'introduced',
      by: 'person',
      decider: originDecisions[1]!.origin,
      person: { value: 'introduced', note: 'the new caller reaches the division', at, carried: null },
      decided: 'existing',
      addedLine: false,
    });
    assert.deepEqual(originOf(review, 'RIPPLE-1'), { value: 'introduced', by: 'decider', decider: originDecisions[0]!.origin, person: null, decided: 'introduced', addedLine: false });
    assert.deepEqual(review.answers, [], 'an origin is no answer');
    assert.deepEqual(review.decisions, originDecisions.map((decision) => ({ ...decision, match: null })), 'the decision does not change');
  });

  const invalid: [string, () => History, RegExp][] = [
    ['an origin on a run whose decisions have none', () => readOnlyReported().add('origin.judged', { id: 'SWEEP-1', value: 'existing', note: null }), /judges the origin of SWEEP-1, whose decision was recorded before deep-review recorded an origin/],
    ['an origin of a finding the run did not decide', () => originReported().add('origin.judged', { id: 'SWEEP-2', value: 'existing', note: null }), /judges the origin of SWEEP-2, which the run did not decide/],
    ['an origin before the report', () => withOrigins(decidedOf(mergeRanked())).add('origin.judged', { id: 'SWEEP-1', value: 'existing', note: null }), /while its report is not written/],
    ['an origin on an abandoned run', () => originReported().add('run.abandoned', { reason: 'r' }).add('origin.judged', { id: 'SWEEP-1', value: 'existing', note: null }), /was abandoned at sequence/],
    ['an origin with a value that is none of the three', () => originReported().add('origin.judged', { id: 'SWEEP-1', value: 'old', note: null }), /origin\.judged@1/],
  ];
  for (const [name, build, message] of invalid) {
    it(`refuses ${name}`, () => refuses(build(), message));
  }
});

describe('originOf (R7, R9, TD7 of the origin of a finding)', () => {
  it('shows the note of an added line only when the value that applies is existing and the change added the line', () => {
    const review = originReported(originDecisions, ['RIPPLE-1', 'SWEEP-1']).review();
    assert.equal(originOf(review, 'SWEEP-1')?.addedLine, true, 'existing, on an added line');
    assert.equal(originOf(review, 'RIPPLE-1')?.addedLine, false, 'introduced, on an added line');
    assert.equal(originOf(originReported(originDecisions, []).review(), 'SWEEP-1')?.addedLine, false, 'existing, on a line the change did not add');
  });

  it('lets an origin of a person change the note in each direction', () => {
    const base = originReported(originDecisions, ['RIPPLE-1', 'SWEEP-1']);
    const person = base.clone().add('origin.judged', { id: 'RIPPLE-1', value: 'existing', note: null }).add('origin.judged', { id: 'SWEEP-1', value: 'introduced', note: null }).review();
    assert.deepEqual([originOf(person, 'RIPPLE-1')?.addedLine, originOf(person, 'SWEEP-1')?.addedLine], [true, false]);
  });

  it('gives null for a finding with no decision', () => {
    assert.equal(originOf(originReported().review(), 'SWEEP-2'), null);
    assert.equal(originOf(withOrigins(decidedOf(mergeRanked()), [originDecisions[0]!, { ...askDecision('SWEEP-1', false), settled: [], origin: originOfValue('worsened') }]).review(), 'SWEEP-1')?.value, 'worsened');
  });
});
