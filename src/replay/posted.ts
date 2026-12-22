/**
 * The posted publication of a recorded run and the run as `publish` read
 * it for that publication, which the scripts that place or render a posted
 * review again read (TD6 of the minor findings in the posted review; TD11
 * of the review that gives requests).
 */
import { foldRun, type DecodedEvent, type RunState } from '../checkpoint/fold.ts';
import { postedPublicationOf } from '../checkpoint/publish-fold.ts';
import type { RecordedRun } from './decider.ts';
import { ReplayRefusedError } from './errors.ts';

/** A posted publication with what `publish` read for it. */
export interface PostedRun {
  readonly publication: NonNullable<ReturnType<typeof postedPublicationOf>>;
  /** The `publish.prepared` of the publication. */
  readonly event: DecodedEvent;
  /** The run as it stood before that event. */
  readonly run: RunState;
  /** The run as its review stood: `run`, or, when it had continued into its fix pass, the run before the continuation. */
  readonly reviewed: RunState;
}

/**
 * The posted publication of `recorded`, or a refusal when it has none. An
 * answer or an origin that a person recorded after the post has no effect
 * on what it gives. For a run that had continued into its fix pass, it
 * reads the review as `reviewedOf` in `src/review/publish.ts` reads it.
 */
export function postedRunOf(recorded: RecordedRun): PostedRun {
  const { runId, events } = recorded;
  const publication = postedPublicationOf(foldRun(events));
  if (publication === null) throw new ReplayRefusedError(`Run ${runId} has no posted review to read; run deep-review publish first`);
  const event = events.find((candidate) => candidate.kind === 'publish.prepared' && (candidate.payload as { readonly marker: string }).marker === publication.prepared.marker);
  if (event === undefined) throw new ReplayRefusedError(`Run ${runId} holds no publish.prepared of its posted review`);
  const before = (sequence: number): RunState => foldRun(events.filter((candidate) => candidate.sequence < sequence));
  const run = before(event.sequence);
  const continuedFrom = run.review?.continuedFrom ?? null;
  return { publication, event, run, reviewed: continuedFrom === null ? run : before(continuedFrom.sequence) };
}
