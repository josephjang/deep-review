/**
 * The run `report` shows when no `--run` names one (R8 of the questions in
 * the chat): the run of the worktree that has a current report and whose
 * last event is the latest in the ledger, as `answer` and `commit` take
 * theirs, since a read-only run continued into the fix pass finishes
 * after runs that started later (R9 of fix pass continuation). Each run
 * of the worktree whose last event is later has no report, and the choice
 * names it with why, so that an older result is never taken for the
 * current one. A later run this engine cannot read is named too. The
 * words of why a run has no report are also those `report` refuses a run
 * that `--run` names with (R9). `publish` chooses by another rule what
 * a run must have to be chosen, a finished review (R5 of the review of a
 * fix run), and passes over the runs that lack it the same way.
 */
import { isUnreadable, type Checkpoint } from '../checkpoint/checkpoint.ts';
import type { ReportWritten } from '../checkpoint/events.ts';
import type { RunState } from '../checkpoint/fold.ts';
import type { EvidenceStore } from '../evidence/store.ts';
import { sameDirectory } from '../paths.ts';
import { cutAtWord, shortLineLimit } from './brief.ts';
import { counted, inlineText } from './markdown.ts';
import { existingReportCopy } from './report-copy.ts';
import { latestFirst, passedOverLine, shortRunId } from './runs.ts';
import { hasCurrentReport, reportSetAside } from './state.ts';

/**
 * The reason of an abandon on one line with no period of its own at the
 * end, since the words that follow it end the sentence; a reason made only
 * of periods, such as `...`, keeps them, so the colon before it is never
 * left with nothing after it.
 */
function abandonWords(reason: string): string {
  const inline = inlineText(reason).trim();
  return inline.replace(/[\s.]+$/, '') || inline;
}

/**
 * Why a run has no current report, in its own terms (R9 of the questions
 * in the chat), as words that follow "it" or "a later run,": an abandoned
 * run with the reason of its abandon, a blocked one with the code of its
 * blocker, one whose review never started, one that works again in an
 * answer pass, a continuation or a reopened fix pass, the one the fold
 * records as having set its last report aside, or one in progress. No
 * words name a phase, a term of the engine (R12 of the brief of a run);
 * `status --run <id>` gives it.
 */
export function noReportWords(state: RunState): string {
  const review = state.review;
  if (state.status === 'abandoned') return `was abandoned: ${abandonWords(state.abandonReason ?? '')}`;
  if (review === null) return 'never started its review';
  if (review.blocker !== null) return `is blocked (${review.blocker.code})`;
  switch (review.reportSetAsideBy) {
    case 'answer-pass':
      return 'works again in an answer pass';
    case 'continuation':
      return 'works again, continued into the fix pass';
    case 'reopened-fix-pass':
      return 'works again in a reopened fix pass';
    case null:
      return 'is in progress';
  }
}

/** What a person can read now of a run with no current report: the report it wrote before, at `path`, or the findings on its record, how many, and whether the record holds the decision on each. */
export type ReadableNow =
  | { readonly kind: 'earlier-report'; readonly run: string; readonly path: string }
  | { readonly kind: 'findings'; readonly run: string; readonly count: number; readonly decided: boolean };

/** The path of a report's record, or null when it cannot be read for any reason, a file error included, since what can be read is a hint that never fails the command that asks for it. */
function recordPath(evidence: Pick<EvidenceStore, 'pathOf'>, written: ReportWritten): string | null {
  try {
    return evidence.pathOf(written.report);
  } catch {
    return null;
  }
}

/**
 * What a person can read now of a run with no current report (R1 to R4 of
 * the decisions of a stopped run), or null. A run that worked again after
 * a report has that report alone, which is easier to read than the record:
 * its copy, or its record when no copy exists. With neither file the
 * answer is null. In an answer pass or a continuation, `status --json`
 * fails on the missing record too; in a reopened fix pass it works and
 * still gives the findings, which is a known limit, since the engine never
 * deletes a record and only a damaged store lacks one. A run that never
 * wrote a report has the findings on its record, once it has its ranking,
 * which a run that found nothing never gets. The decisions are recorded
 * together, one for each finding.
 */
export function readableNow(checkpoint: { readonly root: string; readonly evidence: Pick<EvidenceStore, 'pathOf'> }, state: RunState): ReadableNow | null {
  const review = state.review;
  if (review === null || review.report !== null) return null;
  const earlier = reportSetAside(review);
  if (earlier !== null) {
    const path = existingReportCopy(checkpoint.root, state) ?? recordPath(checkpoint.evidence, earlier);
    return path === null ? null : { kind: 'earlier-report', run: state.id, path };
  }
  return review.ranking === null ? null : { kind: 'findings', run: state.id, count: review.ranking.length, decided: review.decisions !== null };
}

/**
 * What a message about a run with no current report says after its own
 * words (R1 to R4 of the decisions of a stopped run), with the period that
 * ends them, or nothing for null: the path of the earlier report, which it
 * calls no more than that, since the run can hold answers and fixes that
 * came later; or how many findings the record holds, whether each has its
 * decision, and the command that gives them, with the fields of its
 * output. It names the run, so that it keeps its sense apart from the
 * message.
 */
export function readableNowWords(readable: ReadableNow | null): string {
  if (readable === null) return '';
  const run = shortRunId(readable.run);
  if (readable.kind === 'earlier-report') return `. Run ${run} wrote a report before it worked again, and that report can be read now: ${readable.path}`;
  const [each, they, them] = readable.count === 1 ? ['with its decision', 'it', 'it'] : ['each with its decision', 'they', 'them'];
  const [decisions, fields] = readable.decided ? [each, 'review.ranking and review.decisions'] : ['with no decision recorded', 'review.ranking'];
  return `. Run ${run} has ${counted(readable.count, 'finding', 'findings')}, ${decisions}, and ${they} can be read now: deep-review status --run ${run} --json gives ${them} in ${fields}. The status command changes nothing, and its output is not the report.`;
}

/** A run `report` passed over: its id, and why it has no report, in the words of `noReportWords`. */
export interface PassedOver {
  readonly run: string;
  readonly state: string;
}

/** The newest run of a worktree with no report: why it has none, and what can be read of it now, or null. */
export interface NewestRun extends PassedOver {
  readonly readable: ReadableNow | null;
}

/** What `report` chose: the run it shows, or null; the later runs it passed over, the latest first; and the newest run of the worktree, for a refusal when none has a report. */
export interface ReportChoice {
  readonly run: RunState | null;
  readonly passedOver: readonly PassedOver[];
  readonly newest: NewestRun | null;
}

/** The most `Not shown:` lines `report` prints before a line that counts the others. */
export const shownPassedOver = 3;

/** A run as the choice weighs it: its id, its last sequence, its state, or null for a run this engine cannot read, and why it has no report, in the words a `Not shown:` line gives. */
interface Weighed {
  readonly id: string;
  readonly lastSequence: number;
  readonly state: RunState | null;
  readonly words: string;
}

/** Choose the run `report` shows for `worktree`, the latest for which `shown` holds, a current report by default, logging a line for each run this engine cannot read, as every command that picks a run does. */
export function chooseReportRun(checkpoint: Checkpoint, worktree: string, log: (line: string) => void, shown: (run: RunState) => boolean = hasCurrentReport): ReportChoice {
  const weighed: Weighed[] = [];
  for (const listed of checkpoint.listRuns()) {
    if (isUnreadable(listed)) {
      log(passedOverLine(listed.id, listed.unreadable, checkpoint.engine));
      // A run whose worktree cannot be read may be this worktree's, so it is named rather than hidden.
      if (listed.worktree === null || sameDirectory(listed.worktree, worktree)) weighed.push({ id: listed.id, lastSequence: checkpoint.ledger.lastSequence(listed.id), state: null, words: `cannot be read by this engine (${checkpoint.engine}); an engine that declares its events can show it` });
    } else if (sameDirectory(listed.worktree, worktree)) {
      weighed.push({ id: listed.id, lastSequence: listed.lastSequence, state: listed, words: noReportWords(listed) });
    }
  }
  const ordered = latestFirst(weighed);
  const index = ordered.findIndex((entry) => entry.state !== null && shown(entry.state));
  const newest = ordered[0];
  const passed = (entry: Weighed): PassedOver => ({ run: entry.id, state: entry.words });
  return {
    run: index === -1 ? null : ordered[index]!.state,
    passedOver: index === -1 ? [] : ordered.slice(0, index).map(passed),
    newest: newest === undefined ? null : { ...passed(newest), readable: newest.state === null ? null : readableNow(checkpoint, newest.state) },
  };
}

/** The `Not shown:` lines `report` prints before the short form: at most `shownPassedOver`, the latest first, then one that counts the others, each cut at a word, since the reason of an abandon has no limit. */
export function notShownLines(passedOver: readonly PassedOver[]): string[] {
  const lines = passedOver.slice(0, shownPassedOver).map((entry) => `Not shown: run ${shortRunId(entry.run)}, a later run, ${entry.state}.`);
  const more = passedOver.length - shownPassedOver;
  return [...lines, ...(more > 0 ? [`Not shown: ${counted(more, 'more later run', 'more later runs')}; deep-review status --all lists them`] : [])].map((line) => cutAtWord(line, shortLineLimit));
}
