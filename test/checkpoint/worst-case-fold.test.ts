import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { InvalidHistoryError } from '../../src/checkpoint/errors.ts';
import { publishPreparedV3, publishPreparedV4, reviewConfiguredV22, reviewConfiguredV23 } from '../../src/checkpoint/events.ts';
import { preparedVersion, recordedPolicyOf } from '../../src/checkpoint/publish-fold.ts';
import { settingsRecordVersion } from '../../src/config/record.ts';
import {
  assessorAnswers,
  History,
  leftAlone,
  lowRisk,
  originDecisions,
  originOfValue,
  publication,
  pullRequestScope,
  reference,
  worstCaseLimitsPullRequest,
} from '../helpers/review-history.ts';
import type { Responses } from '../helpers/demand.ts';

const refuses = (history: History, pattern: RegExp): void => {
  assert.throws(() => history.fold(), (error: unknown) => error instanceof InvalidHistoryError && pattern.test(error.message), pattern.source);
};

/** The 2 limits of each approving value (Table 1 of the design of a policy that approves with any worst case). */
const limits = {
  clean: { grade: 'low', worstCase: 'low' },
  'minor-ok': { grade: 'medium', worstCase: 'medium' },
  'minor-ok-any-worst-case': { grade: 'medium', worstCase: 'high' },
} as const;
type Approving = keyof typeof limits;

/** The decisions of a run that leaves each of its two findings as outside the change, each `existing`: a run an approving policy can approve. */
const leftExisting: Record<string, unknown>[] = leftAlone.map((decision) => ({ ...decision, settled: [], origin: originOfValue('existing') }));

/** RIPPLE-1 fixed and SWEEP-1 left as outside the change, each `existing`, as the decider decides them. */
const existingDecisions: Record<string, unknown>[] = originDecisions.map((decision) => ({ ...decision, origin: originOfValue('existing') }));

/** A read-only run of a pull request at version 23 that records `policy`, assessed as `assess` records it, whose findings are left alone. */
const configured = (policy: Approving = 'minor-ok-any-worst-case', assess: (history: History) => History = assessorAnswers(), decided: Record<string, unknown>[] = leftExisting, responses: Responses = {}, version: 22 | 23 = 23): History =>
  worstCaseLimitsPullRequest(policy, assess, decided, responses, version);

/** The approval decision of a run of `policy` that approves with `grade` and `worstCase`, as version 3 of the decision records it, `left` the findings a setting leaves, with `change` over it. */
const approving = (policy: Approving = 'minor-ok-any-worst-case', grade = 'medium', worstCase = 'high', left: readonly unknown[] = [], change: Record<string, unknown> = {}): Record<string, unknown> => ({
  policy,
  layer: 'repository',
  author: 'octo-author',
  conditions: {
    findings: { holds: true, findings: [], answers: [], left },
    graded: { holds: true, source: 'assessor' },
    grade: { holds: true, grade, limit: limits[policy].grade },
    'worst-case': { holds: true, worstCase, limit: limits[policy].worstCase },
    'policy-file': { holds: true },
    continuation: { holds: true },
    refusal: { holds: true },
    account: { holds: true, login: 'acme-review-bot' },
    author: { holds: true },
  },
  reasons: [],
  ...change,
});

/** A publication that approves with `approval`. */
const prepared = (approval: Record<string, unknown> = approving()): Record<string, unknown> => publication(1, { event: 'APPROVE', approval });

/** The history with its scope captured as `change` says over the scope of the pull request. */
const capturedWith = (history: History, change: Record<string, unknown>): History => {
  const result = new History();
  for (const event of history.events) result.add(event.kind, event.kind === 'scope.captured' ? { ...pullRequestScope, ...change } : event.payload, event.version);
  return result;
};

const posted = { marker: 'deep-review publication run-1 1', review: { id: 7, url: 'https://github.com/octo/parse/pull/42#pullrequestreview-7' }, comments: [], state: 'APPROVED', account: 'acme-review-bot' };

// R1, R9, TD4, TD7 of a policy that approves with any worst case.
describe('review.configured@23', () => {
  it('records each of the 4 values of the policy, and says in the state of the review that the run has the 2 limits of each policy', () => {
    for (const policy of ['never', 'clean', 'minor-ok', 'minor-ok-any-worst-case'] as const) {
      const review = worstCaseLimitsPullRequest(policy, lowRisk, leftExisting).review();
      assert.deepEqual(recordedPolicyOf(review), { policy, layer: 'repository' }, policy);
      assert.equal(review.worstCaseLimits, true, policy);
      assert.deepEqual([review.explanationStep, review.writtenForm, review.assessmentStep], [true, true, true], policy);
    }
  });

  it('has the same settings as a run at version 22 with the same older value, which the state alone tells apart', () => {
    for (const policy of ['clean', 'minor-ok'] as const) {
      const older = configured(policy, lowRisk, leftExisting, {}, 22).review();
      const newer = configured(policy, lowRisk, leftExisting, {}, 23).review();
      assert.deepEqual(newer.configuration.settings, older.configuration.settings, policy);
      assert.deepEqual([older.worstCaseLimits, newer.worstCaseLimits], [false, true], policy);
      assert.deepEqual([settingsRecordVersion(older.configuration), settingsRecordVersion(newer.configuration)], [9, 9], 'version 10 of the record has the names of version 9');
    }
  });

  it('takes minor-ok-any-worst-case only at version 23, whose record of the settings takes it', () => {
    const event = configured('minor-ok-any-worst-case').events.find((entry) => entry.kind === 'review.configured')!;
    assert.equal(reviewConfiguredV23.safeParse(event.payload).success, true);
    assert.equal(reviewConfiguredV22.safeParse(event.payload).success, false);
  });

  it('refuses a run whose scope names no pull request, as version 22 does', () => {
    const unnamedScope: Record<string, unknown> = { ...pullRequestScope };
    delete unnamedScope.pullRequest;
    const unnamedRequest: Record<string, unknown> = { ...pullRequestScope.request };
    delete unnamedRequest.pullRequest;
    const unscoped = new History();
    for (const event of configured().events) unscoped.add(event.kind, event.kind === 'scope.captured' ? { ...unnamedScope, request: unnamedRequest } : event.payload, event.kind === 'scope.captured' ? 2 : event.version);
    refuses(unscoped, /is configured to explain its review for a pull request, but its scope names none/);
  });
});

// R2, R3, R9, TD1 to TD3, TD7 of a policy that approves with any worst case.
describe('publish.prepared@4', () => {
  it('records the approval of minor-ok-any-worst-case of a change whose worst case is high, its limit high, and is posted at version 2', () => {
    const state = configured().add('publish.prepared', prepared(), 4).add('publish.posted', posted, 2).fold();
    assert.equal(state.publications.at(-1)?.status, 'posted');
  });

  it('is refused in a run at version 22, and versions 2 and 3 are refused in a run at version 23, with the same settings', () => {
    const clean = approving('clean', 'low', 'low');
    refuses(configured('clean', lowRisk, leftExisting, {}, 22).add('publish.prepared', prepared(clean), 4), /prepares a publication at version 4 in a run not configured at review.configured@23, which prepares them at version 3 or lower/);
    assert.equal(configured('clean', lowRisk, leftExisting, {}, 22).add('publish.prepared', prepared(clean), 3).fold().publications.length, 1, 'a run at version 22 keeps version 3');
    refuses(configured('clean', lowRisk, leftExisting, {}, 23).add('publish.prepared', prepared(clean), 3), /prepares a publication at version 3 in a run configured at review.configured@23, which prepares them at version 4/);
    const conditions = clean.conditions as { findings: Record<string, unknown> };
    const findings = Object.fromEntries(Object.entries(conditions.findings).filter(([name]) => name !== 'left'));
    refuses(configured('clean', lowRisk, leftExisting, {}, 23).add('publish.prepared', prepared({ ...clean, conditions: { ...conditions, findings } }), 2), /prepares a publication at version 2 in a run configured at review.configured@23, which prepares them at version 4/);
  });

  it('is the version publish prepares with an approval decision in a run at version 23, and no run at version 22 (preparedVersion)', () => {
    const payload = (approval: Record<string, unknown> | null) => publication(1, approval === null ? {} : { event: 'APPROVE', approval }) as never;
    assert.equal(preparedVersion(configured('clean', lowRisk, leftExisting, {}, 23).review(), payload(approving('clean', 'low', 'low'))), 4);
    assert.equal(preparedVersion(configured('clean', lowRisk, leftExisting, {}, 22).review(), payload(approving('clean', 'low', 'low'))), 3);
    assert.equal(preparedVersion(configured('clean', lowRisk, leftExisting, {}, 23).review(), payload(null)), 1, 'a publication with no approval decision');
  });

  it('refuses a record whose limits are not the 2 limits of its policy, or whose conditions do not agree with them', () => {
    const parses = (approval: Record<string, unknown>): boolean => publishPreparedV4.safeParse(prepared(approval)).success;
    for (const policy of ['clean', 'minor-ok', 'minor-ok-any-worst-case'] as const) assert.equal(parses(approving(policy, 'low', 'low')), true, policy);
    const withLimits = (policy: Approving, grade: string, worstCase: string): Record<string, unknown> => {
      const approval = approving(policy, 'low', 'low');
      const conditions = approval.conditions as Record<string, Record<string, unknown>>;
      return { ...approval, conditions: { ...conditions, grade: { ...conditions.grade, limit: grade }, 'worst-case': { ...conditions['worst-case'], limit: worstCase } } };
    };
    assert.equal(parses(withLimits('minor-ok-any-worst-case', 'medium', 'medium')), false, 'the limit of the worst case of minor-ok-any-worst-case is high');
    assert.equal(parses(withLimits('minor-ok-any-worst-case', 'high', 'high')), false, 'its limit of the grade is medium');
    assert.equal(parses(withLimits('minor-ok', 'medium', 'high')), false, 'the limit of the worst case of minor-ok is medium');
    assert.equal(parses(withLimits('clean', 'low', 'medium')), false, 'the limit of the worst case of clean is low');
    const high = approving('minor-ok-any-worst-case', 'high', 'high');
    assert.equal(parses(high), false, 'a high grade never holds');
    const conditions = high.conditions as Record<string, Record<string, unknown>>;
    assert.equal(publishPreparedV4.safeParse(publication(1, { event: 'COMMENT', approval: { ...high, conditions: { ...conditions, grade: { ...conditions.grade, holds: false }, account: null, author: null }, reasons: ['grade'] } })).success, true, 'a comment for the grade alone');
    assert.equal(publishPreparedV3.safeParse(prepared(approving('minor-ok-any-worst-case', 'medium', 'medium', [], { conditions: { ...(approving().conditions as object), 'worst-case': { holds: true, worstCase: 'medium', limit: 'medium' } } }))).success, false, 'version 3 does not take the new value');
  });

  it('refuses an approval whose grade or worst case is above a limit of its policy, or that has no grade of the risk at most medium, also when the record says each condition is true', () => {
    refuses(configured('minor-ok-any-worst-case', assessorAnswers({ grade: 'high', worstCase: 'high', unconfirmed: [] })).add('publish.prepared', prepared(), 4), /approves a change whose grade of the risk is high/);
    refuses(configured('minor-ok', assessorAnswers()).add('publish.prepared', prepared(approving('minor-ok', 'medium', 'medium')), 4), /approves a change whose worst case, high, is above the limit of minor-ok, medium/);
    refuses(configured('clean', assessorAnswers({ grade: 'low', worstCase: 'medium' })).add('publish.prepared', prepared(approving('clean', 'low', 'low')), 4), /approves a change whose worst case, medium, is above the limit of clean, low/);
    refuses(configured('clean', assessorAnswers({ grade: 'medium', worstCase: 'medium', unconfirmed: [] })).add('publish.prepared', prepared(approving('clean', 'low', 'low')), 4), /approves a change whose grade of the risk, medium, is above the limit of clean, low/);
    refuses(configured('minor-ok-any-worst-case').add('risk.graded', { grade: 'high', note: null }).add('publish.prepared', prepared(), 4), /approves a change whose grade of the risk is high/);
    assert.equal(configured('minor-ok-any-worst-case').add('risk.graded', { grade: 'medium', note: null }).add('publish.prepared', prepared(approving('minor-ok-any-worst-case', 'medium', 'medium', [], { conditions: { ...(approving().conditions as object), graded: { holds: true, source: 'person' }, grade: { holds: true, grade: 'medium', limit: 'medium', assessor: 'medium' }, 'worst-case': { holds: true, worstCase: 'medium', limit: 'high', assessor: 'high' } } })), 4).fold().publications.length, 1, 'a person\'s grade of medium');
  });

  it('refuses an approval of minor-ok-any-worst-case of a change that edits the repository\'s file', () => {
    const policyFile = { path: '.deep-review/config.toml', status: 'modified', symlink: false, before: { blob: reference('a') }, after: { blob: reference('b') } };
    refuses(capturedWith(configured(), { files: [...pullRequestScope.files, policyFile] }).add('publish.prepared', prepared(), 4), /approves a change that edits the repository's file/);
  });

  it('applies each other rule of version 3: the policy and the layer of the run, and each finding a setting leaves held to the run', () => {
    refuses(configured().add('publish.prepared', prepared(approving('minor-ok', 'medium', 'medium')), 4), /decides with the policy minor-ok set by repository, not the run's, minor-ok-any-worst-case set by repository/);
    refuses(configured().add('publish.prepared', prepared(approving('minor-ok-any-worst-case', 'medium', 'high', [], { layer: 'flag' })), 4), /set by flag, not the run's, minor-ok-any-worst-case set by repository/);
    const responding = configured('minor-ok-any-worst-case', assessorAnswers(), existingDecisions, { major: 'follow-up' });
    const entry = (change: Record<string, unknown> = {}): Record<string, unknown> => ({ finding: 'RIPPLE-1', setting: 'findings.existing.major', value: 'follow-up', layer: 'repository', source: 'decider', ...change });
    assert.equal(responding.clone().add('publish.prepared', prepared(approving('minor-ok-any-worst-case', 'medium', 'high', [entry()])), 4).fold().publications.length, 1);
    refuses(responding.clone().add('publish.prepared', prepared(approving('minor-ok-any-worst-case', 'medium', 'high', [entry({ value: 'leave' })])), 4), /leaves RIPPLE-1 by findings.existing.major at leave set by repository, which is not the setting the run recorded/);
    assert.equal(publishPreparedV4.safeParse(publication(1, { event: 'COMMENT', approval: approving('minor-ok-any-worst-case', 'medium', 'high', [entry()], { conditions: { ...(approving().conditions as object), findings: { holds: false, findings: ['RIPPLE-1'], answers: [], left: [entry()] }, account: null, author: null }, reasons: ['findings'] }) })).success, false, 'no finding both prevents the approval and is left by a setting');
  });
});
