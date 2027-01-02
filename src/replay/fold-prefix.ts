import { firstUnknownEvent, foldRun, type DecodedEvent, type RunState } from '../checkpoint/fold.ts';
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
