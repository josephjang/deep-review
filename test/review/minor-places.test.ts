import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RunState } from '../../src/checkpoint/fold.ts';
import type { PullRequestFile } from '../../src/github/pull-request.ts';
import { acts, formViewOf, individualValues, minorValueOf, needOf, placeFindings, type FindingPlacement, type MinorValues } from '../../src/review/pull-request-view.ts';
import { confirmedInPart } from '../../src/review/state.ts';
import type { MinorValue } from '../../src/review/vocabulary.ts';
import { withVerdicts } from '../helpers/merged-verdicts.ts';
import { filesWith, machine, pullRequestRun as run, reranked } from '../helpers/pull-request-review.ts';
import { answer, askDecision, decisions, departure, originDecisions, originOfValue, respondingPullRequest, type History } from '../helpers/review-history.ts';

// R2 and Table 3 of the minor findings in the posted review: the place of each finding with each value of the 2 settings.

/** The history with every finding minor, or only the findings `ids` names. */
const minor = (history: History, ids?: readonly string[]): History => reranked(history, (finding) => (ids === undefined || ids.includes(finding.id as string) ? { ...finding, severity: 'minor' } : finding));

/** The state with the verdict of candidate `id` changed as `change` says. */
const withVerdict = (state: RunState, id: string, change: Record<string, unknown>): RunState => {
  const candidate = state.review!.candidates[id]!;
  return { ...state, review: { ...state.review!, candidates: { ...state.review!.candidates, [id]: { ...candidate, verdict: { ...candidate.verdict!, ...change } } } } };
};

/** The place of finding `id` in `state`, against `files`, with `values`. */
const placeOf = (state: RunState, id: string, values: MinorValues, files: PullRequestFile[] = filesWith()): Omit<FindingPlacement, 'location' | 'diff'> => {
  const placed = placeFindings(state.review!, files, values, 'report').find((placement) => placement.finding === id)!;
  return { finding: placed.finding, place: placed.place, reason: placed.reason } as Omit<FindingPlacement, 'location' | 'diff'>;
};

/** The same value for the fixes and for the questions. */
const both = (value: MinorValue): MinorValues => ({ fix: value, ask: value });

/** RIPPLE-1 as a minor fix with no departure: its verdict is CONFIRMED, and it needs nothing from a person. */
const plainFix = (): RunState => minor(run([decisions[0], decisions[1]])).fold();
/** RIPPLE-1 as a minor fix against a written rule. */
const fixAgainstRule = (): History => minor(run([{ ...decisions[0], departure }, decisions[1]]));
/** RIPPLE-1 as a minor question. */
const minorQuestion = (): History => minor(run([askDecision('RIPPLE-1', false), decisions[1]]));

describe('the place of each minor finding with each value of its setting (Table 3 of the minor findings in the posted review)', () => {
  // Each row of Table 3, with RIPPLE-1 on the diff (src/a.ts:4 on an added line) and with its file not in the pull request.
  const rows: readonly { readonly row: string; readonly state: () => RunState; readonly places: Readonly<Record<MinorValue, FindingPlacement['place']>> }[] = [
    { row: 'a minor fix with the 3 conditions of counted', state: plainFix, places: { individual: 'line', listed: 'minor-list', counted: 'not-in-the-review' } },
    { row: 'each other minor fix', state: () => fixAgainstRule().fold(), places: { individual: 'line', listed: 'minor-list', counted: 'minor-list' } },
    { row: 'a minor question', state: () => minorQuestion().fold(), places: { individual: 'line', listed: 'minor-list', counted: 'not-in-the-review' } },
  ];
  for (const { row, state, places } of rows) {
    for (const value of ['individual', 'listed', 'counted'] as const) {
      it(`gives ${row} its place with ${value}, on the diff and with no line on the diff, and keeps the reason the diff gives`, () => {
        assert.deepEqual(placeOf(state(), 'RIPPLE-1', both(value)), { finding: 'RIPPLE-1', place: places[value], reason: 'on-the-diff' }, 'on the diff');
        const outside = places[value] === 'line' ? 'body' : places[value];
        assert.deepEqual(placeOf(state(), 'RIPPLE-1', both(value), []), { finding: 'RIPPLE-1', place: outside, reason: 'outside-the-diff' }, 'with no line on the diff');
        assert.deepEqual(placeOf(state(), 'SWEEP-1', both(value)), { finding: 'SWEEP-1', place: 'body', reason: 'left' }, 'a finding left as is stays in its fold');
      });
    }
  }

  it('keeps the place of before the settings for each finding of a setting that is individual, when the other setting is not', () => {
    assert.deepEqual(placeOf(plainFix(), 'RIPPLE-1', { fix: 'individual', ask: 'counted' }).place, 'line');
    assert.deepEqual(placeOf(minorQuestion().fold(), 'RIPPLE-1', { fix: 'counted', ask: 'individual' }).place, 'line');
    assert.deepEqual(placeOf(minorQuestion().fold(), 'RIPPLE-1', { fix: 'individual', ask: 'listed' }).place, 'minor-list');
  });

  it('keeps out of the review with counted only a fix with the 3 conditions, and lists each other minor fix in full', () => {
    const counted = both('counted');
    assert.equal(placeOf(withVerdict(plainFix(), 'RIPPLE-1', { verdict: 'PLAUSIBLE' }), 'RIPPLE-1', counted).place, 'minor-list', 'a fix on a PLAUSIBLE verdict');
    // SWEEP-1 has no verifier's verdict, so it is PLAUSIBLE with the mark of an unverified finding.
    const unverified = minor(run([decisions[0], { ...decisions[0], id: 'SWEEP-1' }])).fold();
    assert.equal(unverified.review!.decisions!.length, 2);
    assert.equal(placeOf(unverified, 'SWEEP-1', counted).place, 'minor-list', 'a fix that no verifier examined');
    // R9 of the unconfirmed part of a merged finding: the line of counted calls each of its fixes CONFIRMED.
    for (const given of ['fact', 'no-kind', 'unexamined'] as const) assert.equal(placeOf(withVerdicts(plainFix(), { 'SWEEP-2': given }), 'RIPPLE-1', counted).place, 'minor-list', `a fix of a finding whose merged candidate is ${given}`);
    assert.equal(placeOf(withVerdicts(plainFix(), { 'RIPPLE-1': 'fact', 'SWEEP-2': 'confirmed' }), 'RIPPLE-1', counted).place, 'minor-list', 'a fix of a finding whose primary candidate is not confirmed');
    assert.equal(placeOf(withVerdicts(plainFix(), { 'SWEEP-2': 'choice' }), 'RIPPLE-1', counted).place, 'not-in-the-review', 'a fix of a finding whose candidates differ by a choice only');
    assert.equal(placeOf(fixAgainstRule().fold(), 'RIPPLE-1', counted).place, 'minor-list', 'a fix against a written rule');
    assert.equal(placeOf(fixAgainstRule().add('answer.recorded', answer('RIPPLE-1', 'accept')).fold(), 'RIPPLE-1', counted).place, 'minor-list', 'a fix against a written rule after a person accepted it');
    assert.equal(placeOf(withVerdict(plainFix(), 'RIPPLE-1', { authorChoice: 'Parse may return null or throw on an empty file.' }), 'RIPPLE-1', counted).place, 'minor-list', 'a fix with a choice that no one settled');
  });

  it('keeps the place of a major finding, of a minor finding a setting leaves and of one the fix of another finding removes, with counted for the fixes and listed for the questions', () => {
    const values: MinorValues = { fix: 'counted', ask: 'listed' };
    assert.equal(placeOf(run([decisions[0], decisions[1]]).fold(), 'RIPPLE-1', values).place, 'line', 'a major fix');
    assert.equal(placeOf(run([askDecision('RIPPLE-1', false), decisions[1]]).fold(), 'RIPPLE-1', values).place, 'line', 'a major question');
    // SWEEP-1, minor and existing, decided as a fix, which the setting of a minor existing finding leaves.
    const leftBySetting = respondingPullRequest({ minor: 'leave' }, [originDecisions[0]!, { ...originDecisions[0]!, id: 'SWEEP-1', origin: originOfValue('existing') }]).fold();
    assert.deepEqual(placeOf(leftBySetting, 'SWEEP-1', values), { finding: 'SWEEP-1', place: 'body', reason: 'left' }, 'a minor finding that a setting leaves');
    const removed = run([decisions[0], { ...decisions[1], leave: { reason: 'superseded', supersededBy: 'RIPPLE-1' } }]).fold();
    assert.deepEqual(placeOf(removed, 'SWEEP-1', values), { finding: 'SWEEP-1', place: 'body', reason: 'left' }, 'a minor finding that the fix of another finding removes');
  });

  it('keeps out of the review with counted for the questions each minor question, answered or not, and keeps the place of a major question', () => {
    const values: MinorValues = { fix: 'individual', ask: 'counted' };
    assert.equal(placeOf(minorQuestion().fold(), 'RIPPLE-1', values).place, 'not-in-the-review', 'with no answer');
    assert.equal(placeOf(minorQuestion().add('answer.recorded', answer('RIPPLE-1', 1)).fold(), 'RIPPLE-1', values).place, 'not-in-the-review', 'with an answer');
    // SWEEP-1, a minor question with no place in the repository.
    assert.deepEqual(placeOf(run([decisions[0], askDecision('SWEEP-1', false)]).fold(), 'SWEEP-1', values), { finding: 'SWEEP-1', place: 'not-in-the-review', reason: 'no-place' });
    assert.equal(placeOf(run([askDecision('RIPPLE-1', false), decisions[1]]).fold(), 'RIPPLE-1', values).place, 'line', 'a major question');
  });

  it('places each finding as before the settings with individual for each setting', () => {
    for (const state of [plainFix(), fixAgainstRule().fold(), minorQuestion().fold(), run().fold()]) {
      const before = placeFindings(state.review!, filesWith(), individualValues, 'report');
      assert.ok(before.every((placement) => placement.place === 'line' || placement.place === 'body'));
    }
  });
});

describe('the value of a minor finding and what it needs from a person (TD1 of the minor findings in the posted review)', () => {
  it('gives counted exactly to a minor fix that is decided, departs from no rule, acts, is CONFIRMED in each part and needs nothing, on each view of the test data', () => {
    const states: readonly RunState[] = [
      plainFix(),
      withVerdict(plainFix(), 'RIPPLE-1', { verdict: 'PLAUSIBLE' }),
      withVerdicts(plainFix(), { 'SWEEP-2': 'fact' }),
      withVerdicts(plainFix(), { 'SWEEP-2': 'choice' }),
      withVerdict(plainFix(), 'RIPPLE-1', { authorChoice: 'Parse may return null or throw on an empty file.' }),
      fixAgainstRule().fold(),
      fixAgainstRule().add('answer.recorded', answer('RIPPLE-1', 'reject')).fold(),
      minorQuestion().fold(),
      minorQuestion().add('answer.recorded', answer('RIPPLE-1', 0)).fold(),
      minor(run([decisions[0], { ...decisions[0], id: 'SWEEP-1' }])).fold(),
      minor(run([decisions[0], { ...decisions[1], leave: { reason: 'superseded', supersededBy: 'RIPPLE-1' } }])).fold(),
      minor(respondingPullRequest({ minor: 'leave' }, [originDecisions[0]!, { ...originDecisions[0]!, id: 'SWEEP-1', origin: originOfValue('existing') }])).fold(),
      minor(respondingPullRequest({ minor: 'leave' }, [originDecisions[0]!, originDecisions[1]!])).add('origin.judged', { id: 'SWEEP-1', value: 'introduced', note: null }).fold(),
      run().fold(),
    ];
    let counted = 0;
    for (const state of states) {
      const view = formViewOf({ state, fixPass: 'to-come', answer: null, places: placeFindings(state.review!, filesWith(), individualValues, 'report'), machine, engine: '0.0.0+dev', serial: 1, approval: null });
      for (const finding of view.findings) {
        const value = minorValueOf(view.review, finding.entry, { fix: 'counted', ask: 'listed' });
        const expected = finding.finding.severity === 'minor' && finding.decision?.decision === 'fix' && finding.decision.departure === null && acts(finding) && finding.entry.resolution.verdict === 'CONFIRMED' && confirmedInPart(finding.entry) === null && needOf(finding) === 'nothing';
        assert.equal(value === 'counted', expected, `${state.id} ${finding.finding.id}`);
        if (expected) counted += 1;
      }
    }
    assert.ok(counted > 0, 'the test data has a finding that counted leaves out');
  });
});
