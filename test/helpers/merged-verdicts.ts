// A run whose merged finding has candidates of given verdicts, for the
// tests of what each surface shows of a finding that is confirmed in part
// (the unconfirmed part of a merged finding): RIPPLE-1 at `src/a.ts:4` is
// the primary candidate of finding 1, and SWEEP-2 at `src/a.ts:7` the one
// merged into it. The verdicts go over the folded state, since the
// histories here leave SWEEP-2 with no verifier.
import type { RunState } from '../../src/checkpoint/fold.ts';
import type { CandidateState } from '../../src/checkpoint/review-fold.ts';
import type { Angle, PublishForm } from '../../src/review/vocabulary.ts';
import { korean } from './pull-request-review.ts';
import { assessorAnswers, originDecisions, withForm, withMergedConfirmed, withMinorSettings, withOwners, worstCaseLimitsPullRequest } from './review-history.ts';

/** What verification gave a candidate: a CONFIRMED verdict; a PLAUSIBLE one for a fact, for a choice, or with no kind of its reason; or no verifier. */
export type CandidateVerdict = 'confirmed' | 'fact' | 'choice' | 'no-kind' | 'unexamined';

/** The input that each candidate is about, in words, so a test sees whose text a review gives: a review names no candidate by its id. */
const inputs: Readonly<Record<string, string>> = { 'RIPPLE-1': 'an empty file', 'SWEEP-2': 'a missing file', 'SWEEP-3': 'a locked file' };

/** What the finder of a candidate says, and the reason of its PLAUSIBLE verdict. */
export const summaryOf = (id: string): string => `parse() crashes on ${inputs[id]!}`;
export const factOf = (id: string): string => `whether a caller passes ${inputs[id]!} is not settled here`;
export const choiceOf = (id: string): string => `the guard for ${inputs[id]!} goes in parse() or in its caller`;

/** The evidence of a verdict, in the words of its candidate too. */
export const evidenceOf = (id: string, given: CandidateVerdict): string => (given === 'no-kind' ? `Nobody ran ${inputs[id]!}` : `line 4 reads ${inputs[id]!}`);

function verdictOf(id: string, given: CandidateVerdict): Pick<CandidateState, 'verdict' | 'unverified'> {
  if (given === 'unexamined') return { verdict: null, unverified: true };
  const unconfirmed = given === 'fact' ? { kind: 'fact' as const, text: factOf(id) } : given === 'choice' ? { kind: 'choice' as const, text: choiceOf(id) } : null;
  return { verdict: { verdict: given === 'confirmed' ? 'CONFIRMED' : 'PLAUSIBLE', evidence: evidenceOf(id, given), basis: given === 'no-kind' ? null : 'traced', runs: [], unconfirmed, authorChoice: null }, unverified: false };
}

/** The run of `state` with the verdicts given, by the id of the candidate, each candidate in its own words. */
export function withVerdicts(state: RunState, verdicts: Readonly<Record<string, CandidateVerdict>>): RunState {
  const review = state.review!;
  const changed = Object.entries(verdicts).map(([id, given]) => [id, { ...review.candidates[id]!, summary: summaryOf(id), ...verdictOf(id, given) }] as const);
  return { ...state, review: { ...review, candidates: { ...review.candidates, ...Object.fromEntries(changed) } } };
}

/** The run of `state` whose candidate `id` came from `angle`, which says how a PLAUSIBLE verdict with no kind is read. */
export function withAngle(state: RunState, id: string, angle: Angle): RunState {
  const review = state.review!;
  return { ...state, review: { ...review, candidates: { ...review.candidates, [id]: { ...review.candidates[id]!, angle } } } };
}

/** The run of `state` whose finding 1 has one more candidate, SWEEP-3 at `src/a.ts:9`, with the verdict given. */
export function withThirdCandidate(state: RunState, given: CandidateVerdict): RunState {
  const review = state.review!;
  const third = { ...review.candidates['SWEEP-2']!, id: 'SWEEP-3', line: 9, rawLine: 9 };
  const ranking = review.ranking!.map((finding) => (finding.id === 'RIPPLE-1' ? { ...finding, members: [...finding.members, 'SWEEP-3'] } : finding));
  return withVerdicts({ ...state, review: { ...review, ranking, candidates: { ...review.candidates, 'SWEEP-3': third } } }, { 'SWEEP-3': given });
}

/** The run of `state` whose finding 1 is RIPPLE-1 alone, with nothing merged into it. */
export function withNothingMerged(state: RunState): RunState {
  const review = state.review!;
  return { ...state, review: { ...review, ranking: review.ranking!.map((finding) => (finding.id === 'RIPPLE-1' ? { ...finding, members: [] } : finding)) } };
}

/** A read-only run of a pull request that records `form` and `language`, to its report: RIPPLE-1 a major fix, or as `decided` says, and SWEEP-1, minor and not merged, left as is. */
export function mergedRun(form: PublishForm = 'report', language: 'en' | 'ko' = 'en', decided = originDecisions): RunState {
  const history = withForm(withOwners(withMinorSettings(withMergedConfirmed(worstCaseLimitsPullRequest('clean', assessorAnswers(), decided))), []), form);
  return (language === 'ko' ? korean(history) : history).fold();
}
