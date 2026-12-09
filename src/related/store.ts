/**
 * The store of the related repositories (the design's section "The fetch
 * and the store" of a review that reads related repositories, TD4): the
 * directory `related/store/` of the checkpoint, with one bare repository
 * for each identity, named by the first 16 characters of the SHA-256 of
 * the identity in lower case. Each fetched commit keeps the ref
 * `refs/related/<commit>`, so a later fetch tells git what the store holds
 * and the collection of garbage keeps it. Each command that writes in a
 * bare repository runs under its lock, an SQLite database file in
 * `related/locks/`, which a second process waits for up to 300 seconds;
 * the lock ends with its process, also after a hard kill.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { comparableIdentity } from './identity.ts';
import type { GitOutcome, RelatedGit } from './git.ts';
import { storeLockTimeoutMs } from './limits.ts';

/** The directory of the related repositories in the checkpoint, and its parts. */
export const relatedDirectoryName = 'related';
export const storeDirectory = (checkpointRoot: string): string => join(checkpointRoot, relatedDirectoryName, 'store');
export const storeLocksDirectory = (checkpointRoot: string): string => join(checkpointRoot, relatedDirectoryName, 'locks');

/** The name of the bare repository of an identity: the first 16 characters of the SHA-256 of the identity in lower case. */
export const storeName = (identity: string): string => createHash('sha256').update(comparableIdentity(identity)).digest('hex').slice(0, 16);

/** The bare repository of an identity in the store. */
export const storePath = (checkpointRoot: string, identity: string): string => join(storeDirectory(checkpointRoot), storeName(identity));

/** The lock file of the bare repository of an identity, outside its directory, so a removal of the store keeps a lock a process holds. */
export const storeLockPath = (checkpointRoot: string, identity: string): string => join(storeLocksDirectory(checkpointRoot), `${storeName(identity)}.lock`);

/** A lock of a store that a second process held for longer than the wait. */
export class StoreLockTimeout extends Error {
  constructor() {
    super('a second process used the store of this repository for longer than 300 seconds');
  }
}

/** SQLite's primary result code for a lock another connection holds. */
const sqliteBusy = 5;

/**
 * The lock files git leaves when it stops before its end, in the bare
 * repository and in its directory `worktrees/`, such as `shallow.lock` and
 * `index.lock`. Each command that writes there runs under the lock of the
 * store, and a fetch starts no automatic maintenance (`fetchIntoStore`),
 * which could outlive the lock in a process of its own, so such a file is
 * from a git that stopped, and without this step each later fetch fails.
 */
function removeLeftLocks(directory: string): void {
  const remove = (inside: string, recursive: boolean): void => {
    let names: string[];
    try {
      names = readdirSync(inside);
    } catch {
      return;
    }
    for (const name of names) {
      const path = join(inside, name);
      if (name.endsWith('.lock')) rmSync(path, { force: true });
      else if (recursive && statSync(path, { throwIfNoEntry: false })?.isDirectory() === true) remove(path, true);
    }
  };
  remove(directory, false);
  remove(join(directory, 'refs'), true);
  let worktrees: string[] = [];
  try {
    worktrees = readdirSync(join(directory, 'worktrees'));
  } catch {
    // No worktree yet.
  }
  for (const name of worktrees) remove(join(directory, 'worktrees', name), false);
}

/**
 * Run `body` under the lock of the store of `identity`, after the lock
 * files a stopped git left are removed. A second process makes this wait,
 * up to `timeoutMs`; a wait that ends throws `StoreLockTimeout`.
 */
export async function withStoreLock<T>(checkpointRoot: string, identity: string, body: () => Promise<T>, timeoutMs = storeLockTimeoutMs): Promise<T> {
  mkdirSync(storeLocksDirectory(checkpointRoot), { recursive: true });
  const db = new DatabaseSync(storeLockPath(checkpointRoot, identity), { timeout: timeoutMs });
  try {
    try {
      db.exec('BEGIN EXCLUSIVE');
    } catch (error) {
      const code = (error as { errcode?: unknown }).errcode;
      if (typeof code === 'number' && (code & 0xff) === sqliteBusy) throw new StoreLockTimeout();
      throw error;
    }
    try {
      removeLeftLocks(storePath(checkpointRoot, identity));
      return await body();
    } finally {
      db.exec('ROLLBACK');
    }
  } finally {
    db.close();
  }
}

/** What making the bare repository of an identity gave: its path, or the failed call of git. */
export type StoreMade = { readonly kind: 'made'; readonly path: string } | { readonly kind: 'failed'; readonly outcome: GitOutcome; readonly what: string };

/** The codes Windows gives for a rename of a directory that a second process, such as antivirus or the indexer, holds open; the rename goes through once that handle closes. */
const busyRename = new Set(['EPERM', 'EBUSY', 'EACCES']);

/** How long a rename refused as busy is tried again, and the longest wait between 2 tries. */
const renameBudgetMs = 2000;
const longestRenameWaitMs = 100;

/**
 * Rename the directory `from` to `to`, and try again a rename that a
 * second process refused as busy, for a bounded time. Gives null, or the
 * code of the last refusal, with no path, since the detail of a failure
 * goes to the record and the report.
 */
async function renameWhenFree(from: string, to: string, rename: (from: string, to: string) => void): Promise<string | null> {
  const deadline = Date.now() + renameBudgetMs;
  for (let wait = 5; ; wait = Math.min(wait * 2, longestRenameWaitMs)) {
    try {
      rename(from, to);
      return null;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? 'an error with no code';
      if (!busyRename.has(code) || Date.now() >= deadline) return code;
    }
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
}

/** The infix of the directory in which a make of a store runs, `<name>.making-<pid>` beside the store, until a rename makes it the store. */
const makingInfix = '.making-';

/**
 * The bare repository of `identity`, made the first time under the lock:
 * `git init --bare` and each setting (no hook, symbolic links written as
 * text files, and long paths on Windows) run in the directory
 * `<name>.making-<pid>` beside it, and only a make whose every step
 * succeeded renames that directory to the store. So the store's directory
 * exists only as a whole store: a second process never sees a store in
 * the making, and a make that fails or is killed leaves no store, so the
 * next run makes it again. The next make removes each directory in the
 * making a killed make left. A rename that a second process refuses on
 * Windows is tried again for a short time, and then the make fails with
 * the code of the refusal, so the entry gets a cause and the run goes on.
 * A directory that exists is used as it is: a call on a directory that is
 * no repository, which this code does not make, fails, because `--git-dir`
 * stops the search of git in the directories above.
 */
export async function ensureStore(git: RelatedGit, checkpointRoot: string, identity: string, platform: NodeJS.Platform = process.platform, rename: (from: string, to: string) => void = renameSync): Promise<StoreMade> {
  const path = storePath(checkpointRoot, identity);
  if (existsSync(path)) {
    if (existsSync(join(path, 'HEAD'))) return { kind: 'made', path };
    // Not made by this code, or changed since: git says why it is no repository, and nothing else runs there.
    const outcome = await git.run(path, ['rev-parse', '--git-dir']);
    return outcome.ok ? { kind: 'made', path } : { kind: 'failed', outcome, what: 'git rev-parse' };
  }
  return withStoreLock(checkpointRoot, identity, async (): Promise<StoreMade> => {
    if (existsSync(path)) return { kind: 'made', path };
    const directory = storeDirectory(checkpointRoot);
    const prefix = `${storeName(identity)}${makingInfix}`;
    mkdirSync(directory, { recursive: true });
    // Only the holder of the lock makes this store, so each directory in the making is from a make that was killed.
    for (const name of readdirSync(directory)) if (name.startsWith(prefix)) rmSync(join(directory, name), { recursive: true, force: true });
    const making = join(directory, `${prefix}${String(process.pid)}`);
    mkdirSync(making);
    const steps: [string, readonly string[]][] = [
      ['git init --bare', ['init', '--bare', '--quiet', '--template=']],
      // The path the store has once it is made, not the path of its making.
      ['git config', ['config', 'core.hooksPath', join(path, 'no-hooks')]],
      ['git config', ['config', 'core.symlinks', 'false']],
      ...(platform === 'win32' ? [['git config', ['config', 'core.longpaths', 'true']] as [string, readonly string[]]] : []),
    ];
    for (const [what, args] of steps) {
      const outcome = await git.run(making, args);
      if (!outcome.ok) {
        rmSync(making, { recursive: true, force: true });
        return { kind: 'failed', outcome, what };
      }
    }
    const refused = await renameWhenFree(making, path, rename);
    if (refused === null) return { kind: 'made', path };
    try {
      rmSync(making, { recursive: true, force: true });
    } catch {
      // The next make removes it.
    }
    return { kind: 'failed', outcome: { ok: false, status: null, stdout: '', stderr: '', timedOut: false, stdoutOverflow: false, spawnError: `the new store could not be renamed into place (${refused})` }, what: 'the rename of the new store' };
  });
}

/** Whether the bare repository at `path` holds `commit`. */
export async function storeHas(git: RelatedGit, path: string, commit: string): Promise<boolean> {
  return (await git.run(path, ['cat-file', '-e', `${commit}^{commit}`])).ok;
}

/**
 * Fetch `commit` from `source`, a local clone's git directory or the
 * address of the remote, into the bare repository of `identity` with the
 * depth 1 and no tag, and keep it with `refs/related/<commit>`, under the
 * lock of the store. The fetch starts no automatic maintenance: in the
 * background it could outlive the lock, and in the foreground the
 * collection of garbage of a large repository could pass the time limit of
 * the fetch. A store holds only commits fetched with the depth 1, so it
 * grows by one pack or a few objects for each commit. The source comes
 * after `--`, so git cannot read it as an option. Gives the failed call,
 * or null.
 */
export async function fetchIntoStore(git: RelatedGit, checkpointRoot: string, identity: string, source: string, commit: string): Promise<{ readonly outcome: GitOutcome; readonly what: string } | null> {
  const path = storePath(checkpointRoot, identity);
  return withStoreLock(checkpointRoot, identity, async () => {
    const fetched = await git.run(path, ['fetch', '--quiet', '--no-auto-maintenance', '--depth', '1', '--no-tags', '--', source, commit]);
    if (!fetched.ok) return { outcome: fetched, what: 'git fetch' };
    const kept = await git.run(path, ['update-ref', `refs/related/${commit}`, commit]);
    return kept.ok ? null : { outcome: kept, what: 'git update-ref' };
  });
}
