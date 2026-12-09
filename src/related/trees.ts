/**
 * The related trees of a run (R8, R12, R17, R18 of a review that reads
 * related repositories; the section "The related trees" of its design):
 * one detached worktree of the bare repository of the store for each
 * entry with a commit, at `related/trees/<run>/<place>` in the checkpoint,
 * made with `git worktree add --detach --lock` and the lock reason of the
 * run, as for the worktree of the base. Each command that writes in the
 * bare repository or in one of its trees runs under the lock of the store.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { isInside } from '../paths.ts';
import { getCommit, hiddenPaths, type RelatedFetchContext } from './fetch.ts';
import { failureDetail, type RelatedGit } from './git.ts';
import { relatedCheckoutTimeoutMs } from './limits.ts';
import { relatedDirectoryName, StoreLockTimeout, storePath, withStoreLock } from './store.ts';

/** The reason git records with the lock of each related tree of a run, as for the worktree of the base. */
export const relatedLockReason = (runId: string): string => `deep-review ${runId}`;

/** The directory of the related trees of a run. */
export const treesDirectory = (checkpointRoot: string, runId: string): string => join(checkpointRoot, relatedDirectoryName, 'trees', runId);

/** The related tree of the entry at `place`, from 1, of a run. */
export const treePath = (checkpointRoot: string, runId: string, place: number): string => join(treesDirectory(checkpointRoot, runId), String(place));

/** One tree to make or prepare: the entry's place, its identity and its commit. */
export interface TreeOfEntry {
  readonly place: number;
  readonly repository: string;
  readonly commit: string;
}

/** What making or preparing a tree gave: the tree, or why git could not write its files, with one line of detail. */
export type TreeOutcome = { readonly kind: 'made' } | { readonly kind: 'failed'; readonly detail: string };

/** What the trees of a run read: git, the checkpoint and the run. */
export interface TreesOfRun {
  readonly git: RelatedGit;
  readonly checkpointRoot: string;
  readonly runId: string;
}

/** What making a tree reads: the trees of the run, and the paths a detail never names, the local clones. */
export interface TreeContext extends TreesOfRun {
  readonly hidden: readonly string[];
}

/**
 * What finding and getting the commits read, made on its first call: a
 * tree that resets needs none, so an invocation whose trees all reset
 * lists no local source.
 */
export type LazyFetchContext = () => Promise<RelatedFetchContext>;

/** The detail of a failed command of a tree, or of a wait for the lock of the store that ended. */
function failedWith(error: unknown): TreeOutcome {
  if (error instanceof StoreLockTimeout) return { kind: 'failed', detail: 'a second process used the store of the repository past the time limit of its lock' };
  throw error;
}

/**
 * Make the tree of an entry whose commit the store holds: `git worktree
 * add --detach --lock` under the lock of the store, with its time limit.
 * A failure gives the first line of git, or the time limit, as the
 * detail of the cause `checkout`.
 */
export async function makeTree(context: TreeContext, tree: TreeOfEntry): Promise<TreeOutcome> {
  const store = storePath(context.checkpointRoot, tree.repository);
  const path = treePath(context.checkpointRoot, context.runId, tree.place);
  try {
    return await withStoreLock(context.checkpointRoot, tree.repository, async () => {
      try {
        mkdirSync(treesDirectory(context.checkpointRoot, context.runId), { recursive: true });
      } catch (error) {
        return { kind: 'failed', detail: `the directory of the related trees could not be made: ${(error as NodeJS.ErrnoException).code ?? 'an error of the file system'}` };
      }
      const outcome = await context.git.run(store, ['worktree', 'add', '--detach', '--lock', '--reason', relatedLockReason(context.runId), '--', path, tree.commit], undefined, relatedCheckoutTimeoutMs);
      return outcome.ok ? { kind: 'made' } : { kind: 'failed', detail: failureDetail(outcome, 'git worktree add', relatedCheckoutTimeoutMs, context.hidden) };
    });
  } catch (error) {
    return failedWith(error);
  }
}

/**
 * The private git directory of a tree, from its `.git` file, when it is a
 * directory of the worktrees of the store; null for each other tree, such
 * as one whose `.git` file is gone or names a different repository.
 */
function treeGitDirectory(store: string, path: string): string | null {
  try {
    const text = readFileSync(join(path, '.git'), 'utf8');
    const match = /^gitdir: (.+?)\r?\n?$/.exec(text);
    if (match === null) return null;
    const gitDir = isAbsolute(match[1]!) ? match[1]! : resolve(path, match[1]!);
    return isInside(join(store, 'worktrees'), gitDir) && statSync(gitDir).isDirectory() ? gitDir : null;
  } catch {
    return null;
  }
}

/**
 * Remove a tree: its directory first, since `git worktree remove` refuses
 * a directory with no valid `.git` file, then its entry in the store with
 * `git worktree remove -f -f`, which removes the entry of a tree whose
 * directory is not there, also a locked one. The caller holds the lock of
 * the store. A failure of git is left: the entry of a missing directory
 * harms no later command, and `git worktree add` of the same path refuses
 * only a registered one, which `-f -f` of the next removal clears. A
 * directory that cannot be removed, such as one with a file that a second
 * process holds open, gives its detail, and its entry is left with it;
 * null when the tree is gone.
 */
async function removeTreeLocked(context: TreesOfRun, store: string, path: string): Promise<string | null> {
  const failed = removeDirectory(path, 'the related tree');
  if (failed !== null) return failed;
  if (existsSync(store)) await context.git.run(store, ['worktree', 'remove', '-f', '-f', '--', path], undefined, relatedCheckoutTimeoutMs);
  return null;
}

/** Remove the directory `path`, `what` naming it in the detail of a failure; null when it is gone. */
function removeDirectory(path: string, what: string): string | null {
  try {
    rmSync(path, { recursive: true, force: true });
    return null;
  } catch (error) {
    return `${what} could not be removed: ${(error as NodeJS.ErrnoException).code ?? 'an error of the file system'}`;
  }
}

/**
 * Prepare the tree of an entry before the first worker of an invocation
 * (R17): in a tree that is there, `git reset --hard <commit>` and
 * `git clean -ffdx`, which write only the files that differ from the
 * commit and remove each other file, an ignored one included. When the
 * directory is not there or a command fails, the tree is removed and made
 * again, after the commit is got again by its recorded name from a local
 * source or from the remote when the store does not hold it; only then is
 * `fetchContext` called. A failure, a tree that cannot be removed
 * included, gives the detail that `related.lost@1` records.
 */
export async function prepareTree(context: TreesOfRun, fetchContext: LazyFetchContext, tree: TreeOfEntry): Promise<TreeOutcome> {
  const store = storePath(context.checkpointRoot, tree.repository);
  const path = treePath(context.checkpointRoot, context.runId, tree.place);
  try {
    const reset = await withStoreLock(context.checkpointRoot, tree.repository, async (): Promise<TreeOutcome | null> => {
      const gitDir = treeGitDirectory(store, path);
      if (gitDir !== null) {
        const work = ['--work-tree', path];
        const head = await context.git.run(gitDir, [...work, 'reset', '--quiet', '--hard', tree.commit], undefined, relatedCheckoutTimeoutMs);
        if (head.ok && (await context.git.run(gitDir, [...work, 'clean', '-ffdxq'], undefined, relatedCheckoutTimeoutMs)).ok) return { kind: 'made' };
      }
      const failed = await removeTreeLocked(context, store, path);
      return failed === null ? null : { kind: 'failed', detail: failed };
    });
    if (reset !== null) return reset;
  } catch (error) {
    return failedWith(error);
  }
  const fetch = await fetchContext();
  const got = await getCommit(fetch, tree.repository, tree.commit);
  if (got.kind === 'cause') return { kind: 'failed', detail: got.detail };
  return makeTree({ ...context, hidden: hiddenPaths(fetch) }, tree);
}

/**
 * Remove each related tree of a run (R18): its directory, and its entry
 * in its store, under the lock of the store; then the directory of the
 * run's trees. A removal that fails, such as one of a file that a second
 * process holds open or one past the time limit of the lock, is left to
 * the next command and never fails the command that removes, so this
 * converges however often it runs.
 */
export async function removeTrees(context: TreesOfRun, trees: readonly Pick<TreeOfEntry, 'place' | 'repository'>[]): Promise<void> {
  for (const tree of trees) {
    const store = storePath(context.checkpointRoot, tree.repository);
    try {
      await withStoreLock(context.checkpointRoot, tree.repository, () => removeTreeLocked(context, store, treePath(context.checkpointRoot, context.runId, tree.place)));
    } catch {
      // The lock, or git, failed: the next command removes the tree.
    }
  }
  removeDirectory(treesDirectory(context.checkpointRoot, context.runId), 'the directory of the related trees');
}
