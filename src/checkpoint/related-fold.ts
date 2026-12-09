/**
 * The reducers of the events of the related repositories (R15, the section
 * "The events and the fold" of the design of a review that reads related
 * repositories), registered by `fold.ts` beside the review's. Each refuses
 * a history the engine could not have written: an event on a run that
 * skips the phase `related`, an answer of the namer outside its phase or
 * after a failure, commits with no answer before them or for an entry the
 * answer did not accept, a lost tree with no commit or lost twice, and a
 * pair of a citation and its place recorded twice.
 */
import { comparableIdentity, matchesPattern } from '../related/identity.ts';
import { namerUnitKey } from '../review/vocabulary.ts';
import type { RelatedCited, RelatedFailed, RelatedLost, RelatedNamed, RelatedResolved } from './events.ts';
import type { DecodedEvent, FoldDrafts, Reducer } from './fold.ts';
import { answered, invalid, requireReview, requireRunning, requireUnanswered, withReview, type ReviewState, type UnitRef } from './review-fold.ts';
import { entryAt, lostTreeOf, type RelatedState } from './related-state.ts';

/** The namer's one unit. */
export const namerUnit: UnitRef = { phase: 'related', key: namerUnitKey };

/** The run's related part, which a run that skips the phase `related` does not have. */
function requireRelated(review: ReviewState, event: DecodedEvent): RelatedState {
  if (review.related === null) throw invalid(event, `has ${event.kind} on a run that reads no related repository`);
  return review.related;
}

/** The pair of a citation and its place, as one key. */
const citationKey = (citation: RelatedCited['citations'][number]): string => `${citation.text}\0${citation.place.kind}\0${citation.place.id}`;

const relatedNamed: Reducer<RelatedNamed> = (state, payload, event, drafts: FoldDrafts) => {
  const { current, review } = requireReview(state, event);
  const related = requireRelated(review, event);
  requireRunning(review, event, 'related');
  if (related.named !== null) throw invalid(event, 'records the answer of the namer twice');
  if (related.failure !== null) throw invalid(event, 'records an answer of the namer after the namer failed');
  requireUnanswered(review, event, namerUnit);
  const accepted = payload.entries.filter((entry) => entry.state === 'accepted');
  const outside = accepted.find((entry) => !related.permitted.some((pattern) => matchesPattern(pattern, entry.repository)));
  if (outside !== undefined) throw invalid(event, `accepts ${outside.repository}, which no pattern of the permitted list matches`);
  const keys = accepted.map((entry) => `${comparableIdentity(entry.repository)}\0${entry.revision?.kind ?? ''}\0${entry.revision?.name ?? ''}`);
  if (new Set(keys).size !== keys.length) throw invalid(event, 'accepts 2 entries with the same identity and the same revision');
  return withReview(current, { ...review, related: { ...related, named: payload }, units: answered(review, drafts, namerUnit, payload.workerId) }, event);
};

const relatedResolved: Reducer<RelatedResolved> = (state, payload, event) => {
  const { current, review } = requireReview(state, event);
  const related = requireRelated(review, event);
  requireRunning(review, event, 'related');
  if (related.named === null) throw invalid(event, 'records the commits of the related repositories before the answer of the namer');
  if (related.resolved !== null) throw invalid(event, 'records the commits of the related repositories twice');
  const accepted = related.named.entries.flatMap((entry, index) => (entry.state === 'accepted' ? [index + 1] : []));
  for (const resolution of payload.entries) {
    if (entryAt(related, resolution.place)?.state !== 'accepted') throw invalid(event, `resolves entry ${String(resolution.place)}, which the answer of the namer did not accept`);
  }
  const missing = accepted.filter((place) => !payload.entries.some((resolution) => resolution.place === place));
  if (missing.length > 0) throw invalid(event, `leaves the accepted entr${missing.length === 1 ? 'y' : 'ies'} ${missing.join(', ')} with no commit and no cause`);
  const fetched = payload.fetches.find((fetch) => !payload.entries.some((resolution) => resolution.place === fetch.place));
  if (fetched !== undefined) throw invalid(event, `fetches for entry ${String(fetched.place)}, which it does not resolve`);
  return withReview(current, { ...review, related: { ...related, resolved: payload } }, event);
};

const relatedFailed: Reducer<RelatedFailed> = (state, payload, event) => {
  const { current, review } = requireReview(state, event);
  const related = requireRelated(review, event);
  requireRunning(review, event, 'related');
  if (related.named !== null) throw invalid(event, 'records that the namer failed after its answer');
  if (related.failure !== null) throw invalid(event, 'records that the namer failed twice');
  return withReview(current, { ...review, related: { ...related, failure: payload.reason } }, event);
};

const relatedLost: Reducer<RelatedLost> = (state, payload, event) => {
  const { current, review } = requireReview(state, event);
  const related = requireRelated(review, event);
  if (related.resolved === null) throw invalid(event, 'loses a related tree before the commits are recorded');
  for (const lost of payload.entries) {
    const resolution = related.resolved.entries.find((entry) => entry.place === lost.place);
    if (resolution === undefined || resolution.commit === null || resolution.cause !== null) throw invalid(event, `loses the tree of entry ${String(lost.place)}, which has no tree`);
    if (lostTreeOf(related, lost.place) !== undefined) throw invalid(event, `loses the tree of entry ${String(lost.place)} twice`);
  }
  const trees = payload.entries.map((lost) => ({ place: lost.place, phase: payload.phase, detail: lost.detail, sequence: event.sequence }));
  return withReview(current, { ...review, related: { ...related, lost: [...related.lost, ...trees] } }, event);
};

const relatedCited: Reducer<RelatedCited> = (state, payload, event) => {
  const { current, review } = requireReview(state, event);
  const related = requireRelated(review, event);
  const recorded = new Set(related.citations.map(citationKey));
  for (const citation of payload.citations) {
    const key = citationKey(citation);
    if (recorded.has(key)) throw invalid(event, `checks the citation ${citation.text} in ${citation.place.kind} ${citation.place.id} twice`);
    recorded.add(key);
  }
  return withReview(current, { ...review, related: { ...related, citations: [...related.citations, ...payload.citations] } }, event);
};

/** The reducers of the related repositories, registered by `fold.ts` beside the review's. */
export const relatedReducers = {
  'related.named@1': relatedNamed,
  'related.resolved@1': relatedResolved,
  'related.failed@1': relatedFailed,
  'related.lost@1': relatedLost,
  'related.cited@1': relatedCited,
} as const;
