import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { z } from 'zod';
import {
  angleFailedV1,
  answerPassV1,
  answerRecordedV1,
  answerSchemaV1,
  assessmentFailedV1,
  assessmentRecordedV1,
  attemptFailedV1,
  attemptFailedV2,
  attemptFailedV3,
  attemptFailedV4,
  attemptFailedV5,
  attemptFailedV6,
  attemptFailedV7,
  attemptFailedV8,
  attemptFailedV9,
  attemptFailedV10,
  blockerSchema,
  blockerSchemaV3,
  blockerSchemaV5,
  claimsLostV1,
  candidatesRecordedV1,
  candidatesRecordedV3,
  riskGradedV1,
  checkRanV1,
  checkRanV2,
  checkRanV3,
  checkRanV4,
  checkStartedV1,
  checkStartedV2,
  citedRunLimitsV1,
  comparisonWordsLengthV1,
  commitsCreatedV1,
  commitsDroppedV1,
  commitsPreparedV1,
  decisionsRecordedV1,
  decisionsRecordedV2,
  documentationPlannedV1,
  explanationRecordedV1,
  explanationRecordedV2,
  explanationRecordedV3,
  explanationRecordedV4,
  explanationRecordedV5,
  explanationRecordedV6,
  filesClaimedV1,
  fixPinnedV1,
  fixRecordedV1,
  fixRecordedV2,
  fixRecordedV3,
  fixRecordedV4,
  fixRecordedV5,
  fixReopenedV1,
  fixReopenedV2,
  groupUnverifiedV1,
  isDocumentItem,
  phaseFinishedV2,
  phaseFinishedV3,
  phaseFinishedV4,
  phaseFinishedV5,
  phaseFinishedV6,
  phaseFinishedV7,
  phaseFinishedV8,
  phaseFinishedV9,
  phaseFinishedV10,
  phaseStartedV1,
  phaseStartedV2,
  phaseStartedV3,
  phaseStartedV4,
  phaseStartedV5,
  phaseStartedV6,
  phaseStartedV7,
  phaseStartedV8,
  phaseStartedV9,
  publishDroppedV1,
  publishPostedV1,
  publishPreparedV1,
  recordedDecisionSchema,
  recordedTextLengthV1,
  reportWrittenV2,
  reportWrittenV3,
  reportWrittenV4,
  reportWrittenV5,
  reportWrittenV6,
  reportWrittenV7,
  reportWrittenV8,
  reportWrittenV9,
  reviewConfiguredV4,
  reviewConfiguredV5,
  reviewConfiguredV6,
  reviewConfiguredV7,
  reviewConfiguredV8,
  reviewConfiguredV9,
  reviewConfiguredV10,
  reviewConfiguredV11,
  reviewConfiguredV12,
  reviewConfiguredV13,
  reviewConfiguredV14,
  reviewConfiguredV15,
  reviewIdentifiersV1,
  reviewIdentifiersV2,
  reviewVocabularyV1,
  reviewVocabularyV2,
  reviewVocabularyV3,
  reviewVocabularyV4,
  reviewVocabularyV5,
  reviewVocabularyV6,
  reviewVocabularyV7,
  reviewVocabularyV8,
  reviewVocabularyV9,
  reviewVocabularyV10,
  reviewVocabularyV11,
  reviewVocabularyV12,
  reviewVocabularyV13,
  reviewVocabularyV14,
  reviewVocabularyV16,
  reviewVocabularyV17,
  reviewVocabularyV18,
  reviewVocabularyV19,
  reviewVocabularyV20,
  reviewVocabularyV21,
  reviewVocabularyV22,
  reviewVocabularyV23,
  relatedCitedV1,
  relatedCitedV2,
  reviewConfiguredV27,
  reviewConfiguredV28,
  valueJudgedV1,
  valueLimitsV1,
  valuesFailedV1,
  valuesRecordedV1,
  relatedNamedV2,
  relatedNamedV3,
  relatedReadersV1,
  relatedResolvedV1,
  relatedResolvedV2,
  decisionsRecordedV3,
  originJudgedV1,
  approvalVocabularyV1,
  approvalLimitsV1,
  publishPreparedV2,
  publishPostedV2,
  reviewConfiguredV16,
  reviewVocabularyV15,
  scopeCapturedV2,
  scopeCapturedV3,
  surveyFailedV1,
  treeRestoredV1,
  treeRevisedV1,
  treeRevisedV2,
  treeRevisedV3,
  unitUnattemptedV1,
  unitUnattemptedV2,
  verdictsRecordedV1,
  verdictsRecordedV2,
  verdictsRecordedV3,
  workerLostV1,
  workerLostV2,
  workerLostV3,
  workerLostV4,
  workerLostV5,
  workerLostV6,
  workerLostV7,
  workerLostV8,
  worktreeCheckedV2,
  worktreeCheckedV3,
  worktreeCheckedV4,
  worktreeCheckedV5,
  worktreeCheckedV6,
  worktreeCheckedV7,
  worktreeCheckedV8,
  worktreeCheckedV9,
  worktreeCheckedV10,
} from '../../src/checkpoint/events.ts';
import { hintRules } from '../../src/review/checks/discover.ts';
import { normalizeClaimPath } from '../../src/review/claims.ts';
import {
  angles,
  answerKinds,
  answerPhases,
  attemptFaults,
  baseReadings,
  baseSkipReasonKeys,
  candidateIdSchema,
  candidatePhases,
  checkBases,
  checkKinds,
  checkOrigins,
  checkOutcomes,
  checkPhases,
  clusterIdSchema,
  conventionLevels,
  decisionKinds,
  deduplicationPhases,
  editingPhases,
  changeConditions,
  riskGrades,
  origins,
  approvalReasons,
  gradeSources,
  reviewEvents,
  reviewStates,
  explanationParts,
  finderAngles,
  findingPlaces,
  fixPhases,
  fixStatuses,
  groupIdSchema,
  leaveReasons,
  lostClaimReasons,
  maxRecordedTextLength,
  phaseOutcomes,
  phases,
  placeReasons,
  publicationDropReasons,
  settleSteps,
  recordedBlockerCodes,
  repairUnitKey,
  severities,
  suiteResults,
  unconfirmedKinds,
  unitKeySchema,
  userRulesSettings,
  validationMethods,
  verdictBases,
  verdicts,
  verificationPhases,
  worktreeMoments,
  criticalResponses,
  demandKinds,
  demandReasons,
  existingResponses,
  citationPlaceKinds,
  citationResults,
  commitMarks,
  namedCauses,
  relatedRevisionKinds,
  relatedSourceKinds,
  resolvedCauses,
  visibilities,
  languageRules,
  publishForms,
  shortFields,
  actionabilityValues,
  actionCostChecks,
  addedInformationValues,
  reviewValues,
  statementParts,
  statementSourceKinds,
} from '../../src/review/vocabulary.ts';
import { maxQuoteLength } from '../../src/related/limits.ts';

// The review events freeze the vocabulary they record. If a test against
// today's vocabulary fails, the vocabulary changed: leave the frozen copies
// as they are, declare a new version of every event that carries the
// changed words, and point the test at that version's lists.

/** Today's phases less the related repositories', which version 19 added and every earlier version lacks. */
const phasesBeforeRelated = phases.filter((phase) => phase !== 'related');
/** The places of a finding that versions 1 to 4 of a publication record: a fixed list, since the settings of the minor findings added 2 (R10 of the minor findings in the posted review). */
const placesBeforeMinor: readonly string[] = ['line', 'body'];
/** The parts of the writer's answer that versions 16 to 21 record: today's less the 5 pieces of the short texts, which version 22 added. */
const explanationPartsBeforeShort = explanationParts.filter((part) => !part.startsWith('short-'));
/** Today's phases less the related repositories' and the explanation, which version 11 added and every earlier version lacks. */
const phasesBeforeExplanation = phasesBeforeRelated.filter((phase) => phase !== 'explanation');
/** Today's phases less the explanation and the checks on the base, which version 9 added and every earlier version lacks. */
const phasesBeforeBase = phasesBeforeExplanation.filter((phase) => phase !== 'base-checks');
/** Today's check phases less the checks on the base. */
const checkPhasesBeforeBase = checkPhases.filter((phase) => phase !== 'base-checks');
/** Today's phases less the checks on the base and the documentation step's, which version 8 added and every earlier version lacks. */
const phasesBeforeDocumentation = phasesBeforeBase.filter((phase) => phase !== 'documentation');
/** Today's editing phases less the documentation step's. */
const editingBeforeDocumentation = editingPhases.filter((phase) => phase !== 'documentation');
/** Today's phases less the documentation step's and the answer pass's two, which version 6 added and every earlier version lacks. */
const phasesBeforeAnswers = phasesBeforeDocumentation.filter((phase) => !(answerPhases as readonly string[]).includes(phase));
describe('the review vocabulary frozen by the v1 events', () => {
  it('is the vocabulary of the read-only review, word for word and in order, whatever today\'s says', () => {
    assert.deepEqual(reviewVocabularyV1, {
      angles: ['SCAN', 'REMOVALS', 'RIPPLE', 'FOOTGUNS', 'WRAPPERS', 'EFFICIENCY', 'DESIGN', 'DUPLICATION', 'ALTITUDE', 'CONVENTIONS'],
      finderAngles: ['REMOVALS', 'RIPPLE', 'FOOTGUNS', 'WRAPPERS', 'EFFICIENCY', 'DESIGN', 'DUPLICATION', 'ALTITUDE', 'CONVENTIONS'],
      phases: ['triage', 'finders', 'deduplication', 'verification', 'sweep', 'sweep-deduplication', 'sweep-verification', 'merge-rank', 'report'],
      candidatePhases: ['triage', 'finders', 'sweep'],
      deduplicationPhases: ['deduplication', 'sweep-deduplication'],
      verificationPhases: ['verification', 'sweep-verification'],
      phaseOutcomes: ['completed', 'degraded', 'blocked'],
      recordedBlockerCodes: ['worker-failed', 'budget', 'drift'],
      verdicts: ['CONFIRMED', 'PLAUSIBLE', 'REFUTED'],
      severities: ['critical', 'major', 'minor'],
    });
  });

  it('is today\'s vocabulary in every word the fix pass and the survey did not widen', () => {
    const { phases: frozenPhases, recordedBlockerCodes: frozenCodes, ...rest } = reviewVocabularyV1;
    assert.deepEqual(rest, { angles, finderAngles, candidatePhases, deduplicationPhases, verificationPhases, phaseOutcomes, verdicts, severities });
    assert.deepEqual(frozenPhases, phasesBeforeAnswers.filter((phase) => !(fixPhases as readonly string[]).includes(phase) && phase !== 'survey' && phase !== 'decision'), 'the fix pass added its five phases, the survey, the decision step, the documentation step, the checks on the base and the explanation one each, the answers two, and nothing else');
    assert.deepEqual(frozenCodes, recordedBlockerCodes.filter((code) => code !== 'check-unavailable' && code !== 'claims-lost'), 'the survey and the claims added a blocker code each and nothing else');
  });

  it('spells candidate ids, group ids and unit keys as today\'s vocabulary does', () => {
    assert.deepEqual(z.toJSONSchema(reviewIdentifiersV1.candidateId), z.toJSONSchema(candidateIdSchema));
    assert.deepEqual(z.toJSONSchema(reviewIdentifiersV1.groupId), z.toJSONSchema(groupIdSchema));
    assert.deepEqual(z.toJSONSchema(reviewIdentifiersV1.unitKey), z.toJSONSchema(unitKeySchema));
  });

  it('caps a recorded reason or detail at the length the engine cuts its text to', () => {
    assert.equal(recordedTextLengthV1, maxRecordedTextLength);
    const text = (length: number): string => 'x'.repeat(length);
    const cases: [string, (value: string) => unknown][] = [
      ['attempt.failed@1 reason', (reason) => attemptFailedV1.safeParse({ phase: 'triage', key: 'SCAN', workerId: '00000000-0000-4000-8000-000000000001', reason }).success],
      ['angle.failed@1 reason', (reason) => angleFailedV1.safeParse({ angle: 'RIPPLE', reason }).success],
      ['group.unverified@1 reason', (reason) => groupUnverifiedV1.safeParse({ phase: 'verification', groupId: 'g1', reason }).success],
      ['a blocker detail', (detail) => blockerSchema.safeParse({ code: 'drift', detail, action: 'restore it' }).success],
    ];
    for (const [name, accepts] of cases) {
      assert.equal(accepts(text(recordedTextLengthV1)), true, `${name} holds the cap`);
      assert.equal(accepts(text(recordedTextLengthV1 + 1)), false, `${name} refuses one more`);
      assert.equal(accepts(''), false, `${name} refuses empty text`);
    }
  });

  it('holds candidates.recorded@1 to the frozen count of finder angles, whatever the vocabulary says', () => {
    const leads = reviewVocabularyV1.finderAngles.map((angle) => ({ angle, lead: null }));
    const triage = { phase: 'triage', key: 'SCAN', workerId: '00000000-0000-4000-8000-000000000001', candidates: [] };
    assert.equal(candidatesRecordedV1.safeParse({ ...triage, leads }).success, true);
    assert.equal(candidatesRecordedV1.safeParse({ ...triage, leads: leads.slice(1) }).success, false, 'one lead short');
    assert.equal(candidatesRecordedV1.safeParse({ ...triage, leads: [...leads.slice(1), leads[1]] }).success, false, 'one angle twice');
    assert.equal(candidatesRecordedV1.safeParse({ ...triage, leads: [...leads, { angle: 'SCAN', lead: null }] }).success, false, 'SCAN is no finder angle');
  });
});

// Version 2 of the review events and version 1 of the fix pass's record the
// vocabulary the fix pass widened; the same rule holds them to today's.
describe('the review vocabulary frozen by the v2 events', () => {
  it('is the vocabulary of the fix pass, word for word and in order, whatever today\'s says', () => {
    assert.deepEqual(reviewVocabularyV2, {
      phases: [
        'triage', 'finders', 'deduplication', 'verification', 'sweep', 'sweep-deduplication', 'sweep-verification', 'merge-rank',
        'baseline-checks', 'fixes', 'checks', 'repair', 'repair-checks',
        'report',
      ],
      checkPhases: ['baseline-checks', 'checks', 'repair-checks'],
      editingPhases: ['fixes', 'repair'],
      phaseOutcomes: ['completed', 'degraded', 'blocked'],
      recordedBlockerCodes: ['worker-failed', 'budget', 'drift'],
      checkKinds: ['build', 'typecheck', 'lint', 'test'],
      checkOrigins: ['flag', 'taskfile', 'makefile', 'justfile', 'package', 'language', 'none'],
      checkOutcomes: ['passed', 'failed', 'timeout', 'not-started', 'skipped'],
      fixStatuses: ['applied', 'already-applied', 'deferred', 'blocked'],
      validationMethods: ['old-code', 'mutation', 'static', 'existing', 'limited'],
      suiteResults: ['pass', 'fail', 'not-run'],
    });
  });

  it('is today\'s vocabulary in every word the survey, the answers, the documentation step, the checks on the base and the explanation did not change, and its rules are the hints\' rules', () => {
    const { phases: frozenPhases, recordedBlockerCodes: frozenCodes, checkOrigins: frozenOrigins, checkPhases: frozenCheckPhases, editingPhases: frozenEditingPhases, checkOutcomes: frozenOutcomes, ...rest } = reviewVocabularyV2;
    assert.deepEqual(rest, { phaseOutcomes, checkKinds, fixStatuses, validationMethods, suiteResults });
    assert.deepEqual(frozenOutcomes, checkOutcomes.filter((outcome) => outcome !== 'cut'), 'resumable runs added the outcome cut and nothing else');
    assert.deepEqual(frozenPhases, phasesBeforeAnswers.filter((phase) => phase !== 'survey' && phase !== 'decision'), 'the survey, the decision step, the documentation step, the checks on the base and the explanation added a phase each, the answers two, and nothing else');
    assert.deepEqual(frozenCheckPhases, checkPhasesBeforeBase.filter((phase) => phase !== 'answer-checks'), 'the answers and the checks on the base added a check phase each, and nothing else');
    assert.deepEqual(frozenEditingPhases, editingBeforeDocumentation.filter((phase) => phase !== 'answer'), 'the documentation step and the answers added an editing phase each, and nothing else');
    assert.deepEqual(frozenCodes, recordedBlockerCodes.filter((code) => code !== 'check-unavailable' && code !== 'claims-lost'));
    // The origins a version 1 plan records are the flag and the manifest rules, which live on as the rules a hint names.
    assert.deepEqual(frozenOrigins, ['flag', ...hintRules]);
  });

  it('spells a cluster id and the repair\'s key as today\'s vocabulary does', () => {
    assert.deepEqual(z.toJSONSchema(reviewIdentifiersV2.clusterId), z.toJSONSchema(clusterIdSchema));
    assert.ok(reviewIdentifiersV2.repairKey.safeParse(repairUnitKey).success);
  });

  it('caps a recorded reason at the same length as version 1', () => {
    const text = (length: number): string => 'x'.repeat(length);
    const cases: [string, (value: string) => unknown][] = [
      ['attempt.failed@2 reason', (reason) => attemptFailedV2.safeParse({ phase: 'fixes', key: 'c1', workerId: '00000000-0000-4000-8000-000000000001', reason }).success],
      ['unit.unattempted@1 reason', (reason) => unitUnattemptedV1.safeParse({ phase: 'fixes', key: 'c1-1', cause: 'failures', reason }).success],
    ];
    for (const [name, accepts] of cases) {
      assert.equal(accepts(text(recordedTextLengthV1)), true, `${name} holds the cap`);
      assert.equal(accepts(text(recordedTextLengthV1 + 1)), false, `${name} refuses one more`);
    }
  });

  it('refuses a fix phase in every version 1 event that carries a phase, and accepts it in version 2', () => {
    const lost = { workerId: '00000000-0000-4000-8000-000000000001', phase: 'fixes', key: 'c1', reason: 'r' };
    assert.equal(workerLostV1.safeParse(lost).success, false);
    assert.equal(workerLostV2.safeParse(lost).success, true);
    assert.equal(phaseStartedV1.safeParse({ phase: 'repair', attempt: 1 }).success, false);
    assert.equal(phaseStartedV2.safeParse({ phase: 'repair', attempt: 1 }).success, true);
  });
});

// Version 3 of the review events and version 1 of the survey's record the
// vocabulary the survey widened; the same rule holds them to today's.
describe('the review vocabulary frozen by the v3 events', () => {
  it('is the vocabulary of the survey, word for word and in order, whatever today\'s says', () => {
    assert.deepEqual(reviewVocabularyV3, {
      phases: [
        'survey',
        'triage', 'finders', 'deduplication', 'verification', 'sweep', 'sweep-deduplication', 'sweep-verification', 'merge-rank',
        'baseline-checks', 'fixes', 'checks', 'repair', 'repair-checks',
        'report',
      ],
      phaseOutcomes: ['completed', 'degraded', 'blocked'],
      recordedBlockerCodes: ['worker-failed', 'budget', 'drift', 'check-unavailable'],
      checkKinds: ['build', 'typecheck', 'lint', 'test'],
      checkOrigins: ['flag', 'survey', 'none'],
      checkBases: ['stated', 'hint'],
      conventionLevels: ['repository', 'user'],
      userRulesSettings: ['ignore', 'apply', 'judge'],
    });
  });

  it('is today\'s vocabulary in every word the decision step, the claims, the documentation step, the checks on the base and the explanation did not widen', () => {
    const { phases: frozenPhases, recordedBlockerCodes: frozenCodes, ...rest } = reviewVocabularyV3;
    assert.deepEqual(rest, { phaseOutcomes, checkKinds, checkOrigins, checkBases, conventionLevels, userRulesSettings });
    assert.deepEqual(frozenPhases, phasesBeforeAnswers.filter((phase) => phase !== 'decision'), 'the decision step, the documentation step, the checks on the base and the explanation added a phase each, the answers two, and nothing else');
    assert.deepEqual(frozenCodes, recordedBlockerCodes.filter((code) => code !== 'claims-lost'), 'the claims added their blocker code and nothing else');
  });

  it('caps a recorded reason at the same length as version 1', () => {
    const text = (length: number): string => 'x'.repeat(length);
    const cases: [string, (value: string) => unknown][] = [
      ['attempt.failed@3 reason', (reason) => attemptFailedV3.safeParse({ phase: 'survey', key: 'survey', workerId: '00000000-0000-4000-8000-000000000001', reason }).success],
      ['survey.failed@1 reason', (reason) => surveyFailedV1.safeParse({ reason, conventions: [], userRules: [] }).success],
      ['a version 3 blocker detail', (detail) => blockerSchemaV3.safeParse({ code: 'check-unavailable', detail, action: 'install it' }).success],
    ];
    for (const [name, accepts] of cases) {
      assert.equal(accepts(text(recordedTextLengthV1)), true, `${name} holds the cap`);
      assert.equal(accepts(text(recordedTextLengthV1 + 1)), false, `${name} refuses one more`);
    }
  });

  it('refuses the survey in every version 2 event that carries a phase, and accepts it in version 3', () => {
    const workerId = '00000000-0000-4000-8000-000000000001';
    const check = { attempt: 1, moment: 'start', drifted: false, head: null, files: [], strays: [] };
    const spend = { workers: 1, seconds: 1, costUsd: null, costUnreported: null, inputTokens: null, cachedInputTokens: null, outputTokens: null };
    const report = { report: { sha256: 'a'.repeat(64), bytes: 1 }, statistics: { phases: [{ phase: 'survey', ...spend }], total: spend, budgetApplied: false }, patches: [] };
    const cases: [string, z.ZodType, z.ZodType, unknown][] = [
      ['phase.started', phaseStartedV2, phaseStartedV3, { phase: 'survey', attempt: 1 }],
      ['phase.finished', phaseFinishedV2, phaseFinishedV3, { phase: 'survey', attempt: 1, outcome: 'completed', blocker: null }],
      ['worktree.checked', worktreeCheckedV2, worktreeCheckedV3, { phase: 'survey', ...check }],
      ['attempt.failed', attemptFailedV2, attemptFailedV3, { phase: 'survey', key: 'survey', workerId, reason: 'r' }],
      ['worker.lost', workerLostV2, workerLostV3, { workerId, phase: 'survey', key: 'survey', reason: 'r' }],
      ['report.written', reportWrittenV2, reportWrittenV3, report],
    ];
    for (const [kind, older, newer, payload] of cases) {
      assert.equal(older.safeParse(payload).success, false, `${kind}@2 refuses the survey`);
      assert.equal(newer.safeParse(payload).success, true, `${kind}@3 accepts it`);
    }
  });

  it('records check-unavailable only from version 3 of phase.finished', () => {
    const blocked = { phase: 'survey', attempt: 1, outcome: 'blocked', blocker: { code: 'check-unavailable', detail: 'lint: ruff not found', action: 'install it' } };
    assert.equal(phaseFinishedV2.safeParse({ ...blocked, phase: 'triage' }).success, false);
    assert.equal(phaseFinishedV3.safeParse(blocked).success, true);
  });
});

// Version 4 of the review events and version 1 of the decision step's
// record the vocabulary the decision step widened; the same rule holds
// them to today's.
describe('the review vocabulary frozen by the v4 events', () => {
  const workerId = '00000000-0000-4000-8000-000000000001';

  it('is today\'s vocabulary in every word the answers, the documentation step, the checks on the base and the explanation did not widen', () => {
    assert.deepEqual(reviewVocabularyV4, { phases: phasesBeforeAnswers, decisionKinds, leaveReasons: ['outside-change-not-regression', 'superseded', 'intended'] });
  });

  it('caps a recorded reason at the same length as version 1', () => {
    const text = (length: number): string => 'x'.repeat(length);
    const cases: [string, (value: string) => unknown][] = [
      ['attempt.failed@4 reason', (reason) => attemptFailedV4.safeParse({ phase: 'decision', key: 'decision', workerId, reason }).success],
      ['a version 4 blocker detail', (detail) => phaseFinishedV4.safeParse({ phase: 'decision', attempt: 1, outcome: 'blocked', blocker: { code: 'worker-failed', detail, action: 'run it again' } }).success],
    ];
    for (const [name, accepts] of cases) {
      assert.equal(accepts(text(recordedTextLengthV1)), true, `${name} holds the cap`);
      assert.equal(accepts(text(recordedTextLengthV1 + 1)), false, `${name} refuses one more`);
    }
  });

  it('refuses the decision in every version 3 event that carries a phase, and accepts it in version 4', () => {
    const check = { attempt: 1, moment: 'start', drifted: false, head: null, files: [], strays: [] };
    const spend = { workers: 1, seconds: 1, costUsd: null, costUnreported: null, inputTokens: null, cachedInputTokens: null, outputTokens: null };
    const report = { report: { sha256: 'a'.repeat(64), bytes: 1 }, statistics: { phases: [{ phase: 'decision', ...spend }], total: spend, budgetApplied: false }, patches: [] };
    const cases: [string, z.ZodType, z.ZodType, unknown][] = [
      ['phase.started', phaseStartedV3, phaseStartedV4, { phase: 'decision', attempt: 1 }],
      ['phase.finished', phaseFinishedV3, phaseFinishedV4, { phase: 'decision', attempt: 1, outcome: 'completed', blocker: null }],
      ['worktree.checked', worktreeCheckedV3, worktreeCheckedV4, { phase: 'decision', ...check }],
      ['attempt.failed', attemptFailedV3, attemptFailedV4, { phase: 'decision', key: 'decision', workerId, reason: 'r' }],
      ['worker.lost', workerLostV3, workerLostV4, { workerId, phase: 'decision', key: 'decision', reason: 'r' }],
      ['report.written', reportWrittenV3, reportWrittenV4, report],
    ];
    for (const [kind, older, newer, payload] of cases) {
      assert.equal(older.safeParse(payload).success, false, `${kind}@3 refuses the decision`);
      assert.equal(newer.safeParse(payload).success, true, `${kind}@4 accepts it`);
    }
  });

  it('records a review.configured@5 exactly as version 4 records it: the version alone says the run decides', () => {
    assert.equal(reviewConfiguredV5, reviewConfiguredV4);
  });
});

describe('decisions.recorded@1', () => {
  const workerId = '00000000-0000-4000-8000-000000000001';
  const fix = { id: 'SCAN-1', decision: 'fix', grounds: 'one sound way', fix: { approach: 'guard the null', rejected: [] }, leave: null, ask: null, departure: null };
  const ask = {
    id: 'DESIGN-1',
    decision: 'ask',
    grounds: 'nothing states which',
    fix: null,
    leave: null,
    ask: { question: 'which?', options: [{ option: 'keep', cost: 'none', rule: 'keep it', edits: false }, { option: 'change', cost: 'callers', rule: 'change it', edits: true }], recommended: 1, applied: 0, searched: ['docs'] },
    departure: null,
  };
  const leave = { id: 'RIPPLE-1', decision: 'leave', grounds: 'the guard covers it', fix: null, leave: { reason: 'superseded', supersededBy: 'SCAN-1' }, ask: null, departure: null };
  const accepts = (...decisions: unknown[]): boolean => decisionsRecordedV1.safeParse({ workerId, decisions }).success;

  it('records a fix, an ask and a left finding, each with its one part', () => {
    assert.equal(accepts(fix, ask, leave), true);
    assert.equal(accepts({ ...fix, departure: { rule: 'the comment', source: 'a.ts:3', reason: 'its reason is the parse path only' } }), true, 'a fix may depart from a rule');
    assert.equal(accepts({ ...leave, leave: { reason: 'intended', supersededBy: null } }), true);
  });

  it('refuses a decision whose parts do not match it, a departure on anything but a fix, and an empty record', () => {
    assert.equal(accepts({ ...fix, fix: null }), false, 'a fix without its approach');
    assert.equal(accepts({ ...fix, leave: leave.leave }), false, 'a fix that also leaves');
    assert.equal(accepts({ ...ask, ask: null }), false, 'an ask without its question');
    assert.equal(accepts({ ...leave, leave: null }), false, 'a leave without its reason');
    assert.equal(accepts({ ...ask, departure: { rule: 'r', source: 's', reason: 'r' } }), false, 'an ask that departs');
    assert.equal(accepts({ ...leave, departure: { rule: 'r', source: 's', reason: 'r' } }), false, 'a leave that departs');
    assert.equal(accepts({ ...ask, decision: 'defer' }), false, 'a kind the vocabulary does not have');
    assert.equal(accepts(), false, 'no decision at all');
  });

  it('is one variant per decision kind of the frozen vocabulary, so each part is non-null exactly on its own kind', () => {
    assert.deepEqual(recordedDecisionSchema.options.map((variant) => variant.shape.decision.value), [...reviewVocabularyV4.decisionKinds]);
  });

  it('refuses an ask that recommends or applies an option it does not offer, or offers fewer than two', () => {
    assert.equal(accepts({ ...ask, ask: { ...ask.ask, applied: 2 } }), false);
    assert.equal(accepts({ ...ask, ask: { ...ask.ask, recommended: 2 } }), false);
    assert.equal(accepts({ ...ask, ask: { ...ask.ask, options: [ask.ask.options[0]], recommended: 0 } }), false);
    assert.equal(accepts({ ...ask, ask: { ...ask.ask, searched: [] } }), false, 'an ask names where it looked');
  });

  it('names a superseding finding exactly for a superseded one, and decides each finding once', () => {
    assert.equal(accepts(fix, { ...leave, leave: { reason: 'superseded', supersededBy: null } }), false);
    assert.equal(accepts(fix, { ...leave, leave: { reason: 'intended', supersededBy: 'SCAN-1' } }), false);
    assert.equal(accepts(fix, { ...fix, grounds: 'again' }), false, 'one finding twice');
  });

  it('caps each text at the decider\'s output schema\'s cap', () => {
    assert.equal(accepts({ ...fix, grounds: 'x'.repeat(1000) }), true);
    assert.equal(accepts({ ...fix, grounds: 'x'.repeat(1001) }), false);
    assert.equal(accepts({ ...fix, fix: { approach: 'x'.repeat(2001), rejected: [] } }), false);
  });
});

// Version 5 of phase.finished and attempt.failed, and version 1 of the
// claims' events, record the vocabulary commit series integrity widened;
// the same rule holds them to today's.
describe('the review vocabulary frozen by the v5 events', () => {
  const workerId = '00000000-0000-4000-8000-000000000001';

  it('is today\'s vocabulary, word for word and in order', () => {
    assert.deepEqual(reviewVocabularyV5, { recordedBlockerCodes, attemptFaults: attemptFaults.filter((fault) => fault !== 'cut' && fault !== 'limit'), lostClaimReasons });
  });

  it('records claims-lost only from version 5 of phase.finished, and only there', () => {
    const blocked = { phase: 'fixes', attempt: 1, outcome: 'blocked', blocker: { code: 'claims-lost', detail: 'the claims directory /s was removed while the run was editing', action: 'run the command again' } };
    assert.equal(blockerSchemaV3.safeParse(blocked.blocker).success, false);
    assert.equal(blockerSchemaV5.safeParse(blocked.blocker).success, true);
    assert.equal(phaseFinishedV4.safeParse(blocked).success, false);
    assert.equal(phaseFinishedV5.safeParse(blocked).success, true);
    assert.equal(phaseFinishedV5.safeParse({ ...blocked, outcome: 'completed' }).success, false, 'a blocker exactly when blocked');
  });

  it('requires a fault on attempt.failed@5, the unit\'s or the environment\'s, and caps its reason as version 1 does', () => {
    const failure = { phase: 'fixes', key: 'c1-1', workerId, reason: 'the claims directory was removed while the unit ran' };
    assert.equal(attemptFailedV5.safeParse(failure).success, false, 'no fault');
    for (const fault of reviewVocabularyV5.attemptFaults) assert.equal(attemptFailedV5.safeParse({ ...failure, fault }).success, true, fault);
    for (const fault of ['cut', 'limit']) assert.equal(attemptFailedV6.safeParse({ ...failure, fault }).success, false, `${fault} is version 7's`);
    assert.equal(attemptFailedV5.safeParse({ ...failure, fault: 'engine' }).success, false);
    assert.equal(attemptFailedV4.safeParse({ ...failure, fault: 'unit' }).success, false, 'version 4 has no fault');
    assert.equal(attemptFailedV5.safeParse({ ...failure, fault: 'unit', reason: 'x'.repeat(recordedTextLengthV1) }).success, true);
    assert.equal(attemptFailedV5.safeParse({ ...failure, fault: 'unit', reason: 'x'.repeat(recordedTextLengthV1 + 1) }).success, false);
  });

  it('leaves the version 4 vocabulary as the decision step froze it', () => {
    assert.deepEqual(reviewVocabularyV4, { phases: phasesBeforeAnswers, decisionKinds, leaveReasons: ['outside-change-not-regression', 'superseded', 'intended'] });
  });
});

// Version 6 of the review events and version 1 of the answers' events
// record the vocabulary the answers widened; the same rule holds them to
// today's.
describe('the review vocabulary frozen by the v6 events', () => {
  const workerId = '00000000-0000-4000-8000-000000000001';

  it('is today\'s vocabulary in every word the documentation step, the checks on the base and the explanation did not widen', () => {
    assert.deepEqual(reviewVocabularyV6, { phases: phasesBeforeDocumentation, editingPhases: editingBeforeDocumentation, checkPhases: checkPhasesBeforeBase, answerKinds });
  });

  it('refuses the answer pass\'s phases in the last version of every event that carries a phase, and accepts them in the new one', () => {
    const check = { attempt: 1, moment: 'start', drifted: false, head: null, files: [], strays: [] };
    const spend = { workers: 1, seconds: 1, costUsd: null, costUnreported: null, inputTokens: null, cachedInputTokens: null, outputTokens: null };
    const report = { report: { sha256: 'a'.repeat(64), bytes: 1 }, statistics: { phases: [{ phase: 'answer', ...spend }, { phase: 'answer-checks', ...spend }], total: spend, budgetApplied: false }, patches: [] };
    const answered = { phase: 'answer', key: 'pass-1', workerId, findings: [], drift: [], tests: [], suite: { result: 'not-run', command: '', failures: '' }, violations: [] };
    const revision = { phase: 'answer', source: { kind: 'fix', key: 'pass-1', workerId }, change: { findings: ['SCAN-1'], message: { subject: 'fix: Apply the answer', body: '' } }, files: [{ path: 'a.ts', status: 'modified', before: { blob: { sha256: 'd'.repeat(64), bytes: 1 } }, beforeSymlink: false, symlink: false, after: { blob: { sha256: 'e'.repeat(64), bytes: 1 } } }] };
    const ran = { phase: 'answer-checks', attempt: 1, kind: 'test', command: 'npm test', outcome: 'passed', exitCode: 0, signal: null, termination: 'exited', startedAt: '2026-10-12T00:00:00.000Z', endedAt: '2026-10-12T00:00:01.000Z', stdout: { sha256: 'b'.repeat(64), bytes: 1 }, stderr: { sha256: 'c'.repeat(64), bytes: 1 }, error: null };
    const cases: [string, z.ZodType, z.ZodType, unknown][] = [
      ['phase.started', phaseStartedV4, phaseStartedV5, { phase: 'answer', attempt: 1 }],
      ['phase.finished', phaseFinishedV5, phaseFinishedV6, { phase: 'answer-checks', attempt: 1, outcome: 'completed', blocker: null }],
      ['worktree.checked', worktreeCheckedV4, worktreeCheckedV5, { phase: 'answer', ...check }],
      ['attempt.failed', attemptFailedV5, attemptFailedV6, { phase: 'answer', key: 'pass-1', workerId, reason: 'r', fault: 'unit' }],
      ['worker.lost', workerLostV4, workerLostV5, { workerId, phase: 'answer', key: 'pass-1', reason: 'r' }],
      ['report.written', reportWrittenV4, reportWrittenV5, report],
      ['tree.revised', treeRevisedV1, treeRevisedV2, revision],
      ['fix.recorded', fixRecordedV1, fixRecordedV2, answered],
      ['check.ran', checkRanV1, checkRanV2, ran],
    ];
    for (const [kind, older, newer, payload] of cases) {
      assert.equal(older.safeParse(payload).success, false, `${kind}'s last version refuses an answer phase`);
      assert.equal(newer.safeParse(payload).success, true, `${kind}'s new version accepts it`);
    }
  });

  it('holds the new versions to the rules of the old: a blocker exactly when blocked, a skipped check with no process, a revision\'s findings by its source', () => {
    assert.equal(phaseFinishedV6.safeParse({ phase: 'answer', attempt: 1, outcome: 'completed', blocker: { code: 'budget', detail: 'd', action: 'a' } }).success, false);
    assert.equal(checkRanV2.safeParse({ phase: 'answer-checks', attempt: 1, kind: 'test', command: 'npm test', outcome: 'skipped', exitCode: null, signal: null, termination: 'exited', startedAt: '2026-10-12T00:00:00.000Z', endedAt: '2026-10-12T00:00:00.000Z', stdout: null, stderr: null, error: 'build failed' }).success, false);
    assert.equal(treeRevisedV2.safeParse({ phase: 'answer', source: { kind: 'fix', key: 'pass-1', workerId }, change: { findings: [], message: { subject: 's', body: '' } }, files: [{ path: 'a.ts', status: 'deleted', before: { blob: { sha256: 'd'.repeat(64), bytes: 1 } }, beforeSymlink: false, symlink: false, after: null }] }).success, false, 'a fix revision names a finding');
    assert.equal(fixRecordedV2.safeParse({ phase: 'answer-checks', key: 'pass-1', workerId, findings: [], drift: [], tests: [], suite: { result: 'not-run', command: '', failures: '' }, violations: [] }).success, false, 'no fixer runs in a check phase');
  });
});

describe('answer.recorded@1 and answer.pass@1', () => {
  const recorded = (change: Record<string, unknown> = {}): boolean => answerRecordedV1.safeParse({ id: 'DESIGN-1', answer: { kind: 'option', option: 1 }, note: null, ...change }).success;

  it('records an option by its index from 0, an acceptance and a rejection, each with a note or none', () => {
    assert.equal(recorded(), true);
    assert.equal(recorded({ answer: { kind: 'option', option: 0 }, note: 'the second caller needs it' }), true);
    assert.equal(recorded({ answer: { kind: 'accept' } }), true);
    assert.equal(recorded({ answer: { kind: 'reject' } }), true);
  });

  it('is one variant per answer kind of the frozen vocabulary, and refuses a fourth', () => {
    assert.deepEqual(answerSchemaV1.options.map((variant) => variant.shape.kind.value), [...reviewVocabularyV6.answerKinds]);
    assert.equal(recorded({ answer: { kind: 'defer' } }), false);
    assert.equal(recorded({ answer: { kind: 'free', text: 'something else' } }), false, 'no free-text answer (PD8)');
  });

  it('refuses an option that is no index, an acceptance or a rejection that names an option, and a stray field', () => {
    assert.equal(recorded({ answer: { kind: 'option', option: -1 } }), false);
    assert.equal(recorded({ answer: { kind: 'option', option: 1.5 } }), false);
    assert.equal(recorded({ answer: { kind: 'option' } }), false);
    assert.equal(recorded({ answer: { kind: 'accept', option: 0 } }), false);
    assert.equal(recorded({ answer: { kind: 'reject', option: 0 } }), false);
    assert.equal(recorded({ by: 'someone' }), false, 'no by on the answer');
  });

  it('refuses an id that is not a candidate id, an empty note and a note past 2000 characters', () => {
    assert.equal(recorded({ id: 'design-1' }), false);
    assert.equal(recorded({ note: '' }), false);
    assert.equal(recorded({ note: 'x'.repeat(2000) }), true);
    assert.equal(recorded({ note: 'x'.repeat(2001) }), false);
  });

  it('opens a pass over one finding or more, each once', () => {
    assert.equal(answerPassV1.safeParse({ ids: ['DESIGN-1'] }).success, true);
    assert.equal(answerPassV1.safeParse({ ids: ['DESIGN-1', 'SCAN-1'] }).success, true);
    assert.equal(answerPassV1.safeParse({ ids: [] }).success, false);
    assert.equal(answerPassV1.safeParse({ ids: ['DESIGN-1', 'DESIGN-1'] }).success, false);
    assert.equal(answerPassV1.safeParse({ ids: ['DESIGN-1'], extra: true }).success, false);
  });
});

describe('files.claimed@1', () => {
  const claim = (files: unknown[], change: Record<string, unknown> = {}): boolean => filesClaimedV1.safeParse({ phase: 'fixes', key: 'c1-1', cluster: 'c1', files, ...change }).success;

  it('records a batch\'s claims, each with its time or none for a late claim', () => {
    assert.equal(claim([{ path: 'test/a.test.ts', claimedAt: '2026-10-09T01:00:00.000Z' }, { path: 'docs/late.md', claimedAt: null }]), true);
  });

  it('refuses no file, more than 2000, one path twice, another phase, and a key or cluster not spelled as the plan spells them', () => {
    assert.equal(claim([]), false);
    assert.equal(claim(Array.from({ length: 2000 }, (_, index) => ({ path: `f${String(index)}`, claimedAt: null }))), true);
    assert.equal(claim(Array.from({ length: 2001 }, (_, index) => ({ path: `f${String(index)}`, claimedAt: null }))), false);
    assert.equal(claim([{ path: 'a', claimedAt: null }, { path: 'a', claimedAt: '2026-10-09T01:00:00.000Z' }]), false);
    assert.equal(claim([{ path: 'a', claimedAt: null }], { phase: 'repair' }), false);
    assert.equal(claim([{ path: 'a', claimedAt: null }], { key: 'repair' }), false);
    assert.equal(claim([{ path: 'a', claimedAt: null }], { cluster: 'C1' }), false);
    assert.equal(claim([{ path: 'a', claimedAt: 'yesterday' }]), false);
  });

  it('refuses a path that is not repository relative, leaves the tree or names .git', () => {
    for (const path of ['', '/etc/passwd', 'C:/x', '../x', 'a/../b', 'a//b', './a', 'a/', '.git/config', 'a/.GIT/b', 'a\\b']) assert.equal(claim([{ path, claimedAt: null }]), false, JSON.stringify(path));
  });

  // The claim command's rule is live and this schema is frozen, so they are
  // two copies: if this fails, the command changed, and a claim it now makes
  // needs a new version of the event rather than an edit of this one.
  it('records exactly the paths the claim command writes, as it spells them', () => {
    const commandWrites = (path: string): string | undefined => {
      try {
        return normalizeClaimPath(path);
      } catch {
        return undefined;
      }
    };
    const paths = [
      'a', 'src/a.ts', '.gitignore', 'a/.github/x', 'a/..b', '...', 'a.git/b', `${'x/'.repeat(499)}xx`, 'x'.repeat(1000), 'x'.repeat(1001),
      '', '.', './', '/a', '/', 'C:/x', 'c:x', 'C:\\x', '\\\\server\\share', 'a\\b', '.\\a', 'a/\\b', './a', 'a/./b', 'a/.',
      '..', '../x', 'a/../b', 'a/..', 'a//b', 'a/', '.git', '.git/config', 'a/.GIT/b', 'a/.Git', 'a\0b',
    ];
    for (const path of paths) {
      const written = commandWrites(path);
      // The schema takes a path just when the command takes it and writes it unchanged.
      assert.equal(claim([{ path, claimedAt: null }]), written === path, JSON.stringify(path));
      // A path the command refuses is refused in the spelling the command would have written.
      if (written === undefined) {
        const spelled = path.replaceAll('\\', '/').split('/').filter((part) => part !== '.').join('/');
        assert.equal(claim([{ path: spelled, claimedAt: null }]), false, JSON.stringify(spelled));
      }
    }
  });
});

describe('claims.lost@1', () => {
  const lost = (file: Record<string, unknown>, change: Record<string, unknown> = {}): boolean => claimsLostV1.safeParse({ phase: 'fixes', unit: 'c2-1', cluster: 'c2', files: [{ path: 'src/a.ts', claimedAt: null, ...file }], ...change }).success;

  it('names the holder exactly for a marker of a unit the plan has', () => {
    assert.equal(lost({ reason: 'owned', holder: 'c1' }), true);
    assert.equal(lost({ reason: 'held', holder: 'c1' }), true);
    assert.equal(lost({ reason: 'unplanned', holder: null }, { unit: 'not a key', cluster: 'anything' }), true, 'the marker\'s own strings');
    assert.equal(lost({ reason: 'unplanned', holder: 'c1' }), false);
    assert.equal(lost({ reason: 'owned', holder: null }), false);
    assert.equal(lost({ reason: 'stale', holder: null }), false);
  });

  it('refuses no file and another phase', () => {
    assert.equal(claimsLostV1.safeParse({ phase: 'fixes', unit: 'c2-1', cluster: 'c2', files: [] }).success, false);
    assert.equal(lost({ reason: 'owned', holder: 'c1' }, { phase: 'repair' }), false);
  });
});

describe('fix.pinned@1', () => {
  const flag = (kind: string, command: string | null = `npm run ${kind}`): Record<string, unknown> => (command === null ? { kind, command: null, origin: 'flag', reason: 'dropped by --no-check', source: null } : { kind, command, origin: 'flag', reason: null, source: null });
  const plan = checkKinds.map((kind) => flag(kind));
  const pinned = (change: Record<string, unknown> = {}): boolean => fixPinnedV1.safeParse({ checks: { timeoutMs: 600_000 }, fixes: { batchSize: 4 }, plannedChecks: null, ...change }).success;

  it('records the timeout and the batch size, with no plan or a plan of the flags\' four kinds in the order they run', () => {
    assert.equal(pinned(), true);
    assert.equal(pinned({ plannedChecks: plan }), true);
    assert.equal(pinned({ plannedChecks: [flag('build'), flag('typecheck', null), flag('lint', null), flag('test')] }), true, 'a kind dropped by --no-check');
  });

  it('refuses a plan with a kind missing, a kind twice, the kinds out of order, or a check the survey or nobody decided', () => {
    assert.equal(pinned({ plannedChecks: plan.slice(1) }), false, 'missing');
    assert.equal(pinned({ plannedChecks: [plan[0], plan[0], plan[2], plan[3]] }), false, 'twice');
    assert.equal(pinned({ plannedChecks: [plan[1], plan[0], plan[2], plan[3]] }), false, 'out of order');
    assert.equal(pinned({ plannedChecks: [{ kind: 'build', command: 'npm run build', origin: 'survey', reason: null, source: { path: 'ci.yml', quote: 'run: npm run build', basis: 'stated' } }, ...plan.slice(1)] }), false, 'the survey\'s');
    assert.equal(pinned({ plannedChecks: [{ kind: 'build', command: null, origin: 'none', reason: 'no build', source: null }, ...plan.slice(1)] }), false, 'nobody\'s');
  });

  it('holds the timeout and the batch size to review.configured@2\'s bounds, and requires both', () => {
    assert.equal(pinned({ checks: { timeoutMs: 0 } }), false);
    assert.equal(pinned({ fixes: { batchSize: 21 } }), false);
    assert.equal(pinned({ fixes: { batchSize: 0 } }), false);
    assert.equal(pinned({ checks: null }), false);
    assert.equal(pinned({ fixes: null }), false);
    assert.equal(pinned({ extra: true }), false);
  });
});

// Version 7 of attempt.failed, version 6 of worktree.checked, version 3 of
// check.ran and the new kinds of resumable runs record the vocabulary that
// resumable runs widened; the same rule holds them to today's.
describe('the review vocabulary frozen by the v7 events', () => {
  const workerId = '00000000-0000-4000-8000-000000000001';
  const blob = (fill: string): { blob: { sha256: string; bytes: number } } => ({ blob: { sha256: fill.repeat(64), bytes: 1 } });
  const ran = (change: Record<string, unknown> = {}): Record<string, unknown> => ({ phase: 'checks', attempt: 2, kind: 'test', command: 'npm test', outcome: 'passed', exitCode: 0, signal: null, termination: 'exited', startedAt: '2026-10-19T00:00:00.000Z', endedAt: '2026-10-19T00:00:01.000Z', stdout: blob('b').blob, stderr: blob('c').blob, error: null, replaces: null, ...change });

  it('is today\'s vocabulary, word for word and in order', () => {
    assert.deepEqual(reviewVocabularyV7, { checkOutcomes, attemptFaults, worktreeMoments });
  });

  it('refuses the new words in the last version of each event that carries them, and accepts them in the new one', () => {
    const cut = ran({ outcome: 'cut', exitCode: 143 });
    const cutV2 = Object.fromEntries(Object.entries(cut).filter(([key]) => key !== 'replaces'));
    assert.equal(checkRanV2.safeParse(cutV2).success, false, 'check.ran@2 refuses a cut run');
    assert.equal(checkRanV3.safeParse(cut).success, true);
    const failure = { phase: 'fixes', key: 'c1-1', workerId, reason: 'r' };
    for (const fault of ['cut', 'limit']) {
      assert.equal(attemptFailedV6.safeParse({ ...failure, fault }).success, false, `attempt.failed@6 refuses ${fault}`);
      assert.equal(attemptFailedV7.safeParse({ ...failure, fault }).success, true, fault);
    }
    assert.equal(attemptFailedV7.safeParse({ ...failure, fault: 'environment' }).success, true, 'the fault environment stays');
    const restored = { phase: 'checks', attempt: 2, moment: 'restored', drifted: false, head: null, files: [], strays: [] };
    assert.equal(worktreeCheckedV5.safeParse(restored).success, false);
    assert.equal(worktreeCheckedV6.safeParse(restored).success, true);
  });

  it('holds check.ran@3 to the rules of the old versions, a cut run to its exit, and what it replaces to an attempt and an outcome', () => {
    assert.equal(checkRanV3.safeParse(ran({ outcome: 'cut', termination: 'killed', exitCode: null, signal: 'SIGKILL' })).success, false, 'a cut check exited');
    assert.equal(checkRanV3.safeParse(ran({ outcome: 'cut', exitCode: null, signal: null })).success, true, 'a guard with no result leaves no code');
    assert.equal(checkRanV3.safeParse(ran({ outcome: 'passed', exitCode: 1 })).success, false, 'a passed check exited 0');
    assert.equal(checkRanV3.safeParse(ran({ replaces: { attempt: 1, outcome: 'failed' } })).success, true);
    assert.equal(checkRanV3.safeParse(ran({ replaces: { attempt: 0, outcome: 'failed' } })).success, false);
    assert.equal(checkRanV3.safeParse(ran({ replaces: { attempt: 1, outcome: 'gone' } })).success, false);
    const noReplaces = Object.fromEntries(Object.entries(ran()).filter(([key]) => key !== 'replaces'));
    assert.equal(checkRanV3.safeParse(noReplaces).success, false, 'version 3 names what it replaces, null for nothing');
  });

  it('records a check\'s start, a write back once per path, and a reopened fix pass once per unit', () => {
    assert.equal(checkStartedV1.safeParse({ phase: 'baseline-checks', attempt: 1, kind: 'build', command: 'npm run build' }).success, true);
    assert.equal(checkStartedV1.safeParse({ phase: 'fixes', attempt: 1, kind: 'build', command: 'npm run build' }).success, false, 'no check runs in an editing phase');
    const file = { path: 'src/a.ts', before: blob('1'), beforeSymlink: false, expected: blob('2'), expectedSymlink: false };
    const restored = { phase: 'checks', attempt: 2, check: { kind: 'lint', attempt: 1 }, files: [file] };
    assert.equal(treeRestoredV1.safeParse(restored).success, true);
    assert.equal(treeRestoredV1.safeParse({ ...restored, files: [] }).success, true, 'a write back that found nothing differing');
    assert.equal(treeRestoredV1.safeParse({ ...restored, files: [{ ...file, before: null, expected: null }] }).success, true, 'a file absent before and expected absent');
    assert.equal(treeRestoredV1.safeParse({ ...restored, files: [file, file] }).success, false, 'one path twice');
    assert.equal(fixReopenedV1.safeParse({ units: [{ phase: 'fixes', key: 'c1-2' }, { phase: 'repair', key: 'repair' }] }).success, true);
    assert.equal(fixReopenedV1.safeParse({ units: [] }).success, false, 'at least one unit');
    assert.equal(fixReopenedV1.safeParse({ units: [{ phase: 'fixes', key: 'c1-2' }, { phase: 'fixes', key: 'c1-2' }] }).success, false, 'one unit twice');
    assert.equal(fixReopenedV1.safeParse({ units: [{ phase: 'answer', key: 'pass-1' }] }).success, false, 'only the fixes and the repair stop at the budget');
  });

  it('prepares a series of commits in the shape it is created in, and drops one by its two heads', () => {
    const series = { commits: [{ sha: 'a'.repeat(40), revision: 0, subject: 'fix: Guard the null' }], from: 'b'.repeat(40), to: 'a'.repeat(40) };
    assert.equal(commitsPreparedV1.safeParse(series).success, true);
    assert.deepEqual(z.toJSONSchema(commitsPreparedV1), z.toJSONSchema(commitsCreatedV1));
    assert.equal(commitsDroppedV1.safeParse({ from: series.from, to: series.to }).success, true);
    assert.equal(commitsDroppedV1.safeParse({ from: series.from }).success, false);
  });
});

// Version 8 of the review events and version 1 of the documentation
// step's record the vocabulary the documentation step widened; the same
// rule holds them to today's.
describe('the review vocabulary frozen by the v8 events', () => {
  const workerId = '00000000-0000-4000-8000-000000000001';
  const blob = (fill: string): { blob: { sha256: string; bytes: number } } => ({ blob: { sha256: fill.repeat(64), bytes: 1 } });

  it('is today\'s vocabulary in every word the checks on the base and the explanation did not widen', () => {
    assert.deepEqual(reviewVocabularyV8, { phases: phasesBeforeBase, editingPhases });
  });

  it('refuses the documentation phase in the last version of each of the ten kinds that carry a phase, and accepts it in the new one', () => {
    const check = { attempt: 1, moment: 'end', drifted: false, head: null, files: [], strays: [] };
    const spend = { workers: 1, seconds: 1, costUsd: null, costUnreported: null, inputTokens: null, cachedInputTokens: null, outputTokens: null };
    const report = { report: blob('a').blob, statistics: { phases: [{ phase: 'documentation', ...spend }], total: spend, budgetApplied: false }, patches: [] };
    const answered = { phase: 'documentation', key: 'documentation', workerId, findings: [], drift: [], tests: [], suite: { result: 'not-run', command: '', failures: '' }, violations: [] };
    const revision = { phase: 'documentation', source: { kind: 'fix', key: 'documentation', workerId }, change: { findings: ['doc-1'], message: { subject: 'docs: Bring the testing guide in line', body: '' } }, files: [{ path: 'docs/testing.md', status: 'modified', before: blob('d'), beforeSymlink: false, symlink: false, after: blob('e') }] };
    const cases: [string, z.ZodType, z.ZodType, unknown][] = [
      ['phase.started', phaseStartedV5, phaseStartedV6, { phase: 'documentation', attempt: 1 }],
      ['phase.finished', phaseFinishedV6, phaseFinishedV7, { phase: 'documentation', attempt: 1, outcome: 'degraded', blocker: null }],
      ['worktree.checked', worktreeCheckedV6, worktreeCheckedV7, { phase: 'documentation', ...check }],
      ['attempt.failed', attemptFailedV7, attemptFailedV8, { phase: 'documentation', key: 'documentation', workerId, reason: 'r', fault: 'unit' }],
      ['worker.lost', workerLostV5, workerLostV6, { workerId, phase: 'documentation', key: 'documentation', reason: 'r' }],
      ['report.written', reportWrittenV5, reportWrittenV6, report],
      ['tree.revised', treeRevisedV2, treeRevisedV3, revision],
      ['fix.recorded', fixRecordedV2, fixRecordedV3, answered],
      ['unit.unattempted', unitUnattemptedV1, unitUnattemptedV2, { phase: 'documentation', key: 'documentation', cause: 'budget', reason: 'spent' }],
      ['fix.reopened', fixReopenedV1, fixReopenedV2, { units: [{ phase: 'documentation', key: 'documentation' }] }],
    ];
    for (const [kind, older, newer, payload] of cases) {
      assert.equal(older.safeParse(payload).success, false, `${kind}'s last version refuses the documentation phase`);
      assert.equal(newer.safeParse(payload).success, true, `${kind}'s new version accepts it`);
    }
  });

  it('holds the new versions to the rules of the old: a blocker exactly when blocked, a revision\'s items by its source, a fault, no fixer in a check phase, each unit reopened once', () => {
    assert.equal(phaseFinishedV7.safeParse({ phase: 'documentation', attempt: 1, outcome: 'completed', blocker: { code: 'budget', detail: 'd', action: 'a' } }).success, false);
    assert.equal(treeRevisedV3.safeParse({ phase: 'documentation', source: { kind: 'fix', key: 'documentation', workerId }, change: { findings: [], message: { subject: 's', body: '' } }, files: [{ path: 'a.md', status: 'deleted', before: blob('d'), beforeSymlink: false, symlink: false, after: null }] }).success, false, 'a fix revision names an item');
    assert.equal(attemptFailedV8.safeParse({ phase: 'documentation', key: 'documentation', workerId, reason: 'r', fault: 'cut' }).success, true, 'the faults of version 7 stay');
    assert.equal(attemptFailedV8.safeParse({ phase: 'documentation', key: 'documentation', workerId, reason: 'r' }).success, false, 'a fault is named');
    assert.equal(worktreeCheckedV7.safeParse({ phase: 'checks', attempt: 2, moment: 'restored', drifted: false, head: null, files: [], strays: [] }).success, true, 'the moment restored stays');
    assert.equal(fixRecordedV3.safeParse({ phase: 'checks', key: 'checks', workerId, findings: [], drift: [], tests: [], suite: { result: 'not-run', command: '', failures: '' }, violations: [] }).success, false, 'no fixer runs in a check phase');
    assert.equal(unitUnattemptedV2.safeParse({ phase: 'checks', key: 'checks', cause: 'budget', reason: 'spent' }).success, false, 'no unit of a check phase is settled');
    assert.equal(fixReopenedV2.safeParse({ units: [{ phase: 'documentation', key: 'documentation' }, { phase: 'documentation', key: 'documentation' }] }).success, false, 'one unit twice');
    assert.equal(fixReopenedV2.safeParse({ units: [{ phase: 'answer', key: 'pass-1' }] }).success, false, 'the answer pass does not stop at the budget');
    assert.equal(fixReopenedV2.safeParse({ units: [] }).success, false, 'at least one unit');
  });

  it('records a review.configured@7 exactly as version 6 records it: the version alone says the run has the documentation step (TD4)', () => {
    assert.equal(reviewConfiguredV7, reviewConfiguredV6);
  });
});

// Version 9 of the review events records the vocabulary the checks on the
// base widened; the same rule holds them to today's.
describe('the review vocabulary frozen by the v9 events', () => {
  const workerId = '00000000-0000-4000-8000-000000000001';
  const blob = (fill: string): { sha256: string; bytes: number } => ({ sha256: fill.repeat(64), bytes: 1 });
  const ran = (change: Record<string, unknown> = {}): Record<string, unknown> => ({ phase: 'base-checks', attempt: 1, kind: 'typecheck', command: 'npm run typecheck', outcome: 'failed', exitCode: 2, signal: null, termination: 'exited', startedAt: '2026-10-28T00:00:00.000Z', endedAt: '2026-10-28T00:00:04.000Z', stdout: blob('b'), stderr: blob('c'), error: null, replaces: null, skipReason: null, ...change });
  const repaired = { phase: 'repair', key: 'repair', workerId, findings: [], drift: [], tests: [], suite: { result: 'not-run', command: '', failures: '' }, violations: [] };
  const comparison = { kind: 'typecheck', reading: 'same', words: 'the same seven errors in src/core.py' };

  it('is today\'s vocabulary in every word the explanation did not widen', () => {
    assert.deepEqual(reviewVocabularyV9, { phases: phasesBeforeExplanation, checkPhases, baseReadings, baseSkipReasons: baseSkipReasonKeys });
  });

  it('refuses the checks on the base in the last version of each of the six kinds that name them, and accepts them in the new one', () => {
    const spend = { workers: 0, seconds: 4, costUsd: null, costUnreported: null, inputTokens: null, cachedInputTokens: null, outputTokens: null };
    // A check's run on the base offered to version 3 without the field version 4 adds, so only its phase can refuse it.
    const ranBefore = Object.fromEntries(Object.entries(ran()).filter(([key]) => key !== 'skipReason'));
    const cases: [string, z.ZodType, z.ZodType, unknown, unknown?][] = [
      ['phase.started', phaseStartedV6, phaseStartedV7, { phase: 'base-checks', attempt: 1 }],
      ['phase.finished', phaseFinishedV7, phaseFinishedV8, { phase: 'base-checks', attempt: 1, outcome: 'completed', blocker: null }],
      ['worktree.checked', worktreeCheckedV7, worktreeCheckedV8, { phase: 'base-checks', attempt: 1, moment: 'start', drifted: false, head: null, files: [], strays: [] }],
      ['check.started', checkStartedV1, checkStartedV2, { phase: 'base-checks', attempt: 1, kind: 'typecheck', command: 'npm run typecheck' }],
      ['check.ran', checkRanV3, checkRanV4, ran(), ranBefore],
      ['report.written', reportWrittenV6, reportWrittenV7, { report: blob('a'), statistics: { phases: [{ phase: 'base-checks', ...spend }], total: spend, budgetApplied: false }, patches: [] }],
    ];
    for (const [kind, older, newer, payload, olderPayload = payload] of cases) {
      assert.equal(older.safeParse(olderPayload).success, false, `${kind}'s last version refuses the checks on the base`);
      assert.equal(newer.safeParse(payload).success, true, `${kind}'s new version accepts them`);
    }
  });

  it('gives no new version to a kind no run on the base writes: a write back, a revision, a unit\'s failure, loss or settling (TD7, TD14)', () => {
    assert.equal(treeRestoredV1.safeParse({ phase: 'base-checks', attempt: 2, check: { kind: 'typecheck', attempt: 1 }, files: [] }).success, false);
    assert.equal(treeRevisedV3.safeParse({ phase: 'base-checks', source: { kind: 'check', check: 'build' }, change: { findings: [], message: { subject: 's', body: '' } }, files: [{ path: 'a.ts', status: 'modified', before: { blob: blob('d') }, beforeSymlink: false, symlink: false, after: { blob: blob('e') } }] }).success, false);
    assert.equal(attemptFailedV8.safeParse({ phase: 'base-checks', key: 'base-checks', workerId, reason: 'r', fault: 'unit' }).success, false);
    assert.equal(workerLostV6.safeParse({ workerId, phase: 'base-checks', key: 'base-checks', reason: 'r' }).success, false);
    assert.equal(unitUnattemptedV2.safeParse({ phase: 'base-checks', key: 'base-checks', cause: 'budget', reason: 'spent' }).success, false);
  });

  it('holds the new versions to the rules of the old: a blocker exactly when blocked, a skipped check with no process, what a run replaces', () => {
    assert.equal(phaseFinishedV8.safeParse({ phase: 'base-checks', attempt: 1, outcome: 'completed', blocker: { code: 'budget', detail: 'd', action: 'a' } }).success, false);
    assert.equal(checkRanV4.safeParse(ran({ outcome: 'skipped', exitCode: null, termination: 'exited', stdout: null, stderr: null, error: 'the base of the change is the empty tree', skipReason: 'empty-tree' })).success, false, 'a skipped check has no termination');
    assert.equal(checkRanV4.safeParse(ran({ outcome: 'skipped', exitCode: null, termination: null, stdout: null, stderr: null, error: 'the base of the change is the empty tree', skipReason: 'empty-tree' })).success, true);
    assert.equal(checkRanV4.safeParse(ran({ replaces: { attempt: 1, outcome: 'cut' } })).success, true);
    const noReplaces = Object.fromEntries(Object.entries(ran()).filter(([key]) => key !== 'replaces'));
    assert.equal(checkRanV4.safeParse(noReplaces).success, false, 'it names what it replaces, null for nothing');
    assert.equal(worktreeCheckedV8.safeParse({ phase: 'checks', attempt: 2, moment: 'restored', drifted: false, head: null, files: [], strays: [] }).success, true, 'the moment restored stays');
  });

  it('records why a run on the base was skipped as its skipReason, and on no other run (R5 of the facts before a merge)', () => {
    const skipped = (change: Record<string, unknown>): Record<string, unknown> => ran({ outcome: 'skipped', exitCode: null, termination: null, stdout: null, stderr: null, error: 'build failed', ...change });
    for (const reason of baseSkipReasonKeys) assert.equal(checkRanV4.safeParse(skipped({ skipReason: reason })).success, true, reason);
    assert.equal(checkRanV4.safeParse(skipped({ skipReason: null })).success, false, 'a skipped run on the base says why');
    assert.equal(checkRanV4.safeParse(skipped({ skipReason: 'no-room' })).success, false, 'only a reason of the vocabulary');
    assert.equal(checkRanV4.safeParse(ran({ skipReason: 'build-failed' })).success, false, 'a run on the base that ran was not skipped');
    assert.equal(checkRanV4.safeParse(skipped({ phase: 'checks', skipReason: 'build-failed' })).success, false, 'a run elsewhere has no reason of the base');
    assert.equal(checkRanV4.safeParse(skipped({ phase: 'checks', skipReason: null })).success, true);
    assert.equal(checkRanV4.safeParse(Object.fromEntries(Object.entries(skipped({ skipReason: 'empty-tree' })).filter(([key]) => key !== 'skipReason'))).success, false, 'every run records the field');
  });

  it('records the repair\'s comparisons with the base only from version 4 of fix.recorded, each kind with its reading and its words', () => {
    assert.equal(fixRecordedV3.safeParse({ ...repaired, comparisons: [comparison] }).success, false, 'version 3 has no comparison');
    assert.equal(fixRecordedV4.safeParse(repaired).success, false, 'version 4 names its comparisons, none when the repair gave none');
    assert.equal(fixRecordedV4.safeParse({ ...repaired, comparisons: [] }).success, true);
    for (const reading of baseReadings) assert.equal(fixRecordedV4.safeParse({ ...repaired, comparisons: [{ ...comparison, reading }] }).success, true, reading);
    assert.equal(fixRecordedV4.safeParse({ ...repaired, comparisons: [{ ...comparison, reading: 'differs' }] }).success, false, 'a reading of the three');
    assert.equal(fixRecordedV4.safeParse({ ...repaired, comparisons: [{ ...comparison, kind: 'format' }] }).success, false, 'a check kind');
    assert.equal(fixRecordedV4.safeParse({ ...repaired, comparisons: [{ ...comparison, words: '' }] }).success, false, 'words');
    assert.equal(fixRecordedV4.safeParse({ ...repaired, comparisons: [{ ...comparison, words: 'x'.repeat(comparisonWordsLengthV1) }] }).success, true);
    assert.equal(fixRecordedV4.safeParse({ ...repaired, comparisons: [{ ...comparison, words: 'x'.repeat(comparisonWordsLengthV1 + 1) }] }).success, false, 'at most 400 characters');
  });

  it('records a review.configured@8 exactly as version 7 records it: the version alone says the run has the checks on the base (TD8)', () => {
    assert.equal(reviewConfiguredV8, reviewConfiguredV7);
  });
});

// Version 10 of the review events records the bases of a verdict, which
// runs on the record added; the same rule holds them to today's.
describe('the review vocabulary frozen by the v10 events', () => {
  const workerId = '00000000-0000-4000-8000-000000000001';
  const blob = { sha256: 'a'.repeat(64), bytes: 120 };
  const run = (change: Record<string, unknown> = {}): Record<string, unknown> => ({ command: 'node probe-1.mjs', printed: ['TypeError: Cannot read properties of undefined'], probe: { blob, name: 'probe-1.mjs' }, at: 3, exitCode: 1, ...change });
  const verdict = (change: Record<string, unknown> = {}): Record<string, unknown> => ({ id: 'SCAN-1', verdict: 'CONFIRMED', evidence: 'the probe threw', basis: 'ran', runs: [run()], ...change });
  const recorded = (...verdicts: Record<string, unknown>[]): Record<string, unknown> => ({ phase: 'verification', groupId: 'g1', workerId, verdicts });
  const entry = (runs: unknown[] | undefined): Record<string, unknown> => ({ method: 'old-code', source: 'test/parse.test.ts', evidence: 'red before, green after', ...(runs === undefined ? {} : { runs }) });
  const answer = (runs: unknown[] | undefined): Record<string, unknown> => ({
    phase: 'fixes', key: 'c1-1', workerId,
    findings: [{ id: 'SCAN-1', status: 'applied', file: 'src/parse.ts', line: 41, note: 'guarded', message: { subject: 'fix: Guard the empty input', body: 'Why.' }, files: ['src/parse.ts'], corrections: [], validation: [entry(runs)], requiredFiles: [] }],
    drift: [], tests: [], suite: { result: 'pass', command: 'npm test', failures: '' }, violations: [], comparisons: [],
  });
  const cited = (found: unknown): Record<string, unknown> => ({ command: 'npx tsx probe-1.mjs', printed: ['ok'], probe: null, found });

  it('is today\'s vocabulary, word for word and in order', () => {
    assert.deepEqual(reviewVocabularyV10, { verdictBases });
  });

  it('records a verdict\'s basis and runs only from version 2 of verdicts.recorded, which names them on every verdict', () => {
    assert.equal(verdictsRecordedV1.safeParse(recorded(verdict())).success, false, 'version 1 has no basis');
    assert.equal(verdictsRecordedV1.safeParse(recorded({ id: 'SCAN-1', verdict: 'CONFIRMED', evidence: 'e' })).success, true);
    assert.equal(verdictsRecordedV2.safeParse(recorded({ id: 'SCAN-1', verdict: 'CONFIRMED', evidence: 'e' })).success, false, 'version 2 names the basis and the runs');
    for (const basis of verdictBases) assert.equal(verdictsRecordedV2.safeParse(recorded(verdict({ basis, runs: [] }))).success, true, basis);
    assert.equal(verdictsRecordedV2.safeParse(recorded(verdict({ basis: 'guessed' }))).success, false, 'a basis of the three');
    assert.equal(verdictsRecordedV2.safeParse(recorded(verdict())).success, true);
    assert.equal(verdictsRecordedV2.safeParse(recorded(verdict({ runs: [run({ probe: null, exitCode: null })] }))).success, true, 'a run with no probe and no exit code');
  });

  it('holds a cited run to the caps of the answer: three runs, one to five lines, each and the command within their lengths', () => {
    const accepts = (change: Record<string, unknown>): boolean => verdictsRecordedV2.safeParse(recorded(verdict(change))).success;
    assert.equal(accepts({ runs: [run(), run(), run()] }), true);
    assert.equal(accepts({ runs: [run(), run(), run(), run()] }), false, 'at most three runs');
    assert.equal(accepts({ runs: [run({ printed: [] })] }), false, 'at least one line');
    assert.equal(accepts({ runs: [run({ printed: Array.from({ length: citedRunLimitsV1.lines }, () => 'x') })] }), true);
    assert.equal(accepts({ runs: [run({ printed: Array.from({ length: citedRunLimitsV1.lines + 1 }, () => 'x') })] }), false, 'at most five lines');
    assert.equal(accepts({ runs: [run({ printed: ['x'.repeat(citedRunLimitsV1.line + 1)] })] }), false, 'a line within its length');
    assert.equal(accepts({ runs: [run({ command: 'x'.repeat(citedRunLimitsV1.command + 1) })] }), false, 'a command within its length');
    assert.equal(accepts({ runs: [run({ probe: { blob, name: '' } })] }), false, 'a probe has a name');
    assert.equal(accepts({ runs: [run({ probe: { name: 'probe-1.mjs' } })] }), false, 'a probe is frozen');
  });

  it('records the runs of a validation entry only from version 5 of fix.recorded, each found or not', () => {
    assert.equal(fixRecordedV4.safeParse(answer([cited({ at: 2, exitCode: 0 })])).success, false, 'version 4 has no runs in its entries');
    assert.equal(fixRecordedV4.safeParse(answer(undefined)).success, true);
    assert.equal(fixRecordedV5.safeParse(answer(undefined)).success, false, 'version 5 names the runs of each entry');
    assert.equal(fixRecordedV5.safeParse(answer([])).success, true);
    assert.equal(fixRecordedV5.safeParse(answer([cited({ at: 2, exitCode: 0 }), cited(null)])).success, true, 'one run found and one not');
    assert.equal(fixRecordedV5.safeParse(answer([cited(null), cited(null), cited(null), cited(null)])).success, true);
    assert.equal(fixRecordedV5.safeParse(answer([cited(null), cited(null), cited(null), cited(null), cited(null)])).success, false, 'at most four runs');
    assert.equal(fixRecordedV5.safeParse(answer([{ ...cited(null), probe: { blob, name: 'probe-1.mjs' } }])).success, true, 'a frozen probe');
  });

  it('records a review.configured@9 exactly as version 8 records it: the version alone says the run cites its runs (TD6 of runs on the record)', () => {
    assert.equal(reviewConfiguredV9, reviewConfiguredV8);
  });
});

// Version 11 of the review events records the vocabulary the review on the
// pull request widened; the same rule holds them to today's.
describe('the review vocabulary frozen by the v11 events', () => {
  const workerId = '00000000-0000-4000-8000-000000000001';
  const blob = { sha256: 'a'.repeat(64), bytes: 120 };
  const marker = 'deep-review publication 00000000-0000-4000-8000-000000000009 1';
  const spend = { workers: 1, seconds: 30, costUsd: 0.5, costUnreported: 0, inputTokens: 1000, cachedInputTokens: 200, outputTokens: 100 };
  const prepared = (change: Record<string, unknown> = {}): Record<string, unknown> => ({
    marker,
    target: { host: 'github.com', owner: 'octo', repository: 'parse', number: 42 },
    commit: '2'.repeat(40),
    payload: blob,
    places: [{ finding: 'RIPPLE-1', place: 'line', reason: 'on-the-diff' }, { finding: 'SWEEP-1', place: 'body', reason: 'no-patch' }],
    secrets: 0,
    ...change,
  });
  const item = (id: number): Record<string, unknown> => ({ id, url: `https://github.com/octo/parse/pull/42#discussion_r${String(id)}` });

  it('is today\'s vocabulary, word for word and in order', () => {
    // The 2 places of a finding before the settings of the minor findings, which added 2 more (R10 of the minor findings in the posted review).
    assert.deepEqual(reviewVocabularyV11, { phases: phasesBeforeRelated, explanationParts: ['conclusion', 'account', 'finding'], findingPlaces: placesBeforeMinor, placeReasons, publicationDropReasons });
    assert.deepEqual(findingPlaces.slice(0, 2), placesBeforeMinor);
  });

  it('refuses the explanation in the last version of each of the six kinds that name it, and accepts it in the new one', () => {
    const cases: [string, z.ZodType, z.ZodType, unknown][] = [
      ['phase.started', phaseStartedV7, phaseStartedV8, { phase: 'explanation', attempt: 1 }],
      ['phase.finished', phaseFinishedV8, phaseFinishedV9, { phase: 'explanation', attempt: 1, outcome: 'degraded', blocker: null }],
      ['worktree.checked', worktreeCheckedV8, worktreeCheckedV9, { phase: 'explanation', attempt: 1, moment: 'start', drifted: false, head: null, files: [], strays: [] }],
      ['attempt.failed', attemptFailedV8, attemptFailedV9, { phase: 'explanation', key: 'explanation', workerId, reason: 'r', fault: 'unit' }],
      ['worker.lost', workerLostV6, workerLostV7, { workerId, phase: 'explanation', key: 'explanation', reason: 'r' }],
      ['report.written', reportWrittenV7, reportWrittenV8, { report: blob, statistics: { phases: [{ phase: 'explanation', ...spend }], total: spend, budgetApplied: false }, patches: [] }],
    ];
    for (const [kind, older, newer, payload] of cases) {
      assert.equal(older.safeParse(payload).success, false, `${kind}'s last version refuses the explanation`);
      assert.equal(newer.safeParse(payload).success, true, `${kind}'s new version accepts it`);
    }
  });

  it('gives no new version to a kind the explanation never writes: a revision, an answer of an editing unit, a unit settled without one, a check (TD8)', () => {
    assert.equal(treeRevisedV3.safeParse({ phase: 'explanation', source: { kind: 'fix', key: 'explanation', workerId }, change: { findings: ['RIPPLE-1'], message: { subject: 's', body: '' } }, files: [] }).success, false);
    assert.equal(fixRecordedV5.safeParse({ phase: 'explanation', key: 'explanation', workerId, findings: [], drift: [], tests: [], suite: { result: 'not-run', command: '', failures: '' }, violations: [], comparisons: [] }).success, false);
    assert.equal(unitUnattemptedV2.safeParse({ phase: 'explanation', key: 'explanation', cause: 'budget', reason: 'spent' }).success, false);
    assert.equal(checkStartedV2.safeParse({ phase: 'explanation', attempt: 1, kind: 'test', command: 'npm test' }).success, false);
  });

  it('holds the new versions to the rules of the old: a blocker exactly when blocked, a lost worker\'s phase with its key, a fault named', () => {
    assert.equal(phaseFinishedV9.safeParse({ phase: 'explanation', attempt: 1, outcome: 'completed', blocker: { code: 'budget', detail: 'd', action: 'a' } }).success, false);
    assert.equal(workerLostV7.safeParse({ workerId, phase: 'explanation', key: null, reason: 'r' }).success, false);
    assert.equal(workerLostV7.safeParse({ workerId, phase: null, key: null, reason: 'r' }).success, true);
    assert.equal(attemptFailedV9.safeParse({ phase: 'explanation', key: 'explanation', workerId, reason: 'r' }).success, false);
    assert.equal(worktreeCheckedV9.safeParse({ phase: 'explanation', attempt: 1, moment: 'start', drifted: true, head: null, files: [], strays: [] }).success, false);
  });

  it('records the pull request of a scope only from version 3 of scope.captured', () => {
    const range = { mode: 'range', base: '1'.repeat(40), head: '2'.repeat(40), files: [], patch: blob, excluded: { paths: [], count: 0 } };
    const facts = { host: 'github.com', owner: 'octo', repository: 'parse', number: 42, url: 'https://github.com/octo/parse/pull/42', baseRef: 'main', title: 'Accept an empty input', body: blob };
    const request = { range: { from: '1'.repeat(40), to: 'HEAD', mergeBase: false }, paths: [], exclude: [] };
    const named = { ...request, pullRequest: { number: 42, repository: 'github.com/octo/parse' } };
    assert.equal(scopeCapturedV3.safeParse({ ...range, request: named, pullRequest: facts }).success, true);
    assert.equal(scopeCapturedV3.safeParse({ ...range, request: named, pullRequest: { ...facts, host: 'ghe.example.com:8443', body: null } }).success, true, 'a host with a port, and an empty body');
    assert.equal(scopeCapturedV3.safeParse({ ...range, request: named }).success, false, 'version 3 holds the facts');
    assert.equal(scopeCapturedV2.safeParse({ ...range, request: named }).success, false, 'version 2 has no pull request in its request');
    assert.equal(scopeCapturedV2.safeParse({ ...range, request, pullRequest: facts }).success, false, 'nor beside the change');
    for (const [field, value] of [['number', 0], ['owner', 'octo/parse'], ['repository', '..'], ['url', 'not a url'], ['url', 'ftp://github.com/octo/parse/pull/42'], ['title', ''], ['baseRef', '']] as const) {
      assert.equal(scopeCapturedV3.safeParse({ ...range, request: named, pullRequest: { ...facts, [field]: value } }).success, false, `${field} ${JSON.stringify(value)}`);
    }
    assert.equal(scopeCapturedV3.safeParse({ ...range, request: { ...request, pullRequest: { number: 42, repository: 'octo/parse' } }, pullRequest: facts }).success, false, 'a repository named by a URL is <host>/<owner>/<repo>');
    assert.equal(scopeCapturedV3.safeParse({ ...range, request: named, pullRequest: facts, excluded: { paths: ['dist/a.js'], count: 1 } }).success, false, 'the rules of version 2 hold: only a request with patterns leaves a path out');
  });

  it('records a review.configured@10 as version 9 records it, with its settings at version 2 of the record, and holds it to the rules of version 6', () => {
    const settings = {
      files: [],
      repository: { state: 'absent', commit: '1'.repeat(40), edited: false },
      values: { 'review.base': null, 'scope.default': 'auto', 'scope.exclude': [], 'tools.path': [], 'review.language': 'ko', 'github.executable': 'gh', 'github.args': [] },
      layers: { 'review.language': 'repository', 'github.executable': 'operator', 'runtimes.claude.strong': 'default' },
      notFollowed: [{ name: 'review.language', repository: 'ko', value: 'en', layer: 'clone' }],
      ignored: [],
    };
    const configuration = { runtime: 'claude', executable: '/bin/claude', executableArgs: [], version: '2.1.330', models: { strong: 'opus', fast: 'sonnet' }, roles: [{ role: 'writer', model: 'opus', effort: 'high', budgetUsd: 8, timeoutMs: 1_800_000 }], rolesDigest: 'd'.repeat(64), concurrency: 4, runBudgetUsd: 60, fix: false, checks: null, fixes: null, survey: { userRules: 'judge' }, codex: null };
    assert.equal(reviewConfiguredV10.safeParse({ ...configuration, settings }).success, true);
    assert.equal(reviewConfiguredV9.safeParse({ ...configuration, settings }).success, false, 'version 1 of the record has none of the three');
    const valuesV1 = Object.fromEntries(Object.entries(settings.values).filter(([name]) => name !== 'review.language'));
    assert.equal(reviewConfiguredV10.safeParse({ ...configuration, settings: { ...settings, values: valuesV1 } }).success, false, 'version 2 of the record holds the language');
    assert.equal(reviewConfiguredV10.safeParse({ ...configuration, settings: { ...settings, values: { ...settings.values, 'review.language': 'en_US' } } }).success, false, 'a language tag');
    assert.equal(reviewConfiguredV10.safeParse({ ...configuration, settings: { ...settings, values: { ...settings.values, 'github.args': ['--hostname', ''] } } }).success, true, 'an argument may be empty');
    assert.equal(reviewConfiguredV10.safeParse({ ...configuration, checks: { timeoutMs: 1000 }, settings }).success, false, 'the checks are pinned exactly when the run fixes');
    assert.equal(reviewConfiguredV10.safeParse({ ...configuration, settings: { ...settings, layers: { ...settings.layers, 'runtimes.codex.strong': 'default' } } }).success, false, 'only the run\'s runtime\'s settings');
    assert.equal(reviewConfiguredV10.safeParse({ ...configuration, settings: { ...settings, layers: { ...settings.layers, 'review.languages': 'default' } } }).success, false, 'a name the record knows');
  });

  it('records the writer\'s explanation: its answer frozen, each dropped part once with its failures, each unexplained finding once, and none both', () => {
    const conclusion = { part: 'conclusion', failures: ['the conclusion has no sentence for RIPPLE-1'] };
    const account = { part: 'account', failures: ['the diagram of the change is a pie'] };
    const ripple = { part: 'finding', finding: 'RIPPLE-1', failures: ['a case cites src/a.ts:90, which has 12 lines at the head'] };
    const accepts = (change: Record<string, unknown>): boolean => explanationRecordedV1.safeParse({ workerId, answer: blob, dropped: [], unexplained: [], ...change }).success;
    assert.equal(accepts({}), true);
    assert.equal(accepts({ dropped: [conclusion, account, ripple], unexplained: ['SWEEP-1'] }), true);
    assert.equal(accepts({ workerId: null, answer: null, dropped: [conclusion, account, ripple] }), true, 'a phase that degraded with no answer that passed');
    assert.equal(accepts({ workerId: null, answer: blob, dropped: [ripple] }), true, 'a phase that degraded keeps the parts its first answer passed');
    assert.equal(accepts({ workerId: null, answer: null, dropped: [conclusion] }), false, 'with no answer, the account is dropped too');
    assert.equal(accepts({ answer: null, dropped: [conclusion, account] }), false, 'a writer that completed the unit has its answer frozen');
    assert.equal(accepts({ dropped: [conclusion, conclusion] }), false, 'each part once');
    assert.equal(accepts({ dropped: [ripple, { ...ripple, failures: ['f'] }] }), false, 'each finding\'s part once');
    assert.equal(accepts({ unexplained: ['SWEEP-1', 'SWEEP-1'] }), false, 'each finding marked once');
    assert.equal(accepts({ dropped: [ripple], unexplained: ['RIPPLE-1'] }), false, 'dropped or unexplained, not both');
    assert.equal(accepts({ dropped: [{ part: 'finding', failures: ['f'] }] }), false, 'a finding\'s part names it');
    assert.equal(accepts({ dropped: [{ part: 'conclusion', finding: 'RIPPLE-1', failures: ['f'] }] }), false, 'only a finding\'s part names one');
    assert.equal(accepts({ dropped: [{ part: 'title', failures: ['f'] }] }), false, 'a part of the three');
    assert.equal(accepts({ dropped: [{ ...conclusion, failures: [] }] }), false, 'a dropped part has its failures');
    assert.equal(accepts({ dropped: [{ ...conclusion, failures: ['x'.repeat(recordedTextLengthV1 + 1)] }] }), false, 'each within the recorded length');
    assert.equal(accepts({ unexplained: ['ripple-1'] }), false, 'a candidate id');
    assert.equal(accepts({ answer: undefined }), false, 'the answer, or null');
  });

  it('records a publication before its post: its marker, target, commit, frozen payload, the place of each finding with its reason, and the count of secrets', () => {
    assert.equal(publishPreparedV1.safeParse(prepared()).success, true);
    for (const place of findingPlaces) {
      for (const reason of placeReasons) assert.equal(publishPreparedV1.safeParse(prepared({ places: [{ finding: 'RIPPLE-1', place, reason }] })).success, placesBeforeMinor.includes(place) && (place === 'line') === (reason === 'on-the-diff'), `${place} ${reason}`);
    }
    assert.equal(publishPreparedV1.safeParse(prepared({ places: [{ finding: 'RIPPLE-1', place: 'line', reason: 'on-the-diff' }, { finding: 'RIPPLE-1', place: 'body', reason: 'left' }] })).success, false, 'each finding has one place');
    assert.equal(publishPreparedV1.safeParse(prepared({ places: [] })).success, true, 'a run with no finding');
    for (const wrong of ['deep-review publication run-1 0', 'deep-review publication run-1', 'deep-review publication  1', 'publication run-1 1', `${marker}\n`]) assert.equal(publishPreparedV1.safeParse(prepared({ marker: wrong })).success, false, JSON.stringify(wrong));
    assert.equal(publishPreparedV1.safeParse(prepared({ secrets: -1 })).success, false);
    assert.equal(publishPreparedV1.safeParse(prepared({ commit: 'HEAD' })).success, false);
    assert.equal(publishPreparedV1.safeParse(prepared({ target: { host: 'github.com', owner: 'octo', repository: 'parse', number: 42, url: 'https://github.com/octo/parse/pull/42' } })).success, false, 'a target is where the pull request lives');
  });

  it('records a posted publication with its review and each comment once, and a dropped one refused with a 4xx status and its message, or not found', () => {
    const posted = (comments: unknown[]): boolean => publishPostedV1.safeParse({ marker, review: item(2_400_000_001), comments }).success;
    assert.equal(posted([]), true);
    assert.equal(posted([{ finding: 'RIPPLE-1', comment: item(1_900_000_001) }, { finding: 'SWEEP-1', comment: item(1_900_000_002) }]), true);
    assert.equal(posted([{ finding: 'RIPPLE-1', comment: item(1) }, { finding: 'RIPPLE-1', comment: item(2) }]), false, 'each finding has one comment');
    assert.equal(posted([{ finding: 'RIPPLE-1', comment: { id: 0, url: 'https://github.com/x' } }]), false, 'an id from 1');
    assert.equal(publishPostedV1.safeParse({ marker, review: { id: 1, url: 'about:blank' }, comments: [] }).success, false, 'a URL of GitHub\'s');
    for (const reason of publicationDropReasons) assert.ok(publishDroppedV1.safeParse(reason === 'refused' ? { marker, reason, status: 422, message: 'line must be part of the diff' } : { marker, reason }).success, reason);
    assert.equal(publishDroppedV1.safeParse({ marker, reason: 'refused', status: 502, message: 'Bad Gateway' }).success, false, 'a 5xx leaves the publication open');
    assert.equal(publishDroppedV1.safeParse({ marker, reason: 'refused', status: 403 }).success, false, 'a refusal has its message');
    assert.equal(publishDroppedV1.safeParse({ marker, reason: 'not-found', status: 404, message: 'Not Found' }).success, false, 'not found has no status');
    assert.equal(publishDroppedV1.safeParse({ marker, reason: 'timeout' }).success, false, 'a reason of the two');
  });
});

// Version 12 of the review events records the words the review that reads
// as a report added; the same rule holds them to today's.
describe('the review vocabulary frozen by the v12 events', () => {
  const workerId = '00000000-0000-4000-8000-000000000001';
  const blob = { sha256: 'a'.repeat(64), bytes: 120 };
  const verdict = (change: Record<string, unknown> = {}): Record<string, unknown> => ({ id: 'SCAN-1', verdict: 'PLAUSIBLE', evidence: 'Not CONFIRMED: one caller', basis: 'read', runs: [], unconfirmed: { kind: 'fact', text: 'whether a caller passes null' }, authorChoice: null, ...change });
  const verdicts = (...given: Record<string, unknown>[]): boolean => verdictsRecordedV3.safeParse({ phase: 'verification', groupId: 'g1', workerId, verdicts: given }).success;

  it('is today\'s vocabulary, word for word and in order', () => {
    assert.deepEqual(reviewVocabularyV12, { unconfirmedKinds, explanationParts: ['conclusion', 'areas', 'refuted', 'finding'] });
  });

  it('records a review.configured@11 exactly as version 10 records it: the version alone says the review reads as a report', () => {
    assert.equal(reviewConfiguredV11, reviewConfiguredV10);
  });

  it('records what keeps a verdict from CONFIRMED and the choice left to the author only from version 3 of verdicts.recorded, which names both on every verdict', () => {
    for (const kind of unconfirmedKinds) assert.equal(verdicts(verdict({ unconfirmed: { kind, text: 'one sentence' } })), true, kind);
    assert.equal(verdicts(verdict({ verdict: 'CONFIRMED', unconfirmed: null, authorChoice: 'keep the error, or return null' })), true);
    assert.equal(verdicts(verdict({ unconfirmed: undefined })), false, 'version 3 names unconfirmed, or null');
    assert.equal(verdicts(verdict({ authorChoice: undefined })), false, 'and the choice, or null');
    assert.equal(verdicts(verdict({ unconfirmed: { kind: 'doubt', text: 't' } })), false, 'a fact or a choice');
    assert.equal(verdicts(verdict({ unconfirmed: { kind: 'fact', text: 'x'.repeat(401) } })), false, 'at most 400 characters');
    assert.equal(verdicts(verdict({ authorChoice: '' })), false, 'a choice says something');
    assert.equal(verdictsRecordedV2.safeParse({ phase: 'verification', groupId: 'g1', workerId, verdicts: [verdict()] }).success, false, 'version 2 has neither note');
  });

  it('names the dropped parts of explanation.recorded@2 by the areas and the refuted lines, and holds it to the rules of version 1', () => {
    const accepts = (change: Record<string, unknown>): boolean => explanationRecordedV2.safeParse({ workerId, answer: blob, dropped: [], unexplained: [], ...change }).success;
    const parts = (...names: string[]) => names.map((part) => (part === 'finding' ? { part, finding: 'RIPPLE-1', failures: ['f'] } : { part, failures: ['f'] }));
    assert.equal(accepts({ dropped: parts('conclusion', 'areas', 'refuted', 'finding') }), true);
    assert.equal(accepts({ dropped: parts('account') }), false, 'version 2 has no account');
    assert.equal(accepts({ dropped: parts('core') }), false, 'nor the core');
    assert.equal(explanationRecordedV1.safeParse({ workerId, answer: blob, dropped: parts('areas'), unexplained: [] }).success, false, 'version 1 has no areas');
    assert.equal(accepts({ workerId: null, answer: null, dropped: parts('conclusion', 'areas', 'refuted') }), true, 'a phase that degraded with no answer that passed');
    assert.equal(accepts({ workerId: null, answer: null, dropped: parts('conclusion', 'areas') }), false, 'with no answer, every part but the findings is dropped');
    assert.equal(accepts({ dropped: parts('areas', 'areas') }), false, 'each part once');
    assert.equal(accepts({ dropped: parts('finding'), unexplained: ['RIPPLE-1'] }), false, 'dropped or unexplained, not both');
  });
});

describe('documentation.planned@1', () => {
  const line = (key: string, file: string, what: string): Record<string, unknown> => ({ key, file, what });
  const testing = { id: 'doc-1', file: './docs/testing.md', path: 'docs/testing.md', drift: [line('c1-1', './docs/testing.md', 'the echo no longer removes the bytes')] };
  const outside = { id: 'doc-2', file: '../outside.md', path: null, drift: [line('c2-1', '../outside.md', 'the bytes are kept'), line('c2-1', '../outside.md', 'the bytes are kept')] };
  const search = { id: 'search', file: null, path: null, drift: [] };
  const plans = (...items: unknown[]): boolean => documentationPlannedV1.safeParse({ items }).success;

  it('records the documents in order, a refused path as none, two equal lines as two, and the search last', () => {
    assert.equal(plans(testing, outside, search), true);
    assert.equal(plans(search), true, 'a run whose fixes reported no line has the search alone');
  });

  it('refuses ids out of order, a search that is not last or names a file, a path or a line, and a document with no file or no line', () => {
    assert.equal(plans({ ...outside, id: 'doc-1' }, { ...testing, id: 'doc-2' }, search), true, 'the order is the plan\'s');
    assert.equal(plans({ ...testing, id: 'doc-2' }, search), false, 'doc-1 comes first');
    assert.equal(plans(testing, { ...outside, id: 'doc-3' }, search), false, 'no number is skipped');
    assert.equal(plans(testing), false, 'the search is last');
    assert.equal(plans(search, { ...testing, id: 'doc-2' }), false, 'the search is not first');
    assert.equal(plans(testing, search, search), false, 'one search');
    assert.equal(plans(testing, { ...search, file: 'docs/a.md' }), false);
    assert.equal(plans(testing, { ...search, path: 'docs/a.md' }), false);
    assert.equal(plans(testing, { ...search, drift: testing.drift }), false);
    assert.equal(plans({ ...testing, file: null }, search), false);
    assert.equal(plans({ ...testing, drift: [] }, search), false);
    assert.equal(plans({ ...testing, id: 'doc-01' }, search), false);
    assert.equal(plans(), false, 'no item at all');
  });

  it('refuses two items with one path, and a path a claim could not record', () => {
    assert.equal(plans(testing, { ...outside, path: 'docs/testing.md' }, search), false);
    for (const path of ['/etc/passwd', '../x.md', './docs/testing.md', 'docs\\testing.md', '.git/config', 'a//b']) assert.equal(plans({ ...testing, path }, search), false, path);
  });

  it('tells a document, a refused path among them, from the search', () => {
    const items = documentationPlannedV1.parse({ items: [testing, outside, search] }).items;
    assert.deepEqual(items.filter(isDocumentItem).map((item) => item.file), ['./docs/testing.md', '../outside.md']);
    assert.deepEqual(items.filter((item) => !isDocumentItem(item)).map((item) => item.id), ['search']);
  });
});

// Version 13 of the review events and version 2 of the decisions record
// the words the settled choice added; the same rule holds them to today's.
describe('the review vocabulary frozen by the v13 events', () => {
  const workerId = '00000000-0000-4000-8000-000000000001';
  const settled = { for: ['SCAN-1'], choice: 'keep the helper private', by: 'shape', source: 'every helper of the module is private' };
  const fix = { id: 'RIPPLE-1', decision: 'fix', grounds: 'one sound fix', fix: { approach: 'guard it', rejected: [] }, leave: null, ask: null, departure: null, settled: [] };
  const left = { id: 'SCAN-1', decision: 'leave', grounds: 'the module keeps helpers private', fix: null, leave: { reason: 'settled', supersededBy: null }, ask: null, departure: null, settled: [settled] };
  const accepts = (...decisions: unknown[]): boolean => decisionsRecordedV2.safeParse({ workerId, decisions }).success;

  it('is today\'s vocabulary, word for word and in order', () => {
    assert.deepEqual(reviewVocabularyV13, { leaveReasons, settleSteps });
  });

  it('records the choices a decision settles, each by a step of the vocabulary for the candidates it names, or none, on every decision of version 2', () => {
    assert.equal(accepts(fix, left), true);
    for (const by of settleSteps) assert.equal(accepts({ ...fix, settled: [{ ...settled, by }] }), true, by);
    assert.equal(accepts({ ...fix, settled: [settled, { ...settled, for: [] }] }), true, 'several entries, one for a choice no verifier named');
    assert.equal(accepts({ ...fix, settled: undefined }), false, 'version 2 lists the settled choices, or none');
    assert.equal(accepts({ ...fix, settled: null }), false, 'none is an empty list');
    assert.equal(accepts({ ...fix, settled: [{ ...settled, for: undefined }] }), false, 'each entry names the candidates it answers');
    assert.equal(accepts({ ...fix, settled: [{ ...settled, for: ['scan one'] }] }), false, 'by their ids');
    assert.equal(accepts({ ...fix, settled: [{ ...settled, by: 'guess' }] }), false, 'a step of the vocabulary');
    assert.equal(accepts({ ...fix, settled: [{ ...settled, choice: 'x'.repeat(401) }] }), false, 'at most 400 characters');
    assert.equal(accepts({ ...fix, settled: [{ ...settled, source: '' }] }), false, 'a source says something');
  });

  it('leaves a finding as settled only from version 2, which version 1 neither reads nor carries a settled choice in', () => {
    const withoutSettled = { id: left.id, decision: left.decision, grounds: left.grounds, fix: null, leave: left.leave, ask: null, departure: null };
    assert.equal(decisionsRecordedV1.safeParse({ workerId, decisions: [withoutSettled] }).success, false, 'version 1 has three reasons');
    assert.equal(decisionsRecordedV1.safeParse({ workerId, decisions: [{ ...withoutSettled, leave: { reason: 'intended', supersededBy: null } }] }).success, true, 'and reads each of them');
    assert.equal(decisionsRecordedV1.safeParse({ workerId, decisions: [{ ...fix, settled: null }] }).success, false, 'version 1 has no settled choice');
  });
});

// Version 14 of the review events records the words the core of the
// change on the pull request added; the same rule holds them to today's.
describe('the review vocabulary frozen by the v14 events', () => {
  const workerId = '00000000-0000-4000-8000-000000000001';
  const blob = { sha256: 'a'.repeat(64), bytes: 120 };
  const accepts = (change: Record<string, unknown>): boolean => explanationRecordedV3.safeParse({ workerId, answer: blob, dropped: [], unexplained: [], ...change }).success;
  const parts = (...names: string[]) => names.map((part) => (part === 'finding' ? { part, finding: 'RIPPLE-1', failures: ['f'] } : { part, failures: ['f'] }));

  it('is today\'s vocabulary, word for word and in order', () => {
    assert.deepEqual(reviewVocabularyV14, { explanationParts: ['conclusion', 'areas', 'refuted', 'finding', 'core', 'conditions'], changeConditions });
  });

  it('records a review.configured@12 exactly as version 11 records it: the version alone says the review opens with the core of the change', () => {
    assert.equal(reviewConfiguredV12, reviewConfiguredV11);
  });

  it('names the dropped parts of explanation.recorded@3 by those of version 2, the core and the conditions, and holds it to the rules of version 2', () => {
    assert.equal(accepts({ dropped: parts('conclusion', 'areas', 'refuted', 'finding', 'core', 'conditions') }), true);
    assert.equal(accepts({ dropped: parts('account') }), false, 'version 3 has no account');
    assert.equal(accepts({ dropped: parts('left') }), false, 'nor the findings left as is');
    assert.equal(explanationRecordedV2.safeParse({ workerId, answer: blob, dropped: parts('core'), unexplained: [] }).success, false, 'version 2 has no core');
    assert.equal(accepts({ workerId: null, answer: null, dropped: parts('conclusion', 'areas', 'refuted', 'core', 'conditions') }), true, 'a phase that degraded with no answer that passed');
    assert.equal(accepts({ workerId: null, answer: null, dropped: parts('conclusion', 'areas', 'refuted') }), false, 'with no answer, every part but the findings is dropped');
    assert.equal(accepts({ dropped: parts('core', 'core') }), false, 'each part once');
  });
});

// Version 15 of the review events records the words the review in the
// writer's words added; the same rule holds them to today's.
describe('the review vocabulary frozen by the v15 events', () => {
  const workerId = '00000000-0000-4000-8000-000000000001';
  const blob = { sha256: 'a'.repeat(64), bytes: 120 };
  const accepts = (change: Record<string, unknown>): boolean => explanationRecordedV4.safeParse({ workerId, answer: blob, dropped: [], unexplained: [], ...change }).success;
  const parts = (...names: string[]) => names.map((part) => (part === 'finding' ? { part, finding: 'RIPPLE-1', failures: ['f'] } : { part, failures: ['f'] }));

  it('is today\'s vocabulary, word for word and in order', () => {
    assert.deepEqual(reviewVocabularyV15, { explanationParts: ['conclusion', 'areas', 'refuted', 'finding', 'core', 'conditions', 'left', 'not-examined'], changeConditions });
  });

  it('records a review.configured@13 exactly as version 12 records it: the version alone says the writer writes the review', () => {
    assert.equal(reviewConfiguredV13, reviewConfiguredV12);
  });

  it('names the dropped parts of explanation.recorded@4 by those of version 3, the findings left as is and what the review did not examine, and holds it to the rules of version 3', () => {
    assert.equal(accepts({ dropped: parts(...reviewVocabularyV15.explanationParts) }), true);
    assert.equal(accepts({ dropped: parts('account') }), false, 'version 4 has no account');
    assert.equal(accepts({ dropped: parts('risk') }), false, 'nor what is at stake in the change');
    assert.equal(accepts({ workerId: null, answer: null, dropped: parts('conclusion', 'areas', 'refuted', 'core', 'conditions', 'left', 'not-examined') }), true, 'a phase that degraded with no answer that passed');
    assert.equal(accepts({ workerId: null, answer: null, dropped: parts('conclusion', 'areas', 'refuted', 'core', 'conditions') }), false, 'with no answer, every part but the findings is dropped');
    assert.equal(accepts({ dropped: parts('left', 'left') }), false, 'each part once');
  });
});

// Version 16 of the review events records the words the risk of a change
// added; the same rule holds them to today's.
describe('the review vocabulary frozen by the v16 events', () => {
  const workerId = '00000000-0000-4000-8000-000000000001';
  const blob = { sha256: 'a'.repeat(64), bytes: 120 };
  const parts = (...names: string[]) => names.map((part) => (part === 'finding' ? { part, finding: 'RIPPLE-1', failures: ['f'] } : { part, failures: ['f'] }));
  const assessed = {
    workerId, grade: 'low', worstCase: 'low', summary: 'It renames a local variable.',
    reasons: [{ fact: 'One local variable has another name.', files: ['src/a.ts'] }],
    unconfirmed: [],
    publicInterface: { holds: false, what: null, files: [] },
    wideEffect: { holds: false, what: null, files: [] },
  };
  const unconfirmed = [{ fact: 'who reads the file', looked: 'the repository', effect: 'it would be medium' }];
  const accepts = (change: Record<string, unknown>): boolean => assessmentRecordedV1.safeParse({ ...assessed, ...change }).success;

  it('is today\'s vocabulary, word for word and in order', () => {
    assert.deepEqual(reviewVocabularyV16, { explanationParts: explanationPartsBeforeShort, changeConditions, riskGrades });
  });

  it('records review.configured@14 exactly as version 9 and @15 exactly as version 13: the version alone says the run assesses the risk of its change', () => {
    assert.equal(reviewConfiguredV14, reviewConfiguredV9);
    assert.equal(reviewConfiguredV15, reviewConfiguredV13);
  });

  it('holds an assessment to grades that agree with its facts, one to six reasons with one to ten files each, and at most four facts', () => {
    assert.equal(accepts({}), true);
    assert.equal(accepts({ worstCase: 'high', unconfirmed }), true);
    assert.equal(accepts({ grade: 'severe' }), false);
    assert.equal(accepts({ grade: 'high', worstCase: 'low', unconfirmed }), false, 'a worst case below the grade');
    assert.equal(accepts({ unconfirmed }), false, 'a fact with equal grades');
    assert.equal(accepts({ worstCase: 'high' }), false, 'different grades with no fact');
    const reason = assessed.reasons[0]!;
    assert.equal(accepts({ reasons: [] }), false);
    assert.equal(accepts({ reasons: Array.from({ length: 7 }, () => reason) }), false);
    assert.equal(accepts({ reasons: [{ ...reason, files: [] }] }), false);
    assert.equal(accepts({ reasons: [{ ...reason, files: Array.from({ length: 11 }, (_, index) => `src/${String(index)}.ts`) }] }), false);
    assert.equal(accepts({ worstCase: 'high', unconfirmed: Array.from({ length: 5 }, () => unconfirmed[0]) }), false);
    assert.equal(accepts({ summary: '' }), false);
    assert.equal(assessmentFailedV1.safeParse({ reason: '' }).success, false);
  });

  it('holds a person\'s grade to a grade, with a note or null', () => {
    for (const grade of riskGrades) assert.equal(riskGradedV1.safeParse({ grade, note: null }).success, true, grade);
    assert.equal(riskGradedV1.safeParse({ grade: 'low', note: '' }).success, false);
    assert.equal(riskGradedV1.safeParse({ grade: 'none', note: null }).success, false);
  });

  it('records candidates at version 3 with an account that holds no condition, the triage\'s alone', () => {
    const recorded = { phase: 'finders', key: 'RIPPLE', workerId, candidates: [], leads: null, change: null };
    assert.equal(candidatesRecordedV3.safeParse(recorded).success, true);
    const change = { title: 't', what: 'w', why: null, whyFrom: [], restsOn: [] };
    const leads = finderAngles.map((angle) => ({ angle, lead: null }));
    assert.equal(candidatesRecordedV3.safeParse({ ...recorded, phase: 'triage', key: 'SCAN', leads, change }).success, true);
    assert.equal(candidatesRecordedV3.safeParse({ ...recorded, phase: 'triage', key: 'SCAN', leads, change: { ...change, publicInterface: assessed.publicInterface, wideEffect: assessed.wideEffect } }).success, false, 'the triage of such a run judges no condition');
    assert.equal(candidatesRecordedV3.safeParse({ ...recorded, change }).success, false, 'the triage alone gives an account');
    assert.equal(candidatesRecordedV3.safeParse({ ...recorded, phase: 'triage', key: 'SCAN', leads, change: { ...change, whyFrom: ['a'] } }).success, false, 'a reason the change does not state has no sources');
  });

  it('names the dropped parts of explanation.recorded@5 by those of version 4 and what is at stake, which an explanation with no answer need not drop', () => {
    const explained = (change: Record<string, unknown>): boolean => explanationRecordedV5.safeParse({ workerId, answer: blob, dropped: [], unexplained: [], ...change }).success;
    assert.equal(explained({ dropped: parts(...explanationPartsBeforeShort) }), true);
    assert.equal(explained({ dropped: parts('short-change') }), false, 'version 5 has no short text');
    assert.equal(explained({ dropped: parts('account') }), false);
    assert.equal(explained({ dropped: parts('risk', 'risk') }), false, 'each part once');
    assert.equal(explained({ workerId: null, answer: null, dropped: parts('conclusion', 'areas', 'refuted', 'core', 'conditions', 'left', 'not-examined') }), true);
    assert.equal(explained({ workerId: null, answer: null, dropped: parts('conclusion', 'areas', 'refuted', 'core', 'conditions', 'risk') }), false, 'the parts of version 4 are');
  });
});

// R8, R11, R15, TD2, TD3 of the review that approves.
describe('version 1 of the approval decision', () => {
  const decision = (change: Record<string, unknown> = {}, conditions: Record<string, unknown> = {}): Record<string, unknown> => ({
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
      ...conditions,
    },
    reasons: [],
    ...change,
  });
  const prepared = (event: string, approval: Record<string, unknown>): boolean => publishPreparedV2.safeParse({
    marker: 'deep-review publication run-1 1',
    target: { host: 'github.com', owner: 'octo', repository: 'parse', number: 42 },
    commit: '2'.repeat(40),
    payload: { sha256: 'a'.repeat(64), bytes: 10 },
    places: [],
    secrets: 0,
    event,
    approval,
  }).success;
  const never = { policy: 'never', layer: 'default', author: null, conditions: Object.fromEntries(Object.keys((decision().conditions as object)).map((name) => [name, null])), reasons: ['policy-never'] };

  it('is today\'s vocabulary, word for word and in order', () => {
    assert.deepEqual(approvalVocabularyV1, { reviewEvents, approvalReasons, gradeSources, reviewStates });
    assert.deepEqual(approvalLimitsV1, { clean: 'low', 'minor-ok': 'medium' });
  });

  it('records review.configured@16 with its own schema, version 15\'s payload with the settings at version 3 of the record', () => {
    assert.notEqual(reviewConfiguredV16, reviewConfiguredV15);
  });

  it('approves exactly when each condition is present and true, with a login of the posting account and no reason', () => {
    assert.equal(prepared('APPROVE', decision()), true);
    assert.equal(prepared('COMMENT', decision()), false, 'a comment names a reason');
    assert.equal(prepared('APPROVE', decision({}, { account: { holds: true, login: null } })), false, 'an approval names its account');
    assert.equal(prepared('APPROVE', decision({ reasons: ['findings'] })), false);
    assert.equal(prepared('REQUEST_CHANGES', decision()), false, 'deep-review never requests changes');
  });

  it('gives a comment with never, which evaluates no condition and names no account', () => {
    assert.equal(prepared('COMMENT', never), true);
    assert.equal(prepared('APPROVE', never), false);
    assert.equal(prepared('COMMENT', { ...never, author: 'octo-author' }), false);
    assert.equal(prepared('COMMENT', { ...never, reasons: ['findings'] }), false);
    assert.equal(prepared('COMMENT', { ...decision(), reasons: ['policy-never'] }), false, 'an approving policy never gives policy-never');
  });

  it('lists the reason of each condition evaluated and not true, and no other, in the order of the conditions', () => {
    const findings = { holds: false, findings: ['RIPPLE-1'], answers: [] };
    const grade = { holds: false, grade: 'medium', limit: 'low' };
    const unread = { account: null, author: null };
    assert.equal(prepared('COMMENT', decision({ reasons: ['findings', 'grade'] }, { findings, grade, ...unread })), true);
    assert.equal(prepared('COMMENT', decision({ reasons: ['grade', 'findings'] }, { findings, grade, ...unread })), false, 'in the order of the conditions');
    assert.equal(prepared('COMMENT', decision({ reasons: ['findings'] }, { findings, grade, ...unread })), false, 'each one');
    assert.equal(prepared('COMMENT', decision({ reasons: ['own-pull-request'], author: 'Acme-Review-Bot' }, { author: { holds: false } })), true);
    assert.equal(prepared('COMMENT', decision({ reasons: ['account-unknown'] }, { account: { holds: false, login: null }, author: null })), true);
  });

  it('evaluates a condition only after those before it allow it', () => {
    assert.equal(prepared('COMMENT', decision({ reasons: ['findings'] }, { findings: { holds: false, findings: ['RIPPLE-1'], answers: [] } })), false, 'no account is read after a condition that is not true');
    assert.equal(prepared('COMMENT', decision({ reasons: ['account-unknown'] }, { account: { holds: false, login: null } })), false, 'no author is compared with an account not known');
    assert.equal(prepared('COMMENT', decision({ reasons: ['not-graded'] }, { graded: { holds: false, source: null }, ...{ account: null, author: null } })), false, 'no grade is evaluated without a grade');
    assert.equal(prepared('COMMENT', decision({ reasons: ['not-graded'] }, { graded: { holds: false, source: null }, grade: null, 'worst-case': null, account: null, author: null })), true);
    assert.equal(prepared('COMMENT', decision({ reasons: ['findings'] }, { findings: { holds: false, findings: ['RIPPLE-1'], answers: [] }, refusal: null, account: null, author: null })), false, 'each condition before the account is evaluated');
  });

  it('holds each condition to its own data: the findings, the grade and the worst case against the frozen limit of the policy, and the author against the login, ignoring the case of the letters (TD3)', () => {
    // The probe: an approval whose record says each condition is true, with a finding that prevents it, a high grade under the limit low, and the posting account that opened the pull request.
    const probe = decision({ author: 'Octo' }, { findings: { holds: true, findings: ['C-1'], answers: [] }, grade: { holds: true, grade: 'high', limit: 'low' }, account: { holds: true, login: 'octo' }, author: { holds: true } });
    assert.equal(prepared('APPROVE', probe), false);
    assert.equal(prepared('APPROVE', decision({}, { findings: { holds: true, findings: ['C-1'], answers: [] } })), false, 'a finding that prevents the approval');
    assert.equal(prepared('COMMENT', decision({ reasons: ['findings'] }, { findings: { holds: false, findings: [], answers: [] }, account: null, author: null })), false, 'findings not true with none named');
    assert.equal(prepared('APPROVE', decision({}, { grade: { holds: true, grade: 'high', limit: 'low' } })), false, 'a high grade');
    assert.equal(prepared('APPROVE', decision({ policy: 'minor-ok' }, { grade: { holds: true, grade: 'high', limit: 'medium' }, 'worst-case': { holds: true, worstCase: 'medium', limit: 'medium' } })), false, 'a high grade under minor-ok too');
    assert.equal(prepared('APPROVE', decision({}, { grade: { holds: true, grade: 'medium', limit: 'low' } })), false, 'a grade above the limit');
    assert.equal(prepared('APPROVE', decision({}, { 'worst-case': { holds: true, worstCase: 'medium', limit: 'low' } })), false, 'a worst case above the limit');
    assert.equal(prepared('COMMENT', decision({ reasons: ['worst-case'] }, { 'worst-case': { holds: false, worstCase: 'low', limit: 'low' }, account: null, author: null })), false, 'a worst case within the limit is true');
    assert.equal(prepared('APPROVE', decision({}, { grade: { holds: true, grade: 'medium', limit: 'medium' }, 'worst-case': { holds: true, worstCase: 'medium', limit: 'medium' } })), false, 'the limit of clean is low');
    assert.equal(prepared('APPROVE', decision({ policy: 'minor-ok' }, { grade: { holds: true, grade: 'medium', limit: 'medium' }, 'worst-case': { holds: true, worstCase: 'medium', limit: 'medium' } })), true);
    assert.equal(prepared('APPROVE', decision({ author: 'Octo' }, { account: { holds: true, login: 'octo' } })), false, 'the posting account opened the pull request');
    assert.equal(prepared('COMMENT', decision({ reasons: ['own-pull-request'], author: 'octo-author' }, { author: { holds: false } })), false, 'an author that is not the posting account');
    assert.equal(prepared('APPROVE', decision({ author: null })), true, 'GitHub names no author');
  });

  it('records the assessor\'s own grade beside a grade of a person, and only there', () => {
    const person = { graded: { holds: true, source: 'person' }, grade: { holds: true, grade: 'low', limit: 'low', assessor: 'high' }, 'worst-case': { holds: true, worstCase: 'low', limit: 'low', assessor: null } };
    assert.equal(prepared('APPROVE', decision({}, person)), true);
    assert.equal(prepared('APPROVE', decision({}, { ...person, grade: { holds: true, grade: 'low', limit: 'low' } })), false);
    assert.equal(prepared('APPROVE', decision({}, { grade: { holds: true, grade: 'low', limit: 'low', assessor: 'low' } })), false);
  });

  it('holds the answers and the findings to 2000, a login to 100 characters, and an option to an index from 0', () => {
    const answers = (count: number) => Array.from({ length: count }, () => ({ finding: 'RIPPLE-1', option: 0, edits: false }));
    assert.equal(prepared('APPROVE', decision({}, { findings: { holds: true, findings: [], answers: answers(2000) } })), true);
    assert.equal(prepared('APPROVE', decision({}, { findings: { holds: true, findings: [], answers: answers(2001) } })), false);
    assert.equal(prepared('APPROVE', decision({}, { findings: { holds: true, findings: [], answers: [{ finding: 'RIPPLE-1', option: -1, edits: false }] } })), false);
    assert.equal(prepared('APPROVE', decision({ author: 'a'.repeat(101) })), false);
    assert.equal(prepared('APPROVE', decision({}, { account: { holds: true, login: '' } })), false);
  });

  it('records the state GitHub gave a posted review, or null for one none of the five, and its account or null', () => {
    const posted = (change: Record<string, unknown>): boolean => publishPostedV2.safeParse({ marker: 'deep-review publication run-1 1', review: { id: 1, url: 'https://github.com/octo/parse/pull/42#pullrequestreview-1' }, comments: [], state: 'APPROVED', account: 'acme-review-bot[bot]', ...change }).success;
    for (const state of reviewStates) assert.equal(posted({ state }), true, state);
    assert.equal(posted({ state: null, account: null }), true);
    assert.equal(posted({ state: 'APPROVE' }), false);
    assert.equal(posted({ state: undefined }), false);
  });
});

// Version 17 of the review events records the values of the origin of a
// finding; the same rule holds them to today's.
describe('the review vocabulary frozen by the v17 events', () => {
  const workerId = '00000000-0000-4000-8000-000000000001';
  const fix = { id: 'RIPPLE-1', decision: 'fix', grounds: 'g', fix: { approach: 'a', rejected: [] }, leave: null, ask: null, departure: null, settled: [], origin: { value: 'introduced', basis: 'the change adds src/a.ts:4' } };
  const accepts = (change: Record<string, unknown>): boolean => decisionsRecordedV3.safeParse({ workerId, decisions: [fix], addedLines: [], ...change }).success;

  it('is today\'s vocabulary, word for word and in order', () => {
    assert.deepEqual(reviewVocabularyV17, { explanationParts: explanationPartsBeforeShort, changeConditions, riskGrades, origins });
  });

  it('records each decision of version 3 with an origin of one of the values and a basis of 1 to 400 characters, and the added lines by id', () => {
    assert.equal(accepts({}), true);
    for (const value of origins) assert.equal(accepts({ decisions: [{ ...fix, origin: { value, basis: 'b' } }] }), true, value);
    assert.equal(accepts({ decisions: [{ ...fix, origin: null }] }), false, 'each decision has an origin');
    assert.equal(accepts({ decisions: [{ ...fix, origin: { value: 'old', basis: 'b' } }] }), false);
    assert.equal(accepts({ decisions: [{ ...fix, origin: { value: 'existing', basis: '' } }] }), false);
    assert.equal(accepts({ decisions: [{ ...fix, origin: { value: 'existing', basis: 'b'.repeat(401) } }] }), false);
    assert.equal(accepts({ addedLines: ['RIPPLE-1'] }), true);
    assert.equal(accepts({ addedLines: ['ripple'] }), false);
    assert.equal(accepts({ addedLines: undefined }), false);
  });

  it('holds a person\'s origin to a finding, a value, and a note or null', () => {
    for (const value of origins) assert.equal(originJudgedV1.safeParse({ id: 'SWEEP-1', value, note: null }).success, true, value);
    assert.equal(originJudgedV1.safeParse({ id: 'SWEEP-1', value: 'existing', note: '' }).success, false);
    assert.equal(originJudgedV1.safeParse({ id: 'SWEEP-1', value: 'none', note: null }).success, false);
    assert.equal(originJudgedV1.safeParse({ id: '1', value: 'existing', note: null }).success, false);
  });
});

// Version 18 of the review events records the kinds and the reasons of the
// demand and the responses of the 3 settings (R1, R5 of what a review asks);
// the same rule holds them to today's.
describe('the review vocabulary frozen by the v18 events', () => {
  it('is today\'s vocabulary, word for word and in order', () => {
    assert.deepEqual(reviewVocabularyV18, { ...reviewVocabularyV17, demandKinds, demandReasons, existingResponses, criticalResponses });
  });
});

// Version 19 of the review events records the phase of the related
// repositories and the words of its events (TD3 of a review that reads
// related repositories); the same rule holds them to today's.
describe('the review vocabulary frozen by the v19 events', () => {
  const workerId = '00000000-0000-4000-8000-000000000001';
  const spend = { workers: 1, seconds: 1, costUsd: null, costUnreported: null, inputTokens: null, cachedInputTokens: null, outputTokens: null };
  const blob = { sha256: 'a'.repeat(64), bytes: 1 };

  it('is today\'s vocabulary, word for word and in order, less the 2 causes that version 21 adds and the texts of the valuer that version 23 adds', () => {
    assert.deepEqual(reviewVocabularyV19, {
      ...reviewVocabularyV18,
      phases,
      namedCauses: namedCauses.filter((cause) => cause !== 'not-confirmed'),
      resolvedCauses: resolvedCauses.filter((cause) => cause !== 'commit-not-confirmed'),
      commitMarks,
      revisionKinds: relatedRevisionKinds,
      sourceKinds: relatedSourceKinds,
      citationResults,
      citationPlaceKinds: citationPlaceKinds.filter((kind) => kind !== 'valuer'),
    });
  });

  it('refuses the related repositories\' phase in the last version of each of the six kinds that name it, and accepts it in the new one', () => {
    const cases: [string, z.ZodType, z.ZodType, unknown][] = [
      ['phase.started', phaseStartedV8, phaseStartedV9, { phase: 'related', attempt: 1 }],
      ['phase.finished', phaseFinishedV9, phaseFinishedV10, { phase: 'related', attempt: 1, outcome: 'degraded', blocker: null }],
      ['worktree.checked', worktreeCheckedV9, worktreeCheckedV10, { phase: 'related', attempt: 1, moment: 'start', drifted: false, head: null, files: [], strays: [] }],
      ['attempt.failed', attemptFailedV9, attemptFailedV10, { phase: 'related', key: 'related', workerId, reason: 'r', fault: 'unit' }],
      ['worker.lost', workerLostV7, workerLostV8, { workerId, phase: 'related', key: 'related', reason: 'r' }],
      ['report.written', reportWrittenV8, reportWrittenV9, { report: blob, statistics: { phases: [{ phase: 'related', ...spend }], total: spend, budgetApplied: false }, patches: [] }],
    ];
    for (const [kind, older, newer, payload] of cases) {
      assert.equal(older.safeParse(payload).success, false, `${kind}'s last version refuses the related phase`);
      assert.equal(newer.safeParse(payload).success, true, `${kind}'s new version accepts it`);
    }
  });
});

// Version 20 of the review events records the 2 places of a minor finding
// (R10, TD2 of the minor findings in the posted review); the same rule
// holds them to today's.
describe('the review vocabulary frozen by the v20 events', () => {
  it('is today\'s vocabulary, word for word and in order', () => {
    assert.deepEqual(reviewVocabularyV20, { ...reviewVocabularyV19, findingPlaces });
    assert.deepEqual(reviewVocabularyV20.findingPlaces.slice(0, 2), placesBeforeMinor, 'version 20 adds the 2 places after the 2 of version 11');
  });
});

// Version 21 of the review events records the 2 causes and the visibilities
// of the related repositories of a listed owner (TD9 of it); the same rule
// holds them to today's.
describe('the review vocabulary frozen by the v21 events', () => {
  const workerId = '00000000-0000-4000-8000-000000000001';
  const entry = { repository: 'github.com/acme/api', revision: null, reason: 'r', source: { kind: 'pull-request', quote: 'acme/api' }, found: null };
  const answered = (state: string) => ({ workerId, entries: [{ ...entry, state }], note: '' });

  it('is today\'s vocabulary, word for word and in order', () => {
    assert.deepEqual(reviewVocabularyV21, { ...reviewVocabularyV20, namedCauses, resolvedCauses, visibilities });
    assert.deepEqual([namedCauses.at(-1), resolvedCauses.at(-1)], ['not-confirmed', 'commit-not-confirmed'], 'each new cause comes after the older ones');
  });

  it('refuses the new state and the 2 new causes in the last older version of each event, and accepts them in the new one', () => {
    for (const state of ['waits', 'not-confirmed']) {
      assert.equal(relatedNamedV2.safeParse(answered(state)).success, false, state);
      assert.equal(relatedNamedV3.safeParse(answered(state)).success, true, state);
    }
    const resolved = { entries: [{ place: 1, commit: null, by: null, cause: 'commit-not-confirmed', detail: 'd' }], fetches: [] };
    assert.equal(relatedResolvedV1.safeParse(resolved).success, false);
    assert.equal(relatedResolvedV2.safeParse(resolved).success, true);
    assert.equal(relatedResolvedV2.safeParse({ entries: [{ ...resolved.entries[0], commit: '1'.repeat(40), by: 'remote' }], fetches: [] }).success, false, 'a commit that GitHub did not confirm is not recorded');
  });

  it('counts only the accepted entries of version 3 of the answer for the limit of 5', () => {
    const entries = (count: number, state: string) => Array.from({ length: count }, (_, index) => ({ ...entry, revision: { kind: 'tag', name: `v${String(index)}` }, state }));
    assert.equal(relatedNamedV3.safeParse({ workerId, entries: [...entries(5, 'accepted'), ...entries(15, 'waits')], note: '' }).success, true);
    assert.equal(relatedNamedV3.safeParse({ workerId, entries: entries(6, 'accepted'), note: '' }).success, false);
  });

  it('holds what GitHub answered about the readers to its form', () => {
    const answer = { repository: 'github.com/acme/api', visibility: 'public', detail: null };
    const readers = { repositories: [answer], entries: [{ place: 1, state: 'accepted' }] };
    const accepts = (value: unknown): boolean => relatedReadersV1.safeParse(value).success;
    assert.equal(accepts(readers), true);
    assert.equal(accepts({ ...readers, repositories: [] }), true, 'the last state of each entry can need no answer');
    assert.equal(accepts({ ...readers, repositories: [{ ...answer, visibility: null, detail: 'status 404' }] }), true);
    for (const [name, value] of Object.entries({
      'no visibility and no detail': { ...readers, repositories: [{ ...answer, visibility: null }] },
      'a visibility with a detail': { ...readers, repositories: [{ ...answer, detail: 'd' }] },
      'a different visibility': { ...readers, repositories: [{ ...answer, visibility: 'secret' }] },
      'one repository twice, with a difference of case': { ...readers, repositories: [answer, { ...answer, repository: 'github.com/ACME/api' }] },
      'an identity out of its normal form': { ...readers, repositories: [{ ...answer, repository: 'GitHub.com/acme/api' }] },
      'more than 21 repositories': { ...readers, repositories: Array.from({ length: 22 }, (_, index) => ({ ...answer, repository: `github.com/acme/r${String(index)}` })) },
      'no entry': { ...readers, entries: [] },
      'one entry twice': { ...readers, entries: [{ place: 1, state: 'accepted' }, { place: 1, state: 'limit' }] },
      'the state waits': { ...readers, entries: [{ place: 1, state: 'waits' }] },
      'a cause of a different check': { ...readers, entries: [{ place: 1, state: 'outside-list' }] },
      'one more field': { ...readers, entries: [{ place: 1, state: 'accepted', visibility: 'public' }] },
    })) assert.equal(accepts(value), false, name);
  });
});

// Version 22 of the review events records the pieces and the fields of the
// short texts, the rules of their language and the forms of the posted
// review (TD6 of the review that gives requests); the same rule holds them
// to today's.
describe('the review vocabulary frozen by the v22 events', () => {
  const workerId = '00000000-0000-4000-8000-000000000001';
  const blob = { sha256: 'a'.repeat(64), bytes: 120 };
  const accepts = (change: Record<string, unknown>): boolean => explanationRecordedV6.safeParse({ workerId, answer: blob, dropped: [], unexplained: [], language: [], ...change }).success;
  const withFinding = ['finding', 'short-finding', 'short-accepted'];
  const parts = (...names: string[]) => names.map((part) => ({ part, ...(withFinding.includes(part) ? { finding: 'RIPPLE-1' } : {}), failures: ['f'] }));
  const failure = (part: string, field = 'text', rule = 'length') => ({ part, ...(withFinding.includes(part) ? { finding: 'RIPPLE-1' } : {}), field, rule });
  const unanswered = ['conclusion', 'areas', 'refuted', 'core', 'conditions', 'left', 'not-examined', 'short-change', 'short-look', 'short-risk'];

  it('is today\'s vocabulary, word for word and in order', () => {
    assert.deepEqual(reviewVocabularyV22, { ...reviewVocabularyV21, explanationParts, shortFields, languageRules, publishForms });
    assert.deepEqual(reviewVocabularyV21.explanationParts, explanationPartsBeforeShort);
  });

  it('names the dropped parts of explanation.recorded@6 by those of version 5 and the 5 pieces, 2 of them with their finding', () => {
    assert.equal(accepts({ dropped: parts(...explanationParts) }), true);
    assert.equal(accepts({ dropped: parts('account') }), false);
    assert.equal(accepts({ dropped: parts('short-look', 'short-look') }), false, 'each piece once');
    assert.equal(accepts({ dropped: [{ part: 'short-finding', failures: ['f'] }] }), false, 'a piece of one finding names it');
    assert.equal(accepts({ dropped: [{ part: 'short-change', finding: 'RIPPLE-1', failures: ['f'] }] }), false);
    assert.equal(accepts({ dropped: [...parts('short-finding'), { part: 'short-finding', finding: 'RIPPLE-2', failures: ['f'] }] }), true, 'the same piece of 2 findings');
    assert.equal(accepts({ dropped: parts('short-finding'), unexplained: ['RIPPLE-1'] }), false, 'an unexplained finding has no short texts to drop');
  });

  it('records each failure of the language by its piece, its field and its rule, and none for a dropped piece or with no answer', () => {
    for (const part of explanationParts.slice(-5)) for (const field of shortFields) for (const rule of languageRules) assert.equal(accepts({ language: [failure(part, field, rule)] }), true, `${part} ${field} ${rule}`);
    assert.equal(accepts({ language: [failure('short-look'), failure('short-look')] }), true, '2 texts of one piece can fail the same rule');
    assert.equal(accepts({ language: [failure('core')] }), false, 'a part of the form report has none');
    assert.equal(accepts({ language: [failure('short-look', 'path')] }), false);
    assert.equal(accepts({ language: [failure('short-look', 'text', 'tone')] }), false);
    assert.equal(accepts({ language: [{ ...failure('short-look'), text: 'the text' }] }), false, 'no text of the writer');
    assert.equal(accepts({ dropped: parts('short-look'), language: [failure('short-look')] }), false, 'a dropped piece shows no text');
    assert.equal(accepts({ dropped: parts('short-finding'), language: [{ ...failure('short-finding'), finding: 'RIPPLE-2' }] }), true, 'a piece of a different finding does');
    assert.equal(accepts({ workerId: null, answer: null, dropped: parts(...unanswered) }), true);
    assert.equal(accepts({ workerId: null, answer: null, dropped: parts(...unanswered.slice(0, -1)) }), false, 'with no answer, each short text of the review is dropped too');
    assert.equal(accepts({ workerId: null, answer: null, dropped: parts(...unanswered), language: [{ ...failure('short-finding') }] }), false);
    assert.equal(explanationRecordedV6.safeParse({ workerId, answer: blob, dropped: [], unexplained: [] }).success, false, 'the list is required');
  });
});

// Version 23 of the review events records the values of the 3 facts of the
// valuer, the sources of a statement, the 2 review values and the texts of
// the valuer among those that hold a citation (TD3, TD17 of the review value
// of a finding); the same rule holds them to today's.
describe('the review vocabulary frozen by the v23 events', () => {
  const workerId = '00000000-0000-4000-8000-000000000001';
  const entry = (change: Record<string, unknown> = {}): Record<string, unknown> => ({ id: 'RIPPLE-1', addedInformation: { value: 'not-stated', basis: 'b' }, actionability: { value: 'removes', basis: 'b' }, actionCost: { check: 'cited-lines', basis: 'b' }, ...change });
  const stated = (change: Record<string, unknown> = {}): Record<string, unknown> => entry({ addedInformation: { value: 'already-stated', basis: 'b', quote: 'the words', source: { kind: 'pull-request' }, older: false, ...change } });
  const accepts = (entries: readonly unknown[], refused: readonly unknown[] = []): boolean => valuesRecordedV1.safeParse({ workerId, entries, refused }).success;

  it('is today\'s vocabulary, word for word and in order', () => {
    assert.deepEqual(reviewVocabularyV23, { ...reviewVocabularyV22, addedInformationValues, actionabilityValues, actionCostChecks, statementSourceKinds, statementParts, reviewValues, citationPlaceKinds });
  });

  it('records review.configured@28 exactly as version 27: the version alone says the run has the valuer', () => {
    assert.equal(reviewConfiguredV28, reviewConfiguredV27);
  });

  it('holds each fact to a value of its list and a basis that is not blank', () => {
    assert.equal(accepts([entry()]), true);
    for (const value of actionabilityValues) assert.equal(accepts([entry({ actionability: { value, basis: 'b' } })]), true, value);
    for (const check of actionCostChecks) assert.equal(accepts([entry({ actionCost: { check, basis: 'b' } })]), true, check);
    assert.equal(accepts([entry({ actionability: { value: 'cited-lines', basis: 'b' } })]), false);
    for (const basis of ['', ' \n ', 'x'.repeat(valueLimitsV1.basis + 1)]) {
      assert.equal(accepts([entry({ actionability: { value: 'removes', basis } })]), false, JSON.stringify(basis.slice(0, 5)));
      assert.equal(accepts([entry({ actionCost: { check: 'cited-lines', basis } })]), false);
      assert.equal(accepts([entry({ addedInformation: { value: 'not-stated', basis } })]), false);
    }
    assert.equal(accepts([entry({ actionCost: { check: 'cited-lines', response: 'edit', basis: 'b' } })]), false, 'the part response is no field: code reads it from the decision (TD14)');
    assert.equal(accepts([{ ...entry(), value: 'high' }]), false, 'nor is the review value (TD4)');
  });

  it('gives a statement its quote and its source, which not-stated never has, and older words to a document alone', () => {
    assert.equal(accepts([stated()]), true);
    assert.equal(accepts([stated({ source: { kind: 'commit', commit: 'a1b2c3d' } })]), true);
    for (const part of statementParts) assert.equal(accepts([stated({ source: { kind: 'file', path: 'docs/parse.md', part } })]), true, part);
    assert.equal(accepts([stated({ source: { kind: 'file', path: 'docs/parse.md', part: 'document' }, older: true })]), true);
    assert.equal(accepts([stated({ source: { kind: 'file', path: 'src/a.ts', part: 'comment' }, older: true })]), false, 'an older comment is no statement');
    assert.equal(accepts([stated({ older: true })]), false);
    assert.equal(accepts([stated({ source: { kind: 'commit', commit: 'HEAD' } })]), false);
    assert.equal(accepts([stated({ source: { kind: 'file', path: 'docs/parse.md' } })]), false, 'a file says which part holds the words');
    assert.equal(accepts([stated({ quote: '  ' })]), false);
    assert.equal(accepts([entry({ addedInformation: { value: 'already-stated', basis: 'b' } })]), false);
    assert.equal(accepts([entry({ addedInformation: { value: 'not-stated', basis: 'b', quote: 'the words', source: { kind: 'pull-request' }, older: false } })]), false);
    assert.equal(accepts([stated({ quote: '\u{1f600}'.repeat(maxQuoteLength) })]), true, 'the longest quote the phase accepts fits, with 2 UTF-16 units for each of its characters');
  });

  it('has each finding in one of the 2 lists, once, and at least one finding', () => {
    const refused = (id: string): object => ({ id, reason: 'r' });
    assert.equal(accepts([entry()], [refused('SWEEP-1')]), true);
    assert.equal(accepts([], [refused('SWEEP-1')]), true, 'the engine refused each entry');
    assert.equal(accepts([], []), false);
    assert.equal(accepts([entry()], [refused('RIPPLE-1')]), false, 'a finding in both lists');
    assert.equal(accepts([entry(), entry()]), false);
    assert.equal(accepts([], [refused('SWEEP-1'), refused('SWEEP-1')]), false);
  });

  it('holds a person\'s value to a finding, a value, a note or null, and what code read or null', () => {
    const judged = { id: 'RIPPLE-1', value: 'high', note: null, read: 'low' };
    assert.equal(valueJudgedV1.safeParse(judged).success, true);
    assert.equal(valueJudgedV1.safeParse({ ...judged, value: 'low', note: 'n', read: null }).success, true);
    for (const change of [{ value: 'medium' }, { read: 'none' }, { note: '' }, { id: 'nobody' }]) assert.equal(valueJudgedV1.safeParse({ ...judged, ...change }).success, false, JSON.stringify(change));
    assert.equal(valuesFailedV1.safeParse({ reason: 'r' }).success, true);
    assert.equal(valuesFailedV1.safeParse({ reason: '' }).success, false);
  });

  it('records a citation in a text of the valuer from version 2 of related.cited alone', () => {
    const cited = (kind: string): object => ({ citations: [{ text: 't', repository: 'github.com/acme/client', commit: '1111111', path: 'src/a.ts', line: 1, place: { kind, id: workerId }, result: 'found' }] });
    for (const kind of citationPlaceKinds) {
      assert.equal(relatedCitedV1.safeParse(cited(kind)).success, kind !== 'valuer', kind);
      assert.equal(relatedCitedV2.safeParse(cited(kind)).success, true, kind);
    }
  });
});
