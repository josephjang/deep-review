/**
 * The related repositories of a run as the fold holds them (R15, the
 * section "The events and the fold" of the design of a review that reads
 * related repositories), and the readers of that state. A run that skips
 * the phase `related` has none, so every reader here takes the state of a
 * run that has the phase.
 */
import { hasWildcard, hostOf, matchesPattern, namesRepository, normalRevision, ownerListed, parseIdentity, sameIdentity } from '../related/identity.ts';
import type { RelatedContext, RelatedCited, RelatedEntry, RelatedNamed, RelatedReaders, RelatedResolution, RelatedResolved } from './events.ts';
import type { NamedCause, Phase, RelatedPermission } from '../review/vocabulary.ts';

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
  /** The answer of the namer and its check, or null until `related.named`. Once `related.readers` is recorded, each entry that waited has its last state here (R9 of the related repositories of a listed owner). */
  readonly named: RelatedNamed | null;
  /** What GitHub answered about the readers of the review and the last state of each entry that waited, as recorded; null until `related.readers`, and in a run with no entry that waits. */
  readonly readers: RelatedReaders | null;
  /** The commits of the accepted entries, or null until `related.resolved`. */
  readonly resolved: RelatedResolved | null;
  /** Why the namer failed 2 times, or null. */
  readonly failure: string | null;
  /** Each tree a later invocation lost, in the order of the record. */
  readonly lost: readonly LostTree[];
  /** Each checked citation, in the order of the record. */
  readonly citations: RelatedCited['citations'];
}

/** The empty related part of a run configured with a permitted list, an owner list or the two. */
export const emptyRelatedState = (permitted: readonly string[], requested: readonly string[] = [], owners: readonly string[] = []): RelatedState => ({ permitted, owners, requested, context: [], namerId: null, named: null, readers: null, resolved: null, failure: null, lost: [], citations: [] });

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

/**
 * The version that `related.named` is recorded at (TD3 of the related
 * repositories of a listed owner): 3 in a run whose owner list has a value,
 * the only run with an entry that waits or that has the cause
 * `not-confirmed`; else 2 in a run with context documents, and 1 in each
 * other run. The engine writes this version, and the fold requires it.
 */
export const namedVersion = (state: RelatedState): 1 | 2 | 3 => (state.owners.length > 0 ? 3 : hasDocuments(state) ? 2 : 1);

/** The version that `related.resolved` is recorded at: 2 in a run whose owner list has a value, the only run in which GitHub confirms a commit (TD10 of the related repositories of a listed owner), else 1. */
export const resolvedVersion = (state: Pick<RelatedState, 'owners'>): 1 | 2 => (state.owners.length > 0 ? 2 : 1);

/** Whether an entry of the answer still waits for its last state, which `related.readers` gives. */
export const waitsForReaders = (state: Pick<RelatedState, 'named'>): boolean => state.named?.entries.some((entry) => entry.state === 'waits') === true;

/**
 * What the permitted list says of an entry whose source contains its quote
 * (R6, PD21 of a review that reads related repositories): `exact` when a
 * pattern with no wildcard character matches it, and `wildcard` when one
 * with such a character does and a file at the base names the repository in
 * the quote. Else the cause: `outside-list` when no pattern matches it, and
 * `needs-exact` when only a wildcard pattern does. The check of the answer
 * and `permittedBy` read this one rule.
 */
export function listPermission(permitted: readonly string[], entry: Pick<RelatedEntry, 'repository' | 'source' | 'found'>): 'exact' | 'wildcard' | 'needs-exact' | 'outside-list' {
  const matching = permitted.filter((pattern) => matchesPattern(pattern, entry.repository));
  if (matching.length === 0) return 'outside-list';
  if (!matching.every(hasWildcard)) return 'exact';
  return entry.source.kind === 'file' && entry.found?.base === true && namesRepository(entry.source.quote, entry.repository) ? 'wildcard' : 'needs-exact';
}

/**
 * What a listed owner gives an entry that the permitted list does not
 * permit (R3 to R5 of the related repositories of a listed owner), or null
 * for an owner that is not listed. In a run of no pull request, whose
 * `reviewed` is null, the operator is the reader, and each reader of a pull
 * request can read its repository, so the entry is permitted. GitHub cannot
 * answer for a repository of a different host or for a path that is not an
 * owner and a name, so code does not confirm its readers. Each other entry
 * waits for GitHub. The check of the answer and the fold read this one rule.
 */
export function ownerPermission(state: Pick<RelatedState, 'owners'>, reviewed: string | null, repository: string): 'permitted' | 'not-confirmed' | 'waits' | null {
  if (!ownerListed(state.owners, repository)) return null;
  if (reviewed === null || sameIdentity(repository, reviewed)) return 'permitted';
  if (hostOf(repository) !== hostOf(reviewed) || parseIdentity(repository)?.path.split('/').length !== 2) return 'not-confirmed';
  return 'waits';
}

/**
 * What permitted an accepted entry (R10, TD4 of the related repositories of
 * a listed owner), from the record alone: the permitted list when it does,
 * else a listed owner. The last case is an entry of a run of an older
 * engine, whose rule for a wildcard pattern was different: the fold took it
 * because a pattern matches it.
 */
export function permittedBy(state: Pick<RelatedState, 'permitted' | 'owners'>, entry: RelatedEntry): RelatedPermission {
  const listed = listPermission(state.permitted, entry);
  if (listed === 'exact' || listed === 'wildcard') return listed;
  return ownerListed(state.owners, entry.repository) ? 'owner' : 'wildcard';
}

/** Each accepted entry with its resolution, in the order of the answer; none before `related.resolved`. */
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

/** An entry the run does not read, with its place in the answer from 1 and its cause. */
export interface RejectedEntry {
  readonly place: number;
  readonly entry: RelatedEntry;
  readonly cause: NamedCause;
}

/** Keep the original places even when a separate base quote covers a request, also one whose readers code did not confirm. An entry that waits has no cause yet, and no surface shows it. */
export function rejectedEntries(state: RelatedState): RejectedEntry[] {
  const entries = state.named?.entries ?? [];
  return entries.flatMap((entry, index) => {
    if (entry.state === 'accepted' || entry.state === 'waits') return [];
    if ((entry.state === 'needs-exact' || entry.state === 'not-confirmed') && entries.some((other) => other.state === 'accepted' && sameTarget(entry, other))) return [];
    return [{ place: index + 1, entry, cause: entry.state }];
  });
}
