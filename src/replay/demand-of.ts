/**
 * The demand of each finding of a recorded run, as the script of the
 * acceptance runs prints it ("The replay and the script" of the design of
 * what a review asks, parts 2 and 3 of its acceptance runs). It reads a
 * copy of the ledger, appends nothing and starts no worker. With given
 * responses, it computes the demand with them in place of the ones the run
 * recorded. With `compare`, it also gives each finding for which one of
 * the 4 rules from before this change (Table 1 of the requirements) and
 * the engine, which reads the demand, give different results (R4, M1).
 */
import { resolve } from 'node:path';
import { standingAnswer } from '../checkpoint/answer-state.ts';
import { actsOf, demandOf, type Demand } from '../checkpoint/demand-state.ts';
import type { FixesPlanned, FoldedDecision } from '../checkpoint/events.ts';
import { firstUnknownEvent, foldRun, type RunState } from '../checkpoint/fold.ts';
import { appliedOptionOf, routeOf } from '../checkpoint/fix-state.ts';
import type { ReviewState } from '../checkpoint/review-fold.ts';
import { existingSettingNames, recordedResponse, type RecordedResponse } from '../checkpoint/settings-state.ts';
import { briefOf, type FindingStatus } from '../review/brief.ts';
import { findingOutcomes } from '../review/fix-report.ts';
import { findingNumbers } from '../review/state.ts';
import { existingResponses, severities, type ExistingResponse, type Severity } from '../review/vocabulary.ts';
import { readRecordedRun } from './decider.ts';
import { ReplayRefusedError } from './errors.ts';

/** The 3 responses given in place of the recorded ones, by severity. */
export type GivenResponses = Readonly<Record<Severity, ExistingResponse>>;

/**
 * `--responses <critical>,<major>,<minor>` as the 3 responses, each one of
 * `act`, `follow-up` and `leave`; critical takes only `act` or
 * `follow-up`, as the configuration does (R5 of what a review asks).
 */
export function responsesOf(value: string): GivenResponses {
  const parts = value.split(',');
  const isResponse = (part: string | undefined): part is ExistingResponse => (existingResponses as readonly (string | undefined)[]).includes(part);
  const [critical, major, minor] = parts;
  if (parts.length !== 3 || !isResponse(critical) || !isResponse(major) || !isResponse(minor)) throw new ReplayRefusedError(`--responses takes <critical>,<major>,<minor>, each one of ${existingResponses.join(', ')}; not ${JSON.stringify(value)}`);
  if (critical === 'leave') throw new ReplayRefusedError('--responses takes act or follow-up for critical, since no setting leaves a critical finding as is');
  return { critical, major, minor };
}

/** The layer the script names for a response it puts in place of the recorded one: a flag of its command. */
const givenLayer = 'flag';

/**
 * The review of `run` with the 3 responses `given` in place of the ones
 * it recorded, in its settings and in the fix side of its continuation
 * when that side records them, as `recordedSetting` reads them. A run
 * that recorded no settings at all has no record to put them in.
 */
export function withResponses(run: RunState, given: GivenResponses | null): RunState {
  const review = run.review;
  if (given === null || review === null) return run;
  const { settings, fixSettings } = review.configuration;
  if (settings === null) throw new ReplayRefusedError(`Run ${run.id} recorded no settings, so --responses has no record to put its responses in`);
  const values = Object.fromEntries(severities.map((severity) => [existingSettingNames[severity], given[severity]]));
  const layers = Object.fromEntries(severities.map((severity) => [existingSettingNames[severity], givenLayer]));
  const patched = <T extends { readonly values: object; readonly layers: object }>(record: T): T => ({ ...record, values: { ...record.values, ...values }, layers: { ...record.layers, ...layers } });
  const fixSide = fixSettings !== null && Object.hasOwn(fixSettings.layers, existingSettingNames.critical) ? patched(fixSettings) : fixSettings;
  const configuration = { ...review.configuration, settings: patched(settings), fixSettings: fixSide } as ReviewState['configuration'];
  return { ...run, review: { ...review, configuration } };
}

/** The 4 parts of the engine of Table 1 of the requirements. */
export const comparedParts = ['place', 'approval', 'route', 'status'] as const;
export type ComparedPart = (typeof comparedParts)[number];

/**
 * Why a difference is expected: a setting leaves the finding; a person's
 * origin contradicts its decision (R20), which R4 names as a change after
 * a command of a person; or the fix plan the run recorded left it by a
 * setting, which given responses do not change. A difference with no
 * cause is one that R4 counts (M1).
 */
export type DifferenceCause = 'setting' | 'contradicted' | 'recorded-plan' | null;

/** A finding for which the rule from before this change and the engine give different results in one part, and why that is expected, if it is. */
export interface DemandDifference {
  readonly finding: string;
  readonly number: number;
  readonly part: ComparedPart;
  readonly before: string;
  readonly after: string;
  readonly cause: DifferenceCause;
}

/** One finding of the run with its demand as it stands and whether it acts. */
export interface FindingDemand {
  readonly finding: string;
  readonly number: number;
  readonly severity: Severity;
  readonly demand: Demand;
  readonly acts: boolean;
}

/** What the script prints: the run, the responses it used, each finding's demand and, with `compare`, the differences. */
export interface DemandOfResult {
  readonly runId: string;
  readonly responses: Readonly<Record<Severity, RecordedResponse | null>>;
  readonly findings: readonly FindingDemand[];
  readonly differences: readonly DemandDifference[] | null;
}

/** What the script reads: the checkpoint, the run, the responses to use or null for the recorded ones, and whether to compare. */
export interface DemandOfOptions {
  readonly checkpoint: string;
  readonly run: string;
  readonly responses: string | null;
  readonly compare: boolean;
}

// The 4 rules from before this change, copied from the engine as it stood
// before `demandOf`, so that the comparison does not read the code it
// checks. Each reads the decision and, where Table 1 says so, the last
// answer of a person.

/** Whether a finding asks a person to act, before this change: a decided fix or a question. It gives the place of the finding in the review on a pull request and whether the writer explains it. */
const actsBefore = (decision: FoldedDecision | undefined): boolean => decision?.decision === 'fix' || decision?.decision === 'ask';

/** Whether a finding prevents an approval, before this change: to be fixed, asked with no answer or with an answer whose option edits the code, left as superseded, or not decided. */
function preventsBefore(review: ReviewState, id: string, decision: FoldedDecision | undefined): boolean {
  if (decision === undefined || decision.decision === 'fix') return true;
  if (decision.decision === 'leave') return decision.leave.reason === 'superseded';
  const standing = standingAnswer(review, id);
  if (standing === null || standing.answer.kind !== 'option') return true;
  return decision.ask.options[standing.answer.option]?.edits ?? true;
}

/** The route of a finding in the fix plan, before this change: a finding whose answer owes an edit goes to a fixer; else a `fix`, and an `ask` whose default edits the code, go to a fixer, and the rest is held. */
function routeBefore(review: ReviewState, id: string, decision: FoldedDecision): FixesPlanned['routes'][number]['route'] {
  const answer = standingAnswer(review, id);
  if (answer !== null && answer.appliedBy === null) return 'fixer';
  switch (decision.decision) {
    case 'fix':
      return 'fixer';
    case 'leave':
      return 'held';
    case 'ask':
      return appliedOptionOf(decision.ask).edits ? 'fixer' : 'held';
  }
}

/** The status of a finding in the report, before this change. */
function statusBefore(review: ReviewState, id: string, decision: FoldedDecision | undefined): FindingStatus {
  const standing = standingAnswer(review, id);
  if (decision?.decision === 'ask' && standing === null) return 'question';
  const departs = decision?.decision === 'fix' && decision.departure !== null && standing?.answer.kind !== 'reject';
  const chosenEdits = decision?.decision === 'ask' && standing?.answer.kind === 'option' && decision.ask.options[standing.answer.option]?.edits === true;
  if (review.fix === null) return decision?.decision === 'fix' || chosenEdits ? (departs ? 'planned-against-rule' : 'planned') : 'left';
  const outcome = findingOutcomes(review, review.fix, id).last;
  if (outcome === 'applied' || outcome === 'already applied') return departs ? 'fixed-against-rule' : 'fixed';
  if (outcome === 'deferred' || outcome === 'blocked' || outcome === 'not attempted') return 'not-fixed';
  if (standing !== null && standing.appliedBy === null) return 'not-fixed';
  return 'left';
}

/** Why the results of the finding `id` can differ: see `DifferenceCause`. */
function causeOf(review: ReviewState, id: string, demand: Demand): DifferenceCause {
  if (demand.reason === 'setting') return 'setting';
  if (demand.reason === 'contradicted') return 'contradicted';
  if (review.fix !== null && findingOutcomes(review, review.fix, id).last === 'left by a setting') return 'recorded-plan';
  return null;
}

/** The differences of the 4 parts for the findings of `run`, each part by the rule from before this change and by the engine. */
function differencesOf(run: RunState, findings: readonly FindingDemand[]): DemandDifference[] {
  const review = run.review!;
  const statuses = new Map(briefOf(run).findings.map((finding) => [finding.id, finding.status]));
  return findings.flatMap(({ finding, number, demand }) => {
    const decision = review.decisions?.find((candidate) => candidate.id === finding);
    const compared: [ComparedPart, string, string][] = [
      ['place', actsBefore(decision) ? 'acts' : 'body', actsOf(review, finding) ? 'acts' : 'body'],
      ['approval', preventsBefore(review, finding, decision) ? 'prevents' : 'allows', demandOf(review, finding).kind === 'nothing' ? 'allows' : 'prevents'],
      // A finding with no decision has no route, before this change and after it.
      ...(decision === undefined ? [] : [['route', routeBefore(review, finding, decision), routeOf(review, finding)] as [ComparedPart, string, string]]),
      ['status', statusBefore(review, finding, decision), statuses.get(finding) ?? 'none'],
    ];
    const cause = causeOf(review, finding, demand);
    return compared.filter(([, before, after]) => before !== after).map(([part, before, after]) => ({ finding, number, part, before, after, cause }));
  });
}

/**
 * The demand of each finding of the run `options.run` of
 * `options.checkpoint`, with the responses of `options.responses` in place
 * of the recorded ones when it gives them, and with `options.compare` the
 * differences between the rules from before this change and the engine.
 * The run is read as it stands, a continued run with its fix pass.
 */
export function demandOfRecorded(options: DemandOfOptions): DemandOfResult {
  const given = options.responses === null ? null : responsesOf(options.responses);
  const recorded = readRecordedRun(resolve(options.checkpoint), options.run);
  const unknown = firstUnknownEvent(recorded.events);
  if (unknown !== null) throw new ReplayRefusedError(`Run ${recorded.runId} holds ${unknown.kind}@${String(unknown.version)} at sequence ${String(unknown.sequence)}, written by engine ${unknown.engine}, which this engine cannot read`);
  const run = withResponses(foldRun(recorded.events), given);
  const review = run.review;
  if (review === null || run.scope === null) throw new ReplayRefusedError(`Run ${recorded.runId} has no review, so no finding has a demand`);
  const numbers = findingNumbers(review);
  const findings = (review.ranking ?? []).map((finding): FindingDemand => ({ finding: finding.id, number: numbers.get(finding.id) ?? 0, severity: finding.severity, demand: demandOf(review, finding.id), acts: actsOf(review, finding.id) }));
  const responses = Object.fromEntries(severities.map((severity) => [severity, recordedResponse(review.configuration, severity)])) as Record<Severity, RecordedResponse | null>;
  return { runId: recorded.runId, responses, findings, differences: options.compare ? differencesOf(run, findings) : null };
}
