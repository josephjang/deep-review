import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { main } from '../../src/command.ts';
import { cloneConfigPath, operatorConfigPath } from '../../src/config/files.ts';
import { dedicatedFlagValues } from '../../src/config/flags.ts';
import { flagLayerOf, parseSetFlag } from '../../src/config/resolve.ts';
import { configurationSource } from '../../src/config/source.ts';
import type { NewEvent } from '../../src/checkpoint/checkpoint.ts';
import type { PublishPosted, PublishPostedV2, PublishPrepared, PublishPreparedV6 } from '../../src/checkpoint/events.ts';
import { GitHubCallError } from '../../src/github/errors.ts';
import type { Gh } from '../../src/github/gh.ts';
import { resolvePullRequestScope, type ReviewOptions, type ReviewOutcome, type ScopeSource } from '../../src/review/controller.ts';
import { flagCheckSettings } from '../../src/review/checks/discover.ts';
import { recordedAnswerOf } from '../../src/review/explanation.ts';
import { captureScope } from '../../src/scope/capture.ts';
import { PublicationOpenError, ReviewRefusedError } from '../../src/review/errors.ts';
import { acquireRunLock, acquireStartLock } from '../../src/review/lock.ts';
import { findingMarker, lastLineMarker, publicationMarker } from '../../src/review/markers.ts';
import { publishRun, type PublishOptions, type PublishOutcome } from '../../src/review/publish.ts';
import { refreshReportCopy } from '../../src/review/report-copy.ts';
import { describeRun } from '../../src/review/status.ts';
import { claudeAdapter } from '../../src/runtime/claude.ts';
import { fakeGh, fakeGhCalls, fakeGhHeld, fakeGhWith, type FakeGhStep } from '../helpers/fake-gh.ts';
import { deciderAnswer, type Script } from '../helpers/fake-runtime.ts';
import { fixingReviewScript, found, reviewScript } from '../helpers/fix-pass-fixture.ts';
import { fakeClaude } from '../helpers/launcher.ts';
import { git } from '../helpers/repository.ts';
import { cliEntry, reportText, ReviewSandbox, sandboxConcurrency, withoutResponses } from '../helpers/review-sandbox.ts';

/** The commits of the sandbox's change: the head of the pull request, and the merge base. */
const commitsOf = (box: ReviewSandbox): { head: string; base: string } => ({ head: git(box.repo, 'rev-parse', 'HEAD'), base: git(box.repo, 'rev-parse', 'HEAD~1') });

/** The head of the base branch that GitHub gives. */
const baseHead = 'd'.repeat(40);

/** The files GitHub lists for the sandbox's change, with their patches: every line of src/a.ts but its third and of src/b.ts added, so SCAN-1 at src/a.ts:2 and SCAN-2 at src/b.ts:1 go on their lines. */
const patchedFiles = [
  { filename: 'src/a.ts', status: 'modified', patch: '@@ -1,3 +1,7 @@\n-export function parse(text: string) {\n-  return text.length;\n+export function parse(text: string | null) {\n+  return text!.length;\n }\n+\n+export function other() {\n+  return parse(null);\n+}' },
  { filename: 'src/b.ts', status: 'added', patch: '@@ -0,0 +1 @@\n+export const b = parse("x");' },
  { filename: 'src/gone.ts', status: 'removed', patch: '@@ -1 +0,0 @@\n-export const gone = 1;' },
];

/** Pull request #42 as GitHub answers it, of the sandbox's change unless `overrides` says otherwise. */
const pullRequestBody = (head: string, overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  html_url: 'https://github.com/acme/widgets/pull/42',
  number: 42,
  state: 'open',
  merged: false,
  head: { sha: head },
  base: { ref: 'main' },
  changed_files: patchedFiles.length,
  title: 'Parse with a guard',
  body: 'Why the parser needs a guard.',
  user: { login: 'octo-author' },
  ...overrides,
});

/** What `gh` answers when `review --pr 42` reads the pull request, by its number. */
function reviewSteps(box: ReviewSandbox): FakeGhStep[] {
  const { head, base } = commitsOf(box);
  return [
    { endpoint: 'repos/{owner}/{repo}/pulls/42', pages: [{ body: pullRequestBody(head) }] },
    { endpoint: 'repos/acme/widgets/git/ref/heads/main', pages: [{ body: { object: { sha: baseHead } } }] },
    { endpoint: `repos/acme/widgets/compare/${baseHead}...${head}`, pages: [{ body: { merge_base_commit: { sha: base } } }] },
    { endpoint: 'repos/acme/widgets/pulls/42/files?per_page=100', pages: [{ body: patchedFiles }] },
  ];
}

/** The scope of `review --pr 42`, with `paths`, read through `gh`. */
const pullRequestSource = (box: ReviewSandbox, gh: Gh, paths: string[] = []): ScopeSource => ({
  named: true,
  pullRequest: true,
  choice: () => ({ mode: 'pull-request', request: { pullRequest: { number: 42, repository: null }, paths } }),
  request: () => resolvePullRequestScope(box.repo, { pullRequest: { number: 42, repository: null }, paths }, gh),
});

/** How `publish` meets the pull request: as it was reviewed, unless `change` says otherwise, and the post as `post` answers it. */
interface PublishScript {
  readonly pullRequest?: Record<string, unknown>;
  readonly mergeBase?: string;
  readonly post?: Partial<FakeGhStep>;
}

/** What `gh` answers when `publish` posts the review of pull request #42: the pull request by its URL, the head of its base branch, the merge base, its files, the post, and what GitHub holds after it. */
function publishSteps(box: ReviewSandbox, change: PublishScript = {}): FakeGhStep[] {
  const { head, base } = commitsOf(box);
  return [
    { endpoint: 'repos/acme/widgets/pulls/42', pages: [{ body: pullRequestBody(head, change.pullRequest) }] },
    { endpoint: 'repos/acme/widgets/git/ref/heads/main', pages: [{ body: { object: { sha: baseHead } } }] },
    { endpoint: `repos/acme/widgets/compare/${baseHead}...${head}`, pages: [{ body: { merge_base_commit: { sha: change.mergeBase ?? base } } }] },
    { endpoint: 'repos/acme/widgets/pulls/42/files?per_page=100', pages: [{ body: patchedFiles }] },
    { method: 'POST', endpoint: 'repos/acme/widgets/pulls/42/reviews', held: true, ...change.post },
    { endpoint: 'repos/acme/widgets/pulls/42/reviews?per_page=100', held: true },
    { endpoint: 'repos/acme/widgets/pulls/42/reviews/1/comments?per_page=100', held: true },
  ];
}

/** A sandbox whose read-only run of pull request #42 reviewed `reviewScript` to its report, with `paths` when given. */
async function reviewed(t: TestContext, paths: string[] = [], script: Script = reviewScript): Promise<ReviewSandbox> {
  const box = ReviewSandbox.forTest(t, script);
  const { gh } = fakeGhWith(t, [...reviewSteps(box), ...reviewSteps(box)]);
  reportText(await box.review('claude', { scope: pullRequestSource(box, gh, paths) }));
  return box;
}

/** A `gh` for `publish` whose script `steps` gives, sharing the script of `held`, the one that holds what was posted, when given. */
function publishGh(t: TestContext, steps: readonly FakeGhStep[], held?: { readonly script: string }, timeoutMs?: number): { gh: Gh; script: string } {
  const made = fakeGhWith(t, steps, timeoutMs);
  if (held === undefined) return made;
  // The reviews GitHub holds stay across the commands of one test, as GitHub keeps them.
  writeFileSync(`${made.script}.held`, JSON.stringify(fakeGhHeld(held.script)));
  return made;
}

/** Publish the run of `box` with `gh`, the lines it logs gathered. */
function publishWith(box: ReviewSandbox, gh: Gh | (() => Gh), change: Partial<PublishOptions> = {}): { outcome: PublishOutcome; logs: string[] } {
  const logs: string[] = [];
  const outcome = publishRun({ checkpoint: box.checkpoint, worktree: box.repo, gitCommon: join(box.repo, '.git'), gh: typeof gh === 'function' ? gh : () => gh, engineEntry: cliEntry, environment: {}, log: (line) => logs.push(line), ...change });
  return { outcome, logs };
}

/** The refusal `act` throws, which must say `message`. */
function refused(act: () => unknown, message: RegExp): void {
  assert.throws(act, (error: unknown) => error instanceof ReviewRefusedError && message.test(error.message));
}

/** The events of the run of `publish`, as kind and payload. */
const publications = (box: ReviewSandbox): [string, Record<string, unknown>][] => box.events(box.run().id).filter(([kind]) => kind.startsWith('publish.'));

/** The calls of a script that write to GitHub. */
const writes = (script: string): number => fakeGhCalls(script).filter((call) => call.args.includes('POST')).length;

/** The posts of a review of a script, with no other write call, as the read of the account that posts. */
const reviewPosts = (script: string): number => fakeGhCalls(script).filter((call) => call.args.includes('POST') && call.args.includes('repos/acme/widgets/pulls/42/reviews')).length;

const reviewUrl = 'https://github.com/acme/widgets/pull/42#pullrequestreview-1';

/** The line that names the form of the review of a run that recorded the default, in a dry run and, after the name of the run, in the log (R18 of the review that gives requests). */
const formLine = 'The form of the review: publish.form = report, set by the default.';

// R7, R8, R13, R14 of the review on the pull request, and "Publish" of its design.
describe('publish', { timeout: 900_000, concurrency: sandboxConcurrency }, () => {
  it('posts the title from the Codex writer on the line it read even when another read exits 1', async (t) => {
    const box = ReviewSandbox.forTest(t, { ...reviewScript, writer: { readWriterFiles: true } });
    const reading = fakeGhWith(t, reviewSteps(box));
    reportText(await box.review('codex', { scope: pullRequestSource(box, reading.gh) }));
    const state = box.run();
    const writers = Object.values(state.workers).filter((worker) => worker.launch.label === 'writer explanation:explanation');
    assert.deepEqual(writers.map(({ launch }) => [launch.access, launch.shell]), [['read-only', true]], box.logs.join('\n'));
    const writer = writers[0]!;
    assert.ok(writer.status === 'finished' && writer.finish.outcome === 'completed');
    const stream = box.checkpoint.evidence.read(writer.finish.stdout).toString('utf8');
    const events = stream.trim().split('\n').map((line) => JSON.parse(line) as { type: string; item?: { type: string; exit_code: number } });
    assert.deepEqual(events.filter((event) => event.type === 'item.completed' && event.item?.type === 'command_execution').map((event) => event.item!.exit_code), [0, 1]);
    const recorded = state.explanation!;
    assert.deepEqual([recorded.version, recorded.workerId, recorded.dropped, recorded.unexplained], [5, writer.launch.workerId, [], ['SCAN-2']]);
    const answer = recordedAnswerOf(recorded, box.checkpoint.evidence, state.review!)!;
    const title = 'The parser reads length on null';
    assert.deepEqual(answer.findings.map((finding) => [finding.id, finding.unexplained ? null : finding.title]), [['SCAN-1', title], ['SCAN-2', null]]);
    assert.deepEqual(answer.left?.map((entry) => entry.id), ['SWEEP-1']);

    const { gh, script } = publishGh(t, publishSteps(box));
    assert.equal(publishWith(box, gh).outcome.kind, 'posted');
    const comment = fakeGhHeld(script)[0]!.comments.find((entry) => entry.path === 'src/a.ts' && entry.line === 2)!;
    assert.equal(lastLineMarker(comment.body), findingMarker(state.id, 'SCAN-1'));
    assert.ok(comment.body.split('\n')[0]!.includes(title), comment.body);
  });

  it('posts one review, a comment on the head the run reviewed, with a comment on the line of each fix, records it before the post and after, names it in the report and status, and posts nothing the second time', async (t) => {
    const box = await reviewed(t);
    const { gh, script } = publishGh(t, publishSteps(box));
    const runId = box.run().id;
    let locks: string[] = [];
    let copy = '';
    const { outcome, logs } = publishWith(box, gh, {
      beforePost: () => {
        // The start lock is free once the run's lock is held, and the run's lock is held through the post.
        acquireStartLock(box.checkpoint.root)();
        assert.throws(() => acquireRunLock(box.checkpoint.root, runId), (error: unknown) => error instanceof ReviewRefusedError && error.code === 'lock-held');
        locks = ['start lock free', 'run lock held'];
      },
      refreshCopy: (run) => {
        copy = readFileSync(refreshReportCopy(box.checkpoint, run, { engineEntry: cliEntry, adapter: claudeAdapter, continueRoles: () => null }, () => {})!, 'utf8');
      },
    });
    assert.deepEqual(locks, ['start lock free', 'run lock held']);
    assert.deepEqual(outcome, { kind: 'posted', runId, url: reviewUrl, how: 'posted', comments: 2, approvalLine: null });
    assert.deepEqual(logs, [`run ${runId}: ${formLine}`]);
    // GitHub holds one review, a comment on the head, with a comment on the line of each fix, each marked on its last line.
    const { head } = commitsOf(box);
    const [held, ...more] = fakeGhHeld(script);
    assert.deepEqual(more, []);
    assert.deepEqual([held!.event, held!.commit, lastLineMarker(held!.body)], ['COMMENT', head, publicationMarker(runId, 1)]);
    assert.deepEqual(held!.comments.map((comment) => [comment.path, comment.line, lastLineMarker(comment.body)]), [['src/a.ts', 2, findingMarker(runId, 'SCAN-1')], ['src/b.ts', 1, findingMarker(runId, 'SCAN-2')]]);
    // The ledger records the publication with what was sent frozen, then the review and each comment matched by its marker.
    const events = publications(box);
    assert.deepEqual(events.map(([kind]) => kind), ['publish.prepared', 'publish.posted']);
    const prepared = events[0]![1] as PublishPrepared;
    const post = fakeGhCalls(script).find((call) => call.args.includes('POST'))!;
    assert.equal(box.checkpoint.evidence.read(prepared.payload).toString('utf8'), post.stdin, 'the frozen payload is what was posted');
    assert.deepEqual([prepared.marker, prepared.target, prepared.commit], [publicationMarker(runId, 1), { host: 'github.com', owner: 'acme', repository: 'widgets', number: 42 }, head]);
    assert.deepEqual(prepared.places, [{ finding: 'SCAN-1', place: 'line', reason: 'on-the-diff' }, { finding: 'SCAN-2', place: 'line', reason: 'on-the-diff' }, { finding: 'SWEEP-1', place: 'body', reason: 'left' }]);
    const posted = events[1]![1] as PublishPosted;
    assert.deepEqual(posted.review, { id: 1, url: reviewUrl });
    assert.deepEqual(posted.comments, [
      { finding: 'SCAN-1', comment: { id: 1001, url: 'https://github.com/acme/widgets/pull/42#discussion_r1001' } },
      { finding: 'SCAN-2', comment: { id: 1002, url: 'https://github.com/acme/widgets/pull/42#discussion_r1002' } },
    ]);
    // "About this run" and status name the review (R6).
    assert.match(copy, /^Pull request: https:\/\/github\.com\/acme\/widgets\/pull\/42\nReview: https:\/\/github\.com\/acme\/widgets\/pull\/42#pullrequestreview-1$/m);
    const described = describeRun(box.run(), claudeAdapter, (reference) => box.checkpoint.evidence.pathOf(reference));
    assert.ok(described.lines.includes(`Review: ${reviewUrl}`), described.lines.join('\n'));
    assert.equal(described.json.postedReview, reviewUrl);
    // A run posted is posted once: the second publish prints its URL and calls GitHub not at all.
    const calls = fakeGhCalls(script).length;
    const again = publishWith(box, () => assert.fail('a posted run calls no gh'));
    assert.deepEqual(again.outcome, { kind: 'posted', runId, url: reviewUrl, how: 'earlier', comments: 2, approvalLine: null });
    assert.equal(fakeGhCalls(script).length, calls);
    assert.equal(publications(box).length, 2);
  });

  it('prints in a dry run the body, each comment with its path and line, and the place of each finding, making no write call and recording nothing', async (t) => {
    const box = await reviewed(t);
    const { gh, script } = publishGh(t, publishSteps(box));
    const { outcome } = publishWith(box, gh, { dryRun: true });
    assert.equal(outcome.kind, 'dry-run');
    const text = outcome.kind === 'dry-run' ? outcome.lines.join('\n') : '';
    const runId = box.run().id;
    assert.ok(text.startsWith(`Dry run: run ${runId} would post one review to https://github.com/acme/widgets/pull/42, on its head ${commitsOf(box).head}; nothing is posted or recorded.\n${formLine}\nWhere each finding goes:\n- 1 (SCAN-1): a comment on src/a.ts:2\n- 2 (SCAN-2): a comment on src/b.ts:1\n- 3 (SWEEP-1): in the body, left as is (src/a.ts:5)\nLeft out of the body to fit: nothing.\nSecrets replaced by the cleaning: 0.\n`), text);
    assert.match(text, /^--- The body of the review, \d+ characters ---\n## deep-review's review of this pull request/m);
    assert.ok(text.includes(`<!-- ${publicationMarker(runId, 1)} -->\n--- The end of the body ---`), text);
    assert.match(text, /^--- The comment of finding 1 \(SCAN-1\) on src\/a\.ts:2, \d+ characters ---$/m);
    assert.match(text, /^--- The comment of finding 2 \(SCAN-2\) on src\/b\.ts:1, \d+ characters ---$/m);
    assert.equal(writes(script), 0, 'no write call');
    assert.deepEqual(fakeGhCalls(script).map((call) => call.args.at(-1)), ['repos/acme/widgets/pulls/42', 'repos/acme/widgets/git/ref/heads/main', `repos/acme/widgets/compare/${baseHead}...${commitsOf(box).head}`, 'repos/acme/widgets/pulls/42/files?per_page=100']);
    assert.deepEqual(publications(box), []);
  });

  it('posts a review whose body is longer than GitHub takes, leaving out what the order takes, records it, and logs what it left out in order (R1, R9 of the review that always posts)', async (t) => {
    // Twelve findings from each of four finders, each with a long account, all fixes in src/a.ts, of which GitHub gives no diff, so each is in full in the body and the writer explains none.
    const many = (angle: string): Record<string, unknown> => ({ output: { candidates: Array.from({ length: 12 }, (_, index) => found('src/a.ts', 1 + (index % 7), `${angle} defect ${String(index)}`)).map((candidate) => ({ ...candidate, detail: `${String(candidate.detail)} ${'d'.repeat(1900)}` })) } });
    const script: Script = { triage: reviewScript.triage!, 'finder-RIPPLE': many('RIPPLE'), 'finder-FOOTGUNS': many('FOOTGUNS'), 'finder-REMOVALS': many('REMOVALS'), 'finder-WRAPPERS': many('WRAPPERS') };
    const box = await reviewed(t, [], script);
    const steps = publishSteps(box).map((step) => (step.endpoint === 'repos/acme/widgets/pulls/42/files?per_page=100' ? { ...step, pages: [{ body: patchedFiles.map((file) => (file.filename === 'src/a.ts' ? { filename: file.filename, status: file.status } : file)) }] } : step));
    const dry = publishWith(box, publishGh(t, steps).gh, { dryRun: true });
    const dryLines = dry.outcome.kind === 'dry-run' ? dry.outcome.lines : [];
    const leftOut = dryLines.find((line) => line.startsWith('Left out of the body to fit: '))!;
    assert.match(leftOut, /^Left out of the body to fit: the explanation that is the same in each review, then the reasons for the grade of the risk, then the recorded decision of findings (\d+, )*\d+(, then the list of the minor findings, then the text of findings? (\d+, )*\d+)?\.$/);
    const { gh, script: ghScript } = publishGh(t, steps);
    const { outcome, logs } = publishWith(box, gh);
    assert.equal(outcome.kind, 'posted');
    const [held] = fakeGhHeld(ghScript);
    assert.ok(held!.body.length <= 60_000, String(held!.body.length));
    assert.ok(held!.body.includes('This review does not hold all of the run'), held!.body.slice(0, 2000));
    assert.equal(lastLineMarker(held!.body), publicationMarker(box.run().id, 1));
    assert.deepEqual(publications(box).map(([kind]) => kind), ['publish.prepared', 'publish.posted']);
    assert.deepEqual(logs, [`run ${box.run().id}: ${formLine}`, `run ${box.run().id}: the review leaves out pieces to fit the length GitHub takes, as the notice at its top says. ${leftOut}`]);
  });

  it('posts the review all the same when git cannot read the commits of the change, and logs why (TD4 of the core of the change on the pull request)', async (t) => {
    const box = await reviewed(t);
    const { gh, script } = publishGh(t, publishSteps(box));
    const runId = box.run().id;
    // A worktree git cannot read: the run is named, so it is not chosen there, and git reads the commits there.
    const unreadable = join(box.directory, 'not-a-repository');
    mkdirSync(unreadable);
    const { outcome, logs } = publishWith(box, gh, { runId, worktree: unreadable });
    assert.deepEqual(outcome, { kind: 'posted', runId, url: reviewUrl, how: 'posted', comments: 2, approvalLine: null });
    assert.equal(writes(script), 1);
    assert.equal(logs.length, 2, logs.join('\n'));
    assert.equal(logs[0], `run ${runId}: ${formLine}`);
    assert.ok(logs[1]!.startsWith(`run ${runId}: could not read the commits of the change, so the review names each commit of the core's reason as code with no link: git rev-list `), logs.join('\n'));
  });

  it('leaves the publication open with exit 1 on a timeout; a dry run says the next publish records it as not found, and the next publish does, then posts once', async (t) => {
    const box = await reviewed(t);
    const runId = box.run().id;
    const hung = publishGh(t, publishSteps(box, { post: { hang: true } }), undefined, 10_000);
    assert.throws(() => publishWith(box, hung.gh), (error: unknown) => error instanceof PublicationOpenError && error.message.includes(`gh did not finish within 10 s and was ended; GitHub may have made the review or not, so the publication ${publicationMarker(runId, 1)} stays open`));
    assert.deepEqual(publications(box).map(([kind]) => kind), ['publish.prepared']);
    // A dry run settles nothing: it says what the next publish records, and goes on as if the publication were dropped.
    const dry = publishGh(t, publishSteps(box), hung);
    const { outcome } = publishWith(box, dry.gh, { dryRun: true });
    const text = outcome.kind === 'dry-run' ? outcome.lines.join('\n') : '';
    assert.ok(text.includes(`run ${runId}: no review of the pull request carries the marker of the publication ${publicationMarker(runId, 1)}, which a stop left open; the next deep-review publish records it as not found and posts the review below.`), text);
    assert.ok(text.includes(`<!-- ${publicationMarker(runId, 2)} -->`), 'the review below is the second publication');
    assert.equal(writes(dry.script), 0);
    assert.deepEqual(publications(box).map(([kind]) => kind), ['publish.prepared']);
    // The next publish records it as not found and posts once.
    const next = publishGh(t, publishSteps(box), hung);
    const posted = publishWith(box, next.gh);
    assert.deepEqual(posted.outcome, { kind: 'posted', runId, url: reviewUrl, how: 'posted', comments: 2, approvalLine: null });
    assert.ok(posted.logs.includes(`run ${runId}: no review of the pull request carries the marker of the publication ${publicationMarker(runId, 1)}, which a stop left open; it is recorded as not found, and the review is posted now`), posted.logs.join('\n'));
    assert.deepEqual(publications(box).map(([kind, payload]) => [kind, payload.marker, payload.reason]), [['publish.prepared', publicationMarker(runId, 1), undefined], ['publish.dropped', publicationMarker(runId, 1), 'not-found'], ['publish.prepared', publicationMarker(runId, 2), undefined], ['publish.posted', publicationMarker(runId, 2), undefined]]);
    assert.equal(fakeGhHeld(next.script).length, 1, 'GitHub holds one review of the run');
    for (const comment of fakeGhHeld(next.script)[0]!.comments) assert.match(comment.body, /^\*\*Finding \d+ \([^\n]+\*\*\n\nNeeds from a person: /);
  });

  it('leaves the publication open with exit 1 on a 5xx; a dry run names the review that carries its marker, and the next publish records it as posted, its comments matched by their markers, posting nothing', async (t) => {
    const box = await reviewed(t);
    const runId = box.run().id;
    // GitHub made the review, and answered 502.
    const failed = publishGh(t, publishSteps(box, { post: { pages: [{ status: 502, body: { message: 'Server Error' } }] } }));
    assert.throws(() => publishWith(box, failed.gh), (error: unknown) => error instanceof PublicationOpenError && /GitHub answered 502: Server Error; GitHub may have made the review or not/.test(error.message));
    assert.equal(fakeGhHeld(failed.script).length, 1);
    const dry = publishGh(t, publishSteps(box), failed);
    const { outcome } = publishWith(box, dry.gh, { dryRun: true });
    assert.deepEqual(outcome, { kind: 'dry-run', runId, lines: [`run ${runId}: the publication ${publicationMarker(runId, 1)}, which a stop left open, is on the pull request as ${reviewUrl}; the next deep-review publish records it as posted, with 2 comments, and posts nothing.`, reviewUrl] });
    assert.deepEqual(publications(box).map(([kind]) => kind), ['publish.prepared']);
    const next = publishGh(t, publishSteps(box), failed);
    const settled = publishWith(box, next.gh);
    assert.deepEqual(settled.outcome, { kind: 'posted', runId, url: reviewUrl, how: 'settled', comments: 2, approvalLine: null });
    assert.equal(writes(next.script) + writes(dry.script), 0, 'posted nothing');
    const posted = publications(box).at(-1)!;
    assert.equal(posted[0], 'publish.posted');
    assert.deepEqual((posted[1] as PublishPosted).comments.map((entry) => entry.finding), ['SCAN-1', 'SCAN-2']);
    assert.equal(fakeGhHeld(next.script).length, 1);
  });

  it('records a refusal of GitHub as not posted, with its status and message, and names the action of each status: the message of a 422, the wait of a 403 or 429 with retry-after or with no requests left, the account of a 401 or 404, and the token of a 403 with neither', async (t) => {
    const box = await reviewed(t);
    const runId = box.run().id;
    const cases: [Partial<FakeGhStep>, RegExp][] = [
      [{ held: false, pages: [{ status: 422, body: { message: 'Unprocessable Entity', errors: ['Line must be part of the diff'] } }] }, /GitHub refused the review of pull request #42 of acme\/widgets with 422: Unprocessable Entity: Line must be part of the diff; nothing was posted, and the publication deep-review publication \S+ 1 is recorded as not posted; answer what GitHub says/],
      [{ held: false, pages: [{ status: 403, headers: { 'Retry-After': '60' }, body: { message: 'You have exceeded a secondary rate limit' } }] }, /with 403: You have exceeded a secondary rate limit; .*; GitHub limits how fast an account posts; wait 60 seconds and run deep-review publish again$/],
      [{ held: false, pages: [{ status: 429, headers: { 'Retry-After': '30' }, body: { message: 'Too Many Requests' } }] }, /with 429: Too Many Requests; .*; GitHub limits how fast an account posts; wait 30 seconds and run deep-review publish again$/],
      [{ held: false, pages: [{ status: 404, body: { message: 'Not Found' } }] }, /run `gh auth login --hostname github\.com`, or set GH_TOKEN with an account that can write to pull request #42 of acme\/widgets/],
      [{ held: false, pages: [{ status: 403, headers: { 'X-RateLimit-Remaining': '4999' }, body: { message: 'Resource not accessible by integration' } }] }, /the account or the token that gh uses cannot write to pull request #42 of acme\/widgets, as the token of a workflow on a pull request from a fork cannot/],
      [{ held: false, pages: [{ status: 403, headers: { 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': '1793620800' }, body: { message: 'API rate limit exceeded for installation ID 1' } }] }, /with 403: API rate limit exceeded for installation ID 1; .*; GitHub limits how many requests an account makes an hour; wait until 2026-11-02T12:00:00\.000Z and run deep-review publish again$/],
    ];
    for (const [post, message] of cases) {
      const { gh, script } = publishGh(t, publishSteps(box, { post }));
      refused(() => publishWith(box, gh), message);
      assert.equal(fakeGhHeld(script).length, 0);
    }
    const events = publications(box);
    assert.deepEqual(events.map(([kind, payload]) => [kind, payload.reason, payload.status]), cases.flatMap((_, index) => [['publish.prepared', undefined, undefined], ['publish.dropped', 'refused', [422, 403, 429, 404, 403, 403][index]]]));
    assert.equal(events[1]![1].message, 'Unprocessable Entity: Line must be part of the diff');
    assert.equal(events.at(-2)![1].marker, publicationMarker(runId, 6));
  });

  it('refuses a pull request that is closed or merged, a head that moved, a merge base that moved, gh that is missing and gh with no account, posting nothing and recording nothing', async (t) => {
    const box = await reviewed(t);
    const { head, base } = commitsOf(box);
    const cases: [readonly FakeGhStep[], RegExp][] = [
      [publishSteps(box, { pullRequest: { state: 'closed' } }), /^pull request #42 of acme\/widgets is closed, and deep-review posts to an open pull request only/],
      [publishSteps(box, { pullRequest: { state: 'closed', merged: true } }), /is merged, and deep-review posts to an open pull request only/],
      [publishSteps(box, { pullRequest: { head: { sha: 'e'.repeat(40) } } }), new RegExp(`^the head of pull request #42 of acme/widgets is ${'e'.repeat(40)} now, not ${head}, .*gh pr checkout 42.*deep-review review --pr 42$`)],
      [publishSteps(box, { mergeBase: 'f'.repeat(40) }), new RegExp(`^the merge base of pull request #42 of acme/widgets with its base branch main is ${'f'.repeat(40)} now, not ${base}, `)],
      [[{ endpoint: 'repos/acme/widgets/pulls/42', noAccount: true }], /gh has no account for github\.com; run `gh auth login --hostname github\.com`, or set GH_TOKEN/],
    ];
    for (const [steps, message] of cases) {
      const { gh, script } = publishGh(t, steps);
      refused(() => publishWith(box, gh), message);
      assert.equal(writes(script), 0);
    }
    const missing = { executable: join(box.directory, 'no-gh'), args: [], cwd: box.repo };
    refused(() => publishWith(box, missing), /could not be started .*install the GitHub CLI, gh, or set github\.executable to its path/);
    assert.deepEqual(publications(box), []);
  });

  it('refuses a 404 of the head of the base branch or of the comparison as a branch or a commit GitHub no longer has, not as an account that cannot read the pull request', async (t) => {
    const box = await reviewed(t);
    const notFound = (endpoint: string): FakeGhStep[] => publishSteps(box).map((step) => (step.endpoint.startsWith(endpoint) ? { ...step, pages: [{ status: 404, body: { message: 'Not Found' } }] } : step));
    const action = /; the base branch main or a commit of its comparison with the head is no longer on GitHub; review the pull request again with deep-review review --pr 42; nothing was posted or recorded$/;
    const cases: [readonly FakeGhStep[], RegExp][] = [
      [notFound('repos/acme/widgets/git/ref/heads/'), new RegExp(`^reading the head of branch main: GitHub answered 404: Not Found${action.source}`)],
      [notFound('repos/acme/widgets/compare/'), new RegExp(`^comparing ${baseHead} with ${commitsOf(box).head}: GitHub answered 404: Not Found${action.source}`)],
    ];
    for (const [steps, message] of cases) {
      const { gh, script } = publishGh(t, steps);
      refused(() => publishWith(box, gh), message);
      assert.equal(writes(script), 0);
    }
    assert.deepEqual(publications(box), []);
  });

  it('ends a 5xx of a read before the post with exit 1, not a refusal, saying nothing was posted or recorded', async (t) => {
    const box = await reviewed(t);
    const failing = (endpoint: string, status: number): FakeGhStep[] => publishSteps(box).map((step) => (step.endpoint === endpoint ? { ...step, pages: [{ status, body: { message: 'Bad Gateway' } }] } : step));
    for (const steps of [failing('repos/acme/widgets/pulls/42', 502), failing('repos/acme/widgets/pulls/42/files?per_page=100', 503)]) {
      const { gh, script } = publishGh(t, steps);
      assert.throws(() => publishWith(box, gh), (error: unknown) => error instanceof GitHubCallError && !(error instanceof ReviewRefusedError) && /GitHub answered 50[23]: Bad Gateway; nothing was posted or recorded$/.test(error.message));
      assert.equal(writes(script), 0);
    }
    assert.deepEqual(publications(box), []);
  });

  it('says what a refusal after the settle recorded: that the publication a stop left open was not found', async (t) => {
    const box = await reviewed(t);
    const runId = box.run().id;
    const hung = publishGh(t, publishSteps(box, { post: { hang: true } }), undefined, 10_000);
    assert.throws(() => publishWith(box, hung.gh), PublicationOpenError);
    const closed = publishGh(t, publishSteps(box, { pullRequest: { state: 'closed' } }), hung);
    refused(() => publishWith(box, closed.gh), new RegExp(`is closed, and deep-review posts to an open pull request only; nothing was posted, and only that no review carries the publication ${publicationMarker(runId, 1)}, which a stop left open, was recorded$`));
    assert.deepEqual(publications(box).map(([kind, payload]) => [kind, payload.reason]), [['publish.prepared', undefined], ['publish.dropped', 'not-found']]);
    assert.equal(writes(closed.script), 0);
  });

  it('refuses, before any call of GitHub, a run with no current report, a run of another scope, and a run whose request names paths', async (t) => {
    const noGh = (): Gh => assert.fail('a refusal before GitHub resolves no gh');
    const blocked = ReviewSandbox.forTest(t, { triage: { exit: 2 } });
    const { gh } = fakeGhWith(t, reviewSteps(blocked));
    const outcome = await blocked.review('claude', { scope: pullRequestSource(blocked, gh) });
    assert.equal(outcome.kind, 'blocked');
    refused(() => publishWith(blocked, noGh, { runId: blocked.run().id }), /has no current report, since it is blocked \(\S+\); publish posts a finished run$/);
    refused(() => publishWith(blocked, noGh), /^no run of worktree .* has a report, so there is no review to post; the newest, run /);
    const other = ReviewSandbox.forTest(t, reviewScript);
    reportText(await other.review('claude'));
    refused(() => publishWith(other, noGh), /reviewed no pull request, so there is none to post its review to; review the pull request with deep-review review --pr <number>$/);
    const narrowed = await reviewed(t, ['src/a.ts', 'src/b.ts']);
    refused(() => publishWith(narrowed, noGh), /reviewed only the paths --path named \(src\/a\.ts, src\/b\.ts\), so its review could not say what it left out of the pull request; review the whole pull request with deep-review review --pr 42$/);
    for (const box of [blocked, other, narrowed]) assert.deepEqual(publications(box), []);
  });

  /** A sandbox whose `review --pr 42 --fix`, with `change`, reviewed the pull request, wrote the read-only report and continued the run into the fix pass, and what that command ended with. */
  async function continued(t: TestContext, script: Script, change: Partial<ReviewOptions> = {}): Promise<{ box: ReviewSandbox; outcome: ReviewOutcome }> {
    const box = ReviewSandbox.forTest(t, script);
    const { gh } = fakeGhWith(t, reviewSteps(box));
    const outcome = await box.fix('claude', { scope: pullRequestSource(box, gh), ...change });
    assert.notEqual(box.run().review!.continuedFrom, null, 'the run was continued into the fix pass');
    return { box, outcome };
  }

  it('posts the review of a run that review --pr --fix continued as the run stood at its read-only report, with the words of a run that went on to fix and no --fix, records it on the whole run, and posts nothing the second time (R5, R6 of the review of a fix run)', async (t) => {
    const { box, outcome } = await continued(t, fixingReviewScript);
    assert.equal(outcome.kind, 'report', 'the fix pass wrote its report');
    const runId = box.run().id;
    const dry = publishGh(t, publishSteps(box));
    const printed = publishWith(box, dry.gh, { dryRun: true }).outcome;
    const text = printed.kind === 'dry-run' ? printed.lines.join('\n') : '';
    // The findings go where they go in the review of the read-only run of the same head.
    assert.ok(text.startsWith(`Dry run: run ${runId} would post one review to https://github.com/acme/widgets/pull/42, on its head ${commitsOf(box).head}; nothing is posted or recorded.\n${formLine}\nWhere each finding goes:\n- 1 (SCAN-1): a comment on src/a.ts:2\n- 2 (SCAN-2): a comment on src/b.ts:1\n- 3 (SWEEP-1): in the body, left as is (src/a.ts:5)\n`), text);
    assert.ok(text.includes('|\n\nThe fix pass ran on the machine of the person who ran the review. Its edits are not part of this review'), text);
    assert.ok(text.includes('After the review: the run went on into its fix pass.'), text);
    assert.ok(text.includes('What the fix pass changes reaches this branch only when the person who ran the review pushes it.'), text);
    for (const gone of ['no file changed', '--fix', 'Current status: fixed']) assert.ok(!text.includes(gone), `no ${gone}`);
    assert.equal(writes(dry.script), 0);
    const { gh, script } = publishGh(t, publishSteps(box));
    assert.deepEqual(publishWith(box, gh).outcome, { kind: 'posted', runId, url: reviewUrl, how: 'posted', comments: 2, approvalLine: null });
    const [held] = fakeGhHeld(script);
    assert.ok(held!.body.includes('After the review: the run went on into its fix pass.') && !held!.body.includes('--fix'), held!.body);
    // The publication is recorded on the whole run, after its fix report.
    const kinds = box.events(runId).map(([kind]) => kind);
    assert.ok(kinds.lastIndexOf('report.written') < kinds.indexOf('publish.prepared'), kinds.join(', '));
    assert.deepEqual(publications(box).map(([kind]) => kind), ['publish.prepared', 'publish.posted']);
    const again = publishWith(box, () => assert.fail('a posted run calls no gh'));
    assert.deepEqual(again.outcome, { kind: 'posted', runId, url: reviewUrl, how: 'earlier', comments: 2, approvalLine: null });
  });

  it('chooses with no --run a run whose fix pass blocked, since its review is finished, and refuses it once it is abandoned in its fix pass (R5 of the review of a fix run)', async (t) => {
    // No flag settles a check, so the continuation asks the surveyor again for the checks, and it fails twice.
    const { box, outcome } = await continued(t, { ...fixingReviewScript, surveyor: [{}, { exit: 2 }] }, { fix: flagCheckSettings({}, []) });
    assert.equal(outcome.kind, 'blocked');
    const runId = box.run().id;
    const { gh } = publishGh(t, publishSteps(box));
    const printed = publishWith(box, gh, { dryRun: true }).outcome;
    assert.equal(printed.runId, runId, 'the run whose fix pass blocked is chosen');
    assert.ok(printed.kind === 'dry-run' && printed.lines.join('\n').includes('After the review: the run went on into its fix pass.'), JSON.stringify(printed));
    box.checkpoint.append(runId, box.run().lastSequence, [{ kind: 'run.abandoned', version: 1, payload: { reason: 'the fixes went another way' } }]);
    refused(() => publishWith(box, () => assert.fail('a refusal before GitHub resolves no gh')), new RegExp(`^run ${runId} was abandoned in its fix pass, and an abandoned run records nothing more, so its review cannot be recorded as posted; review the pull request again with deep-review review --pr 42$`));
    assert.deepEqual(publications(box), []);
  });

  it('refuses a fix run that reviewed and fixed in one pass, as an engine before this one ran review --pr --fix, naming the command that reviews the pull request again (R7 of the review of a fix run)', async (t) => {
    const box = ReviewSandbox.forTest(t, { triage: { exit: 2 } });
    // The configuration of a fix run, taken from a fix run of the last commit that blocked at its triage.
    assert.equal((await box.fix('claude')).kind, 'blocked');
    const stand = box.run();
    const pinned = box.events(stand.id).find(([kind]) => kind === 'review.configured')![1];
    box.checkpoint.append(stand.id, stand.lastSequence, [{ kind: 'run.abandoned', version: 1, payload: { reason: 'stand in for an older engine' } }]);
    // A run of pull request #42 with the fix pass from its start, which the next command resumes to its report.
    const { gh } = fakeGhWith(t, reviewSteps(box));
    const requested = pullRequestSource(box, gh).request();
    const { id } = box.checkpoint.createRun({ worktree: box.repo });
    box.checkpoint.append(id, captureScope(box.checkpoint, id, requested.request, { pullRequest: requested.pullRequest! }).lastSequence, [{ kind: 'review.configured', version: 9, payload: withoutResponses(pinned) }]);
    box.script(fixingReviewScript);
    reportText(await box.fix('claude'));
    assert.equal(box.checkpoint.fold(id).review!.continuedFrom, null, 'a fix run from its start');
    refused(() => publishWith(box, () => assert.fail('a refusal before GitHub resolves no gh'), { runId: id }), new RegExp(`^run ${id} reviewed and fixed in one pass, as an engine before this one ran review --pr --fix, so it holds no review written for a reader of the pull request; review the pull request again with deep-review review --pr 42, with or without --fix$`));
    assert.deepEqual(box.events(id).filter(([kind]) => kind.startsWith('publish.')), []);
  });

  it('runs gh as the operator\'s file names it now and posts in the language the run recorded, after the file changes (R15, R20)', async (t) => {
    const box = ReviewSandbox.forTest(t, reviewScript);
    const environment: NodeJS.ProcessEnv = { ...process.env, XDG_CONFIG_HOME: join(box.directory, 'xdg'), APPDATA: join(box.directory, 'appdata') };
    const operator = operatorConfigPath(environment, process.platform)!;
    mkdirSync(dirname(operator), { recursive: true });
    writeFileSync(operator, 'schema = 1\nreview.language = "ko"\n');
    const flags = flagLayerOf([
      ...dedicatedFlagValues({ runtime: 'claude', policy: {}, checks: null, executableArgs: [fakeClaude] }),
      parseSetFlag(`github.executable=${JSON.stringify(process.execPath)}`),
      parseSetFlag(`github.args=[${JSON.stringify(join(box.directory, 'moved', 'gh.ts'))}]`),
    ]);
    const configuration = configurationSource({ worktree: box.repo, locations: { operator, clone: cloneConfigPath(join(box.repo, '.git')), invocation: null }, repositoryConfig: true, flags });
    const reading = fakeGhWith(t, reviewSteps(box));
    reportText(await box.review('claude', { scope: pullRequestSource(box, reading.gh), configuration }));
    const recorded = box.run().review!.configuration.settings!.values;
    assert.ok('github.args' in recorded && recorded['github.args'][0] === join(box.directory, 'moved', 'gh.ts'), 'the run recorded the gh that is gone by the post');
    writeFileSync(operator, `schema = 1\nreview.language = "en"\ngithub.executable = ${JSON.stringify(process.execPath)}\ngithub.args = [${JSON.stringify(fakeGh)}]\n`);
    const { script } = fakeGhWith(t, publishSteps(box));
    const out: string[] = [];
    const err: string[] = [];
    const code = await main(['publish', '--dry-run', '--repo', box.repo], { stdout: (text) => out.push(text), stderr: (text) => err.push(text), environment: { ...environment, FAKE_GH_SCRIPT: script }, cwd: box.repo, engineEntry: cliEntry });
    assert.equal(code, 0, err.join(''));
    const text = out.join('');
    assert.ok(text.includes('## deep-review의 풀 리퀘스트 리뷰\n'), text);
    assert.equal(fakeGhCalls(script).length, 4, 'the gh the operator\'s file names now read the pull request, the head of its base branch, the merge base and the files');
    assert.equal(writes(script), 0);
  });
});

/** A step that answers the GraphQL query `viewer` with `login`, the account that posts. */
const viewerStep = (login: string): FakeGhStep => ({ method: 'POST', endpoint: 'graphql', pages: [{ body: { data: { viewer: { login } } } }] });

/** A sandbox whose read-only run of pull request #42 reviewed `script`, by default one that finds nothing, configured with `--set review.approval=<policy>`, and the id of its run. */
async function approvingRun(t: TestContext, policy: 'never' | 'clean' | 'minor-ok' | 'minor-ok-any-worst-case' = 'clean', script: Script = {}): Promise<{ box: ReviewSandbox; runId: string }> {
  const box = ReviewSandbox.forTest(t, script);
  const flags = flagLayerOf([...dedicatedFlagValues({ runtime: 'claude', policy: {}, checks: null, executableArgs: [fakeClaude] }), parseSetFlag(`review.approval=${JSON.stringify(policy)}`)]);
  const configuration = configurationSource({ worktree: box.repo, locations: null, repositoryConfig: true, flags });
  const { gh } = fakeGhWith(t, [...reviewSteps(box), ...reviewSteps(box)]);
  reportText(await box.review('claude', { scope: pullRequestSource(box, gh), configuration }));
  return { box, runId: box.run().id };
}

/**
 * The id of a second run of `box` whose ledger is a copy of run `runId`
 * with `review.configured` at version 15 and its settings at version 2 of
 * their record: the run an engine before the review that approves
 * configured, with no policy and no response on its record, built from
 * a history.
 */
function copiedAt15(box: ReviewSandbox, runId: string): string {
  const events: NewEvent[] = box.checkpoint.ledger.events(runId).slice(1).map((row) => {
    const payload = JSON.parse(row.payload) as Record<string, unknown>;
    if (row.kind !== 'review.configured') return { kind: row.kind, version: row.version, payload };
    assert.equal(row.version, 27);
    const settings = (withoutResponses(payload) as { settings: { values: Record<string, unknown>; layers: Record<string, unknown> } }).settings;
    const values = { ...settings.values };
    const layers = { ...settings.layers };
    delete values['review.approval'];
    delete layers['review.approval'];
    return { kind: row.kind, version: 15, payload: { ...payload, settings: { ...settings, values, layers } } };
  });
  const created = box.checkpoint.createRun({ worktree: box.repo });
  return box.checkpoint.append(created.id, created.lastSequence, events).id;
}

/** The id of a second run of `box` whose ledger is a copy of run `runId` up to its first publication: another run of the same head, with the same record. */
function copiedRun(box: ReviewSandbox, runId: string): string {
  const events: NewEvent[] = box.checkpoint.ledger.events(runId).slice(1).filter((row) => !row.kind.startsWith('publish.')).map((row) => ({ kind: row.kind, version: row.version, payload: JSON.parse(row.payload) as unknown }));
  const created = box.checkpoint.createRun({ worktree: box.repo });
  return box.checkpoint.append(created.id, created.lastSequence, events).id;
}

/** A configuration pinned at `review.configured@27` with its record of the settings at version 10: without the 3 settings of the minor findings, which versions 11, 13 and 14 record, without the owner list, which versions 12 to 14 record, and without the form of the review, which version 14 records. */
function withoutMinor(payload: Record<string, unknown>): Record<string, unknown> {
  const settings = payload.settings as { values: Record<string, unknown>; layers: Record<string, unknown>; notFollowed: { name: string }[] };
  const older = (name: string): boolean => !name.startsWith('publish.') && name !== 'related.owners';
  const kept = (record: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(Object.entries(record).filter(([name]) => older(name)));
  return { ...payload, settings: { ...settings, values: kept(settings.values), layers: kept(settings.layers), notFollowed: settings.notFollowed.filter((entry) => older(entry.name)) } };
}

/**
 * The id of a second run of `box` whose ledger is a copy of run `runId` up
 * to its first publication, with `review.configured` at `version`, 22 or
 * 23, and its settings without the settings of the minor findings: the run
 * an engine before a policy that approves with any worst case configured,
 * at 22, or an engine before the settings of the minor findings, at 23,
 * with the same other settings.
 */
function copiedAt22(box: ReviewSandbox, runId: string, version: 22 | 23 = 22): string {
  const events: NewEvent[] = box.checkpoint.ledger.events(runId).slice(1).filter((row) => !row.kind.startsWith('publish.')).map((row) => {
    if (row.kind !== 'review.configured') return { kind: row.kind, version: row.version, payload: JSON.parse(row.payload) as unknown };
    assert.equal(row.version, 27);
    return { kind: row.kind, version, payload: withoutMinor(JSON.parse(row.payload) as Record<string, unknown>) };
  });
  const created = box.checkpoint.createRun({ worktree: box.repo });
  return box.checkpoint.append(created.id, created.lastSequence, events).id;
}

/** The events of the publications of run `runId`, as kind, version and payload. */
const versionedPublications = (box: ReviewSandbox, runId: string): [string, number, Record<string, unknown>][] => box.checkpoint.ledger.events(runId).filter((row) => row.kind.startsWith('publish.')).map((row) => [row.kind, row.version, JSON.parse(row.payload) as Record<string, unknown>]);

/** The line `publish` prints before the URL of an approval of the policy `clean`, set by a flag, posted by `review-bot`. */
const approvedLine = 'The review is an approval. Policy: review.approval = clean, set by a flag. Account: review-bot.';

// R3 to R15 of the review that approves, and "Publish" of its design.
describe('publish with a policy that approves', { timeout: 900_000, concurrency: sandboxConcurrency }, () => {
  it('records the approval decision before the post, posts an approval read from the account that posts, records its state and account, and names it in the log, stdout, status and the report', async (t) => {
    const { box, runId } = await approvingRun(t);
    const { gh, script } = publishGh(t, [...publishSteps(box, { post: { account: 'review-bot' } }), viewerStep('review-bot')]);
    let before: unknown = null;
    let copy = '';
    const { outcome, logs } = publishWith(box, gh, {
      runId,
      beforePost: () => {
        before = box.checkpoint.fold(runId).publications.map((publication) => [publication.status, 'event' in publication.prepared ? publication.prepared.event : null]);
      },
      refreshCopy: (run) => {
        copy = readFileSync(refreshReportCopy(box.checkpoint, run, { engineEntry: cliEntry, adapter: claudeAdapter, continueRoles: () => null }, () => {})!, 'utf8');
      },
    });
    assert.deepEqual(outcome, { kind: 'posted', runId, url: reviewUrl, how: 'posted', comments: 0, approvalLine: approvedLine });
    // The decision is on the ledger before the post (TD2).
    assert.deepEqual(before, [['prepared', 'APPROVE']]);
    // The account was read once, with the query viewer, on the host of the run.
    const viewerCalls = fakeGhCalls(script).filter((call) => call.args.includes('graphql'));
    assert.equal(viewerCalls.length, 1);
    assert.ok(viewerCalls[0]!.args.includes('--hostname') && viewerCalls[0]!.args.includes('github.com'), viewerCalls[0]!.args.join(' '));
    // GitHub holds one review, an approval, whose body carries the approval block.
    const [held, ...more] = fakeGhHeld(script);
    assert.deepEqual(more, []);
    assert.equal(held!.event, 'APPROVE');
    assert.match(held!.body, /Approval/);
    assert.ok(held!.body.includes('No person read the diff to give this approval.'), held!.body);
    // publish.prepared@6 holds the form of the review, the event and the decision with the findings a setting leaves and the 2 limits of the policy; publish.posted@2 the state and the account.
    const events = versionedPublications(box, runId);
    assert.deepEqual(events.map(([kind, version]) => [kind, version]), [['publish.prepared', 6], ['publish.posted', 2]]);
    const prepared = events[0]![2] as PublishPreparedV6;
    assert.equal(prepared.event, 'APPROVE');
    assert.deepEqual([prepared.approval.policy, prepared.approval.layer, prepared.approval.author, prepared.approval.reasons], ['clean', 'flag', 'octo-author', []]);
    assert.deepEqual(prepared.approval.conditions.account, { holds: true, login: 'review-bot' });
    assert.deepEqual(prepared.approval.conditions.findings, { holds: true, findings: [], answers: [], left: [] });
    const posted = events[1]![2] as PublishPostedV2;
    assert.deepEqual([posted.state, posted.account], ['APPROVED', 'review-bot']);
    // The log gives the decision with each condition and its data.
    assert.deepEqual(logs, [
      `run ${runId}: ${formLine}`,
      `run ${runId}: Approval decision: an approval. Policy: review.approval = clean, set by a flag. Account: review-bot.`,
      `run ${runId}: - findings: true; findings that prevent an approval: none.`,
      `run ${runId}: - graded: true; grade from the assessment.`,
      `run ${runId}: - grade: true; low, limit low.`,
      `run ${runId}: - worst-case: true; low, limit low.`,
      `run ${runId}: - policy-file: true.`,
      `run ${runId}: - continuation: true.`,
      `run ${runId}: - refusal: true.`,
      `run ${runId}: - account: true; login review-bot.`,
      `run ${runId}: - author: true; the pull request was opened by octo-author.`,
    ]);
    // status and "About this run" say the review is an approval.
    assert.match(copy, /^Review: https:\/\/github\.com\/acme\/widgets\/pull\/42#pullrequestreview-1, an approval$/m);
    const described = describeRun(box.checkpoint.fold(runId), claudeAdapter, (reference) => box.checkpoint.evidence.pathOf(reference));
    assert.ok(described.lines.includes(`Review: ${reviewUrl}, an approval`), described.lines.join('\n'));
    assert.deepEqual([described.json.postedReview, described.json.postedReviewState], [reviewUrl, 'APPROVED']);
    // The second publish posts nothing and gives the same line.
    const again = publishWith(box, () => assert.fail('a posted run calls no gh'), { runId });
    assert.deepEqual(again.outcome, { kind: 'posted', runId, url: reviewUrl, how: 'earlier', comments: 0, approvalLine: approvedLine });
  });

  it('posts a comment for the reason github-refused after GitHub refuses the approval with 422, with the next serial, reading the account once', async (t) => {
    const { box, runId } = await approvingRun(t);
    const steps = [...publishSteps(box, { post: { account: 'review-bot', refuseApproval: { status: 422, message: 'Unprocessable Entity' } } }), { method: 'POST', endpoint: 'repos/acme/widgets/pulls/42/reviews', held: true, account: 'review-bot' }, viewerStep('review-bot')];
    const { gh, script } = publishGh(t, steps);
    const { outcome, logs } = publishWith(box, gh, { runId });
    assert.deepEqual(outcome, { kind: 'posted', runId, url: reviewUrl, how: 'posted', comments: 0, approvalLine: 'The review is a comment. Reasons: GitHub refused the approval.' });
    assert.equal(fakeGhCalls(script).filter((call) => call.args.includes('graphql')).length, 1, 'the account is read once');
    assert.equal(reviewPosts(script), 2);
    const [held, ...more] = fakeGhHeld(script);
    assert.deepEqual(more, []);
    assert.equal(held!.event, 'COMMENT');
    assert.equal(lastLineMarker(held!.body), publicationMarker(runId, 2));
    assert.ok(!held!.body.includes('No person read the diff'), held!.body);
    assert.match(held!.body, /Not met/);
    const events = versionedPublications(box, runId);
    assert.deepEqual(events.map(([kind, version, payload]) => [kind, version, payload.marker, payload.event ?? payload.status ?? payload.state]), [
      ['publish.prepared', 6, publicationMarker(runId, 1), 'APPROVE'],
      ['publish.dropped', 1, publicationMarker(runId, 1), 422],
      ['publish.prepared', 6, publicationMarker(runId, 2), 'COMMENT'],
      ['publish.posted', 2, publicationMarker(runId, 2), 'COMMENTED'],
    ]);
    const comment = events[2]![2] as PublishPreparedV6;
    assert.deepEqual(comment.approval.reasons, ['github-refused']);
    assert.deepEqual([comment.approval.conditions.refusal, comment.approval.conditions.account, comment.approval.conditions.author], [{ holds: false }, null, null]);
    assert.ok(logs.includes(`run ${runId}: GitHub refused the approval of pull request #42 of acme/widgets with 422: Unprocessable Entity; the publication ${publicationMarker(runId, 1)} is recorded as not posted, and the review is decided again and tried as a comment`), logs.join('\n'));
    assert.ok(logs.includes(`run ${runId}: Approval decision: a comment. Policy: review.approval = clean, set by a flag.`), logs.join('\n'));
    assert.ok(logs.includes(`run ${runId}: - refusal: not true.`), logs.join('\n'));
    // status names the review with no word of an approval, and gives its state.
    const described = describeRun(box.checkpoint.fold(runId), claudeAdapter, (reference) => box.checkpoint.evidence.pathOf(reference));
    assert.ok(described.lines.includes(`Review: ${reviewUrl}`), described.lines.join('\n'));
    assert.equal(described.json.postedReviewState, 'COMMENTED');
  });

  it('refuses with exit 2 a 403 of the approval with a time to wait, posting nothing more; refuses a second 422 after the 422 of the approval; and the next publish approves (TD4)', async (t) => {
    const { box, runId } = await approvingRun(t);
    const limited = publishGh(t, [...publishSteps(box, { post: { held: false, pages: [{ status: 403, headers: { 'Retry-After': '60' }, body: { message: 'You have exceeded a secondary rate limit' } }] } }), viewerStep('review-bot')]);
    refused(() => publishWith(box, limited.gh, { runId }), /with 403: You have exceeded a secondary rate limit; .*wait 60 seconds and run deep-review publish again$/);
    assert.equal(reviewPosts(limited.script), 1, 'no second post after a 403');
    const unprocessable = { status: 422, body: { message: 'Unprocessable Entity', errors: ['Line must be part of the diff'] } };
    const twice = publishGh(t, [...publishSteps(box, { post: { held: false, pages: [unprocessable] } }), { method: 'POST', endpoint: 'repos/acme/widgets/pulls/42/reviews', pages: [unprocessable] }, viewerStep('review-bot')]);
    refused(() => publishWith(box, twice.gh, { runId }), new RegExp(`with 422: Unprocessable Entity: Line must be part of the diff; nothing was posted, and the publication ${publicationMarker(runId, 3).replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&')} is recorded as not posted; answer what GitHub says`));
    assert.equal(reviewPosts(twice.script), 2);
    assert.deepEqual(versionedPublications(box, runId).map(([kind, , payload]) => [kind, payload.event ?? payload.status]), [
      ['publish.prepared', 'APPROVE'], ['publish.dropped', 403],
      ['publish.prepared', 'APPROVE'], ['publish.dropped', 422],
      ['publish.prepared', 'COMMENT'], ['publish.dropped', 422],
    ]);
    // A 422 of the comment that came next says GitHub refused for another cause than the approval, so the next publish approves.
    const next = publishGh(t, [...publishSteps(box, { post: { account: 'review-bot' } }), viewerStep('review-bot')]);
    const { outcome } = publishWith(box, next.gh, { runId });
    assert.deepEqual(outcome, { kind: 'posted', runId, url: reviewUrl, how: 'posted', comments: 0, approvalLine: approvedLine });
    assert.equal(fakeGhHeld(next.script)[0]!.event, 'APPROVE');
  });

  it('posts a comment for the reason account-unknown when GitHub names no account, and ends with exit 2 on a rate limit and with exit 1 on no answer, a 502 and a timeout of the read of the account, recording nothing (TD5)', async (t) => {
    const { box, runId } = await approvingRun(t);
    const failing: [FakeGhStep, (error: unknown) => boolean][] = [
      [{ method: 'POST', endpoint: 'graphql', pages: [{ status: 403, headers: { 'Retry-After': '60' }, body: { message: 'You have exceeded a secondary rate limit' } }] }, (error) => error instanceof ReviewRefusedError && /^reading the account that posts: GitHub answered 403: You have exceeded a secondary rate limit; GitHub limits how fast an account makes requests; wait 60 seconds and run deep-review publish again; /.test(error.message)],
      [{ method: 'POST', endpoint: 'graphql', pages: [{ status: 403, headers: { 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': '1793620800' }, body: { message: 'API rate limit exceeded' } }] }, (error) => error instanceof ReviewRefusedError && /GitHub limits how many requests an account makes an hour; wait until 2026-11-02T12:00:00\.000Z and run deep-review publish again/.test(error.message)],
      [{ method: 'POST', endpoint: 'graphql', noAnswer: true }, (error) => error instanceof GitHubCallError],
      [{ method: 'POST', endpoint: 'graphql', pages: [{ status: 502, body: { message: 'Server Error' } }] }, (error) => error instanceof GitHubCallError && /502/.test(error.message)],
      [{ method: 'POST', endpoint: 'graphql', hang: true }, (error) => error instanceof GitHubCallError && /did not finish within 5 s/.test(error.message)],
    ];
    for (const [viewer, check] of failing) {
      const { gh, script } = publishGh(t, [...publishSteps(box), viewer], undefined, 5_000);
      assert.throws(() => publishWith(box, gh, { runId }), check);
      assert.equal(reviewPosts(script), 0);
      assert.deepEqual(versionedPublications(box, runId), []);
    }
    const { gh, script } = publishGh(t, [...publishSteps(box), { method: 'POST', endpoint: 'graphql', pages: [{ body: { data: { viewer: null } } }] }]);
    const { outcome, logs } = publishWith(box, gh, { runId });
    assert.deepEqual(outcome, { kind: 'posted', runId, url: reviewUrl, how: 'posted', comments: 0, approvalLine: 'The review is a comment. Reasons: deep-review cannot name the account that posts.' });
    assert.equal(fakeGhHeld(script)[0]!.event, 'COMMENT');
    assert.ok(logs.includes(`run ${runId}: deep-review cannot name the account that posts, so the review is a comment: GitHub gave no login for the account of the token`), logs.join('\n'));
    assert.ok(logs.includes(`run ${runId}: - account: not true; no name.`), logs.join('\n'));
    const prepared = versionedPublications(box, runId)[0]![2] as PublishPreparedV6;
    assert.deepEqual([prepared.event, prepared.approval.reasons, prepared.approval.conditions.account, prepared.approval.conditions.author], ['COMMENT', ['account-unknown'], { holds: false, login: null }, null]);
  });

  it('posts a comment of a later run that names no earlier approval and reads no review of the pull request, though GitHub holds an approval with its marker (R13)', async (t) => {
    const { box, runId } = await approvingRun(t);
    const first = publishGh(t, [...publishSteps(box, { post: { account: 'review-bot' } }), viewerStep('review-bot')]);
    assert.equal(publishWith(box, first.gh, { runId }).outcome.kind, 'posted');
    assert.equal(fakeGhHeld(first.script)[0]!.event, 'APPROVE');
    // A later run of the same head, whose posting account is the author of the pull request, so its review is a comment.
    const later = copiedRun(box, runId);
    const second = publishGh(t, [...publishSteps(box, { post: { account: 'octo-author' } }), viewerStep('octo-author'), { endpoint: 'repos/acme/widgets/pulls/42/reviews/2/comments?per_page=100', held: true }], first);
    const { outcome } = publishWith(box, second.gh, { runId: later });
    assert.equal(outcome.kind === 'posted' ? outcome.approvalLine : null, 'The review is a comment. Reasons: the account that posts opened the pull request.');
    const [earlier, comment, ...more] = fakeGhHeld(second.script);
    assert.deepEqual([earlier!.event, comment!.event, more], ['APPROVE', 'COMMENT', []]);
    assert.ok(comment!.body.includes('Approval: not given. Policy: `clean`. Not met: the posting account opened this pull request.'), comment!.body);
    for (const part of [runId, runId.slice(0, 8), reviewUrl, 'pullrequestreview-1', 'Approval: given', 'review-bot']) assert.ok(!comment!.body.includes(part), `no ${part} in the comment`);
    assert.deepEqual(fakeGhCalls(second.script).filter((call) => call.args.some((arg) => arg.includes('/reviews?'))), [], 'publish reads no review of the pull request');
  });

  it('prints in a dry run the approval decision after its first line, reading the account and recording nothing', async (t) => {
    const { box, runId } = await approvingRun(t);
    const { gh, script } = publishGh(t, [...publishSteps(box), viewerStep('review-bot')]);
    const { outcome } = publishWith(box, gh, { runId, dryRun: true });
    assert.equal(outcome.kind, 'dry-run');
    const lines = outcome.kind === 'dry-run' ? outcome.lines : [];
    assert.match(lines[0]!, /^Dry run: run \S+ would post one review/);
    assert.deepEqual(lines.slice(1, 13), [
      'Approval decision: an approval. Policy: review.approval = clean, set by a flag. Account: review-bot.',
      '- findings: true; findings that prevent an approval: none.',
      '- graded: true; grade from the assessment.',
      '- grade: true; low, limit low.',
      '- worst-case: true; low, limit low.',
      '- policy-file: true.',
      '- continuation: true.',
      '- refusal: true.',
      '- account: true; login review-bot.',
      '- author: true; the pull request was opened by octo-author.',
      formLine,
      'Where each finding goes:',
    ]);
    assert.equal(fakeGhCalls(script).filter((call) => call.args.includes('graphql')).length, 1);
    assert.equal(reviewPosts(script), 0);
    assert.deepEqual(versionedPublications(box, runId), []);
  });

  it('prints in a dry run the policy minor-ok-any-worst-case and its condition on the worst case with the limit high (R8 of a policy that approves with any worst case)', async (t) => {
    const { box, runId } = await approvingRun(t, 'minor-ok-any-worst-case');
    const { gh, script } = publishGh(t, [...publishSteps(box), viewerStep('review-bot')]);
    const { outcome } = publishWith(box, gh, { runId, dryRun: true });
    const lines = outcome.kind === 'dry-run' ? outcome.lines : [];
    assert.deepEqual(lines.slice(1, 6), [
      'Approval decision: an approval. Policy: review.approval = minor-ok-any-worst-case, set by a flag. Account: review-bot.',
      '- findings: true; findings that prevent an approval: none.',
      '- graded: true; grade from the assessment.',
      '- grade: true; low, limit medium.',
      '- worst-case: true; low, limit high.',
    ]);
    assert.equal(reviewPosts(script), 0);
    assert.deepEqual(versionedPublications(box, runId), []);
  });

  it('prepares at version 3 the approval of a run that an engine before a policy that approves with any worst case configured at version 22, with the same settings (R9 of that policy)', async (t) => {
    const { box, runId } = await approvingRun(t);
    const older = copiedAt22(box, runId);
    const { gh } = publishGh(t, [...publishSteps(box, { post: { account: 'review-bot' } }), viewerStep('review-bot')]);
    const { outcome } = publishWith(box, gh, { runId: older });
    assert.deepEqual(outcome, { kind: 'posted', runId: older, url: reviewUrl, how: 'posted', comments: 0, approvalLine: approvedLine });
    assert.deepEqual(versionedPublications(box, older).map(([kind, version]) => [kind, version]), [['publish.prepared', 3], ['publish.posted', 2]]);
    assert.equal(box.checkpoint.fold(older).review!.worstCaseLimits, false);
  });

  it('posts for the policy never the review of a run with no policy, at version 6 with the reason policy-never, reading no account and printing no line of the decision (R2)', async (t) => {
    const { box, runId } = await approvingRun(t, 'never');
    const original = copiedAt15(box, runId);
    const body = (held: string, id: string): string => held.replaceAll(id, '<run>').replaceAll(id.slice(0, 8), '<run>');
    // The dry run prints what it prints for the run with no policy, which recorded no form of the review either, and the line of the form; and it reads no account.
    const dryRuns = [runId, original].map((id) => {
      const dry = publishGh(t, publishSteps(box));
      const { outcome } = publishWith(box, dry.gh, { runId: id, dryRun: true });
      assert.equal(fakeGhCalls(dry.script).filter((call) => call.args.includes('graphql')).length, 0);
      return outcome.kind === 'dry-run' ? body(outcome.lines.join('\n'), id) : 'not a dry run';
    });
    assert.equal(dryRuns[0]!.replace(`${formLine}\n`, ''), dryRuns[1]);
    assert.ok(dryRuns[0]!.includes(formLine) && !dryRuns[1]!.includes('publish.form'));
    const { gh, script } = publishGh(t, publishSteps(box));
    const { outcome, logs } = publishWith(box, gh, { runId });
    assert.deepEqual(outcome, { kind: 'posted', runId, url: reviewUrl, how: 'posted', comments: 0, approvalLine: null });
    assert.deepEqual(logs, [`run ${runId}: ${formLine}`]);
    assert.equal(fakeGhCalls(script).filter((call) => call.args.includes('graphql')).length, 0);
    const events = versionedPublications(box, runId);
    const prepared = events[0]![2] as PublishPreparedV6;
    assert.deepEqual([events[0]![1], prepared.event, prepared.approval.reasons, Object.values(prepared.approval.conditions).every((entry) => entry === null)], [6, 'COMMENT', ['policy-never'], true]);
    assert.deepEqual([events[1]![1], (events[1]![2] as PublishPostedV2).state], [2, 'COMMENTED']);
    // The body is the body of the same run with no policy on its record, as an engine before the review that approves configured it.
    const before = publishGh(t, publishSteps(box));
    const unchanged = publishWith(box, before.gh, { runId: original });
    assert.equal(unchanged.outcome.kind === 'posted' ? unchanged.outcome.approvalLine : 'not posted', null);
    assert.deepEqual(versionedPublications(box, original).map(([kind, version]) => [kind, version]), [['publish.prepared', 1], ['publish.posted', 1]]);
    assert.equal(body(fakeGhHeld(script)[0]!.body, runId), body(fakeGhHeld(before.script)[0]!.body, original));
  });

  it('prints the line of the decision before the URL on stdout for a post and an earlier one, and records the state a settled publication was given, or none for a state that is none of the five', async (t) => {
    const { box, runId } = await approvingRun(t);
    const environment: NodeJS.ProcessEnv = { ...process.env, XDG_CONFIG_HOME: join(box.directory, 'xdg'), APPDATA: join(box.directory, 'appdata') };
    const operator = operatorConfigPath(environment, process.platform)!;
    mkdirSync(dirname(operator), { recursive: true });
    writeFileSync(operator, `schema = 1\ngithub.executable = ${JSON.stringify(process.execPath)}\ngithub.args = [${JSON.stringify(fakeGh)}]\n`);
    const { script } = fakeGhWith(t, [...publishSteps(box, { post: { account: 'review-bot' } }), viewerStep('review-bot')]);
    // The first publish posts, and the second finds it posted earlier.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const out: string[] = [];
      const err: string[] = [];
      const code = await main(['publish', '--run', runId, '--repo', box.repo], { stdout: (text) => out.push(text), stderr: (text) => err.push(text), environment: { ...environment, FAKE_GH_SCRIPT: script }, cwd: box.repo, engineEntry: cliEntry });
      assert.equal(code, 0, err.join(''));
      assert.equal(out.join(''), `${approvedLine}\n${reviewUrl}\n`);
    }
    assert.equal(reviewPosts(script), 1);
    // A publication a stop left open after GitHub made the review settles with the state the listed review has.
    // The log says when the state differs from the approval asked for, as it says after a post (R15).
    const states: [string, PublishPostedV2['state'], string, string | null][] = [
      ['APPROVE', 'APPROVED', approvedLine, null],
      ['COMMENT', 'COMMENTED', 'The review asked for an approval, and GitHub gave it the state COMMENTED.', 'the review asked for APPROVE and GitHub gave it the state COMMENTED'],
      ['DISMISSED', 'DISMISSED', 'The review asked for an approval, and GitHub gave it the state DISMISSED.', 'the review asked for APPROVE and GitHub gave it the state DISMISSED'],
      ['SOMETHING_NEW', null, 'The review asked for an approval, and GitHub gave it a state that is none of the five states of a review.', 'the review asked for APPROVE and GitHub gave it the state SOMETHING_NEW, which is none of the five states of a review'],
    ];
    for (const [event, state, line, logged] of states) {
      const { box: open, runId: openId } = await approvingRun(t);
      const failed = publishGh(t, [...publishSteps(open, { post: { account: 'review-bot', pages: [{ status: 502, body: { message: 'Server Error' } }] } }), viewerStep('review-bot')]);
      assert.throws(() => publishWith(open, failed.gh, { runId: openId }), (error: unknown) => error instanceof PublicationOpenError);
      writeFileSync(`${failed.script}.held`, JSON.stringify(fakeGhHeld(failed.script).map((held) => ({ ...held, event }))));
      const next = publishGh(t, publishSteps(open), failed);
      const { outcome, logs } = publishWith(open, next.gh, { runId: openId });
      assert.deepEqual(outcome, { kind: 'posted', runId: openId, url: reviewUrl, how: 'settled', comments: 0, approvalLine: line });
      assert.deepEqual(logs.slice(1), logged === null ? [] : [`run ${openId}: ${logged}`]);
      const posted = versionedPublications(open, openId).at(-1)!;
      assert.deepEqual([posted[0], posted[1], (posted[2] as PublishPostedV2).state, (posted[2] as PublishPostedV2).account], ['publish.posted', 2, state, 'review-bot']);
      assert.equal(reviewPosts(next.script), 0);
    }
  });
});


/** A sandbox whose read-only run of pull request #42 reviewed with `settings` given as flags: SCAN-1, CONFIRMED, to fix; SCAN-2, PLAUSIBLE, asked; SWEEP-1 left as is; each ranked minor by the fake ranker. */
async function minorRun(t: TestContext, settings: Readonly<Record<string, string>>): Promise<{ box: ReviewSandbox; runId: string }> {
  const box = ReviewSandbox.forTest(t, {
    ...reviewScript,
    'verifier:verification:g1': { output: { verdicts: [{ index: 0, verdict: 'CONFIRMED', evidence: 'line 2 dereferences text with !' }] } },
    decider: { output: deciderAnswer([{}, { decision: 'ask' }, { decision: 'leave' }]) },
  });
  const flags = flagLayerOf([...dedicatedFlagValues({ runtime: 'claude', policy: {}, checks: null, executableArgs: [fakeClaude] }), ...Object.entries(settings).map(([name, value]) => parseSetFlag(`${name}=${JSON.stringify(value)}`))]);
  const configuration = configurationSource({ worktree: box.repo, locations: null, repositoryConfig: true, flags });
  const { gh } = fakeGhWith(t, [...reviewSteps(box), ...reviewSteps(box)]);
  reportText(await box.review('claude', { scope: pullRequestSource(box, gh), configuration }));
  return { box, runId: box.run().id };
}

// R11 of the minor findings in the posted review.
describe('publish with the settings of the minor findings', { timeout: 900_000, concurrency: sandboxConcurrency }, () => {
  it('prints in a dry run the place each setting gave and why, with the setting, its value and its layer, naming the general setting when it gave the value, and logs the values and the counts', async (t) => {
    const listed = await minorRun(t, { 'publish.minor.all': 'listed' });
    const dryListed = publishWith(listed.box, publishGh(t, publishSteps(listed.box)).gh, { runId: listed.runId, dryRun: true });
    const listedLines = dryListed.outcome.kind === 'dry-run' ? dryListed.outcome.lines : [];
    const where = (lines: readonly string[]): string[] => lines.slice(lines.indexOf('Where each finding goes:') + 1, lines.indexOf('Where each finding goes:') + 4);
    assert.deepEqual(where(listedLines), [
      '- 1 (SCAN-1): in the list of the minor findings, because publish.minor.fix is listed (set by publish.minor.all in a flag)',
      '- 2 (SCAN-2): in the list of the minor findings, because publish.minor.ask is listed (set by publish.minor.all in a flag)',
      '- 3 (SWEEP-1): in the body, left as is (src/a.ts:5)',
    ]);
    assert.ok(dryListed.logs.includes(`run ${listed.runId}: the settings of the minor findings: publish.minor.fix = listed (set by publish.minor.all in a flag), publish.minor.ask = listed (set by publish.minor.all in a flag); findings in the list of the minor findings: 2; findings not in the review: 0`), dryListed.logs.join('\n'));

    const counted = await minorRun(t, { 'publish.minor.fix': 'counted', 'publish.minor.ask': 'counted' });
    const dryCounted = publishWith(counted.box, publishGh(t, publishSteps(counted.box)).gh, { runId: counted.runId, dryRun: true });
    const countedLines = dryCounted.outcome.kind === 'dry-run' ? dryCounted.outcome.lines : [];
    assert.deepEqual(where(countedLines), [
      '- 1 (SCAN-1): not in the review, because publish.minor.fix is counted (a flag)',
      '- 2 (SCAN-2): not in the review, because publish.minor.ask is counted (a flag)',
      '- 3 (SWEEP-1): in the body, left as is (src/a.ts:5)',
    ]);
    assert.ok(dryCounted.logs.includes(`run ${counted.runId}: the settings of the minor findings: publish.minor.fix = counted (a flag), publish.minor.ask = counted (a flag); findings in the list of the minor findings: 0; findings not in the review: 2`), dryCounted.logs.join('\n'));
    assert.deepEqual(versionedPublications(counted.box, counted.runId), []);
  });

  it('posts the review with the places the recorded values give, records them at version 6 with the form of the run, and logs no line of the settings with individual', async (t) => {
    const { box, runId } = await minorRun(t, { 'publish.minor.fix': 'counted', 'publish.minor.ask': 'listed' });
    const { gh } = publishGh(t, publishSteps(box));
    const { outcome } = publishWith(box, gh, { runId });
    assert.equal(outcome.kind, 'posted');
    assert.equal(outcome.kind === 'posted' ? outcome.comments : -1, 0);
    const events = versionedPublications(box, runId);
    assert.deepEqual(events.map(([kind, version]) => [kind, version]), [['publish.prepared', 6], ['publish.posted', 2]]);
    assert.equal(events[0]![2].form, 'report');
    assert.deepEqual(events[0]![2].places, [{ finding: 'SCAN-1', place: 'not-in-the-review', reason: 'on-the-diff' }, { finding: 'SCAN-2', place: 'minor-list', reason: 'on-the-diff' }, { finding: 'SWEEP-1', place: 'body', reason: 'left' }]);

    const plain = await minorRun(t, {});
    const dry = publishWith(plain.box, publishGh(t, publishSteps(plain.box)).gh, { runId: plain.runId, dryRun: true });
    assert.ok(!dry.logs.some((line) => line.includes('the settings of the minor findings')), dry.logs.join('\n'));
  });
});

// R2, R17 and R18 of the review that gives requests.
describe('publish with the form that the run recorded', { timeout: 900_000, concurrency: sandboxConcurrency }, () => {
  it('posts the form requests of a run that recorded it, with its texts by the writer, records the form and the places, and names the form in the log and not in a file that a person edited later', async (t) => {
    const { box, runId } = await minorRun(t, { 'publish.form': 'requests' });
    const explained = box.checkpoint.ledger.events(runId).filter((row) => row.kind === 'explanation.recorded');
    assert.deepEqual(explained.map((row) => row.version), [6], 'the writer of the run gave the short texts');

    const dry = publishWith(box, publishGh(t, publishSteps(box)).gh, { runId, dryRun: true });
    const lines = dry.outcome.kind === 'dry-run' ? dry.outcome.lines : [];
    assert.ok(lines.includes('The form of the review: publish.form = requests, set by a flag.'), lines.slice(0, 6).join('\n'));
    assert.ok(!dry.logs.some((line) => line.includes('publish.form')), 'the dry run prints the line itself');

    const { gh, script } = publishGh(t, publishSteps(box));
    const { outcome, logs } = publishWith(box, gh, { runId });
    assert.equal(outcome.kind === 'posted' ? outcome.comments : -1, 2);
    assert.ok(logs.includes(`run ${runId}: The form of the review: publish.form = requests, set by a flag.`), logs.join('\n'));
    const [prepared, posted] = versionedPublications(box, runId);
    assert.deepEqual([prepared![0], prepared![1], posted![0]], ['publish.prepared', 6, 'publish.posted']);
    assert.equal(prepared![2].form, 'requests');
    assert.deepEqual(prepared![2].places, [{ finding: 'SCAN-1', place: 'line', reason: 'on-the-diff' }, { finding: 'SCAN-2', place: 'line', reason: 'on-the-diff' }, { finding: 'SWEEP-1', place: 'not-in-the-review', reason: 'left' }]);
    const review = fakeGhHeld(script)[0] as { readonly body: string };
    assert.ok(review.body.startsWith('## deep-review: 1 minor fix, 1 open question\n'), review.body);
    assert.ok(review.body.includes('**What this review understands of the change.** This is the short text of the change.'), review.body);
    assert.ok(!review.body.includes('deep-review report'), review.body);
  });

  it('names the form report in the log of a run that recorded it by default', async (t) => {
    const { box, runId } = await minorRun(t, {});
    const { logs } = publishWith(box, publishGh(t, publishSteps(box)).gh, { runId });
    assert.ok(logs.includes(`run ${runId}: The form of the review: publish.form = report, set by the default.`), logs.join('\n'));
  });
});
