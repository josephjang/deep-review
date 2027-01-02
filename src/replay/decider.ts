/**
 * Replaying a recorded run's decider, for the second gate of the settled
 * choice (R8): the run's ledger is read up to the decision, the decider's
 * task is built again by this engine with the current roles, one decider
 * is launched on the runtime named, and its answer is checked as the
 * decision phase checks it. A refused answer gets one more decider whose
 * task names what the refusal said (R9). From the accepted decisions the
 * replay renders the review as `publish --dry-run` prints it for a run that
 * records no value of the settings of the minor findings, each finding
 * placed with `individual`, with no writer, and writes the facts the
 * gate's metrics read (M1 to M3). For a run that recorded `listed` or
 * `counted`, that review differs from the one the run posted.
 *
 * It also counts the decisions of both deciders and compares them, so that
 * the effect of a model, an effort or a role prompt on the decisions can be
 * measured over the same findings. The launch that gave the recorded
 * decisions also gives the settings of the replay, and what the new decider
 * is asked comes only from the run before its decisions. A run that
 * recorded none, or some that this engine cannot read, still replays, and
 * its facts say why nothing is compared. So does a run whose recorded
 * prompt cannot be read, since only the comparison needs it.
 *
 * A measurement tool, not part of a review: it reads a copy of the
 * recorded ledger and never writes to the recorded checkpoint, records its
 * own workers in a checkpoint of its own under the output directory, and
 * calls real models when given a real runtime.
 */
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { decisionsVersionOf } from '../checkpoint/answer-state.ts';
import { EvidenceError, InvalidHistoryError } from '../checkpoint/errors.ts';
import type { CarriedEntry, Effort, FoldedDecision, RecordedDecision, RecordedDecisionV3, RecordedDecisionV4, ScopeState, Spend, WorkerLaunch } from '../checkpoint/events.ts';
import { applyEvent, firstUnknownEvent, foldRun, type DecodedEvent, type RunState } from '../checkpoint/fold.ts';
import { Ledger, ledgerFileName } from '../checkpoint/ledger.ts';
import { locateCheckpoint } from '../checkpoint/locate.ts';
import { changeReadingOf } from '../checkpoint/review-fold.ts';
import { conventionsKnown } from '../checkpoint/survey-state.ts';
import type { EvidenceStore } from '../evidence/store.ts';
import { briefOf } from '../review/brief.ts';
import { parseUnitLabel, unitLabel } from '../review/labels.ts';
import { listed } from '../review/markdown.ts';
import { deciderFindings, matchedDecisions, recordedDecisions } from '../review/phases.ts';
import { composeWorkerPrompt, scopeBlock } from '../review/prompts.ts';
import { machineContextOf } from '../review/public-text.ts';
import { dryRunLines } from '../review/publish.ts';
import { pullRequestForm } from '../review/pull-request-form.ts';
import { capturedFiles } from '../review/patch-files.ts';
import { addedLinesOf, individualValues, placeFindings } from '../review/pull-request-view.ts';
import { checkDecisions, deciderOutputSchemaFor, type DeciderOutput, type DeciderOutputV2 } from '../review/schemas.ts';
import { settledWorkers, spendOf } from '../review/spend.ts';
import { rankedFindings, type ReportFinding } from '../review/state.ts';
import { deciderTask } from '../review/tasks.ts';
import { singleUnitKey } from '../review/vocabulary.ts';
import type { RuntimeRegistry } from '../runtime/registry.ts';
import { defaultRuntimes } from '../runtime/runtimes.ts';
import { attemptRecord, maxReplayAttempts, promptFileName, runAttempts, type AttemptRecord, type LaunchOptions } from './attempts.ts';
import { sameAsRecorded, sameAsRecordedLine, type SameAsRecorded } from './comparison.ts';
import { compareDecisions, decisionFacts, effectsNotRead, readFindings, renderDecisionComparison, type DecisionComparison, type DecisionFacts, type ReadFinding } from './decision-facts.ts';
import { ReplayRefusedError } from './errors.ts';
import { atDecisions, foldPrefix, foldThroughDecisions } from './fold-prefix.ts';
import { snapshotLedger } from './ledger-copy.ts';
import { recordedEvidence, refuseInsideCheckpoint, replayPlaces } from './places.ts';
import { replayedLaunch } from './recorded.ts';
import { makeFoldedReplayTrees, replayRelatedScope } from './related.ts';
import { writeWhole } from './run.ts';
import { logToolsPath, replayedRole, runsOnWords, settingsFacts, settingsNamed, type ReplayedSettingsFacts } from './settings.ts';

/** The file of the output directory that holds what the gate's metrics read. */
export const factsFileName = 'facts.json';

/** The file of the output directory that holds the accepted decisions, as the fold holds them. */
export const decisionsFileName = 'decisions.json';

/** The file of the output directory that holds the review as `publish --dry-run` prints it for a run with no value of the settings of the minor findings. */
export const reviewFileName = 'review.md';

/** The file of the output directory that holds the comparison with the recorded decisions, for a person. */
export const comparisonFileName = 'comparison.md';

/** The role and the unit the replayed decider runs as, those of the decision phase. */
const role = 'decider';
const unitKey = singleUnitKey('decision');

/** The events of one run of a ledger, read from a copy. */
export interface RecordedRun {
  readonly runId: string;
  readonly events: readonly DecodedEvent[];
}

/**
 * The events of the run of `root` whose id is or starts with `run`, read
 * from a snapshot of the ledger in a temporary directory, which is removed
 * after: opening a ledger sets its journal mode, which writes. The runs are
 * listed by id with no fold, since a run of the first gate holds a
 * `decisions.recorded@2` of a shape this engine refuses.
 */
export function readRecordedRun(root: string, run: string): RecordedRun {
  const ledger = join(root, ledgerFileName);
  // Opening a ledger creates one where none is, so a mistyped path would read as a checkpoint with no run.
  if (!existsSync(ledger)) throw new ReplayRefusedError(`${root} holds no ${ledgerFileName}; --checkpoint names a deep-review-checkpoint directory`);
  const copy = mkdtempSync(join(tmpdir(), 'deep-review-replay-decider-'));
  try {
    snapshotLedger(ledger, copy);
    const copied = Ledger.open(copy);
    try {
      const ids = copied.listRuns().map((listed) => listed.id);
      const matching = ids.filter((id) => id.startsWith(run));
      if (matching.length !== 1) throw new ReplayRefusedError(`--run ${run} names ${matching.length === 0 ? 'no run' : `${String(matching.length)} runs`} of ${root}; it holds ${ids.join(', ')}`);
      const runId = matching[0]!;
      return { runId, events: copied.events(runId).map((row) => ({ ...row, payload: JSON.parse(row.payload) as unknown })) };
    } finally {
      copied.close();
    }
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
}

/**
 * The events of a run before its decision phase records anything: every
 * event before its first `decisions.recorded`, or before the first finish
 * of its decision phase when that comes first, as for a phase blocked
 * before any answer passed. The decider's own launches before the cut are
 * kept, and fold as workers of the run; their answers are not read.
 */
export function beforeDecisions(events: readonly DecodedEvent[]): DecodedEvent[] {
  const end = events.findIndex((event) => event.kind === 'decisions.recorded' || (event.kind === 'phase.finished' && (event.payload as { readonly phase?: unknown }).phase === 'decision'));
  return end === -1 ? [...events] : events.slice(0, end);
}

/** The run folded up to its decision, refused when it holds an event this engine cannot read there, or when its decision phase is not running at the cut, as for a run that never reached it. */
export function foldBeforeDecisions(run: RecordedRun): RunState {
  const prefix = beforeDecisions(run.events);
  const unknown = firstUnknownEvent(prefix);
  if (unknown !== null) throw new ReplayRefusedError(`Run ${run.runId} holds ${unknown.kind}@${String(unknown.version)} at sequence ${String(unknown.sequence)}, written by engine ${unknown.engine}, before its decisions, which this engine cannot read`);
  const state = foldRun(prefix);
  const decision = state.review?.phases.decision.status ?? null;
  if (decision !== 'running') throw new ReplayRefusedError(`Run ${run.runId} never reached the decision phase${decision === null ? ', since it is no review' : `: the phase is ${decision}`}, so it has no decider to replay`);
  return state;
}

/** The scope block the decision phase's worker receives (`scopeBlockFor` of the controller): the conventions the survey recorded, the related trees at the replay's directories under `output`, the triage's account of the change, and the patch. */
function scopeBlockOf(state: RunState, scope: ScopeState, tree: string, evidence: EvidenceStore, output: string): string {
  const review = state.review!;
  const conventions = conventionsKnown(review.survey);
  // A run with the decision step is surveyed, so its conventions never predate the survey.
  if (conventions.status === 'predates-survey') throw new Error(`Run ${state.id} has a decision phase and predates the survey`);
  return scopeBlock({ worktree: tree, scope, evidence, conventions, change: changeReadingOf(review.change), related: replayRelatedScope(review.related, output, state.id) });
}

/**
 * The decisions an answer gives, or the refusal of the decision phase's
 * check (`contributionEvent`). In a run that carried earlier judgments,
 * each decision gets its match (R23 of what a review asks).
 */
function decisionsOf(answer: unknown, findings: readonly ReportFinding[], carried: readonly CarriedEntry[]): readonly (RecordedDecisionV3 | RecordedDecisionV4)[] {
  const output = answer as DeciderOutput | DeciderOutputV2;
  checkDecisions(output, findings.map((entry) => entry.choices), carried);
  return decisionsVersionOf({ carried }) === 3 ? recordedDecisions(output, findings) : matchedDecisions(output, findings, carried);
}

/** The run with the decisions recorded after its prefix, through the fold's own rules, as the decision phase would record them for the worker that gave them, with the findings on a line the change added (R7 of the origin of a finding): version 4, with the match of each, in a run that carried earlier judgments (R23 of what a review asks), else version 3. */
export function withDecisions(state: RunState, workerId: string, decisions: readonly (RecordedDecisionV3 | RecordedDecisionV4)[], addedLines: readonly string[], engine: string): RunState {
  const version = decisionsVersionOf({ carried: state.review?.carried ?? null });
  const event: DecodedEvent = { sequence: state.lastSequence + 1, runId: state.id, kind: 'decisions.recorded', version, payload: { workerId, decisions, addedLines }, recordedAt: new Date().toISOString(), engine };
  return applyEvent(state, event);
}

/** A choice a candidate's verifier left to the author. */
interface VerifierChoice {
  readonly candidate: string;
  readonly choice: string;
}

/** What the gate's metrics read of a decided run (M1 to M3 of the settled choice). */
export interface DeciderFacts {
  /** What needs a person, split as R4 has it: the questions and the fixes that depart from a written rule. */
  readonly needsAPerson: {
    readonly questions: readonly { readonly finding: number; readonly id: string; readonly question: string }[];
    readonly departures: readonly { readonly finding: number; readonly id: string; readonly rule: string }[];
  };
  /** Each decision of `fix` with its approach, which M2 reads by hand for one that edits nothing. */
  readonly fixes: readonly { readonly finding: number; readonly id: string; readonly approach: string; readonly departure: boolean }[];
  /** The findings whose primary candidate is on a line the change added, which `decisions.json` does not hold (R7, M4 of the origin of a finding). */
  readonly addedLines: readonly string[];
  /** Each finding a candidate's verifier named a choice for, with its decision, its settled choices and each such choice no settled choice names the candidate of (M3). */
  readonly choices: readonly {
    readonly finding: number;
    readonly id: string;
    readonly decision: RecordedDecision['decision'];
    readonly leave: string | null;
    readonly departure: boolean;
    readonly verifiers: readonly VerifierChoice[];
    readonly settled: RecordedDecision['settled'];
    readonly unanswered: readonly VerifierChoice[];
  }[];
}

/** The facts of a run whose decisions are recorded. */
export function deciderFacts(state: RunState): DeciderFacts {
  const review = state.review!;
  const brief = briefOf(state);
  const numberOf = (id: string): number => brief.numbers.get(id)!;
  const decided = new Map((review.decisions ?? []).map((decision) => [decision.id, decision]));
  return {
    needsAPerson: {
      questions: brief.questions.map(({ finding, id, question }) => ({ finding, id, question })),
      departures: brief.departures.map(({ finding, id, rule }) => ({ finding, id, rule })),
    },
    fixes: (review.decisions ?? []).flatMap((decision) => (decision.decision === 'fix' ? [{ finding: numberOf(decision.id), id: decision.id, approach: decision.fix.approach, departure: decision.departure !== null }] : [])),
    addedLines: review.addedLines,
    choices: rankedFindings(review).flatMap((entry) => {
      const verifiers = entry.choices.flatMap(({ id, choice }) => (choice === null ? [] : [{ candidate: id, choice }]));
      const decision = decided.get(entry.finding.id);
      if (verifiers.length === 0 || decision === undefined) return [];
      const named = new Set(decision.settled.flatMap((settled) => settled.for));
      return [{
        finding: numberOf(entry.finding.id),
        id: entry.finding.id,
        decision: decision.decision,
        leave: decision.leave?.reason ?? null,
        departure: decision.departure !== null,
        verifiers,
        settled: decision.settled,
        unanswered: verifiers.filter((verifier) => !named.has(verifier.candidate)),
      }];
    }),
  };
}

/**
 * The lines `publish --dry-run` prints for a decided run of a pull request
 * that records no value of the settings of the minor findings, with no
 * writer's answer: each finding is placed with `individual`, and the
 * review has the form `report`, so for a run that recorded `listed`,
 * `counted` or the form `requests` the lines differ from what
 * `publish --dry-run` prints for it.
 */
function renderedReview(state: RunState, scope: ScopeState, context: { readonly root: string; readonly tree: string; readonly evidence: EvidenceStore; readonly engine: string; readonly environment: NodeJS.ProcessEnv; readonly platform: NodeJS.Platform }): string[] {
  // A replay places each finding as a run with no value of the settings of the minor findings (R3 of the minor findings in the posted review).
  const places = placeFindings(state.review!, capturedFiles(scope, context.evidence), individualValues, 'report');
  const form = pullRequestForm({
    state,
    // A replay decides a copy of the run again and runs no fix pass.
    fixPass: 'to-come',
    answer: null,
    places,
    machine: machineContextOf({ worktree: state.worktree, checkpoint: context.root, gitCommon: locateCheckpoint(context.tree).commonDir, engine: join(import.meta.dirname, '..'), workers: state.workers, environment: context.environment, platform: context.platform }),
    engine: context.engine,
    serial: state.publications.length + 1,
    // A replay reads no GitHub, so its review gives no approval decision.
    approval: null,
  });
  return dryRunLines(state, places, { form: 'report', review: form }, []);
}

/** Whether a launch is one of the decision phase's decider. */
function isDecider(launch: WorkerLaunch): boolean {
  const unit = parseUnitLabel(launch.label);
  return unit?.role === role && unit.phase === 'decision';
}

/** The deciders the run launched, in order. */
const deciderLaunches = (state: RunState): WorkerLaunch[] => Object.values(state.workers).map((worker) => worker.launch).filter(isDecider);

/**
 * What the run recorded of its own decider: the launch that gave its
 * decisions, or its last one when it recorded none that this engine can
 * read, and the decisions or why there are none.
 */
interface RecordedDecider {
  /** Null for a run that launched no decider, which has no decisions and no spend either. */
  readonly launch: WorkerLaunch | null;
  /** Every decider the run launched up to its decisions, or in the whole run when it recorded none, in order. */
  readonly launches: readonly WorkerLaunch[];
  readonly spend: Spend | null;
  readonly decisions: readonly FoldedDecision[] | null;
  readonly noDecisions: string | null;
}

/**
 * The decider of `run`, read with its decisions. `state` is the run before
 * its decisions, and the question of the replay comes from it alone. What
 * is read here gives the launch whose settings the replay takes, and the
 * decisions it is compared with, so decisions that this engine cannot read
 * are a reason in the facts and not a refusal.
 */
function recordedDecider(run: RecordedRun, state: RunState, runtimes: RuntimeRegistry): RecordedDecider {
  const { state: read, answeredBy, noDecisions } = readDeciders(run, state);
  const launches = deciderLaunches(read);
  const launch = (answeredBy === null ? launches.at(-1) : launches.find(({ workerId }) => workerId === answeredBy)) ?? null;
  return {
    launch,
    launches,
    spend: launch === null ? null : spendOf(settledWorkers(read).filter((worker) => isDecider(worker.launch)), runtimes.get(launch.runtime)),
    decisions: read.review!.decisions,
    noDecisions,
  };
}

/** The part of a run that its deciders are read from, which holds decisions only when this engine reads them and one of these deciders gave them. */
interface DecidersRead {
  readonly state: RunState;
  /** The decider that gave the decisions, or null when `state` holds none. */
  readonly answeredBy: string | null;
  /** Why `state` holds no decisions, or null when it holds them. */
  readonly noDecisions: string | null;
}

/**
 * The longest part of the run that holds its deciders and that this engine
 * can read: up to the decisions it recorded, which can follow a blocked
 * decision phase, or without them when they cannot be read or none of its
 * deciders gave them, or all of a run that recorded none. When that part
 * cannot be read either, it is `state`, which ends where the decision phase
 * first finished, and the reason says that later deciders are not counted.
 */
function readDeciders(run: RecordedRun, state: RunState): DecidersRead {
  const decided = foldOrReason(() => foldThroughDecisions(run));
  let noDecisions = decided.reason ?? `Run ${run.runId} recorded no decisions`;
  if (decided.state !== null) {
    const answeredBy = decided.state.review!.units.decision[unitKey]!.answeredBy!;
    if (deciderLaunches(decided.state).some(({ workerId }) => workerId === answeredBy)) return { state: decided.state, answeredBy, noDecisions: null };
    noDecisions = `Run ${run.runId} recorded decisions of worker ${answeredBy}, which is none of its deciders`;
  }
  const decisionsAt = run.events.findIndex((event) => event.kind === 'decisions.recorded');
  const undecided = foldOrReason(() => (decisionsAt === -1 ? foldPrefix(run, run.events, 'after its decision phase first finished') : foldPrefix(run, run.events.slice(0, decisionsAt), atDecisions)));
  if (undecided.state !== null) return { state: undecided.state, answeredBy: null, noDecisions };
  // An event before the decisions refuses both parts with the same words.
  const reasons = [...new Set([noDecisions, undecided.reason])].join('. ');
  return { state, answeredBy: null, noDecisions: `${reasons}. Only the deciders launched before the decision phase first finished are counted` };
}

/** What `fold` gives of a run, or why this engine cannot read it. */
function foldOrReason<State extends RunState | null>(fold: () => State): { readonly state: State; readonly reason: null } | { readonly state: null; readonly reason: string } {
  try {
    return { state: fold(), reason: null };
  } catch (error) {
    if (error instanceof ReplayRefusedError || error instanceof InvalidHistoryError) return { state: null, reason: error.message };
    throw error;
  }
}

/** What the prompts that the recorded deciders were sent say of the replay. */
interface RecordedPrompts {
  /** Null when `notCompared` says why, and for a run that launched no decider. */
  readonly same: SameAsRecorded | null;
  /** Whether the decider whose launch the replay takes was told of a refusal; null when `notCompared` says why. */
  readonly toldOfRefusal: boolean | null;
  readonly notCompared: string | null;
}

/**
 * The prompt of the replay compared, by `compare`, with that of the decider
 * of `own`, or of an earlier one when that prompt tells of a refusal. Only
 * the comparison needs these prompts and the frozen files read for it, so
 * one that is missing or damaged is a reason in the facts and not a
 * refusal. What the prompt of the replay itself needs is read before.
 */
function readRecordedPrompts(own: RecordedDecider, evidence: EvidenceStore, compare: (recorded: WorkerLaunch) => SameAsRecorded): RecordedPrompts {
  if (own.launch === null) return { same: null, toldOfRefusal: false, notCompared: null };
  try {
    const compared = replayedLaunch(own.launches, own.launch.workerId, (launch) => evidence.read(launch.prompt).toString('utf8'))!;
    return { same: compare(compared), toldOfRefusal: compared.workerId !== own.launch.workerId, notCompared: null };
  } catch (error) {
    if (error instanceof EvidenceError || error instanceof ReplayRefusedError) return { same: null, toldOfRefusal: null, notCompared: error.message };
    throw error;
  }
}

/** What `facts.json` holds with and without an accepted answer: what the replay ran with, the recorded decisions counted, and the launches. */
interface DeciderReplayCommonFacts extends ReplayedSettingsFacts {
  /** Null for a run that launched no decider, which has no prompt to compare, and when `recorded.promptNotCompared` says why it is not known. The task is compared as the first attempt gets it, with the prompt of a recorded decider that was told of no refusal. */
  readonly sameAsRecorded: SameAsRecorded | null;
  /** The findings whose reason does not give exactly one effect, with what it names. */
  readonly effectsNotRead: readonly ReadFinding[];
  /** The recorded decider and its decisions, which are null with the reason in `noDecisions` when this engine reads none. The fields of the worker and the spend are null for a run that launched no decider. */
  readonly recorded: { readonly [Field in 'workerId' | 'runtime' | 'model' | 'effort']: WorkerLaunch[Field] | null } & {
    /** Whether it was also told what the check refused an earlier answer for; null when `promptNotCompared` says why it is not known. */
    readonly toldOfRefusal: boolean | null;
    /** Why the prompt of the replay could not be compared with the recorded one, as for a frozen file that is missing; null when it was compared, and for a run that launched no decider. */
    readonly promptNotCompared: string | null;
    /** What every decider of the run spent; when `noDecisions` says that this engine cannot read the later ones, what those before them spent. */
    readonly spend: Spend | null;
    readonly decisions: DecisionFacts | null;
    readonly noDecisions: string | null;
  };
  /** The launches in order; none when the task was only printed. */
  readonly attempts: readonly AttemptRecord[];
}

/** The facts of a replay with an accepted answer, which also hold what the gate's metrics read. */
interface AcceptedReplayFacts extends DeciderReplayCommonFacts, DeciderFacts {
  readonly accepted: true;
  /** What the decider ran with in a sentence. */
  readonly roleNote: string;
  /** What the launches spent together. */
  readonly spend: Spend;
  /** The facts of the accepted decisions. */
  readonly replayed: DecisionFacts;
  /** How the accepted decisions differ from the recorded ones; null when this engine reads no decisions of the run. */
  readonly comparison: DecisionComparison | null;
}

/** The facts of a replay with no accepted answer, or of one that only printed the task, which have no new decisions. */
interface UnacceptedReplayFacts extends DeciderReplayCommonFacts {
  readonly accepted: false;
  /** What the decider ran with in a sentence; absent when nothing was launched. */
  readonly roleNote?: string;
  /** What the launches spent together; null when nothing was launched. */
  readonly spend: Spend | null;
  readonly replayed: null;
  readonly comparison: null;
}

/** What `facts.json` holds: what the replay ran with, the decisions of both deciders counted and compared, and, for an accepted answer, what the gate's metrics read. */
export type DeciderReplayFacts = AcceptedReplayFacts | UnacceptedReplayFacts;

/** The facts of the decisions of a decider in one line of the log. */
function factsLine({ findings, decisions, byEffect, effectNone: { findings: none, fixed, withoutRejected } }: DecisionFacts): string {
  const notRead = Object.values(byEffect.notRead).reduce((total, count) => total + count, 0);
  return `${String(findings)} findings, ${Object.entries(decisions).map(([kind, count]) => `${String(count)} ${kind}`).join(', ')}; a fix for ${String(fixed)} of the ${String(none)} with the effect none, ${String(withoutRejected.count)} of these with no rejected alternative${notRead === 0 ? '' : `; the effect of ${String(notRead)} is not read`}`;
}

/** What the replay reads and where it writes, what its launches read, and the two settings that a measurement varies. */
export interface DeciderReplayOptions extends LaunchOptions {
  /** The `deep-review-checkpoint` directory that holds the recorded run. Only a copy of its ledger is read, and its evidence. */
  readonly checkpoint: string;
  /** The id of the run, or the start of it. */
  readonly run: string;
  /** A checkout of the repository at the commit the run reviewed, holding no change: where the decider runs. */
  readonly tree: string;
  /** A directory that is absent or empty, outside the tree and the recorded checkpoint, for the replay's files and its own checkpoint. */
  readonly output: string;
  readonly runtime: string;
  /**
   * The roles directory whose decider prompt the replay runs with, in place
   * of the one the run pinned. Its policy gives the launch settings only on
   * another runtime than the run's decider ran on, or for a run that
   * recorded no decider launch; otherwise the recorded launch's are kept.
   */
  readonly rolesRoot: string;
  /** The model to run; by default the recorded decider's on its runtime, and the policy's of `rolesRoot` on another. */
  readonly model?: string | undefined;
  /** The effort to run at; by default taken as the model is. */
  readonly effort?: Effort | undefined;
  /** Write the first attempt's prompt and the facts of the recorded decisions, and launch nothing. */
  readonly printTask?: boolean;
  /** The engine version the replay's own checkpoint and the rendered review name. */
  readonly engine: string;
  readonly runtimes?: RuntimeRegistry;
  readonly platform?: NodeJS.Platform;
}

export interface DeciderReplayOutcome {
  readonly runId: string;
  /** The launches in order; none when the task was only printed. */
  readonly attempts: readonly AttemptRecord[];
  /** The accepted decisions in the ranking's order, each with its origin, or null when no answer was accepted or nothing was launched. */
  readonly decisions: readonly FoldedDecision[] | null;
  /** The path of the review written, or null when none was: no answer was accepted, nothing was launched, or the run reviewed no pull request. */
  readonly review: string | null;
  /** The path of the comparison written, or null when none was: no answer was accepted, nothing was launched, or this engine reads no decisions of the run. */
  readonly comparison: string | null;
}

/**
 * Replay the decider of a recorded run. In order: read the run up to its
 * decision and refuse one that never reached it; refuse a checkpoint
 * without the files that the run froze; refuse a tree that is not the
 * reviewed commit, unchanged, and an output directory that is inside it,
 * holds anything, or is inside the recorded checkpoint, which is only read;
 * build the first attempt's prompt with the roles given; then, unless only
 * printing the task, launch up to `maxReplayAttempts` deciders, the second
 * told what the check refused the first for, and from an accepted answer
 * write the decisions, the review and the comparison with the recorded
 * decisions. The facts are written in each case: with no accepted answer
 * they hold the recorded decisions alone. Each prompt and answer is written
 * as it is made.
 */
export async function replayDecider(options: DeciderReplayOptions): Promise<DeciderReplayOutcome> {
  const { log } = options;
  const platform = options.platform ?? process.platform;
  const root = resolve(options.checkpoint);
  const recorded = readRecordedRun(root, options.run);
  const state = foldBeforeDecisions(recorded);
  const scope = state.scope!;
  const evidence = recordedEvidence(root, state.id);

  const { tree, output } = replayPlaces(state, options, 'where the decider would read the replay\'s files and they would read as changes to the tree; give it an output directory outside the tree');
  refuseInsideCheckpoint(root, output);

  const runtimes = options.runtimes ?? defaultRuntimes();
  const adapter = runtimes.get(options.runtime);
  // The run's own decider, whose settings the replay takes and whose decisions it is compared with.
  const own = recordedDecider(recorded, state, runtimes);
  const { assembled, settings } = replayedRole({ rolesRoot: options.rolesRoot, platform, role, adapter, state, recorded: own.launch, model: options.model, effort: options.effort });
  const named = settingsNamed(options);
  const findings = rankedFindings(state.review!);
  const block = scopeBlockOf(state, scope, tree, evidence, output);
  const taskOf = (refused: readonly string[]): string => deciderTask(deciderFindings(state.review!), refused, state.review!.carried ?? []);
  const promptOf = (refused: readonly string[]): string => composeWorkerPrompt(assembled.prompt, { role, phase: 'decision', unitKey, task: taskOf(refused) }, block);
  const firstPrompt = promptOf([]);
  const { same, toldOfRefusal, notCompared } = readRecordedPrompts(own, evidence, (launch) => sameAsRecorded({ prompt: firstPrompt, task: taskOf([]), scopeBlock: block, recorded: launch, state, evidence, tree, output }));
  const read = readFindings(findings.map((entry) => entry.finding));
  // The facts when nothing was launched, as the printed task writes them; a launch overrides what it gives.
  const facts: UnacceptedReplayFacts = {
    ...settingsFacts(state.id, adapter.name, settings, named, options.rolesRoot),
    sameAsRecorded: same,
    effectsNotRead: effectsNotRead(read),
    recorded: {
      workerId: own.launch?.workerId ?? null,
      runtime: own.launch?.runtime ?? null,
      model: own.launch?.model ?? null,
      effort: own.launch?.effort ?? null,
      toldOfRefusal,
      promptNotCompared: notCompared,
      spend: own.spend,
      decisions: own.decisions === null ? null : decisionFacts(read, own.decisions),
      noDecisions: own.noDecisions,
    },
    attempts: [],
    accepted: false,
    spend: null,
    replayed: null,
    comparison: null,
  };

  // Why the settings are the policy's, which the log and `roleNote` both say.
  const noLaunchReason = 'since the run recorded no decider launch on this runtime';
  log(`replaying the decider of run ${state.id}: ${String(findings.length)} findings, read up to sequence ${String(state.lastSequence)}, before the decision phase recorded anything`);
  log(`the decider runs with this engine and the roles in ${options.rolesRoot}, not the roles the run pinned, on ${runsOnWords(adapter.name, settings, named)}, ${named.length === 0 ? '' : 'with the other settings '}${settings.from === 'recorded' ? 'as the run\'s decider ran' : `as the roles' policy has it, ${noLaunchReason}`}`);
  logToolsPath(settings, log);
  // Null for a run that launched no decider, which has no decisions to compare either.
  const comparedPrompt = notCompared === null ? same : { notCompared };
  if (comparedPrompt !== null) log(sameAsRecordedLine(options.rolesRoot, comparedPrompt));
  const { decisions: recordedDecisions, noDecisions } = facts.recorded;
  log(recordedDecisions === null ? `no recorded decisions are compared: ${noDecisions!}` : `the recorded decisions, by ${own.launch!.runtime} ${own.launch!.model} at effort ${own.launch!.effort}: ${factsLine(recordedDecisions)}`);
  await makeFoldedReplayTrees({ state, scope, recordedRoot: root, output, tree, rolesRoot: options.rolesRoot, adapter, environment: options.environment ?? process.env, platform, log });
  const write = (name: string, text: string): string => {
    const path = join(output, name);
    writeWhole(path, text);
    return path;
  };
  const writeFacts = (written: DeciderReplayFacts): void => {
    write(factsFileName, `${JSON.stringify(written, null, 2)}\n`);
  };

  if (options.printTask === true) {
    const path = write(promptFileName(1), firstPrompt);
    writeFacts(facts);
    log(`print task: the prompt of the first attempt, ${String(Buffer.byteLength(firstPrompt, 'utf8'))} bytes, at ${path}; nothing was launched`);
    return { runId: state.id, attempts: [], decisions: null, review: null, comparison: null };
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
    label: unitLabel(role, 'decision', unitKey),
    outputSchema: deciderOutputSchemaFor(state.review!.carried),
    // The task of a second decider names what the check refused the first for (R9 of the settled choice).
    promptOf,
    check: (answer) => decisionsOf(answer, findings, state.review!.carried ?? []),
    write,
  });
  const attempts = launched.map(attemptRecord);

  const launchedFacts = {
    ...facts,
    roleNote: `The decider ran with the role prompt above and this engine, not with the roles the run pinned, and with ${named.length === 0 ? 'the model, effort, timeout and budget' : `the ${listed(named)} that the flags named and the other settings`} of ${settings.from === 'recorded' ? 'the recorded decider\'s launch' : `the roles' policy, ${noLaunchReason}`}.`,
    attempts,
    spend,
  } satisfies UnacceptedReplayFacts;
  if (accepted === null) {
    writeFacts(launchedFacts);
    log(`no answer was accepted in ${String(maxReplayAttempts)} attempts, so nothing is rendered`);
    return { runId: state.id, attempts, decisions: null, review: null, comparison: null };
  }
  const decided = withDecisions(state, accepted.workerId, accepted.value, addedLinesOf(state.review!, capturedFiles(scope, evidence)), options.engine);
  const decisions = decided.review!.decisions!;
  write(decisionsFileName, `${JSON.stringify(decisions, null, 2)}\n`);
  let review: string | null = null;
  if (scope.pullRequest === null) log(`run ${state.id} reviewed no pull request, so there is no review to render`);
  else review = write(reviewFileName, `${renderedReview(decided, scope, { root, tree, evidence, engine: options.engine, environment: options.environment ?? process.env, platform }).join('\n')}\n`);
  const replayed = decisionFacts(read, decisions);
  log(`the replayed decisions: ${factsLine(replayed)}`);
  const comparison = own.decisions === null ? null : compareDecisions(read, own.decisions, decisions);
  writeFacts({ ...launchedFacts, accepted: true, replayed, comparison, ...deciderFacts(decided) });
  const comparisonPath = comparison === null ? null : write(comparisonFileName, renderDecisionComparison(
    state.id,
    { runtime: own.launch!.runtime, model: own.launch!.model, effort: own.launch!.effort, facts: recordedDecisions!, spend: own.spend!, toldOfRefusal },
    { runtime: facts.runtime, model: facts.model, effort: facts.effort, facts: replayed, spend, toldOfRefusal: attempts.some(({ outcome }) => outcome === 'refused') },
    comparison,
    read,
    comparedPrompt!,
  ));
  return { runId: state.id, attempts, decisions, review, comparison: comparisonPath };
}
