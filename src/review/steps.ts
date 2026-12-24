/**
 * The planner (TD1, TD2 of the read-only review; Planner steps of the fix
 * pass): from the folded state, which holds the concurrency and the run
 * budget in force, and what the controller knows only at run time (the
 * workers in flight, the spend so far, where evidence lives), the one next
 * step. Pure, so a resumed run and a running run take the same path, and
 * every resume test is a fold test.
 */
import type { ArtifactReference } from '../evidence/store.ts';
import type { Blocker, FrozenFile, PlannedCheckV3 } from '../checkpoint/events.ts';
import { currentPass } from '../checkpoint/answer-state.ts';
import { claimsOfRound, cutShortBefore, documentationReadiness, earlierBatches, isNotAttempted, lastRestorationAt, roundOf, secondRoundPlannable, lastAnswerOf, lastCurrentRun, lastRecordedRun, repairTargets, runStanding, takenOnBase, unitRevisions, type CheckRunState, type CutShortCheck, type FixState, type RunStanding } from '../checkpoint/fix-state.ts';
import { isAnswered, isUnverified, poolCandidates, stoppedAtLimit, type ReviewState, type UnitState, type WorktreeCheckState } from '../checkpoint/review-fold.ts';
import { carriesJudgments } from '../checkpoint/settings-state.ts';
import { waitsForReaders } from '../checkpoint/related-state.ts';
import { lastSurvey } from '../checkpoint/survey-state.ts';
import { findingsToValue } from '../checkpoint/value-state.ts';
import { settledByFlagsOnly, unsettledKinds, type CheckSettings } from './checks/discover.ts';
import { resolveChecks, type UnavailableCheck } from './survey.ts';
import { planFixes, planSecondRound, type FixPlan, type SecondRoundPlan } from './fixes.ts';
import { planGroups, type PlannedGroup } from './grouping.ts';
import { budgetSpendNote, type BudgetSpend } from './spend.ts';
import { currentPhase, mergeRankInput, nextPendingPhase, rankedFindings, workingList } from './state.ts';
import {
  assessmentUnitKey,
  baseSkipReasons,
  blockerActions,
  continuedCheckUnavailableAction,
  documentationUnitKey,
  finderAngles,
  fixPassEditingPhases,
  isBudgetDegradingPhase,
  isCheckPhase,
  isTreeCheckPhase,
  isEditingPhase,
  maxRecordedTextLength,
  repairUnitKey,
  roleOfAngle,
  singleUnitKey,
  surveyWorkerFailedAction,
  surveyWorkerFailedActions,
  unitName,
  valueUnitKey,
  type BaseSkipReason,
  type CheckKind,
  type CheckPhase,
  type TreeCheckPhase,
  type EditingPhase,
  type Phase,
  type ReviewRole,
  type VerificationPhase,
} from './vocabulary.ts';

/** How many times a unit is tried before its role's rule decides (R5, PD6). */
export const maxAttempts = 2;

/** One worker's task within a phase. */
export interface Unit {
  readonly phase: Phase;
  readonly key: string;
  readonly role: ReviewRole;
}

/** Whether a unit is the assessor's, the one unit of the finders' phase whose key is no angle (TD1 of the risk of a change). Every reader of a `finders` unit's key asks this first. */
export const isAssessorUnit = (unit: Pick<Unit, 'role'>): boolean => unit.role === 'assessor';

/** Whether a unit is the valuer's, the second unit of the explanation's phase, beside the writer's (TD1 of the review value of a finding). Every reader of an `explanation` unit asks this first, since the two answer in different schemas and record different events. */
export const isValuerUnit = (unit: Pick<Unit, 'role'>): boolean => unit.role === 'valuer';

/** What the controller knows that the ledger does not. */
export interface Live {
  /** The unit names (`phase:key`) whose worker this engine has in flight, launched or about to be. */
  readonly running: ReadonlySet<string>;
  /** The run's spend so far as the budget check counts it (`budgetSpendOf`); its `usd` is null when the runtime reports no cost. */
  readonly spend: BudgetSpend;
  /** Where a frozen blob lives, so a drift blocker names the bytes to restore (R7 of the fix pass). */
  readonly evidencePath: (reference: ArtifactReference) => string;
  /** The check settings: the ones the run recorded, or on a run configured before the settings this invocation's `--check` and `--no-check` flags, which settle their kinds until the checks are planned (R5, TD6 of the repository survey, R11 of the configuration); none in a run that does not fix. */
  readonly checkSettings: CheckSettings;
  /** The claims directory this engine found removed while the fixes phase edited, which stops the phase (R12 of commit series integrity); null while none was. */
  readonly claimsLost: string | null;
}

/** What a degrading role records for a unit that failed twice: its angle not run, the run's assessment failed, its group unverified, its batch's findings not attempted, the run going on without its survey, the explanation with each part no answer passed dropped, or no worker's facts for the review value. */
type DegradationTarget =
  | { readonly kind: 'survey.failed' }
  | { readonly kind: 'angle.failed'; readonly angle: string }
  | { readonly kind: 'assessment.failed' }
  | { readonly kind: 'group.unverified'; readonly phase: VerificationPhase; readonly groupId: string }
  | { readonly kind: 'unit.unattempted'; readonly phase: EditingPhase; readonly key: string; readonly cause: 'failures' | 'budget' }
  | { readonly kind: 'explanation.dropped' }
  | { readonly kind: 'values.failed' }
  | { readonly kind: 'related.failed' };

/** A degradation the planner asks for: the event that records a unit exhausted under a degrading role, or one the run budget stopped, with the reason. The controller builds each event; the explanation's from the evidence store and the commits of the run (`droppedExplanation`). */
export type Degradation = DegradationTarget & { readonly reason: string };

/** Why a check is skipped: the error its run records, and on the base the reason, which a run elsewhere has none of (R5 of the facts before a merge). */
export interface CheckSkip {
  readonly error: string;
  readonly reason: BaseSkipReason | null;
}

/**
 * A check due in a checks phase: run it, or record it skipped with the
 * reason when `build` did not pass, in fixed words on the base (R5 of the
 * facts before a merge); with the run it replaces, its last
 * current run, and why that one runs again, or null for the kind's first
 * current run (R3, R4, R7 of resumable runs).
 */
export interface DueCheck {
  readonly kind: CheckKind;
  readonly command: string;
  readonly skip: CheckSkip | null;
  readonly replaces: Omit<Extract<RunStanding, { readonly kind: 'again' }>, 'kind'> | null;
}

export type Step =
  | { readonly kind: 'blocked'; readonly blocker: Blocker & { readonly phase: Phase } }
  | { readonly kind: 'complete' }
  | { readonly kind: 'start-phase'; readonly phase: Phase; readonly attempt: number }
  | { readonly kind: 'check-worktree'; readonly phase: Phase; readonly attempt: number; readonly moment: 'start' | 'end' | 'restored' }
  | { readonly kind: 'plan-verification'; readonly phase: VerificationPhase; readonly groups: readonly PlannedGroup[] }
  | { readonly kind: 'plan-fixes'; readonly plan: FixPlan }
  | { readonly kind: 'plan-second-round'; readonly plan: SecondRoundPlan }
  /** Record the documentation step's items, which the controller computes, since it reads each `drift` line's path against the worktree (TD2, TD8 of the documentation step). */
  | { readonly kind: 'plan-documentation' }
  /** Record the earlier judgments of the run's pull request before its decider starts, which the controller reads from the checkpoint's other runs (R22, TD7 of what a review asks). */
  | { readonly kind: 'carry-judgments' }
  | { readonly kind: 'prepare-context'; readonly position: number; readonly repository: string }
  /** Ask GitHub about the readers of each entry that only a listed owner permits, and record its last state, which code does and no worker (R4, R9 of the related repositories of a listed owner). */
  | { readonly kind: 'check-readers' }
  /** Find and get the commit of each entry the namer's answer passed, and make its tree, which code does and no worker (R7 to R9 of a review that reads related repositories). */
  | { readonly kind: 'resolve-related' }
  /** The checks the run executes, and for a fix run going on without its survey the reason, recorded with them in one append. */
  | { readonly kind: 'plan-checks'; readonly checks: readonly PlannedCheckV3[]; readonly without: string | null }
  | { readonly kind: 'run-check'; readonly phase: CheckPhase; readonly attempt: number; readonly check: DueCheck }
  /** Write back the files the run expects that a check a kill cut short in an earlier attempt left changed, instead of the drift block (R7, TD7 of resumable runs). */
  | { readonly kind: 'restore-tree'; readonly phase: TreeCheckPhase; readonly attempt: number; readonly check: CutShortCheck; readonly files: readonly WorktreeCheckState['files'][number][] }
  | { readonly kind: 'launch'; readonly units: readonly Unit[] }
  | { readonly kind: 'await' }
  | { readonly kind: 'degrade'; readonly phase: Phase; readonly degradations: readonly Degradation[] }
  | { readonly kind: 'finish-phase'; readonly phase: Phase; readonly attempt: number; readonly outcome: 'completed' | 'degraded' | 'blocked'; readonly blocker: Blocker | null }
  | { readonly kind: 'write-report' };

/** The groups a verification phase plans: the recorded plan, or the one the working list gives. */
export function groupsOf(review: ReviewState, phase: VerificationPhase): readonly PlannedGroup[] {
  return review.plans[phase] ?? planGroups(workingList(review, phase));
}

/**
 * The fix plan: the recorded one, or the one the ranked findings, their
 * decisions and the answers a person gave before the fix pass give in
 * batches of the pinned size (R6 of the decision step, R4 of answers).
 * A run whose ranking holds findings but no decision cannot be planned: a
 * fix run configured before the decision step is refused before it
 * resumes (`resumePinned`), so this is never reached from a ledger.
 */
export function fixPlanOf(review: ReviewState): FixPlan {
  if (review.fix?.plan !== null && review.fix?.plan !== undefined) return review.fix.plan;
  const batchSize = review.configuration.fixes?.batchSize;
  if (batchSize === undefined) throw new Error('A fix plan needs the batch size a fixing run pins');
  const findings = rankedFindings(review);
  if (findings.length > 0 && review.decisions === null) throw new Error('A fix plan routes each finding by its decision, and the run recorded none');
  return planFixes(findings, review, batchSize);
}

/** The second round's plan (R21 of the fix pass; R4 of commit series integrity): the one the first round's answers and claims give, in batches of the pinned size; the first round must be planned. */
export function secondRoundOf(review: ReviewState): SecondRoundPlan {
  const fix = review.fix;
  const batchSize = review.configuration.fixes?.batchSize;
  if (fix === null || fix.plan === null || batchSize === undefined) throw new Error('A second round needs the first round\'s plan and the pinned batch size');
  // Every first-round claim counts, its cluster settled or not, since a holder that settled after refusing a sibling still blocked it (R4 of commit series integrity).
  return planSecondRound(fix.plan, (id) => lastAnswerOf(fix, id)?.finding ?? null, batchSize, claimsOfRound(fix, 1));
}

/** The units of a phase (R2; R1, R11, R18, R21 of the fix pass; R5 of answers; R1 of the documentation step; R18 of the review on the pull request; R1 of the risk of a change; R1 of the review value of a finding): what its workers are asked, in the order they are launched. */
export function unitsOf(review: ReviewState, phase: Phase): Unit[] {
  const single = (role: ReviewRole): Unit[] => [{ phase, key: singleUnitKey(phase), role }];
  switch (phase) {
    case 'survey':
      return single('surveyor');
    case 'related':
      // The namer, in a run whose permitted list or whose owner list is not empty, the only run that has the phase (R4 of a review that reads related repositories; R2 of the related repositories of a listed owner).
      return review.related === null ? [] : single('namer');
    case 'triage':
      return single('triage');
    case 'finders':
      // The assessor comes first, so it starts with the first finders and the run does not wait for it alone (TD12 of the risk of a change).
      return [...(review.assessmentStep ? [{ phase, key: assessmentUnitKey, role: 'assessor' as const }] : []), ...finderAngles.map((angle) => ({ phase, key: angle, role: roleOfAngle(angle) }))];
    case 'deduplication':
    case 'sweep-deduplication':
      return poolCandidates(review, phase).length >= 2 ? single('deduplication') : [];
    case 'verification':
    case 'sweep-verification':
      return groupsOf(review, phase).map((group) => ({ phase, key: group.id, role: 'verifier' }));
    case 'sweep':
      return single('sweep');
    case 'merge-rank':
      return mergeRankInput(review).length > 0 ? single('merge-rank') : [];
    case 'decision':
      return rankedFindings(review).length > 0 ? single('decider') : [];
    case 'explanation':
      // One writer, whatever the findings: with none to explain, it still writes the conclusion and the account (R18 of the review on the pull request). The valuer comes second, so the writer starts first when one worker runs at a time, and only for the findings that act (R1, TD1 of the review value of a finding).
      return [...single('writer'), ...(review.valueStep && findingsToValue(review).length > 0 ? [{ phase, key: valueUnitKey, role: 'valuer' as const }] : [])];
    case 'fixes':
      return [...fixPlanOf(review).batches, ...(review.fix?.secondRound?.batches ?? [])].map((batch) => ({ phase, key: batch.key, role: 'fixer' }));
    case 'documentation':
      // The step's one worker, once its items are recorded; before that, the planner plans it or finishes the phase.
      return (review.fix?.documentation ?? null) === null ? [] : [{ phase, key: documentationUnitKey, role: 'documentation' }];
    case 'repair':
      return review.fix !== null && repairTargets(review.fix).length > 0 ? [{ phase, key: repairUnitKey, role: 'fixer' }] : [];
    case 'answer': {
      // One fixer for the current pass, the only one the phase runs; only an answer pass opens the phase, so it always has one.
      const pass = currentPass(review);
      return pass === null ? [] : [{ phase, key: pass.key, role: 'fixer' }];
    }
    case 'baseline-checks':
    case 'checks':
    case 'base-checks':
    case 'repair-checks':
    case 'answer-checks':
    case 'report':
      return [];
  }
}

/** Whether a unit has failed as many times as it may without contributing. */
const exhausted = (review: ReviewState, unit: Unit, state: UnitState | undefined): boolean => !isAnswered(review, unit.phase, unit.key) && (state?.failures.length ?? 0) >= maxAttempts;

const truncationMark = ' [truncated]';

/**
 * Text cut to at most `limit` characters, marked `[truncated]` when it was
 * cut and there is room for the mark, and never cut between the two halves
 * of a surrogate pair.
 */
export function truncated(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const room = Math.max(0, limit);
  const kept = room > truncationMark.length ? room - truncationMark.length : room;
  const last = text.charCodeAt(kept - 1);
  const end = last >= 0xd800 && last <= 0xdbff ? kept - 1 : kept;
  return `${text.slice(0, end)}${room > truncationMark.length ? truncationMark : ''}`;
}

/**
 * The reason a degraded or blocked unit records: how many attempts failed
 * and every failure's reason, in order. Each reason gets an equal share of
 * `limit` and is truncated to it, so the whole fits the ledger's cap and
 * still quotes every failure.
 */
function failureReason(state: UnitState | undefined, limit: number = maxRecordedTextLength): string {
  const reasons = (state?.failures ?? []).map((failure) => failure.reason);
  const header = `${String(reasons.length)} attempt${reasons.length === 1 ? '' : 's'} did not complete: `;
  const separator = '; ';
  const share = Math.floor((limit - header.length - separator.length * Math.max(0, reasons.length - 1)) / Math.max(1, reasons.length));
  return truncated(`${header}${reasons.map((reason) => truncated(reason, share)).join(separator)}`, limit);
}

/**
 * Items joined with commas within `limit` characters: all of them when
 * they fit, else as many as fit in order and the count of the rest. A first
 * item too long to fit on its own is truncated.
 */
function listWithin(items: readonly string[], limit: number): string {
  const all = items.join(', ');
  if (all.length <= limit) return all;
  const more = (count: number): string => (count > 0 ? `, and ${String(count)} more` : '');
  const reserve = more(items.length).length;
  let text = '';
  let shown = 0;
  for (const item of items) {
    const next = shown === 0 ? item : `${text}, ${item}`;
    if (next.length + reserve > limit) break;
    text = next;
    shown += 1;
  }
  if (shown > 0) return `${text}${more(items.length - shown)}`;
  const rest = more(items.length - 1);
  return `${truncated(items[0] ?? '', limit - rest.length)}${rest}`;
}

/**
 * What a unit's role records once the unit has failed twice (R5, PD6; R12
 * of the fix pass; R9, PD6 of the repository survey; R18 of the review on
 * the pull request; R13 of the risk of a change; R9 of the review value
 * of a finding): a finder's angle is not
 * run, the run has no assessment, a verifier's group is unverified, a fixer's batch is not attempted, a read-only review goes on
 * without its survey, the explanation is recorded with each part no
 * answer of its writer passed dropped, and the run has no facts of its
 * valuer. Null for
 * every other role, the decider among them, since no fixer may act on a
 * finding nobody decided (R9 of the decision step), the answer pass's
 * fixer, since an answer is the person's act and nothing else waits on it
 * (R5 of answers), and for the survey of
 * a fix run, which goes on only
 * with checks: its second failure blocks the run instead, unless the
 * check settings settle every kind, when `surveyStep` plans their
 * checks and records the run going on without it. The one place the role's rule lives: a unit degrades exactly
 * when this names what it records and no worker of it was lost
 * (`exhaustedOutcome`), the run budget settles a unit with the same
 * record (`budgetDegradations`), and a phase added to the review does not
 * compile until it is given a rule here.
 */
function degradationOf(review: ReviewState, unit: Unit): DegradationTarget | null {
  switch (unit.phase) {
    case 'survey':
      return review.fix === null ? { kind: 'survey.failed' } : null;
    case 'finders':
      return isAssessorUnit(unit) ? { kind: 'assessment.failed' } : { kind: 'angle.failed', angle: unit.key };
    case 'verification':
    case 'sweep-verification':
      return { kind: 'group.unverified', phase: unit.phase, groupId: unit.key };
    case 'fixes':
    case 'documentation':
    case 'repair':
      return { kind: 'unit.unattempted', phase: unit.phase, key: unit.key, cause: 'failures' };
    case 'explanation':
      return isValuerUnit(unit) ? { kind: 'values.failed' } : { kind: 'explanation.dropped' };
    case 'related':
      return { kind: 'related.failed' };
    case 'triage':
    case 'deduplication':
    case 'sweep':
    case 'sweep-deduplication':
    case 'merge-rank':
    case 'decision':
    case 'baseline-checks':
    case 'checks':
    case 'base-checks':
    case 'repair-checks':
    case 'answer':
    case 'answer-checks':
    case 'report':
      return null;
  }
}

/**
 * Whether a unit's degradation is already on the ledger: an angle recorded
 * as not run, an assessment recorded as failed, a group marked
 * unverified, a fixer batch not attempted, the facts of the valuer
 * recorded as failed. A
 * degraded unit is settled for the rest of the run; the fold refuses any
 * later contribution from it, so it is never launched again, even when a
 * re-entered phase gives its units fresh attempts.
 */
function degraded(review: ReviewState, unit: Unit): boolean {
  const target = degradationOf(review, unit);
  if (target === null) return false;
  switch (target.kind) {
    case 'survey.failed':
      return (review.survey?.failure ?? null) !== null;
    case 'angle.failed':
      return Object.hasOwn(review.anglesNotRun, target.angle);
    case 'assessment.failed':
      return review.assessment?.kind === 'failed';
    case 'group.unverified':
      return isUnverified(review, target.phase, target.groupId);
    case 'unit.unattempted':
      return review.fix !== null && isNotAttempted(review.fix, target.phase, target.key);
    case 'explanation.dropped':
      return review.explanationDegraded;
    case 'values.failed':
      return review.values?.kind === 'failed';
    case 'related.failed':
      return (review.related?.failure ?? null) !== null;
  }
}

/**
 * Whether a failure of the environment is among a unit's: a worker lost
 * with its engine, which nothing observed failing, an attempt that ran
 * while its claims directory was removed (R12 of commit series
 * integrity), a worker a kill from outside ended with a kill mark (R4
 * of resumable runs), or one a limit of the provider stopped (R14).
 * Each is an interruption, not the unit failing.
 */
const interrupted = (state: UnitState | undefined): boolean => state?.failures.some((failure) => failure.cause !== 'unit') ?? false;

/** Whether one more failure of a unit makes it out of attempts with no interruption among its failures, so its role's degradation is recorded (`exhausted`, `exhaustedOutcome`): the unit's last attempt. */
export const degradesOnNextFailure = (state: UnitState | undefined): boolean => (state?.failures.length ?? 0) + 1 >= maxAttempts && !interrupted(state);

/**
 * What a unit out of attempts records, or null when it blocks its phase
 * instead: its role's degradation (`degradationOf`), unless an
 * interruption, a worker lost with its engine or an attempt whose claims
 * directory was removed, is among its failures. An interruption is not
 * the unit failing, so it never costs coverage: such a unit blocks with
 * `worker-failed` whatever its role, and the operator's next run gives it
 * fresh attempts.
 */
function exhaustedOutcome(review: ReviewState, unit: Unit, state: UnitState | undefined): DegradationTarget | null {
  return interrupted(state) ? null : degradationOf(review, unit);
}

/** Whether a unit is settled for the rest of the run: answered, or degraded. */
const settled = (review: ReviewState, unit: Unit): boolean => isAnswered(review, unit.phase, unit.key) || degraded(review, unit);

/**
 * Whether a fixer batch must wait (R18, R21 of the fix pass; PD13 of
 * resumable runs): an earlier batch of the same cluster has not settled,
 * so its files may still have an editor; or, for a batch of the second
 * round, a batch of the first round of any cluster has not, as when a
 * reopened fix pass launches a first-round batch the run budget left in a
 * run whose second round an older engine planned already.
 */
function waitsForItsCluster(review: ReviewState, unit: Unit): boolean {
  if (unit.phase !== 'fixes' || review.fix === null) return false;
  const unsettled = (key: string): boolean => !settled(review, { phase: 'fixes', key, role: 'fixer' });
  if (earlierBatches(review.fix, unit.key).some((batch) => unsettled(batch.key))) return true;
  return roundOf(review.fix, unit.key) === 2 && (review.fix.plan?.batches ?? []).some((batch) => unsettled(batch.key));
}

/** Whether a unit may be given a worker: not settled, with an attempt left, and not waiting on an earlier batch of its cluster. */
const launchableUnit = (review: ReviewState, unit: Unit, state: UnitState | undefined): boolean => !settled(review, unit) && !exhausted(review, unit, state) && !waitsForItsCluster(review, unit);

const usd = (value: number): string => value.toFixed(2);

/**
 * The blocker a phase finishes with when a unit failed twice under a
 * blocking role, or with a worker lost with its engine among its
 * failures, or at once when a limit of the provider stopped one (R14
 * of resumable runs), whose reason names the limit, and its reset when
 * the provider gives one. A
 * survey whose role blocks instead of degrading, the survey
 * of a fix run (`degradationOf`), names the flags that let the run go on
 * without it (R9 of the repository survey); an interrupted read-only
 * survey, which only blocks for the interruption, does not, since flags
 * settle nothing there, and neither does a survey the limit stopped, which
 * the same command surveys afresh after the reset, since no unit degrades
 * for the limit (R14 of resumable runs).
 */
export function workerFailedBlocker(review: ReviewState, unit: Unit, state: UnitState | undefined): Blocker {
  const causes = new Set(state?.failures.map((failure) => failure.cause));
  const interruption = causes.has('lost') ? ', a worker lost with its engine among the failures' : causes.has('cut') ? ', a worker a kill from outside ended with a kill mark among the failures' : causes.has('environment') ? ', an attempt whose claims directory was removed among the failures' : '';
  // A limit of the provider blocks at its first failure, and names the limit in the reason, and its reset when the provider gives one (R14 of resumable runs).
  const limit = stoppedAtLimit(state);
  const prefix = limit ? `the ${unit.role} worker for ${unitName(unit.phase, unit.key)} stopped at a limit of the provider: ` : `the ${unit.role} worker for ${unitName(unit.phase, unit.key)} failed twice${interruption}: `;
  const action = !limit && unit.phase === 'survey' && degradationOf(review, unit) === null ? surveyWorkerFailedAction : blockerActions['worker-failed'];
  return { code: 'worker-failed', detail: truncated(`${prefix}${failureReason(state, maxRecordedTextLength - prefix.length)}`, maxRecordedTextLength), action };
}

/**
 * The blocker the survey finishes with when the project defines a check
 * this machine cannot run, by the surveyor's word (R15, PD12 of the
 * repository survey): each such kind with its command, its source and
 * the missing tool, as many as the detail holds. A run `continued` from
 * a read-only review names no new run in its action, since abandoning it
 * would throw that review away (R8, PD7 of the skill surface corrections).
 */
export function checkUnavailableBlocker(unavailable: readonly UnavailableCheck[], continued: boolean): Blocker {
  const prefix = `the project defines ${unavailable.length === 1 ? 'a check' : 'checks'} this machine cannot run: `;
  const items = unavailable.map((check) => `${check.kind}: \`${check.command}\` (from ${check.source}), ${check.missingTool} not found`);
  const action = continued ? continuedCheckUnavailableAction : blockerActions['check-unavailable'];
  return { code: 'check-unavailable', detail: `${prefix}${listWithin(items, maxRecordedTextLength - prefix.length)}`, action };
}

/**
 * What a phase that degrades at the run budget records once it is reached
 * (`isBudgetDegradingPhase`): in an editing phase (R19 of the fix pass),
 * every unit with no worker in flight that has not settled is not
 * attempted, with the budget as the cause, whether it was waiting for a
 * launch, for a retry, or for its cluster's earlier batch; the
 * explanation's writer records the explanation with each part no answer
 * passed dropped (R18 of the review on the pull request), and its valuer
 * records that no worker gave its facts (R9 of the review value of a
 * finding). What each unit records is its role's degradation
 * (`degradationOf`), as after its second failure; only the cause of a
 * unit not attempted differs. Throws for a unit whose role has none,
 * which no phase that degrades at the budget has.
 */
function budgetDegradations(review: ReviewState, units: readonly Unit[], live: Live, spent: string): Degradation[] {
  return units
    .filter((unit) => !settled(review, unit) && !live.running.has(unitName(unit.phase, unit.key)))
    .map((unit): Degradation => {
      const target = degradationOf(review, unit);
      if (target === null) throw new Error(`The run budget settles ${unitName(unit.phase, unit.key)}, whose role records no degradation`);
      return target.kind === 'unit.unattempted' ? { ...target, cause: 'budget', reason: spent } : { ...target, reason: spent };
    });
}

/** The blocker a phase finishes with when the spend the budget check counts reached the run budget, naming the workers it counted at their caps and the lost ones it left out. */
export function budgetBlocker(spend: BudgetSpend & { readonly usd: number }, budgetUsd: number): Blocker {
  const note = budgetSpendNote(spend);
  return {
    code: 'budget',
    detail: `spent ${usd(spend.usd)} USD of the ${usd(budgetUsd)} USD run budget${note === null ? '' : `, ${note}`}`,
    action: `run the command again with --budget-usd above ${usd(spend.usd)}, or abandon the run`,
  };
}

/** Where the bytes the run expected at a path are, as a drift blocker names them: the frozen blob's evidence path, or why there is none; nothing for a check recorded before the expected state was. */
function expectedBytes(expected: FrozenFile | null | undefined, evidencePath: Live['evidencePath']): string {
  if (expected === undefined) return '';
  if (expected === null) return '; expected absent';
  if ('blob' in expected) return `; expected at ${evidencePath(expected.blob)}`;
  return `; expected ${expected.oversized.sha256}, ${String(expected.oversized.size)} bytes, too large to have been kept`;
}

/**
 * The blocker a phase finishes with when the worktree drifted from what the
 * run expects (R7 of the fix pass): each drifted file with where the bytes
 * the run expected are, or that it expected none, and the head when it
 * moved, as many as the detail holds, and the count of the rest.
 */
export function driftBlocker(check: Pick<WorktreeCheckState, 'files' | 'head'>, evidencePath: Live['evidencePath']): Blocker {
  const prefix = 'the worktree differs from what the run expects: ';
  const items = [
    ...(check.head === null ? [] : [`HEAD is ${check.head.actual}, the run expects ${check.head.expected}`]),
    ...check.files.map((file) => `${file.path} (${file.outcome}${expectedBytes(file.expected, evidencePath)})`),
  ];
  return { code: 'drift', detail: `${prefix}${listWithin(items, maxRecordedTextLength - prefix.length)}`, action: blockerActions.drift };
}

/**
 * The blocker the fixes phase finishes with when the engine found its
 * claims directory removed while it edited (R12 of commit series
 * integrity): the directory, and the action that seeds it again from the
 * ledger and retries the units that ran without it.
 */
export function claimsLostBlocker(directory: string): Blocker {
  return { code: 'claims-lost', detail: truncated(`the claims directory ${directory} was removed while the run was editing`, maxRecordedTextLength), action: blockerActions['claims-lost'] };
}

/**
 * The write back a drift at the start of a checks phase's attempt calls
 * for, or null when the drift blocks (R7, TD7 of resumable runs): a check
 * a kill cut short in an earlier attempt explains the drift when `HEAD`
 * did not move and each drifted file has the bytes the run expects on
 * record, or is expected absent. A file whose expected bytes were too
 * large to keep cannot be written back, and blocks as before.
 */
function restoreStep(review: ReviewState, phase: CheckPhase, attempt: number, drift: WorktreeCheckState): Step | null {
  if (review.fix === null || !isTreeCheckPhase(phase) || drift.moment !== 'start' || drift.head !== null) return null;
  const check = cutShortBefore({ ...review, fix: review.fix }, phase);
  if (check === null) return null;
  const writable = drift.files.every((file) => file.expected === null || (file.expected !== undefined && 'blob' in file.expected));
  return writable ? { kind: 'restore-tree', phase, attempt, check, files: drift.files } : null;
}

/** Whether the answer pass with this unit key revised the tree: its fixer's answer, or an attempt of it that ended without one. */
const passRevised = (fix: FixState, key: string): boolean => unitRevisions(fix, 'answer', key).length > 0;

/**
 * Whether a kind with no current run in `repair-checks` is due there
 * (TD3, TD11 of resumable runs): it has no run in the phase, or a revision
 * of the repair came after its last one. A run made old only by a later
 * revision of the fixes or of an answer pass is not run again, since no
 * repair came after it.
 */
const repairRevisedSince = (fix: FixState, kind: CheckKind): boolean => {
  const last = lastRecordedRun(fix, 'repair-checks', kind);
  return last === null || fix.revisions.slice(last.revisionsBefore).some((revision) => revision.phase === 'repair');
};

/**
 * The check a checks phase runs next (R9, R10, PD7 of the fix pass), or
 * null when none is due: the first available kind in the order `build`,
 * `typecheck`, `lint`, `test` that is due, one at a time; once the last
 * current run of `build` did not pass, each later kind is skipped with the
 * reason instead. The three after `build` never wait on one another. A
 * kind is due when it has no current run in the phase, or when its last
 * current run did not pass in a cut attempt (R3 of resumable runs), was
 * cut (R4), or is its first timeout in the current attempt (R7), each of
 * which it runs again (`runStanding`). A run is current when no later
 * revision made it old (TD3). The `checks` phase runs only when the fixes
 * or the documentation step changed the tree (R9 of the documentation
 * step), `repair-checks` only when the repair changed it, a kind
 * there only when it has no run or the repair changed the tree after its
 * last one (TD11, `repairRevisedSince`),
 * and `answer-checks` only when the current answer pass changed it, and
 * then every check again, its runs for an earlier pass not counting
 * (`checksFloor`; R5 of answers). `base-checks` runs only the kinds it
 * takes (`takenOnBase`): those that failed before the fixes and after
 * them, and `build` first while one of them is due, since they read what
 * it produces (R1, TD4 of the facts before a merge); with none due, the
 * phase finishes at once.
 */
export function dueCheck(review: ReviewState, phase: CheckPhase): DueCheck | null {
  const fix = review.fix;
  const planned = fix?.checks.planned ?? null;
  if (fix === null || planned === null) return null;
  if (phase === 'checks' && !fix.revisions.some((revision) => (fixPassEditingPhases as readonly string[]).includes(revision.phase))) return null;
  if (phase === 'repair-checks' && !fix.revisions.some((revision) => revision.phase === 'repair')) return null;
  if (phase === 'answer-checks') {
    const pass = currentPass(review);
    if (pass === null || !passRevised(fix, pass.key)) return null;
  }
  const withFix = { ...review, fix };
  for (const check of planned.checks) {
    if (check.command === null || (phase === 'base-checks' && !takenOnBase(withFix, check.kind))) continue;
    const standing = runStanding(withFix, phase, check.kind);
    if (standing === null || (phase === 'repair-checks' && standing.kind === 'first' && !repairRevisedSince(fix, check.kind))) continue;
    // Read now, not before the loop: a build that runs again runs first, and the kinds after it read its new outcome.
    const build = lastCurrentRun(withFix, phase, 'build');
    const skip = check.kind === 'build' || build === null || build.outcome === 'passed' ? null : skipAfterBuild(phase, build);
    return { kind: check.kind, command: check.command, skip, replaces: standing.kind === 'first' ? null : { run: standing.run, why: standing.why } };
  }
  return null;
}

/**
 * Why a kind after a `build` that did not pass is skipped: how the build
 * ended, or on the base the fixed words of the brief, and there the build's
 * own reason when it was skipped too, for the empty tree or a worktree its
 * attempt could not make, since then it never ran (R5 of the facts before
 * a merge).
 */
function skipAfterBuild(phase: CheckPhase, build: CheckRunState): CheckSkip {
  if (phase === 'base-checks') return build.skipReason === null ? { reason: 'build-failed', error: baseSkipReasons['build-failed'] } : { reason: build.skipReason, error: build.error ?? baseSkipReasons[build.skipReason] };
  return { reason: null, error: `build ${build.outcome === 'failed' ? 'failed' : build.outcome === 'timeout' ? 'timed out' : 'did not start'}` };
}

/**
 * The survey's own steps (R6, R9, R15, TD7 of the repository survey), or
 * null when the generic rules of a phase's units decide: launch the
 * surveyor, await it, retry it, degrade or block it.
 *
 * A read-only review's survey is done once its unit answered, it went on
 * without it, or an earlier attempt's answer stands. A fix run's is done
 * once its checks are planned, which happens without a worker when the
 * survey's last answer, from this attempt or an earlier one, and the
 * check settings settle every kind and leave none whose tool is
 * missing. An answer of this attempt that leaves a kind with a missing
 * tool blocks with `check-unavailable`; one of an earlier attempt that
 * does not settle every kind is surveyed again. Flags that settle all
 * four kinds let the run go on without a survey that never answered once
 * it failed twice in this attempt with no worker lost among the failures,
 * and once it blocked on its failures, not at a limit of the provider,
 * which it is surveyed afresh after (R14 of resumable runs), even when a drift or the budget
 * blocked a later attempt or a stopped engine left a failure in this one;
 * flags that leave a kind unsettled block the first and survey the second
 * afresh, and a lost worker blocks as for any unit. The failure and
 * the plan are one step, so they are recorded in one append and no run
 * is left without a survey and without checks.
 */
function surveyStep(review: ReviewState, live: Live, attempt: number): Step | null {
  const survey = review.survey;
  if (survey === null) throw new Error('The survey phase runs only on a run configured with the survey');
  const key = singleUnitKey('survey');
  const finish = (): Step => ({ kind: 'finish-phase', phase: 'survey', attempt, outcome: survey.failure === null ? 'completed' : 'degraded', blocker: null });
  const answer = lastSurvey(survey);
  const answered = isAnswered(review, 'survey', key);
  const fix = review.fix;
  if (fix === null) return answered || answer !== null || survey.failure !== null ? finish() : null;
  if (fix.checks.planned !== null) return finish();
  if (live.running.has(unitName('survey', key))) return null;
  if (answer !== null) {
    const resolved = resolveChecks(answer, live.checkSettings);
    if (answered && resolved.uncovered.length > 0) throw new Error(`The survey answered in this attempt leaves ${resolved.uncovered.join(', ')} unchosen, which its task asked for`);
    if (answered && resolved.unavailable.length > 0) return { kind: 'finish-phase', phase: 'survey', attempt, outcome: 'blocked', blocker: checkUnavailableBlocker(resolved.unavailable, review.continuedFrom !== null) };
    if (resolved.unavailable.length === 0 && resolved.uncovered.length === 0) return { kind: 'plan-checks', checks: resolved.checks, without: null };
    return null;
  }
  // A fix run goes on without its survey only with its plan, in the same append.
  if (survey.failure !== null) throw new Error('The fix run went on without its survey but planned no check, which the engine records together');
  // With no answer, only flags that settle every kind let a fix run go on: the run then runs no check they did not name.
  if (unsettledKinds(live.checkSettings).length > 0) return null;
  const unit: Unit = { phase: 'survey', key, role: 'surveyor' };
  const state = review.units.survey[key];
  // The survey blocked on its failures and never answered, whatever blocked the phase since or failed in this attempt: that block's action, in any wording an engine recorded it in, promised these flags would let the run go on. A block for the provider's limit promised no such thing, so the survey runs afresh after it (R14 of resumable runs).
  // Or it failed twice in this attempt, no worker lost among the failures: blocking would only ask for check settings the run already has.
  const failed = survey.lastBlock?.code === 'worker-failed' && surveyWorkerFailedActions.includes(survey.lastBlock.action)
    ? `the survey blocked, ${survey.lastBlock.detail}`
    : exhausted(review, unit, state) && !interrupted(state) ? workerFailedBlocker(review, unit, state).detail : null;
  if (failed === null) return null;
  // The flag layer is this invocation's flags or an earlier one's the run recorded, so the text names the flags without saying whose.
  const settledBy = settledByFlagsOnly(live.checkSettings) ? 'the --check and --no-check flags settle' : 'the check settings settle';
  const without = truncated(`${failed}; ${settledBy} every check, so the run goes on without it`, maxRecordedTextLength);
  return { kind: 'plan-checks', checks: resolveChecks(null, live.checkSettings).checks, without };
}

/**
 * Prepare one context repository at a time, then run the namer (the section "The phase and
 * the role" of the design of a review that reads related repositories):
 * complete once the commits are recorded, also when entries got a cause,
 * which the gaps of the report carry; degraded once the namer failed 2
 * times; with an answer on the record that has an entry that waits, the
 * step that asks GitHub about the readers of the review (R9 of the related
 * repositories of a listed owner); and with last states and no commits, the
 * step that finds and gets them. Null while the namer has neither answered nor
 * failed, so its unit is planned as each other.
 */
function relatedStep(review: ReviewState, attempt: number): Step | null {
  const related = review.related;
  if (related === null) throw new Error('The phase related runs only in a run whose permitted list or whose owner list is not empty');
  const repository = related.requested[related.context.length];
  if (repository !== undefined) return { kind: 'prepare-context', repository, position: related.context.length + 1 };
  if (related.resolved !== null) return { kind: 'finish-phase', phase: 'related', attempt, outcome: 'completed', blocker: null };
  if (related.failure !== null) return { kind: 'finish-phase', phase: 'related', attempt, outcome: 'degraded', blocker: null };
  if (related.named === null) return null;
  // The record of the readers gives each waiting entry its last state, so a later invocation asks GitHub nothing again (R9 of the related repositories of a listed owner).
  return { kind: waitsForReaders(related) ? 'check-readers' : 'resolve-related' };
}

/**
 * The documentation step before its plan (R1, TD12 of the documentation
 * step): the phase finishes `degraded` with no unit while the run budget
 * leaves a unit of the fixes not attempted, since a reopened fix pass
 * launches that unit first and the step plans after it, as the second
 * round does; else the step is planned when the fixes revised the tree,
 * and the phase finishes `completed` with no unit when they revised
 * nothing, since nothing of the run can have made a document stale.
 */
function documentationStep(fix: FixState, attempt: number): Step {
  switch (documentationReadiness(fix).kind) {
    case 'budget':
      return { kind: 'finish-phase', phase: 'documentation', attempt, outcome: 'degraded', blocker: null };
    case 'no-fixes-revision':
      return { kind: 'finish-phase', phase: 'documentation', attempt, outcome: 'completed', blocker: null };
    case 'ready':
      return { kind: 'plan-documentation' };
  }
}

/**
 * The next step, in order of precedence: a blocked run returns its blocker;
 * a written report is complete; a phase that is not running starts; a
 * running phase is checked against the worktree once per attempt, and an
 * attempt with a drifted check (at its start, before an answer, or at its
 * end) blocks once no worker is in flight, unless a check a kill cut short
 * in an earlier attempt explains a drift at the start of a checks phase,
 * which is written back instead (R7 of resumable runs); then a
 * verification phase, the fixes or the documentation step are planned,
 * the report is written, a checks phase runs its checks one at a time,
 * and units are degraded, blocked, launched or awaited; an editing phase
 * whose units have all settled is checked once more, and the phase
 * finishes when nothing is left.
 */
export function nextStep(review: ReviewState, live: Live): Step {
  if (review.blocker !== null) return { kind: 'blocked', blocker: review.blocker };
  if (review.report !== null) return { kind: 'complete' };
  const phase = currentPhase(review);
  if (phase === null) {
    const pending = nextPendingPhase(review);
    if (pending === null) throw new Error('Every phase has finished but no report was written');
    return { kind: 'start-phase', phase: pending, attempt: review.phases[pending].attempt + 1 };
  }
  const attempt = review.phases[phase].attempt;
  const ofAttempt = review.checks.map((check, index) => ({ check, index })).filter(({ check }) => check.phase === phase && check.attempt === attempt);
  if (ofAttempt.length === 0) return { kind: 'check-worktree', phase, attempt, moment: 'start' };
  // A write back resolves the drift the checks before it found (R7 of resumable runs), so the drift rule reads only the checks after the attempt's last one; the tree is checked again after it.
  const restoredAt = lastRestorationAt(review.fix, phase, attempt);
  const checks = ofAttempt.filter(({ index }) => index >= restoredAt).map(({ check }) => check);
  if (checks.length === 0) return { kind: 'check-worktree', phase, attempt, moment: 'restored' };
  // A drift found at the attempt's start, before an answer was recorded, or at its end, blocks the attempt once every worker in flight has settled; nothing more is launched.
  const drift = checks.find((check) => check.drifted);
  if (drift !== undefined) {
    if (live.running.size > 0) return { kind: 'await' };
    const restore = isCheckPhase(phase) && restoredAt === -1 ? restoreStep(review, phase, attempt, drift) : null;
    return restore ?? { kind: 'finish-phase', phase, attempt, outcome: 'blocked', blocker: driftBlocker(drift, live.evidencePath) };
  }
  // A claims directory removed while the fixes phase edits stops it the same way: the units in flight are recorded as failed attempts as they end, and the phase blocks with the action that seeds the directory again (R12 of commit series integrity).
  if (phase === 'fixes' && live.claimsLost !== null) return live.running.size > 0 ? { kind: 'await' } : { kind: 'finish-phase', phase, attempt, outcome: 'blocked', blocker: claimsLostBlocker(live.claimsLost) };
  if ((phase === 'verification' || phase === 'sweep-verification') && review.plans[phase] === null) return { kind: 'plan-verification', phase, groups: groupsOf(review, phase) };
  if (phase === 'fixes' && review.fix !== null && review.fix.plan === null) return { kind: 'plan-fixes', plan: fixPlanOf(review) };
  // Before the decider, and also when the run has no ranked finding, so a resumed run and each attempt of the decider read the same entries (R22 of what a review asks).
  if (phase === 'decision' && review.carried === null && carriesJudgments(review.configuration)) return { kind: 'carry-judgments' };
  if (phase === 'documentation' && review.fix !== null && review.fix.documentation === null) return documentationStep(review.fix, attempt);
  if (phase === 'report') return { kind: 'write-report' };
  if (phase === 'survey') {
    const step = surveyStep(review, live, attempt);
    if (step !== null) return step;
  }
  let preparation: Step | null = null;
  if (phase === 'related') {
    const step = relatedStep(review, attempt);
    if (step?.kind === 'prepare-context') preparation = step;
    else if (step !== null) return step;
  }
  if (isCheckPhase(phase)) {
    const due = dueCheck(review, phase);
    return due === null ? { kind: 'finish-phase', phase, attempt, outcome: 'completed', blocker: null } : { kind: 'run-check', phase, attempt, check: due };
  }

  const units = unitsOf(review, phase);
  const states = review.units[phase];
  const running = units.filter((unit) => live.running.has(unitName(phase, unit.key)));
  // The units out of attempts whose outcome is not yet on the ledger: a degrading role's are degraded, unless interrupted; the rest block the phase.
  // A unit its own failures exhausted degrades even while another is stopped at a limit of the provider: degrading launches nothing, and the fresh attempts after the limit's block would only pay for two more of its workers (R14 of resumable runs).
  const spent = units.filter((unit) => exhausted(review, unit, states[unit.key]) && !degraded(review, unit));
  const targets = spent.flatMap((unit) => {
    const target = exhaustedOutcome(review, unit, states[unit.key]);
    return target === null ? [] : [{ ...target, reason: failureReason(states[unit.key]) }];
  });
  if (targets.length > 0) return { kind: 'degrade', phase, degradations: targets };
  // A unit a limit of the provider stopped, which never degrades since the limit is an interruption, blocks the phase once the workers in flight end, before any other unit out of attempts blocks it or another launches: a retry before the reset cannot pass, and the run resumes after it with fresh attempts (R14 of resumable runs).
  const limited = units.find((unit) => !settled(review, unit) && stoppedAtLimit(states[unit.key]));
  if (limited !== undefined) return running.length > 0 ? { kind: 'await' } : { kind: 'finish-phase', phase, attempt, outcome: 'blocked', blocker: workerFailedBlocker(review, limited, states[limited.key]) };
  const blocking = spent.find((unit) => exhaustedOutcome(review, unit, states[unit.key]) === null);
  if (blocking !== undefined) return running.length > 0 ? { kind: 'await' } : { kind: 'finish-phase', phase, attempt, outcome: 'blocked', blocker: workerFailedBlocker(review, blocking, states[blocking.key]) };
  const launchable = units.filter((unit) => launchableUnit(review, unit, states[unit.key]) && !live.running.has(unitName(phase, unit.key)));
  if (launchable.length > 0) {
    const { concurrency, runBudgetUsd } = review.limits;
    const countedUsd = live.spend.usd;
    if (runBudgetUsd !== null && countedUsd !== null && countedUsd >= runBudgetUsd) {
      const spend = { ...live.spend, usd: countedUsd };
      // The fixes, the documentation step and the repair stop launching instead and go on to the report, so their edits are never left unreported (R19, PD16 of the fix pass); the answer pass blocks instead, as a reading phase does (TD8 of answers), and a block on its retry leaves the edits its failed attempt recorded unreported until the run is resumed with --budget-usd, or abandoned.
      // The explanation goes on to the report too, with each part that no answer of its writer passed dropped (R18 of the review on the pull request), and with no facts of a valuer that did not answer (R9 of the review value of a finding).
      if (isBudgetDegradingPhase(phase)) return { kind: 'degrade', phase, degradations: budgetDegradations(review, units, live, budgetBlocker(spend, runBudgetUsd).detail) };
      return running.length > 0 ? { kind: 'await' } : { kind: 'finish-phase', phase, attempt, outcome: 'blocked', blocker: budgetBlocker(spend, runBudgetUsd) };
    }
    // Context is input for a new namer attempt: prepare it only once the
    // attempt and budget rules let that worker proceed, retaining prior results.
    if (preparation !== null) return preparation;
    const capacity = concurrency - live.running.size;
    return capacity > 0 ? { kind: 'launch', units: launchable.slice(0, capacity) } : { kind: 'await' };
  }
  if (running.length > 0) return { kind: 'await' };
  // Once the first round of the fixes has settled, the findings blocked only on other clusters' files get their second round (R21 of the fix pass); not while the run budget left a first-round batch, which a reopened fix pass launches first (PD13 of resumable runs).
  if (phase === 'fixes' && review.fix !== null && review.fix.plan !== null && review.fix.secondRound === null && secondRoundPlannable(review.fix)) return { kind: 'plan-second-round', plan: secondRoundOf(review) };
  // An editing phase's tree is checked whole once its last unit settled, so a change no answer accounted for blocks it (TD2 of the fix pass).
  if (isEditingPhase(phase) && units.length > 0 && !checks.some((check) => check.moment === 'end')) return { kind: 'check-worktree', phase, attempt, moment: 'end' };
  const outcome = units.some((unit) => degraded(review, unit)) ? 'degraded' : 'completed';
  return { kind: 'finish-phase', phase, attempt, outcome, blocker: null };
}
