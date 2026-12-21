/**
 * The related repositories of one invocation of a run, as the controller
 * uses them (the sections "The phase and the role", "The fetch and the
 * store" and "The related trees" of the design of a review that reads
 * related repositories): the identity of the repository under review for
 * the namer's task, the step that finds and gets the commits of the
 * accepted entries and makes their trees, the preparation of the trees
 * before the first worker after the phase `related` in an invocation, and
 * their removal once the report is written. The local sources are listed
 * once, before the first call for an entry.
 */
import type { EvidenceStore } from '../evidence/store.ts';
import { prepareContext } from './context.ts';
import { removeContextIndex, writeContextIndex } from './context-index.ts';
import { existsSync } from 'node:fs';
import type { PullRequestFacts, RelatedLost, RelatedResolved } from '../checkpoint/events.ts';
import { hasDocuments, permittedBy, relatedTrees, type RelatedState } from '../checkpoint/related-state.ts';
import type { Phase } from '../review/vocabulary.ts';
import { newCitations, type CheckedCitation, type PlacedText } from './citations.ts';
import { gitDirectoryOf, localSources } from './clones.ts';
import { noReviewedRemotes, resolveEntries, reviewedRemotes, type CommitConfirmation, type RelatedFetchContext } from './fetch.ts';
import { RelatedGit } from './git.ts';
import { pullRequestIdentity } from './identity.ts';
import { storePath } from './store.ts';
import { prepareTree, removeTrees, treePath, type TreesOfRun } from './trees.ts';

/** What the related repositories of an invocation read. */
export interface RelatedRunOptions {
  readonly runId: string;
  readonly checkpointRoot: string;
  /** The clone under review. */
  readonly worktree: string;
  /** The environment of the engine, which each call of git has less the variables `relatedGitEnvironment` takes out. */
  readonly environment: NodeJS.ProcessEnv;
  readonly platform: NodeJS.Platform;
  /** The paths of `related.clones` as the run recorded them. */
  readonly clones: readonly string[];
  readonly log: (line: string) => void;
  /** The runner of git, for a test; else one made from the environment. */
  readonly git?: RelatedGit;
}

/** The related repositories of one invocation of a run. */
export class RelatedRun {
  readonly #options: RelatedRunOptions;
  readonly #git: RelatedGit;
  #fetch: Promise<RelatedFetchContext> | null = null;
  #prepared = false;
  #indexRemoved = false;

  constructor(options: RelatedRunOptions) {
    this.#options = options;
    this.#git = options.git ?? new RelatedGit({ environment: options.environment, platform: options.platform });
  }

  /** The git directory of the clone under review, or null when it is no clone git can name. */
  #reviewedGitDir(): string | null {
    return gitDirectoryOf(this.#options.worktree);
  }

  /** What finding and getting the commits read: the remotes of the clone under review and the local sources, read once, with each note on the log. */
  fetchContext(): Promise<RelatedFetchContext> {
    this.#fetch ??= (async () => {
      const gitDir = this.#reviewedGitDir();
      const reviewed = gitDir === null ? noReviewedRemotes : await reviewedRemotes(this.#git, gitDir);
      const found = await localSources(this.#git, gitDir === null ? null : { path: this.#options.worktree, gitDir }, this.#options.clones);
      for (const note of found.notes) this.#options.log(`phase related: ${note}`);
      return { git: this.#git, checkpointRoot: this.#options.checkpointRoot, reviewed, sources: found.sources, now: () => new Date().toISOString(), platform: this.#options.platform };
    })();
    return this.#fetch;
  }

  /**
   * The identity of the repository under review for the namer's task: in a
   * run of a pull request the one the run recorded, else the one the
   * address of `origin` gives, or null when it gives none (the section
   * "The identity of a repository" of the design).
   */
  async reviewedIdentity(pullRequest: Pick<PullRequestFacts, 'host' | 'owner' | 'repository'> | null): Promise<string | null> {
    if (pullRequest !== null) return pullRequestIdentity(pullRequest);
    const gitDir = this.#reviewedGitDir();
    if (gitDir === null) return null;
    return (await reviewedRemotes(this.#git, gitDir)).origin?.identity ?? null;
  }

  /** Include the first scan of local clones in preparation time. Reading
   * these objects never marks the later target trees as prepared. */
  async prepareContext(repository: string, position: number, evidence: EvidenceStore) {
    const startedAt = new Date().toISOString();
    return prepareContext(await this.fetchContext(), repository, position, evidence, startedAt);
  }

  /** Rebuild and verify the index on every namer attempt. */
  writeContextIndex(related: RelatedState, evidence: EvidenceStore): string | null {
    if (!hasDocuments(related)) return null;
    this.#indexRemoved = false;
    return writeContextIndex(this.#options.checkpointRoot, this.#options.runId, related, evidence);
  }

  /** Retire the namer's input once its answer or terminal failure is recorded. */
  retireContextIndex(related: RelatedState): void {
    if (hasDocuments(related) && (related.named !== null || related.failure !== null)) this.#removeContextIndex();
  }

  /** Mark retirement complete only after both files have been removed. */
  #removeContextIndex(): void {
    if (this.#indexRemoved) return;
    const failures = removeContextIndex(this.#options.checkpointRoot, this.#options.runId);
    for (const failure of failures) this.#options.log(`phase related: ${failure}`);
    this.#indexRemoved = failures.length === 0;
  }

  /** The trees of the run as the tree module reads them. */
  #trees(): TreesOfRun {
    return { git: this.#git, checkpointRoot: this.#options.checkpointRoot, runId: this.#options.runId };
  }

  /**
   * Find and get the commit of each accepted entry, one after another, and
   * make the tree of each entry with a commit (R7 to R9): what
   * `related.resolved` records. A tree that git does not write gives
   * the cause `checkout`, which keeps the commit. In a run of a pull
   * request, `unconfirmed` asks GitHub for a commit, and gives one line of
   * detail when GitHub does not confirm it. The step asks for the commit of
   * each entry that a listed owner permitted, because a local clone can
   * have a commit that the repository on GitHub does not have (R7 of the
   * related repositories of a listed owner). It is null in a run of no pull
   * request, which asks GitHub for nothing.
   */
  async resolve(related: RelatedState, unconfirmed: CommitConfirmation['unconfirmed'] | null = null): Promise<RelatedResolved> {
    if (related.named === null) throw new Error('The commits of the related repositories are found after the answer of the namer');
    const entries = related.named.entries.flatMap((entry, index) => (entry.state === 'accepted' ? [{ place: index + 1, repository: entry.repository, revision: entry.revision }] : []));
    if (entries.length === 0) return { entries: [], fetches: [] };
    const fetch = await this.fetchContext();
    const named = related.named;
    const confirmation = unconfirmed === null ? null : { places: new Set(entries.flatMap(({ place }) => (permittedBy(related, named.entries[place - 1]!) === 'owner' ? [place] : []))), unconfirmed };
    const found = await resolveEntries(fetch, entries, confirmation);
    const trees = this.#trees();
    const resolutions: RelatedResolved['entries'] = [];
    for (const resolution of found.entries) {
      const entry = entries.find((given) => given.place === resolution.place)!;
      if (resolution.commit === null || resolution.cause !== null) {
        resolutions.push(resolution);
        continue;
      }
      // A tree that an invocation stopped before this record left is reset or made again, as at each later invocation.
      const made = await prepareTree(trees, () => this.fetchContext(), { place: resolution.place, repository: entry.repository, commit: resolution.commit });
      resolutions.push(made.kind === 'made' ? resolution : { ...resolution, cause: 'checkout' as const, detail: made.detail });
    }
    this.#prepared = true;
    return { entries: resolutions, fetches: found.fetches };
  }

  /**
   * Prepare each related tree once in an invocation, before its first
   * worker after the phase `related` (R17): reset and cleaned, or made
   * again. The local sources are listed only when a tree is made again,
   * so an invocation whose trees all reset runs no search of the clones.
   * What a tree that cannot be made again gives, with the phase of that
   * worker, is what `related.lost@1` records; null when each tree is
   * ready, or when the run has none or prepared them already.
   */
  async prepare(related: RelatedState, phase: Phase): Promise<RelatedLost | null> {
    if (this.#prepared) return null;
    this.#prepared = true;
    const trees = relatedTrees(related);
    if (trees.length === 0) return null;
    const context = this.#trees();
    const lost = [];
    for (const tree of trees) {
      const made = await prepareTree(context, () => this.fetchContext(), { place: tree.place, repository: tree.entry.repository, commit: tree.resolution.commit! });
      if (made.kind === 'failed') lost.push({ place: tree.place, detail: made.detail });
    }
    return lost.length === 0 ? null : { phase, entries: lost };
  }

  /** The citations of `texts` that no earlier record holds, each checked in the store (R13): what `related.cited@1` records before a report. */
  cite(related: RelatedState, texts: readonly PlacedText[]): Promise<CheckedCitation[]> {
    return newCitations({ git: this.#git, checkpointRoot: this.#options.checkpointRoot }, related, texts);
  }

  /**
   * Remove each related tree of the run once its report is written, or
   * when the run is abandoned (R18); a later pass of the run prepares them
   * again. The trees are those of every accepted entry, not only those
   * `related.resolved` records, since the step that finds the commits
   * makes each tree before that record and a stop between the two leaves
   * trees it does not name; removing a tree that was never made does
   * nothing. The directory of the run's trees is removed in every case.
   */
  async remove(related: RelatedState): Promise<void> {
    this.#prepared = false;
    const { checkpointRoot, runId } = this.#options;
    if (related.requested.length > 0) this.#removeContextIndex();
    // An entry with neither a tree nor a store has nothing to remove, so its removal takes no lock, which a fetch of a second run into the same store can hold for long.
    const trees = (related.named?.entries ?? []).flatMap((entry, index) => (entry.state === 'accepted' ? [{ place: index + 1, repository: entry.repository }] : []))
      .filter((tree) => existsSync(treePath(checkpointRoot, runId, tree.place)) || existsSync(storePath(checkpointRoot, tree.repository)));
    await removeTrees(this.#trees(), trees);
  }
}
