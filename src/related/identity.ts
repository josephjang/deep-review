/**
 * The identity of a repository, a pattern of the permitted list, a
 * revision and the address of a remote (R1, R6 of a review that reads
 * related repositories; the section "The identity of a repository" of its
 * design). Pure: nothing here reads a file, runs git or touches the
 * network, so the settings, the check of the namer's answer, the local
 * clones and the fetch all read one grammar.
 */
import type { GitHubRepository } from '../github/pull-request.ts';

/** The most characters an identity or a pattern holds. */
export const maxIdentityLength = 300;

/** The most segments the path of an identity holds. */
export const maxPathSegments = 10;

/** A label of a name of the DNS, in lower case. */
const hostLabel = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';

/** A host: a name of the DNS, with an optional port, in lower case. */
const hostPattern = new RegExp(`^${hostLabel}(?:\\.${hostLabel})*(?::(?:[1-9][0-9]{0,4}))?$`);

/** A segment of the path of an identity: letters, digits and `.`, `_`, `-` and `~`. */
const segmentPattern = /^[A-Za-z0-9._~-]+$/;

/** A segment of the path of a pattern: a segment of an identity that can also hold `*`. */
const patternSegmentPattern = /^[A-Za-z0-9._~*-]+$/;

/** An identity split into its host, in lower case, and its path, as the text gave it. */
export interface Identity {
  readonly host: string;
  readonly path: string;
}

/** Whether a host is a name of the DNS with an optional port no higher than 65535, once in lower case. */
function validHost(host: string): boolean {
  if (!hostPattern.test(host)) return false;
  const port = host.split(':')[1];
  return port === undefined || Number(port) <= 65535;
}

/** Why the segments of a path are not the path of an identity, or of a pattern when `wildcards` is true; null when they are. */
function pathProblem(segments: readonly string[], wildcards: boolean): string | null {
  if (segments.length === 0 || segments.length > maxPathSegments) return `the path has 1 to ${String(maxPathSegments)} segments`;
  for (const segment of segments) {
    if (!(wildcards ? patternSegmentPattern : segmentPattern).test(segment)) return `the segment "${segment}" holds a character other than letters, digits, ".", "_", "-" and "~"${wildcards ? ' and "*"' : ''}`;
    if (segment === '.' || segment === '..') return `the segment "${segment}" is . or ..`;
  }
  const last = segments.at(-1)!;
  if (last.toLowerCase().endsWith('.git')) return 'the path ends with .git';
  return null;
}

/** The host and the path of an identity or a pattern, or why it is neither: its form is `host/path`. */
function split(text: string, wildcards: boolean): { identity: Identity } | { problem: string } {
  if (text.length === 0 || text.length > maxIdentityLength) return { problem: `an identity has 1 to ${String(maxIdentityLength)} characters` };
  const slash = text.indexOf('/');
  if (slash <= 0) return { problem: 'an identity is a host, a slash and a path, such as git.example.com/shop/billing-db' };
  const host = text.slice(0, slash).toLowerCase();
  if (!validHost(host)) return { problem: `"${text.slice(0, slash)}" is not a host, a name of the DNS with an optional port${wildcards && host.includes('*') ? '; the host of a pattern holds no wildcard character' : ''}` };
  const path = text.slice(slash + 1);
  const problem = pathProblem(path.split('/'), wildcards);
  return problem === null ? { identity: { host, path } } : { problem };
}

/** Why `text` is not an identity (R1), or null when it is one. */
export function identityProblem(text: string): string | null {
  const parsed = split(text, false);
  return 'problem' in parsed ? parsed.problem : null;
}

/** The identity `text` names, its host in lower case, or null when it is not one. */
export function parseIdentity(text: string): Identity | null {
  const parsed = split(text, false);
  return 'problem' in parsed ? null : parsed.identity;
}

/** An identity as one text: its host, a slash and its path. */
export const identityText = (identity: Identity): string => `${identity.host}/${identity.path}`;

/** An identity as the comparisons read it: in lower case, host and path, since the comparison ignores the case of letters (R1). */
export const comparableIdentity = (text: string): string => text.toLowerCase();

/** Whether 2 identities name the same repository, with no difference of case. */
export const sameIdentity = (a: string, b: string): boolean => comparableIdentity(a) === comparableIdentity(b);

/**
 * The owner of an identity (R3 of the related repositories of a listed
 * owner): the identity without its last segment, in lower case, so 2
 * owners compare as texts. Null for a path of one segment, which has no
 * owner, and for a text that is not an identity.
 */
export function ownerOf(identity: string): string | null {
  const parsed = parseIdentity(identity);
  if (parsed === null) return null;
  const end = parsed.path.lastIndexOf('/');
  return end < 0 ? null : comparableIdentity(`${parsed.host}/${parsed.path.slice(0, end)}`);
}

/** Whether the owner of an identity is in an owner list, with no difference of case (R3 of the related repositories of a listed owner): only that whole owner, so a listed group permits no repository of its subgroups. */
export function ownerListed(owners: readonly string[], identity: string): boolean {
  const owner = ownerOf(identity);
  return owner !== null && owners.some((listed) => comparableIdentity(listed) === owner);
}

/**
 * Why `text` is not an owner of the owner list (R1, TD8 of the related
 * repositories of a listed owner), or null when it is one: an identity with
 * no wildcard character, whose path leaves a segment for the name of a
 * repository.
 */
export function ownerProblem(text: string): string | null {
  if (text.includes('*')) return 'an owner holds no wildcard character';
  const parsed = split(text, false);
  if ('problem' in parsed) return parsed.problem;
  if (parsed.identity.path.split('/').length >= maxPathSegments) return `the path of an owner has 1 to ${String(maxPathSegments - 1)} segments, since the path of its repository has one more`;
  return null;
}

/** The identity of the repository of a pull request as the run recorded it. */
export const pullRequestIdentity = (pullRequest: { readonly host: string; readonly owner: string; readonly repository: string }): string => `${pullRequest.host}/${pullRequest.owner}/${pullRequest.repository}`;

/** The identity in the form the record keeps: its host in lower case and its path as given; the text itself when it is not an identity. */
export function normalIdentity(text: string): string {
  const identity = parseIdentity(text);
  return identity === null ? text : identityText(identity);
}

/** Why `text` is not a pattern of the permitted list (R1), or null when it is one: an identity whose path can hold `*` and `**`, with a literal host. */
export function patternProblem(text: string): string | null {
  const parsed = split(text, true);
  return 'problem' in parsed ? parsed.problem : null;
}

/** Whether a pattern holds a wildcard character, which permits only what the base names (PD21). */
export const hasWildcard = (pattern: string): boolean => pattern.includes('*');

/** A character of a segment, escaped for a regular expression. */
const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');

/**
 * The regular expression of the path of a pattern, as git compares a path
 * with a glob pathspec: `*` matches a part of one segment, a segment `**`
 * matches zero or more segments, and any other run of `*` reads as one.
 */
function pathExpression(path: string): RegExp {
  const segments = path.toLowerCase().split('/');
  const parts = segments.map((segment, index) => {
    const last = index === segments.length - 1;
    if (segment === '**') return last ? '.*' : '(?:[^/]+/)*';
    return `${segment.split(/\*+/).map(escaped).join('[^/]*')}${last ? '' : '/'}`;
  });
  return new RegExp(`^${parts.join('')}$`);
}

/** Whether `pattern` matches the identity `identity`, with no difference of case; false when either is not in its form. */
export function matchesPattern(pattern: string, identity: string): boolean {
  const parsedPattern = split(pattern, true);
  const parsedIdentity = parseIdentity(identity);
  if ('problem' in parsedPattern || parsedIdentity === null) return false;
  if (parsedPattern.identity.host !== parsedIdentity.host) return false;
  return pathExpression(parsedPattern.identity.path).test(parsedIdentity.path.toLowerCase());
}

/** A text with each run of white space changed to one space, as the check compares a quote with its text. */
export const spaced = (text: string): string => text.replaceAll(/\s+/g, ' ');

/**
 * Whether `text` names the path of the identity or the last segment of
 * that path as a whole word, with no difference of case (PD21 of the
 * requirements). Letters of the name inside a longer word name nothing:
 * "rapid" does not name `api`.
 */
export function namesRepository(text: string, repository: string): boolean {
  const identity = parseIdentity(repository);
  if (identity === null) return false;
  const words = spaced(text).toLowerCase();
  const path = identity.path.toLowerCase();
  return namesWhole(words, path) || namesWhole(words, path.split('/').at(-1)!);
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

/** The kinds of a revision an entry can give (Table 2 of the design). */
export const revisionKinds = ['commit', 'tag', 'branch', 'pull-request'] as const;
export type RevisionKind = (typeof revisionKinds)[number];

/** A revision as an entry gives it. */
export interface Revision {
  readonly kind: RevisionKind;
  readonly name: string;
}

/** The fewest and the most hexadecimal characters of the name of a commit: SHA-1 only (NG6 of the design). */
export const shortestCommitName = 7;
export const fullCommitNameLength = 40;

const commitNamePattern = /^[0-9a-f]+$/;

/**
 * Why `name` is not a name of a branch or of a tag, or null when it is
 * one: what `git check-ref-format refs/heads/<name>` accepts, which reads
 * no repository, and no `*`, `?` or `[`, and no leading `-`. The rules are
 * git's, written here so no check of a name starts a process.
 */
export function refNameProblem(name: string): string | null {
  if (name.length === 0 || name.length > 255) return 'a name has 1 to 255 characters';
  if (name.startsWith('-')) return 'a name does not start with -';
  if (name === '@') return 'a name is not @';
  if (name.startsWith('/') || name.endsWith('/') || name.includes('//')) return 'a name has no empty part between slashes';
  if (name.endsWith('.')) return 'a name does not end with .';
  if (name.includes('..')) return 'a name holds no ..';
  if (name.includes('@{')) return 'a name holds no @{';
  // A control character, a space or a character git reads in a revision or a glob.
  if (/[\x00-\x20\x7f~^:?*[\\]/.test(name)) return 'a name holds no control character, space, ~, ^, :, ?, *, [ or \\';
  for (const part of name.split('/')) {
    if (part.startsWith('.')) return 'no part of a name starts with .';
    if (part.endsWith('.lock')) return 'no part of a name ends with .lock';
  }
  return null;
}

/** Why a revision is not in the form of its kind, or null: the name of a branch or a tag as `refNameProblem` reads it, the number of a pull request as digits, the name of a commit as 7 to 40 hexadecimal characters. */
export function revisionProblem(revision: Revision): string | null {
  switch (revision.kind) {
    case 'branch':
    case 'tag':
      return refNameProblem(revision.name);
    case 'pull-request':
      return /^[1-9][0-9]{0,9}$/.test(revision.name) ? null : 'the number of a pull request is digits only';
    case 'commit': {
      const name = revision.name.toLowerCase();
      if (!commitNamePattern.test(name)) return 'the name of a commit is hexadecimal characters only';
      if (name.length < shortestCommitName || name.length > fullCommitNameLength) return `the name of a commit has ${String(shortestCommitName)} to ${String(fullCommitNameLength)} hexadecimal characters`;
      return null;
    }
  }
}

/** A revision in the form the record keeps: the name of a commit in lower case, each other name as given. */
export const normalRevision = (revision: Revision): Revision => (revision.kind === 'commit' ? { kind: 'commit', name: revision.name.toLowerCase() } : revision);

/** Whether the name of a commit is a full name: 40 characters. */
export const isFullCommitName = (name: string): boolean => name.length === fullCommitNameLength && commitNamePattern.test(name);

/** The forms of an address of a remote that give an identity. */
export type AddressForm = 'https' | 'ssh' | 'scp';

/** What the address of a remote gives (the design's section "The identity of a repository"): the identity, the form, and for SSH the user and the port, which the identity leaves out. */
export interface RemoteAddress {
  readonly identity: string;
  readonly form: AddressForm;
  /** The user of an SSH address, or null; an address of HTTPS loses its user. */
  readonly user: string | null;
  /** The port of an `ssh://` address, or null; the port of HTTPS is in the host of the identity. */
  readonly port: number | null;
}

/** The identity of a host and a path from an address, with the trailing slashes and `.git` removed; null when they are not an identity. */
function identityOfAddress(host: string, path: string): string | null {
  const trimmed = path.replace(/^\/+/, '').replace(/\/+$/, '').replace(/\.git$/i, '').replace(/\/+$/, '');
  const identity = parseIdentity(`${host}/${trimmed}`);
  return identity === null ? null : identityText(identity);
}

/**
 * The identity the address of a remote gives, or null for an address of
 * any other form or one whose host and path are not an identity. Three
 * forms are known: `https://host/path`, `ssh://user@host/path` and
 * `user@host:path`. The user and the password of an address of HTTPS are
 * ignored, as is the password of an `ssh://` address, whose user is the
 * text before its first `:`; the port of an SSH address is left out of
 * the identity, since the port of SSH is not the port of HTTPS on one host.
 */
export function parseAddress(address: string): RemoteAddress | null {
  const url = /^(https|ssh):\/\/(?:([^@/]*)@)?([^/:]+)(?::([0-9]{1,5}))?(\/.*)?$/i.exec(address);
  if (url !== null) {
    const scheme = url[1]!.toLowerCase();
    const host = url[3]!.toLowerCase();
    const port = url[4] === undefined ? null : Number(url[4]);
    const path = url[5] ?? '';
    if (port !== null && (port < 1 || port > 65535)) return null;
    if (scheme === 'https') {
      const identity = identityOfAddress(port === null ? host : `${host}:${String(port)}`, path);
      return identity === null ? null : { identity, form: 'https', user: null, port: null };
    }
    const identity = identityOfAddress(host, path);
    const userName = (url[2] ?? '').split(':', 1)[0] ?? '';
    const user = userName === '' ? null : userName;
    return identity === null ? null : { identity, form: 'ssh', user, port };
  }
  const scp = /^([A-Za-z0-9._-]+)@([^/:]+):(.+)$/.exec(address);
  if (scp !== null) {
    const identity = identityOfAddress(scp[2]!.toLowerCase(), scp[3]!);
    return identity === null ? null : { identity, form: 'scp', user: scp[1]!, port: null };
  }
  return null;
}

/**
 * The address code passes to git for `identity`, in the form of
 * `template`: the address of a remote of the clone under review whose host
 * is the host of the identity, or null for `https://` and the identity.
 * Code builds the address again from its parts, so a user name, a password
 * or a token of the template never reaches a call; for SSH it keeps the
 * user and the port (the design's section "The commit of an entry").
 */
export function addressOf(identity: string, template: RemoteAddress | null): string {
  const parsed = parseIdentity(identity);
  if (parsed === null) throw new Error(`An address is built only for an identity, and "${identity}" is none`);
  if (template === null || template.form === 'https') return `https://${parsed.host}/${parsed.path}`;
  const user = template.user === null ? '' : `${template.user}@`;
  if (template.form === 'scp') return `${user}${parsed.host}:${parsed.path}`;
  return `ssh://${user}${parsed.host}${template.port === null ? '' : `:${String(template.port)}`}/${parsed.path}`;
}

/** The host of an identity, which for an SSH address is a host with no port. */
export const hostOf = (identity: string): string | null => parseIdentity(identity)?.host ?? null;

/**
 * The repository of GitHub that an identity names, the only kind GitHub can
 * answer for (the section "The check in 2 steps" of the design of the
 * related repositories of a listed owner): its host, its owner and its
 * name, from a path of exactly 2 segments. Null for a path of 1 segment or
 * of 3 and more, and for a text that is not an identity. The check of an
 * entry that a listed owner permits and the questions to GitHub both read
 * this one rule.
 */
export function gitHubRepositoryOf(identity: string): GitHubRepository | null {
  const parsed = parseIdentity(identity);
  const [owner, repository, ...rest] = parsed?.path.split('/') ?? [];
  if (parsed === null || owner === undefined || repository === undefined || rest.length > 0) return null;
  return { host: parsed.host, owner, repository };
}
