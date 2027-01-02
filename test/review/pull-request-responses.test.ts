import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import type { RunState } from '../../src/checkpoint/fold.ts';
import { EvidenceStore } from '../../src/evidence/store.ts';
import { approvalOf, type ApprovalOutcome } from '../../src/review/approval.ts';
import type { PullRequestFile } from '../../src/github/pull-request.ts';
import { maxPostedLength, type PullRequestForm } from '../../src/review/pull-request-form.ts';
import { pullRequestWordTables, type PullRequestWords } from '../../src/review/pull-request-words.ts';
import { writerTask, type WriterTaskInput } from '../../src/review/writer-task.ts';
import { withVerdicts, type CandidateVerdict } from '../helpers/merged-verdicts.ts';
import { korean, renderedOf, reranked, statesOf, stepsOf, writerAnswer } from '../helpers/pull-request-review.ts';
import { answer, askDecision, carriedEntry, departure, originDecisions, originOfValue, respondingPullRequest, withCarried, withMergedConfirmed, type History } from '../helpers/review-history.ts';

// R12 to R15 and R18 to R20 of what a review asks: the review on a pull request.

const en = pullRequestWordTables.en;
const ko = pullRequestWordTables.ko;

const includes = (text: string, part: string): void => assert.ok(text.includes(part), `${JSON.stringify(part)} in:\n${text}`);
const excludes = (text: string, part: string): void => assert.ok(!text.includes(part), `no ${JSON.stringify(part)} in:\n${text}`);

/** RIPPLE-1, a major fix, with the origin `value`. */
const ripple = (value = 'existing'): Record<string, unknown> => ({ ...originDecisions[0]!, origin: originOfValue(value) });
/** SWEEP-1, a minor finding left as outside the change, `existing`. */
const sweepLeft = originDecisions[1]!;
/** SWEEP-1 as a minor fix with the origin `value`. */
const sweepFix = (value = 'existing'): Record<string, unknown> => ({ ...sweepLeft, decision: 'fix', fix: originDecisions[0]!.fix, leave: null, origin: originOfValue(value) });

/** The files of the pull request with only line 1 of `src/a.ts` changed, so every finding that acts is in full in the body. */
const noLine: PullRequestFile[] = [{ path: 'src/a.ts', status: 'modified', previousPath: null, patch: '@@ -1,1 +1,1 @@\n-old 1\n+new 1' }];

/** The text of `body` from the heading `from` to the next heading of its level, or to its end; from the start of a fold `from` to its end. */
const sectionOf = (body: string, from: string): string => {
  const fold = from.startsWith('<details>');
  const start = body.indexOf(fold ? from : `${from}\n`);
  assert.ok(start >= 0, `${JSON.stringify(from)} in:\n${body}`);
  const next = fold ? body.indexOf('\n</details>', start) : body.indexOf('\n### ', start + from.length);
  return body.slice(start, next < 0 ? undefined : next);
};

/** The start of the fold of the list for a later change and of the findings left as is, before their count (R11 of the review body that gives the status first). */
const laterFold = (words: PullRequestWords = en): string => `<details><summary>${words.laterSummary}: `;
const leftFold = (words: PullRequestWords = en): string => `<details><summary>${words.leftSummary}: `;

/** The approval decision of `state` under `policy`, posted by `acme-review-bot`. */
const decisionOf = (state: RunState, policy = 'clean'): ApprovalOutcome => approvalOf({ reviewed: state, run: state, policy: { policy: policy as 'clean', layer: 'repository' }, author: 'octo-author', readAccount: () => 'acme-review-bot' });

/** Where `form` places finding `number`: in a comment of its own, or in the section of the body whose heading `headings` names first. */
const placeOf = (form: PullRequestForm, number: number, headings: readonly string[]): string => {
  if (form.comments.some((comment) => comment.body.startsWith(`**${en.findingLabel} ${String(number)} (`))) return 'comment';
  return headings.find((heading) => form.body.includes(heading) && sectionOf(form.body, heading).includes(`<a id="finding-${String(number)}"></a>`)) ?? 'none';
};
const headings = [laterFold(), leftFold(), en.outsideHeading];

describe('the findings a setting leaves, in the review on a pull request (R12 to R14, R18)', () => {
  it('lists a finding for a later change in a section of its own before the findings left as is, and gives the setting, its layer, the origin, who recorded it and the basis', () => {
    const body = renderedOf(respondingPullRequest({ major: 'follow-up', minor: 'leave' }, [ripple(), sweepFix()]).fold(), null).body;
    assert.ok(body.indexOf(laterFold()) < body.indexOf(leftFold()), body);
    const later = sectionOf(body, laterFold());
    includes(later, `<details><summary>${en.laterSummary}: 1</summary>`);
    includes(later, '<a id="finding-1"></a>');
    includes(later, `${en.settingNotices['follow-up']} Setting: \`findings.existing.major\` = \`follow-up\`. Set by: the repository's file. Origin: \`existing\`. Recorded by: deep-review. Basis: In the words of deep-review's decider: Compared the base with the head at src/a.ts:4 (existing).`);
    excludes(later, 'finding-2');
    const left = sectionOf(body, leftFold());
    includes(left, '<a id="finding-2"></a>');
    includes(left, `${en.settingNotices.leave} Setting: \`findings.existing.minor\` = \`leave\`.`);
    assert.match(en.settingNotices.leave, /does not ask this change to correct this defect/);
    for (const notice of Object.values(en.settingNotices)) assert.doesNotMatch(notice, /not real|not important/);
  });

  it('gives no origin and no setting for a finding no setting leaves, so a review with act for each severity does not change (R18)', () => {
    const acting = renderedOf(respondingPullRequest({}, [ripple(), sweepLeft]).fold(), null).body;
    excludes(acting, laterFold());
    for (const notice of Object.values(en.settingNotices)) excludes(acting, notice);
    excludes(acting, 'Origin: `');
    const mixed = renderedOf(respondingPullRequest({ minor: 'leave' }, [ripple('introduced'), sweepFix()]).fold(), writerAnswer(), noLine).body;
    excludes(sectionOf(mixed, en.findingsHeading), 'Origin: `');
  });

  it('lists a finding the decider left as outside the change for a later change when its response is follow-up', () => {
    const body = renderedOf(respondingPullRequest({ minor: 'follow-up' }, [ripple('introduced'), sweepLeft]).fold(), null).body;
    const later = sectionOf(body, laterFold());
    includes(later, '<a id="finding-2"></a>');
    includes(later, `${en.settingNotices['follow-up']} Setting: \`findings.existing.minor\` = \`follow-up\`.`);
    excludes(body, leftFold());
  });

  it('names the earlier finding, its run and the reason of the match for a carried origin', () => {
    const match = { 'RIPPLE-1': { run: 'run-0', finding: 'RIPPLE-1', reason: 'the same read of the null' } };
    const state = withCarried(respondingPullRequest({ major: 'follow-up' }, [ripple('introduced'), sweepLeft]), [carriedEntry('run-0', 'RIPPLE-1', 'existing')], match).fold();
    const later = sectionOf(renderedOf(state, null).body, laterFold());
    includes(later, 'Origin: `existing`. Recorded by: a person, in an earlier run. Earlier judgment: Finding 1, Run `run-0`. Why it matches: In the words of deep-review\'s decider: The same read of the null. Basis: In the words of deep-review\'s decider: Compared the base with the head at src/a.ts:4 (introduced).');
  });

  it('gives the note of an added line below the notice', () => {
    const body = renderedOf(respondingPullRequest({ major: 'follow-up' }, [ripple(), sweepLeft], 'clean', undefined, ['RIPPLE-1']).fold(), null).body;
    includes(sectionOf(body, laterFold()), `(existing).\n\n${en.addedLineNotice}`);
    excludes(renderedOf(respondingPullRequest({ major: 'follow-up' }, [ripple(), sweepLeft]).fold(), null).body, en.addedLineNotice);
  });

  it('takes the heading, the notices and the labels from the Korean table', () => {
    const body = renderedOf(korean(respondingPullRequest({ major: 'follow-up', minor: 'leave' }, [ripple(), sweepFix()], 'clean', undefined, ['RIPPLE-1'])).fold(), null).body;
    const later = sectionOf(body, laterFold(ko));
    includes(later, `<details><summary>${ko.laterSummary}: 1</summary>`);
    includes(later, `${ko.settingNotices['follow-up']} ${ko.settingLabel}: \`findings.existing.major\` = \`follow-up\`. ${ko.setByLabel}: ${ko.layers.repository}. ${ko.originLabel}: \`existing\`. ${ko.originByLabel}: ${ko.originBy.decider}.`);
    includes(later, ko.addedLineNotice);
    includes(body, `${ko.settingNotices.leave} ${ko.settingLabel}: \`findings.existing.minor\` = \`leave\`.`);
    excludes(body, laterFold());
  });

  it('keeps the question and the options of an ask a setting leaves in its record, with no notice that the fix pass applies its words and no command to answer it', () => {
    const ask = { ...askDecision('SWEEP-1', false), settled: [], origin: originOfValue('existing') };
    const answer = { ...writerAnswer(), findings: [writerAnswer().findings[0]!], left: [{ id: 'SWEEP-1', title: 'Whether parse accepts an empty input', why: 'A setting leaves it.' }] };
    const body = renderedOf(respondingPullRequest({ minor: 'leave' }, [ripple('introduced'), ask]).fold(), answer, noLine).body;
    const left = sectionOf(body, leftFold());
    includes(left, `- ${en.questionRecordLabel}: Should parse accept an empty input?\n- ${en.optionLabel} 1: Keep accepting it.`);
    includes(left, `${en.optionLabel} 2: Accept it and return an empty result.`);
    excludes(left, en.recordNotice);
    excludes(body, '--option');
    includes(sectionOf(body, '### What needs a person'), 'Questions: none.');
  });

  it('keeps the departure the decider planned in the record of a fix a setting leaves, with no command to accept or reject it', () => {
    const departing = { ...sweepFix('existing'), departure };
    const answer = { ...writerAnswer(), findings: [writerAnswer().findings[0]!], left: [{ id: 'SWEEP-1', title: 'Whether parse guards the null', why: 'A setting leaves it.' }] };
    const body = renderedOf(respondingPullRequest({ minor: 'leave' }, [ripple('introduced'), departing]).fold(), answer, noLine).body;
    const left = sectionOf(body, leftFold());
    includes(left, `- ${en.ruleLabel}: parse throws on a null input.\n- ${en.sourceLabel}: docs/parse.md.\n- ${en.factLabel}: Every caller passes the null on an empty input.`);
    excludes(left, en.departureLabel);
    excludes(body, '--accept');
    excludes(body, '--reject');
    includes(sectionOf(body, '### What needs a person'), 'Fixes against a written rule: none.');
  });
});

describe('a body that does not fit, with findings for a later change (R12)', () => {
  it('leaves the list out first with the findings left as is, and the floor gives its count', () => {
    const state = respondingPullRequest({ major: 'follow-up' }, [ripple(), sweepFix('introduced')]).fold();
    const said = writerAnswer();
    const padded = (pad: number) => ({ ...said, findings: [said.findings[0]!, { ...(said.findings[0] as object), id: 'SWEEP-1', problem: 'q'.repeat(pad) }] }) as typeof said;
    const cut = renderedOf(state, padded(70_000));
    assert.ok(stepsOf(cut).includes('left:RIPPLE-1'), stepsOf(cut).join(', '));
    // With its one finding taken, the list is one line of its name and count, with no fold (R11 of the status first).
    includes(cut.body, `\n${en.laterSummary}: 1. ${en.laterCut}\n`);
    excludes(cut.body, laterFold());
    const floor = renderedOf(state, { ...padded(70_000), summary: 's'.repeat(70_000) });
    assert.equal(stepsOf(floor).at(-1), 'floor');
    includes(floor.body, `(${en.statusWords.later}: 1)`);
  });
});

describe('an origin a person records after the writer wrote (R2, R19, R20)', () => {
  it('says a setting now leaves a finding, and a finding that R8 tied to it says so and names it, and no finding moves', () => {
    const superseded = { ...sweepLeft, leave: { reason: 'superseded', supersededBy: 'RIPPLE-1' }, origin: originOfValue('introduced') };
    const history = (): History => respondingPullRequest({ major: 'follow-up', minor: 'follow-up' }, [ripple(), superseded]);
    const before = renderedOf(history().fold());
    const judged = history().add('origin.judged', { id: 'SWEEP-1', value: 'existing', note: 'the base has it' }).fold();
    const after = renderedOf(judged);
    for (const number of [1, 2]) assert.equal(placeOf(after, number, headings), placeOf(before, number, headings), `finding ${String(number)}`);
    const comment = after.comments.find((given) => given.body.startsWith(`**${en.findingLabel} 1 (`))!.body;
    includes(comment, `${en.lateOriginNotices.left} ${en.tiedOriginLabel}: [Finding 2](#finding-2).`);
    const left = sectionOf(after.body, leftFold());
    assert.match(left, new RegExp(`${escaped(en.lateOriginNotices.left)} ${en.lateOriginLabel}: \`existing\`\\. ${en.recordedOnLabel}: [^.]+\\.\\d+Z\\. Note: The base has it\\.`));
    excludes(before.body, en.lateOriginNotices.left);
    assert.ok(!before.comments.some((given) => given.body.includes(en.lateOriginNotices.left)));
  });

  it('keeps the question and the planned departure in the record when a person\'s origin lets a setting leave them, and gives no command to answer either', () => {
    const judged = (decision: Record<string, unknown>): string => {
      const after = renderedOf(respondingPullRequest({ major: 'leave' }, [decision, sweepLeft]).add('origin.judged', { id: 'RIPPLE-1', value: 'existing', note: null }).fold(), null);
      return [after.body, ...after.comments.map((given) => given.body)].join('\n');
    };
    const asked = judged({ ...askDecision('RIPPLE-1', true), settled: [], origin: originOfValue('introduced') });
    includes(asked, `- ${en.questionRecordLabel}: Should parse accept an empty input?\n- ${en.optionLabel} 1: Reject it with an error.`);
    includes(asked, en.lateOriginNotices.left);
    excludes(asked, '--option');
    const departing = judged({ ...ripple('introduced'), departure });
    includes(departing, `- ${en.ruleLabel}: parse throws on a null input.\n- ${en.sourceLabel}: docs/parse.md.\n- ${en.factLabel}: Every caller passes the null on an empty input.`);
    includes(departing, en.lateOriginNotices.left);
    excludes(departing, '--accept');
    excludes(departing, '--reject');
  });

  it('says the review now asks for a finding a setting left, which stays in the list for a later change', () => {
    const after = renderedOf(respondingPullRequest({ major: 'follow-up' }, [ripple(), sweepLeft]).add('origin.judged', { id: 'RIPPLE-1', value: 'introduced', note: null }).fold(), null);
    assert.equal(placeOf(after, 1, headings), laterFold());
    assert.match(sectionOf(after.body, laterFold()), new RegExp(`${escaped(en.lateOriginNotices.asked)} ${en.lateOriginLabel}: \`introduced\`\\. ${en.recordedOnLabel}: [^ ]+Z\\.\n`));
  });

  it('gives no notice of an origin below a finding the review asks for again because a person answered the fix that removes it (R8, R9)', () => {
    const superseded = { ...sweepLeft, leave: { reason: 'superseded', supersededBy: 'RIPPLE-1' } };
    const history = (): History => respondingPullRequest({ major: 'leave', minor: 'leave' }, [{ ...ripple(), departure }, superseded]);
    const answered = history().add('answer.recorded', answer('RIPPLE-1', 'accept'));
    // An origin of a person that does not change what the setting reads does not make the answer's change the origin's.
    const judged = history().add('origin.judged', { id: 'SWEEP-1', value: 'existing', note: null }).add('answer.recorded', answer('RIPPLE-1', 'accept'));
    for (const state of [answered.fold(), judged.fold()]) {
      const after = renderedOf(state, null);
      for (const notice of Object.values(en.lateOriginNotices)) {
        excludes(after.body, notice);
        assert.ok(!after.comments.some((given) => given.body.includes(notice)), notice);
      }
    }
  });

  it('says a decision no longer applies when the origin contradicts it, and the finding stays left as is', () => {
    const after = renderedOf(respondingPullRequest({}, originDecisions).add('origin.judged', { id: 'SWEEP-1', value: 'introduced', note: null }).fold(), null);
    assert.equal(placeOf(after, 2, headings), leftFold());
    includes(sectionOf(after.body, leftFold()), `${en.lateOriginNotices.contradicted} ${en.lateOriginLabel}: \`introduced\`.`);
    assert.match(ko.lateOriginNotices.contradicted, /\S/);
  });
});

describe('the next step after an origin a person records after the writer wrote (R1 of the consistency fixes of the review on a pull request)', () => {
  const summary = (form: PullRequestForm): string => sectionOf(form.body, en.findingsHeading);
  const status = (form: PullRequestForm): string => sectionOf(form.body, en.heading);
  const areas = summary;
  /** RIPPLE-1, left for a later change as decided, which a person's origin `introduced` makes a fix. */
  const promoted = (): History => respondingPullRequest({ major: 'follow-up' }, [ripple(), sweepLeft]).add('origin.judged', { id: 'RIPPLE-1', value: 'introduced', note: null });

  it('counts the demand as it stands below the status table, links the finding the origin changed and gives the command that applies the fixes in the summary, and the major findings link it, with no approval', () => {
    const state = promoted().fold();
    const after = renderedOf(state, null, undefined, { approval: decisionOf(state) });
    assert.equal(placeOf(after, 1, headings), laterFold());
    includes(after.body, 'Approval: not given.');
    includes(status(after), `${en.currentDemandLabels.fixNow}: 1. ${en.currentDemandLabels.openQuestions}: 0. ${en.currentDemandLabels.needsNewReview}: 0. ${en.currentDemandLabels.changedByOrigin}: [Finding 1](#finding-1).`);
    const given = summary(after);
    includes(given, `${en.nextNotices['to-come']} ${en.fixCommandLabel}: \`deep-review review --pr 42 --fix\`.`);
    excludes(given, en.nextNotices.nothing);
    excludes(given, en.contradictedNextNotice);
    assert.ok(after.body.indexOf(en.currentDemandLabels.fixNow) < after.body.indexOf(en.nextNotices['to-come']), after.body);
    includes(areas(after), `${en.noMajorDecided} ${en.lateMajorLabel}: [Finding 1](#finding-1).`);
    excludes(areas(after), en.noMajor);
    const before = renderedOf(respondingPullRequest({ major: 'follow-up' }, [ripple(), sweepLeft]).fold(), null);
    excludes(before.body, en.currentDemandLabels.fixNow);
    includes(summary(before), en.nextNotices.nothing);
    includes(areas(before), en.noMajor);
  });

  it('links a promoted major finding after the areas when another critical finding acts', () => {
    const history = reranked(respondingPullRequest({ major: 'follow-up' }, [ripple(), sweepFix('introduced')]), (finding) => (finding.id === 'SWEEP-1' ? { ...finding, severity: 'critical' } : finding));
    const after = renderedOf(history.add('origin.judged', { id: 'RIPPLE-1', value: 'introduced', note: null }).fold(), null);
    const given = areas(after);
    includes(given, '- **[Finding 1](#finding-1)** (critical, fix');
    includes(given, `${en.lateMajorLabel}: [Finding 2](#finding-2).`);
    excludes(given, en.noMajorDecided);
    includes(status(after), `${en.currentDemandLabels.fixNow}: 2.`);
  });

  it('gives the notice that nothing needs to change and no command when an origin lets a setting leave the one fix, and the line of the finding says it is left as is', () => {
    const history = respondingPullRequest({ major: 'follow-up' }, [ripple('introduced'), sweepLeft]).add('origin.judged', { id: 'RIPPLE-1', value: 'existing', note: null });
    const after = renderedOf(history.fold(), null, noLine);
    includes(status(after), `${en.currentDemandLabels.fixNow}: 0. ${en.currentDemandLabels.openQuestions}: 0. ${en.currentDemandLabels.needsNewReview}: 0. ${en.currentDemandLabels.changedByOrigin}: [Finding 1](#finding-1).`);
    includes(summary(after), en.nextNotices.nothing);
    excludes(status(after), '--fix');
    excludes(summary(after), '--fix');
    includes(areas(after), `${en.currentStatusLabel}: ${en.statusValues.left}): `);
    excludes(areas(renderedOf(respondingPullRequest({ major: 'follow-up' }, [ripple('introduced'), sweepLeft]).fold(), null, noLine)), `${en.currentStatusLabel}: `);
  });

  it('says a contradicted decision needs a new review and gives no --fix command, alone, beside another fix and on a run that went on into its fix pass', () => {
    const alone = renderedOf(respondingPullRequest({ major: 'leave' }, [ripple(), sweepLeft]).add('origin.judged', { id: 'SWEEP-1', value: 'introduced', note: null }).fold(), null);
    includes(status(alone), `${en.currentDemandLabels.fixNow}: 0. ${en.currentDemandLabels.openQuestions}: 0. ${en.currentDemandLabels.needsNewReview}: 1. ${en.currentDemandLabels.changedByOrigin}: [Finding 2](#finding-2).`);
    includes(summary(alone), en.contradictedNextNotice);
    excludes(summary(alone), en.nextNotices.nothing);
    excludes(summary(alone), '--fix');
    assert.doesNotMatch(en.contradictedNextNotice, /--fix/);
    assert.doesNotMatch(ko.contradictedNextNotice, /--fix/);
    const state = respondingPullRequest({}, originDecisions).add('origin.judged', { id: 'SWEEP-1', value: 'introduced', note: null }).fold();
    const mixed = summary(renderedOf(state, null));
    includes(mixed, `${en.nextNotices['to-come']} ${en.fixCommandLabel}: `);
    includes(mixed, en.contradictedNextNotice);
    const continued = summary(renderedOf(state, null, undefined, { fixPass: 'continued' }));
    includes(continued, en.nextNotices.continued);
    includes(continued, en.contradictedNextNotice);
    excludes(continued, '--fix');
  });

  it('links a contradicted major finding from the major findings', () => {
    const history = reranked(respondingPullRequest({ major: 'leave' }, [ripple(), sweepLeft]), (finding) => (finding.id === 'SWEEP-1' ? { ...finding, severity: 'major' } : finding));
    const after = renderedOf(history.add('origin.judged', { id: 'SWEEP-1', value: 'introduced', note: null }).fold(), null);
    includes(areas(after), `${en.noMajorDecided} ${en.lateMajorLabel}: [Finding 2](#finding-2).`);
  });

  it('links a major fix an answer brought back under a label that names an answer or an origin, notes in its block that the answer lifted the setting, and links no origin change in the summary', () => {
    const before = (): History => respondingPullRequest({ major: 'leave', minor: 'leave' }, [{ ...ripple(), departure }, sweepLeft]);
    const unanswered = renderedOf(before().fold(), null);
    excludes(unanswered.body, en.lateAnswerSettingNotice);
    const after = renderedOf(before().add('answer.recorded', answer('RIPPLE-1', 'accept')).fold(), null);
    includes(areas(after), `${en.noMajorDecided} ${en.lateMajorLabel}: [Finding 1](#finding-1).`);
    includes(status(after), `${en.currentDemandLabels.fixNow}: 1. ${en.currentDemandLabels.openQuestions}: 0. ${en.currentDemandLabels.needsNewReview}: 0.\n`);
    excludes(after.body, en.currentDemandLabels.changedByOrigin);
    includes(after.body, `${en.lateAnswerSettingNotice} ${en.answeredOnLabel}: `);
    const afterKo = renderedOf(korean(before()).add('answer.recorded', answer('RIPPLE-1', 'accept')).fold(), null);
    includes(afterKo.body, `${ko.lateAnswerSettingNotice} ${ko.answeredOnLabel}: `);
    assert.deepEqual([en.lateMajorLabel, ko.lateMajorLabel], ['Critical or major findings asking after a recorded answer or origin', '기록된 답변이나 발생 시점으로 새로 요구하는 critical 또는 major 지적 사항']);
  });

  it('keeps the floor bounded: the counts of the demand as it stands, and no link', () => {
    const floor = renderedOf(promoted().fold(), { ...writerAnswer(), summary: 's'.repeat(70_000) });
    assert.equal(stepsOf(floor).at(-1), 'floor');
    includes(floor.body, `${en.currentDemandLabels.fixNow}: 1. ${en.currentDemandLabels.openQuestions}: 0. ${en.currentDemandLabels.needsNewReview}: 0.\n`);
    excludes(floor.body, en.currentDemandLabels.changedByOrigin);
    includes(floor.body, en.nextNotices['to-come']);
  });

  it('labels the Korean left list by its original demand when an origin restores a required fix', () => {
    const history = korean(withMergedConfirmed(respondingPullRequest({ major: 'leave' }, [ripple(), sweepLeft])));
    const initial = history.fold();
    const before = renderedOf(initial, null, undefined, { approval: decisionOf(initial) });
    includes(before.body, '결정 작업자가 그대로 두기로 한 지적 사항: 1 (minor 1).');
    const corrected = history.add('origin.judged', { id: 'RIPPLE-1', value: 'introduced', note: null }).fold();
    const after = renderedOf(corrected, null);
    const restored = sectionOf(after.body, `<details><summary>${ko.leftSummary}: 2</summary>`);
    includes(restored, '**지적 사항 1 (major, 수정 필요)**');
    includes(restored, '현재 상태: 수정 예정.');
    for (const form of [after, before]) {
      includes(form.body, '<details><summary>처음에 그대로 둔 지적 사항: 2</summary>');
      excludes(form.body, '수정이 불필요한 지적 사항');
      assert.equal(form.comments.length, 0);
    }
    const writer = { ...writerAnswer(), findings: [], left: [{ id: 'RIPPLE-1', title: 'The empty input', why: 'A setting leaves this.' }] };
    const written = sectionOf(renderedOf(corrected, writer).body, leftFold(ko));
    includes(written, '현재 상태: 수정 예정.');
    includes(written, '**처음에 그대로 둔 이유.** A setting leaves this.');
    excludes(written, '수정이 불필요한 이유');
  });

  it('names a fix that an origin restores before the post in the list of the fixes CONFIRMED in part, and keeps the list of those on a PLAUSIBLE verdict as decided (R8 of the unconfirmed part of a merged finding)', () => {
    const labels = [en.plausibleFixesLabel, en.inPartFixesLabel];
    const initial = respondingPullRequest({ major: 'leave' }, [ripple(), sweepLeft]).fold();
    /** What each place says of the fixes on a verdict that is not CONFIRMED in full: where a person should look, the approval block, and the reasons to look of the floor. */
    const placesOf = (primary: CandidateVerdict, origin: string | null, decided = 'existing'): string[][] => {
      const history = respondingPullRequest({ major: 'leave' }, [ripple(decided), sweepLeft]);
      if (origin !== null) history.add('origin.judged', { id: 'RIPPLE-1', value: origin, note: null });
      const state = withVerdicts(history.fold(), { 'RIPPLE-1': primary, 'SWEEP-2': 'fact' });
      // The approval of the run before the origin, since a major fix takes the approval away: the block reads its reasons to look from the run as it stands.
      const full = renderedOf(state, null, undefined, { approval: decisionOf(initial) });
      const floor = renderedOf(state, { ...writerAnswer(), summary: 's'.repeat(70_000) });
      assert.equal(stepsOf(floor).at(-1), 'floor');
      const said = (text: string): string[] => text.split('\n').flatMap((line) => labels.flatMap((label) => (line.includes(`${label}: `) ? [line.slice(line.indexOf(label))] : [])));
      return [said(sectionOf(full.body, en.looksHeading)), said(sectionOf(full.body, `<details><summary>${en.approvalMoreSummary}</summary>`)), said(floor.body)];
    };
    const listed = (link: string): string[][] => [[`${en.inPartFixesLabel}: [Finding 1](${link}).`], [`${en.inPartFixesLabel}: 1.`], [`${en.inPartFixesLabel}: 1.`]];
    assert.deepEqual(placesOf('confirmed', 'introduced'), listed('#finding-1'), 'a fix that the origin restores');
    assert.deepEqual(placesOf('confirmed', null), [[], [], []], 'a fix that the setting leaves');
    assert.deepEqual(placesOf('confirmed', 'existing', 'introduced'), listed(`https://github.com/octo/parse/blob/${'2'.repeat(40)}/src/a.ts#L4`), 'a decided fix that the origin leaves');
    assert.deepEqual(placesOf('fact', 'introduced'), [[], [], []], 'a PLAUSIBLE fix that the origin restores');
  });

  it('keeps the original count and its deferred subset in the Korean status table', () => {
    const history = korean(respondingPullRequest({ major: 'follow-up', minor: 'follow-up' }, [ripple(), sweepLeft]));
    const before = renderedOf(history.fold(), null);
    const after = renderedOf(history.add('origin.judged', { id: 'RIPPLE-1', value: 'introduced', note: null }).fold(), null);
    for (const form of [before, after]) {
      includes(form.body, '| 질문 | 수정 불필요 |');
      includes(form.body, '| 2 (나중 변경으로 미룸: 2) |');
    }
    includes(after.body, '지금 수정 필요: 1.');
  });

  it('takes the counts and the notices from the Korean table', () => {
    const after = renderedOf(korean(promoted()).fold(), null);
    const given = sectionOf(after.body, ko.heading);
    includes(given, `${ko.currentDemandLabels.fixNow}: 1. ${ko.currentDemandLabels.openQuestions}: 0. ${ko.currentDemandLabels.needsNewReview}: 0. ${ko.currentDemandLabels.changedByOrigin}: [`);
    includes(sectionOf(after.body, ko.findingsHeading), `${ko.noMajorDecided} ${ko.lateMajorLabel}: [`);
    const contradicted = renderedOf(korean(respondingPullRequest({ major: 'leave' }, [ripple(), sweepLeft])).add('origin.judged', { id: 'SWEEP-1', value: 'introduced', note: null }).fold(), null);
    includes(sectionOf(contradicted.body, ko.findingsHeading), ko.contradictedNextNotice);
    excludes(after.body, en.currentDemandLabels.fixNow);
  });
});

describe('the findings a setting leaves, in the approval block (R15)', () => {
  it('gives the count by severity, the numbers, the settings with their layers and who recorded the origins, and turns a comment into an approval after one origin of a person', () => {
    const history = (): History => respondingPullRequest({ major: 'follow-up' }, [ripple('introduced'), sweepLeft]);
    const before = history().fold();
    assert.equal(decisionOf(before).event, 'COMMENT');
    const judged = history().add('origin.judged', { id: 'RIPPLE-1', value: 'existing', note: null }).fold();
    const approved = decisionOf(judged);
    assert.equal(approved.event, 'APPROVE');
    const form = renderedOf(judged, writerAnswer(), undefined, { approval: approved });
    includes(form.body, `${en.approvalLeftLabel}: 1 (major 1): Finding 1. ${en.approvalLeftLabels.settings}: \`findings.existing.major\` = \`follow-up\`, the repository's file. ${en.approvalLeftLabels.person}: 1. ${en.approvalLeftLabels.carried}: 0.`);
    assert.equal(placeOf(form, 1, headings), placeOf(renderedOf(before, writerAnswer()), 1, headings), 'the finding keeps its place');
    // The origin of a person gave this approval, so the block says that `deep-review answer` recorded data it used (PD14).
    for (const part of [en.approvalNotices.person, en.approvalTrust.person]) includes(form.body, part);
    for (const part of [en.approvalNotices.code, en.approvalTrust.code]) excludes(form.body, part);
  });

  it('says that deep-review answer recorded data of the approval for a carried origin too, and not for an origin of the decider', () => {
    const bodyOf = (state: RunState): string => renderedOf(state, writerAnswer(), undefined, { approval: decisionOf(state) }).body;
    const decider = bodyOf(respondingPullRequest({ major: 'follow-up' }, [ripple(), sweepLeft]).fold());
    includes(decider, `${en.approvalLeftLabels.person}: 0. ${en.approvalLeftLabels.carried}: 0.`);
    for (const part of [en.approvalNotices.code, en.approvalTrust.code]) includes(decider, part);
    const matched = withCarried(respondingPullRequest({ major: 'follow-up' }, [ripple('introduced'), sweepLeft]), [carriedEntry('run-0', 'RIPPLE-1', 'existing')], { 'RIPPLE-1': { run: 'run-0', finding: 'RIPPLE-1', reason: 'the same read of the null' } });
    const carried = bodyOf(matched.fold());
    includes(carried, `${en.approvalLeftLabels.person}: 0. ${en.approvalLeftLabels.carried}: 1.`);
    for (const part of [en.approvalNotices.person, en.approvalTrust.person]) includes(carried, part);
    for (const part of [en.approvalNotices.code, en.approvalTrust.code]) excludes(carried, part);
  });

  it('counts with minor-ok a minor finding a setting leaves under a label of its own', () => {
    const state = respondingPullRequest({ major: 'follow-up', minor: 'leave' }, [ripple(), sweepFix()], 'minor-ok').fold();
    const approved = decisionOf(state, 'minor-ok');
    assert.equal(approved.event, 'APPROVE');
    const body = renderedOf(state, null, undefined, { approval: approved }).body;
    includes(body, `${en.notUsedLabels.minor}: ${en.decisionValues.fix} 0, ${en.decisionValues.ask} 0, ${en.decisionValues['fix-against-rule']} 0, ${en.leftBySettingValue} 1.`);
    includes(body, `${en.approvalLeftLabel}: 1 (major 1): Finding 1.`);
  });

  it('counts with minor-ok a minor finding under the label a setting leaves it by the origin a person recorded, as the approval does', () => {
    const minorLine = (decider: string, person: string): string => {
      const state = respondingPullRequest({ major: 'follow-up', minor: 'follow-up' }, [ripple(), sweepFix(decider)], 'minor-ok').add('origin.judged', { id: 'SWEEP-1', value: person, note: null }).fold();
      const approved = decisionOf(state, 'minor-ok');
      assert.equal(approved.event, 'APPROVE');
      const body = renderedOf(state, null, undefined, { approval: approved }).body;
      return body.slice(body.indexOf(`${en.notUsedLabels.minor}: `)).split('.')[0]!;
    };
    const values = (fix: number, left: number): string => `${en.notUsedLabels.minor}: ${en.decisionValues.fix} ${String(fix)}, ${en.decisionValues.ask} 0, ${en.decisionValues['fix-against-rule']} 0${left === 0 ? '' : `, ${en.leftBySettingValue} ${String(left)}`}`;
    assert.equal(minorLine('introduced', 'existing'), values(0, 1));
    assert.equal(minorLine('existing', 'introduced'), values(1, 0));
  });
});

describe('the task of the writer (R14, R11)', () => {
  const directory = mkdtempSync(join(tmpdir(), 'deep-review-responses-'));
  after(() => rmSync(directory, { recursive: true, force: true }));
  const input: WriterTaskInput = {
    worktree: join(directory, 'no-repository'),
    evidence: new EvidenceStore(join(directory, 'evidence')),
    machine: { worktree: '/repo', checkpoint: '/repo/.git/deep-review-checkpoint', gitCommon: '/repo/.git', engine: '/opt/deep-review', scratch: [], environment: {}, home: '/home/me', rootEntries: ['home', 'opt', 'repo'] },
    commitMessages: { kind: 'read', messages: [{ commit: 'f'.repeat(40), message: 'Accept an empty file' }], withTree: false },
  };

  it('gives the setting, its layer, the origin with its basis and the note of an added line for a finding a setting leaves, and no setting for any other finding', () => {
    const task = writerTask(respondingPullRequest({ major: 'follow-up' }, [ripple(), sweepFix('introduced')], 'clean', undefined, ['RIPPLE-1']).fold(), input);
    includes(task, '    demand: not asked of this change; the setting leaves it; setting findings.existing.major = follow-up, set by repository; listed for a later change\n        origin as decided: existing, recorded by deep-review: compared the base with the head at src/a.ts:4 (existing)\n        note: the change added the line of this finding, so check this origin');
    assert.equal(task.match(/^ {4}demand: /gm)?.length, 1, task);
    const acting = writerTask(respondingPullRequest({}, [ripple(), sweepFix('introduced')]).fold(), input);
    assert.doesNotMatch(acting, /findings\.existing|demand: |origin as decided/);
  });

  it('names the earlier finding, its run and the reason of the match for a carried origin, as the notice on the pull request does', () => {
    const match = { 'RIPPLE-1': { run: 'run-0', finding: 'RIPPLE-1', reason: 'the same read of the null' } };
    const state = withCarried(respondingPullRequest({ major: 'follow-up' }, [ripple('introduced'), sweepLeft]), [carriedEntry('run-0', 'RIPPLE-1', 'existing')], match).fold();
    const task = writerTask(state, input);
    includes(task, '        origin as decided: existing, recorded by a person for finding 1 of run run-0, which deep-review matched to this one: the same read of the null; deep-review recorded introduced: compared the base with the head at src/a.ts:4 (introduced)');
    includes(sectionOf(renderedOf(state, null).body, laterFold()), 'Recorded by: a person, in an earlier run. Earlier judgment: Finding 1, Run `run-0`.');
  });

  it('gives the lines of a finding the decider left as outside the change and the list for a later change holds, and the form posts a notice for the same findings', () => {
    const state = respondingPullRequest({ minor: 'follow-up' }, [ripple('introduced'), sweepLeft]).fold();
    const task = writerTask(state, input);
    includes(task, '    demand: not asked of this change; the decision leaves it as outside the change; setting findings.existing.minor = follow-up, set by repository; listed for a later change\n        origin as decided: existing, recorded by deep-review: ');
    assert.equal(task.match(/^ {4}demand: /gm)?.length, 1, task);
    const body = renderedOf(state, null).body;
    assert.equal(body.split(en.settingNotices['follow-up']).length - 1, 1, body);
  });
});

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

describe('the details in the original list after an origin correction (PD17)', () => {
  for (const response of ['leave', 'follow-up'] as const) {
    for (const words of [en, ko]) {
      const historyOf = (decision: Record<string, unknown>): History => {
        const history = respondingPullRequest({ major: response, minor: response }, [decision, sweepLeft]);
        return words === ko ? korean(history) : history;
      };
      const fold = response === 'leave' ? leftFold(words) : laterFold(words);
      const language = words === ko ? 'ko' : 'en';
      const anchor = '<a id="finding-1"></a>';
      const linked = `[${words.findingLabel} 1](#finding-1)`;
      const written = { ...writerAnswer(), findings: [], left: [{ id: 'RIPPLE-1', title: 'The empty input', why: 'A setting leaves this.' }] };
      const correction = { id: 'RIPPLE-1', value: response === 'leave' ? 'introduced' : 'worsened', note: null };
      it(`${language} keeps the full ordinary fix once in ${response} even without its separate record`, () => {
        const approach = 'Guard the null. Return an empty result.';
        const history = historyOf({ ...ripple(), fix: { approach, rejected: [] }, grounds: 'g'.repeat(1000) });
        const before = renderedOf(history.fold(), null);
        excludes(sectionOf(before.body, fold), approach);
        const state = history.add('origin.judged', correction).fold();
        const forms = statesOf((pad) => renderedOf(state, { ...written, summary: 's'.repeat(pad) }), maxPostedLength);
        const cut = forms.find((form) => stepsOf(form).at(-1) === 'record:RIPPLE-1')!;
        assert.ok(cut, JSON.stringify(forms.map(stepsOf)));
        includes(sectionOf(cut.body, fold), words.recordLeftOut);
        for (const form of [renderedOf(state, null), renderedOf(state, written), cut]) {
          assert.deepEqual(form.comments, []);
          const list = sectionOf(form.body, fold);
          includes(list, `${words.actionLabel} ${words.recorded.decider}: ${approach}`);
          assert.equal(list.split(approach).length, 2);
        }
      });

      it(`${language} keeps the verifier's reason after an answer and a cut in ${response}`, () => {
        const ask = { ...ripple(), ...askDecision('RIPPLE-1', false), grounds: 'g'.repeat(1000) };
        const history = historyOf(ask).add('origin.judged', correction).add('answer.recorded', answer('RIPPLE-1', 0));
        const confirmed = sectionOf(renderedOf(history.fold(), written).body, fold);
        excludes(confirmed, words.unconfirmedSummary);
        const text = 'The production parser version is unknown.';
        const state = reranked(history, (entry) => entry,
          (entry) => entry.id === 'RIPPLE-1' ? { ...entry, verdict: 'PLAUSIBLE', unconfirmed: { kind: 'fact', text } } : entry).fold();
        const forms = statesOf((pad) => renderedOf(state, { ...written, summary: 's'.repeat(pad) }), maxPostedLength);
        const cut = forms.find((form) => stepsOf(form).at(-1) === 'record:RIPPLE-1')!;
        assert.ok(cut, JSON.stringify(forms.map(stepsOf)));
        const list = sectionOf(cut.body, fold);
        includes(list, words.recordLeftOut);
        includes(list, words.needSentences.answerKeeps);
        includes(list, `**${words.unconfirmedSummary}: ${words.unconfirmedKinds.fact}.** ${words.recorded.verifier}: ${text}`);
      });

      for (const kind of ['question', 'departure'] as const) {
        const question = kind === 'question';
        const decision = { ...ripple(), ...(question ? askDecision('RIPPLE-1', false) : { departure }), grounds: 'g'.repeat(1000) };
        const unconfirmed = response === 'leave'
          ? { kind: 'fact' as const, text: 'The production parser version is unknown.' }
          : { kind: 'choice' as const, text: 'The author must choose the parser version.' };
        const original = (): History => reranked(historyOf(decision), (entry) => entry,
          (entry) => entry.id === 'RIPPLE-1' ? { ...entry, verdict: 'PLAUSIBLE', unconfirmed } : entry);
        const corrected = (): History => original().add('origin.judged', correction);
        const command = question
          ? `${words.commandLabel}: \`deep-review answer --run run-1 --finding 1 --option <k>\`.`
          : `${words.acceptLabel}: \`deep-review answer --run run-1 --finding 1 --accept\`. ${words.rejectLabel}: \`deep-review answer --run run-1 --finding 1 --reject\`.`;
        const details = (block: string, answered: boolean): void => {
          const marks = words.optionMarks;
          const parts = question ? [
            `${words.questionLabel} ${words.recorded.decider}: Should parse accept an empty input?`,
            `**${words.optionLabel} 1** (${answered ? '' : marks.stands + ', '}${marks.keeps})\n- ${words.recorded.decider}: Keep accepting it.\n- ${words.optionColumns.cost}: Callers that pass one now see the change.\n- ${words.optionColumns.rule}: Parse rejects an empty input.`,
            `**${words.optionLabel} 2** (${marks.recommended}, ${answered ? marks.chosen + ', ' : ''}${marks.edits})\n- ${words.recorded.decider}: Accept it and return an empty result.\n- ${words.optionColumns.cost}: An empty input passes silently.\n- ${words.optionColumns.rule}: Parse accepts an empty input.`,
          ] : [
            `- ${words.ruleLabel}: parse throws on a null input.\n- ${words.sourceLabel}: docs/parse.md.\n- ${words.factLabel}: Every caller passes the null on an empty input.`,
            `- ${words.approachLabel}: Guard the null once, before parse reads it.`,
          ];
          for (const part of parts) includes(block, part);
          for (const text of question ? ['Keep accepting it.', 'Accept it and return an empty result.'] : ['Guard the null once, before parse reads it.']) assert.equal(block.split(text).length, 2, block);
          excludes(block, '<details>');
          if (question) {
            const reason = `**${words.unconfirmedSummary}: ${words.unconfirmedKinds[unconfirmed.kind]}.** ${words.recorded.verifier}: ${unconfirmed.text}`;
            const verdict = block.split('\n').find((line) => line.startsWith(`${words.verdictLabel}: PLAUSIBLE.`));
            assert.ok(verdict);
            includes(block, `${verdict}\n\n${reason}`);
            assert.equal(block.split(unconfirmed.text).length, 2);
          } else {
            excludes(block, unconfirmed.text);
          }
          if (answered) {
            includes(block, question ? words.needSentences.answerEdits : words.needSentences.accepted);
            includes(block, words.answeredOnLabel);
            excludes(block, 'deep-review answer');
            excludes(block, words.blockAnswerNotice);
          } else {
            includes(block, `${command} ${words.blockAnswerNotice}`);
            const need = question ? 'answer' : 'accept-or-reject';
            includes(block, `${words.needLabel}: ${words.needValues[need]}. ${question ? words.needSentences.answer : words.needSentences.acceptOrReject}`);
            assert.ok(block.indexOf(words.settingNotices[response]) < block.indexOf(words.lateOriginNotices.asked));
            assert.ok(block.indexOf(words.lateOriginNotices.asked) < block.indexOf(parts[0]!));
          }
        };
        for (const writer of [written, null]) {
          it(`${language} keeps the ${kind} in ${response} ${writer === null ? 'without' : 'with'} writer text, including after an answer`, () => {
            const block = (history: History, active: boolean): string => {
              const form = renderedOf(history.fold(), writer);
              assert.deepEqual(form.comments, []);
              const list = sectionOf(form.body, fold);
              assert.ok(list.startsWith(`${fold}2</summary>\n\n${words.noCommentNotice}\n\n${anchor}`), list);
              if (active) includes(sectionOf(form.body, words.needsHeading), linked);
              return list.slice(list.indexOf(anchor)).split('<a id="finding-2">')[0]!;
            };
            const before = block(original(), false);
            includes(before, words.needSentences.setting);
            excludes(before, unconfirmed.text);
            excludes(before, 'deep-review answer');
            const open = block(corrected(), true);
            includes(open, words.lateOriginNotices.asked);
            if (writer === null) assert.ok(open.indexOf(words.needLabel) < open.indexOf(words.recorded.ranking), open);
            else includes(open, words.groundsLabel);
            details(open, false);
            details(block(corrected().add('answer.recorded', answer('RIPPLE-1', question ? 1 : 'accept')), true), true);
          });
        }

        it(`${language} keeps the restored ${kind} until the entire ${response} block leaves`, () => {
          const state = corrected().fold();
          const forms = statesOf((pad) => renderedOf(state, { ...written, summary: 's'.repeat(pad) }), maxPostedLength);
          const cut = forms.find((form) => stepsOf(form).at(-1) === 'record:RIPPLE-1')!;
          assert.ok(cut, JSON.stringify(forms.map(stepsOf)));
          const list = sectionOf(cut.body, fold);
          includes(list, words.recordLeftOut);
          details(list.slice(list.indexOf(anchor)), false);
          const gone = forms.find((form) => stepsOf(form).at(-1) === 'left:RIPPLE-1')!;
          assert.ok(gone, JSON.stringify(forms.map(stepsOf)));
          excludes(gone.body, anchor);
          excludes(gone.body, '(#finding-1)');
          excludes(gone.body, words.noCommentNotice);
          includes(gone.body, response === 'leave' ? words.leftCut : words.laterCut);
          includes(sectionOf(gone.body, words.needsHeading), 'deep-review report --run run-1 --finding 1');
        });
      }
    }
  }
});

describe('the first lines of a finding left as is', () => {
  for (const words of [en, ko]) {
    const language = words === en ? 'en' : 'ko';
    const first = `**${words.findingLabel} 2 (minor, ${words.decisionValues.leave}, PLAUSIBLE, ${words.unverifiedMark})**`;
    const place = `${words.lineLabel}: ${words.lineNotes['no-place']}.`;
    const bodyOf = (run: History): string => renderedOf((words === ko ? korean(run) : run).fold(), null).body;
    for (const reason of ['outside-change-not-regression', 'intended', 'settled', 'superseded'] as const) {
      it(`${language} names the reason ${reason} and the finding that supersedes when applicable`, () => {
        const superseded = reason === 'superseded';
        const settled = reason === 'settled' ? [{ for: [], choice: 'Keep the helper inline', by: 'shape', source: 'The other parsers do the same' }] : [];
        const decision = { ...sweepLeft, settled, leave: { reason, supersededBy: superseded ? 'RIPPLE-1' : null } };
        const body = bodyOf(respondingPullRequest({}, [ripple('introduced'), decision]));
        const block = sectionOf(body, leftFold(words));
        const need = `${words.needLabel}: ${words.needValues.nothing}. ${superseded ? words.needSentences.removedByFix : words.needSentences.left} ${words.reasonLabel}: ${words.leaveReasons[reason]}.`;
        const reference = superseded ? ` ${words.supersededByLabel}: [${words.findingLabel} 1](https://github.com/octo/parse/blob/${'2'.repeat(40)}/src/a.ts#L4).` : '';
        includes(block, `${first}\n\n${need}${reference}\n\n${place}\n\n${words.recorded.ranking}:`);
        excludes(block, words.codeLabel);
      });
    }
    for (const response of ['leave', 'follow-up'] as const) {
      it(`${language} keeps an unlocated finding in ${response} when its origin calls for a new review`, () => {
        const run = respondingPullRequest({ minor: response }).add('origin.judged', { id: 'SWEEP-1', value: 'introduced', note: null });
        const block = sectionOf(bodyOf(run), response === 'leave' ? leftFold(words) : laterFold(words));
        includes(block, `${first}\n\n${words.needLabel}: ${words.needValues['new-review']}. ${words.needSentences.newReview} ${words.reasonLabel}: ${words.leaveReasons['outside-change-not-regression']}.\n\n${place}\n\n${words.recorded.ranking}:`);
        excludes(block, words.codeLabel);
      });

      for (const result of ['accept', 'reject'] as const) {
        it(`${language} gives the ${result} result before the time in ${response} while a choice remains`, () => {
          const run = reranked(respondingPullRequest({ major: response }, [{ ...ripple(), departure }, sweepLeft]), (entry) => entry,
            (entry) => entry.id === 'RIPPLE-1' ? { ...entry, authorChoice: 'Should parse throw?' } : entry);
          run.add('origin.judged', { id: 'RIPPLE-1', value: 'introduced', note: null }).add('answer.recorded', answer('RIPPLE-1', result));
          const block = sectionOf(bodyOf(run), response === 'leave' ? leftFold(words) : laterFold(words));
          includes(block, `${words.needLabel}: ${words.needValues.choice}. ${words.needSentences.choice} ${words.departureStatusLabel}: ${result === 'accept' ? words.departureStatus.accepted : words.departureStatus.rejected}. ${words.answeredOnLabel}: ${run.events.at(-1)!.recordedAt}.`);
          excludes(block, 'deep-review answer');
        });
      }
    }
  }
});
