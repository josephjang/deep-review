/**
 * The check of the namer's answer (R5, R6 of a review that reads related
 * repositories; the section "The answer of the namer and its checks" of
 * its design). Each entry, in the order of the answer, gets `accepted` or
 * the first cause of Table 3 it meets: `malformed`, `no-source`,
 * `outside-list`, `needs-exact`, `not-confirmed`, `duplicate` or `limit`.
 * In a run of a pull request, an entry that only a listed owner permits
 * gets `waits`, since GitHub says who can read its repository, and
 * `settleReaders` then gives its last state (R3 to R6, R8 of the related
 * repositories of a listed owner). No entry refuses the answer: the engine
 * refuses an answer only when it does not match its schema.
 */
import { closeSync, lstatSync, openSync, readSync } from 'node:fs';
import { join } from 'node:path';
import type { RelatedEntry, RelatedNamed, RelatedSource } from '../checkpoint/events.ts';
import { listPermission, sameTarget } from '../checkpoint/related-state.ts';
import { sourcePath } from './paths.ts';
import type { IndexedNamerOutput, NamerOutput } from '../review/schemas.ts';
import { runGitSync } from '../runtime/git-sync.ts';
import { git, literal, records, type CommitMessage } from '../scope/git.ts';
import { hostOf, identityProblem, normalIdentity, normalRevision, ownerListed, parseIdentity, revisionProblem, sameIdentity, spaced } from './identity.ts';
import { maxQuoteLength, maxRelatedTrees } from './limits.ts';
import { readerCondition, type VisibilityOf } from './readers.ts';

/** The most bytes of a file that the check reads. */
export const maxSourceFileBytes = 1024 * 1024;

/** The fewest characters other than white space that a quote holds; a shorter quote is in nearly each text. */
export const shortestQuote = 3;

/** The 2 states of a file that a source of the kind `file` names: its text at the base and after the change, each null when that state holds no regular file at the path. */
export interface FileStates {
  readonly base: string | null;
  readonly change: string | null;
}

/** What the check reads beyond the answer. */
export interface NamerCheckInput {
  /** Look up one numbered document in verified evidence, only on indexed attempts. */
  readonly documentText?: (number: string) => string | null;
  /** The permitted list as the run recorded it. */
  readonly permitted: readonly string[];
  /** The owner list as the run recorded it (R3 of the related repositories of a listed owner). */
  readonly owners: readonly string[];
  /** The identity of the repository of the pull request, or null in a run of no pull request, whose reader is the operator (R4, R5 of the related repositories of a listed owner). */
  readonly reviewed: string | null;
  /** The commits of the change from the base to the head, with their messages; none for a change with no commit or a history git could not read. */
  readonly commits: readonly CommitMessage[];
  /** The title and the description of the pull request as the namer's task gave them, the description cut as the task cut it; null in a run of no pull request. */
  readonly pullRequest: { readonly title: string; readonly body: string | null } | null;
  /** The 2 states of a path from the root of the repository, which the check asks only for a path that `sourcePath` accepts. */
  readonly fileOf: (path: string) => FileStates;
}

/**
 * Whether a path names a file of the repository: a path from its root as
 * git names a file, by the rule of `repositoryPath` in
 * `src/review/explanation-checks.ts` (no root, no drive, no backslash, no
 * NUL, and no empty, `.` or `..` name), and no name `.git`, with no
 * difference of case, so no source is a file of git itself.
 */
export { sourcePath };

/** The characters of a text, each code point once, as a limit of characters counts them. */
const characters = (text: string): number => [...text].length;

/** Whether a text holds the quote once both have each run of white space as one space; the quote is also trimmed at both ends. */
const holds = (text: string, quote: string): boolean => spaced(text).includes(spaced(quote).trim());

/** One entry of the answer as the record keeps its source: the field of its kind alone, and the name of a commit in lower case when it is hexadecimal. */
function recordedSource(source: (NamerOutput | IndexedNamerOutput)['entries'][number]['source']): RelatedSource {
  switch (source.kind) {
    case 'context':
      return { kind: 'context', document: source.document, quote: source.quote };
    case 'commit': {
      const commit = source.commit === null ? null : /^[0-9a-f]+$/i.test(source.commit) ? source.commit.toLowerCase() : source.commit;
      return { kind: 'commit', commit, quote: source.quote };
    }
    case 'pull-request':
      return { kind: 'pull-request', quote: source.quote };
    case 'file':
      return { kind: 'file', path: source.path, quote: source.quote };
  }
}

/** What the check of a source found: whether its text holds the quote, and for a file what each state holds, else null. */
interface SourceResult {
  readonly holds: boolean;
  readonly found: { readonly base: boolean; readonly change: boolean } | null;
}

/** The result of the check of a source: the text it names, and whether that text holds the quote. */
function checkSource(source: RelatedSource, input: NamerCheckInput, normalizedDocument: (number: string) => string | null): SourceResult {
  switch (source.kind) {
    case 'context': {
      const text = source.document === null ? null : normalizedDocument(source.document);
      return { holds: text !== null && text.includes(spaced(source.quote).trim()), found: null };
    }
    case 'commit': {
      if (source.commit === null || !/^[0-9a-f]+$/.test(source.commit)) return { holds: false, found: null };
      const prefix = source.commit;
      const named = input.commits.filter((commit) => commit.commit.startsWith(prefix));
      return { holds: named.length === 1 && holds(named[0]!.message, source.quote), found: null };
    }
    case 'pull-request': {
      const request = input.pullRequest;
      if (request === null) return { holds: false, found: null };
      return { holds: holds(request.title, source.quote) || (request.body !== null && holds(request.body, source.quote)), found: null };
    }
    case 'file': {
      if (source.path === null || !sourcePath(source.path)) return { holds: false, found: null };
      const states = input.fileOf(source.path);
      const found = { base: states.base !== null && holds(states.base, source.quote), change: states.change !== null && holds(states.change, source.quote) };
      return { holds: found.base || found.change, found };
    }
  }
}

/**
 * What a listed owner gives an entry that the permitted list does not
 * permit (R3 to R5 of the related repositories of a listed owner), or null
 * for an owner that is not listed. In a run of no pull request the operator
 * is the reader, and each reader of a pull request can read its repository,
 * so the entry is permitted. GitHub cannot answer for a repository of a
 * different host or for a path that is not an owner and a name, so code
 * does not confirm its readers. Each other entry waits for GitHub.
 */
function ownerPermission(repository: string, input: Pick<NamerCheckInput, 'owners' | 'reviewed'>): 'permitted' | 'not-confirmed' | 'waits' | null {
  if (!ownerListed(input.owners, repository)) return null;
  if (input.reviewed === null || sameIdentity(repository, input.reviewed)) return 'permitted';
  if (hostOf(repository) !== hostOf(input.reviewed) || parseIdentity(repository)?.path.split('/').length !== 2) return 'not-confirmed';
  return 'waits';
}

/** The state of an entry that is permitted: `duplicate` or `limit` by the accepted entries before it, else `accepted` (R6 of a review that reads related repositories). */
function placeState(accepted: readonly RelatedEntry[], entry: Pick<RelatedEntry, 'repository' | 'revision'>): 'accepted' | 'duplicate' | 'limit' {
  if (accepted.some((other) => sameTarget(other, entry))) return 'duplicate';
  return accepted.length >= maxRelatedTrees ? 'limit' : 'accepted';
}

/**
 * Each entry of the namer's answer as the record keeps it, with
 * `accepted`, `waits` or its cause (Table 3 of the design), and the note. The
 * identity of an entry in its form is recorded with its host in lower
 * case, and a revision in its form with the name of a commit in lower
 * case; each other field is recorded as the answer gave it. Each
 * permitted entry after one that waits waits too, because `duplicate` and
 * `limit` follow from the accepted entries before it (TD2 of the related
 * repositories of a listed owner).
 */
export function checkNamerAnswer(answer: NamerOutput | IndexedNamerOutput, input: NamerCheckInput): Omit<RelatedNamed, 'workerId'> {
  const entries: RelatedEntry[] = [];
  const documents = new Map<string, string | null>();
  // Verification, decoding and normalization are shared only by this answer.
  const normalizedDocument = (number: string): string | null => {
    if (!documents.has(number)) {
      const text = input.documentText?.(number) ?? null;
      documents.set(number, text === null ? null : spaced(text));
    }
    return documents.get(number) ?? null;
  };
  for (const given of answer.entries) {
    const identityOk = identityProblem(given.repository) === null;
    const revisionOk = given.revision === null || revisionProblem(given.revision) === null;
    const repository = identityOk ? normalIdentity(given.repository) : given.repository;
    const revision = given.revision === null ? null : revisionOk ? normalRevision(given.revision) : given.revision;
    const contradictory = 'document' in given.source && (
      (given.source.kind !== 'context' && given.source.document !== null)
      || (given.source.kind !== 'file' && given.source.path !== null)
      || (given.source.kind !== 'commit' && given.source.commit !== null)
    );
    const source = recordedSource(given.source);
    const recorded = (state: RelatedEntry['state'], found: RelatedEntry['found'] = null): RelatedEntry => ({ repository, revision, reason: given.reason, source, state, found });
    if (!identityOk || !revisionOk || characters(given.source.quote) > maxQuoteLength) {
      entries.push(recorded('malformed'));
      continue;
    }
    const result = contradictory || characters(given.source.quote.replaceAll(/\s/g, '')) < shortestQuote ? { holds: false, found: null } : checkSource(source, input, normalizedDocument);
    if (!result.holds) {
      entries.push(recorded('no-source', result.found));
      continue;
    }
    const listed = listPermission(input.permitted, { repository, source, found: result.found });
    const permission = listed === 'exact' || listed === 'wildcard' ? 'permitted' : ownerPermission(repository, input) ?? listed;
    if (permission !== 'permitted') {
      entries.push(recorded(permission, result.found));
      continue;
    }
    const waiting = entries.some((entry) => entry.state === 'waits');
    entries.push(recorded(waiting ? 'waits' : placeState(entries.filter((entry) => entry.state === 'accepted'), { repository, revision }), result.found));
  }
  return { entries, note: answer.note };
}

/** What `settleReaders` reads: the entries of the answer with their recorded states, the permitted list, the identity of the repository of the pull request, and each visibility that code asked for. */
export interface ReadersInput {
  readonly entries: readonly RelatedEntry[];
  readonly permitted: readonly string[];
  readonly reviewed: string;
  readonly visibilityOf: VisibilityOf;
}

/** The last state of an entry that waited, and whether the reader condition gave it. */
export interface SettledEntry {
  readonly place: number;
  readonly state: 'accepted' | 'duplicate' | 'limit' | 'not-confirmed';
  readonly byReaders: boolean;
}

/** The last state of each entry that waited, or the repository whose visibility the function needs first. */
export type Settled = { readonly kind: 'settled'; readonly entries: readonly SettledEntry[] } | { readonly kind: 'needs'; readonly repository: string };

/**
 * The last state of each entry that waits, in the order of the answer (R4,
 * R8 of the related repositories of a listed owner). An entry gets
 * `duplicate` or `limit` by the accepted entries before it, before code
 * asks GitHub for it (TD7); then the permitted list or the repository under
 * review permits it, or the reader condition decides. The function talks to
 * nothing: with a visibility that it does not have, it names the repository,
 * and the step asks GitHub and calls it again.
 */
export function settleReaders({ entries, permitted, reviewed, visibilityOf }: ReadersInput): Settled {
  const settled: SettledEntry[] = [];
  const accepted: RelatedEntry[] = [];
  for (const [index, entry] of entries.entries()) {
    if (entry.state === 'accepted') accepted.push(entry);
    if (entry.state !== 'waits') continue;
    const place = index + 1;
    let state: SettledEntry['state'] = placeState(accepted, entry);
    let byReaders = false;
    if (state === 'accepted') {
      const listed = listPermission(permitted, entry);
      if (listed !== 'exact' && listed !== 'wildcard' && !sameIdentity(entry.repository, reviewed)) {
        const condition = readerCondition(entry.repository, reviewed, visibilityOf);
        if (condition.kind === 'needs') return condition;
        byReaders = true;
        if (!condition.holds) state = 'not-confirmed';
      }
    }
    if (state === 'accepted') accepted.push(entry);
    settled.push({ place, state, byReaders });
  }
  return { kind: 'settled', entries: settled };
}

/** The bytes of a file of the worktree at a path from its root, at most `maxSourceFileBytes`, or null when a name on the way is not a directory or the file is not a regular file, a symbolic link included. */
function worktreeFile(worktree: string, path: string): Buffer | null {
  const names = path.split('/');
  let at = worktree;
  for (const [index, name] of names.entries()) {
    at = join(at, name);
    let stat;
    try {
      stat = lstatSync(at);
    } catch {
      return null;
    }
    if (index < names.length - 1 ? !stat.isDirectory() : !stat.isFile()) return null;
  }
  const descriptor = openSync(at, 'r');
  try {
    const buffer = Buffer.alloc(maxSourceFileBytes);
    let read = 0;
    for (let chunk = -1; chunk !== 0 && read < buffer.length; read += chunk) chunk = readSync(descriptor, buffer, read, buffer.length - read, read);
    return buffer.subarray(0, read);
  } finally {
    closeSync(descriptor);
  }
}

/** The bytes of the regular file at a path of a commit, at most `maxSourceFileBytes`, or null when the commit holds no regular file there; a symbolic link and a submodule are no regular file. */
function committedFile(worktree: string, commit: string, path: string): Buffer | null {
  const record = records(git(worktree, ['ls-tree', '-z', '-l', commit, '--', literal(path)]).toString('utf8')).find((line) => line.endsWith(`\t${path}`));
  const match = record === undefined ? null : /^(100[0-7]{3}) blob ([0-9a-f]+) +([0-9]+)\t/.exec(record);
  if (match === null) return null;
  if (Number(match[3]) <= maxSourceFileBytes) return git(worktree, ['cat-file', 'blob', match[2]!]);
  // A larger blob is read to the limit alone: git stops at the limit of the buffer, and what it printed until then is the start of the file.
  try {
    return runGitSync(['--no-optional-locks', 'cat-file', 'blob', match[2]!], { cwd: worktree, maxBuffer: maxSourceFileBytes, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    const printed = (error as { stdout?: unknown }).stdout;
    if (Buffer.isBuffer(printed) && printed.length > 0) return printed.subarray(0, maxSourceFileBytes);
    throw error;
  }
}

/**
 * The 2 states of a path for the check: the state at the base, read with
 * git at the recorded base, and the state after the change, read with git
 * at the head for a change of commits alone, and from the worktree for a
 * change that holds the working tree. A base that is the empty tree holds
 * no path. Each path is read once.
 */
export function changeFileStates(worktree: string, scope: { readonly base: string; readonly head: string }, withTree: boolean): (path: string) => FileStates {
  const read = new Map<string, FileStates>();
  const text = (bytes: Buffer | null): string | null => (bytes === null ? null : bytes.toString('utf8'));
  return (path) => {
    let states = read.get(path);
    if (states === undefined) {
      states = { base: text(committedFile(worktree, scope.base, path)), change: text(withTree ? worktreeFile(worktree, path) : committedFile(worktree, scope.head, path)) };
      read.set(path, states);
    }
    return states;
  };
}
