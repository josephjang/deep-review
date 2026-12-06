/**
 * The reducers of the fix pass's events (R3, R5, R6, R9, R12, R17, R18 of
 * the fix pass), registered by `fold.ts` beside the review's. Each refuses
 * a history the engine could not have written: a second plan, a plan of
 * routes the findings' decisions do not give (R6 of the decision step), a
 * plan of checks the survey did not give, a batch out
 * of its cluster's order or over the pinned size, a run of a
 * check whose phase is not running, two runs of one kind in a phase, an
 * answer for a unit that does not exist, a revision no answer or check
 * accounts for, commits on a run without a report, a claim of a file
 * another cluster holds (R3 of commit series integrity), a continuation
 * into the fix pass of a run that has no report or fixes already (R6 of
 * fix pass continuation), a series of commits that does not start at the
 * run's head or commits nothing new (R8 of answers). Of the records of
 * resumable runs, they refuse a check started or run again when its last
 * current run is its result, a run at version 3 with no start of its own,
 * a write back after a check that never started, a series prepared while
 * another is open or created otherwise than prepared, and a reopening of
 * other units than those the run budget left not attempted. Of the
 * documentation step's (R2, TD2 of the documentation step), they refuse a
 * second plan, a plan while the run budget leaves a unit of the fixes not
 * attempted or with no revision of the fixes, and a plan that leaves out
 * a `drift` line of the fixes or lists one no answer of the fixes holds.
 */
import { answersFindings, batchKeySchema, clusterIdSchema, fixPhases, isCheckPhase, isEditingPhase, repairUnitKey, type Phase } from '../review/vocabulary.ts';
import { originOf, standingAnswer, withApplied } from './answer-state.ts';
import { demandOf } from './demand-state.ts';
import type { CheckRan, CheckStarted, ChecksPlannedV1, ChecksPlannedV2, ChecksPlannedV3, ClaimsLost, CommitsCreated, CommitsDropped, CommitsPrepared, DocumentationPlanned, FilesClaimed, FixesPlanned, FoldedDecision, FixesReplanned, FixPinned, FixPinnedV2, FixRecorded, FixRecordedV4, FixRecordedV5, FixReopened, FixSettingsRecorded, TreeRestored, TreeRevised, UnitUnattempted } from './events.ts';
import { batchOf, baseKinds, comparableKinds, driftLineKey, budgetStoppedUnits, claimRefusal, documentationReadiness, claimsOfRound, emptyFixState, exactPath, firstRoundHolders, firstRoundSettled, heldByAnother, heldByOthers, holdersKeyedBy, isNotAttempted, lastAnswerOf, lastCurrentRun, lastFreshRun, nextSeries, openStart, plannedCheckOfV2, roundOf, routeOf, runHead, runStanding, secondCut, secondRoundFiles, settledClusters, takenOnBase, unitIdsOf, type ChecksPlanned, type CheckRunState, type CheckStartState, type FixState, type PathHolder, type PlannedCheck, type ReopeningState, type RestorationState } from './fix-state.ts';
import type { DecodedEvent, FoldDrafts, Reducer, RunState } from './fold.ts';
import { answered, invalid, requireReview, requireRunning, requireUnanswered, withFreshAttempts, withReview, type ReviewState } from './review-fold.ts';
import { recordedSetting } from './settings-state.ts';
import { lastSurvey } from './survey-state.ts';

/** The run, which must be configured for review with the fix pass. */
function requireFix(state: RunState | undefined, event: DecodedEvent): { current: RunState; review: ReviewState; fix: FixState } {
  const { current, review } = requireReview(state, event);
  if (review.fix === null) throw invalid(event, `has ${event.kind} on a run configured without the fix pass`);
  return { current, review, fix: review.fix };
}

const withFix = (current: RunState, review: ReviewState, fix: FixState, event: DecodedEvent, units: ReviewState['units'] = review.units): RunState => withReview(current, { ...review, fix, units }, event);

/** The phases of `phases` the run was configured with, for a reducer that moves phases back to pending: a run an older engine configured keeps the documentation step (R11 of the documentation step) and the checks on the base (R10 of the facts before a merge) skipped. */
const configuredPhases = <P extends Phase>(review: Pick<ReviewState, 'documentationStep' | 'baseChecksStep'>, phases: readonly P[]): P[] =>
  phases.filter((phase) => (phase !== 'documentation' || review.documentationStep) && (phase !== 'base-checks' || review.baseChecksStep));

/** The checks of a version 1 plan, recorded at configuration by the manifest rules (R8 of the fix pass), on a run configured before the survey existed. */
const checksPlannedV1: Reducer<ChecksPlannedV1> = (state, payload, event) => {
  const { current, review, fix } = requireFix(state, event);
  if (fix.checks.planned !== null) throw invalid(event, 'plans its checks twice');
  if (review.survey !== null) throw invalid(event, 'plans its checks by the manifest rules on a run its survey decides them for');
  const baseline = review.phases['baseline-checks'].status;
  if (baseline === 'completed' || baseline === 'degraded') throw invalid(event, `plans its checks after the baseline phase ${baseline}`);
  const planned: ChecksPlanned = { checks: payload.checks.map((check) => (check.origin === 'flag' ? { ...check, origin: 'setting', layer: 'flag', source: null } : { ...check, origin: check.origin, layer: null, source: null })), manager: payload.manager };
  return withFix(current, review, { ...fix, checks: { ...fix.checks, planned } }, event);
};

/**
 * The checks of a version 2 or 3 plan, recorded when the survey phase
 * completes (R6, R15 of the repository survey): once, while the phase
 * runs, standing on a recorded survey or on the run going on without
 * one. A check the survey decided is the last answer's command for its
 * kind, with its source and basis, and no tool missing; one nobody
 * decided is a kind that answer gave no command. A setting's is the
 * setting the run recorded for its kind, with its layer, unless a flag
 * gave it, and the survey's and nobody's are kinds no recorded setting
 * settles (R11 of the configuration). A flag's is not checked, since the
 * flags are not on the ledger: a run that recorded no settings has only
 * those, so it refuses a setting of any other layer, and on one that did a
 * flag settles its kind over the record for the invocation that gives it.
 */
function planFromSurvey(state: RunState | undefined, checks: readonly PlannedCheck[], event: DecodedEvent): RunState {
  const { current, review, fix } = requireFix(state, event);
  if (fix.checks.planned !== null) throw invalid(event, 'plans its checks twice');
  if (review.survey === null) throw invalid(event, 'plans its checks from a survey on a run configured before the survey existed');
  requireRunning(review, event, 'survey');
  const answer = lastSurvey(review.survey);
  if (answer === null && review.survey.failure === null) throw invalid(event, 'plans its checks before its survey is recorded or the run goes on without one');
  for (const check of checks) {
    const recorded = recordedSetting(review.configuration, `checks.${check.kind}`);
    if (check.origin === 'setting') {
      // A flag settles its kind for the invocation that gives it, over what the run recorded, and is not on the ledger (TD6 of the repository survey).
      if (check.layer === 'flag') continue;
      if (recorded === undefined) throw invalid(event, `plans the ${check.kind} check as a setting of ${String(check.layer)}, which the run never recorded`);
      const command = recorded.value === false ? null : recorded.value;
      if (recorded.value === null || command !== check.command || recorded.layer !== check.layer) throw invalid(event, `plans the ${check.kind} check as a setting of ${String(check.layer)}, which is not the setting the run recorded for it`);
      continue;
    }
    if (recorded !== undefined && recorded.value !== null) throw invalid(event, `plans the ${check.kind} check as the survey's, which a setting the run recorded settles`);
    const surveyed = answer?.checks?.find((entry) => entry.kind === check.kind) ?? null;
    if (surveyed === null) throw invalid(event, `plans the ${check.kind} check as the survey's, which surveyed no such kind`);
    if (check.origin === 'none') {
      if (surveyed.command !== null) throw invalid(event, `plans no ${check.kind} check, for which the survey gave ${JSON.stringify(surveyed.command)}`);
      continue;
    }
    const same = surveyed.command === check.command && surveyed.missingTool === null && surveyed.basis === check.source?.basis && surveyed.source?.path === check.source.path && surveyed.source.quote === check.source.quote;
    if (!same) throw invalid(event, `plans ${JSON.stringify(check.command)} for the ${check.kind} check, which is not the survey's runnable command for it`);
  }
  const planned: ChecksPlanned = { checks, manager: null };
  return withFix(current, review, { ...fix, checks: { ...fix.checks, planned } }, event);
}

/** A version 2 plan, whose flag reads as a setting of the flag layer. */
const checksPlannedV2: Reducer<ChecksPlannedV2> = (state, payload, event) => planFromSurvey(state, payload.checks.map(plannedCheckOfV2), event);

/** A version 3 plan, a setting's check with its layer (R11 of the configuration). */
const checksPlannedV3: Reducer<ChecksPlannedV3> = (state, payload, event) => planFromSurvey(state, payload.checks, event);

/**
 * Why `routeOf` does not give the finding of `decision` the route a plan
 * recorded, for the fold's refusal: the setting that holds it, a person's
 * origin that contradicts its decision and holds it, or else its decision
 * and its standing answer (Table 2 of what a review asks).
 */
function routeCause(review: ReviewState, decision: FoldedDecision): string {
  const demand = demandOf(review, decision.id);
  if (demand.setting !== null) return `though the setting ${demand.setting.name} = ${demand.setting.value} holds it`;
  if (demand.reason === 'contradicted') return `though a person's origin ${String(originOf(review, decision.id)?.value)} contradicts its ${decision.decision} decision and holds it`;
  const answer = standingAnswer(review, decision.id);
  return `which its ${decision.decision} decision${answer === null ? '' : ' and its answer'} do${answer === null ? 'es' : ''} not`;
}

const fixesPlanned: Reducer<FixesPlanned> = (state, payload, event) => {
  const { current, review, fix } = requireFix(state, event);
  requireRunning(review, event, 'fixes');
  if (fix.plan !== null) throw invalid(event, 'plans its fixes twice');
  // Every ranked finding is routed once, and only those.
  const ranked = (review.ranking ?? []).map((finding) => finding.id);
  const routed = payload.routes.map((route) => route.id);
  if (new Set(routed).size !== routed.length || routed.length !== ranked.length || !ranked.every((id) => routed.includes(id))) {
    throw invalid(event, `routes [${routed.join(', ')}], which is not every ranked finding [${ranked.join(', ')}] once`);
  }
  // A run with the decision step routes each finding by its demand, its recorded decision and its standing answer (R6 of the decision step, R4 of answers, Table 2 of what a review asks); one configured before it routed by verdict and angle, which this fold does not recompute.
  if (review.phases.decision.status !== 'skipped') {
    if (ranked.length > 0 && review.decisions === null) throw invalid(event, 'plans its fixes before its findings are decided');
    for (const route of payload.routes) {
      const decision = review.decisions?.find((candidate) => candidate.id === route.id);
      if (decision !== undefined && routeOf(review, route.id) !== route.route) throw invalid(event, `routes ${route.id} ${route.route}, ${routeCause(review, decision)}`);
    }
  }
  const toFixer = new Set(payload.routes.filter((route) => route.route === 'fixer').map((route) => route.id));
  const clustered = new Set<string>();
  const owner = new Map<string, string>();
  payload.clusters.forEach((cluster, index) => {
    if (cluster.id !== `c${String(index + 1)}` || !clusterIdSchema.safeParse(cluster.id).success) throw invalid(event, `numbers cluster ${String(index + 1)} ${cluster.id}`);
    for (const id of cluster.findingIds) {
      if (!toFixer.has(id)) throw invalid(event, `clusters finding ${id}, which is not routed to a fixer`);
      if (clustered.has(id)) throw invalid(event, `clusters finding ${id} twice`);
      clustered.add(id);
    }
    for (const file of cluster.files) {
      const first = owner.get(file);
      if (first !== undefined) throw invalid(event, `gives file ${file} to clusters ${first} and ${cluster.id}`);
      owner.set(file, cluster.id);
    }
  });
  const unclustered = [...toFixer].filter((id) => !clustered.has(id));
  if (unclustered.length > 0) throw invalid(event, `routes ${unclustered.join(', ')} to a fixer but clusters none of them`);
  requireBatches(event, payload.routes, payload.clusters, payload.batches, review.configuration.fixes?.batchSize ?? null);
  return withFix(current, review, { ...fix, plan: payload }, event);
};

/**
 * The second round's plan (R21; R4 of commit series integrity): once,
 * after the first round settled; each finding it takes was answered
 * blocked in the first round on the files it names, each owned or claimed
 * at any time of the round by another first-round cluster; its clusters
 * are numbered on from the first round's, hold those findings once each,
 * and own each finding's first cluster's files, the files that cluster
 * claimed and the files it needed, no file twice; and its batches are held
 * to its clusters as the first round's are. Which findings qualify is
 * checked, not recomputed, so a later engine with another rule reads this
 * plan as it was made; a history without claims folds as it did before
 * claims existed.
 */
const fixesReplanned: Reducer<FixesReplanned> = (state, payload, event) => {
  const { current, review, fix } = requireFix(state, event);
  requireRunning(review, event, 'fixes');
  const plan = fix.plan;
  if (plan === null) throw invalid(event, 'plans a second round before the first');
  if (fix.secondRound !== null) throw invalid(event, 'plans its second round twice');
  if (!firstRoundSettled(fix)) throw invalid(event, 'plans its second round before every batch of the first settled');
  const claims = claimsOfRound(fix, 1);
  const heldBy = firstRoundHolders(plan.clusters, claims);
  const filesOf = new Map<string, readonly string[]>();
  for (const entry of payload.blocked) {
    if (filesOf.has(entry.id)) throw invalid(event, `takes finding ${entry.id} into its second round twice`);
    const own = plan.clusters.find((cluster) => cluster.findingIds.includes(entry.id));
    const answer = lastAnswerOf(fix, entry.id)?.finding;
    if (own === undefined || answer?.status !== 'blocked') throw invalid(event, `takes finding ${entry.id} into its second round, which the first round did not answer blocked`);
    if (new Set(entry.requiredFiles).size !== entry.requiredFiles.length || !entry.requiredFiles.every((path) => answer.requiredFiles.includes(path)) || !answer.requiredFiles.every((path) => entry.requiredFiles.includes(path))) {
      throw invalid(event, `gives finding ${entry.id} the files [${entry.requiredFiles.join(', ')}], not the ones it was blocked on [${answer.requiredFiles.join(', ')}]`);
    }
    const foreign = entry.requiredFiles.filter((path) => !heldByAnother(heldBy, path, own.id));
    if (foreign.length > 0) throw invalid(event, `takes finding ${entry.id} into its second round for ${foreign.join(', ')}, which no other first-round cluster owned or claimed`);
    filesOf.set(entry.id, secondRoundFiles(own, claims, entry.requiredFiles));
  }
  const owner = new Map<string, string>();
  const taken = new Set<string>();
  payload.clusters.forEach((cluster, index) => {
    const number = plan.clusters.length + index + 1;
    if (cluster.id !== `c${String(number)}`) throw invalid(event, `numbers second-round cluster ${String(index + 1)} ${cluster.id}, not c${String(number)}`);
    for (const id of cluster.findingIds) {
      if (!filesOf.has(id)) throw invalid(event, `clusters finding ${id} in its second round, which it does not take`);
      if (taken.has(id)) throw invalid(event, `clusters finding ${id} twice in its second round`);
      taken.add(id);
    }
    const expected = [...new Set(cluster.findingIds.flatMap((id) => filesOf.get(id)!))].sort();
    if (expected.length !== cluster.files.length || expected.some((path, position) => [...cluster.files].sort()[position] !== path)) {
      throw invalid(event, `gives second-round cluster ${cluster.id} the files [${cluster.files.join(', ')}], not its findings' [${expected.join(', ')}]`);
    }
    for (const path of cluster.files) {
      const first = owner.get(path);
      if (first !== undefined) throw invalid(event, `gives file ${path} to second-round clusters ${first} and ${cluster.id}`);
      owner.set(path, cluster.id);
    }
  });
  const untaken = [...filesOf.keys()].filter((id) => !taken.has(id));
  if (untaken.length > 0) throw invalid(event, `takes ${untaken.join(', ')} into its second round but clusters none of them`);
  requireBatches(event, plan.routes, payload.clusters, payload.batches, review.configuration.fixes?.batchSize ?? null);
  return withFix(current, review, { ...fix, secondRound: payload }, event);
};

/**
 * Hold a plan's batches to its clusters (R18): each cluster's batches,
 * numbered `<cluster>-1` upward in the order they appear, hold its
 * findings once each, in its order, none more than the pinned batch size;
 * and the batches appear in the rank of their first finding, the order
 * they are launched in.
 */
function requireBatches(event: DecodedEvent, routes: FixesPlanned['routes'], clusters: FixesPlanned['clusters'], batches: FixesPlanned['batches'], batchSize: number | null): void {
  if (batchSize === null) throw invalid(event, 'plans batches on a run that pinned no batch size');
  const rank = new Map(routes.map((route, index) => [route.id, index]));
  // Per cluster, the batches seen so far and the findings they hold.
  const seen = new Map<string, { batches: number; findings: string[] }>();
  let previous = -1;
  for (const batch of batches) {
    const { batches: numbered, findings: done } = seen.get(batch.cluster) ?? { batches: 0, findings: [] };
    const cluster = clusters.find((candidate) => candidate.id === batch.cluster);
    if (cluster === undefined) throw invalid(event, `plans batch ${batch.key} for cluster ${batch.cluster}, which it does not plan`);
    if (batch.key !== `${batch.cluster}-${String(numbered + 1)}` || !batchKeySchema.safeParse(batch.key).success) throw invalid(event, `numbers batch ${String(numbered + 1)} of cluster ${batch.cluster} ${batch.key}`);
    if (batch.findingIds.length > batchSize) throw invalid(event, `puts ${String(batch.findingIds.length)} findings in batch ${batch.key}, more than the pinned size ${String(batchSize)}`);
    const expected = cluster.findingIds.slice(done.length, done.length + batch.findingIds.length);
    if (batch.findingIds.some((id, index) => id !== expected[index])) throw invalid(event, `gives batch ${batch.key} [${batch.findingIds.join(', ')}], not the next of cluster ${cluster.id}'s findings in order`);
    const first = rank.get(batch.findingIds[0]!)!;
    if (first < previous) throw invalid(event, `plans batch ${batch.key} after a batch whose first finding ranks below its own`);
    previous = first;
    seen.set(batch.cluster, { batches: numbered + 1, findings: [...done, ...batch.findingIds] });
  }
  for (const cluster of clusters) {
    if ((seen.get(cluster.id)?.findings.length ?? 0) !== cluster.findingIds.length) throw invalid(event, `leaves findings of cluster ${cluster.id} in no batch`);
  }
}

/**
 * The phase's running attempt and the planned command of a kind, which a
 * check's start and run must name; refused before the checks are planned
 * or for a kind with no command, and on the base for a kind the phase
 * does not take (`takenOnBase`, R1, TD4 of the facts before a merge).
 */
function requirePlannedCheck(review: ReviewState, fix: FixState, event: DecodedEvent, payload: Pick<CheckStarted, 'phase' | 'attempt' | 'kind' | 'command'>, verb: string): void {
  requireRunning(review, event, payload.phase, payload.attempt);
  const planned = fix.checks.planned?.checks.find((check) => check.kind === payload.kind);
  if (planned === undefined) throw invalid(event, `${verb} the ${payload.kind} check before the checks are planned`);
  if (planned.command === null) throw invalid(event, `${verb} the ${payload.kind} check, which has no command`);
  if (planned.command !== payload.command) throw invalid(event, `${verb} ${JSON.stringify(payload.command)} for the ${payload.kind} check, pinned as ${JSON.stringify(planned.command)}`);
  if (payload.phase === 'base-checks' && !takenOnBase({ ...review, fix }, payload.kind)) {
    throw invalid(event, `${verb} the ${payload.kind} check on the base, which takes only [${baseKinds(fix).join(', ')}], and build while another of them is due`);
  }
}

/** The run state of a check's run as the fold keeps it: its record, the revisions the ledger held before it (TD3 of resumable runs), and the run it replaces, if any. */
const runState = (fix: FixState, payload: CheckRan, replaced: CheckRunState | null): CheckRunState => ({ ...payload, revisionsBefore: fix.revisions.length, replacedAt: replaced === null ? null : fix.checks.runs[payload.phase].indexOf(replaced) });

/**
 * A version 1 or 2 run of a check, which replaces nothing: the kind must
 * have no current run in its phase, none yet or only runs a later
 * revision made old (TD3 of resumable runs), and in answer-checks none
 * for the current answer pass (R5 of answers).
 */
const checkRan: Reducer<Omit<CheckRan, 'replaces' | 'skipReason'>> = (state, payload, event) => {
  const { current, review, fix } = requireFix(state, event);
  requirePlannedCheck(review, fix, event, payload, 'runs');
  if (lastCurrentRun({ ...review, fix }, payload.phase, payload.kind) !== null) throw invalid(event, `runs the ${payload.kind} check twice in ${payload.phase}${payload.phase === 'answer-checks' ? ' for one answer pass' : ''}`);
  const runs = { ...fix.checks.runs, [payload.phase]: [...fix.checks.runs[payload.phase], runState(fix, { ...payload, replaces: null, skipReason: null }, null)] };
  return withFix(current, review, { ...fix, checks: { ...fix.checks, runs } }, event);
};

/**
 * A version 3 or 4 run of a check (R3, R4, R7 of resumable runs): one that
 * replaces nothing when the kind has no current run in its phase, or one
 * that names the last current run when that run was cut, is the first
 * timeout of the kind in the current attempt, did not pass in a cut
 * attempt, or on the base is a `build` that passed in the worktree of an
 * earlier attempt or was skipped in one with none (`runStanding`). A run that ran has the start of its kind in its
 * attempt, with no run after that start; a skipped one has none. The
 * second cut of a kind in one attempt is a failure, so a cut run never
 * replaces a cut run of its own attempt.
 */
const checkRanV4: Reducer<CheckRan> = (state, payload, event) => {
  const { current, review, fix } = requireFix(state, event);
  requirePlannedCheck(review, fix, event, payload, 'runs');
  const standing = runStanding({ ...review, fix }, payload.phase, payload.kind);
  if (standing === null) throw invalid(event, `runs the ${payload.kind} check again in ${payload.phase}, whose last current run is its result`);
  if (payload.replaces === null && standing.kind !== 'first') throw invalid(event, `runs the ${payload.kind} check in ${payload.phase} as its first, when it has a current run there`);
  if (payload.replaces !== null && (standing.kind !== 'again' || standing.run.attempt !== payload.replaces.attempt || standing.run.outcome !== payload.replaces.outcome)) {
    throw invalid(event, `runs the ${payload.kind} check in ${payload.phase} as replacing a ${payload.replaces.outcome} run at attempt ${String(payload.replaces.attempt)}, which is not its last current run`);
  }
  if (secondCut(standing.kind === 'again' ? standing : null, payload.attempt, payload.outcome)) throw invalid(event, `records a second cut of the ${payload.kind} check in one attempt, which is a failure`);
  if (payload.outcome !== 'skipped' && openStart(fix, payload.phase, payload.kind, payload.attempt) === null) throw invalid(event, `runs the ${payload.kind} check in ${payload.phase} with no start of it in attempt ${String(payload.attempt)}`);
  const runs = { ...fix.checks.runs, [payload.phase]: [...fix.checks.runs[payload.phase], runState(fix, payload, standing.kind === 'again' ? standing.run : null)] };
  return withFix(current, review, { ...fix, checks: { ...fix.checks, runs } }, event);
};

/** A version 3 run of a check, which never names the base, so it has no `skipReason`. */
const checkRanV3: Reducer<Omit<CheckRan, 'skipReason'>> = (state, payload, event, drafts) => checkRanV4(state, { ...payload, skipReason: null }, event, drafts);

/**
 * The start of a check (R7 of resumable runs): while its phase runs at the
 * attempt, of a planned kind with its command, that is due (`runStanding`),
 * and with no start of its own in the attempt that no run came after.
 */
const checkStarted: Reducer<CheckStarted> = (state, payload, event) => {
  const { current, review, fix } = requireFix(state, event);
  requirePlannedCheck(review, fix, event, payload, 'starts');
  if (runStanding({ ...review, fix }, payload.phase, payload.kind) === null) throw invalid(event, `starts the ${payload.kind} check in ${payload.phase}, whose last current run is its result`);
  if (openStart(fix, payload.phase, payload.kind, payload.attempt) !== null) throw invalid(event, `starts the ${payload.kind} check twice in attempt ${String(payload.attempt)} of ${payload.phase} with no run between`);
  const start: CheckStartState = { ...payload, runsBefore: fix.checks.runs[payload.phase].length };
  const starts = { ...fix.checks.starts, [payload.phase]: [...fix.checks.starts[payload.phase], start] };
  return withFix(current, review, { ...fix, checks: { ...fix.checks, starts } }, event);
};

/**
 * A write back after a check that a kill cut short (R7, TD7 of resumable
 * runs): while its phase runs at the attempt, for a check of the phase,
 * by its kind and an attempt no later, that the ledger holds a start or a
 * run of. It changes nothing the run expects: the bytes it writes are the
 * ones the run expected already.
 */
const treeRestored: Reducer<TreeRestored> = (state, payload, event) => {
  const { current, review, fix } = requireFix(state, event);
  requireRunning(review, event, payload.phase, payload.attempt);
  const { kind, attempt } = payload.check;
  if (attempt > payload.attempt) throw invalid(event, `writes back after the ${kind} check of attempt ${String(attempt)}, past the phase's attempt ${String(payload.attempt)}`);
  const known = [...fix.checks.starts[payload.phase], ...fix.checks.runs[payload.phase]].some((check) => check.kind === kind && check.attempt === attempt);
  if (!known) throw invalid(event, `writes back after the ${kind} check of attempt ${String(attempt)} in ${payload.phase}, which never started there`);
  const restoration: RestorationState = { ...payload, checksBefore: review.checks.length };
  return withFix(current, review, { ...fix, restorations: [...fix.restorations, restoration] }, event);
};

/**
 * An answer of an editing unit. Its comparisons with the base are the
 * repair's alone, of the kinds that failed or timed out there
 * (`comparableKinds`), once each (R2, TD6 of the facts before a merge):
 * the engine drops any other entry before it records the answer. Its
 * validation entries cite runs only in a run configured at
 * `review.configured@9`, and a run found in the record has its place from
 * 1 (R7 of runs on the record).
 */
const fixRecorded: Reducer<FixRecordedV5> = (state, payload, event, drafts: FoldDrafts) => {
  const { current, review, fix } = requireFix(state, event);
  requireRunning(review, event, payload.phase);
  const cited = payload.findings.flatMap((finding) => finding.validation.flatMap((entry) => entry.runs));
  if (cited.length > 0 && !review.citedRuns) throw invalid(event, `cites runs in the validation of ${payload.phase}:${payload.key}, which a run configured before runs on the record does not`);
  if (cited.some((run) => run.found !== null && run.found.at < 1)) throw invalid(event, `records a run of the validation of ${payload.phase}:${payload.key} before the first place of its record`);
  if (payload.comparisons.length > 0 && payload.phase !== 'repair') throw invalid(event, `compares checks with the base in ${payload.phase}:${payload.key}, which only the repair does`);
  const comparable = comparableKinds(fix);
  const compared = new Set<string>();
  for (const { kind } of payload.comparisons) {
    if (!comparable.includes(kind)) throw invalid(event, `compares the ${kind} check with the base, where it did not fail or time out`);
    if (compared.has(kind)) throw invalid(event, `compares the ${kind} check with the base twice`);
    compared.add(kind);
  }
  const ids = unitIdsOf(review, payload.phase, payload.key);
  if (ids === null) throw invalid(event, `records an answer for ${payload.phase}:${payload.key}, which the phase does not have`);
  requireUnanswered(review, event, { phase: payload.phase, key: payload.key });
  if (isNotAttempted(fix, payload.phase, payload.key)) throw invalid(event, `records an answer for ${payload.phase}:${payload.key} after it failed`);
  const given = payload.findings.map((finding) => finding.id);
  if (given.length !== ids.length || !ids.every((id) => given.includes(id))) throw invalid(event, `answers [${given.join(', ')}] for ${payload.phase}:${payload.key}, which holds [${ids.join(', ')}]`);
  // A violation is a reported file another cluster of the unit's round holds, by the plan or by a claim folded before the answer (R6 of commit series integrity), and that holder is kept with it; the repair, the only unit of its phase, has none.
  const others = payload.phase === 'fixes' ? heldByOthers(fix, payload.key, exactPath) : new Map<string, PathHolder>();
  const named = new Set(payload.findings.flatMap((finding) => finding.files));
  const holders: [string, PathHolder][] = [];
  for (const path of payload.violations) {
    const holder = others.get(path);
    if (holder === undefined || !named.has(path)) throw invalid(event, `records a violation on ${path}, which is not a reported file another cluster holds`);
    holders.push([path, holder]);
  }
  const answers = { ...fix.answers, [payload.phase]: { ...fix.answers[payload.phase], [payload.key]: payload } };
  const violationHolders = holders.length === 0 ? fix.violationHolders : { ...fix.violationHolders, [payload.key]: Object.fromEntries(holders) };
  // A fixer that made the edit a person's answer owed applies that answer: a fixes-phase batch, for an answer a read-only run recorded before its continuation, or an answer pass (TD4 of answers). The repair answers checks and the documentation step its items, not findings, as `answeredUnits` records.
  const personAnswers = answersFindings(payload.phase) ? withApplied(review.answers, { phase: payload.phase, key: payload.key }, payload.findings) : review.answers;
  return withReview(current, { ...review, answers: personAnswers, fix: { ...fix, answers, violationHolders }, units: answered(review, drafts, { phase: payload.phase, key: payload.key }, payload.workerId) }, event);
};

/** The findings of an answer recorded before version 5, whose validation entries cite no run. */
const withoutRuns = (findings: FixRecorded['findings']): FixRecordedV5['findings'] => findings.map((finding) => ({ ...finding, validation: finding.validation.map((entry) => ({ ...entry, runs: [] })) }));

/** An answer recorded at version 4, whose validation entries cite no run. */
const fixRecordedV4: Reducer<FixRecordedV4> = (state, payload, event, drafts) => fixRecorded(state, { ...payload, findings: withoutRuns(payload.findings) }, event, drafts);

/** An answer recorded before version 4, which holds no comparison with the base and cites no run. */
const fixRecordedV3: Reducer<FixRecorded> = (state, payload, event, drafts) => fixRecorded(state, { ...payload, findings: withoutRuns(payload.findings), comparisons: [] }, event, drafts);

const treeRevised: Reducer<TreeRevised> = (state, payload, event) => {
  const { current, review, fix } = requireFix(state, event);
  requireRunning(review, event, payload.phase);
  const { source } = payload;
  switch (source.kind) {
    case 'fix': {
      if (!isEditingPhase(payload.phase)) throw invalid(event, `revises the tree for an answer in ${payload.phase}, which no fixer runs in`);
      const answer = fix.answers[payload.phase][source.key];
      if (answer === undefined || answer.workerId !== source.workerId) throw invalid(event, `revises the tree for ${payload.phase}:${source.key} by worker ${source.workerId}, whose answer is not recorded`);
      const ids = new Set(answer.findings.map((finding) => finding.id));
      const revisedBefore = new Set(fix.revisions.filter((revision) => revision.phase === payload.phase && revision.source.kind === 'fix' && revision.source.key === source.key).flatMap((revision) => revision.change.findings));
      for (const id of payload.change.findings) {
        if (!ids.has(id)) throw invalid(event, `revises the tree for ${id}, which ${payload.phase}:${source.key} did not answer`);
        if (revisedBefore.has(id)) throw invalid(event, `revises the tree for ${id} twice`);
      }
      break;
    }
    case 'check': {
      if (!isCheckPhase(payload.phase)) throw invalid(event, `revises the tree for the ${source.check} check in ${payload.phase}, which runs no check`);
      const run = lastFreshRun(fix, payload.phase, source.check);
      if (run === null || run.outcome === 'skipped') throw invalid(event, `revises the tree for the ${source.check} check, which did not run in ${payload.phase}`);
      break;
    }
    case 'attempt': {
      if (!isEditingPhase(payload.phase)) throw invalid(event, `revises the tree for an attempt in ${payload.phase}, which no fixer runs in`);
      const ids = unitIdsOf(review, payload.phase, source.key);
      if (ids === null) throw invalid(event, `revises the tree for an attempt of ${payload.phase}:${source.key}, which the phase does not have`);
      // The attempt's failure, or its loss, is folded first, in the same append.
      if (!(review.units[payload.phase][source.key]?.failures ?? []).some((failure) => failure.workerId === source.workerId)) {
        throw invalid(event, `revises the tree for an attempt of ${payload.phase}:${source.key} by worker ${source.workerId}, which did not fail`);
      }
      const revisedBefore = new Set(fix.revisions.filter((revision) => revision.source.kind === 'attempt' && revision.source.workerId === source.workerId).flatMap((revision) => revision.change.findings));
      for (const id of payload.change.findings) {
        if (!ids.includes(id)) throw invalid(event, `revises the tree for ${id}, which ${payload.phase}:${source.key} does not hold`);
        if (revisedBefore.has(id)) throw invalid(event, `revises the tree for ${id} twice for one attempt`);
      }
      break;
    }
  }
  return withFix(current, review, { ...fix, revisions: [...fix.revisions, payload] }, event);
};

/**
 * The files one batch claimed (R1, R3, R6 of commit series integrity),
 * while the fixes phase runs: the batch is one the plan has, of the
 * cluster the event names, and each file is held by no cluster of the
 * batch's round, neither owned nor claimed by another cluster that has
 * not settled, nor claimed by this cluster while it holds it already. The
 * cluster then holds each file, the latest claimant of it.
 */
const filesClaimed: Reducer<FilesClaimed> = (state, payload, event) => {
  const { current, review, fix } = requireFix(state, event);
  requireRunning(review, event, 'fixes');
  const batch = batchOf(fix, payload.key);
  if (batch === null) throw invalid(event, `claims files for ${payload.key}, which the plan does not have`);
  if (batch.cluster !== payload.cluster) throw invalid(event, `claims files for ${payload.key} under cluster ${payload.cluster}, not its cluster ${batch.cluster}`);
  const round = roundOf(fix, payload.key);
  const holders = holdersKeyedBy(fix, round, exactPath);
  const settled = settledClusters(fix, round);
  for (const file of payload.files) {
    const holder = holders.get(file.path);
    if (holder === undefined) continue;
    const refusal = claimRefusal(holder, payload.cluster, settled);
    if (refusal === null) continue;
    const why = refusal === 'owned' ? `which cluster ${holder.cluster} owns` : holder.cluster === payload.cluster ? 'which its cluster holds already' : `which cluster ${holder.cluster} holds and has not settled`;
    throw invalid(event, `claims ${file.path} for ${payload.key}, ${why}`);
  }
  const claims = [...fix.claims, ...payload.files.map((file) => ({ path: file.path, cluster: payload.cluster, key: payload.key, round, claimedAt: file.claimedAt }))];
  return withFix(current, review, { ...fix, claims }, event);
};

/** Claim markers the engine left out of the ledger (R3, review F9), while the fixes phase runs; the markers named the unit and the cluster, which need not be the plan's. */
const claimsLost: Reducer<ClaimsLost> = (state, payload, event) => {
  const { current, review, fix } = requireFix(state, event);
  requireRunning(review, event, 'fixes');
  const lostClaims = [...fix.lostClaims, ...payload.files.map((file) => ({ ...file, unit: payload.unit, cluster: payload.cluster }))];
  return withFix(current, review, { ...fix, lostClaims }, event);
};

const unitUnattempted: Reducer<UnitUnattempted> = (state, payload, event) => {
  const { current, review, fix } = requireFix(state, event);
  requireRunning(review, event, payload.phase);
  if (unitIdsOf(review, payload.phase, payload.key) === null) throw invalid(event, `settles ${payload.phase}:${payload.key}, which the phase does not have`);
  requireUnanswered(review, event, { phase: payload.phase, key: payload.key });
  if (isNotAttempted(fix, payload.phase, payload.key)) throw invalid(event, `settles ${payload.phase}:${payload.key} as not attempted twice`);
  const notAttempted = { ...fix.notAttempted, [payload.phase]: { ...fix.notAttempted[payload.phase], [payload.key]: { cause: payload.cause, reason: payload.reason } } };
  return withFix(current, review, { ...fix, notAttempted }, event);
};

/**
 * The plan of the documentation step (R2, TD2, TD11, TD12 of the
 * documentation step): once, while the phase runs, with no unit of the
 * fixes the run budget left not attempted, since a reopened fix pass would
 * launch it after the plan, and with a revision of the fixes, since a run
 * whose fixes changed nothing has no step. Each line it lists is a
 * `drift` line of the answer of the batch it names, with the same file and
 * text, and each `drift` line of each answer of the fixes is listed once,
 * two equal lines of one answer being two lines; so a line no item holds
 * came after the plan, from the repair or an answer pass. Which lines it
 * holds is checked, not how it groups them, so a later engine with
 * another rule of groups reads it as it was made, as the second round's
 * plan is read; and the fold reads no worktree, so it does not resolve a
 * path again.
 */
const documentationPlanned: Reducer<DocumentationPlanned> = (state, payload, event) => {
  const { current, review, fix } = requireFix(state, event);
  requireRunning(review, event, 'documentation');
  if (fix.documentation !== null) throw invalid(event, 'plans its documentation step twice');
  const readiness = documentationReadiness(fix);
  if (readiness.kind === 'budget') throw invalid(event, `plans its documentation step while the run budget leaves ${readiness.keys.join(', ')} of the fixes not attempted`);
  if (readiness.kind === 'no-fixes-revision') throw invalid(event, 'plans its documentation step for fixes that revised nothing');
  // How many times each line of the answers of the fixes is not listed yet.
  const unlisted = new Map<string, number>();
  for (const [key, answer] of Object.entries(fix.answers.fixes)) {
    for (const line of answer.drift) unlisted.set(driftLineKey(key, line), (unlisted.get(driftLineKey(key, line)) ?? 0) + 1);
  }
  for (const item of payload.items) {
    for (const line of item.drift) {
      const left = unlisted.get(driftLineKey(line.key, line)) ?? 0;
      if (left === 0) throw invalid(event, `plans the drift line ${JSON.stringify(line.what)} on ${line.file} for ${line.key} under ${item.id}, which no answer of the fixes holds, or holds fewer times than the plan lists it`);
      unlisted.set(driftLineKey(line.key, line), left - 1);
    }
  }
  const left = [...unlisted].filter(([, count]) => count > 0).map(([line]) => line);
  if (left.length > 0) throw invalid(event, `plans its documentation step without the drift lines ${left.join(', ')} of the fixes`);
  return withFix(current, review, { ...fix, documentation: payload }, event);
};

/**
 * A complete read-only run continued into the fix pass (R6, TD1, TD3, TD7
 * of fix pass continuation): once, on an active run that has its report,
 * fixes nothing yet, was surveyed, and decided every ranked finding, since
 * a fix run routes its findings by their decisions (R6 of the decision
 * step); and with the checks planned when the run went on without its
 * survey, which can then record no answer. The configuration reads as a
 * fix run's with the pinned timeout and batch size, the recorded
 * `review.configured` unchanged; the fix state starts empty, with the
 * pin's checks planned when it carries them; the fix phases are
 * pending; the report phase is pending at its attempt, so its next start
 * is the next attempt, and the first report is kept beside the state with
 * the count of worktree checks so far, so the continuation's first check
 * is known as the one whose strays held the user's work (`preRunStrays`);
 * the documentation step of a run configured before it stays skipped, so
 * a continuation by this engine does not give it the step (R11 of the
 * documentation step); and
 * when the checks are not planned, the survey is pending at its attempt
 * too, its unit with fresh attempts, so the surveyor asked for the checks
 * is not out of attempts from the read-only survey's failures. The answer
 * pass's phases stay skipped: the answers recorded on the run are read
 * when the fixes phase plans its routes (R4 of answers). With
 * `answer.pass`, this is one of the two reducers that move a phase out of
 * `skipped` or `completed`.
 */
function pinFix(state: RunState | undefined, payload: Omit<FixPinned, 'plannedChecks'> & { readonly plannedChecks: readonly PlannedCheck[] | null }, settings: FixSettingsRecorded | null, event: DecodedEvent, drafts: FoldDrafts): RunState {
  const { current, review } = requireReview(state, event);
  if (current.status !== 'active') throw invalid(event, `continues into the fix pass a run that is ${current.status}`);
  if (review.report === null) throw invalid(event, 'continues into the fix pass before its report');
  if (review.fix !== null) throw invalid(event, 'continues into the fix pass a run that fixes already');
  if (review.survey === null) throw invalid(event, 'continues into the fix pass a run configured before the survey existed');
  if ((review.ranking?.length ?? 0) > 0 && review.decisions === null) throw invalid(event, 'continues a run configured before the decision step, which routed by verdict and angle');
  if (review.survey.failure !== null && payload.plannedChecks === null) throw invalid(event, 'continues a run that went on without its survey with no checks planned');
  const empty = emptyFixState();
  let fix: FixState;
  let reopened: readonly Phase[];
  let units: ReviewState['units'];
  if (payload.plannedChecks === null) {
    // The survey is asked again for the checks.
    fix = empty;
    reopened = ['report', 'survey'];
    units = withFreshAttempts(review, drafts, 'survey');
  } else {
    // The settings planned every check with the pin, so the survey stays as it finished.
    fix = { ...empty, checks: { ...empty.checks, planned: { checks: payload.plannedChecks, manager: null } } };
    reopened = ['report'];
    units = review.units;
  }
  const phaseStates = { ...review.phases };
  for (const phase of configuredPhases(review, fixPhases)) phaseStates[phase] = { status: 'pending', attempt: 0 };
  for (const phase of reopened) phaseStates[phase] = { status: 'pending', attempt: review.phases[phase].attempt };
  const configuration = { ...review.configuration, fix: true, checks: payload.checks, fixes: payload.fixes, fixSettings: settings };
  return withReview(current, { ...review, configuration, phases: phaseStates, units, fix, report: null, reportSetAsideBy: 'continuation', continuedFrom: { report: review.report, at: event.recordedAt, checkCount: review.checks.length, sequence: event.sequence } }, event);
}

/** A version 1 pin, recorded before the settings existed: its flags' checks read as settings of the flag layer, and it records no fix side. */
const fixPinned: Reducer<FixPinned> = (state, payload, event, drafts) => pinFix(state, { ...payload, plannedChecks: payload.plannedChecks?.map(plannedCheckOfV2) ?? null }, null, event, drafts);

/** A version 2 pin, with the fix side of the settings the continuation resolved (R6 of the configuration). */
const fixPinnedV2: Reducer<FixPinnedV2> = (state, payload, event, drafts) => pinFix(state, payload, payload.settings, event, drafts);

/** Hold a series of commits to the run, as `commits.created` and `commits.prepared` both record one (`commitsCreated`); `verb` names what the event does. */
function requireNextSeries(current: RunState, review: ReviewState, fix: FixState, payload: CommitsCreated, event: DecodedEvent, verb: string): void {
  if (review.report === null) throw invalid(event, `${verb} commits before its report`);
  if (current.scope === null) throw invalid(event, `${verb} commits before its scope is captured`);
  const head = runHead(current);
  if (payload.from !== head) throw invalid(event, `${verb} commits on ${payload.from}, not the run's head ${head}`);
  const next = nextSeries(fix, current.scope.mode);
  if (next.revisions.length === 0) throw invalid(event, `${verb} commits when every one of its ${String(fix.revisions.length)} revisions is committed`);
  const expected: (number | 'change')[] = [...(next.change ? ['change' as const] : []), ...next.revisions.map(({ index }) => index)];
  const given = payload.commits.map((commit) => commit.revision);
  if (given.length !== expected.length || given.some((revision, index) => revision !== expected[index])) throw invalid(event, `${verb} commits for [${given.join(', ')}], not [${expected.join(', ')}]`);
  if (payload.commits.at(-1)!.sha !== payload.to) throw invalid(event, 'moves the branch to a commit that is not its last');
}

/**
 * A series of commits built from the run (R17 of the fix pass, R8 of
 * answers): after a report, from the run's head, which is the scope's head
 * for the first series and the last commit of the one before for a later
 * one; the captured change first in worktree mode, by the first series
 * only; then every revision no series holds yet, once each, in ledger
 * order, and at least one of them. A series prepared before the branch
 * moved (R9 of resumable runs) is completed by this record of it exactly,
 * by the command that prepared it or by the next one.
 */
const commitsCreated: Reducer<CommitsCreated> = (state, payload, event) => {
  const { current, review, fix } = requireFix(state, event);
  requireNextSeries(current, review, fix, payload, event, 'creates');
  if (fix.openSeries !== null && JSON.stringify(fix.openSeries) !== JSON.stringify(payload)) throw invalid(event, `creates a series of commits to ${payload.to} while the series it prepared to ${fix.openSeries.to} is open`);
  return withFix(current, review, { ...fix, commits: [...fix.commits, payload], openSeries: null }, event);
};

/**
 * A series of commits prepared before `commit` moves the branch (R9, TD6
 * of resumable runs): held to the run as a created series is, while no
 * other series is open. The run's head does not move for it, and the next
 * command that reads the head completes or drops it.
 */
const commitsPrepared: Reducer<CommitsPrepared> = (state, payload, event) => {
  const { current, review, fix } = requireFix(state, event);
  if (fix.openSeries !== null) throw invalid(event, `prepares a series of commits while the series to ${fix.openSeries.to} is open`);
  requireNextSeries(current, review, fix, payload, event, 'prepares');
  return withFix(current, review, { ...fix, openSeries: payload }, event);
};

/** An open series dropped, since the branch did not move (R9 of resumable runs): it names the open series by both heads, and the series can be prepared again. */
const commitsDropped: Reducer<CommitsDropped> = (state, payload, event) => {
  const { current, review, fix } = requireFix(state, event);
  const open = fix.openSeries;
  if (open === null || open.from !== payload.from || open.to !== payload.to) throw invalid(event, `drops the series from ${payload.from} to ${payload.to}, which is not the open series`);
  return withFix(current, review, { ...fix, openSeries: null, droppedSeries: [...fix.droppedSeries, open] }, event);
};

/**
 * A complete fix run the run budget stopped, reopened (R11, TD8 of
 * resumable runs): on an active run with its report written that fixes,
 * listing each unit the budget left not attempted, a batch of the fixes,
 * the documentation step, which only version 2 can list, or the repair,
 * once, and only those. Each listed unit is no longer not attempted, so it
 * can launch again, and its failures stay. The report is kept beside the
 * reopening and cleared, and the reopening keeps how many answer passes
 * the run holds and whether the repair answered; `checks`, `repair`, `repair-checks` and `report`
 * are pending at their attempts, `base-checks` too in a run with the
 * checks on the base, whose runs never grow old, so it runs only a kind
 * the reopened pass adds to `baseKinds` (R10 of the facts before a merge),
 * and `fixes` too when a batch of it is
 * listed. In a run with the documentation step, `documentation` is pending
 * at its attempt when `fixes` is, so the step plans after the units the
 * reopening gives back, and when its own unit is listed (TD12 of the
 * documentation step). `checks` opens again in each case, since an answer
 * pass can revise the tree after its last runs. With `fix.pinned` and
 * `answer.pass`, this is one of the three reducers that move a phase out
 * of `completed`, `degraded` or `skipped`.
 */
const fixReopened: Reducer<FixReopened> = (state, payload, event) => {
  const { current, review, fix } = requireFix(state, event);
  if (current.status !== 'active') throw invalid(event, `reopens the fix pass of a run that is ${current.status}`);
  const report = review.report;
  if (report === null) throw invalid(event, 'reopens the fix pass before its report');
  const stopped = budgetStoppedUnits(fix).map((unit) => `${unit.phase}:${unit.key}`);
  const listed = payload.units.map((unit) => `${unit.phase}:${unit.key}`);
  if (listed.length !== stopped.length || !stopped.every((unit) => listed.includes(unit))) throw invalid(event, `reopens [${listed.join(', ')}], not each unit the run budget left not attempted [${stopped.join(', ')}]`);
  const notAttempted = { ...fix.notAttempted };
  for (const unit of payload.units) notAttempted[unit.phase] = Object.fromEntries(Object.entries(notAttempted[unit.phase]).filter(([key]) => key !== unit.key));
  const reopening: ReopeningState = { at: event.recordedAt, units: payload.units, reportBefore: report, answerPassesBefore: review.answerPasses.length, repairAnswered: fix.answers.repair[repairUnitKey] !== undefined };
  const phaseStates = { ...review.phases };
  const fixes = payload.units.some((unit) => unit.phase === 'fixes');
  const documentation = fixes || payload.units.some((unit) => unit.phase === 'documentation');
  const reopenedPhases: Phase[] = [...(fixes ? ['fixes' as const] : []), ...(documentation ? ['documentation' as const] : []), 'checks', 'base-checks', 'repair', 'repair-checks', 'report'];
  for (const phase of configuredPhases(review, reopenedPhases)) phaseStates[phase] = { status: 'pending', attempt: review.phases[phase].attempt };
  return withReview(current, { ...review, phases: phaseStates, report: null, reportSetAsideBy: 'reopened-fix-pass', fix: { ...fix, notAttempted, reopenings: [...fix.reopenings, reopening] } }, event);
};

/** The fix pass's reducers, registered by `fold.ts` beside the review's. */
export const fixReducers = {
  'checks.planned@1': checksPlannedV1,
  'checks.planned@2': checksPlannedV2,
  'checks.planned@3': checksPlannedV3,
  'fixes.planned@1': fixesPlanned,
  'fixes.replanned@1': fixesReplanned,
  'check.started@1': checkStarted,
  'check.started@2': checkStarted,
  'check.ran@1': checkRan,
  'check.ran@2': checkRan,
  'check.ran@3': checkRanV3,
  'check.ran@4': checkRanV4,
  'tree.restored@1': treeRestored,
  'fix.recorded@1': fixRecordedV3,
  'fix.recorded@2': fixRecordedV3,
  'fix.recorded@3': fixRecordedV3,
  'fix.recorded@4': fixRecordedV4,
  'fix.recorded@5': fixRecorded,
  'tree.revised@1': treeRevised,
  'tree.revised@2': treeRevised,
  'tree.revised@3': treeRevised,
  'unit.unattempted@1': unitUnattempted,
  'unit.unattempted@2': unitUnattempted,
  'documentation.planned@1': documentationPlanned,
  'commits.prepared@1': commitsPrepared,
  'commits.created@1': commitsCreated,
  'commits.dropped@1': commitsDropped,
  'files.claimed@1': filesClaimed,
  'claims.lost@1': claimsLost,
  'fix.pinned@1': fixPinned,
  'fix.pinned@2': fixPinnedV2,
  'fix.reopened@1': fixReopened,
  'fix.reopened@2': fixReopened,
} as const;
