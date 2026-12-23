import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RunState } from '../../src/checkpoint/fold.ts';
import { asksNow, contradictedNow, formViewOf, placeFindings, type FindingPlacement, type MinorValues } from '../../src/review/pull-request-view.ts';
import { requestOf } from '../../src/review/requests-view.ts';
import { minorValues, type MinorValue } from '../../src/review/vocabulary.ts';
import { minorState } from '../helpers/minor-form.ts';
import { filesWith, machine, pullRequestRun as run } from '../helpers/pull-request-review.ts';
import { answer, answerableDecisions, askDecision, decisions, originDecisions, originOfValue, respondingPullRequest } from '../helpers/review-history.ts';

// R9, R12 and Table 4 of the design of the review that gives requests: the place of each finding with the form `requests`, which reads what the review asks at the post.

const placesOf = (state: RunState, values: MinorValues, form: 'report' | 'requests' = 'requests'): FindingPlacement[] => placeFindings(state.review!, filesWith(), values, form);
/** The place and the reason of a finding, as `place:reason`. */
const placeOf = (state: RunState, id: string, values: MinorValues = { fix: 'individual', ask: 'individual' }): string => {
  const placed = placesOf(state, values).find((placement) => placement.finding === id)!;
  return `${placed.place}:${placed.reason}`;
};

/** A minor fix on the diff and one outside it, a minor fix that is not confirmed, and a minor question on the diff and one with no line. */
const manyMinor = (): RunState => minorState([
  { id: 'OUT-1', line: 90, decision: 'fix' },
  { id: 'PLAUSIBLE-1', line: 5, decision: 'fix', verdict: 'PLAUSIBLE' },
  { id: 'ASK-1', line: 6, decision: 'ask' },
]);

describe('the place of the minor findings with the form requests', () => {
  /** Where each value puts a minor finding that asks something: a fix that is confirmed, on the diff and outside it, one that is not confirmed, and a question on the diff and one with no line. */
  const fixes: Readonly<Record<MinorValue, readonly string[]>> = {
    individual: ['line:on-the-diff', 'body:outside-the-diff', 'line:on-the-diff'],
    listed: ['minor-list:on-the-diff', 'minor-list:outside-the-diff', 'minor-list:on-the-diff'],
    counted: ['not-in-the-review:on-the-diff', 'not-in-the-review:outside-the-diff', 'minor-list:on-the-diff'],
  };
  const questions: Readonly<Record<MinorValue, readonly string[]>> = {
    individual: ['line:on-the-diff', 'body:no-place'],
    listed: ['minor-list:on-the-diff', 'minor-list:no-place'],
    counted: ['not-in-the-review:on-the-diff', 'not-in-the-review:no-place'],
  };
  for (const fix of minorValues) {
    for (const ask of minorValues) {
      it(`follows the 2 settings, for the fixes ${fix} and for the questions ${ask}`, () => {
        const state = manyMinor();
        const values = { fix, ask };
        assert.deepEqual(['RIPPLE-1', 'OUT-1', 'PLAUSIBLE-1'].map((id) => placeOf(state, id, values)), fixes[fix]);
        assert.deepEqual(['ASK-1', 'SWEEP-1'].map((id) => placeOf(state, id, values)), questions[ask]);
      });
    }
  }

  it('gives each finding that asks something as decided and at the post the place of the form report', () => {
    const state = manyMinor();
    for (const fix of minorValues) for (const ask of minorValues) assert.deepEqual(placesOf(state, { fix, ask }), placesOf(state, { fix, ask }, 'report'));
  });
});

describe('the place of a finding that asks nothing, or that a person brought back', () => {
  it('keeps a finding that deep-review left out of the review, where the form report keeps it in the body', () => {
    const state = run([decisions[0], decisions[1]]).fold();
    assert.equal(placeOf(state, 'SWEEP-1'), 'not-in-the-review:left');
    assert.equal(placesOf(state, { fix: 'individual', ask: 'individual' }, 'report').find((placement) => placement.finding === 'SWEEP-1')!.place, 'body');
  });

  it('keeps a question answered with an option that keeps the code out of the review, with the reason of the diff', () => {
    const asked = run([askDecision('RIPPLE-1', false), decisions[1]]);
    assert.equal(placeOf(asked.fold(), 'RIPPLE-1'), 'line:on-the-diff');
    assert.equal(placeOf(asked.add('answer.recorded', answer('RIPPLE-1', 0)).fold(), 'RIPPLE-1'), 'not-in-the-review:on-the-diff');
  });

  it('keeps a question answered with an option that edits the code where the question was, a minor one by the setting of the questions', () => {
    const answered = run([askDecision('RIPPLE-1', false), decisions[1]]).add('answer.recorded', answer('RIPPLE-1', 1)).fold();
    assert.equal(placeOf(answered, 'RIPPLE-1'), 'line:on-the-diff');
    const minor = { ...answered, review: { ...answered.review!, ranking: answered.review!.ranking!.map((finding) => ({ ...finding, severity: 'minor' as const })) } };
    assert.equal(placeOf(minor, 'RIPPLE-1', { fix: 'individual', ask: 'counted' }), 'not-in-the-review:on-the-diff');
    assert.equal(placeOf(minor, 'RIPPLE-1', { fix: 'counted', ask: 'listed' }), 'minor-list:on-the-diff');
  });

  it('puts a left finding that a person brought back in the body, a minor one too with the value counted', () => {
    const history = respondingPullRequest({}, [originDecisions[0]!, originDecisions[1]!]).add('origin.judged', { id: 'SWEEP-1', value: 'introduced', note: null });
    assert.equal(placeOf(history.fold(), 'SWEEP-1', { fix: 'counted', ask: 'counted' }), 'body:left');
  });

  it('keeps a fix out of the review when the origin of a person lets a setting leave it', () => {
    const history = respondingPullRequest({ major: 'leave' }, [{ ...originDecisions[0]!, origin: originOfValue('introduced') }, originDecisions[1]!]);
    assert.equal(placeOf(history.fold(), 'RIPPLE-1'), 'line:on-the-diff');
    assert.equal(placeOf(history.add('origin.judged', { id: 'RIPPLE-1', value: 'existing', note: null }).fold(), 'RIPPLE-1'), 'not-in-the-review:on-the-diff');
  });
});

describe('what the places and the view say that the review asks', () => {
  it('agree for each state: a finding is in the review when the view has a request for it, and the setting counted alone leaves one out', () => {
    const states: RunState[] = [
      run(answerableDecisions()).fold(),
      run(answerableDecisions()).add('answer.recorded', answer('SWEEP-1', 0)).fold(),
      run(answerableDecisions()).add('answer.recorded', answer('SWEEP-1', 1)).add('answer.recorded', answer('RIPPLE-1', 'reject')).fold(),
      run([decisions[0], decisions[1]]).fold(),
      run([decisions[0], { ...decisions[1], leave: { reason: 'superseded', supersededBy: 'RIPPLE-1' } }]).fold(),
      respondingPullRequest().add('origin.judged', { id: 'SWEEP-1', value: 'worsened', note: null }).fold(),
      respondingPullRequest({ major: 'leave' }).add('origin.judged', { id: 'RIPPLE-1', value: 'existing', note: null }).fold(),
      manyMinor(),
    ];
    for (const state of states) {
      const places = placesOf(state, { fix: 'individual', ask: 'individual' });
      const view = formViewOf({ state, fixPass: 'to-come', answer: null, places, machine, engine: 'e', serial: 1, approval: null });
      for (const finding of view.findings) {
        assert.equal(finding.placement.place !== 'not-in-the-review', requestOf(finding) !== null, `${finding.finding.id} at ${finding.placement.place}`);
        // The places and the requests read one rule, `demandAsks`, so the tests of the view, which `needOf` and the counts read, are compared with it here.
        assert.equal(asksNow(finding) || contradictedNow(finding), requestOf(finding) !== null, finding.finding.id);
      }
    }
  });
});
