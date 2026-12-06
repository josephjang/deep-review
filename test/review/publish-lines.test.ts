import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ApprovalDecisionRecord } from '../../src/checkpoint/events.ts';
import type { RunState } from '../../src/checkpoint/fold.ts';
import type { ApprovalOutcome } from '../../src/review/approval.ts';
import { approvalDecisionLines, approvalLineOf } from '../../src/review/publish.ts';

/** The conditions of an approval of `clean` by `review-bot`, each true, the assessor's grades low. */
const approvingConditions: ApprovalDecisionRecord['conditions'] = {
  findings: { holds: true, findings: [], answers: [] },
  graded: { holds: true, source: 'assessor' },
  grade: { holds: true, grade: 'low', limit: 'low' },
  'worst-case': { holds: true, worstCase: 'low', limit: 'low' },
  'policy-file': { holds: true },
  continuation: { holds: true },
  refusal: { holds: true },
  account: { holds: true, login: 'review-bot' },
  author: { holds: true },
};

/** A decision of `policy` set by the repository's file, with `conditions` over those of an approval and `reasons`. */
function decision(conditions: Partial<ApprovalDecisionRecord['conditions']>, reasons: ApprovalDecisionRecord['reasons'], policy: ApprovalDecisionRecord['policy'] = 'clean'): ApprovalOutcome {
  return { event: reasons.length === 0 ? 'APPROVE' : 'COMMENT', approval: { policy, layer: 'repository', author: 'octo-author', conditions: { ...approvingConditions, ...conditions }, reasons } };
}

/** The publications of a run posted once with `outcome` at version 2, GitHub giving the review `state`. */
function postedWith(outcome: ApprovalOutcome, state: 'APPROVED' | 'COMMENTED' | null): Pick<RunState, 'publications'> {
  const marker = 'deep-review publication 00000000-0000-4000-8000-000000000000 1';
  const prepared = { marker, target: { host: 'github.com', owner: 'acme', repository: 'widgets', number: 42 }, commit: 'a'.repeat(40), payload: { sha256: 'b'.repeat(64), size: 1 }, places: [], secrets: 0, event: outcome.event, approval: outcome.approval };
  const posted = { marker, review: { id: 1, url: 'https://github.com/acme/widgets/pull/42#pullrequestreview-1' }, comments: [], state, account: 'review-bot' };
  return { publications: [{ status: 'posted', prepared, posted }] } as unknown as Pick<RunState, 'publications'>;
}

// R15 of the review that approves: what the dry run and the log give of the decision, and the line publish prints before the URL.
describe('the lines of the approval decision', () => {
  it('give the decision, the policy, its layer and the account, then each condition evaluated with whether it is true and its data', () => {
    assert.deepEqual(approvalDecisionLines(decision({}, [])), [
      'Approval decision: an approval. Policy: review.approval = clean, set by the repository\'s file. Account: review-bot.',
      '- findings: true; findings that prevent an approval: none.',
      '- graded: true; grade from the assessment.',
      '- grade: true; low, limit low.',
      '- worst-case: true; low, limit low.',
      '- policy-file: true.',
      '- continuation: true.',
      '- refusal: true.',
      '- account: true; login review-bot.',
      '- author: true; the pull request was opened by octo-author.',
    ]);
  });

  it('give for a comment each condition not true with its data, the answers used, a person\'s grade over the assessment\'s, and no line for a condition not evaluated', () => {
    const lines = approvalDecisionLines(decision({
      findings: { holds: false, findings: ['SCAN-1', 'SCAN-2'], answers: [{ finding: 'SCAN-2', option: 0, edits: true }, { finding: 'SCAN-3', option: 1, edits: false }] },
      graded: { holds: true, source: 'person' },
      grade: { holds: false, grade: 'medium', limit: 'low', assessor: 'low' },
      'worst-case': { holds: false, worstCase: 'medium', limit: 'low', assessor: null },
      'policy-file': { holds: false },
      continuation: { holds: false },
      refusal: { holds: false },
      account: null,
      author: null,
    }, ['findings', 'grade', 'worst-case', 'policy-file', 'continued', 'github-refused']));
    assert.deepEqual(lines, [
      'Approval decision: a comment. Policy: review.approval = clean, set by the repository\'s file.',
      '- findings: not true; findings that prevent an approval: SCAN-1, SCAN-2; answers used: SCAN-2 option 1, which edits the code; SCAN-3 option 2, which keeps the code.',
      '- graded: true; grade from a person.',
      '- grade: not true; medium, limit low; the assessment\'s low, not used.',
      '- worst-case: not true; medium, limit low; the assessment\'s none, not used.',
      '- policy-file: not true.',
      '- continuation: not true.',
      '- refusal: not true.',
    ]);
  });

  it('name each finding a setting leaves, with the setting, its value, its layer and who recorded the origin it used (R15 of what a review asks)', () => {
    const left = [
      { finding: 'SCAN-1', setting: 'findings.existing.major', value: 'follow-up', layer: 'repository', source: 'decider' },
      { finding: 'SCAN-2', setting: 'findings.existing.minor', value: 'leave', layer: 'repository', source: 'carried' },
    ];
    const lines = approvalDecisionLines(decision({ findings: { holds: true, findings: [], answers: [], left } as ApprovalDecisionRecord['conditions']['findings'] }, []));
    assert.equal(lines[1], "- findings: true; findings that prevent an approval: none; findings a setting leaves: SCAN-1 by findings.existing.major = follow-up, set by the repository's file, with the origin that deep-review recorded; SCAN-2 by findings.existing.minor = leave, set by the repository's file, with the origin that a person in an earlier run recorded.");
  });

  it('give no grade for a run with none, no name for an account GitHub does not name, and the account that opened the pull request', () => {
    const ungraded = approvalDecisionLines(decision({ graded: { holds: false, source: null }, grade: null, 'worst-case': null, account: null, author: null }, ['not-graded']));
    assert.deepEqual(ungraded.slice(1, 3), ['- findings: true; findings that prevent an approval: none.', '- graded: not true; grade from nobody.']);
    assert.equal(ungraded.length, 6, ungraded.join('\n'));
    assert.deepEqual(approvalDecisionLines(decision({ account: { holds: false, login: null }, author: null }, ['account-unknown'])).slice(-1), ['- account: not true; no name.']);
    const own = approvalDecisionLines(decision({ account: { holds: true, login: 'octo-author' }, author: { holds: false } }, ['own-pull-request']));
    assert.deepEqual([own[0], own.at(-1)], ['Approval decision: a comment. Policy: review.approval = clean, set by the repository\'s file. Account: octo-author.', '- author: not true; the pull request was opened by octo-author.']);
  });

  it('are none for the policy never and for a run with no policy (R2)', () => {
    assert.deepEqual(approvalDecisionLines(null), []);
    assert.deepEqual(approvalDecisionLines({ event: 'COMMENT', approval: { policy: 'never', layer: 'default', author: null, conditions: { findings: null, graded: null, grade: null, 'worst-case': null, 'policy-file': null, continuation: null, refusal: null, account: null, author: null }, reasons: ['policy-never'] } }), []);
  });
});

describe('the line publish prints before the URL', () => {
  it('says an approval only when GitHub recorded the state APPROVED, and names another state or one that is none of the five', () => {
    const approved = decision({}, []);
    assert.equal(approvalLineOf(postedWith(approved, 'APPROVED')), 'The review is an approval. Policy: review.approval = clean, set by the repository\'s file. Account: review-bot.');
    assert.equal(approvalLineOf(postedWith(approved, 'COMMENTED')), 'The review asked for an approval, and GitHub gave it the state COMMENTED.');
    assert.equal(approvalLineOf(postedWith(approved, null)), 'The review asked for an approval, and GitHub gave it a state that is none of the five states of a review.');
  });

  it('gives each reason of a comment in words, in the order of the conditions', () => {
    const reasons: [ApprovalDecisionRecord['reasons'][number], string][] = [
      ['findings', 'a finding is left to fix or to ask'],
      ['not-graded', 'the run has no grade of the risk'],
      ['grade', 'the grade of the risk is above the limit of the policy'],
      ['worst-case', 'the worst case is above the limit of the policy'],
      ['policy-file', 'the change edits the repository\'s file, or does not name each path it excluded'],
      ['continued', 'the run went on into its fix pass'],
      ['github-refused', 'GitHub refused the approval'],
      ['account-unknown', 'deep-review cannot name the account that posts'],
      ['own-pull-request', 'the account that posts opened the pull request'],
    ];
    for (const [reason, words] of reasons) assert.equal(approvalLineOf(postedWith(decision({}, [reason]), 'COMMENTED')), `The review is a comment. Reasons: ${words}.`);
    assert.equal(approvalLineOf(postedWith(decision({}, ['findings', 'grade']), 'COMMENTED')), 'The review is a comment. Reasons: a finding is left to fix or to ask; the grade of the risk is above the limit of the policy.');
    // Under minor-ok only a critical or major finding prevents the approval, and the words say so.
    assert.equal(approvalLineOf(postedWith(decision({}, ['findings'], 'minor-ok'), 'COMMENTED')), 'The review is a comment. Reasons: a critical or major finding is left to fix or to ask.');
  });

  it('is none for the policy never, for a run with no policy and for a run not posted (R2)', () => {
    const never: ApprovalOutcome = { event: 'COMMENT', approval: { policy: 'never', layer: 'default', author: null, conditions: { findings: null, graded: null, grade: null, 'worst-case': null, 'policy-file': null, continuation: null, refusal: null, account: null, author: null }, reasons: ['policy-never'] } };
    assert.equal(approvalLineOf(postedWith(never, 'COMMENTED')), null);
    assert.equal(approvalLineOf({ publications: [] }), null);
    const first = postedWith(decision({}, []), 'APPROVED').publications[0]!;
    const withoutPolicy = { publications: [{ ...first, prepared: { ...first.prepared, event: undefined, approval: undefined } }] };
    for (const key of ['event', 'approval'] as const) delete (withoutPolicy.publications[0]!.prepared as Record<string, unknown>)[key];
    assert.equal(approvalLineOf(withoutPolicy as unknown as Pick<RunState, 'publications'>), null);
  });
});
