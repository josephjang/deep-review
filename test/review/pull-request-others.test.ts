import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { pullRequestWordTables, type PullRequestWords } from '../../src/review/pull-request-words.ts';
import { aboutStart, formOf, pullRequestRun as run, renderedOf, withSettings, writerAnswer } from '../helpers/pull-request-review.ts';
import { assessedPullRequest, decisions, originDecisions, originOfValue, respondingPullRequest } from '../helpers/review-history.ts';

// R10 to R12 of a review body that gives the status first: what the review
// did not examine, the 2 folded lists and what is the same in each review.

const en = pullRequestWordTables.en;

const includes = (text: string, part: string): void => assert.ok(text.includes(part), `${JSON.stringify(part)} in:\n${text}`);
const excludes = (text: string, part: string): void => assert.ok(!text.includes(part), `no ${JSON.stringify(part)} in:\n${text}`);
const inOrder = (text: string, parts: readonly string[]): void => {
  let from = 0;
  for (const part of parts) {
    const at = text.indexOf(part, from);
    assert.ok(at !== -1, `${JSON.stringify(part)} after ${String(from)} in:\n${text}`);
    from = at + part.length;
  }
};
/** The fold that starts with `start`, up to its end: the folds of this end of the body hold no fold of their own. */
const foldOf = (body: string, start: string): string => {
  const from = body.indexOf(start);
  assert.ok(from !== -1, `${JSON.stringify(start)} in:\n${body}`);
  return body.slice(from, body.indexOf('\n</details>', from) + '\n</details>'.length);
};
const aboutOf = (body: string, words: PullRequestWords = en): string => foldOf(body, aboutStart(words));

describe('the end of the body (R10 to R12 of the status first)', () => {
  it('puts the heading of the other parts directly after what the review did not examine, then the list for a later change, the findings left as is and the fold about the review', () => {
    // RIPPLE-1 for a later change by the setting of the existing major findings, SWEEP-1 left as outside the change.
    const body = renderedOf(respondingPullRequest({ major: 'follow-up' }, [{ ...originDecisions[0]!, origin: originOfValue('existing') }, originDecisions[1]!]).fold(), null).body;
    const examined = body.indexOf(`${en.notExaminedHeading}\n`);
    assert.ok(examined !== -1, body);
    assert.equal(body.indexOf('\n### ', examined), body.indexOf(`\n${en.othersHeading}\n`), 'no heading between them');
    inOrder(body, [
      `${en.notExaminedHeading}\n`,
      `\n\n${en.othersHeading}\n\n<details><summary>${en.laterSummary}: 1</summary>`,
      `<details><summary>${en.leftSummary}: 1</summary>`,
      aboutStart(),
      '</details>\n\nReviewed by: ',
    ]);
    assert.equal(body.split(`${en.othersHeading}\n`).length, 2, 'one heading of the other parts');
  });

  it('gives the heading of the other parts in each body, since the fold about the review is in each one, a run with no finding left as is too', () => {
    const body = formOf(run().fold()).body;
    includes(body, `${en.othersHeading}\n\n${aboutStart()}`);
    excludes(body, `<details><summary>${en.leftSummary}`);
    excludes(body, `<details><summary>${en.laterSummary}`);
  });

  it('gives the block of a finding left as is no fold of its own: the recorded decision is in view under the label of the decider', () => {
    const body = formOf(run(decisions).fold(), { ...writerAnswer(), findings: [writerAnswer().findings[0]!], left: [{ id: 'SWEEP-1', title: 'A helper repeats a parse', why: 'It sits outside the change.' }] }).body;
    const left = foldOf(body, `<details><summary>${en.leftSummary}: 1</summary>`);
    assert.equal(left.split('<details>').length, 2, `one fold:\n${left}`);
    excludes(left, `<summary>${en.recordSummary}</summary>`);
    inOrder(left, ['**Why deep-review originally left it.** It sits outside the change.', `${en.recorded.decider}:\n- ${en.groundsLabel}: The helper would edit only lines the change does not touch.`]);
  });

  it('folds what is the same in each review under a title that names its 3 parts, in this order: the roles, the counts and the findings by severity, the diagram, the meanings, then how far to trust it', () => {
    const about = aboutOf(formOf(run().fold()).body);
    inOrder(about, [
      '<details><summary>About this review: how it worked, what its words mean, how far to trust it</summary>',
      en.rolesNoticeOlder,
      '| Candidates | After merging duplicates | Refuted | Kept | Joined another finding | Findings |',
      // The counts by severity that the table of the summary gave, the critical ones apart from the major ones.
      'Findings: 2. Critical: 0. Major: 1. Minor: 1.',
      '```mermaid\nflowchart TD',
      en.verdictMeanings,
      en.severityMeanings,
      `- **${en.waitingLabel}**: ${en.needMeanings.waiting}`,
      `- **${en.needValues.answer}**: ${en.needMeanings.answer}`,
      `- **${en.needValues['accept-or-reject']}**: ${en.needMeanings['accept-or-reject']}`,
      `- **${en.needValues.choice}**: ${en.needMeanings.choice}`,
      `- **${en.needValues['new-review']}**: ${en.needMeanings['new-review']}`,
      '| Verdict | Findings |',
      'Candidates: 5. Refuted: 1.',
      en.modelNotice,
    ]);
  });

  it('takes the title, its parts and the meanings of the needs from the table of the run\'s language', () => {
    const ko = pullRequestWordTables.ko;
    const about = aboutOf(formOf(withSettings(run(), { 'review.language': 'ko' }, { 'review.language': 'repository' }).fold()).body, ko);
    includes(about, `<details><summary>${ko.aboutLabel}: ${ko.aboutParts.how}, ${ko.aboutParts.words}, ${ko.aboutParts.trust}</summary>`);
    includes(about, `- **${ko.needValues.answer}**: ${ko.needMeanings.answer}`);
    includes(ko.needMeanings.answer, `"${ko.needsHeading.slice('### '.length)}"`);
    includes(en.needMeanings.answer, `"${en.needsHeading.slice('### '.length)}"`);
  });

  it('gives what the needs mean only when a finding waits on a person, and what the grades mean only for a run with a grade of deep-review\'s', () => {
    // A plain fix and a finding left as outside the change: nothing waits on a person.
    const quiet = aboutOf(formOf(run(decisions).fold()).body);
    excludes(quiet, en.needMeanings.waiting);
    excludes(quiet, en.riskMeanings);
    const assessed = aboutOf(formOf(assessedPullRequest().fold()).body);
    inOrder(assessed, [en.severityMeanings, en.riskMeanings, '| Verdict | Findings |']);
  });
});

describe('the floor (R16 of the status first)', () => {
  it('holds the heading of the other parts and the fold about the review with the meanings that the first step takes from the full body, in each language, and stays far under the limit', () => {
    for (const language of ['en', 'ko'] as const) {
      const words = pullRequestWordTables[language];
      const state = withSettings(run(), { 'review.language': language }, { 'review.language': 'repository' }).fold();
      const form = renderedOf(state, { ...writerAnswer(), summary: 's'.repeat(70_000) });
      assert.equal(form.leftOut.body.at(-1)?.piece, 'floor');
      const { body } = form;
      inOrder(body, [
        `${words.notExaminedHeading}\n`,
        `\n\n${words.othersHeading}\n\n${aboutStart(words)}\n\n`,
        words.verdictMeanings,
        `- **${words.waitingLabel}**: ${words.needMeanings.waiting}`,
        '| CONFIRMED |',
        '</details>',
      ]);
      // Fixed texts, labels and numbers only: the floor of this run is a small part of the limit.
      assert.ok(body.length < 8_000, `${language}: ${String(body.length)}`);
    }
  });
});
