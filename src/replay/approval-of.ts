/**
 * The seven conditions of the approval decision that use the ledger, for
 * a recorded run and a policy, as the script of the acceptance runs prints
 * them (the script of the acceptance runs, M2 and M5 of the review that
 * approves). It reads a copy of the ledger, appends nothing and calls no
 * GitHub, so it works for a run that records no policy too. The policy is
 * the one given, not the record's. The grades are the assessor's, as M2
 * and M5 measure the approval decision on the assessor's grades: those
 * the ledger holds, or given grades, from a replay of the assessor; a
 * person's grade only when asked for, as `publish` would use it.
 */
import { resolve } from 'node:path';
import { firstUnknownEvent, foldRun } from '../checkpoint/fold.ts';
import { ledgerConditions, usedGradesOf, type LedgerConditions, type UsedGrades } from '../review/approval.ts';
import { approvalPolicies, riskGrades, type ApprovingPolicy, type RiskGrade } from '../review/vocabulary.ts';
import { readRecordedRun } from './decider.ts';
import { ReplayRefusedError } from './errors.ts';

/** What the script reads: the checkpoint, the run, the policy, and the grade and the worst case to use, or null for the ledger's; and whether to use a person's grade over the assessor's, as `publish` does. */
export interface ApprovalOfOptions {
  readonly checkpoint: string;
  readonly run: string;
  readonly policy: string;
  readonly grades: string | null;
  readonly personGrade?: boolean;
}

/** What the script prints: the run, the policy, the grades it used and the seven conditions, with the reason of each that is not true, in their order. */
export interface ApprovalOfResult {
  readonly runId: string;
  readonly policy: ApprovingPolicy;
  readonly grades: UsedGrades | null;
  readonly conditions: LedgerConditions;
  readonly reasons: readonly string[];
}

const reasonOf: Readonly<Record<keyof LedgerConditions, string>> = { findings: 'findings', graded: 'not-graded', grade: 'grade', 'worst-case': 'worst-case', 'policy-file': 'policy-file', continuation: 'continued', refusal: 'github-refused' };

/** `--policy` as an approving policy: `never` evaluates no condition, so the script refuses it. */
function policyOf(value: string): ApprovingPolicy {
  if (value === 'never' || !(approvalPolicies as readonly string[]).includes(value)) throw new ReplayRefusedError(`--policy takes ${approvalPolicies.filter((policy) => policy !== 'never').join(' or ')}, since never evaluates no condition; not ${JSON.stringify(value)}`);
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

/** The seven conditions of the run `options.run` of `options.checkpoint` under `options.policy`. */
export function approvalOfRecorded(options: ApprovalOfOptions): ApprovalOfResult {
  const policy = policyOf(options.policy);
  const given = options.grades === null ? null : gradesOf(options.grades);
  if (given !== null && options.personGrade === true) throw new ReplayRefusedError('--grades gives the grades of a replay of the assessor, so it takes no --person-grade');
  const recorded = readRecordedRun(resolve(options.checkpoint), options.run);
  const unknown = firstUnknownEvent(recorded.events);
  if (unknown !== null) throw new ReplayRefusedError(`Run ${recorded.runId} holds ${unknown.kind}@${String(unknown.version)} at sequence ${String(unknown.sequence)}, written by engine ${unknown.engine}, which this engine cannot read`);
  const run = foldRun(recorded.events);
  const continuedFrom = run.review?.continuedFrom ?? null;
  // A continued run is read as it stood before its continuation, as publish reads it.
  const reviewed = continuedFrom === null ? run : foldRun(recorded.events.filter((event) => event.sequence < continuedFrom.sequence));
  if (reviewed.review === null || reviewed.scope === null) throw new ReplayRefusedError(`Run ${recorded.runId} has no review, so no condition applies to it`);
  // The assessor's grades by default, which M2 and M5 measure; a person's grade, the one publish uses, only with --person-grade.
  const assessed = reviewed.review.assessment?.kind === 'recorded' ? reviewed.review.assessment.assessment : null;
  const grades = given ?? (options.personGrade === true ? usedGradesOf(reviewed.review) : assessed === null ? null : { source: 'assessor' as const, grade: assessed.grade, worstCase: assessed.worstCase, assessor: null });
  const conditions = ledgerConditions({
    policy,
    ranking: reviewed.review.ranking ?? [],
    decisions: reviewed.review.decisions,
    answers: reviewed.review,
    grades,
    scope: reviewed.scope,
    publications: run.publications,
    continued: continuedFrom !== null,
  });
  const reasons = (Object.keys(reasonOf) as (keyof LedgerConditions)[]).flatMap((name) => (conditions[name] !== null && conditions[name].holds === false ? [reasonOf[name]] : []));
  return { runId: recorded.runId, policy, grades, conditions, reasons };
}
