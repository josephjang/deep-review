/**
 * What the replays of the sweep, merge-rank and the decider share to
 * compare a replay with the recorded worker. It says which parts of the
 * prompt are the recorded ones, and builds the records that they count
 * in. It also gives the parts of the comparison as Markdown that do not
 * depend on what the role answers.
 */
import { EvidenceError } from '../checkpoint/errors.ts';
import type { Spend, WorkerLaunch } from '../checkpoint/events.ts';
import type { RunState } from '../checkpoint/fold.ts';
import { collectArtifactReferences } from '../evidence/references.ts';
import type { EvidenceStore } from '../evidence/store.ts';
import { treePath } from '../related/trees.ts';
import { counted, factsTable } from '../review/markdown.ts';
import { closingSentence } from '../review/prompts.ts';
import { ReplayRefusedError } from './errors.ts';
import { replayPrompt, repositoryAnchor, splitRoleText, type PromptRewrite } from './prompt.ts';

/** Which parts of the prompt of a replay are to the byte the ones the recorded worker was sent. The scope block is compared with its paths moved to the places of the replay, and one that cannot be read from the recorded prompt counts as not the same. */
export interface SameAsRecorded {
  readonly rolePrompt: boolean;
  readonly task: boolean;
  readonly scopeBlock: boolean;
}

/** Why the prompt of a replay could not be compared with the recorded one, so that nobody knows which of its parts are the recorded ones. */
export interface NotCompared {
  readonly notCompared: string;
}

/** What `compare` says of the recorded prompt, or why it cannot be read. For a replay that needs this prompt only for the comparison, and goes on when a frozen file is missing or damaged. The replay of merge-rank does not use it, and stops there. */
export function comparedOrReason<T>(compare: () => T): T | NotCompared {
  try {
    return compare();
  } catch (error) {
    if (error instanceof EvidenceError || error instanceof ReplayRefusedError) return { notCompared: error.message };
    throw error;
  }
}

/** The prompt of a replay, whole and in its parts, with what the recorded prompt is read with. */
export interface ComparedPrompt {
  readonly prompt: string;
  readonly task: string;
  readonly scopeBlock: string;
  /** The launch of the recorded worker, whose frozen prompt the one above is compared with. */
  readonly recorded: WorkerLaunch;
  readonly state: RunState;
  readonly evidence: EvidenceStore;
  readonly tree: string;
  readonly output: string;
}

export function sameAsRecorded({ prompt, task, scopeBlock, recorded, state, evidence, tree, output }: ComparedPrompt): SameAsRecorded {
  const recordedPrompt = evidence.read(recorded.prompt).toString('utf8');
  const blobs = collectArtifactReferences(state.scope).map((reference) => ({ sha256: reference.sha256, path: evidence.pathOf(reference) }));
  return {
    rolePrompt: splitRoleText(recordedPrompt).roleText === splitRoleText(prompt).roleText,
    task: holdsTask(recordedPrompt, prompt, task),
    scopeBlock: endsWithBlock(recordedPrompt, scopeBlock, { scratch: recorded.scratch, tree, blobs, roleText: null, probeScratch: null, relatedDirectoryOf: (place) => treePath(output, state.id, place) }),
  };
}

/**
 * Whether the task section of a recorded prompt holds `task` and no other
 * text, from its start to the repository line of the scope block, as the
 * one of `prompt` does. What frames the task is compared with it, so a text
 * that only one of the two has at an end of its task makes them differ.
 */
function holdsTask(recordedPrompt: string, prompt: string, task: string): boolean {
  const section = splitRoleText(prompt).task;
  return splitRoleText(recordedPrompt).task.startsWith(`${section.slice(0, section.indexOf(task) + task.length)}\n${repositoryAnchor}`);
}

/** Whether a recorded prompt, moved to the places of the replay, ends with the scope block `block` and the closing sentence, as `composeWorkerPrompt` joins them. One that cannot be moved does not, and it stops no replay, since the worker is not sent it. */
function endsWithBlock(recordedPrompt: string, block: string, places: PromptRewrite): boolean {
  try {
    return replayPrompt(recordedPrompt, places).endsWith(`\n\n${block}\n\n${closingSentence}\n`);
  } catch (error) {
    if (error instanceof ReplayRefusedError) return false;
    throw error;
  }
}

/** What the task of a replayed worker lists. */
export type TaskItems = 'findings' | 'candidates';

/** The line of the log that says which parts of the prompt are the recorded ones, or why that is not known. */
export const sameAsRecordedLine = (rolesRoot: string, same: SameAsRecorded | NotCompared, items: TaskItems = 'findings'): string => ('notCompared' in same
  ? `it is not known whether the role prompt of ${rolesRoot}, the task and the scope block are the ones the recorded worker was sent, since its prompt could not be compared: ${same.notCompared}`
  : `the role prompt of ${rolesRoot} is ${same.rolePrompt ? '' : 'not '}the one the recorded worker was sent, the task with its ${items} is ${same.task ? '' : 'not '}the same, and the scope block, its paths aside, is ${same.scopeBlock ? '' : 'not '}the same`);

/** What one side of a comparison ran on. */
export interface ComparedWorker {
  readonly runtime: string;
  readonly model: string;
  readonly effort: string;
}

const workerWords = ({ runtime, model, effort }: ComparedWorker): string => `${runtime} ${model} at effort ${effort}`;

/** The first lines of a comparison: what each side ran on, and whether both workers were sent the same role prompt, the same task and the same scope block, or why that is not known. */
export function comparedLines(recorded: ComparedWorker, replayed: ComparedWorker, same: SameAsRecorded | NotCompared, items: TaskItems = 'findings'): string[] {
  const recordedOr = (is: boolean): string => (is ? 'the recorded one' : 'not the recorded one');
  return [
    `Recorded: ${workerWords(recorded)}. Replayed: ${workerWords(replayed)}.`,
    'notCompared' in same
      ? `It is not known whether the role prompt, the task and the scope block of the replay are the recorded ones, since the recorded prompt could not be compared: ${same.notCompared}.`
      : `The role prompt of the replay is ${recordedOr(same.rolePrompt)}, its task, which lists the ${items}, is ${recordedOr(same.task)}, and its scope block, which gives the conventions, the account of the change and the patch, is ${recordedOr(same.scopeBlock)}, apart from the paths.`,
  ];
}

/** A record of one value for each key, in the order of the keys. */
export const recordOf = <K extends string, V>(keys: readonly K[], of: (key: K) => V): Record<K, V> => Object.fromEntries(keys.map((key) => [key, of(key)])) as Record<K, V>;

/** The columns of a table that puts both sides beside each other. */
export const sideColumns = ['', 'Recorded', 'Replayed'] as const;

/** A list, or the words that stand for an empty one. */
export const listOr = (items: readonly string[], none: string): string[] => (items.length === 0 ? [none] : items.map((item) => `- ${item}`));

/** A number a runtime may not report, which is never shown as zero. */
const reported = (value: number | null, words: (value: number) => string = String): string => (value === null ? 'not reported' : words(value));

/** What the workers of one side of a comparison spent. It is null when no worker ran, and `not known` when workers may have run and nobody can say what they spent. */
export type SideSpend = Spend | 'not known' | null;

/** The section on what the workers of each side spent. Each cell of a side without numbers says why: that no worker ran, or that the cost is not known. */
export function costSection(recorded: SideSpend, replayed: SideSpend, title = 'Cost'): string[] {
  const row = (name: string, read: (spend: Spend) => string): string[] => [name, ...[recorded, replayed].map((spend) => (spend === null ? 'no worker ran' : spend === 'not known' ? spend : read(spend)))];
  return [
    `## ${title}`,
    '',
    'The input tokens include the cached ones.',
    '',
    ...factsTable(sideColumns, [
      row('Workers', (spend) => String(spend.workers)),
      row('Input tokens', (spend) => reported(spend.inputTokens)),
      row('Cached input tokens', (spend) => reported(spend.cachedInputTokens)),
      row('Output tokens', (spend) => reported(spend.outputTokens)),
      row('Seconds', (spend) => spend.seconds.toFixed(1)),
      row('USD', (spend) => `${reported(spend.costUsd, (usd) => usd.toFixed(2))}${spend.costUsd !== null && (spend.costUnreported ?? 0) > 0 ? `, and ${counted(spend.costUnreported!, 'worker', 'workers')} reported none` : ''}`),
    ]),
  ];
}
