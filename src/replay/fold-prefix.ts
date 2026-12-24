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
