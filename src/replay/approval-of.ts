/**
 * The seven conditions of the approval decision that use the ledger, for
 * a recorded run and a policy, as the script of the acceptance runs prints
 * them (the script of the acceptance runs, M2 and M5 of the review that
 * approves). It reads a copy of the ledger, appends nothing and calls no
 * GitHub, so it works for a run that records no policy too. The policy is
 * the one given, not the record's. The grades are the assessor's, as M2
 * and M5 measure the approval decision on the assessor's grades: those
 * the ledger holds, or given grades, from a replay of the assessor; a
 * person's grade only when asked for, as `publish` would use it. Given
 * responses replace the 3 the run recorded (part 3 of the acceptance runs
 * of what a review asks). Given the output directory of a replay of the
 * decider, the decisions of that replay replace the recorded ones, on the
 * run as it stood at its decisions (`replayedRun`): what the run recorded
 * after them, a person's grade, the continuation into the fix pass or a
 * publication, does not apply to them.
 */
import { resolve } from 'node:path';
import { foldRun, type RunState } from '../checkpoint/fold.ts';
import type { ApprovalDecisionRecord, ScopeState } from '../checkpoint/events.ts';
import type { ReviewState } from '../checkpoint/review-fold.ts';
import { ledgerConditions, ledgerInputsOf, reasonsOf, usedGradesOf, type LedgerConditions, type UsedGrades } from '../review/approval.ts';
import { listed } from '../review/markdown.ts';
import { approvalPolicies, riskGrades, type ApprovingPolicy, type RiskGrade } from '../review/vocabulary.ts';
import { readRecordedRun, type RecordedRun } from './decider.ts';
import { decidedRun, responsesOf, withResponses } from './demand-of.ts';
import { ReplayRefusedError } from './errors.ts';

/** What the script reads: the checkpoint, the run, the policy, and the grade and the worst case to use, or null for the ledger's; and whether to use a person's grade over the assessor's, as `publish` does. */
export interface ApprovalOfOptions {
  readonly checkpoint: string;
  readonly run: string;
  readonly policy: string;
  readonly grades: string | null;
  readonly personGrade?: boolean;
  /** The 3 responses to use in place of the recorded ones, as `--responses` gives them, or null for the recorded ones. */
  readonly responses?: string | null;
  /** The output directory of a replay of the decider whose decisions to use, as `--decisions` gives it, or null for the recorded ones. */
  readonly decisions?: string | null;
}

/** What the script prints: the run, where its decisions come from, the policy, the grades it used and the seven conditions, with the reason of each that is not true, in their order. */
export interface ApprovalOfResult {
  readonly runId: string;
  /** `run` for the decisions the run recorded, `replay` for those of the replay `--decisions` names. */
  readonly decisions: 'run' | 'replay';
  readonly policy: ApprovingPolicy;
  readonly grades: UsedGrades | null;
  readonly conditions: LedgerConditions;
  readonly reasons: ApprovalDecisionRecord['reasons'];
}

/** `--policy` as an approving policy: `never` evaluates no condition, so the script refuses it. */
function policyOf(value: string): ApprovingPolicy {
  const approving = approvalPolicies.filter((policy) => policy !== 'never');
  if (value === 'never' || !(approvalPolicies as readonly string[]).includes(value)) throw new ReplayRefusedError(`--policy takes ${listed(approving, 'or')}, since never evaluates no condition; not ${JSON.stringify(value)}`);
  return value as ApprovingPolicy;
}

/** `--grades <grade>,<worst case>` as the grades of a replay of the assessor. */
function gradesOf(value: string): UsedGrades {
  const parts = value.split(',');
  const isGrade = (part: string | undefined): part is RiskGrade => (riskGrades as readonly (string | undefined)[]).includes(part);
  const [grade, worstCase] = parts;
  if (parts.length !== 2 || !isGrade(grade) || !isGrade(worstCase)) throw new ReplayRefusedError(`--grades takes <grade>,<worst case>, each one of ${riskGrades.join(', ')}; not ${JSON.stringify(value)}`);
  return { source: 'assessor', grade, worstCase, assessor: null };
}

/** The seven conditions of one review under one policy, with the reason of each that is not true, in their order. */
export type ApprovalConditions = Pick<ApprovalOfResult, 'conditions' | 'reasons'>;

/**
 * The seven conditions of `reviewed`, the review as `publish` reads it,
 * under `policy` with `grades`; `run` is the full run, whose publications
 * and continuation they read. The script evaluates a recorded run with it,
 * and `value-of` also a copy of the state in which some findings have
 * another severity (TD11 of the review value of a finding).
 */
export function approvalConditions(reviewed: { readonly review: ReviewState; readonly scope: ScopeState }, run: Pick<RunState, 'review' | 'publications'>, policy: ApprovingPolicy, grades: UsedGrades | null): ApprovalConditions {
  const conditions = ledgerConditions(ledgerInputsOf(reviewed, run, policy, grades));
  return { conditions, reasons: reasonsOf(conditions) };
}

/** The run whose review `publish` reads for `run`, the whole of `recorded`: `run` itself, or, when the engine continued it, the run before its continuation. */
export function beforeContinuation(recorded: RecordedRun, run: RunState): RunState {
  const continuedFrom = run.review?.continuedFrom ?? null;
  return continuedFrom === null ? run : foldRun(recorded.events.filter((event) => event.sequence < continuedFrom.sequence));
}

/** The seven conditions of the run `options.run` of `options.checkpoint` under `options.policy`. */
export function approvalOfRecorded(options: ApprovalOfOptions): ApprovalOfResult {
  const policy = policyOf(options.policy);
  const responses = options.responses == null ? null : responsesOf(options.responses);
  const given = options.grades === null ? null : gradesOf(options.grades);
  if (given !== null && options.personGrade === true) throw new ReplayRefusedError('--grades gives the grades of a replay of the assessor, so it takes no --person-grade');
  const decisions = options.decisions ?? null;
  // A person grades the risk only once the report is written, so the run as it stood at its decisions holds no person's grade.
  if (decisions !== null && options.personGrade === true) throw new ReplayRefusedError('--decisions reads the run as it stood at its decisions, before a person can grade its risk, so it takes no --person-grade');
  const recorded = readRecordedRun(resolve(options.checkpoint), options.run);
  const run = withResponses(decidedRun(recorded, decisions), responses);
  // A continued run is read as it stood before its continuation, as publish reads it, with the given responses too. The run at the decisions of a replay is never continued.
  const reviewed = withResponses(beforeContinuation(recorded, run), responses);
  if (reviewed.review === null || reviewed.scope === null) throw new ReplayRefusedError(`Run ${recorded.runId} has no review, so no condition applies to it`);
  // The assessor's grades by default, which M2 and M5 measure; a person's grade, the one publish uses, only with --person-grade.
  const grades = given ?? usedGradesOf({ assessment: reviewed.review.assessment, personGrade: options.personGrade === true ? reviewed.review.personGrade : null });
  return { runId: recorded.runId, decisions: decisions === null ? 'run' : 'replay', policy, grades, ...approvalConditions({ review: reviewed.review, scope: reviewed.scope }, run, policy, grades) };
}
