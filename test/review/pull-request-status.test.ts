import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RunState } from '../../src/checkpoint/fold.ts';
import { pullRequestWordTables } from '../../src/review/pull-request-words.ts';
import { formOf, pullRequestRun as run, renderedOf, writerAnswer } from '../helpers/pull-request-review.ts';
import { answer, assessorAnswers, assessorFails, decisions, lowRisk, originDecisions, originOfValue, respondingPullRequest, withAssessment, withWrittenForm, type History } from '../helpers/review-history.ts';

// R2 and R3 of a review body that gives the status first: the status table under the heading.

const en = pullRequestWordTables.en;

const includes = (text: string, part: string): void => assert.ok(text.includes(part), `${JSON.stringify(part)} in:\n${text}`);

/** The row of the status table: the third line after the heading. */
const rowOf = (body: string): string => {
  const lines = body.split('\n');
  assert.equal(lines[2], `| ${en.waitingLabel} | ${en.counts.fix} | ${en.counts.ask} | ${en.counts.leave} | ${en.riskGradeLabel} |`, body);
  return lines[4]!;
};
const cellsOf = (body: string): string[] => rowOf(body).split(' | ').map((cell) => cell.replace(/^\| | \|$/g, ''));

/** The state with the verdict of candidate `id` changed as `change` says. */
const withVerdict = (state: RunState, id: string, change: Record<string, unknown>): RunState => {
  const candidate = state.review!.candidates[id]!;
  return { ...state, review: { ...state.review!, candidates: { ...state.review!.candidates, [id]: { ...candidate, verdict: { ...candidate.verdict!, ...change } } } } };
};
const leftIntended = { ...decisions[0], decision: 'leave', fix: null, departure: null, leave: { reason: 'intended', supersededBy: null } };
/** RIPPLE-1, a major fix, with the origin `value`. */
const ripple = (value = 'existing'): Record<string, unknown> => ({ ...originDecisions[0]!, origin: originOfValue(value) });
/** SWEEP-1, a minor finding left as outside the change, `existing`. */
const sweepLeft = originDecisions[1]!;
/** The run of the pull request with its risk assessed as `assess` records it. */
const assessed = (assess: (history: History) => History): History => withAssessment(withWrittenForm(run()), assess);

describe('the status table under the heading (R2, R3 of the status first)', () => {
  it('gives the 5 cells in one row right under the heading, before any section', () => {
    const body = formOf(run().fold()).body;
    assert.deepEqual(body.split('\n').slice(0, 5), [
      '## deep-review\'s review of this pull request',
      '',
      '| Waiting on a person | To fix | To ask the author | Left as is | Risk of the change |',
      '|---|---|---|---|---|',
      '| 2 (an answer: 1, accept or reject: 1) | 1 (major 1) | 1 | 0 | not assessed, older run |',
    ]);
    assert.equal(body.split('\n')[5], '');
    assert.ok(body.indexOf('| 2 (an answer') < body.indexOf('\n### '), body);
  });

  it('counts in the first cell each finding by the one thing it needs, in the order of the needs, and 0 when none waits', () => {
    // An answer to a question and an accept or reject of a fix against a written rule.
    assert.equal(cellsOf(formOf(run().fold()).body)[0], '2 (an answer: 1, accept or reject: 1)');
    // A fix whose verifier left a choice to the author that deep-review did not settle.
    const choice = withVerdict(run(decisions).fold(), 'RIPPLE-1', { authorChoice: 'Parse may return null or throw on an empty file.' });
    assert.equal(cellsOf(formOf(choice).body)[0], '1 (a choice to settle: 1)');
    // A decision to leave a finding that a person's origin contradicts.
    const contradicted = respondingPullRequest({ major: 'leave' }, [ripple(), sweepLeft]).add('origin.judged', { id: 'SWEEP-1', value: 'introduced', note: null }).fold();
    assert.equal(cellsOf(renderedOf(contradicted, null).body)[0], '1 (a new review: 1)');
    // Nothing waits when each finding is left as is.
    assert.deepEqual(cellsOf(formOf(run([leftIntended, decisions[1]]).fold(), null).body).slice(0, 4), ['0', '0', '0', '2']);
  });

  it('counts the fixes by severity, which add up to the count of the cell when a finding is left as superseded by a fix', () => {
    const superseded = run([decisions[0], { ...decisions[1], leave: { reason: 'superseded', supersededBy: 'RIPPLE-1' } }]).fold();
    assert.deepEqual(cellsOf(formOf(superseded).body).slice(1, 4), ['1 (major 1)', '0', '1']);
  });

  it('counts the answered questions in the cell of the questions, and the findings for a later change in the cell of the findings left as is', () => {
    const answered = run().add('answer.recorded', answer('SWEEP-1', 1)).fold();
    // The answer leaves the need of an answer in the first cell as it enters the answered count of the third.
    assert.deepEqual([0, 2].map((cell) => cellsOf(formOf(run().fold()).body)[cell]), ['2 (an answer: 1, accept or reject: 1)', '1']);
    assert.deepEqual([0, 2].map((cell) => cellsOf(formOf(answered).body)[cell]), ['1 (accept or reject: 1)', '1 (answered: 1)']);
    const later = respondingPullRequest({ major: 'follow-up' }, [ripple(), sweepLeft]).fold();
    assert.equal(cellsOf(renderedOf(later, null).body)[3], '2 (for a later change: 1)');
  });

  it('gives the risk as the grade, with the worst case when it differs and a person\'s grade, the fixed value of a failed assessment with or without a person\'s grade, and the fixed value of an older run', () => {
    const riskOf = (state: RunState): string => cellsOf(formOf(state, writerAnswer()).body)[4]!;
    const graded = (history: History): RunState => history.add('risk.graded', { grade: 'low', note: 'readers elsewhere' }).fold();
    assert.equal(riskOf(assessed(lowRisk).fold()), 'low');
    assert.equal(riskOf(assessed(assessorAnswers()).fold()), 'medium (worst case: high)');
    assert.equal(riskOf(graded(assessed(assessorAnswers()))), 'medium (worst case: high, a person graded: low)');
    assert.equal(riskOf(graded(assessed(lowRisk))), 'low (a person graded: low)');
    assert.equal(riskOf(assessed(assessorFails).fold()), 'not assessed');
    assert.equal(riskOf(graded(assessed(assessorFails))), 'not assessed (a person graded: low)');
    assert.equal(riskOf(run().fold()), 'not assessed, older run');
  });

  it('gives below the table, in order, the counts of the demand as it stands and the notice of a run that went on into its fix pass, before the core', () => {
    const state = respondingPullRequest({ major: 'follow-up' }, [ripple(), sweepLeft]).add('origin.judged', { id: 'RIPPLE-1', value: 'introduced', note: null }).fold();
    const body = renderedOf(state, null, undefined, { fixPass: 'continued' }).body;
    const row = body.indexOf(rowOf(body));
    const current = body.indexOf(`${en.currentDemandLabels.fixNow}: 1. `);
    const continued = body.indexOf(en.continuedNotice);
    const core = body.indexOf('\n### ');
    assert.ok(row < current && current < continued && continued < core, body);
    includes(body.slice(row, core), `${rowOf(body)}\n\n${en.currentDemandLabels.fixNow}: 1. `);
  });
});
