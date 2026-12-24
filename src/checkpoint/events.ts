import { comparePaths, documentPath } from '../related/paths.ts';
import { comparableIdentity, identityProblem, normalIdentity, ownerProblem } from '../related/identity.ts';
import { z } from 'zod';
import { artifactReferenceSchema } from '../evidence/store.ts';
import { defineRegistry } from './registry.ts';

/**
 * The review vocabulary as version 1 of the review events records it (R10
 * of the read-only review): the angles, phases, outcomes, blocker codes,
 * verdicts and severities, and the spelling of candidate ids, group ids and
 * unit keys.
 *
 * Written out here rather than taken from `review/vocabulary.ts`, as
 * `worker.launched@1` writes out its enums: the vocabulary may change, and
 * a version's shape must not change with it, or a newer engine would
 * refuse an older ledger (a tenth finder angle, say, would make every
 * `candidates.recorded@1` with nine leads fail to decode). A test holds
 * these equal to today's vocabulary, so a change there fails until the
 * events that carry the changed words get a new version.
 */
export const reviewVocabularyV1 = {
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
} as const;

const vocabulary = reviewVocabularyV1;
const angleSchema = z.enum(vocabulary.angles);
const finderAngleSchema = z.enum(vocabulary.finderAngles);
const phaseSchema = z.enum(vocabulary.phases);
const candidatePhaseSchema = z.enum(vocabulary.candidatePhases);
const deduplicationPhaseSchema = z.enum(vocabulary.deduplicationPhases);
const verificationPhaseSchema = z.enum(vocabulary.verificationPhases);
const phaseOutcomeSchema = z.enum(vocabulary.phaseOutcomes);
const recordedBlockerCodeSchema = z.enum(vocabulary.recordedBlockerCodes);
const verdictSchema = z.enum(vocabulary.verdicts);
const severitySchema = z.enum(vocabulary.severities);

/** The identifier spellings version 1 of the review events records, frozen for the same reason as the enums above. */
export const reviewIdentifiersV1 = {
  candidateId: z.string().regex(/^[A-Z]+-[1-9][0-9]*$/, 'a candidate id is an upper-case prefix, a dash and a number from 1'),
  groupId: z.string().regex(/^g[1-9][0-9]*$/, 'a group id is g and a number from 1'),
  unitKey: z.string().regex(/^[A-Za-z0-9-]{1,40}$/, 'a unit key is letters, digits and dashes'),
} as const;
const candidateIdSchema = reviewIdentifiersV1.candidateId;
const groupIdSchema = reviewIdentifiersV1.groupId;
const unitKeySchema = reviewIdentifiersV1.unitKey;

/**
 * The longest reason or detail version 1 of the review events records: a
 * failed attempt's reason, an angle not run, a group unverified and a
 * blocker's detail. Frozen here for the same reason as the vocabulary
 * above; the engine cuts the text it composes to `maxRecordedTextLength`,
 * which a test holds equal to it.
 */
export const recordedTextLengthV1 = 4000;
const recordedTextSchema = z.string().min(1).max(recordedTextLengthV1);

/** A run exists. Its first and only creation event; the run id is the ledger's, not the payload's. */
export const runCreatedV1 = z.strictObject({
  /** Absolute worktree the run was started from. Informational: the checkpoint is shared by every worktree. */
  worktree: z.string().min(1),
});

/** The run was closed by an operator and accepts no further events. */
export const runAbandonedV1 = z.strictObject({
  reason: z.string().min(1),
});

const commitId = z.string().regex(/^[0-9a-f]{40,64}$/);

/**
 * One state of one file. A blob is stored evidence; an oversized file is
 * recorded by hash and size only, and its key is `size`, not `bytes`, so it
 * is never mistaken for an artifact reference.
 */
export const frozenFileSchema = z.union([
  z.strictObject({ blob: artifactReferenceSchema }),
  z.strictObject({ oversized: z.strictObject({ sha256: z.string().regex(/^[a-f0-9]{64}$/), size: z.number().int().nonnegative() }) }),
]);
export type FrozenFile = z.infer<typeof frozenFileSchema>;

export const scopeFileSchema = z.strictObject({
  /** Repository-relative, forward slashes, as git reports it. */
  path: z.string().min(1),
  status: z.enum(['added', 'modified', 'deleted']),
  symlink: z.boolean(),
  /** The file at base, or null when it did not exist there. */
  before: frozenFileSchema.nullable(),
  /** The file in the worktree at capture, or null when it does not exist. */
  after: frozenFileSchema.nullable(),
});
export type ScopeFile = z.infer<typeof scopeFileSchema>;

export const scopeRequestSchema = z.strictObject({
  ref: z.string().min(1).optional(),
  range: z.strictObject({ from: z.string().min(1), to: z.string().min(1), mergeBase: z.boolean() }).optional(),
  paths: z.array(z.string().min(1)),
});
export type ScopeRequest = z.infer<typeof scopeRequestSchema>;

export const scopeModeSchema = z.enum(['last-commit', 'worktree', 'ref', 'range']);
export type ScopeMode = z.infer<typeof scopeModeSchema>;

/** The change a run reviews: how it was named, what it spans, and every file's frozen before and after. */
export const scopeCapturedV1 = z.strictObject({
  mode: scopeModeSchema,
  request: scopeRequestSchema,
  /** Commit or empty tree the change is measured from. */
  base: commitId,
  /** HEAD at capture; the after bytes are the worktree's at that moment. */
  head: commitId,
  files: z.array(scopeFileSchema).max(2000),
  /** The unified patch, base to worktree, plus one diff per untracked file. */
  patch: artifactReferenceSchema,
});

/**
 * How hard a worker's model thinks. Every level a runtime can take; an
 * adapter declares which of them it has. This is the runtime contract's
 * enum and may grow; `worker.launched@1` records its own frozen copy.
 */
export const effortSchema = z.enum(['low', 'medium', 'high', 'xhigh', 'max']);
export type Effort = z.infer<typeof effortSchema>;

/**
 * What a worker may do to the reviewed tree: read it, or also edit it. The
 * runtime contract's enum, like `effortSchema`; `worker.launched@1` records
 * its own frozen copy.
 */
export const accessSchema = z.enum(['read-only', 'edit']);
export type Access = z.infer<typeof accessSchema>;

/** One tool call the runtime refused: the tool, and its command or path when the runtime reports one. */
export const deniedToolSchema = z.strictObject({
  tool: z.string().min(1),
  detail: z.string().nullable(),
});
export type DeniedTool = z.infer<typeof deniedToolSchema>;

/**
 * A session id as the runtimes print them: a UUID for Claude Code and Codex.
 * Kept to a conservative alphabet rather than a UUID so a third runtime's ids
 * fit, and it never starts with a dash, so it cannot be read as an option.
 */
export const sessionIdSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/, 'must be a session id');

/**
 * A worker is about to be spawned (TD12). Written before the process exists,
 * so a worker that never answers is still on the ledger with the session its
 * transcript is under, whenever the runtime lets the engine choose it.
 *
 * The effort and access enums are written out here rather than taken from
 * `effortSchema` and `accessSchema`: those belong to the runtime contract and
 * may change, and this version's shape must not change with them. A contract
 * value this version cannot hold fails to typecheck where the launcher builds
 * the launch, which is the signal to add `worker.launched@2`.
 */
export const workerLaunchedV1 = z.strictObject({
  workerId: z.uuid(),
  /** Free text from the caller; the role element gives it meaning. */
  label: z.string().min(1).nullable(),
  runtime: z.string().min(1),
  executable: z.string().min(1),
  executableArgs: z.array(z.string()),
  /** The version the preflight observed at this launch. */
  version: z.string().min(1),
  model: z.string().min(1),
  effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max']),
  access: z.enum(['read-only', 'edit']),
  shell: z.boolean(),
  /** The session the worker runs under when known before launch: pinned, or the one it continues. */
  sessionId: sessionIdSchema.nullable(),
  /** The session this worker continues, or null for a fresh worker (R9). When set, `sessionId` is the same session. */
  resumes: sessionIdSchema.nullable(),
  /** The directory the worker may write temporary files to, or null when the runtime cannot allow it. */
  scratch: z.string().min(1).nullable(),
  budgetUsd: z.number().positive().nullable(),
  timeoutMs: z.number().int().positive(),
  /** The bytes sent on stdin, including the scratch note. */
  prompt: artifactReferenceSchema,
  /** The compiled draft-07 output schema, exactly as the runtime received it. */
  schema: artifactReferenceSchema,
}).refine((launch) => launch.resumes === null || launch.sessionId === launch.resumes, {
  message: 'a continuation runs under the session it resumes, so sessionId must equal resumes',
  path: ['sessionId'],
});
export type WorkerLaunch = z.infer<typeof workerLaunchedV1>;

export const workerOutcomeSchema = z.enum(['completed', 'budget', 'timeout', 'failed']);
export type WorkerOutcome = z.infer<typeof workerOutcomeSchema>;

/**
 * A launched worker is over, whatever became of it (TD5). The process, the
 * runtime's own report, the refused tool calls and the validated answer
 * are separate fields, and every byte exchanged is evidence (R6).
 */
export const workerFinishedV1 = z.strictObject({
  workerId: z.uuid(),
  outcome: workerOutcomeSchema,
  exitCode: z.number().int().nullable(),
  signal: z.string().min(1).nullable(),
  /** `exited` on its own, `killed` by the launcher at the timeout, or `not-started` when the spawn failed. */
  termination: z.enum(['exited', 'killed', 'not-started']),
  /** Wall-clock start and end of the process, so a suspended machine's gap is visible later. */
  startedAt: z.iso.datetime(),
  endedAt: z.iso.datetime(),
  sessionIds: z.array(sessionIdSchema),
  /**
   * Usage as the runtime reported it, as JSON text. Text rather than a JSON
   * value, so nothing the runtime prints can be mistaken for an artifact
   * reference and verified as one.
   */
  usage: z.string().nullable(),
  /** Refused tool calls, or null when the runtime gives no evidence either way. */
  denials: z.array(deniedToolSchema).nullable(),
  error: z.string().min(1).nullable(),
  stdout: artifactReferenceSchema,
  stderr: artifactReferenceSchema,
  /** The runtime's separate final answer file, for a runtime that writes one and did. */
  finalMessage: artifactReferenceSchema.nullable(),
  /** The validated answer as JSON, present exactly when the outcome is `completed`. */
  output: artifactReferenceSchema.nullable(),
}).refine((finish) => (finish.outcome === 'completed') === (finish.output !== null), {
  message: 'output is present exactly when the outcome is completed',
  path: ['output'],
});
export type WorkerFinish = z.infer<typeof workerFinishedV1>;

/**
 * A worker that was running when the engine that launched it stopped
 * (TD5 of the read-only review). The resuming engine cannot know what its
 * process did, so nothing is finished; the worker is lost, and its unit
 * counts one more failed attempt. The unit is read from the launch label
 * the review controller writes; a worker whose label names no unit is lost
 * without one.
 */
export const workerLostV1 = z.strictObject({
  workerId: z.uuid(),
  phase: phaseSchema.nullable(),
  key: unitKeySchema.nullable(),
  reason: z.string().min(1).max(1000),
}).refine((lost) => (lost.phase === null) === (lost.key === null), {
  message: 'a lost worker names both its phase and its unit key, or neither',
  path: ['key'],
});

/** One role as the run pinned it: the model and effort it runs with, its per-worker budget (null on a runtime without a budget cap) and timeout. */
export const pinnedRoleSchema = z.strictObject({
  role: z.string().regex(/^[A-Za-z][A-Za-z0-9]*(-[A-Za-z0-9]+)*$/),
  model: z.string().min(1),
  effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max']),
  budgetUsd: z.number().positive().nullable(),
  timeoutMs: z.number().int().positive(),
});
export type PinnedRole = z.infer<typeof pinnedRoleSchema>;

/**
 * The policy as resolved for the run (R3), written once before the first
 * worker. A resumed run reads it from here and ignores the policy file and
 * the model flags; only the concurrency and the run budget are per
 * invocation, and the values here are the ones in force at the start.
 * `limits.changed` records every later change to them.
 */
export const reviewConfiguredV1 = z.strictObject({
  runtime: z.string().min(1),
  executable: z.string().min(1),
  executableArgs: z.array(z.string()),
  /** The runtime version the preflight observed before the run was created. */
  version: z.string().min(1),
  models: z.strictObject({ strong: z.string().min(1), fast: z.string().min(1) }),
  roles: z.array(pinnedRoleSchema).min(1),
  /** SHA-256 over the sorted `roleKey:sha256` lines of the assembled roles, so the run says which prompts it ran. */
  rolesDigest: z.string().regex(/^[a-f0-9]{64}$/),
  concurrency: z.number().int().min(1).max(16),
  /** The run budget in US dollars, or null when there is none or the runtime reports no cost. */
  runBudgetUsd: z.number().positive().nullable(),
});
export type ReviewConfigurationV1 = z.infer<typeof reviewConfiguredV1>;

/**
 * The concurrency and the run budget in force from here on (R6), written
 * when an invocation of a resumed run puts different ones in force than
 * the run had: its `--concurrency` or `--budget-usd`, or, without them, the
 * pinned values again. Both are recorded whole, so the fold replaces the
 * limits in force and the planner, `status` and the report read them from
 * one place. The run budget is null when there is none.
 */
export const limitsChangedV1 = z.strictObject({
  concurrency: z.number().int().min(1).max(16),
  runBudgetUsd: z.number().positive().nullable(),
});
export type ReviewLimits = z.infer<typeof limitsChangedV1>;

/** A phase begins, or a resumed engine re-enters a phase that was running or blocked; the attempt counts both. */
export const phaseStartedV1 = z.strictObject({
  phase: phaseSchema,
  attempt: z.number().int().min(1),
});

/** Why a run is blocked and what the operator does about it (R5), as version 1 of `phase.finished` records it. */
export const blockerSchema = z.strictObject({
  code: recordedBlockerCodeSchema,
  detail: recordedTextSchema,
  action: z.string().min(1).max(1000),
});

/** A phase ends: every unit answered, some unit degraded by its role's rule, or the run blocked, with the blocker. */
export const phaseFinishedV1 = z.strictObject({
  phase: phaseSchema,
  attempt: z.number().int().min(1),
  outcome: phaseOutcomeSchema,
  blocker: blockerSchema.nullable(),
}).refine((finish) => (finish.outcome === 'blocked') === (finish.blocker !== null), {
  message: 'a blocker is present exactly when the outcome is blocked',
  path: ['blocker'],
});

/** The worktree was compared with the captured scope before a phase's work (R7); only the files that differ are listed. */
export const worktreeCheckedV1 = z.strictObject({
  phase: phaseSchema,
  attempt: z.number().int().min(1),
  drifted: z.boolean(),
  files: z.array(z.strictObject({ path: z.string().min(1), outcome: z.enum(['modified', 'deleted', 'restored']) })).max(2000),
}).refine((check) => check.drifted === (check.files.length > 0), {
  message: 'drifted exactly when some file differs',
  path: ['drifted'],
});
export type WorktreeCheckV1 = z.infer<typeof worktreeCheckedV1>;

/**
 * One candidate as the engine recorded it (R8): its engine-assigned id, the
 * angle it belongs to, the canonical repository path and checked line when
 * the finder's location names a file of the repository with such a line,
 * whether that file is a changed path of the scope, and always the finder's
 * own file and line.
 */
export const recordedCandidateSchema = z.strictObject({
  id: candidateIdSchema,
  angle: angleSchema,
  /**
   * The canonical repository path the candidate was matched to: a changed
   * path of the scope, or the worktree's own spelling of an unchanged file;
   * null when unlocated.
   */
  file: z.string().min(1).nullable(),
  /** The line, within a changed file's after state or an unchanged file's worktree bytes, or null when unlocated. */
  line: z.number().int().min(1).nullable(),
  located: z.boolean(),
  /** Whether `file` is a changed path of the scope; false for a candidate on an unchanged file, and for an unlocated one. */
  inScope: z.boolean(),
  rawFile: z.string().min(1).max(1000),
  rawLine: z.number().int().min(1),
  summary: z.string().min(1).max(400),
  /** The fourth field of the finder output contract: a `failure_scenario` or a `value_statement`, as the angle decides. */
  detail: z.string().min(1).max(2000),
}).superRefine((candidate, context) => {
  if (candidate.located !== (candidate.file !== null && candidate.line !== null)) {
    context.addIssue({ code: 'custom', message: 'a located candidate has a file and a line; an unlocated one has neither', path: ['located'] });
  }
  if (candidate.inScope && !candidate.located) context.addIssue({ code: 'custom', message: 'a candidate in the change is located', path: ['inScope'] });
});
export type RecordedCandidate = z.infer<typeof recordedCandidateSchema>;

/** One lead the triage returned for a finder angle: a file, symbol or mechanism to inspect first, or null when the diff supports none. */
export const leadSchema = z.strictObject({
  angle: finderAngleSchema,
  lead: z.string().min(1).max(1000).nullable(),
});
export type Lead = z.infer<typeof leadSchema>;

/**
 * A triage, finder or sweep worker's answer, with ids assigned. The unit
 * key is `SCAN` for the triage, the angle for a finder and `sweep` for the
 * sweep; the triage alone carries one lead per finder angle.
 */
const candidatesRecordedFields = {
  phase: candidatePhaseSchema,
  key: unitKeySchema,
  workerId: z.uuid(),
  candidates: z.array(recordedCandidateSchema).max(12),
  leads: z.array(leadSchema).length(vocabulary.finderAngles.length).nullable(),
};

/** The rules of version 1 that every later version keeps: the triage alone has leads, one per finder angle, and ids are unique. */
function checkCandidatesRecorded(recorded: z.infer<z.ZodObject<typeof candidatesRecordedFields>>, context: z.RefinementCtx): void {
  if ((recorded.phase === 'triage') !== (recorded.leads !== null)) context.addIssue({ code: 'custom', message: 'the triage alone returns leads', path: ['leads'] });
  if (recorded.leads !== null && new Set(recorded.leads.map((lead) => lead.angle)).size !== vocabulary.finderAngles.length) {
    context.addIssue({ code: 'custom', message: 'one lead per finder angle', path: ['leads'] });
  }
  if (new Set(recorded.candidates.map((candidate) => candidate.id)).size !== recorded.candidates.length) context.addIssue({ code: 'custom', message: 'candidate ids are unique', path: ['candidates'] });
}

/** The rules of every version that records the triage's account of the change: version 1's, and that the triage alone gives the account. */
function checkCandidatesWithChange(recorded: z.infer<z.ZodObject<typeof candidatesRecordedFields>> & { change: unknown }, context: z.RefinementCtx): void {
  checkCandidatesRecorded(recorded, context);
  if (recorded.phase !== 'triage' && recorded.change !== null) context.addIssue({ code: 'custom', message: 'the triage alone gives an account of the change', path: ['change'] });
}

export const candidatesRecordedV1 = z.strictObject(candidatesRecordedFields).superRefine(checkCandidatesRecorded);
export type CandidatesRecordedV1 = z.infer<typeof candidatesRecordedV1>;

/**
 * The longest text of the triage's account of the change that the ledger
 * records: the wide limit the triage's output schema holds each text to
 * (R3 of the brief of a run). The task asks for less, and the brief cuts
 * what it shows; the evidence shows the whole text.
 */
export const changeTextLengthV1 = 2000;
const changeTextSchema = z.string().min(1).max(changeTextLengthV1);
/** A commit or a repository path the account rests on, as the triage named it. */
const changeSourceSchema = z.string().min(1).max(1000);
/** The most sources of the account's `why` that the ledger records. */
export const changeWhyFromCountV1 = 20;
/** The most sources the account rests on that the ledger records. */
export const changeRestsOnCountV1 = 30;
/** The most files of a condition that the ledger records. */
export const changeConditionFilesCountV1 = 30;

/**
 * One condition of principle 8 that the triage judges (R4 of the brief of
 * a run): whether it holds, and when it does, one sentence that says what
 * and the files that show it. A condition that does not hold has neither,
 * which `normalizeTriageChange` makes so before the record.
 */
export const changeConditionSchema = z.strictObject({
  holds: z.boolean(),
  what: changeTextSchema.nullable(),
  files: z.array(changeSourceSchema).max(changeConditionFilesCountV1),
}).refine((condition) => condition.holds || (condition.what === null && condition.files.length === 0), {
  message: 'a condition that does not hold has no sentence and no files',
  path: ['holds'],
});
export type ChangeCondition = z.infer<typeof changeConditionSchema>;

/**
 * The triage's account of the change (R3, R4 of the brief of a run): a
 * title, what the change does, why in the change's own words with where
 * those words are, what the account rests on, and the two conditions of
 * principle 8 that only a judgment of the code finds. `why` is null when
 * the change states no reason, and then has no sources. No verifier
 * examines the account; the brief marks it so.
 */
export const changeReadingSchema = z.strictObject({
  title: changeTextSchema,
  what: changeTextSchema,
  why: changeTextSchema.nullable(),
  whyFrom: z.array(changeSourceSchema).max(changeWhyFromCountV1),
  restsOn: z.array(changeSourceSchema).max(changeRestsOnCountV1),
  publicInterface: changeConditionSchema,
  wideEffect: changeConditionSchema,
}).refine((reading) => reading.why !== null || reading.whyFrom.length === 0, {
  message: 'a reason the change does not state has no sources',
  path: ['whyFrom'],
});
export type ChangeReading = z.infer<typeof changeReadingSchema>;

/**
 * `candidates.recorded` with the triage's account of the change (R3, TD1
 * of the brief of a run): the account, or null when the triage gave none,
 * on the triage's record, and null on a finder's and the sweep's, which
 * give none.
 */
export const candidatesRecordedV2 = z.strictObject({
  ...candidatesRecordedFields,
  change: changeReadingSchema.nullable(),
}).superRefine(checkCandidatesWithChange);
export type CandidatesRecordedV2 = z.infer<typeof candidatesRecordedV2>;

/**
 * The triage's account of the change in a run that assesses the risk of
 * its change (R7, TD5 of the risk of a change): version 2's without the
 * two conditions, which the assessor judges.
 */
export const changeReadingSchemaV2 = z.strictObject({
  title: changeTextSchema,
  what: changeTextSchema,
  why: changeTextSchema.nullable(),
  whyFrom: z.array(changeSourceSchema).max(changeWhyFromCountV1),
  restsOn: z.array(changeSourceSchema).max(changeRestsOnCountV1),
}).refine((reading) => reading.why !== null || reading.whyFrom.length === 0, {
  message: 'a reason the change does not state has no sources',
  path: ['whyFrom'],
});
export type ChangeReadingV2 = z.infer<typeof changeReadingSchemaV2>;

/**
 * `candidates.recorded` in a run that assesses the risk of its change
 * (TD5 of the risk of a change): version 2 with a `change` that holds no
 * condition. The fold holds it to such a run, and version 2 to every
 * other, so one run holds one version of the kind.
 */
export const candidatesRecordedV3 = z.strictObject({
  ...candidatesRecordedFields,
  change: changeReadingSchemaV2.nullable(),
}).superRefine(checkCandidatesWithChange);
export type CandidatesRecorded = z.infer<typeof candidatesRecordedV3>;

/** A unit's worker did not contribute: it failed, timed out, hit its budget, or answered something the structural checks refused (R5). */
export const attemptFailedV1 = z.strictObject({
  phase: phaseSchema,
  key: unitKeySchema,
  workerId: z.uuid(),
  reason: recordedTextSchema,
});

/** A finder angle failed twice and is not run in this review; the report says so and the sweep is told (R5). */
export const angleFailedV1 = z.strictObject({
  angle: finderAngleSchema,
  reason: recordedTextSchema,
});
export type AngleFailed = z.infer<typeof angleFailedV1>;

/** The deduplication worker's groups, by candidate id: the members of each describe one defect, and `keep` is the one that stays on the working list. */
export const deduplicationRecordedV1 = z.strictObject({
  phase: deduplicationPhaseSchema,
  workerId: z.uuid(),
  groups: z.array(z.strictObject({
    members: z.array(candidateIdSchema).min(2),
    keep: candidateIdSchema,
    reason: z.string().min(1).max(1000),
  }).refine((group) => group.members.includes(group.keep), { message: 'the kept candidate is a member', path: ['keep'] })),
});
export type DeduplicationRecorded = z.infer<typeof deduplicationRecordedV1>;

/** The groups a verification phase verifies, planned once so a later engine resumes the plan this run made (TD7). */
export const verificationPlannedV1 = z.strictObject({
  phase: verificationPhaseSchema,
  groups: z.array(z.strictObject({ id: groupIdSchema, candidateIds: z.array(candidateIdSchema).min(1) })),
});
export type VerificationPlanned = z.infer<typeof verificationPlannedV1>;

/** One verifier's verdicts, one per candidate of its group, each with the evidence line. */
export const verdictsRecordedV1 = z.strictObject({
  phase: verificationPhaseSchema,
  groupId: groupIdSchema,
  workerId: z.uuid(),
  verdicts: z.array(z.strictObject({ id: candidateIdSchema, verdict: verdictSchema, evidence: z.string().min(1).max(1000) })).min(1),
});
export type VerdictsRecorded = z.infer<typeof verdictsRecordedV1>;

/** A group's verifier failed twice; its candidates carry `PLAUSIBLE` with the `unverified` mark (R5). */
export const groupUnverifiedV1 = z.strictObject({
  phase: verificationPhaseSchema,
  groupId: groupIdSchema,
  reason: recordedTextSchema,
});
export type GroupUnverified = z.infer<typeof groupUnverifiedV1>;

/** One finding after merge and rank: the primary candidate, the candidates merged into it, and the severity the worker judged. */
export const rankedFindingSchema = z.strictObject({
  id: candidateIdSchema,
  members: z.array(candidateIdSchema),
  severity: severitySchema,
  summary: z.string().min(1).max(400),
  reason: z.string().min(1).max(2000),
});
export type RankedFinding = z.infer<typeof rankedFindingSchema>;

/** The merge and rank worker's findings, in the engine's order (TD9). */
export const rankingRecordedV1 = z.strictObject({
  workerId: z.uuid(),
  findings: z.array(rankedFindingSchema).min(1),
});
export type RankingRecorded = z.infer<typeof rankingRecordedV1>;

/**
 * What one phase, or the whole run, spent: the workers finished; the wall
 * seconds they ran, the length of the union of their process intervals, so
 * concurrent workers count once; and each usage figure summed over the
 * workers that reported it, or null when none did.
 */
export const spendSchema = z.strictObject({
  workers: z.number().int().nonnegative(),
  seconds: z.number().nonnegative(),
  costUsd: z.number().nonnegative().nullable(),
  /**
   * How many workers spent money `costUsd` leaves out: finished without
   * reporting a cost (timed out, or failed after its process started but
   * before the runtime printed its usage) or lost. A worker whose process
   * never started spent nothing and is not counted. Null on a runtime that
   * reports no cost in USD at all.
   */
  costUnreported: z.number().int().nonnegative().nullable(),
  inputTokens: z.number().int().nonnegative().nullable(),
  cachedInputTokens: z.number().int().nonnegative().nullable(),
  outputTokens: z.number().int().nonnegative().nullable(),
});
export type Spend = z.infer<typeof spendSchema>;

/** The report is written (R9): the Markdown in the evidence store, and the statistics its Statistics section prints. */
export const reportWrittenV1 = z.strictObject({
  report: artifactReferenceSchema,
  statistics: z.strictObject({
    phases: z.array(spendSchema.extend({ phase: phaseSchema })),
    total: spendSchema,
    /** Whether the run budget applied: false on a runtime that reports no cost. */
    budgetApplied: z.boolean(),
  }),
});
export type ReportWrittenV1 = z.infer<typeof reportWrittenV1>;

/**
 * The vocabulary version 2 of the review events records, and version 1 of
 * the fix pass's events (R1, R5, R9 of the fix pass): the fourteen phases,
 * with the five of the fix pass before the report, and the words the fix
 * pass's events carry. Frozen here for the reason `reviewVocabularyV1`
 * is: a test holds it equal to today's vocabulary, so a later change to
 * these words needs new versions of the events that carry them.
 */
export const reviewVocabularyV2 = {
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
} as const;

/** The identifier spellings the fix pass's events record, frozen for the same reason. */
export const reviewIdentifiersV2 = {
  clusterId: z.string().regex(/^c[1-9][0-9]*$/, 'a cluster id is c and a number from 1'),
  batchKey: z.string().regex(/^c[1-9][0-9]*-[1-9][0-9]*$/, 'a batch key is a cluster id, a dash and a number from 1'),
  repairKey: z.literal('repair'),
} as const;

const vocabularyV2 = reviewVocabularyV2;
const phaseSchemaV2 = z.enum(vocabularyV2.phases);
const checkPhaseSchemaV2 = z.enum(vocabularyV2.checkPhases);
const editingPhaseSchemaV2 = z.enum(vocabularyV2.editingPhases);
const checkKindSchemaV2 = z.enum(vocabularyV2.checkKinds);
const clusterIdSchemaV2 = reviewIdentifiersV2.clusterId;
const batchKeySchemaV2 = reviewIdentifiersV2.batchKey;

/** The blocker of version 2 of `phase.finished`: the recorded codes, which the wider phase list did not change. */
const blockerSchemaV2 = z.strictObject({
  code: z.enum(vocabularyV2.recordedBlockerCodes),
  detail: recordedTextSchema,
  action: z.string().min(1).max(1000),
});

/**
 * `review.configured` with the fix pass: whether the run fixes, and the
 * per-check timeout and fixer batch size it pinned, each present exactly
 * when it fixes (R1, R12, R18 of the fix pass).
 */
export const reviewConfiguredV2 = z.strictObject({
  ...reviewConfiguredV1.shape,
  fix: z.boolean(),
  checks: z.strictObject({ timeoutMs: z.number().int().positive() }).nullable(),
  fixes: z.strictObject({ batchSize: z.number().int().min(1).max(20) }).nullable(),
}).refine((configuration) => configuration.fix === (configuration.checks !== null), {
  message: 'the checks are pinned exactly when the run fixes',
  path: ['checks'],
}).refine((configuration) => configuration.fix === (configuration.fixes !== null), {
  message: 'the batch size is pinned exactly when the run fixes',
  path: ['fixes'],
});
export type ReviewConfigurationV2 = z.infer<typeof reviewConfiguredV2>;

/** `phase.started` over the fourteen phases. */
export const phaseStartedV2 = z.strictObject({
  phase: phaseSchemaV2,
  attempt: z.number().int().min(1),
});

/** `phase.finished` over the fourteen phases. */
export const phaseFinishedV2 = z.strictObject({
  phase: phaseSchemaV2,
  attempt: z.number().int().min(1),
  outcome: z.enum(vocabularyV2.phaseOutcomes),
  blocker: blockerSchemaV2.nullable(),
}).refine((finish) => (finish.outcome === 'blocked') === (finish.blocker !== null), {
  message: 'a blocker is present exactly when the outcome is blocked',
  path: ['blocker'],
});

/** The most strays one `worktree.checked` event lists; a check records the first of them in path order. */
export const maxStraysPerCheck = 2000;

/**
 * The worktree compared with what the run expects (R7 of the fix pass):
 * when in the attempt, each expected file that differs with the state the
 * run expected there (null where it expected nothing), `HEAD` when it
 * moved from the scope's head, and the untracked files the run does not
 * expect, listed and never counted as drift.
 */
export const worktreeCheckedV2 = z.strictObject({
  phase: phaseSchemaV2,
  attempt: z.number().int().min(1),
  /** At the attempt's start, before an answer is recorded, or once an editing phase's last unit settled. */
  moment: z.enum(['start', 'answer', 'end']),
  drifted: z.boolean(),
  head: z.strictObject({ expected: commitId, actual: commitId }).nullable(),
  files: z.array(z.strictObject({ path: z.string().min(1), outcome: z.enum(['modified', 'deleted', 'restored']), expected: frozenFileSchema.nullable() })).max(2000),
  strays: z.array(z.string().min(1)).max(maxStraysPerCheck),
}).refine((check) => check.drifted === (check.files.length > 0 || check.head !== null), {
  message: 'drifted exactly when some file differs or HEAD moved',
  path: ['drifted'],
});
export type WorktreeCheckV2 = z.infer<typeof worktreeCheckedV2>;

/** `attempt.failed` over the fourteen phases. */
export const attemptFailedV2 = z.strictObject({
  phase: phaseSchemaV2,
  key: unitKeySchema,
  workerId: z.uuid(),
  reason: recordedTextSchema,
});

/** `worker.lost` over the fourteen phases. */
export const workerLostV2 = z.strictObject({
  workerId: z.uuid(),
  phase: phaseSchemaV2.nullable(),
  key: unitKeySchema.nullable(),
  reason: z.string().min(1).max(1000),
}).refine((lost) => (lost.phase === null) === (lost.key === null), {
  message: 'a lost worker names both its phase and its unit key, or neither',
  path: ['key'],
});

/** `report.written` over the fourteen phases, with the patch series: one patch per revision in ledger order, empty for a run that changed nothing (R13 of the fix pass). */
export const reportWrittenV2 = z.strictObject({
  report: artifactReferenceSchema,
  statistics: z.strictObject({
    phases: z.array(spendSchema.extend({ phase: phaseSchemaV2 })),
    total: spendSchema,
    budgetApplied: z.boolean(),
  }),
  patches: z.array(artifactReferenceSchema).max(2000),
});
export type ReportWrittenV2 = z.infer<typeof reportWrittenV2>;

/**
 * The routes of every ranked finding, the clusters of the fixer-routed
 * ones, and the batches each cluster's findings are fixed in, one fixer
 * unit per batch, planned once at the fixes phase's first attempt (R2,
 * R3, R18 of the fix pass).
 */
export const fixesPlannedV1 = z.strictObject({
  routes: z.array(z.strictObject({ id: candidateIdSchema, route: z.enum(['fixer', 'held']) })),
  clusters: z.array(z.strictObject({
    id: clusterIdSchemaV2,
    findingIds: z.array(candidateIdSchema).min(1),
    files: z.array(z.string().min(1)),
  })),
  /** In launch order: by the rank of each batch's first finding. */
  batches: z.array(z.strictObject({
    key: batchKeySchemaV2,
    cluster: clusterIdSchemaV2,
    findingIds: z.array(candidateIdSchema).min(1),
  })),
});
export type FixesPlanned = z.infer<typeof fixesPlannedV1>;

/**
 * The second round of the fixes phase (R21 of the fix pass), planned once
 * when every unit of the first round has settled, also when it is empty:
 * the findings a fixer reported blocked only on files other first-round
 * clusters owned, each with those files, clustered over their cluster's
 * files and the files they needed, numbered on from the first round's
 * clusters, and batched as the first round is.
 */
export const fixesReplannedV1 = z.strictObject({
  blocked: z.array(z.strictObject({ id: candidateIdSchema, requiredFiles: z.array(z.string().min(1)).min(1) })),
  clusters: z.array(z.strictObject({
    id: clusterIdSchemaV2,
    findingIds: z.array(candidateIdSchema).min(1),
    files: z.array(z.string().min(1)),
  })),
  batches: z.array(z.strictObject({
    key: batchKeySchemaV2,
    cluster: clusterIdSchemaV2,
    findingIds: z.array(candidateIdSchema).min(1),
  })),
});
export type FixesReplanned = z.infer<typeof fixesReplannedV1>;

/** One kind's check as the run pinned it: its command, or null with the reason none runs. */
export const plannedCheckSchema = z.strictObject({
  kind: checkKindSchemaV2,
  command: z.string().min(1).nullable(),
  origin: z.enum(vocabularyV2.checkOrigins),
  reason: z.string().min(1).max(1000).nullable(),
}).refine((check) => (check.command === null) === (check.reason !== null), {
  message: 'a reason is given exactly when the kind has no command',
  path: ['reason'],
});

/** The checks the run pinned, one per kind in the order they run, with the package manager a script runs through (R8 of the fix pass). */
export const checksPlannedV1 = z.strictObject({
  checks: z.array(plannedCheckSchema).length(vocabularyV2.checkKinds.length),
  manager: z.string().min(1).nullable(),
}).refine((planned) => planned.checks.every((check, index) => check.kind === vocabularyV2.checkKinds[index]), {
  message: 'one check per kind, in the order the kinds run',
  path: ['checks'],
});
export type ChecksPlannedV1 = z.infer<typeof checksPlannedV1>;

/**
 * One check as it ran, or as it was skipped because `build` did not pass
 * (R9, R10 of the fix pass). A skipped check never had a process: it
 * records no termination, exit or output, and its reason as `error`.
 */
export const checkRanV1 = z.strictObject({
  phase: checkPhaseSchemaV2,
  attempt: z.number().int().min(1),
  kind: checkKindSchemaV2,
  command: z.string().min(1),
  outcome: z.enum(vocabularyV2.checkOutcomes),
  exitCode: z.number().int().nullable(),
  signal: z.string().min(1).nullable(),
  termination: z.enum(['exited', 'killed', 'not-started']).nullable(),
  startedAt: z.iso.datetime(),
  endedAt: z.iso.datetime(),
  stdout: artifactReferenceSchema.nullable(),
  stderr: artifactReferenceSchema.nullable(),
  error: z.string().min(1).max(recordedTextLengthV1).nullable(),
}).superRefine(refineCheckRan);
export type CheckRanV1 = z.infer<typeof checkRanV1>;

/** Hold a check's run to its outcome, as every version of `check.ran` does: a skipped check alone has no process, and each outcome has its termination. */
function refineCheckRan(check: Pick<CheckRanV1, 'termination' | 'stdout' | 'stderr' | 'error' | 'exitCode'> & { readonly outcome: string }, context: z.RefinementCtx): void {
  const skipped = check.outcome === 'skipped';
  if (skipped !== (check.termination === null) || skipped !== (check.stdout === null) || skipped !== (check.stderr === null)) {
    context.addIssue({ code: 'custom', message: 'a skipped check alone has no termination and no output', path: ['outcome'] });
  }
  if (skipped && check.error === null) context.addIssue({ code: 'custom', message: 'a skipped check records why', path: ['error'] });
  if (check.outcome === 'passed' && (check.termination !== 'exited' || check.exitCode !== 0)) context.addIssue({ code: 'custom', message: 'a passed check exited with code 0', path: ['outcome'] });
  if (check.outcome === 'timeout' && check.termination !== 'killed') context.addIssue({ code: 'custom', message: 'a check that timed out was killed', path: ['outcome'] });
  if (check.outcome === 'not-started' && check.termination !== 'not-started') context.addIssue({ code: 'custom', message: 'a check that did not start has the termination to say so', path: ['outcome'] });
  if (check.outcome === 'cut' && check.termination !== 'exited') context.addIssue({ code: 'custom', message: 'a cut check exited, ended by a kill from outside the engine', path: ['outcome'] });
}

const commitMessageSchema = z.strictObject({ subject: z.string().min(1).max(200), body: z.string().max(4000) });

/** One finding (or, for the repair, one failing check) as a fixer answered it, its paths resolved to the worktree's spelling. */
export const fixedFindingSchema = z.strictObject({
  /** The finding's candidate id, or the check kind a repair answered. */
  id: z.string().min(1).max(40),
  status: z.enum(vocabularyV2.fixStatuses),
  file: z.string().min(1).max(1000),
  line: z.number().int().min(1).nullable(),
  note: z.string().min(1).max(400),
  message: commitMessageSchema.nullable(),
  files: z.array(z.string().min(1)).max(200),
  corrections: z.array(z.strictObject({ file: z.string().min(1), anchor: z.string().min(1), claim: z.string().min(1), fact: z.string().min(1), evidence: z.string().min(1) })).max(20),
  validation: z.array(z.strictObject({ method: z.enum(vocabularyV2.validationMethods), source: z.string().min(1), evidence: z.string().min(1) })).max(20),
  requiredFiles: z.array(z.string().min(1)).max(50),
});
export type FixedFinding = z.infer<typeof fixedFindingSchema>;

/** A fixer's or the repair worker's answer, as the engine recorded it, with the files another cluster owns that it reported (R5, PD4 of the fix pass). */
export const fixRecordedV1 = z.strictObject({
  phase: editingPhaseSchemaV2,
  key: unitKeySchema,
  workerId: z.uuid(),
  findings: z.array(fixedFindingSchema),
  drift: z.array(z.strictObject({ file: z.string().min(1), what: z.string().min(1) })).max(50),
  tests: z.array(z.strictObject({ file: z.string().min(1), covers: z.string().min(1) })).max(50),
  suite: z.strictObject({ result: z.enum(vocabularyV2.suiteResults), command: z.string(), failures: z.string() }),
  violations: z.array(z.string().min(1)),
}).refine((recorded) => new Set(recorded.findings.map((finding) => finding.id)).size === recorded.findings.length, {
  message: 'each finding is answered once',
  path: ['findings'],
});

/**
 * One path a revision changed: what it held before (null when nothing
 * was there) and whether that was a symlink, and what it became (null
 * when deleted) and whether that is one. For a path the run expected
 * nothing of before, the state before is what the scope's head commit
 * held there, so a revision of a file outside the change is a
 * modification of it, not a creation.
 */
export const revisedFileSchema = z.strictObject({
  path: z.string().min(1),
  status: z.enum(['created', 'modified', 'deleted']),
  before: frozenFileSchema.nullable(),
  beforeSymlink: z.boolean(),
  symlink: z.boolean(),
  after: frozenFileSchema.nullable(),
}).superRefine((file, context) => {
  if ((file.status === 'created') !== (file.before === null)) context.addIssue({ code: 'custom', message: 'a created file alone has no state before', path: ['before'] });
  if ((file.status === 'deleted') !== (file.after === null)) context.addIssue({ code: 'custom', message: 'a deleted file alone has no after state', path: ['after'] });
});

/**
 * One revision of the tree (R6, R20, TD1, TD6 of the fix pass): the bytes
 * one finding's fix, one check's writes, or an unfinished attempt's edits
 * left in the paths it changed, with the message a commit of it carries
 * (for an attempt's finding, unless a later answer of the unit gives one).
 */
export const treeRevisedV1 = z.strictObject({
  phase: phaseSchemaV2,
  source: z.discriminatedUnion('kind', [
    /** A recorded answer's edits, for the findings `change` names. */
    z.strictObject({ kind: z.literal('fix'), key: unitKeySchema, workerId: z.uuid() }),
    /** A check's writes to files the run expected. */
    z.strictObject({ kind: z.literal('check'), check: checkKindSchemaV2 }),
    /**
     * What an attempt of an editing unit that ended without an answer left
     * (R20 of the fix pass): one revision per finding it snapshotted, naming
     * that finding, and one naming none for what it left after its last
     * snapshot, all recorded with its failure.
     */
    z.strictObject({ kind: z.literal('attempt'), key: unitKeySchema, workerId: z.uuid() }),
  ]),
  change: z.strictObject({ findings: z.array(z.string().min(1)), message: commitMessageSchema }),
  files: z.array(revisedFileSchema).min(1).max(2000),
}).superRefine(refineRevision);

/** Hold a revision to its source, as every version of `tree.revised` does: no path twice, and the findings each kind of source may name. */
function refineRevision(revision: Pick<z.infer<typeof treeRevisedV1>, 'files' | 'change' | 'source'>, context: z.RefinementCtx): void {
  if (new Set(revision.files.map((file) => file.path)).size !== revision.files.length) context.addIssue({ code: 'custom', message: 'each path is revised once', path: ['files'] });
  const named = revision.change.findings.length;
  const allowed = revision.source.kind === 'fix' ? named > 0 : revision.source.kind === 'check' ? named === 0 : named <= 1;
  if (!allowed) context.addIssue({ code: 'custom', message: 'a fix revision names a finding or more, a check\'s none, and an attempt\'s one or none', path: ['change'] });
}

/**
 * A unit of an editing phase is settled without an answer: it failed
 * twice, or the run budget was reached before it could be launched again
 * (R12, R19 of the fix pass). Its findings are not attempted, and the
 * phase degraded.
 */
export const unitUnattemptedV1 = z.strictObject({
  phase: editingPhaseSchemaV2,
  key: unitKeySchema,
  cause: z.enum(['failures', 'budget']),
  reason: recordedTextSchema,
});

/** The commits `deep-review commit` built from a completed fix run, in order, and the head they were built on and moved to (R17 of the fix pass). */
export const commitsCreatedV1 = z.strictObject({
  commits: z.array(z.strictObject({
    sha: commitId,
    /** The index of the revision it commits in the run's revisions, or `change` for the captured change in worktree mode. */
    revision: z.union([z.number().int().nonnegative(), z.literal('change')]),
    subject: z.string().min(1).max(200),
  })).min(1),
  from: commitId,
  to: commitId,
});
export type CommitsCreated = z.infer<typeof commitsCreatedV1>;

/**
 * The vocabulary version 3 of the review events records, and version 1 of
 * the survey's events (R1, R3, R4, R15 of the repository survey): the
 * fifteen phases, with `survey` first; the recorded blocker codes, with
 * `check-unavailable`; who decided a check (`flag`, `survey` or `none`)
 * and what a surveyed command stood on; where a convention source lives;
 * and the values of the policy setting for the reviewer's own rules.
 * Frozen here for the reason `reviewVocabularyV1` is: a test holds it
 * equal to today's vocabulary.
 */
export const reviewVocabularyV3 = {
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
} as const;

const vocabularyV3 = reviewVocabularyV3;
const phaseSchemaV3 = z.enum(vocabularyV3.phases);
const checkKindSchemaV3 = z.enum(vocabularyV3.checkKinds);
const checkBaseSchemaV3 = z.enum(vocabularyV3.checkBases);

/** The blocker of version 3 of `phase.finished`, with the survey's `check-unavailable`. */
export const blockerSchemaV3 = z.strictObject({
  code: z.enum(vocabularyV3.recordedBlockerCodes),
  detail: recordedTextSchema,
  action: z.string().min(1).max(1000),
});

/**
 * `review.configured` with the survey (R3, TD13 of the repository
 * survey): version 2 and the pinned value of the policy setting that
 * decides whether the reviewer's own rules files apply.
 */
export const reviewConfiguredV3 = z.strictObject({
  ...reviewConfiguredV2.shape,
  survey: z.strictObject({ userRules: z.enum(vocabularyV3.userRulesSettings) }),
}).refine((configuration) => configuration.fix === (configuration.checks !== null), {
  message: 'the checks are pinned exactly when the run fixes',
  path: ['checks'],
}).refine((configuration) => configuration.fix === (configuration.fixes !== null), {
  message: 'the batch size is pinned exactly when the run fixes',
  path: ['fixes'],
});
export type ReviewConfigurationV3 = z.infer<typeof reviewConfiguredV3>;

/**
 * How a Codex run's workers are confined on Windows, as version 4 of
 * `review.configured` records it (R3 of the Codex sandbox). Frozen here,
 * as the review vocabulary is, so a later change to the Codex adapter's
 * values is a new version of the event; a test holds it equal to them.
 */
export const codexWindowsSandboxesV4 = ['unelevated', 'elevated', 'none'] as const;

/**
 * `review.configured` with the Codex Windows sandbox (R1, R3 of the Codex
 * sandbox): version 3 and the value the run's Codex workers are confined
 * by, from `--codex-windows-sandbox` or the policy. It is null for a run
 * on another runtime, and for a Codex run on another platform than
 * Windows, where the adapter applies no Windows sandbox.
 */
export const reviewConfiguredV4 = z.strictObject({
  ...reviewConfiguredV3.shape,
  codex: z.strictObject({ windowsSandbox: z.enum(codexWindowsSandboxesV4) }).nullable(),
}).refine((configuration) => configuration.fix === (configuration.checks !== null), {
  message: 'the checks are pinned exactly when the run fixes',
  path: ['checks'],
}).refine((configuration) => configuration.fix === (configuration.fixes !== null), {
  message: 'the batch size is pinned exactly when the run fixes',
  path: ['fixes'],
}).refine((configuration) => configuration.runtime === 'codex' || configuration.codex === null, {
  message: 'only a Codex run pins a Codex Windows sandbox',
  path: ['codex'],
});
/** `phase.started` over the fifteen phases. */
export const phaseStartedV3 = z.strictObject({
  phase: phaseSchemaV3,
  attempt: z.number().int().min(1),
});

/** `phase.finished` over the fifteen phases, with the blocker codes of version 3. */
export const phaseFinishedV3 = z.strictObject({
  phase: phaseSchemaV3,
  attempt: z.number().int().min(1),
  outcome: z.enum(vocabularyV3.phaseOutcomes),
  blocker: blockerSchemaV3.nullable(),
}).refine((finish) => (finish.outcome === 'blocked') === (finish.blocker !== null), {
  message: 'a blocker is present exactly when the outcome is blocked',
  path: ['blocker'],
});

/** `worktree.checked` over the fifteen phases. */
export const worktreeCheckedV3 = z.strictObject({
  ...worktreeCheckedV2.shape,
  phase: phaseSchemaV3,
}).refine((check) => check.drifted === (check.files.length > 0 || check.head !== null), {
  message: 'drifted exactly when some file differs or HEAD moved',
  path: ['drifted'],
});

/** `attempt.failed` over the fifteen phases. */
export const attemptFailedV3 = z.strictObject({
  phase: phaseSchemaV3,
  key: unitKeySchema,
  workerId: z.uuid(),
  reason: recordedTextSchema,
});

/** `worker.lost` over the fifteen phases. */
export const workerLostV3 = z.strictObject({
  workerId: z.uuid(),
  phase: phaseSchemaV3.nullable(),
  key: unitKeySchema.nullable(),
  reason: z.string().min(1).max(1000),
}).refine((lost) => (lost.phase === null) === (lost.key === null), {
  message: 'a lost worker names both its phase and its unit key, or neither',
  path: ['key'],
});

/** `report.written` over the fifteen phases: the statistics gain the survey's row. */
export const reportWrittenV3 = z.strictObject({
  report: artifactReferenceSchema,
  statistics: z.strictObject({
    phases: z.array(spendSchema.extend({ phase: phaseSchemaV3 })),
    total: spendSchema,
    budgetApplied: z.boolean(),
  }),
  patches: z.array(artifactReferenceSchema).max(2000),
});

/** A repository-relative path with forward slashes, or an absolute path for a user-level file, as the survey's events record them. */
const surveyPathSchema = z.string().min(1).max(1000);

/**
 * One file that states rules a change must follow (R2, R3 of the
 * repository survey): its path, repository-relative for one in the
 * repository and absolute for a user-level file; what it governs; the
 * globs it applies to when that is narrower than the repository; and,
 * for a user-level file alone, the grounds on which it applies.
 */
export const conventionSourceSchema = z.strictObject({
  path: surveyPathSchema,
  level: z.enum(vocabularyV3.conventionLevels),
  governs: z.string().min(1).max(1000),
  appliesTo: z.array(z.string().min(1).max(400)).min(1).max(50).nullable(),
  grounds: z.string().min(1).max(1000).nullable(),
}).refine((source) => (source.level === 'user') === (source.grounds !== null), {
  message: 'a user-level source alone states its grounds',
  path: ['grounds'],
});
export type ConventionSource = z.infer<typeof conventionSourceSchema>;

/** Whether one user-level rules file that existed applies to the run, and why: the policy's value, or the surveyor's judgment (R3). */
export const userRuleDecisionSchema = z.strictObject({
  path: surveyPathSchema,
  applied: z.boolean(),
  reason: z.string().min(1).max(1000),
});
export type UserRuleDecision = z.infer<typeof userRuleDecisionSchema>;

/**
 * One kind's check as the surveyor chose it (R4, R11, R15): its command
 * with the file and text it took it from and whether that was stated or a
 * hint, and the tool it found missing; or no command, with the reason.
 * Each is its own variant, so a command always carries its basis and
 * source, and no command carries a reason and nothing else.
 */
export const surveyedCheckSchema = z.union([
  z.strictObject({
    kind: checkKindSchemaV3,
    command: z.string().min(1).max(2000),
    basis: checkBaseSchemaV3,
    source: z.strictObject({ path: surveyPathSchema, quote: z.string().min(1).max(2000) }),
    missingTool: z.string().min(1).max(400).nullable(),
    reason: z.string().min(1).max(1000).nullable(),
  }),
  z.strictObject({
    kind: checkKindSchemaV3,
    command: z.null(),
    basis: z.null(),
    source: z.null(),
    missingTool: z.null(),
    reason: z.string().min(1).max(1000),
  }),
]);
export type SurveyedCheck = z.infer<typeof surveyedCheckSchema>;

/**
 * Hold the convention sources and the user-level decisions to each
 * other: no path twice in either, and the user-level sources exactly the
 * user-level files decided as applied.
 */
function refineConventions(recorded: { readonly conventions: readonly ConventionSource[]; readonly userRules: readonly UserRuleDecision[] }, context: z.RefinementCtx): void {
  if (new Set(recorded.conventions.map((source) => source.path)).size !== recorded.conventions.length) context.addIssue({ code: 'custom', message: 'each convention source is named once', path: ['conventions'] });
  if (new Set(recorded.userRules.map((rule) => rule.path)).size !== recorded.userRules.length) context.addIssue({ code: 'custom', message: 'each user-level file is decided once', path: ['userRules'] });
  const userSources = recorded.conventions.filter((source) => source.level === 'user').map((source) => source.path).sort();
  const applied = recorded.userRules.filter((rule) => rule.applied).map((rule) => rule.path).sort();
  if (userSources.join('\n') !== applied.join('\n')) context.addIssue({ code: 'custom', message: 'the user-level sources are exactly the user-level files applied', path: ['userRules'] });
}

/**
 * The survey's answer as the engine checked it (R2, R4, R6, R8 of the
 * repository survey): the convention sources, repository paths
 * normalized to forward slashes and user-level ones joined by the pinned
 * policy; every user-level rules file that existed, with whether it
 * applies and why; in a fix run, one check per kind no flag settled when
 * the surveyor was launched, and null in a run without the fix pass; and
 * the surveyor's note.
 */
export const surveyRecordedV1 = z.strictObject({
  workerId: z.uuid(),
  conventions: z.array(conventionSourceSchema).max(100),
  userRules: z.array(userRuleDecisionSchema).max(10),
  checks: z.array(surveyedCheckSchema).max(vocabularyV3.checkKinds.length).nullable(),
  note: z.string().max(4000),
}).superRefine((recorded, context) => {
  refineConventions(recorded, context);
  if (recorded.checks !== null && new Set(recorded.checks.map((check) => check.kind)).size !== recorded.checks.length) context.addIssue({ code: 'custom', message: 'each kind is answered once', path: ['checks'] });
});
export type SurveyRecorded = z.infer<typeof surveyRecordedV1>;
/** What a recorded survey says of the conventions: its convention sources and user-level decisions, without its checks. */
export type SurveyedSources = Pick<SurveyRecorded, 'conventions' | 'userRules'>;

/**
 * The run goes on without the survey (R9, PD6): a read-only review whose
 * surveyor failed twice, or a fix run whose flags settled every check
 * after its survey blocked on failures. It records the reason and the
 * part of the convention sources the pinned policy decides alone, the
 * user-level files it applies, with every user-level file's decision.
 */
export const surveyFailedV1 = z.strictObject({
  reason: recordedTextSchema,
  conventions: z.array(conventionSourceSchema).max(10),
  userRules: z.array(userRuleDecisionSchema).max(10),
}).superRefine((failed, context) => {
  refineConventions(failed, context);
  if (failed.conventions.some((source) => source.level !== 'user')) context.addIssue({ code: 'custom', message: 'a failed survey names no repository source', path: ['conventions'] });
});
export type SurveyFailed = z.infer<typeof surveyFailedV1>;

/**
 * One kind's check as a version 2 plan pins it (R6, R15 of the
 * repository survey): its command or none with the reason, who decided
 * (a flag, the survey, or nobody, when the survey found none), and for
 * the survey's command the file and text it came from and what it stood
 * on. The four shapes are the variants: a flag's command, a flag's drop
 * with its reason, the survey's command with its source, and no command
 * that nobody decided, with the survey's reason.
 */
export const plannedCheckSchemaV2 = z.union([
  z.strictObject({ kind: checkKindSchemaV3, command: z.string().min(1), origin: z.literal('flag'), reason: z.null(), source: z.null() }),
  z.strictObject({ kind: checkKindSchemaV3, command: z.null(), origin: z.literal('flag'), reason: z.string().min(1).max(1000), source: z.null() }),
  z.strictObject({
    kind: checkKindSchemaV3,
    command: z.string().min(1),
    origin: z.literal('survey'),
    reason: z.null(),
    source: z.strictObject({ path: surveyPathSchema, quote: z.string().min(1).max(2000), basis: checkBaseSchemaV3 }),
  }),
  z.strictObject({ kind: checkKindSchemaV3, command: z.null(), origin: z.literal('none'), reason: z.string().min(1).max(1000), source: z.null() }),
]);
export type PlannedCheckV2 = z.infer<typeof plannedCheckSchemaV2>;

/** The checks the run executes, one per kind in the order they run, planned when the survey phase completes (R6 of the repository survey). */
export const checksPlannedV2 = z.strictObject({
  checks: z.array(plannedCheckSchemaV2).length(vocabularyV3.checkKinds.length),
}).refine((planned) => planned.checks.every((check, index) => check.kind === vocabularyV3.checkKinds[index]), {
  message: 'one check per kind, in the order the kinds run',
  path: ['checks'],
});
export type ChecksPlannedV2 = z.infer<typeof checksPlannedV2>;

/**
 * The vocabulary version 4 of the review events records, and version 1 of
 * the decision step's events (R1, R3, R10 of the decision step): the
 * sixteen phases, with `decision` after merge and rank; what a decision
 * makes of a finding; and why a finding is left. Frozen here for the
 * reason `reviewVocabularyV1` is: a test holds it equal to today's
 * vocabulary.
 */
export const reviewVocabularyV4 = {
  phases: [
    'survey',
    'triage', 'finders', 'deduplication', 'verification', 'sweep', 'sweep-deduplication', 'sweep-verification', 'merge-rank',
    'decision',
    'baseline-checks', 'fixes', 'checks', 'repair', 'repair-checks',
    'report',
  ],
  decisionKinds: ['fix', 'leave', 'ask'],
  leaveReasons: ['outside-change-not-regression', 'superseded', 'intended'],
} as const;

const vocabularyV4 = reviewVocabularyV4;
const phaseSchemaV4 = z.enum(vocabularyV4.phases);

/**
 * `review.configured` of a run with the decision step (R10 of the
 * decision step): version 4's payload, unchanged. The version alone says
 * the run decides its findings, as version 3 said the run was surveyed; a
 * run configured at version 4 or earlier records its decision phase as
 * skipped.
 */
export const reviewConfiguredV5 = reviewConfiguredV4;
/**
 * The configuration as the fold holds it, whichever version recorded it:
 * version 1 reads as a run without the fix pass; versions 1 and 2 as runs
 * that applied the reviewer's own rules, which the engine did when they
 * were recorded; and versions 1 to 3 of a Codex run on Windows as one
 * under the unelevated Windows sandbox, the adapter's default and the one
 * `deep-review review` ran then, while one off Windows, whose recorded
 * worktree is rooted at `/`, pins none. A library caller could have built
 * the adapter with the elevated one; the ledger did not record which, so
 * such a run reads as unelevated too.
 */
export type ReviewConfigurationV5 = z.infer<typeof reviewConfiguredV5>;
/**
 * The configuration as the fold holds it, with what a version 6 recorded
 * of the settings, at version 2 of the record for a version 10, or null
 * for a run configured before them, and what a `fix.pinned@2` recorded
 * of the fix side, or null for a run not continued at that version (R6,
 * R17 of the configuration).
 */
export type ReviewConfiguration = ReviewConfigurationV5 & { readonly settings: SettingsRecorded | SettingsRecordedV2 | SettingsRecordedV3 | SettingsRecordedV4 | SettingsRecordedV5 | SettingsRecordedV6 | SettingsRecordedV7 | SettingsRecordedV8 | SettingsRecordedV9 | SettingsRecordedV10 | SettingsRecordedV11 | SettingsRecordedV12 | SettingsRecordedV13 | SettingsRecordedV14 | null; readonly fixSettings: FixSettingsRecorded | null };

/** `phase.started` over the sixteen phases. */
export const phaseStartedV4 = z.strictObject({
  phase: phaseSchemaV4,
  attempt: z.number().int().min(1),
});

/** `phase.finished` over the sixteen phases, with the blocker codes of version 3, which the decision step does not widen. */
export const phaseFinishedV4 = z.strictObject({
  phase: phaseSchemaV4,
  attempt: z.number().int().min(1),
  outcome: z.enum(vocabularyV3.phaseOutcomes),
  blocker: blockerSchemaV3.nullable(),
}).refine((finish) => (finish.outcome === 'blocked') === (finish.blocker !== null), {
  message: 'a blocker is present exactly when the outcome is blocked',
  path: ['blocker'],
});

/** `worktree.checked` over the sixteen phases. */
export const worktreeCheckedV4 = z.strictObject({
  ...worktreeCheckedV2.shape,
  phase: phaseSchemaV4,
}).refine((check) => check.drifted === (check.files.length > 0 || check.head !== null), {
  message: 'drifted exactly when some file differs or HEAD moved',
  path: ['drifted'],
});
export type WorktreeCheckV4 = z.infer<typeof worktreeCheckedV4>;

/** `attempt.failed` over the sixteen phases. */
export const attemptFailedV4 = z.strictObject({
  phase: phaseSchemaV4,
  key: unitKeySchema,
  workerId: z.uuid(),
  reason: recordedTextSchema,
});

/** `worker.lost` over the sixteen phases. */
export const workerLostV4 = z.strictObject({
  workerId: z.uuid(),
  phase: phaseSchemaV4.nullable(),
  key: unitKeySchema.nullable(),
  reason: z.string().min(1).max(1000),
}).refine((lost) => (lost.phase === null) === (lost.key === null), {
  message: 'a lost worker names both its phase and its unit key, or neither',
  path: ['key'],
});

/** `report.written` over the sixteen phases: the statistics gain the decision's row. */
export const reportWrittenV4 = z.strictObject({
  report: artifactReferenceSchema,
  statistics: z.strictObject({
    phases: z.array(spendSchema.extend({ phase: phaseSchemaV4 })),
    total: spendSchema,
    budgetApplied: z.boolean(),
  }),
  patches: z.array(artifactReferenceSchema).max(2000),
});

const decisionText = (max: number) => z.string().min(1).max(max);

/**
 * One finding as the decider decided it (R3 of the decision step), by
 * the finding's primary candidate id: what it makes of the finding, one
 * sentence of grounds, and the one part its decision names, the other two
 * null. A `fix` is the approach a fixer applies and the options rejected;
 * a `leave` is its reason, and for `superseded` the finding whose fix
 * removes this one; an `ask` is one question, its options each with its
 * cost, the rule a convention source would state for it and whether it
 * edits the code, and the indexes of the option recommended and the
 * default applied, with where the decider looked. A `fix` alone may
 * depart from a rule, naming it, its source and why. Each kind is its own
 * variant, so the type holds each part non-null exactly on its own kind.
 */
const decidedFix = z.strictObject({
  approach: decisionText(2000),
  rejected: z.array(z.strictObject({ option: decisionText(400), reason: decisionText(400) })).max(4),
});
const decidedLeave = z.strictObject({ reason: z.enum(vocabularyV4.leaveReasons), supersededBy: candidateIdSchema.nullable() }).refine((leave) => (leave.reason === 'superseded') === (leave.supersededBy !== null), {
  message: 'a superseded finding names the finding that supersedes it, and no other left finding names one',
  path: ['supersededBy'],
});
const decidedAsk = z.strictObject({
  question: decisionText(400),
  options: z.array(z.strictObject({ option: decisionText(400), cost: decisionText(400), rule: decisionText(400), edits: z.boolean() })).min(2).max(4),
  recommended: z.number().int().min(0),
  applied: z.number().int().min(0),
  searched: z.array(decisionText(400)).min(1).max(10),
}).refine((ask) => ask.recommended < ask.options.length && ask.applied < ask.options.length, { message: 'the recommended and the applied option are among the options' });
const decidedDeparture = z.strictObject({ rule: decisionText(400), source: decisionText(400), reason: decisionText(1000) });
export const recordedDecisionSchema = z.discriminatedUnion('decision', [
  z.strictObject({ id: candidateIdSchema, decision: z.literal('fix'), grounds: decisionText(1000), fix: decidedFix, leave: z.null(), ask: z.null(), departure: decidedDeparture.nullable() }),
  z.strictObject({ id: candidateIdSchema, decision: z.literal('leave'), grounds: decisionText(1000), fix: z.null(), leave: decidedLeave, ask: z.null(), departure: z.null() }),
  z.strictObject({ id: candidateIdSchema, decision: z.literal('ask'), grounds: decisionText(1000), fix: z.null(), leave: z.null(), ask: decidedAsk, departure: z.null() }),
]);
export type RecordedDecisionV1 = z.infer<typeof recordedDecisionSchema>;

/**
 * The decider's decisions, one per ranked finding, in the order its answer
 * gave them, or, as the first engine to write this event recorded them,
 * sorted by the task's index; the fold holds them in the ranking's order
 * either way (R2, R3 of the decision step).
 */
export const decisionsRecordedV1 = z.strictObject({
  workerId: z.uuid(),
  decisions: z.array(recordedDecisionSchema).min(1),
}).refine((recorded) => new Set(recorded.decisions.map((decided) => decided.id)).size === recorded.decisions.length, {
  message: 'each finding is decided once',
  path: ['decisions'],
});
export type DecisionsRecordedV1 = z.infer<typeof decisionsRecordedV1>;

/**
 * The vocabulary version 5 of the review events records, and version 1 of
 * the claims' events (R3, R12 of commit series integrity): the recorded
 * blocker codes, with `claims-lost`; why an attempt failed, the unit's
 * fault or its environment's; and why a claim marker was left out of the
 * ledger. Frozen here for the reason `reviewVocabularyV1` is: a test holds
 * it equal to today's vocabulary.
 */
export const reviewVocabularyV5 = {
  recordedBlockerCodes: ['worker-failed', 'budget', 'drift', 'check-unavailable', 'claims-lost'],
  attemptFaults: ['unit', 'environment'],
  lostClaimReasons: ['owned', 'held', 'unplanned'],
} as const;

const vocabularyV5 = reviewVocabularyV5;

/** The blocker of version 5 of `phase.finished`, with the claims' `claims-lost`. */
export const blockerSchemaV5 = z.strictObject({
  code: z.enum(vocabularyV5.recordedBlockerCodes),
  detail: recordedTextSchema,
  action: z.string().min(1).max(1000),
});
/** A blocker as the fold holds it, whichever version recorded it. */
export type Blocker = z.infer<typeof blockerSchemaV5>;

/** `phase.finished` over the sixteen phases, with the blocker codes of version 5. */
export const phaseFinishedV5 = z.strictObject({
  phase: phaseSchemaV4,
  attempt: z.number().int().min(1),
  outcome: z.enum(vocabularyV3.phaseOutcomes),
  blocker: blockerSchemaV5.nullable(),
}).refine((finish) => (finish.outcome === 'blocked') === (finish.blocker !== null), {
  message: 'a blocker is present exactly when the outcome is blocked',
  path: ['blocker'],
});

/**
 * `attempt.failed` with its fault (R12 of commit series integrity): the
 * unit's, a worker that failed or answered what the engine refused, or
 * the environment's, a claims directory removed while the unit ran, which
 * uses an attempt but never degrades the unit, as a worker lost with its
 * engine does not. Every earlier version reads as the unit's fault.
 */
export const attemptFailedV5 = z.strictObject({
  ...attemptFailedV4.shape,
  fault: z.enum(vocabularyV5.attemptFaults),
});

/**
 * Whether a claim can record a path: repository-relative, at most 1000
 * characters, inside the tree, outside `.git`, with no empty, `.` or `..`
 * segment and no drive-like prefix, so not `a:b.txt` though a POSIX file
 * system holds it.
 */
export function isClaimablePath(path: string): boolean {
  const parts = path.split('/');
  return path.length >= 1 && path.length <= 1000 && !path.includes('\\') && !path.includes('\0') && !/^[a-zA-Z]:/.test(path) && parts.every((part) => part !== '' && part !== '.' && part !== '..' && part.toLowerCase() !== '.git');
}

/** A repository-relative path as a claim records it, as `isClaimablePath` allows. */
const claimedPathSchema = z.string().min(1).max(1000).refine(isClaimablePath, { message: 'a claimed path is relative to the repository, inside it and outside .git' });

/** The most files one `files.claimed` or `claims.lost` event holds; more are split across consecutive events. */
export const maxClaimFilesPerEvent = 2000;

/** No path twice in a claims event's files. */
const pathsOnce = <T extends { readonly path: string }>(files: readonly T[]): boolean => new Set(files.map((file) => file.path)).size === files.length;

/**
 * Claims one unit made on files no cluster owns (R1, R3, R6 of commit
 * series integrity), appended before whichever unit's outcome is recorded
 * next: the batch and its cluster, and each file with when it was claimed,
 * or null for a late claim, a file an answer named that nobody held and
 * the cluster never claimed. The fold makes the cluster each file's holder
 * until the cluster settles.
 */
export const filesClaimedV1 = z.strictObject({
  phase: z.literal('fixes'),
  key: batchKeySchemaV2,
  cluster: clusterIdSchemaV2,
  files: z.array(z.strictObject({ path: claimedPathSchema, claimedAt: z.iso.datetime().nullable() })).min(1).max(maxClaimFilesPerEvent),
}).refine((claimed) => pathsOnce(claimed.files), { message: 'each file is claimed once', path: ['files'] });
export type FilesClaimed = z.infer<typeof filesClaimedV1>;

/**
 * Claim markers the engine left out of the ledger because the fold would
 * refuse them (R3 of commit series integrity, review F9): one event per
 * unit that wrote markers, its key and cluster as the markers spell them,
 * since a unit the plan lacks is one of the reasons; each file with its
 * time, why it was left out, and the cluster that owns or holds it, null
 * exactly for a unit the plan lacks.
 */
export const claimsLostV1 = z.strictObject({
  phase: z.literal('fixes'),
  unit: z.string().min(1).max(200),
  cluster: z.string().min(1).max(200),
  files: z.array(z.strictObject({
    path: z.string().min(1).max(1000),
    claimedAt: z.iso.datetime().nullable(),
    reason: z.enum(vocabularyV5.lostClaimReasons),
    holder: clusterIdSchemaV2.nullable(),
  }).refine((file) => (file.reason === 'unplanned') === (file.holder === null), { message: 'a holder is named exactly when the unit is the plan\'s', path: ['holder'] })).min(1).max(maxClaimFilesPerEvent),
});
export type ClaimsLost = z.infer<typeof claimsLostV1>;

/**
 * A complete read-only run continued into the fix pass (R6, TD1 to TD3 of
 * fix pass continuation): from this event on, the run fixes. It carries
 * what a fix run pins at configuration and a read-only run never did, the
 * per-check timeout and the fixer batch size, as the policy gives them at
 * the continuation, with the schemas of `review.configured@2`'s blocks;
 * and, when the operator's flags settled every kind, the checks planned
 * from them alone, one flag entry per kind in the order the kinds run,
 * else null, and the run's survey is asked for them.
 */
export const fixPinnedV1 = z.strictObject({
  checks: reviewConfiguredV2.shape.checks.unwrap(),
  fixes: reviewConfiguredV2.shape.fixes.unwrap(),
  plannedChecks: checksPlannedV2.shape.checks.nullable(),
}).refine((pinned) => pinned.plannedChecks === null || pinned.plannedChecks.every((check, index) => check.kind === vocabularyV3.checkKinds[index] && check.origin === 'flag'), {
  message: 'checks planned with the pin are the flags\', one per kind in the order the kinds run',
  path: ['plannedChecks'],
});
export type FixPinned = z.infer<typeof fixPinnedV1>;

/**
 * The vocabulary version 6 of the review events records, and version 1 of
 * the answers' events (R1, R5, R9 of answers): the eighteen phases, with
 * the answer pass's `answer` and `answer-checks` after the repair's
 * checks; the editing phases, with `answer`; the check phases, with
 * `answer-checks`; and the three kinds of an answer. Frozen here for the
 * reason `reviewVocabularyV1` is: a test holds it equal to today's
 * vocabulary.
 */
export const reviewVocabularyV6 = {
  phases: [
    'survey',
    'triage', 'finders', 'deduplication', 'verification', 'sweep', 'sweep-deduplication', 'sweep-verification', 'merge-rank',
    'decision',
    'baseline-checks', 'fixes', 'checks', 'repair', 'repair-checks',
    'answer', 'answer-checks',
    'report',
  ],
  editingPhases: ['fixes', 'repair', 'answer'],
  checkPhases: ['baseline-checks', 'checks', 'repair-checks', 'answer-checks'],
  answerKinds: ['option', 'accept', 'reject'],
} as const;

const vocabularyV6 = reviewVocabularyV6;
const phaseSchemaV6 = z.enum(vocabularyV6.phases);
const editingPhaseSchemaV6 = z.enum(vocabularyV6.editingPhases);
const checkPhaseSchemaV6 = z.enum(vocabularyV6.checkPhases);

/** `phase.started` over the eighteen phases. */
export const phaseStartedV5 = z.strictObject({
  phase: phaseSchemaV6,
  attempt: z.number().int().min(1),
});

/** `phase.finished` over the eighteen phases, with the blocker codes of version 5, which the answers do not widen. */
export const phaseFinishedV6 = z.strictObject({
  phase: phaseSchemaV6,
  attempt: z.number().int().min(1),
  outcome: z.enum(vocabularyV3.phaseOutcomes),
  blocker: blockerSchemaV5.nullable(),
}).refine((finish) => (finish.outcome === 'blocked') === (finish.blocker !== null), {
  message: 'a blocker is present exactly when the outcome is blocked',
  path: ['blocker'],
});

/** `worktree.checked` over the eighteen phases; from this version on, the head it expects is the run's head, the last commit `deep-review commit` made for the run once it made one (R6 of answers). */
export const worktreeCheckedV5 = z.strictObject({
  ...worktreeCheckedV2.shape,
  phase: phaseSchemaV6,
}).refine((check) => check.drifted === (check.files.length > 0 || check.head !== null), {
  message: 'drifted exactly when some file differs or HEAD moved',
  path: ['drifted'],
});
export type WorktreeCheckV5 = z.infer<typeof worktreeCheckedV5>;

/** `attempt.failed` over the eighteen phases, with its fault as version 5 records it. */
export const attemptFailedV6 = z.strictObject({
  ...attemptFailedV5.shape,
  phase: phaseSchemaV6,
});

/** `worker.lost` over the eighteen phases. */
export const workerLostV5 = z.strictObject({
  workerId: z.uuid(),
  phase: phaseSchemaV6.nullable(),
  key: unitKeySchema.nullable(),
  reason: z.string().min(1).max(1000),
}).refine((lost) => (lost.phase === null) === (lost.key === null), {
  message: 'a lost worker names both its phase and its unit key, or neither',
  path: ['key'],
});

/** `report.written` over the eighteen phases: the statistics gain the answer pass's rows. */
export const reportWrittenV5 = z.strictObject({
  report: artifactReferenceSchema,
  statistics: z.strictObject({
    phases: z.array(spendSchema.extend({ phase: phaseSchemaV6 })),
    total: spendSchema,
    budgetApplied: z.boolean(),
  }),
  patches: z.array(artifactReferenceSchema).max(2000),
});

/** `tree.revised` over the eighteen phases, so a revision of the answer pass and one of its checks can name their phase. */
export const treeRevisedV2 = z.strictObject({
  ...treeRevisedV1.shape,
  phase: phaseSchemaV6,
}).superRefine(refineRevision);

/** `fix.recorded` over the three editing phases, the answer pass's fixer among them. */
export const fixRecordedV2 = z.strictObject({
  ...fixRecordedV1.shape,
  phase: editingPhaseSchemaV6,
}).refine((recorded) => new Set(recorded.findings.map((finding) => finding.id)).size === recorded.findings.length, {
  message: 'each finding is answered once',
  path: ['findings'],
});

/** `check.ran` over the four check phases, the answer pass's checks among them. */
export const checkRanV2 = z.strictObject({
  ...checkRanV1.shape,
  phase: checkPhaseSchemaV6,
}).superRefine(refineCheckRan);
export type CheckRanV2 = z.infer<typeof checkRanV2>;

/**
 * What a person answered a decision with (R1, R3 of answers, TD9): the
 * index, from 0, of one of an ask's options, or the acceptance or the
 * rejection of a fix's departure from a rule. A further kind widens this
 * union and is `answer.recorded@2`: an older engine must refuse a kind it
 * does not know, as the strict union does.
 */
export const answerSchemaV1 = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('option'), option: z.number().int().min(0) }),
  z.strictObject({ kind: z.literal('accept') }),
  z.strictObject({ kind: z.literal('reject') }),
]);
export type Answer = z.infer<typeof answerSchemaV1>;

/** The longest note an answer records, beside the choice, of what the person said. */
export const answerNoteLengthV1 = 2000;

/**
 * A person's answer to one decided finding of a complete run (R1 of
 * answers): the finding, by its primary candidate id, the answer, and the
 * person's note, or null for none. It is the fact and the label, recorded
 * before anything is edited; it moves no phase.
 */
export const answerRecordedV1 = z.strictObject({
  id: candidateIdSchema,
  answer: answerSchemaV1,
  note: z.string().min(1).max(answerNoteLengthV1).nullable(),
});
export type AnswerRecorded = z.infer<typeof answerRecordedV1>;

/**
 * The answer pass of a complete fix run (R5 of answers): the answered
 * findings whose standing answers owe an edit, which one fixer applies,
 * each once. It opens the `answer` and `answer-checks` phases and the
 * report again.
 */
export const answerPassV1 = z.strictObject({
  ids: z.array(candidateIdSchema).min(1),
}).refine((pass) => new Set(pass.ids).size === pass.ids.length, {
  message: 'each finding is applied once',
  path: ['ids'],
});
export type AnswerPassed = z.infer<typeof answerPassV1>;

/**
 * The vocabulary of the configuration's events (R6, R12, R17, TD4 of the
 * configuration): the layers a value can come from, the layers a file
 * gives, the settings a run records, the values of `scope.default`, and
 * the states of the repository's file. Frozen here for the reason
 * `reviewVocabularyV1` is: a test holds it equal to the settings registry,
 * so a setting the engine records next is a new version of the events.
 */
export const recordedSettingsV1 = {
  layers: ['default', 'operator', 'repository', 'clone', 'invocation', 'flag'],
  fileLayers: ['repository', 'operator', 'clone', 'invocation'],
  names: [
    'review.base', 'scope.default', 'scope.exclude',
    'checks.build', 'checks.typecheck', 'checks.lint', 'checks.test', 'checks.timeout_minutes',
    'tools.path', 'conventions.user_rules', 'budget.usd', 'run.concurrency',
    'runtimes.claude.strong', 'runtimes.claude.fast', 'runtimes.claude.executable', 'runtimes.claude.args',
    'runtimes.codex.strong', 'runtimes.codex.fast', 'runtimes.codex.executable', 'runtimes.codex.args', 'runtimes.codex.windows_sandbox',
  ],
  checkNames: ['checks.build', 'checks.typecheck', 'checks.lint', 'checks.test'],
  scopeDefaults: ['worktree', 'last-commit', 'branch', 'auto'],
  repositoryStates: ['read', 'absent', 'skipped'],
} as const;

const settingLayerSchemaV1 = z.enum(recordedSettingsV1.layers);
const fileLayerSchemaV1 = z.enum(recordedSettingsV1.fileLayers);
const settingNameSchemaV1 = z.enum(recordedSettingsV1.names);

/** A recorded pattern, directory or revision: text a setting held, bounded as the registry bounds it. */
const settingTextSchemaV1 = z.string().min(1).max(4096);

/** A check's command as a setting gives it, `false` for none, or null when no setting gives one and the survey decides. */
const recordedCheckSettingV1 = z.union([z.string().min(1).max(32_000), z.literal(false)]).nullable();

/** The layer of each recorded setting, by its name; a name the version does not record is refused. */
const settingLayersSchemaV1 = z.partialRecord(settingNameSchemaV1, settingLayerSchemaV1);

/** Whether every runtime setting the layers name belongs to the run's runtime. */
const runtimeLayersMatch = (runtime: string, layers: Readonly<Partial<Record<string, unknown>>>): boolean =>
  Object.keys(layers).every((name) => !name.startsWith('runtimes.') || name.startsWith(`runtimes.${runtime}.`));

/**
 * Where a record of the settings came from, which `review.configured@6`
 * and the fix side of `fix.pinned@2` both hold: the files read, the state
 * of the repository's file, the repository values a higher layer
 * replaced, and the settings ignored.
 */
const settingsSourcesShapeV1 = {
  files: z.array(z.strictObject({ layer: fileLayerSchemaV1, path: settingTextSchemaV1, sha256: z.string().regex(/^[a-f0-9]{64}$/), commit: commitId.nullable() })).max(recordedSettingsV1.fileLayers.length),
  repository: z.strictObject({ state: z.enum(recordedSettingsV1.repositoryStates), commit: commitId.nullable(), edited: z.boolean() }),
  notFollowed: z.array(z.strictObject({ name: settingNameSchemaV1, repository: z.json(), value: z.json(), layer: settingLayerSchemaV1 })).max(recordedSettingsV1.names.length),
  ignored: z.array(z.strictObject({ layer: fileLayerSchemaV1, path: settingTextSchemaV1, name: z.string().min(1).max(1000), reason: z.string().min(1).max(1000) })).max(256),
};

/** What every record of the settings' sources holds to: a commit exactly for a repository's file not skipped, and among the files exactly when it was read. */
type SettingsSourcesV1 = { readonly files: readonly { readonly layer: string; readonly commit: string | null }[]; readonly repository: { readonly state: string; readonly commit: string | null } };
const sourcesProblem = (recorded: SettingsSourcesV1): string | null => {
  if ((recorded.repository.state === 'skipped') !== (recorded.repository.commit === null)) return 'the repository\'s file has a commit exactly when it was not skipped';
  if (!recorded.files.every((file) => (file.layer === 'repository') === (file.commit !== null))) return 'only the repository\'s file is read at a commit';
  if (recorded.repository.state !== 'read' && recorded.files.some((file) => file.layer === 'repository')) return 'the repository\'s file is among the files read exactly when it was read';
  return null;
};
const refineSources = (recorded: SettingsSourcesV1, context: z.RefinementCtx): void => {
  const problem = sourcesProblem(recorded);
  if (problem !== null) context.addIssue({ code: 'custom', message: problem, path: ['files'] });
};

/**
 * What a run recorded of its configuration beside version 5's fields (R6,
 * R7 of the configuration): the files it read, each with its layer, path,
 * content hash and, for the repository's, the commit; the state of the
 * repository's file and whether the change edits it; the value of each
 * recorded setting version 5 has no field for, the check commands only in
 * a run that fixes; the layer of every recorded setting; the repository
 * values a higher layer replaced; and the settings ignored.
 */
export const settingsRecordedV1 = z.strictObject({
  files: settingsSourcesShapeV1.files,
  repository: settingsSourcesShapeV1.repository,
  values: z.strictObject({
    'review.base': settingTextSchemaV1.nullable(),
    'scope.default': z.enum(recordedSettingsV1.scopeDefaults),
    'scope.exclude': z.array(settingTextSchemaV1).max(64),
    'tools.path': z.array(settingTextSchemaV1).max(64),
    'checks.build': recordedCheckSettingV1.optional(),
    'checks.typecheck': recordedCheckSettingV1.optional(),
    'checks.lint': recordedCheckSettingV1.optional(),
    'checks.test': recordedCheckSettingV1.optional(),
  }),
  layers: settingLayersSchemaV1,
  notFollowed: settingsSourcesShapeV1.notFollowed,
  ignored: settingsSourcesShapeV1.ignored,
}).superRefine(refineSources);
export type SettingsRecorded = z.infer<typeof settingsRecordedV1>;

/** What a configuration that records its settings holds of them and of version 4's fields, whichever version of the record it holds. */
interface RecordedConfiguration {
  readonly fix: boolean;
  readonly checks: unknown;
  readonly fixes: unknown;
  readonly runtime: string;
  readonly codex: unknown;
  readonly settings: { readonly values: Readonly<Partial<Record<string, unknown>>>; readonly layers: Readonly<Partial<Record<string, unknown>>> };
}

/**
 * Hold a configuration that records its settings to its fields (R6 of the
 * configuration), as `review.configured@6` and every later version do: the
 * checks and the batch size pinned and the check settings recorded
 * exactly when the run fixes, a Codex Windows sandbox only on a Codex
 * run, and a runtime's settings only for the run's runtime.
 */
function refineRecordedConfiguration(configuration: RecordedConfiguration, context: z.RefinementCtx): void {
  const problems: [boolean, string, (string | number)[]][] = [
    [configuration.fix === (configuration.checks !== null), 'the checks are pinned exactly when the run fixes', ['checks']],
    [configuration.fix === (configuration.fixes !== null), 'the batch size is pinned exactly when the run fixes', ['fixes']],
    [configuration.runtime === 'codex' || configuration.codex === null, 'only a Codex run pins a Codex Windows sandbox', ['codex']],
    [recordedSettingsV1.checkNames.every((name) => (configuration.settings.values[name] !== undefined) === configuration.fix), 'the check settings are recorded exactly when the run fixes', ['settings', 'values']],
    [runtimeLayersMatch(configuration.runtime, configuration.settings.layers), 'a runtime\'s settings are recorded only for the run\'s runtime', ['settings', 'layers']],
  ];
  for (const [holds, message, path] of problems) if (!holds) context.addIssue({ code: 'custom', message, path });
}

/**
 * `review.configured` with the settings (R6, R17, TD4 of the
 * configuration): version 5's payload and `settings`, the record of where
 * each value came from. The fields of version 5 keep the values of the
 * settings they hold; the block gives their layers and the values of the
 * settings version 5 has no field for, so no value is recorded twice.
 * A setting recorded later is a new version, so an older engine passes
 * over a run it would resume without that setting's effect.
 */
export const reviewConfiguredV6 = z.strictObject({
  ...reviewConfiguredV4.shape,
  settings: settingsRecordedV1,
}).superRefine(refineRecordedConfiguration);
export type ReviewConfigurationV6 = z.infer<typeof reviewConfiguredV6>;

/** A scope request with the patterns `scope.exclude` left out of it (R10 of the configuration). */
export const scopeRequestSchemaV2 = z.strictObject({
  ...scopeRequestSchema.shape,
  exclude: z.array(z.string().min(1).max(1000)).max(64),
});
export type CapturedScopeRequest = z.infer<typeof scopeRequestSchemaV2>;

/**
 * `scope.captured` with the paths left out (R10 of the configuration): the
 * request with its `exclude` patterns, and the changed paths they left
 * out, at most 2000 of them, with their count. A version 1 capture reads
 * as one that left nothing out.
 */
export const scopeCapturedV2 = z.strictObject({
  ...scopeCapturedV1.shape,
  request: scopeRequestSchemaV2,
  excluded: z.strictObject({ paths: z.array(z.string().min(1)).max(2000), count: z.number().int().nonnegative() }),
}).refine((scope) => scope.excluded.count >= scope.excluded.paths.length && (scope.excluded.count === scope.excluded.paths.length || scope.excluded.paths.length === 2000), {
  message: 'the count of the paths left out is the paths named, or more only when 2000 are named',
  path: ['excluded', 'count'],
}).refine((scope) => scope.excluded.count === 0 || scope.request.exclude.length > 0, {
  message: 'only a request with patterns leaves a path out',
  path: ['excluded'],
});
/** A capture at version 2, which every capture of a scope other than a pull request records. */
export type ScopeCapturedV2 = z.infer<typeof scopeCapturedV2>;
export type ScopeStateV1 = z.infer<typeof scopeCapturedV1>;

/**
 * One kind's check as a version 3 plan pins it (R11 of the
 * configuration): as version 2 does, but a check a setting settled has the
 * origin `setting` with the layer that gave it, a flag among them, where
 * version 2 had `flag`; the survey's and nobody's have no layer.
 */
export const plannedCheckSchemaV3 = z.union([
  z.strictObject({ kind: checkKindSchemaV3, command: z.string().min(1), origin: z.literal('setting'), layer: settingLayerSchemaV1.exclude(['default']), reason: z.null(), source: z.null() }),
  z.strictObject({ kind: checkKindSchemaV3, command: z.null(), origin: z.literal('setting'), layer: settingLayerSchemaV1.exclude(['default']), reason: z.string().min(1).max(1000), source: z.null() }),
  z.strictObject({
    kind: checkKindSchemaV3,
    command: z.string().min(1),
    origin: z.literal('survey'),
    layer: z.null(),
    reason: z.null(),
    source: z.strictObject({ path: surveyPathSchema, quote: z.string().min(1).max(2000), basis: checkBaseSchemaV3 }),
  }),
  z.strictObject({ kind: checkKindSchemaV3, command: z.null(), origin: z.literal('none'), layer: z.null(), reason: z.string().min(1).max(1000), source: z.null() }),
]);
export type PlannedCheckV3 = z.infer<typeof plannedCheckSchemaV3>;

/** The checks the run executes, one per kind in the order they run, a setting's with its layer (R11 of the configuration). */
export const checksPlannedV3 = z.strictObject({
  checks: z.array(plannedCheckSchemaV3).length(vocabularyV3.checkKinds.length),
}).refine((planned) => planned.checks.every((check, index) => check.kind === vocabularyV3.checkKinds[index]), {
  message: 'one check per kind, in the order the kinds run',
  path: ['checks'],
});
export type ChecksPlannedV3 = z.infer<typeof checksPlannedV3>;

/**
 * The fix side of the settings a continuation records (R6 of the
 * configuration): the check commands, `tools.path` and their layers, and
 * the layer of the check timeout, whose value the pin's `checks` holds;
 * and where the continuation took them from, as `review.configured@6`
 * records it for the run: the files, the repository's file, the values
 * not followed and the settings ignored.
 */
export const fixSettingsRecordedV1 = z.strictObject({
  values: z.strictObject({
    'checks.build': recordedCheckSettingV1,
    'checks.typecheck': recordedCheckSettingV1,
    'checks.lint': recordedCheckSettingV1,
    'checks.test': recordedCheckSettingV1,
    'tools.path': z.array(settingTextSchemaV1).max(64),
  }),
  layers: z.strictObject({
    'checks.build': settingLayerSchemaV1,
    'checks.typecheck': settingLayerSchemaV1,
    'checks.lint': settingLayerSchemaV1,
    'checks.test': settingLayerSchemaV1,
    'checks.timeout_minutes': settingLayerSchemaV1,
    'tools.path': settingLayerSchemaV1,
  }),
  ...settingsSourcesShapeV1,
}).superRefine(refineSources);
export type FixSettingsRecorded = z.infer<typeof fixSettingsRecordedV1>;

/**
 * `fix.pinned` with the settings (R6 of the configuration): version 1's
 * payload, its checks planned at version 3 when the settings settle
 * every kind, and the fix side of the settings with their layers, which
 * the continuation resolved from the repository's file at the run's base
 * and from the operator's files and flags as they are now.
 */
export const fixPinnedV2 = z.strictObject({
  checks: reviewConfiguredV2.shape.checks.unwrap(),
  fixes: reviewConfiguredV2.shape.fixes.unwrap(),
  plannedChecks: checksPlannedV3.shape.checks.nullable(),
  settings: fixSettingsRecordedV1,
}).refine((pinned) => pinned.plannedChecks === null || pinned.plannedChecks.every((check, index) => check.kind === vocabularyV3.checkKinds[index] && check.origin === 'setting'), {
  message: 'checks planned with the pin are the settings\', one per kind in the order the kinds run',
  path: ['plannedChecks'],
});
export type FixPinnedV2 = z.infer<typeof fixPinnedV2>;

/**
 * The vocabulary version 7 of the review events records (R4, R7, R14 of
 * resumable runs): how a check's run ended, with `cut` for a run a kill
 * mark or a guard with no result ended; why an attempt failed, with `cut`
 * for a worker a kill mark ended and `limit` for one a limit of the
 * provider stopped; and when a worktree check is made, with `restored` for the
 * check after a write back. Frozen here for the reason
 * `reviewVocabularyV1` is: a test holds it equal to today's vocabulary.
 */
export const reviewVocabularyV7 = {
  checkOutcomes: ['passed', 'failed', 'timeout', 'not-started', 'skipped', 'cut'],
  attemptFaults: ['unit', 'environment', 'cut', 'limit'],
  worktreeMoments: ['start', 'answer', 'end', 'restored'],
} as const;

const vocabularyV7 = reviewVocabularyV7;
const attemptNumber = z.number().int().min(1);

/**
 * The start of a check (R7 of resumable runs): its phase, attempt, kind
 * and command, appended before the check runs, so a check a stop cut has
 * a start and no end on the ledger. A skipped check, which never runs, has
 * none.
 */
export const checkStartedV1 = z.strictObject({
  phase: checkPhaseSchemaV6,
  attempt: attemptNumber,
  kind: checkKindSchemaV3,
  command: z.string().min(1),
});

/**
 * `check.ran` with the run it replaces and the outcome `cut` (R3, R4, R7,
 * TD2 of resumable runs). `replaces` is null for the first current run of
 * a kind in its phase, and otherwise names the last current run by its
 * attempt and outcome: one that did not pass in a cut attempt, one that was
 * cut, or the first timeout of the kind in the current attempt. A cut run
 * exited, with a kill mark or with no result from its guard, and has no
 * result of its own.
 */
export const checkRanV3 = z.strictObject({
  ...checkRanV1.shape,
  phase: checkPhaseSchemaV6,
  outcome: z.enum(vocabularyV7.checkOutcomes),
  replaces: z.strictObject({ attempt: attemptNumber, outcome: z.enum(vocabularyV7.checkOutcomes) }).nullable(),
}).superRefine(refineCheckRan);

/** A file a write back found differing: what the tree held, frozen, and what the run expects there; null where nothing was, or is expected. */
const restoredFileSchemaV1 = z.strictObject({
  path: z.string().min(1),
  before: frozenFileSchema.nullable(),
  beforeSymlink: z.boolean(),
  expected: frozenFileSchema.nullable(),
  expectedSymlink: z.boolean(),
});

/**
 * A write back after a check that a kill cut short (R7, TD7 of resumable
 * runs): the phase and the attempt it is made in, the check by its kind
 * and the attempt it ran in, and each file the run expects that differed,
 * with what the tree held, frozen as evidence, and the state the run
 * expects. Recorded before the expected bytes are written, so a stop
 * between the two writes them again at the next start; an empty list says
 * nothing differed.
 */
export const treeRestoredV1 = z.strictObject({
  phase: checkPhaseSchemaV6,
  attempt: attemptNumber,
  check: z.strictObject({ kind: checkKindSchemaV3, attempt: attemptNumber }),
  files: z.array(restoredFileSchemaV1).max(2000),
}).refine((restored) => new Set(restored.files.map((file) => file.path)).size === restored.files.length, {
  message: 'each path is written back once',
  path: ['files'],
});
export type TreeRestored = z.infer<typeof treeRestoredV1>;

/** `worktree.checked` with the moment `restored`, the check of the tree after a write back (R7 of resumable runs). */
export const worktreeCheckedV6 = z.strictObject({
  ...worktreeCheckedV5.shape,
  moment: z.enum(vocabularyV7.worktreeMoments),
}).refine((check) => check.drifted === (check.files.length > 0 || check.head !== null), {
  message: 'drifted exactly when some file differs or HEAD moved',
  path: ['drifted'],
});

/**
 * `attempt.failed` with the faults `cut`, a worker a kill mark ended (R4
 * of resumable runs), and `limit`, a worker a limit of the provider
 * stopped (R14). Each uses an attempt but never degrades the unit, as a
 * lost worker does not. The fault `environment` stays as version 5
 * records it, in the fixes phase.
 */
export const attemptFailedV7 = z.strictObject({
  ...attemptFailedV6.shape,
  fault: z.enum(vocabularyV7.attemptFaults),
});

/**
 * A complete fix run that the run budget stopped, reopened (R11, TD8 of
 * resumable runs): each unit the budget left not attempted, a batch of the
 * fixes or the repair, by its phase and key, once each.
 */
export const fixReopenedV1 = z.strictObject({
  units: z.array(z.strictObject({ phase: z.enum(['fixes', 'repair']), key: unitKeySchema })).min(1),
}).refine((reopened) => new Set(reopened.units.map((unit) => `${unit.phase}:${unit.key}`)).size === reopened.units.length, {
  message: 'each unit is reopened once',
  path: ['units'],
});

/**
 * A series of commits `deep-review commit` is about to make (R9, TD6 of
 * resumable runs): what `commits.created` records after it, appended before
 * the branch moves, so a stop between the two leaves a series the next
 * command completes or drops.
 */
export const commitsPreparedV1 = commitsCreatedV1;
export type CommitsPrepared = z.infer<typeof commitsPreparedV1>;

/** A prepared series that the next command dropped, by the head it starts from and the head it would have made, since the branch did not move (R9 of resumable runs). */
export const commitsDroppedV1 = z.strictObject({
  from: commitId,
  to: commitId,
});
export type CommitsDropped = z.infer<typeof commitsDroppedV1>;

/**
 * The vocabulary version 8 of the review events records (R1, TD1 of the
 * documentation step): the nineteen phases, with `documentation` after
 * the fixes and before their checks, and the editing phases, with
 * `documentation`. Frozen here for the reason `reviewVocabularyV1` is: a
 * test holds it equal to today's vocabulary. The engine writes a version
 * over this vocabulary only for an event that names the documentation
 * phase or its unit (TD5), so a run configured before the step holds
 * none of them.
 */
export const reviewVocabularyV8 = {
  phases: [
    'survey',
    'triage', 'finders', 'deduplication', 'verification', 'sweep', 'sweep-deduplication', 'sweep-verification', 'merge-rank',
    'decision',
    'baseline-checks', 'fixes', 'documentation', 'checks', 'repair', 'repair-checks',
    'answer', 'answer-checks',
    'report',
  ],
  editingPhases: ['fixes', 'documentation', 'repair', 'answer'],
} as const;

const vocabularyV8 = reviewVocabularyV8;
const phaseSchemaV8 = z.enum(vocabularyV8.phases);
const editingPhaseSchemaV8 = z.enum(vocabularyV8.editingPhases);

/**
 * `review.configured` with the documentation step (TD4 of the
 * documentation step): version 6 unchanged. The version alone says that
 * the run has the step, as version 5 said it has the decision step.
 */
export const reviewConfiguredV7 = reviewConfiguredV6;
export type ReviewConfigurationV7 = z.infer<typeof reviewConfiguredV7>;

/** `phase.started` over the nineteen phases. */
export const phaseStartedV6 = z.strictObject({
  phase: phaseSchemaV8,
  attempt: z.number().int().min(1),
});

/** `phase.finished` over the nineteen phases, with the blocker codes of version 5. */
export const phaseFinishedV7 = z.strictObject({
  phase: phaseSchemaV8,
  attempt: z.number().int().min(1),
  outcome: z.enum(vocabularyV3.phaseOutcomes),
  blocker: blockerSchemaV5.nullable(),
}).refine((finish) => (finish.outcome === 'blocked') === (finish.blocker !== null), {
  message: 'a blocker is present exactly when the outcome is blocked',
  path: ['blocker'],
});

/** `worktree.checked` over the nineteen phases, with the moments of version 6. */
export const worktreeCheckedV7 = z.strictObject({
  ...worktreeCheckedV6.shape,
  phase: phaseSchemaV8,
}).refine((check) => check.drifted === (check.files.length > 0 || check.head !== null), {
  message: 'drifted exactly when some file differs or HEAD moved',
  path: ['drifted'],
});

/** `attempt.failed` over the nineteen phases, with the faults of version 7. */
export const attemptFailedV8 = z.strictObject({
  ...attemptFailedV7.shape,
  phase: phaseSchemaV8,
});

/** `worker.lost` over the nineteen phases. */
export const workerLostV6 = z.strictObject({
  workerId: z.uuid(),
  phase: phaseSchemaV8.nullable(),
  key: unitKeySchema.nullable(),
  reason: z.string().min(1).max(1000),
}).refine((lost) => (lost.phase === null) === (lost.key === null), {
  message: 'a lost worker names both its phase and its unit key, or neither',
  path: ['key'],
});

/** `report.written` over the nineteen phases: the statistics gain the documentation step's row. */
export const reportWrittenV6 = z.strictObject({
  report: artifactReferenceSchema,
  statistics: z.strictObject({
    phases: z.array(spendSchema.extend({ phase: phaseSchemaV8 })),
    total: spendSchema,
    budgetApplied: z.boolean(),
  }),
  patches: z.array(artifactReferenceSchema).max(2000),
});

/** `tree.revised` over the nineteen phases, so a revision of the documentation step can name its phase. */
export const treeRevisedV3 = z.strictObject({
  ...treeRevisedV2.shape,
  phase: phaseSchemaV8,
}).superRefine(refineRevision);
export type TreeRevised = z.infer<typeof treeRevisedV3>;

/** `fix.recorded` over the four editing phases, the documentation step among them, whose ids are its items. */
export const fixRecordedV3 = z.strictObject({
  ...fixRecordedV2.shape,
  phase: editingPhaseSchemaV8,
}).refine((recorded) => new Set(recorded.findings.map((finding) => finding.id)).size === recorded.findings.length, {
  message: 'each finding is answered once',
  path: ['findings'],
});
export type FixRecorded = z.infer<typeof fixRecordedV3>;

/** `unit.unattempted` over the four editing phases, so the documentation step's unit can be settled without an answer (R8 of the documentation step). */
export const unitUnattemptedV2 = z.strictObject({
  ...unitUnattemptedV1.shape,
  phase: editingPhaseSchemaV8,
});
export type UnitUnattempted = z.infer<typeof unitUnattemptedV2>;

/** `fix.reopened` that can list the documentation step's unit, which the run budget can leave not attempted (R8 of the documentation step). */
export const fixReopenedV2 = z.strictObject({
  units: z.array(z.strictObject({ phase: z.enum(['fixes', 'documentation', 'repair']), key: unitKeySchema })).min(1),
}).refine((reopened) => new Set(reopened.units.map((unit) => `${unit.phase}:${unit.key}`)).size === reopened.units.length, {
  message: 'each unit is reopened once',
  path: ['units'],
});
export type FixReopened = z.infer<typeof fixReopenedV2>;

/** The id of a documentation item: `doc-1` to `doc-n` for the documents, in the order of their first line, then `search`. */
export const documentationItemIdSchema = z.string().regex(/^(doc-[1-9][0-9]*|search)$/, 'a documentation item id is doc and a number from 1, or search');

/** The id of the item that answers for what the documentation step's own search finds. */
export const documentationSearchId = 'search';

/** One item of the documentation step's plan: a document the `drift` lines of the fixes name, with those lines, or the search. */
const documentationItemSchemaV1 = z.strictObject({
  /** `doc-1` to `doc-n` for the documents, then `search`. */
  id: documentationItemIdSchema,
  /** The path as the first `drift` line wrote it; null for `search`. */
  file: z.string().min(1).max(1000).nullable(),
  /** The repository path that `file` names, read as a reported path; null when the engine refuses it, and for `search`. */
  path: claimedPathSchema.nullable(),
  /** The lines the item holds, each with the batch that reported it; none for `search`. */
  drift: z.array(z.strictObject({ key: unitKeySchema, file: z.string().min(1), what: z.string().min(1) })),
});

/**
 * Hold a plan of the documentation step to its form (TD2, TD8 of the
 * documentation step): the document items first, numbered `doc-1`
 * upward, each with a file and a line or more, and the item `search`
 * last, with no file, no path and no line; no two items with one path.
 */
function refineDocumentationPlan(plan: { readonly items: readonly z.infer<typeof documentationItemSchemaV1>[] }, context: z.RefinementCtx): void {
  const last = plan.items.length - 1;
  plan.items.forEach((item, index) => {
    const expected = index === last ? documentationSearchId : `doc-${String(index + 1)}`;
    if (item.id !== expected) context.addIssue({ code: 'custom', message: `item ${String(index + 1)} is ${expected}: the documents from doc-1 in order, then search`, path: ['items', index, 'id'] });
    if (item.id === documentationSearchId && (item.file !== null || item.path !== null || item.drift.length > 0)) context.addIssue({ code: 'custom', message: 'the search names no file, no path and no line', path: ['items', index] });
    if (item.id !== documentationSearchId && (item.file === null || item.drift.length === 0)) context.addIssue({ code: 'custom', message: 'a document item has its file and a line or more', path: ['items', index] });
  });
  const paths = plan.items.flatMap((item) => (item.path === null ? [] : [item.path]));
  if (new Set(paths).size !== paths.length) context.addIssue({ code: 'custom', message: 'no two items have one path', path: ['items'] });
}

/**
 * The plan of the documentation step (R2, R5, TD2 of the documentation
 * step), recorded before its worker starts: each document the `drift`
 * lines of the fixes name, with its lines, then the search. The fold
 * holds it to the ledger: every `drift` line of the answers of the fixes,
 * once each, and no other.
 */
export const documentationPlannedV1 = z.strictObject({
  items: z.array(documentationItemSchemaV1).min(1),
}).superRefine(refineDocumentationPlan);
export type DocumentationPlanned = z.infer<typeof documentationPlannedV1>;
export type DocumentationItem = DocumentationPlanned['items'][number];

/**
 * Whether a documentation item is a document rather than the search: the
 * plan's form gives every document its file and the search none, so the
 * null file means the search and no other item.
 */
export function isDocumentItem(item: DocumentationItem): item is DocumentationItem & { readonly file: string } {
  return item.file !== null;
}

/**
 * The vocabulary version 9 of the review events records (R1, R2, TD1 of
 * the facts before a merge): the twenty phases, with `base-checks` after
 * the checks after the fixes and before the repair; the five check
 * phases, with `base-checks`; and the three readings of a comparison with
 * the base. Frozen here for the reason `reviewVocabularyV1` is: a test
 * holds it equal to today's vocabulary. The engine writes a version over
 * this vocabulary only for an event that names the phase or carries a
 * comparison (TD7), so a run configured before it holds none of them; and
 * the three reasons a run on the base is skipped for.
 */
export const reviewVocabularyV9 = {
  phases: [
    'survey',
    'triage', 'finders', 'deduplication', 'verification', 'sweep', 'sweep-deduplication', 'sweep-verification', 'merge-rank',
    'decision',
    'baseline-checks', 'fixes', 'documentation', 'checks', 'base-checks', 'repair', 'repair-checks',
    'answer', 'answer-checks',
    'report',
  ],
  checkPhases: ['baseline-checks', 'checks', 'base-checks', 'repair-checks', 'answer-checks'],
  baseReadings: ['same', 'adds', 'unknown'],
  baseSkipReasons: ['empty-tree', 'no-worktree', 'build-failed'],
} as const;

const vocabularyV9 = reviewVocabularyV9;
const phaseSchemaV9 = z.enum(vocabularyV9.phases);
const checkPhaseSchemaV9 = z.enum(vocabularyV9.checkPhases);

/**
 * `review.configured` with the checks on the base (TD8 of the facts before
 * a merge): version 7 unchanged. The version alone says that the run has
 * the phase `base-checks`, as version 7 said it has the documentation
 * step.
 */
export const reviewConfiguredV8 = reviewConfiguredV7;
export type ReviewConfigurationV8 = z.infer<typeof reviewConfiguredV8>;

/** `phase.started` over the twenty phases. */
export const phaseStartedV7 = z.strictObject({
  phase: phaseSchemaV9,
  attempt: z.number().int().min(1),
});

/** `phase.finished` over the twenty phases, with the blocker codes of version 5. */
export const phaseFinishedV8 = z.strictObject({
  phase: phaseSchemaV9,
  attempt: z.number().int().min(1),
  outcome: z.enum(vocabularyV3.phaseOutcomes),
  blocker: blockerSchemaV5.nullable(),
}).refine((finish) => (finish.outcome === 'blocked') === (finish.blocker !== null), {
  message: 'a blocker is present exactly when the outcome is blocked',
  path: ['blocker'],
});

/** `worktree.checked` over the twenty phases, with the moments of version 6. */
export const worktreeCheckedV8 = z.strictObject({
  ...worktreeCheckedV6.shape,
  phase: phaseSchemaV9,
}).refine((check) => check.drifted === (check.files.length > 0 || check.head !== null), {
  message: 'drifted exactly when some file differs or HEAD moved',
  path: ['drifted'],
});

/** `check.started` over the five check phases, so a run on the base has its start (R11 of the facts before a merge). */
export const checkStartedV2 = z.strictObject({
  ...checkStartedV1.shape,
  phase: checkPhaseSchemaV9,
});
export type CheckStarted = z.infer<typeof checkStartedV2>;

/**
 * `check.ran` over the five check phases, so a run on the base can name its
 * phase; there `replaces` can also name a `build` that passed in the
 * worktree of an earlier attempt, or was skipped in one that had none,
 * since each attempt makes its worktree anew (TD16 of the facts before a
 * merge). A skipped run on the base, and no other, records why as
 * `skipReason`, which its readers branch on; its `error` gives the words.
 */
export const checkRanV4 = z.strictObject({
  ...checkRanV3.shape,
  phase: checkPhaseSchemaV9,
  skipReason: z.enum(vocabularyV9.baseSkipReasons).nullable(),
}).superRefine((check, context) => {
  refineCheckRan(check, context);
  if ((check.skipReason !== null) !== (check.phase === 'base-checks' && check.outcome === 'skipped')) context.addIssue({ code: 'custom', message: 'a skipped run on the base alone records why as skipReason', path: ['skipReason'] });
});
/** A check's run as the fold holds it: a version 1 or 2 run reads as one that replaces nothing, and a run before version 4 as one with no `skipReason`. */
export type CheckRan = z.infer<typeof checkRanV4>;

/** The longest words of a comparison with the base: the cap the repair's schema gives them. */
export const comparisonWordsLengthV1 = 400;

/**
 * `fix.recorded` with the repair's comparison of each check that failed
 * or timed out on the base, once per kind (R2, TD6, TD13 of the facts
 * before a merge): its reading of the failures before the fixes, on the
 * change as submitted, against those on the base, with the worker's words
 * on why. Written only for the repair of a run with the phase
 * `base-checks`, its comparisons empty when it gave none; every other
 * answer keeps the version it is written at today (TD7).
 */
export const fixRecordedV4 = z.strictObject({
  ...fixRecordedV3.shape,
  comparisons: z.array(z.strictObject({
    kind: checkKindSchemaV3,
    reading: z.enum(vocabularyV9.baseReadings),
    words: z.string().min(1).max(comparisonWordsLengthV1),
  })),
}).refine((recorded) => new Set(recorded.findings.map((finding) => finding.id)).size === recorded.findings.length, {
  message: 'each finding is answered once',
  path: ['findings'],
});
/** An answer of an editing unit as the fold holds it: an answer recorded before version 4 reads as one with no comparison. */
export type FixRecordedV4 = z.infer<typeof fixRecordedV4>;
/** One comparison of the repair, of a check's failures before the fixes with those on the base. */
export type BaseComparison = FixRecordedV4['comparisons'][number];

/** `report.written` over the twenty phases: the statistics gain the row of the checks on the base. */
export const reportWrittenV7 = z.strictObject({
  report: artifactReferenceSchema,
  statistics: z.strictObject({
    phases: z.array(spendSchema.extend({ phase: phaseSchemaV9 })),
    total: spendSchema,
    budgetApplied: z.boolean(),
  }),
  patches: z.array(artifactReferenceSchema).max(2000),
});

/**
 * The vocabulary version 10 of the review events records (R2 of runs on
 * the record): the three bases of a verdict. Frozen here for the reason
 * `reviewVocabularyV1` is: a test holds it equal to today's vocabulary.
 */
export const reviewVocabularyV10 = {
  verdictBases: ['ran', 'traced', 'read'],
} as const;

const verdictBasisSchemaV10 = z.enum(reviewVocabularyV10.verdictBases);

/**
 * `review.configured` with runs on the record (TD6 of runs on the record):
 * version 8 unchanged. The version alone says that the run's verifiers
 * give each verdict its basis and cite the runs it rests on, and that its
 * editing workers may cite the runs of their validation.
 */
export const reviewConfiguredV9 = reviewConfiguredV8;
export type ReviewConfigurationV9 = z.infer<typeof reviewConfiguredV9>;

/**
 * The caps on what a worker cites of a run (R3 of runs on the record): the
 * longest command, the longest printed line and how many, the longest
 * probe path, which a probe's base name is held to too, and how many runs
 * a verdict and a validation entry may cite. The answer schemas of the
 * workers that cite runs take their caps from these.
 */
export const citedRunLimitsV1 = { command: 2000, line: 300, lines: 5, probe: 400, runsPerVerdict: 3, runsPerEntry: 4 } as const;

/** A cited probe as the engine froze it from the worker's scratch directory (R5, TD8 of runs on the record): its blob, and its base name. */
const frozenProbeSchemaV1 = z.strictObject({ blob: artifactReferenceSchema, name: z.string().min(1).max(citedRunLimitsV1.probe) });

/** What a cited run gives as its worker cited it: the command, the lines it printed that show the result, and the probe, frozen, or null when it named none. */
const citedRunFieldsV1 = {
  command: z.string().min(1).max(citedRunLimitsV1.command),
  printed: z.array(z.string().min(1).max(citedRunLimitsV1.line)).min(1).max(citedRunLimitsV1.lines),
  probe: frozenProbeSchemaV1.nullable(),
};

/** Where the engine found a cited run in its worker's record: its place, from 1, and its exit code when the record gives one. */
const foundRunFieldsV1 = { at: z.number().int(), exitCode: z.number().int().nullable() };

/**
 * `verdicts.recorded` with the basis of each verdict and the runs it
 * cites, each found in the verifier's record (R2, R4, R5 of runs on the
 * record): written for each answer of a verification unit of a run
 * configured at `review.configured@9`, and for no other (TD7). The fold
 * holds a verdict whose basis is `ran` to at least one run and one of
 * another basis to none, and each run's place to at least 1, as
 * `checkVerdicts` and the lookup hold the answer.
 */
export const verdictsRecordedV2 = z.strictObject({
  phase: verificationPhaseSchema,
  groupId: groupIdSchema,
  workerId: z.uuid(),
  verdicts: z.array(z.strictObject({
    id: candidateIdSchema,
    verdict: verdictSchema,
    evidence: z.string().min(1).max(1000),
    basis: verdictBasisSchemaV10,
    runs: z.array(z.strictObject({ ...citedRunFieldsV1, ...foundRunFieldsV1 })).max(citedRunLimitsV1.runsPerVerdict),
  })).min(1),
});
export type VerdictsRecordedV2 = z.infer<typeof verdictsRecordedV2>;
/** One run a recorded verdict cites, found in its verifier's record. */
export type VerdictRun = VerdictsRecordedV2['verdicts'][number]['runs'][number];

/** One run a validation entry cites, with where the engine found it in the editing worker's record, or null when it did not (R7, PD4 of runs on the record). */
const validationRunSchemaV1 = z.strictObject({ ...citedRunFieldsV1, found: z.strictObject(foundRunFieldsV1).nullable() });

/** A finding as an editing worker answered it, each validation entry with the runs it cites, at most four (R7 of runs on the record). */
export const fixedFindingSchemaV2 = z.strictObject({
  ...fixedFindingSchema.shape,
  validation: z.array(z.strictObject({ ...fixedFindingSchema.shape.validation.element.shape, runs: z.array(validationRunSchemaV1).max(citedRunLimitsV1.runsPerEntry) })).max(20),
});
export type FixedFindingV2 = z.infer<typeof fixedFindingSchemaV2>;
/** One validation entry of a finding as the fold holds it: an entry recorded before `fix.recorded@5` reads as one that cites no run. */
export type ValidationEntry = FixedFindingV2['validation'][number];
/** One run a validation entry cites. */
export type ValidationRun = ValidationEntry['runs'][number];

/**
 * `fix.recorded` with the runs each validation entry cites, and whether
 * the engine found each in the worker's record (R7, PD4 of runs on the
 * record): version 4 with those entries. Written only for an answer of a
 * run configured at `review.configured@9` one of whose entries cites a
 * run; every other answer keeps the version it is written at today (TD7).
 */
export const fixRecordedV5 = z.strictObject({
  ...fixRecordedV4.shape,
  findings: z.array(fixedFindingSchemaV2),
}).refine((recorded) => new Set(recorded.findings.map((finding) => finding.id)).size === recorded.findings.length, {
  message: 'each finding is answered once',
  path: ['findings'],
});
/** An answer of an editing unit as the fold holds it: one recorded before version 4 reads as one with no comparison, and before version 5 as one whose entries cite no run. */
export type FixRecordedV5 = z.infer<typeof fixRecordedV5>;

/**
 * The vocabulary version 11 of the review events records (R10, R13, R18,
 * R19 of the review on the pull request): the twenty-one phases, with
 * `explanation` right after the decision; the parts of the writer's
 * answer the engine can drop; where a posted review puts a finding and
 * why; and why a publication was not posted. Frozen here for the reason
 * `reviewVocabularyV1` is: a test holds it equal to today's vocabulary.
 * The engine writes a version over these phases only for an event that
 * names the explanation (TD8), so a run that does not explain its review
 * holds none of them.
 */
export const reviewVocabularyV11 = {
  phases: [
    'survey',
    'triage', 'finders', 'deduplication', 'verification', 'sweep', 'sweep-deduplication', 'sweep-verification', 'merge-rank',
    'decision',
    'explanation',
    'baseline-checks', 'fixes', 'documentation', 'checks', 'base-checks', 'repair', 'repair-checks',
    'answer', 'answer-checks',
    'report',
  ],
  explanationParts: ['conclusion', 'account', 'finding'],
  findingPlaces: ['line', 'body'],
  placeReasons: ['on-the-diff', 'left', 'outside-the-diff', 'no-patch', 'no-place'],
  publicationDropReasons: ['refused', 'not-found'],
} as const;

const vocabularyV11 = reviewVocabularyV11;
const phaseSchemaV11 = z.enum(vocabularyV11.phases);

/** `phase.started` over the twenty-one phases. */
export const phaseStartedV8 = z.strictObject({
  phase: phaseSchemaV11,
  attempt: z.number().int().min(1),
});
export type PhaseStarted = z.infer<typeof phaseStartedV9>;

/** `phase.finished` over the twenty-one phases, with the blocker codes of version 5. */
export const phaseFinishedV9 = z.strictObject({
  phase: phaseSchemaV11,
  attempt: z.number().int().min(1),
  outcome: z.enum(vocabularyV3.phaseOutcomes),
  blocker: blockerSchemaV5.nullable(),
}).refine((finish) => (finish.outcome === 'blocked') === (finish.blocker !== null), {
  message: 'a blocker is present exactly when the outcome is blocked',
  path: ['blocker'],
});
export type PhaseFinished = z.infer<typeof phaseFinishedV10>;

/** `worktree.checked` over the twenty-one phases, with the moments of version 6. */
export const worktreeCheckedV9 = z.strictObject({
  ...worktreeCheckedV6.shape,
  phase: phaseSchemaV11,
}).refine((check) => check.drifted === (check.files.length > 0 || check.head !== null), {
  message: 'drifted exactly when some file differs or HEAD moved',
  path: ['drifted'],
});
/** A worktree check as the fold holds it, whichever version recorded it. */
export type WorktreeCheckV9 = z.infer<typeof worktreeCheckedV10>;

/** `attempt.failed` over the twenty-one phases, with the faults of version 7, so a failed attempt of the writer can name its phase. */
export const attemptFailedV9 = z.strictObject({
  ...attemptFailedV7.shape,
  phase: phaseSchemaV11,
});
export type AttemptFailed = z.infer<typeof attemptFailedV10>;

/** `worker.lost` over the twenty-one phases, so a writer lost with its engine can name its unit. */
export const workerLostV7 = z.strictObject({
  workerId: z.uuid(),
  phase: phaseSchemaV11.nullable(),
  key: unitKeySchema.nullable(),
  reason: z.string().min(1).max(1000),
}).refine((lost) => (lost.phase === null) === (lost.key === null), {
  message: 'a lost worker names both its phase and its unit key, or neither',
  path: ['key'],
});
export type WorkerLost = z.infer<typeof workerLostV8>;

/** `report.written` over the twenty-one phases: the statistics gain the row of the explanation. */
export const reportWrittenV8 = z.strictObject({
  report: artifactReferenceSchema,
  statistics: z.strictObject({
    phases: z.array(spendSchema.extend({ phase: phaseSchemaV11 })),
    total: spendSchema,
    budgetApplied: z.boolean(),
  }),
  patches: z.array(artifactReferenceSchema).max(2000),
});
/** The report as the fold holds it: version 1 reads as a report with no patch. */
export type ReportWritten = z.infer<typeof reportWrittenV9>;

/** A host as GitHub's URL of a pull request names it, with a port when it has one. */
const githubHostSchemaV1 = z.string().max(253).regex(/^[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?(?::[0-9]{1,5})?$/, 'a host is a name with an optional port');

/** An owner or a repository as GitHub spells it. */
const githubNameSchemaV1 = z.string().max(100).regex(/^[A-Za-z0-9_.-]+$/, 'an owner or a repository is letters, digits, dots, dashes and underscores').refine((name) => name !== '.' && name !== '..', 'an owner or a repository is not . or ..');

/** A pull request where it lives (R3 of the review on the pull request): its host, owner, repository and number. */
const pullRequestTargetSchemaV1 = z.strictObject({
  host: githubHostSchemaV1,
  owner: githubNameSchemaV1,
  repository: githubNameSchemaV1,
  number: z.number().int().min(1),
});

/** A URL that GitHub gave: of a pull request, a review or a comment. */
const githubUrlSchemaV1 = z.url({ protocol: /^https?$/ }).max(2000);

/**
 * A scope request with the pull request that named it (R1, R3, TD2 of the
 * review on the pull request): its number, and `<host>/<owner>/<repo>`
 * when a URL named it, else null. Optional as `ref` and `range` are: only
 * a request of a pull request holds it, which the fold holds a version 3
 * capture to.
 */
export const scopeRequestSchemaV3 = z.strictObject({
  ...scopeRequestSchemaV2.shape,
  pullRequest: z.strictObject({
    number: z.number().int().min(1),
    repository: z.string().max(1000).regex(/^[^/\s]+\/[^/\s]+\/[^/\s]+$/, 'a repository is <host>/<owner>/<repo>').nullable(),
  }).optional(),
});

/**
 * The pull request as GitHub gave it at the capture (R3 of the review on
 * the pull request): where it lives, its URL, the name of its base branch
 * and its title, and its body frozen in the evidence store, or null for an
 * empty body. GitHub is read once, at the capture.
 */
const pullRequestFactsSchemaV1 = z.strictObject({
  ...pullRequestTargetSchemaV1.shape,
  url: githubUrlSchemaV1,
  baseRef: z.string().min(1).max(1000),
  title: z.string().min(1).max(recordedTextLengthV1),
  body: artifactReferenceSchema.nullable(),
});
export type PullRequestFacts = z.infer<typeof pullRequestFactsSchemaV1>;

/**
 * `scope.captured` of a pull request (R2, R3, TD2, TD3 of the review on
 * the pull request): version 2 with the pull request in the request and
 * its facts beside the change. The change is a range from GitHub's merge
 * base to `HEAD`, so the mode is `range`, which the fold holds it to.
 * Only a capture of a pull request records this version.
 */
export const scopeCapturedV3 = scopeCapturedV2.safeExtend({
  request: scopeRequestSchemaV3,
  pullRequest: pullRequestFactsSchemaV1,
});
export type ScopeCapturedV3 = z.infer<typeof scopeCapturedV3>;
/**
 * The captured change as the fold holds it: a version 1 capture reads as
 * one with no pattern and nothing left out, and a capture before version
 * 3 as one with no pull request.
 */
export type ScopeState = Omit<ScopeCapturedV3, 'pullRequest'> & { readonly pullRequest: PullRequestFacts | null };

/**
 * The settings version 2 of the record holds (R15, R20 of the review on
 * the pull request): version 1's names, with the language of the review
 * and the executable of `gh` and its arguments, in the registry's order.
 * Frozen here for the reason `recordedSettingsV1` is: a test holds it
 * equal to the settings registry. The layers, the file layers and the
 * values of `scope.default` stay version 1's.
 */
export const recordedSettingsV2 = {
  names: [
    'review.base', 'review.language', 'scope.default', 'scope.exclude',
    'checks.build', 'checks.typecheck', 'checks.lint', 'checks.test', 'checks.timeout_minutes',
    'tools.path', 'conventions.user_rules', 'budget.usd', 'run.concurrency',
    'runtimes.claude.strong', 'runtimes.claude.fast', 'runtimes.claude.executable', 'runtimes.claude.args',
    'runtimes.codex.strong', 'runtimes.codex.fast', 'runtimes.codex.executable', 'runtimes.codex.args', 'runtimes.codex.windows_sandbox',
    'github.executable', 'github.args',
  ],
} as const;

const settingNameSchemaV2 = z.enum(recordedSettingsV2.names);

/** A language tag, as `review.language` takes one: a language, then any subtags, such as `en`, `ko` or `pt-BR`. */
export const languageTagSchemaV1 = z.string().max(35).regex(/^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$/, 'a language tag, such as en, ko or pt-BR');

/**
 * Version 2 of the record of the settings (R15, R20 of the review on the
 * pull request): version 1's, with the values of the three settings it
 * adds, which no field of the configuration holds, and their names among
 * the layers and the repository values not followed. Only a read-only run
 * of a pull request records it, at `review.configured@10`; every other
 * run, and the fix side of `fix.pinned@2`, records version 1.
 */
export const settingsRecordedV2 = z.strictObject({
  files: settingsSourcesShapeV1.files,
  repository: settingsSourcesShapeV1.repository,
  values: z.strictObject({
    ...settingsRecordedV1.shape.values.shape,
    'review.language': languageTagSchemaV1,
    'github.executable': settingTextSchemaV1,
    'github.args': z.array(z.string().max(1000)).max(64),
  }),
  layers: z.partialRecord(settingNameSchemaV2, settingLayerSchemaV1),
  notFollowed: z.array(z.strictObject({ name: settingNameSchemaV2, repository: z.json(), value: z.json(), layer: settingLayerSchemaV1 })).max(recordedSettingsV2.names.length),
  ignored: settingsSourcesShapeV1.ignored,
}).superRefine(refineSources);
export type SettingsRecordedV2 = z.infer<typeof settingsRecordedV2>;

/**
 * `review.configured` of a read-only run of a pull request (TD8, R20 of
 * the review on the pull request): version 9 with its settings recorded
 * at version 2 of the record. The version alone says that the run plans
 * `explanation` right after the decision; every other run records version
 * 9. The fold refuses one that fixes, or whose scope has no pull request.
 */
export const reviewConfiguredV10 = z.strictObject({
  ...reviewConfiguredV4.shape,
  settings: settingsRecordedV2,
}).superRefine(refineRecordedConfiguration);
export type ReviewConfigurationV10 = z.infer<typeof reviewConfiguredV10>;

/** The failures of the checks of a dropped part, as the engine words them. */
const partFailuresSchemaV1 = z.array(recordedTextSchema).min(1).max(100);

/**
 * A part of the writer's answer that no answer passed (R19, TD9 of the
 * review on the pull request), with the failures of its checks: the
 * conclusion, the account of the pull request, or the explanation of one
 * finding.
 */
const droppedPartSchemaV1 = z.discriminatedUnion('part', [
  z.strictObject({ part: z.literal(vocabularyV11.explanationParts[0]), failures: partFailuresSchemaV1 }),
  z.strictObject({ part: z.literal(vocabularyV11.explanationParts[1]), failures: partFailuresSchemaV1 }),
  z.strictObject({ part: z.literal(vocabularyV11.explanationParts[2]), finding: candidateIdSchema, failures: partFailuresSchemaV1 }),
]);
export type DroppedPartV1 = z.infer<typeof droppedPartSchemaV1>;

/** What an explanation records beside its dropped parts, whichever version records it. */
interface ExplanationFields {
  readonly workerId: string | null;
  readonly answer: z.infer<typeof artifactReferenceSchema> | null;
  readonly dropped: readonly { readonly part: string; readonly finding?: string }[];
  readonly unexplained: readonly string[];
}

/** A dropped part as one text: its kind, with the id of its finding for a part of one finding, as `finding <id>` for the explanation of a finding. */
const partName = (part: ExplanationFields['dropped'][number]): string => (part.finding === undefined ? part.part : `${part.part} ${part.finding}`);

/**
 * The rules every version of an explanation keeps: each part dropped
 * once, each finding marked unexplained once and not dropped too, an
 * explanation with no answer dropping each part of `unanswered`, which
 * `words` names, and a writer that completed the unit with its answer
 * frozen.
 */
const refineExplanation = (unanswered: readonly string[], words: string) => (recorded: ExplanationFields, context: z.RefinementCtx): void => {
  const dropped = recorded.dropped.map(partName);
  if (new Set(dropped).size !== dropped.length) context.addIssue({ code: 'custom', message: 'each part is dropped once', path: ['dropped'] });
  if (new Set(recorded.unexplained).size !== recorded.unexplained.length) context.addIssue({ code: 'custom', message: 'each finding is marked unexplained once', path: ['unexplained'] });
  if (recorded.unexplained.some((id) => dropped.includes(`finding ${id}`))) context.addIssue({ code: 'custom', message: 'a finding is dropped or marked unexplained, not both', path: ['unexplained'] });
  if (recorded.answer === null && !unanswered.every((part) => dropped.includes(part))) context.addIssue({ code: 'custom', message: `an explanation with no answer drops ${words}`, path: ['dropped'] });
  if (recorded.workerId !== null && recorded.answer === null) context.addIssue({ code: 'custom', message: 'a writer that completed the unit has its answer frozen', path: ['answer'] });
};

/**
 * The writer's explanation (R18, R19, TD9 of the review on the pull
 * request), recorded once the engine checked it: the writer whose answer
 * completed the unit, or null when the phase degraded without one; the
 * answer frozen in the evidence store, whose shape is the writer's output
 * schema's, or null when no answer passed any part; each part that no
 * answer passed, with its failures; and the findings the writer marked
 * unexplained, which the review gives in the ledger's words with the mark.
 * The fold holds it to a run configured at `review.configured@10`, once.
 */
export const explanationRecordedV1 = z.strictObject({
  workerId: z.uuid().nullable(),
  answer: artifactReferenceSchema.nullable(),
  dropped: z.array(droppedPartSchemaV1).max(2002),
  unexplained: z.array(candidateIdSchema).max(2000),
}).superRefine(refineExplanation(['conclusion', 'account'], 'its conclusion and its account'));
export type ExplanationRecordedV1 = z.infer<typeof explanationRecordedV1>;

/**
 * The vocabulary version 12 of the review events records (R7, R13, TD1,
 * TD2 of the review that reads as a report): what keeps a verdict from
 * CONFIRMED, a fact its verifier could not settle or a choice that
 * remains; and the parts of the writer's answer the engine can drop,
 * which lose the account of the pull request and gain the areas of the
 * major findings and the lines of the refuted candidates. Frozen here for
 * the reason `reviewVocabularyV1` is: a test holds it equal to today's
 * vocabulary.
 */
export const reviewVocabularyV12 = {
  unconfirmedKinds: ['fact', 'choice'],
  explanationParts: ['conclusion', 'areas', 'refuted', 'finding'],
} as const;

const vocabularyV12 = reviewVocabularyV12;

/**
 * `review.configured` of a read-only run of a pull request whose review
 * reads as a report (TD1, TD2 of the review that reads as a report):
 * version 10 unchanged. The version alone says that the run's verifiers
 * give why a verdict is PLAUSIBLE and the choice they leave to the author
 * (`verdicts.recorded@3`), and that its writer gives the areas, a kind
 * for each minor finding, how each finding was checked and a line for
 * each refuted candidate, and no account (`explanation.recorded@2`). A
 * run of a pull request an earlier engine configured at version 10 keeps
 * its answers as they were, also when this engine resumes it.
 */
export const reviewConfiguredV11 = reviewConfiguredV10;
export type ReviewConfigurationV11 = ReviewConfigurationV10;

/** The longest note a verifier gives beside its evidence line: what is not settled, or the choice it leaves to the author. */
export const verifierNoteLengthV1 = 400;

const verifierNoteSchemaV1 = z.string().min(1).max(verifierNoteLengthV1);

/** What keeps a PLAUSIBLE verdict from CONFIRMED, as its verifier names it in a sentence (R7 of the review that reads as a report): a fact it could not settle, or a choice that remains. */
const unconfirmedSchemaV1 = z.strictObject({ kind: z.enum(vocabularyV12.unconfirmedKinds), text: verifierNoteSchemaV1 });
export type Unconfirmed = z.infer<typeof unconfirmedSchemaV1>;

/**
 * `verdicts.recorded` with why a verdict is PLAUSIBLE and the choice its
 * verifier leaves to the author (R7, R9, TD1 of the review that reads as a
 * report): version 2 with, on each verdict, `unconfirmed`, and
 * `authorChoice`, the choice between two behaviors that the code leaves
 * open, or null. Written for each answer of a verification unit of a run
 * configured at `review.configured@11`, and for no other. The fold holds a
 * PLAUSIBLE verdict to an `unconfirmed` and every other verdict to none,
 * as `checkVerdicts` holds the answer.
 */
export const verdictsRecordedV3 = z.strictObject({
  ...verdictsRecordedV2.shape,
  verdicts: z.array(z.strictObject({
    ...verdictsRecordedV2.shape.verdicts.element.shape,
    unconfirmed: unconfirmedSchemaV1.nullable(),
    authorChoice: verifierNoteSchemaV1.nullable(),
  })).min(1),
});
export type VerdictsRecordedV3 = z.infer<typeof verdictsRecordedV3>;

/**
 * A part of the writer's answer that no answer passed, as version 2 of
 * the explanation names it (R4, R11, TD2 of the review that reads as a
 * report): the conclusion, the areas of the major findings, the lines of
 * the refuted candidates, or the explanation of one finding.
 */
const droppedPartSchemaV2 = z.discriminatedUnion('part', [
  z.strictObject({ part: z.literal(vocabularyV12.explanationParts[0]), failures: partFailuresSchemaV1 }),
  z.strictObject({ part: z.literal(vocabularyV12.explanationParts[1]), failures: partFailuresSchemaV1 }),
  z.strictObject({ part: z.literal(vocabularyV12.explanationParts[2]), failures: partFailuresSchemaV1 }),
  z.strictObject({ part: z.literal(vocabularyV12.explanationParts[3]), finding: candidateIdSchema, failures: partFailuresSchemaV1 }),
]);
export type DroppedPartV2 = z.infer<typeof droppedPartSchemaV2>;
/** A dropped part as the fold holds it, of any version: version 1 can drop the account, version 2 the areas and the refuted lines, version 3 also the core of the change and the sentences of the conditions, version 4 also the findings left as is and what the review did not examine, version 5 also what is at stake in the change, and version 6 also a piece of the short texts. */
export type DroppedPart = DroppedPartV1 | DroppedPartV2 | DroppedPartV3 | DroppedPartV4 | DroppedPartV5 | DroppedPartV6;

/**
 * The writer's explanation of a run configured at `review.configured@11`
 * (R4, R10, R11, R13, TD2 of the review that reads as a report): version
 * 1's fields, its answer frozen in the shape of the writer's second
 * answer, which has the areas and the refuted lines and no account, and
 * its dropped parts named by version 2. The fold holds it to such a run,
 * once, and every run configured before it to version 1.
 */
export const explanationRecordedV2 = z.strictObject({
  workerId: z.uuid().nullable(),
  answer: artifactReferenceSchema.nullable(),
  dropped: z.array(droppedPartSchemaV2).max(2003),
  unexplained: z.array(candidateIdSchema).max(2000),
}).superRefine(refineExplanation(['conclusion', 'areas', 'refuted'], 'its conclusion, its areas and its refuted lines'));
export type ExplanationRecordedV2 = z.infer<typeof explanationRecordedV2>;

/**
 * The explanation as the fold holds it: the payload of any version, with
 * the version its event was written at, which says the shape of its
 * frozen answer (`recordedAnswerOf`).
 */
export interface ExplanationRecorded extends Omit<ExplanationRecordedV2, 'dropped'> {
  readonly version: 1 | 2 | 3 | 4 | 5 | 6;
  readonly dropped: readonly DroppedPart[];
  /** The failures of the language that stay in the kept short texts, which only version 6 records (M5 of the review that gives requests). */
  readonly language?: readonly LanguageFailure[];
}

/**
 * The marker of a publication (TD5 of the review on the pull request):
 * `deep-review publication <run id> <serial>`, the serial counting the
 * prepared publications of the run from 1. The body of the review carries
 * it on its last line, and a settle looks for it there.
 */
const publicationMarkerSchemaV1 = z.string().max(200).regex(/^deep-review publication \S+ [1-9][0-9]*$/, 'a marker is deep-review publication, the run id and a serial from 1');

/**
 * A publication, recorded before its post (R13, TD5 of the review on the
 * pull request): its marker; the pull request it goes to; the commit the
 * review is made on; the JSON body of the post, frozen; the place of each
 * finding, with the reason, a comment on its line exactly when its line
 * is on the diff; and how many secrets the cleaning replaced, and no
 * value of one. The fold holds it to the run's pull request and head.
 */
const publishPreparedShapeV1 = {
  marker: publicationMarkerSchemaV1,
  target: pullRequestTargetSchemaV1,
  commit: commitId,
  payload: artifactReferenceSchema,
  places: z.array(z.strictObject({
    finding: candidateIdSchema,
    place: z.enum(vocabularyV11.findingPlaces),
    reason: z.enum(vocabularyV11.placeReasons),
  })).max(2000),
  secrets: z.number().int().nonnegative(),
};

/** The places of a publication, as the rules of each version read them. */
interface PlacedFindings {
  readonly places: readonly { readonly finding: string; readonly place: string; readonly reason: string }[];
}

/** The rules of the places of a publication, which versions 1 to 4 of `publish.prepared` keep: each finding has one place, on its line exactly when its line is on the diff. Version 5 keeps `refinePlacesV5` instead, which also lets a minor finding whose line is on the diff take the place `minor-list` or `not-in-the-review`. */
function refinePlaces(prepared: PlacedFindings, context: z.RefinementCtx): void {
  const findings = prepared.places.map((place) => place.finding);
  if (new Set(findings).size !== findings.length) context.addIssue({ code: 'custom', message: 'each finding has one place', path: ['places'] });
  prepared.places.forEach((place, index) => {
    if ((place.place === 'line') !== (place.reason === 'on-the-diff')) context.addIssue({ code: 'custom', message: 'a finding goes on its line exactly when its line is on the diff', path: ['places', index] });
  });
}

export const publishPreparedV1 = z.strictObject(publishPreparedShapeV1).superRefine(refinePlaces);
export type PublishPreparedV1 = z.infer<typeof publishPreparedV1>;

/** What GitHub made, a review or a comment of one: its id and its URL. */
const githubItemSchemaV1 = z.strictObject({ id: z.number().int().min(1), url: githubUrlSchemaV1 });

/**
 * A publication GitHub made (R13 of the review on the pull request): its
 * marker, the review, and the comment of each finding, matched by the
 * marker on its last line. The fold holds it to the open publication of
 * its marker, and each comment to a finding it put on a line.
 */
const publishPostedShapeV1 = {
  marker: publicationMarkerSchemaV1,
  review: githubItemSchemaV1,
  comments: z.array(z.strictObject({ finding: candidateIdSchema, comment: githubItemSchemaV1 })).max(2000),
};
const eachFindingOneComment = (posted: { readonly comments: readonly { readonly finding: string }[] }): boolean => new Set(posted.comments.map((comment) => comment.finding)).size === posted.comments.length;

export const publishPostedV1 = z.strictObject(publishPostedShapeV1).refine(eachFindingOneComment, {
  message: 'each finding has one comment',
  path: ['comments'],
});
export type PublishPostedV1 = z.infer<typeof publishPostedV1>;

/**
 * A publication not posted (R13 of the review on the pull request), by
 * its marker: GitHub refused the post, with its status, a 4xx, and its
 * message; or the settle of a publication a stop left open found no
 * review that carries the marker. The fold holds it to the open
 * publication of its marker, and the run can prepare another.
 */
export const publishDroppedV1 = z.discriminatedUnion('reason', [
  z.strictObject({ marker: publicationMarkerSchemaV1, reason: z.literal(vocabularyV11.publicationDropReasons[0]), status: z.number().int().min(400).max(499), message: recordedTextSchema }),
  z.strictObject({ marker: publicationMarkerSchemaV1, reason: z.literal(vocabularyV11.publicationDropReasons[1]) }),
]);
export type PublishDropped = z.infer<typeof publishDroppedV1>;

/**
 * The vocabulary version 13 of the review events records, and version 2
 * of the decisions (R2, R3, TD4 of the settled choice): why a finding is
 * left, with `settled`, and the step that settles a choice a decision
 * makes. Frozen here for the reason `reviewVocabularyV1` is: a test holds
 * it equal to today's vocabulary.
 */
export const reviewVocabularyV13 = {
  leaveReasons: ['outside-change-not-regression', 'superseded', 'intended', 'settled'],
  settleSteps: ['intent', 'contract', 'before', 'kept', 'shape', 'scope', 'none'],
} as const;

const vocabularyV13 = reviewVocabularyV13;
type SettleStepV13 = (typeof vocabularyV13.settleSteps)[number];
type LeaveReasonV13 = (typeof vocabularyV13.leaveReasons)[number];

/**
 * A choice a decision settles (R2, PD9 of the settled choice): the
 * candidates of the finding whose verifiers named the choice it answers,
 * none for a choice no verifier named; the choice in one sentence, the
 * step that settles it, and the source that step rests on, each sentence
 * in plain words for a reader of the review.
 */
const settledChoiceSchemaV1 = z.strictObject({ for: z.array(candidateIdSchema), choice: decisionText(400), by: z.enum(vocabularyV13.settleSteps), source: decisionText(400) });
export type SettledChoice = z.infer<typeof settledChoiceSchemaV1>;

/** Whether a decision carries a settled choice: it must, it may, or it must not. */
export type SettlementNeed = 'required' | 'optional' | 'refused';

/**
 * What a decision of one case may hold of a settled choice (R2, PD9 of
 * the settled choice): whether it settles the choice of each candidate
 * whose verifier named one for the author, and whether it settles one
 * when no verifier of the finding named any; the steps that may settle
 * it, and those that at least one of its entries must name when it
 * carries any, null when any of the steps will do (OQ3 of the settled
 * choice); what the case is in a sentence, and, for a case that never
 * carries one, why.
 */
export interface SettlementRule {
  readonly named: SettlementNeed;
  readonly unnamed: SettlementNeed;
  readonly steps: readonly SettleStepV13[];
  readonly restsOn: readonly SettleStepV13[] | null;
  readonly what: string;
  readonly why: string | null;
}

/** The cases a settlement rule is kept for: a fix, with no departure or with one; a leave, by its reason; and an ask. */
export type SettlementCase = 'fix' | 'fix-departing' | LeaveReasonV13 | 'ask';

/**
 * The rules of the settled choice, one per case, which version 2 of the
 * decisions is held to by the decider's check and by the fold alike (R2,
 * TD3, PD9 of the settled choice). `named: 'required'` asks an entry of
 * `settled` for the choice of each candidate whose verifier named one,
 * and `unnamed: 'required'` at least one entry when no verifier of the
 * finding named any. A fix may settle a choice by any step, and
 * one with no departure must when its verifier named a choice, since the
 * departure is the record of a departing one. A leave as `intended` rests
 * on what the repository states, so at least one entry is by the intent
 * or the contract, and the others may be shapes the rule for shapes keeps
 * on the same finding (OQ3 of the settled choice); one as `settled` is a
 * choice between two shapes only a maintainer would see, with nothing
 * stated, so it always settles one, by the rule for shapes alone; one as
 * `superseded` settles the choice its superseding fix makes, by any step
 * but the behavior before the change, which only an edit of this finding
 * restores. A leave outside the change is not acted on, and the question
 * of an ask is the record of its choice, so neither carries one. Frozen
 * with the event: an older ledger must always fold, so a new rule is a new
 * version of the decisions.
 */
export const settlementRulesV1: Readonly<Record<SettlementCase, SettlementRule>> = {
  fix: { named: 'required', unnamed: 'optional', steps: vocabularyV13.settleSteps, restsOn: null, what: 'a fix with no departure', why: null },
  'fix-departing': { named: 'optional', unnamed: 'optional', steps: vocabularyV13.settleSteps, restsOn: null, what: 'a fix that departs from a rule', why: null },
  intended: { named: 'required', unnamed: 'optional', steps: ['intent', 'contract', 'shape'], restsOn: ['intent', 'contract'], what: 'a leave as intended', why: null },
  settled: { named: 'required', unnamed: 'required', steps: ['shape'], restsOn: null, what: 'a leave as settled', why: null },
  superseded: { named: 'required', unnamed: 'optional', steps: ['intent', 'contract', 'kept', 'shape', 'scope', 'none'], restsOn: null, what: 'a leave as superseded', why: null },
  'outside-change-not-regression': { named: 'refused', unnamed: 'refused', steps: [], restsOn: null, what: 'a leave as outside-change-not-regression', why: 'deep-review does not act on such a finding' },
  ask: { named: 'refused', unnamed: 'refused', steps: [], restsOn: null, what: 'an ask', why: 'its question is the record of the choice' },
};

/** A decision as the rules of the settled choice read it, the decider's answer and the ledger's alike. */
interface SettlementFacts {
  readonly decision: 'fix' | 'leave' | 'ask';
  readonly departure: object | null;
  readonly leave: { readonly reason: LeaveReasonV13 } | null;
  readonly settled: readonly { readonly for: readonly string[]; readonly choice: string; readonly by: SettleStepV13; readonly source: string }[];
}

/** Whether a text of a settled choice says nothing once its whitespace and periods are set aside, which its schema's minimum length does not catch. */
const blankText = (text: string): boolean => /^[.\s]*$/.test(text);

/**
 * Whether the basis of an origin says nothing once its whitespace, periods
 * and Unicode format characters are set aside: as `blankText`, but a basis
 * of only zero-width characters such as U+200B and U+2060, which `\s` does
 * not cover, is blank too. `blankText` stays as it is, since the settled
 * choices of `decisions.recorded@2` are frozen with it.
 */
const blankOriginText = (text: string): boolean => /^[.\s\p{Cf}]*$/u.test(text);

/**
 * A candidate of a finding as the rules of the settled choice read it,
 * and as the review shows its choice (PD9 of the settled choice): its id,
 * and the choice its verifier left to the author, null when it named
 * none, which every verdict before version 3 is.
 */
export interface CandidateChoice {
  readonly id: string;
  readonly choice: string | null;
}

/** The case of the rules of the settled choice a decision is. */
export function settlementCaseOf(decision: Omit<SettlementFacts, 'settled'>): SettlementCase {
  if (decision.decision === 'fix') return decision.departure === null ? 'fix' : 'fix-departing';
  if (decision.decision === 'ask') return 'ask';
  if (decision.leave === null) throw new Error('A leave decision has no reason');
  return decision.leave.reason;
}

/**
 * Each rule of `settlementRulesV1` a decision breaks by the entries of
 * `settled` it carries or lacks, as what follows its name in a sentence,
 * given its finding's candidates (PD9 of the settled choice). A case that
 * refuses a settlement carries no entry. Every entry names a step its
 * case allows, at least one names a step its case rests on when it has
 * such steps, says its choice and its source in more than whitespace and
 * periods, and in `for` only candidates of the finding whose verifiers
 * named a choice, each in one entry at most and once in it; an entry for
 * a choice no verifier named has an empty `for`. A case that requires a settlement
 * where a verifier named a choice names each such candidate in an entry,
 * and one that requires it where none did carries at least one entry.
 * None for a decision that keeps them all.
 */
export function settlementFaultsV1(decision: SettlementFacts, candidates: readonly CandidateChoice[]): string[] {
  const rule = settlementRulesV1[settlementCaseOf(decision)];
  const naming = candidates.filter((candidate) => candidate.choice !== null).map((candidate) => candidate.id);
  const need = naming.length > 0 ? rule.named : rule.unnamed;
  const { settled } = decision;
  if (need === 'refused') return settled.length === 0 ? [] : [`is ${rule.what} and settles a choice, which ${rule.what} never does: ${rule.why ?? ''}`];
  const faults: string[] = [];
  if (need === 'required' && naming.length === 0 && settled.length === 0) faults.push(`is ${rule.what} and settles no choice, which ${rule.what} always does`);
  const ids = new Set(candidates.map((candidate) => candidate.id));
  const answered = new Set<string>();
  for (const entry of settled) {
    if (!rule.steps.includes(entry.by)) faults.push(`is ${rule.what} and settles a choice by \`${entry.by}\`, which ${rule.what} settles only by ${rule.steps.map((step) => `\`${step}\``).join(', ')}`);
    if (blankText(entry.choice)) faults.push('settles a choice whose text is blank; state the side it settles in one sentence');
    if (blankText(entry.source)) faults.push('settles a choice whose source is blank; name the statement, rule or code that settles it');
    const named = new Set<string>();
    for (const id of entry.for) {
      if (named.has(id)) faults.push(`names ${id} twice in the \`for\` of one entry; name it once`);
      else if (!ids.has(id)) faults.push(`settles a choice for ${id}, which is not a candidate of its finding`);
      else if (!naming.includes(id)) faults.push(`settles a choice for ${id}, whose verifier named no choice for the author; an entry for a choice no verifier named has an empty \`for\``);
      else if (answered.has(id)) faults.push(`settles the choice of ${id} in two entries, where one settles it`);
      named.add(id);
      answered.add(id);
    }
  }
  const { restsOn } = rule;
  if (restsOn !== null && settled.length > 0 && !settled.some((entry) => restsOn.includes(entry.by))) faults.push(`is ${rule.what} and settles none of its choices by ${restsOn.map((step) => `\`${step}\``).join(' or ')}, where ${rule.what} settles at least one by one of them`);
  const open = need === 'required' ? naming.filter((id) => !answered.has(id)) : [];
  if (open.length > 0) faults.push(`is ${rule.what} and settles no choice for ${open.join(', ')}, whose verifier named one for the author; name each such candidate in the \`for\` of one entry`);
  return faults;
}

const [recordedFixV1, recordedLeaveV1, recordedAskV1] = recordedDecisionSchema.options;
const decidedLeaveV2 = z.strictObject({ reason: z.enum(vocabularyV13.leaveReasons), supersededBy: candidateIdSchema.nullable() }).refine((leave) => (leave.reason === 'superseded') === (leave.supersededBy !== null), {
  message: 'a superseded finding names the finding that supersedes it, and no other left finding names one',
  path: ['supersededBy'],
});

/**
 * One finding as the decider decided it, with the choices it settles (R2,
 * R3, PD9 of the settled choice): version 1's variants, each with
 * `settled`, the choices its decision settles, none or more, and a leave
 * with the reasons of version 13, `settled` among them. Which decision
 * carries them, for which candidates and by which step, is
 * `settlementRulesV1`, which the fold holds.
 */
export const recordedDecisionSchemaV2 = z.discriminatedUnion('decision', [
  z.strictObject({ ...recordedFixV1.shape, settled: z.array(settledChoiceSchemaV1) }),
  z.strictObject({ ...recordedLeaveV1.shape, leave: decidedLeaveV2, settled: z.array(settledChoiceSchemaV1) }),
  z.strictObject({ ...recordedAskV1.shape, settled: z.array(settledChoiceSchemaV1) }),
]);
/** A decision as the fold holds it, of either version: one of version 1 settles no choice. */
export type RecordedDecision = z.infer<typeof recordedDecisionSchemaV2>;

/**
 * The decider's decisions with the choice each settles (R2, TD1 of the
 * settled choice): version 1 with each decision at version 2. Any run may
 * record it, since a run records its decisions once; the engine of the
 * settled choice records no other.
 */
export const decisionsRecordedV2 = z.strictObject({
  workerId: z.uuid(),
  decisions: z.array(recordedDecisionSchemaV2).min(1),
}).refine((recorded) => new Set(recorded.decisions.map((decided) => decided.id)).size === recorded.decisions.length, {
  message: 'each finding is decided once',
  path: ['decisions'],
});
export type DecisionsRecorded = z.infer<typeof decisionsRecordedV2>;

/**
 * The vocabulary version 14 of the review events records (TD2 of the core
 * of the change on the pull request): the parts of the writer's answer
 * the engine can drop, which gain the core of the change and the
 * sentences of the conditions; and the conditions of principle 8 that the
 * triage judges and the writer explains. Frozen here for the reason
 * `reviewVocabularyV1` is: a test holds it equal to today's vocabulary.
 */
export const reviewVocabularyV14 = {
  explanationParts: ['conclusion', 'areas', 'refuted', 'finding', 'core', 'conditions'],
  changeConditions: ['public-interface', 'wide-effect'],
} as const;

const vocabularyV14 = reviewVocabularyV14;

/**
 * `review.configured` of a read-only run of a pull request whose review
 * opens with the core of the change (TD1 of the core of the change on the
 * pull request): version 11 unchanged. The version alone says that the
 * run's writer also gives the core of the change and a sentence for each
 * condition the triage judged to hold (`explanation.recorded@3`). A run of
 * a pull request an earlier engine configured at version 10 or 11 keeps
 * its answers as they were, also when this engine resumes it.
 */
export const reviewConfiguredV12 = reviewConfiguredV11;
export type ReviewConfigurationV12 = ReviewConfigurationV11;

/**
 * A part of the writer's answer that no answer passed, as version 3 of
 * the explanation names it (TD2 of the core of the change on the pull
 * request): those of version 2, the core of the change, or the sentences
 * of the conditions.
 */
const droppedPartSchemaV3 = z.discriminatedUnion('part', [
  z.strictObject({ part: z.literal(vocabularyV14.explanationParts[0]), failures: partFailuresSchemaV1 }),
  z.strictObject({ part: z.literal(vocabularyV14.explanationParts[1]), failures: partFailuresSchemaV1 }),
  z.strictObject({ part: z.literal(vocabularyV14.explanationParts[2]), failures: partFailuresSchemaV1 }),
  z.strictObject({ part: z.literal(vocabularyV14.explanationParts[3]), finding: candidateIdSchema, failures: partFailuresSchemaV1 }),
  z.strictObject({ part: z.literal(vocabularyV14.explanationParts[4]), failures: partFailuresSchemaV1 }),
  z.strictObject({ part: z.literal(vocabularyV14.explanationParts[5]), failures: partFailuresSchemaV1 }),
]);
export type DroppedPartV3 = z.infer<typeof droppedPartSchemaV3>;

/**
 * The writer's explanation of a run configured at `review.configured@12`
 * (TD2 of the core of the change on the pull request): version 2's
 * fields, its answer frozen in the shape of the writer's third answer,
 * which adds the core of the change and the sentences of the conditions,
 * and its dropped parts named by version 3. With no answer, the core and
 * the conditions are dropped too. The fold holds it to such a run, once.
 */
export const explanationRecordedV3 = z.strictObject({
  workerId: z.uuid().nullable(),
  answer: artifactReferenceSchema.nullable(),
  dropped: z.array(droppedPartSchemaV3).max(2005),
  unexplained: z.array(candidateIdSchema).max(2000),
}).superRefine(refineExplanation(['conclusion', 'areas', 'refuted', 'core', 'conditions'], 'its conclusion, its areas, its refuted lines, its core and its conditions'));
export type ExplanationRecordedV3 = z.infer<typeof explanationRecordedV3>;

/**
 * The vocabulary version 15 of the review events records (TD2 of the
 * review in the writer's words): the parts of the writer's answer the
 * engine can drop, which gain the findings left as is and what the review
 * did not examine; and the conditions of principle 8, as version 14 names
 * them. Frozen here for the reason `reviewVocabularyV1` is: a test holds
 * it equal to today's vocabulary.
 */
export const reviewVocabularyV15 = {
  explanationParts: ['conclusion', 'areas', 'refuted', 'finding', 'core', 'conditions', 'left', 'not-examined'],
  changeConditions: ['public-interface', 'wide-effect'],
} as const;

const vocabularyV15 = reviewVocabularyV15;

/**
 * `review.configured` of a read-only run of a pull request whose writer
 * writes every sentence of the review (TD1 of the review in the writer's
 * words): version 12 unchanged. The version alone says that the run's
 * writer answers in the fourth form, with the summary, the text of each
 * finding's decision, the findings left as is and what the review did not
 * examine (`explanation.recorded@4`). A run of a pull request an earlier
 * engine configured at version 10, 11 or 12 keeps its answers as they
 * were, also when this engine resumes it.
 */
export const reviewConfiguredV13 = reviewConfiguredV12;
export type ReviewConfigurationV13 = ReviewConfigurationV12;

/**
 * A part of the writer's answer that no answer passed, as version 4 of
 * the explanation names it (TD2 of the review in the writer's words):
 * those of version 3, where the conclusion is the summary, the findings
 * left as is, or what the review did not examine.
 */
const droppedPartSchemaV4 = z.discriminatedUnion('part', [
  z.strictObject({ part: z.literal(vocabularyV15.explanationParts[0]), failures: partFailuresSchemaV1 }),
  z.strictObject({ part: z.literal(vocabularyV15.explanationParts[1]), failures: partFailuresSchemaV1 }),
  z.strictObject({ part: z.literal(vocabularyV15.explanationParts[2]), failures: partFailuresSchemaV1 }),
  z.strictObject({ part: z.literal(vocabularyV15.explanationParts[3]), finding: candidateIdSchema, failures: partFailuresSchemaV1 }),
  z.strictObject({ part: z.literal(vocabularyV15.explanationParts[4]), failures: partFailuresSchemaV1 }),
  z.strictObject({ part: z.literal(vocabularyV15.explanationParts[5]), failures: partFailuresSchemaV1 }),
  z.strictObject({ part: z.literal(vocabularyV15.explanationParts[6]), failures: partFailuresSchemaV1 }),
  z.strictObject({ part: z.literal(vocabularyV15.explanationParts[7]), failures: partFailuresSchemaV1 }),
]);
export type DroppedPartV4 = z.infer<typeof droppedPartSchemaV4>;

/**
 * The writer's explanation of a run configured at `review.configured@13`
 * (TD2 of the review in the writer's words): version 3's fields, its
 * answer frozen in the shape of the writer's fourth answer, and its
 * dropped parts named by version 4. With no answer, the findings left as
 * is and what the review did not examine are dropped too. The fold holds
 * it to such a run, once.
 */
export const explanationRecordedV4 = z.strictObject({
  workerId: z.uuid().nullable(),
  answer: artifactReferenceSchema.nullable(),
  dropped: z.array(droppedPartSchemaV4).max(2007),
  unexplained: z.array(candidateIdSchema).max(2000),
}).superRefine(refineExplanation(['conclusion', 'areas', 'refuted', 'core', 'conditions', 'left', 'not-examined'], 'its summary, its areas, its refuted lines, its core, its conditions, its findings left as is and what the review did not examine'));
export type ExplanationRecordedV4 = z.infer<typeof explanationRecordedV4>;

/**
 * The vocabulary version 16 of the review events records, and version 1
 * of the assessment's events (R2, R9, R11, TD9 of the risk of a change):
 * the parts of the writer's answer the engine can drop, which gain what
 * is at stake in the change; the conditions of principle 8, as version 15
 * names them; and the grades of risk, from the lowest. Frozen here for
 * the reason `reviewVocabularyV1` is: a test holds it equal to today's
 * vocabulary.
 */
export const reviewVocabularyV16 = {
  explanationParts: ['conclusion', 'areas', 'refuted', 'finding', 'core', 'conditions', 'left', 'not-examined', 'risk'],
  changeConditions: ['public-interface', 'wide-effect'],
  riskGrades: ['low', 'medium', 'high'],
} as const;

const vocabularyV16 = reviewVocabularyV16;
const riskGradeSchemaV1 = z.enum(vocabularyV16.riskGrades);

/**
 * `review.configured` of a run that assesses the risk of its change and
 * does not explain its review (TD2 of the risk of a change): version 9
 * unchanged, for a run that fixes or whose scope names no pull request.
 * The version alone says that the run has an assessor among the units of
 * its finders' phase, that its triage judges no condition
 * (`candidates.recorded@3`), and that a person can grade the risk
 * (`risk.graded@1`).
 */
export const reviewConfiguredV14 = reviewConfiguredV9;
export type ReviewConfigurationV14 = ReviewConfigurationV9;

/**
 * `review.configured` of a read-only run of a pull request that assesses
 * the risk of its change (TD2 of the risk of a change): version 13
 * unchanged. The version alone says what version 14 says, and that the
 * run's writer answers in the fifth form, with what is at stake in the
 * change (`explanation.recorded@5`).
 */
export const reviewConfiguredV15 = reviewConfiguredV13;
export type ReviewConfigurationV15 = ReviewConfigurationV13;

/** The most reasons of an assessment, the most files of one, and the most facts it could not confirm, as the ledger records them (R3, R5 of the risk of a change). */
export const assessmentLimitsV1 = { reasons: 6, files: 10, unconfirmed: 4 } as const;

/**
 * The assessor's answer as the engine checked it (R2 to R7, R9, TD3 of
 * the risk of a change): the worker; the grade, chosen whole, and the
 * worst case, the grade the change would have if each fact not confirmed
 * turned out the worst way the repository allows; the sentence that says
 * why; each reason, a fact of the change with the files that show it;
 * each fact not confirmed, with where the assessor looked and how the
 * grade would differ; and the two conditions of principle 8. The worst
 * case is never below the grade, and the two differ exactly when a fact
 * is not confirmed.
 */
export const assessmentRecordedV1 = z.strictObject({
  workerId: z.uuid(),
  grade: riskGradeSchemaV1,
  worstCase: riskGradeSchemaV1,
  summary: changeTextSchema,
  reasons: z.array(z.strictObject({ fact: changeTextSchema, files: z.array(changeSourceSchema).min(1).max(assessmentLimitsV1.files) })).min(1).max(assessmentLimitsV1.reasons),
  unconfirmed: z.array(z.strictObject({ fact: changeTextSchema, looked: changeTextSchema, effect: changeTextSchema })).max(assessmentLimitsV1.unconfirmed),
  publicInterface: changeConditionSchema,
  wideEffect: changeConditionSchema,
}).superRefine((recorded, context) => {
  const [grade, worstCase] = [recorded.grade, recorded.worstCase].map((value) => vocabularyV16.riskGrades.indexOf(value)) as [number, number];
  if (worstCase < grade) context.addIssue({ code: 'custom', message: 'the worst case is not below the grade', path: ['worstCase'] });
  if ((recorded.unconfirmed.length > 0) !== (worstCase !== grade)) context.addIssue({ code: 'custom', message: 'the two grades differ exactly when a fact is not confirmed', path: ['unconfirmed'] });
});
export type AssessmentRecorded = z.infer<typeof assessmentRecordedV1>;

/** The assessor failed twice, so the run goes on with no assessment (R13, TD4 of the risk of a change): the reason, as `angle.failed@1` gives one. */
export const assessmentFailedV1 = z.strictObject({ reason: recordedTextSchema });
export type AssessmentFailed = z.infer<typeof assessmentFailedV1>;

/**
 * A person's grade of the risk of the change (R12, TD7 of the risk of a
 * change), beside deep-review's own: the grade, and the person's note or
 * null for none. It is about the run and no finding, so it owes no edit.
 */
export const riskGradedV1 = z.strictObject({
  grade: riskGradeSchemaV1,
  note: z.string().min(1).max(answerNoteLengthV1).nullable(),
});
export type RiskGraded = z.infer<typeof riskGradedV1>;

/**
 * A part of the writer's answer that no answer passed, as version 5 of
 * the explanation names it (TD9 of the risk of a change): those of
 * version 4, or what is at stake in the change.
 */
const droppedPartSchemaV5 = z.discriminatedUnion('part', [
  ...droppedPartSchemaV4.options,
  z.strictObject({ part: z.literal(vocabularyV16.explanationParts[8]), failures: partFailuresSchemaV1 }),
]);
export type DroppedPartV5 = z.infer<typeof droppedPartSchemaV5>;

/**
 * The writer's explanation of a run configured at `review.configured@15`
 * (R11, TD9 of the risk of a change): version 4's fields, its answer
 * frozen in the shape of the writer's fifth answer, and its dropped parts
 * named by version 5. With no answer, the parts that version 4 asks for
 * are dropped; `risk` is a part only in a run with a recorded assessment,
 * which the fold knows and this schema does not.
 */
export const explanationRecordedV5 = z.strictObject({
  workerId: z.uuid().nullable(),
  answer: artifactReferenceSchema.nullable(),
  dropped: z.array(droppedPartSchemaV5).max(2008),
  unexplained: z.array(candidateIdSchema).max(2000),
}).superRefine(refineExplanation(['conclusion', 'areas', 'refuted', 'core', 'conditions', 'left', 'not-examined'], 'its summary, its areas, its refuted lines, its core, its conditions, its findings left as is and what the review did not examine'));
export type ExplanationRecordedV5 = z.infer<typeof explanationRecordedV5>;

/**
 * The settings version 3 of the record holds (R1 of the review that
 * approves): version 2's names, with the policy of the review,
 * `review.approval`, after the language of the review, in the registry's
 * order; and the values of the policy. Frozen here for the reason
 * `recordedSettingsV1` is: a test holds it equal to the settings
 * registry. The layers, the file layers and the values of
 * `scope.default` stay version 1's.
 */
export const recordedSettingsV3 = {
  names: [
    'review.base', 'review.language', 'review.approval', 'scope.default', 'scope.exclude',
    'checks.build', 'checks.typecheck', 'checks.lint', 'checks.test', 'checks.timeout_minutes',
    'tools.path', 'conventions.user_rules', 'budget.usd', 'run.concurrency',
    'runtimes.claude.strong', 'runtimes.claude.fast', 'runtimes.claude.executable', 'runtimes.claude.args',
    'runtimes.codex.strong', 'runtimes.codex.fast', 'runtimes.codex.executable', 'runtimes.codex.args', 'runtimes.codex.windows_sandbox',
    'github.executable', 'github.args',
  ],
  approvalPolicies: ['never', 'clean', 'minor-ok'],
} as const;

const settingNameSchemaV3 = z.enum(recordedSettingsV3.names);
const approvalPolicySchemaV1 = z.enum(recordedSettingsV3.approvalPolicies);

/**
 * Version 3 of the record of the settings (R1, TD1 of the review that
 * approves): version 2's, with the value of `review.approval`, which no
 * field of the configuration holds, and its name among the layers and the
 * repository values not followed. Only a read-only run of a pull request
 * records it, at `review.configured@16`.
 */
export const settingsRecordedV3 = z.strictObject({
  files: settingsSourcesShapeV1.files,
  repository: settingsSourcesShapeV1.repository,
  values: z.strictObject({
    ...settingsRecordedV2.shape.values.shape,
    'review.approval': approvalPolicySchemaV1,
  }),
  layers: z.partialRecord(settingNameSchemaV3, settingLayerSchemaV1),
  notFollowed: z.array(z.strictObject({ name: settingNameSchemaV3, repository: z.json(), value: z.json(), layer: settingLayerSchemaV1 })).max(recordedSettingsV3.names.length),
  ignored: settingsSourcesShapeV1.ignored,
}).superRefine(refineSources);
export type SettingsRecordedV3 = z.infer<typeof settingsRecordedV3>;

/**
 * `review.configured` of a read-only run of a pull request that records
 * the policy of its review (R1, TD1 of the review that approves): version
 * 15's payload with its settings at version 3 of the record. The version
 * changes nothing a worker of the run does; `publish` reads the policy
 * from the record. The fold refuses one that fixes, or whose scope has no
 * pull request, as it refuses version 15.
 */
export const reviewConfiguredV16 = z.strictObject({
  ...reviewConfiguredV4.shape,
  settings: settingsRecordedV3,
}).superRefine(refineRecordedConfiguration);
export type ReviewConfigurationV16 = z.infer<typeof reviewConfiguredV16>;

/**
 * The vocabulary version 1 of the approval decision records (R8, R11,
 * R15, TD2 of the review that approves): the events of a review that
 * `publish` posts; the reasons of a comment, `policy-never` first and then
 * one for each condition, in the order of the conditions; whose grade the
 * conditions use; and the states GitHub gives a review. Frozen here for
 * the reason `reviewVocabularyV1` is: a test holds it equal to today's
 * vocabulary.
 */
export const approvalVocabularyV1 = {
  reviewEvents: ['APPROVE', 'COMMENT'],
  approvalReasons: ['policy-never', 'findings', 'not-graded', 'grade', 'worst-case', 'policy-file', 'continued', 'github-refused', 'account-unknown', 'own-pull-request'],
  gradeSources: ['person', 'assessor'],
  reviewStates: ['APPROVED', 'CHANGES_REQUESTED', 'COMMENTED', 'DISMISSED', 'PENDING'],
} as const;

const reviewEventSchemaV1 = z.enum(approvalVocabularyV1.reviewEvents);
const approvalReasonSchemaV1 = z.enum(approvalVocabularyV1.approvalReasons);

/**
 * The limit of each approving policy, the highest grade and the highest
 * worst case it approves with (R3, R4, R5 of the review that approves).
 * The reducer of `publish.prepared@2` checks the minimum conditions of
 * an approval against it with code of its own (TD3), so a later policy is
 * a new version, not an edit of this one.
 */
export const approvalLimitsV1 = { clean: 'low', 'minor-ok': 'medium' } as const;

/** A login of GitHub, as the approval decision and the result of a post record it. */
export const githubLoginSchemaV1 = z.string().min(1).max(100);

/** The most findings and answers the condition on the findings records: as many as a publication places. */
const approvalFindingsLimitV1 = 2000;

/** A condition the function evaluated: whether it is true, beside what it records. */
const conditionHolds = { holds: z.boolean() };

/**
 * The conditions of the approval decision, each null when the function
 * did not evaluate it (the table of "The approval decision" in the design
 * of the review that approves): the findings, with the ids of those that
 * make it not true and each answer of a person it used, by the finding,
 * the option, an index from 0, and whether the option edits the code;
 * whether the run has a grade, and whose; the grade and the worst case
 * the conditions use with the limit, and the assessor's own, or null for
 * none, when the grade is a person's; the edit of the repository's file;
 * the continuation; a refused approval; the posting account, its login or
 * null; and whether that account opened the pull request.
 */
const approvalConditionsSchemaV1 = z.strictObject({
  findings: z.strictObject({
    ...conditionHolds,
    findings: z.array(candidateIdSchema).max(approvalFindingsLimitV1),
    answers: z.array(z.strictObject({ finding: candidateIdSchema, option: z.number().int().min(0), edits: z.boolean() })).max(approvalFindingsLimitV1),
  }).nullable(),
  graded: z.strictObject({ ...conditionHolds, source: z.enum(approvalVocabularyV1.gradeSources).nullable() }).nullable(),
  grade: z.strictObject({ ...conditionHolds, grade: riskGradeSchemaV1, limit: riskGradeSchemaV1, assessor: riskGradeSchemaV1.nullable().optional() }).nullable(),
  'worst-case': z.strictObject({ ...conditionHolds, worstCase: riskGradeSchemaV1, limit: riskGradeSchemaV1, assessor: riskGradeSchemaV1.nullable().optional() }).nullable(),
  'policy-file': z.strictObject(conditionHolds).nullable(),
  continuation: z.strictObject(conditionHolds).nullable(),
  refusal: z.strictObject(conditionHolds).nullable(),
  account: z.strictObject({ ...conditionHolds, login: githubLoginSchemaV1.nullable() }).nullable(),
  author: z.strictObject(conditionHolds).nullable(),
});

/** The reason of each condition that is not true, by the condition, in the order of the conditions. */
const conditionReasonsV1 = { findings: 'findings', graded: 'not-graded', grade: 'grade', 'worst-case': 'worst-case', 'policy-file': 'policy-file', continuation: 'continued', refusal: 'github-refused', account: 'account-unknown', author: 'own-pull-request' } as const satisfies Record<keyof z.infer<typeof approvalConditionsSchemaV1>, z.infer<typeof approvalReasonSchemaV1>>;

/**
 * The approval decision as `publish.prepared@2` records it (R8, TD2, TD3
 * of the review that approves): the policy and its layer, from the record
 * of the run; the login of the account that opened the pull request, or
 * null; each condition; and the reasons of the comment. The parts agree:
 * with `never`, no condition, no login and the one reason `policy-never`;
 * else a reason for each condition present and not true and for no other,
 * a condition evaluated only after those before it allow it, and an
 * approval exactly when every condition is present and true.
 */
const approvalDecisionSchemaV1 = z.strictObject({
  policy: approvalPolicySchemaV1,
  layer: settingLayerSchemaV1,
  author: githubLoginSchemaV1.nullable(),
  conditions: approvalConditionsSchemaV1,
  reasons: z.array(approvalReasonSchemaV1).max(approvalVocabularyV1.approvalReasons.length),
});
export type ApprovalDecisionRecord = z.infer<typeof approvalDecisionSchemaV1>;

/** The limit of the grade and the limit of the worst case of one approving policy, as a version of the approval decision holds them. */
interface ApprovalLimits {
  readonly grade: z.infer<typeof riskGradeSchemaV1>;
  readonly worstCase: z.infer<typeof riskGradeSchemaV1>;
}

/** The limits of a policy of versions 1 and 2 of the approval decision, whose one limit is the limit of the grade and of the worst case. */
const limitsV1Of = (policy: keyof typeof approvalLimitsV1): ApprovalLimits => ({ grade: approvalLimitsV1[policy], worstCase: approvalLimitsV1[policy] });

/**
 * What does not agree in an approval decision recorded with `event`, or
 * null; `limitsOf` gives the limits of each approving policy of the
 * decision's version, from a frozen table of that version.
 */
function approvalProblem<Approving extends string>(event: z.infer<typeof reviewEventSchemaV1>, decision: Omit<ApprovalDecisionRecord, 'policy'> & { readonly policy: 'never' | Approving }, limitsOf: (policy: Approving) => ApprovalLimits): string | null {
  const entries = Object.entries(decision.conditions) as [keyof typeof conditionReasonsV1, { readonly holds: boolean } | null][];
  if (decision.policy === 'never') {
    if (entries.some(([, entry]) => entry !== null) || decision.author !== null) return 'the policy never evaluates no condition and names no account';
    if (decision.reasons.length !== 1 || decision.reasons[0] !== 'policy-never' || event !== 'COMMENT') return 'the policy never gives a comment for the one reason policy-never';
    return null;
  }
  const expected = entries.flatMap(([name, entry]) => (entry !== null && !entry.holds ? [conditionReasonsV1[name]] : []));
  if (decision.reasons.length !== expected.length || decision.reasons.some((reason, index) => reason !== expected[index])) return 'the reasons are those of the conditions evaluated and not true, in their order';
  const { findings, graded, grade, account, author } = decision.conditions;
  const worstCase = decision.conditions['worst-case'];
  if (findings === null || graded === null || decision.conditions['policy-file'] === null || decision.conditions.continuation === null || decision.conditions.refusal === null) return 'every condition before the account is evaluated';
  // Each condition holds exactly as its own data says, against the frozen limits and grades of this version, with code of its own (TD3).
  if (findings.holds !== (findings.findings.length === 0)) return 'the findings hold exactly when no finding prevents the approval';
  const limits = limitsOf(decision.policy);
  const rank = (value: z.infer<typeof riskGradeSchemaV1>): number => vocabularyV16.riskGrades.indexOf(value);
  if (grade !== null && grade.limit !== limits.grade) return `the limit of the grade is that of ${decision.policy}, ${limits.grade}`;
  if (worstCase !== null && worstCase.limit !== limits.worstCase) return `the limit of the worst case is that of ${decision.policy}, ${limits.worstCase}`;
  if (grade !== null && grade.holds !== (grade.grade !== 'high' && rank(grade.grade) <= rank(grade.limit))) return 'the grade holds exactly when it is not high and not above the limit';
  if (worstCase !== null && worstCase.holds !== (rank(worstCase.worstCase) <= rank(worstCase.limit))) return 'the worst case holds exactly when it is not above the limit';
  if (author !== null && account?.login != null && author.holds !== (decision.author === null || decision.author.toLowerCase() !== account.login.toLowerCase())) return 'the author holds exactly when the account that opened the pull request is not the posting account, ignoring the case of the letters';
  if ((graded.source !== null) !== graded.holds) return 'a run is graded exactly when the grade has a source';
  if ((grade !== null) !== graded.holds || (worstCase !== null) !== graded.holds) return 'the grade and the worst case are evaluated exactly when the run is graded';
  for (const entry of [grade, worstCase]) {
    if (entry !== null && (entry.assessor !== undefined) !== (graded.source === 'person')) return 'the assessor\'s grade is recorded beside a grade of a person, and only there';
  }
  const before = entries.slice(0, entries.findIndex(([name]) => name === 'account'));
  if ((account !== null) !== before.every(([, entry]) => entry === null || entry.holds)) return 'the account is read exactly when every condition before it is true';
  if (account !== null && (account.login !== null) !== account.holds) return 'the account is named exactly when it is known';
  if ((author !== null) !== (account?.holds === true)) return 'the author is compared exactly when the account is known';
  const approves = entries.every(([, entry]) => entry !== null && entry.holds);
  if ((event === 'APPROVE') !== approves) return 'the review approves exactly when every condition is present and true';
  if (event === 'COMMENT' && decision.reasons.length === 0) return 'a comment names one reason or more';
  return null;
}

/**
 * A publication of a run that records its policy, before its post (R8,
 * TD2 of the review that approves): version 1's fields, the event of the
 * review it posts, which the frozen payload holds too, and the approval
 * decision. The fold holds it to the run's policy and checks the minimum
 * conditions of an approval with code of its own (TD3).
 */
export const publishPreparedV2 = z.strictObject({
  ...publishPreparedShapeV1,
  event: reviewEventSchemaV1,
  approval: approvalDecisionSchemaV1,
}).superRefine((prepared, context) => {
  refinePlaces(prepared, context);
  const problem = approvalProblem(prepared.event, prepared.approval, limitsV1Of);
  if (problem !== null) context.addIssue({ code: 'custom', message: problem, path: ['approval'] });
});
export type PublishPreparedV2 = z.infer<typeof publishPreparedV2>;

/** A publication before its post, at any version: version 2 has its event and its approval decision, version 3 has the findings a setting leaves in that decision, version 4 has the 2 limits of each policy and the policy `minor-ok-any-worst-case` in it, version 5 has the 4 places of a finding, and version 6 has the form of the review. */
export type PublishPrepared = PublishPreparedV1 | PublishPreparedV2 | PublishPreparedV3 | PublishPreparedV4 | PublishPreparedV5 | PublishPreparedV6;

/**
 * A publication of version 2 that GitHub made (R8, R15 of the review that
 * approves): version 1's fields, the state GitHub gave the review, or null
 * for one that is none of the five states, and the login GitHub names for
 * the review, or null for none.
 */
export const publishPostedV2 = z.strictObject({
  ...publishPostedShapeV1,
  state: z.enum(approvalVocabularyV1.reviewStates).nullable(),
  account: githubLoginSchemaV1.nullable(),
}).refine(eachFindingOneComment, {
  message: 'each finding has one comment',
  path: ['comments'],
});
export type PublishPostedV2 = z.infer<typeof publishPostedV2>;

/** A publication GitHub made, at either version: version 2 has the state and the account. */
export type PublishPosted = PublishPostedV1 | PublishPostedV2;

/**
 * The vocabulary version 17 of the review events records (R2, R4 of the
 * origin of a finding): version 16's words, with the values of the origin
 * of a finding, in the order of R4, the one that asks the most of the
 * change first. Frozen here for the reason `reviewVocabularyV1` is: a test
 * holds it equal to today's vocabulary.
 */
export const reviewVocabularyV17 = {
  ...reviewVocabularyV16,
  origins: ['introduced', 'worsened', 'existing'],
} as const;

const vocabularyV17 = reviewVocabularyV17;
const originSchemaV1 = z.enum(vocabularyV17.origins);
export type OriginValueV1 = z.infer<typeof originSchemaV1>;

/**
 * The origin of a finding as the decider records it (R1, R3 of the origin
 * of a finding): the value, and one sentence that says what it compared
 * and cites it. `originFaultsV1` holds it to its decision.
 */
export const deciderOriginSchemaV1 = z.strictObject({ value: originSchemaV1, basis: decisionText(400) });
export type DeciderOrigin = z.infer<typeof deciderOriginSchemaV1>;

/** A decision as the rule of the origin reads it, the decider's answer and the ledger's alike. */
interface OriginFacts {
  readonly decision: 'fix' | 'leave' | 'ask';
  readonly leave: { readonly reason: LeaveReasonV13 } | null;
  readonly origin: DeciderOrigin;
}

/**
 * Each rule of the origin a decision breaks, as what follows its name in a
 * sentence (R6 of the origin of a finding): a finding left as
 * `outside-change-not-regression` has the origin `existing`, and the
 * basis says more than whitespace, periods and format characters
 * (`blankOriginText`). The first fault tells the
 * decider to change the decision first, since an origin `introduced` or
 * `worsened` puts the finding inside the change, and permits `existing`
 * only with a place in the base (R3, PD5). None for a decision that keeps
 * both. Frozen with `decisions.recorded@3`: an older ledger must always
 * fold, so a new rule is a new version of the decisions.
 */
export function originFaultsV1(decision: OriginFacts): string[] {
  const faults: string[] = [];
  if (decision.decision === 'leave' && decision.leave?.reason === 'outside-change-not-regression' && decision.origin.value !== 'existing') {
    faults.push(`is left as \`outside-change-not-regression\` with the origin \`${decision.origin.value}\`, and that reason needs \`existing\`: an origin \`${decision.origin.value}\` says that the change made the defect or made it worse, so the finding is inside the change; change the decision first, to \`fix\` or \`ask\` or to a \`leave\` for another reason, and give \`existing\` only where the basis cites the same defect in the base`);
  }
  if (blankOriginText(decision.origin.basis)) faults.push('gives an origin whose basis is blank; state in one sentence what you compared, and cite it');
  return faults;
}

const [recordedFixV2, recordedLeaveV2, recordedAskV2] = recordedDecisionSchemaV2.options;

/**
 * One finding as the decider decided it, with its origin (R1 of the origin
 * of a finding): version 2's variants, each with `origin`, the value and
 * the basis of the decider. Which origin a decision may carry is
 * `originFaultsV1`, which the fold holds.
 */
export const recordedDecisionSchemaV3 = z.discriminatedUnion('decision', [
  z.strictObject({ ...recordedFixV2.shape, origin: deciderOriginSchemaV1 }),
  z.strictObject({ ...recordedLeaveV2.shape, origin: deciderOriginSchemaV1 }),
  z.strictObject({ ...recordedAskV2.shape, origin: deciderOriginSchemaV1 }),
]);
export type RecordedDecisionV3 = z.infer<typeof recordedDecisionSchemaV3>;

/**
 * A decision as the fold holds it, of any version: version 2's parts, and
 * the decider's origin, null for a decision recorded before version 3
 * (R12 of the origin of a finding), and the match, null for a decision
 * recorded before version 4 (R23 of what a review asks). Only `originOf`
 * and the fold read the origin and the match (TD7).
 */
export type FoldedDecision = RecordedDecision & { readonly origin: DeciderOrigin | null; readonly match: DecisionMatch | null };

/**
 * The decider's decisions with the origin of each (R1, R7, TD1, TD5 of the
 * origin of a finding): version 2 with each decision at version 3, and
 * `addedLines`, the ids of the decided findings whose primary candidate is
 * on a line the change added, by the patch the run captured. Any run may
 * record it, since a run records its decisions once; the engine of the
 * origin records no other.
 */
export const decisionsRecordedV3 = z.strictObject({
  workerId: z.uuid(),
  decisions: z.array(recordedDecisionSchemaV3).min(1),
  addedLines: z.array(candidateIdSchema).max(2000),
}).refine((recorded) => new Set(recorded.decisions.map((decided) => decided.id)).size === recorded.decisions.length, {
  message: 'each finding is decided once',
  path: ['decisions'],
}).refine((recorded) => new Set(recorded.addedLines).size === recorded.addedLines.length, {
  message: 'each finding is named once among the added lines',
  path: ['addedLines'],
});
export type DecisionsRecordedV3 = z.infer<typeof decisionsRecordedV3>;

/**
 * A person's origin of one finding (R8, TD4 of the origin of a finding),
 * beside the decider's: the finding's id, the value, and the person's
 * note or null for none. It owes no edit and opens no pass.
 */
export const originJudgedV1 = z.strictObject({
  id: candidateIdSchema,
  value: originSchemaV1,
  note: z.string().min(1).max(answerNoteLengthV1).nullable(),
});
export type OriginJudged = z.infer<typeof originJudgedV1>;

/**
 * The vocabulary version 18 of the review events records (R1, R5 of what
 * a review asks): version 17's words, with the kinds and the reasons of
 * the demand of a finding, and the responses of the 3 settings
 * `findings.existing.<severity>`. Frozen here for the reason
 * `reviewVocabularyV1` is: a test holds it equal to today's vocabulary.
 */
export const reviewVocabularyV18 = {
  ...reviewVocabularyV17,
  demandKinds: ['edit', 'answer', 'nothing', 'undecided'],
  demandReasons: ['fix', 'answer-edits', 'removed-by-fix', 'question', 'left', 'answer-keeps', 'setting', 'no-decision', 'contradicted'],
  existingResponses: ['act', 'follow-up', 'leave'],
  criticalResponses: ['act', 'follow-up'],
} as const;

const vocabularyV18 = reviewVocabularyV18;

/** The 3 settings of the response to an `existing` finding, one for each severity, as versions 4 and 5 of the record name them (R5 of what a review asks). */
const existingSettingNamesV1 = ['findings.existing.critical', 'findings.existing.major', 'findings.existing.minor'] as const;

/**
 * The settings version 4 of the record holds (R10, TD4 of what a review
 * asks): version 1's names with the 3 settings of the response, in the
 * registry's order, which a run that fixes and a run whose scope names
 * no pull request record. Frozen here for the reason `recordedSettingsV1`
 * is.
 */
export const recordedSettingsV4 = {
  names: [
    'review.base', ...existingSettingNamesV1, 'scope.default', 'scope.exclude',
    'checks.build', 'checks.typecheck', 'checks.lint', 'checks.test', 'checks.timeout_minutes',
    'tools.path', 'conventions.user_rules', 'budget.usd', 'run.concurrency',
    'runtimes.claude.strong', 'runtimes.claude.fast', 'runtimes.claude.executable', 'runtimes.claude.args',
    'runtimes.codex.strong', 'runtimes.codex.fast', 'runtimes.codex.executable', 'runtimes.codex.args', 'runtimes.codex.windows_sandbox',
  ],
  existing: existingSettingNamesV1,
} as const;

/**
 * The settings version 5 of the record holds (R10, TD4 of what a review
 * asks): version 3's names with the 3 settings of the response, in the
 * registry's order, which a read-only run of a pull request records.
 * Frozen here for the reason `recordedSettingsV1` is: a test holds it
 * equal to the settings registry.
 */
export const recordedSettingsV5 = {
  names: [
    'review.base', 'review.language', 'review.approval', ...existingSettingNamesV1, 'scope.default', 'scope.exclude',
    'checks.build', 'checks.typecheck', 'checks.lint', 'checks.test', 'checks.timeout_minutes',
    'tools.path', 'conventions.user_rules', 'budget.usd', 'run.concurrency',
    'runtimes.claude.strong', 'runtimes.claude.fast', 'runtimes.claude.executable', 'runtimes.claude.args',
    'runtimes.codex.strong', 'runtimes.codex.fast', 'runtimes.codex.executable', 'runtimes.codex.args', 'runtimes.codex.windows_sandbox',
    'github.executable', 'github.args',
  ],
} as const;

const settingNameSchemaV4 = z.enum(recordedSettingsV4.names);
const settingNameSchemaV5 = z.enum(recordedSettingsV5.names);

/** The values of the 3 settings of the response as a record holds them: a critical finding never takes `leave` (PD4 of what a review asks). */
const existingValuesShapeV1 = {
  'findings.existing.critical': z.enum(vocabularyV18.criticalResponses),
  'findings.existing.major': z.enum(vocabularyV18.existingResponses),
  'findings.existing.minor': z.enum(vocabularyV18.existingResponses),
};

/** Whether a record names the layer of each of the 3 settings of the response, which every run that records their values does. */
const refineExistingLayers = (recorded: { readonly layers: Readonly<Partial<Record<string, unknown>>> }, context: z.RefinementCtx): void => {
  if (!existingSettingNamesV1.every((name) => recorded.layers[name] !== undefined)) context.addIssue({ code: 'custom', message: 'the layer of each setting of the response to an existing finding is recorded', path: ['layers'] });
};

/**
 * Version 4 of the record of the settings (R10, TD4 of what a review
 * asks): version 1's, with the values of the 3 settings of the response
 * and their names among the layers and the repository values not
 * followed. A run that fixes and a run whose scope names no pull request
 * record it, at `review.configured@17`.
 */
export const settingsRecordedV4 = z.strictObject({
  files: settingsSourcesShapeV1.files,
  repository: settingsSourcesShapeV1.repository,
  values: z.strictObject({ ...settingsRecordedV1.shape.values.shape, ...existingValuesShapeV1 }),
  layers: z.partialRecord(settingNameSchemaV4, settingLayerSchemaV1),
  notFollowed: z.array(z.strictObject({ name: settingNameSchemaV4, repository: z.json(), value: z.json(), layer: settingLayerSchemaV1 })).max(recordedSettingsV4.names.length),
  ignored: settingsSourcesShapeV1.ignored,
}).superRefine((recorded, context) => {
  refineSources(recorded, context);
  refineExistingLayers(recorded, context);
});
export type SettingsRecordedV4 = z.infer<typeof settingsRecordedV4>;

/**
 * Version 5 of the record of the settings (R10, TD4 of what a review
 * asks): version 3's, with the values of the 3 settings of the response
 * and their names among the layers and the repository values not
 * followed. Only a read-only run of a pull request records it, at
 * `review.configured@18`.
 */
export const settingsRecordedV5 = z.strictObject({
  files: settingsSourcesShapeV1.files,
  repository: settingsSourcesShapeV1.repository,
  values: z.strictObject({ ...settingsRecordedV3.shape.values.shape, ...existingValuesShapeV1 }),
  layers: z.partialRecord(settingNameSchemaV5, settingLayerSchemaV1),
  notFollowed: z.array(z.strictObject({ name: settingNameSchemaV5, repository: z.json(), value: z.json(), layer: settingLayerSchemaV1 })).max(recordedSettingsV5.names.length),
  ignored: settingsSourcesShapeV1.ignored,
}).superRefine((recorded, context) => {
  refineSources(recorded, context);
  refineExistingLayers(recorded, context);
});
export type SettingsRecordedV5 = z.infer<typeof settingsRecordedV5>;

/**
 * `review.configured` of a run that fixes or whose scope names no pull
 * request, with the 3 settings of the response (R10, TD4 of what a review
 * asks): version 14's payload with its settings at version 4 of the
 * record. The version changes nothing a worker of the run does; the
 * demand of each finding reads the responses from the record.
 */
export const reviewConfiguredV17 = z.strictObject({
  ...reviewConfiguredV4.shape,
  settings: settingsRecordedV4,
}).superRefine(refineRecordedConfiguration);
export type ReviewConfigurationV17 = z.infer<typeof reviewConfiguredV17>;

/**
 * `review.configured` of a read-only run of a pull request, with the 3
 * settings of the response (R10, TD4 of what a review asks): version 16's
 * payload with its settings at version 5 of the record. The version
 * changes nothing a worker of the run does, and it says that the run
 * records the earlier judgments of its pull request (`origins.carried@1`)
 * before its decider starts. The fold refuses one that fixes, or whose
 * scope has no pull request, as it refuses version 16.
 */
export const reviewConfiguredV18 = z.strictObject({
  ...reviewConfiguredV4.shape,
  settings: settingsRecordedV5,
}).superRefine(refineRecordedConfiguration);
export type ReviewConfigurationV18 = z.infer<typeof reviewConfiguredV18>;

/** The id of a run, as an entry of the earlier judgments and a match name one. */
const runIdSchemaV1 = z.string().min(1).max(200);

/** The most earlier judgments `origins.carried@1` records (TD12 of what a review asks). */
export const carriedEntriesLimitV1 = 50;

/**
 * One earlier judgment (R22 of what a review asks): the run and the id and
 * the number of the finding a person judged there, its summary and its
 * place, or null for a finding with no place in the repository; the
 * value, the note and the time of the person's origin; the value and the
 * basis of the decider of that run; and `follows`, the run and the finding
 * of the entry that its finding matched in that run, or null.
 */
const carriedEntrySchemaV1 = z.strictObject({
  run: runIdSchemaV1,
  finding: candidateIdSchema,
  number: z.number().int().min(1),
  summary: z.string().min(1).max(400),
  place: z.strictObject({ file: z.string().min(1).max(1000), line: z.number().int().min(1).nullable() }).nullable(),
  value: originSchemaV1,
  note: z.string().min(1).max(answerNoteLengthV1).nullable(),
  at: z.iso.datetime(),
  decider: deciderOriginSchemaV1,
  follows: z.strictObject({ run: runIdSchemaV1, finding: candidateIdSchema }).nullable(),
});
export type CarriedEntry = z.infer<typeof carriedEntrySchemaV1>;

/**
 * The earlier judgments of a run's pull request (R22, TD7 of what a
 * review asks), recorded once before its decider starts, with no entry
 * when no earlier run of the pull request has one: 0 to 50 entries, the
 * newest first. No entry names the same finding of the same run twice.
 */
export const originsCarriedV1 = z.strictObject({
  entries: z.array(carriedEntrySchemaV1).max(carriedEntriesLimitV1),
}).refine((carried) => new Set(carried.entries.map((entry) => `${entry.run}\0${entry.finding}`)).size === carried.entries.length, {
  message: 'no two entries name the same finding of the same run',
  path: ['entries'],
});
export type OriginsCarried = z.infer<typeof originsCarriedV1>;

/**
 * The match of a decision (R23 of what a review asks): the run and the
 * finding of the earlier judgment that the decider says names the same
 * defect, with its one sentence of reason.
 */
export const decisionMatchSchemaV1 = z.strictObject({ run: runIdSchemaV1, finding: candidateIdSchema, reason: decisionText(400) });
export type DecisionMatch = z.infer<typeof decisionMatchSchemaV1>;

/**
 * Each rule of the origin a decision with its match breaks, as what
 * follows its name in a sentence (R23, R25 of what a review asks): each
 * fault of `originFaultsV1`; a finding left as
 * `outside-change-not-regression` whose match names an earlier judgment
 * other than `existing`, which says that the change made the defect or
 * made it worse; and a blank reason of a match. `entry` is the earlier
 * judgment the match names, null for no match. None for a decision that
 * keeps them all. Frozen with `decisions.recorded@4`.
 */
export function originFaultsV2(decision: OriginFacts & { readonly match: { readonly reason: string } | null }, entry: Pick<CarriedEntry, 'value'> | null): string[] {
  const faults = originFaultsV1(decision);
  if (decision.decision === 'leave' && decision.leave?.reason === 'outside-change-not-regression' && entry !== null && entry.value !== 'existing') {
    faults.push(`is left as \`outside-change-not-regression\`, and its match names an earlier judgment of a person, \`${entry.value}\`: a person judged that the change made the defect or made it worse, so the finding is inside the change; change the decision, to \`fix\` or \`ask\` or to a \`leave\` for another reason, and keep the match`);
  }
  if (decision.match !== null && blankOriginText(decision.match.reason)) faults.push('gives a match whose reason is blank; state in one sentence why the earlier finding names the same defect');
  return faults;
}

const [recordedFixV3, recordedLeaveV3, recordedAskV3] = recordedDecisionSchemaV3.options;

/**
 * One finding as the decider decided it, with its match (R23 of what a
 * review asks): version 3's variants, each with `match`, null or the
 * earlier judgment that names the same defect.
 */
export const recordedDecisionSchemaV4 = z.discriminatedUnion('decision', [
  z.strictObject({ ...recordedFixV3.shape, match: decisionMatchSchemaV1.nullable() }),
  z.strictObject({ ...recordedLeaveV3.shape, match: decisionMatchSchemaV1.nullable() }),
  z.strictObject({ ...recordedAskV3.shape, match: decisionMatchSchemaV1.nullable() }),
]);
export type RecordedDecisionV4 = z.infer<typeof recordedDecisionSchemaV4>;

/**
 * The decider's decisions with the match of each (R23, TD9 of what a
 * review asks): version 3 with each decision at version 4. Only a run
 * whose `origins.carried@1` has an entry records it, and such a run
 * records no other version.
 */
export const decisionsRecordedV4 = z.strictObject({
  workerId: z.uuid(),
  decisions: z.array(recordedDecisionSchemaV4).min(1),
  addedLines: z.array(candidateIdSchema).max(2000),
}).refine((recorded) => new Set(recorded.decisions.map((decided) => decided.id)).size === recorded.decisions.length, {
  message: 'each finding is decided once',
  path: ['decisions'],
}).refine((recorded) => new Set(recorded.addedLines).size === recorded.addedLines.length, {
  message: 'each finding is named once among the added lines',
  path: ['addedLines'],
});
export type DecisionsRecordedV4 = z.infer<typeof decisionsRecordedV4>;

/** Who recorded the origin that a setting used, as version 2 of the approval decision records it: the decider, a person in the run, or a person of an earlier run through a match (R15 of what a review asks). */
const originSourceSchemaV1 = z.enum(['decider', 'person', 'carried']);

/**
 * The conditions of version 2 of the approval decision (R15 of what a
 * review asks): version 1's, with `left` in the condition on the findings,
 * each finding of a severity the policy names that a setting leaves, with
 * the setting, its value, its layer and who recorded the origin it used.
 */
const approvalConditionsSchemaV2 = z.strictObject({
  ...approvalConditionsSchemaV1.shape,
  findings: z.strictObject({
    ...approvalConditionsSchemaV1.shape.findings.unwrap().shape,
    left: z.array(z.strictObject({
      finding: candidateIdSchema,
      setting: z.enum(existingSettingNamesV1),
      value: z.enum(['follow-up', 'leave']),
      layer: settingLayerSchemaV1,
      source: originSourceSchemaV1,
    })).max(approvalFindingsLimitV1),
  }).nullable(),
});

/**
 * Version 2 of the approval decision, which `publish.prepared@3` records
 * (R15 of what a review asks): version 1's parts, with the conditions of
 * version 2. A finding is never both among those that prevent the
 * approval and among those a setting leaves.
 */
const approvalDecisionSchemaV2 = z.strictObject({
  ...approvalDecisionSchemaV1.shape,
  conditions: approvalConditionsSchemaV2,
});
export type ApprovalDecisionRecordV2 = z.infer<typeof approvalDecisionSchemaV2>;

/**
 * The rules of versions 3 to 5 of a prepared publication, which differ
 * only in the frozen limits of their approving policies and in the rule
 * of the places: the places by `placesRule`, the rule of version 1 unless
 * a version names its own, the approval decision agrees with the event
 * against `limitsOf`, and no finding both prevents the approval and is
 * left by a setting. A later rule of each version goes here; a rule of
 * one version only goes in its own schema.
 */
function refineApprovalPublication<Approving extends string, Placed extends PlacedFindings = PlacedFindings>(limitsOf: (policy: Approving) => ApprovalLimits, placesRule: (prepared: Placed, context: z.RefinementCtx) => void = refinePlaces) {
  return (prepared: Placed & { readonly event: z.infer<typeof reviewEventSchemaV1>; readonly approval: Omit<ApprovalDecisionRecordV2, 'policy'> & { readonly policy: 'never' | Approving } }, context: z.RefinementCtx): void => {
    placesRule(prepared, context);
    const problem = approvalProblem(prepared.event, prepared.approval, limitsOf);
    if (problem !== null) context.addIssue({ code: 'custom', message: problem, path: ['approval'] });
    const findings = prepared.approval.conditions.findings;
    if (findings !== null && findings.left.some((entry) => findings.findings.includes(entry.finding))) context.addIssue({ code: 'custom', message: 'no finding both prevents the approval and is left by a setting', path: ['approval', 'conditions', 'findings', 'left'] });
  };
}

/**
 * A publication of a run that records the 3 settings of the response,
 * before its post (R15, TD6 of what a review asks): version 2's fields
 * with the approval decision at version 2, held to every rule of version
 * 2. The fold holds each entry of `left` to a setting of the run.
 */
export const publishPreparedV3 = z.strictObject({
  ...publishPreparedShapeV1,
  event: reviewEventSchemaV1,
  approval: approvalDecisionSchemaV2,
}).superRefine(refineApprovalPublication(limitsV1Of));
export type PublishPreparedV3 = z.infer<typeof publishPreparedV3>;

/**
 * The vocabulary version 19 of the review events records (the section "The
 * events and the fold" of the design of a review that reads related
 * repositories): version 18's words, with the phase `related` after the
 * survey, the causes for which a run does not read an entry (Table 3), the
 * marks of what gave a commit, the kinds of a revision and of a source, the
 * results of the check of a citation (Table 6) and the kinds of text a
 * citation is in. Frozen here for the reason `reviewVocabularyV1` is: a
 * test holds it equal to today's vocabulary. The engine writes a version
 * over these phases only for an event that names the phase `related`, so a
 * run with no permitted list holds none of them (R3).
 */
export const reviewVocabularyV19 = {
  ...reviewVocabularyV18,
  phases: [
    'survey',
    'related',
    'triage', 'finders', 'deduplication', 'verification', 'sweep', 'sweep-deduplication', 'sweep-verification', 'merge-rank',
    'decision',
    'explanation',
    'baseline-checks', 'fixes', 'documentation', 'checks', 'base-checks', 'repair', 'repair-checks',
    'answer', 'answer-checks',
    'report',
  ],
  namedCauses: ['malformed', 'no-source', 'outside-list', 'needs-exact', 'duplicate', 'limit'],
  resolvedCauses: ['unresolved', 'not-found', 'unreachable', 'timeout', 'checkout'],
  commitMarks: ['text', 'remote', 'local'],
  revisionKinds: ['commit', 'tag', 'branch', 'pull-request'],
  sourceKinds: ['commit', 'pull-request', 'file'],
  citationResults: ['found', 'no-tree', 'no-file', 'no-line', 'unchecked'],
  citationPlaceKinds: ['candidate', 'finding', 'verdict', 'decision', 'triage', 'assessor', 'writer', 'fixer', 'documentation'],
} as const;

const vocabularyV19 = reviewVocabularyV19;
const phaseSchemaV19 = z.enum(vocabularyV19.phases);

/** `phase.started` over the twenty-two phases, so the phase `related` can start. */
export const phaseStartedV9 = z.strictObject({
  phase: phaseSchemaV19,
  attempt: z.number().int().min(1),
});

/** `phase.finished` over the twenty-two phases, with the blocker codes of version 5. */
export const phaseFinishedV10 = z.strictObject({
  phase: phaseSchemaV19,
  attempt: z.number().int().min(1),
  outcome: z.enum(vocabularyV3.phaseOutcomes),
  blocker: blockerSchemaV5.nullable(),
}).refine((finish) => (finish.outcome === 'blocked') === (finish.blocker !== null), {
  message: 'a blocker is present exactly when the outcome is blocked',
  path: ['blocker'],
});

/** `worktree.checked` over the twenty-two phases, with the moments of version 6. */
export const worktreeCheckedV10 = z.strictObject({
  ...worktreeCheckedV6.shape,
  phase: phaseSchemaV19,
}).refine((check) => check.drifted === (check.files.length > 0 || check.head !== null), {
  message: 'drifted exactly when some file differs or HEAD moved',
  path: ['drifted'],
});

/** `attempt.failed` over the twenty-two phases, so a failed attempt of the namer can name its phase. */
export const attemptFailedV10 = z.strictObject({
  ...attemptFailedV7.shape,
  phase: phaseSchemaV19,
});

/** `worker.lost` over the twenty-two phases, so a namer lost with its engine can name its unit. */
export const workerLostV8 = z.strictObject({
  workerId: z.uuid(),
  phase: phaseSchemaV19.nullable(),
  key: unitKeySchema.nullable(),
  reason: z.string().min(1).max(1000),
}).refine((lost) => (lost.phase === null) === (lost.key === null), {
  message: 'a lost worker names both its phase and its unit key, or neither',
  path: ['key'],
});

/** `report.written` over the twenty-two phases: the statistics gain the row of the phase `related`. */
export const reportWrittenV9 = z.strictObject({
  report: artifactReferenceSchema,
  statistics: z.strictObject({
    phases: z.array(spendSchema.extend({ phase: phaseSchemaV19 })),
    total: spendSchema,
    budgetApplied: z.boolean(),
  }),
  patches: z.array(artifactReferenceSchema).max(2000),
});

/** The most patterns `related.repositories` and the most paths `related.clones` hold (R1, R9 of a review that reads related repositories). */
export const relatedListLimitV1 = 50;

/** The 2 settings of a review that reads related repositories, as versions 6 and 7 of the record name them. */
const relatedSettingNamesV1 = ['related.repositories', 'related.clones'] as const;

/**
 * The settings version 6 of the record holds (TD9 of the design of a
 * review that reads related repositories): version 4's names with the 2
 * settings of the related repositories, in the registry's order, which a
 * run that fixes and a run whose scope names no pull request record.
 * Frozen here for the reason `recordedSettingsV1` is.
 */
export const recordedSettingsV6 = {
  names: [
    'review.base', ...existingSettingNamesV1, 'scope.default', 'scope.exclude',
    'checks.build', 'checks.typecheck', 'checks.lint', 'checks.test', 'checks.timeout_minutes',
    'tools.path', 'conventions.user_rules', ...relatedSettingNamesV1, 'budget.usd', 'run.concurrency',
    'runtimes.claude.strong', 'runtimes.claude.fast', 'runtimes.claude.executable', 'runtimes.claude.args',
    'runtimes.codex.strong', 'runtimes.codex.fast', 'runtimes.codex.executable', 'runtimes.codex.args', 'runtimes.codex.windows_sandbox',
  ],
  related: relatedSettingNamesV1,
} as const;

/**
 * The settings version 7 of the record holds: version 5's names with the 2
 * settings of the related repositories, in the registry's order, which a
 * read-only run of a pull request records. Frozen here for the reason
 * `recordedSettingsV1` is: a test holds it equal to the settings registry.
 */
export const recordedSettingsV7 = {
  names: [
    'review.base', 'review.language', 'review.approval', ...existingSettingNamesV1, 'scope.default', 'scope.exclude',
    'checks.build', 'checks.typecheck', 'checks.lint', 'checks.test', 'checks.timeout_minutes',
    'tools.path', 'conventions.user_rules', ...relatedSettingNamesV1, 'budget.usd', 'run.concurrency',
    'runtimes.claude.strong', 'runtimes.claude.fast', 'runtimes.claude.executable', 'runtimes.claude.args',
    'runtimes.codex.strong', 'runtimes.codex.fast', 'runtimes.codex.executable', 'runtimes.codex.args', 'runtimes.codex.windows_sandbox',
    'github.executable', 'github.args',
  ],
} as const;

const settingNameSchemaV6 = z.enum(recordedSettingsV6.names);
const settingNameSchemaV7 = z.enum(recordedSettingsV7.names);

/** The values of the 2 settings of the related repositories as a record holds them: the patterns and the paths as the settings resolved them. */
const relatedValuesShapeV1 = {
  'related.repositories': z.array(z.string().min(1).max(300)).max(relatedListLimitV1),
  'related.clones': z.array(settingTextSchemaV1).max(relatedListLimitV1),
};

/** Whether a record names the layer of each of the 2 settings of the related repositories, which every run that records their values does. */
const refineRelatedLayers = (recorded: { readonly layers: Readonly<Partial<Record<string, unknown>>> }, context: z.RefinementCtx): void => {
  if (!relatedSettingNamesV1.every((name) => recorded.layers[name] !== undefined)) context.addIssue({ code: 'custom', message: 'the layer of each setting of the related repositories is recorded', path: ['layers'] });
};

/**
 * Version 6 of the record of the settings: version 4's, with the values of
 * the 2 settings of the related repositories and their names among the
 * layers and the repository values not followed. A run that fixes and a
 * run whose scope names no pull request record it, at
 * `review.configured@19`.
 */
export const settingsRecordedV6 = z.strictObject({
  files: settingsSourcesShapeV1.files,
  repository: settingsSourcesShapeV1.repository,
  values: z.strictObject({ ...settingsRecordedV4.shape.values.shape, ...relatedValuesShapeV1 }),
  layers: z.partialRecord(settingNameSchemaV6, settingLayerSchemaV1),
  notFollowed: z.array(z.strictObject({ name: settingNameSchemaV6, repository: z.json(), value: z.json(), layer: settingLayerSchemaV1 })).max(recordedSettingsV6.names.length),
  ignored: settingsSourcesShapeV1.ignored,
}).superRefine((recorded, context) => {
  refineSources(recorded, context);
  refineExistingLayers(recorded, context);
  refineRelatedLayers(recorded, context);
});
export type SettingsRecordedV6 = z.infer<typeof settingsRecordedV6>;

/**
 * Version 7 of the record of the settings: version 5's, with the values of
 * the 2 settings of the related repositories and their names among the
 * layers and the repository values not followed. Only a read-only run of a
 * pull request records it, at `review.configured@20`.
 */
export const settingsRecordedV7 = z.strictObject({
  files: settingsSourcesShapeV1.files,
  repository: settingsSourcesShapeV1.repository,
  values: z.strictObject({ ...settingsRecordedV5.shape.values.shape, ...relatedValuesShapeV1 }),
  layers: z.partialRecord(settingNameSchemaV7, settingLayerSchemaV1),
  notFollowed: z.array(z.strictObject({ name: settingNameSchemaV7, repository: z.json(), value: z.json(), layer: settingLayerSchemaV1 })).max(recordedSettingsV7.names.length),
  ignored: settingsSourcesShapeV1.ignored,
}).superRefine((recorded, context) => {
  refineSources(recorded, context);
  refineExistingLayers(recorded, context);
  refineRelatedLayers(recorded, context);
});
export type SettingsRecordedV7 = z.infer<typeof settingsRecordedV7>;

/**
 * `review.configured` of a run that fixes or whose scope names no pull
 * request, with the 2 settings of the related repositories (TD9 of the
 * design): version 17's payload with its settings at version 6 of the
 * record. A run whose permitted list is not empty has the phase `related`;
 * a run with the empty list skips it.
 */
export const reviewConfiguredV19 = z.strictObject({
  ...reviewConfiguredV4.shape,
  settings: settingsRecordedV6,
}).superRefine(refineRecordedConfiguration);
export type ReviewConfigurationV19 = z.infer<typeof reviewConfiguredV19>;

/**
 * `review.configured` of a read-only run of a pull request, with the 2
 * settings of the related repositories (TD9 of the design): version 18's
 * payload with its settings at version 7 of the record, held to the rules
 * of version 18.
 */
export const reviewConfiguredV20 = z.strictObject({
  ...reviewConfiguredV4.shape,
  settings: settingsRecordedV7,
}).superRefine(refineRecordedConfiguration);
export type ReviewConfigurationV20 = z.infer<typeof reviewConfiguredV20>;

/** The settings of a run with context permissions, frozen in registry order. */
export const recordedSettingsV8 = {
  names: [
    'review.base', ...existingSettingNamesV1, 'scope.default', 'scope.exclude',
    'checks.build', 'checks.typecheck', 'checks.lint', 'checks.test', 'checks.timeout_minutes',
    'tools.path', 'conventions.user_rules', ...relatedSettingNamesV1, 'related.context', 'budget.usd', 'run.concurrency',
    'runtimes.claude.strong', 'runtimes.claude.fast', 'runtimes.claude.executable', 'runtimes.claude.args',
    'runtimes.codex.strong', 'runtimes.codex.fast', 'runtimes.codex.executable', 'runtimes.codex.args', 'runtimes.codex.windows_sandbox',
  ],
  related: [...relatedSettingNamesV1, 'related.context'],
} as const;

export const recordedSettingsV9 = {
  names: [
    'review.base', 'review.language', 'review.approval', ...existingSettingNamesV1, 'scope.default', 'scope.exclude',
    'checks.build', 'checks.typecheck', 'checks.lint', 'checks.test', 'checks.timeout_minutes',
    'tools.path', 'conventions.user_rules', ...relatedSettingNamesV1, 'related.context', 'budget.usd', 'run.concurrency',
    'runtimes.claude.strong', 'runtimes.claude.fast', 'runtimes.claude.executable', 'runtimes.claude.args',
    'runtimes.codex.strong', 'runtimes.codex.fast', 'runtimes.codex.executable', 'runtimes.codex.args', 'runtimes.codex.windows_sandbox',
    'github.executable', 'github.args',
  ],
} as const;

const contextIdentityV1 = z.string().refine((name) => identityProblem(name) === null && normalIdentity(name) === name);
const contextListV1 = z.array(contextIdentityV1).max(5).refine((names) => new Set(names.map(comparableIdentity)).size === names.length);
function refineContextLayer(record: { readonly layers: Readonly<Partial<Record<string, unknown>>> }, ctx: z.RefinementCtx): void {
  const layer = record.layers['related.context'];
  if (layer === undefined || layer === 'repository') ctx.addIssue({ code: 'custom', message: 'record the operator layer of related.context' });
}

/** Assemble the context settings without widening either frozen version. */
function contextSettingsSchema<Names extends readonly [string, ...string[]], Values extends z.ZodRawShape>(names: Names, valuesShape: Values) {
  const nameSchema = z.enum(names);
  return z.strictObject({
    files: settingsSourcesShapeV1.files,
    repository: settingsSourcesShapeV1.repository,
    values: z.strictObject(valuesShape),
    layers: z.partialRecord(nameSchema, settingLayerSchemaV1),
    notFollowed: z.array(z.strictObject({ name: nameSchema, repository: z.json(), value: z.json(), layer: settingLayerSchemaV1 })).max(names.length),
    ignored: settingsSourcesShapeV1.ignored,
  }).superRefine((recorded, context) => {
    refineSources(recorded, context);
    refineExistingLayers(recorded, context);
    refineRelatedLayers(recorded, context);
    refineContextLayer(recorded, context);
  });
}

export const settingsRecordedV8 = contextSettingsSchema(recordedSettingsV8.names, {
  ...settingsRecordedV4.shape.values.shape, ...relatedValuesShapeV1, 'related.context': contextListV1,
});
export type SettingsRecordedV8 = z.infer<typeof settingsRecordedV8>;

export const settingsRecordedV9 = contextSettingsSchema(recordedSettingsV9.names, {
  ...settingsRecordedV5.shape.values.shape, ...relatedValuesShapeV1, 'related.context': contextListV1,
});
export type SettingsRecordedV9 = z.infer<typeof settingsRecordedV9>;

export const reviewConfiguredV21 = z.strictObject({ ...reviewConfiguredV4.shape, settings: settingsRecordedV8 }).superRefine(refineRecordedConfiguration);
export type ReviewConfigurationV21 = z.infer<typeof reviewConfiguredV21>;
export const reviewConfiguredV22 = z.strictObject({ ...reviewConfiguredV4.shape, settings: settingsRecordedV9 }).superRefine(refineRecordedConfiguration);
export type ReviewConfigurationV22 = z.infer<typeof reviewConfiguredV22>;

/**
 * The settings version 10 of the record holds (R1, TD4 of a policy that
 * approves with any worst case): version 9's names, and the 4 values of
 * the policy, with `minor-ok-any-worst-case` after the 3 of version 3.
 * Frozen here for the reason `recordedSettingsV1` is: a test holds it
 * equal to the settings registry.
 */
export const recordedSettingsV10 = {
  names: recordedSettingsV9.names,
  approvalPolicies: ['never', 'clean', 'minor-ok', 'minor-ok-any-worst-case'],
} as const;

const approvalPolicySchemaV2 = z.enum(recordedSettingsV10.approvalPolicies);

/**
 * Version 10 of the record of the settings (R1, TD4 of a policy that
 * approves with any worst case): version 9's, with the value of
 * `review.approval` from the 4 values of version 10. It adds no name, so
 * the fold tells a run that records it from the field `worstCaseLimits`
 * that `review.configured@23` sets, not from its names (TD7).
 */
export const settingsRecordedV10 = contextSettingsSchema(recordedSettingsV10.names, {
  ...settingsRecordedV9.shape.values.shape, 'review.approval': approvalPolicySchemaV2,
});
export type SettingsRecordedV10 = z.infer<typeof settingsRecordedV10>;

/**
 * `review.configured` of a run of a pull request that records the
 * settings at version 10 (R1, R9, TD4 of a policy that approves with any
 * worst case): version 22's payload with its settings at version 10 of
 * the record. Such a run prepares each publication at
 * `publish.prepared@4`, whatever its policy.
 */
export const reviewConfiguredV23 = z.strictObject({ ...reviewConfiguredV4.shape, settings: settingsRecordedV10 }).superRefine(refineRecordedConfiguration);
export type ReviewConfigurationV23 = z.infer<typeof reviewConfiguredV23>;

/**
 * The limit of the grade and the limit of the worst case of each
 * approving policy of version 3 of the approval decision (Table 1, TD1,
 * TD2 of the design of a policy that approves with any worst case). The
 * limit `high` of the worst case excludes no worst case: it is the rule
 * of `minor-ok-any-worst-case`. The schema and the reducer of
 * `publish.prepared@4` check the limits against this table with code of
 * their own, so a later policy is a new version, not an edit of this
 * one; versions 2 and 3 keep `approvalLimitsV1`.
 */
export const approvalLimitsV2 = {
  clean: { grade: 'low', worstCase: 'low' },
  'minor-ok': { grade: 'medium', worstCase: 'medium' },
  'minor-ok-any-worst-case': { grade: 'medium', worstCase: 'high' },
} as const;

/**
 * Version 3 of the approval decision, which `publish.prepared@4` records
 * (R2, R3, TD1 of a policy that approves with any worst case): version
 * 2's parts, with a policy of the 4 values of version 10 of the record of
 * the settings. The limits of its conditions are those of
 * `approvalLimitsV2`.
 */
const approvalDecisionSchemaV3 = z.strictObject({
  ...approvalDecisionSchemaV2.shape,
  policy: approvalPolicySchemaV2,
});
export type ApprovalDecisionRecordV3 = z.infer<typeof approvalDecisionSchemaV3>;

/**
 * A publication of a run configured at `review.configured@23`, before its
 * post (R2, R3, TD1, TD2 of a policy that approves with any worst case):
 * version 3's fields with the approval decision at version 3, held to
 * every rule of version 3 with the limits of `approvalLimitsV2`.
 */
export const publishPreparedV4 = z.strictObject({
  ...publishPreparedShapeV1,
  event: reviewEventSchemaV1,
  approval: approvalDecisionSchemaV3,
}).superRefine(refineApprovalPublication((policy: keyof typeof approvalLimitsV2) => approvalLimitsV2[policy]));
export type PublishPreparedV4 = z.infer<typeof publishPreparedV4>;

/**
 * The vocabulary version 20 of the review events records (R10, TD2 of the
 * minor findings in the posted review): version 19's words, with the 4
 * places of a finding, the 2 of version 11 and the 2 places of a minor
 * finding that a setting moves, in the list of the minor findings and not
 * in the review. Frozen here for the reason `reviewVocabularyV1` is: a
 * test holds it equal to today's vocabulary.
 */
export const reviewVocabularyV20 = {
  ...reviewVocabularyV19,
  findingPlaces: ['line', 'body', 'minor-list', 'not-in-the-review'],
} as const;

const vocabularyV20 = reviewVocabularyV20;

/** The general setting and the 2 settings of the minor findings, in the registry's order (R1, R16 of the minor findings in the posted review). */
const minorSettingNamesV1 = ['publish.minor.all', 'publish.minor.fix', 'publish.minor.ask'] as const;

/**
 * The settings version 11 of the record holds (R1, R16, TD5 of the minor
 * findings in the posted review): version 10's names with the general
 * setting and the 2 settings of the minor findings, those 3 names apart,
 * and the 3 values each of them takes. Frozen here for the reason
 * `recordedSettingsV1` is: a test holds it equal to the settings registry.
 */
export const recordedSettingsV11 = {
  names: [...recordedSettingsV10.names, ...minorSettingNamesV1],
  minor: minorSettingNamesV1,
  minorValues: ['individual', 'listed', 'counted'],
} as const;

const minorValueSchemaV1 = z.enum(recordedSettingsV11.minorValues);

/**
 * Whether a record names the layer of each of the 3 settings of the minor
 * findings, which every run that records their values does, and gives the
 * general setting a value exactly when a layer above the default sets it,
 * as it has no default value.
 */
const refineMinorLayers = (recorded: { readonly values: Readonly<Record<string, unknown>>; readonly layers: Readonly<Partial<Record<string, unknown>>> }, context: z.RefinementCtx): void => {
  if (!minorSettingNamesV1.every((name) => recorded.layers[name] !== undefined)) context.addIssue({ code: 'custom', message: 'the layer of each setting of the minor findings is recorded', path: ['layers'] });
  if ((recorded.values['publish.minor.all'] === null) !== (recorded.layers['publish.minor.all'] === 'default')) context.addIssue({ code: 'custom', message: 'the general setting of the minor findings has a value exactly when a layer above the default sets it', path: ['values', 'publish.minor.all'] });
};

/**
 * Version 11 of the record of the settings (R1, R16, TD5 of the minor
 * findings in the posted review): version 10's, with the value of each of
 * the 2 settings of the minor findings, and the value of the general
 * setting, null when no layer sets it, each with its layer. Only a
 * read-only run of a pull request records it, at `review.configured@24`.
 */
export const settingsRecordedV11 = contextSettingsSchema(recordedSettingsV11.names, {
  ...settingsRecordedV10.shape.values.shape,
  'publish.minor.all': minorValueSchemaV1.nullable(),
  'publish.minor.fix': minorValueSchemaV1,
  'publish.minor.ask': minorValueSchemaV1,
}).superRefine(refineMinorLayers);
export type SettingsRecordedV11 = z.infer<typeof settingsRecordedV11>;

/**
 * `review.configured` of a run of a pull request that records the
 * settings at version 11 (R1, R12, TD5 of the minor findings in the
 * posted review): version 23's payload with its settings at version 11 of
 * the record. Such a run prepares each publication at
 * `publish.prepared@5`, whatever the values of its settings.
 */
export const reviewConfiguredV24 = z.strictObject({ ...reviewConfiguredV4.shape, settings: settingsRecordedV11 }).superRefine(refineRecordedConfiguration);
export type ReviewConfigurationV24 = z.infer<typeof reviewConfiguredV24>;

/** The 4 settings of the related repositories, with the owner list, in the registry's order (R1 of the related repositories of a listed owner). */
const relatedSettingNamesV2 = ['related.repositories', 'related.owners', 'related.clones', 'related.context'] as const;

/**
 * The settings version 12 of the record holds (R1, TD9 of the related
 * repositories of a listed owner): version 8's names with the owner list,
 * in the registry's order, which a run that fixes and a run of no pull
 * request record. Frozen here for the reason `recordedSettingsV1` is.
 */
export const recordedSettingsV12 = {
  names: [
    'review.base', ...existingSettingNamesV1, 'scope.default', 'scope.exclude',
    'checks.build', 'checks.typecheck', 'checks.lint', 'checks.test', 'checks.timeout_minutes',
    'tools.path', 'conventions.user_rules', ...relatedSettingNamesV2, 'budget.usd', 'run.concurrency',
    'runtimes.claude.strong', 'runtimes.claude.fast', 'runtimes.claude.executable', 'runtimes.claude.args',
    'runtimes.codex.strong', 'runtimes.codex.fast', 'runtimes.codex.executable', 'runtimes.codex.args', 'runtimes.codex.windows_sandbox',
  ],
} as const;

/**
 * The settings version 13 of the record holds (R1, TD9 of the related
 * repositories of a listed owner): version 11's names with the owner list,
 * in the registry's order, which a read-only run of a pull request
 * records. Frozen here for the reason `recordedSettingsV1` is: a test holds
 * it equal to the settings registry.
 */
export const recordedSettingsV13 = {
  names: [
    'review.base', 'review.language', 'review.approval', ...existingSettingNamesV1, 'scope.default', 'scope.exclude',
    'checks.build', 'checks.typecheck', 'checks.lint', 'checks.test', 'checks.timeout_minutes',
    'tools.path', 'conventions.user_rules', ...relatedSettingNamesV2, 'budget.usd', 'run.concurrency',
    'runtimes.claude.strong', 'runtimes.claude.fast', 'runtimes.claude.executable', 'runtimes.claude.args',
    'runtimes.codex.strong', 'runtimes.codex.fast', 'runtimes.codex.executable', 'runtimes.codex.args', 'runtimes.codex.windows_sandbox',
    'github.executable', 'github.args', ...minorSettingNamesV1,
  ],
} as const;

/** The owner list as a record holds it: each owner in its form, with its host in lower case, and each one time with no difference of case. */
const ownerListV1 = z.array(z.string().refine((owner) => ownerProblem(owner) === null && normalIdentity(owner) === owner))
  .max(relatedListLimitV1)
  .refine((owners) => new Set(owners.map(comparableIdentity)).size === owners.length);

/** Whether a record names the layer of the owner list, which every run that records its value does. */
const refineOwnersLayer = (recorded: { readonly layers: Readonly<Partial<Record<string, unknown>>> }, context: z.RefinementCtx): void => {
  if (recorded.layers['related.owners'] === undefined) context.addIssue({ code: 'custom', message: 'the layer of related.owners is recorded', path: ['layers'] });
};

/**
 * Version 12 of the record of the settings (R1, TD9 of the related
 * repositories of a listed owner): version 8's, with the owner list and its
 * layer. A run that fixes and a run of no pull request record it, at
 * `review.configured@25`.
 */
export const settingsRecordedV12 = contextSettingsSchema(recordedSettingsV12.names, {
  ...settingsRecordedV8.shape.values.shape, 'related.owners': ownerListV1,
}).superRefine(refineOwnersLayer);
export type SettingsRecordedV12 = z.infer<typeof settingsRecordedV12>;

/**
 * Version 13 of the record of the settings (R1, TD9 of the related
 * repositories of a listed owner): version 11's, with the owner list and
 * its layer. Only a read-only run of a pull request records it, at
 * `review.configured@26`.
 */
export const settingsRecordedV13 = contextSettingsSchema(recordedSettingsV13.names, {
  ...settingsRecordedV11.shape.values.shape, 'related.owners': ownerListV1,
}).superRefine(refineMinorLayers).superRefine(refineOwnersLayer);
export type SettingsRecordedV13 = z.infer<typeof settingsRecordedV13>;

/**
 * `review.configured` of a run that fixes and of a run of no pull request,
 * with the owner list (R1, R15, TD9 of the related repositories of a listed
 * owner): version 21's payload with its settings at version 12 of the
 * record. A run whose permitted list or whose owner list has a value has
 * the phase `related`; a run with the 2 empty lists skips it (R2).
 */
export const reviewConfiguredV25 = z.strictObject({ ...reviewConfiguredV4.shape, settings: settingsRecordedV12 }).superRefine(refineRecordedConfiguration);
export type ReviewConfigurationV25 = z.infer<typeof reviewConfiguredV25>;

/**
 * `review.configured` of a read-only run of a pull request, with the owner
 * list (R1, R15, TD9 of the related repositories of a listed owner):
 * version 24's payload with its settings at version 13 of the record. Such
 * a run prepares each publication at `publish.prepared@5`, as a run at
 * version 24 does.
 */
export const reviewConfiguredV26 = z.strictObject({ ...reviewConfiguredV4.shape, settings: settingsRecordedV13 }).superRefine(refineRecordedConfiguration);
export type ReviewConfigurationV26 = z.infer<typeof reviewConfiguredV26>;

/**
 * The settings version 14 of the record holds (R1, TD2 of the review that
 * gives requests): version 13's names with the form of the posted review,
 * in the registry's order, and the 2 forms it takes. Only a read-only run
 * of a pull request records them. Frozen here for the reason
 * `recordedSettingsV1` is: a test holds it equal to the settings registry.
 */
export const recordedSettingsV14 = {
  names: [...recordedSettingsV13.names, 'publish.form'],
  publishForms: ['report', 'requests'],
} as const;

const publishFormSchemaV1 = z.enum(recordedSettingsV14.publishForms);

/** Whether a record names the layer of the form of the posted review, which every run that records its value does. */
const refineFormLayer = (recorded: { readonly layers: Readonly<Partial<Record<string, unknown>>> }, context: z.RefinementCtx): void => {
  if (recorded.layers['publish.form'] === undefined) context.addIssue({ code: 'custom', message: 'the layer of publish.form is recorded', path: ['layers'] });
};

/**
 * Version 14 of the record of the settings (R1, TD2 of the review that
 * gives requests): version 13's, with the form of the posted review and
 * its layer. Only a read-only run of a pull request records it, at
 * `review.configured@27` or `@28`.
 */
export const settingsRecordedV14 = contextSettingsSchema(recordedSettingsV14.names, {
  ...settingsRecordedV13.shape.values.shape, 'publish.form': publishFormSchemaV1,
}).superRefine(refineMinorLayers).superRefine(refineOwnersLayer).superRefine(refineFormLayer);
export type SettingsRecordedV14 = z.infer<typeof settingsRecordedV14>;

/**
 * `review.configured` of a read-only run of a pull request, with the form
 * of the posted review (R1, R19, TD2 of the review that gives requests):
 * version 26's payload with its settings at version 14 of the record. Such
 * a run prepares each publication at `publish.prepared@6`, whatever the
 * form.
 */
export const reviewConfiguredV27 = z.strictObject({ ...reviewConfiguredV4.shape, settings: settingsRecordedV14 }).superRefine(refineRecordedConfiguration);
export type ReviewConfigurationV27 = z.infer<typeof reviewConfiguredV27>;

/**
 * The rules of the places of a publication of version 5 (Table 2, R10,
 * TD2 of the minor findings in the posted review): each finding has one
 * place; a finding on its line has its line on the diff; a finding in the
 * body has any reason but that; and a minor finding in the list of the
 * minor findings or not in the review has the reason its line gives, any
 * reason but `left`. The fold holds the 2 new places to the settings the
 * run recorded.
 */
function refinePlacesV5(prepared: PlacedFindings, context: z.RefinementCtx): void {
  refineAcceptedPlaces(prepared, acceptsPlaceV5, context);
}

/** Whether Table 2 of the minor findings in the posted review accepts a place with its reason. */
const acceptsPlaceV5 = (place: PlacedFindings['places'][number]): boolean => (place.place === 'line' ? place.reason === 'on-the-diff' : place.place === 'body' ? place.reason !== 'on-the-diff' : place.reason !== 'left');

/** The one rule of versions 5 and 6 of the places: each finding has one place, and `accepts` takes each place with its reason. */
function refineAcceptedPlaces(prepared: PlacedFindings, accepts: typeof acceptsPlaceV5, context: z.RefinementCtx): void {
  const findings = prepared.places.map((place) => place.finding);
  if (new Set(findings).size !== findings.length) context.addIssue({ code: 'custom', message: 'each finding has one place', path: ['places'] });
  prepared.places.forEach((place, index) => {
    if (!accepts(place)) context.addIssue({ code: 'custom', message: `a finding has the place ${place.place} with the reason ${place.reason}, which Table 2 does not accept`, path: ['places', index] });
  });
}

/**
 * A publication of a run configured at `review.configured@24`, before its
 * post (R10, TD2, TD5 of the minor findings in the posted review): version
 * 4's fields, with the place of each finding from the 4 places of version
 * 20 of the vocabulary under the rule of `refinePlacesV5`, and every rule
 * of version 4 of the approval decision with the limits of
 * `approvalLimitsV2`.
 */
export const publishPreparedV5 = z.strictObject({
  ...publishPreparedShapeV1,
  places: z.array(z.strictObject({
    finding: candidateIdSchema,
    place: z.enum(vocabularyV20.findingPlaces),
    reason: z.enum(vocabularyV11.placeReasons),
  })).max(2000),
  event: reviewEventSchemaV1,
  approval: approvalDecisionSchemaV3,
}).superRefine(refineApprovalPublication((policy: keyof typeof approvalLimitsV2) => approvalLimitsV2[policy], refinePlacesV5));
export type PublishPreparedV5 = z.infer<typeof publishPreparedV5>;

/**
 * The rules of the places of a publication of version 6 (R17, TD10 of the
 * review that gives requests): with the form `report`, the rules of
 * version 5; with the form `requests`, those rules, and the place
 * `not-in-the-review` with each reason, so also `left`, for a finding the
 * review only counts. The fold holds the places to what the run recorded.
 */
function refinePlacesV6(prepared: PlacedFindings & { readonly form: (typeof recordedSettingsV14.publishForms)[number] }, context: z.RefinementCtx): void {
  refineAcceptedPlaces(prepared, prepared.form === 'report' ? acceptsPlaceV5 : (place) => place.place === 'not-in-the-review' || acceptsPlaceV5(place), context);
}

/**
 * A publication of a run configured at `review.configured@27` or `@28`,
 * before its post (R17, TD2, TD10 of the review that gives requests):
 * version 5's fields with the form of the posted review, and the places
 * under the rule of `refinePlacesV6`.
 */
export const publishPreparedV6 = z.strictObject({
  ...publishPreparedV5.shape,
  form: publishFormSchemaV1,
}).superRefine(refineApprovalPublication((policy: keyof typeof approvalLimitsV2) => approvalLimitsV2[policy], refinePlacesV6));
export type PublishPreparedV6 = z.infer<typeof publishPreparedV6>;

/** The most entries the namer's answer holds, and the most a run reads (TD11, PD17 of a review that reads related repositories). */
export const relatedLimitsV1 = { entries: 20, read: 5, repository: 300, revision: 300, reason: 500, quote: 1000, note: 1000, path: 1000, detail: 300 } as const;

/** A revision as an entry gives it: its kind and its name, as the namer wrote them. */
const relatedRevisionSchemaV1 = z.strictObject({ kind: z.enum(vocabularyV19.revisionKinds), name: z.string().min(1).max(relatedLimitsV1.revision) });

/**
 * The text that states the relation of an entry, with the words the namer
 * quotes from it: a commit message of the change by its name, the title or
 * the description of the pull request, or a file by its path. The name or
 * the path is null when the answer gave none, an entry the check gives the
 * cause `no-source`.
 */
const relatedSourceSchemaV1 = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('commit'), commit: z.string().min(1).max(64).nullable(), quote: z.string().max(relatedLimitsV1.quote) }),
  z.strictObject({ kind: z.literal('pull-request'), quote: z.string().max(relatedLimitsV1.quote) }),
  z.strictObject({ kind: z.literal('file'), path: z.string().min(1).max(relatedLimitsV1.path).nullable(), quote: z.string().max(relatedLimitsV1.quote) }),
]);
const relatedSourceSchemaV2 = z.discriminatedUnion('kind', [
  ...relatedSourceSchemaV1.options,
  z.strictObject({ kind: z.literal('context'), document: z.string().max(64).nullable(), quote: z.string().max(relatedLimitsV1.quote) }),
]);
export type RelatedSource = z.infer<typeof relatedSourceSchemaV2>;

/**
 * One entry of the namer as the check recorded it (R5, R6): the identity,
 * the revision, the reason and the source as the namer gave them, with the
 * identity's host and a commit's name in lower case when they are in their
 * form; `accepted` or the cause the check gave; and for a source of the
 * kind `file` that code read, whether the state at the base and the state
 * after the change contain the quote, else null.
 */
const relatedEntrySchemaV1 = z.strictObject({
  repository: z.string().min(1).max(relatedLimitsV1.repository),
  revision: relatedRevisionSchemaV1.nullable(),
  reason: z.string().min(1).max(relatedLimitsV1.reason),
  source: relatedSourceSchemaV1,
  state: z.union([z.literal('accepted'), z.enum(vocabularyV19.namedCauses)]),
  found: z.strictObject({ base: z.boolean(), change: z.boolean() }).nullable(),
}).refine((entry) => entry.found === null || entry.source.kind === 'file', { message: 'only a file source records where the quote is', path: ['found'] });
const relatedEntrySchemaV2 = z.strictObject({ ...relatedEntrySchemaV1.shape, source: relatedSourceSchemaV2 })
  .refine((entry) => entry.found === null || entry.source.kind === 'file');

/**
 * The vocabulary version 21 of the review events records (TD9 of the
 * related repositories of a listed owner): version 20's words, with the
 * cause of an entry whose readers code did not confirm, the cause of a
 * commit that GitHub did not confirm, and the 3 visibilities of a
 * repository. Frozen here for the reason `reviewVocabularyV1` is: a test
 * holds it equal to today's vocabulary.
 */
export const reviewVocabularyV21 = {
  ...reviewVocabularyV20,
  namedCauses: [...reviewVocabularyV19.namedCauses, 'not-confirmed'],
  resolvedCauses: [...reviewVocabularyV19.resolvedCauses, 'commit-not-confirmed'],
  visibilities: ['public', 'internal', 'private'],
} as const;

const vocabularyV21 = reviewVocabularyV21;

/**
 * The vocabulary version 22 of the review events records (R13, R14, TD6 of
 * the review that gives requests): version 21's words, with the 5 pieces
 * of the short texts among the parts of the writer's answer, the fields of
 * those texts, the rules of the language that the engine counts in them,
 * and the 2 forms of the posted review, which version 14 of the recorded
 * settings also names. Frozen here for the reason `reviewVocabularyV1`
 * is: a test holds it equal to today's vocabulary.
 */
export const reviewVocabularyV22 = {
  ...reviewVocabularyV21,
  explanationParts: [...reviewVocabularyV21.explanationParts, 'short-change', 'short-look', 'short-risk', 'short-finding', 'short-accepted'],
  shortFields: ['change', 'text', 'risk', 'title', 'problem', 'unconfirmed', 'request', 'done', 'departure', 'choice', 'question', 'means', 'cost', 'rule', 'recommendation'],
  languageRules: ['length', 'sentences', 'sentence-length', 'word', 'semicolon', 'contraction', 'name'],
  publishForms: recordedSettingsV14.publishForms,
} as const;

const vocabularyV22 = reviewVocabularyV22;

/**
 * A part of the writer's answer that no answer passed, as version 6 of
 * the explanation names it (R13 of the review that gives requests): those
 * of version 5, or a piece of the short texts: the change, the places to
 * look, the facts not confirmed of the risk, the texts of one finding that
 * the review asks about, or what the change accepts for one finding.
 */
const droppedPartSchemaV6 = z.discriminatedUnion('part', [
  ...droppedPartSchemaV5.options,
  z.strictObject({ part: z.literal(vocabularyV22.explanationParts[9]), failures: partFailuresSchemaV1 }),
  z.strictObject({ part: z.literal(vocabularyV22.explanationParts[10]), failures: partFailuresSchemaV1 }),
  z.strictObject({ part: z.literal(vocabularyV22.explanationParts[11]), failures: partFailuresSchemaV1 }),
  z.strictObject({ part: z.literal(vocabularyV22.explanationParts[12]), finding: candidateIdSchema, failures: partFailuresSchemaV1 }),
  z.strictObject({ part: z.literal(vocabularyV22.explanationParts[13]), finding: candidateIdSchema, failures: partFailuresSchemaV1 }),
]);
export type DroppedPartV6 = z.infer<typeof droppedPartSchemaV6>;

const languageFieldsV1 = { field: z.enum(vocabularyV22.shortFields), rule: z.enum(vocabularyV22.languageRules) };

/**
 * One rule of the language that one text of a kept piece fails (TD6, M5 of
 * the review that gives requests): the piece, its finding when it has one,
 * the field of the text and the rule, and no text of the writer. Two texts
 * of one piece in the same field, such as 2 places to look or 2 options,
 * give 2 equal entries.
 */
const languageFailureSchemaV1 = z.discriminatedUnion('part', [
  z.strictObject({ part: z.literal(vocabularyV22.explanationParts[9]), ...languageFieldsV1 }),
  z.strictObject({ part: z.literal(vocabularyV22.explanationParts[10]), ...languageFieldsV1 }),
  z.strictObject({ part: z.literal(vocabularyV22.explanationParts[11]), ...languageFieldsV1 }),
  z.strictObject({ part: z.literal(vocabularyV22.explanationParts[12]), finding: candidateIdSchema, ...languageFieldsV1 }),
  z.strictObject({ part: z.literal(vocabularyV22.explanationParts[13]), finding: candidateIdSchema, ...languageFieldsV1 }),
]);
export type LanguageFailure = z.infer<typeof languageFailureSchemaV1>;

/** The most failures of the language one explanation records. */
export const recordedLanguageFailuresV1 = 10_000;

const refineExplanationV6 = refineExplanation(
  ['conclusion', 'areas', 'refuted', 'core', 'conditions', 'left', 'not-examined', 'short-change', 'short-look', 'short-risk'],
  'its summary, its areas, its refuted lines, its core, its conditions, its findings left as is, what the review did not examine and the short texts of the review',
);

/**
 * The writer's explanation of a run configured at `review.configured@27`
 * or `@28` with the form `requests` (R13, TD6 of the review that gives
 * requests): version 5's fields, its answer frozen in the shape of the writer's sixth
 * answer, its dropped parts named by version 6, and `language`, the
 * failures of the language that stay in the pieces it keeps. A dropped
 * piece shows no text, so it has none; and so has an explanation with no
 * answer. A finding marked unexplained has no short texts, so its piece is
 * not dropped. The fold holds it to such a run, once.
 */
export const explanationRecordedV6 = z.strictObject({
  workerId: z.uuid().nullable(),
  answer: artifactReferenceSchema.nullable(),
  dropped: z.array(droppedPartSchemaV6).max(6011),
  unexplained: z.array(candidateIdSchema).max(2000),
  language: z.array(languageFailureSchemaV1).max(recordedLanguageFailuresV1),
}).superRefine((recorded, context) => {
  refineExplanationV6(recorded, context);
  const dropped = new Set(recorded.dropped.map(partName));
  if (recorded.unexplained.some((id) => dropped.has(`short-finding ${id}`))) context.addIssue({ code: 'custom', message: 'a finding marked unexplained has no short texts to drop', path: ['unexplained'] });
  if (recorded.language.some((failure) => dropped.has(partName(failure)))) context.addIssue({ code: 'custom', message: 'a dropped piece has no failure of the language', path: ['language'] });
  if (recorded.answer === null && recorded.language.length > 0) context.addIssue({ code: 'custom', message: 'an explanation with no answer has no failure of the language', path: ['language'] });
});
export type ExplanationRecordedV6 = z.infer<typeof explanationRecordedV6>;

/**
 * An entry of a run whose owner list has a value (R9 of the related
 * repositories of a listed owner): version 2's, whose state can also be
 * `waits`, for an entry whose last state needs an answer of GitHub or
 * follows one that does, and the cause `not-confirmed`.
 */
const relatedEntrySchemaV3 = z.strictObject({ ...relatedEntrySchemaV2.shape, state: z.union([z.literal('accepted'), z.literal('waits'), z.enum(vocabularyV21.namedCauses)]) })
  .refine((entry) => entry.found === null || entry.source.kind === 'file', { message: 'only a file source records where the quote is', path: ['found'] });
export type RelatedEntry = z.infer<typeof relatedEntrySchemaV3>;

/**
 * The answer of the namer and the result of its check (R4 to R6, R15),
 * recorded before code talks to a remote: the worker, each entry in the
 * order of the answer, and the note for a reader of the report. At most 5
 * entries are accepted.
 */
export const relatedNamedV1 = z.strictObject({
  workerId: z.uuid(),
  entries: z.array(relatedEntrySchemaV1).max(relatedLimitsV1.entries),
  note: z.string().max(relatedLimitsV1.note),
}).refine((named) => named.entries.filter((entry) => entry.state === 'accepted').length <= relatedLimitsV1.read, { message: `at most ${String(relatedLimitsV1.read)} entries are accepted`, path: ['entries'] });
export const relatedNamedV2 = z.strictObject({
  ...relatedNamedV1.shape,
  entries: z.array(relatedEntrySchemaV2).max(relatedLimitsV1.entries),
}).refine((named) => named.entries.filter((entry) => entry.state === 'accepted').length <= relatedLimitsV1.read);
/**
 * The answer of the namer in a run whose owner list has a value (R9, TD3 of
 * the related repositories of a listed owner), recorded before code asks
 * GitHub: each state that is not `waits` is the last one, and
 * `related.readers@1` gives the last state of each other entry. The limit
 * of the accepted entries does not count one that waits.
 */
export const relatedNamedV3 = z.strictObject({
  ...relatedNamedV1.shape,
  entries: z.array(relatedEntrySchemaV3).max(relatedLimitsV1.entries),
}).refine((named) => named.entries.filter((entry) => entry.state === 'accepted').length <= relatedLimitsV1.read, { message: `at most ${String(relatedLimitsV1.read)} entries are accepted`, path: ['entries'] });
export type RelatedNamed = z.infer<typeof relatedNamedV3>;

/** The full name of a commit of SHA-1, in lower case. */
const relatedCommitSchemaV1 = z.string().regex(/^[0-9a-f]{40}$/);

/** One line of detail of a failure: the first line of the error of git, with no user, password or path of a local clone. */
const relatedDetailSchemaV1 = z.string().min(1).max(relatedLimitsV1.detail);

/**
 * What GitHub answered about the readers of the review, and the last state
 * of each entry that waited (R4, R9 of the related repositories of a listed
 * owner), recorded before code finds a commit: each repository that code
 * asked for, in the order of the calls, with its visibility, or null with
 * one line of detail; and each entry that waited, by its place in the
 * answer from 1, with its last state. One answer has at most 20 entries, so
 * code asks for at most 21 repositories, the one under review included.
 */
export const relatedReadersV1 = z.strictObject({
  repositories: z.array(z.strictObject({
    repository: z.string().max(relatedLimitsV1.repository).refine((identity) => identityProblem(identity) === null && normalIdentity(identity) === identity),
    visibility: z.enum(vocabularyV21.visibilities).nullable(),
    detail: relatedDetailSchemaV1.nullable(),
  }).refine((answer) => (answer.visibility === null) === (answer.detail !== null), { message: 'the detail is recorded exactly with no visibility', path: ['detail'] }))
    .max(relatedLimitsV1.entries + 1)
    .refine((answers) => new Set(answers.map((answer) => comparableIdentity(answer.repository))).size === answers.length, { message: 'code asks for each repository once' }),
  entries: z.array(z.strictObject({
    place: z.number().int().min(1).max(relatedLimitsV1.entries),
    state: z.enum(['accepted', 'duplicate', 'limit', 'not-confirmed']),
  })).min(1).max(relatedLimitsV1.entries),
}).refine((readers) => new Set(readers.entries.map((entry) => entry.place)).size === readers.entries.length, { message: 'each entry gets one last state', path: ['entries'] });
export type RelatedReaders = z.infer<typeof relatedReadersV1>;

export const contextLimitsV1 = { documents: 128, bytes: 1024 * 1024, listing: 16 * 1024 * 1024 } as const;
export const contextCausesV1 = ['unresolved', 'not-found', 'unreachable', 'timeout', 'no-documents', 'document-limit', 'invalid-document', 'read-failed'] as const;
export type ContextCause = (typeof contextCausesV1)[number];

const contextPreparationFieldsV1 = {
  position: z.number().int().min(1).max(5),
  repository: contextIdentityV1,
  startedAt: z.iso.datetime(),
  endedAt: z.iso.datetime(),
};
const contextCommitFieldsV1 = {
  commit: relatedCommitSchemaV1,
  by: z.enum(['remote', 'local']),
};
const contextObjectSourceV1 = z.enum(['store', 'local', 'remote']);
const contextDocumentsV1 = z.array(z.strictObject({ path: z.string().refine(documentPath), blob: artifactReferenceSchema }))
  .min(1).max(contextLimitsV1.documents)
  .refine((documents) => documents.every((doc, i) => i === 0 || comparePaths(documents[i - 1]!.path, doc.path) < 0)
    && documents.reduce((sum, doc) => sum + doc.blob.bytes, 0) <= contextLimitsV1.bytes,
  'context preparation must keep a complete ordered set of documents on success');

/** Four preparation stages retain the same wire fields and completed facts. */
export const relatedContextV1 = z.union([
  z.strictObject({
    ...contextPreparationFieldsV1,
    commit: z.null(), by: z.null(), from: z.null(), documents: z.array(z.never()),
    cause: z.enum(['unresolved', 'unreachable', 'timeout']), detail: relatedDetailSchemaV1,
  }),
  z.strictObject({
    ...contextPreparationFieldsV1, ...contextCommitFieldsV1,
    from: z.null(), documents: z.array(z.never()),
    cause: z.enum(['not-found', 'unreachable', 'timeout']), detail: relatedDetailSchemaV1,
  }),
  z.strictObject({
    ...contextPreparationFieldsV1, ...contextCommitFieldsV1,
    from: contextObjectSourceV1, documents: z.array(z.never()),
    cause: z.enum(['timeout', 'no-documents', 'document-limit', 'invalid-document', 'read-failed']), detail: relatedDetailSchemaV1,
  }),
  z.strictObject({
    ...contextPreparationFieldsV1, ...contextCommitFieldsV1,
    from: contextObjectSourceV1, documents: contextDocumentsV1,
    cause: z.null(), detail: z.null(),
  }),
]);
export type RelatedContext = z.infer<typeof relatedContextV1>;

/** Which fields of a resolution are recorded together, at each version of it. */
const refineResolution = (entry: { readonly commit: string | null; readonly by: string | null; readonly cause: string | null; readonly detail: string | null }, context: z.RefinementCtx): void => {
  if ((entry.commit === null) !== (entry.by === null)) context.addIssue({ code: 'custom', message: 'a commit is recorded exactly with what gave it', path: ['by'] });
  if ((entry.cause === null) !== (entry.detail === null)) context.addIssue({ code: 'custom', message: 'a cause is recorded exactly with its detail', path: ['detail'] });
  if (entry.cause === null && entry.commit === null) context.addIssue({ code: 'custom', message: 'an entry has a commit, a cause or both', path: ['cause'] });
  if (entry.cause !== null && (entry.cause === 'checkout') !== (entry.commit !== null)) context.addIssue({ code: 'custom', message: 'only the cause checkout keeps the commit', path: ['commit'] });
};

/**
 * What the step that finds and gets the commits gave one accepted entry
 * (R7 to R9): its place in the answer from 1, the full name of the commit
 * with what gave it, and a cause with one line of detail. An entry has a
 * commit, a cause or both: the cause `checkout` keeps the commit, and each
 * other cause has none.
 */
const relatedResolutionSchemaV1 = z.strictObject({
  place: z.number().int().min(1).max(relatedLimitsV1.entries),
  commit: relatedCommitSchemaV1.nullable(),
  by: z.enum(vocabularyV19.commitMarks).nullable(),
  cause: z.enum(vocabularyV19.resolvedCauses).nullable(),
  detail: relatedDetailSchemaV1.nullable(),
}).superRefine(refineResolution);
/** The same in a run whose owner list has a value, with the cause of a commit that GitHub did not confirm (R7, TD10 of the related repositories of a listed owner). */
const relatedResolutionSchemaV2 = z.strictObject({ ...relatedResolutionSchemaV1.shape, cause: z.enum(vocabularyV21.resolvedCauses).nullable() }).superRefine(refineResolution);
export type RelatedResolution = z.infer<typeof relatedResolutionSchemaV2>;

/** One fetch of a commit into the store: the entry, where the objects came from, and its start and its end. */
const relatedFetchSchemaV1 = z.strictObject({
  place: z.number().int().min(1).max(relatedLimitsV1.entries),
  from: z.enum(['local', 'remote']),
  startedAt: z.iso.datetime(),
  endedAt: z.iso.datetime(),
});

/**
 * The commits of the accepted entries (R7, R15), recorded after each fetch
 * ended and before the triage starts: one resolution for each accepted
 * entry, each once, and each fetch with its times.
 */
export const relatedResolvedV1 = z.strictObject({
  entries: z.array(relatedResolutionSchemaV1).max(relatedLimitsV1.read),
  fetches: z.array(relatedFetchSchemaV1).max(relatedLimitsV1.read),
}).refine((resolved) => new Set(resolved.entries.map((entry) => entry.place)).size === resolved.entries.length, { message: 'each entry is resolved once', path: ['entries'] });
/** The commits of the accepted entries in a run whose owner list has a value (R7, TD10 of the related repositories of a listed owner): version 1's fields, whose cause can be `commit-not-confirmed`. */
export const relatedResolvedV2 = z.strictObject({
  ...relatedResolvedV1.shape,
  entries: z.array(relatedResolutionSchemaV2).max(relatedLimitsV1.read),
}).refine((resolved) => new Set(resolved.entries.map((entry) => entry.place)).size === resolved.entries.length, { message: 'each entry is resolved once', path: ['entries'] });
export type RelatedResolved = z.infer<typeof relatedResolvedV2>;

/** The namer failed 2 times, and the run goes on with no related tree (R10). */
export const relatedFailedV1 = z.strictObject({ reason: recordedTextSchema });
export type RelatedFailed = z.infer<typeof relatedFailedV1>;

/**
 * The related trees a later invocation cannot make again (R17), recorded
 * before the next worker starts: the phase of that worker, and the place of
 * each entry with one line of detail.
 */
export const relatedLostV1 = z.strictObject({
  phase: phaseSchemaV19,
  entries: z.array(z.strictObject({ place: z.number().int().min(1).max(relatedLimitsV1.entries), detail: relatedDetailSchemaV1 })).min(1).max(relatedLimitsV1.read),
}).refine((lost) => new Set(lost.entries.map((entry) => entry.place)).size === lost.entries.length, { message: 'each tree is lost once', path: ['entries'] });
export type RelatedLost = z.infer<typeof relatedLostV1>;

/** The most citations one `related.cited@1` records. */
export const citedLimitV1 = 2000;

/**
 * The citations of related trees in the texts a report shows, with the
 * result of each check (R13): the citation as it is written, its parts,
 * the place of the text, the kind of text and its id, and the result.
 */
export const relatedCitedV1 = z.strictObject({
  citations: z.array(z.strictObject({
    text: z.string().min(1).max(2000),
    repository: z.string().min(1).max(relatedLimitsV1.repository),
    commit: z.string().regex(/^[0-9a-f]{7,40}$/),
    path: z.string().min(1).max(relatedLimitsV1.path),
    line: z.number().int().min(1),
    place: z.strictObject({ kind: z.enum(vocabularyV19.citationPlaceKinds), id: z.string().min(1).max(200) }),
    result: z.enum(vocabularyV19.citationResults),
  })).min(1).max(citedLimitV1),
});

/**
 * The vocabulary version 23 of the review events records (R4 to R8, TD3,
 * TD17 of the review value of a finding): version 22's words, with the
 * values of the 3 facts that the valuer gives, the kinds of the source of
 * a statement and the parts of a file that hold one, the 2 review values,
 * and the texts of the valuer among the kinds of text a citation is in.
 * Frozen here for the reason `reviewVocabularyV1` is: a test holds it equal
 * to today's vocabulary.
 */
export const reviewVocabularyV23 = {
  ...reviewVocabularyV22,
  addedInformationValues: ['not-stated', 'already-stated'],
  actionabilityValues: ['removes', 'limits'],
  actionCostChecks: ['cited-lines', 'other-code', 'outside-fact'],
  statementSourceKinds: ['pull-request', 'commit', 'file'],
  statementParts: ['document', 'test', 'comment'],
  reviewValues: ['high', 'low'],
  citationPlaceKinds: [...reviewVocabularyV19.citationPlaceKinds, 'valuer'],
} as const;

const vocabularyV23 = reviewVocabularyV23;
const reviewValueSchemaV1 = z.enum(vocabularyV23.reviewValues);

/**
 * `review.configured` of a read-only run of a pull request that has the
 * valuer (R1, TD2 of the review value of a finding): version 27 unchanged.
 * The version alone says that the run has the valuer among the units of
 * its explanation's phase, and that a person can record the review value
 * of a finding (`value.judged@1`). A run of a pull request records it also
 * when the command gives `--fix`, since such a run is configured read-only
 * and continued into the fix pass after its report. A run whose scope names
 * no pull request records version 25 as before, and has no valuer.
 */
export const reviewConfiguredV28 = reviewConfiguredV27;
export type ReviewConfigurationV28 = ReviewConfigurationV27;

/** The longest basis of a fact, the most UTF-16 units of a quote of at most 300 characters, and the longest path of a source, as the ledger records them (R7 of the review value of a finding). */
export const valueLimitsV1 = { basis: 2000, quote: 600, path: 1000 } as const;

/** The basis of one fact: one sentence, which is not blank. */
const valueBasisSchemaV1 = z.string().min(1).max(valueLimitsV1.basis).regex(/\S/, 'a basis is not blank');

/** Where the words of a statement are: the texts of the pull request, a commit message by the name of the commit, which the check of the answer records in full and the schema also takes as a start of it, or a file by its path and the part that holds them. */
const statementSourceSchemaV1 = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal(vocabularyV23.statementSourceKinds[0]) }),
  z.strictObject({ kind: z.literal(vocabularyV23.statementSourceKinds[1]), commit: z.string().regex(/^[0-9a-f]{1,64}$/, 'a commit is the start of its name in lower case') }),
  z.strictObject({ kind: z.literal(vocabularyV23.statementSourceKinds[2]), path: z.string().min(1).max(valueLimitsV1.path), part: z.enum(vocabularyV23.statementParts) }),
]);
export type StatementSource = z.infer<typeof statementSourceSchemaV1>;

/**
 * The 3 facts of one finding as the engine checked them (R4 to R7 of the
 * review value of a finding), with the finding by its id: the added
 * information, whose statement has its quote, its source, and `older`,
 * whether the file already held the quote before the change, which only a
 * document that the change names can; the actionability; and the part
 * `check` of the action cost. The part `response` is no field, since code
 * reads it from the decision (TD14), and neither is the review value, which
 * code reads from the facts (TD4).
 */
const recordedValueSchemaV1 = z.strictObject({
  id: candidateIdSchema,
  addedInformation: z.discriminatedUnion('value', [
    z.strictObject({ value: z.literal(vocabularyV23.addedInformationValues[0]), basis: valueBasisSchemaV1 }),
    z.strictObject({
      value: z.literal(vocabularyV23.addedInformationValues[1]),
      basis: valueBasisSchemaV1,
      quote: z.string().min(1).max(valueLimitsV1.quote).regex(/\S/, 'a quote is not blank'),
      source: statementSourceSchemaV1,
      older: z.boolean(),
    }).refine((stated) => !stated.older || (stated.source.kind === 'file' && stated.source.part === 'document'), { message: 'only a document has words that are older than the change', path: ['older'] }),
  ]),
  actionability: z.strictObject({ value: z.enum(vocabularyV23.actionabilityValues), basis: valueBasisSchemaV1 }),
  actionCost: z.strictObject({ check: z.enum(vocabularyV23.actionCostChecks), basis: valueBasisSchemaV1 }),
});
export type RecordedValue = z.infer<typeof recordedValueSchemaV1>;

/**
 * The valuer's answer as the engine checked it (R7, R9, TD3, TD15 of the
 * review value of a finding): the worker; the facts of each finding whose
 * entry passed the checks; and each other finding of its task, with the
 * reason for which the engine refused its entry on the last attempt. Each
 * finding is in one of the 2 lists, once, and the fold holds the 2
 * together to the findings that the review asks about.
 */
export const valuesRecordedV1 = z.strictObject({
  workerId: z.uuid(),
  entries: z.array(recordedValueSchemaV1).max(2000),
  refused: z.array(z.strictObject({ id: candidateIdSchema, reason: recordedTextSchema })).max(2000),
}).superRefine(({ entries, refused }, context) => {
  const ids = [...entries, ...refused].map((entry) => entry.id);
  if (ids.length === 0) context.addIssue({ code: 'custom', message: 'the answer of the valuer names a finding', path: ['entries'] });
  if (new Set(ids).size !== ids.length) context.addIssue({ code: 'custom', message: 'each finding is in one of the 2 lists, once', path: ['entries'] });
});
export type ValuesRecorded = z.infer<typeof valuesRecordedV1>;

/** The valuer gave no answer that code can read after its 2 attempts, or the budget did not permit it, so no finding of the run has a review value (R9 of the review value of a finding): the reason, as `assessment.failed@1` gives one. */
export const valuesFailedV1 = z.strictObject({ reason: recordedTextSchema });
export type ValuesFailed = z.infer<typeof valuesFailedV1>;

/**
 * The review value of a person for one finding (R10, TD3 of the review
 * value of a finding): the finding's id, the value, and the person's note
 * or null for none. `read` is the value that code read from the facts when
 * the person recorded theirs, or null for a finding whose entry the engine
 * refused, so the label stays complete when a later engine has a different
 * table. It owes no edit and opens no pass.
 */
export const valueJudgedV1 = z.strictObject({
  id: candidateIdSchema,
  value: reviewValueSchemaV1,
  note: z.string().min(1).max(answerNoteLengthV1).nullable(),
  read: reviewValueSchemaV1.nullable(),
});
export type ValueJudged = z.infer<typeof valueJudgedV1>;

/** `related.cited` with a citation in a text of the valuer (TD17 of the review value of a finding): version 1's fields, whose place can have the kind `valuer`, with the id of the worker. */
export const relatedCitedV2 = z.strictObject({
  citations: z.array(z.strictObject({
    ...relatedCitedV1.shape.citations.element.shape,
    place: z.strictObject({ kind: z.enum(vocabularyV23.citationPlaceKinds), id: z.string().min(1).max(200) }),
  })).min(1).max(citedLimitV1),
});
export type RelatedCited = z.infer<typeof relatedCitedV2>;

/** Every event kind this engine can write or read. Later elements add theirs here. */
export const eventRegistry = defineRegistry({
  'run.created': { 1: { schema: runCreatedV1 } },
  'run.abandoned': { 1: { schema: runAbandonedV1 } },
  'scope.captured': { 1: { schema: scopeCapturedV1 }, 2: { schema: scopeCapturedV2 }, 3: { schema: scopeCapturedV3 } },
  'worker.launched': { 1: { schema: workerLaunchedV1 } },
  'worker.finished': { 1: { schema: workerFinishedV1 } },
  'worker.lost': { 1: { schema: workerLostV1 }, 2: { schema: workerLostV2 }, 3: { schema: workerLostV3 }, 4: { schema: workerLostV4 }, 5: { schema: workerLostV5 }, 6: { schema: workerLostV6 }, 7: { schema: workerLostV7 }, 8: { schema: workerLostV8 } },
  'review.configured': { 1: { schema: reviewConfiguredV1 }, 2: { schema: reviewConfiguredV2 }, 3: { schema: reviewConfiguredV3 }, 4: { schema: reviewConfiguredV4 }, 5: { schema: reviewConfiguredV5 }, 6: { schema: reviewConfiguredV6 }, 7: { schema: reviewConfiguredV7 }, 8: { schema: reviewConfiguredV8 }, 9: { schema: reviewConfiguredV9 }, 10: { schema: reviewConfiguredV10 }, 11: { schema: reviewConfiguredV11 }, 12: { schema: reviewConfiguredV12 }, 13: { schema: reviewConfiguredV13 }, 14: { schema: reviewConfiguredV14 }, 15: { schema: reviewConfiguredV15 }, 16: { schema: reviewConfiguredV16 }, 17: { schema: reviewConfiguredV17 }, 18: { schema: reviewConfiguredV18 }, 19: { schema: reviewConfiguredV19 }, 20: { schema: reviewConfiguredV20 }, 21: { schema: reviewConfiguredV21 }, 22: { schema: reviewConfiguredV22 }, 23: { schema: reviewConfiguredV23 }, 24: { schema: reviewConfiguredV24 }, 25: { schema: reviewConfiguredV25 }, 26: { schema: reviewConfiguredV26 }, 27: { schema: reviewConfiguredV27 }, 28: { schema: reviewConfiguredV28 } },
  'limits.changed': { 1: { schema: limitsChangedV1 } },
  'phase.started': { 1: { schema: phaseStartedV1 }, 2: { schema: phaseStartedV2 }, 3: { schema: phaseStartedV3 }, 4: { schema: phaseStartedV4 }, 5: { schema: phaseStartedV5 }, 6: { schema: phaseStartedV6 }, 7: { schema: phaseStartedV7 }, 8: { schema: phaseStartedV8 }, 9: { schema: phaseStartedV9 } },
  'phase.finished': { 1: { schema: phaseFinishedV1 }, 2: { schema: phaseFinishedV2 }, 3: { schema: phaseFinishedV3 }, 4: { schema: phaseFinishedV4 }, 5: { schema: phaseFinishedV5 }, 6: { schema: phaseFinishedV6 }, 7: { schema: phaseFinishedV7 }, 8: { schema: phaseFinishedV8 }, 9: { schema: phaseFinishedV9 }, 10: { schema: phaseFinishedV10 } },
  'worktree.checked': { 1: { schema: worktreeCheckedV1 }, 2: { schema: worktreeCheckedV2 }, 3: { schema: worktreeCheckedV3 }, 4: { schema: worktreeCheckedV4 }, 5: { schema: worktreeCheckedV5 }, 6: { schema: worktreeCheckedV6 }, 7: { schema: worktreeCheckedV7 }, 8: { schema: worktreeCheckedV8 }, 9: { schema: worktreeCheckedV9 }, 10: { schema: worktreeCheckedV10 } },
  'candidates.recorded': { 1: { schema: candidatesRecordedV1 }, 2: { schema: candidatesRecordedV2 }, 3: { schema: candidatesRecordedV3 } },
  'attempt.failed': { 1: { schema: attemptFailedV1 }, 2: { schema: attemptFailedV2 }, 3: { schema: attemptFailedV3 }, 4: { schema: attemptFailedV4 }, 5: { schema: attemptFailedV5 }, 6: { schema: attemptFailedV6 }, 7: { schema: attemptFailedV7 }, 8: { schema: attemptFailedV8 }, 9: { schema: attemptFailedV9 }, 10: { schema: attemptFailedV10 } },
  'angle.failed': { 1: { schema: angleFailedV1 } },
  'assessment.recorded': { 1: { schema: assessmentRecordedV1 } },
  'assessment.failed': { 1: { schema: assessmentFailedV1 } },
  'deduplication.recorded': { 1: { schema: deduplicationRecordedV1 } },
  'verification.planned': { 1: { schema: verificationPlannedV1 } },
  'verdicts.recorded': { 1: { schema: verdictsRecordedV1 }, 2: { schema: verdictsRecordedV2 }, 3: { schema: verdictsRecordedV3 } },
  'group.unverified': { 1: { schema: groupUnverifiedV1 } },
  'ranking.recorded': { 1: { schema: rankingRecordedV1 } },
  'report.written': { 1: { schema: reportWrittenV1 }, 2: { schema: reportWrittenV2 }, 3: { schema: reportWrittenV3 }, 4: { schema: reportWrittenV4 }, 5: { schema: reportWrittenV5 }, 6: { schema: reportWrittenV6 }, 7: { schema: reportWrittenV7 }, 8: { schema: reportWrittenV8 }, 9: { schema: reportWrittenV9 } },
  'fixes.planned': { 1: { schema: fixesPlannedV1 } },
  'fixes.replanned': { 1: { schema: fixesReplannedV1 } },
  'checks.planned': { 1: { schema: checksPlannedV1 }, 2: { schema: checksPlannedV2 }, 3: { schema: checksPlannedV3 } },
  'check.started': { 1: { schema: checkStartedV1 }, 2: { schema: checkStartedV2 } },
  'check.ran': { 1: { schema: checkRanV1 }, 2: { schema: checkRanV2 }, 3: { schema: checkRanV3 }, 4: { schema: checkRanV4 } },
  'tree.restored': { 1: { schema: treeRestoredV1 } },
  'fix.recorded': { 1: { schema: fixRecordedV1 }, 2: { schema: fixRecordedV2 }, 3: { schema: fixRecordedV3 }, 4: { schema: fixRecordedV4 }, 5: { schema: fixRecordedV5 } },
  'tree.revised': { 1: { schema: treeRevisedV1 }, 2: { schema: treeRevisedV2 }, 3: { schema: treeRevisedV3 } },
  'unit.unattempted': { 1: { schema: unitUnattemptedV1 }, 2: { schema: unitUnattemptedV2 } },
  'commits.prepared': { 1: { schema: commitsPreparedV1 } },
  'commits.created': { 1: { schema: commitsCreatedV1 } },
  'commits.dropped': { 1: { schema: commitsDroppedV1 } },
  'survey.recorded': { 1: { schema: surveyRecordedV1 } },
  'survey.failed': { 1: { schema: surveyFailedV1 } },
  'decisions.recorded': { 1: { schema: decisionsRecordedV1 }, 2: { schema: decisionsRecordedV2 }, 3: { schema: decisionsRecordedV3 }, 4: { schema: decisionsRecordedV4 } },
  'files.claimed': { 1: { schema: filesClaimedV1 } },
  'claims.lost': { 1: { schema: claimsLostV1 } },
  'fix.pinned': { 1: { schema: fixPinnedV1 }, 2: { schema: fixPinnedV2 } },
  'fix.reopened': { 1: { schema: fixReopenedV1 }, 2: { schema: fixReopenedV2 } },
  'documentation.planned': { 1: { schema: documentationPlannedV1 } },
  'answer.recorded': { 1: { schema: answerRecordedV1 } },
  'answer.pass': { 1: { schema: answerPassV1 } },
  'values.recorded': { 1: { schema: valuesRecordedV1 } },
  'values.failed': { 1: { schema: valuesFailedV1 } },
  'value.judged': { 1: { schema: valueJudgedV1 } },
  'risk.graded': { 1: { schema: riskGradedV1 } },
  'origin.judged': { 1: { schema: originJudgedV1 } },
  'origins.carried': { 1: { schema: originsCarriedV1 } },
  'explanation.recorded': { 1: { schema: explanationRecordedV1 }, 2: { schema: explanationRecordedV2 }, 3: { schema: explanationRecordedV3 }, 4: { schema: explanationRecordedV4 }, 5: { schema: explanationRecordedV5 }, 6: { schema: explanationRecordedV6 } },
  'publish.prepared': { 1: { schema: publishPreparedV1 }, 2: { schema: publishPreparedV2 }, 3: { schema: publishPreparedV3 }, 4: { schema: publishPreparedV4 }, 5: { schema: publishPreparedV5 }, 6: { schema: publishPreparedV6 } },
  'publish.posted': { 1: { schema: publishPostedV1 }, 2: { schema: publishPostedV2 } },
  'publish.dropped': { 1: { schema: publishDroppedV1 } },
  'related.context': { 1: { schema: relatedContextV1 } },
  'related.named': { 1: { schema: relatedNamedV1 }, 2: { schema: relatedNamedV2 }, 3: { schema: relatedNamedV3 } },
  'related.readers': { 1: { schema: relatedReadersV1 } },
  'related.resolved': { 1: { schema: relatedResolvedV1 }, 2: { schema: relatedResolvedV2 } },
  'related.failed': { 1: { schema: relatedFailedV1 } },
  'related.lost': { 1: { schema: relatedLostV1 } },
  'related.cited': { 1: { schema: relatedCitedV1 }, 2: { schema: relatedCitedV2 } },
});

export type EventRegistry = typeof eventRegistry;
