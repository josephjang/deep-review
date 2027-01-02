/**
 * The view of a run that the form of the pull request renders (R9, R10,
 * TD4, TD6 of the review on the pull request; R16 of the review that
 * reads as a report): the place of each finding (`placeFindings`, "The
 * place of a finding" of the design), and the one view of the run
 * (`FormView`) that `formViewOf` builds once from the brief value, the
 * ranked findings with their decisions, the place of each finding, the
 * counts of the run and the writer's explanation. `pull-request-form.ts`
 * renders the body and the comments from it.
 */
import { decisionOf, matchedEntry, originOf, type FindingOrigin } from '../checkpoint/answer-state.ts';
import type { CandidateChoice, CarriedEntry, ExplanationRecorded, FoldedDecision, PullRequestFacts, RecordedDecision, ScopeState, Unconfirmed } from '../checkpoint/events.ts';
import type { RunState } from '../checkpoint/fold.ts';
import { recordedMinorOf } from '../checkpoint/publish-fold.ts';
import type { RecordedResponse } from '../checkpoint/settings-state.ts';
import type { ApprovalOutcome } from './approval.ts';
import { actsOf, demandActs, demandAsks, demandOf, leavingResponseOf, type Demand } from '../checkpoint/demand-state.ts';
import { repositoryLocation, type CandidateState, type ReviewState } from '../checkpoint/review-fold.ts';
import type { NewLineKind, PullRequestFile } from '../github/pull-request.ts';
import { newLinesOf } from '../github/pull-request.ts';
import { briefOf, type Brief, type BriefChange, type BriefDeparture, type BriefFinding, type BriefQuestion } from './brief.ts';
import { reviewLanguage, type ConditionSentence, type Core, type LeftLine, type RiskText, type WriterAnswer, type RecordedFinding } from './explanation.ts';
import type { NamedId } from './finding-names.ts';
import type { MachineContext } from './public-text.ts';
import { pullRequestWords, type PullRequestWords } from './pull-request-words.ts';
import { acceptedByTheChange, choicesShown, confirmedInPart, mergeRankInput, rankedFindings, refuted, type MixedVerdicts, type ReportFinding } from './state.ts';
import { verdictBases, type ExistingResponse, type FindingKind, type MinorValue, type PlaceReason, type PublishForm, type Severity, type VerdictBasis } from './vocabulary.ts';

/** Where a finding points in the repository: its path from the root and its line at the head. */
export interface FindingLocation {
  readonly path: string;
  readonly line: number;
}

/**
 * What the pull request does to the line of a finding: a line of a hunk,
 * added or context; a line of a changed file that no hunk holds; a file
 * the pull request does not change; or a file GitHub shows no diff of.
 */
export type DiffState = NewLineKind | 'outside-the-hunks' | 'not-in-the-pull-request' | 'no-patch';

/**
 * The place of a finding (R10, TD4): on its line, which only a fix or a
 * question on the new side of a hunk gets, or in the body with the reason;
 * with where it points and what the pull request does to that line, which
 * a finding left as is has too, for the note that the pull request does
 * not change its line or its file. A minor finding that a setting of the
 * minor findings moves is in the list of the minor findings or not in the
 * review (R2, TD2 of the minor findings in the posted review), and keeps
 * the reason the diff gives, so a reader of the record can place it with
 * each value of the settings. In the form `requests`, each finding that the
 * review asks nothing about is not in the review either, with the reason
 * `left` when it asked nothing as decided (Table 4 of the design of the
 * review that gives requests).
 */
export type FindingPlacement =
  | { readonly finding: string; readonly place: 'line'; readonly reason: 'on-the-diff'; readonly location: FindingLocation; readonly diff: NewLineKind }
  | { readonly finding: string; readonly place: 'body'; readonly reason: Exclude<PlaceReason, 'on-the-diff'>; readonly location: FindingLocation | null; readonly diff: DiffState | null }
  | { readonly finding: string; readonly place: 'minor-list' | 'not-in-the-review'; readonly reason: Exclude<PlaceReason, 'left'>; readonly location: FindingLocation | null; readonly diff: DiffState | null }
  | { readonly finding: string; readonly place: 'not-in-the-review'; readonly reason: 'left'; readonly location: FindingLocation | null; readonly diff: DiffState | null };

/** The place the diff gives a finding that acts by its demand, on its line or in the body, which is never `left`; the settings of the minor findings may then move it. */
type DiffPlacement = Extract<FindingPlacement, { readonly place: 'line' | 'body' }> & { readonly reason: Exclude<PlaceReason, 'left'> };

/** The values of the 2 settings of the minor findings that a review applies (R1 of the minor findings in the posted review): one for the minor fixes, one for the minor questions. */
export interface MinorValues {
  readonly fix: MinorValue;
  readonly ask: MinorValue;
}

/** The values of a run that records none, and of a caller that reads no record of them: `individual` for each, the place of before the settings (R3, R12 of the minor findings in the posted review). */
export const individualValues: MinorValues = { fix: 'individual', ask: 'individual' };

/** The values of the settings of the minor findings that a run recorded (`recordedMinorOf`), or `individual` for each in a run that records none (R12 of the minor findings in the posted review). */
export function recordedValuesOf(review: Pick<ReviewState, 'configuration'>): MinorValues {
  const recorded = recordedMinorOf(review);
  return recorded === null ? individualValues : { fix: recorded.fix.value, ask: recorded.ask.value };
}

/**
 * The value of the settings of the minor findings that applies to the
 * ranked finding `entry` (R2, TD1, TD3 of the minor findings in the posted
 * review), or null when no setting applies: a finding that is not minor,
 * or that does not act by its demand as decided (`actsOf`), as one a
 * setting leaves or the fix of another finding removes. A question gets
 * the value for the questions. A fix gets the value for the fixes, but
 * `counted` only when its verdict is CONFIRMED and not in part (R9 of the
 * unconfirmed part of a merged finding), its decision names no
 * departure from a written rule, and it needs nothing from a person: no
 * origin of a person contradicts its decision and no choice of a verifier
 * is unsettled, the tests of `needOf`; each other fix gets `listed`. It
 * reads the state of the review, since the places come before the views
 * that `needOf` reads, and a test holds the two equal.
 */
export function minorValueOf(review: ReviewState, entry: ReportFinding, values: MinorValues): MinorValue | null {
  const id = entry.finding.id;
  if (entry.finding.severity !== 'minor' || !actsOf(review, id)) return null;
  const decision = decisionOf(review, id);
  if (decision?.decision === 'ask') return values.ask;
  if (decision?.decision !== 'fix') return null;
  if (values.fix !== 'counted') return values.fix;
  const confirmed = entry.resolution.verdict === 'CONFIRMED' && confirmedInPart(entry) === null;
  const unsettled = choicesShown(entry.choices, decision.settled).filter((shown) => shown.settled === null).length;
  return confirmed && decision.departure === null && demandOf(review, id).reason !== 'contradicted' && unsettled === 0 ? 'counted' : 'listed';
}

/**
 * The place that the value of the settings of the minor findings gives a
 * finding (R2 of the minor findings in the posted review): `minor-list`
 * for `listed`, `not-in-the-review` for `counted`, and null for
 * `individual` or no value, which leave the place the diff gave. Both
 * `placeFindings` and `npm run place-of` read it, so the two agree.
 */
export function minorPlaceOf(value: MinorValue | null): 'minor-list' | 'not-in-the-review' | null {
  if (value === 'listed') return 'minor-list';
  if (value === 'counted') return 'not-in-the-review';
  return null;
}

/** What the pull request does to `line` of `file`, by GitHub's patch of it; `undefined` for a file not among the pull request's. */
export function diffStateOf(file: PullRequestFile | undefined, line: number): DiffState {
  if (file === undefined) return 'not-in-the-pull-request';
  const lines = newLinesOf(file.patch);
  if (lines === null) return 'no-patch';
  return lines.get(line) ?? 'outside-the-hunks';
}

/**
 * Whether the review asks something about the finding `id` as its demand
 * stands (`demandAsks`): a fix of its own, an answer to its question, or a
 * new review. It reads the state of the review, since the places come
 * before the views; `requestOf` applies the same rule to the demand that a
 * view holds.
 */
export function asksAtThePost(review: ReviewState, id: string): boolean {
  return demandAsks(demandOf(review, id));
}

/**
 * The place of each ranked finding, in rank order ("The place of a
 * finding" of the design): on its line when it acts by its demand as
 * decided (`actsOf`, Table 2 of what a review asks), which a decided
 * `fix`, with a departure or without, and an `ask` do, it is located, its file is among the
 * files of the pull request with a patch, and its line is on the new side
 * of a hunk, added or context. Every other finding goes in the body: one
 * left as is, one with no place in the repository, one whose file has no
 * patch, and one whose line or file the pull request does not change.
 * Then the value of the settings of the minor findings (`minorValueOf`)
 * moves a minor finding with `listed` to the list of the minor findings,
 * and one with `counted` out of the review, each with the reason the diff
 * gave (R2 of the minor findings in the posted review); `individualValues`
 * places each finding as before the settings.
 *
 * With the form `requests` (R9, Table 4 of the design of the review that
 * gives requests), these places are those of a finding that the review
 * asks about, as decided and as its demand stands. A finding that asked
 * nothing as decided goes in the body when a person brought it back or
 * the change accepts its result (`acceptedByTheChange`), and else it is
 * not in the review; and one that no longer asks anything is not in the
 * review, with the reason the diff gave.
 */
export function placeFindings(review: ReviewState, files: readonly PullRequestFile[], values: MinorValues, form: PublishForm): FindingPlacement[] {
  const byPath = new Map(files.map((file) => [file.path, file]));
  return rankedFindings(review).map((entry): FindingPlacement => {
    const { finding, primary } = entry;
    const location = repositoryLocation(primary) === null ? null : { path: primary.file!, line: primary.line! };
    const diff = location === null ? null : diffStateOf(byPath.get(location.path), location.line);
    const asks = form === 'report' || asksAtThePost(review, finding.id);
    if (!actsOf(review, finding.id)) return { finding: finding.id, place: asks || acceptedByTheChange(review, entry) ? 'body' : 'not-in-the-review', reason: 'left', location, diff };
    const placed: DiffPlacement =
      location === null || diff === null
        ? { finding: finding.id, place: 'body', reason: 'no-place', location: null, diff: null }
        : diff === 'added' || diff === 'context'
          ? { finding: finding.id, place: 'line', reason: 'on-the-diff', location, diff }
          : { finding: finding.id, place: 'body', reason: diff === 'no-patch' ? 'no-patch' : 'outside-the-diff', location, diff };
    if (!asks) return { ...placed, place: 'not-in-the-review' };
    const minorPlace = minorPlaceOf(minorValueOf(review, entry, values));
    return minorPlace === null ? placed : { ...placed, place: minorPlace };
  });
}

/**
 * The decided findings whose primary candidate is on a line the change
 * added, in rank order (R7, TD5 of the origin of a finding): located, as
 * `placeFindings` reads the place, in a file with a patch, and `added` on
 * the new side of a hunk. A finding with no place, a file with no patch
 * and a line outside the hunks give none. The decision phase records them
 * in `decisions.recorded@3`, and `originOf` reads them.
 */
export function addedLinesOf(review: ReviewState, files: readonly PullRequestFile[]): string[] {
  // It reads only the state of the diff, which no value of the settings of the minor findings and no form changes.
  return placeFindings(review, files, individualValues, 'report').filter((place) => place.diff === 'added').map((place) => place.finding);
}

/**
 * What follows the review of the run (R6 of the review of a fix run): a
 * fix pass still to come, run with `review --pr <n> --fix`, or one that
 * the run went on into on the machine of the person who ran the review.
 */
export type FixPass = 'to-come' | 'continued';

/** What the form renders from beyond the fold, each read by the caller. */
export interface PullRequestFormInput {
  /** The run, folded: a read-only run of a pull request with its report, or such a run as it stood before it was continued into its fix pass. */
  readonly state: RunState;
  /** Whether the run went on into its fix pass, which the folded `state` before the continuation does not show. */
  readonly fixPass: FixPass;
  /** The writer's answer as the evidence store froze it (`recordedAnswerOf`), or null when the run recorded no explanation or no writer completed its unit and no answer passed any part. A writer that completed its unit has its answer frozen even when no part of it passed. */
  readonly answer: WriterAnswer | null;
  /** The place of each finding (`placeFindings`), against the files of the pull request as `publish` read them. */
  readonly places: readonly FindingPlacement[];
  /** The machine that ran the review, which no posted text names (R11). */
  readonly machine: MachineContext;
  /** The identity of the engine that renders the review. */
  readonly engine: string;
  /** The serial of the publication, counting the prepared publications of the run from 1. */
  readonly serial: number;
  /** The full ids of the change's commits, read by the caller with git from the run's base to its head, which a source of the core's reason names by a prefix (TD3, TD4 of the core of the change on the pull request); null or absent when git could not read them, and the body then names such a source as code with no link. */
  readonly commits?: readonly string[] | null;
  /** The approval decision of the review with its event (`approvalOf`), or null for a run with no policy on its record, and for a caller that reads no GitHub, such as the replay of the decider; with `never`, it renders as null (R2 of the review that approves). */
  readonly approval: ApprovalOutcome | null;
}

/** The counts of the run that the review shows as data (R3, R12, TD3): the candidates through each step, and the verdicts and bases of the ranked findings. */
export interface ReviewCounts {
  readonly candidates: number;
  readonly groups: number;
  readonly refuted: number;
  readonly kept: number;
  readonly merged: number;
  readonly findings: number;
  readonly major: number;
  readonly critical: number;
  readonly minor: number;
  readonly confirmed: number;
  readonly plausible: number;
  readonly unverified: number;
  readonly majorConfirmed: number;
  readonly majorConfirmedRan: number;
  readonly bases: Readonly<Record<VerdictBasis, number>>;
  /** The findings whose verdict records no basis. */
  readonly noBasis: number;
}

/** How a finding is explained: by the writer, not explained (marked by the writer with its reason, dropped by the checks, or not asked of the writer), or by no explanation the run recorded. */
export type Explained =
  | { readonly kind: 'explained'; readonly value: RecordedFinding }
  | { readonly kind: 'unexplained'; readonly reason: string | null }
  | { readonly kind: 'none' };

/**
 * A ranked finding with all the form reads of it: the ledger's facts, and
 * the parts that the writer's and the verifier's answers give, each null
 * when the answer has none, which the form then replaces with the
 * recorded words of the other workers under a label (R8 of the review in
 * the writer's words).
 */
export interface FindingView {
  readonly finding: BriefFinding;
  readonly entry: ReportFinding;
  readonly decision: RecordedDecision | null;
  /** Its demand in each view (`demandOf`): as decided, which places and counts it, and as it stands, which the late notices compare with it. */
  readonly demand: { readonly decided: Demand; readonly current: Demand };
  readonly placement: FindingPlacement;
  readonly explained: Explained;
  readonly question: BriefQuestion | null;
  readonly departure: BriefDeparture | null;
  /** The writer's text of the finding, null when it gave none that passed: its sentence of what deep-review would do, and its fix or its question. */
  readonly written: RecordedFinding | null;
  /** The writer's kind of a minor finding (R13); null when the writer gave none, which the minor findings count apart. */
  readonly kind: FindingKind | null;
  /** The writer's title and reason for a finding left as is, or null. */
  readonly left: LeftLine | null;
  /** The verifier's reason for a PLAUSIBLE verdict (R7); null says that it gave none. */
  readonly unconfirmed: Unconfirmed | null;
  /** The candidates of a finding that is confirmed in part, by what their verdicts establish (`confirmedInPart`), or null for each other finding, whose text says nothing of them. */
  readonly inPart: MixedVerdicts | null;
  /** Every candidate, primary first, with the choice its verifier left to the author or null (R9), which the review shows beside the decision (PD8, PD9 of the settled choice). */
  readonly choices: readonly CandidateChoice[];
}

/** An area of the major findings that ask a person to act, as the writer gives it (R4): its title, its intro, a diagram or none, and its findings by id. */
export interface AreaView {
  readonly title: string;
  readonly intro: string;
  readonly diagram: string | null;
  readonly findings: readonly string[];
}

/** A candidate a verifier refuted, with the writer's sentence of its claim and of why it was refuted (R11), each null when the writer gave none. */
export interface RefutedView {
  readonly candidate: CandidateState;
  readonly claim: string | null;
  readonly why: string | null;
}

/**
 * The core of the change that the body opens with (R1, R10 of the core of
 * the change on the pull request): the writer's, from an answer of
 * version 3 that kept it; else the account of the triage, from the brief,
 * with its title; else none, with why the run has no account.
 */
export type CoreView =
  | { readonly kind: 'writer'; readonly core: Core }
  | { readonly kind: 'triage'; readonly title: string; readonly change: Extract<BriefChange, { readonly state: 'given' }> }
  | { readonly kind: 'none'; readonly state: 'none' | 'unrecorded' };

/** The run as every part of the form reads it, built once by `formViewOf`. */
export interface FormView {
  readonly state: RunState;
  readonly review: ReviewState;
  readonly scope: ScopeState;
  readonly pullRequest: PullRequestFacts;
  readonly brief: Brief;
  readonly words: PullRequestWords;
  readonly core: CoreView;
  /** The writer's sentences on the conditions judged to hold, from an answer that kept them; null otherwise, and each condition is then given in the words of its judge, the assessor or in an older run the triage (R8, R10 of the core of the change on the pull request). */
  readonly conditions: readonly ConditionSentence[] | null;
  /** What is at stake in the change in the writer's words, with a sentence for each fact not confirmed, from an answer that kept it; null otherwise, and the risk is then given in the assessor's words (R11 of the risk of a change). */
  readonly risk: RiskText | null;
  /** Whether the run went on into its fix pass, which chooses the fixed notices of what follows the review. */
  readonly fixPass: FixPass;
  readonly findings: readonly FindingView[];
  /** The writer's areas; null puts every major finding that acts in one area named by the engine (R16). */
  readonly areas: readonly AreaView[] | null;
  readonly refuted: readonly RefutedView[];
  readonly counts: ReviewCounts;
  readonly decided: DecisionCounts;
  /** The writer's summary, which names the areas, so it is null when the writer's areas are not shown. */
  readonly summary: string | null;
  /** The writer's text of what the review did not examine, or null. */
  readonly notExamined: string | null;
  readonly recorded: ExplanationRecorded | null;
  /** What each id of the run names in a worker's text: a finding by its number, merged candidates included, or a refuted candidate (R1, R2 of the finding names in the review). */
  readonly names: ReadonlyMap<string, NamedId>;
  readonly input: PullRequestFormInput;
}

/**
 * How the writer explained a finding, from the recorded explanation and its
 * frozen answer. A finding the answer does not hold is one the writer was
 * not asked about, or whose explanation no answer passed, which the body
 * marks as given in deep-review's own words.
 */
export function explainedOf(recorded: ExplanationRecorded | null, answer: WriterAnswer | null, id: string): Explained {
  if (recorded === null) return { kind: 'none' };
  if (recorded.dropped.some((part) => part.part === 'finding' && part.finding === id)) return { kind: 'unexplained', reason: null };
  const given = answer?.findings.find((finding) => finding.id === id);
  if (given === undefined) return { kind: 'unexplained', reason: null };
  return given.unexplained ? { kind: 'unexplained', reason: given.reason } : { kind: 'explained', value: given };
}

/** The counts of the run that the body states (R3, R12, TD3), from its state: the candidates through each step, and the verdicts and bases of the ranked findings. */
export function reviewCountsOf(review: ReviewState): ReviewCounts {
  const candidates = Object.values(review.candidates);
  const ranked = rankedFindings(review);
  const major = ranked.filter((entry) => entry.finding.severity !== 'minor');
  const majorConfirmed = major.filter((entry) => entry.resolution.verdict === 'CONFIRMED');
  const bases = Object.fromEntries(verdictBases.map((basis) => [basis, ranked.filter((entry) => entry.resolution.basis === basis).length])) as Record<VerdictBasis, number>;
  return {
    candidates: candidates.length,
    groups: candidates.filter((candidate) => candidate.duplicateOf === null).length,
    refuted: refuted(review).length,
    kept: mergeRankInput(review).length,
    merged: ranked.reduce((sum, entry) => sum + entry.members.length, 0),
    findings: ranked.length,
    major: major.length,
    critical: ranked.filter((entry) => entry.finding.severity === 'critical').length,
    minor: ranked.length - major.length,
    confirmed: ranked.filter((entry) => entry.resolution.verdict === 'CONFIRMED').length,
    plausible: ranked.filter((entry) => entry.resolution.verdict === 'PLAUSIBLE').length,
    unverified: ranked.filter((entry) => entry.resolution.unverified).length,
    majorConfirmed: majorConfirmed.length,
    majorConfirmedRan: majorConfirmed.filter((entry) => entry.resolution.basis === 'ran').length,
    bases,
    noBasis: ranked.filter((entry) => entry.resolution.basis === null).length,
  };
}

/** The counts of the ranked findings by what deep-review decided, which no answer changes (R6, R7 of the review in the writer's words). */
export interface DecisionCounts {
  readonly fix: number;
  /** The fixes against a written rule, counted among `fix`. */
  readonly fixAgainstRule: number;
  /** The severity of each fix counted in `fix`, in rank order, so the counts by severity the status table gives add up to `fix`. */
  readonly fixSeverities: readonly Severity[];
  readonly ask: number;
  /** Every ranked finding that does not act, decided `leave` or not decided, as `findingsLeftAsIs` lists them. */
  readonly leave: number;
  /** The findings counted in `leave` whose demand as decided is in the list for a later change, as `listedLater` gives them, so the status table's part stays within `leave`. */
  readonly later: number;
}

/**
 * The counts of the run by decision, from its state, as the writer is told
 * them and the status table shows them: a `fix` and an `ask` count
 * only when the finding acts by its demand as decided (Table 2 of what a
 * review asks), and each other finding counts as left, so the three
 * counts add up to the count of the findings. Among the left, `later`
 * counts those the list for a later change holds.
 */
export function decisionCountsOf(review: ReviewState): DecisionCounts {
  const decided = new Map((review.decisions ?? []).map((decision) => [decision.id, decision]));
  const decisions = rankedFindings(review).map((entry) => {
    const demand = demandOf(review, entry.finding.id, 'decided');
    const acting = demandActs(demand);
    return { severity: entry.finding.severity, decision: acting ? decided.get(entry.finding.id) : undefined, later: !acting && demand.later };
  });
  const fixes = decisions.filter((each): each is typeof each & { readonly decision: Extract<FoldedDecision, { readonly decision: 'fix' }> } => each.decision?.decision === 'fix');
  const asks = decisions.filter((each) => each.decision?.decision === 'ask').length;
  return {
    fix: fixes.length,
    fixAgainstRule: fixes.filter((each) => each.decision.departure !== null).length,
    fixSeverities: fixes.map((each) => each.severity),
    ask: asks,
    leave: decisions.length - fixes.length - asks,
    later: decisions.filter((each) => each.later).length,
  };
}

/**
 * What the notice of a finding left by its demand as decided gives (R11,
 * R14 of what a review asks), from the state of the run, as the writer is
 * told it and the form of the pull request posts it: the setting that
 * leaves the finding, or for a finding the list for a later change holds
 * the response of its severity; its origin; and, for an origin as decided
 * that a person recorded in an earlier run, the earlier judgment the
 * decider matched with the reason of the match. Null for a finding the
 * review asks the change to correct, which gets no notice (R18), so the
 * two never differ on which findings get one.
 */
export interface LeftNotice {
  readonly demand: Demand;
  readonly response: RecordedResponse & { readonly value: Exclude<ExistingResponse, 'act'> };
  readonly origin: FindingOrigin | null;
  readonly carried: { readonly entry: CarriedEntry; readonly reason: string } | null;
}

/** The notice of the finding `id` (`LeftNotice`), or null when it has none. */
export function leftNoticeOf(review: ReviewState, id: string): LeftNotice | null {
  const demand = demandOf(review, id, 'decided');
  const response = leavingResponseOf(review, id, demand);
  // A setting is never `act` and a listed finding's response is `follow-up`, so the test of `act` only narrows the type, for both readers alike.
  if (response === null || response.value === 'act') return null;
  const decision = decisionOf(review, id);
  const entry = decision === undefined ? null : matchedEntry(review, decision);
  const match = decision?.match ?? null;
  return { demand, response: { ...response, value: response.value }, origin: originOf(review, id), carried: entry === null || match === null ? null : { entry, reason: match.reason } };
}

/**
 * The view of the run that the form renders, built once: each ranked
 * finding with its decision, place, explanation, question and departure;
 * the counts of the run; the refuted candidates; and the writer's
 * conclusion. The parts that only a newer writer's or verifier's answer
 * holds (the areas, how each finding was checked, the kind of a minor
 * finding, why a verdict is PLAUSIBLE, the choice for the author, and the
 * sentences of a refuted candidate) are null for an older run, and the
 * form gives the engine's words for each (R16).
 */
export function formViewOf(input: PullRequestFormInput): FormView {
  const { state } = input;
  const review = state.review;
  const scope = state.scope;
  if (review === null || scope === null || scope.pullRequest === null) throw new Error(`Run ${state.id} reviewed no pull request`);
  const brief = briefOf(state);
  const words = pullRequestWords(reviewLanguage(review));
  const writerCore = input.answer?.core ?? null;
  const core: CoreView = writerCore !== null ? { kind: 'writer', core: writerCore } : brief.change.state === 'given' ? { kind: 'triage', title: brief.title, change: brief.change } : { kind: 'none', state: brief.change.state };
  const placements = new Map(input.places.map((placement) => [placement.finding, placement]));
  const decided = new Map((review.decisions ?? []).map((decision) => [decision.id, decision]));
  const entries = new Map(rankedFindings(review).map((entry) => [entry.finding.id, entry]));
  const recorded = state.explanation;
  const answer = input.answer;
  const findings = brief.findings.map((finding): FindingView => {
    const placement = placements.get(finding.id);
    if (placement === undefined) throw new Error(`Finding ${finding.id} of run ${state.id} has no place`);
    const entry = entries.get(finding.id)!;
    const explained = explainedOf(recorded, input.answer, finding.id);
    return {
      finding,
      entry,
      decision: decided.get(finding.id) ?? null,
      demand: { decided: demandOf(review, finding.id, 'decided'), current: demandOf(review, finding.id) },
      placement,
      explained,
      question: brief.questions.find((question) => question.id === finding.id) ?? null,
      departure: brief.departures.find((departure) => departure.id === finding.id) ?? null,
      written: explained.kind === 'explained' ? explained.value : null,
      kind: explained.kind === 'explained' ? explained.value.kind : null,
      left: answer?.left?.find((line) => line.id === finding.id) ?? null,
      unconfirmed: entry.resolution.unconfirmed,
      inPart: confirmedInPart(entry),
      choices: entry.choices,
    };
  });
  return {
    state,
    review,
    scope,
    pullRequest: scope.pullRequest,
    brief,
    words,
    core,
    conditions: answer?.conditions ?? null,
    risk: answer?.risk ?? null,
    fixPass: input.fixPass,
    findings,
    areas: answer?.areas ?? null,
    refuted: refuted(review).map(({ candidate }) => {
      const line = answer?.refuted?.find((given) => given.id === candidate.id);
      return { candidate, claim: line?.claim ?? null, why: line?.why ?? null };
    }),
    counts: reviewCountsOf(review),
    decided: decisionCountsOf(review),
    // The summary names the areas, so it is not shown when the checks dropped them: a merge of any version takes the summary from the first answer that passed it when no answer passed the areas, and so can keep the summary and drop its areas.
    summary: recorded?.dropped.some((part) => part.part === 'areas') ?? false ? null : answer?.summary ?? null,
    notExamined: answer?.notExamined ?? null,
    recorded,
    names: new Map<string, NamedId>([
      ...refuted(review).map(({ candidate }): [string, NamedId] => [candidate.id, { kind: 'refuted' }]),
      ...[...brief.numbers].map(([id, number]): [string, NamedId] => [id, { kind: 'finding', number }]),
    ]),
    input,
  };
}

/** Whether a finding asks a person to act by its demand as decided (`demandActs`): a decided fix or a question, which goes on its line or in full in the body. */
export const acts = (view: FindingView): boolean => demandActs(view.demand.decided);

/**
 * Whether a finding is a fix that acts and whose verdict is plausible,
 * which the approval block, the floor and the reasons to look each count.
 * By the demand as decided alone, so a fix that an origin of a person
 * brought back is not one: the review keeps its text for each finding that
 * is not confirmed in part (R11 of the unconfirmed part of a merged
 * finding), and `fixInPart` is the one that reads the demand as it stands.
 */
export const plausibleFix = (view: FindingView): boolean => view.decision?.decision === 'fix' && acts(view) && view.finding.verdict === 'PLAUSIBLE';

/**
 * Whether a finding is a fix that is confirmed in part, which the same 3
 * places count on its own (R8 of the unconfirmed part of a merged
 * finding): one that acts as decided, or one that asks for its own fix as
 * its demand stands, such as a fix that a setting left and an origin of a
 * person brought back before the post. A reader decides on a merge from
 * this list, and a fix that is not in it reads as a fix of a confirmed
 * finding.
 */
export const fixInPart = (view: FindingView): boolean => view.decision?.decision === 'fix' && (acts(view) || editsNow(view)) && view.inPart !== null;

/** Whether a finding's question waits on a person: it has no answer, or an answer with no option. */
export const openQuestion = (view: FindingView): boolean => view.question !== null && (view.question.answer === null || view.question.answer.option === null);

/** Whether a finding has a question that no longer waits on a person: the complement of `openQuestion` among the findings that have one. */
export const answeredQuestion = (view: FindingView): boolean => view.question !== null && !openQuestion(view);

/** Whether a finding's fix against a written rule waits on a person: no one has accepted or rejected it. */
export const openDeparture = (view: FindingView): boolean => view.departure !== null && view.departure.review === null;

/** Whether a finding is minor; critical findings count with the major ones. */
export const isMinor = (view: FindingView): boolean => view.finding.severity === 'minor';

/** Whether the demand of a finding as it stands asks for a fix of its own, the edit an answer chose included, and not the fix of another finding that removes it: what the fix pass still owes (R1 of the consistency fixes of the review on a pull request). */
export const editsNow = (view: FindingView): boolean => view.demand.current.kind === 'edit' && view.demand.current.reason !== 'removed-by-fix';

/** Whether the demand of a finding as it stands asks for a fix of its own or for an answer to its open question: what the fix pass and the answers still owe (R1 of the consistency fixes of the review on a pull request). */
export const asksNow = (view: FindingView): boolean => editsNow(view) || openQuestion(view);

/** Whether an origin of a person contradicts the decision on a finding, which then needs a new review of the pull request (R20 of what a review asks). */
export const contradictedNow = (view: FindingView): boolean => view.demand.current.reason === 'contradicted';

/** The choices that no one settled of a finding: each verifier's choice that no settled choice of its decision answers, none for a question. */
export function unsettledChoices(finding: FindingView): number {
  if (finding.decision?.decision === 'ask') return 0;
  return choicesShown(finding.choices, finding.decision?.settled ?? []).filter((shown) => shown.settled === null).length;
}

/**
 * What a finding needs from a person (R17 of the review body that gives
 * the status first): a new review, when an origin of a person contradicts
 * its decision; an answer, for a question with no answer; accept or
 * reject, for a fix against a written rule that no person reviewed; a
 * choice to settle, for a choice of a verifier that no one settled; else
 * nothing. A finding that meets the tests of 2 values gets the first of
 * this order, so each finding has one value. Each test reads the answers
 * and the origins a person recorded, so the value follows the demand as it
 * stands.
 */
export type Need = 'nothing' | 'answer' | 'accept-or-reject' | 'choice' | 'new-review';

/** The needs of a finding that waits on a person, in the order the status table and the meanings give them; not the precedence of `needOf`, which tests a new review first. */
export const waitingNeeds = ['answer', 'accept-or-reject', 'choice', 'new-review'] as const satisfies readonly Exclude<Need, 'nothing'>[];

/** What a finding needs from a person (`Need`), the first value of the order whose test is true. */
export function needOf(finding: FindingView): Need {
  if (contradictedNow(finding)) return 'new-review';
  if (openQuestion(finding)) return 'answer';
  if (openDeparture(finding)) return 'accept-or-reject';
  if (unsettledChoices(finding) > 0) return 'choice';
  return 'nothing';
}

export type NeedKey = 'newReview' | 'answer' | 'acceptOrReject' | 'choice' | 'setting' | 'answerEdits' | 'answerKeeps' | 'rejected' | 'accepted' | 'fix' | 'removedByFix' | 'left' | 'noDecision';

/** The notice for a remaining choice needs the result of any departure review beside it (PD16). */
export function needLineOf(finding: FindingView): {
  readonly need: Need;
  readonly key: NeedKey;
  readonly departure: 'accepted' | 'rejected' | null;
  readonly answeredOn: string | undefined;
} {
  const need = needOf(finding);
  const review = finding.departure?.review;
  return {
    need,
    key: needKeyOf(finding, need),
    departure: need === 'choice' && review ? (review.kind === 'reject' ? 'rejected' : 'accepted') : null,
    answeredOn: answeredQuestion(finding) ? finding.question?.answer?.at : review?.at,
  };
}

/** The need takes precedence over the reason for the current demand (Table 1 of the design for line comments). */
function needKeyOf(finding: FindingView, need: Need): NeedKey {
  switch (need) {
    case 'new-review': return 'newReview';
    case 'answer': return 'answer';
    case 'accept-or-reject': return 'acceptOrReject';
    case 'choice': return 'choice';
    case 'nothing': break;
  }
  switch (finding.demand.current.reason) {
    case 'setting': return 'setting';
    case 'answer-edits': return 'answerEdits';
    case 'answer-keeps': return 'answerKeeps';
    case 'fix':
      if (finding.departure?.review?.kind === 'reject') return 'rejected';
      if (finding.departure?.review?.kind === 'accept') return 'accepted';
      return 'fix';
    case 'removed-by-fix': return 'removedByFix';
    case 'left': return 'left';
    case 'no-decision': return 'noDecision';
    case 'question': return 'answer';
    case 'contradicted': return 'newReview';
  }
}

/**
 * Whether a critical or major finding that did not act as decided asks, as
 * its demand stands, for a fix (including a fix of another finding that
 * removes it when its decided demand was not an edit, so a setting left it
 * when written and a later answer or origin brought it back), a question or
 * a new review: the major findings link it after the areas (R1 of the
 * consistency fixes of the review on a pull request), so a body that does
 * not fit keeps its block as long as one that waits on a person, and the
 * links lead to it. A finding already superseded as decided is excluded so
 * ordinary runs stay unchanged.
 */
export const asksLate = (view: FindingView): boolean => !isMinor(view) && !acts(view) && (asksNow(view) || (view.demand.current.kind === 'edit' && view.demand.decided.kind !== 'edit') || contradictedNow(view));

/** Whether a finding is in full in the body outside the list of the minor findings: one that acts, with the place `body`; a finding in the list (`inList`) or out of the review (`notShown`) is not. */
export const inFull = (view: FindingView): boolean => acts(view) && view.placement.place === 'body';

/** Whether a setting of the minor findings put a finding in the list of the minor findings, in full (R4, TD7 of the minor findings in the posted review). */
export const inList = (view: FindingView): boolean => view.placement.place === 'minor-list';

/** Whether a setting of the minor findings left a finding out of the review: no comment, no text and no line in the list (R5, R7 of the minor findings in the posted review). */
export const notShown = (view: FindingView): boolean => view.placement.place === 'not-in-the-review';

/** The major findings that ask a person to act, in rank order. */
export const majorActing = (view: FormView): FindingView[] => view.findings.filter((finding) => !isMinor(finding) && acts(finding));

/** Whether the areas of the body show a diagram: a major finding acts, so the areas are given, and the writer drew one for an area (R4; R2 row 5 of the review that always posts). */
export const areaDiagramsShown = (view: FormView): boolean => majorActing(view).length > 0 && view.areas !== null && view.areas.some((area) => area.diagram !== null);

/** Whether the core of the change shows a diagram: the writer's core, with one drawn. */
export const coreDiagramShown = (view: FormView): boolean => view.core.kind === 'writer' && view.core.core.diagram !== null;

/** Whether the body folds the assessor's reasons for the grade, which an assessed run alone has (R10 of the risk of a change). */
export const riskReasonsShown = (view: FormView): boolean => view.brief.risk.state === 'assessed';

/** Whether a finding's block shows the writer's diagram of it: a major finding, with one drawn. */
export const findingDiagramShown = (finding: FindingView): boolean => !isMinor(finding) && (finding.written?.diagram ?? null) !== null;

/** Whether the body shows a diagram that the diagrams step takes: one of the areas, of the core, or of a finding in full (R2 row 5 of the review that always posts). */
export const diagramsShown = (view: FormView): boolean => areaDiagramsShown(view) || coreDiagramShown(view) || view.findings.some((finding) => inFull(finding) && findingDiagramShown(finding));

/**
 * Whether the block of a finding holds the fold of a record ("The order as
 * data" of the design of the review that always posts): a finding with a
 * decision, and, for one left as is, with the writer's text of it. A
 * finding left as is with no writer's text shows its choices in view with
 * no fold, and a finding with no decision shows nothing, so neither has a
 * record to take. The order and the block of a finding both read it, so
 * the order names a record step only where the block folds a record.
 */
export const hasRecord = (finding: FindingView): finding is FindingView & { readonly decision: RecordedDecision } => finding.decision !== null && (acts(finding) || finding.left !== null);

/** The minor findings that ask a person to act: those that reach what a user sees first, then the others, each in rank order (R13). */
export const minorActing = (view: FormView): FindingView[] => {
  const minor = view.findings.filter((finding) => isMinor(finding) && acts(finding));
  return [...minor.filter((finding) => finding.kind === 'user'), ...minor.filter((finding) => finding.kind !== 'user')];
};

/** The findings left as is, in rank order, whatever their verifiers named (R4 of the settled choice), with those of the list for a later change, which the order of R2 takes as it takes one left as is (R12 of what a review asks). */
export const leftAsIs = (view: FormView): FindingView[] => view.findings.filter((finding) => !acts(finding));

/** Whether a finding is in the list for a later change, by its demand as decided (R12 of what a review asks). */
export const listedLater = (finding: FindingView): boolean => !acts(finding) && finding.demand.decided.later;
