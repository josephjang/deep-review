/**
 * What each phase asks of a worker and how it records the answer (R2, R4,
 * R5, R8 of the read-only review; R4, R5, R11 of the fix pass).
 * `invocationFor` turns a planned unit into the launcher's invocation;
 * `contributionOf` turns the receipt into the events the ledger records
 * for it: a contribution when the worker completed and its answer passes
 * the structural checks, with the revisions of the tree an editing unit
 * made, else a failed attempt with the reason.
 */
import { join } from 'node:path';
import type { NewEvent } from '../checkpoint/checkpoint.ts';
import { isDocumentItem, recordedDecisionSchemaV3, type AssessmentRecorded, type CandidatesRecorded, type CandidatesRecordedV2, type DecisionsRecordedV3, type DecisionsRecordedV4, type DeduplicationRecorded, type Lead, type PinnedRole, type RankedFinding, type RankingRecorded, type RecordedCandidate, type RecordedDecision, type RecordedDecisionV3, type RecordedDecisionV4, type CarriedEntry, type RelatedNamed, type ReviewConfiguration, type SurveyRecorded, type TreeRevised, type ValuesRecorded, type VerdictsRecorded, type VerdictsRecordedV2, type VerdictsRecordedV3 } from '../checkpoint/events.ts';
import { decisionOf, decisionsVersionOf, passOf, standingAnswer } from '../checkpoint/answer-state.ts';
import { allBatches, clusterClaims, exactPath, failedAtBaseline, failingBaselineRun, fixPassRevisedPaths, heldByOthers, kindsTakenToBase, lastAnswerOf, lastClaimOf, lastFreshRun, ownedFiles, repairTargets, roundOf, unitRevisions, type CheckRunState, type SpelledHolder } from '../checkpoint/fix-state.ts';
import type { RunState } from '../checkpoint/fold.ts';
import { poolCandidates, type CandidateState, type ReviewState } from '../checkpoint/review-fold.ts';
import { lastSurvey } from '../checkpoint/survey-state.ts';
import { findingsToValue, openOf } from '../checkpoint/value-state.ts';
import type { ArtifactReference, EvidenceStore } from '../evidence/store.ts';
import { hasDocuments, namedVersion } from '../checkpoint/related-state.ts';
import { checkNamerAnswer, type NamerCheckInput } from '../related/names.ts';
import type { AssembledRole } from '../roles/assemble.ts';
import type { InvocationInput } from '../runtime/contract.ts';
import type { WorkerReceipt } from '../runtime/launcher.ts';
import { checkAssessment } from './assessment.ts';
import { checkCitedVerdicts } from './cited-runs.ts';
import { settleClaims, type ClaimsAccess } from './claim-events.ts';
import { leftDocumentsOf } from './documents.ts';
import { StructuralCheckError, structuralCheckPrefix } from './errors.ts';
import { writtenVersion } from './event-versions.ts';
import { writerContribution, type ExplanationEvent } from './explanation.ts';
import { attemptRevisionEvents, comparesWithBase, fixAnswerEvents, type AnswerContext, type RevisionContext } from './fix-events.ts';
import { unitLabel } from './labels.ts';
import { normalizeLocations, worktreeLookup } from './locations.ts';
import { pinnedRole, pinnedWindowsSandbox } from './policy.ts';
import { composeWorkerPrompt } from './prompts.ts';
import type { MachineContext } from './public-text.ts';
import { capturedFiles } from './patch-files.ts';
import { addedLinesOf } from './pull-request-view.ts';
import { snapshotsDirectoryName } from './snapshot.ts';
import {
  checkDecisions,
  checkDeduplication,
  checkMergeRank,
  checkTriageLeads,
  normalizeTriageAccount,
  normalizeTriageChange,
  checkVerdicts,
  deciderOutputSchemaFor,
  fixerOutputSchemaV2,
  outputSchemaOf,
  repairOutputSchema,
  repairOutputSchemaV2,
  triageOutputSchemaV2,
  verifierOutputSchemaFor,
  writerOutputSchemaFor,
  type AssessorOutput,
  type CandidateOutput,
  type DeciderOutput,
  type DeciderOutputV2,
  type DeduplicationOutput,
  type FinderOutput,
  type MergeRankOutput,
  indexedNamerOutputSchema,
  type IndexedNamerOutput,
  type NamerOutput,
  type SurveyorOutput,
  type SweepOutput,
  type TriageOutput,
  type TriageOutputV2,
  type ValuerOutput,
  type VerifierOutput,
  type VerifierOutputV2,
  type VerifierOutputV3,
} from './schemas.ts';
import { settledKinds, unsettledKinds } from './checks/discover.ts';
import { checkSurveyAnswer, offeredUserFiles, type SurveyInputs } from './survey.ts';
import { mergeRankInput, rankedFindings, refutedIn, resolutionOf, survivors, type ReportFinding, type Resolved } from './state.ts';
import type { PlannedBatch } from './fixes.ts';
import { degradesOnNextFailure, fixPlanOf, isAssessorUnit, isValuerUnit, truncated, type Unit } from './steps.ts';
import { assessorTask, deciderTask, deduplicationTask, describeLocation, documentationTask, finderTask, fixerTask, mergeRankTask, namerTask, repairTailBytes, repairTask, surveyTask, sweepTask, triageTask, valuerTask, verifierTask, type AnsweredFinding, type BaselineFailure, type ChangeMessages, type DeciderTaskFinding, type DocumentationTaskDecided, type DocumentationTaskFix, type FixerDecision, type FixerTaskEarlier, type FixerTaskFinding, type NamerTaskInput, type RepairTaskBase, type RepairTaskCheck, type TaskCandidate, type ValuerTaskFinding, type ValuerTaskTexts } from './tasks.ts';
import { checkValues, valueFaults, type ValueCheckInput } from './value-checks.ts';
import { candidateIdPrefix, documentationUnitKey, finderAngles, isEditingPhase, maxRecordedTextLength, repairUnitKey, singleUnitKey, valueUnitKey, type Angle, type AttemptFault, type CandidatePhase, type EditingPhase, type FinderAngle, type VerificationPhase } from './vocabulary.ts';
import { writerTask } from './writer-task.ts';

/**
 * Where a fixes-phase unit claims files (R1, R2 of commit series
 * integrity): its round's claims directory, which the engine has prepared
 * before the launch, the claim command into it, and its live markers.
 */
export interface ClaimsContext extends ClaimsAccess {
  /** The claims directory of a fixes-phase unit's round. */
  readonly directoryOf: (key: string) => string;
  /** The command a fixer runs to claim a file, for its unit and its round's directory, holding `claimPathPlaceholder` for the path. */
  readonly command: (key: string, directory: string) => string;
}

/** What building an invocation needs beyond the unit: the fold, the prompts, the pinned policy and the scope block, the survey's inputs, and for an editing unit its scratch, snapshot command and, in the fixes phase, its claims. */
export interface PhaseContext {
  readonly state: RunState;
  readonly worktree: string;
  readonly roles: ReadonlyMap<string, AssembledRole>;
  readonly configuration: ReviewConfiguration;
  /** The scope block a worker of the unit's phase receives: the surveyor's, without the convention sources, or the one every later worker shares, each rendered once. */
  readonly scopeBlock: (phase: Unit['phase']) => string;
  /** What this invocation knows for the survey, for the surveyor's task. */
  readonly survey: () => SurveyInputs;
  /** The commit messages of the change, for the tasks of the triage, of the namer, of the assessor, of a writer that gives the core of the change and of the valuer, read when first asked for (R6 of the brief of a run; PD8 of the risk of a change; TD7 of the core of the change on the pull request; R2 of the review value of a finding). */
  readonly commitMessages: () => ChangeMessages;
  /** The evidence store, for the frozen logs a repair task quotes. */
  readonly evidence: Pick<EvidenceStore, 'read' | 'pathOf'>;
  /** A fresh scratch directory for an editing worker, outside the reviewed tree and the checkpoint, so its task can name its snapshot directory. */
  readonly newScratch: () => string;
  /** The command a fixer runs to snapshot into a directory, holding `snapshotIndexPlaceholder` for the index. */
  readonly snapshotCommand: (into: string) => string;
  /** Whether the run's editors work in Codex's unelevated Windows sandbox (`editorsUnderUnelevatedSandbox`). */
  readonly unelevatedEditors: boolean;
  /** Whether a read-only worker of the run's runtime is given a scratch directory (`Capabilities.readOnlyScratch`), where a verifier writes its probes (PD9 of runs on the record). */
  readonly readerScratch: boolean;
  /** Where a fixes-phase unit claims files. */
  readonly claims: ClaimsContext;
  /** What the documentation step's task names beyond the fold, the patches of the fixes put in the evidence store when first asked for, before the launch (R2 of the documentation step). */
  readonly documentation: () => DocumentationTaskOptions;
  /** What the writer's launch needs beyond the fold, asked for when it launches; a run that explains its review is given it, and the launch of a writer without it is refused. */
  readonly writer?: () => WriterLaunch;
  /** What the namer's task names beyond the fold and the commit messages, asked for when it launches; a run with the phase `related` is given it, and the launch of a namer without it is refused. */
  readonly namer?: () => NamerLaunch;
  /** What the valuer's task names beyond the fold and the commit messages, asked for when it launches; a run with the valuer is given it, and the launch of a valuer without it is refused. */
  readonly valuer?: () => ValuerLaunch;
  /**
   * Whether the runtime can run a worker without a shell
   * (`Capabilities.withholdShell`), so the writer, which cites lines and
   * runs no code, and the namer and the valuer, which read the words of
   * the change, get none where it can, and elsewhere the read-only sandbox
   * of a verifier (TD8 of the review on the pull request; the section "The
   * phase and the role" of the design of a review that reads related
   * repositories; TD8 of the review value of a finding).
   */
  readonly withholdShell: boolean;
}

/**
 * What the writer's launch needs beyond the fold (R18, TD8 of the review
 * on the pull request): the machine whose places and secrets each text of
 * a worker its task quotes is cleaned of, as the review cleans what it
 * posts.
 */
export interface WriterLaunch {
  readonly machine: MachineContext;
}

/** What the namer's task names beyond the fold and the commit messages: the identity of the repository under review, and the title and the description of the pull request (`NamerTaskInput`). */
export type NamerLaunch = Pick<NamerTaskInput, 'repository' | 'pullRequest' | 'index'>;

/** What the valuer's task names beyond the fold and the commit messages: the title and the description of the pull request (`ValuerTaskTexts`). */
export type ValuerLaunch = Pick<ValuerTaskTexts, 'pullRequest'>;

/** The roles that read and run no code, the writer and the valuer of the explanation and the namer, and so get no shell where the runtime can withhold one. */
const shellless = (unit: Unit): boolean => unit.phase === 'explanation' || unit.phase === 'related';

function requireReview(state: RunState): ReviewState {
  if (state.review === null) throw new Error(`Run ${state.id} is not configured for review`);
  return state.review;
}

/** The candidates of a planned verification group, in the plan's order. */
export function groupCandidates(review: ReviewState, phase: VerificationPhase, groupId: string): CandidateState[] {
  const group = review.plans[phase]?.find((candidate) => candidate.id === groupId);
  if (group === undefined) throw new Error(`Phase ${phase} has no planned group ${groupId}`);
  return group.candidateIds.map((id) => {
    const candidate = review.candidates[id];
    if (candidate === undefined) throw new Error(`Group ${groupId} names candidate ${id}, which the run never recorded`);
    return candidate;
  });
}

/** What an editing unit's task names beyond the fold: the command that takes a snapshot into its directory, the claim command, and what its sandbox will not run. */
export interface EditingTaskInput {
  readonly snapshotCommand: string;
  /** The command a fixer runs to claim a file, holding `claimPathPlaceholder` for the path; null for the repair and an answer pass, which claim nothing. */
  readonly claimCommand: string | null;
  /** Whether the worker runs in Codex's unelevated Windows sandbox, whose limit its task states (R6 of the Codex sandbox). */
  readonly unelevatedSandbox: boolean;
}

/**
 * Whether an earlier worker on an editing unit may have left part of its
 * work in the tree: a re-entered phase, an earlier failure or loss, or a
 * revision that reached its files (an earlier answer's violation). The
 * revisions of the earlier batches of its own cluster do not count: their
 * work is in the tree by design, and the task names it (R18).
 */
function mayHoldWork(review: ReviewState, phase: EditingPhase, key: string, owned: readonly string[], ownCluster: readonly string[] = []): boolean {
  if (review.phases[phase].attempt > 1 || (review.units[phase][key]?.failures.length ?? 0) > 0) return true;
  const sourceKey = (revision: TreeRevised): string | null => (revision.source.kind === 'check' ? null : revision.source.key);
  return (review.fix?.revisions ?? []).some((revision) => revision.phase === phase && !ownCluster.includes(sourceKey(revision) ?? '') && revision.files.some((file) => owned.includes(file.path)));
}

/** The ids an earlier attempt of an editing unit left recorded edits for, in the order of their first revision (R20 of the fix pass). */
function unfinishedIds(review: ReviewState, phase: EditingPhase, key: string): string[] {
  const ids = (review.fix?.revisions ?? []).filter((revision) => revision.phase === phase && revision.source.kind === 'attempt' && revision.source.key === key).flatMap((revision) => revision.change.findings);
  return [...new Set(ids)];
}

/**
 * What the first round said of a finding the second round takes: its
 * blocked note and the files it needed, each with the other first-round
 * cluster that had claimed it last, or null for a file another cluster
 * owned (R4 of commit series integrity).
 */
function firstRoundBlock(review: ReviewState, firstBatches: readonly PlannedBatch[], id: string, requiredFiles: readonly string[]): FixerTaskFinding['firstRound'] {
  const batch = firstBatches.find((candidate) => candidate.findingIds.includes(id));
  const fix = review.fix;
  const note = (batch === undefined ? undefined : fix?.answers.fixes[batch.key]?.findings.find((finding) => finding.id === id)?.note) ?? 'blocked';
  const owned = new Set((fix?.plan?.clusters ?? []).flatMap((cluster) => cluster.files));
  const claimedBy = (path: string): string | null => {
    if (fix === null || owned.has(path)) return null;
    return lastClaimOf(fix, 1, path, batch?.cluster)?.cluster ?? null;
  };
  return { note, requiredFiles: requiredFiles.map((path) => ({ path, claimedBy: claimedBy(path) })) };
}

/** What became of each finding of a fixes-phase batch, as a later batch of its cluster is told: the answer's status and note, or not attempted. */
function batchOutcomes(review: ReviewState, batch: Pick<PlannedBatch, 'key' | 'findingIds'>): FixerTaskEarlier[] {
  const answer = review.fix?.answers.fixes[batch.key];
  return batch.findingIds.map((id) => {
    const finding = answer?.findings.find((candidate) => candidate.id === id);
    return { batch: batch.key, id, outcome: finding?.status ?? 'not attempted', note: finding?.note ?? null };
  });
}

/**
 * A candidate of a ranked finding as a task names it: its claim and
 * location, and its own verdict and evidence; with `evidence`, as a
 * fixer's task names it, also its basis and the runs its verdict cites, a
 * frozen probe by the path of its blob (R6 of runs on the record), which
 * a verdict of a run configured before runs on the record holds none of.
 * Without it, as the decider's task names it, neither.
 */
function taskCandidate(candidate: CandidateState, evidence: Pick<EvidenceStore, 'pathOf'> | null = null): TaskCandidate {
  const resolution = resolutionOf(candidate);
  if (resolution === null) throw new Error(`Candidate ${candidate.id} is ranked with no verdict and no unverified mark`);
  const cited = evidence === null ? null : {
    basis: resolution.basis,
    runs: resolution.runs.map((run) => ({ command: run.command, printed: run.printed, exitCode: run.exitCode, probe: run.probe === null ? null : { name: run.probe.name, path: evidence.pathOf(run.probe.blob) } })),
  };
  return { id: candidate.id, angle: candidate.angle, location: describeLocation(candidate), summary: candidate.summary, detail: candidate.detail, verdict: resolution.verdict, unverified: resolution.unverified, evidence: resolution.evidence, cited };
}

/** The ranked findings as the decider's task numbers them, in rank order, each with every candidate of it and the choice its verifier leaves to the author (R1 of the settled choice). */
export function deciderFindings(review: ReviewState): DeciderTaskFinding[] {
  return rankedFindings(review).map((entry): DeciderTaskFinding => ({
    id: entry.finding.id,
    severity: entry.finding.severity,
    verdict: entry.resolution.verdict,
    summary: entry.finding.summary,
    reason: entry.finding.reason,
    // `entry.choices` holds each candidate's choice in this same order, primary first, and is what `checkDecisions` holds the decider to.
    candidates: [entry.primary, ...entry.members].map((candidate, index) => ({ ...taskCandidate(candidate), authorChoice: entry.choices[index]!.choice })),
  }));
}

/**
 * The findings that the valuer gets as its task numbers them (R1, R2 of
 * the review value of a finding), in the order that `checkValues` reads its
 * indexes in, each with every candidate of it, what keeps the verdict of
 * each from CONFIRMED, as `openOf` gives it, and its decision.
 */
export function valuerFindings(review: ReviewState): ValuerTaskFinding[] {
  const ranked = new Map(rankedFindings(review).map((entry) => [entry.finding.id, entry]));
  return findingsToValue(review).map((finding): ValuerTaskFinding => {
    const entry = ranked.get(finding.id)!;
    const decision = decisionOf(review, finding.id);
    if (decision === undefined || decision.decision === 'leave') throw new Error(`Finding ${finding.id} acts with no fix and no question decided`);
    return {
      id: finding.id,
      severity: finding.severity,
      summary: finding.summary,
      reason: finding.reason,
      candidates: [entry.primary, ...entry.members].map((candidate) => ({ ...taskCandidate(candidate), open: openOf(candidate.verdict) })),
      decision,
    };
  });
}

/**
 * What the engine refused a unit's earlier answers for: the reason of each
 * failure of the unit's own whose answer a structural check refused,
 * without its prefix, in order. A resume clears the unit's failures, so a
 * resumed worker is told none.
 */
function refusedAnswers(review: ReviewState, phase: Unit['phase'], key: string): string[] {
  const failures = review.units[phase][key]?.failures ?? [];
  return failures.filter((failure) => failure.cause === 'unit' && failure.reason.startsWith(structuralCheckPrefix)).map((failure) => failure.reason.slice(structuralCheckPrefix.length));
}

/** What the engine refused the decision unit's earlier answers for (R9 of the settled choice). */
export const refusedDecisions = (review: ReviewState): string[] => refusedAnswers(review, 'decision', singleUnitKey('decision'));

/** What the engine refused the valuer's earlier answer for (R7 of the review value of a finding): each entry with a fault, with the fault. */
export const refusedValues = (review: ReviewState): string[] => refusedAnswers(review, 'explanation', valueUnitKey);

/** What the engine refused the earlier answers of a verification group for (R1 of the change that tells a verifier why an answer was refused). */
const refusedVerdicts = (review: ReviewState, phase: VerificationPhase, groupId: string): string[] => refusedAnswers(review, phase, groupId);

/**
 * What a fixer is told of the author's answer to a finding (R4, R5, R7 of
 * answers, TD9), from its standing answer, by its kind: for an option the
 * option chosen, its text, rule and whether it edits, for a rejection the
 * departure it rejects; its note; and what the run did with
 * the finding before, the last fixer answer and the files of that unit's
 * revisions for it, or none when no fixer saw it. An answer an answer
 * pass applied is given too, naming that pass: a batch the run budget
 * left, launched by a reopened fix pass after the pass, keeps what the
 * tree holds rather than apply the default again (R13 of resumable
 * runs). Null for a finding nobody answered, or whose answer the tree
 * held when it was recorded or a batch of the fixes applied, which owes
 * no edit and so is no fixer's to apply.
 */
function answeredFor(review: ReviewState, decision: FixerDecision | null, id: string): AnsweredFinding | null {
  const standing = standingAnswer(review, id);
  if (standing === null || decision === null) return null;
  const appliedBy = standing.appliedBy;
  if (appliedBy !== null && (appliedBy === 'tree' || appliedBy.phase !== 'answer')) return null;
  const fix = review.fix;
  const last = fix === null ? null : lastAnswerOf(fix, id);
  const files = last === null || fix === null ? [] : [...new Set(unitRevisions(fix, last.phase, last.key).filter((revision) => revision.change.findings.includes(id)).flatMap((revision) => revision.files.map((file) => file.path)))].sort();
  const shared = { note: standing.note, before: last === null ? null : { status: last.finding.status, note: last.finding.note, files }, appliedByPass: appliedBy === null ? null : appliedBy.key };
  const answer = standing.answer;
  // The ledger admits an answer only as its decision does (`admits`), so these hold for every answer recorded.
  switch (answer.kind) {
    case 'option': {
      const chosen = decision.decision === 'ask' ? decision.ask.options[answer.option] : undefined;
      if (chosen === undefined) throw new Error(`Finding ${id} is answered with an option its decision does not offer`);
      return { ...shared, kind: 'option', option: answer.option, chosen: { option: chosen.option, rule: chosen.rule, edits: chosen.edits } };
    }
    case 'reject': {
      const departure = decision.decision === 'fix' ? decision.departure : null;
      if (departure === null) throw new Error(`Finding ${id} rejects a departure its decision does not make`);
      return { ...shared, kind: 'reject', departure };
    }
    case 'accept':
      return { ...shared, kind: 'accept' };
  }
}

/** A fixer's task over its batch, from the plan, the ranked findings, their decisions and the answers the author gave before the fix pass, and the pinned checks. */
function fixerTaskOf(unit: Unit, review: ReviewState, editing: EditingTaskInput, evidence: Pick<EvidenceStore, 'pathOf'>): string {
  const plan = fixPlanOf(review);
  const second = review.fix?.secondRound ?? null;
  const all = [...plan.batches, ...(second?.batches ?? [])];
  const batch = all.find((candidate) => candidate.key === unit.key);
  if (batch === undefined) throw new Error(`The fix plan has no batch ${unit.key}`);
  const inSecondRound = second?.batches.some((candidate) => candidate.key === batch.key) ?? false;
  // Within a round no file has two owners; the first round's ownership ends with it (R21 of the fix pass).
  const clusters = inSecondRound ? second!.clusters : plan.clusters;
  const cluster = clusters.find((candidate) => candidate.id === batch.cluster);
  if (cluster === undefined) throw new Error(`Batch ${batch.key} names cluster ${batch.cluster}, which the fix plan does not have`);
  const siblings = all.filter((candidate) => candidate.cluster === cluster.id);
  const earlier = siblings.slice(0, siblings.indexOf(batch));
  // A second-round batch is also told what the first round did in the files it now owns.
  const firstRoundInFiles = inSecondRound ? plan.batches.filter((candidate) => plan.clusters.find((owner) => owner.id === candidate.cluster)?.files.some((path) => cluster.files.includes(path)) ?? false) : [];
  const blockedOn = new Map((second?.blocked ?? []).map((entry) => [entry.id, entry.requiredFiles]));
  // What the cluster and its siblings hold, by the plan or by a claim, in the fold as the launch read it with the round's live markers (R8 of commit series integrity).
  const fix = review.fix!;
  const round = roundOf(fix, batch.key);
  const othersHeld = new Map<string, Pick<SpelledHolder, 'path' | 'by'>[]>();
  for (const [path, holder] of heldByOthers(fix, batch.key, exactPath)) othersHeld.set(holder.cluster, [...(othersHeld.get(holder.cluster) ?? []), { path, by: holder.by }]);
  if (editing.claimCommand === null) throw new Error(`The fixer of ${batch.key} needs its claim command`);
  const ranked = new Map(rankedFindings(review).map((entry) => [entry.finding.id, entry]));
  const decided = new Map((review.decisions ?? []).map((decision) => [decision.id, decision]));
  const findings = batch.findingIds.map((id): FixerTaskFinding => {
    const entry = ranked.get(id);
    if (entry === undefined) throw new Error(`Batch ${batch.key} names finding ${id}, which the ranking does not hold`);
    const decision = decidedFor(review, decided, id);
    return {
      ...taskFinding(review, ranked, entry, decision, evidence),
      firstRound: inSecondRound ? firstRoundBlock(review, plan.batches, id, blockedOn.get(id) ?? []) : null,
    };
  });
  return fixerTask({
    kind: 'batch',
    cluster: cluster.id,
    batch: batch.key,
    secondRound: inSecondRound,
    findings,
    earlier: [...firstRoundInFiles, ...earlier].flatMap((sibling) => batchOutcomes(review, sibling)),
    owned: cluster.files,
    claimed: clusterClaims(fix, round, cluster.id),
    othersHeld: [...othersHeld].map(([held, files]) => ({ cluster: held, files })),
    checks: review.fix?.checks.planned?.checks ?? [],
    snapshotCommand: editing.snapshotCommand,
    claimCommand: editing.claimCommand,
    unelevatedSandbox: editing.unelevatedSandbox,
    mayHoldWork: mayHoldWork(review, 'fixes', unit.key, cluster.files, [...earlier, ...(inSecondRound ? plan.batches : [])].map((sibling) => sibling.key)),
    unfinished: unfinishedIds(review, 'fixes', unit.key),
    baselineFailures: baselineFailuresOf(review, evidence),
    citing: review.citedRuns,
  });
}

/**
 * One finding as a fixer's task gives it, but for what the first round
 * said of it: its claim, its candidates, with the runs their verdicts cite
 * in a run with runs on the record, its decision, the findings left
 * because its fix removes them, and the author's answer when one is owed.
 */
function taskFinding(review: ReviewState, ranked: ReadonlyMap<string, ReportFinding>, entry: ReportFinding, decision: FixerDecision | null, evidence: Pick<EvidenceStore, 'pathOf'>): Omit<FixerTaskFinding, 'firstRound'> {
  const id = entry.finding.id;
  return {
    id,
    severity: entry.finding.severity,
    verdict: entry.resolution.verdict,
    unverified: entry.resolution.unverified,
    summary: entry.finding.summary,
    reason: entry.finding.reason,
    primary: taskCandidate(entry.primary, evidence),
    members: entry.members.map((member) => taskCandidate(member, evidence)),
    choices: entry.choices,
    decision,
    supersedes: (review.decisions ?? []).filter((left) => left.leave?.supersededBy === id).flatMap((left) => {
      const leftEntry = ranked.get(left.id);
      return leftEntry === undefined ? [] : [{ id: left.id, location: describeLocation(leftEntry.primary), summary: leftEntry.finding.summary, choices: leftEntry.choices, settled: left.settled }];
    }),
    answered: answeredFor(review, decision, id),
  };
}

/**
 * The answer pass's fixer's task (R5, R7 of answers, PD5): the pass's
 * findings in rank order, each with its decision, what the run did with
 * it and the author's answer; the files every revision of the run changed
 * and the files the findings are located in, which it owns, with any other
 * file free to edit, as the repair has; no claim; the checks, the
 * snapshot command, and whether an earlier attempt of this pass may have
 * left its work in the tree.
 */
function answerTaskOf(unit: Unit, review: ReviewState, editing: EditingTaskInput, evidence: Pick<EvidenceStore, 'pathOf'>): string {
  const pass = passOf(review, unit.key);
  if (pass === null) throw new Error(`The answer pass ${unit.key} is not recorded`);
  const ranked = new Map(rankedFindings(review).map((entry) => [entry.finding.id, entry]));
  const decided = new Map((review.decisions ?? []).map((decision) => [decision.id, decision]));
  const findings = [...ranked.values()].filter((entry) => pass.ids.includes(entry.finding.id)).map((entry): FixerTaskFinding => {
    const decision = decidedFor(review, decided, entry.finding.id, true);
    const finding = { ...taskFinding(review, ranked, entry, decision, evidence), firstRound: null };
    if (finding.answered === null) throw new Error(`Finding ${entry.finding.id} is in answer pass ${unit.key} with no answer owing an edit`);
    return finding;
  });
  // An earlier attempt of this pass, not an earlier pass, may have left its work: an earlier pass's edits are recorded revisions the task names as the files owned.
  const mayHold = review.phases.answer.attempt > pass.openedAt.answer + 1 || (review.units.answer[unit.key]?.failures.length ?? 0) > 0;
  return fixerTask({
    kind: 'answer-pass',
    batch: unit.key,
    findings,
    owned: ownedFiles(review, 'answer', unit.key),
    // What the run left out of date when the pass opens, so its fixer brings in line what an answer settles and its revision ends the count (PD10 of the documentation step).
    leftDocuments: leftDocumentsOf(review).map((document) => ({ file: document.file, facts: document.facts.map((fact) => fact.what) })),
    checks: review.fix?.checks.planned?.checks ?? [],
    snapshotCommand: editing.snapshotCommand,
    unelevatedSandbox: editing.unelevatedSandbox,
    mayHoldWork: mayHold,
    unfinished: unfinishedIds(review, 'answer', unit.key),
    baselineFailures: baselineFailuresOf(review, evidence),
    citing: review.citedRuns,
  });
}

/**
 * The decision a fixer is told for a finding of its batch: the recorded
 * one, or none in a run configured before the decision step, whose plan
 * was made without decisions. A decided run that recorded none for a
 * finding it gives a fixer, or left it, is a plan the engine cannot have
 * made.
 */
function decidedFor(review: ReviewState, decided: ReadonlyMap<string, RecordedDecision>, id: string, answered = false): FixerDecision | null {
  const decision = decided.get(id) ?? null;
  if (decision === null && (answered || review.phases.decision.status !== 'skipped')) throw new Error(`Finding ${id} goes to a fixer with no decision recorded for it`);
  if (decision?.decision === 'leave') throw new Error(`Finding ${id} goes to a fixer though its decision leaves it`);
  return decision;
}

/** The checks that failed before any fixer edited the tree, with their frozen outputs' paths, as a fixer is told them (R24). */
function baselineFailuresOf(review: ReviewState, evidence: Pick<EvidenceStore, 'pathOf'>): BaselineFailure[] {
  const fix = review.fix;
  if (fix === null) return [];
  return (fix.checks.planned?.checks ?? []).flatMap((check): BaselineFailure[] => {
    const run = failedAtBaseline(fix, check.kind) ? lastFreshRun(fix, 'baseline-checks', check.kind) : null;
    return run === null ? [] : [{ kind: check.kind, stdout: run.stdout === null ? 'none' : evidence.pathOf(run.stdout), stderr: run.stderr === null ? 'none' : evidence.pathOf(run.stderr) }];
  });
}

/** The last bytes of a frozen stream, and its path. */
function tailOf(evidence: Pick<EvidenceStore, 'read' | 'pathOf'>, reference: ArtifactReference | null): { tail: Buffer; path: string } {
  if (reference === null) return { tail: Buffer.alloc(0), path: 'none' };
  const bytes = evidence.read(reference);
  return { tail: bytes.subarray(Math.max(0, bytes.length - repairTailBytes)), path: evidence.pathOf(reference) };
}

/**
 * A kind's run on the base as the repair task gives it (R2 of the facts
 * before a merge), or null when it has none: its outcome, with the tail of
 * its output when it failed or timed out there, or why it did not run.
 */
function baseRunOf(evidence: Pick<EvidenceStore, 'read' | 'pathOf'>, run: CheckRunState | null): RepairTaskBase | null {
  if (run === null) return null;
  switch (run.outcome) {
    case 'passed':
      return { outcome: 'passed' };
    case 'failed':
    case 'timeout':
      return { outcome: run.outcome, exitCode: run.exitCode, signal: run.signal, stdout: tailOf(evidence, run.stdout), stderr: tailOf(evidence, run.stderr) };
    case 'skipped':
    case 'not-started':
      return { outcome: run.outcome, reason: run.error ?? 'no reason recorded' };
    case 'cut':
      throw new Error(`The ${run.kind} check was cut short on the base and is due there again, so the repair cannot start before it runs`);
  }
}

/** The repair worker's task: the checks failing after the fixes and the documentation step with their output, their output before for one that failed then too (R24), and in a run with the checks on the base its run there (R2 of the facts before a merge), everything the fixes and the step changed (R9 of the documentation step), and what each fixer and the step did. */
function repairTaskOf(review: ReviewState, editing: EditingTaskInput, evidence: Pick<EvidenceStore, 'read' | 'pathOf'>): string {
  const fix = review.fix;
  if (fix === null) throw new Error('The repair runs only in a run with the fix pass');
  const onBase = kindsTakenToBase({ ...review, fix });
  const checks = repairTargets(fix).map((kind): RepairTaskCheck => {
    const run = lastFreshRun(fix, 'checks', kind)!;
    const before = failingBaselineRun(fix, kind);
    return {
      kind, command: run.command, outcome: run.outcome === 'timeout' ? 'timeout' : 'failed', exitCode: run.exitCode, signal: run.signal, stdout: tailOf(evidence, run.stdout), stderr: tailOf(evidence, run.stderr),
      baseline: before === null ? null : { stdout: tailOf(evidence, before.stdout), stderr: tailOf(evidence, before.stderr) },
      base: onBase.includes(kind) ? baseRunOf(evidence, lastFreshRun(fix, 'base-checks', kind)) : null,
    };
  });
  const owned = fixPassRevisedPaths(fix);
  const answers = Object.values(fix.answers.fixes).flatMap((answer) => answer.findings.map((finding) => ({ batch: answer.key, id: finding.id, status: finding.status, note: finding.note })));
  const documentation = (fix.answers.documentation[documentationUnitKey]?.findings ?? []).map((finding) => ({ id: finding.id, status: finding.status, note: finding.note }));
  return repairTask({ checks, baseChecks: review.baseChecksStep, owned, answers, documentation, allChecks: fix.checks.planned?.checks ?? [], snapshotCommand: editing.snapshotCommand, unelevatedSandbox: editing.unelevatedSandbox, mayHoldWork: mayHoldWork(review, 'repair', repairUnitKey, owned), unfinished: unfinishedIds(review, 'repair', repairUnitKey), citing: review.citedRuns });
}

/**
 * What was decided for a finding a fixer of the fixes answered, as the
 * documentation step is told it (R4 of the documentation step): the
 * recorded decision, the author's standing answer, and whether that answer
 * still owes an edit. Null for a finding with no decision, in a run
 * configured before the decision step.
 */
function documentationDecided(review: ReviewState, id: string): DocumentationTaskDecided | null {
  const decision = decisionOf(review, id) ?? null;
  if (decision === null) return null;
  const standing = standingAnswer(review, id);
  // An answer that still owes an edit, which a later answer pass applies: the tree does not hold it yet, and the step documents the tree (R4 of the documentation step).
  return { decision, answer: standing?.answer ?? null, owed: standing !== null && standing.appliedBy === null };
}

/**
 * The documentation step's task (R2 to R5, PD11 of the documentation
 * step): its documents from the recorded plan, then the search; what each
 * fixer of the fixes did, batch by batch in the order of the plan, with
 * what was decided; the path of each patch of the fixes, with the subject
 * of its commit; the files it owns; the patterns `scope.exclude` names;
 * and the checks and its snapshot command.
 */
function documentationTaskOf(review: ReviewState, editing: EditingTaskInput, evidence: Pick<EvidenceStore, 'pathOf'>, options: DocumentationTaskOptions): string {
  const fix = review.fix;
  const plan = fix?.documentation ?? null;
  if (fix === null || plan === null) throw new Error('The documentation step runs only once it is planned');
  const fixes = allBatches(fix).flatMap((batch) => (fix.answers.fixes[batch.key]?.findings ?? []).map((finding): DocumentationTaskFix => ({
    batch: batch.key, id: finding.id, status: finding.status, note: finding.note, files: finding.files, subject: finding.message?.subject ?? null, decided: documentationDecided(review, finding.id),
  })));
  const owned = ownedFiles(review, 'documentation', documentationUnitKey);
  return documentationTask({
    documents: plan.items.filter(isDocumentItem).map((item) => ({ id: item.id, file: item.file, path: item.path, drift: item.drift.map((line) => ({ batch: line.key, file: line.file, what: line.what })) })),
    fixes,
    patches: options.patches.map((patch) => ({ path: evidence.pathOf(patch.reference), subject: patch.subject })),
    owned,
    exclude: options.exclude,
    checks: fix.checks.planned?.checks ?? [],
    snapshotCommand: editing.snapshotCommand,
    mayHoldWork: mayHoldWork(review, 'documentation', documentationUnitKey, owned),
    unfinished: unfinishedIds(review, 'documentation', documentationUnitKey),
    unelevatedSandbox: editing.unelevatedSandbox,
    citing: review.citedRuns,
  });
}

/**
 * What the documentation step's task needs beyond the fold (R2, PD11 of
 * the documentation step): the patch of each revision of the fixes, in
 * ledger order, with the subject of its commit, which the controller put
 * in the evidence store before the launch, and the patterns
 * `scope.exclude` kept out of the review, which the run's scope records.
 */
export interface DocumentationTaskOptions {
  readonly patches: readonly DocumentationPatch[];
  readonly exclude: readonly string[];
}

/** A patch of the fix pass in the evidence store, with the subject of the message its commit would carry. */
export interface DocumentationPatch {
  readonly reference: ArtifactReference;
  readonly subject: string;
}

/** What a unit's task may need beyond the fold: an editing unit's snapshot command, the evidence store a fixer or repair task names frozen output from, the survey's inputs, the commit messages of the change, which the tasks of the triage, of the namer, of the assessor, of a writer that gives the core of the change and of the valuer list, and the documentation step's patches and patterns. */
export interface TaskOptions {
  readonly editing?: EditingTaskInput | null;
  /** Whether a read-only worker is given a scratch directory, which a verifier's task of a run with runs on the record names (`PhaseContext.readerScratch`). */
  readonly readerScratch?: boolean | null;
  readonly evidence?: Pick<EvidenceStore, 'read' | 'pathOf'> | null;
  readonly survey?: SurveyInputs | null;
  readonly commitMessages?: ChangeMessages | null;
  readonly documentation?: DocumentationTaskOptions | null;
  /** The writer's: the fold as a whole, which its brief is rendered from, the worktree its earlier answer is checked in, and the machine its quotes are cleaned of. */
  readonly writer?: { readonly state: RunState; readonly worktree: string; readonly machine: MachineContext } | null;
  /** The namer's: the identity of the repository under review, and the title and the description of the pull request. */
  readonly namer?: NamerLaunch | null;
  /** The valuer's: the title and the description of the pull request. */
  readonly valuer?: ValuerLaunch | null;
}

/**
 * What the survey of a read-only run continued into the fix pass stands
 * on while its checks are unplanned (R4, PD5 of fix pass continuation):
 * the last answer it recorded, whose convention sources and user-level
 * decisions every worker of the review was held to, so its surveyor is
 * asked for the checks alone. Null for a run never continued, and once
 * the checks are planned.
 */
export function standingSurvey(review: ReviewState): SurveyRecorded | null {
  if (review.continuedFrom === null || (review.fix?.checks.planned ?? null) !== null) return null;
  const answer = review.survey === null ? null : lastSurvey(review.survey);
  // A run that went on without its survey is continued only with its checks planned (`fix.pinned`), so a continued run asking its survey again has an answer.
  if (answer === null) throw new Error('A continued run asks its survey for the checks with no answer of it recorded');
  return answer;
}

/**
 * The surveyor's task: what the invocation knows, read against the pinned
 * policy and whether the run fixes, and for a continued run what its
 * survey recorded, which stands. The reviewer's authorship (two git
 * commands) is passed as a getter, so it is read only by a task that
 * prints it, the one that offers a user-level file.
 */
function surveyTaskOf(review: ReviewState, inputs: SurveyInputs): string {
  const setting = review.configuration.survey.userRules;
  const fix = review.fix !== null;
  const unsettled = fix ? unsettledKinds(inputs.checkSettings) : [];
  return surveyTask({
    platform: inputs.platform,
    fix,
    settled: fix ? settledKinds(inputs.checkSettings) : [],
    unsettled,
    hints: inputs.hints.filter((hint) => unsettled.includes(hint.kind)),
    offered: offeredUserFiles(setting, inputs),
    policySettlesUserRules: setting !== 'judge' && inputs.userFiles.length > 0,
    elevatedSandbox: pinnedWindowsSandbox(review.configuration, inputs.platform) === 'elevated',
    standing: standingSurvey(review),
    get authorship() {
      return inputs.authorship;
    },
  });
}

/** The task text of a unit, from the fold at launch time; an editing unit's names its snapshot command too. */
export function taskFor(unit: Unit, review: ReviewState, options: TaskOptions = {}): string {
  const editing = options.editing ?? null;
  const evidence = options.evidence ?? null;
  const requireEditing = (): EditingTaskInput => {
    if (editing === null) throw new Error(`The ${unit.phase} unit ${unit.key} needs its snapshot command`);
    return editing;
  };
  switch (unit.phase) {
    case 'survey':
      if (options.survey === undefined || options.survey === null) throw new Error('The surveyor\'s task names what the invocation knows for the survey and needs it');
      return surveyTaskOf(review, options.survey);
    case 'related': {
      if (options.namer === undefined || options.namer === null || options.commitMessages === undefined || options.commitMessages === null || review.related === null) throw new Error('The namer\'s task names the repository under review, the permitted list, the owner list, the commit messages and the pull request, and needs them');
      return namerTask({ ...options.namer, permitted: review.related.permitted, owners: review.related.owners, messages: options.commitMessages });
    }
    case 'triage':
      if (options.commitMessages === undefined || options.commitMessages === null) throw new Error('The triage\'s task lists the commit messages of the change and needs them');
      return triageTask(options.commitMessages, !review.assessmentStep);
    case 'finders': {
      if (isAssessorUnit(unit)) {
        if (options.commitMessages === undefined || options.commitMessages === null) throw new Error('The assessor\'s task lists the commit messages of the change and needs them');
        return assessorTask(options.commitMessages);
      }
      const angle = unit.key as FinderAngle;
      return finderTask(angle, review.leads?.find((lead) => lead.angle === angle) ?? null);
    }
    case 'deduplication':
    case 'sweep-deduplication':
      return deduplicationTask(poolCandidates(review, unit.phase));
    case 'verification':
    case 'sweep-verification': {
      const group = groupCandidates(review, unit.phase, unit.key);
      const refused = refusedVerdicts(review, unit.phase, unit.key);
      if (!review.citedRuns) return verifierTask(unit.key, group, null, refused);
      if (options.readerScratch === undefined || options.readerScratch === null) throw new Error('The verifier\'s task of a run with runs on the record says where to write a probe, and needs to know whether it has a scratch directory');
      return verifierTask(unit.key, group, { scratch: options.readerScratch, notes: review.reportForm }, refused);
    }
    case 'sweep':
      return sweepTask({
        verified: survivors(review, 'verification').map(({ candidate, resolution }) => ({ candidate, verdict: resolution.verdict, unverified: resolution.unverified })),
        refuted: refutedIn(review, 'verification'),
        anglesNotRun: review.anglesNotRun,
      });
    case 'merge-rank':
      return mergeRankTask(mergeRankInput(review).map(({ candidate, resolution }) => ({ candidate, verdict: resolution.verdict, unverified: resolution.unverified, evidence: resolution.evidence })));
    case 'decision':
      return deciderTask(deciderFindings(review), refusedDecisions(review), review.carried ?? []);
    case 'fixes':
      if (evidence === null) throw new Error('The fixer task names the baseline checks\' frozen outputs and needs the evidence store');
      return fixerTaskOf(unit, review, requireEditing(), evidence);
    case 'documentation':
      if (evidence === null || options.documentation === undefined || options.documentation === null) throw new Error('The documentation step\'s task names the patches of the fixes in the evidence store and the patterns scope.exclude left out, and needs them');
      return documentationTaskOf(review, requireEditing(), evidence, options.documentation);
    case 'repair':
      if (evidence === null) throw new Error('The repair task quotes frozen logs and needs the evidence store');
      return repairTaskOf(review, requireEditing(), evidence);
    case 'answer':
      if (evidence === null) throw new Error('The answer pass\'s task names the baseline checks\' frozen outputs and needs the evidence store');
      return answerTaskOf(unit, review, requireEditing(), evidence);
    case 'baseline-checks':
    case 'checks':
    case 'base-checks':
    case 'repair-checks':
    case 'answer-checks':
      throw new Error(`The ${unit.phase} phase runs checks, not workers`);
    case 'report':
      throw new Error('The report phase has no worker');
    case 'explanation':
      if (isValuerUnit(unit)) {
        if (options.valuer === undefined || options.valuer === null || options.commitMessages === undefined || options.commitMessages === null) throw new Error('The valuer\'s task gives the title and the description of the pull request and the commit messages of the change, and needs them');
        return valuerTask(valuerFindings(review), { ...options.valuer, messages: options.commitMessages }, refusedValues(review));
      }
      if (evidence === null || options.writer === undefined || options.writer === null) throw new Error('The writer\'s task renders the brief from the fold, checks an earlier answer in the evidence store and cleans what it quotes, and needs them');
      return writerTask(options.writer.state, { worktree: options.writer.worktree, evidence, machine: options.writer.machine, commitMessages: options.commitMessages ?? null });
  }
}

/**
 * The launcher's invocation for a unit: the pinned model, effort, budget
 * and timeout of its role, with a shell but for the workers that run no
 * code where its runtime can withhold one (`shellless`), labelled with its unit. A unit
 * of an editing phase has edit access and its own scratch directory,
 * which its task names as where its snapshots go (TD7 of the fix pass);
 * every other unit is read-only. A fixes-phase unit also shares its
 * round's claims directory with its siblings, which its task's claim
 * command writes, and its task names what each cluster holds as the fold
 * and the directory's live markers say at the launch (R2, R8 of commit
 * series integrity). Each unit answers in its schema (`unitOutputSchema`).
 */
export function invocationFor(unit: Unit, context: PhaseContext): InvocationInput {
  const role = context.roles.get(unit.role);
  if (role === undefined) throw new Error(`No assembled prompt for role ${unit.role}`);
  const policy: PinnedRole = pinnedRole(context.configuration.roles, unit.role);
  const scratch = isEditingPhase(unit.phase) ? context.newScratch() : null;
  const shared = unit.phase === 'fixes' ? context.claims.directoryOf(unit.key) : null;
  const live = unit.phase === 'fixes' ? context.claims.live(unit.key) : null;
  const review = requireReview(live === null ? context.state : settleClaims(context.state, unit.key, live, context.worktree).state);
  const editing = scratch === null ? null : { snapshotCommand: context.snapshotCommand(join(scratch, snapshotsDirectoryName)), claimCommand: shared === null ? null : context.claims.command(unit.key, shared), unelevatedSandbox: context.unelevatedEditors };
  const survey = unit.phase === 'survey' ? context.survey() : null;
  // The triage, the namer, the assessor (PD8 of the risk of a change), the valuer (R2 of the review value of a finding), and a writer that gives the core of the change, read the same commit messages (TD7 of the core of the change on the pull request).
  const commitMessages = unit.phase === 'triage' || unit.phase === 'related' || isAssessorUnit(unit) || isValuerUnit(unit) || (unit.phase === 'explanation' && review.coreForm) ? context.commitMessages() : null;
  const documentation = unit.phase === 'documentation' ? context.documentation() : null;
  const writer = unit.role === 'writer' ? writerLaunchOf(context) : null;
  const writerTaskInput = writer === null ? null : { state: context.state, worktree: context.worktree, machine: writer.machine };
  const namer = unit.phase === 'related' ? namerLaunchOf(context) : null;
  const valuer = isValuerUnit(unit) ? valuerLaunchOf(context) : null;
  const prompt = composeWorkerPrompt(role.prompt, { role: unit.role, phase: unit.phase, unitKey: unit.key, task: taskFor(unit, review, { editing, evidence: context.evidence, survey, commitMessages, documentation, readerScratch: context.readerScratch, writer: writerTaskInput, namer, valuer }) }, context.scopeBlock(unit.phase));
  return {
    runtime: context.configuration.runtime,
    executable: context.configuration.executable,
    executableArgs: [...context.configuration.executableArgs],
    model: policy.model,
    effort: policy.effort,
    access: scratch === null ? 'read-only' : 'edit',
    shell: !(shellless(unit) && context.withholdShell),
    prompt,
    outputSchema: unitOutputSchema(unit, review),
    timeoutMs: policy.timeoutMs,
    ...(policy.budgetUsd === null ? {} : { budgetUsd: policy.budgetUsd }),
    ...(scratch === null ? {} : { scratch }),
    ...(shared === null ? {} : { shared }),
    label: unitLabel(unit.role, unit.phase, unit.key),
  };
}

/** What the writer's launch needs, which the controller gives a run that explains its review. */
function writerLaunchOf(context: PhaseContext): WriterLaunch {
  if (context.writer === undefined) throw new Error('The writer is launched with the machine its task is cleaned of, and was given none');
  return context.writer();
}

/** What the namer's launch needs, which the controller gives a run with the phase `related`. */
function namerLaunchOf(context: PhaseContext): NamerLaunch {
  if (context.namer === undefined) throw new Error('The namer is launched with the repository under review and the pull request, and was given neither');
  return context.namer();
}

/** What the valuer's launch needs, which the controller gives a run with the valuer. */
function valuerLaunchOf(context: PhaseContext): ValuerLaunch {
  if (context.valuer === undefined) throw new Error('The valuer is launched with the title and the description of the pull request, and was given neither');
  return context.valuer();
}

/**
 * The schema a unit answers in: its role's, but the repair of a run with
 * the checks on the base answers in its own, which carries its comparisons
 * (TD6 of the facts before a merge); and in a run with runs on the record
 * a verifier answers in its own, which gives each verdict's basis and
 * runs, and an editing unit in one whose validation entries cite their
 * runs (TD5 of runs on the record); a verifier of a run whose review
 * reads as a report also gives each verdict's notes (TD1 of the review
 * that reads as a report); and the triage of a run that assesses the risk
 * of its change answers without the two conditions (TD5 of the risk of a
 * change). A run configured before any of them keeps the
 * schema it was configured with, also when this engine resumes it.
 */
function unitOutputSchema(unit: Unit, review: ReviewState): InvocationInput['outputSchema'] {
  if (unit.role === 'namer' && review.related && hasDocuments(review.related)) return indexedNamerOutputSchema;
  const cited = review.citedRuns;
  if (comparesWithBase(review, unit.phase)) return cited ? repairOutputSchemaV2 : repairOutputSchema;
  if (!cited) return outputSchemaOf(unit.role);
  if (unit.role === 'triage' && review.assessmentStep) return triageOutputSchemaV2;
  if (unit.role === 'verifier') return verifierOutputSchemaFor(review);
  if (unit.role === 'writer') return writerOutputSchemaFor(review);
  if (unit.role === 'decider') return deciderOutputSchemaFor(review.carried);
  return isEditingPhase(unit.phase) ? fixerOutputSchemaV2 : outputSchemaOf(unit.role);
}

/** The failed attempt a unit records for a receipt or a refused answer, the unit's own fault, or for a unit that ran while its claims directory was removed, the environment's (R12 of commit series integrity). */
function failed(unit: Unit, receipt: WorkerReceipt, reason: string, fault: AttemptFault): NewEvent {
  return { kind: 'attempt.failed', version: writtenVersion('attempt.failed', [unit.phase], { fault }), payload: { phase: unit.phase, key: unit.key, workerId: receipt.workerId, reason: truncated(reason, maxRecordedTextLength), fault } };
}

/** Candidates as a candidate phase's unit returned them, located against the scope and the worktree and given ids from 1 in the worker's order, under the unit's id prefix. */
function recordCandidates(phase: CandidatePhase, key: string, candidates: readonly (CandidateOutput & { angle: Angle })[], state: RunState, worktree: string): RecordedCandidate[] {
  if (state.scope === null) throw new Error(`Run ${state.id} has no scope`);
  const prefix = candidateIdPrefix(phase, key);
  const locations = normalizeLocations(state.scope, worktree, candidates);
  return candidates.map((candidate, index) => {
    const location = locations[index]!;
    return {
      id: `${prefix}-${String(index + 1)}`,
      angle: candidate.angle,
      file: location.file,
      line: location.line,
      located: location.located,
      inScope: location.inScope,
      rawFile: candidate.file,
      rawLine: candidate.line,
      summary: candidate.summary,
      detail: candidate.detail,
    };
  });
}

/** The leads in the finder angles' order, whatever order the triage gave them. */
function orderedLeads(leads: readonly Lead[]): Lead[] {
  return finderAngles.map((angle) => leads.find((lead) => lead.angle === angle)!);
}

/** The findings of a merge-rank answer, its indexes resolved to the ids of the working list it numbered, in the engine's order (`rankedFindings`). */
function orderedRanking(review: ReviewState, output: MergeRankOutput, input: readonly Resolved[]): RankedFinding[] {
  const findings = output.findings.map((finding): RankedFinding => ({
    id: input[finding.primary]!.candidate.id,
    members: finding.members.map((member) => input[member]!.candidate.id),
    severity: finding.severity,
    summary: finding.summary,
    reason: finding.reason,
  }));
  return rankedFindings(review, findings).map((entry) => entry.finding);
}

/**
 * The decisions of a decider's answer, its indexes resolved to the ids of
 * the findings its task numbered: the finding each decides, and the finding
 * that supersedes one left as superseded. Each is parsed into its kind's
 * variant, whose parts `checkDecisions` has already held. They keep the
 * answer's order; the fold holds them in the ranking's.
 */
export function recordedDecisions(output: DeciderOutput | DeciderOutputV2, findings: readonly ReportFinding[]): RecordedDecisionV3[] {
  const idAt = (position: number): string => findings[position]!.finding.id;
  // A match names its earlier judgment by the task's index, which the caller resolves for a run that records version 4.
  return output.decisions.map(({ index, decision, grounds, fix, leave, ask, departure, settled, origin }) => recordedDecisionSchemaV3.parse({
    id: idAt(index),
    decision,
    grounds,
    fix,
    leave: leave === null ? null : { reason: leave.reason, supersededBy: leave.supersededBy === null ? null : idAt(leave.supersededBy) },
    ask,
    departure,
    settled,
    origin,
  }));
}

/**
 * The decisions of a decider's answer in a run that carried earlier
 * judgments (R23 of what a review asks): `recordedDecisions`, each with
 * its match, which names the earlier judgment of the task's index by its
 * run and finding, as the fold checks it against the run's own event.
 */
export function matchedDecisions(output: DeciderOutput | DeciderOutputV2, findings: readonly ReportFinding[], carried: readonly CarriedEntry[]): RecordedDecisionV4[] {
  const matches = new Map(output.decisions.map((entry) => [findings[entry.index]!.finding.id, 'match' in entry ? entry.match : null]));
  return recordedDecisions(output, findings).map((decision) => {
    const match = matches.get(decision.id) ?? null;
    const entry = match === null ? undefined : carried[match.index];
    return { ...decision, match: match === null || entry === undefined ? null : { run: entry.run, finding: entry.finding, reason: match.reason } };
  });
}

/** What recording a contribution needs: the answer context, for the survey what the invocation knew when it launched the surveyor, whether a fixes-phase unit's claims directory was removed while it ran, and for the namer and for the valuer the texts that the check of each reads. */
export interface ContributionContext extends AnswerContext {
  readonly survey: () => SurveyInputs;
  readonly claimsLost: boolean;
  readonly related?: () => Omit<NamerCheckInput, 'permitted' | 'owners'>;
  readonly values?: () => ValueCheckInput;
}

/**
 * The events a unit's receipt becomes. A receipt that did not complete, or
 * whose answer fails a structural check, is a failed attempt with the
 * reason; otherwise the phase's contribution, with ids assigned and indexes
 * resolved against the same fold the task was numbered from: one event,
 * or for an editing unit its recorded answer and the revisions of the
 * tree it made.
 */
export function contributionOf(unit: Unit, receipt: WorkerReceipt, context: ContributionContext): NewEvent[] {
  // A fixer that ran without its claims directory is not answered, whatever it returned: its edits are kept, and the failure is its environment's (R12 of commit series integrity).
  if (unit.phase === 'fixes' && context.claimsLost) return failedWithEdits(unit, receipt, 'the claims directory was removed while the unit ran', context, 'environment');
  // A worker a kill from outside ended with a kill mark is an interruption of its unit, as a lost one is (R4 of resumable runs), and one a limit of the provider stopped is no fault of its unit's either (R14); every other failure is the unit's. A fixer's edits are kept in each case.
  if (receipt.outcome !== 'completed') return failedWithEdits(unit, receipt, `${receipt.outcome}: ${receipt.error ?? 'no reason recorded'}`, context, receipt.cause ?? 'unit');
  const review = requireReview(context.state);
  try {
    return isEditingPhase(unit.phase) ? fixAnswerEvents(unit, receipt, context) : [contributionEvent(unit, receipt, review, context)];
  } catch (error) {
    if (error instanceof StructuralCheckError) return failedWithEdits(unit, receipt, `${structuralCheckPrefix}${error.message}`, context);
    throw error;
  }
}

/**
 * A failed attempt, for an editing unit preceded by the claims its settle
 * records (R3 of commit series integrity) and followed by the revisions of
 * what the attempt left (R20 of the fix pass), which the fold takes after
 * the failure.
 */
function failedWithEdits(unit: Unit, receipt: WorkerReceipt, reason: string, context: RevisionContext, fault: AttemptFault = 'unit'): NewEvent[] {
  const failure = failed(unit, receipt, reason, fault);
  if (!isEditingPhase(unit.phase)) return [failure];
  const attempt = attemptRevisionEvents(context, unit.phase, unit.key, receipt.workerId, reason, 'failed');
  return [...attempt.claims, failure, ...attempt.revisions];
}

/** The events a unit's contribution is recorded as, each kind with its own payload. */
type ContributionEvent =
  | { readonly kind: 'survey.recorded'; readonly version: 1; readonly payload: SurveyRecorded }
  | { readonly kind: 'candidates.recorded'; readonly version: 2; readonly payload: CandidatesRecordedV2 }
  | { readonly kind: 'candidates.recorded'; readonly version: 3; readonly payload: CandidatesRecorded }
  | { readonly kind: 'assessment.recorded'; readonly version: 1; readonly payload: AssessmentRecorded }
  | { readonly kind: 'deduplication.recorded'; readonly version: 1; readonly payload: DeduplicationRecorded }
  | { readonly kind: 'verdicts.recorded'; readonly version: 1; readonly payload: VerdictsRecorded }
  | { readonly kind: 'verdicts.recorded'; readonly version: 2; readonly payload: VerdictsRecordedV2 }
  | { readonly kind: 'verdicts.recorded'; readonly version: 3; readonly payload: VerdictsRecordedV3 }
  | { readonly kind: 'ranking.recorded'; readonly version: 1; readonly payload: RankingRecorded }
  | { readonly kind: 'decisions.recorded'; readonly version: 3; readonly payload: DecisionsRecordedV3 }
  | { readonly kind: 'decisions.recorded'; readonly version: 4; readonly payload: DecisionsRecordedV4 }
  | { readonly kind: 'related.named'; readonly version: 1 | 2 | 3; readonly payload: RelatedNamed }
  | { readonly kind: 'values.recorded'; readonly version: 1; readonly payload: ValuesRecorded }
  | ExplanationEvent;

/** The candidates of a finder or of the sweep, which give no account of the change, at the one version a run records its candidates at: 3 in a run that assesses the risk of its change, and 2 before (TD5 of the risk of a change). */
const withoutAccount = (review: ReviewState, recorded: Omit<CandidatesRecorded, 'change'>): ContributionEvent =>
  ({ kind: 'candidates.recorded', version: review.assessmentStep ? 3 : 2, payload: { ...recorded, change: null } });

/**
 * The record of the valuer's answer (R7, R9, TD15 of the review value of a
 * finding). An answer with a fault in an entry is refused while the unit
 * has an attempt left, and after an interruption, whose unit is given
 * fresh attempts, as `refuseOnFailure` refuses the writer's. On the unit's
 * last attempt, each entry with no fault is recorded, each other finding
 * of the task is recorded as refused with the reason, and an entry that
 * names no finding is dropped, which the log says. Throws
 * `StructuralCheckError` for an answer refused.
 */
function valuerContribution(receipt: WorkerReceipt, review: ReviewState, context: ContributionContext): ContributionEvent {
  if (context.values === undefined) throw new Error('The valuer\'s answer is checked against the texts of the change, and was given none');
  const checked = checkValues(receipt.output as ValuerOutput, review, context.values());
  const faults = valueFaults(checked, review);
  if (faults !== null && !degradesOnNextFailure(review.units.explanation[valueUnitKey])) throw new StructuralCheckError(faults);
  for (const index of checked.strays) context.log(`the answer has an entry for [${String(index)}], which is no finding of its task; not kept`);
  for (const { id, reason } of checked.refused) context.log(`no review value for ${id}: ${reason}`);
  return { kind: 'values.recorded', version: 1, payload: { workerId: receipt.workerId, entries: checked.entries, refused: checked.refused } };
}

/**
 * The contribution event of a completed unit whose answer passes its
 * structural checks. Each phase's case builds the kind and its payload
 * together, typed as a pair, so the two cannot disagree; a phase added to
 * the review does not compile until it is given a case. Throws
 * `StructuralCheckError` for an answer a check refuses.
 */
function contributionEvent(unit: Unit, receipt: WorkerReceipt, review: ReviewState, context: ContributionContext): ContributionEvent {
  const { state, worktree } = context;
  switch (unit.phase) {
    case 'survey': {
      const output = receipt.output as SurveyorOutput;
      const checked = checkSurveyAnswer(output, { worktree, lookup: worktreeLookup(worktree), setting: review.configuration.survey.userRules, fix: review.fix !== null, inputs: context.survey(), standing: standingSurvey(review) });
      return { kind: 'survey.recorded', version: 1, payload: { workerId: receipt.workerId, ...checked } };
    }
    case 'related': {
      // The check gives each entry a cause and refuses no entry; the schema alone refuses an answer (R5, R6 of a review that reads related repositories).
      if (context.related === undefined || review.related === null) throw new Error('The namer\'s answer is checked against the texts of the change and the 2 lists, and was given neither');
      const checked = checkNamerAnswer(receipt.output as NamerOutput | IndexedNamerOutput, { ...context.related(), permitted: review.related.permitted, owners: review.related.owners });
      return { kind: 'related.named', version: namedVersion(review.related), payload: { workerId: receipt.workerId, ...checked } };
    }
    case 'triage': {
      // The launcher held the answer to the schema of the run's triage (`unitOutputSchema`).
      const output = receipt.output as TriageOutput | TriageOutputV2;
      checkTriageLeads(output);
      const candidates = recordCandidates('triage', unit.key, output.candidates.map((candidate) => ({ ...candidate, angle: 'SCAN' as const })), state, worktree);
      const recorded = { phase: 'triage' as const, key: unit.key, workerId: receipt.workerId, candidates, leads: orderedLeads(output.leads) };
      if (review.assessmentStep) return { kind: 'candidates.recorded', version: 3, payload: { ...recorded, change: normalizeTriageAccount(output.change) } };
      return { kind: 'candidates.recorded', version: 2, payload: { ...recorded, change: normalizeTriageChange((output as TriageOutput).change) } };
    }
    case 'finders': {
      if (isAssessorUnit(unit)) {
        if (state.scope === null) throw new Error(`Run ${state.id} has no scope`);
        return { kind: 'assessment.recorded', version: 1, payload: { workerId: receipt.workerId, ...checkAssessment(receipt.output as AssessorOutput, { scope: state.scope, worktree }) } };
      }
      const output = receipt.output as FinderOutput;
      const angle = unit.key as FinderAngle;
      const candidates = recordCandidates('finders', unit.key, output.candidates.map((candidate) => ({ ...candidate, angle })), state, worktree);
      return withoutAccount(review, { phase: 'finders', key: unit.key, workerId: receipt.workerId, candidates, leads: null });
    }
    case 'sweep': {
      const output = receipt.output as SweepOutput;
      const candidates = recordCandidates('sweep', unit.key, output.candidates, state, worktree);
      return withoutAccount(review, { phase: 'sweep', key: unit.key, workerId: receipt.workerId, candidates, leads: null });
    }
    case 'deduplication':
    case 'sweep-deduplication': {
      const output = receipt.output as DeduplicationOutput;
      const pool = poolCandidates(review, unit.phase);
      checkDeduplication(output, pool.length);
      const groups = output.groups.map((group) => ({ members: group.members.map((member) => pool[member]!.id), keep: pool[group.keep]!.id, reason: group.reason }));
      return { kind: 'deduplication.recorded', version: 1, payload: { phase: unit.phase, workerId: receipt.workerId, groups } };
    }
    case 'verification':
    case 'sweep-verification': {
      const group = groupCandidates(review, unit.phase, unit.key);
      if (review.citedRuns) {
        // The launcher held the answer of a verifier of such a run to `verifierOutputSchemaV2`, or `verifierOutputSchemaV3` in a run whose review reads as a report (`verifierOutputSchemaFor`).
        const output = receipt.output as VerifierOutputV2 | VerifierOutputV3;
        checkVerdicts(output, group.length);
        const runs = checkCitedVerdicts(output.verdicts, receipt.runs ?? [], state.workers[receipt.workerId]?.launch.scratch ?? null, context.evidence);
        const verdicts = output.verdicts.map((verdict, position) => ({ id: group[verdict.index]!.id, verdict: verdict.verdict, evidence: verdict.evidence, basis: verdict.basis, runs: runs[position]! }));
        if (review.reportForm) {
          const notes = (output as VerifierOutputV3).verdicts;
          return { kind: 'verdicts.recorded', version: 3, payload: { phase: unit.phase, groupId: unit.key, workerId: receipt.workerId, verdicts: verdicts.map((verdict, position) => ({ ...verdict, unconfirmed: notes[position]!.unconfirmed, authorChoice: notes[position]!.authorChoice })) } };
        }
        return { kind: 'verdicts.recorded', version: 2, payload: { phase: unit.phase, groupId: unit.key, workerId: receipt.workerId, verdicts } };
      }
      const output = receipt.output as VerifierOutput;
      checkVerdicts(output, group.length);
      const verdicts = output.verdicts.map((verdict) => ({ id: group[verdict.index]!.id, verdict: verdict.verdict, evidence: verdict.evidence }));
      return { kind: 'verdicts.recorded', version: 1, payload: { phase: unit.phase, groupId: unit.key, workerId: receipt.workerId, verdicts } };
    }
    case 'merge-rank': {
      const output = receipt.output as MergeRankOutput;
      const input = mergeRankInput(review);
      checkMergeRank(output, input.length);
      return { kind: 'ranking.recorded', version: 1, payload: { workerId: receipt.workerId, findings: orderedRanking(review, output, input) } };
    }
    case 'decision': {
      // The launcher held the answer to `deciderOutputSchemaV2` in a run that carried an earlier judgment (`deciderOutputSchemaFor`).
      const output = receipt.output as DeciderOutput | DeciderOutputV2;
      const findings = rankedFindings(review);
      const carried = review.carried ?? [];
      checkDecisions(output, findings.map((entry) => entry.choices), carried);
      if (state.scope === null) throw new Error(`Run ${state.id} has no scope`);
      // The decisions record which findings sit on a line the change added, read from the patch the run captured, since the fold reads no artifact (TD5 of the origin of a finding).
      const addedLines = addedLinesOf(review, capturedFiles(state.scope, context.evidence));
      if (decisionsVersionOf(review) === 3) return { kind: 'decisions.recorded', version: 3, payload: { workerId: receipt.workerId, decisions: recordedDecisions(output, findings), addedLines } };
      return { kind: 'decisions.recorded', version: 4, payload: { workerId: receipt.workerId, decisions: matchedDecisions(output, findings, carried), addedLines } };
    }
    case 'explanation':
      if (isValuerUnit(unit)) return valuerContribution(receipt, review, context);
      // The answer is merged with the earlier one of its unit, and a part that fails on the unit's last attempt is dropped rather than refused (R19 of the review on the pull request).
      return writerContribution(state, receipt, context);
    case 'fixes':
    case 'documentation':
    case 'repair':
    case 'answer':
      throw new Error(`An answer of ${unit.phase} is recorded with the revisions it made, by fixAnswerEvents`);
    case 'baseline-checks':
    case 'checks':
    case 'base-checks':
    case 'repair-checks':
    case 'answer-checks':
    case 'report':
      throw new Error(`The ${unit.phase} phase has no worker`);
  }
}
