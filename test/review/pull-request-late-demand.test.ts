import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { pullRequestWordTables } from '../../src/review/pull-request-words.ts';
import { formOf, pullRequestRun as run, renderedOf, stepsOf, writerAnswer } from '../helpers/pull-request-review.ts';
import { answer, askDecision, decisions, originDecisions, originOfValue, respondingPullRequest } from '../helpers/review-history.ts';

// R1 of the consistency fixes of the review on a pull request: what the body says of a finding whose demand changed after the writer wrote.

const en = pullRequestWordTables.en;

const includes = (text: string, part: string): void => assert.ok(text.includes(part), `${JSON.stringify(part)} in:\n${text}`);
const excludes = (text: string, part: string): void => assert.ok(!text.includes(part), `no ${JSON.stringify(part)} in:\n${text}`);

/** RIPPLE-1, a major fix, with the origin `existing`. */
const rippleExisting = { ...originDecisions[0]!, origin: originOfValue('existing') };
/** SWEEP-1 as a minor fix with the origin `introduced`. */
const sweepFix = { ...originDecisions[1]!, decision: 'fix', fix: originDecisions[0]!.fix, leave: null, origin: originOfValue('introduced') };

/** The short line of Finding 2 in the fold of the minor findings. */
const rowOf = (body: string): string => {
  const row = body.split('\n').find((line) => line.startsWith('- **[Finding 2](#finding-2)** (minor,'));
  assert.ok(row !== undefined, body);
  return row;
};

describe('the counts of the demand as it stands after an answer (R1 of the consistency fixes)', () => {
  /** Two questions, RIPPLE-1 answered with option `given` after the writer wrote, SWEEP-1 still open. */
  const answered = (given: number): string => formOf(run([askDecision('RIPPLE-1', false), askDecision('SWEEP-1', false)]).add('answer.recorded', answer('RIPPLE-1', given)).fold(), null).body;

  it('count an answer that keeps the code as nothing to fix, the question still open as open, and give the command, as the notice reads the same question', () => {
    const body = answered(0);
    includes(body, `${en.currentDemandLabels.fixNow}: 0. ${en.currentDemandLabels.openQuestions}: 1. ${en.currentDemandLabels.needsNewReview}: 0.\n`);
    includes(body, en.nextNotices['to-come']);
    excludes(body, en.nextNotices.nothing);
  });

  it('count an answer that edits the code as a fix now, beside the question still open', () => {
    includes(answered(1), `${en.currentDemandLabels.fixNow}: 1. ${en.currentDemandLabels.openQuestions}: 1. ${en.currentDemandLabels.needsNewReview}: 0.\n`);
  });
});

describe('the short lines of the minor findings after an answer or an origin of a person', () => {
  it('give a minor fix that an origin lets a setting leave as left as is, beside the notice that nothing needs to change', () => {
    const history = respondingPullRequest({ major: 'leave', minor: 'leave' }, [rippleExisting, sweepFix]);
    const after = renderedOf(history.add('origin.judged', { id: 'SWEEP-1', value: 'existing', note: null }).fold(), null);
    includes(after.body, en.nextNotices.nothing);
    includes(rowOf(after.body), `${en.currentStatusLabel}: ${en.statusValues.left}): `);
    excludes(rowOf(renderedOf(respondingPullRequest({ major: 'leave', minor: 'leave' }, [rippleExisting, sweepFix]).fold(), null).body), `${en.currentStatusLabel}: `);
  });

  it('give a minor question answered with an option that keeps the code as left as is, one answered with an edit as to fix, and one not answered no status', () => {
    const asked = (): ReturnType<typeof run> => run([decisions[0], askDecision('SWEEP-1', false)]);
    includes(rowOf(formOf(asked().add('answer.recorded', answer('SWEEP-1', 0)).fold(), null).body), `${en.currentStatusLabel}: ${en.statusValues.left}): `);
    includes(rowOf(formOf(asked().add('answer.recorded', answer('SWEEP-1', 1)).fold(), null).body), `${en.currentStatusLabel}: ${en.statusValues.planned}): `);
    excludes(rowOf(formOf(asked().fold(), null).body), `${en.currentStatusLabel}: `);
  });
});

describe('shortening a long body with a critical or major finding that asks late', () => {
  it('drops an ordinary left finding before a late-asking major finding so links in the summary and major findings stay live', () => {
    const history = respondingPullRequest({ major: 'follow-up' }, [rippleExisting, originDecisions[1]!]).add('origin.judged', { id: 'RIPPLE-1', value: 'introduced', note: null });
    const left = [
      { id: 'RIPPLE-1', title: 'parse() reads the null before any guard.', why: 'Left for a later change when written.' },
      { id: 'SWEEP-1', title: 'Minor outside finding.', why: 'w'.repeat(58_000) },
    ];
    const form = renderedOf(history.fold(), { ...writerAnswer(), findings: [], left });
    assert.ok(stepsOf(form).includes('left:SWEEP-1'), `expected left:SWEEP-1 in ${stepsOf(form).join(', ')}`);
    assert.ok(!stepsOf(form).includes('left:RIPPLE-1'), `expected RIPPLE-1 kept in ${stepsOf(form).join(', ')}`);
    includes(form.body, `${en.currentDemandLabels.changedByOrigin}: [Finding 1](#finding-1).`);
    includes(form.body, `${en.lateMajorLabel}: [Finding 1](#finding-1).`);
    includes(form.body, '<a id="finding-1"></a>');
  });

  it('links a superseded major finding promoted late under lateMajorLabel without double-counting To fix now', () => {
    const majorSuperseded = { ...originDecisions[1]!, id: 'RIPPLE-1', leave: { reason: 'superseded', supersededBy: 'SWEEP-1' }, origin: originOfValue('existing') };
    const minorSuperseder = { ...sweepFix, origin: originOfValue('existing') };
    const history = respondingPullRequest({ major: 'follow-up', minor: 'follow-up' }, [majorSuperseded, minorSuperseder]);
    const before = renderedOf(history.fold(), null);
    includes(before.body, en.noMajor);
    excludes(before.body, en.lateMajorLabel);
    const after = renderedOf(history.add('origin.judged', { id: 'RIPPLE-1', value: 'introduced', note: null }).fold(), null);
    includes(after.body, `${en.currentDemandLabels.fixNow}: 1. ${en.currentDemandLabels.openQuestions}: 0. ${en.currentDemandLabels.needsNewReview}: 0.`);
    includes(after.body, `${en.noMajorDecided} ${en.lateMajorLabel}: [Finding 1](#finding-1).`);
    excludes(after.body, en.noMajor);
  });
});
