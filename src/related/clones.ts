/**
 * The local sources of a run (the design's section "The local clones" of
 * a review that reads related repositories): the clone under review and
 * each clone that a path of `related.clones` names or contains. A local
 * source is a clone, the name of one of its remotes, and the identity that
 * the address of that remote gives. Only the local configuration of a
 * clone counts (TD14), so an address of the global configuration gives no
 * clone an identity. A partial clone gives no source, since a command
 * there can fetch on demand and write in it. Code reads the clones and
 * writes in none of them.
 */
import { existsSync, lstatSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { parseAddress, sameIdentity, type Revision } from './identity.ts';
import type { RelatedGit } from './git.ts';
import { maxCloneDirectories, maxCloneLevels } from './limits.ts';

/** One local source: a clone, one of its remotes and the identity its address gives. */
export interface LocalSource {
  /** The git directory of the clone, which each call names with `--git-dir`. */
  readonly gitDir: string;
  /** The path the clone was found at, which a detail of a failure hides. */
  readonly path: string;
  readonly remote: string;
  readonly identity: string;
  /** Whether the clone is bare, so its branches are the copy of the remote. */
  readonly bare: boolean;
  /** How many remotes the clone has: with 2 or more, a tag or a branch of a bare clone can come from each, and does not count. */
  readonly remotes: number;
  /** Whether the source is the store of a recorded run, which a replay reads (the section "A resumed run, a continued run and a replay" of the design): it keeps each commit at `refs/related/<commit>` and records no revision. */
  readonly recordedStore?: true;
}

/** The local sources of a run, and a line for standard error for each path that gave none or that the search did not complete. */
export interface LocalSources {
  readonly sources: readonly LocalSource[];
  readonly notes: readonly string[];
}

/** The git directory of the clone at `path`, or null when the path is no clone: `.git` as a directory or as a file that names one, or the path itself for a bare clone. A `.git` file that cannot be read makes the path no clone, so it ends no search. */
export function gitDirectoryOf(path: string): string | null {
  const dotGit = join(path, '.git');
  let stats;
  try {
    stats = lstatSync(dotGit);
  } catch {
    stats = null;
  }
  if (stats?.isDirectory() === true) return dotGit;
  if (stats?.isFile() === true) {
    let text;
    try {
      text = readFileSync(dotGit, 'utf8');
    } catch {
      return null;
    }
    const named = /^gitdir:\s*(.+?)\s*$/m.exec(text);
    if (named === null) return null;
    return isAbsolute(named[1]!) ? named[1]! : resolve(path, named[1]!);
  }
  const isBare = ['HEAD', 'objects', 'refs'].every((name) => existsSync(join(path, name)));
  return isBare ? path : null;
}

/**
 * The clones that the paths of `related.clones` name, in the order of the
 * list: a path that is a clone, or each clone below a directory, found one
 * level at a time in the order of the names, at most 3 levels down. The
 * search does not go below a clone, follows no symbolic link, reads no
 * directory whose name starts with `.`, and reads at most 2000 directories
 * for all the paths together; a search that stops there names the path it
 * did not complete.
 */
export function findClones(paths: readonly string[]): { readonly clones: readonly { readonly path: string; readonly gitDir: string }[]; readonly notes: readonly string[] } {
  const clones: { path: string; gitDir: string }[] = [];
  const notes: string[] = [];
  let read = 0;
  for (const root of paths) {
    let rootStats;
    try {
      rootStats = statSync(root);
    } catch {
      notes.push(`related.clones: ${root} does not exist`);
      continue;
    }
    if (!rootStats.isDirectory()) {
      notes.push(`related.clones: ${root} is not a directory`);
      continue;
    }
    const rootGitDir = gitDirectoryOf(root);
    if (rootGitDir !== null) {
      clones.push({ path: root, gitDir: rootGitDir });
      continue;
    }
    let level = [root];
    let stopped = false;
    for (let depth = 1; depth <= maxCloneLevels && level.length > 0 && !stopped; depth += 1) {
      const next: string[] = [];
      for (const directory of level) {
        if (read >= maxCloneDirectories) {
          notes.push(`related.clones: the search for clones stopped at ${String(maxCloneDirectories)} directories, before it completed ${root}`);
          stopped = true;
          break;
        }
        read += 1;
        let names: string[];
        try {
          names = readdirSync(directory).sort();
        } catch {
          continue;
        }
        for (const name of names) {
          if (name.startsWith('.')) continue;
          const path = join(directory, name);
          let stats;
          try {
            stats = lstatSync(path);
          } catch {
            continue;
          }
          if (!stats.isDirectory()) continue;
          const gitDir = gitDirectoryOf(path);
          if (gitDir !== null) clones.push({ path, gitDir });
          else next.push(path);
        }
      }
      level = next;
    }
  }
  return { clones, notes };
}

/** The local configuration of a clone that names its remotes, whether it is bare, and whether it is partial. */
interface CloneConfiguration {
  readonly urls: readonly (readonly [remote: string, url: string])[];
  readonly bare: boolean;
  readonly partial: boolean;
}

/**
 * A boolean of git configuration as git reads it, or null when git would
 * call it no boolean: a key with no value (null) is true, the empty text is
 * false, `true`, `yes` and `on` are true and `false`, `no` and `off` are
 * false in any case, and an integer is true unless it is 0.
 */
export function gitBoolean(value: string | null): boolean | null {
  if (value === null) return true;
  const lower = value.toLowerCase();
  if (lower === '' || lower === 'false' || lower === 'no' || lower === 'off') return false;
  if (lower === 'true' || lower === 'yes' || lower === 'on') return true;
  return /^[+-]?[0-9]+$/.test(lower) ? Number(lower) !== 0 : null;
}

/** Read the local configuration of the clone at `gitDir`, or null when git refuses to read it. */
async function cloneConfiguration(git: RelatedGit, gitDir: string): Promise<CloneConfiguration | null> {
  const outcome = await git.run(gitDir, ['config', '--local', '-z', '--get-regexp', '^(remote\\..+\\.(url|promisor)|extensions\\.partialclone|core\\.bare)$']);
  // Exit 1 is no key at all: a clone with no remote.
  if (!outcome.ok && outcome.status !== 1) return null;
  const urls: [string, string][] = [];
  let bare = false;
  let partial = false;
  for (const record of outcome.stdout.split('\0')) {
    if (record === '') continue;
    const newline = record.indexOf('\n');
    const key = newline < 0 ? record : record.slice(0, newline);
    // A key with no value, which git reads as the boolean true, comes with no newline.
    const value = newline < 0 ? null : record.slice(newline + 1);
    const lower = key.toLowerCase();
    if (lower === 'core.bare') bare = gitBoolean(value) === true;
    else if (lower === 'extensions.partialclone') partial = true;
    // A promisor that is no boolean counts as one that is set, so a clone that may fetch on demand is never read.
    else if (lower.startsWith('remote.') && lower.endsWith('.promisor')) partial ||= gitBoolean(value) !== false;
    else if (lower.startsWith('remote.') && lower.endsWith('.url')) urls.push([key.slice('remote.'.length, -'.url'.length), value ?? '']);
  }
  return { urls, bare, partial };
}

/**
 * The local sources of the clone at `path` with the git directory
 * `gitDir`: one for each remote whose address gives an identity. A clone
 * gives none when git refuses to read it, when it is partial, or when no
 * address gives an identity, and the line for standard error says which.
 */
export async function sourcesOfClone(git: RelatedGit, path: string, gitDir: string, name: string): Promise<{ readonly sources: readonly LocalSource[]; readonly note: string | null; readonly identityless: boolean }> {
  const configuration = await cloneConfiguration(git, gitDir);
  if (configuration === null) return { sources: [], note: `${name}: git refuses to read the clone at ${path}`, identityless: false };
  if (configuration.partial) return { sources: [], note: `${name}: ${path} is a partial clone, which can fetch from its remote on demand, so the run reads nothing from it`, identityless: false };
  const remotes = new Set(configuration.urls.map(([remote]) => remote)).size;
  const sources = configuration.urls.flatMap(([remote, url]) => {
    const address = parseAddress(url);
    return address === null ? [] : [{ gitDir, path, remote, identity: address.identity, bare: configuration.bare, remotes }];
  });
  return { sources, note: sources.length === 0 ? `${name}: no address of a remote of ${path} gives the identity of a repository` : null, identityless: sources.length === 0 };
}

/**
 * The local sources of a run, in this order: the clone under review, whose
 * git directory is `reviewed` (null when the run has none), and then each
 * clone of `related.clones` in the order the search finds it.
 */
export async function localSources(git: RelatedGit, reviewed: { readonly path: string; readonly gitDir: string } | null, clonePaths: readonly string[]): Promise<LocalSources> {
  const found = findClones(clonePaths);
  const notes = [...found.notes];
  const sources: LocalSource[] = [];
  if (reviewed !== null) {
    const ofReviewed = await sourcesOfClone(git, reviewed.path, reviewed.gitDir, 'the clone under review');
    sources.push(...ofReviewed.sources);
    // A clone under review whose remotes give no identity, as a clone of a fork alone, is common and no fault: code then asks the remote.
    if (ofReviewed.note !== null && !ofReviewed.identityless) notes.push(ofReviewed.note);
  }
  for (const clone of found.clones) {
    const of = await sourcesOfClone(git, clone.path, clone.gitDir, 'related.clones');
    sources.push(...of.sources);
    if (of.note !== null) notes.push(of.note);
  }
  return { sources, notes };
}

/** The local sources of `identity`, in the order of the run. */
export const sourcesOf = (sources: readonly LocalSource[], identity: string): LocalSource[] => sources.filter((source) => sameIdentity(source.identity, identity));

/**
 * The refs of a source: those of its remote; with one remote, its tags
 * too, and in a bare clone its branches too. A commit of a second remote,
 * of a local branch of a clone with a worktree or of no ref is not a
 * commit of the identity. The store of a recorded run has the refs it
 * keeps its commits with.
 */
export function refsOfSource(source: LocalSource): string[] {
  if (source.recordedStore === true) return ['refs/related'];
  return [`refs/remotes/${source.remote}`, ...(source.remotes === 1 ? ['refs/tags'] : []), ...(source.remotes === 1 && source.bare ? ['refs/heads'] : [])];
}

/** Whether a ref of the source contains `commit` (question 1). */
export async function sourceContains(git: RelatedGit, source: LocalSource, commit: string): Promise<boolean> {
  const has = await git.run(source.gitDir, ['cat-file', '-e', `${commit}^{commit}`]);
  if (!has.ok) return false;
  const containing = await git.run(source.gitDir, ['for-each-ref', '--count=1', '--format=%(objectname)', '--contains', commit, ...refsOfSource(source)]);
  return containing.ok && containing.stdout.trim() !== '';
}

/** The commits whose names start with `name` that a ref of the source contains (question 2): one is an answer, and none or more than one is none. */
export async function sourceCommitsOf(git: RelatedGit, source: LocalSource, name: string): Promise<string[]> {
  const listed = await git.run(source.gitDir, ['rev-parse', `--disambiguate=${name}`]);
  if (!listed.ok) return [];
  const commits: string[] = [];
  for (const object of listed.stdout.split(/\r?\n/).map((line) => line.trim()).filter((line) => /^[0-9a-f]{40}$/.test(line))) {
    const kind = await git.run(source.gitDir, ['cat-file', '-t', object]);
    if (kind.ok && kind.stdout.trim() === 'commit' && (await sourceContains(git, source, object))) commits.push(object);
  }
  return [...new Set(commits)];
}

/**
 * The ref in which the source recorded `revision` at its last fetch
 * (question 3), or null: a branch of its remote, or of a bare clone with
 * one remote; the default branch of its remote, or `HEAD` of such a bare
 * clone; a tag of a clone with one remote. Code never reads a local branch
 * of a clone with a worktree (TD15), and a pull request has no such ref.
 * The store of a recorded run records no revision.
 */
export function recordedRefOf(source: LocalSource, revision: Revision | null): string | null {
  if (source.recordedStore === true) return null;
  const single = source.remotes === 1;
  if (revision === null) return source.bare ? (single ? 'HEAD' : null) : `refs/remotes/${source.remote}/HEAD`;
  if (revision.kind === 'branch') return source.bare ? (single ? `refs/heads/${revision.name}` : null) : `refs/remotes/${source.remote}/${revision.name}`;
  if (revision.kind === 'tag') return single ? `refs/tags/${revision.name}` : null;
  return null;
}

/** The commit the source recorded for `revision` at its last fetch, after an annotated tag, or null. */
export async function sourceRecorded(git: RelatedGit, source: LocalSource, revision: Revision | null): Promise<string | null> {
  const ref = recordedRefOf(source, revision);
  if (ref === null) return null;
  const outcome = await git.run(source.gitDir, ['rev-parse', '--verify', '--quiet', '--end-of-options', `${ref}^{commit}`]);
  const commit = outcome.stdout.trim();
  return outcome.ok && /^[0-9a-f]{40}$/.test(commit) ? commit : null;
}
