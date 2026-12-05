import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { InvalidHistoryError } from '../../src/checkpoint/errors.ts';
import { postedReviewOf, recordedPolicyOf } from '../../src/checkpoint/publish-fold.ts';
import { settingOf, settingsRecordVersion } from '../../src/config/record.ts';
import {
  approvingPullRequest,
  assessedPullRequest,
  assessorAnswers,
  assessorFails,
  decisions,
  History,
  pin,
  publication,
  pullRequestScope,
  reference,
  settingsBlockV2,
  settingsBlockV3,
} from '../helpers/review-history.ts';

/** The decisions of a run that leaves each of its two findings as outside the change. */
const leftAlone = decisions.map((decision) => ({ ...decision, decision: 'leave', grounds: 'the line is outside the change, which neither caused nor worsened it', fix: null, leave: { reason: 'outside-change-not-regression', supersededBy: null }, ask: null, departure: null }));

/** An assessment of `low`, at worst `low`, with no fact it could not confirm. */
const lowRisk = assessorAnswers({ grade: 'low', worstCase: 'low', unconfirmed: [] });

/** The approval decision of a run with `clean` that approves, as `publish.prepared@2` records it, with `change` over it. */
const approving = (change: Record<string, unknown> = {}): Record<string, unknown> => ({
  policy: 'clean',
  layer: 'repository',
  author: 'octo-author',
  conditions: {
    findings: { holds: true, findings: [], answers: [] },
    graded: { holds: true, source: 'assessor' },
    grade: { holds: true, grade: 'low', limit: 'low' },
    'worst-case': { holds: true, worstCase: 'low', limit: 'low' },
    'policy-file': { holds: true },
    continuation: { holds: true },
    refusal: { holds: true },
    account: { holds: true, login: 'acme-review-bot' },
    author: { holds: true },
  },
  reasons: [],
  ...change,
});

/** The approval decision of a comment of a run with `clean`, whose findings and grade are not true. */
const commenting = (): Record<string, unknown> => approving({
  conditions: {
    ...(approving().conditions as object),
    findings: { holds: false, findings: ['RIPPLE-1'], answers: [] },
    grade: { holds: false, grade: 'medium', limit: 'low' },
    'worst-case': { holds: false, worstCase: 'high', limit: 'low' },
    account: null,
    author: null,
  },
  reasons: ['findings', 'grade', 'worst-case'],
});

/** A publication at version 2 that approves, or that `event` and `approval` say. */
const preparedV2 = (serial: number, event = 'APPROVE', approval: Record<string, unknown> = approving()): Record<string, unknown> => publication(serial, { event, approval });

/** The history with its scope captured as `change` says over the scope of the pull request. */
const capturedWith = (history: History, change: Record<string, unknown>): History => {
  const result = new History();
  for (const event of history.events) result.add(event.kind, event.kind === 'scope.captured' ? { ...pullRequestScope, ...change } : event.payload, event.version);
  return result;
};

const refuses = (history: History, pattern: RegExp): void => {
  assert.throws(() => history.fold(), (error: unknown) => error instanceof InvalidHistoryError && pattern.test(error.message), pattern.source);
};

// R1, R16, TD1 of the review that approves.
describe('review.configured@16', () => {
  it('folds a read-only run of a pull request that records its policy, with every rule of version 15', () => {
    const review = approvingPullRequest('minor-ok').review();
    assert.deepEqual([review.explanationStep, review.writtenForm, review.assessmentStep], [true, true, true]);
    assert.equal(settingsRecordVersion(review.configuration), 3);
    assert.deepEqual(settingOf(review.configuration, 'review.approval'), { value: 'minor-ok', layer: 'repository' });
    assert.deepEqual(recordedPolicyOf(review), { policy: 'minor-ok', layer: 'repository' });
  });

  it('gives no policy for a run configured at version 15 or before', () => {
    const review = assessedPullRequest().review();
    assert.equal(settingsRecordVersion(review.configuration), 2);
    assert.deepEqual(settingOf(review.configuration, 'review.approval'), { value: null, layer: null });
    assert.equal(recordedPolicyOf(review), null);
  });

  it('refuses one that fixes and one whose scope names no pull request, as version 15 does', () => {
    const configuredAs = (payload: (old: Record<string, unknown>) => Record<string, unknown>, history = approvingPullRequest()): History => {
      const result = new History();
      for (const event of history.events) result.add(event.kind, event.kind === 'review.configured' ? payload(event.payload as Record<string, unknown>) : event.payload, event.version);
      return result;
    };
    const values = settingsBlockV3().values as object;
    refuses(configuredAs((old) => ({ ...old, fix: true, checks: { timeoutMs: 600_000 }, fixes: { batchSize: 4 }, settings: settingsBlockV3('clean', 'repository', { values: { ...values, 'checks.build': null, 'checks.typecheck': null, 'checks.lint': null, 'checks.test': null } }) })), /is configured to explain its review in a run that fixes/);
    const unnamedScope: Record<string, unknown> = { ...pullRequestScope };
    delete unnamedScope.pullRequest;
    const unnamedRequest: Record<string, unknown> = { ...pullRequestScope.request };
    delete unnamedRequest.pullRequest;
    const unscoped = new History();
    for (const event of approvingPullRequest().events) unscoped.add(event.kind, event.kind === 'scope.captured' ? { ...unnamedScope, request: unnamedRequest } : event.payload, event.kind === 'scope.captured' ? 2 : event.version);
    refuses(unscoped, /is configured to explain its review for a pull request, but its scope names none/);
  });

  it('holds version 16 to version 3 of the record, and version 15 to version 2', () => {
    const at = (settings: unknown, version: number): History => {
      const result = new History();
      for (const event of assessedPullRequest().events) result.add(event.kind, event.kind === 'review.configured' ? { ...(event.payload as object), settings } : event.payload, event.kind === 'review.configured' ? version : event.version);
      return result;
    };
    refuses(at(settingsBlockV2(), 16), /review\.configured@16\) has a payload its schema rejects/);
    refuses(at(settingsBlockV3(), 15), /review\.configured@15\) has a payload its schema rejects/);
    refuses(at(settingsBlockV3('always'), 16), /review\.configured@16\) has a payload its schema rejects/);
    assert.equal(at(settingsBlockV3('never', 'default'), 16).fold().review?.configuration.settings?.values['review.approval' as 'review.base'], 'never');
  });
});

// R8, R12, TD2, TD3, TD7 of the review that approves.
describe('a publication of a run that records its policy', () => {
  const approvable = (): History => approvingPullRequest('clean', lowRisk, leftAlone);

  it('is prepared at version 2 with its approval decision, and posted at version 2 with the state and the account', () => {
    const state = approvable().add('publish.prepared', preparedV2(1), 2).add('publish.posted', { marker: 'deep-review publication run-1 1', review: { id: 7, url: 'https://github.com/octo/parse/pull/42#pullrequestreview-7' }, comments: [], state: 'APPROVED', account: 'acme-review-bot[bot]' }, 2).fold();
    const last = state.publications.at(-1)!;
    assert.equal(last.status, 'posted');
    assert.deepEqual(postedReviewOf(state), { url: 'https://github.com/octo/parse/pull/42#pullrequestreview-7', state: 'APPROVED' });
  });

  it('gives no state of a review posted at version 1', () => {
    const state = assessedPullRequest().add('publish.prepared', publication(1)).add('publish.posted', { marker: 'deep-review publication run-1 1', review: { id: 7, url: 'https://github.com/octo/parse/pull/42#pullrequestreview-7' }, comments: [] }).fold();
    assert.deepEqual(postedReviewOf(state), { url: 'https://github.com/octo/parse/pull/42#pullrequestreview-7', state: null });
    assert.equal(postedReviewOf(assessedPullRequest().fold()), null);
  });

  it('is refused at version 1, and one of a run that records no policy is refused at version 2', () => {
    refuses(approvable().add('publish.prepared', publication(1)), /prepares a publication at version 1 in a run that records the policy of its review/);
    refuses(assessedPullRequest().add('publish.prepared', preparedV2(1, 'COMMENT', commenting()), 2), /prepares a publication at version 2 in a run that records no policy of its review/);
  });

  it('is posted at the version it was prepared at', () => {
    const posted = { marker: 'deep-review publication run-1 1', review: { id: 7, url: 'https://github.com/octo/parse/pull/42#pullrequestreview-7' }, comments: [] };
    refuses(approvable().add('publish.prepared', preparedV2(1), 2).add('publish.posted', posted), /posts at version 1 the publication deep-review publication run-1 1, which was prepared at version 2/);
    refuses(assessedPullRequest().add('publish.prepared', publication(1)).add('publish.posted', { ...posted, state: 'COMMENTED', account: null }, 2), /posts at version 2 the publication deep-review publication run-1 1, which was prepared at version 1/);
  });

  it('decides with the policy and the layer the run recorded', () => {
    refuses(approvable().add('publish.prepared', preparedV2(1, 'APPROVE', approving({ policy: 'minor-ok', conditions: { ...(approving().conditions as object), grade: { holds: true, grade: 'low', limit: 'medium' }, 'worst-case': { holds: true, worstCase: 'low', limit: 'medium' } } })), 2), /decides with the policy minor-ok set by repository, not the run's, clean set by repository/);
    refuses(approvable().add('publish.prepared', preparedV2(1, 'APPROVE', approving({ layer: 'flag' })), 2), /set by flag, not the run's, clean set by repository/);
  });

  it('records a comment whatever the minimum conditions are', () => {
    assert.equal(approvingPullRequest().add('publish.prepared', preparedV2(1, 'COMMENT', commenting()), 2).fold().publications.length, 1);
  });

  it('refuses an approval whose minimum conditions do not hold, also when the record says each condition is true', () => {
    refuses(approvingPullRequest('clean', assessorFails, leftAlone).add('publish.prepared', preparedV2(1), 2), /approves a change that has no grade of the risk/);
    refuses(approvingPullRequest('clean', assessorAnswers({ grade: 'high', worstCase: 'high', unconfirmed: [] }), leftAlone).add('publish.prepared', preparedV2(1), 2), /approves a change whose grade of the risk is high/);
    refuses(approvingPullRequest('clean', assessorAnswers({ grade: 'low', worstCase: 'medium' }), leftAlone).add('publish.prepared', preparedV2(1), 2), /approves a change whose worst case, medium, is above the limit of clean, low/);
    const minorOk = approving({ policy: 'minor-ok', conditions: { ...(approving().conditions as object), grade: { holds: true, grade: 'medium', limit: 'medium' }, 'worst-case': { holds: true, worstCase: 'medium', limit: 'medium' } } });
    refuses(approvingPullRequest('minor-ok', assessorAnswers(), leftAlone).add('publish.prepared', preparedV2(1, 'APPROVE', minorOk), 2), /approves a change whose worst case, high, is above the limit of minor-ok, medium/);
    assert.equal(approvingPullRequest('minor-ok', assessorAnswers({ grade: 'medium', worstCase: 'medium', unconfirmed: [] }), leftAlone).add('publish.prepared', preparedV2(1, 'APPROVE', minorOk), 2).fold().publications.length, 1);
    const policyFile = { path: '.deep-review/config.toml', status: 'modified', symlink: false, before: { blob: reference('a') }, after: { blob: reference('b') } };
    refuses(capturedWith(approvable(), { files: [...pullRequestScope.files, policyFile] }).add('publish.prepared', preparedV2(1), 2), /approves a change that edits the repository's file/);
    refuses(capturedWith(approvable(), { request: { ...pullRequestScope.request, exclude: ['.deep-review/**'] }, excluded: { paths: ['.deep-review/config.toml'], count: 1 } }).add('publish.prepared', preparedV2(1), 2), /approves a change that edits the repository's file/);
    refuses(capturedWith(approvable(), { request: { ...pullRequestScope.request, exclude: ['dist/**'] }, excluded: { paths: Array.from({ length: 2000 }, (_, index) => `dist/${String(index)}.js`), count: 2001 } }).add('publish.prepared', preparedV2(1), 2), /or one that does not name every path it excluded/);
    assert.equal(capturedWith(approvable(), { request: { ...pullRequestScope.request, exclude: ['dist/**'] }, excluded: { paths: ['dist/a.js'], count: 1 } }).add('publish.prepared', preparedV2(1), 2).fold().publications.length, 1);
  });

  it('checks the minimum conditions with a person\'s grade in place of the assessment, for the grade and the worst case', () => {
    const graded = (grade: string, assess = assessorAnswers({ grade: 'high', worstCase: 'high', unconfirmed: [] })): History => approvingPullRequest('clean', assess, leftAlone).add('risk.graded', { grade, note: null });
    assert.equal(graded('low').add('publish.prepared', preparedV2(1), 2).fold().publications.length, 1, 'a person\'s low grade stands for the assessor\'s high one');
    assert.equal(graded('low', assessorFails).add('publish.prepared', preparedV2(1), 2).fold().publications.length, 1, 'and for an assessment that failed');
    refuses(graded('medium', lowRisk).add('publish.prepared', preparedV2(1), 2), /worst case, medium, is above the limit of clean, low/);
    refuses(graded('high', lowRisk).add('publish.prepared', preparedV2(1), 2), /grade of the risk is high/);
    refuses(graded('high', lowRisk).add('risk.graded', { grade: 'low', note: null }).add('risk.graded', { grade: 'high', note: null }).add('publish.prepared', preparedV2(1), 2), /grade of the risk is high/);
  });

  it('refuses an approval of a run continued into its fix pass, and takes its comment', () => {
    const continued = approvable().add('fix.pinned', pin());
    refuses(continued.clone().add('publish.prepared', preparedV2(1), 2), /approves a run that was continued into its fix pass/);
    const comment = approving({ conditions: { ...(approving().conditions as object), continuation: { holds: false }, account: null, author: null }, reasons: ['continued'] });
    assert.equal(continued.add('publish.prepared', preparedV2(1, 'COMMENT', comment), 2).fold().publications.length, 1);
  });

  it('records a refused approval as dropped, as version 1 records any refused post, and the next publication after it', () => {
    const state = approvable()
      .add('publish.prepared', preparedV2(1), 2)
      .add('publish.dropped', { marker: 'deep-review publication run-1 1', reason: 'refused', status: 422, message: 'Can not approve your own pull request' })
      .add('publish.prepared', preparedV2(2, 'COMMENT', approving({ conditions: { ...(approving().conditions as object), refusal: { holds: false }, account: null, author: null }, reasons: ['github-refused'] })), 2)
      .fold();
    assert.deepEqual(state.publications.map((entry) => entry.status), ['dropped', 'prepared']);
  });
});
