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
import { hasWildcard, matchesPattern } from '../related/identity.ts';
import { unitLabel } from '../review/labels.ts';
import { namerUnitKey } from '../review/vocabulary.ts';
import { InvalidHistoryError } from './errors.ts';
import type { RelatedCited, RelatedContext, RelatedFailed, RelatedLost, RelatedNamed, RelatedResolved, WorkerLaunch } from './events.ts';
import type { DecodedEvent, FoldDrafts, Reducer } from './fold.ts';
import { answered, invalid, requireReview, requireRunning, requireUnanswered, withReview, type ReviewState, type UnitRef } from './review-fold.ts';
import { citationPairKey, documentOf, hasDocuments, sameTarget, entryAt, lostTreeOf, type RelatedState } from './related-state.ts';

/** The namer's one unit. */
export const namerUnit: UnitRef = { phase: 'related', key: namerUnitKey };

/** Bind a namer launch to its prepared attempt; legacy runs keep their launch behavior. */
export function withNamerLaunch(review: ReviewState | null, launch: WorkerLaunch, event: DecodedEvent): ReviewState | null {
  const related = review?.related;
  if (review && related && related.requested.length > 0 && launch.label === unitLabel('namer', namerUnit.phase, namerUnit.key)) {
    if (review.phases.related.status !== 'running' || related.context.length !== related.requested.length || related.named !== null || related.failure !== null) {
      throw new InvalidHistoryError(`Run ${event.runId} launches the namer outside the prepared, unanswered related phase at sequence ${String(event.sequence)}`);
    }
    return { ...review, related: { ...related, namerId: launch.workerId } };
  }
  return review;
}

/** The run's related part, which a run that skips the phase `related` does not have. */
function requireRelated(review: ReviewState, event: DecodedEvent): RelatedState {
  if (review.related === null) throw invalid(event, `has ${event.kind} on a run that reads no related repository`);
  return review.related;
}

const prepared: Reducer<RelatedContext> = (state, payload, event) => {
  const { current, review } = requireReview(state, event);
  const related = requireRelated(review, event);
  requireRunning(review, event, 'related');
  const next = related.context.length;
  if (related.namerId !== null || related.named !== null || related.failure !== null || payload.position !== next + 1 || payload.repository !== related.requested[next]) {
    throw invalid(event, 'records a late or out-of-order context repository');
  }
  return withReview(current, { ...review, related: { ...related, context: [...related.context, payload] } }, event);
};

const relatedNamed: Reducer<RelatedNamed> = (state, payload, event, drafts: FoldDrafts) => {
  const { current, review } = requireReview(state, event);
  const related = requireRelated(review, event);
  requireRunning(review, event, 'related');
  if (related.named !== null) throw invalid(event, 'records the answer of the namer twice');
  if (related.failure !== null) throw invalid(event, 'records an answer of the namer after the namer failed');
  requireUnanswered(review, event, namerUnit);
  if (related.context.length !== related.requested.length || event.version !== (hasDocuments(related) ? 2 : 1)) throw invalid(event, 'answer does not match the prepared documents');
  if (related.requested.length > 0) {
    const worker = current.workers[payload.workerId];
    if (payload.workerId !== related.namerId || worker?.status !== 'finished' || worker.finish.outcome !== 'completed') throw invalid(event, 'answer requires the completed namer of this attempt');
  }
  for (const entry of payload.entries) {
    if (entry.source.kind !== 'context') continue;
    if (entry.found !== null) throw invalid(event, 'a policy is never a file of the change');
    if (entry.state === 'accepted' && (!documentOf(related, entry.source.document) || !related.permitted.some((pattern) => !hasWildcard(pattern) && matchesPattern(pattern, entry.repository)))) throw invalid(event, 'accepts a policy without a known document and an exact target permission');
  }
  const accepted = payload.entries.filter((entry) => entry.state === 'accepted');
  const outside = accepted.find((entry) => !related.permitted.some((pattern) => matchesPattern(pattern, entry.repository)));
  if (outside !== undefined) throw invalid(event, `accepts ${outside.repository}, which no pattern of the permitted list matches`);
  if (accepted.some((entry, i) => accepted.slice(0, i).some((other) => sameTarget(entry, other)))) throw invalid(event, 'accepts 2 entries with the same identity and the same revision');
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
  if (related.context.length !== related.requested.length) throw invalid(event, 'namer failed before preparation');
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
  const recorded = new Set(related.citations.map(citationPairKey));
  for (const citation of payload.citations) {
    const key = citationPairKey(citation);
    if (recorded.has(key)) throw invalid(event, `checks the citation ${citation.text} in ${citation.place.kind} ${citation.place.id} twice`);
    recorded.add(key);
  }
  return withReview(current, { ...review, related: { ...related, citations: [...related.citations, ...payload.citations] } }, event);
};

/** The reducers of the related repositories, registered by `fold.ts` beside the review's. */
export const relatedReducers = {
  'related.context@1': prepared,
  'related.named@2': relatedNamed,
  'related.named@1': relatedNamed,
  'related.resolved@1': relatedResolved,
  'related.failed@1': relatedFailed,
  'related.lost@1': relatedLost,
  'related.cited@1': relatedCited,
} as const;
