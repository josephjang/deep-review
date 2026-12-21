/**
 * The related repositories of a run as the fold holds them (R15, the
 * section "The events and the fold" of the design of a review that reads
 * related repositories), and the readers of that state. A run that skips
 * the phase `related` has none, so every reader here takes the state of a
 * run that has the phase.
 */
import { sameIdentity, normalRevision } from '../related/identity.ts';
import type { RelatedContext, RelatedCited, RelatedEntry, RelatedNamed, RelatedResolution, RelatedResolved } from './events.ts';
import type { Phase } from '../review/vocabulary.ts';

/** A tree a later invocation could not make again (R17): the entry, the phase of the next worker, the detail, and the sequence of the event, before which every worker had the tree. */
export interface LostTree {
  readonly place: number;
  readonly phase: Phase;
  readonly detail: string;
  readonly sequence: number;
}

/** The related part of a run that has the phase `related`. */
export interface RelatedState {
  /** The permitted list as the run recorded it. It is empty only in a run whose owner list has a value (R2 of the related repositories of a listed owner). */
  readonly permitted: readonly string[];
  /** The owner list as the run recorded it, empty for a run recorded before the list existed (R1, R15 of the related repositories of a listed owner). */
  readonly owners: readonly string[];
  readonly requested: readonly string[];
  readonly context: readonly RelatedContext[];
  readonly namerId: string | null;
  /** The answer of the namer and its check, or null until `related.named`. */
  readonly named: RelatedNamed | null;
  /** The commits of the accepted entries, or null until `related.resolved@1`. */
  readonly resolved: RelatedResolved | null;
  /** Why the namer failed 2 times, or null. */
  readonly failure: string | null;
  /** Each tree a later invocation lost, in the order of the record. */
  readonly lost: readonly LostTree[];
  /** Each checked citation, in the order of the record. */
  readonly citations: RelatedCited['citations'];
}

/** The empty related part of a run configured with a permitted list, an owner list or the two. */
export const emptyRelatedState = (permitted: readonly string[], requested: readonly string[] = [], owners: readonly string[] = []): RelatedState => ({ permitted, owners, requested, context: [], namerId: null, named: null, resolved: null, failure: null, lost: [], citations: [] });

/**
 * The pair of a citation and its place as one key: the same citation at
 * the same place. The check of citations skips a pair an earlier record
 * holds by it, and the fold refuses a pair recorded twice by it, so the
 * two cannot disagree.
 */
export const citationPairKey = (citation: Pick<RelatedCited['citations'][number], 'text' | 'place'>): string => JSON.stringify([citation.text, citation.place.kind, citation.place.id]);

/** An accepted entry with its place in the answer from 1 and what the step that finds and gets the commits gave it. */
export interface RelatedTree {
  readonly place: number;
  readonly entry: RelatedEntry;
  readonly resolution: RelatedResolution;
}

/** The entry at a place from 1, or undefined. */
export const entryAt = (related: Pick<RelatedState, 'named'>, place: number): RelatedEntry | undefined => related.named?.entries[place - 1];

/** Each accepted entry with its resolution, in the order of the answer; none before `related.resolved@1`. */
export function resolvedEntries(related: Pick<RelatedState, 'named' | 'resolved'>): RelatedTree[] {
  if (related.named === null || related.resolved === null) return [];
  return related.resolved.entries.flatMap((resolution) => {
    const entry = entryAt(related, resolution.place);
    return entry === undefined ? [] : [{ place: resolution.place, entry, resolution }];
  });
}

/** The lost tree of an entry, or undefined for a tree no invocation lost. */
export const lostTreeOf = (related: Pick<RelatedState, 'lost'>, place: number): LostTree | undefined => related.lost.find((lost) => lost.place === place);

/** Each accepted entry with a commit and no cause, so code wrote its files at some time, a tree a later invocation lost included. */
const writtenTrees = (related: Pick<RelatedState, 'named' | 'resolved'>): RelatedTree[] => resolvedEntries(related).filter(({ resolution }) => resolution.commit !== null && resolution.cause === null);

/**
 * The related trees of a run: each accepted entry with a commit and no
 * cause, so code wrote its files. `before`, a sequence, keeps a tree a
 * later invocation lost after it, at a greater sequence, as a worker that
 * started before `related.lost@1` had it (R17); a tree lost at that very
 * sequence is left out, as is any lost tree when no sequence is given.
 */
export function relatedTrees(related: Pick<RelatedState, 'named' | 'resolved' | 'lost'>, before?: number): RelatedTree[] {
  return writtenTrees(related).filter(({ place }) => {
    const lost = lostTreeOf(related, place);
    return lost === undefined || (before !== undefined && before < lost.sequence);
  });
}

/**
 * The related trees some worker of the run had: each tree of
 * `relatedTrees`, and each tree a later invocation lost, which the workers
 * before the loss read and cited (R17). The report, its JSON form, the
 * check of a citation and the review on a pull request show these.
 */
export const treesAnyWorkerHad = (related: Pick<RelatedState, 'named' | 'resolved'>): RelatedTree[] => writtenTrees(related);

/**
 * Whether the commit of a tree is unconfirmed (R7): the commit of a full
 * commit name of the text or of a pull request, which code did not
 * confirm that a branch or a tag of the repository contains.
 */
export const isUnconfirmed = (tree: Pick<RelatedTree, 'entry' | 'resolution'>): boolean => tree.resolution.by === 'text' || tree.entry.revision?.kind === 'pull-request';

/** Whether a local clone gave the commit of a branch, a tag or the default branch because the remote did not answer (R9 case 3). */
export const fromLocalFallback = (tree: Pick<RelatedTree, 'entry' | 'resolution'>): boolean => tree.resolution.by === 'local' && (tree.entry.revision === null || tree.entry.revision.kind === 'branch' || tree.entry.revision.kind === 'tag');

export const hasDocuments = (state: RelatedState): boolean => state.context.some((result) => result.documents.length > 0);

export function contextDocuments(state: RelatedState) {
  return state.context.flatMap((result) => {
    if (result.cause !== null) return [];
    const { repository, commit, position, documents } = result;
    return documents.map(({ path, blob }, index) => ({
      document: `C${String(position)}D${String(index + 1)}`, repository, commit, path, blob,
    }));
  });
}

export const documentOf = (state: RelatedState, number: string | null) => contextDocuments(state).find((doc) => doc.document === number);

export function sameTarget(a: Pick<RelatedEntry, 'repository' | 'revision'>, b: Pick<RelatedEntry, 'repository' | 'revision'>): boolean {
  if (!sameIdentity(a.repository, b.repository)) return false;
  if (a.revision === null || b.revision === null) return a.revision === b.revision;
  return a.revision.kind === b.revision.kind && normalRevision(a.revision).name === normalRevision(b.revision).name;
}

/** Keep the original places even when a separate base quote covers a request. */
export function rejectedEntries(state: RelatedState) {
  const entries = state.named?.entries ?? [];
  return entries.flatMap((entry, index) => {
    if (entry.state === 'accepted') return [];
    if (entry.state === 'needs-exact' && entries.some((other) => other.state === 'accepted' && sameTarget(entry, other))) return [];
    return [{ place: index + 1, entry, cause: entry.state }];
  });
}
