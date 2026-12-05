/**
 * The approval decision (R3 to R8, R12, R14, TD2, TD4 of the review that
 * approves): whether the review that `publish` posts on a pull request is
 * an approval or a comment, with each condition it evaluated and the
 * reason of each that is not true. Pure: the one call to GitHub, which
 * reads the posting account, is a function the caller gives.
 *
 * The seven conditions that use the ledger are `ledgerConditions`, which
 * the script of the acceptance runs calls too, on the inputs
 * `ledgerInputsOf` builds with the policy and the grades of its flags, and
 * names their reasons with `reasonsOf`. The reducer of `publish.prepared@2` checks the
 * minimum conditions of an approval again with code of its own (TD3), so
 * this module shares no code with it.
 */
import { standingAnswer } from '../checkpoint/answer-state.ts';
import type { ApprovalDecisionRecord, RankedFinding, RecordedDecision, ScopeState } from '../checkpoint/events.ts';
import type { RunState } from '../checkpoint/fold.ts';
import type { Publication } from '../checkpoint/publish-fold.ts';
import type { ReviewState } from '../checkpoint/review-fold.ts';
import { riskGrades, type ApprovingPolicy, type GradeSource, type ReviewEvent, type RiskGrade, type Severity } from './vocabulary.ts';

/**
 * Each approving policy: the severities of a ranked finding that can
 * prevent its approval, and the limit of the grade and of the worst case
 * (the first table of "The approval decision" in the design).
 */
export const approvingPolicies: Readonly<Record<ApprovingPolicy, { readonly severities: readonly Severity[]; readonly limit: RiskGrade }>> = {
  clean: { severities: ['critical', 'major', 'minor'], limit: 'low' },
  'minor-ok': { severities: ['critical', 'major'], limit: 'medium' },
};

/** The repository's file of settings, whose edit no policy approves (R5, PD22 of the requirements). */
const policyFile = '.deep-review/config.toml';

/**
 * The grade and the worst case the conditions use, with whose they are; for
 * a person's grade, which is both, also the assessor's grade and worst case,
 * or null when the run has no recorded assessment.
 */
export interface UsedGrades {
  readonly source: GradeSource;
  readonly grade: RiskGrade;
  readonly worstCase: RiskGrade;
  readonly assessor: { readonly grade: RiskGrade; readonly worstCase: RiskGrade } | null;
}

/** The grades of `review` the conditions use: a person's grade, the last one recorded, over the recorded assessment; null when it has neither (R6, PD16 of the requirements). */
export function usedGradesOf(review: Pick<ReviewState, 'assessment' | 'personGrade'>): UsedGrades | null {
  const assessed = review.assessment?.kind === 'recorded' ? { grade: review.assessment.assessment.grade, worstCase: review.assessment.assessment.worstCase } : null;
  if (review.personGrade !== null) return { source: 'person', grade: review.personGrade.grade, worstCase: review.personGrade.grade, assessor: assessed };
  return assessed === null ? null : { source: 'assessor', ...assessed, assessor: null };
}

/** What the seven conditions that use the ledger read. */
export interface LedgerInputs {
  readonly policy: ApprovingPolicy;
  /** The ranked findings with their severities, none for a run that ranked none. */
  readonly ranking: readonly RankedFinding[];
  /** The decider's decisions, null for a run that has none. */
  readonly decisions: readonly RecordedDecision[] | null;
  /** The answers of a person, of which the last for each finding stands. */
  readonly answers: Pick<ReviewState, 'answers'>;
  readonly grades: UsedGrades | null;
  readonly scope: Pick<ScopeState, 'files' | 'excluded'>;
  /** The publications of the full run. */
  readonly publications: readonly Publication[];
  /** Whether the engine continued the run into its fix pass. */
  readonly continued: boolean;
}

type Conditions = ApprovalDecisionRecord['conditions'];

/** The seven conditions that use the ledger, each evaluated as the second table of "The approval decision" says; `grade` and `worst-case` are null when the run has no grade. */
export type LedgerConditions = Pick<Conditions, 'findings' | 'graded' | 'grade' | 'worst-case' | 'policy-file' | 'continuation' | 'refusal'>;

/**
 * The condition `findings`: each ranked finding of a severity the policy
 * names prevents the approval when it is to be fixed, asked with no answer
 * or with an answer whose option edits the code, left as superseded, or
 * not decided; one asked with an answer whose option keeps the code, and
 * one left for any other reason, does not (R4, R6, PD15 of the
 * requirements). It records the answers it used.
 */
function findingsCondition(inputs: LedgerInputs): NonNullable<Conditions['findings']> {
  const severities = new Set(approvingPolicies[inputs.policy].severities);
  const decided = new Map((inputs.decisions ?? []).map((decision) => [decision.id, decision]));
  const preventing: string[] = [];
  const answers: { finding: string; option: number; edits: boolean }[] = [];
  for (const finding of inputs.ranking) {
    if (!severities.has(finding.severity)) continue;
    const decision = decided.get(finding.id);
    if (decision === undefined || decision.decision === 'fix') {
      preventing.push(finding.id);
      continue;
    }
    if (decision.decision === 'leave') {
      if (decision.leave.reason === 'superseded') preventing.push(finding.id);
      continue;
    }
    const standing = standingAnswer(inputs.answers, finding.id);
    if (standing === null || standing.answer.kind !== 'option') {
      preventing.push(finding.id);
      continue;
    }
    const edits = decision.ask.options[standing.answer.option]?.edits ?? true;
    answers.push({ finding: finding.id, option: standing.answer.option, edits });
    if (edits) preventing.push(finding.id);
  }
  return { holds: preventing.length === 0, findings: preventing, answers };
}

/** Whether a change of `scope` leaves the repository's file alone, among its files and the paths it excluded, which it must name every one of (the condition `policy-file`, PD22 of the requirements). */
function leavesPolicyFile(scope: LedgerInputs['scope']): boolean {
  if (scope.excluded.paths.length !== scope.excluded.count) return false;
  return scope.files.every((file) => file.path !== policyFile) && scope.excluded.paths.every((path) => path !== policyFile);
}

/** Whether a publication asked for an approval. */
const approving = (publication: Publication): boolean => 'event' in publication.prepared && publication.prepared.event === 'APPROVE';

/** Whether a publication was refused with the status 422. */
const refused422 = (publication: Publication | undefined): boolean => publication?.status === 'dropped' && publication.dropped.reason === 'refused' && publication.dropped.status === 422;

/**
 * The condition `refusal` (TD4): no publication that asked for an
 * approval was refused with 422, except one whose next publication, the
 * comment prepared directly after it, was refused with 422 too, which says
 * that GitHub refused for another cause than the approval.
 */
function noRefusedApproval(publications: readonly Publication[]): boolean {
  return !publications.some((publication, index) => approving(publication) && refused422(publication) && !refused422(publications[index + 1]));
}

/** Whether `grade` is not higher than `limit`. */
const within = (grade: RiskGrade, limit: RiskGrade): boolean => riskGrades.indexOf(grade) <= riskGrades.indexOf(limit);

/** The seven conditions that use the ledger, for `inputs`. */
export function ledgerConditions(inputs: LedgerInputs): LedgerConditions {
  const { limit } = approvingPolicies[inputs.policy];
  const grades = inputs.grades;
  const assessor = (part: 'grade' | 'worstCase') => (grades?.source === 'person' ? { assessor: grades.assessor?.[part] ?? null } : {});
  return {
    findings: findingsCondition(inputs),
    graded: { holds: grades !== null, source: grades?.source ?? null },
    grade: grades === null ? null : { holds: within(grades.grade, limit) && grades.grade !== 'high', grade: grades.grade, limit, ...assessor('grade') },
    'worst-case': grades === null ? null : { holds: within(grades.worstCase, limit), worstCase: grades.worstCase, limit, ...assessor('worstCase') },
    'policy-file': { holds: leavesPolicyFile(inputs.scope) },
    continuation: { holds: !inputs.continued },
    refusal: { holds: noRefusedApproval(inputs.publications) },
  };
}

/** The reason of each condition that is not true, in the order of the conditions. */
const reasonOf = { findings: 'findings', graded: 'not-graded', grade: 'grade', 'worst-case': 'worst-case', 'policy-file': 'policy-file', continuation: 'continued', refusal: 'github-refused', account: 'account-unknown', author: 'own-pull-request' } as const satisfies Record<keyof Conditions, ApprovalDecisionRecord['reasons'][number]>;

/** The reasons of the conditions evaluated and not true, in their order: of all nine, or of the seven that use the ledger, the others being absent. */
export function reasonsOf(conditions: Partial<Conditions>): ApprovalDecisionRecord['reasons'] {
  return (Object.keys(reasonOf) as (keyof Conditions)[]).flatMap((name) => (conditions[name]?.holds === false ? [reasonOf[name]] : []));
}

/** The approval decision with the event of the review it gives. */
export interface ApprovalOutcome {
  readonly event: ReviewEvent;
  readonly approval: ApprovalDecisionRecord;
}

/**
 * What the seven conditions read of a run, `reviewed` as its review stands
 * and `run` the full run, whose publications and continuation they read,
 * for `policy` and `grades`; `approvalOf` and the script of the acceptance
 * runs both build them here, so the script measures what publish decides on.
 */
export function ledgerInputsOf(reviewed: { readonly review: ReviewState; readonly scope: ScopeState }, run: Pick<RunState, 'review' | 'publications'>, policy: ApprovingPolicy, grades: UsedGrades | null): LedgerInputs {
  return {
    policy,
    ranking: reviewed.review.ranking ?? [],
    decisions: reviewed.review.decisions,
    answers: reviewed.review,
    grades,
    scope: reviewed.scope,
    publications: run.publications,
    continued: run.review?.continuedFrom != null,
  };
}

/** What `approvalOf` reads. */
export interface ApprovalInputs {
  /** The run as its review stands: `reviewedOf` of it, which for a continued run is the run before its continuation. */
  readonly reviewed: Pick<RunState, 'review' | 'scope'>;
  /** The full run, whose publications and continuation the conditions read. */
  readonly run: Pick<RunState, 'review' | 'publications'>;
  /** The policy and its layer, from the record of the run. */
  readonly policy: Pick<ApprovalDecisionRecord, 'policy' | 'layer'>;
  /** The login of the account that opened the pull request, null when GitHub gives none. */
  readonly author: string | null;
  /** Reads the posting account, its login or null when the engine cannot name it; called once at most, and only when each condition before it is true. */
  readonly readAccount: () => string | null;
}

/** The decision of `never`, which evaluates no condition. */
const neverDecision = (layer: ApprovalDecisionRecord['layer']): ApprovalOutcome => ({
  event: 'COMMENT',
  approval: { policy: 'never', layer, author: null, conditions: { findings: null, graded: null, grade: null, 'worst-case': null, 'policy-file': null, continuation: null, refusal: null, account: null, author: null }, reasons: ['policy-never'] },
});

/**
 * The approval decision of a run that records a policy: for `never`, a
 * comment for the reason `policy-never`; else each condition in its order,
 * the posting account read only when each before it is true and the author
 * compared only when the account is named, ignoring the case of the
 * letters. The review approves exactly when each condition is evaluated
 * and true.
 */
export function approvalOf(inputs: ApprovalInputs): ApprovalOutcome {
  const { policy, layer } = inputs.policy;
  if (policy === 'never') return neverDecision(layer);
  const review = inputs.reviewed.review;
  const scope = inputs.reviewed.scope;
  if (review === null || scope === null) throw new Error('the approval decision needs a reviewed run with its scope');
  const ledger = ledgerConditions(ledgerInputsOf({ review, scope }, inputs.run, policy, usedGradesOf(review)));
  const before = Object.values(ledger).every((entry) => entry === null || entry.holds);
  const login = before ? inputs.readAccount() : undefined;
  const account = login === undefined ? null : { holds: login !== null, login };
  const author = login === undefined || login === null ? null : { holds: inputs.author === null || inputs.author.toLowerCase() !== login.toLowerCase() };
  const conditions: Conditions = { ...ledger, account, author };
  const approves = (Object.values(conditions) as (Conditions[keyof Conditions])[]).every((entry) => entry !== null && entry.holds);
  return { event: approves ? 'APPROVE' : 'COMMENT', approval: { policy, layer, author: inputs.author, conditions, reasons: reasonsOf(conditions) } };
}
