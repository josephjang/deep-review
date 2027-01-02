/**
 * The controller (R1, R5, R6, R7 of the read-only review; TD1, TD5, TD6;
 * R1, R6, R7, R9 of the fix pass; R1, R6, R7 of the repository survey;
 * R1 to R3 of the Codex sandbox; R1 to R5 of fix pass continuation; R1
 * to R4 of the review of a fix run): find the run, continue a finished
 * read-only run into the fix pass, or create one, take its lock,
 * record the workers a previous engine lost, then loop over fold, plan,
 * execute and append until the report is written or the run blocks. A
 * command with `--fix` whose `--pr` names a read-only run's pull request,
 * and that brings that run to its report, continues it into the fix pass
 * in a second pass. It
 * launches workers with the runtime options the run pinned, plans the
 * checks when the survey completes, runs them one at a time, and records
 * every edit as a revision of the tree. Every fact the planner needs is an
 * event, or this invocation's check flags, so a resumed run continues
 * from the last step the ledger holds.
 */
import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Checkpoint, NewEvent } from '../checkpoint/checkpoint.ts';
import type { Blocker, CheckRan, CheckStarted, ClaimsLost, DecisionsRecorded, ExplanationRecorded, FilesClaimed, FixPinnedV2, FixReopened, PlannedCheckV3, PullRequestFacts, ReviewConfiguration, ReviewConfigurationV25, ReviewConfigurationV28, ReviewLimits, ScopeRequest, SurveyRecorded, TreeRestored, TreeRevised } from '../checkpoint/events.ts';
import { carriedEntriesLimitV1, eventRegistry, isDocumentItem } from '../checkpoint/events.ts';
import { locateCheckpoint } from '../checkpoint/locate.ts';
import { fixSettingsRecordOf, settingOf, settingsRecordV12Of, settingsRecordV14Of } from '../config/record.ts';
import { earlierJudgments } from './earlier-judgments.ts';
import { resolvedValue, withChangedPaths, type ResolvedSettings } from '../config/resolve.ts';
import { isConfiguredRuntime, runtimeSettingNames } from '../config/settings.ts';
import type { ConfigurationSource } from '../config/source.ts';
import { batchPosition, budgetStoppedUnits, documentationItemsOf, heldFindings, killedRun, revisionMessageOf, routeOf, secondCut, type CutShortCheck, type FixState } from '../checkpoint/fix-state.ts';
import { UnreadableRunError } from '../checkpoint/errors.ts';
import type { RunState } from '../checkpoint/fold.ts';
import { changeReadingOf, explanationVersionOf, type TriageReading } from '../checkpoint/review-fold.ts';
import { conventionsKnown, lastSurvey, type SurveyState } from '../checkpoint/survey-state.ts';
import { assembleRoles, type AssembledRole } from '../roles/assemble.ts';
import type { RuntimeAdapter } from '../runtime/adapter.ts';
import { withoutVariables, withPathFirst } from '../runtime/environment.ts';
import { PreflightError, UnsupportedCapabilityError } from '../runtime/errors.ts';
import { ioDirectoryName, runWorker, type WorkerReceipt } from '../runtime/launcher.ts';
import { killMarkWords } from '../runtime/kill-marks.ts';
import { preflight, type PreflightOptions } from '../runtime/preflight.ts';
import { endSupervised, type ProcessRunner } from '../runtime/process.ts';
import type { RuntimeRegistry } from '../runtime/registry.ts';
import type { PinnedRuntimeOptions } from '../runtime/runtimes.ts';
import { checkpointScratchKey, defaultScratchRoot } from '../runtime/scratch.ts';
import { refusingGitHub, type GitHubRefusal } from '../github/errors.ts';
import { ghTokenVariables, type Gh } from '../github/gh.ts';
import { closedState, listPullRequestFiles, pullRequestLabel, readCurrentMergeBase, readPullRequest, type PathDifference, type PullRequest, type PullRequestName, type PullRequestTarget } from '../github/pull-request.ts';
import { captureScope, namesScope, pullRequestPathDifference, resolveScopeRequest, scopeBase, type CapturedPullRequest, type NamedScope, type ResolvedScope } from '../scope/capture.ts';
import { EmptyChangeError, InvalidScopeRequestError } from '../scope/errors.ts';
import { scopeMismatch, treeMismatch } from '../scope/compare.ts';
import { commitMessages, hasCommit, head as gitHead, objectFormat, status as gitStatus } from '../scope/git.ts';
import { hintChecks, isSettled, readRootManifests, unsettledKinds, type CheckSettings } from './checks/discover.ts';
import { claimsDirectories } from './claims-directories.ts';
import { checkSettingsInForce, checkSettingsOfResolved, configuredLines, executableOf, policyOverridesOf, recordedCheckSettings, refuseOldNode, unappliedLines, unconfiguredSource } from './configuration.ts';
import { caseInsensitiveFileSystem } from './claims.ts';
import { baseEnvironment, makeBaseTree, removeBaseTrees, type BaseTree, type BaseTreeContext } from './checks/base.ts';
import { runCheck } from './checks/run.ts';
import { gitContent } from './content.ts';
import { existingUserRulesFiles, reviewerAuthorship } from './conventions.ts';
import { drifted, expectedTreeOf, findDrift, phaseCheck, restoredFiles, worktreeChecked, writeBack, type DriftFound, type RestoredFile } from './drift.ts';
import { checkRanEvent, citedVersion, writtenVersion } from './event-versions.ts';
import { droppedExplanation, reviewLanguage } from './explanation.ts';
import { isFile, sameDirectory } from '../paths.ts';
import { ReviewRefusedError } from './errors.ts';
import { foldedWith } from './claim-events.ts';
import { continueCommand, namedRoles, rolesPlaceholder } from './continue-command.ts';
import { headOf, resetSettledIndex, seriesSettleOf, unstagedLine } from './commit.ts';
import { attemptOwner, attemptRevisionEvents, checkRevision, type RevisionContext } from './fix-events.ts';
import { parseUnitLabel } from './labels.ts';
import { acquireRunLock, acquireStartLock, exitBySignal, onEndRequest, releaseOnExit, waitForLock, type ReleaseLock } from './lock.ts';
import { planPathOf } from './documents.ts';
import { patchSeries } from './patch.ts';
import { contributionOf, invocationFor, type DocumentationPatch, type PhaseContext, type WriterLaunch } from './phases.ts';
import { editorsUnderUnelevatedSandbox, pinnedWindowsSandbox, readPolicy, refuseInvocationFlags, resolvePolicy, rolesDigest, type PolicyFlags } from './policy.ts';
import { scopeBlock, surveyScopeBlock, type PresurveyRulesFile, type ScopeConventions } from './prompts.ts';
import { machineContextOf } from './public-text.ts';
import { briefOf, briefChatForm, changeShapeOf } from './brief.ts';
import { renderReport } from './report.ts';
import { refreshReportCopy, reportCopyPath, writeReportCopy } from './report-copy.ts';
import { readableNow, type ReadableNow } from './report-choice.ts';
import { passedOverLine, readableRuns } from './runs.ts';
import { shellQuoted } from './shell.ts';
import { prepareCheckManifest, prepareSnapshots, snapshotsDirectoryName } from './snapshot.ts';
import { budgetSpendOf, progressWords, spendWords, statisticsOf, type BudgetSpend } from './spend.ts';
import { budgetStoppedRun, currentPhase, reviewStatus } from './state.ts';
import { budgetBlocker, nextStep, truncated, type DueCheck, type Live, type Unit } from './steps.ts';
import { checkSettingWords, resolveChecks, surveyFailure, type SurveyInputs } from './survey.ts';
import { claimPathPlaceholder, pullRequestTextOf, snapshotIndexPlaceholder, type ChangeMessages, type PullRequestText } from './tasks.ts';
import { changeTextsOf, type ValueCheckInput } from './value-checks.ts';
import type { NamerCheckInput } from '../related/names.ts';
import { RelatedHost } from '../related/host.ts';
import { pullRequestIdentity } from '../related/identity.ts';
import { citedTexts } from '../related/citations.ts';
import { documentOf, hasDocuments, resolvedVersion } from '../checkpoint/related-state.ts';
import { RelatedRun } from '../related/run.ts';
import { treePath } from '../related/trees.ts';
import type { ExpectedMatch } from './tree.ts';
import { blockerActions, checkKinds, decisionCounts, decisionCountWords, heldCountWords, isEditingPhase, isTreeCheckPhase, lostClaimWords, maxRecordedTextLength, pinnedRuntimeAction, unitName, wayOut, type CheckKind, type CheckPhase, type Phase, type PinnedUse, type TreeCheckPhase } from './vocabulary.ts';

/**
 * The request a run captures: the scope request, and the pull request
 * whose change it is, with what GitHub gave for it, or null for a scope
 * that names none (R2, R3 of the review on the pull request).
 */
export interface RequestedScope {
  readonly request: ScopeRequest;
  readonly pullRequest: CapturedPullRequest | null;
}

/**
 * The scope a command asks for. It is resolved when the run it acts on
 * has none captured (a new run, or one whose capture failed), and when a
 * `--fix` compares it with a finished run's before continuing that run; an
 * active run that has one keeps it, so the request is not even checked
 * against a tree that may have moved on.
 */
export interface ScopeSource {
  /** Whether the command named a scope, so a resumed run that ignores it can say so. */
  readonly named: boolean;
  /** Whether the command names a pull request, whose request reads GitHub, which the command does before it takes the start lock when it may need it (the capture of a pull request in the design of the review on the pull request). */
  readonly pullRequest: boolean;
  /**
   * The scope the command names, as its flags or `scope.default` give it,
   * before any look at the tree: what a `review --fix` compares with a fix
   * run the run budget stopped, whose fixes or commits changed the tree
   * since (R11, TD9 of resumable runs); throws, as `request` does, for
   * flags that name no scope.
   */
  readonly choice: () => NamedScope;
  /** The request to capture; throws, creating nothing, when the command names none, one the tree refutes, or a pull request GitHub or the tree refutes. */
  readonly request: () => RequestedScope;
}

/** The paths on one side of a difference, up to the ones it names, and how many more. */
const differingPaths = (paths: readonly string[], count: number): string => `${paths.join(', ')}${count > paths.length ? `, and ${String(count - paths.length)} more` : ''}`;

/** Why the change from the merge base is not the pull request's, by the paths of each side that differ (R2 of the review on the pull request). */
function pathDifferenceWords(difference: PathDifference): string {
  return [
    ...(difference.onGitHubCount === 0 ? [] : [`GitHub lists ${String(difference.onGitHubCount)} changed path${difference.onGitHubCount === 1 ? '' : 's'} that the clone's change does not hold (${differingPaths(difference.onGitHub, difference.onGitHubCount)})`]),
    ...(difference.inChangeCount === 0 ? [] : [`the clone's change holds ${String(difference.inChangeCount)} changed path${difference.inChangeCount === 1 ? '' : 's'} that GitHub does not list (${differingPaths(difference.inChange, difference.inChangeCount)})`]),
  ].join('; ');
}

/**
 * What a refusal of the read of the pull request a command names says
 * (`refusingGitHub`). GitHub answers 404 both for a number that names no
 * pull request and for one the account cannot read, so a pull request
 * named by its number names both; `gh` may also not tell the repository
 * of the clone, which the URL of the pull request answers.
 */
function namedRefusal(name: PullRequestName): GitHubRefusal {
  const number = String(name.number);
  if (name.repository !== null) return { host: name.repository.slice(0, name.repository.indexOf('/')), pullRequest: `pull request #${number} of ${name.repository}` };
  return {
    host: null,
    pullRequest: `pull request #${number}`,
    missing: `check that pull request #${number} exists in the repository of this clone`,
    unreadable: `give --pr the URL of the pull request, such as https://github.com/<owner>/<repo>/pull/${number}, when gh cannot tell the repository of this clone`,
  };
}

/** Refuse a tree that `git status` does not show clean, as `--pr` reviews the head of the pull request alone. */
function requireCleanTree(worktree: string, facts: PullRequest): void {
  if (gitStatus(worktree).length > 0) throw new ReviewRefusedError(`--pr reviews the head of ${pullRequestLabel(facts)} in a clean tree, and this tree has uncommitted changes or untracked files; commit, stash or remove them, or review them with --worktree`);
}

/**
 * Read the pull request a command names from GitHub through `gh`, and
 * hold the worktree to it (R1, R2, TD3 of the review on the pull
 * request), in this order, each refusal naming its action and creating
 * nothing: a URL whose repository is not the one GitHub gives for the
 * pull request, as a renamed or moved repository's is not, naming the URL
 * GitHub gives, since the run records the name the command gave beside
 * GitHub's facts; a pull request that is closed or merged (PD9); a
 * `HEAD` that is not its head, naming `gh pr checkout`; a tree that `git
 * status` does not show clean, as `--last-commit` refuses one; a merge
 * base, from GitHub's comparison of the head of its base branch now with
 * its head, that the clone does not hold, naming a fetch of the history;
 * and a change from that merge base, with no path and no pattern, whose
 * changed paths are not the ones GitHub lists, naming up to ten of each
 * side. The request is then the range from the merge base to `HEAD`,
 * taken as it is, with the paths the command named.
 */
export function resolvePullRequestScope(worktree: string, named: Extract<NamedScope, { readonly mode: 'pull-request' }>['request'], gh: Gh): RequestedScope {
  const name = named.pullRequest;
  const facts = refusingGitHub(() => readPullRequest(gh, name), namedRefusal(name));
  const repository = `${facts.host}/${facts.owner}/${facts.repository}`;
  if (name.repository !== null && name.repository.toLowerCase() !== repository.toLowerCase()) {
    throw new ReviewRefusedError(`GitHub gives pull request #${String(name.number)} of ${name.repository} as ${facts.url}, of ${repository}, as it does for a repository that was renamed or moved; give --pr ${facts.url} and run the command again`);
  }
  return refusingGitHub(() => {
    const words = pullRequestLabel(facts);
    if (facts.state !== 'open') throw new ReviewRefusedError(`${words} is ${closedState(facts)}, and deep-review reviews an open pull request only`);
    const head = gitHead(worktree);
    if (head !== facts.head) throw new ReviewRefusedError(`HEAD is ${head}, not ${facts.head}, the head of ${words}; check it out, for example with \`gh pr checkout ${String(facts.number)}\`, and run the command again`);
    requireCleanTree(worktree, facts);
    const mergeBase = readCurrentMergeBase(gh, facts);
    if (!hasCommit(worktree, mergeBase)) {
      throw new ReviewRefusedError(`the clone does not hold ${mergeBase}, the merge base GitHub gives for ${words} with its base branch ${facts.baseRef}; fetch the history down to it, such as \`git fetch --unshallow\` in a shallow clone, and run the command again`);
    }
    const difference = pullRequestPathDifference(worktree, mergeBase, listPullRequestFiles(gh, facts));
    if (difference !== null) throw new ReviewRefusedError(`the change from the merge base ${mergeBase} to HEAD is not the change of ${words}: ${pathDifferenceWords(difference)}`);
    return { request: { range: { from: mergeBase, to: 'HEAD', mergeBase: false }, paths: [...named.paths] }, pullRequest: { name, facts } };
  }, { host: facts.host, pullRequest: pullRequestLabel(facts) });
}

export interface ReviewOptions {
  readonly checkpoint: Checkpoint;
  /** The worktree the review runs in; workers use it as their working directory. */
  readonly worktree: string;
  /**
   * The runtimes the run's workers launch on: `defaultRuntimes()` for the
   * engine's own, built with whatever options the caller needs, such as a
   * provider. What the run pinned, such as the Codex Windows sandbox, is
   * passed to every launch and wins over the options the runtimes were
   * built with (R2 of the Codex sandbox).
   */
  readonly runtimes: RuntimeRegistry;
  readonly runtime: string;
  /**
   * The platform a run is configured for, which decides whether it pins a
   * Codex Windows sandbox, and the one every worker's command and
   * environment are built for; this process's by default, the one its
   * workers run on. Another is a test's: the workers still spawn on this
   * process's.
   */
  readonly platform?: NodeJS.Platform;
  /**
   * The executable a run not yet configured pins: its path, or a function
   * that resolves it, with the value of the runtime's `executable`
   * setting, or null when no layer gives one (R12 of the configuration). A
   * configured run preflights and launches the executable it pinned, so
   * the command's is then not refused: a run started with `--executable`
   * resumes without it, even where the runtime's name finds a shim on
   * PATH. A resume calls the function only to name a setting that now
   * resolves to another path, and names a refusal it throws (R6).
   */
  readonly executable: string | ((configured: string | null) => string);
  /** The arguments a run not yet configured pins before every worker's own, when no configuration source is given; a configured run keeps its pinned ones. */
  readonly executableArgs?: readonly string[];
  readonly rolesRoot: string;
  readonly flags: PolicyFlags;
  /**
   * The invocation's configuration (R2 to R6 of the configuration): its
   * files and its flag layer, which give a new run its settings and a
   * continuation its fix side, and against which a resumed run is
   * compared. Without one, the run reads no operator's, clone's or
   * invocation file, and its flag layer is `flags`, `fix`, `executable`
   * and `executableArgs`; the repository's file is still read at the
   * base, as a run started from the command line reads it.
   */
  readonly configuration?: ConfigurationSource;
  /** The scope of a new run, or of an active one that has none yet; a run that captured one keeps it. */
  readonly scope: ScopeSource;
  readonly environment?: NodeJS.ProcessEnv;
  /**
   * What makes the `gh` of the command, for the questions about the related
   * repositories of a listed owner in a run of a pull request (R4, R7 of
   * the related repositories of a listed owner): called at the first
   * question of an invocation, so a run with no question needs no `gh`.
   * With none, or when it throws, GitHub gives no answer and the run
   * continues.
   */
  readonly github?: () => Gh;
  readonly scratchRoot?: string;
  /** The home directory the reviewer's own rules files are looked for under; the user's by default. */
  readonly home?: string;
  /** Progress, one line at a time; stderr by default. */
  readonly log?: (line: string) => void;
  /**
   * Whether an `abandon` of the run ends this process (`takeRunLock`), as
   * the `review` command lets it. The pass of an `answer` command does not,
   * nor does a caller that runs a review inside a process of its own.
   */
  readonly endsOnRequest?: boolean;
  /** The limits of the preflight's probes, at startup and before every worker, and what runs them; the preflight's own by default. */
  readonly preflightOptions?: PreflightOptions;
  /** What runs each worker's and each check's process; `runProcess` by default. */
  readonly runProcess?: ProcessRunner;
  /**
   * The fix pass a run not yet configured pins (R1 of the fix pass): null
   * or absent for the read-only review, else the `--check` and
   * `--no-check` flags that settle their kinds over the survey (R5 of the
   * repository survey). Whether a run fixes is pinned at configuration;
   * the flags apply to every invocation until the checks are planned, and
   * are named as ignored after. A run of a pull request is configured
   * read-only whatever it says, and the command continues it into the fix
   * pass once its report is written (R1 of the review of a fix run).
   */
  readonly fix?: CheckSettings | null;
  /**
   * Whether `--fresh` declines a continuation (R2 of fix pass
   * continuation): with `fix` and no active run, a finished read-only run
   * of the same change is continued into the fix pass unless this is true,
   * when a new run is created. An active run is resumed either way.
   */
  readonly fresh?: boolean;
  /**
   * The script a fixer's snapshot and claim commands run with `node`, and
   * the report names for a person who answers at a terminal (R9 of the
   * skill surface corrections): the engine's own entry, the bundle or
   * `src/cli.ts`. `process.argv[1]` by default, which is that entry when
   * the engine runs as the command.
   */
  readonly engineEntry?: string;
}

export type ReviewOutcome =
  /** The run wrote its report: the record's path, the copy's, or null when it could not be written, and the short form of its brief, which the command prints before the path (R13, R14 of the brief of a run). */
  | { readonly kind: 'report'; readonly runId: string; readonly reportPath: string; readonly copyPath: string | null; readonly shortForm: readonly string[] }
  /** The run stopped before its report: the blocker, and what can be read of the run now, which the command names beside the action (R1, R4 of the decisions of a stopped run). */
  | { readonly kind: 'blocked'; readonly runId: string; readonly blocker: Blocker & { readonly phase: Phase }; readonly readable: ReadableNow | null };

/** How a launched worker settles: with its receipt, or with the error the launcher threw instead of one. */
export type Settled = { readonly unit: Unit; readonly receipt: WorkerReceipt } | { readonly unit: Unit; readonly error: unknown };

/**
 * How a running worker is remembered until it is recorded. The promise
 * never rejects, so a launcher error is handled when the controller awaits
 * it and is never an unhandled rejection while another worker is awaited.
 * `settled` gives what the worker settled with from the moment it did, or
 * null before, so a worker that settled while another was awaited is seen
 * without awaiting it.
 */
export interface InFlight {
  readonly unit: Unit;
  readonly startedAt: number;
  readonly promise: Promise<Settled>;
  readonly settled: () => Settled | null;
}

/** A launched worker in flight, which `running` settles; it is marked settled before its promise resolves. */
export function inFlightOf(unit: Unit, startedAt: number, running: Promise<Settled>): InFlight {
  let settled: Settled | null = null;
  const promise = running.then((value) => {
    settled = value;
    return value;
  });
  return { unit, startedAt, promise, settled: () => settled };
}

/** Whether a review may resume the run: it is active and has no report. A run created by another tool has no review; one that crashed before its scope or configuration is resumed by completing them. */
export function isResumable(run: RunState): boolean {
  return run.status === 'active' && (run.review === null || run.review.report === null);
}

/**
 * The one run to resume, or null when there is none; two are refused,
 * naming them. The candidates are the active runs a review may resume:
 * those without a report. A run holding an event this engine does not
 * declare is passed over with a line on `log` and takes no part in the
 * choice. It is never called closed: whether the unknown event closed it,
 * this engine cannot know. If it is in fact active, the engine that can
 * read it meets it beside any run started here, and refuses the two by
 * this guard.
 */
export function findActiveRun(checkpoint: Checkpoint, log: (line: string) => void): RunState | null {
  return activeRunAmong(readableRuns(checkpoint, log));
}

/** The one resumable run among readable runs, or null; two are refused, naming them (`findActiveRun`). */
function activeRunAmong(readable: readonly RunState[]): RunState | null {
  const runs = readable.filter(isResumable);
  if (runs.length > 1) {
    throw new ReviewRefusedError(`${String(runs.length)} runs are active (${runs.map((run) => run.id).join(', ')}); abandon all but one with \`deep-review abandon --run <id> --reason <text>\``);
  }
  return runs[0] ?? null;
}

/**
 * The found run folded again under its lock, or null when an engine that
 * declares events this one does not appended one to it since the find: the
 * run is then passed over, with the same line the find gives such a run.
 */
function refoldUnderLock(checkpoint: Checkpoint, runId: string, log: (line: string) => void): RunState | null {
  try {
    return checkpoint.fold(runId);
  } catch (error) {
    if (!(error instanceof UnreadableRunError)) throw error;
    log(passedOverLine(runId, error.unknown, error.reader));
    return null;
  }
}

const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;

/** Why a check runs again, as its log line names the run it replaces (R3, R4, R7 of resumable runs). */
function rerunWords(replaces: NonNullable<DueCheck['replaces']>): string {
  const { run, why } = replaces;
  const took = seconds(Date.parse(run.endedAt) - Date.parse(run.startedAt));
  switch (why) {
    case 'cut-attempt': {
      const ended = run.outcome === 'skipped' ? 'skipped it' : run.outcome === 'not-started' ? 'could not start it' : `${run.outcome === 'timeout' ? 'timed out' : run.outcome === 'cut' ? 'was cut' : 'failed'} in ${took}`;
      return `attempt ${String(run.attempt)} ${ended} before the phase started again`;
    }
    case 'timeout':
      return `it timed out after ${took} at its first run in this attempt`;
    case 'cut':
      return `its run of attempt ${String(run.attempt)} was cut after ${took}, with no result of its own`;
    case 'earlier-worktree':
      return run.outcome === 'skipped' ? `attempt ${String(run.attempt)} had no worktree of the base to build it in, and this attempt makes one` : `it passed in ${took} in the worktree of the base of attempt ${String(run.attempt)}, and this attempt makes a new one`;
  }
}

const usd = (value: number | null): string => (value === null ? '' : `, ${value.toFixed(2)} USD`);

/** A function that reads its value the first time it is called and returns that value after; a read that throws is tried again on the next call. */
function once<T>(read: () => T): () => T {
  // Boxed, so a value that is itself null or undefined is remembered too.
  let memo: { readonly value: T } | null = null;
  return (): T => (memo ??= { value: read() }).value;
}

/** Where a fixer's batch stands in its round, as its start line names it (R7 of the skill surface corrections); nothing for another phase's unit, an answer pass's fixer among them, whose phase is `answer`. */
function batchWords(state: RunState, unit: Pick<Unit, 'phase' | 'key'>): string {
  const fix = state.review?.fix ?? null;
  const position = unit.phase === 'fixes' && fix !== null ? batchPosition(fix, unit.key) : null;
  return position === null ? '' : `; batch ${String(position.index)} of ${String(position.count)}`;
}

/** A count of files, as the log names it. */
const fileCount = (count: number): string => `${String(count)} file${count === 1 ? '' : 's'}`;

/**
 * What a settle recorded of the claims, as the log names it (R3, R6 of
 * commit series integrity): each claiming unit's claims, its late claims
 * apart, and each marker left out of the ledger, with who holds its path.
 */
function claimLines(event: NewEvent): string[] {
  if (event.kind === 'files.claimed') {
    const { key, files } = event.payload as FilesClaimed;
    const timed = files.filter((file) => file.claimedAt !== null).map((file) => file.path);
    const late = files.filter((file) => file.claimedAt === null).map((file) => file.path);
    return [
      ...(timed.length === 0 ? [] : [`worker fixer fixes:${key}: claimed ${fileCount(timed.length)}: ${timed.join(', ')}`]),
      ...(late.length === 0 ? [] : [`worker fixer fixes:${key}: claimed late, edited before it was claimed: ${late.join(', ')}`]),
    ];
  }
  if (event.kind === 'claims.lost') {
    const { unit, files } = event.payload as ClaimsLost;
    return files.map((file) => `phase fixes: claim lost: ${file.path} by ${unit} ${lostClaimWords(file.holder)}`);
  }
  return [];
}

/**
 * What a worker's revision did, as the log names it: the findings it
 * serves, or, for the revision of what a failed attempt left after its last
 * snapshot, which names none, that (R27 of the fix pass).
 */
const revisionSummary = (revision: TreeRevised): string => {
  const files = fileCount(revision.files.length);
  return revision.change.findings.length === 0 ? `revised ${files} after its last snapshot` : `revised ${files} for ${revision.change.findings.join(', ')}`;
};

/** One planned check as the log names it: its command and who decided it, with the survey's source or the setting's layer, as `flag` for a flag as before the settings, or why it has none. */
const checkLine = (check: PlannedCheckV3): string => {
  const origin = check.origin === 'survey' ? `survey, ${check.source.basis} in ${check.source.path}` : check.origin === 'setting' ? (check.layer === 'flag' ? 'flag' : checkSettingWords(check.kind, check.layer, false)) : check.origin;
  return check.command === null ? `not available (${origin}: ${check.reason})` : `${check.command} (${origin})`;
};

/** What `resolve` returns, or, for a change with no path left to review, the refusal that creates nothing and exits 2 (R10 of the configuration). */
function refusingEmptyChange<T>(resolve: () => T): T {
  try {
    return resolve();
  } catch (error) {
    if (error instanceof EmptyChangeError) throw new ReviewRefusedError(`${error.message}; nothing to review`);
    throw error;
  }
}

/** What the survey recorded, as the log names it: each convention source and each user-level decision (R10 of the repository survey). */
function surveyLines(runId: string, survey: Pick<SurveyRecorded, 'conventions' | 'userRules'>): string[] {
  return [
    ...(survey.conventions.length === 0 ? [`run ${runId}: survey: no convention source`] : survey.conventions.map((source) => `run ${runId}: convention source ${source.path} (${source.level}): ${source.governs}`)),
    ...survey.userRules.map((rule) => `run ${runId}: user-level rules ${rule.path}: ${rule.applied ? 'applied' : 'not applied'}, ${rule.reason}`),
  ];
}

/** The rules files a directory may hold, as the engine looked for them before the survey existed, in the order it listed them. */
const presurveyRulesFileNames = ['CLAUDE.md', 'CLAUDE.local.md', 'AGENTS.md'] as const;

/** Every directory from the repository root down to each changed file's own, repository-relative, the root as ``, by depth then path and without repeats. */
function ancestorDirectories(changedPaths: readonly string[]): string[] {
  const directories = new Set<string>(['']);
  for (const path of changedPaths) {
    const parts = path.split('/').slice(0, -1);
    for (let depth = 1; depth <= parts.length; depth += 1) directories.add(parts.slice(0, depth).join('/'));
  }
  return [...directories].sort((a, b) => a.split('/').length - b.split('/').length || (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * The rules files the engine lists for a run configured before the survey
 * existed, found as the engine found them then (R12, TD11 of the
 * read-only review): the user-level ones that exist, then `CLAUDE.md`,
 * `CLAUDE.local.md` and `AGENTS.md` in the repository root and every
 * ancestor directory of a changed path, by depth and path. Such a run
 * recorded no convention source, and resumes with the role prompts it
 * pinned, which tell its workers the scope block lists these files.
 */
export function presurveyRulesFiles(worktree: string, changedPaths: readonly string[], home?: string): PresurveyRulesFile[] {
  const repository = ancestorDirectories(changedPaths)
    .flatMap((directory) => presurveyRulesFileNames.map((name) => (directory === '' ? name : `${directory}/${name}`)))
    .filter((path) => isFile(join(worktree, ...path.split('/'))));
  return [...existingUserRulesFiles(home).map((path): PresurveyRulesFile => ({ level: 'user', path })), ...repository.map((path): PresurveyRulesFile => ({ level: 'repository', path }))];
}

/** What a drifted check found, as the log names it. */
export const driftList = (found: { readonly files: readonly { readonly path: string; readonly outcome: string }[]; readonly head: DriftFound['head'] }): string =>
  [...(found.head === null ? [] : [`HEAD (${found.head.actual}, expected ${found.head.expected})`]), ...found.files.map((file) => `${file.path} (${file.outcome})`)].join(', ');

/**
 * The command a fixer runs to snapshot into a directory: `node` on the
 * worker's PATH, which every shell a runtime gives runs the same way, the
 * engine's entry, and the index placeholder the task asks the fixer to
 * fill in.
 */
export function snapshotCommandFor(engineEntry: string, into: string): string {
  return `node "${engineEntry}" snapshot --finding ${snapshotIndexPlaceholder} --into "${into}"`;
}

/**
 * The command a fixer runs to claim a file for its cluster (R1, R2 of
 * commit series integrity): `node` as for the snapshot command, the
 * engine's entry and the round's claims directory each quoted by
 * `shellQuoted`, the unit's key, and the path placeholder the task asks the
 * fixer to fill in, single-quoted so a path with a space stays one argument.
 * A path the fixer puts there that holds a `'` must have it escaped as the
 * fixer's shell requires, which the engine, not knowing that shell, cannot.
 */
export function claimCommandFor(engineEntry: string, unit: string, into: string): string {
  return `node ${shellQuoted(engineEntry)} claim --path '${claimPathPlaceholder}' --unit ${unit} --in ${shellQuoted(into)}`;
}

/**
 * The run that a second pass continues into the fix pass (R1, R4 of the
 * review of a fix run): the one the first pass brought to its read-only
 * report, with the path of that report, the lock of the run, which the
 * first pass still holds so no other command takes the run between the
 * report and its `fix.pinned`, and the pull request it reviewed at its
 * head, which a refusal names.
 */
interface Continuing {
  readonly runId: string;
  readonly reportPath: string;
  readonly release: ReleaseLock;
  readonly pullRequest: number;
  readonly head: string;
}

/** What one pass ended with, and the release of the run's lock, which a pass that ends with an outcome leaves held for `runReview` to release. */
interface Pass {
  readonly outcome: ReviewOutcome;
  readonly release: ReleaseLock;
}

/**
 * Whether the command names the pull request of `run` with `--pr`
 * (`namesScope`), which alone states the intent to fix that run (PD4, PD6
 * of the review of a fix run): a command of another scope, or of another
 * pull request, names no run of this one. A command with no scope source,
 * as a pass that only answers, names none.
 */
function namesItsPullRequest(scope: ScopeSource | undefined, run: RunState): boolean {
  return scope !== undefined && scope.pullRequest && run.scope !== null && run.scope.pullRequest !== null && namesScope(scope.choice(), run.scope);
}

/**
 * Whether a command with `--fix` that brings this run to its read-only
 * report continues it into the fix pass (R1, R3 of the review of a fix
 * run): a read-only run of a pull request that `notContinuable` gives no
 * reason against, and that the command names with `--pr`
 * (`namesItsPullRequest`); a command that resumed it naming another scope
 * leaves its `--fix` ignored, as for any resumed read-only run.
 */
function continuesAfterReport(run: RunState, scope: ScopeSource | undefined): boolean {
  return run.review !== null && run.review.fix === null && (run.scope?.pullRequest ?? null) !== null && notContinuable(run) === null && namesItsPullRequest(scope, run);
}

/**
 * What the configuration and the resume of a run that `continuesAfterReport`
 * say this command does with it: it continues the run only when its
 * decisions send a finding to a fixer, since one with nothing to fix ends
 * with its read-only report (R2 of the review of a fix run), which these
 * lines are logged before.
 */
const continuedAfterReportWords = 'once its report is written, this command continues it into the fix pass when its decisions send a finding to a fixer';

/**
 * Run a review to its report or its blocker, in one pass or two (R1, R2,
 * R4 of the review of a fix run). The first pass runs the run this
 * command finds, continues or creates. When it ends with the read-only
 * report of a run of a pull request, the command gives `--fix` and its
 * `--pr` names that pull request, the run is continued into the fix pass by a second pass that names it,
 * unless its decisions route no finding to a fixer, when the command ends
 * with the read-only report and the log says why. The run's lock is held
 * from the first pass to the end of the second.
 */
export async function runReview(options: ReviewOptions): Promise<ReviewOutcome> {
  const log = options.log ?? ((line: string): void => {
    process.stderr.write(`${line}\n`);
  });
  const first = await runPass(options, log, null);
  try {
    if (first.outcome.kind !== 'report' || (options.fix ?? null) === null) return first.outcome;
    const run = options.checkpoint.fold(first.outcome.runId);
    if (!continuesAfterReport(run, options.scope)) return first.outcome;
    const nothing = nothingToFix(run);
    if (nothing !== null) {
      log(`run ${run.id} has no finding to fix: ${nothing}; it ends with its read-only report, and its fix pass does not run`);
      return first.outcome;
    }
    const second = await runPass(options, log, { runId: run.id, reportPath: first.outcome.reportPath, release: first.release, pullRequest: run.scope!.pullRequest!.number, head: run.scope!.head });
    return second.outcome;
  } finally {
    // The second pass holds the first's lock, so this releases it once, however the command ends.
    first.release();
  }
}

/**
 * The refusal of a second pass, with what the command leaves (R4 of the
 * review of a fix run): the refusal's own words and action, then that the
 * review is written, where its read-only report is, and that, to keep
 * this run rather than start a new one as an action may offer, the same
 * command continues it once the action that keeps it is taken, while the pull
 * request is still at the head the run reviewed, since a later command
 * reads the pull request again and reviews a head that moved in a new
 * run. Nothing was appended, so the run stays complete and continuable.
 * Any other error is given as it is.
 */
function continuationRefused(error: unknown, continuing: Continuing): unknown {
  if (!(error instanceof ReviewRefusedError)) return error;
  return new ReviewRefusedError(`${error.message}; the review of run ${continuing.runId} is written, and its read-only report is ${continuing.reportPath}; to continue this run rather than start a new one, take the action that keeps it, after which \`deep-review review --pr ${String(continuing.pullRequest)} --fix\` continues it into the fix pass while the pull request is still at ${continuing.head}, the head the run reviewed, and reviews a head that has moved in a new run`, error.code);
}

/**
 * One pass of a review: open the run, or the one `continuing` names, and
 * run it to its report or its blocker. A pass that ends with an outcome
 * leaves the run's lock held and gives its release; one that throws
 * releases it.
 */
async function runPass(options: ReviewOptions, log: (line: string) => void, continuing: Continuing | null): Promise<Pass> {
  const commandEnvironment = options.environment ?? process.env;
  const platform = options.platform ?? process.platform;
  const adapter = options.runtimes.get(options.runtime);
  const roles = assembleRoles(options.rolesRoot);
  const rolesByKey = new Map(roles.map((role) => [role.key, role]));

  const { checkpoint } = options;
  // Every comparison with what the run expects, and every patch, sees a file as git would store it (R22 of the fix pass).
  const content = gitContent(options.worktree, (reference) => checkpoint.evidence.read(reference));
  const source = options.configuration ?? unconfiguredSource(options);
  let opened: OpenedRun;
  try {
    opened = await openRun({ ...options, log, environment: commandEnvironment, platform, adapter, roles, match: content.match, source, continuing });
  } catch (error) {
    throw continuing === null ? error : continuationRefused(error, continuing);
  }
  let state = opened.state;
  const runId = state.id;
  const { release, capture, configure } = opened;
  // A run of a pull request launches its workers and its checks without the variables that hold a token for gh, since they run the code of the change; only the engine's own calls of gh need them, which are the reads of the pull request before here and the questions about related repositories, whose gh the command makes from its own environment (R15 of the review on the pull request; R9 of the related repositories of a listed owner).
  const ofPullRequest = (capture === null ? state.scope?.pullRequest ?? null : capture.pullRequest) !== null;
  const environment = ofPullRequest ? withoutVariables(commandEnvironment, ghTokenVariables, platform) : commandEnvironment;
  const inFlight = new Map<string, InFlight>();
  /**
   * The check settings the planner and the survey read, once the run is
   * configured: the ones the run recorded (R11 of the configuration), with
   * this invocation's check flags over them, which settle their kinds until
   * the checks are planned (TD6 of the repository survey); on a run
   * configured before the settings, the flags alone.
   */
  const runCheckSettings = (): CheckSettings => checkSettingsInForce(state.review === null ? null : recordedCheckSettings(state.review.configuration), options.fix ?? null);
  const userFiles = once(() => existingUserRulesFiles(options.home));
  const hints = once(() => (state.review?.configuration.fix === true ? hintChecks(readRootManifests(options.worktree), unsettledKinds(runCheckSettings())) : []));
  const authorship = once(() => reviewerAuthorship(options.worktree));
  /**
   * What this invocation knows for the survey: the platform and the check
   * flags, and three parts each read once, when first asked for. The
   * user-level rules files that exist are read by the surveyor's task, the
   * check of its answer and a run going on without the survey; in a fix
   * run the manifest rules' hint for each kind no flag settles only by the
   * task and the check; the reviewer's authorship of the recent history
   * (two git commands) only by the task. So a run going on without its
   * survey reads the user-level files alone, and a root manifest or a git
   * history it cannot read does not stop it there.
   */
  const surveyed: SurveyInputs = {
    platform,
    get checkSettings() {
      return runCheckSettings();
    },
    get userFiles() {
      return userFiles();
    },
    get hints() {
      return hints();
    },
    get authorship() {
      return authorship();
    },
  };
  const surveyInputs = (): SurveyInputs => surveyed;
  const engineEntry = options.engineEntry ?? process.argv[1] ?? 'deep-review';
  const scratchBase = join(options.scratchRoot ?? defaultScratchRoot(), checkpointScratchKey(checkpoint));
  // Whether the worktree's file system folds case, which every claim's marker name follows (TD4 of commit series integrity); probed once, when the first claims directory is read or prepared.
  const caseInsensitive = once(() => caseInsensitiveFileSystem(options.worktree));
  const directories = claimsDirectories({ scratchBase, runId, worktree: options.worktree, state: () => state, caseInsensitive, command: (key, directory) => claimCommandFor(engineEntry, key, directory), log });
  const { claims } = directories;
  /** The texts the check of the namer's answer reads, given once the run's scope is known. */
  let relatedTexts: (() => Omit<NamerCheckInput, 'permitted' | 'owners'>) | null = null;
  /** The texts the check of the valuer's answer reads, given with them. */
  let valueTexts: (() => ValueCheckInput) | null = null;
  /** What turning a worker's work into events reads, from the fold as it is now. */
  const revisionContext = (): RevisionContext => ({ state, worktree: options.worktree, evidence: checkpoint.evidence, match: content.match, claims });
  // The git common directory, which the writer's task is cleaned of with the other places of the run, asked of git once, when a writer first launches (R11 of the review on the pull request).
  const gitCommon = once(() => locateCheckpoint(options.worktree).commonDir);
  /**
   * What a writer launches with (R11, R18 of the review on the pull
   * request): the machine its task is cleaned of, from the run as it is
   * now, so the scratch directories of every worker launched so far are
   * among its places.
   */
  const writerLaunch = (): WriterLaunch => ({
    machine: machineContextOf({ worktree: state.worktree, checkpoint: checkpoint.root, gitCommon: gitCommon(), engine: dirname(engineEntry), workers: state.workers, environment: commandEnvironment, platform }),
  });
  /** The patch series of `revisions`, put in the evidence store: one patch per revision, rendered from the frozen bytes in ledger order, each with the message its commit would carry, whose subject it is given with (R13, R20, TD12 of the fix pass). */
  const storedPatches = (fix: FixState, revisions: readonly TreeRevised[]): DocumentationPatch[] => {
    const messaged = revisions.map((revision) => ({ ...revision, change: { ...revision.change, message: revisionMessageOf(fix, revision) } }));
    // The series has one patch per revision, in their order.
    return messaged.length === 0 ? [] : patchSeries(messaged, (reference) => checkpoint.evidence.read(reference), objectFormat(options.worktree), content.stored).map((patch, index) => ({ reference: checkpoint.evidence.put(patch), subject: messaged[index]!.change.message.subject }));
  };
  /** The patch of each revision of the fixes alone, with its subject, which the documentation step's task names before its worker launches, so it reads the edits of the run apart from the reviewed change (R2 of the documentation step). */
  const fixPatches = (current: RunState): DocumentationPatch[] => {
    const fix = current.review!.fix!;
    return storedPatches(fix, fix.revisions.filter((revision) => revision.phase === 'fixes'));
  };
  /**
   * Log a settled worker and append its finish with what it contributes,
   * in one append, so a stop cannot record the one without the other (R6
   * of resumable runs). An answer set aside because the tree of a phase
   * that only reads drifted is no contribution, so its finish goes alone,
   * and the worker is not lost at the next start. Any failure before that
   * append, a check of the tree or a contribution that cannot be built, or
   * the append itself, which the fold refuses, leaves the finish alone on
   * the ledger and is thrown. A launcher error is thrown, since nothing was
   * recorded for its unit.
   */
  const record = (settled: Settled, startedAt: number): void => {
    const name = unitName(settled.unit.phase, settled.unit.key);
    // The launcher threw instead of returning a receipt (a run abandoned meanwhile, an invocation it refused, a runtime that no longer qualifies): the review cannot go on.
    if ('error' in settled) throw settled.error;
    const { receipt } = settled;
    const summary = adapter.summarizeUsage(receipt.runtime.usage);
    log(`worker ${settled.unit.role} ${name}: ${receipt.outcome} in ${seconds(Date.now() - startedAt)}${usd(summary.costUsd)}${receipt.error === null ? '' : `: ${receipt.error}`}`);
    const { phase } = settled.unit;
    const { finish } = receipt;
    /**
     * What the worker contributes, from the fold as it is now, with its lines
     * logged: nothing for an answer set aside on a drift the attempt
     * recorded, the check of the tree for a drift found now, else what its
     * answer records.
     */
    const contribution = (): NewEvent[] => {
      // An answer of a reading phase is recorded only while the tree is the one the run expects (PD10): once it drifted in this attempt, every answer settling is set aside, neither recorded nor counted as a failure, and the attempt blocks when the workers in flight have settled. An editing phase's tree changes by design, and its end check judges it instead (TD2 of the fix pass).
      if (receipt.outcome === 'completed' && !isEditingPhase(phase)) {
        const attempt = state.review!.phases[phase].attempt;
        const recorded = state.review!.checks.find((check) => check.phase === phase && check.attempt === attempt && check.drifted);
        if (recorded !== undefined) {
          log(`worker ${settled.unit.role} ${name}: answer set aside: the worktree drifted from what the run expects: ${driftList(recorded)}`);
          return [];
        }
        const found = findDrift(state, options.worktree, content.match);
        if (drifted(found)) {
          log(`worker ${settled.unit.role} ${name}: answer set aside: the worktree drifted from what the run expects: ${driftList(found)}`);
          const check = worktreeChecked(state, options.worktree, phase, attempt, 'answer', found).payload;
          return [{ kind: 'worktree.checked', version: writtenVersion('worktree.checked', [check.phase], { moment: check.moment }), payload: check }];
        }
      }
      const settling = phase === 'fixes' ? directories.settleReading(settled.unit.key) : { access: claims, lost: false };
      const events = contributionOf(settled.unit, receipt, { ...revisionContext(), claims: settling.access, survey: surveyInputs, claimsLost: settling.lost, log: (line) => log(`worker ${settled.unit.role} ${name}: ${line}`), ...(relatedTexts === null ? {} : { related: relatedTexts }), ...(valueTexts === null ? {} : { values: valueTexts }) });
      for (const event of events) {
        for (const line of claimLines(event)) log(line);
        if (event.kind === 'attempt.failed') log(`worker ${settled.unit.role} ${name}: attempt failed: ${(event.payload as { reason: string }).reason}`);
        if (event.kind === 'tree.revised') log(`worker ${settled.unit.role} ${name}: ${revisionSummary(event.payload as TreeRevised)}`);
        if (event.kind === 'survey.recorded') for (const line of surveyLines(runId, event.payload as SurveyRecorded)) log(line);
        if (event.kind === 'decisions.recorded') log(`worker ${settled.unit.role} ${name}: decided ${decisionCountWords(decisionCounts((event.payload as DecisionsRecorded).decisions))}`);
      }
      return events;
    };
    // The one append records the finish with the contribution; whatever throws before it, a fold, a git command, a read of the tree or of the claims, or the contribution, the finish goes alone, and a failure of that append too leaves the first error to surface. A set-aside answer with no finish has nothing to append.
    try {
      state = checkpoint.fold(runId);
      const events = contribution();
      if (finish !== null || events.length > 0) state = append(checkpoint, state, [...(finish === null ? [] : [finish]), ...events]);
    } catch (error) {
      if (finish !== null) {
        try {
          state = append(checkpoint, state, [finish]);
        } catch (alone) {
          log(`worker ${settled.unit.role} ${name}: its finish is not recorded either: ${alone instanceof Error ? alone.message : String(alone)}`);
        }
      }
      throw error;
    }
    // The round's directory is prepared again at once, not at the next launch: a late claim just recorded holds its file there too, and a cluster that has just settled holds nothing more, before any sibling's next claim (R1, TD2 of commit series integrity). A directory found gone is lost, as at a launch.
    if (phase === 'fixes' && directories.lost() === null) directories.prepare(settled.unit.key);
  };
  /** What makes and removes the run's worktrees of the base, with its lines in the log of the phase (R1, R11 of the facts before a merge). */
  const baseTrees: BaseTreeContext = { runId, worktree: options.worktree, scratch: scratchBase, checkpointRoot: checkpoint.root, environment, log: (line) => log(`phase base-checks: ${line}`) };
  /**
   * Where the checks of an attempt of `base-checks` run: the worktree of
   * the base, or why there is none, and the environment of its checks,
   * made at the attempt's first due check, since each attempt makes its
   * own (TD16 of the facts before a merge); null until then, and once the
   * phase removed its worktrees.
   */
  let onBase: { readonly attempt: number; readonly tree: BaseTree; readonly environment: NodeJS.ProcessEnv } | null = null;
  /** Remove every worktree of the base the run has (TD3 of the facts before a merge). */
  const removeBase = (): void => {
    removeBaseTrees(baseTrees);
    onBase = null;
  };
  // Whether the loop threw, which alone releases the run's lock here; a pass that ends with an outcome leaves it to runReview.
  let threw = false;
  try {
    if (capture !== null) {
      // At the base the configuration was read at, which the capture holds it to (R4 of the configuration).
      // A tree emptied since the run was opened is refused as the listing refused it, exit 2; the run, with no scope, resumes on the next command.
      state = refusingEmptyChange(() => captureScope(checkpoint, runId, capture.request, { exclude: capture.exclude, base: capture.base, ...(capture.pullRequest === null ? {} : { pullRequest: capture.pullRequest }) }));
      const excluded = state.scope!.excluded.count;
      const reviewed = state.scope!.pullRequest === null ? '' : `${pullRequestLabel(state.scope!.pullRequest)}, `;
      log(`run ${runId}: scope captured, ${reviewed}${String(state.scope!.files.length)} files${excluded === 0 ? '' : `; scope.exclude left out ${String(excluded)} changed path${excluded === 1 ? '' : 's'}`}`);
    }
    if (configure !== null) {
      // Pin both permissions before the survey. The read-only pull request
      // configuration also records the writer's language, the approval policy
      // and the form of the review.
      state = append(checkpoint, state, [{ kind: 'review.configured', version: configure.version, payload: configure.payload }]);
      const pinnedNow = configure.payload;
      const language = state.review!.explanationStep ? `; it explains its review in ${reviewLanguage(state.review!)}, its writer answering at version ${String(explanationVersionOf(state.review!))}` : '';
      // A run of a pull request is configured read-only with --fix too, and this command continues it once its report is written (R1 of the review of a fix run): said by the rule runReview continues it by, not by the version of its configuration.
      const continues = (options.fix ?? null) !== null && continuesAfterReport(state, options.scope) ? `; ${continuedAfterReportWords}` : '';
      log(`run ${runId}: configured for ${pinnedNow.runtime} ${pinnedNow.version}, models ${pinnedNow.models.strong} and ${pinnedNow.models.fast}${pinnedNow.fix ? ', with the fix pass' : ''}${pinnedNow.codex === null ? '' : `, Codex Windows sandbox ${pinnedNow.codex.windowsSandbox}`}; the reviewer's own rules: ${pinnedNow.survey.userRules}${language}${continues}`);
      for (const line of configuredLines(runId, configure.resolved)) log(line);
    }
    const configuration = state.review!.configuration;
    // What every worker launches with, from what the run pinned, however long ago it was configured.
    const pinned = pinnedRuntimeOptionsOf(configuration);
    // The directories every worker and check finds first on PATH (R11, TD10 of the configuration).
    const toolsPath = settingOf(configuration, 'tools.path').value ?? [];
    // Said before the first worker of every invocation, so the operator knows before paying for a fix run whose editors cannot run the build (R5 of the Codex sandbox).
    const unelevatedEditors = editorsUnderUnelevatedSandbox(configuration, platform);
    if (unelevatedEditors) log(unelevatedEditorsWarning(runId));
    state = recordLimits(checkpoint, state, limitsInForce(configuration, options.flags, adapter), log);
    state = recordLostWorkers(checkpoint, state, { worktree: options.worktree, match: content.match, claims }, log);
    state = reenterPhase(checkpoint, state, adapter, log);

    const scope = state.scope!;
    /**
     * The commit messages of the change, which the tasks of the triage, of
     * the namer, of the assessor, of a writer that gives the core of the
     * change and of the valuer list, read from git when the first of these
     * launches (R6 of the brief of a run; PD8 of the risk of a change; R2
     * of the review value of a finding); a run resumed after its triage
     * reads them at the launch of its assessor or its writer. A commit does
     * not change, so a relaunch lists the same ones. A history git cannot
     * read costs the workers launched from then on those words, never the
     * run: each task says so, as the log does.
     */
    const changeMessages = once((): ChangeMessages => {
      try {
        // A change of the working tree alone has no commits to read; any other names the commits from its base to its head, which may be none, and a ref or range scope also holds the working tree.
        const shape = changeShapeOf(scope);
        if (shape === 'working-tree') return { kind: 'working-tree' };
        return { kind: 'read', messages: commitMessages(options.worktree, scope.base, scope.head), withTree: shape === 'commits-and-tree' };
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        log(`run ${runId}: could not read the commit messages of the change, so the workers whose tasks list them, the triage, the namer, the assessor, the writer and the valuer, read none from here on: ${reason}`);
        return { kind: 'unreadable', reason };
      }
    });
    /**
     * The related repositories of this invocation (the sections "The fetch
     * and the store" and "The related trees" of the design of a review that
     * reads related repositories), made when first asked for, in a run with
     * the phase related alone.
     */
    const relatedRun = once(() => new RelatedRun({ runId, checkpointRoot: checkpoint.root, worktree: options.worktree, environment, platform, clones: relatedClones(), log }));
    /** The identity of the repository of the pull request, whose readers read the review, or null in a run of no pull request, which asks GitHub nothing (R4, R5 of the related repositories of a listed owner). */
    const reviewedRepository = scope.pullRequest === null ? null : pullRequestIdentity(scope.pullRequest);
    /** What asks GitHub about the related repositories of a listed owner in this invocation, with the `gh` that the command makes at the first call. */
    const relatedHost = once(() => new RelatedHost(options.github));
    /**
     * The paths of `related.clones` as the settings give them now: each
     * invocation reads them again, since a path is a fact of the machine of
     * the invocation and a later value can only give a recorded commit (the
     * section "A resumed run, a continued run and a replay" of the design of
     * a review that reads related repositories). A configuration that cannot
     * be read now gives the recorded value.
     */
    const relatedClones = (): readonly string[] => {
      try {
        const now = source.resolve({ base: scope.base, policy: readPolicy(options.rolesRoot), runtime: adapter.name, costInUsd: adapter.capabilities.costInUsd });
        return resolvedValue(now, 'related.clones') ?? [];
      } catch (error) {
        log(`run ${runId}: the configuration cannot be read now, so the related repositories use the local clones the run recorded: ${error instanceof Error ? error.message : String(error)}`);
        return settingOf(configuration, 'related.clones').value ?? [];
      }
    };
    /** The title and the description of the pull request as the tasks of the namer and of the valuer give them and the checks of both read them, the description cut at its limit; null in a run of no pull request. */
    const pullRequestText = once((): PullRequestText | null => pullRequestTextOf(scope.pullRequest, checkpoint.evidence));
    /** The texts of the change that the checks of a quote read. */
    const changeTexts = (): ValueCheckInput => changeTextsOf(options.worktree, scope, changeMessages(), pullRequestText());
    valueTexts = changeTexts;
    /** Check quotes against the change, the pull request as the task gave
     * it, both states of each file and the exact documents in the index. */
    relatedTexts = (): Omit<NamerCheckInput, 'permitted' | 'owners'> => {
      const related = state.review!.related!;
      const documentText = (number: string): string | null => {
        const doc = documentOf(related, number);
        return doc === undefined ? null : checkpoint.evidence.read(doc.blob).toString('utf8');
      };
      return { ...(hasDocuments(related) ? { documentText } : {}), reviewed: reviewedRepository, ...changeTexts() };
    };
    const blocks: { survey?: string; namer?: string; rest?: string; withChange?: string; lost?: number } = {};
    /**
     * The scope block a phase's workers receive, each rendered once: the
     * surveyor's has neither the convention sources, which the survey is
     * there to name, nor the patch, which it does not read; every later
     * worker's lists the sources the survey recorded, so it is rendered
     * after the survey phase, and carries the patch (R7, TD10 of the
     * repository survey). Every worker after the triage also gets the
     * triage's account of the change once the triage gave one; the triage
     * itself, and a run whose triage gave none or recorded none, get the
     * block without it (R5, TD4 of the brief of a run). Every worker after
     * the namer gets the related repositories of a run that has them, the
     * namer its own block with none; a tree recorded lost in the
     * invocation renders the later blocks again, as the fix pass of a run
     * of a pull request continued in one process can lose one (R11, R17 of
     * a review that reads related repositories).
     */
    const scopeBlockFor = (phase: Phase): string => {
      if (phase === 'survey') return (blocks.survey ??= surveyScopeBlock({ worktree: options.worktree, scope, evidence: checkpoint.evidence }));
      const survey = state.review!.phases.survey.status;
      if (survey !== 'completed' && survey !== 'degraded' && survey !== 'skipped') throw new Error(`Run ${runId} renders the scope block of a ${phase} worker while its survey is ${survey}`);
      const related = state.review!.related;
      const blockWith = (change: TriageReading | null, withRelated = true): string => {
        const known = conventionsKnown(state.review!.survey);
        // A run that predates the survey gets the rules files the engine listed when it was configured, which its pinned role prompts expect.
        const conventions: ScopeConventions = known.status === 'predates-survey' ? { status: 'predates-survey', rulesFiles: presurveyRulesFiles(options.worktree, scope.files.map((file) => file.path), options.home) } : known;
        const relatedScope = !withRelated || related === null ? null : { state: related, directoryOf: (place: number) => treePath(checkpoint.root, runId, place) };
        return scopeBlock({ worktree: options.worktree, scope, evidence: checkpoint.evidence, conventions, change, related: relatedScope });
      };
      if (phase === 'related') return (blocks.namer ??= blockWith(null, false));
      const lost = related?.lost.length ?? 0;
      if (blocks.lost !== lost) {
        delete blocks.rest;
        delete blocks.withChange;
        blocks.lost = lost;
      }
      const change = phase === 'triage' ? null : changeReadingOf(state.review!.change);
      if (change === null) return (blocks.rest ??= blockWith(null));
      return (blocks.withChange ??= blockWith(change));
    };
    /**
     * The run going on without its survey, as the event that records it and
     * logged with it: a read-only review whose surveyor failed twice, or a
     * fix run whose flags settle every check after its survey blocked. The
     * pinned policy alone decides the user-level files of such a run (R3,
     * R9 of the repository survey).
     */
    const surveyFailedEvent = (reason: string): NewEvent => {
      const failure = surveyFailure(reason, configuration.survey.userRules, userFiles());
      log(`phase survey: going on without the survey: ${failure.reason}`);
      for (const line of surveyLines(runId, failure)) log(line);
      return { kind: 'survey.failed', version: 1, payload: failure };
    };
    /**
     * Write back what a check a kill cut short left changed in the files the
     * run expects (R7, TD7 of resumable runs): `tree.restored` first, after
     * the events `before` gives, in one append, with what the tree held
     * frozen as evidence, then the expected bytes. A file the write back
     * leaves as the tree holds it is logged with the reason, and the check
     * of the tree after it, with the moment `restored`, which is the
     * planner's next step as after a write back a stop interrupted, finds it
     * drifted and blocks. A stop between the record and the writes leaves
     * the drift, which the next start writes back again.
     */
    const restore = (phase: TreeCheckPhase, attempt: number, check: CutShortCheck, files: readonly RestoredFile[], before: readonly NewEvent[] = []): void => {
      state = append(checkpoint, state, [...before, { kind: 'tree.restored', version: 1, payload: { phase, attempt, check, files: [...files] } satisfies TreeRestored }]);
      const left = new Map(writeBack(options.worktree, files, (reference) => checkpoint.evidence.read(reference)).map((file) => [file.path, file.reason]));
      for (const file of files) {
        const changed = `which it changed before a kill cut it short in attempt ${String(check.attempt)}`;
        const reason = left.get(file.path);
        const bytes = file.before === null ? 'none, the file was absent' : 'blob' in file.before ? `at ${checkpoint.evidence.pathOf(file.before.blob)}` : `${file.before.oversized.sha256}, too large to have been kept`;
        log(reason === undefined ? `check ${check.kind} (${phase}): wrote back ${file.path}, ${changed}; the bytes before are ${bytes}` : `check ${check.kind} (${phase}): did not write back ${file.path}, ${changed}: ${reason}; the bytes in the tree are ${bytes}`);
      }
    };
    const baseOf = (attempt: number): { readonly tree: BaseTree; readonly environment: NodeJS.ProcessEnv } => {
      if (onBase?.attempt === attempt) return onBase;
      const tree = makeBaseTree(baseTrees, scope.base);
      const base = baseEnvironment(environment, options.worktree, toolsPath);
      // No event carries the environment of a check, so the log names what the phase changed in it.
      if (tree.kind === 'made' && base.changed.length > 0) log(`phase base-checks: its checks run without ${base.changed.join('; ')}`);
      onBase = { attempt, tree, environment: base.environment };
      return onBase;
    };
    /**
     * Run one due check, or record it skipped, and append what it did: its
     * start before it runs (R7 of resumable runs), then its `check.ran`,
     * which names the run it replaces (R3), and a revision when it wrote
     * to files the run expects or to any other tracked file (R9, TD6 of the
     * fix pass; PD9 of commit series integrity), judged against a manifest
     * of the tracked files taken just before it into the run's own scratch.
     * A run the engine killed at its timeout records no revision: its
     * writes are no work of a complete check, so the files the run expects
     * are written back in the same step, and the check runs once more. The
     * engine runs at most one check, and no worker, at a time, so it awaits
     * the check here. A check on the base runs in the worktree of the base
     * of its attempt, with the environment of a check there, and takes no
     * manifest, records no revision and writes nothing back, since it
     * never touches the reviewed worktree (R1, TD14 of the facts before a
     * merge); an attempt with no worktree of the base records each due
     * kind skipped with the reason.
     */
    const runDueCheck = async (phase: CheckPhase, attempt: number, due: DueCheck): Promise<void> => {
      const replaces = due.replaces === null ? null : { attempt: due.replaces.run.attempt, outcome: due.replaces.run.outcome };
      // A kind only to be recorded skipped needs no worktree of the base: the planner gave it the reason already, its build's own when that was skipped (R5 of the facts before a merge).
      const base = isTreeCheckPhase(phase) || due.skip !== null ? null : baseOf(attempt);
      // An attempt with no worktree of the base gives each kind it runs that reason (R5 of the facts before a merge).
      const skip = base?.tree.kind === 'none' ? base.tree.skip : due.skip;
      if (skip !== null) {
        log(`check ${due.kind} (${phase}): skipped, ${skip.error}`);
        const now = new Date().toISOString();
        const skipped: CheckRan = { phase, attempt, kind: due.kind, command: due.command, outcome: 'skipped', exitCode: null, signal: null, termination: null, startedAt: now, endedAt: now, stdout: null, stderr: null, error: truncated(skip.error, maxRecordedTextLength), replaces, skipReason: skip.reason };
        state = append(checkpoint, state, [checkRanEvent(skipped)]);
        return;
      }
      if (due.replaces !== null) log(`check ${due.kind} (${phase}): running again; ${rerunWords(due.replaces)}`);
      log(`check ${due.kind} (${phase}): ${due.command}`);
      const timeoutMs = configuration.checks?.timeoutMs;
      if (timeoutMs === undefined) throw new Error(`Run ${runId} runs a check without the checks it pinned`);
      state = append(checkpoint, state, [{ kind: 'check.started', version: writtenVersion('check.started', [phase]), payload: { phase, attempt, kind: due.kind, command: due.command } satisfies CheckStarted }]);
      const manifest = base === null ? prepareCheckManifest(join(scratchBase, runId, 'checks', `${phase}-${due.kind}`), options.worktree) : null;
      // Where the check runs, chosen once: the reviewed worktree with the engine's environment, or the worktree of the base, whose environment has the directories of tools.path already, less those inside the reviewed worktree.
      const site = base?.tree.kind === 'made' ? { worktree: base.tree.path, environment: base.environment, toolsPath: [] } : { worktree: options.worktree, environment, toolsPath };
      const result = await runCheck(checkpoint.evidence, {
        command: due.command,
        ...site,
        timeoutMs,
        ioDirectory: join(checkpoint.root, ioDirectoryName, `check-${randomUUID()}`),
        ...(options.runProcess === undefined ? {} : { runProcess: options.runProcess }),
      });
      // The second cut of a kind in one attempt is its result, a failure that names both marks (R4 of resumable runs).
      const cutAgain = secondCut(due.replaces, attempt, result.outcome);
      const outcome = cutAgain ? 'failed' : result.outcome;
      const error = cutAgain ? `cut twice in attempt ${String(attempt)}: it ended first with ${killMarkWords(due.replaces!.run)}, then with ${killMarkWords(result)}` : result.error;
      log(`check ${due.kind} (${phase}): ${outcome} in ${seconds(Date.parse(result.endedAt) - Date.parse(result.startedAt))}${error === null ? '' : `: ${error}`}`);
      if (outcome === 'cut') log(`check ${due.kind} (${phase}): cut, it ended with ${killMarkWords(result)}; it runs again`);
      const ran: CheckRan = { phase, attempt, kind: due.kind, command: due.command, outcome, exitCode: result.exitCode, signal: result.signal, termination: result.termination, startedAt: result.startedAt, endedAt: result.endedAt, stdout: result.stdout, stderr: result.stderr, error: error === null ? null : truncated(error, maxRecordedTextLength), replaces, skipReason: null };
      const recorded = checkRanEvent(ran);
      // A run on the base, which alone takes no manifest, wrote nothing of the reviewed worktree to write back or record as a revision (TD14 of the facts before a merge).
      if (!isTreeCheckPhase(phase) || manifest === null) {
        state = append(checkpoint, state, [recorded]);
        return;
      }
      // A run a kill ended, the engine's at the timeout or one from outside with a kill mark or no result from its guard, a second cut recorded failed among them, records no revision: what it wrote is written back instead. The run as recorded decides it, through the predicate the replay reads (`killedRun`), so the write back here and the one after a stop cannot disagree on a kill.
      if (killedRun(ran)) {
        restore(phase, attempt, { kind: due.kind, attempt }, restoredFiles(state, options.worktree, content.match, checkpoint.evidence), [recorded]);
        return;
      }
      const revision = checkRevision(revisionContext(), phase, due.kind, due.command, manifest);
      if (revision !== null) {
        const expected = expectedTreeOf(state);
        const outside = (revision.payload as TreeRevised).files.filter((file) => !expected.has(file.path)).length;
        log(`check ${due.kind} (${phase}): rewrote ${fileCount((revision.payload as TreeRevised).files.length)}${outside === 0 ? ' the run expects' : `, ${String(outside)} of them outside what the run expects`}; recorded as its revision`);
      }
      state = append(checkpoint, state, [recorded, ...(revision === null ? [] : [revision])]);
    };

    // The copy the step write-report wrote in this invocation, which the outcome names (R14 of the brief of a run).
    let copied: { readonly path: string | null } | null = null;
    for (;;) {
      const review = state.review!;
      if (review.related !== null) relatedRun().retireContextIndex(review.related);
      const live: Live = { running: new Set(inFlight.keys()), spend: budgetSpendOf(state, adapter), evidencePath: (reference) => checkpoint.evidence.pathOf(reference), checkSettings: runCheckSettings(), claimsLost: directories.lost() };
      const step = nextStep(review, live);
      switch (step.kind) {
        case 'blocked':
          log(`run ${runId}: blocked in ${step.blocker.phase} (${step.blocker.code}): ${step.blocker.detail}`);
          return { outcome: { kind: 'blocked', runId, blocker: step.blocker, readable: readableNow(checkpoint, state) }, release };
        case 'complete': {
          // A run complete before this invocation wrote nothing now; its copy is rendered from the ledger, as a later command renders it.
          const roles = namedRoles(options.rolesRoot) === null ? null : rolesPlaceholder;
          copied ??= { path: refreshReportCopy(checkpoint, state, { engineEntry, adapter, continueRoles: () => roles, ...(options.home === undefined ? {} : { home: options.home }) }, log) };
          return { outcome: { kind: 'report', runId, reportPath: checkpoint.evidence.pathOf(review.report!.report), copyPath: copied.path, shortForm: briefChatForm(briefOf(state)) }, release };
        }
        case 'start-phase':
          log(`phase ${step.phase}: started (attempt ${String(step.attempt)}); ${progressWords(state, adapter, Date.now())}`);
          state = append(checkpoint, state, [{ kind: 'phase.started', version: writtenVersion('phase.started', [step.phase]), payload: { phase: step.phase, attempt: step.attempt } }]);
          break;
        case 'check-worktree': {
          // What a stop or a crash left of the worktrees of the base goes before the attempt checks the reviewed worktree, so a drift block leaves none (R11, TD3 of the facts before a merge).
          if (step.phase === 'base-checks' && step.moment === 'start') removeBase();
          // A drifted check blocks the attempt at the next step, through the planner's one drift rule.
          const { payload: check, unlisted } = phaseCheck(state, options.worktree, step.phase, step.attempt, step.moment, content.match);
          if (check.drifted) log(`phase ${step.phase}: the worktree ${step.moment === 'restored' ? 'still differs from what the run expects after the write back' : 'drifted from what the run expects'}: ${driftList(check)}`);
          if (check.strays.length > 0) log(`phase ${step.phase}: files no worker accounts for: ${check.strays.join(', ')}${unlisted === 0 ? '' : `, and ${String(unlisted)} more the check does not list`}`);
          state = append(checkpoint, state, [{ kind: 'worktree.checked', version: writtenVersion('worktree.checked', [check.phase], { moment: check.moment }), payload: check }]);
          break;
        }
        case 'restore-tree': {
          // A drift at the start of the attempt that a check a kill cut short explains (R7 of resumable runs): written back rather than blocked on.
          log(`phase ${step.phase}: the ${step.check.kind} check was cut short in attempt ${String(step.check.attempt)}; writing back the files it left changed: ${driftList({ files: step.files, head: null })}`);
          restore(step.phase, step.attempt, step.check, restoredFiles(state, options.worktree, content.match, checkpoint.evidence, new Set(step.files.map((file) => file.path))));
          break;
        }
        case 'plan-verification':
          log(`phase ${step.phase}: ${String(step.groups.length)} group${step.groups.length === 1 ? '' : 's'} planned`);
          state = append(checkpoint, state, [{ kind: 'verification.planned', version: 1, payload: { phase: step.phase, groups: step.groups } }]);
          break;
        case 'plan-fixes': {
          // A run that records the responses counts apart the findings a setting leaves (R21 of what a review asks).
          const { asDecided, bySetting } = heldFindings(state.review!, step.plan);
          const held = asDecided.length;
          log(`phase fixes: ${String(step.plan.clusters.length)} cluster${step.plan.clusters.length === 1 ? '' : 's'} in ${String(step.plan.batches.length)} batch${step.plan.batches.length === 1 ? '' : 'es'} planned; ${String(held)} finding${held === 1 ? '' : 's'} ${heldCountWords(bySetting?.length ?? null)}`);
          state = append(checkpoint, state, [{ kind: 'fixes.planned', version: 1, payload: step.plan }]);
          break;
        }
        case 'plan-documentation': {
          // The controller reads each drift line's path against the worktree, as it reads every path a worker reports, and records the items before the worker starts (R2, TD2, TD8 of the documentation step).
          const items = documentationItemsOf(state.review!.fix!, planPathOf(options.worktree));
          const documents = items.filter(isDocumentItem);
          log(`phase documentation: ${documents.length === 0 ? 'no document the fixes named' : `${String(documents.length)} document${documents.length === 1 ? '' : 's'} the fixes named, ${documents.map((item) => item.path ?? `${item.file} (not a path of the repository)`).join(', ')}`}, and the search planned`);
          state = append(checkpoint, state, [{ kind: 'documentation.planned', version: 1, payload: { items } }]);
          break;
        }
        case 'carry-judgments': {
          // Read once, before the decider, and recorded also with no entry, so a resumed run and each attempt of the decider get the same entries (R22, TD7 of what a review asks).
          const { entries, leftOut } = earlierJudgments(checkpoint, state, log);
          const runs = new Set(entries.map((entry) => entry.run)).size;
          log(`phase decision: ${entries.length === 0 ? 'no earlier judgment of this pull request' : `${String(entries.length)} earlier judgment${entries.length === 1 ? '' : 's'} of this pull request, from ${String(runs)} run${runs === 1 ? '' : 's'}`}${leftOut === 0 ? '' : `; ${String(leftOut)} older one${leftOut === 1 ? '' : 's'} left out, past the limit of ${String(carriedEntriesLimitV1)}`}`);
          state = append(checkpoint, state, [{ kind: 'origins.carried', version: 1, payload: { entries } }]);
          break;
        }
        case 'prepare-context': {
          const payload = await relatedRun().prepareContext(step.repository, step.position, checkpoint.evidence);
          state = append(checkpoint, state, [{ kind: 'related.context', version: 1, payload }]);
          log(`phase related: ${step.repository}: ${payload.cause ?? String(payload.documents.length) + ' context documents'}`);
          break;
        }
        case 'check-readers': {
          // Code asks GitHub who can read the repository of each entry that only a listed owner permits, after the answer of the namer is on the record and before it finds a commit (R4, R9 of the related repositories of a listed owner). Other persons can read the log of a workflow, so a line says neither the visibility nor why there is none (R11, TD6 of it).
          if (reviewedRepository === null) throw new Error(`Run ${runId} has an entry that waits for the readers of a review and no pull request`);
          const { payload, settled } = relatedHost().checkReaders(state.review!.related!, reviewedRepository);
          state = append(checkpoint, state, [{ kind: 'related.readers', version: 1, payload }]);
          for (const entry of settled) log(`phase related: entry ${String(entry.place)}: ${entry.byReaders ? `code ${entry.state === 'accepted' ? 'confirmed' : 'did not confirm'} that each reader of the review can read the repository` : entry.state}`);
          break;
        }
        case 'resolve-related': {
          // Code finds and gets the commit of each accepted entry and makes its tree, after each fetch, before the triage starts (R7 to R9, TD3 of a review that reads related repositories). In a run of a pull request, GitHub confirms the commit of each entry that a listed owner permitted (R7 of the related repositories of a listed owner).
          const resolved = await relatedRun().resolve(state.review!.related!, reviewedRepository === null ? null : relatedHost().confirmCommits());
          const read = resolved.entries.filter((entry) => entry.cause === null).length;
          log(`phase related: ${String(read)} related repositor${read === 1 ? 'y' : 'ies'} read${resolved.entries.length === read ? '' : `, ${String(resolved.entries.length - read)} not read`}`);
          for (const entry of resolved.entries) if (entry.cause !== null) log(`phase related: entry ${String(entry.place)}: ${entry.cause}: ${entry.detail ?? ''}`);
          state = append(checkpoint, state, [{ kind: 'related.resolved', version: resolvedVersion(state.review!.related!), payload: resolved }]);
          break;
        }
        case 'plan-second-round': {
          const { blocked, clusters, batches } = step.plan;
          log(blocked.length === 0 ? 'phase fixes: no finding for a second round' : `phase fixes: second round for ${blocked.map((finding) => finding.id).join(', ')}, in ${String(clusters.length)} cluster${clusters.length === 1 ? '' : 's'} and ${String(batches.length)} batch${batches.length === 1 ? '' : 'es'}`);
          state = append(checkpoint, state, [{ kind: 'fixes.replanned', version: 1, payload: step.plan }]);
          break;
        }
        case 'plan-checks': {
          // The flags of this invocation and the recorded survey, kind by kind, pinned before the triage (R6 of the repository survey); a run going on without its survey records that with the plan, in one append (R9).
          const failed = step.without === null ? [] : [surveyFailedEvent(step.without)];
          for (const check of step.checks) log(`run ${runId}: check ${check.kind}: ${checkLine(check)}`);
          state = append(checkpoint, state, [...failed, { kind: 'checks.planned', version: 3, payload: { checks: [...step.checks] } }]);
          break;
        }
        case 'run-check':
          await runDueCheck(step.phase, step.attempt, step.check);
          break;
        case 'degrade': {
          /** Log one degradation of the phase, by what it gives up, with its reason. */
          const degraded = (what: string, reason: string): void => log(`phase ${step.phase}: ${what}: ${reason}`);
          state = append(checkpoint, state, step.degradations.map((degradation): NewEvent => {
            switch (degradation.kind) {
              case 'survey.failed':
                return surveyFailedEvent(degradation.reason);
              case 'angle.failed':
                degraded(`angle ${degradation.angle} not run`, degradation.reason);
                return { kind: 'angle.failed', version: 1, payload: { angle: degradation.angle, reason: degradation.reason } };
              case 'assessment.failed':
                degraded('the risk of the change not assessed', degradation.reason);
                return { kind: 'assessment.failed', version: 1, payload: { reason: degradation.reason } };
              case 'group.unverified':
                degraded(`group ${degradation.groupId} unverified`, degradation.reason);
                return { kind: 'group.unverified', version: 1, payload: { phase: degradation.phase, groupId: degradation.groupId, reason: degradation.reason } };
              case 'unit.unattempted':
                degraded(`${degradation.key} not attempted${degradation.cause === 'budget' ? ' (budget)' : ''}`, degradation.reason);
                // What failed workers left is already recorded, with each failure (R20 of the fix pass).
                return { kind: 'unit.unattempted', version: writtenVersion('unit.unattempted', [degradation.phase]), payload: { phase: degradation.phase, key: degradation.key, cause: degradation.cause, reason: degradation.reason } };
              case 'related.failed':
                // The run goes on with no related tree, and the report says so (R10 of a review that reads related repositories).
                degraded('no related repository is read', degradation.reason);
                return { kind: 'related.failed', version: 1, payload: { reason: degradation.reason } };
              case 'values.failed':
                degraded('no worker judged the review value of a finding', degradation.reason);
                return { kind: 'values.failed', version: 1, payload: { reason: degradation.reason } };
              case 'explanation.dropped': {
                // The parts an earlier answer of the writer passed are kept, and every other is dropped with the reason, so the run writes its report (R18 of the review on the pull request).
                const dropped = droppedExplanation(state, revisionContext(), degradation.reason);
                const parts = (dropped.payload as ExplanationRecorded).dropped.length;
                degraded(parts === 0 ? 'every part of the explanation kept from an earlier answer' : `${String(parts)} part${parts === 1 ? '' : 's'} of the explanation dropped`, degradation.reason);
                return dropped;
              }
            }
          }));
          break;
        }
        case 'launch': {
          const related = state.review!.related;
          // The identity of the repository under review, for the namer's task, which reads git and so is read before the launch.
          const reviewedIdentity = related !== null && step.units.some((unit) => unit.phase === 'related') ? await relatedRun().reviewedIdentity(scope.pullRequest) : null;
          // The trees are prepared before the first worker after the phase related in each invocation, and a tree that cannot be made again is recorded lost before that worker starts (R17 of a review that reads related repositories).
          const after = step.units.find((unit) => unit.phase !== 'survey' && unit.phase !== 'related');
          if (related?.resolved !== null && related?.resolved !== undefined && after !== undefined) {
            const lost = await relatedRun().prepare(related, after.phase);
            if (lost !== null) {
              for (const entry of lost.entries) log(`phase ${after.phase}: the related tree of entry ${String(entry.place)} is lost: ${entry.detail}`);
              state = append(checkpoint, state, [{ kind: 'related.lost', version: 1, payload: lost }]);
            }
          }
          const context: PhaseContext = {
            state,
            worktree: options.worktree,
            roles: rolesByKey,
            configuration,
            scopeBlock: scopeBlockFor,
            survey: surveyInputs,
            commitMessages: changeMessages,
            evidence: checkpoint.evidence,
            newScratch: () => join(scratchBase, randomUUID()),
            snapshotCommand: (into) => snapshotCommandFor(engineEntry, into),
            unelevatedEditors,
            readerScratch: adapter.capabilities.readOnlyScratch,
            claims,
            documentation: () => ({ patches: fixPatches(state), exclude: state.scope?.request.exclude ?? [] }),
            writer: writerLaunch,
            namer: () => ({
              repository: reviewedIdentity, pullRequest: pullRequestText(),
              index: related ? relatedRun().writeContextIndex(related, checkpoint.evidence) : null,
            }),
            valuer: () => ({ pullRequest: pullRequestText() }),
            withholdShell: adapter.capabilities.withholdShell,
          };
          for (const unit of step.units) {
            // A fixer's claims directory is ready before its task reads the live markers and before the fixer can run the claim command into it; one this engine prepared and finds gone launches nothing more (R12).
            if (unit.phase === 'fixes' && !directories.prepare(unit.key)) break;
            const invocation = invocationFor(unit, context);
            // An editing worker's snapshots compare with the tree as it is now, from a manifest taken here, outside its sandbox (R23, TD20).
            if (invocation.scratch !== undefined) prepareSnapshots(join(invocation.scratch, snapshotsDirectoryName), options.worktree, expectedTreeOf(state).keys());
            log(`worker ${unit.role} ${unit.phase}:${unit.key}: started${batchWords(state, unit)}`);
            const startedAt = Date.now();
            const running: Promise<Settled> = runWorker(checkpoint, runId, invocation, {
              // The finish is appended with the worker's contribution, in record (R6 of resumable runs).
              deferFinish: true,
              runtimes: options.runtimes,
              pinned,
              environment,
              toolsPath,
              platform,
              ...(options.scratchRoot === undefined ? {} : { scratchRoot: options.scratchRoot }),
              ...(options.preflightOptions === undefined ? {} : { preflightOptions: options.preflightOptions }),
              ...(options.runProcess === undefined ? {} : { runProcess: options.runProcess }),
            })
              .then((receipt): Settled => ({ unit, receipt }), (error: unknown): Settled => ({ unit, error }));
            inFlight.set(unitName(unit.phase, unit.key), inFlightOf(unit, startedAt, running));
          }
          break;
        }
        case 'await':
          await recordSettled(inFlight, record);
          break;
        case 'finish-phase':
          // Before the phase's end, so no crash after it leaves a worktree of the base that no later attempt removes (TD3 of the facts before a merge).
          if (step.phase === 'base-checks') removeBase();
          log(`phase ${step.phase}: ${step.outcome}${step.blocker === null ? '' : ` (${step.blocker.code}): ${step.blocker.detail}`}`);
          state = append(checkpoint, state, [{ kind: 'phase.finished', version: writtenVersion('phase.finished', [step.phase]), payload: { phase: step.phase, attempt: step.attempt, outcome: step.outcome, blocker: step.blocker } }]);
          break;
        case 'write-report': {
          // Each new citation of a related tree in a text the report or the review shows is checked and recorded before the report (R13, R15 of a review that reads related repositories).
          const citing = state.review!.related;
          if (citing !== null) {
            const cited = await relatedRun().cite(citing, citedTexts(state));
            if (cited.length > 0) {
              const missed = cited.filter((citation) => citation.result !== 'found').length;
              log(`phase report: ${String(cited.length)} citation${cited.length === 1 ? '' : 's'} of related trees checked${missed === 0 ? '' : `, ${String(missed)} not found as written`}`);
              state = append(checkpoint, state, [{ kind: 'related.cited', version: citedVersion(cited), payload: { citations: cited } }]);
            }
          }
          // One patch per revision of the run (R13 of the fix pass).
          const fixState = state.review!.fix;
          const patches = fixState === null ? [] : storedPatches(fixState, fixState.revisions).map((patch) => patch.reference);
          const statistics = statisticsOf(state, adapter);
          // A fix pass the run budget stopped is continued by the same command with a higher budget, which the report and the log name (R11, R15 of resumable runs).
          const stoppedSpend = fixState === null || budgetStoppedUnits(fixState).length === 0 ? null : budgetSpendOf(state, adapter).usd;
          const continuing = stoppedSpend === null ? null : continueCommand(state, engineEntry, namedRoles(options.rolesRoot), stoppedSpend);
          const fix = state.review!.fix === null ? {} : { fix: { patches, continueCommand: continuing } };
          const text = renderReport(state, { engine: checkpoint.engine, engineEntry, statistics, budgetCheck: statistics.budgetApplied ? budgetSpendOf(state, adapter) : null, store: checkpoint.evidence.root, home: options.home ?? homedir(), ...fix });
          const report = checkpoint.evidence.put(text);
          state = append(checkpoint, state, [
            // A run that skips a phase has no row of it, so it needs no version that names it.
            { kind: 'report.written', version: writtenVersion('report.written', statistics.phases.map((row) => row.phase)), payload: { report, statistics, patches } },
            { kind: 'phase.finished', version: writtenVersion('phase.finished', ['report']), payload: { phase: 'report', attempt: state.review!.phases.report.attempt, outcome: 'completed', blocker: null } },
          ]);
          log(`run ${runId}: report written to ${checkpoint.evidence.pathOf(report)}${patches.length === 0 ? '' : `, with ${String(patches.length)} patch${patches.length === 1 ? '' : 'es'}`}`);
          // The copy is the string the store holds, after the record, so the copy that review writes equals its record (R14 of the brief of a run).
          copied = { path: writeReportCopy(reportCopyPath(checkpoint.root, state), text, runId, log) };
          // The trees go once the report is complete; a later pass of the run makes them again (R18 of a review that reads related repositories).
          const related = state.review!.related;
          if (related !== null) await relatedRun().remove(related);
          if (continuing !== null) log(`run ${runId}: the run budget stopped its fix pass; ${continuing} continues it`);
          break;
        }
      }
    }
  } catch (error) {
    threw = true;
    // A worker's own preflight failed: the runtime stopped qualifying mid-run (an update, a removed binary), which is refused as at startup, with the action for the executable the run pinned; the run is active, a continued one too once pinned, so it can be abandoned.
    const configuration = state.review?.configuration ?? null;
    throw refusalOf(error, configuration === null ? null : { runId, executable: configuration.executable, use: 'resume' });
  } finally {
    // No way out of the loop leaves a worker running: after a launcher error,
    // a failed append or any other throw, the rest are awaited and their
    // answers recorded, so every finish reaches the ledger before the lock
    // is released and the caller closes the checkpoint. A failure to record
    // one is logged; the error that ended the loop is the one that surfaces.
    if (inFlight.size > 0) log(`run ${runId}: waiting for ${String(inFlight.size)} worker${inFlight.size === 1 ? '' : 's'} in flight`);
    while (inFlight.size > 0) {
      const { settled, startedAt } = await nextSettled(inFlight);
      try {
        record(settled, startedAt);
      } catch (error) {
        log(`worker ${settled.unit.role} ${unitName(settled.unit.phase, settled.unit.key)}: not recorded: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    // A throw in base-checks leaves no locked worktree of the base in the person's repository until a later command; the removal logs each failure and never throws, so the error that ended the loop still surfaces (R11 of the facts before a merge).
    if (onBase !== null) removeBase();
    if (threw) release();
  }
}

/**
 * A failed preflight as the `runtime-unqualified` refusal, with the
 * operator's action; any other error as it is. The action depends on
 * whether the executable was pinned: `pinned` names the configured run, its
 * executable and whether it is resumed or continued, which names another
 * way out (`wayOut`), or is null for a run not yet configured, whose
 * `--executable` still applies. A probe that only ran past its timeout is
 * refused the same way, with the reinstall action, although nothing showed
 * the executable stopped qualifying:
 * https://github.com/josephjang/deep-review/issues/34
 */
function refusalOf(error: unknown, pinned: { readonly runId: string; readonly executable: string; readonly use: PinnedUse } | null): unknown {
  if (!(error instanceof PreflightError)) return error;
  const action = pinned === null ? blockerActions['runtime-unqualified'] : pinnedRuntimeAction(pinned.runId, pinned.executable, pinned.use);
  return new ReviewRefusedError(`${error.message}; ${action}`, 'runtime-unqualified');
}

/** The first worker in flight to settle, taken off the map, with the time it started. */
async function nextSettled(inFlight: Map<string, InFlight>): Promise<{ settled: Settled; startedAt: number }> {
  const settled = await Promise.race([...inFlight.values()].map((entry) => entry.promise));
  const name = unitName(settled.unit.phase, settled.unit.key);
  const entry = inFlight.get(name)!;
  inFlight.delete(name);
  return { settled, startedAt: entry.startedAt };
}

/** A worker in flight that has already settled, taken off the map, with the time it started, or null when none has. */
function settledNow(inFlight: Map<string, InFlight>): { settled: Settled; startedAt: number } | null {
  for (const [name, entry] of inFlight) {
    const settled = entry.settled();
    if (settled === null) continue;
    inFlight.delete(name);
    return { settled, startedAt: entry.startedAt };
  }
  return null;
}

/**
 * Record the first worker in flight to settle, awaited, then every other
 * one already settled, each taken off the map just before it is recorded,
 * so a throw leaves the rest in flight for the final wait. A worker's
 * finish, and with it its cost, reaches the ledger only when it is
 * recorded, and the budget a launch checks reads the ledger alone, so two
 * workers that settled together are both counted before the next launch.
 */
export async function recordSettled(inFlight: Map<string, InFlight>, record: (settled: Settled, startedAt: number) => void): Promise<void> {
  const first = await nextSettled(inFlight);
  record(first.settled, first.startedAt);
  for (let next = settledNow(inFlight); next !== null; next = settledNow(inFlight)) record(next.settled, next.startedAt);
}

/**
 * The warning a fix run whose editors work in Codex's unelevated Windows
 * sandbox prints at the start of every invocation (R5 of the Codex
 * sandbox): what its editors cannot run, and the two settings a run can
 * be started with instead. The run is configured before the warning, on
 * its first invocation as on a resume, and a resume refuses a sandbox
 * other than the pinned one (`resumePinned`), so the warning says the
 * run must be abandoned before another sandbox can apply.
 */
export function unelevatedEditorsWarning(runId: string): string {
  return `run ${runId}: warning: its fixers, documentation worker and repair worker run in Codex's unelevated Windows sandbox, where a Node process cannot start a child whose output it captures, so they cannot run tools that start processes through Node, which includes most build and test commands; the sandbox is pinned on the run, so to run them abandon it with \`deep-review abandon --run ${runId} --reason <text>\` and start a new run with --codex-windows-sandbox elevated, which needs Codex's elevated setup, or none, which runs them in no sandbox`;
}

/**
 * The runtime options a run's configuration pins: the Codex Windows
 * sandbox, or none for a run that pins none (R2 of the Codex sandbox),
 * passed to every launch so a resumed run's workers are confined as its
 * first ones were, whatever runtimes the caller passed.
 */
function pinnedRuntimeOptionsOf(configuration: Pick<ReviewConfiguration, 'codex'>): PinnedRuntimeOptions {
  return configuration.codex === null ? {} : { codex: { windowsSandbox: configuration.codex.windowsSandbox } };
}

/** What opening a run needs beyond the review's options. */
interface OpenContext extends ReviewOptions {
  readonly log: (line: string) => void;
  readonly environment: NodeJS.ProcessEnv;
  readonly platform: NodeJS.Platform;
  readonly adapter: RuntimeAdapter;
  readonly roles: readonly AssembledRole[];
  /** How the run compares a file with what it expects, as git would store each (R22 of the fix pass), which a finished run's files are compared by before it is continued. */
  readonly match: ExpectedMatch;
  /** The invocation's configuration: the caller's, or the one of its flags alone (`unconfiguredSource`). */
  readonly source: ConfigurationSource;
  /** The run a second pass continues, which the opening takes as it is named (`openContinuing`); null for a first pass, which finds its run. */
  readonly continuing: Continuing | null;
}

/** What holding a configured run to its pin reads beside the run (`resumePinned`): the configuration only to compare a resumed run with what it recorded. */
type PinnedContext = Pick<OpenContext, 'roles' | 'rolesRoot' | 'adapter' | 'flags' | 'fix' | 'platform' | 'environment' | 'preflightOptions' | 'log'> & { readonly source?: ConfigurationSource | undefined; readonly executable?: OpenContext['executable']; readonly scope?: ScopeSource | undefined };

/** What `requirePinned` reads beside the run: the review's options a resume holds the run with, and the adapter of the run's runtime. */
export interface PinnedOptions extends Pick<ReviewOptions, 'rolesRoot' | 'platform' | 'environment' | 'preflightOptions'> {
  readonly adapter: RuntimeAdapter;
  readonly flags: PolicyFlags;
  readonly log: (line: string) => void;
}

/**
 * Hold a complete run to what resuming it for an answer pass checks,
 * before the pass reopens it (R6 of answers): its roles must digest as
 * pinned, the flags must agree with its pin and its pinned executable
 * must qualify, each refused as `resumePinned` refuses a resume, naming
 * the answer applied by hand as the way out. The run is still complete
 * then, so a refusal leaves it complete with its report.
 */
export async function requirePinned(run: RunState, options: PinnedOptions): Promise<void> {
  const context: PinnedContext = { ...options, roles: assembleRoles(options.rolesRoot), platform: options.platform ?? process.platform, environment: options.environment ?? process.env };
  await resumePinned(run, run.review!.configuration, context, 'answer', settingOf(run.review!.configuration, 'tools.path').value ?? []);
}

/** An open run: its state, the release of its lock, and what it still needs before its first step. */
interface OpenedRun {
  readonly state: RunState;
  readonly release: ReleaseLock;
  /** The scope to capture, for a run that has none yet, with the patterns `scope.exclude` leaves out, the base its configuration was read at and the pull request whose change it is, if any; null for one that captured it. */
  readonly capture: { readonly request: ScopeRequest; readonly exclude: readonly string[]; readonly base: string; readonly pullRequest: CapturedPullRequest | null } | null;
  /** The configuration to pin, for a run not yet configured, at the version that says what the run plans, with the settings it was resolved from; null for one whose configuration is pinned. */
  readonly configure: ({ readonly version: 25; readonly payload: ReviewConfigurationV25 } | { readonly version: 28; readonly payload: ReviewConfigurationV28 }) & { readonly resolved: ResolvedSettings } | null;
}

/**
 * The finished runs a `review --fix` may continue (R2 of fix pass
 * continuation), newest first: the finished read-only runs of this
 * worktree that `notContinuable` gives no reason against, so never
 * continued and configured with the decision step, whose decisions a fix
 * run routes its findings by.
 */
function continuable(runs: readonly RunState[], worktree: string): RunState[] {
  return finishedReadOnly(runs, worktree).filter((run) => notContinuable(run) === null);
}

/** The complete runs of this worktree configured without the fix pass, continued since or not, newest first: the ones a `review --fix` names when it continues none. */
function finishedReadOnly(runs: readonly RunState[], worktree: string): RunState[] {
  return runs
    .filter((run) => reviewStatus(run) === 'complete' && run.review !== null && (run.review.fix === null || run.review.continuedFrom !== null) && sameDirectory(run.worktree, worktree))
    .reverse();
}

/** Why a finished read-only run is not a candidate for a continuation at all, or null when it is one: it was continued already, or configured before the decision step. */
function notContinuable(run: RunState): string | null {
  if (run.review?.continuedFrom !== null && run.review?.continuedFrom !== undefined) return 'it was continued into the fix pass already';
  if (run.review?.phases.decision.status === 'skipped') return 'it was configured before the decision step, which a fix run routes its findings by';
  return null;
}

/**
 * The counts of a run's decisions that route no finding to a fixer, as a
 * continuation refuses them (R5, PD6 of fix pass continuation), or null
 * when some finding routes to one, by its decision or by a person's answer
 * that owes an edit (R4 of answers). A run that records the responses
 * counts apart the fixes and the questions a setting leaves (Table 2 of
 * what a review asks).
 */
function nothingToFix(run: RunState): string | null {
  const review = run.review;
  const decisions = review?.decisions ?? [];
  if (review !== null && decisions.some((decision) => routeOf(review, decision.id) === 'fixer')) return null;
  if (review === null || decisions.length === 0) return 'its review ranked no finding';
  // Every decision is held here, so its routes are the plan a fix run would make, read by the one rule of the fix plan log and `status`.
  const { bySetting } = heldFindings(review, { routes: decisions.map((decision) => ({ id: decision.id, route: routeOf(review, decision.id) })) });
  const counts = decisionCounts(decisions.filter((decision) => !(bySetting ?? []).includes(decision.id)));
  return `${String(counts.fix)} decided fix, ${String(counts.leave)} left, ${String(counts.ask)} asked with the code kept${bySetting === null ? '' : `, ${String(bySetting.length)} left by a setting`}`;
}

/**
 * Find the active run or create one, and take its run lock, all under the
 * checkpoint's start lock: two engines started together would otherwise
 * both find no run and create one each. A found run is read again once its
 * lock is held, since the engine that held the lock until a moment ago may
 * have appended after the find (a late worker finish, its report); one no
 * longer resumable is let go, and the command goes on as if none had been
 * found, with that run as it is now among the runs a `--fix` may
 * continue. Everything that depends on the run is decided from that one read:
 *
 * - A run with no scope yet, new or left by a capture that failed, gets
 *   the command's scope request, resolved before a new run is created so
 *   a refused request creates nothing; a run that has one ignores the
 *   command's, and says so.
 * - A configured run reads its pinned configuration, not the policy file
 *   or the flags (R3, design: role policy): its roles must still digest
 *   as pinned, and its pinned executable is what is preflighted. Only
 *   `--concurrency` and `--budget-usd` apply per invocation, and the
 *   limits they put in force are recorded when they change; `--check` and
 *   `--no-check` apply until the checks are planned. A run not yet
 *   configured resolves the policy and the command's executable and
 *   preflights it, before a new run is created so a refusal creates
 *   nothing. It assesses the risk of its change (TD2 of the risk of a
 *   change). It is configured at `review.configured@28`, which plans the
 *   explanation and its valuer, when its scope, captured now or before, has
 *   a pull request, read-only whether or not the command gives `--fix`, and
 *   at version 25 otherwise (TD8 of the review on the pull request; TD1, TD2
 *   of the review that reads as a report; TD1 of the core of the change
 *   on the pull request; TD1 of the review in the writer's words; R1 of
 *   the review of a fix run; TD1 of the review that approves; TD2 of the
 *   review value of a finding).
 *
 * The run lock is taken before the preflight for a found run, so an
 * engine running it refuses this one at once, and is released on every
 * way out: the caller's release, the process's exit, and a signal that
 * ends it (design, run lifecycle step 2).
 *
 * With no active run, `--fix` and no `--fresh`, a finished read-only run
 * of this change is continued instead of a run created (R1, R2 of fix
 * pass continuation): the newest that qualifies and whose scope the
 * command names as it is (`chooseContinuation`), taken under its lock
 * and read again, as a found run is, and pinned before the start lock is
 * released (`pinContinuation`). One that another engine continued
 * meanwhile is resumable now and is resumed; one that no longer qualifies
 * for another reason is let go, and a run is created.
 *
 * A command that names a pull request reads GitHub before it takes the
 * start lock, which refuses every other command of the repository while
 * it is held, unless a look without the lock finds a run to resume or a
 * fix run to reopen, neither of which needs GitHub (the capture of a pull
 * request in the design of the review on the pull request). Under the
 * lock the runs are found again as for any command, and a new run is
 * created only while `HEAD` is still the head GitHub gave. An active run
 * that has no scope yet reads GitHub under the lock, the one case that
 * does.
 *
 * A second pass opens the run it names instead (`openContinuing`), with
 * no read of GitHub; it looks for another run only to refuse one that is
 * active.
 */
async function openRun(context: OpenContext): Promise<OpenedRun> {
  if (context.continuing !== null) return openContinuing(context, context.continuing);
  const { checkpoint, log } = context;
  const scopeRequestOf = once(() => context.scope.request());
  if (context.scope.pullRequest && readsGitHubFirst(checkpoint, context)) scopeRequestOf();
  const releaseStart = releaseOnExit(acquireStartLock(checkpoint.root));
  let release: ReleaseLock | null = null;
  try {
    let runs = readableRuns(checkpoint, log);
    let found = activeRunAmong(runs);
    // With --fix and no active run, a finished read-only run may be continued rather than a run created.
    const fixing = (context.fix ?? null) !== null;
    // The checkpoint is shared by every worktree of the repository, while a run's scope, worktree checks and workers belong to the worktree it was created in.
    if (found !== null && !sameDirectory(found.worktree, context.worktree)) {
      throw new ReviewRefusedError(`run ${found.id} is active in worktree ${found.worktree}, not ${context.worktree}; run the command there, or abandon the run with \`deep-review abandon --run ${found.id} --reason <text>\``);
    }
    if (found !== null) {
      release = takeRunLock(context, found.id);
      // Read again under the lock: what the find returned may predate the last appends of the engine that held it, which may be a build that declares events this one does not.
      found = refoldUnderLock(checkpoint, found.id, log);
      if (found !== null && !isResumable(found)) {
        // The run as it is now replaces what the find read, so a run another engine just finished is one a --fix may continue.
        const refolded = found;
        runs = runs.map((run) => (run.id === refolded.id ? refolded : run));
        log(`run ${found.id}: ${reviewStatus(found)} before its lock was taken${fixing ? '' : '; a new run is created'}`);
        found = null;
      }
      if (found === null) {
        release();
        release = null;
      }
    }
    // An active run is resumed first, --fresh or not (R2 of fix pass continuation).
    if (found !== null && context.fresh === true) log(`run ${found.id} is active and resumes; --fresh is ignored`);
    if (found === null && fixing) {
      // A fix run the run budget stopped comes before a read-only run to continue (R11 of resumable runs).
      const reopened = await reopenRun(runs, context);
      if (reopened?.kind === 'reopened') return { state: reopened.state, release: reopened.release, capture: null, configure: null };
      // Another engine reopened it between the find and the lock: it is this worktree's active run now, and is resumed rather than joined by a second.
      if (reopened?.kind === 'active') {
        found = reopened.state;
        release = reopened.release;
      }
    }
    if (found === null && fixing) {
      const chosen = chooseContinuation(runs, context, scopeRequestOf);
      if (chosen !== null) {
        release = takeRunLock(context, chosen.id);
        const refolded = refoldUnderLock(checkpoint, chosen.id, log);
        if (refolded !== null && reviewStatus(refolded) === 'complete' && refolded.review?.fix === null) {
          return { state: await pinContinuation(refolded, context), release, capture: null, configure: null };
        }
        // Another engine continued it between the find and the lock: it is this worktree's active run now, and is resumed rather than joined by a second.
        if (refolded !== null && isResumable(refolded)) found = refolded;
        else {
          // Abandoned, or continued and finished, by another engine; one this engine cannot read was passed over with its line.
          if (refolded !== null) log(`run ${refolded.id}: ${refolded.status === 'abandoned' ? 'abandoned' : 'continued into the fix pass by another engine'} before its lock was taken; a new run is created`);
          release();
          release = null;
        }
      }
    }
    const pinned = found?.review?.configuration ?? null;
    if (found !== null && pinned !== null) refuseOtherRuntime(found.id, pinned, context.runtime, 'abandon it');
    if (found !== null) {
      log(`run ${found.id}: resuming${found.scope === null ? '; it has no scope yet and captures the one this command names' : ''}`);
      if (found.scope !== null && context.scope.named) log(`run ${found.id} is active; its scope flags are ignored and the run continues`);
    }
    const requested = found === null || found.scope === null ? scopeRequestOf() : null;
    const scopeRequest = requested?.request ?? null;
    // GitHub was read before the lock, so a HEAD that moved since, or a tree that changed, is refused before a run is created (R2 of the review on the pull request).
    const pullRequest = requested?.pullRequest ?? null;
    if (pullRequest !== null) {
      const head = gitHead(context.worktree);
      if (head !== pullRequest.facts.head) throw new ReviewRefusedError(`HEAD moved to ${head} since ${pullRequestLabel(pullRequest.facts)} was read at its head ${pullRequest.facts.head}; run the command again`);
      requireCleanTree(context.worktree, pullRequest.facts);
    }
    let configure: OpenedRun['configure'] = null;
    let capture: OpenedRun['capture'] = null;
    if (found !== null && pinned !== null) {
      // Compared only with a configuration the caller gave: one that gives none, as an answer pass, reads no file for it (R6 of the configuration).
      await resumePinned(found, pinned, { ...context, source: context.configuration }, 'resume', settingOf(pinned, 'tools.path').value ?? []);
    } else {
      // A run configured now has its verdicts cite their runs, which the engine looks up in each worker's record of its shell runs (R1, R4 of runs on the record); a runtime whose record holds none is refused before the run exists.
      if (!context.adapter.capabilities.shellRecord) throw new UnsupportedCapabilityError(context.adapter.name, 'shellRecord', 'record the shell runs of a worker, which the verdicts of a run cite');
      const policy = readPolicy(context.rolesRoot);
      // Pass 2, at the base of the change: the one a run that captured its scope recorded, else the one the request names now (R4 of the configuration).
      const base = found?.scope?.base ?? scopeBase(context.worktree, scopeRequest!);
      let resolved = context.source.resolve({ base, policy, runtime: context.adapter.name, costInUsd: context.adapter.capabilities.costInUsd });
      if (scopeRequest !== null) {
        const exclude = resolvedValue(resolved, 'scope.exclude') ?? [];
        // The change is listed with its exclusions before the run exists, so one with no path left to review creates nothing (R10 of the configuration).
        const listed = refusingEmptyChange(() => resolveScopeRequest(context.worktree, scopeRequest, exclude));
        resolved = withChangedPaths(resolved, [...listed.changes.map((change) => change.path), ...listed.excluded]);
        capture = { request: scopeRequest, exclude, base, pullRequest };
      } else if (found?.scope !== null && found?.scope !== undefined) {
        // A run stopped between its capture and its configuration records the patterns its scope was cut with, whose layer the capture did not record, so other patterns are refused rather than recorded beside it.
        const captured = found.scope.request.exclude;
        const exclude = resolvedValue(resolved, 'scope.exclude') ?? [];
        if (exclude.length !== captured.length || exclude.some((pattern, index) => pattern !== captured[index])) {
          throw new ReviewRefusedError(`run ${found.id} captured its scope with scope.exclude ${JSON.stringify(captured)}, but this command's settings give ${JSON.stringify(exclude)}; run it with settings that give the captured patterns, as --set 'scope.exclude=${JSON.stringify(captured)}', or ${wayOut(found.id, 'resume')}`);
        }
        resolved = withChangedPaths(resolved, [...found.scope.files.map((file) => file.path), ...found.scope.excluded.paths]);
      }
      const policyResolved = resolvePolicy(policy, context.roles, context.adapter, context.flags, context.platform, policyOverridesOf(resolved));
      if (context.flags.codexWindowsSandbox !== undefined && policyResolved.codex === null) log(`--codex-windows-sandbox applies on Windows only; it is ignored on ${context.platform}, where every Codex worker runs as without it`);
      // A run whose scope has a pull request, the one this command captures or the one a run stopped before its configuration captured, explains its review. The fold holds a configuration to a scope captured before it, so the pull request is known here. It is configured read-only whether or not the command gives --fix, which continues it into the fix pass once its report is written (R1 of the review of a fix run).
      const explains = pullRequest !== null || (found?.scope?.pullRequest ?? null) !== null;
      const fix = explains ? null : (context.fix ?? null);
      // A fix run's fixers run the engine's own commands with the first node on PATH, which tools.path comes first on; the files are on this machine, whatever platform the run is configured for. A command with --fix is refused an old Node before the run exists, so a run of a pull request spends nothing on a review that could not be continued; continuationOf checks it again.
      const toolsPath = resolvedValue(resolved, 'tools.path') ?? [];
      if ((context.fix ?? null) !== null) refuseOldNode(toolsPath, process.platform);
      const configured = executableOf(resolved);
      const executable = typeof context.executable === 'function' ? context.executable(configured.executable) : context.executable;
      const executableArgs = [...configured.args];
      const version = await qualify(context.adapter, executable, executableArgs, toolsPath, context, null);
      const { checks, fixes, survey, ...rest } = policyResolved;
      const payload = { ...rest, roles: [...policyResolved.roles], executable, executableArgs, version, fix: fix !== null, checks: fix === null ? null : checks, fixes: fix === null ? null : fixes, survey };
      // The operator's context list is pinned independently of the permitted targets in both configurations, and each records the owner list, which permits targets too (R1, TD9 of the related repositories of a listed owner).
      // A run of a pull request records its policy from the 4 values, and it records the settings of the minor findings and the form of its review, so it prepares its publications at version 6 (TD4 of a policy that approves with any worst case; TD5 of the minor findings in the posted review; TD2 of the review that gives requests).
      // It also records that the run has the valuer, whose version has the fields of the one before (TD2 of the review value of a finding).
      configure = explains ? { version: 28, payload: { ...payload, settings: settingsRecordV14Of(resolved, payload) }, resolved } : { version: 25, payload: { ...payload, settings: settingsRecordV12Of(resolved, payload) }, resolved };
      // Checked before the run exists: a configuration the ledger would refuse must not leave a run with its scope and no configuration behind.
      const recordable = eventRegistry['review.configured'][configure.version].schema.safeParse(configure.payload);
      if (!recordable.success) throw new Error(`The engine built a configuration its ledger refuses, so no run is created: ${recordable.error.message}`);
    }
    const state = found ?? checkpoint.createRun({ worktree: context.worktree });
    if (found === null) {
      release = takeRunLock(context, state.id);
      log(`run ${state.id}: created`);
    }
    return { state, release: release!, capture, configure };
  } catch (error) {
    release?.();
    throw error;
  } finally {
    releaseStart();
  }
}

/**
 * Take the run's lock for this engine until it ends (`releaseOnExit`). With
 * `endsOnRequest`, an `abandon` of the run ends the engine as a SIGTERM
 * would (R2 of an abandon that ends the engine): its workers end first, then
 * the exit releases the lock, so the next engine meets neither.
 */
function takeRunLock(context: Pick<OpenContext, 'checkpoint' | 'endsOnRequest' | 'log'>, runId: string): ReleaseLock {
  const { root } = context.checkpoint;
  const release = acquireRunLock(root, runId);
  if (context.endsOnRequest !== true) return releaseOnExit(release);
  return releaseOnExit(onEndRequest(root, runId, release, () => {
    context.log(`run ${runId}: deep-review abandon asked this engine to end; it ends its workers and exits`);
    endSupervised();
    exitBySignal('SIGTERM');
  }));
}

/** How long a second pass waits for the start lock, of the order of the wait of an `abandon` that holds it. */
const continuingStartWaitMs = 30_000;

/**
 * Open the run that the first pass of this command brought to its
 * read-only report, for its fix pass (R1, R4, PD4, TD4 of the review of a
 * fix run), under the run's lock, which the first pass still holds, so no
 * other command took the run in between, and under the checkpoint's start
 * lock, which creating or resuming a run takes, as `openRun` continues a
 * run. Once its report is written the run is no longer active, so another
 * command may have created or resumed a run since: any other active run
 * refuses the continuation, naming it, so the pin never leaves two active
 * runs. The run is folded again and refused when it is no longer a
 * complete read-only run, when `notContinuable` names a reason, or when
 * its files no longer hold what it froze or `HEAD` is not its head
 * (`treeMismatch`), then held to every check of a continuation
 * and pinned (`pinContinuation`), and the start lock is released. It never
 * creates a run and reads nothing from GitHub; a refusal appends nothing,
 * so the run stays complete and continuable.
 */
async function openContinuing(context: OpenContext, continuing: Continuing): Promise<OpenedRun> {
  const { checkpoint, log } = context;
  // Waits rather than refuse: an `abandon` of this run holds the start lock while it waits for the run's lock, which this engine holds, and meanwhile the watch on that lock ends this engine as the abandon asks (R2 of an abandon that ends the engine).
  const releaseStart = releaseOnExit(await waitForLock(() => acquireStartLock(checkpoint.root), continuingStartWaitMs));
  try {
    const other = activeRunAmong(readableRuns(checkpoint, log).filter((run) => run.id !== continuing.runId));
    if (other !== null) throw new ReviewRefusedError(`run ${other.id} is active in worktree ${other.worktree}, so run ${continuing.runId} is not continued into the fix pass beside it; let run ${other.id} finish, or abandon it with \`deep-review abandon --run ${other.id} --reason <text>\``);
    const run = checkpoint.fold(continuing.runId);
    const changed = reviewStatus(run) === 'complete' && run.review?.fix === null ? notContinuable(run) : `it is ${reviewStatus(run)}, no longer a finished read-only run`;
    if (changed !== null) throw new ReviewRefusedError(`run ${run.id} is not continued into the fix pass: ${changed}; \`deep-review status --run ${run.id}\` shows it`);
    const scope = run.scope!;
    const moved = treeMismatch(scope, findDrift(run, context.worktree, context.match).files.map((file) => file.path), gitHead(context.worktree));
    if (moved !== null) throw new ReviewRefusedError(`run ${run.id} is not continued into the fix pass: ${moved}; restore the files it reviewed and check out its head ${scope.head}`);
    return { state: await pinContinuation(run, context), release: continuing.release, capture: null, configure: null };
  } finally {
    releaseStart();
  }
}

/**
 * The finished read-only run a `review --fix` continues (R2, TD8 of fix
 * pass continuation): the newest that qualifies (`continuable`) whose
 * scope the command names, its pull request the one the command names or
 * neither naming one (`pullRequestMismatch`), its files as git would store
 * them what the run froze and `HEAD` at its head (`scopeMismatch`), the
 * change as the run's own `scope.exclude` leaves it. The request is resolved once per set of
 * patterns, from the first candidate on, and none is resolved when no run
 * qualifies. A candidate whose patterns refuse the change, leaving it
 * empty or a `--path` with only what they leave out, is passed over with
 * that refusal as its reason; a request the tree refutes with no pattern
 * throws there. None with `--fresh`,
 * which says so. When none matches, the log says a new run is created,
 * and names the newest finished read-only run of this worktree with the
 * first reason it was not continued. Either way, it names each run passed
 * over whose answers do not carry to the new run.
 */
function chooseContinuation(runs: readonly RunState[], context: OpenContext, request: () => RequestedScope): RunState | null {
  if (context.fresh === true) {
    context.log('--fresh: no finished run is considered; a new run is created');
    logAnswersNotCarried(runs, context);
    return null;
  }
  // Each candidate is compared with the change as its own patterns leave it, so a run that left dist/ out is the same change today; the request is resolved once per set of patterns.
  const resolutions = new Map<string, ResolvedScope | { readonly refused: string }>();
  const resolved = (exclude: readonly string[]): ResolvedScope | { readonly refused: string } => {
    const key = JSON.stringify(exclude);
    const known = resolutions.get(key);
    if (known !== undefined) return known;
    const scopeRequest = request().request;
    let made: ResolvedScope | { readonly refused: string };
    if (exclude.length === 0) made = refusingEmptyChange(() => resolveScopeRequest(context.worktree, scopeRequest, exclude));
    else {
      try {
        made = resolveScopeRequest(context.worktree, scopeRequest, exclude);
      } catch (error) {
        if (!(error instanceof EmptyChangeError || error instanceof InvalidScopeRequestError)) throw error;
        // A refusal the request meets with no pattern ends the command there; one only this run's patterns cause passes the run over.
        resolved([]);
        made = { refused: `its scope.exclude refuses the change named: ${error.message}` };
      }
    }
    resolutions.set(key, made);
    return made;
  };
  const reasons = new Map<string, string>();
  for (const run of continuable(runs, context.worktree)) {
    const otherPullRequest = pullRequestMismatch(request().pullRequest, run.scope!.pullRequest);
    const listed = otherPullRequest === null ? resolved(run.scope!.request.exclude) : { refused: otherPullRequest };
    const reason = 'refused' in listed ? listed.refused : scopeMismatch(listed, run.scope!, () => findDrift(run, context.worktree, context.match).files.map((file) => file.path));
    if (reason === null) return run;
    reasons.set(run.id, reason);
  }
  context.log('--fix: no finished read-only run of this worktree reviewed this change as it is; a new run is created');
  const newest = finishedReadOnly(runs, context.worktree)[0];
  if (newest !== undefined) {
    const reason = notContinuable(newest) ?? reasons.get(newest.id);
    if (reason === undefined) throw new Error(`Run ${newest.id} was neither tried nor ruled out as a continuation`);
    context.log(`run ${newest.id}: not continued: ${reason}`);
  }
  logAnswersNotCarried(runs, context);
  return null;
}

/**
 * Why a finished run is not of the pull request the command names, or
 * null when it is, or when neither names one (R4 of the review on the
 * pull request): a run of a pull request is continued only by a command
 * that names it, its number, host, owner and repository as GitHub gave
 * them, compared without regard to case as `namesScope` compares them,
 * and a command that names one continues only a run of it.
 */
function pullRequestMismatch(named: CapturedPullRequest | null, recorded: PullRequestFacts | null): string | null {
  if (recorded === null) return named === null ? null : `it reviewed no pull request, and this command names ${pullRequestLabel(named.facts)}`;
  if (named === null) return `it reviewed ${pullRequestLabel(recorded)}, which only a command that names it with --pr continues`;
  const where = (facts: PullRequestTarget): string => `${facts.host}/${facts.owner}/${facts.repository}`.toLowerCase();
  return named.facts.number === recorded.number && where(named.facts) === where(recorded) ? null : `it reviewed ${pullRequestLabel(recorded)}, not ${pullRequestLabel(named.facts)}`;
}

/** Whether a run is a fix pass the run budget stopped, in this worktree (R11 of resumable runs). */
const budgetStopped = (run: RunState, worktree: string): boolean => budgetStoppedRun(run) && sameDirectory(run.worktree, worktree);

/**
 * Reopen the fix pass of a fix run the run budget stopped (R11, R12, TD8,
 * TD9, TD10 of resumable runs), under the start lock the caller holds,
 * or give null for the command to go on as it would without one. With
 * `--fresh`, or a runtime that reports no cost and so has no run budget,
 * none is considered. The newest such run of this worktree whose scope
 * the command names, compared before any look at the tree
 * (`namesScope`), is taken under its lock and read again; one that no
 * longer qualifies is let go. A series of commits a stop left open is
 * settled in memory (`seriesSettleOf`), and the tree is compared with the
 * head that gives: a tree away from where the run left it is no
 * continuation, and the log names the run and what moved, as a new run
 * is created. The run is then held as a continuation is held: its
 * runtime, a budget in force above its spend, else a refusal that names
 * `--budget-usd` and `--fresh`, its roles digest and its executable. Only
 * then is anything written: the settle, `fix.reopened` and the limits in
 * force, in one append, so a refusal appends nothing. The reopened pass
 * keeps the checks and settings the run pinned, so the log names the
 * check flags and settings it ignores as a resume names them. A run another
 * engine reopened between the find and the lock is given as `active`,
 * for the command to resume as it resumes any active run.
 */
async function reopenRun(runs: readonly RunState[], context: OpenContext): Promise<{ readonly kind: 'reopened' | 'active'; readonly state: RunState; readonly release: ReleaseLock } | null> {
  const { checkpoint, log } = context;
  const chosen = reopenCandidate(runs, context);
  if (chosen === null) return null;
  const release = takeRunLock(context, chosen.id);
  try {
    const run = refoldUnderLock(checkpoint, chosen.id, log);
    if (run !== null && isResumable(run)) return { kind: 'active', state: run, release };
    if (run === null || !budgetStopped(run, context.worktree)) {
      // Abandoned, or reopened and finished, by another engine between the find and the lock; one this engine cannot read was passed over with its line.
      if (run !== null) log(`run ${run.id}: no longer a fix pass the run budget stopped once its lock was taken; it is not reopened`);
      release();
      return null;
    }
    const settle = seriesSettleOf(run, headOf(context.worktree));
    const settling = settle === null || settle.kind === 'elsewhere' ? [] : [settle.event];
    const drift = findDrift(foldedWith(run, settling), context.worktree, context.match);
    if (drifted(drift)) {
      log(`run ${run.id}: its fix pass, which the run budget stopped, is not reopened: the tree is not where the run left it: ${driftList(drift)}; restore them to reopen it`);
      release();
      return null;
    }
    const configuration = run.review!.configuration;
    refuseOtherRuntime(run.id, configuration, context.runtime, wayOut(run.id, 'continue'));
    const reached = budgetReached(run, context.flags, context.adapter);
    if (reached !== null) {
      throw new ReviewRefusedError(`run ${run.id} stopped its fix pass at the run budget: ${budgetBlocker(reached.spend, reached.runBudgetUsd).detail}; run the command again with --budget-usd above ${spendBound(reached.spend.usd)} to continue it, or with --fresh to review the change again in a new run`);
    }
    await resumePinned(run, configuration, context, 'continue', settingOf(configuration, 'tools.path').value ?? []);
    const units = budgetStoppedUnits(run.review!.fix!);
    const limits = limitsInForce(configuration, context.flags, context.adapter);
    const current = run.review!.limits;
    const changed = current.concurrency !== limits.concurrency || current.runBudgetUsd !== limits.runBudgetUsd;
    const unstaged = settle !== null && settle.kind === 'complete' ? resetSettledIndex(run, settle.series, context.worktree) : [];
    const state = append(checkpoint, run, [...settling, { kind: 'fix.reopened', version: writtenVersion('fix.reopened', units.map((unit) => unit.phase)), payload: { units } satisfies FixReopened }, ...(changed ? [{ kind: 'limits.changed', version: 1, payload: limits }] : [])]);
    if (settle !== null && settle.kind !== 'elsewhere') log(settle.line);
    if (unstaged.length > 0) log(unstagedLine(run.id, unstaged));
    log(`run ${run.id}: reopened its fix pass, which the run budget stopped, for ${units.map((unit) => attemptOwner(unit.phase, unit.key)).join(', ')}; ${spendWords(budgetSpendOf(run, context.adapter).usd, limits.runBudgetUsd)}`);
    // The reopened pass keeps the checks and settings the run pinned, as a resume does, so it names the flags and settings it does not apply as a resume names them.
    resumedFixFlags(run, configuration, context);
    unappliedSettings(run, configuration, { ...context, source: context.configuration });
    return { kind: 'reopened', state, release };
  } catch (error) {
    release();
    throw error;
  }
}

/**
 * The fix run `reopenRun` takes, before its lock: with neither `--fresh`
 * nor a runtime that reports no cost, the newest fix run of this worktree
 * that the run budget stopped whose scope the command names (`namesScope`),
 * or null.
 */
function reopenCandidate(runs: readonly RunState[], context: OpenContext): RunState | null {
  if (context.fresh === true || !context.adapter.capabilities.costInUsd) return null;
  const candidates = runs.filter((run) => budgetStopped(run, context.worktree)).reverse();
  if (candidates.length === 0) return null;
  const named = context.scope.choice();
  return candidates.find((run) => namesScope(named, run.scope!)) ?? null;
}

/**
 * Whether a command that names a pull request reads GitHub before the
 * start lock: when a look at the runs without the lock finds none active,
 * and, with `--fix`, no fix run to reopen. The look logs nothing, since
 * the command finds the runs again under the lock and says there what it
 * passed over; a run another engine leaves meanwhile is still found there,
 * and resumes or reopens with GitHub read for nothing.
 */
function readsGitHubFirst(checkpoint: Checkpoint, context: OpenContext): boolean {
  const runs = readableRuns(checkpoint, () => {});
  if (runs.some(isResumable)) return false;
  return (context.fix ?? null) === null || reopenCandidate(runs, context) === null;
}

/** Name each continuable run of this worktree a new run passes over whose person's answers stay with it, since the new run does not carry them (R4 of answers). */
function logAnswersNotCarried(runs: readonly RunState[], context: OpenContext): void {
  for (const run of continuable(runs, context.worktree)) {
    const answered = new Set(run.review?.answers.map((answer) => answer.id) ?? []).size;
    if (answered > 0) context.log(`run ${run.id}: its answers to ${String(answered)} finding${answered === 1 ? '' : 's'} stay recorded on it and do not carry to the new run`);
  }
}

/**
 * What continuing a finished read-only run pins (R3 to R6 of fix pass
 * continuation), or a refusal that leaves it complete, in this order: a
 * run whose decisions route no finding to a fixer is refused; the
 * settings are resolved at the run's base (R6 of the configuration), and
 * a run that went on without its survey is refused unless they settle
 * every check; the run is held to its runtime; one whose spend already
 * reaches the run budget in force is refused, naming `--budget-usd`; and
 * the run is held to its roles digest, Codex Windows sandbox and
 * executable as a resume holds a run, with `--fresh` as the way out. The
 * executable's preflight comes last, so a run refused anyway does not
 * spawn it. The pin carries the settings' per-check timeout, the
 * policy's batch size, the settings' plan of the checks when they settle
 * every kind, and the fix side of the settings with their layers.
 */
async function continuationOf(run: RunState, context: OpenContext): Promise<FixPinnedV2> {
  const review = run.review!;
  // The refusals that read only the ledger come first, so a run refused anyway is not first refused for a configuration file, its executable, nor its preflight spawned.
  const nothing = nothingToFix(run);
  if (nothing !== null) throw new ReviewRefusedError(`run ${run.id} has no finding to fix: ${nothing}; nothing to continue; ${wayOut(run.id, 'continue')} to review it again`);
  // Pass 2 again, at the run's recorded base, so the repository's values are the ones its review had; the operator's files and the flags are this invocation's (R6 of the configuration).
  const policy = readPolicy(context.rolesRoot);
  const scope = run.scope!;
  // The change is the run's, so its paths, the ones left out among them, say whether it edits the repository's file (R4).
  const resolved = withChangedPaths(context.source.resolve({ base: scope.base, policy, runtime: context.adapter.name, costInUsd: context.adapter.capabilities.costInUsd }), [...scope.files.map((file) => file.path), ...scope.excluded.paths]);
  // The fix pass's workers run with the tools.path the pin records, this invocation's.
  const toolsPath = resolvedValue(resolved, 'tools.path') ?? [];
  refuseOldNode(toolsPath, process.platform);
  const settled = checkSettingsOfResolved(resolved);
  const unsettled = unsettledKinds(settled);
  if ((review.survey?.failure ?? null) !== null && unsettled.length > 0) {
    throw new ReviewRefusedError(`run ${run.id} went on without its survey, so a continuation needs every check settled: give --check <kind>=<command> or --no-check <kind>, or set checks.<kind>, for ${unsettled.join(', ')}, or ${wayOut(run.id, 'continue')}`);
  }
  refuseOtherRuntime(run.id, review.configuration, context.runtime, wayOut(run.id, 'continue'));
  // The run budget counts both passes (PD7), and a fixes phase that meets it marks every fixer unattempted rather than blocking, so a run already at its budget is refused while it can still be continued. Its spend is read with the adapter of the run's runtime, so after the runtime is held, and before the preflight.
  const reached = budgetReached(run, context.flags, context.adapter);
  if (reached !== null) {
    throw new ReviewRefusedError(`run ${run.id} ${budgetBlocker(reached.spend, reached.runBudgetUsd).detail}, so no fixer could launch; nothing to continue; run it again with --budget-usd above ${reached.spend.usd.toFixed(2)}, or ${wayOut(run.id, 'continue')}`);
  }
  await resumePinned(run, review.configuration, context, 'continue', toolsPath);
  const plannedChecks = unsettled.length === 0 ? [...resolveChecks(null, settled).checks] : null;
  // The settings' check timeout as a new run's policy takes it, so both passes pin it the same way.
  return { checks: { timeoutMs: policyOverridesOf(resolved).checksTimeoutMs ?? policy.checks.timeoutMs }, fixes: { batchSize: policy.fixes.batchSize }, plannedChecks, settings: fixSettingsRecordOf(resolved) };
}

/**
 * Continue a finished read-only run into the fix pass, and log it. The run
 * is first held to every check of a continuation (`continuationOf`), so a
 * refusal appends nothing. The pin then makes the run active again. The
 * limits in force are in the same append when they differ from the
 * recorded ones, so a stop cannot leave the run active at the old budget.
 * The caller holds the start lock and the run's lock. Thus the run is
 * active before another engine can look for one, and no second run is
 * created beside it.
 */
async function pinContinuation(run: RunState, context: OpenContext): Promise<RunState> {
  const { checkpoint, flags, adapter, log } = context;
  const pin = await continuationOf(run, context);
  const limits = limitsInForce(run.review!.configuration, flags, adapter);
  const change = limitsChangeOf(run, limits);
  const state = append(checkpoint, run, [{ kind: 'fix.pinned', version: 2, payload: pin }, ...(change === null ? [] : [change.event])]);
  const report = checkpoint.evidence.pathOf(state.review!.continuedFrom!.report.report);
  log(`run ${run.id}: continued into the fix pass; its read-only report is ${report}; ${spendWords(budgetSpendOf(state, adapter).usd, limits.runBudgetUsd)}`);
  for (const check of pin.plannedChecks ?? []) log(`run ${run.id}: check ${check.kind}: ${checkLine(check)}`);
  if (change !== null) log(change.line);
  return state;
}

/** Refuse a run pinned to another runtime than the command's, naming the flag and `way` out. */
function refuseOtherRuntime(runId: string, pinned: Pick<ReviewConfiguration, 'runtime'>, runtime: string, way: string): void {
  if (pinned.runtime !== runtime) throw new ReviewRefusedError(`run ${runId} is pinned to runtime ${pinned.runtime}, not ${runtime}; run it with --runtime ${pinned.runtime}, or ${way}`);
}

/**
 * Hold a configured run to what it pinned before it resumes: a fix run
 * configured before the decision step that has not planned its fixes is
 * refused first, since it has no decision to route them by and no roles
 * make it one (R6 of the decision step); the role
 * prompts it ran must still digest as pinned, so the report's digest says
 * which prompts every worker got; the flags that apply per invocation are
 * checked as a new run's are, and the model flags, which do not apply,
 * are named as ignored as the invocation spelled them, as are the check flags once the checks are
 * planned; before then, a fix run is told the check flags must be given
 * again, and the kinds it can tell an earlier invocation's flags settled
 * and this one's do not are named; a `--codex-windows-sandbox` is named
 * as ignored when the run resumes off Windows, whatever it pinned, or
 * pinned none because it was configured off Windows, and is refused when
 * it names another value than the pinned one; the pinned executable, not
 * the command's, must still qualify, with `toolsPath`, the directories
 * the run's workers will find first on PATH, first on it.
 *
 * A finished read-only run continued into the fix pass is held the same
 * way (R3, TD6 of fix pass continuation), its refusals naming a new run
 * with `--fresh` where a resume's name abandoning it; whether it fixes and
 * its check flags are the continuation's to say, not a resume's. A complete
 * run an answer pass would reopen is held the same way before the pass
 * opens (`requirePinned`), its refusals naming the answer applied by hand.
 */
async function resumePinned(run: RunState, pinned: ReviewConfiguration, context: PinnedContext, use: PinnedUse, toolsPath: readonly string[]): Promise<void> {
  const runId = run.id;
  // A fix run routes its findings by their decisions (R6 of the decision step); one configured before the decision step has none to route by, so it cannot go on to plan its fixes, whatever roles it is given.
  if (pinned.fix && run.review?.phases.decision.status === 'skipped' && (run.review.fix?.plan ?? null) === null) {
    throw new ReviewRefusedError(`run ${runId} was configured before the decision step, which a fix run now routes its findings by, and has not planned its fixes; abandon it with \`deep-review abandon --run ${runId} --reason <text>\` and start a new run`);
  }
  const digest = rolesDigest(context.roles);
  if (digest !== pinned.rolesDigest) {
    throw new ReviewRefusedError(`run ${runId} was configured with roles digest ${pinned.rolesDigest}, and the roles at ${context.rolesRoot} now digest ${digest}; run it with the roles it started with (--roles <dir>), or ${wayOut(runId, use)}`);
  }
  refuseInvocationFlags(context.adapter, context.flags);
  // How the run's workers are confined is pinned at configuration (R3 of the Codex sandbox): a resume asking for another confinement is refused, not silently given the pinned one.
  // Off Windows no sandbox applies whatever the run pinned, so the flag is ignored there as a new run's is (R1); that includes a Codex run configured at version 3 or earlier from a Windows worktree, which folds to unelevated.
  const sandbox = context.flags.codexWindowsSandbox;
  if (sandbox !== undefined) {
    const applied = pinnedWindowsSandbox(pinned, context.platform);
    if (context.platform !== 'win32') {
      context.log(`--codex-windows-sandbox applies on Windows only; it is ignored on ${context.platform}, where every Codex worker of run ${runId} runs as without it`);
    } else if (applied === null) {
      context.log(`run ${runId} pins no Codex Windows sandbox, since it was not configured on Windows; --codex-windows-sandbox is ignored`);
    } else if (sandbox !== applied) {
      throw new ReviewRefusedError(`run ${runId} is pinned to the Codex Windows sandbox ${applied}, not ${sandbox}; run it with --codex-windows-sandbox ${applied} or without the flag, or ${wayOut(runId, use)}`);
    }
  }
  if (context.flags.strongModel !== undefined || context.flags.fastModel !== undefined) {
    context.log(`run ${runId} is pinned to models ${pinned.models.strong} and ${pinned.models.fast}; ${modelFlagsWords(pinned.runtime, context.source)} ignored`);
  }
  if (use === 'resume') resumedFixFlags(run, pinned, context);
  if (use === 'resume') unappliedSettings(run, pinned, context);
  await qualify(context.adapter, pinned.executable, pinned.executableArgs, toolsPath, context, { runId, use });
}

/** The model flags an invocation gave, as it spelled them, `--set` or the dedicated flag, with their verb; `--strong-model and --fast-model` when it gives no source to tell. */
function modelFlagsWords(runtime: string, source: ConfigurationSource | undefined): string {
  const names = isConfiguredRuntime(runtime) ? runtimeSettingNames(runtime) : null;
  const given = source === undefined || names === null ? [] : [names.strong, names.fast].flatMap((name) => source.flags.get(name)?.flag ?? []);
  if (given.length === 0) return '--strong-model and --fast-model are';
  return `${given.join(' and ')} ${given.length === 1 ? 'is' : 'are'}`;
}

/**
 * What a resumed or reopened run says of `--fix`, `--check` and `--no-check`: whether
 * the run fixes is pinned at configuration (R1 of the fix pass), so a
 * read-only run names `--fix` ignored and, when it was configured with the
 * decision step and so can be continued (`continuable`), how it is
 * continued once its report is written (R10 of fix pass continuation);
 * a read-only run of a pull request that can be continued, resumed by a
 * command whose `--pr` names that pull request, is continued by this
 * command once its report is written, which it says instead (R3 of the
 * review of a fix run, `continuesAfterReport`), with the check flags to
 * give again, since its configuration recorded none (R1 of that change);
 * the check flags settle their kinds until the checks are planned (TD6 of
 * the repository survey), and are named and ignored after.
 */
function resumedFixFlags(run: RunState, pinned: ReviewConfiguration, context: PinnedContext): void {
  const runId = run.id;
  const fix = context.fix ?? null;
  const checkFlags = fix !== null && checkKinds.some((kind) => isSettled(fix, kind));
  const howContinued = run.review?.phases.decision.status === 'skipped' ? '' : '; once its report is written, run again with --fix to continue it into the fix pass';
  if (!pinned.fix && fix !== null) {
    context.log(continuesAfterReport(run, context.scope)
      ? `run ${runId} is a read-only run of a pull request; ${continuedAfterReportWords}; its --check and --no-check settle the checks of that pass, since a read-only run records none at configuration, so give again every one the command that started the run gave`
      : `run ${runId} is pinned without the fix pass; --fix${checkFlags ? ', --check and --no-check are' : ' is'} ignored${howContinued}`);
  }
  if (pinned.fix && fix === null) context.log(`run ${runId} is pinned to the fix pass and continues it; the absence of --fix is ignored`);
  const planned = (run.review?.fix?.checks.planned ?? null) !== null;
  // A run that recorded its check settings keeps them, so only the flags of a later invocation need giving again (R11 of the configuration).
  const recorded = recordedCheckSettings(pinned) !== null;
  if (pinned.fix && checkFlags && planned) context.log(`run ${runId} keeps the checks it pinned; --check and --no-check are ignored`);
  if (pinned.fix && !planned) {
    // The flags are not on the ledger until the plan records them, so an invocation that omits one an earlier invocation gave drops it.
    context.log(recorded
      ? `run ${runId} has not planned its checks yet; it keeps the check settings it recorded, and --check and --no-check apply over them to each invocation until it plans them, so give again every one an earlier resume gave`
      : `run ${runId} has not planned its checks yet; --check and --no-check apply to each invocation until it does, so give again every one an earlier invocation gave`);
    const unsettled = droppedSinceSurvey(run.review?.survey ?? null, checkSettingsInForce(recordedCheckSettings(pinned), fix));
    if (unsettled.length > 0) {
      context.log(`run ${runId}: its survey was asked with --check or --no-check settling ${unsettled.join(', ')}, which this invocation leaves unsettled, so the survey is asked again for ${unsettled.length === 1 ? 'it' : 'them'}; give those flags again to keep them`);
    }
  }
}

/**
 * What a resumed or reopened run says of the settings as they are now
 * (R6 of the configuration): it keeps the ones it recorded, so the files are read
 * again only to name what changed and is not applied. A file the engine
 * cannot read now is named the same way and does not stop the resume.
 * The executable setting is resolved as a new run's would be, to compare
 * the path with the pinned one. A run recorded before the settings has
 * nothing to compare, unless a continuation recorded its fix side since.
 */
function unappliedSettings(run: RunState, pinned: ReviewConfiguration, context: PinnedContext): void {
  if ((pinned.settings === null && pinned.fixSettings === null) || run.scope === null || context.source === undefined || context.executable === undefined) return;
  let now: ResolvedSettings;
  try {
    now = context.source.resolve({ base: run.scope.base, policy: readPolicy(context.rolesRoot), runtime: context.adapter.name, costInUsd: context.adapter.capabilities.costInUsd });
  } catch (error) {
    context.log(`run ${run.id}: the configuration cannot be read now, so the run keeps the settings it recorded: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  for (const line of unappliedLines(run.id, pinned, now, context.source.flags, context.executable)) context.log(line);
}

/**
 * The kinds a flag settled when the survey's last answer was asked for,
 * and which this invocation's flags leave unsettled. The flags of an
 * invocation are recorded only with the plan, but a fix run's answer
 * chooses a check for exactly the kinds no flag settled (R8 of the
 * repository survey), so a kind it has no check for was settled by a flag
 * then. None while the survey has not answered, or for a run that does
 * not fix.
 */
function droppedSinceSurvey(survey: SurveyState | null, flags: CheckSettings | null): CheckKind[] {
  const checks = survey === null ? null : (lastSurvey(survey)?.checks ?? null);
  if (checks === null) return [];
  return checkKinds.filter((kind) => !checks.some((check) => check.kind === kind) && (flags === null || !isSettled(flags, kind)));
}

/**
 * Preflight the executable with `toolsPath` first on PATH, as every worker
 * runs it, and return its version, or refuse with `runtime-unqualified`;
 * `pinnedBy` names the configured run that pinned it and how it is held to
 * it, or is null for a new run.
 */
async function qualify(adapter: RuntimeAdapter, executable: string, executableArgs: readonly string[], toolsPath: readonly string[], context: Pick<OpenContext, 'environment' | 'platform' | 'preflightOptions'>, pinnedBy: { readonly runId: string; readonly use: PinnedUse } | null): Promise<string> {
  try {
    return await preflight(adapter, executable, [...executableArgs], withPathFirst(context.environment, toolsPath, context.platform), context.preflightOptions ?? {});
  } catch (error) {
    throw refusalOf(error, pinnedBy === null ? null : { ...pinnedBy, executable });
  }
}

/**
 * Append with the state's sequence, once. While it holds the run lock the
 * controller is the run's one writer: another engine and `abandon` take
 * that lock first; a found run is read again once its lock is held; and
 * the launchers of the workers in flight append only while the controller
 * awaits them, after which `record` folds afresh. So the events were
 * planned from the ledger as it is, and a `StaleRevisionError` means
 * another writer broke in: it is thrown, never retried, since a retry would
 * re-send events planned without what that writer appended.
 */
function append(checkpoint: Checkpoint, state: RunState, events: readonly NewEvent[]): RunState {
  return checkpoint.append(state.id, state.lastSequence, events);
}

/**
 * The concurrency and the run budget this invocation puts in force: each
 * flag when given, else the pinned value. Both are per invocation, since a
 * higher budget is how a budget blocker is cleared and a smaller
 * concurrency is how a machine is spared. A runtime that reports no cost
 * has no budget to check.
 */
function limitsInForce(configuration: ReviewConfiguration, flags: Pick<PolicyFlags, 'concurrency' | 'budgetUsd'>, adapter: Pick<RuntimeAdapter, 'capabilities'>): ReviewLimits {
  return {
    concurrency: flags.concurrency ?? configuration.concurrency,
    runBudgetUsd: adapter.capabilities.costInUsd ? (flags.budgetUsd ?? configuration.runBudgetUsd) : null,
  };
}

/**
 * The spend of a reviewed run and the run budget this invocation puts in
 * force (`limitsInForce`) when the spend has reached it, else null: the
 * check that refuses reopening a finished run for more fixer work, by a
 * continuation or an answer pass, since the fixes phase would launch no
 * fixer. `adapter` is the one of the run's runtime, which prices its spend.
 */
export function budgetReached(run: RunState, flags: Pick<PolicyFlags, 'budgetUsd'>, adapter: Pick<RuntimeAdapter, 'summarizeUsage' | 'capabilities'>): { spend: BudgetSpend & { readonly usd: number }; runBudgetUsd: number } | null {
  const spend = budgetSpendOf(run, adapter);
  const { runBudgetUsd } = limitsInForce(run.review!.configuration, flags, adapter);
  return spend.usd !== null && runBudgetUsd !== null && spend.usd >= runBudgetUsd ? { spend: { ...spend, usd: spend.usd }, runBudgetUsd } : null;
}

/**
 * A spend in USD rounded up to the cent, the bound a refusal names for
 * `--budget-usd above`: every value above it is above the spend, which
 * `budgetReached` would refuse again at or below. A float's error past the
 * cent, such as 1.1 * 100, does not round a whole cent up.
 */
export const spendBound = (spendUsd: number): string => (Math.ceil(spendUsd * 100 - 1e-9) / 100).toFixed(2);

/** The event that records `limits` on the run and the log line that names them, or null when the run has these limits already. */
function limitsChangeOf(state: RunState, limits: ReviewLimits): { readonly event: NewEvent; readonly line: string } | null {
  const current = state.review!.limits;
  if (current.concurrency === limits.concurrency && current.runBudgetUsd === limits.runBudgetUsd) return null;
  return {
    event: { kind: 'limits.changed', version: 1, payload: limits },
    line: `run ${state.id}: limits in force: concurrency ${String(limits.concurrency)}, ${limits.runBudgetUsd === null ? 'no run budget' : `run budget ${limits.runBudgetUsd.toFixed(2)} USD`}`,
  };
}

/** Record the limits this invocation puts in force when they differ from the ones the run has, so the planner, `status` and the report read the ones in force. */
function recordLimits(checkpoint: Checkpoint, state: RunState, limits: ReviewLimits, log: (line: string) => void): RunState {
  const change = limitsChangeOf(state, limits);
  if (change === null) return state;
  log(change.line);
  return append(checkpoint, state, [change.event]);
}

/**
 * Every worker still running on the ledger died with the engine that
 * launched it, or was orphaned by a hard kill: record each lost (TD5).
 * A lost fixer's work is recorded with its loss, from its snapshots, its
 * owned files and the files its cluster claimed, and no other file git
 * reports changed, since a person may have edited the tree while no
 * engine ran (R20 of the fix pass, R10 of resumable runs), after the claims its round's
 * directory holds that the ledger does not, when the directory is still
 * there (R3 of commit series integrity); one worker per append so each is
 * read against the tree the one before it left.
 */
function recordLostWorkers(checkpoint: Checkpoint, state: RunState, context: Pick<RevisionContext, 'worktree' | 'match' | 'claims'>, log: (line: string) => void): RunState {
  const reason = 'the engine exited while the worker ran';
  for (const worker of Object.values(state.workers).filter((candidate) => candidate.status === 'running')) {
    const unit = parseUnitLabel(worker.launch.label);
    log(`worker ${worker.launch.label ?? worker.launch.workerId}: lost with the previous engine`);
    const lost: NewEvent = { kind: 'worker.lost', version: writtenVersion('worker.lost', unit === null ? [] : [unit.phase]), payload: { workerId: worker.launch.workerId, phase: unit?.phase ?? null, key: unit?.key ?? null, reason } };
    const edits = unit !== null && isEditingPhase(unit.phase) ? attemptRevisionEvents({ ...context, state, evidence: checkpoint.evidence }, unit.phase, unit.key, worker.launch.workerId, 'lost') : { claims: [], revisions: [] };
    for (const line of edits.claims.flatMap(claimLines)) log(line);
    if (edits.revisions.length > 0) log(`worker ${worker.launch.label ?? worker.launch.workerId}: its edits recorded in ${String(edits.revisions.length)} revision${edits.revisions.length === 1 ? '' : 's'}`);
    state = append(checkpoint, state, [...edits.claims, lost, ...edits.revisions]);
  }
  return state;
}

/** A phase left running or blocked by a previous engine is re-entered at the next attempt, which checks the worktree again and clears a blocker; its line says how far the run has come, as a started phase's does. */
function reenterPhase(checkpoint: Checkpoint, state: RunState, adapter: Pick<RuntimeAdapter, 'summarizeUsage' | 'capabilities'>, log: (line: string) => void): RunState {
  const review = state.review!;
  const phase = currentPhase(review);
  if (phase === null) return state;
  const attempt = review.phases[phase].attempt + 1;
  log(`phase ${phase}: re-entered (attempt ${String(attempt)})${review.blocker === null ? '' : `, clearing the ${review.blocker.code} blocker`}; ${progressWords(state, adapter, Date.now())}`);
  return append(checkpoint, state, [{ kind: 'phase.started', version: writtenVersion('phase.started', [phase]), payload: { phase, attempt } }]);
}
