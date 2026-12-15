import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RunState } from '../../src/checkpoint/fold.ts';
import type { PullRequestFile } from '../../src/github/pull-request.ts';
import { pullRequestWordTables } from '../../src/review/pull-request-words.ts';
import { filesWith, formOf, pullRequestRun as run, renderedOf, stepsOf, writerAnswer } from '../helpers/pull-request-review.ts';
import { answer, decisions, departure, originDecisions, originOfValue, respondingPullRequest } from '../helpers/review-history.ts';

// R5 of a review body that gives the status first: what needs a person.

const en = pullRequestWordTables.en;
const head = '2'.repeat(40);
const lineOf = (line: number): string => `[\`src/a.ts:${String(line)}\`](https://github.com/octo/parse/blob/${head}/src/a.ts#L${String(line)})`;

const includes = (text: string, part: string): void => assert.ok(text.includes(part), `${JSON.stringify(part)} in:\n${text}`);
const excludes = (text: string, part: string): void => assert.ok(!text.includes(part), `no ${JSON.stringify(part)} in:\n${text}`);
/** The section of the body under a heading, up to the next heading of its level. */
const section = (body: string, heading: string): string => {
  const from = body.indexOf(`${heading}\n`);
  assert.ok(from !== -1, `${heading} in:\n${body}`);
  const end = body.indexOf('\n### ', from + heading.length);
  return body.slice(from, end === -1 ? undefined : end);
};
const needsOf = (body: string): string => section(body, en.needsHeading);

/** The state with the verdict of candidate `id` changed as `change` says. */
const withVerdict = (state: RunState, id: string, change: Record<string, unknown>): RunState => {
  const candidate = state.review!.candidates[id]!;
  return { ...state, review: { ...state.review!, candidates: { ...state.review!.candidates, [id]: { ...candidate, verdict: { ...candidate.verdict!, ...change } } } } };
};
const choice = 'Parse may return null or throw on an empty file.';
const withChoice = (state: RunState, id = 'RIPPLE-1'): RunState => withVerdict(state, id, { authorChoice: choice });
const leftIntended = { ...decisions[0], decision: 'leave', fix: null, departure: null, leave: { reason: 'intended', supersededBy: null } };
/** The files of the pull request with only line 1 of `src/a.ts` changed, so a finding at line 4 is in the body. */
const noLine: PullRequestFile[] = [{ path: 'src/a.ts', status: 'modified', previousPath: null, patch: '@@ -1,1 +1,1 @@\n-old 1\n+new 1' }];
/** RIPPLE-1, a major fix, with the origin `value`. */
const ripple = (value = 'existing'): Record<string, unknown> => ({ ...originDecisions[0]!, origin: originOfValue(value) });
/** SWEEP-1, a minor finding left as outside the change, `existing`. */
const sweepLeft = originDecisions[1]!;

describe('what needs a person (R5 of the status first)', () => {
  it('starts each item with its kind and the name of its finding, a link only to a block in this body, then its place and where its text is', () => {
    const needs = needsOf(formOf(run().fold()).body);
    includes(needs, '- **Question: [Finding 2](#finding-2)** (text in this body). In the words of deep-review\'s decider: ');
    includes(needs, `- **Fix against a written rule: Finding 1** - ${lineOf(4)} (comment on that line). The rule says `);
    const inBody = needsOf(formOf(run().fold(), writerAnswer(), noLine).body);
    includes(inBody, `- **Fix against a written rule: [Finding 1](#finding-1)** - ${lineOf(4)} (text in this body). The rule says `);
  });

  it('adds to an item what its finding still needs when that is a choice to settle', () => {
    const accepted = withChoice(run().add('answer.recorded', answer('RIPPLE-1', 'accept')).fold());
    const needs = needsOf(formOf(accepted).body);
    includes(needs, `- **Fix against a written rule: Finding 1** - ${lineOf(4)} (comment on that line, needs a choice to settle). The rule says `);
    // The item names the need, so the line of the other findings does not name the finding again.
    excludes(needs, en.otherNeedsLabel);
    // An open departure needs to be accepted or rejected first, which the item and its command already say.
    includes(needsOf(formOf(withChoice(run().fold())).body), `- **Fix against a written rule: Finding 1** - ${lineOf(4)} (comment on that line). The rule says `);
  });

  it('names after the command each other finding that needs a person, with its need, its place and where its text is', () => {
    const fix = withChoice(run().fold(), 'SWEEP-1');
    // SWEEP-1 is the open question, so its need is the answer its item asks; a fix with a choice has no item.
    excludes(needsOf(formOf(fix).body), en.otherNeedsLabel);
    const onLine = needsOf(formOf(withChoice(run(decisions).fold())).body);
    includes(onLine, `Other findings that need a person: Finding 1 (a choice to settle, ${lineOf(4)}, comment on that line).`);
    const inBody = needsOf(formOf(withChoice(run(decisions).fold()), writerAnswer(), noLine).body);
    includes(inBody, `Other findings that need a person: [Finding 1](#finding-1) (a choice to settle, ${lineOf(4)}, text in this body).`);
    const asIs = needsOf(formOf(withChoice(run([leftIntended, decisions[1]]).fold())).body);
    includes(asIs, `Other findings that need a person: [Finding 1](#finding-1) (a choice to settle, ${lineOf(4)}, text in the fold of the findings left as is).`);
    const later = needsOf(renderedOf(withChoice(respondingPullRequest({ major: 'follow-up' }, [ripple(), sweepLeft]).fold()), null).body);
    includes(later, `Other findings that need a person: [Finding 1](#finding-1) (a choice to settle, ${lineOf(4)}, text in the fold of the findings for a later change).`);
    const contradicted = needsOf(renderedOf(respondingPullRequest({ major: 'leave' }, [ripple(), sweepLeft]).add('origin.judged', { id: 'SWEEP-1', value: 'introduced', note: null }).fold(), null).body);
    includes(contradicted, 'Other findings that need a person: [Finding 2](#finding-2) (a new review, text in the fold of the findings left as is).');
  });

  it('puts the line of the other findings after the items and the command, or as the fourth fact of the line that says nothing waits for an answer', () => {
    // RIPPLE-1 departs from a written rule; SWEEP-1, left as is, has a choice no one settled.
    const items = needsOf(formOf(withChoice(run([{ ...decisions[0], departure }, decisions[1]]).fold(), 'SWEEP-1')).body);
    const item = items.indexOf('- **Fix against a written rule: Finding 1**');
    const command = items.indexOf('Command: ');
    const other = items.indexOf('Other findings that need a person: [Finding 2](#finding-2) (a choice to settle, text in the fold of the findings left as is).');
    assert.ok(item !== -1 && item < command && command < other, items);
    assert.equal(needsOf(formOf(withChoice(run([leftIntended, decisions[1]]).fold())).body), `${en.needsHeading}\n\nQuestions: none. Fixes against a written rule: none. Reasons to look: not judged for this run. Other findings that need a person: [Finding 1](#finding-1) (a choice to settle, ${lineOf(4)}, text in the fold of the findings left as is).\n`);
  });

  it('gives the notice of how to answer in its form for a fix pass to come and for a run that went on into its fix pass', () => {
    includes(needsOf(formOf(run().fold()).body), `${en.bodyAnswerNotices['to-come']} Command: \`deep-review answer --run run-1 --finding <n>\`.`);
    const continued = needsOf(formOf(run().fold(), writerAnswer(), filesWith(), { fixPass: 'continued' }).body);
    includes(continued, `${en.bodyAnswerNotices.continued} Command: `);
    excludes(continued, en.answerNotices.continued);
  });

  it('gives the count of the other findings that need a person in the shortest form, and no line when there is none', () => {
    const floorOf = (state: RunState): string => {
      const form = renderedOf(state, { ...writerAnswer(), summary: 's'.repeat(70_000) });
      assert.equal(stepsOf(form).at(-1), 'floor');
      return needsOf(form.body);
    };
    includes(floorOf(withChoice(run(decisions).fold())), `\n\n${en.otherNeedsLabel}: 1.\n`);
    excludes(floorOf(run(decisions).fold()), en.otherNeedsLabel);
    // An accepted departure with a choice no one settled has an item in the full body that names its need; the floor lists no item, so its count names it.
    const accepted = withChoice(run().add('answer.recorded', answer('RIPPLE-1', 'accept')).add('answer.recorded', answer('SWEEP-1', 1)).fold());
    includes(floorOf(accepted), `\n\n${en.otherNeedsLabel}: 1.\n`);
  });
});
