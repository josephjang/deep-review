/**
 * What a recorded run holds that a verifier replay needs: each planned
 * verification group with its candidates, and the launch whose frozen
 * prompt a replay sends again.
 */
import type { WorkerLaunch } from '../checkpoint/events.ts';
import type { RunState } from '../checkpoint/fold.ts';
import type { CandidateState } from '../checkpoint/review-fold.ts';
import { unitLabel } from '../review/labels.ts';
import { groupCandidates } from '../review/phases.ts';
import { namesRefusal } from '../review/tasks.ts';
import { verificationPhases, type VerificationPhase } from '../review/vocabulary.ts';
import { ReplayRefusedError } from './errors.ts';

/** The role whose workers a verification phase launches. */
export const verifierRole = 'verifier';

/** One planned verification group of a recorded run. */
export interface RecordedGroup {
  readonly phase: VerificationPhase;
  readonly id: string;
  /** The group's candidates, in the order its verifier's task numbered them. */
  readonly candidates: readonly CandidateState[];
  /**
   * The launch whose prompt a replay sends again: the one whose answer the
   * run recorded, or the group's last when none answered. When its prompt
   * names what the engine refused an earlier answer for, which is no part
   * of what a replay measures, it is the nearest earlier launch whose
   * prompt names no refusal. Null when the run launched no verifier for
   * the group.
   */
  readonly launch: WorkerLaunch | null;
}

/** A group a replay can run: one the recorded run launched a verifier for. */
export type ReplayableGroup = RecordedGroup & { readonly launch: WorkerLaunch };

export const isReplayable = (group: RecordedGroup): group is ReplayableGroup => group.launch !== null;

/** `<phase>:<group id>`, which names a group across a run's two verification phases, whose group ids both start at `g1`. */
export const groupKey = (group: Pick<RecordedGroup, 'phase' | 'id'>): string => `${group.phase}:${group.id}`;

/**
 * The launch of `RecordedGroup.launch` among the launches of one unit, in
 * launch order. The replay of the decider takes the prompt that it
 * compares in the same way. It reads the prompts and not the failures the
 * fold holds for the unit, since a re-entry of the phase clears those of
 * an answered unit too. A first attempt names no refusal, so when every
 * prompt seems to name one, a candidate's own text holds the section, and
 * the first launch is taken.
 */
export function replayedLaunch(launches: readonly WorkerLaunch[], answeredBy: string | null, promptOf: (launch: WorkerLaunch) => string): WorkerLaunch | null {
  const answered = launches.findIndex((launch) => launch.workerId === answeredBy);
  const upToAnswer = answered === -1 ? launches : launches.slice(0, answered + 1);
  return upToAnswer.findLast((launch) => !namesRefusal(promptOf(launch))) ?? upToAnswer[0] ?? null;
}

/** Every verification group a recorded run planned, first pool then sweep, in the plan's order; `promptOf` reads the prompt a launch froze. */
export function recordedGroups(state: RunState, promptOf: (launch: WorkerLaunch) => string): RecordedGroup[] {
  const review = state.review;
  if (review === null) throw new ReplayRefusedError(`Run ${state.id} is not a review, so it has no verification to replay`);
  const launches = Object.values(state.workers).map((worker) => worker.launch);
  return verificationPhases.flatMap((phase) =>
    (review.plans[phase] ?? []).map((group): RecordedGroup => {
      const label = unitLabel(verifierRole, phase, group.id);
      const answeredBy = review.units[phase][group.id]?.answeredBy ?? null;
      return { phase, id: group.id, candidates: groupCandidates(review, phase, group.id), launch: replayedLaunch(launches.filter((launch) => launch.label === label), answeredBy, promptOf) };
    }));
}
