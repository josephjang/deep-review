/**
 * Replaying a recorded run's merge-rank, the worker that merges the
 * findings with one cause and gives each a severity, so that the effect of
 * a model, an effort or a role prompt on the severities can be measured
 * over the same findings. The run's ledger is read up to the ranking, the
 * task is built again by this engine as the phase builds it, one worker is
 * launched on the runtime named, and its answer is checked as the phase
 * checks it. An answer that gives no ranking gets one more worker with the
 * same task, since the phase names no refusal to its next attempt. What
 * the replay writes is the ranking, the counts of both rankings, and how
 * the new one differs from the recorded one.
 *
 * A measurement tool, not part of a review: it reads a copy of the
 * recorded ledger and never writes to the recorded checkpoint, records its
 * own workers in a checkpoint of its own under the output directory, and
 * calls real models when given a real runtime.
 */
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { evidenceDirectoryName } from '../checkpoint/checkpoint.ts';
import type { Effort, RankedFinding, ScopeState, Spend, WorkerLaunch } from '../checkpoint/events.ts';
import type { RunState } from '../checkpoint/fold.ts';
import type { ReviewState } from '../checkpoint/review-fold.ts';
import { conventionsKnown } from '../checkpoint/survey-state.ts';
import { collectArtifactReferences } from '../evidence/references.ts';
import { EvidenceStore } from '../evidence/store.ts';
import { isInside } from '../paths.ts';
import { treePath } from '../related/trees.ts';
import { parseUnitLabel, unitLabel } from '../review/labels.ts';
import { listed } from '../review/markdown.ts';
import { orderedRanking, taskFor } from '../review/phases.ts';
import { readPolicy, resolvePolicy } from '../review/policy.ts';
import { composeWorkerPrompt } from '../review/prompts.ts';
import { checkMergeRank, mergeRankOutputSchema, type MergeRankOutput } from '../review/schemas.ts';
import { settledWorkers, spendOf } from '../review/spend.ts';
import { mergeRankInput } from '../review/state.ts';
import { singleUnitKey } from '../review/vocabulary.ts';
import { assembleRoles } from '../roles/assemble.ts';
import type { RuntimeRegistry } from '../runtime/registry.ts';
import { defaultRuntimes } from '../runtime/runtimes.ts';
import { maxReplayAttempts, promptFileName, runAttempts, type Checked, type LaunchOptions } from './attempts.ts';
import { readRecordedRun, type RecordedRun } from './decider.ts';
import { ReplayRefusedError } from './errors.ts';
import { foldPrefix } from './fold-prefix.ts';
import { replayPlaces } from './places.ts';
import { replayPrompt, splitRoleText, type PromptRewrite } from './prompt.ts';
import { compareRankings, rankingFacts, renderRankingComparison, type RankingComparison, type RankingFacts, type SameAsRecorded } from './ranking-facts.ts';
import { foldedTreePlaces, makeReplayTrees, replayClones } from './related.ts';
import { treeDifferences, writeWhole } from './run.ts';
import { logToolsPath, replaySettings, type ReplaySettings } from './settings.ts';
import { scopeBlockOf } from './writer.ts';

/** The file of the output directory that holds the accepted ranking, its indexes resolved to the ids of the candidates, in the order of the report. */
export const rankingFileName = 'ranking.json';

/** The file of the output directory that holds the facts of both rankings, their comparison and what each attempt spent. */
export const mergeRankFactsFileName = 'facts.json';

/** The file of the output directory that holds the comparison with the recorded ranking, for a person. */
export const comparisonFileName = 'comparison.md';

/** The role and the unit the replayed worker runs as, those of the merge-rank phase. */
const role = 'merge-rank';
const unit = { role, phase: role, key: singleUnitKey(role) } as const;

/** A run folded at its ranking: its state before the ranking, which the task is built from, the ranking, and the launch that gave it. */
export interface RankedRun {
  readonly state: RunState;
  readonly review: ReviewState;
  readonly scope: ScopeState;
  readonly ranking: readonly RankedFinding[];
  readonly launch: WorkerLaunch;
}

/**
 * The run folded up to its ranking and not with it, with the ranking beside
 * it. Refused when the run recorded no ranking, when it holds an event this
 * engine cannot read there, when its conventions were never surveyed, which
 * the worker's prompt gives, and when its ranking holds other candidates
 * than the working list that this engine reads from it, since the two
 * rankings could not be compared.
 */
export function foldBeforeRanking(run: RecordedRun): RankedRun {
  const ranked = run.events.findIndex((event) => event.kind === 'ranking.recorded');
  if (ranked === -1) throw new ReplayRefusedError(`Run ${run.runId} recorded no ranking, so it has no merge-rank to replay`);
  const where = 'before or at its ranking';
  const state = foldPrefix(run, run.events.slice(0, ranked), where);
  const after = foldPrefix(run, run.events.slice(0, ranked + 1), where);
  const { review, scope } = state;
  const ranking = after.review?.ranking ?? null;
  if (review === null || scope === null || ranking === null) throw new Error(`Run ${run.runId} recorded a ranking and holds no review`);
  if (conventionsKnown(review.survey).status === 'predates-survey') throw new ReplayRefusedError(`Run ${run.runId} was configured before deep-review surveyed a repository, so the prompt of its merge-rank cannot be built again`);
  const { workerId } = run.events[ranked]!.payload as { readonly workerId: string };
  const launch = state.workers[workerId]?.launch;
  if (launch === undefined) throw new ReplayRefusedError(`Run ${run.runId} names worker ${workerId} for its ranking and recorded no launch of it, so what gave the ranking is not known`);
  const listedIds = new Set(mergeRankInput(review).map(({ candidate }) => candidate.id));
  const rankedIds = new Set(ranking.flatMap((finding) => [finding.id, ...finding.members]));
  const differing = [...listedIds.symmetricDifference(rankedIds)];
  if (differing.length > 0) throw new ReplayRefusedError(`Run ${run.runId} ranked other candidates than the ones this engine reads from it, so the two rankings cannot be compared: ${differing.join(', ')}`);
  return { state, review, scope, ranking, launch };
}

/** One launch of the replay: its worker, what became of its answer, and what it spent, each number null when the runtime reported none. */
export interface MergeRankAttempt extends Omit<Spend, 'workers' | 'costUnreported'> {
  readonly attempt: number;
  readonly workerId: string;
  readonly outcome: Checked<unknown>['kind'];
  /** What the check refused the answer for, or why the worker gave none; null for an accepted answer. */
  readonly reason: string | null;
}

/** What the replay of a run measured. */
export interface MergeRankFacts {
  readonly run: string;
  readonly runtime: string;
  readonly model: string;
  readonly effort: Effort;
  /** Where the settings that no flag named come from: the recorded launch, or the policy of the roles. */
  readonly settingsFrom: ReplaySettings['from'];
  /** The settings that a flag named. */
  readonly named: readonly ('model' | 'effort')[];
  readonly roles: string;
  /** Whether the role prompt, the task with its list of findings, and the scope block are to the byte the ones the recorded worker was sent. The scope block is compared with its paths moved to the places of this replay, and one that cannot be read from the recorded prompt counts as not the same. */
  readonly sameAsRecorded: SameAsRecorded;
  /** The candidates on the working list. */
  readonly candidates: number;
  /** The recorded ranking: the worker that gave it, what the phase's workers spent, and its facts. */
  readonly recorded: Pick<WorkerLaunch, 'workerId' | 'runtime' | 'model' | 'effort'> & { readonly spend: Spend; readonly ranking: RankingFacts };
  /** The launches in order; none when the task was only printed. */
  readonly attempts: readonly MergeRankAttempt[];
  /** What the launches spent together, and the facts of the accepted ranking and its comparison with the recorded one; each null when nothing gives it. */
  readonly spend: Spend | null;
  readonly replayed: RankingFacts | null;
  readonly comparison: RankingComparison | null;
}

/** What the replay reads and where it writes, what its launches read, and the two settings that a measurement varies. */
export interface MergeRankReplayOptions extends LaunchOptions {
  /** The `deep-review-checkpoint` directory that holds the recorded run. Only a copy of its ledger is read, and its evidence. */
  readonly checkpoint: string;
  /** The id of the run, or the start of it. */
  readonly run: string;
  /** A checkout of the repository at the commit the run reviewed, with the files as the run reviewed them: where the worker runs. It holds no change for a run of committed changes, and exactly the reviewed ones for a run of uncommitted changes. */
  readonly tree: string;
  /** A directory that is absent or empty, outside the tree and the recorded checkpoint, for the replay's files and its own checkpoint. */
  readonly output: string;
  readonly runtime: string;
  /** The roles directory whose merge-rank prompt the replay runs with, in place of the one the run pinned. Its policy gives the launch settings only on another runtime than the recorded worker ran on. */
  readonly rolesRoot: string;
  /** Write the prompt of the first attempt and the facts of the recorded ranking, and launch nothing. */
  readonly printTask?: boolean;
  readonly runtimes?: RuntimeRegistry;
  readonly platform?: NodeJS.Platform;
  /** The model to run; by default the recorded worker's on its runtime, and the policy's of `rolesRoot` on another. */
  readonly model?: string | undefined;
  /** The effort to run at; by default taken as the model is. */
  readonly effort?: Effort | undefined;
}

export interface MergeRankReplayOutcome {
  /** The accepted ranking in the order of the report, or null when no answer was accepted or nothing was launched. */
  readonly ranking: readonly RankedFinding[] | null;
  readonly facts: MergeRankFacts;
}

/**
 * Replay the merge-rank of a recorded run. In order: read the run up to its
 * ranking and refuse one that `foldBeforeRanking` refuses; refuse a tree
 * that does not hold the reviewed commit with the files as the run reviewed
 * them, the uncommitted changes of a run of those included, and an output
 * directory inside it, holding anything, or inside the recorded checkpoint,
 * which is only read; build the prompt with the roles given; then, unless
 * only printing the task, launch up to `maxReplayAttempts` workers, and
 * from an accepted answer write the ranking and the comparison. The facts
 * are written in each case: with no accepted answer they hold those of the
 * recorded ranking alone.
 */
export async function replayMergeRank(options: MergeRankReplayOptions): Promise<MergeRankReplayOutcome> {
  const { log } = options;
  const platform = options.platform ?? process.platform;
  const environment = options.environment ?? process.env;
  const root = resolve(options.checkpoint);
  const { state, review, scope, ranking: recordedRanking, launch } = foldBeforeRanking(readRecordedRun(root, options.run));
  const evidence = new EvidenceStore(join(root, evidenceDirectoryName));

  const { tree, output } = replayPlaces(state, options, 'where the worker would read the replay\'s files and they would read as changes to the tree; give it an output directory outside the tree');
  if (isInside(root, output)) throw new ReplayRefusedError(`The output directory ${output} is inside the recorded checkpoint ${root}, which a replay only reads; give it an output directory outside the checkpoint`);

  const runtimes = options.runtimes ?? defaultRuntimes();
  const adapter = runtimes.get(options.runtime);
  const roles = assembleRoles(options.rolesRoot);
  const assembled = roles.find((candidate) => candidate.key === role);
  if (assembled === undefined) throw new ReplayRefusedError(`The roles directory ${options.rolesRoot} assembles no ${role} role`);
  const settings = replaySettings({ resolved: resolvePolicy(readPolicy(options.rolesRoot), roles, adapter, {}, platform), role, adapter, state, recorded: launch, model: options.model, effort: options.effort });
  const input = mergeRankInput(review);
  const task = taskFor(unit, review);
  const block = scopeBlockOf(state, scope, tree, evidence, output);
  const prompt = composeWorkerPrompt(assembled.prompt, { role, phase: unit.phase, unitKey: unit.key, task }, block);
  const recordedPrompt = evidence.read(launch.prompt).toString('utf8');
  const blobs = collectArtifactReferences(scope).map((reference) => ({ sha256: reference.sha256, path: evidence.pathOf(reference) }));
  const sameAsRecorded: SameAsRecorded = {
    rolePrompt: splitRoleText(recordedPrompt).roleText === splitRoleText(prompt).roleText,
    task: recordedPrompt.includes(task),
    scopeBlock: holdsBlock(recordedPrompt, block, { scratch: launch.scratch, tree, blobs, roleText: null, probeScratch: null, relatedDirectoryOf: (place) => treePath(output, state.id, place) }),
  };
  const verdicts = new Map(input.map(({ candidate, resolution }) => [candidate.id, resolution.verdict]));
  const factsOf = (ranking: readonly RankedFinding[]): RankingFacts => rankingFacts(ranking, (id) => verdicts.get(id)!);
  const recordedWorkers = settledWorkers(state).filter((worker) => parseUnitLabel(worker.launch.label)?.role === role);
  const named = (['model', 'effort'] as const).filter((name) => options[name] !== undefined);
  const facts: MergeRankFacts = {
    run: state.id,
    runtime: adapter.name,
    model: settings.model,
    effort: settings.effort,
    settingsFrom: settings.from,
    named,
    roles: options.rolesRoot,
    sameAsRecorded,
    candidates: input.length,
    recorded: { workerId: launch.workerId, runtime: launch.runtime, model: launch.model, effort: launch.effort, spend: spendOf(recordedWorkers, runtimes.get(launch.runtime)), ranking: factsOf(recordedRanking) },
    attempts: [],
    spend: null,
    replayed: null,
    comparison: null,
  };

  log(`replaying the merge-rank of run ${state.id}: ${String(input.length)} candidates, read up to sequence ${String(state.lastSequence)}, before its ranking`);
  log(`the recorded ranking, by ${launch.runtime} ${launch.model} at effort ${launch.effort}: ${factsLine(facts.recorded.ranking)}`);
  log(`the worker runs on ${adapter.name} ${settings.model} at effort ${settings.effort}${named.length === 0 ? '' : ` (the ${listed(named)} as the flags give ${named.length === 1 ? 'it' : 'them'})`}, with the other settings ${settings.from === 'recorded' ? 'of the recorded launch' : `of the policy of the roles, since the recorded worker ran on ${launch.runtime}`}`);
  logToolsPath(settings, log);
  log(`the role prompt of ${options.rolesRoot} is ${sameAsRecorded.rolePrompt ? '' : 'not '}the one the recorded worker was sent, the task with its findings is ${sameAsRecorded.task ? '' : 'not '}the same, and the scope block, its paths aside, is ${sameAsRecorded.scopeBlock ? '' : 'not '}the same`);
  mkdirSync(output, { recursive: true });
  await makeReplayTrees({
    runId: state.id,
    related: review.related,
    places: foldedTreePlaces(review.related),
    recordedRoot: root,
    output,
    tree,
    clones: replayClones({ tree, base: scope.base, rolesRoot: options.rolesRoot, adapter, environment, platform, log }),
    environment,
    platform,
    log,
  });
  const write = (name: string, text: string): void => {
    writeWhole(join(output, name), text);
  };
  const writeJson = (name: string, value: unknown): void => {
    write(name, `${JSON.stringify(value, null, 2)}\n`);
  };

  if (options.printTask === true) {
    write(promptFileName(1), prompt);
    writeJson(mergeRankFactsFileName, facts);
    log(`print task: the prompt of the first attempt, ${String(Buffer.byteLength(prompt, 'utf8'))} bytes, at ${join(output, promptFileName(1))}; nothing was launched`);
    return { ranking: null, facts };
  }

  const { attempts: launched, spend } = await runAttempts({
    options,
    runtimes,
    adapter,
    platform,
    settings,
    tree,
    output,
    pullRequest: scope.pullRequest !== null,
    label: unitLabel(role, unit.phase, unit.key),
    outputSchema: mergeRankOutputSchema,
    promptOf: () => prompt,
    check: (answer) => {
      checkMergeRank(answer as MergeRankOutput, input.length);
      return orderedRanking(review, answer as MergeRankOutput, input);
    },
    write,
  });
  const changes = treeDifferences(state, tree);
  if (changes.length > 0) log(`the workers left the tree changed: ${changes.join('; ')}`);
  const attempts = launched.map(({ attempt, workerId, checked, spend: { seconds, costUsd, inputTokens, cachedInputTokens, outputTokens } }): MergeRankAttempt => ({ attempt, workerId, outcome: checked.kind, reason: checked.kind === 'accepted' ? null : checked.reason, seconds, costUsd, inputTokens, cachedInputTokens, outputTokens }));
  const last = launched.at(-1)!.checked;
  if (last.kind !== 'accepted') {
    const failed: MergeRankFacts = { ...facts, attempts, spend };
    writeJson(mergeRankFactsFileName, failed);
    log(`no answer was accepted in ${String(maxReplayAttempts)} attempts, so there is no ranking to compare`);
    return { ranking: null, facts: failed };
  }
  const ranking = last.value;
  const replayed = factsOf(ranking);
  const comparison = compareRankings(recordedRanking, ranking);
  const measured: MergeRankFacts = { ...facts, attempts, spend, replayed, comparison };
  writeJson(rankingFileName, ranking);
  writeJson(mergeRankFactsFileName, measured);
  write(comparisonFileName, renderRankingComparison(measured.run, { ...facts.recorded, facts: facts.recorded.ranking }, { runtime: facts.runtime, model: facts.model, effort: facts.effort, facts: replayed, spend }, comparison, sameAsRecorded));
  log(`the replayed ranking: ${factsLine(replayed)}`);
  return { ranking, facts: measured };
}

/** Whether a recorded prompt, moved to the places of the replay, holds the scope block `block`. One that cannot be moved does not, and it stops no replay, since the worker is not sent it. */
function holdsBlock(recordedPrompt: string, block: string, places: PromptRewrite): boolean {
  try {
    return replayPrompt(recordedPrompt, places).includes(block);
  } catch (error) {
    if (error instanceof ReplayRefusedError) return false;
    throw error;
  }
}

/** The facts of a ranking in one line of the log: its severities, where its `critical` findings come from, and the agreement with the rubric. */
function factsLine({ findings, severities, critical, rubric }: RankingFacts): string {
  return `${String(findings)} findings, ${Object.entries(severities).map(([severity, { count }]) => `${String(count)} ${severity}`).join(', ')}; ${String(critical.raisedForUnnoticed)} of the critical ones raised for unnoticed; ${String(rubric.agree)} of the ${String(rubric.read)} with three values read agree with the rubric`;
}
