/**
 * Replaying the assessor of a recorded run (R16, M2, TD11 of the risk of a
 * change): fresh workers are sent the prompt that the run's assessor was
 * sent, the bytes the evidence store froze, rewritten only for the tree
 * and the store of the replay, so the answers are to one fixed task. Each
 * answer is held to the assessor's schema and to `checkAssessment`, as the
 * run held it, and the samples are written with how many gave each grade
 * and each worst case. Nothing is appended to the recorded run's ledger.
 *
 * A measurement tool, not part of a review: it calls real models when
 * given a real runtime.
 */
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Checkpoint, evidenceDirectoryName } from '../checkpoint/checkpoint.ts';
import type { AssessmentRecorded, WorkerLaunch } from '../checkpoint/events.ts';
import { firstUnknownEvent, foldRun, type RunState } from '../checkpoint/fold.ts';
import { collectArtifactReferences } from '../evidence/references.ts';
import { EvidenceStore } from '../evidence/store.ts';
import { ghTokenVariables } from '../github/gh.ts';
import { treePath } from '../related/trees.ts';
import { checkAssessment } from '../review/assessment.ts';
import { StructuralCheckError, structuralCheckPrefix } from '../review/errors.ts';
import { unitLabel } from '../review/labels.ts';
import { pinnedRole, readPolicy, resolvePolicy } from '../review/policy.ts';
import { assessorOutputSchema, type AssessorOutput } from '../review/schemas.ts';
import { settledWorkers, spendOf } from '../review/spend.ts';
import { assessmentUnitKey, riskGrades, type RiskGrade } from '../review/vocabulary.ts';
import { assembleRoles } from '../roles/assemble.ts';
import type { RuntimeAdapter } from '../runtime/adapter.ts';
import { withoutVariables } from '../runtime/environment.ts';
import { runWorker } from '../runtime/launcher.ts';
import type { RuntimeRegistry } from '../runtime/registry.ts';
import { defaultRuntimes, type PinnedRuntimeOptions } from '../runtime/runtimes.ts';
import { readRecordedRun } from './decider.ts';
import { ReplayRefusedError } from './errors.ts';
import { replayPlaces } from './places.ts';
import { replayPrompt, treePlacesOf } from './prompt.ts';
import { makeReplayTrees, replayClones } from './related.ts';
import { replayCheckpointDirectoryName, treeDifferences, writeWhole } from './run.ts';

/** The files of an output directory: every sample with the count of each grade, the summary rendered from them, and the prompt each sample was sent. */
export const assessorSamplesFileName = 'samples.json';
export const assessorSummaryFileName = 'summary.md';
export const assessorPromptFileName = 'prompt.md';

const role = 'assessor';

/** One sample: the answer as the run would have recorded it, or why it gave none, with the time and the cost of its worker. */
export interface AssessorSample {
  readonly sample: number;
  readonly answer: Omit<AssessmentRecorded, 'workerId'> | null;
  readonly failure: string | null;
  readonly seconds: number;
  readonly costUsd: number | null;
}

/** How many answers gave each grade, as the grade and as the worst case. */
export interface GradeCounts {
  readonly grade: Readonly<Record<RiskGrade, number>>;
  readonly worstCase: Readonly<Record<RiskGrade, number>>;
}

export interface AssessorReplayResults {
  readonly run: string;
  readonly runtime: string;
  readonly model: string;
  readonly effort: string;
  /** The assessment the run recorded, or null when it failed. */
  readonly recorded: Pick<AssessmentRecorded, 'grade' | 'worstCase'> | null;
  readonly samples: readonly AssessorSample[];
  /** Over the samples that answered, the recorded assessment not among them. */
  readonly counts: GradeCounts;
}

export interface AssessorReplayOptions {
  /** The `deep-review-checkpoint` directory of the recorded run. Only read. */
  readonly checkpoint: string;
  /** The run's id, or the start of one. */
  readonly run: string;
  /** A checkout of the repository at the commit the run reviewed, holding no change: where the workers run. */
  readonly tree: string;
  /** A directory that is absent or empty, for the replay's files and its own checkpoint. */
  readonly output: string;
  readonly runtime: string;
  readonly executable: string;
  readonly executableArgs?: readonly string[];
  /** The roles directory whose policy gives the settings on another runtime than the recorded one; the prompt is the recorded one whatever it holds. */
  readonly rolesRoot: string;
  /** How many workers to launch. */
  readonly samples: number;
  readonly engine: string;
  readonly log: (line: string) => void;
  readonly runtimes?: RuntimeRegistry;
  readonly environment?: NodeJS.ProcessEnv;
  readonly scratchRoot?: string;
  readonly platform?: NodeJS.Platform;
}

/**
 * The launch whose prompt the samples are sent: of the worker that the
 * recorded assessment names, or of the unit's last worker when the
 * assessment failed, since the assessor's task names no earlier refusal
 * and each of its attempts is sent the same task.
 */
function recordedLaunch(state: RunState): WorkerLaunch {
  const review = state.review;
  if (review === null || !review.assessmentStep) throw new ReplayRefusedError(`Run ${state.id} was configured before deep-review assessed the risk of a change, so it has no assessor to replay`);
  const label = unitLabel(role, 'finders', assessmentUnitKey);
  const launches = Object.values(state.workers).map((worker) => worker.launch).filter((launch) => launch.label === label);
  const answered = review.assessment?.kind === 'recorded' ? review.assessment.assessment.workerId : null;
  const launch = answered === null ? launches.at(-1) : launches.find((candidate) => candidate.workerId === answered);
  if (launch === undefined) throw new ReplayRefusedError(`Run ${state.id} launched no assessor, so it has none to replay`);
  return launch;
}

/** The settings a sample runs with: on the recorded runtime the ones the run pinned for its assessor, as its launch recorded them, and on another the role policy's for it. */
interface AssessorSettings {
  readonly model: string;
  readonly effort: WorkerLaunch['effort'];
  readonly timeoutMs: number;
  readonly budgetUsd: number | null;
  readonly pinned: PinnedRuntimeOptions;
  readonly concurrency: number;
}

function settingsOf(options: AssessorReplayOptions, adapter: RuntimeAdapter, state: RunState, recorded: WorkerLaunch, platform: NodeJS.Platform): AssessorSettings {
  const resolved = resolvePolicy(readPolicy(options.rolesRoot), assembleRoles(options.rolesRoot), adapter, {}, platform);
  const policy = pinnedRole(resolved.roles, role);
  const same = recorded.runtime === adapter.name;
  const from = same ? recorded : policy;
  if (!adapter.capabilities.effortLevels.includes(from.effort)) throw new ReplayRefusedError(`Runtime ${adapter.name} has no effort ${from.effort}; it has ${adapter.capabilities.effortLevels.join(', ')}`);
  const recordedCodex = same ? (state.review?.configuration.codex ?? null) : null;
  const codex = recordedCodex ?? resolved.codex;
  return { model: from.model, effort: from.effort, timeoutMs: from.timeoutMs, budgetUsd: adapter.capabilities.budgetCap ? from.budgetUsd ?? policy.budgetUsd : null, pinned: codex === null ? {} : { codex }, concurrency: resolved.concurrency };
}

/** How many answers of `samples` gave each grade and each worst case. */
export function gradeCounts(samples: readonly Pick<AssessorSample, 'answer'>[]): GradeCounts {
  const of = (read: 'grade' | 'worstCase'): Record<RiskGrade, number> => Object.fromEntries(riskGrades.map((grade) => [grade, samples.filter((sample) => sample.answer?.[read] === grade).length])) as Record<RiskGrade, number>;
  return { grade: of('grade'), worstCase: of('worstCase') };
}

/** The summary a person reads: how many samples gave each grade and each worst case, then each sample with its reasons and facts, or its failure. */
export function renderAssessorSummary(results: AssessorReplayResults): string {
  const { counts, samples, recorded } = results;
  const answered = samples.filter((sample) => sample.answer !== null).length;
  const cost = (sample: AssessorSample): string => (sample.costUsd === null ? 'no cost reported' : `${sample.costUsd.toFixed(2)} USD`);
  return `${[
    `# The assessor of run ${results.run}, replayed`,
    '',
    `${String(samples.length)} samples on ${results.runtime} ${results.model} at effort ${results.effort}; ${String(answered)} answered.`,
    recorded === null ? 'The run recorded no assessment.' : `The run recorded the grade ${recorded.grade} and the worst case ${recorded.worstCase}.`,
    '',
    '| Grade | As the grade | As the worst case |',
    '|---|---|---|',
    ...riskGrades.map((grade) => `| ${grade} | ${String(counts.grade[grade])} | ${String(counts.worstCase[grade])} |`),
    ...samples.flatMap((sample) => [
      '',
      `## Sample ${String(sample.sample)}`,
      '',
      ...(sample.answer === null ? [`Failed: ${sample.failure ?? 'no reason recorded'}`] : [
        `Grade ${sample.answer.grade}, worst case ${sample.answer.worstCase}: ${sample.answer.summary}`,
        '',
        ...sample.answer.reasons.map((reason) => `- Reason: ${reason.fact} (${reason.files.join(', ')})`),
        ...sample.answer.unconfirmed.map((entry) => `- Not confirmed: ${entry.fact} Looked at: ${entry.looked} What it would change: ${entry.effect}`),
      ]),
      '',
      `${sample.seconds.toFixed(1)} s, ${cost(sample)}.`,
    ]),
  ].join('\n')}\n`;
}

/**
 * Replay the assessor of a recorded run. In order: read the run from a
 * copy of its ledger; refuse one with no assessor, a tree that is not the
 * reviewed commit, unchanged, and an output directory inside it or holding
 * anything; rewrite the recorded prompt; then launch `samples` workers,
 * each once, and write every sample as it ends, so nothing a worker was
 * paid for is lost to a later failure. After an error that is no failure
 * of a sample, such as a preflight that fails, no other sample is taken,
 * those in flight end and are written, and the replay rejects with it.
 */
export async function replayAssessor(options: AssessorReplayOptions): Promise<AssessorReplayResults> {
  const { log } = options;
  const platform = options.platform ?? process.platform;
  if (!Number.isInteger(options.samples) || options.samples < 1) throw new ReplayRefusedError(`A replay takes at least one sample, not ${String(options.samples)}`);
  const root = resolve(options.checkpoint);
  const recorded = readRecordedRun(root, options.run);
  const unknown = firstUnknownEvent(recorded.events);
  if (unknown !== null) throw new ReplayRefusedError(`Run ${recorded.runId} holds ${unknown.kind}@${String(unknown.version)} at sequence ${String(unknown.sequence)}, written by engine ${unknown.engine}, which this engine cannot read`);
  const state = foldRun(recorded.events);
  const launch = recordedLaunch(state);
  const scope = state.scope!;

  const { tree, output } = replayPlaces(state, options, 'where the workers would read the samples; give the replay an output directory outside the tree');

  const runtimes = options.runtimes ?? defaultRuntimes();
  const adapter = runtimes.get(options.runtime);
  const settings = settingsOf(options, adapter, state, launch, platform);
  const evidence = new EvidenceStore(join(root, evidenceDirectoryName));
  const blobs = collectArtifactReferences(scope).map((reference) => ({ sha256: reference.sha256, path: evidence.pathOf(reference) }));
  const prompt = replayPrompt(evidence.read(launch.prompt).toString('utf8'), { scratch: launch.scratch, tree, blobs, roleText: null, probeScratch: null, relatedDirectoryOf: (place) => treePath(output, state.id, place) });
  log(`replaying the assessor of run ${state.id}: ${String(options.samples)} samples on ${adapter.name} ${settings.model} at effort ${settings.effort}, in ${tree}`);

  mkdirSync(output, { recursive: true });
  await makeReplayTrees({
    runId: state.id,
    related: state.review?.related ?? null,
    places: treePlacesOf(prompt),
    recordedRoot: root,
    output,
    tree,
    clones: replayClones({ tree, base: scope.base, rolesRoot: options.rolesRoot, adapter, environment: options.environment ?? process.env, platform, log }),
    environment: options.environment ?? process.env,
    platform,
    log,
  });
  writeWhole(join(output, assessorPromptFileName), prompt);
  const assessment = state.review?.assessment?.kind === 'recorded' ? state.review.assessment.assessment : null;
  const samples: AssessorSample[] = [];
  const resultsOf = (): AssessorReplayResults => {
    const ordered = [...samples].sort((a, b) => a.sample - b.sample);
    return { run: state.id, runtime: adapter.name, model: settings.model, effort: settings.effort, recorded: assessment === null ? null : { grade: assessment.grade, worstCase: assessment.worstCase }, samples: ordered, counts: gradeCounts(ordered) };
  };
  const persist = (): void => {
    const results = resultsOf();
    writeWhole(join(output, assessorSamplesFileName), `${JSON.stringify(results, null, 2)}\n`);
    writeWhole(join(output, assessorSummaryFileName), renderAssessorSummary(results));
  };

  const replay = Checkpoint.open(join(output, replayCheckpointDirectoryName), { engine: options.engine });
  try {
    const run = replay.createRun({ worktree: tree });
    // A worker of a run of a pull request is launched without the variables that hold a token for gh, as the review launched it (R15 of the review on the pull request).
    const environment = scope.pullRequest === null ? options.environment : withoutVariables(options.environment ?? process.env, ghTokenVariables, platform);
    const take = async (sample: number): Promise<void> => {
      const receipt = await runWorker(replay, run.id, {
        runtime: adapter.name,
        executable: options.executable,
        executableArgs: [...(options.executableArgs ?? [])],
        model: settings.model,
        effort: settings.effort,
        access: 'read-only',
        shell: true,
        prompt,
        outputSchema: assessorOutputSchema,
        timeoutMs: settings.timeoutMs,
        ...(settings.budgetUsd === null ? {} : { budgetUsd: settings.budgetUsd }),
        label: unitLabel(role, 'finders', assessmentUnitKey),
      }, {
        runtimes,
        pinned: settings.pinned,
        platform,
        ...(environment === undefined ? {} : { environment }),
        ...(options.scratchRoot === undefined ? {} : { scratchRoot: options.scratchRoot }),
      });
      const spend = spendOf(settledWorkers(replay.fold(run.id)).filter((worker) => worker.launch.workerId === receipt.workerId), adapter);
      const answered = ((): Pick<AssessorSample, 'answer' | 'failure'> => {
        if (receipt.outcome !== 'completed') return { answer: null, failure: `${receipt.outcome}: ${receipt.error ?? 'no reason recorded'}` };
        try {
          return { answer: checkAssessment(receipt.output as AssessorOutput, { scope, worktree: tree }), failure: null };
        } catch (error) {
          if (error instanceof StructuralCheckError) return { answer: null, failure: `${structuralCheckPrefix}${error.message}` };
          throw error;
        }
      })();
      samples.push({ sample, ...answered, seconds: spend.seconds, costUsd: spend.costUsd });
      persist();
      log(`sample ${String(sample)}: ${answered.answer === null ? `no answer (${answered.failure ?? ''})` : `grade ${answered.answer.grade}, worst case ${answered.answer.worstCase}`}`);
    };
    const queue = Array.from({ length: options.samples }, (_, index) => index + 1);
    /** What a sample threw other than a refusal of its answer: the first ends the replay, once the samples in flight are written. */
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
    await Promise.all(Array.from({ length: Math.min(settings.concurrency, options.samples) }, worker));
    if (refusals.length > 0) throw refusals[0];
  } finally {
    replay.close();
  }
  const changes = treeDifferences(state, tree);
  if (changes.length > 0) log(`the workers left the tree changed: ${changes.join('; ')}`);
  return resultsOf();
}
