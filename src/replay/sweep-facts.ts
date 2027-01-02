/**
 * What a sweep gave, counted: its candidates, whether they reached the
 * limit of one answer, and what became of each one. It also says which
 * candidates of a replayed sweep are at the place of a recorded one. No
 * model, no ledger and no tree is read here. The caller gives the
 * function that reduces a path as a worker spelled it to the path of
 * the repository.
 */
import { decisionOf } from '../checkpoint/answer-state.ts';
import type { RecordedDecision, Spend } from '../checkpoint/events.ts';
import { poolCandidates, type CandidateState, type ReviewState } from '../checkpoint/review-fold.ts';
import { codeSpan, factsTable, inlineText } from '../review/markdown.ts';
import { maxCandidates } from '../review/schemas.ts';
import { resolutionOf } from '../review/state.ts';
import { verdicts, type Severity, type Verdict } from '../review/vocabulary.ts';
import { comparedLines, costSection, listOr, recordOf, sideColumns, type ComparedWorker, type NotCompared, type SameAsRecorded, type SideSpend } from './comparison.ts';

/**
 * The finding that holds a candidate, with its severity and its
 * decision, or null when the run has none. `candidates` names every
 * candidate in it, also the ones that a deduplication folded into
 * another of them. So it says whether the finding stands without this
 * one.
 */
export interface CandidateFinding {
  readonly id: string;
  readonly severity: Severity;
  readonly decision: RecordedDecision['decision'] | null;
  readonly candidates: readonly string[];
}

/** A candidate of a sweep and what became of it. One that deduplication folded has the verdict and the finding of the candidate kept in its place. */
export interface SweepCandidate {
  readonly id: string;
  readonly angle: string;
  /**
   * The place that the candidates are matched by: the one the engine
   * located. The engine cannot locate one in a deleted file or past the
   * end of a file, for example. Then `file` is the repository path that
   * the worker's spelling names, and `line` is the worker's own. A file
   * that the repository does not hold keeps the worker's spelling,
   * normalized.
   */
  readonly file: string;
  readonly line: number;
  readonly summary: string;
  readonly detail: string;
  readonly duplicateOf: string | null;
  /** Null when no verifier judged it. */
  readonly verdict: Verdict | null;
  /** Whether every verifier of its group failed, so that the review keeps it as PLAUSIBLE with no verdict. */
  readonly unverified: boolean;
  readonly evidence: string | null;
  readonly finding: CandidateFinding | null;
}

/** What one sweep gave. `folded`, the three counts of `verdicts`, `unverified` and `notJudged` add up to `candidates`. */
export interface SweepFacts {
  readonly candidates: number;
  /** Whether the answer held as many candidates as one answer may, so that the worker may have left others out. */
  readonly limitReached: boolean;
  readonly folded: number;
  readonly verdicts: Readonly<Record<Verdict, number>>;
  readonly unverified: number;
  readonly notJudged: number;
  readonly list: readonly SweepCandidate[];
}

/** Every candidate of a ranked finding: its primary one, its members, and then the ones folded into any of these. The ranking does not hold the folded ones. */
function candidatesOf(review: ReviewState, { id, members }: NonNullable<ReviewState['ranking']>[number]): string[] {
  const ranked = [id, ...members];
  const folded = Object.values(review.candidates).filter(({ duplicateOf }) => duplicateOf !== null && ranked.includes(duplicateOf));
  return [...ranked, ...folded.map((candidate) => candidate.id)];
}

/** The path to match a candidate by, given the file as its worker spelled it. Both sweeps of a comparison must use the same one. */
export type PathOf = (rawFile: string) => string;

/** A candidate of a sweep with what the review made of the one that stands for it. */
function sweepCandidate(review: ReviewState, candidate: CandidateState, pathOf: PathOf): SweepCandidate {
  const kept = candidate.duplicateOf === null ? candidate : review.candidates[candidate.duplicateOf]!;
  const ranked = review.ranking?.find((finding) => finding.id === kept.id || finding.members.includes(kept.id));
  return {
    id: candidate.id,
    angle: candidate.angle,
    file: candidate.file ?? pathOf(candidate.rawFile),
    line: candidate.line ?? candidate.rawLine,
    summary: candidate.summary,
    detail: candidate.detail,
    duplicateOf: candidate.duplicateOf,
    verdict: kept.verdict?.verdict ?? null,
    unverified: kept.unverified,
    evidence: resolutionOf(kept)?.evidence ?? null,
    finding: ranked === undefined ? null : { id: ranked.id, severity: ranked.severity, decision: decisionOf(review, ranked.id)?.decision ?? null, candidates: candidatesOf(review, ranked) },
  };
}

/** The facts of the sweep of a review, in the order of its answer. */
export function sweepFacts(review: ReviewState, pathOf: PathOf): SweepFacts {
  const list = poolCandidates(review, 'sweep-deduplication').map((candidate) => sweepCandidate(review, candidate, pathOf));
  const standing = list.filter(({ duplicateOf }) => duplicateOf === null);
  return {
    candidates: list.length,
    limitReached: list.length >= maxCandidates,
    folded: list.length - standing.length,
    verdicts: recordOf(verdicts, (verdict) => standing.filter((candidate) => candidate.verdict === verdict).length),
    unverified: standing.filter(({ unverified }) => unverified).length,
    notJudged: standing.filter(({ verdict, unverified }) => verdict === null && !unverified).length,
    list,
  };
}

/**
 * How many lines apart two candidates in one file can be and still
 * count as at one place. The value comes from 145 recorded runs, which
 * the author keeps outside the repository. Of the pairs in one file
 * that a deduplication called one defect, 83% were at most 5 lines
 * apart. Of the other pairs in one file, 22% were. At 10 lines it was
 * 89% and 30%.
 */
export const nearLines = 5;

/** The rule that matches the candidates, as the facts and the comparison give it. */
export const placeRule = `Two candidates are at the same place when they name the same file and lines at most ${String(nearLines)} apart.`;

/** A candidate with the ids of the other side's candidates at its place. */
export interface PlaceMatch {
  readonly id: string;
  readonly samePlace: readonly string[];
}

/** The candidates of the two sweeps matched by place. Both sides count their ids from SWEEP-1, so an id says nothing without its side. */
export interface SweepComparison {
  readonly rule: string;
  readonly recorded: readonly PlaceMatch[];
  readonly replayed: readonly PlaceMatch[];
  /** The recorded candidates with no replayed one at their place, and the reverse. */
  readonly recordedWithoutMatch: readonly string[];
  readonly replayedWithoutMatch: readonly string[];
}

const samePlace = (one: SweepCandidate, other: SweepCandidate): boolean => one.file === other.file && Math.abs(one.line - other.line) <= nearLines;

/** Match the candidates of two sweeps by place. A candidate can match none, one or several. */
export function compareSweeps(recorded: readonly SweepCandidate[], replayed: readonly SweepCandidate[]): SweepComparison {
  const matches = (ones: readonly SweepCandidate[], others: readonly SweepCandidate[]): PlaceMatch[] => ones.map((one) => ({ id: one.id, samePlace: others.filter((other) => samePlace(one, other)).map(({ id }) => id) }));
  const without = (side: readonly PlaceMatch[]): string[] => side.filter((match) => match.samePlace.length === 0).map(({ id }) => id);
  const [ofRecorded, ofReplayed] = [matches(recorded, replayed), matches(replayed, recorded)];
  return { rule: placeRule, recorded: ofRecorded, replayed: ofReplayed, recordedWithoutMatch: without(ofRecorded), replayedWithoutMatch: without(ofReplayed) };
}

/** One sweep of the comparison: what gave it, its facts, and what its worker spent. */
export interface SweepSide extends ComparedWorker {
  readonly facts: SweepFacts;
  readonly spend: Spend;
  /** What its checks spent, or null when no worker ran for them or `checksSpendNotKnown` gives a reason. */
  readonly checksSpend: Spend | null;
  /** Why nobody can say what its checks spent, or null when `checksSpend` says it. */
  readonly checksSpendNotKnown: string | null;
}

/** What the comparison says beside the two sweeps. */
export interface SweepNotes {
  readonly same: SameAsRecorded | NotCompared;
  /** Why some recorded candidates have no verdict, severity or decision here, or null. */
  readonly recordedMissing: string | null;
  /** How the new candidates were checked, in sentences, or null when they were not. */
  readonly checks: readonly string[] | null;
  /** Whether these checks were asked for and had not ended when the comparison was written. Then it does not say that they were left out. */
  readonly checksPending: boolean;
}

/** What became of a candidate, in words, or null when nothing judged it. */
function outcomeWords({ duplicateOf, verdict, unverified, finding }: SweepCandidate): string | null {
  const words = [
    ...(duplicateOf === null ? [] : [`folded into ${duplicateOf}`]),
    ...(unverified ? ['unverified'] : verdict === null ? [] : [verdict]),
    ...(finding === null ? [] : [finding.severity, ...(finding.decision === null ? [] : [`decision ${finding.decision}`]), ...(finding.candidates.length === 1 ? [] : [`in one finding with ${finding.candidates.length - 1 === 1 ? 'another candidate' : `${String(finding.candidates.length - 1)} other candidates`}`])]),
  ];
  return words.length === 0 ? null : words.join(', ');
}

/** Why the new candidates have no verdict, when nothing says how they were checked. */
const notCheckedLine = (pending: boolean): string => (pending
  ? 'The replayed candidates had no verdict when this file was written, since their deduplication and their verification had not ended.'
  : 'The replayed candidates were not checked. With `--verify`, they go through the deduplication and the verification of a sweep.');

/** The section on what the checks of each side spent, with the reason for a side whose cost is not known. */
function checksCostLines(recorded: SweepSide, replayed: SweepSide): string[] {
  const spendOfSide = ({ checksSpend, checksSpendNotKnown }: SweepSide): SideSpend => (checksSpendNotKnown === null ? checksSpend : 'not known');
  const reasons = ([['recorded', recorded], ['replayed', replayed]] as const).flatMap(([side, { checksSpendNotKnown }]) => (checksSpendNotKnown === null ? [] : ['', `What the checks of the ${side} candidates spent is not known: ${checksSpendNotKnown}.`]));
  return [...costSection(spendOfSide(recorded), spendOfSide(replayed), 'Cost of the deduplication and the verification after it'), ...reasons];
}

/** The comparison as Markdown: the counts of both sweeps, then the candidates by place. It gives both summaries where there are two, since only a person can say whether they describe one defect. */
export function renderSweepComparison(run: string, recorded: SweepSide, replayed: SweepSide, comparison: SweepComparison, { same, recordedMissing, checks, checksPending }: SweepNotes): string {
  const row = (name: string, read: (facts: SweepFacts) => number | string, checked = true): string[] => [name, String(read(recorded.facts)), checked && checks === null ? 'not checked' : String(read(replayed.facts))];
  const byId = (side: SweepSide): ReadonlyMap<string, SweepCandidate> => new Map(side.facts.list.map((candidate) => [candidate.id, candidate]));
  const [recordedById, replayedById] = [byId(recorded), byId(replayed)];
  const line = (side: 'Recorded' | 'Replayed', id: string): string => {
    const candidate = (side === 'Recorded' ? recordedById : replayedById).get(id)!;
    const outcome = outcomeWords(candidate);
    return `${side} ${id} at ${codeSpan(`${candidate.file}:${String(candidate.line)}`)}${outcome === null ? '' : ` (${outcome})`}: ${inlineText(candidate.summary)}`;
  };
  const matched = comparison.recorded.filter((match) => match.samePlace.length > 0);
  const matchedReplayed = comparison.replayed.filter((match) => match.samePlace.length > 0);
  return `${[
    `# The sweep of run ${run}, replayed`,
    '',
    ...comparedLines(recorded, replayed, same, 'candidates'),
    '',
    '## Candidates',
    '',
    `One answer of a sweep holds at most ${String(maxCandidates)} candidates. A sweep that reached this limit may have left others out.`,
    '',
    ...factsTable(sideColumns, [
      row('Candidates', ({ candidates, limitReached }) => `${String(candidates)}${limitReached ? ', the limit' : ''}`, false),
      row('Folded into another one by the deduplication', (facts) => facts.folded),
      ...verdicts.map((verdict) => row(verdict, (facts) => facts.verdicts[verdict])),
      row('Unverified, since each of their verifiers failed', (facts) => facts.unverified),
      row('With no verdict', (facts) => facts.notJudged),
    ]),
    '',
    ...(recordedMissing === null ? [] : [`Not all is known of the recorded candidates: ${recordedMissing}.`, '']),
    ...(checks ?? [notCheckedLine(checksPending)]),
    '',
    '## The candidates by place',
    '',
    `${placeRule} This is a hint for a person and no proof: two candidates at one place can describe two defects, and two places can show one defect. Read both summaries. Each side counts its ids from SWEEP-1, so the same id on both sides means nothing.`,
    '',
    `### Recorded candidates with no replayed one at their place: ${String(comparison.recordedWithoutMatch.length)}`,
    '',
    ...listOr(comparison.recordedWithoutMatch.map((id) => line('Recorded', id)), 'None.'),
    '',
    `### Replayed candidates with no recorded one at their place: ${String(comparison.replayedWithoutMatch.length)}`,
    '',
    ...listOr(comparison.replayedWithoutMatch.map((id) => line('Replayed', id)), 'None.'),
    '',
    `### Recorded candidates with replayed ones at their place: ${String(matched.length)}`,
    '',
    ...(matched.length === 0 ? ['None.'] : matched.flatMap((match) => [`- ${line('Recorded', match.id)}`, ...match.samePlace.map((id) => `  - ${line('Replayed', id)}`)])),
    '',
    `### Replayed candidates with recorded ones at their place: ${String(matchedReplayed.length)}`,
    '',
    ...listOr(matchedReplayed.map((match) => `Replayed ${match.id}: recorded ${match.samePlace.join(', ')}.`), 'None.'),
    '',
    ...costSection(recorded.spend, replayed.spend, 'Cost of the sweep'),
    '',
    ...checksCostLines(recorded, replayed),
  ].join('\n')}\n`;
}
