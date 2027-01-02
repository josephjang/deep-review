/**
 * The words a review is described in, read-only and fix pass alike,
 * declared once so the ledger's event schemas, the planner, the prompts and
 * the report all spell them the same way. Nothing here reads a file or a
 * state.
 */
import { z } from 'zod';

/** The nine angles a finder worker runs, in the order they launch; `SCAN` is run by the triage worker. */
export const finderAngles = ['REMOVALS', 'RIPPLE', 'FOOTGUNS', 'WRAPPERS', 'EFFICIENCY', 'DESIGN', 'DUPLICATION', 'ALTITUDE', 'CONVENTIONS'] as const;
export const finderAngleSchema = z.enum(finderAngles);
export type FinderAngle = z.infer<typeof finderAngleSchema>;

/** The ten angles of a review, in the order the report lists them: `SCAN`, then the finder angles. */
export const angles = ['SCAN', ...finderAngles] as const;
export const angleSchema = z.enum(angles);
export type Angle = z.infer<typeof angleSchema>;

/**
 * The two classes of angle. A `correctness` angle's findings name a
 * failure: the rubric's "correctness & cost" angles and `CONVENTIONS`. A
 * `design` angle's findings name an improvement, with a `value_statement`
 * for their fourth field. Correctness outranks design at equal severity and
 * verdict (the rubric's cross-class tiebreak, TD9).
 */
export type AngleClass = 'correctness' | 'design';

/** The class of every angle, declared once; an angle added without a class does not compile. */
export const angleClasses: Readonly<Record<Angle, AngleClass>> = {
  SCAN: 'correctness',
  REMOVALS: 'correctness',
  RIPPLE: 'correctness',
  FOOTGUNS: 'correctness',
  WRAPPERS: 'correctness',
  EFFICIENCY: 'correctness',
  DESIGN: 'design',
  DUPLICATION: 'design',
  ALTITUDE: 'design',
  CONVENTIONS: 'correctness',
};

/** The role of the finder worker that runs a finder angle. */
export type FinderRole = `finder-${FinderAngle}`;

/** The role that runs each angle: the triage worker runs `SCAN`, a finder every other. */
export function roleOfAngle(angle: Angle): 'triage' | FinderRole {
  return angle === 'SCAN' ? 'triage' : `finder-${angle}`;
}

/**
 * The roles a review runs, in phase order: the survey's `surveyor`, the
 * `namer` of the related repositories (R4 of a review that reads related
 * repositories), every angle's role, the `assessor`, which runs beside the finders (R1 of the
 * risk of a change), the later read-only phases', the decision step's
 * `decider`, the explanation's `writer` (TD8 of the review on the pull
 * request), the `valuer`, which runs beside the writer (R1 of the review
 * value of a finding), the fix pass's `fixer`, which runs the fixes, the
 * repair and an answer pass, and the documentation step's `documentation`
 * (PD8 of the documentation step). The role policy must name exactly
 * these.
 */
export const reviewRoles = ['surveyor', 'namer', ...angles.map(roleOfAngle), 'assessor', 'deduplication', 'verifier', 'sweep', 'merge-rank', 'decider', 'writer', 'valuer', 'fixer', 'documentation'] as const;
export type ReviewRole = (typeof reviewRoles)[number];

/** Whether a review role is one of the nine finders'. */
export const isFinderRole = (role: ReviewRole): role is FinderRole => role.startsWith('finder-');

/**
 * The phases of a review, in the order they run (R2 of the read-only
 * review, R1 of the fix pass, R1 of the repository survey, R1 of the
 * decision step, R9 of answers, R1 of the documentation step, R1 of the
 * facts before a merge, R18 of the review on the pull request): the
 * survey, which a run configured before it existed records as skipped,
 * the related repositories, which a run with no permitted list and no
 * owner list records as skipped (R3, R4 of a review that reads related
 * repositories; R2 of the related repositories of a listed owner), the
 * read-only phases, the decision, which a run configured before it
 * existed records as skipped and every later run runs, `--fix` or not,
 * then the explanation, which only a read-only run of a pull request runs
 * and every other run records as skipped (TD8 of the review on the pull
 * request), then the seven of the fix pass, which a run without `--fix`
 * records as skipped, with the documentation step after the fixes and the
 * checks on the base after their checks, which a run configured before
 * each existed records as skipped too, then the two of the answer pass,
 * which every run records as skipped and only an `answer.pass` opens,
 * then `report`, a phase with no worker that is started so the worktree
 * check before the report has a phase to block, and finished when the
 * report is written.
 */
export const phases = [
  'survey',
  'related',
  'triage', 'finders', 'deduplication', 'verification', 'sweep', 'sweep-deduplication', 'sweep-verification', 'merge-rank',
  'decision',
  'explanation',
  'baseline-checks', 'fixes', 'documentation', 'checks', 'base-checks', 'repair', 'repair-checks',
  'answer', 'answer-checks',
  'report',
] as const;
export const phaseSchema = z.enum(phases);
export type Phase = z.infer<typeof phaseSchema>;

/** The seven phases of the fix pass, in the order they run; a run without `--fix` skips them, a run configured before the documentation step its `documentation`, and one configured before the checks on the base its `base-checks`. */
export const fixPhases = ['baseline-checks', 'fixes', 'documentation', 'checks', 'base-checks', 'repair', 'repair-checks'] as const;
export type FixPhase = (typeof fixPhases)[number];

/**
 * The two phases of the answer pass, in the order they run (R5 of
 * answers): one fixer applies the answers that owe an edit, then the
 * checks run again. Every configuration skips them; an `answer.pass` on a
 * complete fix run opens them, so `configure` skips them and `fixPhases`
 * does not hold them.
 */
export const answerPhases = ['answer', 'answer-checks'] as const;
export type AnswerPhase = (typeof answerPhases)[number];

/** The phases that run the repository's checks and no worker: before any edit, after the fixes, on the base of the change (R1 of the facts before a merge), after the repair, after an answer pass. */
export const checkPhases = ['baseline-checks', 'checks', 'base-checks', 'repair-checks', 'answer-checks'] as const;
export const checkPhaseSchema = z.enum(checkPhases);
export type CheckPhase = z.infer<typeof checkPhaseSchema>;

/** The phases whose workers edit the tree: one fixer per batch of a cluster's findings, then the one documentation worker, then the one repair worker, then an answer pass's one fixer. */
export const editingPhases = ['fixes', 'documentation', 'repair', 'answer'] as const;
export const editingPhaseSchema = z.enum(editingPhases);
export type EditingPhase = z.infer<typeof editingPhaseSchema>;

/**
 * The check phases whose checks run in the reviewed worktree: every one
 * but the checks on the base, which run in a worktree of the base (R1 of
 * the facts before a merge). Only a check of these can write the tree the
 * run expects, so only its writes are recorded as a revision or written
 * back after a stop (TD14).
 */
export const treeCheckPhases = ['baseline-checks', 'checks', 'repair-checks', 'answer-checks'] as const satisfies readonly CheckPhase[];
export type TreeCheckPhase = (typeof treeCheckPhases)[number];

export const isCheckPhase = (phase: Phase): phase is CheckPhase => (checkPhases as readonly string[]).includes(phase);
export const isTreeCheckPhase = (phase: Phase): phase is TreeCheckPhase => (treeCheckPhases as readonly string[]).includes(phase);
export const isEditingPhase = (phase: Phase): phase is EditingPhase => (editingPhases as readonly string[]).includes(phase);

/** The editing phases of the fix pass before its `checks`: the fixes and the documentation step, whose edits `checks` runs on and the repair owns (TD8 of the fix pass, R9 of the documentation step). */
export const fixPassEditingPhases = ['fixes', 'documentation'] as const satisfies readonly EditingPhase[];

/** What an editing worker's answer is for: a finding, a check or an item of the documentation step. */
export type AnsweredUnit = 'finding' | 'check' | 'item';

/** What each editing phase's workers answer for: the fixes and an answer pass findings, the repair the checks, the documentation step its items. Only a phase that answers findings applies a person's answer (TD4 of answers). */
export const answeredUnits = { fixes: 'finding', documentation: 'item', repair: 'check', answer: 'finding' } as const satisfies Readonly<Record<EditingPhase, AnsweredUnit>>;

/** The editing phases whose workers answer findings, as `answeredUnits` records them. */
export type FindingPhase = { [P in EditingPhase]: (typeof answeredUnits)[P] extends 'finding' ? P : never }[EditingPhase];
export const answersFindings = (phase: EditingPhase): phase is FindingPhase => answeredUnits[phase] === 'finding';

/** The unit key of the one repair worker. */
export const repairUnitKey = 'repair';

/** The unit key of the one documentation worker (R1 of the documentation step), its phase's name as `singleUnitKey` gives it. */
export const documentationUnitKey = 'documentation';

/**
 * The editing phases whose units the run budget settles as not attempted
 * instead of blocking (R19 of the fix pass, R8 of the documentation
 * step): the fixes, the documentation step and the repair, so their edits
 * reach a report. The answer pass's one fixer blocks at the
 * budget instead, as a reading phase's worker does (TD8 of answers): on
 * its retry, the edits its failed attempt recorded stay unreported until
 * the run is resumed with `--budget-usd`, or abandoned.
 */
export const budgetDegradingPhases = ['fixes', 'documentation', 'repair'] as const satisfies readonly EditingPhase[];

/**
 * Whether a phase degrades at the run budget instead of blocking: an
 * editing phase of `budgetDegradingPhases`, whose units are left not
 * attempted, or the explanation, which records each part that no answer
 * of its writer passed as dropped, and that no worker judged the review
 * value when its valuer did not answer, so a step that decides nothing
 * never holds the report back (R18 of the review on the pull request; R9
 * of the review value of a finding). Every other phase blocks at the
 * budget.
 */
export const isBudgetDegradingPhase = (phase: Phase): boolean => phase === 'explanation' || (budgetDegradingPhases as readonly string[]).includes(phase);

/**
 * The editing phases whose units share the tree through claims and rounds
 * (PD3, R5 of the fix pass): the fixes, whose clusters' fixers each hold
 * their own files and claim others. The repair and an answer pass's one
 * fixer are alone in the tree and claim nothing, and so is the
 * documentation step, which runs after every fixer of the fixes.
 */
export const claimingPhases = ['fixes'] as const satisfies readonly EditingPhase[];
export const isClaimingPhase = (phase: Phase): phase is (typeof claimingPhases)[number] => (claimingPhases as readonly string[]).includes(phase);

/** A fix cluster id as the plan assigns it: `c` and a number from 1, in the order of each cluster's best-ranked finding. */
export const clusterIdSchema = z.string().regex(/^c[1-9][0-9]*$/, 'a cluster id is c and a number from 1');

/** A fixer batch's key, the unit key of a fixes-phase worker (R18 of the fix pass): its cluster's id, a dash, and its number in the cluster from 1. */
export const batchKeySchema = z.string().regex(/^c[1-9][0-9]*-[1-9][0-9]*$/, 'a batch key is a cluster id, a dash and a number from 1');

/**
 * How one run of a check ended (R9 of the fix pass): its exit code, its
 * timeout, a spawn that failed, or not run because `build` did not pass;
 * or cut, ended by a kill from outside the engine with no result of its
 * own (R4 of resumable runs), which only `check.ran@3` records.
 */
export const checkOutcomes = ['passed', 'failed', 'timeout', 'not-started', 'skipped', 'cut'] as const;
export const checkOutcomeSchema = z.enum(checkOutcomes);
export type CheckOutcome = z.infer<typeof checkOutcomeSchema>;

/** Whether a run of a check failed or timed out, the outcomes that count as failing, as the repair and the base count them; false for no run. */
export const failedOrTimedOut = (outcome: CheckOutcome | null | undefined): outcome is 'failed' | 'timeout' => outcome === 'failed' || outcome === 'timeout';

/** The phases whose workers return candidates. */
export const candidatePhases = ['triage', 'finders', 'sweep'] as const;
export const candidatePhaseSchema = z.enum(candidatePhases);
export type CandidatePhase = z.infer<typeof candidatePhaseSchema>;

/** The two deduplication phases: over the triage and finder candidates, then over the sweep's. */
export const deduplicationPhases = ['deduplication', 'sweep-deduplication'] as const;
export const deduplicationPhaseSchema = z.enum(deduplicationPhases);
export type DeduplicationPhase = z.infer<typeof deduplicationPhaseSchema>;

/** The two verification phases, each one verifier per group. */
export const verificationPhases = ['verification', 'sweep-verification'] as const;
export const verificationPhaseSchema = z.enum(verificationPhases);
export type VerificationPhase = z.infer<typeof verificationPhaseSchema>;

/** How a phase ended: every unit answered, some unit degraded by its role's rule, or the run blocked. */
export const phaseOutcomes = ['completed', 'degraded', 'blocked'] as const;
export const phaseOutcomeSchema = z.enum(phaseOutcomes);
export type PhaseOutcome = z.infer<typeof phaseOutcomeSchema>;

/**
 * Why a run stopped short of a report, with the operator's action for
 * each (R5, R6, R7; R15 of the repository survey; R12 of commit series
 * integrity). The first five are recorded on `phase.finished`;
 * `lock-held` and `runtime-unqualified` are refused before any event
 * exists and are printed, never recorded.
 */
export const blockerCodes = ['worker-failed', 'budget', 'drift', 'check-unavailable', 'claims-lost', 'lock-held', 'runtime-unqualified'] as const;
export type BlockerCode = (typeof blockerCodes)[number];
export const recordedBlockerCodes = ['worker-failed', 'budget', 'drift', 'check-unavailable', 'claims-lost'] as const;
export const recordedBlockerCodeSchema = z.enum(recordedBlockerCodes);
export type RecordedBlockerCode = z.infer<typeof recordedBlockerCodeSchema>;

/**
 * Whose fault a failed attempt was (R12 of commit series integrity): the
 * unit's, or its environment's, a claims directory removed while it ran;
 * or, from `attempt.failed@7` on, a kill from outside the engine that left
 * a kill mark (`cut`, R4 of resumable runs) or a limit of the provider
 * (`limit`, R14). Each uses an attempt, but only the unit's can degrade
 * the unit: one out of attempts with another among its failures blocks
 * its phase instead (`interrupted` in steps.ts).
 */
export const attemptFaults = ['unit', 'environment', 'cut', 'limit'] as const;
export type AttemptFault = (typeof attemptFaults)[number];

/** When a worktree check is made: at an attempt's start, before an answer is recorded, once an editing phase's last unit settled, or after a write back (R7 of resumable runs). */
export const worktreeMoments = ['start', 'answer', 'end', 'restored'] as const;

/**
 * Why the engine left a claim marker out of the ledger (R3 of commit
 * series integrity, review F9): a cluster of the round owns the path, an
 * unsettled other cluster holds it on the ledger, or the marker names a
 * unit the plan lacks.
 */
export const lostClaimReasons = ['owned', 'held', 'unplanned'] as const;
export type LostClaimReason = (typeof lostClaimReasons)[number];

/** Whom a lost claim's path went to, as the log and the report name it: its holder's cluster, or none for a unit the plan lacks. */
export const lostClaimWords = (holder: string | null): string => (holder === null ? 'which no batch of the round has' : `to ${holder}`);

/** The operator's action for each blocker code; a test holds every code to having one. */
export const blockerActions: Readonly<Record<BlockerCode, string>> = {
  'worker-failed': 'run the command again, which gives the failed worker two fresh attempts, or abandon the run',
  budget: 'run the command again with --budget-usd above the spend, or abandon the run',
  drift: 'restore the named files to the bytes the run expected, which the detail gives as evidence paths (a file expected absent is removed), reset a moved HEAD to the recorded head, and run the command again, or abandon the run and start a new one',
  // A run not continued from a read-only review blocks in its survey before any other worker, so a new run costs one survey; a resume would not read the clone's file (R8, PD7 of the skill surface corrections). A continued run records continuedCheckUnavailableAction.
  'check-unavailable': 'install the missing tool and run the command again, or run it again with --no-check <kind> to go without that check, or with --check <kind>=<command> to name one that runs, or set checks.<kind> in the clone\'s file, which deep-review config init --clone writes, then abandon this run and start a new one, which needs the flag on no resume; this run keeps the settings it recorded',
  'claims-lost': 'run the command again, which seeds the claims directory from the ledger and gives the units that ran without it fresh attempts, or abandon the run',
  'lock-held': 'wait for that engine to finish; the lock clears itself when its process ends',
  'runtime-unqualified': 'fix the runtime installation or pass --executable with a qualifying binary, then run the command again',
};

/**
 * The `check-unavailable` action of a run continued from a read-only
 * review into the fix pass (R8, PD7 of the skill surface corrections):
 * its survey blocks after the whole review, and an abandoned run cannot
 * be continued, so the clone's file, which only a new run reads, would
 * throw that review away; the action names the three ways a resume takes.
 */
export const continuedCheckUnavailableAction = 'install the missing tool and run the command again, or run it again with --no-check <kind> to go without that check, or with --check <kind>=<command> to name one that runs';

/**
 * The `worker-failed` action when the survey of a fix run blocks (R9 of
 * the repository survey): going on with no survey would run no check the
 * flags did not name, so the operator may name all four instead. The run
 * then surveys no more; an answer an earlier attempt recorded, before a
 * `check-unavailable` block, stays the run's survey and its convention
 * sources govern the review, and with none the run records the survey as
 * failed and goes on with no convention source.
 */
export const surveyWorkerFailedAction = 'run the command again, which surveys the repository afresh, or run it again with --check <kind>=<command> or --no-check <kind> for each of build, typecheck, lint and test, which goes on without surveying again, with the convention sources of an earlier survey of this run if one answered, and with none otherwise, or abandon the run';

/**
 * Every wording `surveyWorkerFailedAction` has had, the current one first:
 * a ledger keeps the action its block recorded, and a block under an
 * earlier wording made the same promise, so the survey reads each of them
 * as a survey that failed (R9 of the repository survey). A rewording adds the
 * old text here.
 */
export const surveyWorkerFailedActions: readonly string[] = [
  surveyWorkerFailedAction,
  'run the command again, which surveys the repository afresh, or run it again with --check <kind>=<command> or --no-check <kind> for each of build, typecheck, lint and test, which goes on without the survey and its convention sources, or abandon the run',
];

/** How a configured run is held to what it pinned: resumed, continued into the fix pass, or reopened by an answer pass, the last two of whose refusals name another way out (TD6 of fix pass continuation, R6 of answers). */
export type PinnedUse = 'resume' | 'continue' | 'answer';

/**
 * The way out a refusal of a pinned run names besides the flag that
 * matches: abandoning an active run; a new run for a finished one, which
 * is not abandoned; or applying the answer by hand for a complete run an
 * answer pass would reopen, which the refusal leaves complete.
 */
export function wayOut(runId: string, use: PinnedUse): string {
  switch (use) {
    case 'resume':
      return `abandon it with \`deep-review abandon --run ${runId} --reason <text>\``;
    case 'continue':
      return 'start a new run with --fresh';
    case 'answer':
      return `apply the answer by hand; the answer is recorded, and run ${runId} stays complete with its report`;
  }
}

/**
 * The `runtime-unqualified` action for a configured run, which keeps the
 * executable it pinned and ignores `--executable`, so the action for a new
 * run would name a flag that changes nothing: the way out is the pinned
 * path qualifying again, or a new run, after abandoning an active one; a
 * finished run continued into the fix pass, or reopened by an answer
 * pass, is not abandoned (`wayOut`).
 */
export function pinnedRuntimeAction(runId: string, executable: string, use: PinnedUse): string {
  const newRun = use === 'resume' ? `abandon the run with \`deep-review abandon --run ${runId} --reason <text>\` and start a new one` : wayOut(runId, use);
  return `make ${executable}, the executable run ${runId} is pinned to, qualify again (reinstall the runtime version the run started with) and run the command again, or ${newRun}; a configured run ignores --executable`;
}

/**
 * The kinds of check the fix pass runs, in the order they run (R8, R9 of
 * the fix pass): `build` first, since the other three read what it
 * produces, then `typecheck`, `lint` and `test`.
 */
export const checkKinds = ['build', 'typecheck', 'lint', 'test'] as const;
export const checkKindSchema = z.enum(checkKinds);
export type CheckKind = z.infer<typeof checkKindSchema>;

/**
 * Who decided a check's command (R6 of the repository survey): a
 * `--check` or `--no-check` flag, the survey, or nobody, when the survey
 * found the repository has none for the kind. The manifest rules that
 * once decided are the rules a hint names (`checks/discover.ts`).
 */
export const checkOrigins = ['flag', 'survey', 'none'] as const;
export const checkOriginSchema = z.enum(checkOrigins);
export type CheckOrigin = z.infer<typeof checkOriginSchema>;

/** What a surveyed command stood on (R11 of the repository survey): what the repository states, or the engine's mechanical hint. */
export const checkBases = ['stated', 'hint'] as const;
export const checkBaseSchema = z.enum(checkBases);
export type CheckBasis = z.infer<typeof checkBaseSchema>;

/** Where a convention source lives: in the repository, or among the reviewer's own user-level rules files. */
export const conventionLevels = ['repository', 'user'] as const;
export const conventionLevelSchema = z.enum(conventionLevels);
export type ConventionLevel = z.infer<typeof conventionLevelSchema>;

/**
 * Whether the reviewer's own rules files are convention sources (R3 of
 * the repository survey): never, always, or when the surveyor has
 * grounds that the repository is the reviewer's own or adopts them.
 */
export const userRulesSettings = ['ignore', 'apply', 'judge'] as const;
export const userRulesSettingSchema = z.enum(userRulesSettings);
export type UserRulesSetting = z.infer<typeof userRulesSettingSchema>;

/**
 * What a fixer did with one finding (R5 of the fix pass): applied it,
 * found it already applied, deferred it with a reason, or was blocked.
 */
export const fixStatuses = ['applied', 'already-applied', 'deferred', 'blocked'] as const;
export const fixStatusSchema = z.enum(fixStatuses);
export type FixStatus = z.infer<typeof fixStatusSchema>;

/**
 * How the repair reads a check's failures before the fixes, on the change
 * as submitted, against its failures on the base (R2, PD3 of the facts
 * before a merge): the change has no failure the base does not have, it
 * has one, or the outputs cannot be compared.
 */
export const baseReadings = ['same', 'adds', 'unknown'] as const;
export const baseReadingSchema = z.enum(baseReadings);
export type BaseReading = z.infer<typeof baseReadingSchema>;

/**
 * Why a kind got a `skipped` run on the base, in the fixed words the
 * brief gives, keyed by the reason it is not compared for (R5 of the facts
 * before a merge). A run on the base records the key as its `skipReason`,
 * which every reader branches on, and the words as its error; a worktree
 * that could not be made adds the error after a colon, of git or of the
 * engine's refusal, which names local paths and so stays out of the brief.
 */
export const baseSkipReasons = {
  'empty-tree': 'the base of the change is the empty tree',
  'no-worktree': 'no worktree of the base could be made',
  'build-failed': 'the build did not pass on the base',
} as const;
export type BaseSkipReason = keyof typeof baseSkipReasons;
export const baseSkipReasonKeys = Object.keys(baseSkipReasons) as [BaseSkipReason, ...BaseSkipReason[]];

/** A skipped run on the base: its reason, and the error it records, the reason's words and for a worktree that could not be made the error after them. */
export interface BaseSkip {
  readonly reason: BaseSkipReason;
  readonly error: string;
}

/** How a fixer validated a fix (fixer-validation.md): a red run on the old code, a mutation, a static check, existing tests, or a stated limit. */
export const validationMethods = ['old-code', 'mutation', 'static', 'existing', 'limited'] as const;
export const validationMethodSchema = z.enum(validationMethods);
export type ValidationMethod = z.infer<typeof validationMethodSchema>;

/** The result of the suite a fixer ran itself. */
export const suiteResults = ['pass', 'fail', 'not-run'] as const;
export const suiteResultSchema = z.enum(suiteResults);

/** The verifier's three routing labels (rubrics.md). */
export const verdicts = ['CONFIRMED', 'PLAUSIBLE', 'REFUTED'] as const;
export const verdictSchema = z.enum(verdicts);
export type Verdict = z.infer<typeof verdictSchema>;

/**
 * How a verifier established a verdict (R2 of runs on the record): a run
 * of code showed the result, the verifier followed the code line by line,
 * or the lines alone settle the claim. A verdict that rests on a run
 * cites it, and one with another basis cites none.
 */
export const verdictBases = ['ran', 'traced', 'read'] as const;
export const verdictBasisSchema = z.enum(verdictBases);
export type VerdictBasis = z.infer<typeof verdictBasisSchema>;

/** A basis in the fixed words the report and a fixer's task say it in, after "How the verifier established it:" (R6, R8 of runs on the record). */
export const verdictBasisWords: Readonly<Record<VerdictBasis, string>> = {
  ran: 'it ran code',
  traced: 'it traced the lines',
  read: 'the lines alone settle it',
};

/**
 * The parts of the writer's answer that the engine can drop when no
 * answer passes its checks (R18, R19 of the review on the pull request;
 * R4, R11 of the review that reads as a report; TD2 of the core of the
 * change on the pull request; TD2 of the review in the writer's words):
 * the conclusion, which an answer of version 4 calls its summary, the
 * areas of the major findings, the lines of the refuted candidates, the
 * explanation of one finding, the core of the change, the sentences of
 * the conditions, the findings left as is, or what the review did not
 * examine. A dropped part takes the ledger's own words, and a dropped
 * core the triage's account. A run configured before the review read as a
 * report could drop the account of the pull request instead of the areas
 * and the refuted lines, which `reviewVocabularyV11` keeps; one
 * configured before the core of the change could drop neither the core
 * nor the conditions, which `reviewVocabularyV12` keeps; and one
 * configured before the review in the writer's words could drop neither
 * the findings left as is nor what the review did not examine, which
 * `reviewVocabularyV14` keeps; and one configured before the risk of a
 * change could not drop what is at stake in the change, `risk`, which
 * `reviewVocabularyV15` keeps.
 */
export const explanationParts = ['conclusion', 'areas', 'refuted', 'finding', 'core', 'conditions', 'left', 'not-examined', 'risk', 'short-change', 'short-look', 'short-risk', 'short-finding', 'short-accepted'] as const;
export type ExplanationPart = (typeof explanationParts)[number];

/**
 * The rules of the language that code counts in a text of the form
 * `requests` (R14, TD7 of the review that gives requests): the length of
 * the text, the count of its sentences, the length of a sentence, the 6
 * words such as "may", the semicolon, the contraction, and the names of
 * the parts of deep-review. `language-rules.ts` finds them.
 */
export const languageRules = ['length', 'sentences', 'sentence-length', 'word', 'semicolon', 'contraction', 'name'] as const;
export type LanguageRule = (typeof languageRules)[number];

/**
 * The fields of the short texts of the writer (R13 of the review that
 * gives requests; Table 1 of its design), each named as the part `short`
 * of the answer names it: `text` is the text of a place to look and of
 * what the change accepts. The record names a failure of the language by
 * its field.
 */
export const shortFields = ['change', 'text', 'risk', 'title', 'problem', 'unconfirmed', 'request', 'done', 'departure', 'choice', 'question', 'means', 'cost', 'rule', 'recommendation'] as const;
export type ShortField = (typeof shortFields)[number];

/**
 * The conditions of principle 8 that a worker judges from the code and
 * the writer explains for a reader (R6, R8 of the core of the change on
 * the pull request): a change to a public interface, and a change that
 * affects many files beyond the ones it changes. The assessor judges them
 * in a run that assesses the risk of its change (R7 of the risk of a
 * change), and the triage in a run configured before it.
 */
export const changeConditions = ['public-interface', 'wide-effect'] as const;
export type ChangeConditionName = (typeof changeConditions)[number];

/**
 * The grades of the risk of a change, from the lowest (R2 of the risk of
 * a change): the assessor chooses one whole for the change, and a second
 * one for its worst case, and a person gives one of their own.
 */
export const riskGrades = ['low', 'medium', 'high'] as const;
export const riskGradeSchema = z.enum(riskGrades);
export type RiskGrade = z.infer<typeof riskGradeSchema>;

/**
 * What keeps a PLAUSIBLE verdict from CONFIRMED, as its verifier names it
 * (R7 of the review that reads as a report): a fact it could not settle
 * here, or a choice that remains once the defect is there.
 */
export const unconfirmedKinds = ['fact', 'choice'] as const;
export type UnconfirmedKind = (typeof unconfirmedKinds)[number];

/**
 * What a minor finding that asks a person to act is about, as the writer
 * gives it (R13 of the review that reads as a report): what a user sees,
 * or the code alone.
 */
export const findingKinds = ['user', 'code'] as const;
export type FindingKind = (typeof findingKinds)[number];

/**
 * Where a posted review puts a finding (R10, TD4 of the review on the
 * pull request): in a comment on its line, or in the body of the review;
 * and, for a minor finding that a setting of the minor findings moves
 * (R2, R10, TD2 of the minor findings in the posted review), in the list
 * of the minor findings, in full, or not in the review, with a count. In
 * the form `requests`, a finding of any severity that the review asks
 * nothing about is not in the review either, and the count lines count it
 * (R9, R17 of the review that gives requests); the exception of R9, a
 * finding whose result the change accepts, is in the body.
 */
export const findingPlaces = ['line', 'body', 'minor-list', 'not-in-the-review'] as const;
export type FindingPlace = (typeof findingPlaces)[number];

/**
 * Why a finding has its place: its line is on the new side of a hunk of
 * GitHub's patch, which alone puts it on its line; it is left as is; its
 * line is outside the diff, or its file is not among the files of the
 * pull request; its file has no patch; or it has no place in the
 * repository.
 */
export const placeReasons = ['on-the-diff', 'left', 'outside-the-diff', 'no-patch', 'no-place'] as const;
export type PlaceReason = (typeof placeReasons)[number];

/**
 * What the posted review gives for a minor finding, the value of
 * `publish.minor.fix`, `publish.minor.ask` and `publish.minor.all` (R1,
 * PD3, TD9 of the minor findings in the posted review): `individual`, a
 * place of its own; `listed`, no place of its own and its text in the
 * list of the minor findings; `counted`, no text and a count. A value
 * names what the review gives, not a form, so a later surface gives the
 * same values a form of its own.
 */
export const minorValues = ['individual', 'listed', 'counted'] as const;
export const minorValueSchema = z.enum(minorValues);
export type MinorValue = z.infer<typeof minorValueSchema>;

/** The value of `publish.minor.fix` and of `publish.minor.ask` that no layer sets (R1, PD15 of the minor findings in the posted review): each review is as before the settings. */
export const defaultMinorValue: MinorValue = 'individual';

/**
 * The form of the review that `deep-review publish` posts, the value of
 * `publish.form` (R1 of the review that gives requests): `report`, the
 * report of the run as before the setting; `requests`, only what a reader
 * of the pull request must do or decide, in short texts, and the count of
 * each other finding. The setting is an experiment, which a later version
 * ends with one of the 2 forms (R22 of it).
 */
export const publishForms = ['report', 'requests'] as const;
export const publishFormSchema = z.enum(publishForms);
export type PublishForm = z.infer<typeof publishFormSchema>;

/** The value of `publish.form` that no layer sets (R1, R2 of the review that gives requests): each review is as before the setting. */
export const defaultPublishForm = 'report' as const satisfies PublishForm;

/**
 * Why a publication was not posted (R13 of the review on the pull
 * request): GitHub refused the post, or the settle of a publication that
 * a stop left open found no review that carries its marker.
 */
export const publicationDropReasons = ['refused', 'not-found'] as const;
export type PublicationDropReason = (typeof publicationDropReasons)[number];

/**
 * When the review that `publish` posts is an approval (R1 of the review
 * that approves): never, the default; `clean`, when no finding is to fix
 * or to ask and the risk is `low`; `minor-ok`, when no critical or major
 * finding is to fix or to ask and the risk is at most `medium`; and
 * `minor-ok-any-worst-case`, when no critical or major finding is to fix
 * or to ask and the grade of the risk is at most `medium`, whatever its
 * worst case (R1, R2 of a policy that approves with any worst case).
 */
export const approvalPolicies = ['never', 'clean', 'minor-ok', 'minor-ok-any-worst-case'] as const;
export const approvalPolicySchema = z.enum(approvalPolicies);
export type ApprovalPolicy = z.infer<typeof approvalPolicySchema>;

/** A policy that can approve: every value of `review.approval` but `never`. */
export type ApprovingPolicy = Exclude<ApprovalPolicy, 'never'>;

/** The events of a review that `publish` posts (R8, PD8 of the review that approves): an approval or a comment, and never a request of changes. */
export const reviewEvents = ['APPROVE', 'COMMENT'] as const;
export type ReviewEvent = (typeof reviewEvents)[number];

/**
 * Why a review is a comment (R11 of the review that approves): the policy
 * `never`, or the reason of each condition that is not true, in the order
 * of the conditions, which is the key order of the map of their reasons in
 * `approval.ts`; the nine after `policy-never` are the reasons of a
 * comment of a run with an approving policy.
 */
export const approvalReasons = ['policy-never', 'findings', 'not-graded', 'grade', 'worst-case', 'policy-file', 'continued', 'github-refused', 'account-unknown', 'own-pull-request'] as const;
export type ApprovalReason = (typeof approvalReasons)[number];

/** Whose grade the conditions of the approval decision use (R6, PD16 of the review that approves): a person's, recorded with `deep-review answer --risk`, or the assessor's. */
export const gradeSources = ['person', 'assessor'] as const;
export type GradeSource = (typeof gradeSources)[number];

/** The states GitHub gives a review, as its GraphQL reference names them (R8, R15 of the review that approves). */
export const reviewStates = ['APPROVED', 'CHANGES_REQUESTED', 'COMMENTED', 'DISMISSED', 'PENDING'] as const;
export type GitHubReviewState = (typeof reviewStates)[number];

/**
 * What the decision step makes of a ranked finding (R3 of the decision
 * step): a fixer applies it the way the decider chose, it is left with a
 * stated reason, or the author is asked one question while the default
 * the decider named stands. A fix run's fixer applies that default when
 * it edits the code; one that keeps the code goes to no fixer.
 */
export const decisionKinds = ['fix', 'leave', 'ask'] as const;
export const decisionKindSchema = z.enum(decisionKinds);
export type DecisionKind = z.infer<typeof decisionKindSchema>;

/**
 * What a review asks of the change for one finding, the kind of its
 * demand (R1 of what a review asks): an edit of the code, an answer of a
 * person, nothing, or a decision, which the run does not have.
 */
export const demandKinds = ['edit', 'answer', 'nothing', 'undecided'] as const;
export const demandKindSchema = z.enum(demandKinds);
export type DemandKind = z.infer<typeof demandKindSchema>;

/**
 * Which case of the table of R1 of what a review asks gives a demand: a
 * decided fix; an answer whose option edits the code; the fix of another
 * finding that removes this one; a question nobody answered; a finding
 * the decider left for another reason; an answer whose option keeps the
 * code; a setting that leaves the finding; no decision; and a decision
 * that a person's origin contradicts.
 */
export const demandReasons = ['fix', 'answer-edits', 'removed-by-fix', 'question', 'left', 'answer-keeps', 'setting', 'no-decision', 'contradicted'] as const;
export const demandReasonSchema = z.enum(demandReasons);
export type DemandReason = z.infer<typeof demandReasonSchema>;

/**
 * What a review does with an `existing` finding of one severity, the value
 * of one of the 3 settings `findings.existing.<severity>` (R5 of what a
 * review asks): ask for it as the decider decided it, list it for a later
 * change, or leave it with the findings left as is.
 */
export const existingResponses = ['act', 'follow-up', 'leave'] as const;
export const existingResponseSchema = z.enum(existingResponses);
export type ExistingResponse = z.infer<typeof existingResponseSchema>;

/** The responses a critical finding takes: never `leave`, so a review that does not ask for a critical defect lists it for a later change (PD4 of what a review asks). */
export const criticalResponses = ['act', 'follow-up'] as const satisfies readonly ExistingResponse[];
export const criticalResponseSchema = z.enum(criticalResponses);

/**
 * What a person's answer to a decided finding is (R1, R3 of answers, PD2):
 * one of an ask's options, or the acceptance or the rejection of a fix's
 * departure from a rule. Every reader of an answer switches on it.
 */
export const answerKinds = ['option', 'accept', 'reject'] as const;
export type AnswerKind = (typeof answerKinds)[number];

/**
 * The 3 facts that the valuer gives for a finding that a review asks about
 * (R4 to R6 of the review value of a finding): whether a text of the
 * change states the result of the finding, what the response can do to the
 * defect, and where the evidence is that a reader must open, the part
 * `check` of the action cost. Each list has the order in which R6 prefers
 * its values when 2 of them fit, which is their order in the rubric too.
 */
export const addedInformationValues = ['not-stated', 'already-stated'] as const;
export type AddedInformation = (typeof addedInformationValues)[number];
export const actionabilityValues = ['removes', 'limits'] as const;
export type Actionability = (typeof actionabilityValues)[number];
export const actionCostChecks = ['cited-lines', 'other-code', 'outside-fact'] as const;
export type ActionCostCheck = (typeof actionCostChecks)[number];

/** The part `response` of the action cost, which code reads from the decision: the 2 demands of a finding that acts (R5, TD14 of the review value of a finding). */
export type ActionResponse = Extract<DemandKind, 'edit' | 'answer'>;

/** Where the words are that state a result (R7 of the review value of a finding): the title or the description of the pull request, a commit message, or a file, whose words are in a document, a test or a comment. */
export const statementSourceKinds = ['pull-request', 'commit', 'file'] as const;
export type StatementSourceKind = (typeof statementSourceKinds)[number];
export const statementParts = ['document', 'test', 'comment'] as const;
export type StatementPart = (typeof statementParts)[number];

/** The review value of a finding (R8 of the review value of a finding): whether its request is worth the time of its reader. */
export const reviewValues = ['high', 'low'] as const;
export const reviewValueSchema = z.enum(reviewValues);
export type ReviewValue = z.infer<typeof reviewValueSchema>;

/** A table of the review value: one cell for each combination of a severity below `critical`, an actionability and a part `check`. */
export type ReviewValueTable = Readonly<Record<Exclude<Severity, 'critical'>, Readonly<Record<Actionability, Readonly<Record<ActionCostCheck, ReviewValue>>>>>>;

/**
 * Table 6 of the review value of a finding (R8, TD5): the value of a
 * `major` or `minor` finding whose result no text of the change states.
 * The 2 rules before the table, for a critical finding and for one whose
 * result the change already states, are code in `valueOfFacts`. The
 * ledger holds the facts, so a changed cell needs no new event.
 */
export const reviewValueTable: ReviewValueTable = {
  major: {
    removes: { 'cited-lines': 'high', 'other-code': 'high', 'outside-fact': 'high' },
    limits: { 'cited-lines': 'high', 'other-code': 'high', 'outside-fact': 'low' },
  },
  minor: {
    removes: { 'cited-lines': 'high', 'other-code': 'high', 'outside-fact': 'low' },
    limits: { 'cited-lines': 'high', 'other-code': 'low', 'outside-fact': 'low' },
  },
};

/**
 * The sentences of the report for the record of a review value (R11,
 * Table 7 of the review value of a finding), one for each row of the
 * table: each names its value in parentheses. A result that the change
 * already states has 2, which take the words for the place of the
 * statement and the statement as a code span: one for the words of the
 * change, and one for the words that a document held before the change.
 */
export const valueSentences = {
  addedInformation: {
    'not-stated': 'The change does not state this result (`not-stated`).',
    'already-stated': (place: string, quote: string): string => `The change already states this result (\`already-stated\`), in ${place}: ${quote} The author of the change stated this, and the review did not confirm it.`,
    'already-stated-before': (place: string, quote: string): string => `A document that the change names already states this result (\`already-stated\`), in ${place}: ${quote} These words are older than the change, and the review did not confirm them.`,
  },
  actionability: {
    removes: 'This change can remove the defect (`removes`).',
    limits: 'This change can only limit the defect (`limits`).',
  },
  check: {
    'cited-lines': 'The evidence is in the cited lines (`cited-lines`).',
    'other-code': 'The evidence is in code outside the cited lines (`other-code`).',
    'outside-fact': 'The evidence needs a fact from outside the repository (`outside-fact`).',
  },
  response: {
    edit: 'The review asked for an edit (`edit`).',
    answer: 'The review asked for an answer (`answer`).',
  },
} as const satisfies {
  readonly addedInformation: Readonly<Record<AddedInformation | 'already-stated-before', string | ((place: string, quote: string) => string)>>;
  readonly actionability: Readonly<Record<Actionability, string>>;
  readonly check: Readonly<Record<ActionCostCheck, string>>;
  readonly response: Readonly<Record<ActionResponse, string>>;
};

/** How many of the decisions are of each kind (R8 of the decision step). */
export function decisionCounts(decisions: readonly { readonly decision: DecisionKind }[]): Record<DecisionKind, number> {
  return Object.fromEntries(decisionKinds.map((kind) => [kind, decisions.filter((entry) => entry.decision === kind).length])) as Record<DecisionKind, number>;
}

/** The counts of `decisionCounts` as the log, `status` and the report word them. */
export const decisionCountWords = (counts: Readonly<Record<DecisionKind, number>>): string => `${String(counts.fix)} to fix, ${String(counts.leave)} to leave, ${String(counts.ask)} to ask the author`;

/** What the log line of the fix plan and `status` both say after their count of the held findings: `bySetting` is the count a setting left, null for a run that records no responses. */
export const heldCountWords = (bySetting: number | null): string => `given to no fixer, as decided${bySetting === null ? '' : `; ${String(bySetting)} left by a setting`}`;

/**
 * Why a finding is left, and no other reason (R3 of the decision step;
 * R3 of the settled choice): acting on it would edit only code outside
 * the change, which did not cause or worsen it; another finding's fix
 * removes it; the repository states the behavior on purpose and the
 * rule's reason reaches the case, or its stated intent or contract
 * settles a choice in favor of the code as it is; or acting needs a
 * choice between two shapes only a maintainer would see, which the rule
 * for shapes settles in favor of the code as it is.
 */
export const leaveReasons = ['outside-change-not-regression', 'superseded', 'intended', 'settled'] as const;
export const leaveReasonSchema = z.enum(leaveReasons);
export type LeaveReason = z.infer<typeof leaveReasonSchema>;

/** Why a finding was left in English words, as the report and the English review on a pull request say it. */
export const leaveReasonWords: Readonly<Record<LeaveReason, string>> = {
  'outside-change-not-regression': 'outside the change, and not a regression',
  superseded: 'superseded',
  intended: 'intended, as the repository states',
  settled: 'a choice of shape, settled in favor of the code as it is',
};

/**
 * How the defect of a finding relates to the change, the value of its
 * origin (R2, R4 of the origin of a finding), in the order of R4, the
 * value that asks the most of the change first: the change made it; it
 * was there before, and the change adds a path to the failure or makes
 * its result worse; it was there before, and the change did not change it.
 */
export const origins = ['introduced', 'worsened', 'existing'] as const;
export const originSchema = z.enum(origins);
export type OriginValue = z.infer<typeof originSchema>;

/** Who recorded the origin that applies to a finding (R9 of the origin of a finding): a person with `deep-review answer --origin`, or the decider. */
export const originSources = ['person', 'decider'] as const;
export type OriginSource = (typeof originSources)[number];

/**
 * The step that settles a choice a decision makes (R2 of the settled
 * choice): the five of the decider's order, in its order, the change's
 * stated intent, the repository's stated contract, the behavior before
 * the change, keeping a behavior that was there before, and for two
 * shapes only a maintainer would see the one the surrounding code uses,
 * else the one that adds less; then the two its rubric gives a fix
 * outside the order, the scope of a fix that keeps to the part inside the
 * change, and no choice remaining.
 */
export const settleSteps = ['intent', 'contract', 'before', 'kept', 'shape', 'scope', 'none'] as const;
export const settleStepSchema = z.enum(settleSteps);
export type SettleStep = z.infer<typeof settleStepSchema>;

/** Each step that settles a choice in English words, as the report, the writer's and the fixer's tasks and the English review on a pull request name it. */
export const settleStepWords: Readonly<Record<SettleStep, string>> = {
  intent: 'the stated intent of the change',
  contract: 'what the repository states',
  before: 'the behavior before the change',
  kept: 'keeping a behavior that was there before',
  shape: 'the shape the code around it already uses, or else the one that adds less',
  scope: 'keeping the fix to the part inside the change',
  none: 'no real choice remains, since there is one sound way to act',
};

/** A choice a decision settles in English, as the report and the writer's and the fixer's tasks give it on one line: the choice, without its trailing whitespace and the one period that closes its sentence, the step in words and the source, each text as the caller cleaned it. The period of an ellipsis or of a closing `etc.` stays, since it says more than the sentence's end. */
export const settledChoiceWords = (choice: string, by: SettleStep, source: string): string => `${choice.trimEnd().replace(/(?<!\.|\betc)\.$/, '')}; settled by ${settleStepWords[by]}: ${source}`;

/** The severities merge-rank assigns, most severe first. */
export const severities = ['critical', 'major', 'minor'] as const;
export const severitySchema = z.enum(severities);
export type Severity = z.infer<typeof severitySchema>;

/** A candidate id as the engine assigns it: the angle, or `SWEEP`, and a number from 1 (`RIPPLE-2`, `SWEEP-1`). */
export const candidateIdSchema = z.string().regex(/^[A-Z]+-[1-9][0-9]*$/, 'a candidate id is an upper-case prefix, a dash and a number from 1');

/** A verification group id as the plan assigns it: `g` and a number from 1, in file order. */
export const groupIdSchema = z.string().regex(/^g[1-9][0-9]*$/, 'a group id is g and a number from 1');

/** The prefix of a sweep candidate's id; a sweep candidate also names the angle whose territory it sits in. */
export const sweepIdPrefix = 'SWEEP';

/** The searches of a review, in the order in which they run: each angle, then the sweep. Each is named by the prefix of the ids of its candidates (`candidateIdPrefix`). */
export const searches = [...angles, sweepIdPrefix] as const;
export type Search = (typeof searches)[number];

/** What each search looks for, in the plain words that a reader sees in place of its name (Table 2, PD4 of a search at its limit). */
export const searchTargets: Readonly<Record<Search, string>> = {
  SCAN: 'errors in changed lines',
  REMOVALS: 'behavior that the change removed',
  RIPPLE: 'effects on other code',
  FOOTGUNS: 'known pitfalls of the programming language',
  WRAPPERS: 'errors in code that wraps other code',
  EFFICIENCY: 'wasted time or memory',
  DESIGN: 'design problems',
  DUPLICATION: 'repeated or unneeded code',
  ALTITUDE: 'changes that treat only a symptom',
  CONVENTIONS: 'code that breaks a repository rule',
  SWEEP: 'problems that the other searches missed',
};

/**
 * The prefix of the candidate ids a candidate phase's unit assigns: the
 * unit's angle for the triage (`SCAN`) and a finder, `SWEEP` for the sweep.
 */
export function candidateIdPrefix(phase: CandidatePhase, key: string): string {
  return phase === 'sweep' ? sweepIdPrefix : key;
}

/** The unit key of the one triage worker: the `SCAN` angle it runs. */
export const triageUnitKey = 'SCAN';

/** The unit key of the assessor, a unit of the finders' phase beside the nine finder angles (TD1 of the risk of a change). */
export const assessmentUnitKey = 'assessment';

/** The unit key of the valuer, a unit of the explanation's phase beside the writer's (TD1 of the review value of a finding). */
export const valueUnitKey = 'value';

/** The unit key of a phase with one worker: the phase's own name, except the triage's, which is the `SCAN` angle. */
export function singleUnitKey(phase: Phase): string {
  return phase === 'triage' ? triageUnitKey : phase;
}

/** The key of a unit on the ledger, one per worker task of a phase: the angle, the group id, or the phase name for a phase with one worker. */
export const unitKeySchema = z.string().regex(/^[A-Za-z0-9-]{1,40}$/, 'a unit key is letters, digits and dashes');

/**
 * The longest reason or detail the ledger records for a failed attempt, an
 * angle not run, a group unverified or a blocker: `recordedTextLengthV1`,
 * the cap of the `attempt.failed`, `angle.failed`, `group.unverified`
 * and blocker schemas in events.ts, which a test holds equal to this. Text
 * the engine composes is cut to fit it.
 */
export const maxRecordedTextLength = 4000;

/** `phase:key`, the name of a unit in progress lines, blockers, the fold's refusals and the controller's set of workers in flight. The fold keeps units by phase and key, never by this name. */
export const unitName = (phase: Phase, key: string): string => `${phase}:${key}`;

/**
 * The causes for which a run does not read an entry of the namer (Table 3
 * of the design of a review that reads related repositories): the first 7
 * from the check of the answer, the next 6 from the step that finds and
 * gets the commits, and `lost` from a later invocation of the run.
 * `not-confirmed` is for an entry of a listed owner whose readers code did
 * not confirm, and `commit-not-confirmed` for a commit that GitHub did not
 * confirm (R4, R7, TD10 of the related repositories of a listed owner).
 */
export const namedCauses = ['malformed', 'no-source', 'outside-list', 'needs-exact', 'duplicate', 'limit', 'not-confirmed'] as const;
export type NamedCause = (typeof namedCauses)[number];
export const resolvedCauses = ['unresolved', 'not-found', 'unreachable', 'timeout', 'checkout', 'commit-not-confirmed'] as const;
export type ResolvedCause = (typeof resolvedCauses)[number];
export const relatedCauses = [...namedCauses, ...resolvedCauses, 'lost'] as const;
export type RelatedCause = (typeof relatedCauses)[number];

/** The visibilities that GitHub gives a repository (R4 of the related repositories of a listed owner). */
export const visibilities = ['public', 'internal', 'private'] as const;
export type Visibility = (typeof visibilities)[number];

/** What permits an accepted entry (R10 of the related repositories of a listed owner): an exact identity or a wildcard pattern of the permitted list, or a listed owner. */
export const relatedPermissions = ['exact', 'wildcard', 'owner'] as const;
export type RelatedPermission = (typeof relatedPermissions)[number];

/** The kinds of a revision an entry gives, and of the text that states the relation (Table 2 of the design). */
export const relatedRevisionKinds = ['commit', 'tag', 'branch', 'pull-request'] as const;
export const relatedSourceKinds = ['commit', 'pull-request', 'file'] as const;
export const indexedSourceKinds = [...relatedSourceKinds, 'context'] as const;
export type RelatedSourceKind = (typeof relatedSourceKinds)[number];

/** What gave the commit of an entry: a full commit name of the text, an answer of the remote, or an answer of a local clone. */
export const commitMarks = ['text', 'remote', 'local'] as const;
export type CommitMark = (typeof commitMarks)[number];

/** The results of the check of a citation of a related tree (Table 6 of the design). */
export const citationResults = ['found', 'no-tree', 'no-file', 'no-line', 'unchecked'] as const;
export type CitationResult = (typeof citationResults)[number];

/** The kinds of text a citation is in, which its place names (the design's section "The citations"; TD17 of the review value of a finding for the texts of the valuer). */
export const citationPlaceKinds = ['candidate', 'finding', 'verdict', 'decision', 'triage', 'assessor', 'writer', 'fixer', 'documentation', 'valuer'] as const;
export type CitationPlaceKind = (typeof citationPlaceKinds)[number];

/** The unit key of the one namer, its phase's name as `singleUnitKey` gives it. */
export const namerUnitKey = 'related';
