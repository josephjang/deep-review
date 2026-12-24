/**
 * Replaying the valuer of a recorded run (R14, TD12 of the review value of
 * a finding), to measure how much its judgment differs between 2 answers
 * (M3) and to get the facts of a run that an engine before the valuer
 * recorded. The run's ledger is read up to its decisions, the valuer's task
 * is built from that state as the explanation phase builds it, and fresh
 * workers are launched with the prompt and the policy of the roles
 * directory given. The title and the description of the pull request are
 * the ones the run froze, since a person can edit them later. Each answer
 * is checked as the phase checks the answer of a last attempt, so the
 * output holds each valid entry, and each refused one with its reason.
 *
 * A measurement tool, not part of a review: it reads a copy of the
 * recorded ledger and never writes to the recorded checkpoint, records its
 * own workers in a checkpoint of its own under the output directory, and
 * calls real models when given a real runtime.
 */
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import { Checkpoint, evidenceDirectoryName } from '../checkpoint/checkpoint.ts';
import { valuesRecordedV1, type RecordedValue, type ScopeState, type ValuesRecorded, type WorkerLaunch } from '../checkpoint/events.ts';
import { firstUnknownEvent, foldRun, type RunState } from '../checkpoint/fold.ts';
import type { ReviewState } from '../checkpoint/review-fold.ts';
import { findingsToValue, valueOfFacts } from '../checkpoint/value-state.ts';
import { EvidenceStore } from '../evidence/store.ts';
import { ghTokenVariables } from '../github/gh.ts';
import { unitLabel } from '../review/labels.ts';
import { taskFor } from '../review/phases.ts';
import { pinnedRole, readPolicy, resolvePolicy } from '../review/policy.ts';
import { composeWorkerPrompt } from '../review/prompts.ts';
import { valuerOutputSchema, type ValuerOutput } from '../review/schemas.ts';
import { settledWorkers, spendOf } from '../review/spend.ts';
import { pullRequestTextOf } from '../review/tasks.ts';
import { changeTextsOf, checkValues, type ValueCheckInput } from '../review/value-checks.ts';
import { severities, valueUnitKey, type Severity } from '../review/vocabulary.ts';
import { assembleRoles } from '../roles/assemble.ts';
import { withoutVariables } from '../runtime/environment.ts';
import { runWorker } from '../runtime/launcher.ts';
import type { RuntimeRegistry } from '../runtime/registry.ts';
import { defaultRuntimes } from '../runtime/runtimes.ts';
import { readRecordedRun, type RecordedRun } from './decider.ts';
import { ReplayRefusedError } from './errors.ts';
import { replayPlaces } from './places.ts';
import { foldedTreePlaces, makeReplayTrees, replayClones } from './related.ts';
import { replayCheckpointDirectoryName, treeDifferences, writeWhole } from './run.ts';
import { changeMessagesOf, scopeBlockOf } from './writer.ts';

/** The file of the output directory that holds the prompt each sample was sent. */
export const valuerPromptFileName = 'prompt.md';

/** The file of the output directory that holds each sample with its time and its cost, and the differences between the answers. */
export const valuerSamplesFileName = 'samples.json';

/** The file of the output directory that holds the answer of a sample as the valuer gave it. */
export const valuerAnswerFileName = (sample: number): string => `answer-${String(sample)}.json`;

/** The file of the output directory that holds the answer of a sample after its checks, which `npm run value-of` takes as `--values`. */
export const valuerValuesFileName = (sample: number): string => `values-${String(sample)}.json`;

/** The answer of a sample after its checks: the run it is for, the sample, and the record the run would hold of it. */
export const replayedValuesSchema = z.strictObject({ run: z.string().min(1), sample: z.number().int().min(1), values: valuesRecordedV1 });
export type ReplayedValues = z.infer<typeof replayedValuesSchema>;

/** The role and the unit the replayed valuer runs as, those of the explanation phase. */
const role = 'valuer';
const unit = { role, phase: 'explanation', key: valueUnitKey } as const;

/** One sample: how many findings got their facts and how many entries were refused, or why the sample gave no answer; the indexes the answer gives that no finding has; and the time and the cost of its worker. */
export interface ValuerSample {
  readonly sample: number;
  readonly answer: { readonly entries: number; readonly refused: number; readonly strays: readonly number[] } | null;
  readonly failure: string | null;
  readonly seconds: number;
  readonly costUsd: number | null;
}

/**
 * The differences between the answers for the findings of one severity
 * (M3): how many findings the valuer got; how many of them have facts in at
 * least 2 answers, which are the ones compared; how many have a refused
 * entry in an answer, which gives no value to compare; and, of the ones
 * compared, how many have more than one review value from the facts, and
 * more than one value of each fact.
 */
export interface ValueDifferences {
  readonly findings: number;
  readonly compared: number;
  readonly refused: number;
  readonly reviewValue: number;
  readonly addedInformation: number;
  readonly actionability: number;
  readonly actionCost: number;
}

export interface ValuerReplayResults {
  readonly run: string;
  readonly runtime: string;
  readonly model: string;
  readonly effort: WorkerLaunch['effort'];
  readonly samples: readonly ValuerSample[];
  readonly differences: Readonly<Record<Severity, ValueDifferences>>;
}

export interface ValuerReplayOptions {
  /** The `deep-review-checkpoint` directory that holds the recorded run. Only a copy of its ledger is read, and its evidence. */
  readonly checkpoint: string;
  /** The id of the run, or the start of it. */
  readonly run: string;
  /** A checkout of the repository at the commit the run reviewed, holding no change and the run's commits: where the workers run. */
  readonly tree: string;
  /** A directory that is absent or empty, for the replay's files and its own checkpoint. */
  readonly output: string;
  readonly runtime: string;
  readonly executable: string;
  readonly executableArgs?: readonly string[];
  /** The roles directory whose valuer gives the prompt and the settings of each worker. */
  readonly rolesRoot: string;
  /** How many workers to launch. */
  readonly samples: number;
  /** The engine version the replay's own checkpoint names. */
  readonly engine: string;
  readonly log: (line: string) => void;
  readonly runtimes?: RuntimeRegistry;
  readonly environment?: NodeJS.ProcessEnv;
  readonly scratchRoot?: string;
  readonly platform?: NodeJS.Platform;
}

/** A run folded at its decisions, with what a valuer needs of it. */
interface DecidedRun {
  readonly state: RunState;
  readonly review: ReviewState;
  readonly scope: ScopeState & { readonly pullRequest: NonNullable<ScopeState['pullRequest']> };
}

/**
 * The run folded up to and with its decisions, which is all that the task
 * of the valuer reads, so no later answer of a person and no continuation
 * is in it, and a run with no valuer has it too. Refused when the run
 * recorded no decisions, when it holds an event this engine cannot read
 * there, when it reviewed no pull request, and when its review asks about
 * no finding.
 */
export function foldAtDecisions(run: RecordedRun): DecidedRun {
  const decided = run.events.findIndex((event) => event.kind === 'decisions.recorded');
  if (decided === -1) throw new ReplayRefusedError(`Run ${run.runId} recorded no decisions, so it has no finding for a valuer`);
  const prefix = run.events.slice(0, decided + 1);
  const unknown = firstUnknownEvent(prefix);
  if (unknown !== null) throw new ReplayRefusedError(`Run ${run.runId} holds ${unknown.kind}@${String(unknown.version)} at sequence ${String(unknown.sequence)}, written by engine ${unknown.engine}, before or at its decisions, which this engine cannot read`);
  const state = foldRun(prefix);
  const { review, scope } = state;
  if (review === null || scope === null) throw new Error(`Run ${run.runId} recorded decisions and holds no review`);
  const { pullRequest } = scope;
  if (pullRequest === null) throw new ReplayRefusedError(`Run ${run.runId} reviewed no pull request, and only a review of a pull request has a valuer`);
  if (findingsToValue(review).length === 0) throw new ReplayRefusedError(`Run ${run.runId} asks about none of its findings, so it has no finding for a valuer`);
  return { state, review, scope: { ...scope, pullRequest } };
}

/** The differences between `answers`, each one answer of the valuer for the findings of `review`, by severity. */
export function valueDifferences(review: ReviewState, answers: readonly Pick<ValuesRecorded, 'entries' | 'refused'>[]): Record<Severity, ValueDifferences> {
  const findings = findingsToValue(review);
  const ofSeverity = (severity: Severity): ValueDifferences => {
    const ids = findings.filter((finding) => finding.severity === severity).map((finding) => finding.id);
    const compared = ids.map((id) => answers.flatMap((answer) => answer.entries.filter((entry) => entry.id === id))).filter((entries) => entries.length >= 2);
    const differ = (read: (entry: RecordedValue) => string): number => compared.filter((entries) => new Set(entries.map(read)).size > 1).length;
    return {
      findings: ids.length,
      compared: compared.length,
      refused: ids.filter((id) => answers.some((answer) => answer.refused.some((entry) => entry.id === id))).length,
      reviewValue: differ((entry) => valueOfFacts(severity, entry)),
      addedInformation: differ((entry) => entry.addedInformation.value),
      actionability: differ((entry) => entry.actionability.value),
      actionCost: differ((entry) => entry.actionCost.check),
    };
  };
  return Object.fromEntries(severities.map((severity) => [severity, ofSeverity(severity)])) as Record<Severity, ValueDifferences>;
}

/**
 * Replay the valuer of a recorded run. In order: read the run up to its
 * decisions and refuse one with nothing for a valuer; refuse a tree that is
 * not the reviewed commit, unchanged, an output directory inside it or
 * holding anything, and a roles directory with no valuer; build the prompt;
 * then launch `samples` workers, each once, and write every answer as it
 * comes, as the valuer gave it and after its checks, so nothing a worker
 * was paid for is lost to a later failure. After an error that is no
 * failure of a sample, such as a preflight that fails, no other sample is
 * taken, those in flight end and are written, and the replay rejects with
 * it. Nothing is appended to the recorded run's ledger.
 */
export async function replayValuer(options: ValuerReplayOptions): Promise<ValuerReplayResults> {
  const { log } = options;
  const platform = options.platform ?? process.platform;
  const processEnvironment = options.environment ?? process.env;
  if (!Number.isInteger(options.samples) || options.samples < 1) throw new ReplayRefusedError(`A replay takes at least one sample, not ${String(options.samples)}`);
  const root = resolve(options.checkpoint);
  const { state, review, scope } = foldAtDecisions(readRecordedRun(root, options.run));

  const { tree, output } = replayPlaces(state, options, 'where the workers would read the answers; give the replay an output directory outside the tree');

  const adapter = (options.runtimes ?? defaultRuntimes()).get(options.runtime);
  const roles = assembleRoles(options.rolesRoot);
  const assembled = roles.find((candidate) => candidate.key === role);
  if (assembled === undefined) throw new ReplayRefusedError(`The roles directory ${options.rolesRoot} assembles no ${role} role`);
  const resolved = resolvePolicy(readPolicy(options.rolesRoot), roles, adapter, {}, platform);
  const policy = pinnedRole(resolved.roles, role);

  const evidence = new EvidenceStore(join(root, evidenceDirectoryName));
  const pullRequest = pullRequestTextOf(scope.pullRequest, evidence);
  const messages = changeMessagesOf(scope, tree);
  if (messages.kind === 'unreadable') log(`could not read the commit messages of the change, so the valuer reads none, and the check of a quote from one refuses it: ${messages.reason}`);
  const texts: ValueCheckInput = changeTextsOf(tree, scope, messages, pullRequest);
  const task = taskFor(unit, review, { valuer: { pullRequest }, commitMessages: messages });
  const prompt = composeWorkerPrompt(assembled.prompt, { role, phase: unit.phase, unitKey: unit.key, task }, scopeBlockOf(state, scope, tree, evidence, output));
  log(`replaying the valuer of run ${state.id}: ${String(findingsToValue(review).length)} findings, read up to sequence ${String(state.lastSequence)}, its decisions; ${String(options.samples)} sample${options.samples === 1 ? '' : 's'} on ${adapter.name} ${policy.model} at effort ${policy.effort}, with the roles in ${options.rolesRoot}, in ${tree}`);

  mkdirSync(output, { recursive: true });
  await makeReplayTrees({
    runId: state.id,
    related: review.related,
    places: foldedTreePlaces(review.related),
    recordedRoot: root,
    output,
    tree,
    clones: replayClones({ tree, base: scope.base, rolesRoot: options.rolesRoot, adapter, environment: processEnvironment, platform, log }),
    environment: processEnvironment,
    platform,
    log,
  });
  const write = (name: string, value: unknown): void => {
    writeWhole(join(output, name), `${JSON.stringify(value, null, 2)}\n`);
  };
  writeWhole(join(output, valuerPromptFileName), prompt);

  const samples: { readonly sample: ValuerSample; readonly values: ValuesRecorded | null }[] = [];
  const resultsOf = (): ValuerReplayResults => {
    const ordered = [...samples].sort((a, b) => a.sample.sample - b.sample.sample);
    return { run: state.id, runtime: adapter.name, model: policy.model, effort: policy.effort, samples: ordered.map(({ sample }) => sample), differences: valueDifferences(review, ordered.flatMap(({ values }) => (values === null ? [] : [values]))) };
  };

  const replay = Checkpoint.open(join(output, replayCheckpointDirectoryName), { engine: options.engine });
  try {
    const run = replay.createRun({ worktree: tree });
    // Every worker of a run of a pull request is launched without the variables that hold a token for gh, as the review launches them (R15 of the review on the pull request).
    const environment = withoutVariables(processEnvironment, ghTokenVariables, platform);
    const take = async (sample: number): Promise<void> => {
      const receipt = await runWorker(replay, run.id, {
        runtime: adapter.name,
        executable: options.executable,
        executableArgs: [...(options.executableArgs ?? [])],
        model: policy.model,
        effort: policy.effort,
        access: 'read-only',
        shell: !adapter.capabilities.withholdShell,
        prompt,
        outputSchema: valuerOutputSchema,
        timeoutMs: policy.timeoutMs,
        ...(policy.budgetUsd === null ? {} : { budgetUsd: policy.budgetUsd }),
        label: unitLabel(role, unit.phase, unit.key),
      }, {
        runtimes: options.runtimes ?? defaultRuntimes(),
        pinned: resolved.codex === null ? {} : { codex: resolved.codex },
        platform,
        environment,
        ...(options.scratchRoot === undefined ? {} : { scratchRoot: options.scratchRoot }),
      });
      const { seconds, costUsd } = spendOf(settledWorkers(replay.fold(run.id)).filter((worker) => worker.launch.workerId === receipt.workerId), adapter);
      if (receipt.outcome !== 'completed') {
        const failure = `${receipt.outcome}: ${receipt.error ?? 'no reason recorded'}`;
        samples.push({ sample: { sample, answer: null, failure, seconds, costUsd }, values: null });
        log(`sample ${String(sample)}: no answer (${failure})`);
      } else {
        write(valuerAnswerFileName(sample), receipt.output);
        const { entries, refused, strays } = checkValues(receipt.output as ValuerOutput, review, texts);
        const checked: ReplayedValues = { run: state.id, sample, values: valuesRecordedV1.parse({ workerId: receipt.workerId, entries, refused }) };
        write(valuerValuesFileName(sample), checked);
        samples.push({ sample: { sample, answer: { entries: entries.length, refused: refused.length, strays }, failure: null, seconds, costUsd }, values: checked.values });
        log(`sample ${String(sample)}: the facts of ${String(entries.length)} findings, ${String(refused.length)} refused, in ${join(output, valuerValuesFileName(sample))}`);
        for (const { id, reason } of refused) log(`sample ${String(sample)}: refused ${id}: ${reason}`);
      }
      write(valuerSamplesFileName, resultsOf());
    };
    const queue = Array.from({ length: options.samples }, (_, index) => index + 1);
    /** What a sample threw, which is no failure of its worker: the first ends the replay, once the samples in flight are written. */
    const refusals: unknown[] = [];
    const worker = async (): Promise<void> => {
      for (let sample = queue.shift(); sample !== undefined && refusals.length === 0; sample = queue.shift()) {
        try {
          await take(sample);
        } catch (error) {
          refusals.push(error);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(resolved.concurrency, options.samples) }, worker));
    if (refusals.length > 0) throw refusals[0];
  } finally {
    replay.close();
  }
  const changes = treeDifferences(state, tree);
  if (changes.length > 0) log(`the workers left the tree changed: ${changes.join('; ')}`);
  return resultsOf();
}
