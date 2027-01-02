import type { NewEvent } from '../checkpoint/checkpoint.ts';
import { InvalidHistoryError, UnknownEventError } from '../checkpoint/errors.ts';
import { applyEvent, firstUnknownEvent, foldRun, type DecodedEvent, type RunState } from '../checkpoint/fold.ts';
import type { RecordedRun } from './decider.ts';
import { ReplayRefusedError } from './errors.ts';

/**
 * The state of `run` folded over `prefix`, its events up to the cut that a
 * replay reads it to. Refused when the prefix holds an event this engine
 * cannot read; `where` is the words for the place of that event, such as
 * `before or at its decisions`.
 */
export function foldPrefix(run: RecordedRun, prefix: readonly DecodedEvent[], where: string): RunState {
  const unknown = firstUnknownEvent(prefix);
  if (unknown !== null) throw new ReplayRefusedError(`Run ${run.runId} holds ${unknown.kind}@${String(unknown.version)} at sequence ${String(unknown.sequence)}, written by engine ${unknown.engine}, ${where}, which this engine cannot read`);
  return foldRun(prefix);
}

/** The words for the place of an event up to and with the decisions of a run. */
export const atDecisions = 'before or at its decisions';

/** The state of `run` folded up to and with the first decisions it recorded, or null when it recorded none. Refused as `foldPrefix` refuses. */
export function foldThroughDecisions(run: RecordedRun): RunState | null {
  const at = run.events.findIndex((event) => event.kind === 'decisions.recorded');
  return at === -1 ? null : foldPrefix(run, run.events.slice(0, at + 1), atDecisions);
}

/** `state` with new events after it, in memory and through the fold's own rules, as the run would record them. No ledger is written. */
export function withEvents(state: RunState, events: readonly NewEvent[], engine: string): RunState {
  return events.reduce((folded, event) => applyEvent(folded, { ...event, sequence: folded.lastSequence + 1, runId: folded.id, recordedAt: new Date().toISOString(), engine }), state);
}

/** A run folded as far as this engine can read it. */
export interface FoldedOnward {
  readonly state: RunState;
  /** Why this engine cannot read the event after that, or null when it read them all. */
  readonly notRead: string | null;
}

/** `state` with the events that its run recorded after it, up to the first one that this engine cannot read. For what a replay only reports, so such an event is a reason and not a refusal. */
export function foldOnward(state: RunState, events: readonly DecodedEvent[]): FoldedOnward {
  let read = state;
  for (const event of events) {
    try {
      read = applyEvent(read, event);
    } catch (error) {
      if (error instanceof UnknownEventError || error instanceof InvalidHistoryError) return { state: read, notRead: `this engine cannot read ${event.kind}@${String(event.version)} at sequence ${String(event.sequence)}, written by engine ${event.engine}` };
      throw error;
    }
  }
  return { state: read, notRead: null };
}
