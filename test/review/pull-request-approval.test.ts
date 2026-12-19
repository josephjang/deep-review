import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RunState } from '../../src/checkpoint/fold.ts';
import { approvalOf, type ApprovalOutcome } from '../../src/review/approval.ts';
import { pullRequestWordTables, type PullRequestWords } from '../../src/review/pull-request-words.ts';
import { approvalReasons } from '../../src/review/vocabulary.ts';
import { renderedOf, stepsOf } from '../helpers/pull-request-review.ts';
import { approvingPullRequest, assessorAnswers, assessorFails, decisions, leftAlone, lowRisk, originOfValue, worstCaseLimitsPullRequest, type History } from '../helpers/review-history.ts';

// The form of a review that approves and of a comment of a run with an approving policy (R9, R10, R11, R13, TD6 of the review that approves).

const includes = (text: string, part: string): void => assert.ok(text.includes(part), `${JSON.stringify(part)} in:\n${text}`);
const excludes = (text: string, part: string): void => assert.ok(!text.includes(part), `no ${JSON.stringify(part)} in:\n${text}`);
const en = pullRequestWordTables.en;
const ko = pullRequestWordTables.ko;

/** A run with `clean` that approves, in `language`. */
const approvable = (policy = 'clean', assess: (history: History) => History = lowRisk): History => approvingPullRequest(policy, assess, leftAlone);

/** The state of `history` in `language`, with `settings` over its record of the settings. */
const stateOf = (history: History, language: 'en' | 'ko' = 'en', settings: Record<string, unknown> = {}): RunState => {
  const state = history.fold();
  const recorded = state.review!.configuration.settings!;
  const values = { ...recorded.values, 'review.language': language };
  return { ...state, review: { ...state.review!, configuration: { ...state.review!.configuration, settings: { ...recorded, values, ...settings } as never } } };
};

/** The approval decision of `state` under its own policy, or `policy`, the posting account `login`. */
const decisionOf = (state: RunState, login: string | null = 'acme-review-bot', policy?: Parameters<typeof approvalOf>[0]['policy']): ApprovalOutcome => {
  const recorded = state.review!.configuration.settings!;
  return approvalOf({ reviewed: state, run: state, policy: policy ?? { policy: (recorded.values as { 'review.approval': 'clean' })['review.approval'], layer: recorded.layers['review.approval' as never] ?? 'repository' }, author: 'octo-author', readAccount: () => login });
};

const bodyOf = (state: RunState, approval: ApprovalOutcome | null = decisionOf(state)): string => renderedOf(state, null, undefined, { approval }).body;

/** The lines of the body from the status table to the core of the change. */
const headOf = (body: string, words: PullRequestWords = en): string => body.slice(body.indexOf('\n\n', body.indexOf(`| ${words.waitingLabel} |`)) + 2, body.indexOf(words.coreHeading));

/** An approval decision of `outcome` with `change` over its conditions. */
const withConditions = (outcome: ApprovalOutcome, change: Record<string, unknown>): ApprovalOutcome => ({ ...outcome, approval: { ...outcome.approval, conditions: { ...outcome.approval.conditions, ...change } } as ApprovalOutcome['approval'] });

describe('the approval block', () => {
  it('opens the body after the facts of what the run reviewed: the approval, what the policy approves, the notice, the table, what the policy did not use, the reasons to look and the gaps, and where the policy was read', () => {
    const state = stateOf(approvable());
    assert.equal(headOf(bodyOf(state)), [
      'Approval: given. Policy: `clean`. Set by: the repository\'s file. Account: `acme-review-bot`.',
      '',
      en.policyMeanings.clean,
      '',
      en.approvalNotices.code,
      '',
      // The other parts of the block in one fold below the 3 lines in view (R14 of the status first).
      `<details><summary>${en.approvalMoreSummary}</summary>`,
      '',
      '| Condition | The policy requires | This review |',
      '|---|---|---|',
      '| Findings to fix or to ask | none | 0 |',
      '| Risk of the change | `low` | `low` |',
      '| Worst case | `low` | `low` |',
      '| Edit of the repository\'s file | none | none |',
      '',
      'Findings left as is: 2 (major 1, minor 1).',
      '',
      '- Reasons to look: **It changes a public interface.**',
      '- Checks run in this review: none.',
      '- Gaps: A review pass that did not run, Findings no verifier examined.',
      '',
      'File of the repository: `.deep-review/config.toml`. Policy read at: no such file at the base.',
      '',
      '</details>',
      '',
      '',
    ].join('\n'));
  });

  it('takes each label and fixed text from the Korean table', () => {
    const head = headOf(bodyOf(stateOf(approvable(), 'ko')), ko);
    for (const part of [`${ko.approvalLabel}: ${ko.approvalValues.given}.`, `${ko.policyLabel}: \`clean\`.`, `${ko.setByLabel}: ${ko.layers.repository}.`, `${ko.accountLabel}: \`acme-review-bot\`.`, ko.policyMeanings.clean, ko.approvalNotices.code, `| ${ko.approvalColumns.condition} | ${ko.approvalColumns.requires} | ${ko.approvalColumns.review} |`, `| ${ko.policyFileRow} | ${ko.none} | ${ko.none} |`, `${ko.notUsedLabels.left}: 2 (major 1, minor 1).`, `<details><summary>${ko.approvalMoreSummary}</summary>`, `${ko.policyFileLabel}: \`.deep-review/config.toml\`. ${ko.policyReadAtLabel}: ${ko.repositoryFileValues.absent}.`]) includes(head, part);
    excludes(head, en.approvalNotices.code);
  });

  it('gives each policy its meaning and its row of the findings, each layer in its words, and with minor-ok the minor findings it does not weigh', () => {
    const minorOk = stateOf(approvable('minor-ok'));
    const head = headOf(bodyOf(minorOk, decisionOf(minorOk, 'acme-review-bot', { policy: 'minor-ok', layer: 'operator' })));
    for (const part of [en.policyMeanings['minor-ok'], `| ${en.approvalFindingsRows['minor-ok']} | none | 0 |`, '| Risk of the change | `medium` | `low` |', 'Set by: the operator\'s file.', `${en.notUsedLabels.minor}: fix 0, ask the author 0, fix against a written rule 0.`]) includes(head, part);
    excludes(headOf(bodyOf(stateOf(approvable()))), en.notUsedLabels.minor);
  });

  it("gives a person's grade with its fixed value, the notice and the sentence on trust in their second form, and deep-review's grades as not used, or that it has none", () => {
    const graded = stateOf(approvable('clean', assessorAnswers()).add('risk.graded', { grade: 'low', note: null }));
    const body = bodyOf(graded);
    for (const part of ['| Risk of the change | `low` | `low` (graded by a person) |', '| Worst case | `low` | `low` (graded by a person) |', en.approvalNotices.person, `${en.notUsedLabels.assessor}: \`medium\`, \`high\` (not used by the conditions).`, en.approvalTrust.person]) includes(body, part);
    for (const part of [en.approvalNotices.code, en.approvalTrust.code]) excludes(body, part);
    const failed = stateOf(approvable('clean', assessorFails).add('risk.graded', { grade: 'low', note: null }));
    includes(bodyOf(failed), `${en.notUsedLabels.assessor}: ${en.noAssessorGrade}.`);
  });

  it("makes no claim about a model's grade in the sentence on trust when a person's grade replaced the assessor's, and says no person checked the model's judgments (R10)", () => {
    // The assessor graded high and high, and `deep-review answer --risk low` recorded the grade the conditions used.
    const replaced = stateOf(approvable('clean', assessorAnswers({ grade: 'high', worstCase: 'high', unconfirmed: [] })).add('risk.graded', { grade: 'low', note: null }));
    const decided = decisionOf(replaced);
    assert.equal(decided.event, 'APPROVE');
    for (const [words, language] of [[en, 'en'], [ko, 'ko']] as const) {
      const trust = words.approvalTrust.person;
      includes(bodyOf(stateOf(approvable('clean', assessorAnswers({ grade: 'high', worstCase: 'high', unconfirmed: [] })).add('risk.graded', { grade: 'low', note: null }), language), decided), trust);
      for (const claim of language === 'en' ? ['grade of a model', 'the grade and the decisions'] : ['모델이 매긴 등급']) excludes(trust, claim);
    }
    for (const part of ['judgments of a model', 'No person checked the judgments of the model', 'deep-review does not know who ran that command']) includes(en.approvalTrust.person, part);
    includes(ko.approvalTrust.person, '어떤 사람도 모델의 판단을 확인하지 않았으며');
    // The first form does not change.
    assert.equal(en.approvalTrust.code, 'This approval uses the grade and the decisions of a model, and no person checked them.');
  });

  it('names each answer the conditions used, five at most, and counts the others', () => {
    const state = stateOf(approvable());
    const answers = (count: number) => withConditions(decisionOf(state), { findings: { holds: true, findings: [], answers: Array.from({ length: count }, (_, index) => ({ finding: index % 2 === 0 ? 'RIPPLE-1' : 'SWEEP-1', option: index % 2, edits: false })) } });
    includes(bodyOf(state, answers(1)), 'Answers the conditions used: Finding 1: Option 1, keeps the code.');
    const five = bodyOf(state, answers(5));
    includes(five, 'Answers the conditions used: Finding 1: Option 1, keeps the code, Finding 2: Option 2, keeps the code, Finding 1: Option 1, keeps the code, Finding 2: Option 2, keeps the code, Finding 1: Option 1, keeps the code.');
    excludes(five, en.otherAnswersLabel);
    includes(bodyOf(state, answers(8)), 'Other answers: 3.');
    includes(bodyOf(state, answers(1)), en.approvalNotices.person);
    excludes(bodyOf(state), en.answersUsedLabel);
  });

  it('says when the run judged no reason to look, and gives the paths scope.exclude excluded with the layer that set it', () => {
    const state = stateOf(approvable());
    const plain: RunState = { ...state, review: { ...state.review!, change: { kind: 'unrecorded' } as never, anglesNotRun: {}, unverifiedGroups: { verification: {}, 'sweep-verification': {} } as never }, scope: { ...state.scope!, excluded: { paths: ['gen/a.ts', 'gen/b.ts'], count: 2 } } };
    const items = headOf(bodyOf(plain)).split('\n\n').find((part) => part.startsWith(`- ${en.conditionsLabel}`))!;
    // The item of the excluded paths is the fourth, after the kinds of gaps (R14 of the status first).
    assert.match(items, /\n- Gaps: Changed paths left out by `scope\.exclude`\.\n- Changed paths left out by `scope\.exclude`: 2\. Set by: the default\.$/);
    assert.equal(items.split('\n').length, 4, items);
    const unjudged = stateOf(approvable('clean', assessorFails).add('risk.graded', { grade: 'low', note: null }));
    assert.match(headOf(bodyOf(unjudged)), /- Reasons to look: not judged for this run\.\n- Checks run in this review: none\./);
    // With no path excluded, the list has 3 items.
    assert.equal(headOf(bodyOf(unjudged)).split('\n\n').find((part) => part.startsWith(`- ${en.conditionsLabel}`))!.split('\n').length, 3);
  });

  it('gives the count of the fixes on a PLAUSIBLE verdict in the item of the reasons to look, after the conditions that hold', () => {
    // SWEEP-1, minor and PLAUSIBLE, decided as a fix, which `minor-ok` does not weigh.
    const fixed = [leftAlone[0], { ...decisions[1], decision: 'fix', fix: { approach: 'extract the helper', rejected: [] }, leave: null }];
    const state = stateOf(approvingPullRequest('minor-ok', lowRisk, fixed));
    includes(headOf(bodyOf(state)), '\n- Reasons to look: **It changes a public interface.** Fixes on a PLAUSIBLE verdict: 1.\n- Checks run in this review: none.\n');
    excludes(headOf(bodyOf(stateOf(approvable()))), 'PLAUSIBLE');
  });

  it("gives where the policy was read: the commit and the base branch, that the run skipped the file, a value of the file the run did not follow, and other patterns of scope.exclude", () => {
    const repository = { state: 'read', commit: '5'.repeat(40), edited: false };
    const read = headOf(bodyOf(stateOf(approvable(), 'en', { repository })));
    includes(read, 'Policy read at: `55555555`. Base branch: `main`.');
    includes(headOf(bodyOf(stateOf(approvable(), 'en', { repository: { state: 'skipped', commit: null, edited: false } }))), `Policy read at: ${en.repositoryFileValues.skipped}.`);
    const notFollowed = [{ name: 'review.approval', repository: 'minor-ok', value: 'clean', layer: 'flag' }, { name: 'scope.exclude', repository: ['gen/**'], value: [], layer: 'flag' }];
    includes(headOf(bodyOf(stateOf(approvable(), 'en', { repository, notFollowed }))), 'Policy read at: `55555555`. Base branch: `main`. Value in the repository\'s file: `minor-ok`. Other patterns of `scope.exclude` in the repository\'s file: yes.');
  });

  it('stays whole in the floor, without the name of the base branch, and in a body each step of the order took from', () => {
    const state = stateOf(approvable(), 'en', { repository: { state: 'read', commit: '5'.repeat(40), edited: false } });
    const review = state.review!;
    // The triage's account, which leaves only with the floor, padded so that only the floor fits.
    const padded: RunState = { ...state, review: { ...review, change: { kind: 'given', reading: { ...(review.change as { reading: object }).reading, what: 'w'.repeat(70_000) } } as never } };
    const form = renderedOf(padded, null, undefined, { approval: decisionOf(padded) });
    assert.equal(stepsOf(form).at(-1), 'floor');
    for (const part of ['Approval: given. Policy: `clean`.', en.policyMeanings.clean, en.approvalNotices.code, '| Worst case | `low` | `low` |', 'Findings left as is: 2', 'Policy read at: `55555555`.', en.approvalTrust.code]) includes(form.body, part);
    excludes(form.body, 'Base branch');
    assert.ok(form.body.indexOf('Approval: given') < form.body.indexOf(en.floorNotice));
  });

  it('keeps its fold and the fold about the review in the floor, which stays far under the limit, in each language (T3 of the status first)', () => {
    for (const [words, language] of [[en, 'en'], [ko, 'ko']] as const) {
      const state = stateOf(approvable(), language, { repository: { state: 'read', commit: '5'.repeat(40), edited: false } });
      const review = state.review!;
      const padded: RunState = { ...state, review: { ...review, change: { kind: 'given', reading: { ...(review.change as { reading: object }).reading, what: 'w'.repeat(70_000) } } as never } };
      const form = renderedOf(padded, null, undefined, { approval: decisionOf(padded) });
      assert.equal(stepsOf(form).at(-1), 'floor');
      includes(form.body, `<details><summary>${words.approvalMoreSummary}</summary>`);
      includes(form.body, `${words.policyFileLabel}: \`.deep-review/config.toml\`.`);
      includes(form.body, `${words.othersHeading}\n\n<details><summary>${words.aboutLabel}: `);
      assert.ok(form.body.length < 8_000, `${language}: ${String(form.body.length)}`);
    }
  });

  it('is not rendered for a comment, for never or for a run with no policy, whose review stays as before', () => {
    const state = stateOf(approvable());
    const none = bodyOf(state, null);
    for (const part of [en.approvalLabel + ':', en.approvalNotices.code, en.approvalTrust.code, en.notMetLabel]) excludes(none, part);
    assert.equal(bodyOf(state, { event: 'COMMENT', approval: { policy: 'never', layer: 'default', author: null, conditions: { findings: null, graded: null, grade: null, 'worst-case': null, 'policy-file': null, continuation: null, refusal: null, account: null, author: null }, reasons: ['policy-never'] } }), none);
  });
});

describe('the line of no approval', () => {
  const state = stateOf(approvable());
  /** A comment of `clean` with the reasons `reasons`, its findings, grade and worst case not true. */
  const comment = (reasons: readonly string[], person = false): ApprovalOutcome => withConditions({ ...decisionOf(state), event: 'COMMENT', approval: { ...decisionOf(state).approval, reasons: reasons as never } }, {
    findings: { holds: false, findings: ['RIPPLE-1', 'SWEEP-1'], answers: [] },
    graded: { holds: true, source: person ? 'person' : 'assessor' },
    grade: { holds: false, grade: 'medium', limit: 'low', ...(person ? { assessor: 'low' } : {}) },
    'worst-case': { holds: false, worstCase: 'high', limit: 'low', ...(person ? { assessor: 'low' } : {}) },
    account: null,
    author: null,
  });

  it('names the policy and each condition not true, in order, with the count of the findings, the grade and the worst case with the limit', () => {
    const head = headOf(bodyOf(state, comment(['findings', 'grade', 'worst-case', 'policy-file'])));
    assert.equal(head, 'Approval: not given. Policy: `clean`. Not met: findings to fix or to ask: 2 (the policy requires none); risk of the change: `medium` (the policy requires `low`); worst case: `high` (the policy requires `low`); the change edits the repository\'s file.\n\n');
    for (const part of ['RIPPLE-1', 'Finding 1', 'acme-review-bot', 'octo-author']) excludes(headOf(bodyOf(state, comment(['findings', 'grade']))), part);
    for (const part of [en.approvalNotices.code, en.approvalTrust.code]) excludes(bodyOf(state, comment(['findings', 'grade'])), part);
  });

  it("gives each reason its label, a person's grade with its fixed value, and the words of the Korean table", () => {
    for (const reason of approvalReasons.filter((name) => name !== 'policy-never' && name !== 'findings' && name !== 'policy-file')) includes(bodyOf(state, comment([reason])), en.approvalReasonLabels[reason as Exclude<typeof reason, 'findings' | 'policy-file'>]);
    includes(bodyOf(state, comment(['findings'])), en.findingsReasonLabels.clean);
    includes(bodyOf(state, comment(['grade'], true)), 'risk of the change: `medium` (graded by a person) (the policy requires `low`)');
    const korean = stateOf(approvable(), 'ko');
    includes(headOf(bodyOf(korean, comment(['github-refused', 'account-unknown'])), ko), `${ko.approvalLabel}: ${ko.approvalValues['not-given']}. ${ko.policyLabel}: \`clean\`. ${ko.notMetLabel}: ${ko.approvalReasonLabels['github-refused']}; ${ko.approvalReasonLabels['account-unknown']}.`);
  });

  it('labels the findings by the policy: under minor-ok, the critical or major findings left to fix or to ask, counted as the condition counts them, and so does the line on stdout', () => {
    // RIPPLE-1 is major and SWEEP-1 minor, both decided fix: the summary counts 2 to fix, and minor-ok weighs only RIPPLE-1.
    const fixBoth = ['RIPPLE-1', 'SWEEP-1'].map((id) => ({ id, decision: 'fix', grounds: 'the line reads a null', fix: { approach: 'guard the null', rejected: [] }, leave: null, ask: null, departure: null }));
    const minorOk = stateOf(approvingPullRequest('minor-ok', assessorAnswers({ grade: 'medium', worstCase: 'medium', unconfirmed: [] }), fixBoth));
    const decided = decisionOf(minorOk);
    assert.deepEqual([decided.event, decided.approval.reasons, decided.approval.conditions.findings?.findings], ['COMMENT', ['findings'], ['RIPPLE-1']]);
    const head = headOf(bodyOf(minorOk, decided));
    assert.equal(head, 'Approval: not given. Policy: `minor-ok`. Not met: critical or major findings to fix or to ask: 1 (the policy requires none).\n\n');
    const counted = minorOk.review!.ranking!.filter((finding) => (finding.severity === 'critical' || finding.severity === 'major') && fixBoth.some((decision) => decision.id === finding.id)).length;
    assert.equal(counted, 1);
    includes(headOf(bodyOf(stateOf(approvingPullRequest('minor-ok', assessorAnswers({ grade: 'medium', worstCase: 'medium', unconfirmed: [] }), fixBoth), 'ko'), decided), ko), `${ko.notMetLabel}: ${ko.findingsReasonLabels['minor-ok']}: 1`);
  });

  it('says which case of the repository\'s file it is: the change edits it, or the run does not name each path it excluded', () => {
    const edits = headOf(bodyOf(state, comment(['policy-file'])));
    includes(edits, `${en.notMetLabel}: the change edits the repository's file.`);
    excludes(edits, en.policyFileReasonLabels.unnamed);
    const unnamed: RunState = { ...state, scope: { ...state.scope!, excluded: { ...state.scope!.excluded, count: state.scope!.excluded.paths.length + 3 } } };
    const head = headOf(bodyOf(unnamed, comment(['policy-file'])));
    includes(head, `${en.notMetLabel}: the run does not name each path it excluded, so the change can edit the repository's file.`);
    excludes(head, `${en.policyFileReasonLabels.edits}.`);
    includes(headOf(bodyOf(stateOf(approvable(), 'ko'), comment(['policy-file'])), ko), ko.policyFileReasonLabels.edits);
  });

  it('stays whole in the floor', () => {
    const review = state.review!;
    const padded: RunState = { ...state, review: { ...review, change: { kind: 'given', reading: { ...(review.change as { reading: object }).reading, what: 'w'.repeat(70_000) } } as never } };
    const form = renderedOf(padded, null, undefined, { approval: comment(['findings', 'own-pull-request']) });
    assert.equal(stepsOf(form).at(-1), 'floor');
    includes(form.body, 'Approval: not given. Policy: `clean`. Not met: findings to fix or to ask: 2 (the policy requires none); the posting account opened this pull request.');
  });
});

// R10 and TD6: in a full body that leaves out pieces to fit, as in the floor, the approval block and the line of no approval come before the notice of what was left out.
describe('a body that leaves out pieces to fit', () => {
  /** `state` with the assessor's first reason padded, so the body leaves out the fold of the reasons and still fits. */
  const padded = (state: RunState): RunState => {
    const review = state.review!;
    const assessment = review.assessment as { kind: 'recorded'; assessment: { reasons: { fact: string; files: string[] }[] } };
    const reasons = assessment.assessment.reasons.map((reason, index) => (index === 0 ? { ...reason, fact: 'r'.repeat(61_000) } : reason));
    return { ...state, review: { ...review, assessment: { ...assessment, assessment: { ...assessment.assessment, reasons } } } as never };
  };
  /** The full body of `state` with `approval`, which must have left out the explanation that is the same in each review and the fold of the assessor's reasons, and no more. */
  const fitted = (state: RunState, approval: ApprovalOutcome): string => {
    const form = renderedOf(state, null, undefined, { approval });
    assert.deepEqual(stepsOf(form), ['static-explanation', 'risk-reasons']);
    return form.body;
  };

  it('puts the approval block before the notice of what was left out', () => {
    const state = padded(stateOf(approvable()));
    const body = fitted(state, decisionOf(state));
    const block = body.indexOf('Approval: given. Policy: `clean`.');
    const notice = body.indexOf(en.leftOutNotice);
    assert.ok(block > 0 && notice > 0 && block < notice, `the block at ${String(block)}, the notice at ${String(notice)}`);
    assert.ok(body.indexOf(en.approvalNotices.code) < notice, 'the whole block comes first');
  });

  it('puts the line of no approval before the notice of what was left out', () => {
    const state = padded(stateOf(approvable()));
    const decided = decisionOf(state, 'octo-author');
    assert.equal(decided.event, 'COMMENT');
    const body = fitted(state, decided);
    const line = body.indexOf('Approval: not given. Policy: `clean`. Not met: the posting account opened this pull request.');
    const notice = body.indexOf(en.leftOutNotice);
    assert.ok(line > 0 && notice > 0 && line < notice, `the line at ${String(line)}, the notice at ${String(notice)}`);
  });
});

describe('the words of the approval', () => {
  it('has each new key in both tables', () => {
    const keys = ['approvalLabel', 'approvalValues', 'policyLabel', 'accountLabel', 'policyMeanings', 'approvalNotices', 'approvalColumns', 'approvalFindingsRows', 'policyFileRow', 'personGradeValue', 'answersUsedLabel', 'optionValues', 'otherAnswersLabel', 'notUsedLabels', 'notUsedValue', 'noAssessorGrade', 'policyReadAtLabel', 'baseBranchLabel', 'repositoryFileValues', 'repositoryValueLabel', 'excludeDiffersLabel', 'approvalTrust', 'notMetLabel', 'requiresNone', 'requiresLimit', 'approvalReasonLabels', 'findingsReasonLabels', 'policyFileReasonLabels'] as const;
    for (const words of [en, ko]) for (const key of keys) assert.ok(words[key] !== undefined && words[key] !== '', key);
    assert.deepEqual(Object.keys(en.approvalReasonLabels), approvalReasons.filter((reason) => reason !== 'policy-never' && reason !== 'findings' && reason !== 'policy-file'));
    assert.deepEqual(Object.keys(en.findingsReasonLabels), ['clean', 'minor-ok', 'minor-ok-any-worst-case']);
    assert.deepEqual(Object.keys(en.policyFileReasonLabels), ['edits', 'unnamed']);
  });
});

// R4 to R7, TD5 of a policy that approves with any worst case.
describe('the approval block of minor-ok-any-worst-case', () => {
  /** The decisions of a run that leaves each of its two findings as outside the change, each `existing`. */
  const leftExisting: Record<string, unknown>[] = leftAlone.map((decision) => ({ ...decision, settled: [], origin: originOfValue('existing') }));
  const fact = (index: number) => ({ fact: `Whether caller ${String(index)} outside the repository stores the result.`, looked: 'every import of src/a.ts in the repository', effect: 'A stored null would be hard to undo.' });
  /** A run at review.configured@23 with `policy` that approves, assessed `grade` at worst `worstCase` with `facts` facts not confirmed. */
  const graded = (grade: string, worstCase: string, facts: number, policy = 'minor-ok-any-worst-case'): History =>
    worstCaseLimitsPullRequest(policy, assessorAnswers({ grade, worstCase, unconfirmed: Array.from({ length: facts }, (_, index) => fact(index + 1)) }), leftExisting);
  const line = (words: PullRequestWords, count: string, form: 'one' | 'many'): string => `${words.unconfirmedLabel}: ${count}. ${words.riskWorstCaseLabel}: \`high\`. ${words.unconfirmedNotices[form]}`;
  const floorOf = (state: RunState): string => {
    const review = state.review!;
    // The triage's account, which leaves only with the floor, padded so that only the floor fits.
    const padded: RunState = { ...state, review: { ...review, change: { kind: 'given', reading: { ...(review.change as { reading: object }).reading, what: 'w'.repeat(70_000) } } as never } };
    const form = renderedOf(padded, null, undefined, { approval: decisionOf(padded) });
    assert.equal(stepsOf(form).at(-1), 'floor');
    return form.body;
  };

  it('gives the line of the facts not confirmed after the notice, its number a link to where to look, and the row of the worst case with no limit, in each language', () => {
    for (const [words, language] of [[en, 'en'], [ko, 'ko']] as const) {
      const state = stateOf(graded('medium', 'high', 2), language);
      assert.equal(decisionOf(state).event, 'APPROVE');
      const head = headOf(bodyOf(state), words);
      const shown = line(words, '[2](#where-to-look)', 'many');
      assert.ok(head.startsWith(`${words.approvalLabel}: ${words.approvalValues.given}. ${words.policyLabel}: \`minor-ok-any-worst-case\`.`), head);
      assert.ok(head.includes(`${words.policyMeanings['minor-ok-any-worst-case']}\n\n${words.approvalNotices.code}\n\n${shown}\n\n<details><summary>${words.approvalMoreSummary}</summary>`), head);
      includes(head, `| ${words.riskWorstCaseLabel} | ${words.noLimitValue} | \`high\` |`);
      includes(head, `| ${words.riskGradeLabel} | \`medium\` | \`medium\` |`);
    }
    assert.equal(line(en, '[2](#where-to-look)', 'many'), 'Facts not confirmed: [2](#where-to-look). Worst case: `high`. deep-review did not confirm these facts. They did not prevent this approval, because this policy sets no limit for the worst case.');
    assert.equal(line(ko, '[2](#where-to-look)', 'many'), '확인하지 못한 사실: [2](#where-to-look). 최악의 경우: `high`. deep-review가 이 사실들을 확인하지 못했습니다. 이 정책은 최악의 경우에 한도를 두지 않으므로, 이 사실들은 이 승인을 막지 않았습니다.');
  });

  it('uses the form for one fact when the assessment did not confirm one fact', () => {
    for (const [words, language] of [[en, 'en'], [ko, 'ko']] as const) {
      const head = headOf(bodyOf(stateOf(graded('medium', 'high', 1), language)), words);
      includes(head, line(words, '[1](#where-to-look)', 'one'));
      excludes(head, words.unconfirmedNotices.many);
    }
    assert.equal(line(en, '[1](#where-to-look)', 'one'), 'Facts not confirmed: [1](#where-to-look). Worst case: `high`. deep-review did not confirm this fact. It did not prevent this approval, because this policy sets no limit for the worst case.');
    assert.equal(line(ko, '[1](#where-to-look)', 'one'), '확인하지 못한 사실: [1](#where-to-look). 최악의 경우: `high`. deep-review가 이 사실을 확인하지 못했습니다. 이 정책은 최악의 경우에 한도를 두지 않으므로, 이 사실은 이 승인을 막지 않았습니다.');
  });

  it('gives no line when the worst case is not above the grade, or when a person\'s grade replaces both, and the row of the worst case with no limit all the same', () => {
    const low = headOf(bodyOf(stateOf(graded('low', 'low', 0))));
    excludes(low, en.unconfirmedLabel);
    includes(low, `| ${en.riskWorstCaseLabel} | ${en.noLimitValue} | \`low\` |`);
    const person = stateOf(graded('medium', 'high', 1).add('risk.graded', { grade: 'medium', note: null }));
    const decided = decisionOf(person);
    assert.deepEqual([decided.event, decided.approval.conditions['worst-case']], ['APPROVE', { holds: true, worstCase: 'medium', limit: 'high', assessor: 'high' }]);
    const head = headOf(bodyOf(person));
    excludes(head, en.unconfirmedLabel);
    includes(head, `| ${en.riskWorstCaseLabel} | ${en.noLimitValue} | \`medium\` (${en.personGradeValue}) |`);
    includes(head, `${en.notUsedLabels.assessor}: \`medium\`, \`high\` (${en.notUsedValue}).`);
  });

  it('gives the line in the floor with its number and no link, since the floor lists no fact', () => {
    for (const [words, language] of [[en, 'en'], [ko, 'ko']] as const) {
      const body = floorOf(stateOf(graded('medium', 'high', 2), language));
      includes(body, line(words, '2', 'many'));
      excludes(body, '[2](#where-to-look)');
      includes(body, `| ${words.riskWorstCaseLabel} | ${words.noLimitValue} | \`high\` |`);
    }
  });

  it('gives the minor findings the policy does not weigh, as minor-ok does', () => {
    includes(headOf(bodyOf(stateOf(graded('medium', 'high', 1)))), `${en.notUsedLabels.minor}: fix 0, ask the author 0, fix against a written rule 0.`);
  });

  it('keeps the block of minor-ok: no line of the facts not confirmed, and the limit medium for the worst case', () => {
    const state = stateOf(graded('low', 'medium', 1, 'minor-ok'));
    assert.equal(decisionOf(state).event, 'APPROVE');
    const head = headOf(bodyOf(state));
    excludes(head, en.unconfirmedLabel);
    excludes(head, en.noLimitValue);
    includes(head, `| ${en.riskWorstCaseLabel} | \`medium\` | \`medium\` |`);
  });

  it('names in the line of no approval the grade with the limit medium, and not the worst case, for a high grade', () => {
    const state = stateOf(graded('high', 'high', 0));
    const decided = decisionOf(state);
    assert.deepEqual([decided.event, decided.approval.reasons], ['COMMENT', ['grade']]);
    const head = headOf(bodyOf(state, decided));
    assert.equal(head, 'Approval: not given. Policy: `minor-ok-any-worst-case`. Not met: risk of the change: `high` (the policy requires `medium`).\n\n');
    excludes(head, en.riskWorstCaseLabel);
  });
});
