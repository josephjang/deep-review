/**
 * `deep-review answer` (R1 to R6 of answers): record a person's answer to
 * a question the decision step asked, or their acceptance or rejection of
 * a fix's departure from a rule, on a complete run's ledger, before
 * anything is edited; then, on a run that fixed, open the answer pass that
 * applies every answer owing an edit, once the run's spend and the tree
 * allow it and the resume that runs it would not refuse it. Running the
 * pass is the caller's: it resumes the run as `review` does. Shaped as
 * `commitRun` is: the run is chosen under the checkpoint's start lock,
 * folded again under its own lock, and appended to there. `gradeRun` does
 * so for `answer --risk`, a person's grade of the risk of the change (R12
 * of the risk of a change), `judgeOrigin` for `answer --origin`, a
 * person's origin of a finding, and `judgeValue` for `answer
 * --review-value`, a person's review value of a finding.
 */
import type { Checkpoint } from '../checkpoint/checkpoint.ts';
import { answerWords, originOf, owedAnswers, sameAnswer, standingAnswer, type RecordedAnswer } from '../checkpoint/answer-state.ts';
import { admits, departs, takesAnswer } from '../checkpoint/answer-fold.ts';
import type { Answer, RecordedDecision } from '../checkpoint/events.ts';
import type { RunState } from '../checkpoint/fold.ts';
import { reviewValueOf } from '../checkpoint/value-state.ts';
import { sameDirectory } from '../paths.ts';
import type { RuntimeAdapter } from '../runtime/adapter.ts';
import { settleOpenSeries } from './commit.ts';
import { budgetReached, driftList, isResumable, requirePinned, spendBound, type PinnedOptions } from './controller.ts';
import { drifted, findDrift } from './drift.ts';
import { ReviewRefusedError } from './errors.ts';
import { acquireRunLock, acquireStartLock } from './lock.ts';
import { inlineText } from './markdown.ts';
import type { PolicyFlags } from './policy.ts';
import { chooseReportRun, type PassedOver } from './report-choice.ts';
import { latestFirst, readableRuns, runIdOf } from './runs.ts';
import { budgetBlocker } from './steps.ts';
import { findingIdOf, findingNumbers, noFindingPastTheLast, rankedFindings, reviewStatus } from './state.ts';
import type { ExpectedMatch } from './tree.ts';
import type { OriginValue, ReviewValue, RiskGrade } from './vocabulary.ts';

/** What `answer` needs; the roles, platform, environment and preflight limits are the ones the pass's resume holds the run with, checked before the pass opens. */
export interface AnswerOptions extends Pick<PinnedOptions, 'rolesRoot' | 'platform' | 'environment' | 'preflightOptions'> {
  readonly checkpoint: Checkpoint;
  /** The worktree the command runs in, which must be the run's. */
  readonly worktree: string;
  /** The run to answer on; when absent, the newest complete decided run of this worktree, by its last event in the ledger (`chooseAnswerRun`). */
  readonly runId?: string;
  /** The finding answered, by its number as the report prints it, or by its id (R7 of the report for the person). */
  readonly finding: string;
  readonly answer: Answer;
  readonly note: string | null;
  /** Whether to record the answer only and open no pass (PD11). */
  readonly recordOnly: boolean;
  /** The flags of this invocation that apply to the pass: the run budget, checked before the pass opens as the run will check it. */
  readonly flags: Pick<PolicyFlags, 'budgetUsd'>;
  /** The adapter of the run's runtime, which prices its spend and preflights the executable it pinned. */
  readonly adapter: (runtime: string) => RuntimeAdapter;
  /** How a file is compared with what the run expects, as git would store it (R22 of the fix pass). */
  readonly match: ExpectedMatch;
  /** Where a line for each run passed over is written. */
  readonly log: (line: string) => void;
  /** Write the copy of the run's report again from the run as it is once the answer is recorded, however the command then ends (R14 of the brief of a run); none for a caller that keeps no copy. */
  readonly refreshCopy?: (state: RunState) => void;
}

/** What the command did: the answer it recorded, or found already recorded and still owed, and whether it opened a pass the caller now runs. */
export interface AnswerOutcome {
  readonly runId: string;
  /** False when the answer equals the standing one, still owed, and only the pass was opened to apply it. */
  readonly recorded: boolean;
  /** The answer as it stands on the ledger now. */
  readonly standing: RecordedAnswer;
  /** What happens next: a pass to run; the run only reviewed; recorded only, an answer that owes an edit; or nothing owed, recorded only or not. */
  readonly next: 'pass' | 'read-only' | 'record-only' | 'nothing-owed';
  /** The run as it is after the append. */
  readonly state: RunState;
}

/** Why a run takes `given`, an answer or a grade, from nobody here, or null when it does: complete, and of this worktree. */
function whyNotComplete(run: RunState, worktree: string, given: 'an answer' | 'a grade' | 'an origin' | 'a review value'): string | null {
  const status = reviewStatus(run);
  if (status === 'active' || status === 'blocked') return `run ${run.id} is ${status}, and ${given} is given to a run that wrote its report; resume or abandon it first`;
  if (status === 'abandoned') return `run ${run.id} is abandoned`;
  if (!sameDirectory(run.worktree, worktree)) return `run ${run.id} was reviewed in worktree ${run.worktree}, not ${worktree}; run the command there`;
  return null;
}

/** Why a run cannot take a person's grade of the risk, or null when it can (R12, R14, TD7 of the risk of a change): complete, of this worktree, and configured with the assessment, whether or not it ranked a finding. */
export function whyNotGradable(run: RunState, worktree: string): string | null {
  const incomplete = whyNotComplete(run, worktree, 'a grade');
  if (incomplete !== null) return incomplete;
  return run.review?.assessmentStep === true ? null : `run ${run.id} was configured before deep-review assessed the risk of a change, so it has no risk to grade; review the change again for a run that has`;
}

/**
 * Why a run cannot take a person's origin of a finding, or null when it
 * can (R8 of the origin of a finding): complete, of this worktree, with
 * ranked findings, with decisions, which a run configured before the
 * decision step never records, and with decisions that record an origin,
 * which only `decisions.recorded@3` does.
 */
export function whyNotJudgeable(run: RunState, worktree: string): string | null {
  const incomplete = whyNotComplete(run, worktree, 'an origin');
  if (incomplete !== null) return incomplete;
  if (run.review === null || rankedFindings(run.review).length === 0) return `run ${run.id} ranked no finding, so it recorded no decision and has no origin to change`;
  if (run.review.decisions === null) return `run ${run.id} was configured before the decision step, so it recorded no decision and has no origin to change; review the change again for a run that has`;
  if (rankedFindings(run.review).some(({ finding }) => originOf(run.review!, finding.id) === null)) return `run ${run.id} recorded its decisions before deep-review recorded the origin of a finding, so it has no origin to change; review the change again for a run that has`;
  return null;
}

/**
 * Why a run cannot take a person's review value of a finding, or null when
 * it can (R10 of the review value of a finding): complete, of this
 * worktree, and with an answer of the valuer, which a run configured before
 * the valuer, a run of no pull request, a run that asks about no finding
 * and a run whose valuer failed do not have. A run of a pull request that
 * starts with --fix has one, since its valuer runs before the fix pass.
 */
export function whyNotValued(run: RunState, worktree: string): string | null {
  const incomplete = whyNotComplete(run, worktree, 'a review value');
  if (incomplete !== null) return incomplete;
  const values = run.review?.values ?? null;
  if (values?.kind === 'recorded') return null;
  if (values !== null) return `run ${run.id} has no review value, since its valuer gave no facts: ${values.reason}`;
  return run.review?.valueStep === true
    ? `run ${run.id} has no review value, since the review asks about none of its findings`
    : `run ${run.id} has no review value, since it started no valuer; only a review of a pull request starts one, by an engine that has it`;
}

/** Why a run cannot take an answer, or null when it can: complete, of this worktree, decided, with findings. */
export function whyNotAnswerable(run: RunState, worktree: string): string | null {
  const incomplete = whyNotComplete(run, worktree, 'an answer');
  if (incomplete !== null) return incomplete;
  if (run.review === null || run.review.phases.decision.status === 'skipped') return `run ${run.id} was configured before the decision step, so it asked no question and departed from no rule`;
  if ((run.review.decisions ?? []).length === 0) return `run ${run.id} ranked no finding, so it has nothing to answer`;
  return null;
}

/** The findings a run's decisions let a person answer: the questions, and the fixes that depart from a rule, in rank order. */
function answerable(run: RunState): RecordedDecision[] {
  const decided = new Map((run.review!.decisions ?? []).map((decision) => [decision.id, decision]));
  return rankedFindings(run.review!).flatMap((entry) => {
    const decision = decided.get(entry.finding.id);
    return decision !== undefined && takesAnswer(decision) ? [decision] : [];
  });
}

/** What a decision admits, as a refusal names it. */
function admitted(decision: RecordedDecision): string {
  switch (decision.decision) {
    case 'ask':
      return `an --option from 1 to ${String(decision.ask.options.length)}`;
    case 'fix':
      return decision.departure === null ? 'no answer, since the fix departs from no rule' : '--accept or --reject';
    case 'leave':
      return 'no answer, since it was left';
  }
}

/** The answer as the command's flags spell it. */
const flagOf = (answer: Answer): string => (answer.kind === 'option' ? `--option ${String(answer.option + 1)}` : `--${answer.kind}`);

/** A finding as a line of `answer` names it: by the id when the person gave that id, else by what they gave and the id the ledger records it on, as `finding 4 (RIPPLE-3)`. */
export function answeredName(given: string, id: string): string {
  return given === id ? id : `finding ${given} (${id})`;
}

/** Refuse an answer the finding's decision does not admit, naming the decision and what it admits, and the finding as `named`; refuse a finding the run did not decide, naming the ones it can answer. */
function requireAdmitted(run: RunState, finding: string, named: string, answer: Answer): RecordedDecision {
  const decision = run.review!.decisions!.find((candidate) => candidate.id === finding);
  if (decision === undefined) {
    const numbers = findingNumbers(run.review!);
    const listed = answerable(run).map((entry) => `${String(numbers.get(entry.id))} (${entry.id})`);
    throw new ReviewRefusedError(`run ${run.id} has no decision of finding ${finding}; ${listed.length === 0 ? 'it asked no question and no fix of it departs from a rule' : `the findings it can answer are ${listed.join(', ')}`}`);
  }
  if (!admits(decision, answer)) throw new ReviewRefusedError(`${named} was decided ${decision.decision}${departs(decision) ? ', departing from a rule' : ''}, which admits ${admitted(decision)}, not ${flagOf(answer)}`);
  return decision;
}

/**
 * The run to answer on (R2 of answers): the one named, which `fold` refuses
 * when this engine cannot read it, or the newest complete decided run of
 * this worktree, by its last event in the ledger, among those this engine
 * can read, the others passed over with a line on `log`.
 */
export function chooseAnswerRun(checkpoint: Checkpoint, runId: string | undefined, worktree: string, log: (line: string) => void): RunState {
  // An id, or the start of one (R11 of the questions in the chat), that the checkpoint does not hold throws UnknownRunError, which the command reports as a usage mistake, as `commit` and `status` do.
  if (runId !== undefined) return checkpoint.fold(runIdOf(checkpoint, runId));
  const found = latestFirst(readableRuns(checkpoint, log)).find((run) => whyNotAnswerable(run, worktree) === null);
  if (found === undefined) throw new ReviewRefusedError('no complete run of this worktree has decisions to answer; name one with --run <id>');
  return found;
}

/** Write the copy of a run's report again from its fold as it is now. A copy never fails the command, nor hides the refusal that ends it (TD6 of the brief of a run). */
function refreshedCopy(options: Pick<AnswerOptions, 'checkpoint' | 'refreshCopy' | 'log'>, runId: string): void {
  try {
    options.refreshCopy?.(options.checkpoint.fold(runId));
  } catch (error) {
    options.log(`run ${runId}: could not write the copy of the report: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** What `answer --risk` needs: as `AnswerOptions`, less what an answer to a finding and its pass need. */
export interface GradeOptions extends Pick<AnswerOptions, 'checkpoint' | 'worktree' | 'runId' | 'log' | 'refreshCopy'> {
  /** The person's own grade of the risk of the change. */
  readonly grade: RiskGrade;
  readonly note: string | null;
}

/**
 * Record a person's grade of the risk of the change (R12, TD7 of the risk
 * of a change) and give the run as it is then. The run is the one named,
 * or the newest of this worktree that is complete and configured with the
 * assessment: not the one `chooseAnswerRun` takes, which passes over a run
 * that ranked no finding, so a grade would go to an older run. It is
 * chosen under the start lock and folded again under its own, as
 * `answerRun` does, and the copy of the report is written again there. A
 * grade owes no edit, so it opens no pass.
 */
export function gradeRun(options: GradeOptions): RunState {
  const { checkpoint, worktree } = options;
  const releaseStart = acquireStartLock(checkpoint.root);
  try {
    const chosen = options.runId !== undefined ? checkpoint.fold(runIdOf(checkpoint, options.runId)) : latestFirst(readableRuns(checkpoint, options.log)).find((run) => whyNotGradable(run, worktree) === null);
    if (chosen === undefined) throw new ReviewRefusedError('no complete run of this worktree assessed the risk of its change; name one with --run <id>, or review the change again');
    const release = acquireRunLock(checkpoint.root, chosen.id);
    try {
      const run = checkpoint.fold(chosen.id);
      const reason = whyNotGradable(run, worktree);
      if (reason !== null) throw new ReviewRefusedError(reason);
      const graded = checkpoint.append(run.id, run.lastSequence, [{ kind: 'risk.graded', version: 1, payload: { grade: options.grade, note: options.note } }]);
      refreshedCopy(options, run.id);
      return graded;
    } finally {
      release();
    }
  } finally {
    releaseStart();
  }
}

/** What `answer --origin` needs: as `GradeOptions`, with the finding and the person's origin of it in place of a grade. */
export interface OriginOptions extends Pick<AnswerOptions, 'checkpoint' | 'worktree' | 'runId' | 'log' | 'refreshCopy'> {
  /** The finding as the person gave it: its number in the report, or an id. */
  readonly finding: string;
  /** The person's own origin of the finding. */
  readonly value: OriginValue;
  readonly note: string | null;
}

/** The run once a person's origin is recorded, and the finding it was recorded for, by its id. */
export interface JudgedOrigin {
  readonly state: RunState;
  readonly id: string;
}

/**
 * Record a person's origin of a finding (R8 of the origin of a finding)
 * and give the run as it is then, with the id of the finding. The run is
 * the one named, or the newest of this worktree that is complete and has
 * decisions with an origin (`whyNotJudgeable`), chosen under the start
 * lock and folded again under its own, as `gradeRun` does; the copy of
 * the report is written again there. An origin owes no edit, so it opens
 * no pass, and a later origin of the same finding applies over it (R9).
 */
export function judgeOrigin(options: OriginOptions): JudgedOrigin {
  const { checkpoint, worktree } = options;
  const releaseStart = acquireStartLock(checkpoint.root);
  try {
    const chosen = options.runId !== undefined ? checkpoint.fold(runIdOf(checkpoint, options.runId)) : latestFirst(readableRuns(checkpoint, options.log)).find((run) => whyNotJudgeable(run, worktree) === null);
    if (chosen === undefined) throw new ReviewRefusedError('no complete run of this worktree recorded the origin of its findings; name one with --run <id>, or review the change again');
    const release = acquireRunLock(checkpoint.root, chosen.id);
    try {
      const run = checkpoint.fold(chosen.id);
      const reason = whyNotJudgeable(run, worktree);
      if (reason !== null) throw new ReviewRefusedError(reason);
      // A number names the finding of that rank, which the ledger keys by its id (TD4 of the report for the person).
      const id = findingIdOf(run.review!, options.finding);
      if (id === null) throw new ReviewRefusedError(noFindingPastTheLast(run.id, run.review!, options.finding));
      if (!run.review!.decisions!.some((decision) => decision.id === id)) throw new ReviewRefusedError(`run ${run.id} has no finding ${options.finding}`);
      const judged = checkpoint.append(run.id, run.lastSequence, [{ kind: 'origin.judged', version: 1, payload: { id, value: options.value, note: options.note } }]);
      refreshedCopy(options, run.id);
      return { state: judged, id };
    } finally {
      release();
    }
  } finally {
    releaseStart();
  }
}

/** What `answer --review-value` needs: as `OriginOptions`, with the person's review value of the finding in place of an origin. */
export interface ValueOptions extends Omit<OriginOptions, 'value'> {
  /** The person's own review value of the finding. */
  readonly value: ReviewValue;
}

/** The run once a person's review value is recorded, the finding it was recorded for, by its id, and the later runs of the worktree that are not complete, the latest first, none when the person named the run. */
export interface JudgedValue extends JudgedOrigin {
  readonly passedOver: readonly PassedOver[];
}

/**
 * Record a person's review value of a finding (R10 of the review value of
 * a finding) and give the run as it is then, with the id of the finding.
 * The run is the one named, or the newest complete run of this worktree,
 * and a newest one with no answer of the valuer is refused: the number of
 * a finding belongs to one run, so the command goes back to no older run.
 * The run is chosen under the start lock and folded again under its own, as
 * `judgeOrigin` does, and the copy of the report is written again there.
 * The event holds the value that code read from the facts, or null for a
 * finding whose entry the engine refused. A value owes no edit, so it opens
 * no pass, and a later value of the same finding applies over it.
 */
export function judgeValue(options: ValueOptions): JudgedValue {
  const { checkpoint, worktree } = options;
  const releaseStart = acquireStartLock(checkpoint.root);
  try {
    const { run: chosen, passedOver } = options.runId !== undefined
      ? { run: checkpoint.fold(runIdOf(checkpoint, options.runId)), passedOver: [] }
      : chooseReportRun(checkpoint, worktree, options.log, (run) => whyNotComplete(run, worktree, 'a review value') === null);
    if (chosen === null) throw new ReviewRefusedError(`no run of worktree ${worktree} is complete, so none takes a review value; deep-review status --all lists the runs`);
    const release = acquireRunLock(checkpoint.root, chosen.id);
    try {
      const run = checkpoint.fold(chosen.id);
      const reason = whyNotValued(run, worktree);
      if (reason !== null) throw new ReviewRefusedError(options.runId === undefined ? `${reason}; name another run with --run <id>` : reason);
      const review = run.review!;
      const id = findingIdOf(review, options.finding);
      if (id === null) throw new ReviewRefusedError(noFindingPastTheLast(run.id, review, options.finding));
      if (!findingNumbers(review).has(id)) throw new ReviewRefusedError(`run ${run.id} has no finding ${options.finding}`);
      const recorded = reviewValueOf(review, id);
      if (recorded === null) throw new ReviewRefusedError(`finding ${options.finding} of run ${run.id} has no review value, since the review asked nothing about it when its valuer started`);
      const state = checkpoint.append(run.id, run.lastSequence, [{ kind: 'value.judged', version: 1, payload: { id, value: options.value, note: options.note, read: recorded.fromFacts } }]);
      refreshedCopy(options, run.id);
      return { state, id, passedOver };
    } finally {
      release();
    }
  } finally {
    releaseStart();
  }
}

/**
 * Text a model wrote, as one line a terminal shows as it is: line breaks
 * collapsed as `inlineText` does, then every other C0 or C1 control
 * character, ESC and DEL among them, a space, so no escape sequence or
 * carriage return in it can rewrite or forge a line of the command's output.
 */
const terminalLine = (text: string): string => inlineText(text).replaceAll(/[\u0000-\u001f\u007f-\u009f]/g, ' ');

/** An answer as `deep-review answer` prints what it recorded: `option 2` with the text the decider recorded for the option, made one terminal-safe line (`terminalLine`), the words `saying` gives an owed one in too, so the person who answered from the review on the pull request sees the option the ledger holds; `accepted` or `rejected` as it is. */
export function recordedAnswerWords(run: RunState, answer: RecordedAnswer): string {
  if (answer.answer.kind !== 'option') return answerWords(answer.answer);
  const option = run.review?.decisions?.find((candidate) => candidate.id === answer.id)?.ask?.options[answer.answer.option]?.option;
  return option === undefined ? answerWords(answer.answer) : `${answerWords(answer.answer)}, "${terminalLine(option)}"`;
}

/** What an owed answer says, as a refusal of the pass names it for the person to apply by hand: the option with its text as `recordedAnswerWords` gives it, or the departure's rule and its source. */
function saying(run: RunState, answer: RecordedAnswer): string {
  const decision = run.review!.decisions!.find((candidate) => candidate.id === answer.id)!;
  switch (answer.answer.kind) {
    case 'option':
      return `${answer.id} ${recordedAnswerWords(run, answer)}`;
    case 'reject':
      return `${answer.id} rejected: follow the rule "${decision.departure!.rule}" as ${decision.departure!.source} states it`;
    case 'accept':
      return `${answer.id} accepted: keep the departure from "${decision.departure!.rule}" (${decision.departure!.source})`;
  }
}

/**
 * Hold a fix run to what an answer pass needs before it opens (R6 of
 * answers, TD6, TD8): a spend below the run budget in force, with
 * `--budget-usd` as the way out; and the tree where the run left it,
 * `HEAD` at the run's head and every expected file as the run recorded
 * it, else the refusal names what moved and what each owed answer says,
 * so the person can apply it by hand; no other run of the checkpoint
 * resumable, as `findActiveRun` counts them, since the pass makes this one
 * resumable too and the resume that runs it would refuse the two; and,
 * last, since it spawns the executable, the run held to its roles digest
 * and its executable as that resume holds it (`requirePinned`). Each
 * refusal leaves every answer recorded and the run complete with its
 * report, so it stays committable.
 */
async function requirePassable(run: RunState, options: AnswerOptions, owed: readonly RecordedAnswer[]): Promise<void> {
  // Unreadable runs are passed over silently here: the resume that runs the pass names each with its line.
  const active = readableRuns(options.checkpoint, () => {}).filter((other) => other.id !== run.id && isResumable(other)).map((other) => other.id);
  if (active.length > 0) {
    const them = active.length === 1 ? 'it' : 'them';
    throw new ReviewRefusedError(`${active.length === 1 ? `run ${active[0]!} is` : `runs ${active.join(', ')} are`} active, and the answer pass would resume run ${run.id} beside ${them}; the answer is recorded; finish ${them} with deep-review review, or abandon ${them} with \`deep-review abandon --run <id> --reason <text>\`, then run deep-review answer again with the same answer to apply it`);
  }
  const adapter = options.adapter(run.review!.configuration.runtime);
  const reached = budgetReached(run, options.flags, adapter);
  if (reached !== null) {
    throw new ReviewRefusedError(`run ${run.id} ${budgetBlocker(reached.spend, reached.runBudgetUsd).detail}, so no fixer could launch; the answer is recorded; run deep-review answer again with the same answer and --budget-usd above ${spendBound(reached.spend.usd)} to apply it`);
  }
  const found = findDrift(run, options.worktree, options.match);
  if (drifted(found)) {
    throw new ReviewRefusedError(`the tree is not where run ${run.id} left it: ${driftList(found)}; the answer is recorded; restore the tree and run deep-review answer again with the same answer to apply it, or apply it by hand: ${owed.map((answer) => saying(run, answer)).join('; ')}; a review of the changed tree is a new run and does not carry this answer`);
  }
  await requirePinned(run, { ...options, adapter });
}

/** The run once a series of commits a stop left open is settled (`settleOpenSeries`), its refusal saying, as every refusal after the append does, that the answer is recorded. */
function settled(checkpoint: Checkpoint, run: RunState, worktree: string, log: (line: string) => void): RunState {
  try {
    return settleOpenSeries(checkpoint, run, worktree, log).run;
  } catch (error) {
    if (error instanceof ReviewRefusedError) throw new ReviewRefusedError(`${error.message}; the answer is recorded; run deep-review answer again with the same answer to apply it`, error.code);
    throw error;
  }
}

/**
 * Record a person's answer, and on a run that fixed open the answer pass
 * that applies every answer owing an edit (R1 to R6 of answers): under
 * the checkpoint's start lock the run is chosen, and under its lock it is
 * folded again, refused as `whyNotAnswerable` says, and the answer held to
 * the finding's decision. An answer equal to the standing one is refused
 * as already given, unless it still owes an edit on a run that fixes and
 * a pass is asked for, when it is not recorded again and the pass is
 * opened to apply it: the way to apply an answer whose pass was refused
 * for the tree or the budget. Such a retry keeps the note the answer was
 * recorded with, so one giving another note is refused. The answer is
 * appended first; then, unless `recordOnly`, the run only reviewed, or
 * nothing is owed, a series of commits a stop left open is settled
 * (`settleOpenSeries`), since the pass reads the run's head, the spend,
 * the tree, the checkpoint's other runs and what the run pinned are
 * checked (`requirePassable`) and `answer.pass` is appended. A refused
 * answer, or one recorded only, reads no head, so it leaves an open series
 * and the index as they were. Once the answer is appended, the copy of the
 * report is written again however the command ends (`refreshCopy`).
 */
export async function answerRun(options: AnswerOptions): Promise<AnswerOutcome> {
  const { checkpoint, worktree } = options;
  const releaseStart = acquireStartLock(checkpoint.root);
  try {
    const chosen = chooseAnswerRun(checkpoint, options.runId, worktree, options.log);
    const release = acquireRunLock(checkpoint.root, chosen.id);
    try {
      // Read again under the run's lock, as every writer does: another command may have answered or resumed it since it was chosen.
      let run = checkpoint.fold(chosen.id);
      const reason = whyNotAnswerable(run, worktree);
      if (reason !== null) throw new ReviewRefusedError(reason);
      // A number names the finding of that rank, which the ledger keys by its id (TD4 of the report for the person).
      const finding = findingIdOf(run.review!, options.finding);
      if (finding === null) throw new ReviewRefusedError(noFindingPastTheLast(run.id, run.review!, options.finding));
      // The refusals name the finding as the person gave it, with the id the ledger keys it by when that differs, as the line of a recorded answer does (PD2 of the report for the person).
      const named = answeredName(options.finding, finding);
      requireAdmitted(run, finding, named, options.answer);
      const fixes = run.review!.fix !== null;
      const standing = standingAnswer(run.review!, finding);
      const again = standing !== null && sameAnswer(standing.answer, options.answer);
      const retry = again && standing.appliedBy === null && fixes && !options.recordOnly;
      if (again && !retry) throw new ReviewRefusedError(`${named} is already answered ${answerWords(options.answer)} on run ${run.id}, on ${standing.at}${standing.appliedBy === null ? '' : ', and the tree holds it'}`);
      // A retry is not recorded again (R3), so a note it carries would never reach the pass's fixer, which reads the standing one.
      if (retry && options.note !== null && options.note !== standing.note) {
        throw new ReviewRefusedError(`${named} is already answered ${answerWords(options.answer)} on run ${run.id}, ${standing.note === null ? 'with no note' : `with the note "${standing.note}"`}, and applying it again keeps the note it was recorded with; run deep-review answer again without --note to apply it`);
      }
      if (!retry) run = checkpoint.append(run.id, run.lastSequence, [{ kind: 'answer.recorded', version: 1, payload: { id: finding, answer: options.answer, note: options.note } }]);
      try {
        const recorded = standingAnswer(run.review!, finding)!;
        const outcome = (next: AnswerOutcome['next'], state: RunState): AnswerOutcome => ({ runId: run.id, recorded: !retry, standing: recorded, next, state });
        if (!fixes) return outcome('read-only', run);
        const owed = owedAnswers(run.review!);
        // An answer the tree already holds is applied by no later pass, so recording it only says so as a pass would.
        if (options.recordOnly) return outcome(owed.some((answer) => answer.id === finding) ? 'record-only' : 'nothing-owed', run);
        // In rank order, as the pass's fixer works them.
        const order = rankedFindings(run.review!).map((entry) => entry.finding.id);
        const ids = owed.map((answer) => answer.id).sort((a, b) => order.indexOf(a) - order.indexOf(b));
        if (ids.length === 0) return outcome('nothing-owed', run);
        // The pass is held to the run's head, which a series of commits a stop left open has not moved yet (R9 of resumable runs).
        run = settled(checkpoint, run, worktree, options.log);
        await requirePassable(run, options, owed);
        return outcome('pass', checkpoint.append(run.id, run.lastSequence, [{ kind: 'answer.pass', version: 1, payload: { ids } }]));
      } finally {
        // The copy of the report shows the answer, also when the pass is then refused; an opened pass clears the report, so no copy is written until the pass writes its own (R14 of the brief of a run).
        refreshedCopy(options, run.id);
      }
    } finally {
      release();
    }
  } finally {
    releaseStart();
  }
}
