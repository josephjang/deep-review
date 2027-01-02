/**
 * Replaying a recorded run's sweep, the last search of a review. One
 * worker reads the change again after the first candidates were
 * verified. It proposes what the finders missed, up to the limit of one
 * answer. So a change of its role prompt, its model or its effort can
 * be measured over the same change and the same verified candidates.
 * The replay shows what the new sweep finds, and which candidates of
 * the recorded one it leaves out.
 *
 * The run's ledger is read up to the answer of its sweep, and this
 * engine builds the task again as the phase builds it. One worker is
 * launched on the runtime named, and its answer is checked as the phase
 * checks it. One that gives no candidates list gets one more worker
 * with the same task. With `verify`, the new candidates then go through
 * the deduplication and the verification that follow a sweep.
 *
 * A measurement tool, not part of a review. It reads a copy of the
 * recorded ledger and never writes to the recorded checkpoint. It
 * records its own workers in a checkpoint of its own under the output
 * directory. It calls real models when given a real runtime.
 */
import { join, resolve } from 'node:path';
import type { Effort, ScopeState, Spend, WorkerLaunch } from '../checkpoint/events.ts';
import type { RunState } from '../checkpoint/fold.ts';
import type { ReviewState } from '../checkpoint/review-fold.ts';
import { conventionsKnown } from '../checkpoint/survey-state.ts';
import type { EvidenceStore } from '../evidence/store.ts';
import { foldedWith } from '../review/claim-events.ts';
import { parseUnitLabel, unitLabel } from '../review/labels.ts';
import { matchRepositoryPath, normalizeFileName, worktreeLookup } from '../review/locations.ts';
import { capitalized, counted, idList, inlineText } from '../review/markdown.ts';
import { contributionOf, taskFor, unitOutputSchema } from '../review/phases.ts';
import { composeWorkerPrompt } from '../review/prompts.ts';
import { maxCandidates } from '../review/schemas.ts';
import { settledWorkers, spendOf } from '../review/spend.ts';
import { singleUnitKey, unitName, type Phase } from '../review/vocabulary.ts';
import type { RuntimeRegistry } from '../runtime/registry.ts';
import { defaultRuntimes } from '../runtime/runtimes.ts';
import { attemptRecord, maxReplayAttempts, promptFileName, runAttempts, type AttemptRecord, type LaunchOptions } from './attempts.ts';
import { comparedOrReason, recordOf, sameAsRecorded, sameAsRecordedLine, type NotCompared, type SameAsRecorded } from './comparison.ts';
import { readRecordedRun, type RecordedRun } from './decider.ts';
import { ReplayRefusedError } from './errors.ts';
import { foldOnward, foldPrefix } from './fold-prefix.ts';
import { recordedEvidence, replayPlaces } from './places.ts';
import { withRoleText } from './prompt.ts';
import { makeFoldedReplayTrees } from './related.ts';
import { writeWhole } from './run.ts';
import { logToolsPath, replayedRole, settingsFacts, workerLine, type ReplayedSettingsFacts, type ReplaySettings } from './settings.ts';
import { checkerRoles, checkSweep, isSweepCheck, readerContext, type CheckAttempt, type Checker, type CheckerRole, type SweepChecks } from './sweep-checks.ts';
import { compareSweeps, renderSweepComparison, sweepFacts, type PathOf, type SweepComparison, type SweepFacts } from './sweep-facts.ts';
import { scopeBlockOf } from './writer.ts';

/** The file of the output directory that holds the facts of both sweeps, what became of each candidate, their comparison and what each worker spent. */
export const sweepFactsFileName = 'facts.json';

/** The file of the output directory that holds the comparison with the recorded sweep, for a person. */
export const comparisonFileName = 'comparison.md';

/** The role and the unit the replayed worker runs as, those of the sweep phase. */
const role = 'sweep';
const unit = { role, phase: role, key: singleUnitKey(role) } as const;

/** A run folded at the answer of its sweep: before it and after it, with the launch of the worker that gave it. */
export interface SweptRun {
  /** The run before the answer, which the task is built from. */
  readonly state: RunState;
  readonly review: ReviewState;
  readonly scope: ScopeState;
  readonly launch: WorkerLaunch;
  /** The run up to its first decisions, or as far towards them as this engine can read, which says what became of each candidate. */
  readonly after: RunState;
  /** Why `after` ends before that, or null. */
  readonly notRead: string | null;
}

/**
 * The run folded up to the answer of its sweep and not with it, and
 * what the run made of its candidates. Refused when the run recorded no
 * answer of a sweep, and when it holds an event up to that answer that
 * this engine cannot read. Refused too when its conventions were never
 * surveyed, since the worker's prompt gives them. What comes after the
 * answer only tells what became of the recorded candidates. So an event
 * there that this engine cannot read is a reason in the facts and no
 * refusal.
 */
export function foldBeforeSweep(run: RecordedRun): SweptRun {
  const answered = run.events.findIndex((event) => event.kind === 'candidates.recorded' && (event.payload as { readonly phase?: unknown }).phase === role);
  if (answered === -1) throw new ReplayRefusedError(`Run ${run.runId} recorded no answer of a sweep, so it has no sweep to replay`);
  const where = 'before or at the answer of its sweep';
  const state = foldPrefix(run, run.events.slice(0, answered), where);
  const swept = foldPrefix(run, run.events.slice(0, answered + 1), where);
  const { review, scope } = state;
  if (review === null || scope === null) throw new Error(`Run ${run.runId} recorded the answer of a sweep and holds no review`);
  if (conventionsKnown(review.survey).status === 'predates-survey') throw new ReplayRefusedError(`Run ${run.runId} was configured before deep-review surveyed a repository, so the prompt of its sweep cannot be built again`);
  const { workerId } = run.events[answered]!.payload as { readonly workerId: string };
  const launch = state.workers[workerId]?.launch;
  if (launch === undefined) throw new ReplayRefusedError(`Run ${run.runId} names worker ${workerId} for its sweep and recorded no launch of it, so what gave the candidates is not known`);
  const decided = run.events.findIndex((event) => event.kind === 'decisions.recorded');
  const { state: after, notRead } = foldOnward(swept, run.events.slice(answered + 1, decided === -1 ? undefined : decided + 1));
  return { state, review, scope, launch, after, notRead };
}

/** What one checker of the new candidates runs with, when it is launched. */
export interface CheckerFacts {
  readonly model: string;
  readonly effort: Effort;
  readonly settingsFrom: ReplaySettings['from'];
  /** Whether its role prompt is to the byte the one that the recorded worker of the role was sent. Null when the run launched none or its prompt cannot be read. */
  readonly rolePromptAsRecorded: boolean | null;
}

/** How the new candidates were checked. */
export interface ChecksFacts {
  /** What each checker would run with, also one that was not launched. */
  readonly roles: Readonly<Record<CheckerRole, CheckerFacts>>;
  /** The launches with what became of each, also one that failed and one whose answer was refused, set aside or could not be taken. */
  readonly attempts: readonly CheckAttempt[];
  /** What their workers spent together, or null when none ran. */
  readonly spend: Spend | null;
  /** Why the checks stopped before their end, or null. */
  readonly stopped: string | null;
  /** The new candidates that got no verdict. A folded one is not among them, since it goes with the one kept in its place. */
  readonly withoutVerdict: readonly string[];
  /** For checks that stopped, the words that the counts of the verdicts cover only a part of the candidates, and which ones they leave out. Null when the checks ended, or when no candidate lacks a verdict. */
  readonly partial: string | null;
}

/** What the replay of a run measured. */
export interface SweepReplayFacts extends ReplayedSettingsFacts {
  readonly sameAsRecorded: SameAsRecorded | NotCompared;
  /** The candidates that one answer of a sweep holds at most. */
  readonly limit: number;
  /** The recorded sweep: the worker that gave it, what the workers of the phase spent, what its checks spent, and its facts. */
  readonly recorded: Pick<WorkerLaunch, 'workerId' | 'runtime' | 'model' | 'effort'> & {
    readonly spend: Spend;
    /** What its deduplication and its verification spent, or null when no worker ran for them or `checksSpendNotKnown` gives a reason. It is never the cost of a part of them. */
    readonly checksSpend: Spend | null;
    /** Why this engine cannot say what they spent, or null when `checksSpend` says it. */
    readonly checksSpendNotKnown: string | null;
    /** Why some of its candidates have no verdict, severity or decision here, or null when none lacks one. */
    readonly missing: string | null;
    readonly sweep: SweepFacts;
  };
  /** The launches of the sweep in order; none when the task was only printed. */
  readonly attempts: readonly AttemptRecord[];
  /** What these launches spent together; null when nothing was launched. */
  readonly spend: Spend | null;
  /** The facts of the new candidates, null when no answer was accepted. Nothing ranks or decides them, so each `finding` is null. */
  readonly replayed: SweepFacts | null;
  /** How the new candidates were checked. Null without `verify`, when no answer was accepted, and until the checks have ended. */
  readonly checks: ChecksFacts | null;
  readonly comparison: SweepComparison | null;
}

/** What the replay measured once an answer was accepted. */
interface MeasuredSweepFacts extends SweepReplayFacts {
  readonly spend: Spend;
  readonly replayed: SweepFacts;
  readonly comparison: SweepComparison;
}

/** What the replay reads and where it writes, and what its launches read. Also the two settings that a measurement varies, and whether the new candidates are checked. */
export interface SweepReplayOptions extends LaunchOptions {
  /** The `deep-review-checkpoint` directory that holds the recorded run. Only a copy of its ledger is read, and its evidence. */
  readonly checkpoint: string;
  /** The id of the run, or the start of it. */
  readonly run: string;
  /** A checkout of the repository at the commit the run reviewed, with the files as the run reviewed them: where the workers run. */
  readonly tree: string;
  /** A directory that is absent or empty, outside the tree and the recorded checkpoint, for the replay's files and its own checkpoint. */
  readonly output: string;
  readonly runtime: string;
  /** The roles directory whose prompts the replay runs with, in place of the ones the run pinned. Its policy gives the launch settings of a worker in two cases only. The recorded worker of the role ran on another runtime, or the run launched none. */
  readonly rolesRoot: string;
  /** Write the prompt of the first attempt and the facts of the recorded sweep, and launch nothing. */
  readonly printTask?: boolean;
  /** Run the deduplication and the verification on the new candidates. */
  readonly verify?: boolean;
  readonly runtimes?: RuntimeRegistry;
  readonly platform?: NodeJS.Platform;
  /** The model of the sweep; by default the recorded worker's on its runtime, and the policy's of `rolesRoot` on another. The checkers never take it. */
  readonly model?: string | undefined;
  /** The effort of the sweep; by default taken as the model is. The checkers never take it. */
  readonly effort?: Effort | undefined;
}

/** The path that the candidates of both sweeps are matched by: the repository path that a worker's spelling names. A file that the repository does not hold keeps that spelling, normalized. */
function repositoryPathOf(scope: ScopeState, tree: string): PathOf {
  const changed = scope.files.map((file) => file.path);
  const inRepo = worktreeLookup(tree);
  return (rawFile) => matchRepositoryPath(changed, rawFile, inRepo)?.path ?? normalizeFileName(rawFile);
}

/** Why some candidates of the recorded sweep have no verdict, severity or decision, or null when each one that stands has them. */
function missingOutcomes({ after, notRead }: SweptRun, sweep: SweepFacts): string | null {
  if (sweep.list.every(({ verdict, finding }) => verdict === 'REFUTED' || (finding !== null && finding.decision !== null))) return null;
  return notRead ?? `run ${after.id} recorded no ${after.review!.ranking === null ? 'ranking' : 'decisions'}`;
}

/** Why the cost of the checks of the recorded candidates is not known, or null when it is. It is not known when an event that this engine cannot read came before their last phase ended. Workers may have run after that event. A blocked phase has not ended, since the run can enter it again. It is not known either when the run recorded no end of one of their workers. The engine was then killed, or the run still goes on. */
function checksSpendNotKnown({ after, notRead }: SweptRun): string | null {
  const { status } = after.review!.phases['sweep-verification'];
  if (notRead !== null && (status === 'pending' || status === 'running' || status === 'blocked')) return notRead;
  const running = Object.values(after.workers).filter((worker) => worker.status === 'running' && isSweepCheck(worker.launch)).length;
  return running === 0 ? null : `run ${after.id} recorded no end of ${counted(running, 'worker', 'workers')} of these checks`;
}

/** The checkers of the new candidates by role, and the facts of each. */
interface SweepCheckers {
  readonly checkers: Readonly<Record<CheckerRole, Checker>>;
  readonly facts: Readonly<Record<CheckerRole, CheckerFacts>>;
}

/** The checkers of the new candidates, each role as the roles assemble it. The settings are those of the last worker of that role in the recorded run, or those of the policy. */
function checkersOf(swept: SweptRun, evidence: EvidenceStore, launchedWith: Pick<Parameters<typeof replayedRole>[0], 'rolesRoot' | 'platform' | 'adapter'>): SweepCheckers {
  const { state, after } = swept;
  const launches = Object.values(after.workers).map((worker) => worker.launch);
  const recordedLaunches = recordOf(checkerRoles, (key) => launches.findLast((launch) => parseUnitLabel(launch.label)?.role === key) ?? null);
  const checkers = recordOf(checkerRoles, (key) => replayedRole({ ...launchedWith, role: key, state, recorded: recordedLaunches[key] }));
  const facts = recordOf(checkerRoles, (key): CheckerFacts => {
    const { assembled, settings: { model, effort, from } } = checkers[key];
    const recorded = recordedLaunches[key];
    const same = recorded === null ? null : comparedOrReason(() => {
      const prompt = evidence.read(recorded.prompt).toString('utf8');
      return withRoleText(prompt, assembled.prompt) === prompt;
    });
    return { model, effort, settingsFrom: from, rolePromptAsRecorded: typeof same === 'boolean' ? same : null };
  });
  return { checkers, facts };
}

/** The phase that launches each checker. */
const phaseOfChecker: Readonly<Record<CheckerRole, Phase>> = { deduplication: 'sweep-deduplication', verifier: 'sweep-verification' };

/** What the checkers named run on, in a sentence without its period, for the log and the comparison. */
const checkersWords = (runtime: string, roles: Readonly<Record<CheckerRole, CheckerFacts>>, named: readonly CheckerRole[]): string => {
  const words = named.map((key, index) => {
    const { model, effort, settingsFrom } = roles[key];
    return `${key === 'verifier' ? 'each verifier' : 'the deduplication'}${index === 0 ? ' runs' : ''} on ${runtime} ${model} at effort ${effort} (${settingsFrom === 'recorded' ? 'the settings of the recorded launch' : 'the policy of the roles'})`;
  });
  return `${words.join(' and ')}; --model and --effort set the worker of the sweep only, and not these`;
};

/** What the facts say of the checks, which gave the new candidates as `replayed` counts them. */
function checksFacts(roles: ChecksFacts['roles'], { attempts, spend, stopped }: SweepChecks, replayed: SweepFacts): ChecksFacts {
  const standing = replayed.list.filter(({ duplicateOf }) => duplicateOf === null);
  const withoutVerdict = standing.filter(({ verdict }) => verdict === null).map(({ id }) => id);
  const unverified = replayed.unverified === 0 ? '' : ` (${String(replayed.unverified)} of them unverified, since each of their verifiers failed)`;
  const partial = stopped === null || withoutVerdict.length === 0
    ? null
    : `The counts of the verdicts cover only a part of the replayed candidates. Of the ${String(standing.length)} that were not folded into another one, ${String(withoutVerdict.length)} got no verdict${unverified}: ${idList(withoutVerdict)}.`;
  return { roles, attempts, spend, stopped, withoutVerdict, partial };
}

/** What ran to check the new candidates, as the lines of the comparison say it: only the checkers that were launched. */
function launchedLines(runtime: string, { roles, attempts }: ChecksFacts): string[] {
  const launched = checkerRoles.filter((key) => attempts.some(({ unit }) => unit.startsWith(unitName(phaseOfChecker[key], ''))));
  if (launched.length === 0) return [];
  const rolePrompts = launched.map((key) => {
    const { rolePromptAsRecorded: same } = roles[key];
    return `that of the ${key} ${same === null ? 'could not be compared with a recorded one' : same ? 'is the recorded one' : 'is not the recorded one'}`;
  });
  return [
    `${capitalized(checkersWords(runtime, roles, launched))}.`,
    '',
    `Of the role prompts of these workers, ${rolePrompts.join(', and ')}. A role prompt that differs can change the verdicts of the replayed side alone.`,
  ];
}

/** How the new candidates were checked, as the lines of the comparison say it. */
function checksLines(runtime: string, checks: ChecksFacts): string[] {
  const launched = launchedLines(runtime, checks);
  const { stopped, partial, attempts } = checks;
  if (stopped !== null) {
    return [
      ...launched,
      ...(launched.length === 0 ? [] : ['']),
      `The checks stopped before their end, ${partial === null ? 'and no replayed candidate lacks a verdict' : 'so some replayed candidates have no verdict'}: ${inlineText(stopped)}`,
      ...(partial === null ? [] : ['', partial]),
      ...(attempts.length === 0 ? [] : ['', 'The attempts of the checkers until then:', '', ...attempts.map(({ unit: name, attempt, outcome, reason }) => `- ${name}, attempt ${String(attempt)}: ${outcome}${reason === null ? '' : `: ${inlineText(reason)}`}`)]),
    ];
  }
  return launched.length === 0 ? ['The new sweep gave no candidate, so no worker checked any.'] : launched;
}

/** The facts of a sweep in one line of the log. */
const factsLine = ({ candidates, limitReached, folded, verdicts, unverified, notJudged }: SweepFacts): string =>
  `${counted(candidates, 'candidate', 'candidates')}${limitReached ? ', the limit of one answer' : ''}; ${[`${String(folded)} folded`, ...Object.entries(verdicts).map(([verdict, count]) => `${String(count)} ${verdict}`), `${String(unverified)} unverified`, `${String(notJudged)} with no verdict`].join(', ')}`;

export interface SweepReplayOutcome {
  readonly facts: SweepReplayFacts;
  /** Whether the replay gave what it was asked for: the prompt, or an accepted answer, and with `verify` a verdict for each new candidate. */
  readonly complete: boolean;
}

/** Run `act` before an error that the caller then throws. An error of `act` goes to the log and no further, so it does not hide that first one. */
function beforeThrowing(act: () => void, log: (line: string) => void): void {
  try {
    act();
  } catch (error) {
    try {
      log(`what the checks gave could not be written in full: ${error instanceof Error ? error.message : String(error)}`);
    } catch {
      // The log fails too, as it does when its stream is closed. The first error is still thrown.
    }
  }
}

/**
 * Replay the sweep of a recorded run. It first reads the run up to the
 * answer of its sweep and refuses one that `foldBeforeSweep` refuses.
 * It then refuses a checkpoint without the files that the run froze. It
 * refuses an output directory inside the checkpoint, which is only
 * read. Next it refuses a tree that does not hold the reviewed commit
 * with the files as the run reviewed them. It refuses an output
 * directory that is inside the tree or holds anything.
 *
 * It then builds the prompt with the roles given. Unless it only prints
 * the task, it launches up to `maxReplayAttempts` workers, and compares
 * the candidates of an accepted answer with the recorded ones. With
 * `verify`, these candidates are then checked as a review checks them.
 * The facts and the comparison are written before the checks and again
 * after them. An error that ends the checks is thrown after this second
 * writing. So it loses nothing that the sweep or a checker was paid
 * for.
 */
export async function replaySweep(options: SweepReplayOptions): Promise<SweepReplayOutcome> {
  const { log } = options;
  const platform = options.platform ?? process.platform;
  const root = resolve(options.checkpoint);
  const swept = foldBeforeSweep(readRecordedRun(root, options.run));
  const { state, review, scope, launch, after } = swept;
  const evidence = recordedEvidence(root, state.id, options.output);

  const { tree, output } = replayPlaces(state, options, 'where the worker would read the replay\'s files and they would read as changes to the tree; give it an output directory outside the tree');

  const runtimes = options.runtimes ?? defaultRuntimes();
  const adapter = runtimes.get(options.runtime);
  const { assembled, settings } = replayedRole({ rolesRoot: options.rolesRoot, platform, role, adapter, state, recorded: launch, model: options.model, effort: options.effort });
  // Read before the sweep is paid for, so that settings which cannot run refuse the replay and not its checks.
  const checking = options.verify === true ? checkersOf(swept, evidence, { rolesRoot: options.rolesRoot, platform, adapter }) : null;
  const task = taskFor(unit, review);
  const block = scopeBlockOf(state, scope, tree, evidence, output);
  const prompt = composeWorkerPrompt(assembled.prompt, { role, phase: unit.phase, unitKey: unit.key, task }, block);
  const same = comparedOrReason(() => sameAsRecorded({ prompt, task, scopeBlock: block, recorded: launch, state, evidence, tree, output }));
  const recordedAdapter = runtimes.get(launch.runtime);
  const sweeps = settledWorkers(state).filter((worker) => parseUnitLabel(worker.launch.label)?.role === role);
  const checks = settledWorkers(after).filter((worker) => isSweepCheck(worker.launch));
  const pathOf = repositoryPathOf(scope, tree);
  const recordedSweep = sweepFacts(after.review!, pathOf);
  const notKnown = checksSpendNotKnown(swept);
  const facts: SweepReplayFacts = {
    ...settingsFacts(state.id, adapter.name, settings, options.rolesRoot),
    sameAsRecorded: same,
    limit: maxCandidates,
    recorded: {
      workerId: launch.workerId,
      runtime: launch.runtime,
      model: launch.model,
      effort: launch.effort,
      spend: spendOf(sweeps, recordedAdapter),
      checksSpend: notKnown !== null || checks.length === 0 ? null : spendOf(checks, recordedAdapter),
      checksSpendNotKnown: notKnown,
      missing: missingOutcomes(swept, recordedSweep),
      sweep: recordedSweep,
    },
    attempts: [],
    spend: null,
    replayed: null,
    checks: null,
    comparison: null,
  };

  log(`replaying the sweep of run ${state.id}: read up to sequence ${String(state.lastSequence)}, before the answer of its sweep`);
  log(`the recorded sweep, by ${launch.runtime} ${launch.model} at effort ${launch.effort}: ${factsLine(recordedSweep)}`);
  if (facts.recorded.missing !== null) log(`not every recorded candidate has a verdict, a severity and a decision here: ${facts.recorded.missing}`);
  log(workerLine(adapter.name, settings, launch.runtime));
  if (checking !== null) log(`for the new candidates, ${checkersWords(adapter.name, checking.facts, checkerRoles)}`);
  logToolsPath(settings, log);
  log(sameAsRecordedLine(options.rolesRoot, same, 'candidates'));
  await makeFoldedReplayTrees({ state, scope, recordedRoot: root, output, tree, rolesRoot: options.rolesRoot, adapter, environment: options.environment ?? process.env, platform, log });
  const write = (name: string, text: string): void => {
    writeWhole(join(output, name), text);
  };
  const writeFacts = (measured: SweepReplayFacts): void => {
    write(sweepFactsFileName, `${JSON.stringify(measured, null, 2)}\n`);
  };

  if (options.printTask === true) {
    write(promptFileName(1), prompt);
    writeFacts(facts);
    log(`print task: the prompt of the first attempt, ${String(Buffer.byteLength(prompt, 'utf8'))} bytes, at ${join(output, promptFileName(1))}; nothing was launched${checking === null ? '' : ', so there are no candidates to check'}`);
    return { facts, complete: true };
  }

  const { attempts: launched, accepted, spend } = await runAttempts({
    options,
    runtimes,
    adapter,
    platform,
    settings,
    state,
    tree,
    output,
    label: unitLabel(role, unit.phase, unit.key),
    outputSchema: unitOutputSchema(unit, review),
    promptOf: () => prompt,
    // The run with the new candidates in place of the recorded ones, as the phase would record them. This answer freezes no file, so nothing is written to the recorded store.
    check: (_answer, receipt) => foldedWith(state, contributionOf(unit, receipt, readerContext(state, tree, evidence, log))),
    write,
  });
  const attempts = launched.map(attemptRecord);
  if (accepted === null) {
    const failed: SweepReplayFacts = { ...facts, attempts, spend };
    writeFacts(failed);
    log(`no answer was accepted in ${String(maxReplayAttempts)} attempts, so there are no candidates to compare`);
    return { facts: failed, complete: false };
  }

  /** Write the facts and the comparison of the new sweep as `replayedRun` holds it, with what its checks gave, or null when none ended. */
  const measure = (replayedRun: RunState, given: SweepChecks | null): MeasuredSweepFacts => {
    const replayed = sweepFacts(replayedRun.review!, pathOf);
    const checked = given === null || checking === null ? null : checksFacts(checking.facts, given, replayed);
    const checksPending = checking !== null && checked === null;
    const comparison = compareSweeps(recordedSweep.list, replayed.list);
    const measured: MeasuredSweepFacts = { ...facts, attempts, spend, replayed, checks: checked, comparison };
    writeFacts(measured);
    write(comparisonFileName, renderSweepComparison(
      state.id,
      { ...facts.recorded, facts: recordedSweep },
      { runtime: facts.runtime, model: facts.model, effort: facts.effort, facts: replayed, spend, checksSpend: checked?.spend ?? null, checksSpendNotKnown: checksPending ? 'they had not ended when this file was written' : null },
      comparison,
      { same, recordedMissing: facts.recorded.missing, checks: checked === null ? null : checksLines(adapter.name, checked), checksPending },
    ));
    return measured;
  };
  const found = measure(accepted.value, null);
  log(`the replayed sweep: ${factsLine(found.replayed)}`);
  if (checking === null) return { facts: found, complete: true };

  const given = await checkSweep({
    options, runtimes, adapter, platform, tree, output, write,
    checkers: checking.checkers,
    state: accepted.value,
    scopeBlock: block,
  });
  const measureChecked = (): MeasuredSweepFacts => {
    const measured = measure(given.state, given);
    log(`the replayed sweep, checked: ${factsLine(measured.replayed)}`);
    if (given.stopped !== null) log(`the checks stopped before their end: ${given.stopped}`);
    return measured;
  };
  if (given.failure !== null) {
    beforeThrowing(measureChecked, log);
    throw given.failure.error;
  }
  const verified = measureChecked();
  return { facts: verified, complete: verified.replayed.unverified + verified.replayed.notJudged === 0 };
}
