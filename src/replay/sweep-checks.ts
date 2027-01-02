/**
 * The deduplication and the verification that follow a sweep in a
 * review, for the candidates of a replayed one. The planner of the
 * engine decides each step, so the units, the attempts of each and what
 * follows a failure are those of a review. What a worker answers is
 * checked and folded as in a review too, but in memory. The workers
 * alone are recorded, in the checkpoint of the replay.
 */
import { join, resolve } from 'node:path';
import { Checkpoint, type NewEvent } from '../checkpoint/checkpoint.ts';
import type { Spend, WorkerLaunch, WorktreeCheckV9 } from '../checkpoint/events.ts';
import type { RunState } from '../checkpoint/fold.ts';
import type { EvidenceStore } from '../evidence/store.ts';
import { noCheckSettings } from '../review/checks/discover.ts';
import { foldedWith } from '../review/claim-events.ts';
import { driftList } from '../review/controller.ts';
import { drifted, findDrift, phaseCheck, worktreeChecked } from '../review/drift.ts';
import { structuralCheckPrefix } from '../review/errors.ts';
import { writtenVersion } from '../review/event-versions.ts';
import { parseUnitLabel, unitLabel } from '../review/labels.ts';
import { contributionOf, taskFor, unitOutputSchema, type ContributionContext } from '../review/phases.ts';
import { composeWorkerPrompt } from '../review/prompts.ts';
import { settledWorkers, spendOf } from '../review/spend.ts';
import { nextStep, type Live, type Unit } from '../review/steps.ts';
import { rawMatch } from '../review/tree.ts';
import { unitName, type Phase } from '../review/vocabulary.ts';
import type { AssembledRole } from '../roles/assemble.ts';
import type { RuntimeAdapter } from '../runtime/adapter.ts';
import type { WorkerReceipt } from '../runtime/launcher.ts';
import type { RuntimeRegistry } from '../runtime/registry.ts';
import { attemptLine, attemptRecord, launchReplayWorker, type AttemptRecord, type Checked, type LaunchOptions } from './attempts.ts';
import { recordedEvidence } from './places.ts';
import { replayCheckpointDirectoryName, treeDifferences } from './run.ts';
import type { ReplaySettings } from './settings.ts';

/** The roles that check the candidates of a sweep. */
export const checkerRoles = ['deduplication', 'verifier'] as const;
export type CheckerRole = (typeof checkerRoles)[number];

/** The phases that check them, which run after the sweep and before the merge. */
const checkPhases: readonly Phase[] = ['sweep-deduplication', 'sweep-verification'];

/** Whether a launch is one of a worker that checked the candidates of a sweep. */
export function isSweepCheck(launch: WorkerLaunch): boolean {
  const unit = parseUnitLabel(launch.label);
  return unit !== null && checkPhases.includes(unit.phase);
}

/** A checker as the roles assemble it, and what it is launched with. */
export interface Checker {
  readonly assembled: AssembledRole;
  readonly settings: ReplaySettings;
}

/** What the checks of a sweep run with. */
export interface SweepChecksInput {
  /** What the launches read, and the checkpoint of the recorded run, whose store holds the bytes that the run expects of each file. */
  readonly options: LaunchOptions & { readonly checkpoint: string };
  readonly runtimes: RuntimeRegistry;
  readonly adapter: RuntimeAdapter;
  readonly platform: NodeJS.Platform;
  readonly checkers: Readonly<Record<CheckerRole, Checker>>;
  /** The run with the candidates of the replayed sweep recorded, its sweep still running. */
  readonly state: RunState;
  readonly tree: string;
  readonly output: string;
  /** The scope block of the sweep, which is that of these workers too. */
  readonly scopeBlock: string;
  /** Write a file of the output directory. */
  readonly write: (name: string, text: string) => void;
}

/** One worker that checked candidates: an attempt of its unit, which its key names, such as `sweep-verification:g1`. An answer that was set aside on a changed tree counts as refused. */
export interface CheckAttempt extends AttemptRecord {
  readonly unit: string;
}

/** What the checks gave, up to their end or to where they stopped. */
export interface SweepChecks {
  /** The run as the checks left it, each candidate with what became of it. */
  readonly state: RunState;
  /** The launches with what became of each, also one that failed and one whose answer was refused, set aside or could not be taken. */
  readonly attempts: readonly CheckAttempt[];
  /** What the workers in the checkpoint of the replay spent together, or null when none ran. */
  readonly spend: Spend | null;
  /** Why the checks stopped before their end, as a review would stop or with the message of `failure`, or null. */
  readonly stopped: string | null;
  /** The error that ended the checks and is no failure of a worker, or null. The caller throws it once it has written what the checks gave. */
  readonly failure: { readonly error: unknown } | null;
}

/** The files of the output directory with the prompt and the answer of a checker's attempt. */
export const checkFileNames = (unit: Pick<Unit, 'phase' | 'key'>, attempt: number): { readonly prompt: string; readonly answer: string } => {
  const name = `${unit.phase}${unit.key === unit.phase ? '' : `-${unit.key}`}-attempt-${String(attempt)}`;
  return { prompt: `${name}-prompt.md`, answer: `${name}-answer.json` };
};

/** What recording the answer of a worker that only reads needs, such as the sweep and its checkers. */
export const readerContext = (state: RunState, worktree: string, evidence: EvidenceStore, log: (line: string) => void): ContributionContext => ({
  state,
  worktree,
  evidence,
  match: rawMatch,
  claims: null,
  log,
  survey: () => {
    throw new Error('A replay of a sweep runs no surveyor');
  },
  claimsLost: false,
});

/**
 * Check the candidates of a replayed sweep. The planner is asked for
 * the next step until it starts the phase after the verification, or
 * blocks as a review would. It blocks, for example, when the
 * deduplication failed twice, or when the tree is no longer the one
 * that the run reviewed. The worker of the sweep and each checker can
 * change the tree. So it is compared at the start of each phase and
 * before each answer is taken. The run budget of the recorded run does
 * not apply, since the replay is no part of that run.
 *
 * An error that is no failure of a worker, such as a preflight that
 * fails, ends the checks once the workers in flight have ended. It is
 * returned beside what the checks gave until then and not thrown. So no
 * verdict that a worker was paid for is lost.
 */
export async function checkSweep(input: SweepChecksInput): Promise<SweepChecks> {
  const { options, adapter, platform, tree, write } = input;
  const recorded = recordedEvidence(resolve(options.checkpoint), input.state.id, input.output);
  const replay = Checkpoint.open(join(input.output, replayCheckpointDirectoryName), { engine: options.engine });
  try {
    const run = replay.createRun({ worktree: tree });
    let state: RunState = input.state;
    const record = (...events: NewEvent[]): void => {
      state = foldedWith(state, events);
    };
    const recordTreeCheck = (payload: WorktreeCheckV9): void => {
      record({ kind: 'worktree.checked', version: writtenVersion('worktree.checked', [payload.phase], { moment: payload.moment }), payload });
    };
    const attempts: CheckAttempt[] = [];
    const inFlight = new Map<string, Promise<void>>();
    const errors: unknown[] = [];
    let spent: Spend | null = null;

    /** What changed in the tree when an answer of `phase` comes, or null. A change is recorded once for each attempt of the phase, and the planner then stops the phase. */
    const changeAtAnswer = (phase: Phase): string | null => {
      const { attempt } = state.review!.phases[phase];
      const known = state.review!.checks.find((treeCheck) => treeCheck.phase === phase && treeCheck.attempt === attempt && treeCheck.drifted);
      if (known !== undefined) return driftList(known);
      const found = findDrift(state, tree, rawMatch);
      if (!drifted(found)) return null;
      recordTreeCheck(worktreeChecked(state, tree, phase, attempt, 'answer', found).payload);
      return driftList(found);
    };

    /** Record what a worker gave, and say what became of it. An answer on a changed tree is set aside, as a review does it: nothing of it is recorded. */
    const settle = (unit: Unit, receipt: WorkerReceipt): Checked<null> => {
      const change = receipt.outcome === 'completed' ? changeAtAnswer(unit.phase) : null;
      if (change !== null) return { kind: 'refused', reason: `the answer was set aside, since the tree is no longer the one that the run reviewed: ${change}` };
      // A verdict that cites a run is checked against the scratch directory of its worker, which only the checkpoint of the replay records.
      const events = contributionOf(unit, receipt, readerContext({ ...state, workers: replay.fold(run.id).workers }, tree, replay.evidence, options.log));
      record(...events);
      const failure = events.find((event) => event.kind === 'attempt.failed')?.payload as { readonly reason: string } | undefined;
      if (failure === undefined) return { kind: 'accepted', value: null };
      // The event keeps the prefix of a structural check, by which the planner finds the faults to name to the next attempt. The record of an attempt gives the fault without it, as every replay does.
      return receipt.outcome === 'completed' ? { kind: 'refused', reason: failure.reason.slice(structuralCheckPrefix.length) } : { kind: 'failed', reason: failure.reason };
    };

    const check = async (unit: Unit): Promise<void> => {
      const { assembled, settings } = input.checkers[unit.role as CheckerRole];
      const review = state.review!;
      const attempt = (review.units[unit.phase][unit.key]?.failures.length ?? 0) + 1;
      const task = taskFor(unit, review, { readerScratch: adapter.capabilities.readOnlyScratch });
      const prompt = composeWorkerPrompt(assembled.prompt, { role: unit.role, phase: unit.phase, unitKey: unit.key, task }, input.scopeBlock);
      const files = checkFileNames(unit, attempt);
      write(files.prompt, prompt);
      const { receipt, spend } = await launchReplayWorker(replay, run.id, { options, runtimes: input.runtimes, adapter, platform, settings, state: input.state, label: unitLabel(unit.role, unit.phase, unit.key), prompt, outputSchema: unitOutputSchema(unit, review), shell: true });
      // Read here and not after an error, when a ledger that cannot be read would hide that first error.
      spent = spendOf(settledWorkers(replay.fold(run.id)), adapter);
      const keep = (checked: Checked<null>): void => {
        attempts.push({ unit: unitName(unit.phase, unit.key), ...attemptRecord({ attempt, workerId: receipt.workerId, checked, spend }) });
      };
      let checked: Checked<null>;
      try {
        if (receipt.output !== null) write(files.answer, `${JSON.stringify(receipt.output, null, 2)}\n`);
        checked = settle(unit, receipt);
      } catch (error) {
        keep({ kind: 'failed', reason: `its answer could not be taken: ${error instanceof Error ? error.message : String(error)}` });
        throw error;
      }
      keep(checked);
      options.log(`${unitName(unit.phase, unit.key)}, ${attemptLine(attempt, checked, spend)}`);
    };

    // The spend of `usd: null` is what keeps the run budget of the recorded run out of the replay. The planner compares only a spend that it is given.
    const live = (): Live => ({ running: new Set(inFlight.keys()), spend: { usd: null, charged: 0, lost: 0 }, evidencePath: (reference) => recorded.pathOf(reference), checkSettings: noCheckSettings, claimsLost: null });
    let stopped: string | null = null;
    let failure: SweepChecks['failure'] = null;
    try {
      for (let done = false; !done;) {
        if (errors.length > 0) throw errors[0];
        const step = nextStep(state.review!, live());
        switch (step.kind) {
          case 'start-phase':
            if (checkPhases.includes(step.phase)) record({ kind: 'phase.started', version: writtenVersion('phase.started', [step.phase]), payload: { phase: step.phase, attempt: step.attempt } });
            else done = true;
            break;
          case 'check-worktree':
            // The planner stops the phase when the tree differs here. The worker of the sweep or a checker of the phase before may have changed it.
            recordTreeCheck(phaseCheck(state, tree, step.phase, step.attempt, step.moment, rawMatch).payload);
            break;
          case 'plan-verification':
            record({ kind: 'verification.planned', version: 1, payload: { phase: step.phase, groups: step.groups } });
            break;
          case 'launch':
            for (const unit of step.units) {
              const name = unitName(unit.phase, unit.key);
              inFlight.set(name, check(unit).catch((error: unknown) => void errors.push(error)).finally(() => void inFlight.delete(name)));
            }
            break;
          case 'await':
            await Promise.race(inFlight.values());
            break;
          case 'degrade':
            for (const degradation of step.degradations) {
              if (degradation.kind !== 'group.unverified') throw new Error(`The checks of a sweep met ${degradation.kind}`);
              options.log(`group ${degradation.groupId} of the verification is unverified: ${degradation.reason}`);
              record({ kind: 'group.unverified', version: 1, payload: { phase: degradation.phase, groupId: degradation.groupId, reason: degradation.reason } });
            }
            break;
          case 'finish-phase':
            record({ kind: 'phase.finished', version: writtenVersion('phase.finished', [step.phase]), payload: { phase: step.phase, attempt: step.attempt, outcome: step.outcome, blocker: step.blocker } });
            break;
          case 'blocked':
            stopped = step.blocker.detail;
            done = true;
            break;
          default:
            throw new Error(`The checks of a sweep met the step ${step.kind}`);
        }
      }
      const changes = treeDifferences(input.state, tree);
      if (changes.length > 0) options.log(`after the checks, the tree is not as the run reviewed it: ${changes.join('; ')}`);
    } catch (error) {
      await Promise.all(inFlight.values());
      failure = { error };
      stopped = error instanceof Error ? error.message : String(error);
    }
    return { state, attempts, spend: spent, stopped, failure };
  } finally {
    replay.close();
  }
}
