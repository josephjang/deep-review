/**
 * The prompt a replayed worker receives, made from the bytes a recorded
 * worker's launch froze: the same text, less the launcher's scratch note
 * (the replay's own launch adds one for its own scratch directory), with
 * the repository the scope block names, the directory its frozen blobs
 * are read from and the directory of each related tree replaced by where
 * the replay has them, the sentence on how
 * to run a probe made the one for the scratch directory the replayed
 * worker has or lacks, and, on request, with the role prompt replaced by
 * another. Nothing else changes, so a replayed verifier judges exactly
 * what the recorded one was asked.
 */
import { posix, win32 } from 'node:path';
import { directoryLabel, relatedHeading, rulesIntroduction, treesIntroduction } from '../related/scope.ts';
import { probeSentence } from '../review/tasks.ts';
import { composePrompt } from '../runtime/launcher.ts';
import { ReplayRefusedError } from './errors.ts';

/** A frozen blob a recorded prompt may name by path, and the path the replay reads it at. */
export interface FrozenBlob {
  readonly sha256: string;
  readonly path: string;
}

/** What a recorded prompt is rewritten with. */
export interface PromptRewrite {
  /** The scratch directory the recorded launch gave its worker, or null when it had none. */
  readonly scratch: string | null;
  /** The directory the replay's workers run in: the repository at the recorded head. */
  readonly tree: string;
  /** Every frozen blob of the recorded scope, at its path in the store the replay reads. */
  readonly blobs: readonly FrozenBlob[];
  /** The role prompt to put in place of the recorded one, or null to keep the recorded one. */
  readonly roleText: string | null;
  /** Whether the replayed worker has a scratch directory, which the probe sentence of a verifier's task follows (`probeSentence`); null for a task that asks for no probe, a run configured before runs on the record. */
  readonly probeScratch: boolean | null;
  /** The directory of the replay's related tree of each place, for a prompt whose scope block names related trees; none for a prompt that names none. */
  readonly relatedDirectoryOf?: (place: number) => string;
}

/**
 * Where a scope block names its repository, as `scopeHeader` in
 * `review/prompts.ts` writes it. The last one in a prompt is the scope
 * block's own: a candidate's text comes before the scope block and may
 * hold anything, and the patch that follows it is fenced with every line
 * prefixed.
 */
export const repositoryAnchor = '\n## Scope\n\nRepository: ';

/**
 * Where a composed prompt's task section starts, as `composeWorkerPrompt`
 * writes it after the role prompt. The first one in a prompt is the task
 * section's own, since no role prompt holds it and everything a model
 * wrote comes after.
 */
const taskAnchor = '\n## Task\n\nRole: ';

/** What precedes a frozen blob's path in a scope block: the cell before it in the table of changed files, or the sentence that names an oversized patch (`describePatch`). */
const blobPathIntroductions = ['| ', 'Read it at: '] as const;

const hasLineBreak = (text: string): boolean => /[\r\n]/.test(text);

/** Whether a recorded path is absolute on the host that recorded it, which need not be the one replaying it. */
const isRecordedAbsolute = (path: string): boolean => posix.isAbsolute(path) || win32.isAbsolute(path);

/**
 * The prompt an invocation carried, from the bytes its launch froze: those
 * bytes less the scratch note the launcher appended (`composePrompt`).
 * Refused when the bytes do not end with the note for the recorded
 * scratch directory, since the invocation's own text can then not be told
 * from what the launcher added.
 */
export function withoutScratchNote(recorded: string, scratch: string | null): string {
  const note = composePrompt('', scratch);
  if (!recorded.endsWith(note)) {
    throw new ReplayRefusedError(`The recorded prompt does not end with the launcher's scratch note for ${scratch ?? 'no scratch directory'}, so the invocation's own text cannot be recovered from it`);
  }
  return recorded.slice(0, recorded.length - note.length);
}

/**
 * Where a prompt's scope block starts: at its repository line. Every
 * search for what the scope block names starts here, so that a
 * candidate's text, which comes before it, is neither read nor rewritten.
 */
function scopeStart(prompt: string): number {
  const at = prompt.lastIndexOf(repositoryAnchor);
  if (at === -1) throw new ReplayRefusedError('The recorded prompt has no scope block naming its repository');
  return at;
}

/** Where the path of the scope block's repository line starts and ends in a prompt. */
function repositorySpan(prompt: string): { readonly start: number; readonly end: number } {
  const start = scopeStart(prompt) + repositoryAnchor.length;
  const end = prompt.indexOf('\n', start);
  if (end === -1) throw new ReplayRefusedError('The recorded prompt ends inside the line naming its repository');
  return { start, end };
}

/** The prompt with the repository its scope block names replaced by `tree`. */
export function withRepository(prompt: string, tree: string): string {
  if (tree.length === 0 || hasLineBreak(tree)) throw new ReplayRefusedError(`A replay's tree must be a path on one line, not ${JSON.stringify(tree)}`);
  const { start, end } = repositorySpan(prompt);
  return `${prompt.slice(0, start)}${tree}${prompt.slice(end)}`;
}

/**
 * The directory, with its closing separator, that a recorded prompt's
 * scope block names the frozen blobs of `blobs` under, read from the first
 * of them the scope block names; null when it names none, as a scope of
 * added files with an inline patch does. The directory is whatever stands
 * between the blob's hash and what the engine writes before a blob's path.
 */
export function recordedStorePrefix(prompt: string, blobs: readonly Pick<FrozenBlob, 'sha256'>[]): string | null {
  return storePrefixIn(prompt.slice(scopeStart(prompt)), blobs);
}

/** `recordedStorePrefix` for the text of a scope block, from its repository line on. */
function storePrefixIn(scope: string, blobs: readonly Pick<FrozenBlob, 'sha256'>[]): string | null {
  for (const { sha256 } of blobs) {
    const at = scope.indexOf(sha256);
    if (at === -1) continue;
    const start = Math.max(...blobPathIntroductions.map((introduction) => {
      const found = scope.lastIndexOf(introduction, at);
      return found === -1 ? -1 : found + introduction.length;
    }));
    const prefix = start === -1 ? '' : scope.slice(start, at);
    if (prefix.length === 0 || hasLineBreak(prefix) || !/[\\/]$/.test(prefix) || !isRecordedAbsolute(prefix)) {
      throw new ReplayRefusedError(`The recorded prompt names the frozen blob ${sha256}, but not under a directory that can be read from it: ${JSON.stringify(prefix)}`);
    }
    return prefix;
  }
  return null;
}

/**
 * The prompt with every frozen blob its scope block names read from the
 * store the replay holds, each at the path `blobs` gives. Refused when the
 * scope block names, under its recorded store, a blob `blobs` does not
 * hold: the replayed worker would be sent to a file the replay cannot
 * vouch for.
 */
export function withStore(prompt: string, blobs: readonly FrozenBlob[]): string {
  const at = scopeStart(prompt);
  const scope = prompt.slice(at);
  const prefix = storePrefixIn(scope, blobs);
  if (prefix === null) return prompt;
  const paths = new Map(blobs.map((blob) => [blob.sha256, blob.path]));
  for (const path of paths.values()) {
    // A cell of the scope block's table is written with its pipes escaped and its line breaks folded; a path with either would not read back as itself.
    if (path.includes('|') || hasLineBreak(path)) throw new ReplayRefusedError(`A frozen blob's path must hold no pipe and no line break: ${JSON.stringify(path)}`);
  }
  return prompt.slice(0, at) + scope.replaceAll(new RegExp(`${RegExp.escape(prefix)}([0-9a-f]{64})`, 'g'), (_named, sha256: string) => {
    const path = paths.get(sha256);
    if (path === undefined) throw new ReplayRefusedError(`The recorded prompt names the frozen blob ${sha256}, which the recorded scope does not hold`);
    return path;
  });
}

/** Where the list of related trees of a scope block starts (`relatedSection` of `src/related/scope.ts`), and the line after its last tree. */
const relatedTreesAnchor = `\n${relatedHeading}\n\n${treesIntroduction}\n`;
const relatedRulesAnchor = `\n${rulesIntroduction}\n`;

/**
 * One directory of a related tree in the list: the indent of an item, the
 * label and the path. A line starts only after a newline, not after the
 * line or paragraph separator (U+2028, U+2029) that `^` and `.` of a
 * multiline expression also break at, since `inlineText` folds only CR and LF.
 */
const directoryLine = new RegExp(`(?<=^|\\n)( {3}${RegExp.escape(directoryLabel)})([^\\r\\n]*)`, 'g');

/**
 * The span of the list of related trees in a prompt's scope block, from
 * its heading to the line before its rules, or null when the scope block
 * names no related tree. Each text of the namer in the list holds no
 * newline, and lines are split at newlines only, so only the list's own
 * lines start with the label of a directory.
 */
function relatedTreesSpan(prompt: string): { readonly start: number; readonly end: number } | null {
  const start = prompt.indexOf(relatedTreesAnchor, scopeStart(prompt));
  if (start === -1) return null;
  const end = prompt.indexOf(relatedRulesAnchor, start + relatedTreesAnchor.length);
  if (end === -1) throw new ReplayRefusedError('The recorded prompt lists related trees with no rules after them, so their directories cannot be read from it');
  return { start, end };
}

/** The place of the related tree a recorded directory names: its last segment, after a separator of either system, so a prompt of Windows reads on Linux. */
function placeOfDirectory(directory: string): number {
  const place = directory.split(/[\\/]/).at(-1) ?? '';
  if (!isRecordedAbsolute(directory) || !/^[1-9][0-9]*$/.test(place)) throw new ReplayRefusedError(`The recorded prompt names a related tree at ${JSON.stringify(directory)}, which is not the directory of a place`);
  return Number(place);
}

/** The places of the related trees a prompt's scope block names, in its order. */
export function treePlacesOf(prompt: string): number[] {
  const span = relatedTreesSpan(prompt);
  if (span === null) return [];
  return [...prompt.slice(span.start, span.end).matchAll(directoryLine)].map((match) => placeOfDirectory(match[2]!));
}

/** The prompt with the directory of each related tree its scope block names replaced by the one `directoryOf` gives for its place. */
export function withRelatedTrees(prompt: string, directoryOf: (place: number) => string): string {
  const span = relatedTreesSpan(prompt);
  if (span === null) return prompt;
  const list = prompt.slice(span.start, span.end).replace(directoryLine, (_line, label: string, recorded: string) => {
    const directory = directoryOf(placeOfDirectory(recorded));
    if (directory.length === 0 || hasLineBreak(directory)) throw new ReplayRefusedError(`A replay's related tree must be a path on one line, not ${JSON.stringify(directory)}`);
    return `${label}${directory}`;
  });
  return `${prompt.slice(0, span.start)}${list}${prompt.slice(span.end)}`;
}

/** A composed prompt's role prompt, and the rest of it from the line before its task section. */
export function splitRoleText(prompt: string): { readonly roleText: string; readonly task: string } {
  const at = prompt.indexOf(taskAnchor);
  if (at === -1) throw new ReplayRefusedError('The recorded prompt has no task section, so its role prompt cannot be told from its task');
  return { roleText: prompt.slice(0, at), task: prompt.slice(at) };
}

/** The prompt with its role prompt replaced by `roleText`, joined to the task as `composeWorkerPrompt` joins them. */
export function withRoleText(prompt: string, roleText: string): string {
  const { task } = splitRoleText(prompt);
  return `${roleText.endsWith('\n') ? roleText : `${roleText}\n`}${task}`;
}

/**
 * The prompt with the probe sentence of its task for a worker with a
 * scratch directory, or without one, replaced by the one for `scratch`
 * (`probeSentence`, R4 and R10 of runs on the record): a run recorded on a
 * runtime whose reading worker has a scratch directory, replayed on one
 * whose reading worker has none, or the reverse, would otherwise ask for a
 * probe the launcher's scratch note then contradicts. The task's citing
 * paragraph comes before its candidates, so the first sentence of the task
 * section is the paragraph's own. A prompt that holds the sentence for
 * `scratch`, or neither, stays as it is.
 */
export function withProbeSentence(prompt: string, scratch: boolean): string {
  const { roleText, task } = splitRoleText(prompt);
  const other = probeSentence(!scratch);
  const at = task.indexOf(other);
  if (at === -1) return prompt;
  return `${roleText}${task.slice(0, at)}${probeSentence(scratch)}${task.slice(at + other.length)}`;
}

/** The prompt of a replayed worker's invocation, from the bytes a recorded launch froze. */
export function replayPrompt(recorded: string, rewrite: PromptRewrite): string {
  const stored = withStore(withRepository(withoutScratchNote(recorded, rewrite.scratch), rewrite.tree), rewrite.blobs);
  const located = rewrite.relatedDirectoryOf === undefined ? stored : withRelatedTrees(stored, rewrite.relatedDirectoryOf);
  const probed = rewrite.probeScratch === null ? located : withProbeSentence(located, rewrite.probeScratch);
  return rewrite.roleText === null ? probed : withRoleText(probed, rewrite.roleText);
}
