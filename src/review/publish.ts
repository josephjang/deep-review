/**
 * `deep-review publish` (R7, R8, R13, R14 of the review on the pull
 * request, "Publish" of its design; R5 to R7 of the review of a fix run):
 * post the review of a run of a pull request, a finished read-only run or
 * one continued into its fix pass as it stood when its read-only report
 * was written, as one review of that pull request, a comment, on the head
 * the run reviewed. The command takes the checkpoint's start lock only to
 * choose its run and take the run's lock, so no other command of the
 * repository waits on GitHub. Under the run's lock it settles a
 * publication a stop left open by the marker its body carries (TD5),
 * refuses what it cannot post truthfully, renders the review from the
 * run in the form the run recorded (pull-request-form.ts for `report`,
 * requests-form.ts for `requests`), records it before the post and records what
 * GitHub made after, or that GitHub refused it. A dry run makes every
 * read and check and prints what it would post, recording nothing.
 */
import { dirname } from 'node:path';
import type { Checkpoint } from '../checkpoint/checkpoint.ts';
import { recordedTextLengthV1, type PublishPosted, type PublishPostedV2, type PublishPrepared } from '../checkpoint/events.ts';
import type { RunState } from '../checkpoint/fold.ts';
import { minorSettingNames, postedPublicationOf, preparedVersion, publicationVersion, recordedMinorOf, recordedPolicyOf, type RecordedMinor, type RecordedMinorValue } from '../checkpoint/publish-fold.ts';
import { recordedFormOf, type RecordedForm } from '../checkpoint/settings-state.ts';
import { layerWords } from '../config/settings.ts';
import { GitHubCallError, refusingGitHub, type GitHubRefusal } from '../github/errors.ts';
import { accountAction, rateLimitOf, type Gh, type GhAnswer, type RateLimit } from '../github/gh.ts';
import { closedState, listPullRequestFiles, listReviewComments, listReviews, postReview, pullRequestLabel, readCurrentMergeBase, readPullRequest, reviewInput, type MadeReview, type NewReview, type PullRequestTarget } from '../github/pull-request.ts';
import { readViewer } from '../github/viewer.ts';
import { approvalOf, leftBySettingOf, type ApprovalDecision, type ApprovalOutcome, type LeftBySetting } from './approval.ts';
import { commitIdsOrNull } from '../scope/git.ts';
import { briefOf, cutAtWord } from './brief.ts';
import { PublicationOpenError, ReviewRefusedError } from './errors.ts';
import { recordedAnswerOf } from './explanation.ts';
import { acquireRunLock, acquireStartLock, type ReleaseLock } from './lock.ts';
import { counted } from './markdown.ts';
import { findingMarker, lastLineMarker, publicationMarker } from './markers.ts';
import { machineContextOf } from './public-text.ts';
import { pullRequestForm, type PullRequestForm } from './pull-request-form.ts';
import type { FindingPiece, WholeStepPiece } from './pull-request-fit.ts';
import { asksAtThePost, placeFindings, recordedValuesOf, type FindingPlacement, type PullRequestFormInput } from './pull-request-view.ts';
import { pullRequestWords } from './pull-request-words.ts';
import { chooseReportRun, noReportWords } from './report-choice.ts';
import { requestsForm, type RequestsCommentCut, type RequestsForm, type RequestsStep } from './requests-form.ts';
import { runIdOf } from './runs.ts';
import { hasCurrentReport } from './state.ts';
import { defaultPublishForm, reviewStates, type ApprovalReason, type ApprovingPolicy, type GitHubReviewState, type PublishForm } from './vocabulary.ts';

export interface PublishOptions {
  readonly checkpoint: Checkpoint;
  /** The worktree the command runs in: the run `report` would show is chosen among its runs, and git reads the run's commits there. */
  readonly worktree: string;
  /** The git common directory of the repository, which no posted text names (R11). */
  readonly gitCommon: string;
  /** The run to publish, by its id or the start of it; when absent, the newest run of the worktree whose review is finished (`hasFinishedReview`). */
  readonly runId?: string;
  /** Read, check and print what would be posted, and record nothing (R14). */
  readonly dryRun?: boolean;
  /** How `gh` runs for the run: from its recorded settings, else as pass 1 resolves them now; called only once a call of GitHub is needed, and a refusal it throws ends the command. */
  readonly gh: (run: RunState) => Gh;
  /** The entry of the engine, whose directory no posted text names (R11). */
  readonly engineEntry: string;
  /** The command's environment, whose secret values no posted text holds (R11). */
  readonly environment: NodeJS.ProcessEnv;
  /** The platform of the machine, which says where its root is; this process's by default. */
  readonly platform?: NodeJS.Platform;
  /** Where a line for each run passed over, each settle and each cut is written; stderr when absent. */
  readonly log?: (line: string) => void;
  /** Write the copy of the run's report again from the run as it is once the command ends, under the run's lock and however it ends, so "About this run" names the review (R6). */
  readonly refreshCopy?: (run: RunState) => void;
  /** Called after the publication is recorded and before the post; a test checks the locks there. */
  readonly beforePost?: () => void;
}

/**
 * What `publish` did: the run is posted, with the URL of its review and
 * how it came to be, posted by this command, settled from a publication
 * a stop left open, or posted before; or the lines of a dry run, the last
 * of them the URL of a review a settle would record.
 */
export type PublishOutcome =
  | { readonly kind: 'posted'; readonly runId: string; readonly url: string; readonly how: 'posted' | 'settled' | 'earlier'; readonly comments: number; readonly approvalLine: string | null }
  | { readonly kind: 'dry-run'; readonly runId: string; readonly lines: readonly string[] };

/** The pull request a run reviewed, as the calls of GitHub name it. */
const targetOf = (run: RunState): PullRequestTarget => {
  const { host, owner, repository, number } = run.scope!.pullRequest!;
  return { host, owner, repository, number };
};

/**
 * Whether a run's review is finished (R5 of the review of a fix run): it
 * has a current report, or it was continued into the fix pass, whose
 * read-only part ended with its report whatever its fix pass has done
 * since, blocked or stopped included.
 */
const hasFinishedReview = (run: RunState): boolean => hasCurrentReport(run) || (run.review?.continuedFrom ?? null) !== null;

/**
 * The run to publish: the one named by its id or the start of it, or the
 * run of the worktree whose review is finished and whose last event is the
 * latest, as `report` chooses the run with a current report (R7; R5 of the
 * review of a fix run).
 */
function chooseRun(options: PublishOptions, log: (line: string) => void): RunState {
  const { checkpoint, worktree } = options;
  if (options.runId !== undefined) return checkpoint.fold(runIdOf(checkpoint, options.runId));
  const choice = chooseReportRun(checkpoint, worktree, log, hasFinishedReview);
  if (choice.run !== null) return choice.run;
  if (choice.newest === null) throw new ReviewRefusedError(`no run of worktree ${worktree} has a report, so there is no review to post; deep-review status shows the run that is active`);
  throw new ReviewRefusedError(`no run of worktree ${worktree} has a report, so there is no review to post; the newest, run ${choice.newest.run}, ${choice.newest.state}; deep-review status --all lists the runs`);
}

/** The run, chosen under the start lock, with its own lock held and the start lock released, since the start lock would otherwise refuse every other command of the repository while GitHub answers. */
function lockedRun(options: PublishOptions, log: (line: string) => void): { readonly runId: string; readonly release: ReleaseLock } {
  const releaseStart = acquireStartLock(options.checkpoint.root);
  try {
    const run = chooseRun(options, log);
    return { runId: run.id, release: acquireRunLock(options.checkpoint.root, run.id) };
  } finally {
    releaseStart();
  }
}

/**
 * Publish a run (R7, R8, R13, R14): choose it and take its lock, then do
 * the steps of "Publish" in the design under that lock (`publishLocked`).
 * The copy of the run's report is written again before the run's lock is
 * released, however the command ends.
 */
export function publishRun(options: PublishOptions): PublishOutcome {
  const log = options.log ?? ((line: string): void => {
    process.stderr.write(`${line}\n`);
  });
  const { runId, release } = lockedRun(options, log);
  try {
    return publishLocked(options, runId, log);
  } finally {
    // A copy never fails the command, nor hides the refusal that ends it (TD6 of the brief of a run).
    try {
      options.refreshCopy?.(options.checkpoint.fold(runId));
    } catch (error) {
      log(`run ${runId}: could not write the copy of the report: ${error instanceof Error ? error.message : String(error)}`);
    }
    release();
  }
}

/** The comments of a review matched to their findings by the marker on their last line, each finding the publication put on a line once. */
function matchedComments(run: RunState, prepared: PublishPrepared, comments: readonly { readonly id: number; readonly url: string; readonly body: string }[]): PublishPosted['comments'] {
  const byMarker = new Map(prepared.places.filter((place) => place.place === 'line').map((place) => [findingMarker(run.id, place.finding), place.finding]));
  const matched = new Map<string, PublishPosted['comments'][number]>();
  for (const comment of comments) {
    const finding = byMarker.get(lastLineMarker(comment.body) ?? '');
    if (finding !== undefined && !matched.has(finding)) matched.set(finding, { finding, comment: { id: comment.id, url: comment.url } });
  }
  return [...matched.values()];
}

/** One of the five states of a review GitHub names, or null for a string that is none of them (R8 of the review that approves). */
const recordedState = (state: string): GitHubReviewState | null => ((reviewStates as readonly string[]).includes(state) ? (state as GitHubReviewState) : null);

/** What GitHub made of a publication: the review, and the comment of each finding, read from GitHub; for a publication of version 2, also the state of the review and the account that posted it. */
function postedOf(gh: Gh, run: RunState, prepared: PublishPrepared, review: MadeReview): PublishPosted {
  const posted = { marker: prepared.marker, review: { id: review.id, url: review.url }, comments: matchedComments(run, prepared, listReviewComments(gh, prepared.target, review.id)) };
  return publicationVersion(prepared) === 1 ? posted : ({ ...posted, state: recordedState(review.state), account: review.login } satisfies PublishPostedV2);
}

/** How a publication a stop left open settles: posted, as the review that carries its marker, or not found. */
type Settle = { readonly kind: 'posted'; readonly posted: PublishPosted; readonly state: string } | { readonly kind: 'not-found' };

/** Look for the review that carries the marker of the open publication `prepared` among the reviews of its pull request (TD5). */
function settleOf(gh: Gh, run: RunState, prepared: PublishPrepared): Settle {
  const review = listReviews(gh, prepared.target).find((listed) => lastLineMarker(listed.body) === prepared.marker);
  return review === undefined ? { kind: 'not-found' } : { kind: 'posted', posted: postedOf(gh, run, prepared, review), state: review.state };
}

/**
 * The line of the log when GitHub gave a review of a publication of
 * version 2 another state than its event asked for (R15 of the review
 * that approves), with the state GitHub gave as it gave it when it is
 * none of the five; none for a publication of version 1 or a state that
 * agrees. The post and the settle of a publication a stop left open both
 * log it.
 */
function stateDiffersLine(runId: string, prepared: PublishPrepared, posted: PublishPosted, given: string): string[] {
  if (!('event' in prepared) || !('state' in posted)) return [];
  const asked = prepared.event === 'APPROVE' ? 'APPROVED' : 'COMMENTED';
  return posted.state === asked ? [] : [`run ${runId}: the review asked for ${prepared.event} and GitHub gave it the state ${posted.state ?? `${given}, which is none of the five states of a review`}`];
}

/** The simple words of each reason of a comment, as the line `publish` prints before the URL gives them (R15 of the review that approves). */
const reasonWords: { readonly findings: Readonly<Record<ApprovingPolicy, string>> } & Readonly<Record<Exclude<ApprovalReason, 'findings'>, string>> = {
  'policy-never': 'the policy is never',
  findings: { clean: 'a finding is left to fix or to ask', 'minor-ok': 'a critical or major finding is left to fix or to ask', 'minor-ok-any-worst-case': 'a critical or major finding is left to fix or to ask' },
  'not-graded': 'the run has no grade of the risk',
  grade: 'the grade of the risk is above the limit of the policy',
  'worst-case': 'the worst case is above the limit of the policy',
  'policy-file': 'the change edits the repository\'s file, or does not name each path it excluded',
  continued: 'the run went on into its fix pass',
  'github-refused': 'GitHub refused the approval',
  'account-unknown': 'deep-review cannot name the account that posts',
  'own-pull-request': 'the account that posts opened the pull request',
};

/**
 * The line `publish` prints before the URL for a run with a policy other
 * than `never` (R15 of the review that approves), read from the record of
 * its posted publication, or null for any other run: an approval only when
 * GitHub recorded the state `APPROVED`; a publication that asked for an
 * approval and got another state, or none of the five, says so; a comment
 * gives its reasons.
 */
export function approvalLineOf(run: Pick<RunState, 'publications'>): string | null {
  const posted = postedPublicationOf(run);
  if (posted === null || !('approval' in posted.prepared)) return null;
  const { event, approval } = posted.prepared;
  const policy = approval.policy;
  if (policy === 'never') return null;
  if (event === 'COMMENT') return `The review is a comment. Reasons: ${approval.reasons.map((reason) => (reason === 'findings' ? reasonWords.findings[policy] : reasonWords[reason])).join('; ')}.`;
  const state = 'state' in posted.posted ? posted.posted.state : null;
  if (state !== 'APPROVED') return `The review asked for an approval, and GitHub gave it ${state === null ? 'a state that is none of the five states of a review' : `the state ${state}`}.`;
  const account = ('account' in posted.posted ? posted.posted.account : null) ?? approval.conditions.account?.login ?? 'an account GitHub did not name';
  return `The review is an approval. Policy: review.approval = ${approval.policy}, set by ${layerWords[approval.layer]}. Account: ${account}.`;
}

type ApprovalConditions = ApprovalDecision['conditions'];

/** Who recorded the origin a setting used, as the lines of an approval decision name it. */
const originSourceWords: Readonly<Record<LeftBySetting['source'], string>> = { decider: 'that deep-review', person: 'that a person', carried: 'that a person in an earlier run' };

/** A grade or a worst case the approval decision used, with the limit of the policy and the assessor's own when the grade is a person's. */
function limitData(value: string, entry: { readonly limit: string; readonly assessor?: string | null | undefined }): string {
  const assessor = 'assessor' in entry ? `; the assessment's ${entry.assessor ?? 'none'}, not used` : '';
  return `${value}, limit ${entry.limit}${assessor}`;
}

/**
 * The data of each condition the approval decision evaluated, as the dry
 * run and the log give it, by the condition, in the order of the
 * conditions: '' for one that records only whether it is true. Each takes
 * the entry of its own condition, so the compiler checks it against the
 * record, and a new condition must have its own.
 */
const conditionData: { readonly [K in keyof ApprovalConditions]: (entry: NonNullable<ApprovalConditions[K]>, author: string | null) => string } = {
  findings: (entry) => {
    const { findings, answers } = entry;
    const used = answers.map((given) => `${given.finding} option ${String(given.option + 1)}, which ${given.edits ? 'edits' : 'keeps'} the code`);
    // Version 2 of the approval decision names the findings a setting leaves (R15 of what a review asks).
    const left = leftBySettingOf(entry).map((given) => `${given.finding} by ${given.setting} = ${given.value}, set by ${layerWords[given.layer]}, with the origin ${originSourceWords[given.source]} recorded`);
    return `findings that prevent an approval: ${findings.length === 0 ? 'none' : findings.join(', ')}${used.length === 0 ? '' : `; answers used: ${used.join('; ')}`}${left.length === 0 ? '' : `; findings a setting leaves: ${left.join('; ')}`}`;
  },
  graded: ({ source }) => `grade from ${source === 'person' ? 'a person' : source === 'assessor' ? 'the assessment' : 'nobody'}`,
  grade: (entry) => limitData(entry.grade, entry),
  'worst-case': (entry) => limitData(entry.worstCase, entry),
  'policy-file': () => '',
  continuation: () => '',
  refusal: () => '',
  account: ({ login }) => (login === null ? 'no name' : `login ${login}`),
  author: (_entry, author) => `the pull request was opened by ${author ?? 'an account GitHub does not name'}`,
};

/** The line of a condition of `approval`, none when the decision did not evaluate it. */
function conditionLine<K extends keyof ApprovalConditions>(approval: ApprovalDecision, name: K): string[] {
  const entry = approval.conditions[name];
  if (entry === null) return [];
  const data = conditionData[name](entry, approval.author);
  return [`- ${name}: ${entry.holds ? 'true' : 'not true'}${data === '' ? '' : `; ${data}`}.`];
}

/**
 * The lines of an approval decision for a run with a policy other than
 * `never` (R15 of the review that approves), none for any other: what the
 * review is, with the policy, its layer and the account, then a line for
 * each condition the decision evaluated, whether it is true and the data
 * it used. A dry run prints them after its first line, and `publish`
 * writes them to the log when it posts.
 */
export function approvalDecisionLines(outcome: ApprovalOutcome | null): string[] {
  if (outcome === null || outcome.approval.policy === 'never') return [];
  const { approval, event } = outcome;
  const account = approval.conditions.account?.login ?? null;
  const head = `Approval decision: ${event === 'APPROVE' ? 'an approval' : 'a comment'}. Policy: review.approval = ${approval.policy}, set by ${layerWords[approval.layer]}.${account === null ? '' : ` Account: ${account}.`}`;
  const conditions = (Object.keys(conditionData) as (keyof ApprovalConditions)[]).flatMap((name) => conditionLine(approval, name));
  return [head, ...conditions];
}

/**
 * What to wait for a rate limit of GitHub, as a refusal says it, with
 * `paced`, what the account does that GitHub limits the pace of: `posts`
 * for a refused post, `makes requests` for a read.
 */
const waitWords = (limit: RateLimit, paced: 'posts' | 'makes requests'): string => (limit.kind === 'pace' ? `GitHub limits how fast an account ${paced}; wait ${limit.wait}` : `GitHub limits how many requests an account makes an hour; wait ${limit.wait}`);

/**
 * The error of a settle whose read of GitHub failed: a refusal when `gh`
 * is missing or has no account (R8), else the publication stays open and
 * the command exits 1, recording nothing.
 */
function settleFailure(error: unknown, run: RunState, prepared: PublishPrepared): unknown {
  if (!(error instanceof GitHubCallError)) return error;
  const kind = error.failure.kind;
  if (kind === 'missing' || kind === 'no-account') return new ReviewRefusedError(`${error.message}; the publication ${prepared.marker} of run ${run.id}, which a stop left open, stays open until publish can read the reviews of the pull request`);
  return new PublicationOpenError(`run ${run.id}: the publication ${prepared.marker}, which a stop left open, is not settled, since ${error.message}; nothing is recorded, and deep-review publish looks for its review again`);
}

/** What a refusal before the publication is prepared says was recorded: nothing, unless the settle recorded that the publication a stop left open was not found. */
const unrecordedWords = (settled: string | null): string => (settled === null ? 'nothing was posted or recorded' : `nothing was posted, and only that no review carries the publication ${settled}, which a stop left open, was recorded`);

/**
 * What a refusal of a call of GitHub before the publication is prepared
 * names (`refusingGitHub`, R8): the account that must read the pull
 * request, and what was recorded, `unrecorded`, which an error of the
 * call, exit 1, names too.
 */
const readRefusal = (target: PullRequestTarget, unrecorded: string): GitHubRefusal => ({ host: target.host, pullRequest: pullRequestLabel(target), recorded: unrecorded });

/**
 * The run as its review stands (R5, PD2, TD2 of the review of a fix run):
 * for a run continued into the fix pass, the fold of its events before the
 * continuation, which is a finished read-only run; any other run as it is.
 */
function reviewedOf(checkpoint: Checkpoint, run: RunState): RunState {
  const continuedFrom = run.review?.continuedFrom ?? null;
  return continuedFrom === null ? run : checkpoint.foldBefore(run.id, continuedFrom.sequence);
}

/**
 * Why a run cannot be posted, before any call of GitHub (R8), or null,
 * read from `reviewed`, the run as its review stands (`reviewedOf`): a
 * review with no current report; a run of another scope than a pull
 * request; a fix run that did not review first, which has a fix state and
 * was never continued (R7 of the review of a fix run); a run `--path`
 * narrowed, whose body could not say what the review left out (PD2); and
 * a run abandoned in its fix pass, which the ledger takes no publication
 * on.
 */
function whyNotPostable(run: RunState, reviewed: RunState): string | null {
  const review = reviewed.review;
  const scope = reviewed.scope;
  if (review === null || !hasCurrentReport(reviewed)) return `run ${run.id} has no current report, since it ${noReportWords(run)}; publish posts a finished run`;
  if (scope === null || scope.pullRequest === null) return `run ${run.id} reviewed no pull request, so there is none to post its review to; review the pull request with deep-review review --pr <number>`;
  const number = String(scope.pullRequest.number);
  if (review.fix !== null) return `run ${run.id} reviewed and fixed in one pass, as an engine before this one ran review --pr --fix, so it holds no review written for a reader of the pull request; review the pull request again with deep-review review --pr ${number}, with or without --fix`;
  if (scope.request.paths.length > 0) return `run ${run.id} reviewed only the paths --path named (${scope.request.paths.join(', ')}), so its review could not say what it left out of the pull request; review the whole pull request with deep-review review --pr ${number}`;
  if (run.status === 'abandoned') return `run ${run.id} was abandoned in its fix pass, and an abandoned run records nothing more, so its review cannot be recorded as posted; review the pull request again with deep-review review --pr ${number}`;
  return null;
}

/**
 * Read the pull request again and refuse one that is not open (PD9), a
 * head that is not the run's head, a base branch or a commit of the
 * comparison that GitHub no longer has, and a merge base that is not the
 * run's base (PD2): a run is posted only on the change it reviewed. A
 * refusal says what was recorded, `unrecorded`.
 */
function requireUnmoved(gh: Gh, run: RunState, unrecorded: string): { readonly changedFiles: number; readonly author: string | null } {
  const scope = run.scope!;
  const target = targetOf(run);
  const words = pullRequestLabel(target);
  const facts = refusingGitHub(() => readPullRequest(gh, target), readRefusal(target, unrecorded));
  if (facts.state !== 'open') throw new ReviewRefusedError(`${words} is ${closedState(facts)}, and deep-review posts to an open pull request only; ${unrecorded}`);
  if (facts.head !== scope.head) {
    throw new ReviewRefusedError(`the head of ${words} is ${facts.head} now, not ${scope.head}, the head run ${run.id} reviewed, and a run is posted only on the change it reviewed; check out the new head, such as with \`gh pr checkout ${String(target.number)}\`, and review it with deep-review review --pr ${String(target.number)}`);
  }
  const gone = `the base branch ${facts.baseRef} or a commit of its comparison with the head is no longer on GitHub; review the pull request again with deep-review review --pr ${String(target.number)}`;
  // Once the account has read the pull request, a 404 means a branch or a commit is gone, which no other account answers.
  const mergeBase = refusingGitHub(() => readCurrentMergeBase(gh, facts), { ...readRefusal(target, unrecorded), gone });
  if (mergeBase !== scope.base) {
    throw new ReviewRefusedError(`the merge base of ${words} with its base branch ${facts.baseRef} is ${mergeBase} now, not ${scope.base}, the base run ${run.id} reviewed from, and a run is posted only on the change it reviewed; review the pull request again with deep-review review --pr ${String(target.number)}`);
  }
  return { changedFiles: facts.changedFiles, author: facts.author };
}

/**
 * A piece of the body that leaves whole, as a dry run and the log name it (R9 of the review that always posts):
 * the English body's own names for its pieces, so the log and the body name a piece alike, and the floor, which the body never names.
 */
const wholeWords: Readonly<Record<WholeStepPiece, string>> = {
  ...pullRequestWords('en').wholePieces,
  floor: 'everything but the floor',
};

/** A piece taken from findings, named with their numbers, as a dry run and the log name it. */
function findingPieceWords(piece: FindingPiece, numbers: readonly number[]): string {
  const findings = `${numbers.length === 1 ? 'finding' : 'findings'} ${numbers.join(', ')}`;
  switch (piece) {
    case 'record':
      return `the recorded decision of ${findings}`;
    case 'left':
      return `${findings}, left as is`;
    case 'text':
      return `the text of ${findings}`;
    case 'line':
      return `the line of ${findings}`;
  }
}

/** What a comment of the form `report` left out, as a dry run and the log name it. */
const commentWords: Readonly<Record<PullRequestForm['leftOut']['comments'][number]['piece'], string>> = {
  record: 'its recorded decision',
  text: 'its text, so it posts its facts alone',
};

/** A piece of the body of the form `requests` that leaves whole, and one taken from a finding. */
type RequestsWholePiece = Exclude<RequestsStep, { readonly finding: string }>['piece'];
type RequestsTakenPiece = Extract<RequestsStep, { readonly finding: string }>['piece'];

/** The pieces of the form `requests` that leave whole, as a dry run and the log name them (R16 of the review that gives requests). */
const requestsWholeWords = {
  looks: 'the places to look',
  shortest: 'everything but the shortest form',
} as const satisfies Readonly<Record<RequestsWholePiece, string>>;

/** What each of the last 3 forms of a comment of the form `requests` left out, as a dry run and the log name it. */
const requestsCommentWords: Readonly<Record<RequestsCommentCut, string>> = {
  unconfirmed: 'what is not confirmed',
  problem: 'its problem and what is not confirmed',
  text: 'its text, so it has only its fixed lines',
};

/** The review of a run in one of the 2 forms, with the name of the form: its body, its comments and its places, which `publish` posts and records alike, and what it left out, which each form names in its own pieces (R2, R16 of the review that gives requests). */
export type FormOfReview = { readonly form: 'report'; readonly review: PullRequestForm } | { readonly form: 'requests'; readonly review: RequestsForm };

/** The review of `input` in `form`, whose places `input` holds. */
export const formOfReview = (form: PublishForm, input: PullRequestFormInput): FormOfReview => (form === 'requests' ? { form, review: requestsForm(input) } : { form, review: pullRequestForm(input) });

/**
 * What the form left out of the body, in the order it left (R9 of the
 * review that always posts): each run of steps of one piece as one item,
 * with the numbers of the findings it took that piece from, in the order
 * taken; `nothing` for a body with nothing left out. `whole` names a piece
 * that leaves whole, and `taken` one taken from the findings with `numbers`.
 */
function bodyLeftOutWords<Whole extends string, Taken extends string>(run: RunState, steps: readonly ({ readonly piece: Whole } | { readonly piece: Taken; readonly finding: string })[], whole: Readonly<Record<Whole, string>>, taken: (piece: Taken, numbers: readonly number[]) => string): string {
  const numbers = briefOf(run).numbers;
  const items: ({ readonly whole: Whole } | { readonly piece: Taken; readonly findings: number[] })[] = [];
  for (const step of steps) {
    if (!('finding' in step)) {
      items.push({ whole: step.piece });
      continue;
    }
    const last = items.at(-1);
    const number = numbers.get(step.finding) ?? 0;
    if (last !== undefined && 'piece' in last && last.piece === step.piece) last.findings.push(number);
    else items.push({ piece: step.piece, findings: [number] });
  }
  if (items.length === 0) return 'nothing';
  return items.map((item) => ('whole' in item ? whole[item.whole] : taken(item.piece, item.findings))).join(', then ');
}

/** What the form left out to fit, as lines of a dry run and of the log: the body's, then each comment that lost a piece (R9 of the review that always posts). */
function leftOutLines(run: RunState, { form, review }: FormOfReview): string[] {
  const numbers = briefOf(run).numbers;
  const body = form === 'report'
    ? bodyLeftOutWords(run, review.leftOut.body, wholeWords, findingPieceWords)
    : bodyLeftOutWords<RequestsWholePiece, RequestsTakenPiece>(run, review.leftOut.body, requestsWholeWords, (_piece, findings) => findingPieceWords('text', findings));
  const comments = form === 'report'
    ? review.leftOut.comments.map(({ finding, piece }) => ({ finding, words: commentWords[piece] }))
    : review.leftOut.comments.map(({ finding, piece }) => ({ finding, words: requestsCommentWords[piece] }));
  return [
    `Left out of the body to fit: ${body}.`,
    ...comments.map(({ finding, words }) => `Left out of the comment of finding ${String(numbers.get(finding) ?? '?')} (${finding}) to fit: ${words}.`),
  ];
}

/**
 * Where a finding goes, as a dry run names it. With the form `requests`,
 * the setting of the minor findings gave the place `not-in-the-review` only
 * to a finding that the review asks about (`asks`), and a finding of the
 * reason `left` is in the body since a person brought it back or since the
 * change accepts its result (R9, R18 of the review that gives requests).
 */
function placeWords(placement: FindingPlacement, form: PublishForm, asks: boolean, setting: () => string): string {
  const location = placement.location === null ? '' : `${placement.location.path}:${String(placement.location.line)}`;
  if (form === 'requests' && placement.place === 'not-in-the-review' && !asks) return 'not in the review, because the review asks nothing about it';
  // A place a setting of the minor findings gave reads by the setting, not by the reason the diff gives (R11 of the minor findings in the posted review).
  if (placement.place === 'minor-list') return `in the list of the minor findings, because ${setting()}`;
  if (placement.place === 'not-in-the-review') return `not in the review, because ${setting()}`;
  switch (placement.reason) {
    case 'on-the-diff':
      return `a comment on ${location}${placement.diff === 'context' ? ', a line the pull request does not change' : ''}`;
    case 'left': {
      const why = form === 'report' ? 'left as is' : asks ? 'because a person brought it back' : 'because the change accepts its result';
      return `in the body, ${why}${location === '' ? '' : ` (${location})`}`;
    }
    case 'outside-the-diff':
      return `in the body, since its line is not on the new side of the diff (${location})`;
    case 'no-patch':
      return `in the body, since GitHub shows no diff of its file (${location})`;
    case 'no-place':
      return 'in the body, since it has no place in the repository';
  }
}

/** The form of the review that the run recorded, with its layer, as a dry run and the log name it (R18 of the review that gives requests); none for a run that recorded none. */
const formLines = (recorded: RecordedForm | null): string[] => (recorded === null ? [] : [`The form of the review: publish.form = ${recorded.value}, set by ${layerWords[recorded.layer]}.`]);

/** The layer of a recorded setting of the minor findings, in parentheses, naming the general setting when it gave the value (R11, R16 of the minor findings in the posted review). */
const minorLayerWords = (recorded: RecordedMinorValue): string => (recorded.general ? `(set by ${minorSettingNames.all} in ${layerWords[recorded.layer]})` : `(${layerWords[recorded.layer]})`);

/** The setting that gave a minor finding its place, with its recorded value and layer: the setting of its decision (R11 of the minor findings in the posted review). */
function minorSettingWords(run: RunState, minor: RecordedMinor | null, finding: string): string {
  const decision = run.review!.decisions?.find((entry) => entry.id === finding)?.decision;
  if (minor === null || (decision !== 'fix' && decision !== 'ask')) throw new Error(`Run ${run.id} gives finding ${finding} a place of the settings of the minor findings with no recorded setting for its decision`);
  return `${minorSettingNames[decision]} is ${minor[decision].value} ${minorLayerWords(minor[decision])}`;
}

/** What a dry run prints (R14): what it would post, where each finding goes and why, what was left out to fit, and the body and each comment in full; `minor` is the record of the settings of the minor findings, which names the setting of a place they gave. */
export function dryRunLines(run: RunState, placements: readonly FindingPlacement[], made: FormOfReview, notes: readonly string[], approval: ApprovalOutcome | null = null, minor: RecordedMinor | null = null): string[] {
  const scope = run.scope!;
  const { form, review } = made;
  const numbers = briefOf(run).numbers;
  // `publish` renders the recorded form, and the replay of the decider renders `report` for each run, so a text in another form than the recorded one says so.
  const recorded = recordedFormOf(run.review!);
  const numbered = (finding: string): string => `${String(numbers.get(finding) ?? '?')} (${finding})`;
  return [
    `Dry run: run ${run.id} would post one review to ${scope.pullRequest!.url}, on its head ${scope.head}; nothing is posted or recorded.`,
    ...approvalDecisionLines(approval),
    ...notes,
    ...formLines(recorded),
    ...(recorded === null || recorded.value === form ? [] : [`The text below has the form ${form}, and the run would post the form ${recorded.value}.`]),
    'Where each finding goes:',
    ...(placements.length === 0 ? ['- no finding'] : placements.map((placement) => `- ${numbered(placement.finding)}: ${placeWords(placement, form, asksAtThePost(run.review!, placement.finding), () => minorSettingWords(run, minor, placement.finding))}`)),
    ...leftOutLines(run, made),
    `Secrets replaced by the cleaning: ${String(review.secrets)}.`,
    '',
    `--- The body of the review, ${counted(review.body.length, 'character', 'characters')} ---`,
    review.body,
    '--- The end of the body ---',
    ...review.comments.flatMap((comment) => [
      '',
      `--- The comment of finding ${numbered(comment.finding)} on ${comment.path}:${String(comment.line)}, ${counted(comment.body.length, 'character', 'characters')} ---`,
      comment.body,
      '--- The end of the comment ---',
    ]),
  ];
}

/**
 * The line of the log of the settings of the minor findings, when one of
 * the 2 recorded values is not `individual`: the 2 values with their
 * layers, and the count of the findings with each of the 2 places they
 * give (R11 of the minor findings in the posted review). None otherwise.
 * With the form `requests`, a finding that the review asks nothing about is
 * not in the review for that reason, so the count leaves it out.
 */
function minorLogLines(run: RunState, minor: RecordedMinor | null, form: PublishForm, placements: readonly FindingPlacement[]): string[] {
  if (minor === null || (minor.fix.value === 'individual' && minor.ask.value === 'individual')) return [];
  const count = (place: FindingPlacement['place']): string => String(placements.filter((placement) => placement.place === place && (form === 'report' || asksAtThePost(run.review!, placement.finding))).length);
  const setting = (decision: 'fix' | 'ask'): string => `${minorSettingNames[decision]} = ${minor[decision].value} ${minorLayerWords(minor[decision])}`;
  return [`the settings of the minor findings: ${setting('fix')}, ${setting('ask')}; findings in the list of the minor findings: ${count('minor-list')}; findings not in the review: ${count('not-in-the-review')}`];
}

/** GitHub's message as the ledger records it: its own words, or that it gave none. */
const recordedMessage = (failure: GhAnswer): string => cutAtWord(failure.message ?? `GitHub gave no message with its ${String(failure.status)}`, recordedTextLengthV1);

/**
 * What to do about a post GitHub refused, by its status ("Publish" step
 * 8 of the design): for a 403 or a 429, wait as `retry-after` says when
 * it carries it, else until `x-ratelimit-reset` when
 * `x-ratelimit-remaining` says no request is left; give `gh` an account
 * for a 401 or a 404; for a 403 with no wait and requests left, the
 * account or the token cannot write; for a 422 and any other, answer
 * GitHub's message.
 */
function refusedAction(failure: GhAnswer, target: PullRequestTarget): string {
  const limit = failure.status === 403 || failure.status === 429 ? rateLimitOf(failure.headers) : null;
  if (limit !== null) return `${waitWords(limit, 'posts')} and run deep-review publish again`;
  if (failure.status === 401 || failure.status === 404) return `${accountAction(target.host)} with an account that can write to ${pullRequestLabel(target)}, and run deep-review publish again`;
  if (failure.status === 403) return `the account or the token that gh uses cannot write to ${pullRequestLabel(target)}, as the token of a workflow on a pull request from a fork cannot; post with an account or a token that can write to its pull requests`;
  return 'answer what GitHub says, and run deep-review publish again';
}

/**
 * The steps of "Publish" in the design, under the run's lock: settle a
 * publication a stop left open, give a posted run's URL, refuse what
 * cannot be posted, read the pull request again, place, render, clean and
 * fit the review, print it for a dry run, else record it, post it, and
 * record what GitHub made or that it refused it.
 */
function publishLocked(options: PublishOptions, runId: string, log: (line: string) => void): PublishOutcome {
  const { checkpoint } = options;
  const dryRun = options.dryRun === true;
  // Folded again under the run's lock, as every writer does: another command may have posted it since it was chosen.
  let run = checkpoint.fold(runId);
  let gh: Gh | null = null;
  const ghOf = (): Gh => (gh ??= options.gh(run));
  const notes: string[] = [];
  // The marker of a publication a stop left open that this command recorded as not found, which a later refusal names.
  let settled: string | null = null;

  // 1. A publication a stop left open is settled by its marker before anything else (TD5).
  const open = run.publications.at(-1);
  if (open?.status === 'prepared') {
    const { prepared } = open;
    let settle: Settle;
    try {
      settle = settleOf(ghOf(), run, prepared);
    } catch (error) {
      throw settleFailure(error, run, prepared);
    }
    if (settle.kind === 'posted') {
      const { url } = settle.posted.review;
      const line = `run ${run.id}: the publication ${prepared.marker}, which a stop left open, is on the pull request as ${url}`;
      if (dryRun) return { kind: 'dry-run', runId: run.id, lines: [`${line}; the next deep-review publish records it as posted, with ${counted(settle.posted.comments.length, 'comment', 'comments')}, and posts nothing.`, url] };
      run = checkpoint.append(run.id, run.lastSequence, [{ kind: 'publish.posted', version: publicationVersion(prepared), payload: settle.posted }]);
      log(`${line}; it is recorded as posted`);
      for (const differs of stateDiffersLine(run.id, prepared, settle.posted, settle.state)) log(differs);
      return { kind: 'posted', runId: run.id, url, how: 'settled', comments: settle.posted.comments.length, approvalLine: approvalLineOf(run) };
    }
    const line = `run ${run.id}: no review of the pull request carries the marker of the publication ${prepared.marker}, which a stop left open`;
    if (dryRun) notes.push(`${line}; the next deep-review publish records it as not found and posts the review below.`);
    else {
      run = checkpoint.append(run.id, run.lastSequence, [{ kind: 'publish.dropped', version: 1, payload: { marker: prepared.marker, reason: 'not-found' } }]);
      settled = prepared.marker;
      log(`${line}; it is recorded as not found, and the review is posted now`);
    }
  }

  // 2. A run is posted at most once (R7).
  const earlier = run.publications.find((publication) => publication.status === 'posted');
  if (earlier?.status === 'posted') return { kind: 'posted', runId: run.id, url: earlier.posted.review.url, how: 'earlier', comments: earlier.posted.comments.length, approvalLine: approvalLineOf(run) };

  // 3. What cannot be posted truthfully is refused, first without GitHub, then against the pull request as it is now (R8, PD2), all read from the run as its review stands: a run continued into the fix pass as it stood before the continuation (R5 of the review of a fix run).
  const reviewed = reviewedOf(checkpoint, run);
  const why = whyNotPostable(run, reviewed);
  if (why !== null) throw new ReviewRefusedError(why);
  const target = targetOf(reviewed);
  const unrecorded = unrecordedWords(settled);
  const { changedFiles, author } = requireUnmoved(ghOf(), reviewed, unrecorded);

  // 4. Place, render, clean and fit (R9 to R12; R1 of the review that always posts): a review that does not fit leaves out what the order of what it is worth takes, and is posted. The publication is the whole run's, whose events come after the fix pass.
  const scope = reviewed.scope!;
  const files = refusingGitHub(() => listPullRequestFiles(ghOf(), { ...target, changedFiles }), readRefusal(target, unrecorded));
  // The values of the settings of the minor findings that the run recorded, `individual` for each in a run that recorded none (R2, R12 of the minor findings in the posted review).
  const minor = recordedMinorOf(reviewed.review!);
  // The form that the run recorded, and `report` for a run that recorded none (R1, R19 of the review that gives requests).
  const recordedForm = recordedFormOf(reviewed.review!);
  const form = recordedForm?.value ?? defaultPublishForm;
  const placements = placeFindings(reviewed.review!, files, recordedValuesOf(reviewed.review!), form);
  // A dry run prints this line among its own.
  for (const line of dryRun ? [] : formLines(recordedForm)) log(`run ${run.id}: ${line}`);
  for (const line of minorLogLines(reviewed, minor, form, placements)) log(`run ${run.id}: ${line}`);
  // The commits a source of the core's reason names, which the body links by their full ids (TD4 of the core of the change on the pull request); a history git cannot read names them as code, and posts all the same, as the log says.
  const commits = commitIdsOrNull(options.worktree, scope.base, scope.head, (reason) => {
    log(`run ${run.id}: could not read the commits of the change, so the review names each commit of the core's reason as code with no link: ${reason}`);
  });

  // The approval decision of a run that records a policy (R3 to R8 of the review that approves), which reads the posting account only once each other condition is true; a dry run reads it too (TD9).
  const policy = recordedPolicyOf(run.review!);
  const readAccount = (): string | null => {
    const read = refusingGitHub(() => readViewer(ghOf(), target.host), readRefusal(target, unrecorded));
    if (read.kind === 'named') return read.login;
    if (read.kind === 'rate-limited') throw new ReviewRefusedError(`reading the account that posts: ${read.detail}; ${waitWords(read.limit, 'makes requests')} and run deep-review publish again; ${unrecorded}`);
    log(`run ${run.id}: deep-review cannot name the account that posts, so the review is a comment: ${read.detail}`);
    return null;
  };
  // `reviewed` gives the review and the scope, which no event of a publication changes; `run`, as it is at each decision, gives the publications and the continuation.
  const decide = (): ApprovalOutcome | null => (policy === null ? null : approvalOf({ reviewed, run, policy, author, readAccount }));
  const formOf = (serial: number, approval: ApprovalOutcome | null): FormOfReview => formOfReview(form, {
    state: reviewed,
    fixPass: run.review!.continuedFrom === null ? 'to-come' : 'continued',
    answer: reviewed.explanation === null ? null : recordedAnswerOf(reviewed.explanation, checkpoint.evidence, reviewed.review!),
    places: placements,
    machine: machineContextOf({ worktree: run.worktree, checkpoint: checkpoint.root, gitCommon: options.gitCommon, engine: dirname(options.engineEntry), workers: run.workers, environment: options.environment, platform: options.platform ?? process.platform }),
    engine: checkpoint.engine,
    serial,
    commits,
    approval,
  });
  const decided = decide();

  // 5. A dry run ends with what it would post (R14).
  if (dryRun) return { kind: 'dry-run', runId: run.id, lines: dryRunLines(reviewed, placements, formOf(run.publications.length + 1, decided), notes, decided, minor) };

  /**
   * 6 to 8: form the review of `decision` with the next serial of the run
   * as it is now, record its publication with what is posted frozen,
   * before the post (R13, principle 2), at version 2 with its event and
   * its approval decision in a run that records a policy; post it with its
   * event; and record what GitHub made, or that GitHub refused it, which
   * the caller answers.
   */
  const prepareAndPost = (decision: ApprovalOutcome | null): { readonly kind: 'posted'; readonly url: string; readonly comments: number } | { readonly kind: 'refused'; readonly failure: GhAnswer; readonly prepared: PublishPrepared } => {
    const serial = run.publications.length + 1;
    const formed = formOf(serial, decision);
    const rendered = formed.review;
    for (const line of approvalDecisionLines(decision)) log(`run ${run.id}: ${line}`);
    if (rendered.leftOut.body.length > 0 || rendered.leftOut.comments.length > 0) log(`run ${run.id}: the review leaves out pieces to fit the length GitHub takes, as the notice at its top says. ${leftOutLines(reviewed, formed).join(' ')}`);
    const event = decision?.event ?? 'COMMENT';
    const review: NewReview = { commit: scope.head, event, body: rendered.body, comments: rendered.comments.map(({ path, line, body }) => ({ path, line, body })) };
    const base = {
      marker: publicationMarker(run.id, serial),
      target,
      commit: scope.head,
      payload: checkpoint.evidence.put(JSON.stringify(reviewInput(review))),
      places: rendered.places.map(({ finding, place, reason }) => ({ finding, place, reason })),
      secrets: rendered.secrets,
    };
    // The run gives the version of the record (preparedVersion), and the ledger checks the places and the approval decision against the schema of that version.
    // The form of the review, only in a run that records it (R17 of the review that gives requests).
    const prepared = (decision === null ? base : { ...base, event, approval: decision.approval, ...(recordedForm === null ? {} : { form }) }) as PublishPrepared;
    run = checkpoint.append(run.id, run.lastSequence, [{ kind: 'publish.prepared', version: preparedVersion(run.review!, prepared), payload: prepared }]);
    options.beforePost?.();

    // 7. One post, with the event the decision gave: a comment, or an approval.
    let made: MadeReview;
    try {
      made = postReview(ghOf(), target, review);
    } catch (error) {
      if (!(error instanceof GitHubCallError)) throw error;
      const { failure } = error;
      // 8. GitHub refused it, so nothing was posted, and the run can prepare another.
      if (failure.kind === 'answer' && failure.status >= 400 && failure.status < 500) {
        run = checkpoint.append(run.id, run.lastSequence, [{ kind: 'publish.dropped', version: 1, payload: { marker: prepared.marker, reason: 'refused', status: failure.status, message: recordedMessage(failure) } }]);
        return { kind: 'refused', failure, prepared };
      }
      // gh made no request, so nothing was posted; the next publish finds no review with the marker and posts.
      if (failure.kind === 'missing' || failure.kind === 'no-account') throw new ReviewRefusedError(`${error.message}; the publication ${prepared.marker} stays open, and deep-review publish looks for its review before it posts again`);
      throw new PublicationOpenError(`${error.message}; GitHub may have made the review or not, so the publication ${prepared.marker} stays open, and deep-review publish looks for the review by its marker before it posts again`);
    }

    // 8. What GitHub made: the review, and each comment matched to its finding by its marker.
    let posted: PublishPosted;
    try {
      posted = postedOf(ghOf(), run, prepared, made);
    } catch (error) {
      if (!(error instanceof GitHubCallError)) throw error;
      throw new PublicationOpenError(`run ${run.id}: the review is posted as ${made.url}, but ${error.message}; the publication ${prepared.marker} stays open, and deep-review publish records it from its marker`);
    }
    run = checkpoint.append(run.id, run.lastSequence, [{ kind: 'publish.posted', version: publicationVersion(prepared), payload: posted }]);
    if (posted.comments.length !== rendered.comments.length) log(`run ${run.id}: the review has ${counted(posted.comments.length, 'comment', 'comments')} that carry the marker of a finding, of the ${String(rendered.comments.length)} posted`);
    for (const differs of stateDiffersLine(run.id, prepared, posted, made.state)) log(differs);
    return { kind: 'posted', url: made.url, comments: posted.comments.length };
  };

  let attempt = prepareAndPost(decided);
  // A refused approval (R12, TD4 of the review that approves): with 422, the review is decided again from the record, which now holds the refusal, and tried as a comment with the next serial, which GitHub may refuse too.
  if (attempt.kind === 'refused' && decided?.event === 'APPROVE' && attempt.failure.status === 422) {
    log(`run ${run.id}: GitHub refused the approval of ${pullRequestLabel(target)} with 422${attempt.failure.message === null ? '' : `: ${attempt.failure.message}`}; the publication ${attempt.prepared.marker} is recorded as not posted, and the review is decided again and tried as a comment`);
    attempt = prepareAndPost(decide());
  }
  if (attempt.kind === 'refused') {
    const { failure, prepared } = attempt;
    throw new ReviewRefusedError(`GitHub refused the review of ${pullRequestLabel(target)} with ${String(failure.status)}${failure.message === null ? '' : `: ${failure.message}`}; nothing was posted, and the publication ${prepared.marker} is recorded as not posted; ${refusedAction(failure, target)}`);
  }
  return { kind: 'posted', runId: run.id, url: attempt.url, how: 'posted', comments: attempt.comments, approvalLine: approvalLineOf(run) };
}
