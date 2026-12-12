/**
 * The check of the namer's answer (R5, R6 of a review that reads related
 * repositories; the section "The answer of the namer and its checks" of
 * its design). Each entry, in the order of the answer, gets `accepted` or
 * the first cause of Table 3 it meets: `malformed`, `no-source`,
 * `outside-list`, `needs-exact`, `duplicate` or `limit`. No entry refuses
 * the answer: the engine refuses an answer only when it does not match its
 * schema.
 */
import { closeSync, lstatSync, openSync, readSync } from 'node:fs';
import { join } from 'node:path';
import type { RelatedEntry, RelatedNamed, RelatedSource } from '../checkpoint/events.ts';
import { sameTarget } from '../checkpoint/related-state.ts';
import { sourcePath } from './paths.ts';
import type { IndexedNamerOutput, NamerOutput } from '../review/schemas.ts';
import { runGitSync } from '../runtime/git-sync.ts';
import { git, literal, records, type CommitMessage } from '../scope/git.ts';
import { hasWildcard, identityProblem, matchesPattern, normalIdentity, normalRevision, parseIdentity, revisionProblem } from './identity.ts';
import { maxQuoteLength, maxRelatedTrees } from './limits.ts';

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

/** A text with each run of white space changed to one space, as the check compares a quote with its text. */
export const spaced = (text: string): string => text.replaceAll(/\s+/g, ' ');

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
 * Whether a pattern with a wildcard character counts for an entry (PD21 of
 * the requirements): its source is a file, the state at the base holds the
 * quote, and the quote names the path of the identity or the last segment
 * of that path as a whole word, with no difference of case. Letters of
 * the name inside a longer word name nothing: "rapid" does not name `api`.
 */
function wildcardCounts(repository: string, source: RelatedSource, result: SourceResult): boolean {
  if (source.kind !== 'file' || result.found?.base !== true) return false;
  const identity = parseIdentity(repository);
  if (identity === null) return false;
  const quote = spaced(source.quote).toLowerCase();
  const path = identity.path.toLowerCase();
  return namesWhole(quote, path) || namesWhole(quote, path.split('/').at(-1)!);
}

/** A letter, a digit, `-` or `_`: a character that continues a word of a name. */
const nameCharacter = /^[\p{L}\p{N}_-]$/u;

/**
 * Whether `text` holds `name` as a whole word: the character before it and
 * the character after it, where there is one, are no character of a name.
 * A `.` is a character of a name only when a letter or a digit follows it,
 * so a name at the end of a sentence, as in "a copy of CPython.", counts.
 * The suffix `.git` of a clone address ends a name, as in
 * `https://github.com/python/cpython.git` and in a file `.gitmodules`.
 */
function namesWhole(text: string, name: string): boolean {
  const continues = (at: number): boolean => {
    const character = text[at];
    if (character === undefined) return false;
    if (character === '.') {
      if (text.startsWith('.git', at) && !continues(at + '.git'.length)) return false;
      return /^[\p{L}\p{N}]$/u.test(text[at + 1] ?? '');
    }
    return nameCharacter.test(character);
  };
  for (let at = text.indexOf(name); at !== -1; at = text.indexOf(name, at + 1)) {
    if (!continues(at - 1) && !continues(at + name.length)) return true;
  }
  return false;
}

/**
 * Each entry of the namer's answer as the record keeps it, with
 * `accepted` or its cause (Table 3 of the design), and the note. The
 * identity of an entry in its form is recorded with its host in lower
 * case, and a revision in its form with the name of a commit in lower
 * case; each other field is recorded as the answer gave it.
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
    const matching = input.permitted.filter((pattern) => matchesPattern(pattern, repository));
    if (matching.length === 0) {
      entries.push(recorded('outside-list', result.found));
      continue;
    }
    if (matching.every(hasWildcard) && !wildcardCounts(repository, source, result)) {
      entries.push(recorded('needs-exact', result.found));
      continue;
    }
    const accepted = entries.filter((entry) => entry.state === 'accepted');
    if (accepted.some((entry) => sameTarget(entry, { repository, revision }))) {
      entries.push(recorded('duplicate', result.found));
      continue;
    }
    entries.push(recorded(accepted.length >= maxRelatedTrees ? 'limit' : 'accepted', result.found));
  }
  return { entries, note: answer.note };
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
