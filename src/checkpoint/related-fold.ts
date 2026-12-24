/**
 * The reducers of the events of the related repositories (R15, the section
 * "The events and the fold" of the design of a review that reads related
 * repositories), registered by `fold.ts` beside the review's. Each refuses
 * a history the engine could not have written: an event on a run that
 * skips the phase `related`, an answer of the namer outside its phase or
 * after a failure, the readers of a review with no entry that waits for
 * them or with an accepted entry that nothing in the record permits,
 * commits with no answer before them, while an entry waits or for an entry
 * the answer did not accept, a lost tree with no commit or lost twice, and
 * a pair of a citation and its place recorded twice.
 */
import { comparableIdentity, hasWildcard, matchesPattern, pullRequestIdentity } from '../related/identity.ts';
import { readerCondition, type VisibilityOf } from '../related/readers.ts';
import { unitLabel } from '../review/labels.ts';
import { namerUnitKey } from '../review/vocabulary.ts';
import { InvalidHistoryError } from './errors.ts';
import { relatedLimitsV1, type RelatedCited, type RelatedContext, type RelatedEntry, type RelatedFailed, type RelatedLost, type RelatedNamed, type RelatedReaders, type RelatedResolved, type WorkerLaunch } from './events.ts';
import type { DecodedEvent, FoldDrafts, Reducer, RunState } from './fold.ts';
import { answered, invalid, requireReview, requireRunning, requireUnanswered, withReview, type ReviewState, type UnitRef } from './review-fold.ts';
import { citationPairKey, documentOf, sameTarget, entryAt, listPermission, lostTreeOf, namedVersion, ownerPermission, resolvedVersion, waitsForReaders, type RelatedState } from './related-state.ts';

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

/** The identity of the repository of the pull request of a run, or null in a run of no pull request. */
const reviewedOf = (current: RunState): string | null => {
  const pullRequest = current.scope?.pullRequest ?? null;
  return pullRequest === null ? null : pullRequestIdentity(pullRequest);
};

/**
 * Whether the permitted list lets the run accept an entry. A run whose
 * answer is recorded at version 3, the only one with `related.readers`,
 * follows `listPermission`, the rule of the check of the answer. A run of
 * an older engine, whose rule for a wildcard pattern was different, takes
 * a pattern that matches the entry, with no wildcard character for a quote
 * from a context document.
 */
function listAccepts(related: RelatedState, entry: RelatedEntry): boolean {
  if (namedVersion(related) === 3) {
    const listed = listPermission(related.permitted, entry);
    return listed === 'exact' || listed === 'wildcard';
  }
  return related.permitted.some((pattern) => (entry.source.kind !== 'context' || !hasWildcard(pattern)) && matchesPattern(pattern, entry.repository));
}

/** Whether a listed owner lets the run accept an entry (R3 to R5 of the related repositories of a listed owner): when `ownerPermission`, the rule of the check of the answer, permits it, or when it waits and the visibilities of the record make the reader condition true. */
function ownerAccepts(related: RelatedState, entry: RelatedEntry, reviewed: string | null, visibilityOf: VisibilityOf): boolean {
  const permission = ownerPermission(related, reviewed, entry.repository);
  if (permission === 'permitted') return true;
  if (permission !== 'waits' || reviewed === null) return false;
  const condition = readerCondition(entry.repository, reviewed, visibilityOf);
  return condition.kind === 'decided' && condition.holds;
}

/** Refuse 2 accepted entries of one target. */
function requireDistinctTargets(accepted: readonly RelatedEntry[], event: DecodedEvent): void {
  if (accepted.some((entry, i) => accepted.slice(0, i).some((other) => sameTarget(entry, other)))) throw invalid(event, 'accepts 2 entries with the same identity and the same revision');
}

const relatedNamed: Reducer<RelatedNamed> = (state, payload, event, drafts: FoldDrafts) => {
  const { current, review } = requireReview(state, event);
  const related = requireRelated(review, event);
  requireRunning(review, event, 'related');
  if (related.named !== null) throw invalid(event, 'records the answer of the namer twice');
  if (related.failure !== null) throw invalid(event, 'records an answer of the namer after the namer failed');
  requireUnanswered(review, event, namerUnit);
  if (event.version !== namedVersion(related)) throw invalid(event, `records the answer of the namer at version ${String(event.version)} in a run ${related.owners.length > 0 ? 'whose owner list has a value, which records' : 'that records'} it at version ${String(namedVersion(related))}`);
  if (related.context.length !== related.requested.length) throw invalid(event, 'answer does not match the prepared documents');
  if (related.requested.length > 0) {
    const worker = current.workers[payload.workerId];
    if (payload.workerId !== related.namerId || worker?.status !== 'finished' || worker.finish.outcome !== 'completed') throw invalid(event, 'answer requires the completed namer of this attempt');
  }
  // Code records this answer before it asks GitHub, so no visibility can permit an entry yet (R9 of the related repositories of a listed owner).
  const permits = (entry: RelatedEntry): boolean => listAccepts(related, entry) || ownerAccepts(related, entry, reviewedOf(current), () => undefined);
  for (const entry of payload.entries) {
    if (entry.source.kind !== 'context') continue;
    if (entry.found !== null) throw invalid(event, 'a policy is never a file of the change');
    if (entry.state === 'waits' && !documentOf(related, entry.source.document)) throw invalid(event, 'keeps a policy without a known document waiting');
    if (entry.state === 'accepted' && (!documentOf(related, entry.source.document) || !permits(entry))) throw invalid(event, 'accepts a policy without a known document and an exact target permission');
  }
  const accepted = payload.entries.filter((entry) => entry.state === 'accepted');
  const outside = accepted.find((entry) => !permits(entry));
  if (outside !== undefined) throw invalid(event, `accepts ${outside.repository}, which ${related.owners.length === 0 ? 'no pattern of the permitted list matches' : 'neither the permitted list nor a listed owner permits without an answer of GitHub'}`);
  requireDistinctTargets(accepted, event);
  return withReview(current, { ...review, related: { ...related, named: payload }, units: answered(review, drafts, namerUnit, payload.workerId) }, event);
};

/**
 * What GitHub answered about the readers of the review (R4, R9 of the
 * related repositories of a listed owner). The last state of each entry
 * that waited goes into the entries of the answer, so each reader of the
 * entries reads one list, and the payload stays beside them.
 */
const relatedReaders: Reducer<RelatedReaders> = (state, payload, event) => {
  const { current, review } = requireReview(state, event);
  const related = requireRelated(review, event);
  requireRunning(review, event, 'related');
  if (related.named === null) throw invalid(event, 'records the readers of the related repositories before the answer of the namer');
  if (related.readers !== null) throw invalid(event, 'records the readers of the related repositories twice');
  if (related.resolved !== null) throw invalid(event, 'records the readers of the related repositories after their commits');
  if (!waitsForReaders(related)) throw invalid(event, 'records the readers of the related repositories with no entry that waits');
  for (const settled of payload.entries) {
    if (entryAt(related, settled.place)?.state !== 'waits') throw invalid(event, `gives a last state to entry ${String(settled.place)}, which does not wait`);
  }
  const lastStates = new Map(payload.entries.map((settled) => [settled.place, settled.state]));
  const left = related.named.entries.flatMap((entry, index) => (entry.state === 'waits' && !lastStates.has(index + 1) ? [index + 1] : []));
  if (left.length > 0) throw invalid(event, `leaves the entr${left.length === 1 ? 'y' : 'ies'} ${left.join(', ')} that wait${left.length === 1 ? 's' : ''} with no last state`);
  const visibilities = new Map(payload.repositories.map((answer) => [comparableIdentity(answer.repository), answer.visibility]));
  const reviewed = reviewedOf(current);
  const entries = related.named.entries.map((entry, index) => {
    const last = lastStates.get(index + 1);
    return last === undefined ? entry : { ...entry, state: last };
  });
  for (const { place, state: last } of payload.entries) {
    const entry = entries[place - 1]!;
    if (last === 'accepted' && !listAccepts(related, entry) && !ownerAccepts(related, entry, reviewed, (identity) => visibilities.get(comparableIdentity(identity)))) {
      throw invalid(event, `accepts ${entry.repository}, which neither the permitted list nor a listed owner with its recorded visibility permits`);
    }
  }
  const accepted = entries.filter((entry) => entry.state === 'accepted');
  requireDistinctTargets(accepted, event);
  if (accepted.length > relatedLimitsV1.read) throw invalid(event, `accepts ${String(accepted.length)} entries with the answer of the namer, over the limit of ${String(relatedLimitsV1.read)}`);
  return withReview(current, { ...review, related: { ...related, named: { ...related.named, entries }, readers: payload } }, event);
};

const relatedResolved: Reducer<RelatedResolved> = (state, payload, event) => {
  const { current, review } = requireReview(state, event);
  const related = requireRelated(review, event);
  requireRunning(review, event, 'related');
  if (related.named === null) throw invalid(event, 'records the commits of the related repositories before the answer of the namer');
  if (related.resolved !== null) throw invalid(event, 'records the commits of the related repositories twice');
  if (waitsForReaders(related)) throw invalid(event, 'records the commits of the related repositories while an entry waits for its last state');
  if (event.version !== resolvedVersion(related)) throw invalid(event, `records the commits of the related repositories at version ${String(event.version)} in a run that records them at version ${String(resolvedVersion(related))}`);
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
  'related.named@3': relatedNamed,
  'related.named@2': relatedNamed,
  'related.named@1': relatedNamed,
  'related.readers@1': relatedReaders,
  'related.resolved@2': relatedResolved,
  'related.resolved@1': relatedResolved,
  'related.failed@1': relatedFailed,
  'related.lost@1': relatedLost,
  'related.cited@1': relatedCited,
  'related.cited@2': relatedCited,
} as const;
