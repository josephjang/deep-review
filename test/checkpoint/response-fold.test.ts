import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { originOf } from '../../src/checkpoint/answer-state.ts';
import { demandOf } from '../../src/checkpoint/demand-state.ts';
import { InvalidHistoryError } from '../../src/checkpoint/errors.ts';
import { originFaultsV2, originsCarriedV1, publishPreparedV3, settingsRecordedV4, settingsRecordedV5 } from '../../src/checkpoint/events.ts';
import { preparedVersion } from '../../src/checkpoint/publish-fold.ts';
import { recordedResponse, recordsResponses } from '../../src/checkpoint/settings-state.ts';
import {
  approvingPullRequest,
  assessedReported,
  carriedEntry,
  History,
  originDecisions,
  originOfValue,
  publication,
  pullRequestScope,
  respondingPullRequest,
  settingsBlockV4,
  settingsBlockV5,
  withCarried,
  withResponses,
} from '../helpers/review-history.ts';

const refuses = (history: History, pattern: RegExp): void => {
  assert.throws(() => history.fold(), (error: unknown) => error instanceof InvalidHistoryError && pattern.test(error.message), pattern.source);
};

/** The history with each event of `kind` given `change` over its payload, at `version` if given. */
const changed = (history: History, kind: string, change: (payload: Record<string, unknown>) => Record<string, unknown>, version?: number): History => {
  const result = new History();
  for (const event of history.events) result.add(event.kind, event.kind === kind ? change(event.payload as Record<string, unknown>) : event.payload, event.kind === kind ? version ?? event.version : event.version);
  return result;
};

/** RIPPLE-1 fixed and SWEEP-1 left as outside the change, each `existing`, as the decider decides them. */
const existingDecisions: Record<string, unknown>[] = originDecisions.map((decision) => ({ ...decision, origin: originOfValue('existing') }));

/** A match of an earlier judgment of run-0, with a reason. */
const match = (finding: string, reason = 'the same read of the null'): Record<string, unknown> => ({ run: 'run-0', finding, reason });

// R5, R10, TD4 of what a review asks.
describe('review.configured@17 and @18', () => {
  it('folds a read-only run of a pull request at version 18 and a run of no pull request at version 17, each with the 3 responses and their layer', () => {
    const pulled = respondingPullRequest({ major: 'follow-up', minor: 'leave' }).review();
    assert.equal(recordsResponses(pulled.configuration), true);
    assert.deepEqual([pulled.explanationStep, pulled.writtenForm, pulled.assessmentStep], [true, true, true], 'every rule of version 16');
    assert.deepEqual(recordedResponse(pulled.configuration, 'minor'), { name: 'findings.existing.minor', value: 'leave', layer: 'repository' });
    assert.deepEqual(recordedResponse(pulled.configuration, 'critical'), { name: 'findings.existing.critical', value: 'act', layer: 'repository' });
    const unpulled = withResponses(assessedReported(), { major: 'leave', layer: 'operator' }).review();
    assert.deepEqual([unpulled.explanationStep, unpulled.assessmentStep], [false, true], 'every rule of version 14');
    assert.deepEqual(recordedResponse(unpulled.configuration, 'major'), { name: 'findings.existing.major', value: 'leave', layer: 'operator' });
  });

  it('gives no response for a run configured before the 3 settings', () => {
    const review = approvingPullRequest().review();
    assert.equal(recordsResponses(review.configuration), false);
    assert.equal(recordedResponse(review.configuration, 'major'), null);
  });

  it('refuses a critical leave that reaches the rule past every input guard, as a configuration patched in memory holds it (PD4)', () => {
    const { configuration } = respondingPullRequest({ major: 'follow-up' }, existingDecisions).review();
    const settings = configuration.settings as NonNullable<typeof configuration.settings>;
    const patched = { ...configuration, settings: { ...settings, values: { ...settings.values, 'findings.existing.critical': 'leave' } } } as unknown as typeof configuration;
    assert.throws(() => recordedResponse(patched, 'critical'), /findings\.existing\.critical recorded as leave, which its schema refuses/);
    assert.equal(recordedResponse(patched, 'major')?.value, 'follow-up', 'the other severities read as recorded');
  });

  it('refuses version 18 on a run that fixes, naming version 17, and on a scope with no pull request', () => {
    const values = settingsBlockV5().values as object;
    refuses(changed(respondingPullRequest(), 'review.configured', (old) => ({ ...old, fix: true, checks: { timeoutMs: 600_000 }, fixes: { batchSize: 4 }, settings: { ...settingsBlockV5(), values: { ...values, 'checks.build': null, 'checks.typecheck': null, 'checks.lint': null, 'checks.test': null } } })), /in a run that fixes, which records version 17/);
    const unnamedScope: Record<string, unknown> = { ...pullRequestScope };
    delete unnamedScope.pullRequest;
    const unnamedRequest: Record<string, unknown> = { ...pullRequestScope.request };
    delete unnamedRequest.pullRequest;
    refuses(changed(respondingPullRequest(), 'scope.captured', () => ({ ...unnamedScope, request: unnamedRequest }), 2), /is configured to explain its review for a pull request, but its scope names none/);
  });

  it('holds the record to the values of each setting: no leave for critical, and a layer for each of the 3', () => {
    const block = settingsBlockV5() as { values: Record<string, unknown>; layers: Record<string, unknown> };
    assert.equal(settingsRecordedV5.safeParse(block).success, true);
    assert.equal(settingsRecordedV5.safeParse({ ...block, values: { ...block.values, 'findings.existing.critical': 'leave' } }).success, false, 'a critical finding never takes leave (PD4)');
    assert.equal(settingsRecordedV5.safeParse({ ...block, values: { ...block.values, 'findings.existing.minor': 'ignore' } }).success, false);
    const layers = Object.fromEntries(Object.entries(block.layers).filter(([name]) => name !== 'findings.existing.major'));
    assert.equal(settingsRecordedV5.safeParse({ ...block, layers }).success, false, 'each of the 3 has its layer');
    const fixing = settingsBlockV4(true) as { values: Record<string, unknown> };
    assert.equal(settingsRecordedV4.safeParse(fixing).success, true);
    assert.equal(settingsRecordedV4.safeParse({ ...fixing, values: { ...fixing.values, 'review.language': 'en' } }).success, false, 'version 4 holds no setting of version 2');
  });
});

// R22, TD7, TD12 of what a review asks.
describe('origins.carried@1', () => {
  const decided = (): History => respondingPullRequest({ major: 'follow-up' }, existingDecisions);

  it('folds the earlier judgments, none or more, before the decisions', () => {
    assert.deepEqual(withCarried(decided(), []).review().carried, []);
    const entry = carriedEntry('run-0', 'RIPPLE-1', 'existing');
    assert.deepEqual(withCarried(decided(), [entry], { 'RIPPLE-1': match('RIPPLE-1') }).review().carried, [entry]);
    assert.equal(decided().review().carried, null, 'a run that carried nothing has none');
  });

  it('refuses a second event, one after the decisions, one in a run of no pull request, and an entry of the run itself', () => {
    const twice = new History();
    for (const event of withCarried(decided(), []).events) {
      twice.add(event.kind, event.payload, event.version);
      if (event.kind === 'origins.carried') twice.add('origins.carried', { entries: [] });
    }
    refuses(twice, /carries earlier judgments twice/);
    refuses(decided().add('origins.carried', { entries: [] }), /carries earlier judgments after the run recorded its decisions/);
    refuses(withCarried(withResponses(assessedReported()), []), /carries earlier judgments into a run whose scope names no pull request/);
    refuses(withCarried(decided(), [carriedEntry('run-1', 'RIPPLE-1', 'existing')]), /carries a judgment of finding RIPPLE-1 of the run itself/);
  });

  it('holds the entries to their limit and refuses 2 entries of the same finding of the same run', () => {
    const entry = carriedEntry('run-0', 'RIPPLE-1', 'existing');
    assert.equal(originsCarriedV1.safeParse({ entries: [entry, { ...entry, run: 'run-2' }] }).success, true);
    assert.equal(originsCarriedV1.safeParse({ entries: [entry, entry] }).success, false);
    assert.equal(originsCarriedV1.safeParse({ entries: Array.from({ length: 51 }, (_, at) => ({ ...entry, finding: `RIPPLE-${String(at + 1)}` })) }).success, false, 'at most 50');
    assert.equal(originsCarriedV1.safeParse({ entries: [{ ...entry, value: 'unknown' }] }).success, false);
  });
});

// R23, R25, TD9 of what a review asks.
describe('decisions.recorded@4', () => {
  const decided = (): History => respondingPullRequest({ major: 'follow-up' }, existingDecisions.map((decision) => (decision.id === 'RIPPLE-1' ? { ...decision, origin: originOfValue('introduced') } : decision)));
  const entries = [carriedEntry('run-0', 'RIPPLE-1', 'existing'), carriedEntry('run-0', 'OLD-1', 'introduced')];

  it('folds each decision with its match, and the carried origin applies as a person\'s', () => {
    const review = withCarried(decided(), entries, { 'RIPPLE-1': match('RIPPLE-1') }).review();
    assert.deepEqual(review.decisions?.map((decision) => decision.match), [match('RIPPLE-1'), null]);
    const origin = originOf(review, 'RIPPLE-1');
    assert.deepEqual([origin?.value, origin?.by, origin?.decided, origin?.decider.value, origin?.person?.carried], ['existing', 'person', 'existing', 'introduced', { run: 'run-0', finding: 'RIPPLE-1', number: 1, reason: 'the same read of the null' }]);
    assert.equal(demandOf(review, 'RIPPLE-1', 'decided').reason, 'setting');
  });

  it('lets an origin a person records in the run apply before the carried one', () => {
    const review = withCarried(decided(), entries, { 'RIPPLE-1': match('RIPPLE-1') }).add('origin.judged', { id: 'RIPPLE-1', value: 'introduced', note: null }).review();
    const origin = originOf(review, 'RIPPLE-1');
    assert.deepEqual([origin?.value, origin?.person?.carried, origin?.decided], ['introduced', null, 'existing']);
    assert.deepEqual([demandOf(review, 'RIPPLE-1').reason, demandOf(review, 'RIPPLE-1', 'decided').reason], ['fix', 'setting']);
  });

  it('is recorded only in a run that carried an entry, which records no other version', () => {
    assert.deepEqual(withCarried(decided(), entries).review().decisions?.map((decision) => decision.match), [null, null], 'a decision may match no entry');
    const atVersion3 = changed(withCarried(decided(), entries), 'decisions.recorded', (payload) => ({ ...payload, decisions: (payload.decisions as Record<string, unknown>[]).map(({ match: _match, ...decision }) => decision) }), 3);
    refuses(atVersion3, /records its decisions with no match in a run that recorded earlier judgments of its pull request, which records version 4/);
    const noEntry = changed(withCarried(decided(), []), 'decisions.recorded', (payload) => ({ ...payload, decisions: (payload.decisions as Record<string, unknown>[]).map((decision) => ({ ...decision, match: null })) }), 4);
    refuses(noEntry, /records its decisions with a match in a run that recorded no earlier judgment of its pull request, which records version 3/);
  });

  it('refuses a match that names no entry, a blank reason, and a decision left outside the change whose match a person judged made by the change (R25)', () => {
    refuses(withCarried(decided(), entries, { 'RIPPLE-1': match('NONE-1') }), /matches RIPPLE-1 to finding NONE-1 of run run-0, which no earlier judgment of the run names/);
    refuses(withCarried(decided(), entries, { 'RIPPLE-1': match('RIPPLE-1', ' . ') }), /records the decision of RIPPLE-1, which gives a match whose reason is blank/);
    refuses(withCarried(decided(), entries, { 'SWEEP-1': match('OLD-1') }), /records the decision of SWEEP-1, which is left as `outside-change-not-regression`, and its match names an earlier judgment of a person, `introduced`/);
  });

  it('matches a judgment existing to one finding at most, and a judgment that the change made the defect to more', () => {
    refuses(withCarried(decided(), entries, { 'RIPPLE-1': match('RIPPLE-1'), 'SWEEP-1': match('RIPPLE-1') }), /matches both RIPPLE-1 and SWEEP-1 to finding RIPPLE-1 of run run-0, whose judgment `existing` names one finding at most/);
    const twice = withCarried(respondingPullRequest({}, existingDecisions.map((decision) => ({ ...decision, decision: 'fix', fix: originDecisions[0]!.fix, leave: null, grounds: 'g' }))), entries, { 'RIPPLE-1': match('OLD-1'), 'SWEEP-1': match('OLD-1') });
    assert.deepEqual(twice.review().decisions?.map((decision) => decision.match?.finding), ['OLD-1', 'OLD-1']);
  });

  it('gives the faults of the origin with the match', () => {
    const leave = { decision: 'leave', leave: { reason: 'outside-change-not-regression' }, origin: { value: 'existing', basis: 'b' }, match: { reason: 'r' } } as const;
    assert.deepEqual(originFaultsV2(leave, { value: 'existing' }), []);
    assert.equal(originFaultsV2(leave, { value: 'worsened' }).length, 1);
    assert.equal(originFaultsV2(leave, null).length, 0, 'no match, no fault of it');
    assert.equal(originFaultsV2({ ...leave, decision: 'fix', leave: null, match: { reason: '​' } }, { value: 'introduced' }).length, 1);
  });
});

// R15, TD6 of what a review asks.
describe('publish.prepared@3', () => {
  const approving = (left: readonly unknown[]): Record<string, unknown> => ({
    policy: 'clean',
    layer: 'repository',
    author: 'octo-author',
    conditions: {
      findings: { holds: true, findings: [], answers: [], left },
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
  });
  const leftEntry = (change: Record<string, unknown> = {}): Record<string, unknown> => ({ finding: 'RIPPLE-1', setting: 'findings.existing.major', value: 'follow-up', layer: 'repository', source: 'decider', ...change });
  const responding = (): History => respondingPullRequest({ major: 'follow-up' }, existingDecisions);

  it('is prepared in a run that records the responses, with the findings a setting leaves, and posted at version 2', () => {
    const state = responding().add('publish.prepared', publication(1, { event: 'APPROVE', approval: approving([leftEntry()]) }), 3)
      .add('publish.posted', { marker: 'deep-review publication run-1 1', review: { id: 7, url: 'https://github.com/octo/parse/pull/42#pullrequestreview-7' }, comments: [], state: 'APPROVED', account: 'acme-review-bot' }, 2).fold();
    assert.equal(state.publications.at(-1)?.status, 'posted');
  });

  it('is refused at version 2 in a run that records the responses, and at version 3 in a run that records none', () => {
    const v2 = approving([]);
    const conditions = v2.conditions as { findings: Record<string, unknown> };
    const findings = Object.fromEntries(Object.entries(conditions.findings).filter(([name]) => name !== 'left'));
    refuses(responding().add('publish.prepared', publication(1, { event: 'APPROVE', approval: { ...v2, conditions: { ...conditions, findings } } }), 2), /prepares a publication at version 2 in a run whose configuration prepares them at version 3/);
    refuses(approvingPullRequest('clean').add('publish.prepared', publication(1, { event: 'APPROVE', approval: approving([]) }), 3), /prepares a publication at version 3 in a run whose configuration prepares them at version 2/);
  });

  it('holds each finding a setting leaves to the run: a ranked finding, the setting of its severity, and the value and the layer the run recorded', () => {
    const prepare = (entry: Record<string, unknown>): History => responding().add('publish.prepared', publication(1, { event: 'APPROVE', approval: approving([entry]) }), 3);
    refuses(prepare(leftEntry({ finding: 'NONE-1' })), /names NONE-1 among the findings a setting leaves, which is not a finding of the run/);
    refuses(prepare(leftEntry({ setting: 'findings.existing.minor' })), /leaves RIPPLE-1, a major finding, by findings.existing.minor, not by findings.existing.major/);
    refuses(prepare(leftEntry({ value: 'leave' })), /leaves RIPPLE-1 by findings.existing.major at leave set by repository, which is not the setting the run recorded/);
    refuses(prepare(leftEntry({ layer: 'operator' })), /which is not the setting the run recorded/);
  });

  it('is the version publish prepares with an approval decision in a run that records the responses, and no other run (preparedVersion)', () => {
    const prepared = (approval: Record<string, unknown> | null) => publication(1, approval === null ? {} : { event: 'APPROVE', approval }) as never;
    assert.equal(preparedVersion(responding().review(), prepared(approving([]))), 3);
    assert.equal(preparedVersion(approvingPullRequest('clean').review(), prepared(approving([]))), 2);
    assert.equal(preparedVersion(responding().review(), prepared(null)), 1, 'a run with no policy records no approval decision');
  });

  it('never names a finding both among those that prevent the approval and among those a setting leaves', () => {
    const payload = publication(1, { event: 'COMMENT', approval: { ...approving([leftEntry()]), conditions: { ...(approving([]).conditions as object), findings: { holds: false, findings: ['RIPPLE-1'], answers: [], left: [leftEntry()] }, account: null, author: null }, reasons: ['findings'] } });
    assert.equal(publishPreparedV3.safeParse(payload).success, false);
  });
});
