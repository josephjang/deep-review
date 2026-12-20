/**
 * The places of the findings of a posted review with given values of the
 * settings of the minor findings (R13, TD6 of the minor findings in the
 * posted review), as `npm run place-of` prints them. It reads a copy of
 * the ledger, appends nothing, starts no worker and calls no GitHub: the
 * recorded place and reason of each finding of the posted publication say
 * whether its line is on the diff, so it works after the pull request
 * closes or its head moves. It reads the run as `publish` read it for that
 * publication, so an answer or an origin that a person recorded later has
 * no effect.
 */
import { resolve } from 'node:path';
import { foldRun, type RunState } from '../checkpoint/fold.ts';
import { postedPublicationOf } from '../checkpoint/publish-fold.ts';
import type { ReviewState } from '../checkpoint/review-fold.ts';
import { listed } from '../review/markdown.ts';
import { minorValueOf, recordedValuesOf, type MinorValues } from '../review/pull-request-view.ts';
import { rankedFindings, type ReportFinding } from '../review/state.ts';
import { minorValues, type MinorValue, type PlaceReason } from '../review/vocabulary.ts';
import { readRecordedRun } from './decider.ts';
import { ReplayRefusedError } from './errors.ts';

/** A place of a finding in a review. */
type Place = 'line' | 'body' | 'minor-list' | 'not-in-the-review';

/** What the script reads: the checkpoint, the run, and the value of each setting to apply, or null for the recorded one. */
export interface PlaceOfOptions {
  readonly checkpoint: string;
  readonly run: string;
  readonly fix: string | null;
  readonly ask: string | null;
}

/** What the script prints: the run, the recorded and the given values, the 2 places of each finding, and the 3 counts with the given values. */
export interface PlaceOfResult {
  readonly runId: string;
  readonly recorded: MinorValues;
  readonly given: MinorValues;
  readonly places: readonly { readonly finding: string; readonly reason: PlaceReason; readonly recorded: Place; readonly given: Place }[];
  readonly counts: { readonly comments: number; readonly list: number; readonly notInTheReview: number };
}

/** `--fix` or `--ask` as a value of its setting, or the recorded value when it is not given. */
function valueOf(name: 'fix' | 'ask', value: string | null, recorded: MinorValue): MinorValue {
  if (value === null) return recorded;
  if (!(minorValues as readonly string[]).includes(value)) throw new ReplayRefusedError(`--${name} takes ${listed(minorValues, 'or')}; not ${JSON.stringify(value)}`);
  return value as MinorValue;
}

/**
 * The run as `publish` read it for the publication whose `publish.prepared`
 * has `sequence`: the run as it stood before that event, and for a run
 * that had continued into its fix pass then, the run as it stood before
 * the continuation, as `reviewedOf` in `src/review/publish.ts` reads it.
 */
function reviewedAt(events: Parameters<typeof foldRun>[0], sequence: number): RunState {
  const atPublish = foldRun(events.filter((event) => event.sequence < sequence));
  const continuedFrom = atPublish.review?.continuedFrom ?? null;
  return continuedFrom === null ? atPublish : foldRun(events.filter((event) => event.sequence < continuedFrom.sequence));
}

/**
 * The place of a finding with the given values: `minor-list` for `listed`
 * and `not-in-the-review` for `counted`; for `individual`, `line` when its
 * recorded reason is `on-the-diff` and `body` otherwise; and the recorded
 * place when no setting applies to it (`minorValueOf` gives null).
 * `ranked` holds the ranked findings of the run by id, built once for all
 * the places of the publication.
 */
function givenPlace(review: ReviewState, ranked: ReadonlyMap<string, ReportFinding>, finding: string, recorded: { readonly place: Place; readonly reason: PlaceReason }, given: MinorValues): Place {
  const entry = ranked.get(finding);
  if (entry === undefined) throw new ReplayRefusedError(`The posted publication places ${finding}, which the run did not rank`);
  const value = minorValueOf(review, entry, given);
  if (value === null) return recorded.place;
  if (value === 'listed') return 'minor-list';
  if (value === 'counted') return 'not-in-the-review';
  return recorded.reason === 'on-the-diff' ? 'line' : 'body';
}

/** The places of the findings of the posted review of run `options.run` of `options.checkpoint`, with the given values. */
export function placeOfRecorded(options: PlaceOfOptions): PlaceOfResult {
  const recordedRun = readRecordedRun(resolve(options.checkpoint), options.run);
  const run = foldRun(recordedRun.events);
  const publication = postedPublicationOf(run);
  if (publication === null) throw new ReplayRefusedError(`Run ${recordedRun.runId} has no posted review, so it has no recorded place; run deep-review publish first`);
  const prepared = recordedRun.events.find((event) => event.kind === 'publish.prepared' && (event.payload as { readonly marker: string }).marker === publication.prepared.marker);
  if (prepared === undefined) throw new ReplayRefusedError(`Run ${recordedRun.runId} holds no publish.prepared of its posted review`);
  const reviewed = reviewedAt(recordedRun.events, prepared.sequence);
  const review = reviewed.review!;
  const recorded = recordedValuesOf(review);
  const given = { fix: valueOf('fix', options.fix, recorded.fix), ask: valueOf('ask', options.ask, recorded.ask) };
  const ranked = new Map(rankedFindings(review).map((entry) => [entry.finding.id, entry]));
  const places = publication.prepared.places.map((place) => ({ finding: place.finding, reason: place.reason, recorded: place.place, given: givenPlace(review, ranked, place.finding, place, given) }));
  const count = (place: Place): number => places.filter((entry) => entry.given === place).length;
  return { runId: recordedRun.runId, recorded, given, places, counts: { comments: count('line'), list: count('minor-list'), notInTheReview: count('not-in-the-review') } };
}
