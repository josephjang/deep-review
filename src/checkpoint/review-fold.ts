/**
 * What the read-only review's events say about a run, and the reducers that
 * fold them (R10 of the read-only review). The state holds facts as the
 * events recorded them: the pinned configuration, each phase's status and
 * attempt, every candidate with its resolution, each unit's contribution
 * and failures, the plans, the ranking and the report. What the run does
 * next is read from these by the planner, never stored.
 */
import {
  answerPhases,
  assessmentUnitKey,
  candidateIdPrefix,
  deduplicationPhases,
  finderAngles,
  fixPhases,
  isCheckPhase,
  phases,
  singleUnitKey,
  unitName,
  valueUnitKey,
  verificationPhases,
  type AttemptFault,
  type CandidatePhase,
  type DeduplicationPhase,
  type Phase,
  type Verdict,
  type VerdictBasis,
  type VerificationPhase,
} from '../review/vocabulary.ts';
import { InvalidHistoryError } from './errors.ts';
import type {
  AngleFailed,
  AssessmentFailed,
  AssessmentRecorded,
  AttemptFailed,
  Blocker,
  CandidatesRecorded,
  CandidatesRecordedV1,
  CandidatesRecordedV2,
  ChangeCondition,
  ChangeReading,
  ChangeReadingV2,
  DecisionsRecorded,
  DecisionsRecordedV1,
  DecisionsRecordedV3,
  DecisionsRecordedV4,
  DeduplicationRecorded,
  ExplanationRecordedV1,
  ExplanationRecordedV2,
  ExplanationRecordedV3,
  ExplanationRecordedV4,
  ExplanationRecordedV5,
  ExplanationRecordedV6,
  FoldedDecision,
  FrozenFile,
  GroupUnverified,
  Lead,
  PhaseFinished,
  PhaseStarted,
  RankedFinding,
  RankingRecorded,
  RecordedCandidate,
  ReportWritten,
  ReportWrittenV1,
  ReviewConfiguration,
  ReviewConfigurationV1,
  ReviewConfigurationV2,
  ReviewConfigurationV3,
  ReviewConfigurationV5,
  ReviewConfigurationV6,
  ReviewConfigurationV7,
  ReviewConfigurationV8,
  ReviewConfigurationV9,
  ReviewConfigurationV10,
  ReviewConfigurationV11,
  ReviewConfigurationV12,
  ReviewConfigurationV13,
  ReviewConfigurationV14,
  ReviewConfigurationV15,
  ReviewConfigurationV16,
  ReviewConfigurationV17,
  ReviewConfigurationV18,
  ReviewConfigurationV19,
  ReviewConfigurationV20,
  ReviewConfigurationV21,
  ReviewConfigurationV22,
  ReviewConfigurationV23,
  ReviewConfigurationV24,
  ReviewConfigurationV25,
  ReviewConfigurationV26,
  ReviewConfigurationV27,
  ReviewConfigurationV28,
  ReviewLimits,
  RiskGraded,
  Unconfirmed,
  ValuesFailed,
  ValuesRecorded,
  VerdictRun,
  VerdictsRecorded,
  VerdictsRecordedV2,
  VerdictsRecordedV3,
  VerificationPlanned,
  WorktreeCheckV1,
  WorktreeCheckV9,
} from './events.ts';
import { originFaultsV1, originFaultsV2, settlementFaultsV1, type CandidateChoice } from './events.ts';
import { matchedEntry, type AnswerState, type OriginState } from './answer-state.ts';
import { emptyFixState, type FixState } from './fix-state.ts';
import type { DecodedEvent, FoldDrafts, Reducer, RunState } from './fold.ts';
import { recordedFormOf } from './settings-state.ts';
import { emptySurveyState, surveyBlocker, type SurveyState } from './survey-state.ts';
import { emptyRelatedState, type RelatedState } from './related-state.ts';
import { findingsToValue, hasOpenFact, type PersonValue, type ValuesState } from './value-state.ts';

/**
 * A phase's status; `skipped` is set at configuration and never started:
 * a fix phase of a run configured without the fix pass (TD9 of the fix
 * pass), the survey of a run configured before the survey existed, the
 * decision of a run configured before the decision step existed, the
 * documentation of a run configured before the documentation step existed
 * (R11 of the documentation step), and the answer pass's two phases of
 * every run. A fix phase skipped so goes back to `pending` only when
 * `fix.pinned` continues the run into the fix pass (TD7 of fix pass
 * continuation), but for the documentation of a run configured before the
 * step, which stays skipped; and an answer phase only when `answer.pass`
 * opens an answer pass (R5 of answers): the two events that move a phase
 * out of `skipped`.
 */
export type PhaseStatus = 'pending' | 'running' | 'completed' | 'degraded' | 'blocked' | 'skipped';

export interface PhaseState {
  readonly status: PhaseStatus;
  /** How many times the phase was started or re-entered; 0 while pending. */
  readonly attempt: number;
}

/** One unit of a phase: the task one worker does, such as an angle or a verification group. */
export interface UnitState {
  /** The worker whose contribution is recorded, or null while none is. */
  readonly answeredBy: string | null;
  /** Every attempt that did not contribute, in order. Cleared when a blocked phase is re-entered, which gives the unit fresh attempts. */
  readonly failures: readonly UnitFailure[];
}

/** Whether a limit of the provider stopped one of the unit's attempts (R14 of resumable runs): the planner blocks on it, and the fold keeps the block it caused. */
export const stoppedAtLimit = (state: UnitState | undefined): boolean => state?.failures.some((failure) => failure.cause === 'limit') ?? false;

/**
 * Why an attempt of a unit did not contribute: `unit`, a worker that
 * failed or answered what the engine refused; `environment`, a unit that
 * ran while its claims directory was removed (R12 of commit series
 * integrity); `cut`, a worker a kill from outside the engine ended with a
 * kill mark (R4 of resumable runs); `limit`, a worker a limit of the
 * provider stopped (R14); or `lost`, a worker lost with the engine that ran it
 * (`worker.lost`), which nothing observed failing. All but the last are
 * the fault `attempt.failed` records, `cut` and `limit` from version 7 on;
 * before version 5 it records none, which reads as `unit`.
 */
export type FailureCause = AttemptFault | 'lost';

/** One attempt of a unit that did not contribute: its worker, why, and its cause. */
export interface UnitFailure {
  readonly workerId: string;
  readonly reason: string;
  readonly cause: FailureCause;
}

/**
 * A block for a limit of the provider that the run resumed after (R14,
 * R15 of resumable runs): the phase, the attempt it blocked and the
 * blocker's detail, which names the limit, and its reset when the provider
 * gives one. The re-entry that resumes the phase clears the failures and
 * the blocker that said so.
 */
export interface LimitBlock {
  readonly phase: Phase;
  readonly attempt: number;
  readonly detail: string;
}

/**
 * The triage's account of the change as the fold holds it (R3, R18 of the
 * brief of a run): `unrecorded` until the triage answers, and for good in
 * a run whose triage an engine before the account recorded; `none` when
 * the triage gave no account; else the account it gave.
 */
export type TriageAccount =
  | { readonly kind: 'unrecorded' }
  | { readonly kind: 'none' }
  | { readonly kind: 'given'; readonly reading: TriageReading };

/**
 * The account as its version records it: with the two conditions of
 * principle 8 at `candidates.recorded@2`, and without them at version 3,
 * which a run that assesses the risk of its change records (TD5 of the
 * risk of a change). `conditionsOf` gives the conditions of any run.
 */
export type TriageReading = ChangeReading | ChangeReadingV2;

/** Whether the account holds the two conditions, as one of `candidates.recorded@2` does. */
export const judgesConditions = (reading: TriageReading): reading is ChangeReading => 'publicInterface' in reading;

/** The account the triage gave, or null when it gave none or none was recorded. */
export function changeReadingOf(account: TriageAccount): TriageReading | null {
  return account.kind === 'given' ? account.reading : null;
}

/**
 * The assessment of the risk of the change as the fold holds it once the
 * assessor's unit settled (R9, R13 of the risk of a change): the answer
 * as `assessment.recorded@1` records it, or the reason of a second
 * failure, after which the run goes on without one.
 */
export type AssessmentState =
  | { readonly kind: 'recorded'; readonly assessment: AssessmentRecorded }
  | { readonly kind: 'failed'; readonly reason: string };

/** A person's grade of the risk of the change, the last one recorded, with when (R12 of the risk of a change). */
export type PersonGrade = RiskGraded & { readonly at: string };

/** The two conditions of principle 8 as a worker judged them, with who judged them. */
export interface JudgedConditions {
  readonly judge: 'assessor' | 'triage';
  readonly publicInterface: ChangeCondition;
  readonly wideEffect: ChangeCondition;
}

/**
 * The two conditions of a run with their judge (R7, TD5 of the risk of a
 * change), which every reader takes from here: the assessor's when an
 * assessment was recorded; the triage's when its account holds them, in a
 * run configured before the assessment; and null when nobody judged them.
 */
export function conditionsOf(review: Pick<ReviewState, 'assessment' | 'change'>): JudgedConditions | null {
  if (review.assessment?.kind === 'recorded') {
    const { publicInterface, wideEffect } = review.assessment.assessment;
    return { judge: 'assessor', publicInterface, wideEffect };
  }
  const reading = changeReadingOf(review.change);
  return reading === null || !judgesConditions(reading) ? null : { judge: 'triage', publicInterface: reading.publicInterface, wideEffect: reading.wideEffect };
}

/** Who judges the two conditions of a run, whether or not anyone did (R7 of the risk of a change): the assessor, or the triage in a run configured before the assessment. */
export const conditionsJudgeOf = (review: Pick<ReviewState, 'assessmentStep'>): JudgedConditions['judge'] => (review.assessmentStep ? 'assessor' : 'triage');

/**
 * A verdict as the fold holds it: the verdict, its evidence line, how the
 * verifier established it and the runs it cites, each found in the
 * verifier's record (R2, R5 of runs on the record), and what keeps it from
 * CONFIRMED and the choice its verifier leaves to the author (R7, R9 of
 * the review that reads as a report). A verdict of a run configured
 * before runs on the record has no basis and cites no run, and one of a
 * run configured before the review read as a report has neither note.
 */
export interface RecordedVerdict {
  readonly verdict: Verdict;
  readonly evidence: string;
  readonly basis: VerdictBasis | null;
  readonly runs: readonly VerdictRun[];
  /** What keeps a PLAUSIBLE verdict from CONFIRMED, a fact not settled or a choice that remains; null for every other verdict, and for each verdict recorded before `verdicts.recorded@3`. */
  readonly unconfirmed: Unconfirmed | null;
  /** The choice between two behaviors that the verifier leaves to the author, or null when it names none or recorded its verdict before `verdicts.recorded@3`. */
  readonly authorChoice: string | null;
}

/** A candidate as recorded, with the phase and worker it came from and what later phases decided about it. */
export interface CandidateState extends RecordedCandidate {
  readonly phase: CandidatePhase;
  readonly workerId: string;
  /** The candidate deduplication kept in this one's place, or null while this one stands. */
  readonly duplicateOf: string | null;
  readonly verdict: RecordedVerdict | null;
  /** Its group's verifier failed twice: the candidate carries PLAUSIBLE with this mark. */
  readonly unverified: boolean;
}

/**
 * Where a located candidate points in the repository, as `file:line`, in
 * the change or outside it, or null for an unlocated one: the one rule
 * every reader of a candidate's location goes by, so a task and the report
 * never disagree on which is located.
 */
export function repositoryLocation(candidate: Pick<RecordedCandidate, 'located' | 'file' | 'line'>): string | null {
  return candidate.located && candidate.file !== null && candidate.line !== null ? `${candidate.file}:${String(candidate.line)}` : null;
}

/** Where the finder said a candidate points, as `file:line`, whether or not it was located. */
export function rawLocation(candidate: Pick<RecordedCandidate, 'rawFile' | 'rawLine'>): string {
  return `${candidate.rawFile}:${String(candidate.rawLine)}`;
}

/**
 * One worktree check as the fold holds it, whichever version recorded it.
 * A version 1 check reads as one at the attempt's start when it was the
 * attempt's first, else before an answer; it recorded no head, no strays
 * and not the expected state of a file, which its files then lack. Only
 * version 6 and later record the moment `restored`, after a write back
 * (R7 of resumable runs).
 */
export interface WorktreeCheckState extends Omit<WorktreeCheckV9, 'files'> {
  readonly files: readonly { readonly path: string; readonly outcome: WorktreeCheckV9['files'][number]['outcome']; readonly expected?: FrozenFile | null }[];
}

/** What sets a written report aside, so the run works again: an `answer.pass`, a `fix.pinned` that continues the run into the fix pass, or a `fix.reopened`. */
export type ReportSetAside = 'answer-pass' | 'continuation' | 'reopened-fix-pass';

/**
 * The review's state. Beside the facts listed here it holds the answers a
 * person recorded and the answer passes, every one in ledger order and
 * empty for a run nobody answered (`AnswerState`, R9 of answers).
 */
export interface ReviewState extends AnswerState, OriginState {
  readonly configuration: ReviewConfiguration;
  /** Whether the run has the documentation step (TD4 of the documentation step): configured at `review.configured@7`, which a continuation into the fix pass keeps; false for every run an engine before the step configured. */
  readonly documentationStep: boolean;
  /** Whether the run has the checks on the base, the phase `base-checks` (TD8 of the facts before a merge): configured at `review.configured@8`, which a continuation into the fix pass keeps; false for every run an engine before the phase configured. */
  readonly baseChecksStep: boolean;
  /** Whether the run's verdicts give their basis and cite their runs, and its editing workers may cite the runs of their validation (TD6 of runs on the record): configured at `review.configured@9`; false for every run an engine before runs on the record configured, which keeps its answers as they were also when this engine resumes it (R9). */
  readonly citedRuns: boolean;
  /** Whether the run explains its review for the readers of its pull request, the phase `explanation` (TD8 of the review on the pull request): configured at `review.configured@10` to `@13`, `@15` or `@16`, which only a read-only run of a pull request records; false for every other run, whose `explanation` is skipped. */
  readonly explanationStep: boolean;
  /** Whether the run's review reads as a report (TD1, TD2 of the review that reads as a report): configured at `review.configured@11`, `@12`, `@13`, `@15` or `@16`, which only a read-only run of a pull request records; its verifiers say why a verdict is PLAUSIBLE and the choice they leave to the author, and its writer gives the areas, the kinds, how each finding was checked and the refuted lines. False for every other run, which keeps its answers as they were also when this engine resumes it. */
  readonly reportForm: boolean;
  /** Whether the run's review opens with the core of the change (TD1 of the core of the change on the pull request): configured at `review.configured@12`, `@13`, `@15` or `@16`, which only a read-only run of a pull request records, and which keep every rule of version 11, `reportForm` among them; its writer also gives the core of the change and a sentence for each condition judged to hold, by the triage or, at version 15 or 16, by the assessor. False for every other run, which keeps its answers as they were also when this engine resumes it. */
  readonly coreForm: boolean;
  /** Whether the run's writer writes every sentence of the review (TD1 of the review in the writer's words): configured at `review.configured@13`, `@15` or `@16`, which only a read-only run of a pull request records, and which keep every rule of version 12, `reportForm` and `coreForm` among them; its writer answers in the fourth form, with the summary, the text of each finding's decision, the findings left as is and what the review did not examine, or, at version 15 or 16, in the fifth, which adds what is at stake in the change. False for every other run, which keeps its answers as they were also when this engine resumes it. */
  readonly writtenForm: boolean;
  /** Whether the run assesses the risk of its change (TD2 of the risk of a change): configured at `review.configured@14`, `@15` or `@16`, so its finders' phase has the assessor's unit, its triage judges no condition and a person can grade the risk. False for every run configured before, which keeps its triage's conditions and has no assessment, also when this engine resumes it. */
  readonly assessmentStep: boolean;
  /** Whether the run recorded its explanation (`explanation.recorded`) degraded: with no answer that completed the writer's unit, which this settles, or with a part dropped (R18 of the review on the pull request); false until then, for an explanation an answer passed whole, and for good in every run that does not explain its review. */
  readonly explanationDegraded: boolean;
  /** The concurrency and the run budget in force: the configuration's, until a `limits.changed` replaces them. */
  readonly limits: ReviewLimits;
  readonly phases: Readonly<Record<Phase, PhaseState>>;
  /** Why the run is blocked and in which phase, or null; cleared by the next `phase.started`. */
  readonly blocker: (Blocker & { readonly phase: Phase }) | null;
  /** Every block for a limit of the provider that the run resumed after, in order; the blocker of one still blocking is `blocker`. */
  readonly limitBlocks: readonly LimitBlock[];
  readonly checks: readonly WorktreeCheckState[];
  /** The triage's one lead per finder angle, or null until the triage answers. */
  readonly leads: readonly Lead[] | null;
  /** The triage's account of the change; `unrecorded` until the triage answers. */
  readonly change: TriageAccount;
  /** The assessment of the risk of the change, or null until the assessor's unit settles, and for good in a run that does not assess (R9, R13 of the risk of a change). */
  readonly assessment: AssessmentState | null;
  /** A person's grade of the risk, the last one recorded, or null for none (R12 of the risk of a change). It is no entry of `answers`, so it owes no edit and opens no pass. */
  readonly personGrade: PersonGrade | null;
  /** Every candidate by id, in the order recorded. */
  readonly candidates: Readonly<Record<string, CandidateState>>;
  /** Every unit that contributed or failed, by phase and then by unit key. */
  readonly units: Readonly<Record<Phase, Readonly<Record<string, UnitState>>>>;
  /** The finder angles that failed twice, with the reason. */
  readonly anglesNotRun: Readonly<Record<string, string>>;
  readonly deduplications: Readonly<Record<DeduplicationPhase, DeduplicationRecorded['groups'] | null>>;
  readonly plans: Readonly<Record<VerificationPhase, VerificationPlanned['groups'] | null>>;
  /** The groups whose verifier failed twice, by verification phase and then by group id, with the reason. */
  readonly unverifiedGroups: Readonly<Record<VerificationPhase, Readonly<Record<string, string>>>>;
  readonly ranking: readonly RankedFinding[] | null;
  /**
   * The decider's decisions, one per ranked finding in the ranking's order,
   * or null until the decision phase records them; null for good in a run
   * configured before the decision step, whose decision phase is skipped,
   * and in one whose ranking holds no finding, which has nothing to decide.
   * Each holds the decider's origin, null for one recorded before
   * `decisions.recorded@3` (R12 of the origin of a finding).
   */
  readonly decisions: readonly FoldedDecision[] | null;
  /**
   * The decided findings whose primary candidate is on a line the change
   * added, as `decisions.recorded@3` records them (R7, TD5 of the origin
   * of a finding); empty until then, and for good in a run that recorded
   * its decisions at an earlier version. `originOf` reads it.
   */
  readonly addedLines: readonly string[];
  readonly report: ReportWritten | null;
  /**
   * What set the last report aside, so the run works again: an answer
   * pass, the continuation into the fix pass or a reopened fix pass; null
   * while `report` is current, and for a run that has written none yet.
   */
  readonly reportSetAsideBy: ReportSetAside | null;
  /**
   * The read-only report of a run continued into the fix pass, with when
   * the continuation was recorded and how many worktree checks the run held
   * then (R6, R7 of fix pass continuation), and the sequence of the
   * `fix.pinned` event that continued it, before which the ledger holds the
   * finished read-only run that `publish` posts (R5 of the review of a fix
   * run); null for a run never continued. The continuation clears
   * `report`, so the second report takes its place and this one stays
   * beside it, as an answer pass keeps the report it replaces
   * (`AnswerPass.reportBefore`).
   */
  readonly continuedFrom: { readonly report: ReportWritten; readonly at: string; readonly checkCount: number; readonly sequence: number } | null;
  /** The fix pass's state, or null for a run configured without it and not continued into it, including every run recorded before it existed. */
  readonly fix: FixState | null;
  /** The survey's state, or null for a run configured before the survey existed, whose survey phase is skipped. */
  readonly survey: SurveyState | null;
  /** Whether the run recorded the permitted list (R15 of a review that reads related repositories): configured at `review.configured@19` or later; false for every run an engine before them configured, which reads as the empty list (R21). */
  readonly relatedStep: boolean;
  /** The related repositories of the run, or null for a run that skips the phase `related`: one whose permitted list and owner list are empty, or configured before the permitted list existed (R3, R21; R2 of the related repositories of a listed owner). */
  readonly related: RelatedState | null;
  /**
   * Whether the run records its policy from the 4 values of version 10 of
   * the record of the settings, whose approval decision holds a limit of
   * the grade and a limit of the worst case for each policy (TD7 of a
   * policy that approves with any worst case): configured at
   * `review.configured@23`, which prepares each publication at
   * `publish.prepared@4`, or at `review.configured@24`, which prepares
   * each at `publish.prepared@5` with the same limits (R10 of the minor
   * findings in the posted review), or later; false for every other run.
   * Version 10
   * of the record adds no name, so the settings do not show it.
   */
  readonly worstCaseLimits: boolean;
  /** Whether the run has the valuer (R1, TD2 of the review value of a finding): configured at `review.configured@28`, so its explanation's phase has the valuer's unit when the review asks about a finding, and a person can record the review value of one. False for every other run, which records no review value, also when this engine resumes it (R16). */
  readonly valueStep: boolean;
  /** What the valuer's unit gave, or null until it settles, and for good in a run that has no valuer or whose review asks about no finding (R9 of the review value of a finding). Only `reviewValueOf` reads its facts. */
  readonly values: ValuesState | null;
  /** The review value a person recorded, by finding id, the last one of each (R10 of the review value of a finding). It is no entry of `answers`, so it owes no edit and opens no pass. */
  readonly personValues: Readonly<Record<string, PersonValue>>;
}

/**
 * The strays that held the user's own work before the run edited
 * anything, which no revision commits and the report does not name as the
 * run's: those the run's first worktree check found, and for a run
 * continued into the fix pass those its first check since the continuation
 * found, since the user may have changed a file outside the scope between
 * the read-only report and the continuation, which compares only the
 * scope's files (R2 of fix pass continuation).
 */
export function preRunStrays(review: Pick<ReviewState, 'checks' | 'continuedFrom'>): ReadonlySet<string> {
  const continued = review.continuedFrom === null ? [] : review.checks[review.continuedFrom.checkCount]?.strays ?? [];
  return new Set([...(review.checks[0]?.strays ?? []), ...continued]);
}

/** The candidate phases whose candidates a deduplication or verification phase works on. */
export function poolPhases(phase: DeduplicationPhase | VerificationPhase): readonly CandidatePhase[] {
  return phase === 'deduplication' || phase === 'verification' ? ['triage', 'finders'] : ['sweep'];
}

/** The candidates of a pool, in recorded order. */
export function poolCandidates(review: ReviewState, phase: DeduplicationPhase | VerificationPhase): CandidateState[] {
  const included = new Set<string>(poolPhases(phase));
  return Object.values(review.candidates).filter((candidate) => included.has(candidate.phase));
}

/** A unit of a phase: the phase and the unit's key within it. */
export interface UnitRef {
  readonly phase: Phase;
  readonly key: string;
}

/** The unit a lost worker's attempt is counted against, or null when the launch label named no unit. */
export function unitOfLostWorker(phase: Phase | null, key: string | null): UnitRef | null {
  return phase === null || key === null ? null : { phase, key };
}

export const invalid = (event: DecodedEvent, what: string): InvalidHistoryError =>
  new InvalidHistoryError(`Run ${event.runId} ${what}, at sequence ${String(event.sequence)} (${event.kind}@${String(event.version)})`);

/**
 * The run, which must exist. It lives here rather than in fold.ts, whose
 * `requireState` says the same, because the sub-folds import fold.ts as
 * types only: fold.ts imports them as values, so a value import back would
 * close the cycle.
 */
export function requireRun(state: RunState | undefined, event: DecodedEvent): RunState {
  if (state === undefined) throw new InvalidHistoryError(`Run ${event.runId} has ${event.kind} at sequence ${String(event.sequence)} before its creation`);
  return state;
}

/** The run, which must exist and be configured for review. */
export function requireReview(state: RunState | undefined, event: DecodedEvent): { current: RunState; review: ReviewState } {
  const current = requireRun(state, event);
  if (current.review === null) throw invalid(event, `has ${event.kind} before review.configured`);
  return { current, review: current.review };
}

/** The phase, which must be running under the given attempt. */
export function requireRunning(review: ReviewState, event: DecodedEvent, phase: Phase, attempt?: number): void {
  const state = review.phases[phase];
  if (state.status !== 'running') throw invalid(event, `has ${event.kind} for phase ${phase} while it is ${state.status}`);
  if (attempt !== undefined && attempt !== state.attempt) throw invalid(event, `has ${event.kind} for phase ${phase} attempt ${String(attempt)} while it is at attempt ${String(state.attempt)}`);
}

/** The unit, which must not have contributed yet. */
export function requireUnanswered(review: ReviewState, event: DecodedEvent, { phase, key }: UnitRef): void {
  const answeredBy = review.units[phase][key]?.answeredBy ?? null;
  if (answeredBy !== null) throw invalid(event, `has ${event.kind} for unit ${unitName(phase, key)}, which worker ${answeredBy} already answered`);
}

export function withReview(current: RunState, review: ReviewState, event: DecodedEvent): RunState {
  return { ...current, review, lastSequence: event.sequence };
}

/** The unit records, and those of `phase` within them, both writable by this fold. */
function writableUnits(review: ReviewState, drafts: FoldDrafts, phase: Phase): { units: Record<Phase, Readonly<Record<string, UnitState>>>; ofPhase: Record<string, UnitState> } {
  const units = drafts.writable(review.units);
  const ofPhase = drafts.writable(units[phase]);
  units[phase] = ofPhase;
  return { units, ofPhase };
}

/** The unit records with `unit` answered by `workerId`. */
export function answered(review: ReviewState, drafts: FoldDrafts, { phase, key }: UnitRef, workerId: string): ReviewState['units'] {
  const { units, ofPhase } = writableUnits(review, drafts, phase);
  ofPhase[key] = { answeredBy: workerId, failures: ofPhase[key]?.failures ?? [] };
  return units;
}

/** Record one failed attempt of `unit`; shared by `attempt.failed`, whose failure is not lost, and a lost worker with a unit, whose failure is. */
export function withFailure(review: ReviewState, drafts: FoldDrafts, { phase, key }: UnitRef, failure: UnitFailure): ReviewState {
  const { units, ofPhase } = writableUnits(review, drafts, phase);
  const state = ofPhase[key] ?? { answeredBy: null, failures: [] };
  ofPhase[key] = { answeredBy: state.answeredBy, failures: [...state.failures, failure] };
  return { ...review, units };
}

/** What a version of the configuration says the run has beside its payload: the survey, the decision step, the documentation step, the checks on the base, the cited runs, the explanation, the review that reads as a report, the assessment of the risk, the two limits of each policy and the valuer. */
interface ConfiguredSteps {
  readonly surveyed: boolean;
  readonly decided: boolean;
  readonly documented: boolean;
  readonly compared: boolean;
  readonly cited: boolean;
  readonly explained: boolean;
  readonly reportForm: boolean;
  readonly coreForm: boolean;
  readonly writtenForm: boolean;
  readonly assessed: boolean;
  /** Whether the run's policy holds a limit of the grade and a limit of the worst case, as `review.configured@23` says (TD7 of a policy that approves with any worst case); absent, as every earlier version leaves it, is false. */
  readonly worstCaseLimits?: boolean;
  /** Whether the run has the valuer, as `review.configured@28` says (TD2 of the review value of a finding); absent, as every earlier version leaves it, is false. */
  readonly valued?: boolean;
}

/**
 * The run is configured for review. A run without the fix pass records its
 * seven phases skipped, a run configured before the survey existed its
 * survey, one configured before the decision step its decision, one
 * configured before the documentation step its documentation, one
 * configured before the checks on the base its `base-checks`, one that
 * does not explain its review its `explanation`, and every run the answer
 * pass's two phases, which only an `answer.pass` opens, so the phase list
 * is one rule for every run (TD9 of the fix pass; R9 of answers; R11 of
 * the documentation step; R10 of the facts before a merge; TD8 of the
 * review on the pull request); a run with the fix pass or the survey
 * starts its state of it empty, and every run starts with no answer.
 */
function configure(state: RunState | undefined, payload: ReviewConfiguration, event: DecodedEvent, { surveyed, decided, documented, compared, cited, explained, reportForm, coreForm, writtenForm, assessed, worstCaseLimits = false, valued = false }: ConfiguredSteps, permitted: readonly string[] | null = null, owners: readonly string[] = []): RunState {
  const current = requireRun(state, event);
  if (current.scope === null) throw invalid(event, 'is configured for review before its scope is captured');
  if (current.review !== null) throw invalid(event, 'is configured for review twice');
  // A run whose permitted list and owner list are empty, or one configured before the permitted list existed, starts no namer (R3, R21 of a review that reads related repositories; R2, R15 of the related repositories of a listed owner).
  const related = permitted === null || (permitted.length === 0 && owners.length === 0) ? null : emptyRelatedState(permitted, payload.settings !== null && 'related.context' in payload.settings.values ? payload.settings.values['related.context'] : [], owners);
  const skipped = new Set<Phase>([...(payload.fix ? [] : fixPhases), ...(surveyed ? [] : ['survey' as const]), ...(related === null ? ['related' as const] : []), ...(decided ? [] : ['decision' as const]), ...(documented ? [] : ['documentation' as const]), ...(compared ? [] : ['base-checks' as const]), ...(explained ? [] : ['explanation' as const]), ...answerPhases]);
  const review: ReviewState = {
    configuration: payload,
    documentationStep: documented,
    baseChecksStep: compared,
    citedRuns: cited,
    explanationStep: explained,
    reportForm,
    coreForm,
    writtenForm,
    assessmentStep: assessed,
    explanationDegraded: false,
    limits: { concurrency: payload.concurrency, runBudgetUsd: payload.runBudgetUsd },
    phases: Object.fromEntries(phases.map((phase) => [phase, { status: skipped.has(phase) ? 'skipped' : 'pending', attempt: 0 }])) as Record<Phase, PhaseState>,
    blocker: null,
    limitBlocks: [],
    checks: [],
    leads: null,
    change: { kind: 'unrecorded' },
    assessment: null,
    personGrade: null,
    personOrigins: {},
    carried: null,
    candidates: {},
    units: Object.fromEntries(phases.map((phase) => [phase, {}])) as Record<Phase, Record<string, UnitState>>,
    anglesNotRun: {},
    deduplications: Object.fromEntries(deduplicationPhases.map((phase) => [phase, null])) as Record<DeduplicationPhase, null>,
    plans: Object.fromEntries(verificationPhases.map((phase) => [phase, null])) as Record<VerificationPhase, null>,
    unverifiedGroups: Object.fromEntries(verificationPhases.map((phase) => [phase, {}])) as Record<VerificationPhase, Record<string, string>>,
    ranking: null,
    decisions: null,
    addedLines: [],
    report: null,
    reportSetAsideBy: null,
    continuedFrom: null,
    fix: payload.fix ? emptyFixState() : null,
    survey: surveyed ? emptySurveyState() : null,
    relatedStep: permitted !== null,
    related,
    worstCaseLimits,
    valueStep: valued,
    values: null,
    personValues: {},
    answers: [],
    answerPasses: [],
  };
  return withReview(current, review, event);
}

/** A run configured before version 6 recorded no settings, and was continued, if at all, by a `fix.pinned@1`, which recorded none either. */
const unsettled = { settings: null, fixSettings: null };

/** The engine did not yet survey a run whose configuration predates version 3: it applied the user-level rules files it found, which `apply` names. */
const unsurveyed = { survey: { userRules: 'apply' as const } };

/**
 * The Codex Windows sandbox of a run whose configuration predates version
 * 4 (R3 of the Codex sandbox): unelevated for a Codex run on Windows, the
 * adapter's default and the one `deep-review review` ran its workers
 * under then, and none for a Codex run elsewhere, where the adapter
 * applies no Windows sandbox, or a run of another runtime. The ledger did
 * not record the platform, so the fold reads it from the run's
 * `worktree`, which `run.created` records resolved: a path rooted at `/`
 * is a run off Windows, and anything else (a drive letter, a UNC share,
 * or a relative path a library caller passed on Windows) reads as
 * Windows. Nor did the ledger record the sandbox, so a run a library
 * caller started on an adapter built with the elevated one reads as
 * unelevated too.
 */
const unpinnedCodex = (runtime: string, worktree: string): Pick<ReviewConfiguration, 'codex'> => ({ codex: runtime === 'codex' && !worktree.startsWith('/') ? { windowsSandbox: 'unelevated' } : null });

/**
 * Version 20 of the configuration: version 18's payload with its settings
 * at version 7 of the record, which holds the permitted list and the local
 * clones (TD9 of the design of a review that reads related repositories),
 * held to the rules of version 18. A run whose list is not empty has the
 * phase `related`.
 */
const configuredV20: Reducer<ReviewConfigurationV20> = (state, payload, event) => explainedConfiguration(state, payload, event, { reportForm: true, coreForm: true, writtenForm: true, assessed: true }, '19', payload.settings.values['related.repositories']);
const configuredV22: Reducer<ReviewConfigurationV22> = (state, payload, event) => explainedConfiguration(state, payload, event, { reportForm: true, coreForm: true, writtenForm: true, assessed: true }, '21', payload.settings.values['related.repositories']);

/**
 * Version 23 of the configuration: version 22's payload with its settings
 * at version 10 of the record, held to the rules of version 22, on a run
 * whose state says so, as its publications are prepared at
 * `publish.prepared@4` (TD4, TD7 of a policy that approves with any worst
 * case).
 * Version 24 shares this reducer with settings record 11, which also holds
 * the 2 values of the minor findings and the general setting (R1, R12, TD5
 * of the minor findings in the posted review), as its publications are
 * prepared at `publish.prepared@5`.
 */
const configuredV23: Reducer<ReviewConfigurationV23 | ReviewConfigurationV24> = (state, payload, event) => explainedConfiguration(state, payload, event, { reportForm: true, coreForm: true, writtenForm: true, assessed: true, worstCaseLimits: true }, '21', payload.settings.values['related.repositories']);

/**
 * Version 26 of the configuration: version 24's payload with its settings
 * at version 13 of the record, which also holds the owner list (R1, TD9 of
 * the related repositories of a listed owner), held to the rules of
 * version 24: the two limits of each policy, and publications prepared at
 * `publish.prepared@5`. A run whose permitted list or whose owner list has
 * a value has the phase `related` (R2 of it).
 * Version 27 shares this reducer with settings record 14, which also holds
 * the form of the posted review (R1, TD2 of the review that gives
 * requests), as its publications are prepared at `publish.prepared@6`.
 */
const configuredV26: Reducer<ReviewConfigurationV26 | ReviewConfigurationV27> = (state, payload, event) => explainedConfiguration(state, payload, event, { reportForm: true, coreForm: true, writtenForm: true, assessed: true, worstCaseLimits: true }, '25', payload.settings.values['related.repositories'], payload.settings.values['related.owners']);

/**
 * Version 28 of the configuration: version 27's payload, held to its
 * rules, on a run that has the valuer (R1, TD2 of the review value of a
 * finding).
 */
const configuredV28: Reducer<ReviewConfigurationV28> = (state, payload, event) => explainedConfiguration(state, payload, event, { reportForm: true, coreForm: true, writtenForm: true, assessed: true, worstCaseLimits: true, valued: true }, '25', payload.settings.values['related.repositories'], payload.settings.values['related.owners']);

/**
 * Version 19 of the configuration: version 17's payload with its settings
 * at version 6 of the record, which holds the permitted list and the local
 * clones, on a run that fixes or whose scope names no pull request.
 * Version 21 shares this reducer with settings record 8, which also holds
 * the context repositories.
 */
const configuredV19: Reducer<ReviewConfigurationV19 | ReviewConfigurationV21> = (state, payload, event) => configure(state, { ...payload, fixSettings: null }, event, { surveyed: true, decided: true, documented: true, compared: true, cited: true, explained: false, reportForm: false, coreForm: false, writtenForm: false, assessed: true }, payload.settings.values['related.repositories']);

/**
 * Version 25 of the configuration: version 21's payload with its settings
 * at version 12 of the record, which also holds the owner list (R1, TD9 of
 * the related repositories of a listed owner), on a run that fixes or
 * whose scope names no pull request.
 */
const configuredV25: Reducer<ReviewConfigurationV25> = (state, payload, event) => configure(state, { ...payload, fixSettings: null }, event, { surveyed: true, decided: true, documented: true, compared: true, cited: true, explained: false, reportForm: false, coreForm: false, writtenForm: false, assessed: true }, payload.settings.values['related.repositories'], payload.settings.values['related.owners']);

/**
 * Version 18 of the configuration: version 16's payload with its settings
 * at version 5 of the record, which holds the 3 settings of the response
 * to an `existing` finding (R10, TD4 of what a review asks), held to the
 * rules of version 16. The version changes nothing the run's workers do;
 * the demand of each finding reads the responses from the record.
 */
const configuredV18: Reducer<ReviewConfigurationV18> = (state, payload, event) => explainedConfiguration(state, payload, event, { reportForm: true, coreForm: true, writtenForm: true, assessed: true }, '17');

/**
 * Version 17 of the configuration: version 14's payload with its settings
 * at version 4 of the record, which holds the 3 settings of the response
 * to an `existing` finding (R10, TD4 of what a review asks), on a run that
 * fixes or whose scope names no pull request.
 */
const configuredV17: Reducer<ReviewConfigurationV17> = (state, payload, event) => configure(state, { ...payload, fixSettings: null }, event, { surveyed: true, decided: true, documented: true, compared: true, cited: true, explained: false, reportForm: false, coreForm: false, writtenForm: false, assessed: true });

/**
 * Version 16 of the configuration: version 15's payload with its settings
 * at version 3 of the record, which holds the policy of the review (R1,
 * TD1 of the review that approves), held to the rules of version 15. The
 * version changes nothing the run's workers do; the settings say that the
 * run records the policy.
 */
const configuredV16: Reducer<ReviewConfigurationV16> = (state, payload, event) => explainedConfiguration(state, payload, event, { reportForm: true, coreForm: true, writtenForm: true, assessed: true }, '14');

/**
 * Version 15 of the configuration: version 13's payload, on a read-only
 * run of a pull request that assesses the risk of its change (TD2 of the
 * risk of a change), held to the rules of version 13.
 */
const configured: Reducer<ReviewConfigurationV15> = (state, payload, event) => explainedConfiguration(state, payload, event, { reportForm: true, coreForm: true, writtenForm: true, assessed: true }, '14');

/** Version 14 of the configuration: version 9's payload, on a run that assesses the risk of its change and does not explain its review (TD2 of the risk of a change). */
const configuredV14: Reducer<ReviewConfigurationV14> = (state, payload, event) => configure(state, { ...payload, fixSettings: null }, event, { surveyed: true, decided: true, documented: true, compared: true, cited: true, explained: false, reportForm: false, coreForm: false, writtenForm: false, assessed: true });

/**
 * Version 13 of the configuration, recorded before the risk of a change:
 * version 12's payload, on a read-only run of a pull request whose writer
 * writes every sentence of the review (TD1 of the review in the writer's
 * words), held to the rules of version 12.
 */
const configuredV13: Reducer<ReviewConfigurationV13> = (state, payload, event) => explainedConfiguration(state, payload, event, { reportForm: true, coreForm: true, writtenForm: true, assessed: false }, '9');

/**
 * Version 12 of the configuration: version 11's payload, on a read-only
 * run of a pull request whose review opens with the core of the change
 * (TD1 of the core of the change on the pull request), held to the rules
 * of version 11.
 */
const configuredV12: Reducer<ReviewConfigurationV12> = (state, payload, event) => explainedConfiguration(state, payload, event, { reportForm: true, coreForm: true, writtenForm: false, assessed: false }, '9');

/**
 * Version 11 of the configuration: version 10's payload, on a read-only
 * run of a pull request whose review reads as a report (TD1, TD2 of the
 * review that reads as a report), held to the rules of version 10.
 */
const configuredV11: Reducer<ReviewConfigurationV11> = (state, payload, event) => explainedConfiguration(state, payload, event, { reportForm: true, coreForm: false, writtenForm: false, assessed: false }, '9');

/**
 * Version 10 of the configuration: version 9's payload with its settings
 * at version 2 of the record, on a read-only run of a pull request, which
 * explains its review (TD8 of the review on the pull request). A run that
 * fixes, or whose scope names no pull request, records version 9; one
 * continued into the fix pass later keeps its explanation.
 */
const configuredV10: Reducer<ReviewConfigurationV10> = (state, payload, event) => explainedConfiguration(state, payload, event, { reportForm: false, coreForm: false, writtenForm: false, assessed: false }, '9');

/**
 * A configuration that explains its review, at version 10 to 13, 15, 16 or
 * 18, 20, 22, 23, 24, 26, 27 or 28, with the forms its version says: refused on a run that fixes, or
 * whose scope names no pull request. `fixVersion` is the version a run that
 * fixes records in its place, which the refusal names.
 */
function explainedConfiguration(state: RunState | undefined, payload: ReviewConfigurationV10 | ReviewConfigurationV16 | ReviewConfigurationV18 | ReviewConfigurationV20 | ReviewConfigurationV22 | ReviewConfigurationV23 | ReviewConfigurationV24 | ReviewConfigurationV26 | ReviewConfigurationV27 | ReviewConfigurationV28, event: DecodedEvent, { reportForm, coreForm, writtenForm, assessed, worstCaseLimits = false, valued = false }: Pick<ConfiguredSteps, 'reportForm' | 'coreForm' | 'writtenForm' | 'assessed' | 'worstCaseLimits' | 'valued'>, fixVersion: '9' | '14' | '17' | '19' | '21' | '25', permitted: readonly string[] | null = null, owners: readonly string[] = []): RunState {
  if (payload.fix) throw invalid(event, `is configured to explain its review in a run that fixes, which records version ${fixVersion}`);
  if (state !== undefined && state.scope !== null && state.scope.pullRequest === null) throw invalid(event, 'is configured to explain its review for a pull request, but its scope names none');
  return configure(state, { ...payload, fixSettings: null }, event, { surveyed: true, decided: true, documented: true, compared: true, cited: true, explained: true, reportForm, coreForm, writtenForm, assessed, worstCaseLimits, valued }, permitted, owners);
}

/** Version 9 of the configuration, recorded before the risk of a change: version 8's payload, on a run whose verdicts give their basis and cite their runs (TD6 of runs on the record). */
const configuredV9: Reducer<ReviewConfigurationV9> = (state, payload, event) => configure(state, { ...payload, fixSettings: null }, event, { surveyed: true, decided: true, documented: true, compared: true, cited: true, explained: false, reportForm: false, coreForm: false, writtenForm: false, assessed: false });

/** Version 8 of the configuration, recorded before runs on the record: version 7's payload, on a run that has the checks on the base (TD8 of the facts before a merge), whose verdicts cite no run. */
const configuredV8: Reducer<ReviewConfigurationV8> = (state, payload, event) => configure(state, { ...payload, fixSettings: null }, event, { surveyed: true, decided: true, documented: true, compared: true, cited: false, explained: false, reportForm: false, coreForm: false, writtenForm: false, assessed: false });

/** Version 7 of the configuration, recorded before the checks on the base existed: version 6's payload, on a run that has the documentation step (TD4 of the documentation step), whose `base-checks` is skipped. */
const configuredV7: Reducer<ReviewConfigurationV7> = (state, payload, event) => configure(state, { ...payload, fixSettings: null }, event, { surveyed: true, decided: true, documented: true, compared: false, cited: false, explained: false, reportForm: false, coreForm: false, writtenForm: false, assessed: false });

/** Version 6 of the configuration, recorded before the documentation step existed: a run that records where each setting came from (R6 of the configuration), surveyed, pinning its Codex Windows sandbox and deciding its findings, whose documentation is skipped. */
const configuredV6: Reducer<ReviewConfigurationV6> = (state, payload, event) => configure(state, { ...payload, fixSettings: null }, event, { surveyed: true, decided: true, documented: false, compared: false, cited: false, explained: false, reportForm: false, coreForm: false, writtenForm: false, assessed: false });

/** Version 5 of the configuration, recorded before the settings existed: a run whose values came from the defaults and its flags, which the ledger does not tell apart (R17 of the configuration). */
const configuredV5: Reducer<ReviewConfigurationV5> = (state, payload, event) => configure(state, { ...payload, ...unsettled }, event, { surveyed: true, decided: true, documented: false, compared: false, cited: false, explained: false, reportForm: false, coreForm: false, writtenForm: false, assessed: false });

/** Version 4 of the configuration, recorded before the decision step existed: a run that is surveyed and pins its Codex Windows sandbox, whose decision is skipped. */
const configuredV4: Reducer<ReviewConfigurationV5> = (state, payload, event) => configure(state, { ...payload, ...unsettled }, event, { surveyed: true, decided: false, documented: false, compared: false, cited: false, explained: false, reportForm: false, coreForm: false, writtenForm: false, assessed: false });

/** Version 3 of the configuration, recorded before the Codex Windows sandbox was pinned: a run that is surveyed. */
const configuredV3: Reducer<ReviewConfigurationV3> = (state, payload, event) => configure(state, { ...payload, ...unpinnedCodex(payload.runtime, state?.worktree ?? ''), ...unsettled }, event, { surveyed: true, decided: false, documented: false, compared: false, cited: false, explained: false, reportForm: false, coreForm: false, writtenForm: false, assessed: false });

/** Version 2 of the configuration, recorded before the survey existed: a run whose survey is skipped. */
const configuredV2: Reducer<ReviewConfigurationV2> = (state, payload, event) => configure(state, { ...payload, ...unsurveyed, ...unpinnedCodex(payload.runtime, state?.worktree ?? ''), ...unsettled }, event, { surveyed: false, decided: false, documented: false, compared: false, cited: false, explained: false, reportForm: false, coreForm: false, writtenForm: false, assessed: false });

/** Version 1 of the configuration, recorded before the fix pass existed: a run without it, and without the survey. */
const configuredV1: Reducer<ReviewConfigurationV1> = (state, payload, event) => configure(state, { ...payload, fix: false, checks: null, fixes: null, ...unsurveyed, ...unpinnedCodex(payload.runtime, state?.worktree ?? ''), ...unsettled }, event, { surveyed: false, decided: false, documented: false, compared: false, cited: false, explained: false, reportForm: false, coreForm: false, writtenForm: false, assessed: false });

/** The limits in force change; a run whose report is written runs nothing more, so it has no limits to change. */
const limitsChanged: Reducer<ReviewLimits> = (state, payload, event) => {
  const { current, review } = requireReview(state, event);
  if (review.report !== null) throw invalid(event, 'changes its limits after its report');
  return withReview(current, { ...review, limits: payload }, event);
};

/** The unit records with the unit `key` of `phase` no longer answered; its failures stay. */
function reopened(review: ReviewState, drafts: FoldDrafts, phase: Phase, key: string): ReviewState['units'] {
  const { units, ofPhase } = writableUnits(review, drafts, phase);
  const unit = ofPhase[key];
  if (unit !== undefined && unit.answeredBy !== null) ofPhase[key] = { answeredBy: null, failures: unit.failures };
  return units;
}

/** The unit records with every failure of `phase`'s units forgotten; what they answered stays. */
export function withFreshAttempts(review: ReviewState, drafts: FoldDrafts, phase: Phase): ReviewState['units'] {
  const { units, ofPhase } = writableUnits(review, drafts, phase);
  for (const [key, state] of Object.entries(ofPhase)) {
    if (state.failures.length > 0) ofPhase[key] = { answeredBy: state.answeredBy, failures: [] };
  }
  return units;
}

/** Why a run skips a phase (`configure`): its configuration, which `fix.pinned` changes for the fix phases but the documentation of a run with no step and the checks on the base of a run without them, or for an answer phase that no answer pass has opened it. */
function skipReason(phase: Phase, review: Pick<ReviewState, 'documentationStep' | 'baseChecksStep' | 'relatedStep'>): string {
  if (phase === 'survey') return 'it was configured before the survey existed';
  if (phase === 'related') return review.relatedStep ? 'its 2 lists of related repositories, the permitted list and the owner list, are empty' : 'it was configured before a review read related repositories';
  if (phase === 'decision') return 'it was configured before the decision step existed';
  if (phase === 'documentation' && !review.documentationStep) return 'it was configured before the documentation step existed';
  if (phase === 'base-checks' && !review.baseChecksStep) return 'it was configured before the checks on the base existed';
  if (phase === 'explanation') return 'only a read-only run of a pull request explains its review';
  if ((answerPhases as readonly Phase[]).includes(phase)) return 'no answer pass has opened it';
  return 'it was configured without the fix pass';
}

const phaseStarted: Reducer<PhaseStarted> = (state, payload, event, drafts) => {
  const { current, review } = requireReview(state, event);
  const phase = review.phases[payload.phase];
  if (phase.status === 'completed' || phase.status === 'degraded') throw invalid(event, `starts phase ${payload.phase} again after it ${phase.status}`);
  if (phase.status === 'skipped') throw invalid(event, `starts phase ${payload.phase}, which this run skips: ${skipReason(payload.phase, review)}`);
  if (payload.attempt !== phase.attempt + 1) throw invalid(event, `starts phase ${payload.phase} at attempt ${String(payload.attempt)} after attempt ${String(phase.attempt)}`);
  // The baseline runs the planned checks, so they are planned before it starts: at configuration, in the survey, or with the pin that continues a read-only run (TD3 of fix pass continuation).
  if (payload.phase === 'baseline-checks' && (review.fix?.checks.planned ?? null) === null) throw invalid(event, 'starts baseline-checks before its checks are planned');
  for (const earlier of phases.slice(0, phases.indexOf(payload.phase))) {
    const status = review.phases[earlier].status;
    if (status !== 'completed' && status !== 'degraded' && status !== 'skipped') throw invalid(event, `starts phase ${payload.phase} while phase ${earlier} is ${status}`);
  }
  // A re-entry after a block gives the phase's units fresh attempts: the operator's action for worker-failed is to run again. So does a re-entry after a stop, which left the phase running (R5 of resumable runs): a failure the stop caused, a worker it killed before the engine, cannot be told from a real one, and a unit that did not settle gets its two attempts again.
  // A block for a limit of the provider is kept before the fresh attempts clear the failure that caused it, so the report and `status` still name it (R15 of resumable runs).
  const limited = phase.status === 'blocked' && review.blocker?.code === 'worker-failed' && Object.values(review.units[payload.phase]).some(stoppedAtLimit);
  const limitBlocks = limited ? [...review.limitBlocks, { phase: payload.phase, attempt: phase.attempt, detail: review.blocker!.detail }] : review.limitBlocks;
  let units = phase.status === 'blocked' || phase.status === 'running' ? withFreshAttempts(review, drafts, payload.phase) : review.units;
  // A re-entered survey opens its unit again, so its unit is answered only by a surveyor of the invocation that started the attempt, whose flags it was told (R6, R15, TD6, TD7 of the repository survey). Its last answer stays the run's survey, and the planner surveys again only when that answer does not settle this invocation's checks.
  if (payload.phase === 'survey' && payload.attempt > 1 && (review.fix?.checks.planned ?? null) === null) units = reopened({ ...review, units }, drafts, payload.phase, singleUnitKey(payload.phase));
  const phaseStates = { ...review.phases, [payload.phase]: { status: 'running' as const, attempt: payload.attempt } };
  const related = payload.phase === 'related' && review.related !== null ? { ...review.related, namerId: null } : review.related;
  return withReview(current, { ...review, related, phases: phaseStates, blocker: null, limitBlocks, units }, event);
};

const phaseFinished: Reducer<PhaseFinished> = (state, payload, event) => {
  const { current, review } = requireReview(state, event);
  requireRunning(review, event, payload.phase, payload.attempt);
  if (payload.phase === 'related' && review.related !== null && review.related.requested.length > 0) {
    if (payload.outcome === 'completed' && review.related.resolved === null) throw invalid(event, 'completes related before resolution');
    if (payload.outcome === 'degraded' && review.related.failure === null) throw invalid(event, 'degrades related without a namer failure');
  }
  if (payload.blocker?.code === 'check-unavailable' && payload.phase !== 'survey') throw invalid(event, `blocks phase ${payload.phase} on a check that cannot run, which only the survey finds`);
  if (payload.blocker?.code === 'claims-lost' && payload.phase !== 'fixes') throw invalid(event, `blocks phase ${payload.phase} on a lost claims directory, which only the fixes phase has`);
  const phaseStates = { ...review.phases, [payload.phase]: { status: payload.outcome, attempt: payload.attempt } };
  const blocker = payload.blocker === null ? null : { ...payload.blocker, phase: payload.phase };
  // The survey's last blocker of its own outlives the next start, which clears the run's: a re-entered survey reads from it whether the flags may stand in for it. A drift or budget block leaves it, so it never hides the survey's failure.
  const survey = payload.phase === 'survey' && review.survey !== null && payload.blocker !== null && surveyBlocker(payload.blocker) ? { ...review.survey, lastBlock: payload.blocker } : review.survey;
  // A checks phase keeps its last finished attempt, so an attempt after it and before the current one is known as cut (R3 of resumable runs).
  const fix = review.fix !== null && isCheckPhase(payload.phase) ? { ...review.fix, checks: { ...review.fix.checks, finished: { ...review.fix.checks.finished, [payload.phase]: payload.attempt } } } : review.fix;
  return withReview(current, { ...review, phases: phaseStates, blocker, survey, fix }, event);
};

/** A worktree check while its phase runs at the attempt; one after a write back follows a write back of that attempt (R7 of resumable runs). */
const worktreeChecked: Reducer<WorktreeCheckState> = (state, payload, event) => {
  const { current, review } = requireReview(state, event);
  requireRunning(review, event, payload.phase, payload.attempt);
  if (payload.moment === 'restored' && !(review.fix?.restorations.some((restoration) => restoration.phase === payload.phase && restoration.attempt === payload.attempt) ?? false)) {
    throw invalid(event, `checks the tree after a write back in attempt ${String(payload.attempt)} of ${payload.phase}, which wrote nothing back`);
  }
  return withReview(current, { ...review, checks: [...review.checks, payload] }, event);
};

/** Version 1 of the check: at the attempt's start when it is the attempt's first, else before an answer, with no head and no strays recorded. */
const worktreeCheckedV1: Reducer<WorktreeCheckV1> = (state, payload, event, drafts) => {
  const first = !(state?.review?.checks.some((check) => check.phase === payload.phase && check.attempt === payload.attempt) ?? false);
  return worktreeChecked(state, { ...payload, moment: first ? 'start' : 'answer', head: null, strays: [] }, event, drafts);
};

/** The unit, which must be one its candidate phase has: the triage's or the sweep's one unit, or a finder angle. The assessor's unit of the finders' phase records no candidate. */
function requireCandidateUnit(payload: CandidatesRecordedV1, event: DecodedEvent): void {
  if (payload.phase === 'finders') {
    if (!(finderAngles as readonly string[]).includes(payload.key)) throw invalid(event, `records finder candidates under ${payload.key}, which is not a finder angle`);
    return;
  }
  const key = singleUnitKey(payload.phase);
  if (payload.key !== key) throw invalid(event, `records ${payload.phase} candidates under unit ${payload.key}, not ${key}`);
}

/**
 * A unit's candidates, and for the triage its leads and `account`, the
 * account of the change that its version records. A run that assesses the
 * risk of its change records every unit's at version 3 and no other run
 * does, so one run holds one version of the kind (TD5 of the risk of a
 * change).
 */
function recordCandidates(state: RunState | undefined, payload: CandidatesRecordedV1, account: TriageAccount, event: DecodedEvent, drafts: FoldDrafts, version: 1 | 2 | 3): RunState {
  const { current, review } = requireReview(state, event);
  if ((version === 3) !== review.assessmentStep) {
    throw invalid(event, review.assessmentStep ? `records candidates at version ${String(version)}, which a run that assesses the risk of its change records at version 3` : 'records candidates at version 3, which only a run that assesses the risk of its change does');
  }
  requireRunning(review, event, payload.phase);
  requireCandidateUnit(payload, event);
  const prefix = candidateIdPrefix(payload.phase, payload.key);
  const unit: UnitRef = { phase: payload.phase, key: payload.key };
  requireUnanswered(review, event, unit);
  if (payload.phase === 'finders' && Object.hasOwn(review.anglesNotRun, payload.key)) throw invalid(event, `records candidates for angle ${payload.key} after it failed`);
  const candidates = drafts.writable(review.candidates);
  if (current.scope === null) throw invalid(event, 'records candidates before its scope is captured');
  // A located candidate is in the change exactly when its file is a changed path of the scope.
  const scopePaths = new Set(current.scope.files.map((file) => file.path));
  for (const candidate of payload.candidates) {
    if (!candidate.id.startsWith(`${prefix}-`)) throw invalid(event, `records candidate ${candidate.id} under unit ${payload.key}, whose ids start with ${prefix}-`);
    if (payload.phase !== 'sweep' && candidate.angle !== payload.key) throw invalid(event, `records candidate ${candidate.id} with angle ${candidate.angle} under unit ${payload.key}`);
    if (Object.hasOwn(candidates, candidate.id)) throw invalid(event, `records candidate ${candidate.id} twice`);
    if (candidate.file !== null && candidate.inScope !== scopePaths.has(candidate.file)) {
      throw invalid(event, `records candidate ${candidate.id} on ${candidate.file} as ${candidate.inScope ? 'in' : 'outside'} the change, which the scope ${candidate.inScope ? 'does not hold' : 'holds'}`);
    }
    candidates[candidate.id] = { ...candidate, phase: payload.phase, workerId: payload.workerId, duplicateOf: null, verdict: null, unverified: false };
  }
  const leads = payload.leads ?? review.leads;
  const change = payload.phase === 'triage' ? account : review.change;
  return withReview(current, { ...review, candidates, leads, change, units: answered(review, drafts, unit, payload.workerId) }, event);
}

/** Version 3, in a run that assesses the risk of its change: the triage's account holds no condition (TD5 of the risk of a change). */
const candidatesRecorded: Reducer<CandidatesRecorded> = (state, { change, ...payload }, event, drafts) =>
  recordCandidates(state, payload, change === null ? { kind: 'none' } : { kind: 'given', reading: change }, event, drafts, 3);

/** Version 2: the triage's record holds its account of the change with the two conditions, or null when it gave none (R3 of the brief of a run). */
const candidatesRecordedV2: Reducer<CandidatesRecordedV2> = (state, { change, ...payload }, event, drafts) =>
  recordCandidates(state, payload, change === null ? { kind: 'none' } : { kind: 'given', reading: change }, event, drafts, 2);

/** Version 1, recorded before the triage gave an account of the change, which stays unrecorded (R18 of the brief of a run). */
const candidatesRecordedV1: Reducer<CandidatesRecordedV1> = (state, payload, event, drafts) => recordCandidates(state, payload, { kind: 'unrecorded' }, event, drafts, 1);

/** A failed attempt; versions 1 to 4 record no fault, and read as the unit's. Version 6 widens the phases of version 5, version 7 its faults, with `cut` and `limit` (R4, R14 of resumable runs), and version 8 its phases again, with `documentation`. */
const attemptFailed: Reducer<Omit<AttemptFailed, 'fault'> & { readonly fault?: AttemptFailed['fault'] }> = (state, payload, event, drafts) => {
  const { current, review } = requireReview(state, event);
  requireRunning(review, event, payload.phase);
  const unit: UnitRef = { phase: payload.phase, key: payload.key };
  requireUnanswered(review, event, unit);
  const fault = payload.fault ?? 'unit';
  // Only the fixes phase has a claims directory to lose, the one environment fault an attempt records.
  if (fault === 'environment' && payload.phase !== 'fixes') throw invalid(event, `fails ${unitName(payload.phase, payload.key)} for its environment, which only a fixes-phase unit records`);
  return withReview(current, withFailure(review, drafts, unit, { workerId: payload.workerId, reason: payload.reason, cause: fault }), event);
};

const angleFailed: Reducer<AngleFailed> = (state, payload, event) => {
  const { current, review } = requireReview(state, event);
  requireRunning(review, event, 'finders');
  requireUnanswered(review, event, { phase: 'finders', key: payload.angle });
  if (Object.hasOwn(review.anglesNotRun, payload.angle)) throw invalid(event, `fails angle ${payload.angle} twice`);
  return withReview(current, { ...review, anglesNotRun: { ...review.anglesNotRun, [payload.angle]: payload.reason } }, event);
};

/** The run, which must assess the risk of its change, with its finders' phase running and the assessor's unit neither answered nor failed (R9, R13 of the risk of a change). */
function requireOpenAssessment(state: RunState | undefined, event: DecodedEvent): { current: RunState; review: ReviewState } {
  const { current, review } = requireReview(state, event);
  if (!review.assessmentStep) throw invalid(event, `has ${event.kind}, which only a run configured at review.configured@14, @15 or @16 has`);
  requireRunning(review, event, 'finders');
  requireUnanswered(review, event, { phase: 'finders', key: assessmentUnitKey });
  if (review.assessment !== null) throw invalid(event, `has ${event.kind} after its assessment failed`);
  return { current, review };
}

/** The assessor's answer, once (R9 of the risk of a change): it answers the assessor's unit of the finders' phase. */
const assessmentRecorded: Reducer<AssessmentRecorded> = (state, payload, event, drafts) => {
  const { current, review } = requireOpenAssessment(state, event);
  const units = answered(review, drafts, { phase: 'finders', key: assessmentUnitKey }, payload.workerId);
  return withReview(current, { ...review, assessment: { kind: 'recorded', assessment: payload }, units }, event);
};

/** The assessor failed twice (R13, TD4 of the risk of a change): the run has no assessment, and its unit is settled without an answer. */
const assessmentFailed: Reducer<AssessmentFailed> = (state, payload, event) => {
  const { current, review } = requireOpenAssessment(state, event);
  return withReview(current, { ...review, assessment: { kind: 'failed', reason: payload.reason } }, event);
};

/** The run, which must have the valuer, with its explanation's phase running and the valuer's unit neither answered nor failed (R9, TD3 of the review value of a finding). */
function requireOpenValues(state: RunState | undefined, event: DecodedEvent): { current: RunState; review: ReviewState } {
  const { current, review } = requireReview(state, event);
  if (!review.valueStep) throw invalid(event, `has ${event.kind}, which only a run configured at review.configured@28 has`);
  requireRunning(review, event, 'explanation');
  requireUnanswered(review, event, { phase: 'explanation', key: valueUnitKey });
  if (review.values !== null) throw invalid(event, `has ${event.kind} after its valuer failed`);
  return { current, review };
}

/**
 * The valuer's answer, once (R7, R9, TD6, TD7 of the review value of a
 * finding): it answers the valuer's unit of the explanation's phase. Its 2
 * lists together hold each finding that the review asks about as decided
 * and no other, and `outside-fact` is only for a finding with an open fact.
 * The phase alone checks the quote of a statement, since the ledger does
 * not hold the texts of the change.
 */
const valuesRecorded: Reducer<ValuesRecorded> = (state, payload, event, drafts) => {
  const { current, review } = requireOpenValues(state, event);
  const asked = new Map(findingsToValue(review).map((finding) => [finding.id, finding]));
  const named = new Set([...payload.entries, ...payload.refused].map((entry) => entry.id));
  const stray = [...named].find((id) => !asked.has(id));
  if (stray !== undefined) throw invalid(event, `records the review value of ${stray}, which the review does not ask about`);
  const missing = [...asked.keys()].filter((id) => !named.has(id));
  if (missing.length > 0) throw invalid(event, `records no review value and no refused entry for ${missing.join(', ')}`);
  const closed = payload.entries.find((entry) => entry.actionCost.check === 'outside-fact' && !hasOpenFact(review, asked.get(entry.id)!));
  if (closed !== undefined) throw invalid(event, `records outside-fact for ${closed.id}, whose verdicts leave no fact open`);
  const units = answered(review, drafts, { phase: 'explanation', key: valueUnitKey }, payload.workerId);
  return withReview(current, { ...review, values: { kind: 'recorded', values: payload }, units }, event);
};

/** The valuer gave no answer (R9 of the review value of a finding): no finding of the run has a review value, and the unit is settled without an answer. */
const valuesFailed: Reducer<ValuesFailed> = (state, payload, event) => {
  const { current, review } = requireOpenValues(state, event);
  return withReview(current, { ...review, values: { kind: 'failed', reason: payload.reason } }, event);
};

const deduplicationRecorded: Reducer<DeduplicationRecorded> = (state, payload, event, drafts) => {
  const { current, review } = requireReview(state, event);
  requireRunning(review, event, payload.phase);
  if (review.deduplications[payload.phase] !== null) throw invalid(event, `records ${payload.phase} twice`);
  const unit: UnitRef = { phase: payload.phase, key: singleUnitKey(payload.phase) };
  requireUnanswered(review, event, unit);
  const pool = new Set(poolCandidates(review, payload.phase).map((candidate) => candidate.id));
  const candidates = drafts.writable(review.candidates);
  const grouped = new Set<string>();
  for (const group of payload.groups) {
    for (const member of group.members) {
      if (!pool.has(member)) throw invalid(event, `groups candidate ${member}, which is not in the ${payload.phase} pool`);
      if (grouped.has(member)) throw invalid(event, `groups candidate ${member} twice`);
      grouped.add(member);
      if (member !== group.keep) candidates[member] = { ...candidates[member]!, duplicateOf: group.keep };
    }
  }
  const deduplications = { ...review.deduplications, [payload.phase]: payload.groups };
  return withReview(current, { ...review, candidates, deduplications, units: answered(review, drafts, unit, payload.workerId) }, event);
};

const verificationPlanned: Reducer<VerificationPlanned> = (state, payload, event) => {
  const { current, review } = requireReview(state, event);
  requireRunning(review, event, payload.phase);
  if (review.plans[payload.phase] !== null) throw invalid(event, `plans ${payload.phase} twice`);
  const pool = new Map(poolCandidates(review, payload.phase).map((candidate) => [candidate.id, candidate]));
  const planned = new Set<string>();
  const groupIds = new Set<string>();
  for (const group of payload.groups) {
    if (groupIds.has(group.id)) throw invalid(event, `plans group ${group.id} twice`);
    groupIds.add(group.id);
    for (const id of group.candidateIds) {
      const candidate = pool.get(id);
      if (candidate === undefined) throw invalid(event, `plans candidate ${id}, which is not in the ${payload.phase} pool`);
      if (candidate.duplicateOf !== null) throw invalid(event, `plans candidate ${id}, a duplicate of ${candidate.duplicateOf}`);
      if (planned.has(id)) throw invalid(event, `plans candidate ${id} in two groups`);
      planned.add(id);
    }
  }
  return withReview(current, { ...review, plans: { ...review.plans, [payload.phase]: payload.groups } }, event);
};

/** The planned group, which must exist and have no verdicts or unverified mark yet. */
function requireOpenGroup(review: ReviewState, event: DecodedEvent, phase: VerificationPhase, groupId: string): readonly string[] {
  const plan = review.plans[phase];
  if (plan === null) throw invalid(event, `has ${event.kind} for ${phase} before it is planned`);
  const group = plan.find((candidate) => candidate.id === groupId);
  if (group === undefined) throw invalid(event, `has ${event.kind} for group ${groupId}, which ${phase} did not plan`);
  requireUnanswered(review, event, { phase, key: groupId });
  if (isUnverified(review, phase, groupId)) throw invalid(event, `has ${event.kind} for group ${groupId} after it was marked unverified`);
  return group.candidateIds;
}

/** Verdicts as the fold reads them from any version: version 1's with no basis and no run, and versions 1 and 2 with neither note. */
type HeldVerdicts = Omit<VerdictsRecorded, 'verdicts'> & { readonly verdicts: readonly (RecordedVerdict & { readonly id: string })[] };

/** The version of `verdicts.recorded` a run records its verdicts at: 3 in a run configured at `review.configured@11` or later, 2 in one with runs on the record, and 1 before. */
const verdictsVersionOf = (review: ReviewState): 1 | 2 | 3 => (review.reportForm ? 3 : review.citedRuns ? 2 : 1);

/**
 * Why the `given` version of `verdicts.recorded` is not the `expected` one
 * a run records: a run configured at `review.configured@11` or later lacks the two
 * notes in any older version, and every other run is told by the version
 * given.
 */
function verdictsVersionWords(given: 1 | 2 | 3, expected: 1 | 2 | 3): string {
  if (expected === 3) return `records verdicts at version ${String(given)}, which a run configured at review.configured@11 or later records at version 3, with why each is PLAUSIBLE and the choice left to the author`;
  if (given === 3) return 'records verdicts with why each is PLAUSIBLE and the choice left to the author, which only a run configured at review.configured@11 or later does';
  return given === 2 ? 'records verdicts with their bases and runs, which a run configured before runs on the record does not' : 'records verdicts without their bases and runs, which its configuration asks for';
}

/**
 * A verifier's verdicts, one per candidate of its group. A run records
 * them at one version and no other (`verdictsVersionOf`), so a run never
 * mixes two answers (R9 of runs on the record): at version 3 in a run
 * configured at `review.configured@11`, each with its basis, its runs and
 * its two notes; at version 2 in one configured at `review.configured@9`
 * or 10, with its basis and runs; and at version 1 before. A verdict
 * whose basis is `ran` cites at least one run, one of another basis none,
 * and each run's place in the record is from 1, as `checkVerdicts` and the
 * lookup hold the answer. At version 3, a PLAUSIBLE verdict says what
 * keeps it from CONFIRMED and no other verdict does (R7 of the review that
 * reads as a report).
 */
function recordVerdicts(state: RunState | undefined, payload: HeldVerdicts, event: DecodedEvent, drafts: FoldDrafts, version: 1 | 2 | 3): RunState {
  const { current, review } = requireReview(state, event);
  const asked = verdictsVersionOf(review);
  if (asked !== version) throw invalid(event, verdictsVersionWords(version, asked));
  requireRunning(review, event, payload.phase);
  const expected = requireOpenGroup(review, event, payload.phase, payload.groupId);
  const given = payload.verdicts.map((verdict) => verdict.id);
  if (new Set(given).size !== given.length) throw invalid(event, `records two verdicts for one candidate in group ${payload.groupId}`);
  if (given.length !== expected.length || !expected.every((id) => given.includes(id))) {
    throw invalid(event, `records verdicts for [${given.join(', ')}] in group ${payload.groupId}, which holds [${expected.join(', ')}]`);
  }
  for (const { id, verdict, basis, runs, unconfirmed } of payload.verdicts) {
    if ((basis === 'ran') !== (runs.length > 0)) throw invalid(event, `records the verdict of ${id} with the basis ${String(basis)} and ${String(runs.length)} runs, but a verdict cites runs exactly when it rests on one`);
    if (runs.some((run) => run.at < 1)) throw invalid(event, `records a run of the verdict of ${id} before the first place of its record`);
    if (version === 3 && (verdict === 'PLAUSIBLE') !== (unconfirmed !== null)) throw invalid(event, `records the verdict of ${id} as ${verdict} ${unconfirmed === null ? 'without' : 'with'} what keeps it from CONFIRMED, which a verdict gives exactly when it is PLAUSIBLE`);
  }
  const candidates = drafts.writable(review.candidates);
  for (const { id, ...verdict } of payload.verdicts) candidates[id] = { ...candidates[id]!, verdict };
  return withReview(current, { ...review, candidates, units: answered(review, drafts, { phase: payload.phase, key: payload.groupId }, payload.workerId) }, event);
}

/** Version 3: each verdict with its basis, its runs, what keeps it from CONFIRMED and the choice left to the author (R7, R9 of the review that reads as a report). */
const verdictsRecorded: Reducer<VerdictsRecordedV3> = (state, payload, event, drafts) => recordVerdicts(state, payload, event, drafts, 3);

/** Version 2, recorded by a run with runs on the record configured before the review read as a report: each verdict with its basis and its runs (R5 of runs on the record), and neither note. */
const verdictsRecordedV2: Reducer<VerdictsRecordedV2> = (state, payload, event, drafts) =>
  recordVerdicts(state, { ...payload, verdicts: payload.verdicts.map((verdict) => ({ ...verdict, unconfirmed: null, authorChoice: null })) }, event, drafts, 2);

/** Version 1, recorded by a run configured before runs on the record: verdicts with no basis, no run and neither note. */
const verdictsRecordedV1: Reducer<VerdictsRecorded> = (state, payload, event, drafts) =>
  recordVerdicts(state, { ...payload, verdicts: payload.verdicts.map((verdict) => ({ ...verdict, basis: null, runs: [], unconfirmed: null, authorChoice: null })) }, event, drafts, 1);

const groupUnverified: Reducer<GroupUnverified> = (state, payload, event, drafts) => {
  const { current, review } = requireReview(state, event);
  requireRunning(review, event, payload.phase);
  const ids = requireOpenGroup(review, event, payload.phase, payload.groupId);
  const candidates = drafts.writable(review.candidates);
  for (const id of ids) candidates[id] = { ...candidates[id]!, unverified: true };
  const unverifiedGroups = { ...review.unverifiedGroups, [payload.phase]: { ...review.unverifiedGroups[payload.phase], [payload.groupId]: payload.reason } };
  return withReview(current, { ...review, candidates, unverifiedGroups }, event);
};

const rankingRecorded: Reducer<RankingRecorded> = (state, payload, event, drafts) => {
  const { current, review } = requireReview(state, event);
  requireRunning(review, event, 'merge-rank');
  if (review.ranking !== null) throw invalid(event, 'records its ranking twice');
  const unit: UnitRef = { phase: 'merge-rank', key: singleUnitKey('merge-rank') };
  requireUnanswered(review, event, unit);
  const seen = new Set<string>();
  for (const finding of payload.findings) {
    for (const id of [finding.id, ...finding.members]) {
      if (!Object.hasOwn(review.candidates, id)) throw invalid(event, `ranks candidate ${id}, which was never recorded`);
      if (seen.has(id)) throw invalid(event, `ranks candidate ${id} twice`);
      seen.add(id);
    }
  }
  return withReview(current, { ...review, ranking: payload.findings, units: answered(review, drafts, unit, payload.workerId) }, event);
};

/**
 * The candidates of a ranked finding, its primary and its members as the
 * ranking records them, each with the choice its verdict leaves to the
 * author, which only a verdict at version 3 gives (TD3, PD9 of the
 * settled choice); an unverified candidate gives none. The one reading
 * of a finding's choices, so the choices the decider is shown, the ones
 * `checkDecisions` holds it to and the ones this fold checks agree.
 */
export function candidateChoices(review: ReviewState, finding: RankedFinding): CandidateChoice[] {
  return [finding.id, ...finding.members].map((id) => ({ id, choice: review.candidates[id]?.verdict?.authorChoice ?? null }));
}

/**
 * The decider's decisions (R2, R3 of the decision step): once, while the
 * decision phase runs, from its one unit, and exactly one per ranked
 * finding. A finding left as superseded names another finding, decided
 * `fix`, whose fix removes it. From version 2 each decision holds the
 * settled choices `settlementRulesV1` asks of its case, which for some
 * depends on which of its finding's candidates' verifiers named a choice
 * (TD3, PD9 of the settled choice); version 1 settles none. At version 3
 * each decision holds an origin that keeps the rules of `originFaultsV1`,
 * and `addedLines` names decided findings only (R6, TD3, TD5 of the origin
 * of a finding); an earlier version holds no origin and no added line.
 */
function recordDecisions(state: RunState | undefined, payload: { readonly workerId: string; readonly decisions: readonly FoldedDecision[]; readonly addedLines: readonly string[] }, event: DecodedEvent, drafts: FoldDrafts, version: 1 | 2 | 3 | 4): RunState {
  const { current, review } = requireReview(state, event);
  requireRunning(review, event, 'decision');
  if (review.decisions !== null) throw invalid(event, 'records its decisions twice');
  const entries = review.carried ?? [];
  if (version === 4 && entries.length === 0) throw invalid(event, 'records its decisions with a match in a run that recorded no earlier judgment of its pull request, which records version 3');
  if (version !== 4 && entries.length > 0) throw invalid(event, 'records its decisions with no match in a run that recorded earlier judgments of its pull request, which records version 4');
  const unit: UnitRef = { phase: 'decision', key: singleUnitKey('decision') };
  requireUnanswered(review, event, unit);
  const ranked = (review.ranking ?? []).map((finding) => finding.id);
  const decided = payload.decisions.map((decision) => decision.id);
  if (decided.length !== ranked.length || !ranked.every((id) => decided.includes(id))) {
    throw invalid(event, `decides [${decided.join(', ')}], which is not every ranked finding [${ranked.join(', ')}] once`);
  }
  const kindOf = new Map(payload.decisions.map((decision) => [decision.id, decision.decision]));
  const findings = new Map((review.ranking ?? []).map((finding) => [finding.id, finding]));
  for (const decision of payload.decisions) {
    const by = decision.leave?.supersededBy ?? null;
    if (by !== null && (by === decision.id || kindOf.get(by) !== 'fix')) throw invalid(event, `leaves ${decision.id} as superseded by ${by}, which is not another finding decided fix`);
    const faults = version === 1 ? [] : settlementFaultsV1(decision, candidateChoices(review, findings.get(decision.id)!));
    if (version === 3) faults.push(...(decision.origin === null ? ['has no origin'] : originFaultsV1({ ...decision, origin: decision.origin })));
    if (version === 4) faults.push(...(decision.origin === null ? ['has no origin'] : originFaultsV2({ ...decision, origin: decision.origin }, matchedEntry(review, decision))));
    if (faults.length > 0) throw invalid(event, `records the decision of ${decision.id}, which ${faults.join('; and ')}`);
  }
  const matched = new Map<string, string>();
  for (const decision of payload.decisions) {
    if (decision.match === null) continue;
    const entry = matchedEntry(review, decision);
    if (entry === null) throw invalid(event, `matches ${decision.id} to finding ${decision.match.finding} of run ${decision.match.run}, which no earlier judgment of the run names`);
    // An earlier defect can come back as 2 findings when the code moved, so only a judgment `existing` names one finding at most (R23 of what a review asks).
    const key = `${entry.run}\0${entry.finding}`;
    const other = matched.get(key);
    if (entry.value === 'existing' && other !== undefined) throw invalid(event, `matches both ${other} and ${decision.id} to finding ${entry.finding} of run ${entry.run}, whose judgment \`existing\` names one finding at most`);
    matched.set(key, decision.id);
  }
  for (const id of payload.addedLines) {
    if (!kindOf.has(id)) throw invalid(event, `names ${id} among the added lines, which is not a decided finding`);
  }
  // Held in the ranking's order, so every reader lists them as the findings are listed.
  const decisions = ranked.map((id) => payload.decisions.find((decision) => decision.id === id)!);
  return withReview(current, { ...review, decisions, addedLines: [...payload.addedLines], units: answered(review, drafts, unit, payload.workerId) }, event);
}

/** Version 4: each decision with its origin and its match, in a run that recorded earlier judgments of its pull request (R23, R25, TD9 of what a review asks). */
const decisionsRecorded: Reducer<DecisionsRecordedV4> = (state, payload, event, drafts) => recordDecisions(state, payload, event, drafts, 4);

/** Version 3: each decision with its origin, and the findings on a line the change added (R1, R7 of the origin of a finding); no match. */
const decisionsRecordedV3: Reducer<DecisionsRecordedV3> = (state, payload, event, drafts) => recordDecisions(state, { ...payload, decisions: payload.decisions.map((decision) => ({ ...decision, match: null })) }, event, drafts, 3);

/** Version 2, recorded before the origin of a finding: each decision with the choices it settles, none or more (R2, PD9 of the settled choice), and no origin. */
const decisionsRecordedV2: Reducer<DecisionsRecorded> = (state, payload, event, drafts) =>
  recordDecisions(state, { ...payload, decisions: payload.decisions.map((decision) => ({ ...decision, origin: null, match: null })), addedLines: [] }, event, drafts, 2);

/** Version 1, recorded before the settled choice: no decision settles a choice or has an origin. */
const decisionsRecordedV1: Reducer<DecisionsRecordedV1> = (state, payload, event, drafts) =>
  recordDecisions(state, { ...payload, decisions: payload.decisions.map((decision) => ({ ...decision, settled: [], origin: null, match: null })), addedLines: [] }, event, drafts, 1);

/** A version of `explanation.recorded`, which is also the version of the writer's answer it records and of the schema the writer answers in. */
export type ExplanationVersion = 1 | 2 | 3 | 4 | 5 | 6;

/** What the version of a run's explanation depends on: the steps its configuration gave it, and the form of its posted review among the recorded settings. */
export type ExplainingReview = Pick<ReviewState, 'reportForm' | 'coreForm' | 'writtenForm' | 'assessmentStep'> & { readonly configuration: Pick<ReviewState['configuration'], 'settings' | 'fixSettings'> };

/** The version of `explanation.recorded` a run's configuration asks for, also when this engine resumes it: 6 at `review.configured@27` or later with the form `requests` (TD3 of the review that gives requests), 5 at `review.configured@15` and each later version with another form or none, 4 at version 13, 3 at version 12, 2 at version 11, and 1 at version 10. The fold, the writer's schema and the explanation all read it here, so a later version is added in one place. */
export const explanationVersionOf = (review: ExplainingReview): ExplanationVersion => {
  if (recordedFormOf(review)?.value === 'requests') return 6;
  return review.writtenForm ? (review.assessmentStep ? 5 : 4) : review.coreForm ? 3 : review.reportForm ? 2 : 1;
};

/** Whether an answer of each version has the part `risk`, what is at stake in the change (R11 of the risk of a change), stated for each, so a later version says it or fails to type-check. */
export const versionHasRisk: Readonly<Record<ExplanationVersion, boolean>> = { 1: false, 2: false, 3: false, 4: false, 5: true, 6: true };

/** Whether an answer of each version has the part `short`, the short texts of the form `requests` (R13 of the review that gives requests), stated for each, so a later version says it or fails to type-check. */
export const versionHasShort: Readonly<Record<ExplanationVersion, boolean>> = { 1: false, 2: false, 3: false, 4: false, 5: false, 6: true };

/** The configuration that asks for each version of `explanation.recorded`, named rather than worked out, so a later configuration that keeps a version or skips a number is named as it is. */
const explanationConfiguredAt: Record<ExplanationVersion, string> = { 1: 'review.configured@10', 2: 'review.configured@11', 3: 'review.configured@12', 4: 'review.configured@13', 5: 'review.configured@15 or later', 6: 'review.configured@27 or later with publish.form = requests' };

/**
 * The writer's explanation (R18, R19 of the review on the pull request),
 * once, in a run that explains its review while its `explanation` runs,
 * naming only findings the run ranked, at the version its configuration
 * asks for: 6 in a run configured at `review.configured@27` or later with the form
 * `requests`, whose writer also gives the short texts of that form; 5 in another
 * one configured at `review.configured@15` or later, whose writer
 * also says what is at stake in the change; 4 in one configured at
 * version 13, whose writer writes every sentence of the review; 3 in one configured at version 12,
 * whose writer also gives the core of the change and the sentences of the
 * conditions; 2 in one configured at version 11, whose writer answers in the form of
 * the review that reads as a report; and 1 in one configured at version
 * 10. What is at stake is a part of the answer only in a run with a
 * recorded assessment (TD9 of the risk of a change), so only such a run
 * drops it, and one with no answer does. The writer whose answer completed
 * the unit answers it; an explanation recorded as its phase degrades
 * answers none. The fold holds
 * it with its version, which says the shape of its frozen answer.
 */
function recordExplanation(state: RunState | undefined, payload: ExplanationRecordedV1 | ExplanationRecordedV2 | ExplanationRecordedV3 | ExplanationRecordedV4 | ExplanationRecordedV5 | ExplanationRecordedV6, event: DecodedEvent, drafts: FoldDrafts, version: ExplanationVersion): RunState {
  const { current, review } = requireReview(state, event);
  if (!review.explanationStep) throw invalid(event, 'records an explanation, which only a run configured at review.configured@10 or later has');
  const asked = explanationVersionOf(review);
  if (asked !== version) throw invalid(event, `records an explanation at version ${String(version)}, which a run configured at ${explanationConfiguredAt[asked]} records at version ${String(asked)}`);
  if (current.explanation !== null) throw invalid(event, 'records its explanation twice');
  requireRunning(review, event, 'explanation');
  const ranked = new Set((review.ranking ?? []).map((finding) => finding.id));
  const namedIn = (entries: readonly { readonly part: string; readonly finding?: string }[]): string[] => entries.flatMap((entry) => (entry.finding === undefined ? [] : [entry.finding]));
  const named = [...namedIn(payload.dropped), ...payload.unexplained, ...('language' in payload ? namedIn(payload.language) : [])];
  const stray = named.find((id) => !ranked.has(id));
  if (stray !== undefined) throw invalid(event, `explains ${stray}, which is not a finding of the run`);
  if (versionHasRisk[version]) {
    const assessed = review.assessment?.kind === 'recorded';
    const dropsRisk = payload.dropped.some((part) => part.part === 'risk');
    if (dropsRisk && !assessed) throw invalid(event, 'drops what is at stake in the change, which a run with no recorded assessment has no part for');
    if (payload.answer === null && assessed && !dropsRisk) throw invalid(event, 'records an explanation with no answer that does not drop what is at stake in the change');
  }
  const units = payload.workerId === null ? review.units : answered(review, drafts, { phase: 'explanation', key: singleUnitKey('explanation') }, payload.workerId);
  return { ...withReview(current, { ...review, units, explanationDegraded: payload.workerId === null || payload.dropped.length > 0 }, event), explanation: { ...payload, version } };
}

/** Version 6, in a run configured at `review.configured@27` or later with the form `requests`: the answer of version 5 with the short texts of that form, which may also drop a piece of them, and the failures of the language that stay in the kept pieces (R13, TD6 of the review that gives requests). */
const explanationRecordedV6: Reducer<ExplanationRecordedV6> = (state, payload, event, drafts) => recordExplanation(state, payload, event, drafts, 6);

/** Version 5, in a run configured at `review.configured@15` or later whose recorded form is not `requests`: the answer in the fifth form, which may also drop what is at stake in the change (TD9 of the risk of a change). */
const explanationRecorded: Reducer<ExplanationRecordedV5> = (state, payload, event, drafts) => recordExplanation(state, payload, event, drafts, 5);

/** Version 4, in a run configured at `review.configured@13`: the answer in the fourth form, which may also drop the findings left as is and what the review did not examine (TD2 of the review in the writer's words). */
const explanationRecordedV4: Reducer<ExplanationRecordedV4> = (state, payload, event, drafts) => recordExplanation(state, payload, event, drafts, 4);

/** Version 3, in a run configured at `review.configured@12`: the answer of version 2 with the core of the change and the sentences of the conditions (TD2 of the core of the change on the pull request). */
const explanationRecordedV3: Reducer<ExplanationRecordedV3> = (state, payload, event, drafts) => recordExplanation(state, payload, event, drafts, 3);

/** Version 2, in a run configured at `review.configured@11`: the answer with the areas and the refuted lines, and no account (TD2 of the review that reads as a report). */
const explanationRecordedV2: Reducer<ExplanationRecordedV2> = (state, payload, event, drafts) => recordExplanation(state, payload, event, drafts, 2);

/** Version 1, in a run configured at `review.configured@10`: the answer with the account. */
const explanationRecordedV1: Reducer<ExplanationRecordedV1> = (state, payload, event, drafts) => recordExplanation(state, payload, event, drafts, 1);

const reportWritten: Reducer<ReportWritten> = (state, payload, event) => {
  const { current, review } = requireReview(state, event);
  requireRunning(review, event, 'report');
  if (review.report !== null) throw invalid(event, 'writes its report twice');
  // One patch per revision, in ledger order (R13 of the fix pass); a run without the fix pass has neither.
  const revisions = review.fix?.revisions.length ?? 0;
  if (payload.patches.length !== revisions) throw invalid(event, `writes ${String(payload.patches.length)} patches for ${String(revisions)} revisions`);
  return withReview(current, { ...review, report: payload, reportSetAsideBy: null }, event);
};

/** Version 1 of the report, written before the fix pass existed: no patch. */
const reportWrittenV1: Reducer<ReportWrittenV1> = (state, payload, event, drafts) => reportWritten(state, { ...payload, patches: [] }, event, drafts);

/** The review reducers, registered by `fold.ts` beside the run's own. Versions of one kind whose payloads differ only in the wider phase list, or the wider list of blocker codes, share a reducer. */
export const reviewReducers = {
  'review.configured@1': configuredV1,
  'review.configured@2': configuredV2,
  'review.configured@3': configuredV3,
  'review.configured@4': configuredV4,
  'review.configured@5': configuredV5,
  'review.configured@6': configuredV6,
  'review.configured@7': configuredV7,
  'review.configured@8': configuredV8,
  'review.configured@9': configuredV9,
  'review.configured@10': configuredV10,
  'review.configured@11': configuredV11,
  'review.configured@12': configuredV12,
  'review.configured@13': configuredV13,
  'review.configured@14': configuredV14,
  'review.configured@15': configured,
  'review.configured@16': configuredV16,
  'review.configured@17': configuredV17,
  'review.configured@18': configuredV18,
  'review.configured@19': configuredV19,
  'review.configured@20': configuredV20,
  'review.configured@21': configuredV19,
  'review.configured@22': configuredV22,
  'review.configured@23': configuredV23,
  'review.configured@24': configuredV23,
  'review.configured@25': configuredV25,
  'review.configured@26': configuredV26,
  'review.configured@27': configuredV26,
  'review.configured@28': configuredV28,
  'limits.changed@1': limitsChanged,
  'phase.started@1': phaseStarted,
  'phase.started@2': phaseStarted,
  'phase.started@3': phaseStarted,
  'phase.started@4': phaseStarted,
  'phase.started@5': phaseStarted,
  'phase.started@6': phaseStarted,
  'phase.started@7': phaseStarted,
  'phase.started@8': phaseStarted,
  'phase.started@9': phaseStarted,
  'phase.finished@1': phaseFinished,
  'phase.finished@2': phaseFinished,
  'phase.finished@3': phaseFinished,
  'phase.finished@4': phaseFinished,
  'phase.finished@5': phaseFinished,
  'phase.finished@6': phaseFinished,
  'phase.finished@7': phaseFinished,
  'phase.finished@8': phaseFinished,
  'phase.finished@9': phaseFinished,
  'phase.finished@10': phaseFinished,
  'worktree.checked@1': worktreeCheckedV1,
  'worktree.checked@2': worktreeChecked,
  'worktree.checked@3': worktreeChecked,
  'worktree.checked@4': worktreeChecked,
  'worktree.checked@5': worktreeChecked,
  'worktree.checked@6': worktreeChecked,
  'worktree.checked@7': worktreeChecked,
  'worktree.checked@8': worktreeChecked,
  'worktree.checked@9': worktreeChecked,
  'worktree.checked@10': worktreeChecked,
  'candidates.recorded@1': candidatesRecordedV1,
  'candidates.recorded@2': candidatesRecordedV2,
  'candidates.recorded@3': candidatesRecorded,
  'attempt.failed@1': attemptFailed,
  'attempt.failed@2': attemptFailed,
  'attempt.failed@3': attemptFailed,
  'attempt.failed@4': attemptFailed,
  'attempt.failed@5': attemptFailed,
  'attempt.failed@6': attemptFailed,
  'attempt.failed@7': attemptFailed,
  'attempt.failed@8': attemptFailed,
  'attempt.failed@9': attemptFailed,
  'attempt.failed@10': attemptFailed,
  'angle.failed@1': angleFailed,
  'assessment.recorded@1': assessmentRecorded,
  'assessment.failed@1': assessmentFailed,
  'values.recorded@1': valuesRecorded,
  'values.failed@1': valuesFailed,
  'deduplication.recorded@1': deduplicationRecorded,
  'verification.planned@1': verificationPlanned,
  'verdicts.recorded@1': verdictsRecordedV1,
  'verdicts.recorded@2': verdictsRecordedV2,
  'verdicts.recorded@3': verdictsRecorded,
  'group.unverified@1': groupUnverified,
  'ranking.recorded@1': rankingRecorded,
  'decisions.recorded@1': decisionsRecordedV1,
  'decisions.recorded@2': decisionsRecordedV2,
  'decisions.recorded@3': decisionsRecordedV3,
  'decisions.recorded@4': decisionsRecorded,
  'report.written@1': reportWrittenV1,
  'report.written@2': reportWritten,
  'report.written@3': reportWritten,
  'report.written@4': reportWritten,
  'report.written@5': reportWritten,
  'report.written@6': reportWritten,
  'report.written@7': reportWritten,
  'report.written@8': reportWritten,
  'report.written@9': reportWritten,
  'explanation.recorded@1': explanationRecordedV1,
  'explanation.recorded@2': explanationRecordedV2,
  'explanation.recorded@3': explanationRecordedV3,
  'explanation.recorded@4': explanationRecordedV4,
  'explanation.recorded@5': explanationRecorded,
  'explanation.recorded@6': explanationRecordedV6,
} as const;

/** Whether the unit `key` of `phase` has contributed: a worker's answer is recorded for it. */
export function isAnswered(review: ReviewState, phase: Phase, key: string): boolean {
  return (review.units[phase][key]?.answeredBy ?? null) !== null;
}

/** Whether the group `groupId` of a verification phase was marked unverified. */
export function isUnverified(review: ReviewState, phase: VerificationPhase, groupId: string): boolean {
  return Object.hasOwn(review.unverifiedGroups[phase], groupId);
}

/** A group whose verifier failed twice, with the candidates it held and the reason recorded. */
export interface UnverifiedGroup {
  readonly phase: VerificationPhase;
  readonly groupId: string;
  readonly candidateIds: readonly string[];
  readonly reason: string;
}

/** Every unverified group, first pool then sweep, each in plan order. */
export function unverifiedGroupsOf(review: ReviewState): UnverifiedGroup[] {
  return verificationPhases.flatMap((phase) =>
    (review.plans[phase] ?? []).flatMap((group) => {
      const reason = isUnverified(review, phase, group.id) ? review.unverifiedGroups[phase][group.id] : undefined;
      return reason === undefined ? [] : [{ phase, groupId: group.id, candidateIds: group.candidateIds, reason }];
    }),
  );
}
