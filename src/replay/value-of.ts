/**
 * What a review asks with the review value and without it (R13, PD16, TD11
 * of the review value of a finding), as `npm run value-of` prints it for a
 * recorded run. It reads a copy of the ledger, appends nothing and starts
 * no model.
 *
 * It gives 2 sets of counts: the critical and major requests, and the
 * seven conditions of the approval decision that use the ledger, for each
 * approving policy. The first set is the run as it is. The second set is
 * the same code on a copy of the review state in memory, in which each
 * finding whose facts give `low` has the severity `minor`, and so has each
 * finding that the decider left as superseded by such a finding, since it
 * has no request of its own. So this module has no rule of the demand or of
 * the approval, and the setting `findings.existing.minor` applies to such a
 * finding in the second set. The second set is a calculation for the
 * measurement, and no part of the engine does what it counts.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';
import { decisionOf } from '../checkpoint/answer-state.ts';
import { actsOf, demandOf, type Demand } from '../checkpoint/demand-state.ts';
import type { FoldedDecision, ScopeState, ValuesRecorded } from '../checkpoint/events.ts';
import type { RunState } from '../checkpoint/fold.ts';
import type { ReviewState } from '../checkpoint/review-fold.ts';
import { findingsToValue, reviewValueOf, valuesFault, type PersonValue, type ValueFacts } from '../checkpoint/value-state.ts';
import { usedGradesOf } from '../review/approval.ts';
import { findingNumbers, rankedFindings, resolutionOf } from '../review/state.ts';
import { approvalPolicies, reviewValueSchema, reviewValueTable, type ActionCostCheck, type ActionResponse, type ApprovingPolicy, type ReviewValue, type ReviewValueTable, type Severity, type Verdict } from '../review/vocabulary.ts';
import { approvalConditions, beforeContinuation, type ApprovalConditions } from './approval-of.ts';
import { readRecordedRun, type RecordedRun } from './decider.ts';
import { decidedRun } from './demand-of.ts';
import { ReplayRefusedError } from './errors.ts';
import { replayedValuesSchema } from './valuer.ts';

/** What the script reads: the checkpoint, the run, a file with one answer of a replay of the valuer to use in place of the recorded one, or null, and a file with a table to use in place of the engine's, or null. */
export interface ValueOfOptions {
  readonly checkpoint: string;
  readonly run: string;
  readonly values: string | null;
  readonly table: string | null;
}

/** The severities whose requests the script counts. */
export const countedSeverities = ['critical', 'major'] as const satisfies readonly Severity[];
export type CountedSeverity = (typeof countedSeverities)[number];

/** A count of findings, whole and for each value of the part `response` of the action cost: the kind of the demand as decided. A finding with no demand as decided is in `total` alone. */
export type ResponseCount = Readonly<Record<'total' | ActionResponse, number>>;

/** One set of counts of a run. */
export interface ReviewCounts {
  /** The critical and the major findings that the review asks about as decided, which are its requests. */
  readonly requests: Readonly<Record<CountedSeverity, ResponseCount>>;
  /** For each approving policy, the seven conditions as `npm run approval-of` gives them, with the assessor's grades, the reason of each that is not true, and the count of the findings that prevent the approval. */
  readonly approval: Readonly<Record<ApprovingPolicy, ApprovalConditions & { readonly preventing: ResponseCount }>>;
}

/** The demand of a finding as it stands in the first set and in the second. */
export interface DemandInSets {
  readonly demand: Demand;
  readonly demandWithLowAsMinor: Demand;
  /** Whether the 2 demands ask for different things. */
  readonly demandDiffers: boolean;
}

/** One finding that the valuer got: the 3 facts, or the reason for which the engine refused its entry, one of the 2 null; the value that code reads from the facts; and the last value of a person, or null. */
export interface ValuedFinding extends DemandInSets {
  readonly finding: string;
  readonly number: number;
  readonly severity: Severity;
  readonly decision: FoldedDecision['decision'];
  /** Each candidate of the finding, primary first, with its verdict; `unverified` for one that no verifier examined. */
  readonly members: readonly { readonly candidate: string; readonly verdict: Verdict; readonly unverified: boolean }[];
  readonly facts: ValueFacts | null;
  readonly refused: string | null;
  readonly response: ActionResponse;
  readonly fromFacts: ReviewValue | null;
  readonly person: Pick<PersonValue, 'value' | 'note' | 'at'> | null;
}

/** One finding that the fix of a finding above removes: the second set counts it as minor when that finding is `low`. */
export interface RemovedFinding extends DemandInSets {
  readonly finding: string;
  readonly number: number;
  readonly severity: Severity;
  readonly removedBy: string;
}

/** What the script prints. */
export interface ValueOfResult {
  readonly runId: string;
  /** `run` for the answer of the valuer that the run recorded, `replay` for the one that `--values` names. */
  readonly values: 'run' | 'replay';
  /** `engine` for the table of this engine, `file` for the one that `--table` names. */
  readonly table: 'engine' | 'file';
  readonly findings: readonly ValuedFinding[];
  readonly removed: readonly RemovedFinding[];
  readonly asItIs: ReviewCounts;
  readonly lowAsMinor: ReviewCounts;
}

/** The parsed JSON of the file at `path`, which the flag `flag` names. */
function jsonFile(flag: string, path: string): unknown {
  if (!existsSync(path)) throw new ReplayRefusedError(`${flag} names ${path}, which does not exist`);
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as unknown;
  } catch (error) {
    throw new ReplayRefusedError(`${path} is not JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
}

const rowSchema = z.strictObject({ 'cited-lines': reviewValueSchema, 'other-code': reviewValueSchema, 'outside-fact': reviewValueSchema } satisfies Record<ActionCostCheck, typeof reviewValueSchema>);
const rowsSchema = z.strictObject({ removes: rowSchema, limits: rowSchema });
/** A table of the review value in a file: each cell, and nothing else. */
const tableSchema = z.strictObject({ major: rowsSchema, minor: rowsSchema });

/** The table of the file `path`, which has a value for each cell of the engine's. The 2 rules before the table are code, so no file changes them. */
export function tableOf(path: string): ReviewValueTable {
  const parsed = tableSchema.safeParse(jsonFile('--table', path));
  if (!parsed.success) throw new ReplayRefusedError(`${path} is not a table of the review value, which gives high or low for each severity below critical, each actionability and each check: ${parsed.error.message}`);
  return parsed.data;
}

/** The answer of a replay of the valuer of run `runId` in the file `path`. */
function replayedValues(path: string, runId: string): ValuesRecorded {
  const parsed = replayedValuesSchema.safeParse(jsonFile('--values', path));
  if (!parsed.success) throw new ReplayRefusedError(`${path} is not an answer that npm run replay-valuer checked: ${parsed.error.message}`);
  if (parsed.data.run !== runId) throw new ReplayRefusedError(`${path} holds an answer for run ${parsed.data.run}, not for run ${runId}`);
  return parsed.data.values;
}

/** Why the run has no recorded answer of the valuer. */
function noAnswer(review: ReviewState): string {
  if (!review.valueStep) return 'started no valuer';
  if (review.values?.kind === 'failed') return `has a valuer that gave no facts: ${review.values.reason}`;
  return 'recorded no answer of its valuer';
}

/** Whether the review asks about none of its findings, so no valuer, recorded or replayed, has a finding to value: it ranked none, which leaves its ranking null for good, or its decider left each one. A review that did not finish its ranking or its decisions is not such a review, since it can still ask. */
function asksAboutNone(review: ReviewState): boolean {
  const decided = review.phases['merge-rank'].status === 'completed' && (review.ranking ?? []).every((finding) => decisionOf(review, finding.id) !== undefined);
  return decided && findingsToValue(review).length === 0;
}

/** The review with the values that the script reads: the recorded ones, or `given`, which must fit the run as a recorded answer does. A review that asks about none of its findings is refused with its own reason, since no replay can give it an answer. */
function valuedReview(review: ReviewState, runId: string, given: ValuesRecorded | null): ReviewState {
  if (asksAboutNone(review)) throw new ReplayRefusedError(`Run ${runId} asks about none of its findings, so no finding has a review value and the 2 sets of counts would be equal; npm run approval-of gives the conditions of an approval for it`);
  if (given === null) {
    if (review.values?.kind !== 'recorded') throw new ReplayRefusedError(`Run ${runId} ${noAnswer(review)}, so it has no review value; --values gives the answer of a replay in its place`);
    return review;
  }
  const fault = valuesFault(review, given);
  if (fault !== null) throw new ReplayRefusedError(`The answer of --values does not fit run ${runId}: it ${fault}`);
  return { ...review, values: { kind: 'recorded', values: given } };
}

/** The findings `ids` counted, whole and by what each asks for as decided. */
function responseCount(review: ReviewState, ids: readonly string[]): ResponseCount {
  const of = (response: ActionResponse): number => ids.filter((id) => demandOf(review, id, 'decided').kind === response).length;
  return { total: ids.length, answer: of('answer'), edit: of('edit') };
}

/** One set of counts, of `review` as it is given; the scope, the publications and the continuation are the run's in both sets. */
function countsOf(review: ReviewState, scope: ScopeState, run: RunState): ReviewCounts {
  const grades = usedGradesOf({ assessment: review.assessment, personGrade: null });
  const requestsOf = (severity: CountedSeverity): string[] => (review.ranking ?? []).filter((finding) => finding.severity === severity && actsOf(review, finding.id)).map((finding) => finding.id);
  const approvalOf = (policy: ApprovingPolicy): ReviewCounts['approval'][ApprovingPolicy] => {
    const { conditions, reasons } = approvalConditions({ review, scope }, run, policy, grades);
    return { conditions, reasons, preventing: responseCount(review, conditions.findings?.findings ?? []) };
  };
  return {
    requests: { critical: responseCount(review, requestsOf('critical')), major: responseCount(review, requestsOf('major')) },
    approval: Object.fromEntries(approvalPolicies.filter((policy) => policy !== 'never').map((policy) => [policy, approvalOf(policy)])) as Record<ApprovingPolicy, ReviewCounts['approval'][ApprovingPolicy]>,
  };
}

/** The finding whose fix removes the finding `id`, by its decision, or null for a finding that no fix of another one removes. */
const removerOf = (review: ReviewState, id: string): string | null => {
  const decision = decisionOf(review, id);
  return decision?.decision === 'leave' ? decision.leave.supersededBy : null;
};

/** The review with each finding of `low`, and each finding that the fix of one of them removes, at the severity `minor`, the rest as it is. */
function withLowAsMinor(review: ReviewState, low: ReadonlySet<string>): ReviewState {
  const minor = (id: string): boolean => low.has(id) || low.has(removerOf(review, id) ?? '');
  return { ...review, ranking: (review.ranking ?? []).map((finding) => (minor(finding.id) ? { ...finding, severity: 'minor' } : finding)) };
}

/**
 * What `npm run value-of` prints for the run `recorded`, with the values
 * `given` in place of the recorded ones when it is not null, and `table` in
 * place of the engine's when it is not null. A run that the engine
 * continued is read as it was before its continuation, as `approval-of`
 * reads it, but for the values of a person, which a person can also record
 * after it.
 */
export function valueOfRun(recorded: RecordedRun, given: ValuesRecorded | null, table: ReviewValueTable | null): ValueOfResult {
  const run = decidedRun(recorded, null);
  const reviewed = beforeContinuation(recorded, run);
  if (reviewed.review === null || reviewed.scope === null) throw new ReplayRefusedError(`Run ${recorded.runId} has no review, so no finding has a review value`);
  const review = valuedReview({ ...reviewed.review, personValues: run.review!.personValues }, recorded.runId, given);
  const cells = table ?? reviewValueTable;
  const numbers = findingNumbers(review);
  const ranked = new Map(rankedFindings(review).map((entry) => [entry.finding.id, entry]));
  const valued = findingsToValue(review).map((finding) => ({ finding, read: reviewValueOf(review, finding.id, cells)! }));
  const lowAsMinor = withLowAsMinor(review, new Set(valued.filter(({ read }) => read.read === 'low').map(({ finding }) => finding.id)));
  const demands = (id: string): DemandInSets => {
    const [demand, demandWithLowAsMinor] = [demandOf(review, id), demandOf(lowAsMinor, id)];
    return { demand, demandWithLowAsMinor, demandDiffers: demand.kind !== demandWithLowAsMinor.kind };
  };
  const ids = new Set(valued.map(({ finding }) => finding.id));
  return {
    runId: recorded.runId,
    values: given === null ? 'run' : 'replay',
    table: table === null ? 'engine' : 'file',
    findings: valued.map(({ finding, read }): ValuedFinding => {
      const { primary, members } = ranked.get(finding.id)!;
      return {
        finding: finding.id,
        number: numbers.get(finding.id)!,
        severity: finding.severity,
        decision: decisionOf(review, finding.id)!.decision,
        members: [primary, ...members].map((candidate) => {
          const { verdict, unverified } = resolutionOf(candidate)!;
          return { candidate: candidate.id, verdict, unverified };
        }),
        facts: read.facts,
        refused: read.refused,
        response: read.response,
        fromFacts: read.read,
        person: read.person === null ? null : { value: read.person.value, note: read.person.note, at: read.person.at },
        ...demands(finding.id),
      };
    }),
    removed: (review.ranking ?? []).flatMap((finding): RemovedFinding[] => {
      const removedBy = removerOf(review, finding.id);
      return removedBy === null || !ids.has(removedBy) ? [] : [{ finding: finding.id, number: numbers.get(finding.id)!, severity: finding.severity, removedBy, ...demands(finding.id) }];
    }),
    asItIs: countsOf(review, reviewed.scope, run),
    lowAsMinor: countsOf(lowAsMinor, reviewed.scope, run),
  };
}

/** What `npm run value-of` prints for the run `options.run` of `options.checkpoint`. */
export function valueOfRecorded(options: ValueOfOptions): ValueOfResult {
  const table = options.table === null ? null : tableOf(resolve(options.table));
  const recorded = readRecordedRun(resolve(options.checkpoint), options.run);
  return valueOfRun(recorded, options.values === null ? null : replayedValues(resolve(options.values), recorded.runId), table);
}
