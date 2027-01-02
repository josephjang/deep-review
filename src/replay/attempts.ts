/**
 * The attempts of a replay that runs one worker as a phase of a review runs
 * it: one worker, and one more when the first gave no answer that the
 * phase's check accepts. The workers are recorded in a checkpoint of the
 * replay's own under its output directory, never in the recorded one. The
 * launch of one such worker is here too, for a replay without the loop.
 */
import { join } from 'node:path';
import { Checkpoint } from '../checkpoint/checkpoint.ts';
import type { Spend } from '../checkpoint/events.ts';
import type { RunState } from '../checkpoint/fold.ts';
import { ghTokenVariables } from '../github/gh.ts';
import { StructuralCheckError, structuralCheckPrefix } from '../review/errors.ts';
import { settledWorkers, spendOf } from '../review/spend.ts';
import { truncated } from '../review/steps.ts';
import { maxRecordedTextLength } from '../review/vocabulary.ts';
import type { RuntimeAdapter } from '../runtime/adapter.ts';
import type { InvocationInput } from '../runtime/contract.ts';
import { withoutVariables } from '../runtime/environment.ts';
import { runWorker, type WorkerReceipt } from '../runtime/launcher.ts';
import type { RuntimeRegistry } from '../runtime/registry.ts';
import { replayCheckpointDirectoryName, treeDifferences } from './run.ts';
import type { ReplaySettings } from './settings.ts';

/** The workers a replay launches at most, as a phase gives its unit: one and one more after a failure. */
export const maxReplayAttempts = 2;

/** The file of the output directory that holds the prompt of an attempt, its task included. */
export const promptFileName = (attempt: number): string => `attempt-${String(attempt)}-prompt.md`;

/** The file of the output directory that holds the answer of an attempt as the worker gave it. */
export const answerFileName = (attempt: number): string => `attempt-${String(attempt)}-answer.json`;

/** What became of an attempt's answer: accepted with what it gives, refused by the check with what it said, or failed with no answer to check. */
export type Checked<T> =
  | { readonly kind: 'accepted'; readonly value: T }
  | { readonly kind: 'refused'; readonly reason: string }
  | { readonly kind: 'failed'; readonly reason: string };

/** One launch of the replay: its worker, what became of its answer, and what it spent. */
export interface Attempt<T> {
  readonly attempt: number;
  readonly workerId: string;
  readonly checked: Checked<T>;
  readonly spend: Spend;
}

/** One launch as the facts of a replay hold it: its worker, what became of its answer, and what it spent, each number of tokens null when the runtime reported none. */
export interface AttemptRecord extends Pick<Spend, 'inputTokens' | 'cachedInputTokens' | 'outputTokens'> {
  readonly attempt: number;
  readonly workerId: string;
  readonly outcome: Checked<unknown>['kind'];
  /** What the check refused the answer for, or why the worker gave none; null for an accepted answer. */
  readonly reason: string | null;
  /** The wall time of the worker's process, in seconds. */
  readonly seconds: number;
  /** What the worker cost, or null on a runtime that reports none. */
  readonly costUsd: number | null;
}

/** The record of an attempt, which each replay writes to its facts. */
export function attemptRecord({ attempt, workerId, checked, spend }: Attempt<unknown>): AttemptRecord {
  const { seconds, costUsd, inputTokens, cachedInputTokens, outputTokens } = spend;
  return { attempt, workerId, outcome: checked.kind, reason: checked.kind === 'accepted' ? null : checked.reason, seconds, costUsd, inputTokens, cachedInputTokens, outputTokens };
}

/** An attempt in one line of the log. */
export const attemptLine = (attempt: number, checked: Checked<unknown>, { seconds, costUsd }: Spend): string =>
  `attempt ${String(attempt)} of ${String(maxReplayAttempts)}: ${checked.kind}${checked.kind === 'accepted' ? '' : `: ${checked.reason}`} (${String(seconds)} s, ${costUsd === null ? 'no cost reported' : `${costUsd.toFixed(2)} USD`})`;

/** The launches of a replay in order, and what they spent together. */
export interface Attempts<T> {
  readonly attempts: readonly Attempt<T>[];
  /** What the accepted answer gives, and the worker that gave it; null when the check accepted none. */
  readonly accepted: { readonly workerId: string; readonly value: T } | null;
  readonly spend: Spend;
}

/** The parts of a replay's options that its launches read. */
export interface LaunchOptions {
  readonly executable: string;
  readonly executableArgs?: readonly string[];
  readonly engine: string;
  readonly log: (line: string) => void;
  readonly environment?: NodeJS.ProcessEnv;
  readonly scratchRoot?: string;
}

/** What every worker of a replay is launched with. */
interface LaunchInput {
  readonly options: LaunchOptions;
  readonly runtimes: RuntimeRegistry;
  readonly adapter: RuntimeAdapter;
  readonly platform: NodeJS.Platform;
  readonly settings: ReplaySettings;
}

/** One worker of a replay: what it is launched with, and what it is asked. */
export interface ReplayWorkerInput extends LaunchInput {
  /** The recorded run, which says whether the worker is launched without the variables that hold a token for gh. */
  readonly state: RunState;
  readonly label: string;
  readonly prompt: string;
  readonly outputSchema: InvocationInput['outputSchema'];
  /** Whether the worker gets a shell, as the phase it replays gives its role one. */
  readonly shell: boolean;
}

/** Launch one read-only worker in the run `runId` of the replay's own checkpoint, and give its receipt and what that worker alone spent. The worker gets the environment that `workerEnvironment` gives for the recorded run, so no caller has to remove the token for gh. */
export async function launchReplayWorker(replay: Checkpoint, runId: string, input: ReplayWorkerInput): Promise<{ readonly receipt: WorkerReceipt; readonly spend: Spend }> {
  const { options, adapter, platform, settings } = input;
  const environment = workerEnvironment(input.state, options, platform);
  const receipt = await runWorker(replay, runId, {
    runtime: adapter.name,
    executable: options.executable,
    executableArgs: [...(options.executableArgs ?? [])],
    model: settings.model,
    effort: settings.effort,
    access: 'read-only',
    shell: input.shell,
    prompt: input.prompt,
    outputSchema: input.outputSchema,
    timeoutMs: settings.timeoutMs,
    ...(settings.budgetUsd === null ? {} : { budgetUsd: settings.budgetUsd }),
    label: input.label,
  }, {
    runtimes: input.runtimes,
    pinned: settings.pinned,
    platform,
    toolsPath: settings.toolsPath,
    ...(environment === undefined ? {} : { environment }),
    ...(options.scratchRoot === undefined ? {} : { scratchRoot: options.scratchRoot }),
  });
  return { receipt, spend: spendOf(settledWorkers(replay.fold(runId)).filter((worker) => worker.launch.workerId === receipt.workerId), adapter) };
}

/** The environment that each worker of a replay of `state` starts from, or undefined for this process's own. A worker of a run of a pull request gets it without the variables that hold a token for gh. The review launched its workers so too (R15 of the review on the pull request). */
function workerEnvironment(state: RunState, options: LaunchOptions, platform: NodeJS.Platform): NodeJS.ProcessEnv | undefined {
  return (state.scope?.pullRequest ?? null) === null ? options.environment : withoutVariables(options.environment ?? process.env, ghTokenVariables, platform);
}

/** What the attempts of a replay run with. */
export interface AttemptsInput<T> extends LaunchInput {
  /** The recorded run: its scope is what the tree is compared with after the workers, and the workers of a run of a pull request are launched without the variables that hold a token for gh. */
  readonly state: RunState;
  readonly tree: string;
  readonly output: string;
  readonly label: string;
  readonly outputSchema: InvocationInput['outputSchema'];
  /** The prompt of the next attempt, given what the check refused each earlier one for. */
  readonly promptOf: (refused: readonly string[]) => string;
  /** What an answer gives, or a `StructuralCheckError` for one that the phase refuses. The receipt is that of the worker that gave it. */
  readonly check: (answer: unknown, receipt: WorkerReceipt) => T;
  /** Write a file of the output directory. */
  readonly write: (name: string, text: string) => void;
}

/**
 * An attempt's answer checked as its phase checks it. A refusal is the text
 * the phase records for it, cut to the length the ledger keeps, without the
 * prefix that marks a structural check, which is what a phase that names a
 * refusal to the next attempt gives it (R9 of the settled choice).
 */
function checkedAnswer<T>(receipt: WorkerReceipt, check: AttemptsInput<T>['check']): Checked<T> {
  if (receipt.outcome !== 'completed') return { kind: 'failed', reason: `${receipt.outcome}: ${receipt.error ?? 'no reason recorded'}` };
  try {
    return { kind: 'accepted', value: check(receipt.output, receipt) };
  } catch (error) {
    if (error instanceof StructuralCheckError) return { kind: 'refused', reason: truncated(`${structuralCheckPrefix}${error.message}`, maxRecordedTextLength).slice(structuralCheckPrefix.length) };
    throw error;
  }
}

/**
 * Launch up to `maxReplayAttempts` workers, one after the other, until the
 * check accepts an answer. Each prompt and answer is written as it is made,
 * so nothing a worker was paid for is lost to a later failure. A tree that
 * the workers left changed is said in the log after the last attempt, and
 * stops nothing: a second attempt runs, and an accepted answer is used.
 */
export async function runAttempts<T>(input: AttemptsInput<T>): Promise<Attempts<T>> {
  const { options, runtimes, adapter, platform, settings, state, tree, label, outputSchema } = input;
  const replay = Checkpoint.open(join(input.output, replayCheckpointDirectoryName), { engine: options.engine });
  try {
    const run = replay.createRun({ worktree: tree });
    const attempts: Attempt<T>[] = [];
    const refused: string[] = [];
    let accepted: Attempts<T>['accepted'] = null;
    while (attempts.length < maxReplayAttempts && accepted === null) {
      const attempt = attempts.length + 1;
      const prompt = input.promptOf(refused);
      input.write(promptFileName(attempt), prompt);
      const { receipt, spend } = await launchReplayWorker(replay, run.id, { options, runtimes, adapter, platform, settings, state, label, prompt, outputSchema, shell: true });
      if (receipt.output !== null) input.write(answerFileName(attempt), `${JSON.stringify(receipt.output, null, 2)}\n`);
      const checked = checkedAnswer(receipt, input.check);
      attempts.push({ attempt, workerId: receipt.workerId, checked, spend });
      options.log(attemptLine(attempt, checked, spend));
      if (checked.kind === 'accepted') accepted = { workerId: receipt.workerId, value: checked.value };
      // Only a refusal of the check is named to the next attempt, as the decision phase names only those (R9 of the settled choice).
      if (checked.kind === 'refused') refused.push(checked.reason);
    }
    const changes = treeDifferences(state, tree);
    if (changes.length > 0) options.log(`the workers left the tree changed: ${changes.join('; ')}`);
    return { attempts, accepted, spend: spendOf(settledWorkers(replay.fold(run.id)), adapter) };
  } finally {
    replay.close();
  }
}
