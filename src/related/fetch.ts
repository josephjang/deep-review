/**
 * Each call to a remote of a related repository (the design's sections
 * "The commit of an entry" and "The fetch and the store" of a review that
 * reads related repositories). Code builds the address from the identity,
 * so no text of a change selects a scheme, a user or an option of git
 * (TD6), finds one commit for each accepted entry by `git ls-remote` or by
 * a local source (Table 5, TD15, TD16), and fetches that commit into the
 * store with the depth 1, from a local clone that contains it or from the
 * remote. The fetches of a run run one after another.
 */
import { addressOf, hostOf, isFullCommitName, normalRevision, parseAddress, sameIdentity, type RemoteAddress, type Revision } from './identity.ts';
import { sourceCommitsOf, sourceContains, sourceRecorded, sourcesOf, type LocalSource } from './clones.ts';
import { failureDetail, type GitOutcome, type RelatedGit } from './git.ts';
import { shownCommitLength } from './scope.ts';
import { ensureStore, fetchIntoStore, StoreLockTimeout, storeHas, storePath } from './store.ts';
import type { CommitMark, ResolvedCause } from '../review/vocabulary.ts';

/** The addresses of the remotes of the clone under review, as its local configuration gives them, and its `origin`. */
export interface ReviewedRemotes {
  readonly remotes: readonly RemoteAddress[];
  readonly origin: RemoteAddress | null;
}

/** No remote: a run with no clone under review to read, or one whose remotes give no identity. */
export const noReviewedRemotes: ReviewedRemotes = { remotes: [], origin: null };

/** The addresses of the remotes in the local configuration of the clone under review at `gitDir`; its other configuration never reaches a call. */
export async function reviewedRemotes(git: RelatedGit, gitDir: string): Promise<ReviewedRemotes> {
  const outcome = await git.run(gitDir, ['config', '--local', '-z', '--get-regexp', '^remote\\..+\\.url$']);
  if (!outcome.ok) return noReviewedRemotes;
  const remotes: RemoteAddress[] = [];
  let origin: RemoteAddress | null = null;
  for (const record of outcome.stdout.split('\0')) {
    const newline = record.indexOf('\n');
    if (newline < 0) continue;
    const name = record.slice('remote.'.length, newline - '.url'.length);
    const address = parseAddress(record.slice(newline + 1));
    if (address === null) continue;
    remotes.push(address);
    if (name === 'origin') origin ??= address;
  }
  return { remotes, origin };
}

/**
 * The address of the remote of `identity`: the form of the address of a
 * remote of the clone under review that gives the identity; else, for an
 * identity on the host of `origin`, the form of the address of `origin`;
 * else `https://` and the identity. Code builds the address again from its
 * parts, so a user name, a password or a token of an address never
 * reaches a call; for SSH it keeps the user and the port.
 */
export function remoteAddressOf(identity: string, reviewed: ReviewedRemotes): string {
  const same = reviewed.remotes.find((remote) => sameIdentity(remote.identity, identity));
  if (same !== undefined) return addressOf(identity, same);
  if (reviewed.origin !== null && hostOf(reviewed.origin.identity) === hostOf(identity)) return addressOf(identity, reviewed.origin);
  return addressOf(identity, null);
}

/** What a run needs to find and get the commits of its entries. */
export interface RelatedFetchContext {
  readonly git: RelatedGit;
  readonly checkpointRoot: string;
  readonly reviewed: ReviewedRemotes;
  readonly sources: readonly LocalSource[];
  /** The time now, as the ledger records it. */
  readonly now: () => string;
  readonly platform?: NodeJS.Platform;
}

/** What finding the commit of an entry gave. */
export type FoundCommit = { readonly kind: 'commit'; readonly commit: string; readonly by: CommitMark } | { readonly kind: 'cause'; readonly cause: ResolvedCause; readonly detail: string };

/** What getting a commit into the store gave: no fetch for a commit the store holds, a fetch with its source and its times, or a cause. */
export type GotCommit =
  | { readonly kind: 'stored' }
  | { readonly kind: 'fetched'; readonly from: 'local' | 'remote'; readonly startedAt: string; readonly endedAt: string }
  | { readonly kind: 'cause'; readonly cause: ResolvedCause; readonly detail: string };

/** The paths of the local sources, which a detail never names: the one rule of what a detail hides, for each call and each related tree. */
export const hiddenPaths = (context: RelatedFetchContext): string[] => context.sources.flatMap((source) => [source.path, source.gitDir]);

/** The cause and detail of a failed call: `timeout` at the time limit, else `unreachable`. */
const failedCall = (context: RelatedFetchContext, identity: string, outcome: GitOutcome, what: string): FoundCommit & { kind: 'cause' } => ({
  kind: 'cause',
  cause: outcome.timedOut ? 'timeout' : 'unreachable',
  detail: failureDetail(outcome, what, context.git.timeoutMs, [...hiddenPaths(context), storePath(context.checkpointRoot, identity), context.checkpointRoot]),
});

/** The refs `git ls-remote` gives, by name, each with its object, read as a stream. */
async function listRemote(context: RelatedFetchContext, store: string, address: string, patterns: readonly string[]): Promise<{ readonly outcome: GitOutcome; readonly refs: ReadonlyMap<string, string> }> {
  const refs = new Map<string, string>();
  const outcome = await context.git.run(store, ['ls-remote', '--', address, ...patterns], (line) => {
    const match = /^([0-9a-f]{40})\t(.+)$/.exec(line);
    if (match !== null && !refs.has(match[2]!)) refs.set(match[2]!, match[1]!);
  });
  return { outcome, refs };
}

/** The commit of a tag in a listing: the line with `^{}` after an annotated tag, else the tag's own line; the tag object is never the commit. */
const tagCommit = (refs: ReadonlyMap<string, string>, ref: string): string | undefined => refs.get(`${ref}^{}`) ?? refs.get(ref);

/** A short name of a commit for a detail. */
const short = (commit: string): string => commit.slice(0, shownCommitLength);

/** What the revision is called in a detail. */
function revisionWords(revision: Revision | null): string {
  if (revision === null) return 'the default branch';
  if (revision.kind === 'pull-request') return `pull request ${revision.name}`;
  return `${revision.kind} ${revision.name}`;
}

/**
 * The one commit of `identity` at `revision` (Table 5 of the design): a
 * full commit name is that commit (`text`); a short one asks each local
 * source first and then the heads and the tags of the remote; a branch, a
 * tag, a pull request or no revision asks the remote, and a local source
 * only when that call fails (TD15). A remote that answers and gives no
 * commit, or more than one, gives `unresolved`.
 */
export async function findCommit(context: RelatedFetchContext, identity: string, given: Revision | null): Promise<FoundCommit> {
  const revision = given === null ? null : normalRevision(given);
  if (revision?.kind === 'commit' && isFullCommitName(revision.name)) return { kind: 'commit', commit: revision.name, by: 'text' };
  const sources = sourcesOf(context.sources, identity);
  if (revision?.kind === 'commit') {
    for (const source of sources) {
      const commits = await sourceCommitsOf(context.git, source, revision.name);
      if (commits.length === 1) return { kind: 'commit', commit: commits[0]!, by: 'local' };
    }
  }
  const made = await storeOf(context, identity);
  if (made.kind === 'cause') return made;
  const address = remoteAddressOf(identity, context.reviewed);
  const patterns = revision === null ? ['HEAD']
    : revision.kind === 'branch' ? [`refs/heads/${revision.name}`]
      : revision.kind === 'tag' ? [`refs/tags/${revision.name}`, `refs/tags/${revision.name}^{}`]
        : revision.kind === 'pull-request' ? [`refs/pull/${revision.name}/head`, `refs/merge-requests/${revision.name}/head`]
          : ['refs/heads/*', 'refs/tags/*'];
  const { outcome, refs } = await listRemote(context, made.path, address, patterns);
  if (!outcome.ok) {
    if (revision === null || revision.kind === 'branch' || revision.kind === 'tag') {
      for (const source of sources) {
        const commit = await sourceRecorded(context.git, source, revision);
        if (commit !== null) return { kind: 'commit', commit, by: 'local' };
      }
    }
    return failedCall(context, identity, outcome, 'git ls-remote');
  }
  let commits: string[];
  if (revision === null) commits = refs.has('HEAD') ? [refs.get('HEAD')!] : [];
  else if (revision.kind === 'branch') commits = refs.has(`refs/heads/${revision.name}`) ? [refs.get(`refs/heads/${revision.name}`)!] : [];
  else if (revision.kind === 'tag') commits = [tagCommit(refs, `refs/tags/${revision.name}`)].filter((commit) => commit !== undefined);
  else if (revision.kind === 'pull-request') commits = [...new Set([...refs.values()])];
  else {
    const peeled = [...refs.keys()].filter((ref) => !ref.endsWith('^{}')).map((ref) => (ref.startsWith('refs/tags/') ? tagCommit(refs, ref)! : refs.get(ref)!));
    commits = [...new Set(peeled.filter((commit) => commit.startsWith(revision.name)))];
  }
  if (commits.length === 1) return { kind: 'commit', commit: commits[0]!, by: 'remote' };
  return {
    kind: 'cause',
    cause: 'unresolved',
    detail: commits.length === 0
      ? (revision?.kind === 'commit' ? `no branch or tag of the remote is at a commit whose name starts with ${revision.name}` : `the remote has no ${revisionWords(revision)}`)
      : `${String(commits.length)} commits of the remote match ${revisionWords(revision)}`,
  };
}

/** The bare repository of the identity, made the first time, or the cause of its failure. */
async function storeOf(context: RelatedFetchContext, identity: string): Promise<{ readonly kind: 'store'; readonly path: string } | (FoundCommit & { kind: 'cause' })> {
  try {
    const made = await ensureStore(context.git, context.checkpointRoot, identity, context.platform);
    return made.kind === 'made' ? { kind: 'store', path: made.path } : failedCall(context, identity, made.outcome, made.what);
  } catch (error) {
    if (error instanceof StoreLockTimeout) return { kind: 'cause', cause: 'timeout', detail: error.message };
    throw error;
  }
}

/**
 * Get `commit` of `identity` into the store: nothing when the store holds
 * it; else from the first local source that contains it, with no call to
 * the network; else from the remote. A fetch timeout keeps its cause.
 * Other failed remote fetches ask `git ls-remote <address> HEAD`: a remote
 * that answers does not give the commit (`not-found`), and each other
 * failure is the fetch's.
 */
export async function getCommit(context: RelatedFetchContext, identity: string, commit: string): Promise<GotCommit> {
  const made = await storeOf(context, identity);
  if (made.kind === 'cause') return made;
  if (await storeHas(context.git, made.path, commit)) return { kind: 'stored' };
  try {
    for (const source of sourcesOf(context.sources, identity)) {
      if (!(await sourceContains(context.git, source, commit))) continue;
      const startedAt = context.now();
      const failed = await fetchIntoStore(context.git, context.checkpointRoot, identity, source.gitDir, commit);
      if (failed === null) return { kind: 'fetched', from: 'local', startedAt, endedAt: context.now() };
    }
    const address = remoteAddressOf(identity, context.reviewed);
    const startedAt = context.now();
    const failed = await fetchIntoStore(context.git, context.checkpointRoot, identity, address, commit);
    if (failed === null) return { kind: 'fetched', from: 'remote', startedAt, endedAt: context.now() };
    if (failed.what === 'git fetch' && !failed.outcome.timedOut) {
      const head = await listRemote(context, made.path, address, ['HEAD']);
      if (head.outcome.ok && head.refs.size > 0) return { kind: 'cause', cause: 'not-found', detail: `the remote does not give the commit ${short(commit)}` };
    }
    return failedCall(context, identity, failed.outcome, failed.what);
  } catch (error) {
    if (error instanceof StoreLockTimeout) return { kind: 'cause', cause: 'timeout', detail: error.message };
    throw error;
  }
}

/** An accepted entry to resolve: its place in the answer from 1, its identity and its revision. */
export interface EntryToResolve {
  readonly place: number;
  readonly repository: string;
  readonly revision: Revision | null;
}

/** What resolving one entry gave, as `related.resolved` records it: a commit with what gave it, or a cause with one line of detail. */
export interface EntryResolution {
  readonly place: number;
  readonly commit: string | null;
  readonly by: CommitMark | null;
  readonly cause: ResolvedCause | null;
  readonly detail: string | null;
}

/** A fetch into the store, as `related.resolved` records it. */
export interface EntryFetch {
  readonly place: number;
  readonly from: 'local' | 'remote';
  readonly startedAt: string;
  readonly endedAt: string;
}

/**
 * The commits that GitHub must confirm in a run of a pull request (R7 of
 * the related repositories of a listed owner): the places of the entries
 * that a listed owner permitted, and the call that asks GitHub, which gives
 * null for a commit that GitHub gives, else one line of detail.
 */
export interface CommitConfirmation {
  readonly places: ReadonlySet<number>;
  readonly unconfirmed: (repository: string, commit: string) => string | null;
}

/**
 * Find and get the commit of each accepted entry, one after another, in the
 * order of the answer. A commit that needs an answer of GitHub is asked for
 * before code gets it, so no fetch and no local clone gives a commit that
 * GitHub does not confirm.
 */
export async function resolveEntries(context: RelatedFetchContext, entries: readonly EntryToResolve[], confirmation: CommitConfirmation | null = null): Promise<{ readonly entries: EntryResolution[]; readonly fetches: EntryFetch[] }> {
  const resolutions: EntryResolution[] = [];
  const fetches: EntryFetch[] = [];
  for (const entry of entries) {
    const found = await findCommit(context, entry.repository, entry.revision);
    if (found.kind === 'cause') {
      resolutions.push({ place: entry.place, commit: null, by: null, cause: found.cause, detail: found.detail });
      continue;
    }
    const missing = confirmation?.places.has(entry.place) === true ? confirmation.unconfirmed(entry.repository, found.commit) : null;
    if (missing !== null) {
      resolutions.push({ place: entry.place, commit: null, by: null, cause: 'commit-not-confirmed', detail: missing });
      continue;
    }
    const got = await getCommit(context, entry.repository, found.commit);
    if (got.kind === 'cause') {
      resolutions.push({ place: entry.place, commit: null, by: null, cause: got.cause, detail: got.detail });
      continue;
    }
    if (got.kind === 'fetched') fetches.push({ place: entry.place, from: got.from, startedAt: got.startedAt, endedAt: got.endedAt });
    resolutions.push({ place: entry.place, commit: found.commit, by: found.by, cause: null, detail: null });
  }
  return { entries: resolutions, fetches };
}
