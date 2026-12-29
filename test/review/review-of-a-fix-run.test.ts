import assert from 'node:assert/strict';
import { describe, it, type TestContext } from 'node:test';
import type { Gh } from '../../src/github/gh.ts';
import { resolvePullRequestScope, type ScopeSource } from '../../src/review/controller.ts';
import { ReviewRefusedError } from '../../src/review/errors.ts';
import { acquireStartLock } from '../../src/review/lock.ts';
import { reviewStatus } from '../../src/review/state.ts';
import type { NamedScope } from '../../src/scope/capture.ts';
import { fakeGhCalls, fakeGhWith, type FakeGhStep } from '../helpers/fake-gh.ts';
import { fixerAnswer, type Script } from '../helpers/fake-runtime.ts';
import { fixedA, fixedB, reviewScript } from '../helpers/fix-pass-fixture.ts';
import { git } from '../helpers/repository.ts';
import { besideContinuation, reportText, ReviewSandbox, sandboxConcurrency } from '../helpers/review-sandbox.ts';

/** The review of fix-pass-fixture.ts, which decides two fixes and leaves one finding, with a fixer for each of its two clusters. */
const fixingScript: Script = {
  ...reviewScript,
  'fixer:fixes:c1-1': { edits: [{ writes: { 'src/a.ts': fixedA }, snapshot: 0 }], output: fixerAnswer([{ files: ['src/a.ts'] }]) },
  'fixer:fixes:c2-1': { edits: [{ writes: { 'src/b.ts': fixedB }, snapshot: 0 }], output: fixerAnswer([{ files: ['src/b.ts'] }]) },
};

/** What `gh` answers for pull request #42 of the sandbox's change, once: the pull request, the head of its base branch, the merge base and its files. */
function pullRequestSteps(box: ReviewSandbox): FakeGhStep[] {
  const head = git(box.repo, 'rev-parse', 'HEAD');
  const base = git(box.repo, 'rev-parse', 'HEAD~1');
  const baseHead = 'd'.repeat(40);
  return [
    { endpoint: 'repos/{owner}/{repo}/pulls/42', pages: [{ body: { html_url: 'https://github.com/acme/widgets/pull/42', number: 42, state: 'open', merged: false, head: { sha: head }, base: { ref: 'main' }, changed_files: 3, title: 'Parse with a guard', body: null, user: { login: 'octo-author' } } }] },
    { endpoint: 'repos/acme/widgets/git/ref/heads/main', pages: [{ body: { object: { sha: baseHead } } }] },
    { endpoint: `repos/acme/widgets/compare/${baseHead}...${head}`, pages: [{ body: { merge_base_commit: { sha: base } } }] },
    { endpoint: 'repos/acme/widgets/pulls/42/files?per_page=100', pages: [{ body: [{ filename: 'src/a.ts', status: 'modified', patch: '@@ -1,3 +1,7 @@' }, { filename: 'src/b.ts', status: 'added', patch: '@@ -0,0 +1 @@' }, { filename: 'src/gone.ts', status: 'removed', patch: '@@ -1 +0,0 @@' }] }] },
  ];
}

/** The scope of `review --pr <number>` by its number, whose request reads GitHub through `gh`. */
const pullRequestSource = (box: ReviewSandbox, gh: Gh, number = 42): ScopeSource => {
  const request = { pullRequest: { number, repository: null }, paths: [] };
  return { named: true, pullRequest: true, choice: () => ({ mode: 'pull-request', request }), request: () => resolvePullRequestScope(box.repo, request, gh) };
};

/** The scope of a command that names `named`, which a resumed run never reads the request of. */
const resumingSource = (named: NamedScope, pullRequest: boolean): ScopeSource => ({
  named: true,
  pullRequest,
  choice: () => named,
  request: () => assert.fail('a resumed run reads no request'),
});

describe('a resumed read-only run of a pull request and the scope of the command (R3 of the review of a fix run)', { timeout: 900_000, concurrency: sandboxConcurrency }, () => {
  /** A sandbox whose read-only `review --pr 42` blocked before its report, and the run. */
  async function stopped(t: TestContext): Promise<{ box: ReviewSandbox; runId: string; script: string }> {
    const box = ReviewSandbox.forTest(t, { triage: { exit: 2 } });
    const { gh, script } = fakeGhWith(t, pullRequestSteps(box));
    const first = await box.review('claude', { scope: pullRequestSource(box, gh) });
    assert.equal(first.kind, 'blocked');
    box.script(fixingScript);
    box.logs.length = 0;
    return { box, runId: first.runId, script };
  }

  const commands: readonly (readonly [string, NamedScope, boolean])[] = [
    ['review --last-commit --fix', { mode: 'last-commit', request: { paths: [] } }, false],
    ['review --pr 99 --fix', { mode: 'pull-request', request: { pullRequest: { number: 99, repository: null }, paths: [] } }, true],
  ];
  for (const [name, named, pullRequest] of commands) {
    it(`brings it to its read-only report with ${name}, which names another scope, ignores its --fix and fixes nothing`, async (t) => {
      const { box, runId, script } = await stopped(t);
      reportText(await box.fix('claude', { scope: resumingSource(named, pullRequest) }));
      const run = box.checkpoint.fold(runId);
      assert.equal(box.checkpoint.foldRuns().length, 1, 'no second run');
      assert.equal(reviewStatus(run), 'complete');
      assert.equal(run.review!.fix, null, 'the run stays read-only');
      assert.equal(run.review!.continuedFrom, null);
      assert.equal(box.events(runId).some(([kind]) => kind === 'fix.pinned'), false, 'nothing was pinned');
      assert.deepEqual(git(box.repo, 'status', '--porcelain'), '', 'no fixer edited the tree');
      assert.ok(box.logs.includes(`run ${runId} is pinned without the fix pass; --fix, --check and --no-check are ignored; once its report is written, run again with --fix to continue it into the fix pass`), box.logs.join('\n'));
      assert.ok(!box.logs.some((line) => line.includes('this command continues it into the fix pass')), box.logs.join('\n'));
      assert.equal(fakeGhCalls(script).length, 4, 'GitHub was read once, for the capture');
    });
  }
});

describe('the continuation of the same command beside another active run (R4 of the review of a fix run)', { timeout: 900_000, concurrency: sandboxConcurrency }, () => {
  it('refuses to continue its run when another command created a run after the read-only report, pinning nothing, and continues it once that run is abandoned', async (t) => {
    const box = ReviewSandbox.forTest(t, fixingScript);
    const { gh, script } = fakeGhWith(t, [...pullRequestSteps(box), ...pullRequestSteps(box)]);
    let other: string | null = null;
    // Another command creates a run once the read-only report is written, before the same command continues its run.
    const log = (line: string): void => {
      box.logs.push(line);
      if (other === null && /^run \S+: report written to /.test(line)) other = box.checkpoint.createRun({ worktree: box.repo }).id;
    };
    let message = '';
    await assert.rejects(box.fix('claude', { scope: pullRequestSource(box, gh), log }), (error: unknown) => {
      message = error instanceof Error ? error.message : '';
      return error instanceof ReviewRefusedError;
    });
    assert.notEqual(other, null, 'the other run was created');
    const runs = box.checkpoint.foldRuns();
    const reviewed = runs.find((run) => run.id !== other)!;
    assert.equal(runs.length, 2);
    assert.ok(message.startsWith(`run ${other!} is active in worktree ${box.repo}, so run ${reviewed.id} is not continued into the fix pass beside it; let run ${other!} finish, or abandon it with \`deep-review abandon --run ${other!} --reason <text>\`; the review of run ${reviewed.id} is written`), message);
    assert.equal(reviewStatus(reviewed), 'complete');
    assert.equal(box.events(reviewed.id).some(([kind]) => kind === 'fix.pinned'), false, 'nothing was pinned, so one run stays active');
    assert.equal(fakeGhCalls(script).length, 4, 'the refused continuation read nothing from GitHub');
    const created = box.checkpoint.fold(other!);
    box.checkpoint.append(created.id, created.lastSequence, [{ kind: 'run.abandoned', version: 1, payload: { reason: 'another command' } }]);
    reportText(await box.fix('claude', { scope: pullRequestSource(box, gh) }));
    assert.notEqual(box.checkpoint.fold(reviewed.id).review!.continuedFrom, null, 'the same run, continued once the other run was abandoned');
  });

  it('pins the run it continues while it holds the start lock, so an engine that starts beside it finds the continued run active and creates none', async (t) => {
    const box = ReviewSandbox.forTest(t, fixingScript);
    const { gh } = fakeGhWith(t, pullRequestSteps(box));
    const { checkpoint, log, heldAtPin, activeAfter } = besideContinuation(box);
    reportText(await box.fix('claude', { scope: pullRequestSource(box, gh), checkpoint, log }));
    assert.deepEqual(heldAtPin, [true], 'the start lock was held when the pin was appended');
    assert.deepEqual(activeAfter, [box.run().id], 'the next engine to take the start lock finds the continued run');
  });

  it('waits for the start lock that another command holds, as an abandon does while it waits for the run, rather than refuse (R2 of an abandon that ends the engine)', async (t) => {
    const box = ReviewSandbox.forTest(t, fixingScript);
    const { gh } = fakeGhWith(t, pullRequestSteps(box));
    let held = false;
    // Another command takes the start lock once the read-only report is written, before the same command continues its run, and lets it go a moment later.
    const log = (line: string): void => {
      box.logs.push(line);
      if (held || !/^run \S+: report written to /.test(line)) return;
      held = true;
      setTimeout(acquireStartLock(box.checkpoint.root), 400);
    };
    reportText(await box.fix('claude', { scope: pullRequestSource(box, gh), log }));
    assert.ok(held, 'the start lock was held');
    const runs = box.checkpoint.foldRuns();
    assert.equal(runs.length, 1, 'no second run');
    assert.notEqual(runs[0]!.review!.continuedFrom, null, 'the same run, continued into the fix pass');
  });
});
