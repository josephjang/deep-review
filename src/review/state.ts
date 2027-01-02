/**
 * Questions the planner, the phases and the report ask of a folded run, each
 * answered from the state alone (R10 of the read-only review, TD1): which
 * candidates are on a working list, what verdict each carries, what the
 * merge and rank pass works on, and in what order the report lists the
 * findings.
 */
import { decisionOf } from '../checkpoint/answer-state.ts';
import type { CandidateChoice, RankedFinding, ReportWritten, SettledChoice, Unconfirmed, VerdictRun } from '../checkpoint/events.ts';
import { budgetStoppedUnits } from '../checkpoint/fix-state.ts';
import type { RunState } from '../checkpoint/fold.ts';
import { candidateChoices, poolCandidates, type CandidateState, type ReviewState } from '../checkpoint/review-fold.ts';
import { angleClasses, phases, settledChoiceWords, severities, type DeduplicationPhase, type Phase, type Verdict, type VerdictBasis, type VerificationPhase } from './vocabulary.ts';

/** What a run is doing, as `status` prints it: the ledger's own status, refined by the review's blocker and report. */
export type ReviewStatus = 'active' | 'blocked' | 'complete' | 'abandoned';

/** Whether a run has a current report: one its review wrote and that no answer pass, continuation or reopening has set aside since. */
export function hasCurrentReport(state: RunState): boolean {
  return state.review?.report !== null && state.review?.report !== undefined;
}

/** The report that an answer pass, the continuation or a reopened fix pass set aside last, which the fold keeps beside that step; null while the report is current, and for a run that has written none. */
export function reportSetAside(review: ReviewState): ReportWritten | null {
  switch (review.reportSetAsideBy) {
    case 'answer-pass':
      return review.answerPasses.at(-1)!.reportBefore;
    case 'continuation':
      return review.continuedFrom!.report;
    case 'reopened-fix-pass':
      return review.fix!.reopenings.at(-1)!.reportBefore;
    case null:
      return null;
  }
}

export function reviewStatus(state: RunState): ReviewStatus {
  if (state.status === 'abandoned') return 'abandoned';
  if (hasCurrentReport(state)) return 'complete';
  if (state.review?.blocker !== null && state.review?.blocker !== undefined) return 'blocked';
  return 'active';
}

/** Whether a run is a fix pass the run budget stopped: complete, fixing, with a unit the budget left not attempted; what a reopen and the `status` continue line both offer to continue (R11, R15 of resumable runs). */
export function budgetStoppedRun(state: RunState): boolean {
  const fix = state.review?.fix ?? null;
  return reviewStatus(state) === 'complete' && fix !== null && budgetStoppedUnits(fix).length > 0;
}

/**
 * Whether a later worker of the same label, its unit's rerun, was launched
 * after `worker`; a worker with no label is matched by none. The one rule
 * of the brief's gap of a stop and the notes of the run it points to.
 */
export function ranAgain(all: readonly RunState['workers'][string][], worker: RunState['workers'][string]): boolean {
  const label = worker.launch.label;
  return label !== null && all.some((other) => other.launch.label === label && other.launchedAt > worker.launchedAt);
}

/** The phase that is running or blocked, or null when none is. */
export function currentPhase(review: ReviewState): Phase | null {
  return phases.find((phase) => review.phases[phase].status === 'running' || review.phases[phase].status === 'blocked') ?? null;
}

/** The first phase not yet started, or null when every phase has run. */
export function nextPendingPhase(review: ReviewState): Phase | null {
  return phases.find((phase) => review.phases[phase].status === 'pending') ?? null;
}

/** The candidates a deduplication or verification phase works on, less the duplicates deduplication removed: the working list of that pool. */
export function workingList(review: ReviewState, phase: DeduplicationPhase | VerificationPhase): CandidateState[] {
  return poolCandidates(review, phase).filter((candidate) => candidate.duplicateOf === null);
}

/** What verification decided about a candidate: its verdict, or PLAUSIBLE with the unverified mark, or null while neither is recorded. */
export interface Resolution {
  readonly verdict: Verdict;
  readonly unverified: boolean;
  readonly evidence: string | null;
  /** How the verifier established the verdict; null for an unverified candidate and for a verdict of a run configured before runs on the record (R2, R9 of runs on the record). */
  readonly basis: VerdictBasis | null;
  /** The runs the verdict cites, each found in its verifier's record; none for a verdict of another basis than `ran`. */
  readonly runs: readonly VerdictRun[];
  /** What keeps a PLAUSIBLE verdict from CONFIRMED, as its verifier named it; null for another verdict, an unverified candidate, and a verdict recorded before the review read as a report (R7 of the review that reads as a report). */
  readonly unconfirmed: Unconfirmed | null;
  /** The choice the verifier leaves to the author, or null when it names none, for an unverified candidate, and for a verdict recorded before the review read as a report (R9). */
  readonly authorChoice: string | null;
}

export function resolutionOf(candidate: CandidateState): Resolution | null {
  if (candidate.verdict !== null) {
    const { verdict, evidence, basis, runs, unconfirmed, authorChoice } = candidate.verdict;
    return { verdict, unverified: false, evidence, basis, runs, unconfirmed, authorChoice };
  }
  if (candidate.unverified) return { verdict: 'PLAUSIBLE', unverified: true, evidence: null, basis: null, runs: [], unconfirmed: null, authorChoice: null };
  return null;
}

/** A candidate with the resolution it carries. */
export interface Resolved {
  readonly candidate: CandidateState;
  readonly resolution: Resolution;
}

/** A candidate with its resolution, as a list of one, or none while verification decided nothing about it. */
function resolvedOf(candidate: CandidateState): Resolved[] {
  const resolution = resolutionOf(candidate);
  return resolution === null ? [] : [{ candidate, resolution }];
}

/** The candidates of a verification phase's working list that were verified and not refuted, in recorded order. */
export function survivors(review: ReviewState, phase: VerificationPhase): Resolved[] {
  return workingList(review, phase)
    .flatMap(resolvedOf)
    .filter(({ resolution }) => resolution.verdict !== 'REFUTED');
}

/** The candidates of a verification phase's working list a verifier refuted, with the evidence. */
export function refutedIn(review: ReviewState, phase: VerificationPhase): { candidate: CandidateState; evidence: string }[] {
  return workingList(review, phase)
    .filter((candidate) => candidate.verdict?.verdict === 'REFUTED')
    .map((candidate) => ({ candidate, evidence: candidate.verdict!.evidence }));
}

/** Every refuted candidate of the run, first pool then sweep. */
export function refuted(review: ReviewState): { candidate: CandidateState; evidence: string }[] {
  return [...refutedIn(review, 'verification'), ...refutedIn(review, 'sweep-verification')];
}

/** What merge and rank works on: the survivors of both verification phases, first pool then sweep, in recorded order. */
export function mergeRankInput(review: ReviewState): Resolved[] {
  return [...survivors(review, 'verification'), ...survivors(review, 'sweep-verification')];
}

/** A finding's resolution merged from its candidates': every part but the choice left to the author, which each candidate keeps as its own (PD9 of the settled choice). */
export type MergedResolution = Omit<Resolution, 'authorChoice'>;

/** A finding as the report prints it: the ranked finding, its primary candidate, its members, the merged resolution and the choice each candidate's verifier left to the author. */
export interface ReportFinding {
  readonly finding: RankedFinding;
  readonly primary: CandidateState;
  readonly members: readonly CandidateState[];
  /** CONFIRMED when any member is, else PLAUSIBLE; unverified when every member is. */
  readonly resolution: MergedResolution;
  /** Every candidate, primary first, with the choice its verifier left to the author or null, so no candidate's choice stands for another's (PD9 of the settled choice). */
  readonly choices: readonly CandidateChoice[];
  /** Every candidate, primary first, with the resolution of its own verdict, which the merged one does not give (PD1 of the unconfirmed part of a merged finding). */
  readonly candidates: readonly Resolved[];
}

/**
 * The candidates of a mixed finding, by what the verdict of each
 * establishes, each group in the order of the finding (the terms and PD1
 * of the unconfirmed part of a merged finding). `unconfirmed` holds those
 * that leave an unconfirmed fact, and `choices` those whose verifier
 * recorded that the problem is there and leaves a choice.
 * `choicesByAngle` holds those whose verdict records no kind and whose
 * angle alone says that a choice remains (PD13): they give no mark, and no
 * text may say of them that the problem is there, since no record does.
 */
export interface MixedVerdicts {
  readonly confirmed: readonly Resolved[];
  readonly unconfirmed: readonly Resolved[];
  readonly choices: readonly Resolved[];
  readonly choicesByAngle: readonly Resolved[];
}

/**
 * Whether a candidate that is not CONFIRMED leaves a choice, and not an
 * unconfirmed fact (PD2, PD13 of the unconfirmed part of a merged finding).
 * The kind that its verifier recorded says so. A verdict with no kind, as
 * each run of no pull request records it, is read by the class of its
 * angle: the rubric of the design angles gives PLAUSIBLE only when the
 * problem is there. A candidate that no verifier examined was graded by no
 * rubric, so it leaves an unconfirmed fact whatever its angle is.
 */
const leavesChoice = ({ candidate, resolution }: Resolved): boolean =>
  !resolution.unverified && (resolution.unconfirmed === null ? angleClasses[candidate.angle] === 'design' : resolution.unconfirmed.kind === 'choice');

/** Whether a PLAUSIBLE verdict records no kind of its reason, so its evidence alone says what keeps it from CONFIRMED. */
export const withoutKind = ({ resolution }: Resolved): boolean => resolution.verdict === 'PLAUSIBLE' && !resolution.unverified && resolution.unconfirmed === null;

/** The candidates of a finding by what their verdicts establish when one is CONFIRMED and another is not, or null for a finding whose candidates all have one verdict. */
export function mixedVerdicts({ candidates }: Pick<ReportFinding, 'candidates'>): MixedVerdicts | null {
  const confirmed = candidates.filter(({ resolution }) => resolution.verdict === 'CONFIRMED');
  if (confirmed.length === 0 || confirmed.length === candidates.length) return null;
  const others = candidates.filter(({ resolution }) => resolution.verdict !== 'CONFIRMED');
  const leaving = others.filter(leavesChoice);
  return {
    confirmed,
    unconfirmed: others.filter((resolved) => !leavesChoice(resolved)),
    choices: leaving.filter((resolved) => !withoutKind(resolved)),
    choicesByAngle: leaving.filter(withoutKind),
  };
}

/**
 * The candidates of a finding that is confirmed in part, or null for each
 * other finding, one whose candidates differ only by a choice included
 * (R6, PD2 of the unconfirmed part of a merged finding). Each surface that
 * marks such a finding asks this, so all of them mark the same ones.
 */
export function confirmedInPart(entry: Pick<ReportFinding, 'candidates'>): MixedVerdicts | null {
  const mixed = mixedVerdicts(entry);
  return mixed === null || mixed.unconfirmed.length === 0 ? null : mixed;
}

/** The recorded words on a candidate that is not confirmed, and the worker whose words they are. */
export interface RecordedReason {
  readonly speaker: 'finder' | 'verifier';
  readonly text: string;
}

/**
 * What the record says of one candidate that is not confirmed (R3 of the
 * unconfirmed part of a merged finding): the finder's summary when no
 * verifier examined it, since no reason then says which part of the finding
 * it is; the reason of its verifier; or null for a verdict with no kind,
 * whose reason is only in its evidence. Both forms of the posted review
 * read it, each in an order of its own.
 */
export function recordedReason({ candidate, resolution }: Resolved): RecordedReason | null {
  if (resolution.unverified) return { speaker: 'finder', text: candidate.summary };
  return resolution.unconfirmed === null ? null : { speaker: 'verifier', text: resolution.unconfirmed.text };
}

/**
 * The merged verdict of a finding in the English words of the report, the
 * trailer of a commit and the task of the writer: `CONFIRMED in part` for
 * one that is confirmed in part, and the verdict alone for each other one
 * (PD3 of the unconfirmed part of a merged finding). A posted review has
 * words of its own in each language, and the brief a mark of its own.
 */
export const mergedVerdictWords = (entry: Pick<ReportFinding, 'candidates' | 'resolution'>): string =>
  `${entry.resolution.verdict}${confirmedInPart(entry) === null ? '' : ' in part'}`;

/**
 * The merged resolution of a finding: CONFIRMED when any candidate is, unverified only when every candidate is;
 * the evidence of the first candidate, primary first, that carries the merged verdict, so a CONFIRMED finding
 * never shows a PLAUSIBLE member's 'Not CONFIRMED' line and keeps the confirming member's narrowed claim.
 * Its basis, runs and what keeps it from CONFIRMED are that same candidate's, so a finding never shows the evidence of
 * one candidate with the runs or the reason of another (R5 of runs on the record; R7 of the review that reads as a report).
 */
export function mergedResolution(candidates: readonly CandidateState[]): MergedResolution {
  const resolutions = candidates.map(resolutionOf).filter((resolution): resolution is Resolution => resolution !== null);
  const verdict: Verdict = resolutions.some((resolution) => resolution.verdict === 'CONFIRMED') ? 'CONFIRMED' : 'PLAUSIBLE';
  const unverified = resolutions.length > 0 && resolutions.every((resolution) => resolution.unverified);
  const shown = resolutions.find((resolution) => resolution.verdict === verdict && resolution.evidence !== null);
  return { verdict, unverified, evidence: shown?.evidence ?? null, basis: shown?.basis ?? null, runs: shown?.runs ?? [], unconfirmed: shown?.unconfirmed ?? null };
}

/** The choices shown beside one settlement or its absence: the verifiers' choices, deduplicated by text, and the entry of `settled` that settles them, or null. */
export interface ChoiceShown {
  readonly verifiers: readonly string[];
  readonly settled: SettledChoice | null;
}

/**
 * The choices the review, the report and the writer's and the fixer's
 * tasks show beside a decision of `fix` or `leave` (PD8, PD9 of the settled
 * choice): for each entry of its `settled`, in order, the choices of the
 * candidates its `for` names, none for a choice no verifier named, with
 * the entry; then each choice a verifier named that no entry answers and
 * no entry's line already shows, with no settlement.
 */
export function choicesShown(candidates: readonly CandidateChoice[], settled: readonly SettledChoice[]): ChoiceShown[] {
  const choiceOf = new Map(candidates.map((candidate) => [candidate.id, candidate.choice]));
  const answered = settled.map((entry) => ({ verifiers: [...new Set(entry.for.flatMap((id) => choiceOf.get(id) ?? []))], settled: entry }));
  const shown = new Set(answered.flatMap((entry) => entry.verifiers));
  const open = [...new Set(candidates.flatMap((candidate) => (candidate.choice === null || shown.has(candidate.choice) ? [] : [candidate.choice])))];
  return [...answered, ...open.map((choice) => ({ verifiers: [choice], settled: null }))];
}

/** The verifiers' choices that `choicesShown` gives with no settlement, in its order: the choices still open beside a decision of `fix` or `leave`. */
export const openChoices = (candidates: readonly CandidateChoice[], settled: readonly SettledChoice[]): string[] =>
  choicesShown(candidates, settled).flatMap((shown) => (shown.settled === null ? shown.verifiers : []));

/**
 * The choices beside a decision as the writer's and the fixer's tasks give
 * them, one line each (PD8, PD9 of the settled choice), in the order
 * `choicesShown` gives them: each verifier's choice an entry of `settled`
 * answers, then that entry, the step in words; and each verifier's choice
 * no entry answers, said to be unsettled. Each text as `said` cleans it,
 * each settled choice after `label`.
 */
export function shownChoiceLines(candidates: readonly CandidateChoice[], settled: readonly SettledChoice[], said: (text: string) => string, label: string): string[] {
  return choicesShown(candidates, settled).flatMap(({ verifiers, settled: entry }) => (entry === null
    ? verifiers.map((choice) => `        the verifier's choice for the author, which the decision did not settle: ${said(choice)}`)
    : [...verifiers.map((choice) => `        the verifier's choice for the author: ${said(choice)}`), `        ${label}: ${settledChoiceWords(said(entry.choice), entry.by, said(entry.source))}`]));
}

/**
 * Whether `entry` is a finding of the exception of R9 of the review that
 * gives requests: a critical or major finding that deep-review leaves
 * because the stated intent of the change settled its choice. The change
 * then accepts a result that a reader of the pull request must know, so
 * the form `requests` gives it in the body and asks for nothing. The
 * decision holds 4 facts for it (TD9): the severity, the kind `leave`,
 * the reason `intended`, and a settled choice whose step is `intent`. The
 * task of the writer, the places and the form all ask this; the ledger
 * has the test in code of its own.
 */
export function acceptedByTheChange(review: Pick<ReviewState, 'decisions'>, entry: ReportFinding): boolean {
  const decision = decisionOf(review, entry.finding.id);
  return entry.finding.severity !== 'minor' && decision?.decision === 'leave' && decision.leave.reason === 'intended' && decision.settled.some((choice) => choice.by === 'intent');
}

/** The number in a candidate id, for an order that puts `RIPPLE-2` before `RIPPLE-10`. */
const idParts = (id: string): [string, number] => {
  const dash = id.lastIndexOf('-');
  return [id.slice(0, dash), Number(id.slice(dash + 1))];
};

/** The engine's order over findings (TD9): severity, then verdict, then correctness angles before design angles, then the primary id. */
export function compareFindings(a: ReportFinding, b: ReportFinding): number {
  const severity = severities.indexOf(a.finding.severity) - severities.indexOf(b.finding.severity);
  if (severity !== 0) return severity;
  const verdict = Number(a.resolution.verdict !== 'CONFIRMED') - Number(b.resolution.verdict !== 'CONFIRMED');
  if (verdict !== 0) return verdict;
  const angle = Number(angleClasses[a.primary.angle] !== 'correctness') - Number(angleClasses[b.primary.angle] !== 'correctness');
  if (angle !== 0) return angle;
  const [prefixA, numberA] = idParts(a.finding.id);
  const [prefixB, numberB] = idParts(b.finding.id);
  return prefixA < prefixB ? -1 : prefixA > prefixB ? 1 : numberA - numberB;
}

/** The recorded findings resolved against the candidates and put in the engine's order; the worker's order is advisory. */
export function rankedFindings(review: ReviewState, findings: readonly RankedFinding[] = review.ranking ?? []): ReportFinding[] {
  const resolved = findings.map((finding): ReportFinding => {
    const primary = review.candidates[finding.id];
    const members = finding.members.map((id) => review.candidates[id]);
    if (primary === undefined || members.some((member) => member === undefined)) throw new Error(`Ranking names a candidate the run never recorded: ${finding.id}`);
    const candidates = [primary, ...(members as CandidateState[])];
    return { finding, primary, members: members as CandidateState[], resolution: mergedResolution(candidates), choices: candidateChoices(review, finding), candidates: candidates.flatMap(resolvedOf) };
  });
  return resolved.sort(compareFindings);
}

/**
 * The number of each finding of a run (R6, TD4 of the report for the
 * person): its place in `rankedFindings`, from 1, which holds for the life
 * of the run, keyed by its id and by the id of each candidate merged into
 * it, so a quote that names a member names its finding.
 */
export function findingNumbers(review: ReviewState): ReadonlyMap<string, number> {
  return new Map(rankedFindings(review).flatMap((entry, index) => [entry.finding.id, ...entry.members.map((member) => member.id)].map((id) => [id, index + 1] as const)));
}

/** A finding's number as `--finding` takes it: a whole number from 1, with no sign and no leading zero. */
export const findingNumberPattern = /^[1-9][0-9]{0,5}$/;

/**
 * The id of the finding `given` names (R7 of the report for the person):
 * a number, its finding's id, or null past the last finding; the id of a
 * candidate merged into a finding, that finding's id, as `findingNumbers`
 * keys it; any other id, as it is, for the caller to look up, since an id
 * from an earlier copy, a pull request or a commit still names its finding.
 */
export function findingIdOf(review: ReviewState, given: string): string | null {
  const findings = rankedFindings(review);
  if (findingNumberPattern.test(given)) return findings[Number(given) - 1]?.finding.id ?? null;
  return findings.find((entry) => entry.members.some((member) => member.id === given))?.finding.id ?? given;
}

/** Why `--finding` names no finding of run `runId` when `findingIdOf` finds none past the last, in the words `answer` and `report` both refuse it with. */
export function noFindingPastTheLast(runId: string, review: ReviewState, given: string): string {
  const count = rankedFindings(review).length;
  return `run ${runId} has ${String(count)} finding${count === 1 ? '' : 's'}, so it has no finding ${given}`;
}
