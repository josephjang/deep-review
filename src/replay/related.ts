/**
 * The related trees of a replay (R21 of a review that reads related
 * repositories, the section "A resumed run, a continued run and a replay"
 * of its design). A replay reads the recorded checkpoint and never writes
 * to it, so it keeps its store and its trees in `related/` under its own
 * output directory, at the paths a run keeps them at under its
 * checkpoint. The recorded store of each identity is a local source,
 * which code only reads, as a local clone; after it come the clone the
 * replay runs in and the clones the `related.clones` of this machine
 * names, and then the remote. A tree that cannot be made refuses the
 * replay, with the identity and the commit.
 */
import { existsSync, mkdirSync } from 'node:fs';
import { cloneConfigPath, operatorConfigPath } from '../config/files.ts';
import { flagLayerOf, resolvedValue } from '../config/resolve.ts';
import { configurationSource } from '../config/source.ts';
import type { ScopeState } from '../checkpoint/events.ts';
import type { RunState } from '../checkpoint/fold.ts';
import { relatedTrees, resolvedEntries, type RelatedState } from '../checkpoint/related-state.ts';
import { locateCheckpoint } from '../checkpoint/locate.ts';
import { gitDirectoryOf, localSources, type LocalSource } from '../related/clones.ts';
import { noReviewedRemotes, reviewedRemotes, type RelatedFetchContext } from '../related/fetch.ts';
import { RelatedGit } from '../related/git.ts';
import { shownCommitLength, type RelatedScope } from '../related/scope.ts';
import { storePath } from '../related/store.ts';
import { prepareTree, treePath, treesDirectory } from '../related/trees.ts';
import { readPolicy } from '../review/policy.ts';
import type { RuntimeAdapter } from '../runtime/adapter.ts';
import { ReplayRefusedError } from './errors.ts';

/**
 * The related part of the scope block a replay writes again from the fold,
 * with the directories of the replay's trees: a run's paths, with the output
 * directory as the root; null for a run with no related part.
 */
export function replayRelatedScope(related: RelatedState | null, output: string, runId: string): RelatedScope | null {
  return related === null ? null : { state: related, directoryOf: (place) => treePath(output, runId, place) };
}

/** The places of the trees that the section of a scope block written from `related` names. */
export const foldedTreePlaces = (related: RelatedState | null): number[] => (related === null ? [] : relatedTrees(related).map((tree) => tree.place));

/** What the clones of this machine are read with. */
export interface ReplayClonesOptions {
  /** The tree the replay runs in: a relative path of the setting is relative to it, and its clone holds the clone's file. */
  readonly tree: string;
  readonly base: string;
  readonly rolesRoot: string;
  readonly adapter: RuntimeAdapter;
  readonly environment: NodeJS.ProcessEnv;
  readonly platform: NodeJS.Platform;
  readonly log: (line: string) => void;
}

/**
 * The paths of `related.clones` that the files of this machine give, and
 * not the recorded value: a path is a fact of the machine. The setting
 * is the operator's, so the repository's file is not read. A
 * configuration that cannot be read gives no clone, with a line on the
 * log: the recorded store and the remote still give each commit.
 */
export function replayClones(options: ReplayClonesOptions): readonly string[] {
  try {
    const source = configurationSource({
      worktree: options.tree,
      locations: { operator: operatorConfigPath(options.environment, options.platform), clone: cloneConfigPath(locateCheckpoint(options.tree).commonDir), invocation: null },
      repositoryConfig: false,
      flags: flagLayerOf([]),
    });
    return resolvedValue(source.resolve({ base: options.base, policy: readPolicy(options.rolesRoot), runtime: options.adapter.name, costInUsd: options.adapter.capabilities.costInUsd }), 'related.clones') ?? [];
  } catch (error) {
    options.log(`the configuration of this machine cannot be read, so the related trees use no local clone of it: ${error instanceof Error ? error.message : String(error)}`);
    return [];
  }
}

/** What a replay makes its related trees with. */
export interface ReplayTreesOptions {
  readonly runId: string;
  /** The related part of the recorded run's fold. */
  readonly related: RelatedState | null;
  /** The places of the trees to make, as the prompt names them. */
  readonly places: readonly number[];
  /** The `deep-review-checkpoint` directory of the recorded run, whose store is only read. */
  readonly recordedRoot: string;
  /** The replay's output directory, which holds the replay's store and trees. */
  readonly output: string;
  /** The tree the replay runs in, a clone of the repository under review. */
  readonly tree: string;
  /** The paths of `related.clones` of this machine. */
  readonly clones: readonly string[];
  readonly environment: NodeJS.ProcessEnv;
  readonly platform: NodeJS.Platform;
  readonly log: (line: string) => void;
  /** The runner of git, for a test; else one made from the environment. */
  readonly git?: RelatedGit;
}

/**
 * Make, or reset and clean, the replay's tree of each place: the commit
 * the run recorded for it, got from the recorded store, a local clone or
 * the remote. Refused with the identity and the commit of the first tree
 * that cannot be made, or of a place with no recorded commit.
 */
export async function makeReplayTrees(options: ReplayTreesOptions): Promise<void> {
  if (options.places.length === 0) return;
  const entries = options.related === null ? [] : resolvedEntries(options.related);
  const trees = options.places.map((place) => {
    const found = entries.find((entry) => entry.place === place);
    const commit = found?.resolution.commit ?? null;
    if (found === undefined || commit === null) throw new ReplayRefusedError(`The prompt names the related tree of entry ${String(place)}, for which run ${options.runId} recorded no commit`);
    return { place, repository: found.entry.repository, commit };
  });
  const git = options.git ?? new RelatedGit({ environment: options.environment, platform: options.platform });
  const gitDir = gitDirectoryOf(options.tree);
  const reviewed = gitDir === null ? noReviewedRemotes : await reviewedRemotes(git, gitDir);
  const found = await localSources(git, gitDir === null ? null : { path: options.tree, gitDir }, options.clones);
  for (const note of found.notes) options.log(`related trees: ${note}`);
  const recorded: LocalSource[] = [...new Set(trees.map((tree) => tree.repository))].flatMap((identity) => {
    const store = storePath(options.recordedRoot, identity);
    return existsSync(store) ? [{ gitDir: store, path: store, remote: 'related', identity, bare: true, remotes: 0, recordedStore: true as const }] : [];
  });
  const sources = [...recorded, ...found.sources];
  const fetch: RelatedFetchContext = { git, checkpointRoot: options.output, reviewed, sources, now: () => new Date().toISOString(), platform: options.platform };
  const context = { git, checkpointRoot: options.output, runId: options.runId };
  for (const tree of trees) {
    const made = await prepareTree(context, () => Promise.resolve(fetch), tree);
    if (made.kind === 'failed') throw new ReplayRefusedError(`The replay cannot make the related tree of ${tree.repository} at ${tree.commit}: ${made.detail}`);
  }
  options.log(`related trees: ${trees.map((tree) => `${tree.repository} at ${tree.commit.slice(0, shownCommitLength)}`).join(', ')}, in ${treesDirectory(options.output, options.runId)}`);
}

/** What a replay that writes its prompt again from the fold makes its related trees with. */
export interface FoldedReplayTreesOptions extends Pick<ReplayTreesOptions, 'recordedRoot' | 'output' | 'tree' | 'environment' | 'platform' | 'log'>, Pick<ReplayClonesOptions, 'rolesRoot' | 'adapter'> {
  /** The recorded run, folded as far as the prompt is written from. */
  readonly state: RunState;
  /** The scope of the run, whose base the configuration of this machine is read for. */
  readonly scope: ScopeState;
}

/**
 * Make the output directory and, in it, the related trees that a prompt
 * written again from the fold names (`replayRelatedScope`). A replay that
 * sends the recorded prompt takes the places from that prompt instead, and
 * calls `makeReplayTrees` with them.
 */
export async function makeFoldedReplayTrees({ state, scope, rolesRoot, adapter, ...options }: FoldedReplayTreesOptions): Promise<void> {
  const related = state.review?.related ?? null;
  mkdirSync(options.output, { recursive: true });
  await makeReplayTrees({
    ...options,
    runId: state.id,
    related,
    places: foldedTreePlaces(related),
    clones: replayClones({ tree: options.tree, base: scope.base, rolesRoot, adapter, environment: options.environment, platform: options.platform, log: options.log }),
  });
}
