/**
 * The earlier judgments of a pull request (R22, TD7, TD10, TD12 of what a
 * review asks): the origins people recorded in earlier runs of the same
 * pull request, which a run of it records as `origins.carried@1` before
 * its decider starts, so that the decider can match a finding to one.
 */
import { decisionOf } from '../checkpoint/answer-state.ts';
import type { Checkpoint } from '../checkpoint/checkpoint.ts';
import { carriedEntriesLimitV1, type CarriedEntry, type PullRequestFacts } from '../checkpoint/events.ts';
import type { RunState } from '../checkpoint/fold.ts';
import { readableRuns } from './runs.ts';
import { findingNumbers, rankedFindings } from './state.ts';

/** What `earlierJudgments` found: the entries the run records, the newest first, and how many older ones the limit left out. */
export interface EarlierJudgments {
  readonly entries: readonly CarriedEntry[];
  readonly leftOut: number;
}

/** Whether 2 pull requests are the same: the same host, owner and repository, with no difference between capital and small letters, and the same number. */
const samePullRequest = (a: Pick<PullRequestFacts, 'host' | 'owner' | 'repository' | 'number'>, b: Pick<PullRequestFacts, 'host' | 'owner' | 'repository' | 'number'>): boolean =>
  a.number === b.number && (['host', 'owner', 'repository'] as const).every((part) => a[part].toLowerCase() === b[part].toLowerCase());

/** The longest summary an entry holds; a longer one is cut, as the entry is data and not the finding itself. */
const summaryLength = 400;

/**
 * The entries of one earlier run: one for each finding a person judged
 * there, with its number, summary and place in that run, the person's
 * origin, the decider's, and the earlier judgment its finding matched in
 * that run, if any. Each comes from an `origin.judged@1` of that run,
 * never from a carried origin (TD10).
 */
function entriesOf(run: RunState): CarriedEntry[] {
  const review = run.review;
  if (review === null) return [];
  const numbers = findingNumbers(review);
  const ranked = new Map(rankedFindings(review).map((entry) => [entry.finding.id, entry]));
  return Object.values(review.personOrigins).flatMap((person): CarriedEntry[] => {
    const decision = decisionOf(review, person.id);
    const found = ranked.get(person.id);
    const number = numbers.get(person.id);
    // The fold accepts a judgment only of a decided finding with an origin, so each is here; one that is not is passed over rather than carried half.
    if (decision?.origin == null || found === undefined || number === undefined) return [];
    const { primary } = found;
    return [{
      run: run.id,
      finding: person.id,
      number,
      summary: found.finding.summary.slice(0, summaryLength),
      place: primary.located && primary.file !== null ? { file: primary.file, line: primary.line } : null,
      value: person.value,
      note: person.note,
      at: person.at,
      decider: { value: decision.origin.value, basis: decision.origin.basis },
      follows: decision.match === null ? null : { run: decision.match.run, finding: decision.match.finding },
    }];
  });
}

/**
 * The earlier judgments of the pull request of `run` (R22): from each
 * readable run of the checkpoint created before it whose scope names the
 * same pull request, an entry for each finding a person judged there. No
 * entry is left out because of a later judgment; a later entry names the
 * earlier one it followed. The newest 50 stay, the newest first, and
 * `leftOut` counts the rest. Of 2 judgments recorded in the same
 * millisecond, the one of the later run comes first, and within one run
 * the one its run recorded later, so the limit never keeps the older of a
 * tie. `log` hears each run the engine cannot read.
 */
export function earlierJudgments(checkpoint: Checkpoint, run: RunState, log: (line: string) => void): EarlierJudgments {
  const pullRequest = run.scope?.pullRequest ?? null;
  if (pullRequest === null) return { entries: [], leftOut: 0 };
  const runs = readableRuns(checkpoint, log);
  // The checkpoint lists its runs in the order they were created, so the runs before this one are the earlier ones.
  const position = runs.findIndex((candidate) => candidate.id === run.id);
  const earlier = (position < 0 ? runs : runs.slice(0, position)).filter((candidate) => candidate.id !== run.id && candidate.scope?.pullRequest != null && samePullRequest(candidate.scope.pullRequest, pullRequest));
  // The entries come earliest run first and, within a run, in the order it first judged each finding, so a later place breaks a tie of `at` as the newer.
  const entries = earlier
    .flatMap(entriesOf)
    .map((entry, place) => ({ entry, place }))
    .sort((a, b) => Date.parse(b.entry.at) - Date.parse(a.entry.at) || b.place - a.place)
    .map(({ entry }) => entry);
  return { entries: entries.slice(0, carriedEntriesLimitV1), leftOut: Math.max(0, entries.length - carriedEntriesLimitV1) };
}
