/**
 * The demand of each finding of a recorded run, as the script of the
 * acceptance runs prints it ("The replay and the script" of the design of
 * what a review asks, parts 2 and 3 of its acceptance runs). It reads a
 * copy of the ledger, appends nothing and starts no worker. With given
 * responses, it computes the demand with them in place of the ones the run
 * recorded. With `compare`, it also gives each finding for which one of
 * the 4 rules from before this change (Table 1 of the requirements) and
 * the engine, which reads the demand, give different results (R4, M1).
 *
 * With the output directory of a replay of the decider, it computes with
 * the decisions of that replay in place of the ones the run recorded: the
 * run as it stood before its decisions, with the replay's decisions and
 * the findings on a line the change added, as the replay recorded them.
 * Most runs with an origin are such replays (part 2 of R28). What the run
 * recorded after its decisions, an answer, the fix pass, a publication or
 * the origin of a person, does not apply to the decisions of a replay, so
 * the script reads none of it then.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import { InvalidHistoryError } from '../checkpoint/errors.ts';
import { decisionOf, decisionsVersionOf, originOf, standingAnswer } from '../checkpoint/answer-state.ts';
import { actsOf, demandOf, type Demand } from '../checkpoint/demand-state.ts';
import { recordedDecisionSchemaV3, recordedDecisionSchemaV4, type FixesPlanned, type FoldedDecision } from '../checkpoint/events.ts';
import { firstUnknownEvent, foldRun, type RunState } from '../checkpoint/fold.ts';
import { appliedOptionOf, routeOf } from '../checkpoint/fix-state.ts';
import type { ReviewState } from '../checkpoint/review-fold.ts';
import { existingSettingNames, recordedResponse, type RecordedResponse } from '../checkpoint/settings-state.ts';
import { briefOf, type FindingStatus } from '../review/brief.ts';
import { findingOutcomes } from '../review/fix-report.ts';
import { findingNumbers } from '../review/state.ts';
import { existingResponses, severities, type ExistingResponse, type Severity } from '../review/vocabulary.ts';
import { decisionsFileName, factsFileName, foldBeforeDecisions, readRecordedRun, withDecisions, type RecordedRun } from './decider.ts';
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

/** What the script reads of the `facts.json` of a replay of the decider: the run it replayed, its attempts and the findings on a line the change added. A replay by an engine before the origin of a finding wrote no `addedLines`. */
const replayFactsSchema = z.looseObject({
  run: z.string().optional(),
  attempts: z.array(z.looseObject({ workerId: z.string(), outcome: z.string() })).optional(),
  addedLines: z.array(z.string()).optional(),
});

/** The engine that the event of the replay's decisions names: the script's, since the replay writes no engine of its own into its files. */
const replayEngine = 'replay-decisions';

/** The parsed JSON of the file `name` of the replay's directory, refused when the file is absent or is no JSON. */
function replayFile(directory: string, name: string): unknown {
  const path = join(directory, name);
  if (!existsSync(path)) throw new ReplayRefusedError(`${directory} holds no ${name}; --decisions names the output directory of npm run replay-decider for a decider whose answer it accepted`);
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as unknown;
  } catch (error) {
    throw new ReplayRefusedError(`${path} is not JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/**
 * The run `recorded` with the decisions of the replay of its decider in
 * `directory` in place of the ones it recorded: the run before its
 * decisions (`foldBeforeDecisions`), with the decisions of
 * `decisions.json` and the findings of `addedLines` of `facts.json`,
 * through the fold's own rules (`withDecisions`). The decisions are
 * version 3, or version 4 in a run that carried earlier judgments, as the
 * decision phase records them. Refused: a directory with no
 * `decisions.json` or `facts.json`, the replay of another run when
 * `facts.json` names its run, a replay with no `addedLines` or no accepted
 * attempt, and decisions that the schema of their version or the fold
 * refuses, as the decisions of another run are.
 */
export function replayedRun(recorded: RecordedRun, directory: string): RunState {
  const root = resolve(directory);
  const facts = replayFactsSchema.safeParse(replayFile(root, factsFileName));
  if (!facts.success) throw new ReplayRefusedError(`${join(root, factsFileName)} is not the facts of a replay of the decider: ${facts.error.message}`);
  const decided = replayFile(root, decisionsFileName);
  const { run, attempts, addedLines } = facts.data;
  if (run !== undefined && run !== recorded.runId) throw new ReplayRefusedError(`${root} holds a replay of run ${run}, not of run ${recorded.runId}`);
  if (addedLines === undefined) throw new ReplayRefusedError(`${join(root, factsFileName)} gives no addedLines: an engine before the origin of a finding made that replay, and its decisions have no origin`);
  const workerId = attempts?.find((attempt) => attempt.outcome === 'accepted')?.workerId;
  if (workerId === undefined) throw new ReplayRefusedError(`${join(root, factsFileName)} names no accepted attempt, so the replay has no decisions to read`);
  const state = foldBeforeDecisions(recorded);
  const version = decisionsVersionOf({ carried: state.review?.carried ?? null });
  const matched = version === 4;
  // decisions.json holds the decisions as the fold holds them, with `match` null in a run that carried no earlier judgment, or with no `match` at all from an engine before it.
  const entries = Array.isArray(decided) ? decided.map((entry: unknown) => (matched || entry === null || typeof entry !== 'object' || (entry as { match?: unknown }).match != null ? entry : Object.fromEntries(Object.entries(entry).filter(([key]) => key !== 'match')))) : decided;
  const parsed = z.array(matched ? recordedDecisionSchemaV4 : recordedDecisionSchemaV3).min(1).safeParse(entries);
  if (!parsed.success) throw new ReplayRefusedError(`${join(root, decisionsFileName)} holds decisions that version ${String(version)} of the decisions refuses: ${parsed.error.message}`);
  try {
    return withDecisions(state, workerId, parsed.data, addedLines, replayEngine);
  } catch (error) {
    if (error instanceof InvalidHistoryError) throw new ReplayRefusedError(`The decisions of ${root} do not fit run ${recorded.runId}: ${error.message}`);
    throw error;
  }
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

/**
 * One finding of the run with its demand as it stands and whether it
 * acts; and, for the counts of M3, the kind of its decision or null, the
 * origin that applies with who gave it and whether it has the note of an
 * added line, or null, and whether a person answered it.
 */
export interface FindingDemand {
  readonly finding: string;
  readonly number: number;
  readonly severity: Severity;
  readonly demand: Demand;
  readonly acts: boolean;
  readonly decision: FoldedDecision['decision'] | null;
  readonly origin: { readonly value: string; readonly by: 'decider' | 'person'; readonly addedLine: boolean } | null;
  readonly answered: boolean;
}

/** What the script prints: the run, where its decisions come from, the responses it used, each finding's demand and, with `compare`, the differences. */
export interface DemandOfResult {
  readonly runId: string;
  /** `run` for the decisions the run recorded, `replay` for those of the replay `--decisions` names. */
  readonly decisions: 'run' | 'replay';
  readonly responses: Readonly<Record<Severity, RecordedResponse | null>>;
  readonly findings: readonly FindingDemand[];
  readonly differences: readonly DemandDifference[] | null;
}

/** What the script reads: the checkpoint, the run, the responses to use or null for the recorded ones, whether to compare, and the output directory of a replay of the decider whose decisions to use, or null for the recorded ones. */
export interface DemandOfOptions {
  readonly checkpoint: string;
  readonly run: string;
  readonly responses: string | null;
  readonly compare: boolean;
  readonly decisions?: string | null;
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
    const decision = decisionOf(review, finding);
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
 * The run is read as it stands, a continued run with its fix pass; with
 * `options.decisions`, as it stood at its decisions, with the decisions of
 * that replay of its decider.
 */
export function demandOfRecorded(options: DemandOfOptions): DemandOfResult {
  const given = options.responses === null ? null : responsesOf(options.responses);
  const recorded = readRecordedRun(resolve(options.checkpoint), options.run);
  const run = withResponses(decidedRun(recorded, options.decisions ?? null), given);
  const review = run.review;
  if (review === null || run.scope === null) throw new ReplayRefusedError(`Run ${recorded.runId} has no review, so no finding has a demand`);
  const numbers = findingNumbers(review);
  const findings = (review.ranking ?? []).map((finding): FindingDemand => {
    const origin = originOf(review, finding.id);
    return {
      finding: finding.id,
      number: numbers.get(finding.id) ?? 0,
      severity: finding.severity,
      demand: demandOf(review, finding.id),
      acts: actsOf(review, finding.id),
      decision: decisionOf(review, finding.id)?.decision ?? null,
      origin: origin === null ? null : { value: origin.value, by: origin.by, addedLine: origin.addedLine },
      answered: standingAnswer(review, finding.id) !== null,
    };
  });
  const responses = Object.fromEntries(severities.map((severity) => [severity, recordedResponse(review.configuration, severity)])) as Record<Severity, RecordedResponse | null>;
  return { runId: recorded.runId, decisions: options.decisions == null ? 'run' : 'replay', responses, findings, differences: options.compare ? differencesOf(run, findings) : null };
}

/**
 * The run `recorded` folded whole, refused when it holds an event this
 * engine cannot read; or, with the output directory of a replay of its
 * decider, the run at its decisions with the replay's decisions
 * (`replayedRun`), which reads no event after them.
 */
export function decidedRun(recorded: RecordedRun, decisions: string | null): RunState {
  if (decisions !== null) return replayedRun(recorded, decisions);
  const unknown = firstUnknownEvent(recorded.events);
  if (unknown !== null) throw new ReplayRefusedError(`Run ${recorded.runId} holds ${unknown.kind}@${String(unknown.version)} at sequence ${String(unknown.sequence)}, written by engine ${unknown.engine}, which this engine cannot read`);
  return foldRun(recorded.events);
}
