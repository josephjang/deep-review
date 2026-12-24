/**
 * The contract test of resumable runs (R1, R2 of resumable runs): run a
 * fix run on the fakes through the command line, stop the engine at a
 * point of its work in one of four ways, run the same command again, and
 * check the five parts of the contract against the same run with no stop.
 * `npm run test:contract` (test/review/resumable-runs.contract.ts) runs a fixed set of points, and
 * `npm run resume-test` (scripts/resume-test.ts) runs each one.
 *
 * The run holds each case a way needs: the first attempt of the finder
 * RIPPLE fails, so a stop can meet a unit at its last attempt; the fixer
 * of c1 leaves a line that the lint check removes in the checks after the
 * fixes, as a formatter does, before the check marks its start; the fixer
 * of c1 names a document its edit made stale, which the documentation
 * step writes, so a stop can meet the step with a revision; and the
 * change has a file no finding names, src/c.ts, which a person edits at
 * one point while the engine is down. The scenario of the base adds a
 * typecheck that fails before the fixes, after them and on the base, so
 * the phase `base-checks` makes a worktree of the base, runs build and
 * typecheck there and removes it, and the repair compares the failures
 * (R11 of the facts before a merge). The scenario of a pull request is a
 * read-only run of `review --pr`, whose change the stand-in for `gh` gives
 * at its first command, and which ends with the writer's explanation (R18,
 * "A stop" of the design of the review on the pull request); `publish`
 * then posts it, and the stand-in stops it after it records the
 * publication and before the post, or after the post and before its
 * record (R13). The scenario of a fix run of a pull request is
 * `review --pr --fix`, which reviews the pull request as a read-only run,
 * writes its read-only report and continues the same run into the fix
 * pass; a later `review --pr --fix` reads the pull request again from the
 * stand-in to continue a run that a stop left with its read-only report
 * (R1, R4 of the review of a fix run).
 */
import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { RunState } from '../../src/checkpoint/fold.ts';
import { reviewValueOf } from '../../src/checkpoint/value-state.ts';
import { operatorConfigPath } from '../../src/config/files.ts';
import { baseLockReason } from '../../src/review/checks/base.ts';
import { withoutVariables } from '../../src/runtime/environment.ts';
import { checkpointScratchKey } from '../../src/runtime/scratch.ts';
import { checkKinds, repairUnitKey } from '../../src/review/vocabulary.ts';
import { lastLineMarker } from '../../src/review/markers.ts';
import { storePath } from '../../src/related/store.ts';
import { relatedLockReason, treesDirectory } from '../../src/related/trees.ts';
import { fakeGh, fakeGhCalls, fakeGhHeld, writeFakeGhScript, type FakeGhStep } from './fake-gh.ts';
import { deciderAnswer, fixerAnswer, type Script } from './fake-runtime.ts';
import { fixedA, fixedB, reviewScript } from './fix-pass-fixture.ts';
import { git } from './git.ts';
import { baseEnvironment, fakeClaude, isAlive, sleep } from './launcher.ts';
import { writeRemotesConfig } from './related.ts';
import { commitAll, createRepository, write } from './repository.ts';
import { cliEntry, fakeCheckCommand, ReviewSandbox } from './review-sandbox.ts';

/** The preload that stops the engine (TD1 of resumable runs). */
export const stopPreload = resolve(import.meta.dirname, 'stop-preload.ts');

/**
 * How the test stops the engine: a handled signal, a hard kill of the
 * engine alone, a hard kill of its process tree, or a kill of the held
 * child with a kill mark and of the engine alone at its next step after it
 * recorded the child's end, the order of run 8dbe23ad (R2).
 */
export const stopWays = ['signal', 'kill', 'tree', 'child'] as const;
export type StopWay = (typeof stopWays)[number];

/** The ways that apply at a point between two appends: no child of that step runs yet, so none is killed first. */
export const appendWays: readonly StopWay[] = ['signal', 'kill', 'tree'];

/**
 * A point of the work: a step of the review by its name, as stop-preload.ts
 * names it (an append after it is written, `before` and an append's name
 * before it is written, or a git call that makes or removes a worktree of
 * the base, before or after it), a child while it runs by the name and
 * count of its start (`child <name>#<n>`, as the fakes count their
 * starts), `commit` before or after it moves the branch, or `publish`
 * before or after its post, where the stand-in for `gh` ends it.
 */
export type Point =
  | { readonly kind: 'append'; readonly name: string }
  | { readonly kind: 'child'; readonly name: string; readonly hold: string }
  | { readonly kind: 'commit'; readonly name: 'update-ref before' | 'update-ref after' }
  | { readonly kind: 'publish'; readonly name: 'post before' | 'post after' };

/** The point a name gives: `child <hold>`, `update-ref before` or `update-ref after`, `post before` or `post after`, else an append. */
export function pointOf(name: string): Point {
  if (name.startsWith('child ')) return { kind: 'child', name, hold: name.slice('child '.length) };
  if (name === 'update-ref before' || name === 'update-ref after') return { kind: 'commit', name };
  if (name === 'post before' || name === 'post after') return { kind: 'publish', name };
  return { kind: 'append', name };
}

/** The way that applies at a point of `publish`: the stand-in for `gh` ends the engine with SIGKILL, as a kill of the engine alone does. */
const publishWays: readonly StopWay[] = ['kill'];

/** The ways that apply at a point. */
export const waysAt = (point: Point): readonly StopWay[] => (point.kind === 'child' ? stopWays : point.kind === 'publish' ? publishWays : appendWays);

/** The parts of the contract (R1, R2), in the order the design numbers them. */
export const contractParts = ['exit', 'launches', 'nothing false', 'report', 'no orphan'] as const;
export type ContractPart = (typeof contractParts)[number];

/** The point while a fixer runs at which a person edits src/c.ts after the stop and before the next command (W8). */
export const personEditPoint = 'child fixer fixes:c1-1#1';

/** The file of the change no finding names, which the person edits, and what the person writes there. */
export const personFile = 'src/c.ts';
const personFileText = 'export const c = 1;\n';
const personEdit = 'export const c = 2; // a person\'s edit\n';

/** The line c1's fixer leaves and the lint check removes, as a formatter does. */
const unformatted = '// unformatted\n';

/** The document c1's fixer names as stale, and what the documentation step writes there. */
const documentFile = 'docs/parse.md';
const documentText = 'parse returns 0 for a null text\n';

/** Which files each source of a revision may hold: what its fake writes. */
const allowedFiles: Readonly<Record<string, readonly string[]>> = {
  'c1-1': ['src/a.ts'],
  'c2-1': ['src/b.ts'],
  'check lint': ['src/a.ts'],
  documentation: [documentFile],
};

/** The script of the fakes: the review of fix-pass-fixture.ts, RIPPLE failing once, a fixer for each cluster, and the documentation step bringing the document c1's fixer names in line. */
export const contractScript: Script = {
  ...reviewScript,
  'finder-RIPPLE': [{ exit: 1 }, {}],
  'fixer:fixes:c1-1': { edits: [{ writes: { 'src/a.ts': `${fixedA}${unformatted}` }, snapshot: 0 }], output: fixerAnswer([{ files: ['src/a.ts'] }], [{ file: documentFile, what: 'parse throws on a null text' }]) },
  'fixer:fixes:c2-1': { edits: [{ writes: { 'src/b.ts': fixedB }, snapshot: 0 }], output: fixerAnswer([{ files: ['src/b.ts'] }]) },
  documentation: { edits: [{ writes: { [documentFile]: documentText }, snapshot: 0 }], output: fixerAnswer([{ files: [documentFile], subject: 'docs: Say parse returns 0 for a null' }, { status: 'already-applied' }]) },
};

/** The rules of the stand-in checks: lint removes the line c1's fixer leaves, and every check passes. */
export const contractChecks = { lint: { replace: { 'src/a.ts': { from: unformatted, to: '' } } } };

/**
 * An earlier run of the same pull request (R22 of what a review asks): the
 * script of its fakes, run to its report before the run of the contract,
 * and when a person records the origin `existing` of its finding 1: before
 * the run of the contract starts, so that run carries it, or after the
 * stop and before the command that resumes the run, so the run recorded
 * its earlier judgments with no entry before the person did.
 */
export interface EarlierRun {
  readonly script: Script;
  readonly judged: 'before' | 'at-stop';
}

/** A run of the contract: the script of the fakes and the rules of the stand-in checks, whether it is a run of a pull request rather than a fix run of the last commit, and for a run of a pull request whether the command gives `--fix`, the policy of its review it sets with `--set review.approval`, when it sets one, and the earlier run of the pull request, when it has one. */
export interface Scenario {
  readonly name: string;
  readonly script: Script;
  readonly checks: Readonly<Record<string, unknown>>;
  readonly pullRequest?: boolean;
  readonly fix?: boolean;
  readonly approval?: 'clean';
  readonly earlier?: EarlierRun;
  readonly related?: RelatedScenario;
}

/**
 * A scenario with a permitted list (R10, R17 of a review that reads related
 * repositories): the base records the list in the file of the repository,
 * the message of the change names the related repository, and its remote
 * is a local repository that the global configuration of git of every
 * command maps the address of its host to, so no fetch uses the network.
 * The namer names it at a tag of the remote, or fails 2 times. With
 * `owners`, the base records an owner list in place of the permitted list
 * (R4, R9 of the related repositories of a listed owner), and the
 * repository is one of a listed owner on the host of the pull request, so
 * code asks the stand-in for `gh` who can read it and for its commit.
 */
export interface RelatedScenario {
  readonly namer: 'answers' | 'fails' | 'context';
  readonly owners?: true;
}

/** The related repository of a scenario with a permitted list, and the words of the change that name it. */
export const relatedIdentity = 'git.example.com/shop/billing-db';
const relatedQuote = 'Port close_month from shop/billing-db v2.3.0';

/** The owner a scenario with an owner list lists, and its repository, which the same words of the change name. */
const relatedOwner = 'github.com/shop';
const ownedPath = 'shop/billing-db';
const ownedIdentity = `github.com/${ownedPath}`;

/** The related repository of a scenario with either list. */
const identityOf = (related: RelatedScenario | undefined): string => (related?.owners === true ? ownedIdentity : relatedIdentity);

/** The date of each commit a scenario with either list makes. */
const relatedCommitDate = '2026-09-27T00:00:00Z';

/** The steps of the namer of a scenario with either list, for the change `change`. */
function namerSteps(related: RelatedScenario, change: string): Script[string] {
  if (related.namer === 'context') return { output: { entries: [{ repository: relatedIdentity, revision: null, reason: 'The policy names the original.', source: { kind: 'context', document: 'C1D1', commit: null, path: null, quote: relatedQuote } }], note: '' } };
  if (related.namer === 'fails') return [{ exit: 1 }, { exit: 1 }];
  return { output: { entries: [{ repository: identityOf(related), revision: { kind: 'tag', name: 'v2.3.0' }, reason: 'The change ports close_month from it.', source: { kind: 'commit', commit: change.slice(0, 12), path: null, quote: relatedQuote } }], note: '' } };
}

/** The scenario of the fix pass: every check passes before the fixes, so no check runs on the base. */
export const fixScenario: Scenario = { name: 'fixes', script: contractScript, checks: contractChecks };

/**
 * The scenario of the base (R11 of the facts before a merge): typecheck
 * fails before the fixes, after them and on the base, so `base-checks`
 * runs build and typecheck in a worktree of the base, and the repair,
 * which defers typecheck, compares its failures with those on the base.
 */
export const baseScenario: Scenario = {
  name: 'base',
  script: {
    ...contractScript,
    'fixer:repair:repair': { output: { ...(fixerAnswer([{ status: 'deferred', note: 'every failure was there before the fixes' }]) as object), comparisons: [{ kind: 'typecheck', reading: 'same', words: 'the same failure as on the base' }] } },
  },
  checks: { ...contractChecks, typecheck: 'fail' },
};

/**
 * The scenario of a pull request (R18 of the review on the pull request):
 * `review --pr 42`, read-only, of the change of the fix pass, which the
 * decider decides to fix twice, so the writer explains two findings, and
 * marks each unexplained, as the fake writer does; and the valuer gives the
 * facts of the same two findings beside it.
 */
export const pullRequestScenario: Scenario = { name: 'pull-request', script: reviewScript, checks: {}, pullRequest: true };

/**
 * The scenario of a fix run of a pull request (R1 of the review of a fix
 * run): `review --pr 42 --fix` of the change and the fakes of the fix
 * pass, which reviews it read-only with its writer, writes the read-only
 * report and continues the same run into the fix pass. `npm run
 * resume-test` does not run it, since its points are those of the two
 * scenarios it joins; the contract stops it between the two passes.
 */
export const pullRequestFixScenario: Scenario = { name: 'pull-request-fix', script: contractScript, checks: contractChecks, pullRequest: true, fix: true };

/** The scenario of the fix pass with a permitted list, whose namer names the related repository at a tag (R17 of a review that reads related repositories). */
export const relatedScenario: Scenario = { name: 'related', script: contractScript, checks: contractChecks, related: { namer: 'answers' } };

/** The scenario of the fix pass with a permitted list, whose namer fails 2 times, so the run continues with no related tree (R10 of a review that reads related repositories). */
export const relatedFailingScenario: Scenario = { name: 'related-failing', script: contractScript, checks: contractChecks, related: { namer: 'fails' } };

/** The scenario of a fix run of a pull request with a permitted list, which reads the related tree in its read-only pass and again in its fix pass, at the same commit (R17 of a review that reads related repositories). */
export const relatedPullRequestFixScenario: Scenario = { ...pullRequestFixScenario, name: 'related-pull-request-fix', related: { namer: 'answers' } };

/**
 * The scenario of a read-only run of a pull request with an owner list (R4,
 * R7, R9 of the related repositories of a listed owner): GitHub gives the
 * related repository and the one under review as `internal`, so code asks
 * for 2 visibilities and then for the commit. The stand-in for `gh` answers
 * each question one time. `npm run resume-test` does not run it, since its
 * points but the 2 the contract stops are those of the scenario of a pull
 * request.
 */
export const relatedOwnersScenario: Scenario = { ...pullRequestScenario, name: 'related-owners', related: { namer: 'answers', owners: true } };

const policies = ['git.example.com/team/policies', 'git.example.com/team/missing'];
export const contextScenario: Scenario = { ...relatedPullRequestFixScenario, name: 'context', related: { namer: 'context' } };

/**
 * The scenario of a pull request whose review approves (R8 of the review
 * that approves): `review --pr 42 --set review.approval=clean`, read-only,
 * of the change, in which the finders find nothing and the assessor grades
 * the risk low, so `publish` posts an approval by the account the
 * stand-in for `gh` names. `npm run resume-test` does not run it, since its
 * points are the two of `publish`, which the contract stops.
 */
export const approvingScenario: Scenario = { name: 'pull-request-approving', script: {}, checks: {}, pullRequest: true, approval: 'clean' };

/** The origin a person records of finding 1 of the earlier run, and the reason the fake decider of the later run gives for its match. */
export const earlierNote = 'the base reads the length too';
export const matchReason = 'the same read of a null text';

/**
 * The scenario of a later run of a pull request whose earlier run a
 * person judged (R22, R23 of what a review asks): `review --pr 42` once to
 * its report, `answer --origin existing` of its finding 1, then `review
 * --pr 42` again, a new run, which records that judgment before its
 * decider starts, and whose decider matches its finding 1 to it. `npm run
 * resume-test` does not run it, since its points are those of the
 * scenario of a pull request but the one the contract stops.
 */
export const carryingScenario: Scenario = {
  name: 'pull-request-carrying',
  script: { ...reviewScript, decider: { output: deciderAnswer([{ match: { index: 0, reason: matchReason } }, { match: null }, { decision: 'leave', match: null }]) } },
  checks: {},
  pullRequest: true,
  earlier: { script: reviewScript, judged: 'before' },
};

/**
 * The scenario of a later run of a pull request whose earlier run a
 * person judges only after the stop (R22, R29 of what a review asks): the
 * later run records its earlier judgments with no entry, the person
 * records the origin of finding 1 of the earlier run, and the command
 * that resumes the later run uses what it recorded, so its decider sees no
 * earlier judgment, as in the run with no stop, where the person records
 * nothing.
 */
export const judgedAtStopScenario: Scenario = { name: 'pull-request-judged-at-stop', script: reviewScript, checks: {}, pullRequest: true, earlier: { script: reviewScript, judged: 'at-stop' } };

/** The account the stand-in for `gh` posts with and names for the query `viewer`. */
export const postingAccount = 'fake-gh-account';

/** The scenarios the contract runs, each with its own run with no stop. */
export const scenarios: readonly Scenario[] = [fixScenario, baseScenario, pullRequestScenario];

/** The number of the pull request the scenario of a pull request reviews. */
const pullRequestNumber = 42;

/**
 * What the stand-in for `gh` answers for the pull request whose change is
 * the last commit of `repo`: the pull request, the head of its base
 * branch, the merge base and its files, the change of every scenario with
 * the file no finding names, for `review --pr` and for one more
 * `review --pr --fix`, which reads it again to continue a run a stop left
 * with its read-only report; then for two runs of
 * `publish` the pull request by its URL, the same reads and a post, the
 * first post stopping the engine as `stop` says, and what GitHub holds;
 * for a scenario that `approves`, also the posting account for each of the
 * two runs of `publish` and for one more, which a stop before the post
 * makes read it again.
 * The patches give src/a.ts:2 and src/b.ts:1, where the two findings the
 * run fixes point, a comment each.
 */
function pullRequestSteps(repo: string, stop: 'before' | 'after' | null = null, approves = false, earlier = false): FakeGhStep[] {
  const head = git(repo, 'rev-parse', 'HEAD');
  const baseHead = 'd'.repeat(40);
  const files = [
    { filename: 'src/a.ts', status: 'modified', patch: '@@ -1,3 +1,7 @@\n-export function parse(text: string) {\n-  return text.length;\n+export function parse(text: string | null) {\n+  return text!.length;\n }\n+\n+export function other() {\n+  return parse(null);\n+}' },
    { filename: 'src/b.ts', status: 'added', patch: '@@ -0,0 +1 @@\n+export const b = parse("x");' },
    { filename: personFile, status: 'added', patch: '@@ -0,0 +1 @@\n+export const c = 1;' },
    { filename: 'src/gone.ts', status: 'removed', patch: '@@ -1 +0,0 @@\n-export const gone = 1;' },
  ];
  const pull = `repos/acme/widgets/pulls/${String(pullRequestNumber)}`;
  const pullRequest = { body: { html_url: `https://github.com/acme/widgets/pull/${String(pullRequestNumber)}`, number: pullRequestNumber, state: 'open', merged: false, head: { sha: head }, base: { ref: 'main' }, changed_files: files.length, title: 'Parse with a guard', body: 'Why the parser needs a guard.', user: { login: 'octo-author' } } };
  const reads = (endpoint: string): FakeGhStep[] => [
    { endpoint, pages: [pullRequest] },
    { endpoint: 'repos/acme/widgets/git/ref/heads/main', pages: [{ body: { object: { sha: baseHead } } }] },
    { endpoint: `repos/acme/widgets/compare/${baseHead}...${head}`, pages: [{ body: { merge_base_commit: { sha: git(repo, 'rev-parse', 'HEAD~1') } } }] },
    { endpoint: `${pull}/files?per_page=100`, pages: [{ body: files }] },
  ];
  const held: FakeGhStep[] = [{ endpoint: `${pull}/reviews?per_page=100`, held: true }, { endpoint: `${pull}/reviews/1/comments?per_page=100`, held: true }];
  // A review reads the pull request twice; an earlier run of it reads it twice more.
  const reviews = earlier ? 2 : 1;
  return [
    ...Array.from({ length: 2 * reviews }, () => reads(`repos/{owner}/{repo}/pulls/${String(pullRequestNumber)}`)).flat(),
    ...reads(pull),
    { method: 'POST', endpoint: `${pull}/reviews`, held: true, ...(stop === null ? {} : { stop }) },
    ...held,
    ...reads(pull),
    { method: 'POST', endpoint: `${pull}/reviews`, held: true },
    ...held,
    ...held,
    ...(approves ? [1, 2, 3].map((): FakeGhStep => ({ method: 'POST', endpoint: 'graphql', pages: [{ body: { data: { viewer: { login: postingAccount } } } }] })) : []),
  ];
}

/** What the stand-in for `gh` answers for a scenario with an owner list, one time each: the visibility of the related repository and of the one under review, and the commit `commit` of the first. */
const hostSteps = (commit: string): FakeGhStep[] => [
  ...[ownedPath, 'acme/widgets'].map((path): FakeGhStep => ({ endpoint: `repos/${path}`, pages: [{ body: { full_name: path, visibility: 'internal' } }] })),
  { endpoint: `repos/${ownedPath}/git/commits/${commit}`, pages: [{ body: { sha: commit } }] },
];

/** The endpoints of the 2 questions that code asks GitHub in a run with an owner list: the visibility of a repository, and a commit. */
const hostQuestion = /^repos\/[^/]+\/[^/]+(?:\/git\/commits\/[0-9a-f]{40})?$/;

/** What a command the helper ran did. */
export interface Ran {
  readonly status: number | null;
  readonly signal: string | null;
  readonly stdout: string;
  readonly stderr: string;
}

/** What a run came to, read from its sandbox after its last command: what the parts of the contract compare. */
export interface Outcome {
  readonly ran: Ran;
  readonly state: RunState;
  /** The run's events, as kind and payload. */
  readonly events: readonly [string, Record<string, unknown>][];
  /** The report, normalized (`normalizedReport`), or null when the run has none. */
  readonly report: string | null;
  /** What the run's revisions, and so its patches, did to each path in all: the frozen bytes of the last revision of the path, or `absent`. */
  readonly revised: Readonly<Record<string, string>>;
  /** The last current outcome of each kind in each checks phase, as `<phase> <kind> <outcome>`. */
  readonly checks: readonly string[];
  /** The units the run degraded or left not attempted, as their events name them. */
  readonly degraded: readonly string[];
  /** The repair's reading of each check it compared with the base, as `<kind> <reading>`. */
  readonly comparisons: readonly string[];
  /** Each run a verdict cites (R5 of runs on the record), as `<candidate> <basis> <place> <exit code> <printed lines> <probe name> <probe hash>`, the command left out, since it names the worker's own scratch directory; then each run a validation entry of an editing unit cites (R7), as `<phase>:<unit> <finding> <method> <command> <place or not found> <exit code>`. */
  readonly cited: readonly string[];
  /** The worktrees of the base the run left: each entry git lists locked with the run's reason, and each directory of one under the scratch directory. */
  readonly baseTrees: readonly string[];
  /** Each assessment of the risk the run recorded, as its two grades (R13 of the risk of a change): one, whatever stopped the run. */
  readonly assessments: readonly string[];
  /** Each record of the earlier judgments of the pull request the run made, as the finding and the value of each entry (R22 of what a review asks): one at most, whatever stopped the run, and with the entries of the moment the run recorded it. */
  readonly carried: readonly string[];
  /** Each record of the decisions, as its version and each decision with the finding of the earlier judgment it matched (R23 of what a review asks). */
  readonly decisions: readonly string[];
  /** The explanation the run recorded (R18 of the review on the pull request): who recorded it, the writer or the engine, and each part it dropped and each finding it marks unexplained; none for a run that does not explain its review. */
  readonly explanation: readonly string[];
  /** What the run recorded of its valuer, as the value read from the facts of each finding or `refused` for a refused entry, or its failure (R9 of the review value of a finding): one record, whatever stopped the run, and none in a run with no valuer. */
  readonly values: readonly string[];
  /** The reviews of the run the stand-in for `gh` holds, by the marker on the last line of each body, and the reviews the ledger records as posted, each by its id (R13 of the review on the pull request); and of each, the approvals: the reviews held with the event `APPROVE`, and the reviews posted whose publication asked for an approval or whose record holds the state `APPROVED` (R8 of the review that approves). */
  readonly reviews: { readonly held: readonly number[]; readonly posted: readonly number[]; readonly heldApprovals: readonly number[]; readonly postedApprovals: readonly number[] };
  /** The bytes of each file of the change and of each file a fixer writes. */
  readonly files: Readonly<Record<string, string | null>>;
  /** What the run recorded of its related repositories, in order, with no commit, since the commits of each sandbox differ: the state of each entry of the namer, the cause of each entry it resolved, its failure, and each tree it lost with the phase of the worker that found it lost. */
  readonly related: readonly string[];
  /** What the run asked GitHub about its related repositories, in order: the endpoint of each call for a visibility or for a commit. */
  readonly hostCalls: readonly string[];
  /** The related trees the run left: each entry git lists in the store locked with the run's reason, and each directory of one. */
  readonly relatedTrees: readonly string[];
}

/** One line of `Outcome.related` for an event of the run, or none for an event of another kind. */
function relatedLine(kind: string, payload: Record<string, unknown>): string[] {
  switch (kind) {
    case 'related.context':
      return [`context ${String(payload.position)} ${String(payload.cause ?? payload.commit)}`];
    case 'related.named':
      return [`named ${(payload.entries as { state: string }[]).map((entry) => entry.state).join(', ')}`];
    case 'related.readers':
      return [`readers ${(payload.repositories as { repository: string; visibility: string | null }[]).map((answer) => `${answer.repository} ${answer.visibility ?? 'no visibility'}`).join(', ')}; ${(payload.entries as { place: number; state: string }[]).map((entry) => `${String(entry.place)} ${entry.state}`).join(', ')}`];
    case 'related.resolved':
      return [`resolved ${(payload.entries as { place: number; cause: string | null }[]).map((entry) => `${String(entry.place)} ${entry.cause ?? 'read'}`).join(', ')}`];
    case 'related.failed':
      return ['failed'];
    case 'related.lost':
      return [`lost ${String(payload.phase)} ${(payload.entries as { place: number }[]).map((entry) => String(entry.place)).join(', ')}`];
    default:
      return [];
  }
}

/** The sandbox of one run of the contract: a ReviewSandbox with the change, the script and the checks of its scenario, and the directories of the helper. */
export class ContractSandbox {
  readonly box: ReviewSandbox;
  /** Where the preload writes its `stopped` marker. */
  readonly stopDirectory: string;
  /** Where the fakes record their starts and the held one writes `started.json` and waits for `release`. */
  readonly startDirectory: string;
  /** The temporary directory of the engine, so its scratch lives and is removed with the sandbox. */
  readonly temporary: string;
  /** The script of the stand-in for `gh`, for the scenario of a pull request; null for the others. */
  readonly ghScript: string | null;
  readonly scenario: Scenario;
  /** The global configuration of git that maps the host of the related repository to its local remote, for a scenario with a permitted list or an owner list; null for the others. */
  readonly relatedConfig: string | null;
  /** The local remote of the related repository, for a scenario with a permitted list or an owner list; null for the others. */
  readonly relatedRemote: string | null;
  /** The answers of the stand-in for `gh` about the related repositories, for a scenario with an owner list; none for the others. */
  readonly hostSteps: readonly FakeGhStep[];

  constructor(scenario: Scenario) {
    this.scenario = scenario;
    this.box = new ReviewSandbox();
    // A file of the change no finding names, so no cluster owns it.
    write(this.box.repo, personFile, personFileText);
    git(this.box.repo, 'add', '-A');
    git(this.box.repo, 'commit', '-q', '--amend', '-m', 'the change under review');
    if (scenario.related === undefined) {
      this.relatedConfig = null;
      this.relatedRemote = null;
      this.hostSteps = [];
      this.box.script(scenario.script);
    } else {
      // The base gets the permitted list or the owner list, and the change the words that name the related repository, each commit at a fixed date, so every sandbox of the scenario has the same commits, as the copies of the template of the sandbox do.
      const restore = { author: process.env.GIT_AUTHOR_DATE, committer: process.env.GIT_COMMITTER_DATE };
      process.env.GIT_AUTHOR_DATE = relatedCommitDate;
      process.env.GIT_COMMITTER_DATE = relatedCommitDate;
      try {
        const change = git(this.box.repo, 'rev-parse', 'HEAD');
        git(this.box.repo, 'reset', '-q', '--hard', 'HEAD~1');
        write(this.box.repo, '.deep-review/config.toml', `schema = 1\n\n[related]\n${scenario.related.owners === true ? `owners = ["${relatedOwner}"]` : `repositories = ["${relatedIdentity}"]`}\n`);
        commitAll(this.box.repo, 'Read the billing database beside a change');
        git(this.box.repo, 'cherry-pick', '-n', change);
        const head = commitAll(this.box.repo, `the change under review\n\n${relatedQuote}.`);
        const remotes = join(this.box.directory, 'remotes');
        this.relatedRemote = createRepository(join(remotes, ...identityOf(scenario.related).split('/')));
        write(this.relatedRemote, 'sql/close_month.sql', 'select close_month();\n');
        const procedure = commitAll(this.relatedRemote, 'the procedure');
        this.hostSteps = scenario.related.owners === true ? hostSteps(procedure) : [];
        git(this.relatedRemote, 'tag', 'v2.3.0');
        if (scenario.related.namer === 'context') {
          const policy = createRepository(join(remotes, policies[0]!));
          write(policy, 'docs/db.md', relatedQuote);
          commitAll(policy, 'guidelines');
        }
        this.relatedConfig = writeRemotesConfig(this.box.directory, remotes, ['git.example.com', 'github.com']);
        this.box.script({ ...scenario.script, namer: namerSteps(scenario.related, head) });
      } finally {
        for (const [name, value] of [['GIT_AUTHOR_DATE', restore.author], ['GIT_COMMITTER_DATE', restore.committer]] as const) {
          if (value === undefined) Reflect.deleteProperty(process.env, name);
          else process.env[name] = value;
        }
      }
    }
    this.box.checks(scenario.checks);
    this.stopDirectory = join(this.box.directory, 'stop');
    this.startDirectory = join(this.box.directory, 'start');
    this.temporary = join(this.box.directory, 'tmp');
    for (const directory of [this.stopDirectory, this.startDirectory, this.temporary]) mkdirSync(directory);
    this.ghScript = scenario.pullRequest === true ? join(this.box.directory, 'gh.json') : null;
    if (this.ghScript !== null) {
      writeFakeGhScript(this.ghScript, [...pullRequestSteps(this.box.repo, null, scenario.approval !== undefined, scenario.earlier !== undefined), ...this.hostSteps]);
      // In the operator's file, since publish runs gh as the files name it now, not as the run recorded it.
      const operator = operatorConfigPath(this.environment(), process.platform, this.box.home)!;
      mkdirSync(dirname(operator), { recursive: true });
      writeFileSync(operator, `schema = 1\ngithub.executable = ${JSON.stringify(process.execPath)}\ngithub.args = [${JSON.stringify(fakeGh)}]\n`);
    }
  }

  close(): void {
    this.box.close();
  }

  /** Make the first post of `publish` stop the engine `when` (R13 of the review on the pull request), before any command of the run. */
  stopPost(when: 'before' | 'after'): void {
    writeFakeGhScript(this.ghScript!, [...pullRequestSteps(this.box.repo, when, this.scenario.approval !== undefined, this.scenario.earlier !== undefined), ...this.hostSteps]);
  }

  /** The run of the contract: the only run of the checkpoint, or the newest, after the earlier run of a scenario that has one. */
  contractRun(): RunState {
    const runs = this.box.checkpoint.foldRuns();
    const count = this.scenario.earlier === undefined ? 1 : 2;
    if (runs.length !== count) throw new Error(`Expected ${String(count)} run(s), found ${String(runs.length)}`);
    return runs.at(-1)!;
  }

  /** Run the earlier run of the scenario to its report with its own script, have a person judge it when the scenario says so before the run of the contract, and give the fakes the script of the run of the contract. */
  async prepareEarlier(): Promise<void> {
    const earlier = this.scenario.earlier;
    if (earlier === undefined) return;
    this.box.script(earlier.script);
    const ran = await this.run(this.reviewArgs());
    assert.equal(ran.status, 0, ran.stderr);
    if (earlier.judged === 'before') await this.judgeEarlier();
    this.box.script(this.scenario.script);
  }

  /** A person records the origin `existing` of finding 1 of the earlier run, by its id. */
  async judgeEarlier(): Promise<void> {
    const earlier = this.box.checkpoint.foldRuns()[0]!;
    const ran = await this.run(['answer', '--run', earlier.id, '--finding', '1', '--origin', 'existing', '--note', earlierNote]);
    assert.equal(ran.status, 0, ran.stderr);
  }

  /** The environment of every command: the hermetic one, the sandbox's home and configuration, the fakes' files, and the temporary directory. */
  environment(more: Record<string, string> = {}): NodeJS.ProcessEnv {
    const home = this.box.home;
    return {
      ...withoutVariables(baseEnvironment, ['APPDATA', 'XDG_CONFIG_HOME', 'TEMP', 'TMP', 'TMPDIR'], process.platform),
      APPDATA: join(home, 'AppData', 'Roaming'),
      XDG_CONFIG_HOME: join(home, '.config'),
      HOME: home,
      USERPROFILE: home,
      TEMP: this.temporary,
      TMP: this.temporary,
      TMPDIR: this.temporary,
      FAKE_SCRIPT: this.box.scriptFile,
      FAKE_CHECKS: this.box.checksFile,
      FAKE_START_DIR: this.startDirectory,
      ...(this.ghScript === null ? {} : { FAKE_GH_SCRIPT: this.ghScript }),
      ...(this.relatedConfig === null ? {} : { GIT_CONFIG_GLOBAL: this.relatedConfig, GIT_CONFIG_NOSYSTEM: '1' }),
      ...more,
    };
  }

  /** The arguments of `review --fix`, or of `review --pr`, with `--fix` in the scenario of a fix run of a pull request, whose stand-in for `gh` the operator's file names, the same for every command of the run. */
  reviewArgs(): string[] {
    const checks = checkKinds.flatMap((kind) => ['--check', `${kind}=${fakeCheckCommand(kind)}`]);
    const fix = ['--fix', ...checks];
    const approval = this.scenario.approval === undefined ? [] : ['--set', `review.approval=${this.scenario.approval}`];
    const scope = this.scenario.pullRequest === true ? ['--pr', String(pullRequestNumber), ...(this.scenario.fix === true ? fix : []), ...approval] : ['--last-commit', ...fix];
    // One worker at a time, so a stop meets the same workers in flight in every run, and they end in the same order.
    if (this.scenario.related?.namer === 'context') scope.push('--set', 'related.context=' + JSON.stringify(policies));
    return ['review', '--runtime', 'claude', '--executable', process.execPath, '--executable-arg', fakeClaude, '--roles', this.box.rolesRoot, '--concurrency', '1', ...scope];
  }

  /** Start the command line with `args`, with the preload when `preload` gives its variables. On POSIX it leads a process group of its own, which a tree kill addresses. */
  start(args: readonly string[], preload: Record<string, string> | null): ChildProcess {
    const flags = preload === null ? [] : ['--import', pathToFileURL(stopPreload).href];
    return spawn(process.execPath, [...flags, cliEntry, ...args], {
      cwd: this.box.repo,
      env: this.environment({ ...(preload ?? {}), ...(preload === null ? {} : { RESUME_STOP_DIR: this.stopDirectory }) }),
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
      windowsHide: true,
    });
  }

  /** Run the command line with `args` to its end, with no preload. */
  run(args: readonly string[], extra: Record<string, string> = {}): Promise<Ran> {
    const child = spawn(process.execPath, [cliEntry, ...args], { cwd: this.box.repo, env: this.environment(extra), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    return finished(child);
  }

  /** What the run came to after its last command `ran`. */
  outcome(ran: Ran): Outcome {
    const state = this.contractRun();
    const review = state.review!;
    const report = review.report === null ? null : normalizedReport(readFileSync(this.box.checkpoint.evidence.pathOf(review.report.report), 'utf8'), this.box.directory);
    const fix = review.fix;
    // The patches are compared by what they change in each path: a fixer the stop cut leaves its edits to a revision of its attempt (R20 of the fix pass), which splits them otherwise than the run with no stop.
    const revised: Record<string, string> = {};
    for (const revision of fix?.revisions ?? []) for (const file of revision.files) revised[file.path] = file.after === null ? 'absent' : 'blob' in file.after ? file.after.blob.sha256 : file.after.oversized.sha256;
    const checks = fix === null ? [] : Object.entries(fix.checks.runs).flatMap(([phase, runs]) => checkKinds.flatMap((kind) => {
      const last = runs.filter((run) => run.kind === kind).at(-1);
      return last === undefined ? [] : [`${phase} ${kind} ${last.outcome}`];
    }));
    const events = this.box.events(state.id);
    const degraded = events.flatMap(([kind, payload]) => (kind === 'angle.failed' || kind === 'assessment.failed' || kind === 'values.failed' || kind === 'group.unverified' || kind === 'unit.unattempted' ? [`${kind} ${String(payload.angle ?? payload.groupId ?? payload.key ?? '')}`.trimEnd()] : []));
    const files = Object.fromEntries(['src/a.ts', 'src/b.ts', personFile, 'src/gone.ts', documentFile].map((path) => {
      const file = join(this.box.repo, ...path.split('/'));
      return [path, existsSync(file) ? readFileSync(file, 'utf8') : null];
    }));
    const comparisons = fix?.answers.repair[repairUnitKey]?.comparisons.map((comparison) => `${comparison.kind} ${comparison.reading}`) ?? [];
    const verdictRuns = Object.values(review.candidates).flatMap((candidate) => (candidate.verdict?.runs ?? []).map((run) => [candidate.id, candidate.verdict!.basis, run.at, run.exitCode, run.printed.join(' / '), run.probe?.name ?? 'no probe', run.probe?.blob.sha256 ?? ''].map(String).join(' ')));
    const validationRuns = Object.values(fix?.answers ?? {}).flatMap((answers) => Object.values(answers).flatMap((answer) => answer.findings.flatMap((finding) => finding.validation.flatMap((entry) => entry.runs.map((run) => [`${answer.phase}:${answer.key}`, finding.id, entry.method, run.command, run.found?.at ?? 'not found', run.found?.exitCode ?? null].map(String).join(' '))))));
    const cited = [...verdictRuns, ...validationRuns];
    const assessments = events.flatMap(([kind, payload]) => (kind === 'assessment.recorded' ? [`${String(payload.grade)} ${String(payload.worstCase)}`] : []));
    const carried = events.flatMap(([kind, payload]) => (kind === 'origins.carried' ? [(payload.entries as { finding: string; value: string }[]).map((entry) => `${entry.finding} ${entry.value}`).join(', ')] : []));
    const decisions = this.box.checkpoint.ledger.events(state.id).flatMap((event) => {
      if (event.kind !== 'decisions.recorded') return [];
      const recorded = (JSON.parse(event.payload) as { decisions: { id: string; match?: { finding: string } | null }[] }).decisions;
      return [`${String(event.version)} ${recorded.map((decision) => `${decision.id}${decision.match == null ? '' : `=${decision.match.finding}`}`).join(', ')}`];
    });
    const recorded = state.explanation;
    const explanation = recorded === null ? [] : [recorded.workerId === null ? 'recorded by the engine' : 'recorded from the writer', ...recorded.dropped.map((part) => `dropped ${part.part === 'finding' ? `finding ${part.finding}` : part.part}`), ...recorded.unexplained.map((id) => `unexplained ${id}`)];
    const values = events.flatMap(([kind, payload]) => {
      if (kind === 'values.failed') return [`failed: ${String(payload.reason)}`];
      if (kind !== 'values.recorded') return [];
      const { entries, refused } = payload as { entries: { id: string }[]; refused: { id: string }[] };
      return [[...entries.map(({ id }) => `${id} ${reviewValueOf(review, id)?.fromFacts ?? 'no value'}`), ...refused.map(({ id }) => `${id} refused`)].join(', ')];
    });
    const heldReviews = this.ghScript === null ? [] : fakeGhHeld(this.ghScript).filter((review) => lastLineMarker(review.body)?.startsWith(`deep-review publication ${state.id} `) === true);
    const held = heldReviews.map((review) => review.id);
    const heldApprovals = heldReviews.filter((review) => review.event === 'APPROVE').map((review) => review.id);
    const postedPublications = state.publications.flatMap((publication) => (publication.status === 'posted' ? [publication] : []));
    const posted = postedPublications.map((publication) => publication.posted.review.id);
    const postedApprovals = postedPublications.filter((publication) => ('event' in publication.prepared && publication.prepared.event === 'APPROVE') || ('state' in publication.posted && publication.posted.state === 'APPROVED')).map((publication) => publication.posted.review.id);
    const related = events.flatMap(([kind, payload]) => relatedLine(kind, payload));
    const hostCalls = this.ghScript === null ? [] : fakeGhCalls(this.ghScript).flatMap((call) => call.args.filter((arg) => hostQuestion.test(arg)));
    return { ran, state, events, report, revised, checks, degraded, comparisons, cited, baseTrees: this.baseTrees(state.id), assessments, carried, decisions, explanation, values, reviews: { held, posted, heldApprovals, postedApprovals }, files, related, hostCalls, relatedTrees: this.relatedTrees(state.id) };
  }

  /** The related trees the run `runId` left: the entries of `git worktree list` of the store locked with its reason, and the directories of its trees. */
  relatedTrees(runId: string): string[] {
    const store = storePath(this.box.checkpoint.root, identityOf(this.scenario.related));
    const entries = this.relatedRemote === null || !existsSync(store) ? [] : git(this.box.repo, '--git-dir', store, 'worktree', 'list', '--porcelain').split(/\n\n/).filter((entry) => entry.split('\n').includes(`locked ${relatedLockReason(runId)}`));
    const trees = treesDirectory(this.box.checkpoint.root, runId);
    const directories = existsSync(trees) ? readdirSync(trees) : [];
    return [...entries.map((entry) => entry.split('\n')[0]!), ...directories.map((name) => `directory ${name}`)];
  }

  /** The worktrees of the base the run `runId` left: the entries of `git worktree list` locked with its reason, and the directories of its worktrees of the base under the engine's scratch directory. */
  baseTrees(runId: string): string[] {
    const entries = git(this.box.repo, 'worktree', 'list', '--porcelain').split(/\n\n/).filter((entry) => entry.split('\n').includes(`locked ${baseLockReason(runId)}`));
    const scratch = join(this.temporary, 'deep-review-scratch', checkpointScratchKey(this.box.checkpoint));
    const directories = existsSync(scratch) ? readdirSync(scratch).filter((name) => name.startsWith(`${runId}-base-`)) : [];
    return [...entries.map((entry) => entry.split('\n')[0]!), ...directories.map((name) => `directory ${name}`)];
  }
}

/** Wait for a child the helper started to end, with what it printed. */
export function finished(child: ChildProcess): Promise<Ran> {
  return new Promise((done, fail) => {
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    child.stdout?.on('data', (chunk: Buffer) => stdout.push(chunk));
    child.stderr?.on('data', (chunk: Buffer) => stderr.push(chunk));
    child.once('error', fail);
    child.once('close', (status, signal) => done({ status, signal, stdout: Buffer.concat(stdout).toString('utf8'), stderr: Buffer.concat(stderr).toString('utf8') }));
  });
}

/** A run id, which a resumed run and the run with no stop do not share. */
const runId = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g;

/**
 * The report with what a resume changes by its nature left out (R1): the
 * header lines that name the run, the repository and its commits, the
 * first 8 characters of the run's id that the brief and its commands name,
 * the time of a continuation into the fix pass,
 * every duration, path of the evidence and commit hash, the Statistics table
 * of an older report and the line of the totals, the spend, the workers
 * with no reported cost, the count of the checks of the tree, and the
 * lines of R15 that say what a stop did. It also leaves
 * out how the edits of a fixer that the stop cut are split among patches:
 * the revision of its unfinished attempt holds them (R20 of the fix pass),
 * so the notes of the patches, the patch series and the attempt in Changed
 * files are left out, and the patches are compared by what they change in
 * each path instead (`Outcome.revised`); the brief's count of the patches,
 * and the patches it names to read first, are left out with them. A file
 * of the evidence store is named by its name in the store,
 * `artifacts/<hash>`, or by its path in a report an older engine wrote. The notes of the run, and the facts of the run after them,
 * are compared as a set, since some of their lines follow the order the
 * workers ended in; so are the lines after Limitations in such an older
 * report.
 */
export function normalizedReport(text: string, sandbox: string): string {
  const withoutStatistics = text.replace(/^## Statistics\n[\s\S]*?(?=^## )/m, '');
  const lines = withoutStatistics
    .split('\n')
    .filter((line) => !/^(Repository|Base|Head|Run|Reopened|Totals): /.test(line))
    .filter((line) => !/^- (Worktree checks|Run budget|Workers with no reported cost): /.test(line))
    .filter((line) => !/^- (Ran again after|Built again on the base|Cut|Cut by a stop|Lost with the engine|Written back after|The run budget stopped|A stop cut|A stop ended|Dropped: )/.test(line))
    .filter((line) => !/^The run budget stopped the fix pass: /.test(line))
    .map((line) => line.split(sandbox).join('<sandbox>').replace(/^Continued: into the fix pass on \S+,/, 'Continued: into the fix pass on <time>,'))
    .map((line) => line.replace(/<sandbox>[^\s|)]*artifacts[\\/][0-9a-f]{64}/g, '<artifact>').replace(/\bartifacts\/[0-9a-f]{64}\b/g, '<artifact>'))
    .map((line) => line.replace(/\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z\b/g, '<time>'))
    .map((line) => line.replace(/, [\d.]+ (s|min)\b/g, '').replace(/\b[0-9a-f]{40}\b/g, '<sha>').replace(runId, '<run>').replace(/\b(run|--run) [0-9a-f]{8}\b/g, '$1 <run>'))
    .filter((line) => !/^\d+\. .*: <artifact>$/.test(line))
    .map((line) => line.replace(/Its (\d+ patches are|patch is) not committed: `deep-review commit` commits (them|it)\./, 'Its <patches> are not committed.'))
    .map((line) => line.replace(/ Read first .*?\. If you do nothing, the fixes stay uncommitted/, ' Read first <patches>. If you do nothing, the fixes stay uncommitted'))
    .map((line) => line.replace(/; (no patch|patch(es)? [\d, -]+)$/, '; <patches>').replace(/, unfinished attempt\b/g, '').replace(/\b\d+ patch(es)?\b/, '<n> patches'));
  const notes = [lines.indexOf('## About this run'), lines.indexOf('## Notes of the run'), lines.indexOf('## Limitations')].find((index) => index !== -1) ?? -1;
  return notes === -1 ? lines.join('\n') : [...lines.slice(0, notes + 1), ...lines.slice(notes + 1).sort()].join('\n');
}

/**
 * End a process and its tree at once: `taskkill /T /F` on Windows, SIGKILL of its group on POSIX, else of the process.
 * It does not reuse `killTreeNow` of `src/runtime/process.ts` on purpose: it is the outside stop that the contract
 * test (R8) checks the engine against, so a defect in the engine's own tree kill cannot hide itself.
 */
export function killTree(pid: number): void {
  if (process.platform === 'win32') {
    spawnSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe'), ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    return;
  }
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    killAlone(pid);
  }
}

/** End one process at once: SIGKILL on POSIX, TerminateProcess on Windows. */
export function killAlone(pid: number): void {
  try {
    process.kill(pid, 'SIGKILL');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
  }
}

/** The `kill` of Git for Windows, found from `git --exec-path`, which leaves exit code 143 on the process it ends. */
let gitKill: string | null = null;
function windowsKill(): string {
  gitKill ??= join(git(process.cwd(), '--exec-path'), '..', '..', '..', 'usr', 'bin', 'kill.exe');
  return gitKill;
}

/** End a process with a kill mark: SIGTERM on POSIX, the `kill` of Git for Windows on Windows. */
export function killWithMark(pid: number): void {
  if (process.platform === 'win32') {
    spawnSync(windowsKill(), ['-f', '-W', String(pid)], { windowsHide: true, stdio: 'ignore' });
    return;
  }
  try {
    process.kill(pid, 'SIGTERM');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
  }
}

/** The pids the held child wrote: its own and its grandchild's. */
interface Held {
  readonly pid: number;
  readonly grandchild: number;
}

/** Poll until `condition` holds or `child` ends, whichever comes first, failing after `timeoutMs`; true when the condition held. */
async function untilOrEnded(condition: () => boolean, child: ChildProcess, what: string, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (condition()) return true;
    if (child.exitCode !== null || child.signalCode !== null) return condition();
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await sleep(10);
  }
}

/** What one stop at a point in a way did, and what the run came to after it. */
export interface Stopped {
  readonly point: Point;
  readonly way: StopWay;
  /** Whether the run reached the point; a point it did not reach checks nothing. */
  readonly reached: boolean;
  /** The ledger at the stop, as event kinds and payloads. */
  readonly atStop: readonly [string, Record<string, unknown>][];
  /** The processes of the stopped engine still alive after it ended, by role. */
  readonly orphans: readonly string[];
  /** The commands after the stop, in order. */
  readonly after: readonly Ran[];
  readonly outcome: Outcome | null;
}

/** The time a process that outlives its engine is given to end before it counts as an orphan. */
const orphanGraceMs = 2000;

/** The time each command has to end. */
const commandTimeoutMs = 300_000;

/**
 * Stop the engine at `point` in `way`, in a new sandbox, then run the same
 * command again until the report or a block, and return what that did. At
 * the person's point, the person edits src/c.ts after the stop; when the
 * next command blocks, the person restores it and runs the command once
 * more.
 */
export async function stopAndResume(point: Point, way: StopWay, scenario: Scenario = fixScenario): Promise<Stopped> {
  const sandbox = new ContractSandbox(scenario);
  try {
    await sandbox.prepareEarlier();
    const review = sandbox.reviewArgs();
    if (point.kind === 'publish') sandbox.stopPost(point.name === 'post before' ? 'before' : 'after');
    if (point.kind === 'commit' || point.kind === 'publish') {
      const first = await sandbox.run(review);
      assert.equal(first.status, 0, first.stderr);
    }
    const args = point.kind === 'commit' ? ['commit'] : point.kind === 'publish' ? ['publish'] : review;
    // The stand-in for gh stops `publish` itself, so it runs with no preload.
    const preload: Record<string, string> | null = point.kind === 'publish' ? null : { RESUME_STOP_AT: point.kind === 'child' ? 'child' : point.name, RESUME_STOP_WAY: way, ...(point.kind === 'child' ? { FAKE_HOLD: point.hold } : {}) };
    const engine = sandbox.start(args, preload);
    const ended = finished(engine);
    const stoppedMarker = point.kind === 'publish' ? `${sandbox.ghScript!}.stopped` : join(sandbox.stopDirectory, 'stopped');
    const startedMarker = join(sandbox.startDirectory, 'started.json');
    const marker = point.kind === 'child' ? startedMarker : stoppedMarker;
    const reached = await untilOrEnded(() => existsSync(marker), engine, `${point.name} in ${way}`, commandTimeoutMs);
    let held: Held | null = null;
    if (reached) {
      if (point.kind === 'child') held = JSON.parse(readFileSync(startedMarker, 'utf8')) as Held;
      const pid = engine.pid!;
      switch (way) {
        case 'signal':
          break;
        case 'kill':
          killAlone(pid);
          break;
        case 'tree':
          killTree(pid);
          break;
        case 'child':
          // The preload stops the engine at its next step after it recorded the child's end, by which the engine of today makes a failure final.
          killWithMark(held!.pid);
          await untilOrEnded(() => existsSync(stoppedMarker), engine, `the next step after the end of ${point.name}`, commandTimeoutMs);
          killAlone(pid);
          break;
      }
    }
    const stopped = await ended;
    const atStop = sandbox.box.events(sandbox.contractRun().id);
    // The fifth part: no process the stopped engine started outlives it (R8).
    const orphans: string[] = [];
    if (held !== null) {
      const deadline = Date.now() + orphanGraceMs;
      while (Date.now() < deadline && (isAlive(held.pid) || isAlive(held.grandchild))) await sleep(50);
      if (isAlive(held.pid)) orphans.push('child');
      if (isAlive(held.grandchild)) orphans.push('grandchild');
      for (const pid of [held.pid, held.grandchild]) if (isAlive(pid)) killTree(pid);
    }
    writeFileSync(join(sandbox.startDirectory, 'release'), '');
    if (!reached) return { point, way, reached, atStop, orphans, after: [stopped], outcome: null };
    if (scenario.related?.namer === 'context') {
      // No recorded position, including a failure, may be looked up again.
      const remotes = join(sandbox.box.directory, 'remotes');
      const policy = join(remotes, policies[0]!);
      write(policy, 'docs/db.md', 'The original moved.');
      commitAll(policy, 'move the default branch');
      if (sandbox.contractRun().review!.related!.context.length === 2) {
        const missing = createRepository(join(remotes, policies[1]!));
        write(missing, 'README.md', 'Now available');
        commitAll(missing, 'available');
      }
      for (const name of policies) rmSync(storePath(sandbox.box.checkpoint.root, name), { recursive: true, force: true });
      args[args.length - 1] = 'related.context=[]';
    }
    if (point.name === personEditPoint) write(sandbox.box.repo, personFile, personEdit);
    if (scenario.earlier?.judged === 'at-stop') await sandbox.judgeEarlier();
    const after: Ran[] = [];
    const next = (): Promise<Ran> => sandbox.run(args);
    after.push(await next());
    if (point.name === personEditPoint && after.at(-1)!.status === 2) {
      // The run blocked on the person's edit, as a person's change blocks it (R10); the person restores the file and runs the command again.
      write(sandbox.box.repo, personFile, personFileText);
      after.push(await next());
    }
    if (scenario.related?.namer === 'context') {
      const state = sandbox.contractRun();
      for (const name of policies.slice(0, atStop.filter(([kind]) => kind === 'related.context').length)) assert.equal(existsSync(storePath(sandbox.box.checkpoint.root, name)), false);
      assert.equal(sandbox.box.checkpoint.evidence.read(state.review!.related!.context[0]!.documents[0]!.blob).toString(), relatedQuote);
    }
    return { point, way, reached, atStop, orphans, after, outcome: sandbox.outcome(after.at(-1)!) };
  } finally {
    sandbox.close();
  }
}

/** What each command of a run that loses its related tree came to (R17 of a review that reads related repositories). */
export interface LostTree {
  /** The command that stopped after the record of the related commits, the one that found no tree, no store and no remote, and the one after it, which finds the remote again. */
  readonly ran: readonly Ran[];
  /** The related events after the second command and after the third. */
  readonly related: readonly (readonly string[])[];
  /** Whether the store holds the related commit after the third command. */
  readonly storeHasCommit: boolean;
  readonly outcome: Outcome;
}

/**
 * Stop a run of `scenario` after it records the related commits, remove
 * its related tree, the store and the remote, run the command again until
 * it records the lost tree, then restore the remote and run the command to
 * its end, in a new sandbox.
 */
export async function loseRelatedTree(scenario: Scenario): Promise<LostTree> {
  const sandbox = new ContractSandbox(scenario);
  try {
    writeFileSync(join(sandbox.startDirectory, 'release'), '');
    const review = sandbox.reviewArgs();
    const stopAt = async (name: string): Promise<Ran> => {
      rmSync(join(sandbox.stopDirectory, 'stopped'), { force: true });
      const ran = await finished(sandbox.start(review, { RESUME_STOP_AT: name, RESUME_STOP_WAY: 'signal' }));
      assert.ok(existsSync(join(sandbox.stopDirectory, 'stopped')), `the run reached ${name}: ${ran.stderr}`);
      return ran;
    };
    const first = await stopAt('related.resolved');
    const runId = sandbox.contractRun().id;
    const remote = sandbox.relatedRemote!;
    const moved = `${remote}.away`;
    rmSync(treesDirectory(sandbox.box.checkpoint.root, runId), { recursive: true, force: true });
    rmSync(storePath(sandbox.box.checkpoint.root, relatedIdentity), { recursive: true, force: true });
    renameSync(remote, moved);
    const second = await stopAt('related.lost triage');
    const afterSecond = sandbox.box.events(runId).flatMap(([kind, payload]) => relatedLine(kind, payload));
    renameSync(moved, remote);
    const third = await sandbox.run(review);
    const outcome = sandbox.outcome(third);
    const store = storePath(sandbox.box.checkpoint.root, relatedIdentity);
    const commit = git(remote, 'rev-parse', 'v2.3.0^{commit}');
    let storeHasCommit = existsSync(store);
    if (storeHasCommit) {
      try {
        git(sandbox.box.repo, '--git-dir', store, 'cat-file', '-e', `${commit}^{commit}`);
      } catch {
        storeHasCommit = false;
      }
    }
    return { ran: [first, second, third], related: [afterSecond, outcome.related], storeHasCommit, outcome };
  } finally {
    sandbox.close();
  }
}

/** The reference: the same run with no stop, the names of its steps and of its children's starts in order, and its `commit` or its `publish`. */
export interface Reference {
  readonly outcome: Outcome;
  /** The names of its appends and of the moments around its git calls that a point can name, in the order of the first of each. */
  readonly steps: readonly string[];
  readonly children: readonly string[];
  /** The subjects of the commits `commit` made after the run. */
  readonly commits: readonly string[];
  /** The last line `publish` printed after a read-only run of a pull request, the URL of its review; null for a run that has nothing to post. */
  readonly published: string | null;
  /** The line `publish` printed before the URL, the line of the approval decision of a run with a policy (R15 of the review that approves); null when it printed none. */
  readonly approvalLine: string | null;
}

/** Run the reference of a scenario in a new sandbox: the run with no stop, recording its steps, then `commit`. */
export async function reference(scenario: Scenario = fixScenario): Promise<Reference> {
  const sandbox = new ContractSandbox(scenario);
  try {
    const record = join(sandbox.box.directory, 'appends');
    await sandbox.prepareEarlier();
    writeFileSync(join(sandbox.startDirectory, 'release'), '');
    const engine = sandbox.start(sandbox.reviewArgs(), { RESUME_RECORD: record });
    const ran = await finished(engine);
    assert.equal(ran.status, 0, ran.stderr);
    const outcome = sandbox.outcome(ran);
    const steps = readFileSync(record, 'utf8').split('\n').filter((line) => line !== '');
    const counts = new Map<string, number>();
    const children = readFileSync(join(sandbox.startDirectory, 'starts'), 'utf8').split('\n').filter((line) => line !== '').map((name) => {
      const count = (counts.get(name) ?? 0) + 1;
      counts.set(name, count);
      return `child ${name}#${String(count)}`;
    });
    // A read-only run has nothing to commit; one of a pull request is posted.
    const fix = outcome.state.review!.fix;
    if (fix === null) {
      if (scenario.pullRequest !== true) return { outcome, steps: [...new Set(steps)], children, commits: [], published: null, approvalLine: null };
      const posted = await sandbox.run(['publish']);
      assert.equal(posted.status, 0, posted.stderr);
      return { outcome, steps: [...new Set(steps)], children, commits: [], published: lastLine(posted.stdout), approvalLine: lineBeforeLast(posted.stdout) };
    }
    const committed = await sandbox.run(['commit']);
    assert.equal(committed.status, 0, committed.stderr);
    // One commit per revision of the run, newest first, as git log lists them.
    const revisions = fix.revisions.length;
    const commits = git(sandbox.box.repo, 'log', '--format=%s', `-${String(revisions)}`).split('\n');
    assert.equal(commits.length, revisions, 'commit made a commit per revision');
    return { outcome, steps: [...new Set(steps)], children, commits, published: null, approvalLine: null };
  } finally {
    sandbox.close();
  }
}

/** The labels of the workers a ledger shows finished with an answer. */
function completedLabels(events: readonly [string, Record<string, unknown>][]): Set<string> {
  const labels = new Map<string, string>();
  const completed = new Set<string>();
  for (const [kind, payload] of events) {
    if (kind === 'worker.launched') labels.set(String(payload.workerId), String(payload.label));
    if (kind === 'worker.finished' && payload.outcome === 'completed') completed.add(labels.get(String(payload.workerId)) ?? String(payload.workerId));
  }
  return completed;
}

/** The labels of the workers a ledger shows launched after its first `from` events. */
function launchedAfter(events: readonly [string, Record<string, unknown>][], from: number): string[] {
  return events.slice(from).flatMap(([kind, payload]) => (kind === 'worker.launched' ? [String(payload.label)] : []));
}

/** Each part of the contract a stop broke, with what broke it; an empty map when the run kept the contract. */
export function brokenParts(stopped: Stopped, expected: Reference): Map<ContractPart, string> {
  const broken = new Map<ContractPart, string>();
  const outcome = stopped.outcome!;
  if (stopped.point.kind === 'commit') return brokenAtCommit(stopped, expected);
  if (stopped.point.kind === 'publish') return brokenAtPublish(stopped, expected);
  // First: the command after the stop exits as the run with no stop exits.
  if (outcome.ran.status !== expected.outcome.ran.status) broken.set('exit', `exit ${String(outcome.ran.status)}: ${outcome.ran.stderr.trim().split('\n').slice(-2).join(' / ')}`);
  // Second: no worker that finished with an answer before the stop is launched again.
  const events = outcome.events;
  const settled = completedLabels(stopped.atStop);
  const again = launchedAfter(events, stopped.atStop.length).filter((label) => settled.has(label));
  if (again.length > 0) broken.set('launches', `launched again: ${[...new Set(again)].join(', ')}`);
  // Third: nothing false. The current check runs, the degraded units, the comparisons with the base, the runs the verdicts and the validations cite, and the files of each revision.
  const falsehoods: string[] = [];
  const checks = outcome.checks.filter((check) => !expected.outcome.checks.includes(check));
  if (checks.length > 0) falsehoods.push(`check runs ${checks.join(', ')}`);
  const degraded = outcome.degraded.filter((unit) => !expected.outcome.degraded.includes(unit));
  if (degraded.length > 0) falsehoods.push(`degraded ${degraded.join(', ')}`);
  const comparisons = outcome.comparisons.filter((comparison) => !expected.outcome.comparisons.includes(comparison));
  if (comparisons.length > 0) falsehoods.push(`comparisons with the base ${comparisons.join(', ')}`);
  // A stop never leaves a run without its assessment, nor gives it a second one (R13 of the risk of a change).
  if (JSON.stringify(outcome.assessments) !== JSON.stringify(expected.outcome.assessments)) falsehoods.push(`the assessments ${outcome.assessments.join(', ')} where the run with no stop has ${expected.outcome.assessments.join(', ')}`);
  // A stop never records the earlier judgments twice, and the command that resumes a run uses the entries it recorded, with the decisions they give (R22, R23 of what a review asks).
  if (JSON.stringify(outcome.carried) !== JSON.stringify(expected.outcome.carried)) falsehoods.push(`the earlier judgments ${JSON.stringify(outcome.carried)} where the run with no stop has ${JSON.stringify(expected.outcome.carried)}`);
  if (JSON.stringify(outcome.decisions) !== JSON.stringify(expected.outcome.decisions)) falsehoods.push(`the decisions ${JSON.stringify(outcome.decisions)} where the run with no stop has ${JSON.stringify(expected.outcome.decisions)}`);
  // A stop never drops a part of the explanation nor marks a finding unexplained that the run with no stop explains (R18 of the review on the pull request).
  if (JSON.stringify(outcome.explanation) !== JSON.stringify(expected.outcome.explanation)) falsehoods.push(`the explanation ${outcome.explanation.join(', ')} where the run with no stop has ${expected.outcome.explanation.join(', ')}`);
  // A stop never leaves a run without the answer of its valuer, nor gives it a second one (R9 of the review value of a finding).
  if (JSON.stringify(outcome.values) !== JSON.stringify(expected.outcome.values)) falsehoods.push(`the review values ${JSON.stringify(outcome.values)} where the run with no stop has ${JSON.stringify(expected.outcome.values)}`);
  const cited = outcome.cited.filter((run) => !expected.outcome.cited.includes(run));
  // A stop never names or resolves the related repositories twice, nor loses a tree the run with no stop reads (R17 of a review that reads related repositories).
  if (JSON.stringify(outcome.related) !== JSON.stringify(expected.outcome.related)) falsehoods.push(`the related repositories ${JSON.stringify(outcome.related)} where the run with no stop has ${JSON.stringify(expected.outcome.related)}`);
  // A stop after the record of what GitHub answered never asks it again (R9 of the related repositories of a listed owner).
  if (JSON.stringify(outcome.hostCalls) !== JSON.stringify(expected.outcome.hostCalls)) falsehoods.push(`the calls to GitHub ${JSON.stringify(outcome.hostCalls)} where the run with no stop has ${JSON.stringify(expected.outcome.hostCalls)}`);
  if (cited.length > 0 || outcome.cited.length !== expected.outcome.cited.length) falsehoods.push(`cited runs ${outcome.cited.join(', ')} where the run with no stop cites ${expected.outcome.cited.join(', ')}`);
  const fix = outcome.state.review?.fix ?? null;
  for (const revision of fix?.revisions ?? []) {
    const source = revision.source.kind === 'check' ? `check ${revision.source.check}` : revision.source.key;
    const foreign = revision.files.map((file) => file.path).filter((path) => !(allowedFiles[source] ?? []).includes(path));
    if (foreign.length > 0) falsehoods.push(`a revision of ${source} holds ${foreign.join(', ')}`);
  }
  if (falsehoods.length > 0) broken.set('nothing false', falsehoods.join('; '));
  // Fourth: the same report, patches and files as the run with no stop.
  const differences: string[] = [];
  if (outcome.report !== expected.outcome.report) differences.push(`report: ${firstDifference(outcome.report ?? '(none)', expected.outcome.report ?? '(none)')}`);
  const paths = [...new Set([...Object.keys(outcome.revised), ...Object.keys(expected.outcome.revised)])].sort();
  const otherwise = paths.filter((path) => outcome.revised[path] !== expected.outcome.revised[path]);
  if (otherwise.length > 0) differences.push(`patches change ${otherwise.join(', ')} otherwise`);
  for (const [path, text] of Object.entries(expected.outcome.files)) if (outcome.files[path] !== text) differences.push(`file ${path}`);
  if (differences.length > 0) broken.set('report', differences.join('; '));
  // Fifth: no process of the stopped engine outlives it, and no worktree of the base outlives the run (R11 of the facts before a merge).
  const orphans = [...(stopped.orphans.length === 0 ? [] : [`alive after the stop: ${stopped.orphans.join(', ')}`]), ...(outcome.baseTrees.length === 0 ? [] : [`worktrees of the base left: ${outcome.baseTrees.join(', ')}`]), ...(outcome.relatedTrees.length === 0 ? [] : [`related trees left: ${outcome.relatedTrees.join(', ')}`])];
  if (orphans.length > 0) broken.set('no orphan', orphans.join('; '));
  return broken;
}

/** The parts a stop of `commit` broke: the command after it exits 0 and the branch holds the commits of the run with no stop. */
function brokenAtCommit(stopped: Stopped, expected: Reference): Map<ContractPart, string> {
  const broken = new Map<ContractPart, string>();
  const ran = stopped.after.at(-1)!;
  if (ran.status !== 0) broken.set('exit', `exit ${String(ran.status)}: ${ran.stderr.trim().split('\n').slice(-2).join(' / ')}`);
  const commits = stopped.outcome!.state.review?.fix?.commits.flatMap((series) => series.commits.map((made) => made.subject)) ?? [];
  if (JSON.stringify([...commits].reverse()) !== JSON.stringify(expected.commits)) broken.set('nothing false', `the ledger holds the commits ${JSON.stringify(commits)}, not ${JSON.stringify([...expected.commits].reverse())}`);
  return broken;
}

/** The last line a command printed. */
const lastLine = (text: string): string => text.trimEnd().split('\n').at(-1) ?? '';

/** The line printed before the last line of `text`, or null when it has one line at most. */
const lineBeforeLast = (text: string): string | null => text.trimEnd().split('\n').at(-2) ?? null;

/**
 * The parts a stop of `publish` broke (R13, "A stop" of the design of the
 * review on the pull request): the command after it exits 0 and prints
 * the URL of the run with no stop; and nothing false, the ledger records
 * one review posted and no review the stand-in for `gh` does not hold, and
 * the stand-in holds one review of the run, never two.
 */
function brokenAtPublish(stopped: Stopped, expected: Reference): Map<ContractPart, string> {
  const broken = new Map<ContractPart, string>();
  const ran = stopped.after.at(-1)!;
  if (ran.status !== 0 || lastLine(ran.stdout) !== expected.published) broken.set('exit', `exit ${String(ran.status)}, last line ${JSON.stringify(lastLine(ran.stdout))} where the run with no stop prints ${JSON.stringify(expected.published)}: ${ran.stderr.trim().split('\n').slice(-2).join(' / ')}`);
  else if (lineBeforeLast(ran.stdout) !== expected.approvalLine) broken.set('exit', `the line before the URL is ${JSON.stringify(lineBeforeLast(ran.stdout))} where the run with no stop prints ${JSON.stringify(expected.approvalLine)}`);
  const { held, posted, heldApprovals, postedApprovals } = stopped.outcome!.reviews;
  const falsehoods = [
    ...(posted.length === 1 ? [] : [`the ledger records ${String(posted.length)} reviews posted`]),
    ...posted.filter((id) => !held.includes(id)).map((id) => `the ledger records review ${String(id)}, which GitHub does not hold`),
    ...(held.length <= 1 ? [] : [`GitHub holds ${String(held.length)} reviews of the run`]),
    // The ledger never records an approval as posted that GitHub does not hold as an approval (R8 of the review that approves).
    ...postedApprovals.filter((id) => !heldApprovals.includes(id)).map((id) => `the ledger records review ${String(id)} as an approval, which GitHub does not hold as one`),
  ];
  if (falsehoods.length > 0) broken.set('nothing false', falsehoods.join('; '));
  return broken;
}

/** Where two texts first differ, as the line of each. */
function firstDifference(actual: string, expected: string): string {
  const a = actual.split('\n');
  const b = expected.split('\n');
  const index = a.findIndex((line, at) => line !== b[at]);
  const at = index === -1 ? Math.min(a.length, b.length) : index;
  return `line ${String(at + 1)}: ${JSON.stringify(a[at] ?? '(end)')} where the run with no stop has ${JSON.stringify(b[at] ?? '(end)')}`;
}

/**
 * Every point of the reference: each step in the order of its first
 * record, each child start, the two points of `commit` after a fix
 * run, which alone has something to commit, and the two of `publish`
 * after a read-only run of a pull request, which alone is posted. The append of
 * the report is not one: the run is complete after it, and a stop there
 * cuts no work (Risks of resumable runs). A point just before an append is
 * not one either: the point after the step before it stands for it, as
 * `worktree remove after` stands for the point just before the end of
 * `base-checks`, which the fixed set of the contract names.
 */
export function everyPoint(expected: Reference): Point[] {
  const commit = expected.outcome.state.review?.fix === null ? [] : [pointOf('update-ref before'), pointOf('update-ref after')];
  const publish = expected.published === null ? [] : [pointOf('post before'), pointOf('post after')];
  return [...expected.steps.filter((name) => !name.startsWith('report.written')).map(pointOf), ...expected.children.map(pointOf), ...commit, ...publish];
}

/** Whether the reference has the point `name`: a step, a child's start, a point of `commit`, or one of `publish` when it posted, and a point before an append when it has that append. */
export const hasPoint = (expected: Reference, name: string): boolean =>
  [...expected.steps, ...expected.children, 'update-ref before', 'update-ref after', ...(expected.published === null ? [] : ['post before', 'post after'])].includes(name.startsWith('before ') ? name.slice('before '.length) : name);

