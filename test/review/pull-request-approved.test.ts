import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RunState } from '../../src/checkpoint/fold.ts';
import { approvalOf, type ApprovalOutcome } from '../../src/review/approval.ts';
import { pullRequestWordTables } from '../../src/review/pull-request-words.ts';
import { renderedOf } from '../helpers/pull-request-review.ts';
import { approvingPullRequest, assessorAnswers } from '../helpers/review-history.ts';

// The one step that reads an approval as every condition evaluated and true, which the approval block and the sentence on trust render from (R9, R10, TD6 of the review that approves).

const en = pullRequestWordTables.en;

/** A run with `clean` that approves: the assessor grades it low and its two findings are left as is. */
const approvable = (): RunState => {
  const leftAlone = ['RIPPLE-1', 'SWEEP-1'].map((id) => ({ id, decision: 'leave', grounds: 'the line is outside the change', fix: null, leave: { reason: 'outside-change-not-regression', supersededBy: null }, ask: null, departure: null }));
  return approvingPullRequest('clean', assessorAnswers({ grade: 'low', worstCase: 'low', unconfirmed: [] }), leftAlone).fold();
};

/** The approval decision of `state` under `clean`, posted by `acme-review-bot`. */
const decisionOf = (state: RunState): ApprovalOutcome => {
  const recorded = state.review!.configuration.settings!;
  return approvalOf({ reviewed: state, run: state, policy: { policy: 'clean', layer: recorded.layers['review.approval' as never] ?? 'repository' }, author: 'octo-author', readAccount: () => 'acme-review-bot' });
};

describe('an approval as the body reads it', () => {
  const state = approvable();
  const approved = decisionOf(state);

  it('renders the approval block and the sentence on trust of an approval whose conditions were each evaluated', () => {
    assert.equal(approved.event, 'APPROVE');
    const body = renderedOf(state, null, undefined, { approval: approved }).body;
    assert.ok(body.includes(`${en.approvalLabel}: ${en.approvalValues.given}.`), body);
    assert.ok(body.includes('`acme-review-bot`'), body);
    assert.ok(body.includes(en.approvalTrust.code), body);
  });

  it('renders neither for an approval that lacks a condition the block gives, rather than failing', () => {
    for (const missing of [{ grade: null }, { 'worst-case': null }, { findings: null }, { account: null }, { account: { holds: true, login: null } }]) {
      const outcome: ApprovalOutcome = { ...approved, approval: { ...approved.approval, conditions: { ...approved.approval.conditions, ...missing } } as ApprovalOutcome['approval'] };
      const body = renderedOf(state, null, undefined, { approval: outcome }).body;
      assert.ok(!body.includes(`${en.approvalLabel}: ${en.approvalValues.given}.`), `no approval block for ${JSON.stringify(missing)}:\n${body}`);
      assert.ok(!body.includes(en.approvalTrust.code), `no sentence on trust for ${JSON.stringify(missing)}`);
    }
  });
});
