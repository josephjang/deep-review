// A run whose searches return as many candidates as a test asks for, for
// the tests of a search at its limit (R1, R2 of a search at its limit).
import type { RunState } from '../../src/checkpoint/fold.ts';
import { maxCandidates } from '../../src/review/schemas.ts';
import { angles, sweepIdPrefix, type Angle, type Search } from '../../src/review/vocabulary.ts';
import { candidate, rewritten, type History } from './review-history.ts';

/** The search that an event of candidates records: the sweep, or the angle of its unit. */
const searchOf = (payload: Record<string, unknown>): Search => (payload.phase === 'sweep' ? sweepIdPrefix : (payload.key as Angle));

/**
 * The history with the candidates of each search in `counts` filled up to
 * its number. The deduplication merges each one that this adds into a
 * candidate of the history, so the findings stay the same. One that the
 * sweep adds names the angle `DESIGN`.
 */
export function withCandidates(history: History, counts: Readonly<Partial<Record<Search, number>>>): History {
  const added: Record<'deduplication' | 'sweep-deduplication', string[]> = { deduplication: [], 'sweep-deduplication': [] };
  return rewritten(history, (kind, payload) => {
    if (kind === 'candidates.recorded') {
      const search = searchOf(payload);
      const recorded = payload.candidates as Record<string, unknown>[];
      const more = Array.from({ length: Math.max(0, (counts[search] ?? 0) - recorded.length) }, (_, index) => candidate(`${search}-${String(recorded.length + index + 1)}`, search === sweepIdPrefix ? 'DESIGN' : search));
      added[search === sweepIdPrefix ? 'sweep-deduplication' : 'deduplication'].push(...more.map((entry) => entry.id as string));
      return { ...payload, candidates: [...recorded, ...more] };
    }
    if (kind === 'deduplication.recorded') {
      const groups = payload.groups as { readonly members: string[]; readonly keep: string; readonly reason: string }[];
      const more = added[payload.phase as keyof typeof added];
      if (more.length === 0) return undefined;
      const [first = { members: ['SWEEP-2'], keep: 'SWEEP-2', reason: 'one defect at one line' }, ...others] = groups;
      return { ...payload, groups: [{ ...first, members: [...first.members, ...more] }, ...others] };
    }
    return undefined;
  });
}

/** The state with the findings, the checks and the gaps of a run in which each search ran and a verifier examined each candidate: no angle failed, and no group is without a verifier. */
export function withNoOtherGap(state: RunState): RunState {
  const review = state.review!;
  const units = { ...review.units.finders, FOOTGUNS: { ...review.units.finders.RIPPLE! } };
  return { ...state, review: { ...review, anglesNotRun: {}, unverifiedGroups: { verification: {}, 'sweep-verification': {} }, units: { ...review.units, finders: units } } };
}

/** The 5 searches of the largest recorded case: the first search, 3 finders and the sweep. */
export const fiveSearches: readonly Search[] = ['SCAN', 'RIPPLE', 'DESIGN', 'ALTITUDE', sweepIdPrefix];

/** Each of `searches` at the limit. */
export const atLimit = (searches: readonly Search[]): Partial<Record<Search, number>> => Object.fromEntries(searches.map((search) => [search, maxCandidates]));

/**
 * The state of `history` with each of `searches` at the limit. The finder
 * of FOOTGUNS fails in each history here, so no event has its candidates.
 * When `searches` has it, the state is that of `withNoOtherGap`, in which
 * this finder answered, with its candidates as copies of one of RIPPLE.
 */
export function limitedState(history: History, searches: readonly Search[]): RunState {
  const state = withCandidates(history, atLimit(searches)).fold();
  if (!searches.includes('FOOTGUNS')) return state;
  const ran = withNoOtherGap(state);
  const review = ran.review!;
  const copies = Array.from({ length: maxCandidates }, (_, index) => ({ ...review.candidates['RIPPLE-1']!, id: `FOOTGUNS-${String(index + 1)}`, angle: 'FOOTGUNS' as const }));
  return { ...ran, review: { ...review, candidates: { ...review.candidates, ...Object.fromEntries(copies.map((copy) => [copy.id, copy])) } } };
}

/** Each search, so a test reads each name. */
export const everySearch: readonly Search[] = [...angles, sweepIdPrefix];
