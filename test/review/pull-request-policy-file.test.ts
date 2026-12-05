import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RunState } from '../../src/checkpoint/fold.ts';
import { repositoryConfigPath } from '../../src/config/files.ts';
import { approvalOf } from '../../src/review/approval.ts';
import { pullRequestWordTables } from '../../src/review/pull-request-words.ts';
import { renderedOf } from '../helpers/pull-request-review.ts';
import { approvingPullRequest, assessorAnswers } from '../helpers/review-history.ts';

// The case of the repository's file that the line of no approval gives for the reason policy-file (R11, PD22 of the review that approves).

const en = pullRequestWordTables.en;

/** A run with `clean` that the assessor grades low and whose two findings are left as is, so only the repository's file can prevent its approval. */
const approvable = (): RunState => {
  const leftAlone = ['RIPPLE-1', 'SWEEP-1'].map((id) => ({ id, decision: 'leave', grounds: 'the line is outside the change', fix: null, leave: { reason: 'outside-change-not-regression', supersededBy: null }, ask: null, departure: null }));
  return approvingPullRequest('clean', assessorAnswers({ grade: 'low', worstCase: 'low', unconfirmed: [] }), leftAlone).fold();
};

/** `state` with `files` more changed paths and the excluded paths `paths` of `count`. */
const scoped = (state: RunState, files: readonly string[], paths: readonly string[], count: number): RunState => {
  const scope = state.scope!;
  return { ...state, scope: { ...scope, files: [...scope.files, ...files.map((path) => ({ ...scope.files[0]!, path }))], excluded: { paths: [...paths], count } } };
};

/** The words of the condition not met in the line of no approval of `state`, as `approvalOf` decides it. */
const notMet = (state: RunState): string => {
  const recorded = state.review!.configuration.settings!;
  const approval = approvalOf({ reviewed: state, run: state, policy: { policy: 'clean', layer: recorded.layers['review.approval' as never] ?? 'repository' }, author: 'octo-author', readAccount: () => 'acme-review-bot' });
  assert.deepEqual([approval.event, approval.approval.reasons], ['COMMENT', ['policy-file']]);
  const body = renderedOf(state, null, undefined, { approval }).body;
  const line = body.split('\n').find((text) => text.startsWith(`${en.approvalLabel}: ${en.approvalValues['not-given']}.`));
  assert.ok(line !== undefined, `a line of no approval in:\n${body}`);
  return line.slice(line.indexOf(`${en.notMetLabel}: `) + en.notMetLabel.length + 2);
};

describe('the case of the repository\'s file in the line of no approval', () => {
  it('says the change edits the file when its files name it, even when the run leaves paths it excluded unnamed', () => {
    assert.equal(notMet(scoped(approvable(), [repositoryConfigPath], ['gen/a.ts'], 2001)), `${en.policyFileReasonLabels.edits}.`);
  });

  it('says the change edits the file when the paths it excluded name it, even when the run leaves others unnamed', () => {
    assert.equal(notMet(scoped(approvable(), [], [repositoryConfigPath], 2001)), `${en.policyFileReasonLabels.edits}.`);
  });

  it('says the file can be among the paths the run does not name when nothing it names is the file', () => {
    assert.equal(notMet(scoped(approvable(), [], ['gen/a.ts'], 2001)), `${en.policyFileReasonLabels.unnamed}.`);
  });

  it('says the change edits the file when the run names each path it excluded', () => {
    assert.equal(notMet(scoped(approvable(), [repositoryConfigPath], [], 0)), `${en.policyFileReasonLabels.edits}.`);
  });
});
