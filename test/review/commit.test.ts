import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { after, before, beforeEach, describe, it, type TestContext } from 'node:test';
import { UnreadableRunError } from '../../src/checkpoint/errors.ts';
import type { CommitsPrepared } from '../../src/checkpoint/events.ts';
import type { RunState } from '../../src/checkpoint/fold.ts';
import { runHead } from '../../src/checkpoint/fix-state.ts';
import { commitRun, currentBranch, moveFailure, settleOpenSeries } from '../../src/review/commit.ts';
import { reportCopyPath } from '../../src/review/report-copy.ts';
import { shortRunId } from '../../src/review/runs.ts';
import { ReviewRefusedError } from '../../src/review/errors.ts';
import { acquireRunLock } from '../../src/review/lock.ts';
import { withoutVariables } from '../../src/runtime/environment.ts';
import { freezeLimitBytes } from '../../src/scope/capture.ts';
import { deciderAnswer, fixerAnswer, type Script } from '../helpers/fake-runtime.ts';
import { baseEnvironment, type Finished, node } from '../helpers/launcher.ts';
import { git, write } from '../helpers/repository.ts';
import { afterFind, otherEngine, ReviewSandbox, sandboxConcurrency } from '../helpers/review-sandbox.ts';

const cli = resolve(import.meta.dirname, '../../src/cli.ts');
const found = (file: string, line: number, summary: string): Record<string, unknown> => ({ file, line, summary, detail: `${summary}: the failure` });
const noLeads = ['REMOVALS', 'RIPPLE', 'FOOTGUNS', 'WRAPPERS', 'EFFICIENCY', 'DESIGN', 'DUPLICATION', 'ALTITUDE', 'CONVENTIONS'].map((angle) => ({ angle, lead: null }));

const fixedA = 'export function parse(text: string | null) {\n  return text?.length ?? 0;\n}\n';
const fixedB = 'import { parse } from \'./a.ts\';\nexport const b = parse("x");\n';

/** Two findings, one in src/a.ts and one in src/b.ts, each fixed by its cluster's fixer, which also adds a test to the first. */
const twoFixes: Script = {
  triage: { output: { candidates: [found('src/a.ts', 2, 'text is dereferenced when null'), found('src/b.ts', 1, 'b calls parse without importing it')], leads: noLeads, change: null } },
  'fixer:fixes:c1-1': { edits: [{ writes: { 'src/a.ts': fixedA, 'test/a.test.ts': 'test a\n' } }], output: fixerAnswer([{ files: ['src/a.ts', 'test/a.test.ts'], subject: 'fix(a): Return 0 for a null text' }]) },
  'fixer:fixes:c2-1': { edits: [{ writes: { 'src/b.ts': fixedB } }], output: fixerAnswer([{ files: ['src/b.ts'], subject: 'fix(b): Import parse' }]) },
};

describe('deep-review commit', { timeout: 900_000, concurrency: sandboxConcurrency }, () => {
  /** A fix run of `twoFixes` to its report, concurrency 1 so c1's revision is recorded first. */
  const fixRun = async (box: ReviewSandbox, script: Script = twoFixes): Promise<string> => {
    box.script(script);
    const outcome = await box.fix('claude', { flags: { concurrency: 1 } });
    assert.equal(outcome.kind, 'report', JSON.stringify(outcome));
    return box.run().id;
  };
  /** A sandbox for the test `t` alone, holding a fix run of `script` to its report. */
  const fixedBox = async (t: TestContext, script?: Script): Promise<ReviewSandbox> => {
    const box = ReviewSandbox.forTest(t);
    await fixRun(box, script);
    return box;
  };
  const refused = (pattern: RegExp) => (error: unknown): boolean => error instanceof ReviewRefusedError && pattern.test(error.message);

  it('commits an unfinished attempt\'s edits with the message the retry gave on verifying them, its trailer saying so, and its leftovers under the engine\'s', async (t) => {
    const box = await fixedBox(t, {
      triage: { output: { candidates: [found('src/a.ts', 2, 'text is dereferenced when null')], leads: noLeads, change: null } },
      'fixer:fixes:c1-1': [
        // The first attempt snapshots its finding, writes a test after the snapshot, and dies.
        { edits: [{ writes: { 'src/a.ts': fixedA }, snapshot: 0 }, { writes: { 'test/a.test.ts': 'test a\n' } }], exit: 3 },
        { output: fixerAnswer([{ status: 'already-applied', files: ['src/a.ts'], subject: 'fix(a): Return 0 for a null text' }]) },
      ],
    });
    const outcome = commitRun({ checkpoint: box.checkpoint, worktree: box.repo });
    assert.deepEqual(outcome.commits.map((commit) => commit.subject), ['fix(a): Return 0 for a null text', 'chore: keep the partial edits of batch c1-1']);
    assert.match(git(box.repo, 'log', '-1', '--format=%B', outcome.commits[0]!.sha), /^fix\(a\): Return 0 for a null text\n\nWhy finding 0 changed\.\n\nDeep-review: run [0-9a-f-]+, SCAN-1 \(SCAN, PLAUSIBLE\), from an unfinished attempt of batch c1-1$/);
    assert.match(git(box.repo, 'log', '-1', '--format=%B', outcome.commits[1]!.sha), /\n\nDeep-review: run [0-9a-f-]+, partial edits of an unfinished attempt of batch c1-1$/);
    assert.deepEqual(git(box.repo, 'diff-tree', '--no-commit-id', '--name-only', '-r', outcome.commits[1]!.sha).split('\n'), ['test/a.test.ts']);
    assert.equal(git(box.repo, 'status', '--porcelain'), '');
  });

  /** `twoFixes` with c1's fixer naming two stale documents, and the documentation step's worker as `step` scripts it. */
  const documented = (step: Script[string]): Script => ({
    ...twoFixes,
    'fixer:fixes:c1-1': { edits: [{ writes: { 'src/a.ts': fixedA, 'test/a.test.ts': 'test a\n' } }], output: fixerAnswer([{ files: ['src/a.ts', 'test/a.test.ts'], subject: 'fix(a): Return 0 for a null text' }], [{ file: './README.md', what: 'parse throws on a null text' }, { file: 'docs/b.md', what: 'b calls parse with no import' }]) },
    documentation: step,
  });

  it('commits the documentation step\'s revisions after every fix\'s, each trailer naming its documents by their paths, the search\'s too (R5 of the documentation step)', async (t) => {
    const box = await fixedBox(t, documented({
      // No snapshot after the first document, so its edit is carried into the second's revision, which names both.
      edits: [{ writes: { 'README.md': 'parse returns 0 for a null text\n', 'docs/b.md': 'b imports parse\n' }, snapshot: 1 }, { writes: { 'CHANGES.md': 'parse returns 0 for a null text\n' } }],
      output: fixerAnswer([{ files: ['README.md'], subject: 'docs: Say parse returns 0 for a null' }, { files: ['docs/b.md'], subject: 'docs(b): Say b imports parse' }, { files: ['CHANGES.md'], subject: 'docs: Note the null in the changes' }]),
    }));
    // An attempt of the step that failed would split its edits otherwise; its reasons say why.
    assert.deepEqual(box.run().review!.units.documentation.documentation?.failures.map((failure) => failure.reason) ?? [], []);
    const outcome = commitRun({ checkpoint: box.checkpoint, worktree: box.repo });
    assert.deepEqual(outcome.commits.map((commit) => commit.subject), ['fix(a): Return 0 for a null text', 'fix(b): Import parse', 'docs: Apply doc-1, doc-2', 'docs: Note the null in the changes']);
    assert.match(git(box.repo, 'log', '-1', '--format=%B', outcome.commits[2]!.sha), /\n\nDeep-review: run [0-9a-f-]+, documentation of README\.md, documentation of docs\/b\.md$/);
    assert.match(git(box.repo, 'log', '-1', '--format=%B', outcome.commits[3]!.sha), /^docs: Note the null in the changes\n\nWhy finding 2 changed\.\n\nDeep-review: run [0-9a-f-]+, documentation that the search found$/);
    assert.deepEqual(git(box.repo, 'diff-tree', '--no-commit-id', '--name-only', '-r', outcome.commits[2]!.sha).split('\n'), ['README.md', 'docs/b.md']);
    assert.equal(git(box.repo, 'status', '--porcelain'), '');
  });

  it('commits what an unfinished attempt of the documentation step left, naming the step, with the message its retry gave', async (t) => {
    const box = await fixedBox(t, documented([
      { edits: [{ writes: { 'README.md': 'parse returns 0 for a null text\n' }, snapshot: 0 }], exit: 3 },
      { output: fixerAnswer([{ status: 'already-applied', files: ['README.md'], subject: 'docs: Say parse returns 0 for a null' }, { status: 'already-applied' }, { status: 'already-applied' }]) },
    ]));
    const outcome = commitRun({ checkpoint: box.checkpoint, worktree: box.repo });
    assert.deepEqual(outcome.commits.map((commit) => commit.subject), ['fix(a): Return 0 for a null text', 'fix(b): Import parse', 'docs: Say parse returns 0 for a null']);
    assert.match(git(box.repo, 'log', '-1', '--format=%B', outcome.commits[2]!.sha), /\n\nDeep-review: run [0-9a-f-]+, documentation of README\.md, from an unfinished attempt of the documentation step$/);
  });

  it('keeps a documentation trailer on one line when the fixer\'s path holds a line break', async (t) => {
    const box = await fixedBox(t, {
      ...twoFixes,
      'fixer:fixes:c1-1': { edits: [{ writes: { 'src/a.ts': fixedA } }], output: fixerAnswer([{ files: ['src/a.ts'], subject: 'fix(a): Return 0 for a null text' }], [{ file: 'docs/odd\nFoo: bar.md', what: 'parse throws on a null text' }]) },
      documentation: { edits: [{ writes: { 'README.md': 'parse returns 0 for a null text\n' }, snapshot: 0 }], output: fixerAnswer([{ files: ['README.md'], subject: 'docs: Say parse returns 0 for a null' }, { status: 'already-applied' }]) },
    });
    const outcome = commitRun({ checkpoint: box.checkpoint, worktree: box.repo });
    assert.equal(outcome.commits[2]?.subject, 'docs: Say parse returns 0 for a null');
    assert.match(git(box.repo, 'log', '-1', '--format=%B', outcome.commits[2]!.sha), /\n\nDeep-review: run [0-9a-f-]+, documentation of docs\/odd Foo: bar\.md$/);
  });

  it('commits an answer pass\'s revisions as a later series from the last commit it made, without the change again (R6, R8 of answers)', async (t) => {
    const box = ReviewSandbox.forTest(t);
    write(box.repo, 'src/a.ts', 'export function parse(text: string | null) {\n  return text!.length;\n}\n');
    const ruled = 'export function parse(text: string | null) {\n  if (text === null) throw new Error(\'parse throws on a null input\');\n  return text.length;\n}\n';
    const runId = await fixRun(box, {
      triage: { output: { candidates: [found('src/a.ts', 2, 'text is dereferenced when null')], leads: noLeads, change: null } },
      decider: { output: deciderAnswer([{ departs: true }]) },
      'fixer:fixes:c1-1': { edits: [{ writes: { 'src/a.ts': fixedA } }], output: fixerAnswer([{ files: ['src/a.ts'], subject: 'fix(a): Return 0 for a null text' }]) },
      'fixer:answer:pass-1': { edits: [{ writes: { 'src/a.ts': ruled }, snapshot: 0 }], output: fixerAnswer([{ files: ['src/a.ts'], subject: 'fix(a): Throw on a null text, as the rule says' }]) },
    });
    const first = commitRun({ checkpoint: box.checkpoint, worktree: box.repo, changeMessage: 'feat: Accept a null text' });
    assert.deepEqual(first.commits.map((commit) => commit.subject), ['feat: Accept a null text', 'fix(a): Return 0 for a null text']);
    assert.throws(() => commitRun({ checkpoint: box.checkpoint, worktree: box.repo, runId }), refused(/commits were already created, and it has no revision since/));
    assert.throws(() => commitRun({ checkpoint: box.checkpoint, worktree: box.repo }), refused(/no completed fix run has changes left to commit/), 'with no --run, no run is committable');

    // The author rejects the departure; the pass runs on the committed run, its HEAD the series' last commit, not the scope's head.
    const id = box.run().review!.decisions![0]!.id;
    box.checkpoint.append(runId, box.run().lastSequence, [{ kind: 'answer.recorded', version: 1, payload: { id, answer: { kind: 'reject' }, note: null } }, { kind: 'answer.pass', version: 1, payload: { ids: [id] } }]);
    const outcome = await box.review('claude');
    assert.equal(outcome.kind, 'report', JSON.stringify(outcome));
    const passed = box.run();
    assert.equal(passed.review!.fix!.revisions.length, 2);
    assert.deepEqual(passed.review!.answers[0]!.appliedBy, { phase: 'answer', key: 'pass-1' });
    assert.ok(!passed.review!.checks.some((check) => check.drifted), 'HEAD at the last commit made for the run is no drift');

    assert.throws(() => commitRun({ checkpoint: box.checkpoint, worktree: box.repo, changeMessage: 'feat: Again' }), refused(/change was committed with its first series, so there is no change to commit first; leave out --change-message/));
    // A commit on top moves HEAD past the run's head, which is refused naming the last commit made for the run.
    write(box.repo, 'other.txt', 'x\n');
    git(box.repo, 'add', 'other.txt');
    git(box.repo, 'commit', '-q', '-m', 'chore: Add other');
    assert.throws(() => commitRun({ checkpoint: box.checkpoint, worktree: box.repo }), refused(new RegExp(`^HEAD is [0-9a-f]+, not ${first.commits[1]!.sha}, the last commit made for run ${runId}; `)));
    git(box.repo, 'reset', '-q', '--soft', 'HEAD~1');
    const later = commitRun({ checkpoint: box.checkpoint, worktree: box.repo });
    assert.equal(later.runId, runId, 'with no --run, the run with an uncommitted revision is chosen');
    assert.deepEqual(later.commits.map((commit) => commit.subject), ['fix(a): Throw on a null text, as the rule says']);
    assert.equal(git(box.repo, 'rev-parse', `${later.commits[0]!.sha}^`), first.commits[1]!.sha, 'built on the last commit of the first series');
    assert.equal(git(box.repo, 'show', `${later.commits[0]!.sha}:src/a.ts`), ruled.trimEnd());
    assert.match(git(box.repo, 'log', '-1', '--format=%B', later.commits[0]!.sha), new RegExp(`\\n\\nDeep-review: run ${runId}, answer to ${id} \\(SCAN, PLAUSIBLE\\)$`));
    assert.deepEqual(later.unstaged, ['other.txt'], 'the file of the commit that was undone stays, unstaged');
    assert.equal(git(box.repo, 'status', '--porcelain'), '?? other.txt');
    const series = box.run().review!.fix!.commits;
    assert.deepEqual(series.map((entry) => [entry.to, entry.commits.map((commit) => commit.revision)]), [[first.commits[1]!.sha, ['change', 0]], [later.commits[0]!.sha, [1]]]);
    assert.equal(series[1]!.from, first.commits[1]!.sha);
  });

  it('commits the captured change first in worktree mode, from its frozen bytes, with the message given, and refuses without one', async (t) => {
    const box = ReviewSandbox.forTest(t);
    // An uncommitted change makes the review's scope the worktree.
    write(box.repo, 'src/c.ts', 'export const c = 1;\n');
    write(box.repo, 'src/a.ts', 'export function parse(text: string | null) {\n  return text!.length;\n}\n');
    await fixRun(box, {
      triage: { output: { candidates: [found('src/a.ts', 2, 'text is dereferenced when null')], leads: noLeads, change: null } },
      'fixer:fixes:c1-1': { edits: [{ writes: { 'src/a.ts': fixedA } }], output: fixerAnswer([{ files: ['src/a.ts'], subject: 'fix(a): Return 0 for a null text' }]) },
    });
    assert.equal(box.run().scope!.mode, 'worktree');
    assert.throws(() => commitRun({ checkpoint: box.checkpoint, worktree: box.repo }), refused(/give that commit's message with --change-message/));
    const outcome = commitRun({ checkpoint: box.checkpoint, worktree: box.repo, changeMessage: 'feat: Add c and accept a null text\n\nThe change under review.' });
    assert.deepEqual(outcome.commits.map((commit) => commit.subject), ['feat: Add c and accept a null text', 'fix(a): Return 0 for a null text']);
    // The change's commit holds the change as reviewed, and the fix's commit only the fix.
    assert.equal(git(box.repo, 'show', `${outcome.commits[0]!.sha}:src/a.ts`), 'export function parse(text: string | null) {\n  return text!.length;\n}');
    assert.equal(git(box.repo, 'show', `${outcome.commits[0]!.sha}:src/c.ts`), 'export const c = 1;');
    assert.deepEqual(git(box.repo, 'diff-tree', '--no-commit-id', '--name-only', '-r', outcome.commits[1]!.sha).split('\n'), ['src/a.ts']);
    assert.equal(git(box.repo, 'status', '--porcelain'), '');
    assert.equal(box.run().review!.fix!.commits[0]!.commits[0]!.revision, 'change');
  });

  it('refuses a run without a report, one without the fix pass, and one that changed no file', async (t) => {
    const box = ReviewSandbox.forTest(t);
    box.script({ triage: { exit: 2 } });
    assert.equal((await box.fix('claude')).kind, 'blocked');
    assert.throws(() => commitRun({ checkpoint: box.checkpoint, worktree: box.repo, runId: box.run().id }), refused(/has no report yet/));
    box.checkpoint.append(box.run().id, box.run().lastSequence, [{ kind: 'run.abandoned', version: 1, payload: { reason: 'next case' } }]);
    box.script({});
    assert.equal((await box.review('claude')).kind, 'report');
    const readOnly = box.checkpoint.foldRuns().at(-1)!.id;
    assert.throws(() => commitRun({ checkpoint: box.checkpoint, worktree: box.repo, runId: readOnly }), refused(/never went into the fix pass, so it has no fixes to commit$/));
    // The first 8 characters of the id name the same run (R11 of the questions in the chat).
    assert.throws(() => commitRun({ checkpoint: box.checkpoint, worktree: box.repo, runId: shortRunId(readOnly) }), refused(new RegExp(`^run ${readOnly} never went into the fix pass, so it has no fixes to commit$`)));
    // A fix run whose fixer found its finding already applied, and changed nothing: a new run, not a continuation of the read-only one, which found nothing.
    box.script({ ...twoFixes, 'fixer:fixes:c1-1': { output: fixerAnswer([{ status: 'already-applied', files: [] }]) }, 'fixer:fixes:c2-1': { output: fixerAnswer([{ status: 'already-applied', files: [] }]) } });
    assert.equal((await box.fix('claude', { fresh: true })).kind, 'report');
    const unchanged = box.checkpoint.foldRuns().at(-1)!.id;
    assert.throws(() => commitRun({ checkpoint: box.checkpoint, worktree: box.repo, runId: unchanged }), refused(/changed no file, so there is nothing to commit/));
  });

  it('commits the fix run that finished last, a read-only run continued after a newer fix run finished rather than that newer one (R9 of fix pass continuation)', async (t) => {
    const box = ReviewSandbox.forTest(t, twoFixes);
    assert.equal((await box.review('claude')).kind, 'report');
    const continued = box.checkpoint.foldRuns().at(-1)!.id;
    // A fix run created after the read-only one, left uncommitted, and its edits put back so the read-only run's change is as it reviewed it.
    assert.equal((await box.fix('claude', { fresh: true, flags: { concurrency: 1 } })).kind, 'report');
    const created = box.checkpoint.foldRuns().at(-1)!;
    assert.notEqual(created.id, continued);
    assert.equal(created.review!.fix!.revisions.length, 2, 'the newer fix run is committable');
    git(box.repo, 'checkout', '--', 'src');
    rmSync(join(box.repo, 'test'), { recursive: true });
    box.script(twoFixes);
    assert.equal((await box.fix('claude', { flags: { concurrency: 1 } })).kind, 'report');
    assert.notEqual(box.checkpoint.fold(continued).review!.continuedFrom, null, 'the read-only run was continued, not a third run created');
    assert.ok(box.checkpoint.fold(continued).lastSequence > box.checkpoint.fold(created.id).lastSequence, 'the continued run finished after the newer one');
    const outcome = commitRun({ checkpoint: box.checkpoint, worktree: box.repo, log: () => {} });
    assert.equal(outcome.runId, continued, 'the run that finished last, not the one created last');
    assert.deepEqual(outcome.commits.map((commit) => commit.subject), ['fix(a): Return 0 for a null text', 'fix(b): Import parse']);
  });

  it('refuses a revised file too large to have been frozen, before any object is written', async (t) => {
    const big = 'x'.repeat(freezeLimitBytes + 1);
    const box = await fixedBox(t, {
      triage: { output: { candidates: [found('src/a.ts', 2, 'needs a big table')], leads: noLeads, change: null } },
      'fixer:fixes:c1-1': { edits: [{ writes: { 'src/a.ts': fixedA, 'src/table.txt': big } }], output: fixerAnswer([{ files: ['src/a.ts', 'src/table.txt'] }]) },
    });
    const objects = git(box.repo, 'count-objects');
    assert.throws(() => commitRun({ checkpoint: box.checkpoint, worktree: box.repo }), refused(/src\/table\.txt is larger than the run freezes/));
    assert.equal(git(box.repo, 'count-objects'), objects, 'no object was written');
  });

  it('commits on a detached HEAD, moving HEAD itself', async (t) => {
    const box = ReviewSandbox.forTest(t);
    git(box.repo, 'checkout', '-q', '--detach');
    await fixRun(box);
    const outcome = commitRun({ checkpoint: box.checkpoint, worktree: box.repo });
    assert.equal(git(box.repo, 'rev-parse', 'HEAD'), outcome.commits.at(-1)!.sha);
    assert.equal(git(box.repo, 'rev-parse', 'main'), box.run().scope!.head, 'the branch HEAD left stays where it was');
  });


  // These start from the same run, which the engine refuses to commit from
  // any path but its own: they take turns in one sandbox, restored before each.
  describe('from one fix run of twoFixes', { concurrency: 1 }, () => {
    let box: ReviewSandbox;
    let runId: string;
    let restored = false;
    before(async () => {
      box = new ReviewSandbox();
      runId = await fixRun(box);
      box.keep();
    });
    beforeEach(() => {
      // The first test runs on the sandbox exactly as keep() copied it, so only the later ones need it put back.
      if (restored) box.restore();
      restored = true;
    });
    after(() => {
      box.close();
    });

    it('builds one commit per revision from the frozen bytes, moves the branch once, and leaves the tree clean, with no hook run', () => {
      const head = git(box.repo, 'rev-parse', 'HEAD');
      // A pre-commit hook that leaves a marker: a commit built with plumbing never runs it.
      const marker = join(box.directory, 'hook-ran');
      const hook = join(box.repo, '.git', 'hooks', 'pre-commit');
      writeFileSync(hook, `#!/bin/sh\necho ran > "${marker.replaceAll('\\', '/')}"\n`);
      chmodSync(hook, 0o755);
      const outcome = commitRun({ checkpoint: box.checkpoint, worktree: box.repo });
      assert.equal(outcome.runId, runId);
      assert.deepEqual(outcome.commits.map((commit) => commit.subject), ['fix(a): Return 0 for a null text', 'fix(b): Import parse']);
      assert.equal(existsSync(marker), false, 'no hook ran');
      // The branch moved to the last commit, each commit touching exactly its revision's paths.
      assert.equal(git(box.repo, 'rev-parse', 'HEAD'), outcome.commits[1]!.sha);
      assert.equal(git(box.repo, 'rev-parse', 'HEAD~2'), head);
      assert.deepEqual(git(box.repo, 'diff-tree', '--no-commit-id', '--name-only', '-r', outcome.commits[0]!.sha).split('\n'), ['src/a.ts', 'test/a.test.ts']);
      assert.deepEqual(git(box.repo, 'diff-tree', '--no-commit-id', '--name-only', '-r', outcome.commits[1]!.sha).split('\n'), ['src/b.ts']);
      assert.equal(git(box.repo, 'status', '--porcelain'), '', 'the worktree and the index equal the last commit');
      assert.equal(git(box.repo, 'show', 'HEAD:src/b.ts'), fixedB.trimEnd());
      // Author and committer come from the user's configuration; the message carries the trailer.
      assert.equal(git(box.repo, 'log', '-1', '--format=%an <%ae> / %cn <%ce>'), 'Test <test@example.invalid> / Test <test@example.invalid>');
      assert.match(git(box.repo, 'log', '-1', '--format=%B', outcome.commits[0]!.sha), /^fix\(a\): Return 0 for a null text\n\nWhy finding 0 changed\.\n\nDeep-review: run [0-9a-f-]+, SCAN-1 \(SCAN, PLAUSIBLE\)$/);
      const series = box.run().review!.fix!.commits;
      assert.equal(series.length, 1, 'one series');
      const commits = series[0]!;
      assert.deepEqual(commits.commits.map((commit) => [commit.sha, commit.revision]), [[outcome.commits[0]!.sha, 0], [outcome.commits[1]!.sha, 1]]);
      assert.equal(commits.from, head);
      assert.equal(commits.to, outcome.commits[1]!.sha);
      // A second invocation is refused by the ledger's record, naming the commits.
      assert.throws(() => commitRun({ checkpoint: box.checkpoint, worktree: box.repo, runId }), refused(/commits were already created/));
      assert.throws(() => commitRun({ checkpoint: box.checkpoint, worktree: box.repo }), refused(/no completed fix run has changes left to commit/));
    });

    it('refuses --change-message for a run that reviewed a committed change', () => {
      assert.throws(() => commitRun({ checkpoint: box.checkpoint, worktree: box.repo, changeMessage: 'x' }), refused(/leave out --change-message/));
    });

    it('refuses when HEAD is not the head the run reviewed, and when a revised file changed after the run', () => {
      write(box.repo, 'src/b.ts', 'edited after the run\n');
      assert.throws(() => commitRun({ checkpoint: box.checkpoint, worktree: box.repo }), refused(/no longer holds what run .* recorded at src\/b\.ts \(modified\)/));
      write(box.repo, 'src/b.ts', fixedB);
      git(box.repo, 'commit', '-q', '--allow-empty', '-m', 'a commit after the run');
      assert.throws(() => commitRun({ checkpoint: box.checkpoint, worktree: box.repo }), refused(/HEAD is [0-9a-f]+, not [0-9a-f]+, the head run .* reviewed/));
      assert.deepEqual(box.run().review!.fix!.commits, [], 'nothing was recorded');
    });

    it('leaves the ref where it is when a commit lands while the commits are built, and the built commits unreferenced', () => {
      let landed = '';
      assert.throws(() => commitRun({
        checkpoint: box.checkpoint,
        worktree: box.repo,
        beforeMove: () => {
          git(box.repo, 'commit', '-q', '--allow-empty', '-m', 'landed meanwhile');
          landed = git(box.repo, 'rev-parse', 'HEAD');
        },
      }), refused(/refs\/heads\/main moved while the commits were built, so it was left where it is/));
      assert.equal(git(box.repo, 'rev-parse', 'HEAD'), landed);
      const fix = box.run().review!.fix!;
      assert.deepEqual(fix.commits, []);
      // git refused the move, so the series it prepared did not happen and is dropped at once (R9 of resumable runs).
      assert.equal(fix.openSeries, null);
      assert.equal(fix.droppedSeries.length, 1);
    });

    /** Cut a commit after it recorded its series and before the ref moved, as a stop there does, and give the series it prepared. */
    const cutBeforeMove = (): CommitsPrepared => {
      assert.throws(() => commitRun({
        checkpoint: box.checkpoint,
        worktree: box.repo,
        beforeMove: () => {
          throw new Error('stopped before update-ref');
        },
      }), /stopped before update-ref/);
      const open = box.run().review!.fix!.openSeries;
      assert.ok(open !== null, 'the series is on the ledger before the ref moves');
      return open;
    };

    it('drops a series a stop cut short before the ref moved, and builds it again at the next commit (R9 of resumable runs)', () => {
      const head = git(box.repo, 'rev-parse', 'HEAD');
      const open = cutBeforeMove();
      assert.equal(git(box.repo, 'rev-parse', 'HEAD'), head);
      assert.equal(runHead(box.run()), head, 'the run\'s head does not move for an open series');
      const logs: string[] = [];
      const outcome = commitRun({ checkpoint: box.checkpoint, worktree: box.repo, log: (line) => logs.push(line) });
      assert.deepEqual(logs, [`run ${runId}: a commit a stop cut short had left HEAD at ${head.slice(0, 12)}; its series is dropped`]);
      const fix = box.run().review!.fix!;
      assert.deepEqual(fix.droppedSeries, [open]);
      assert.equal(fix.openSeries, null);
      assert.equal(fix.commits.length, 1);
      assert.equal(git(box.repo, 'rev-parse', 'HEAD'), outcome.commits.at(-1)!.sha);
      assert.equal(git(box.repo, 'status', '--porcelain'), '');
    });

    /** A refreshCopy that records the run it is given and whether the run's lock was still held then. */
    const copyRecorder = (): { copied: { sequence: number; held: boolean }[]; refreshCopy: (run: RunState) => void } => {
      const copied: { sequence: number; held: boolean }[] = [];
      const refreshCopy = (run: RunState): void => {
        let held = false;
        try {
          acquireRunLock(box.checkpoint.root, run.id)();
        } catch (error) {
          held = error instanceof ReviewRefusedError && error.code === 'lock-held';
        }
        copied.push({ sequence: run.lastSequence, held });
      };
      return { copied, refreshCopy };
    };

    it('writes the copy of the report again under the run\'s lock, from the run with its commits (R14 of the brief of a run)', () => {
      const { copied, refreshCopy } = copyRecorder();
      commitRun({ checkpoint: box.checkpoint, worktree: box.repo, refreshCopy });
      assert.deepEqual(copied, [{ sequence: box.checkpoint.ledger.lastSequence(runId), held: true }], 'once, holding the commits, before the lock is released');
    });

    it('writes the copy again when the command stops after the series is prepared, and a failed copy only logs (R14, TD6 of the brief of a run)', () => {
      const { copied, refreshCopy } = copyRecorder();
      assert.throws(() => commitRun({
        checkpoint: box.checkpoint,
        worktree: box.repo,
        refreshCopy,
        beforeMove: () => {
          throw new Error('stopped before update-ref');
        },
      }), /stopped before update-ref/);
      assert.ok(box.run().review!.fix!.openSeries !== null);
      assert.deepEqual(copied, [{ sequence: box.checkpoint.ledger.lastSequence(runId), held: true }], 'the copy sees the open series');
      const logs: string[] = [];
      const outcome = commitRun({
        checkpoint: box.checkpoint,
        worktree: box.repo,
        log: (line) => logs.push(line),
        refreshCopy: () => {
          throw new Error('disk full');
        },
      });
      assert.equal(outcome.commits.length, 2, 'a copy never fails the command');
      assert.ok(logs.includes(`run ${runId}: could not write the copy of the report: disk full`), JSON.stringify(logs));
    });

    it('completes a series a stop cut short after the ref moved, at the next commit, which makes no commit of its own (R9 of resumable runs)', () => {
      const open = cutBeforeMove();
      // What the cut commit did next: the ref moved, and neither the index reset nor the record of the commits followed.
      git(box.repo, 'update-ref', 'refs/heads/main', open.to, open.from);
      assert.notEqual(git(box.repo, 'status', '--porcelain'), '', 'the index still holds the old head');
      const logs: string[] = [];
      const outcome = commitRun({ checkpoint: box.checkpoint, worktree: box.repo, log: (line) => logs.push(line) });
      assert.deepEqual(outcome, { runId, commits: open.commits.map((commit) => ({ sha: commit.sha, subject: commit.subject })), unstaged: [] });
      assert.deepEqual(logs, [`run ${runId}: a commit a stop cut short had moved HEAD to ${open.to.slice(0, 12)}; the 2 commits it made are recorded now`]);
      const fix = box.run().review!.fix!;
      assert.deepEqual(fix.commits, [open]);
      assert.equal(fix.openSeries, null);
      assert.equal(runHead(box.run()), open.to);
      assert.equal(git(box.repo, 'rev-parse', 'HEAD'), open.to);
      assert.equal(git(box.repo, 'status', '--porcelain'), '', 'the index is reset to the new head');
      assert.throws(() => commitRun({ checkpoint: box.checkpoint, worktree: box.repo, runId }), refused(/commits were already created/));
    });

    /** Cut a commit after its ref moved and before the index reset, then stage `notes.txt`, as a person may before the next command; give the series. */
    const cutAfterMoveAndStage = (): CommitsPrepared => {
      const open = cutBeforeMove();
      git(box.repo, 'update-ref', 'refs/heads/main', open.to, open.from);
      write(box.repo, 'notes.txt', 'mine\n');
      git(box.repo, 'add', 'notes.txt');
      return open;
    };

    it('names a staged path the completed series does not hold, which its index reset unstaged, and leaves its bytes in the tree (R9 of resumable runs)', () => {
      const open = cutAfterMoveAndStage();
      const logs: string[] = [];
      const outcome = commitRun({ checkpoint: box.checkpoint, worktree: box.repo, log: (line) => logs.push(line) });
      assert.deepEqual(outcome.unstaged, ['notes.txt'], 'the series\' own paths, which the index held at the old head, are not named');
      assert.deepEqual(logs, [`run ${runId}: a commit a stop cut short had moved HEAD to ${open.to.slice(0, 12)}; the 2 commits it made are recorded now`], 'the outcome names the path, so the log does not twice');
      assert.equal(git(box.repo, 'status', '--porcelain'), '?? notes.txt');
      assert.equal(readFileSync(join(box.repo, 'notes.txt'), 'utf8'), 'mine\n');
    });

    it('logs the staged paths a settle unstaged for a command other than commit (R9 of resumable runs)', () => {
      const open = cutAfterMoveAndStage();
      const logs: string[] = [];
      const settled = settleOpenSeries(box.checkpoint, box.run(), box.repo, (line) => logs.push(line));
      assert.deepEqual(settled.completed, open);
      assert.deepEqual(logs, [
        `run ${runId}: a commit a stop cut short had moved HEAD to ${open.to.slice(0, 12)}; the 2 commits it made are recorded now`,
        `run ${runId}: staged paths no commit holds were unstaged and are unchanged in the tree: notes.txt`,
      ]);
      assert.equal(git(box.repo, 'status', '--porcelain'), '?? notes.txt');
    });

    it('refuses a series a stop cut short when HEAD is at neither of its heads, naming both, and records nothing (R9 of resumable runs)', () => {
      const open = cutBeforeMove();
      git(box.repo, 'commit', '-q', '--allow-empty', '-m', 'a commit after the stop');
      const third = git(box.repo, 'rev-parse', 'HEAD');
      const sequence = box.checkpoint.ledger.lastSequence(runId);
      assert.throws(() => commitRun({ checkpoint: box.checkpoint, worktree: box.repo }), refused(new RegExp(`was moving HEAD from ${open.from} to ${open.to}, and HEAD is ${third}, at neither; move HEAD to ${open.to} to keep those commits, or to ${open.from} to drop them`)));
      assert.equal(box.checkpoint.ledger.lastSequence(runId), sequence);
      assert.deepEqual(box.run().review!.fix!.openSeries, open);
    });

    it('unstages a staged path no commit holds, naming it, and leaves its bytes in the tree', () => {
      write(box.repo, 'notes.txt', 'mine\n');
      git(box.repo, 'add', 'notes.txt');
      const outcome = commitRun({ checkpoint: box.checkpoint, worktree: box.repo });
      assert.deepEqual(outcome.unstaged, ['notes.txt']);
      assert.equal(git(box.repo, 'status', '--porcelain'), '?? notes.txt');
      assert.equal(readFileSync(join(box.repo, 'notes.txt'), 'utf8'), 'mine\n');
    });

    it('prints each commit and says no hook ran, exits 2 on a refusal, and 1 on a usage mistake', async () => {
      const environment = { ...baseEnvironment, HOME: box.home, USERPROFILE: box.home };
      const run = (...args: string[]): Promise<Finished> => node([cli, 'commit', ...args], { cwd: box.repo, env: environment });
      assert.equal((await run('--change-message', 'x')).status, 2);
      assert.match((await run('--json')).stderr, /--json does not apply to commit/);
      assert.equal((await run('--run', 'no-such-run')).status, 1);
      const made = await run();
      assert.equal(made.status, 0, made.stderr);
      assert.match(made.stdout, /^[0-9a-f]{12} fix\(a\): Return 0 for a null text\n[0-9a-f]{12} fix\(b\): Import parse\n$/);
      assert.match(made.stderr, /2 commits created; no commit hook ran/);
      // The copy of the report says the edits are committed now, which the record of its moment does not (R14 of the brief of a run).
      const committed = box.checkpoint.fold(runId);
      const copy = readFileSync(reportCopyPath(box.checkpoint.root, committed), 'utf8');
      assert.match(copy, /, and the fixes are committed\./);
      assert.doesNotMatch(readFileSync(box.checkpoint.evidence.pathOf(committed.review!.report!.report), 'utf8'), /the fixes are committed/, 'the record keeps its moment');
      assert.equal((await run()).status, 2, 'a second invocation is refused');
    });

    it('refuses with exit 2 before any object is written when git has no author or no committer identity, keeps a date git cannot read an error with exit 1, and makes every commit once it has an identity', async () => {
      // No setting of this machine and no variable gives an identity, and git may not derive one from the system.
      // LC_ALL keeps git's messages, which it translates, in the English this test asserts.
      const environment: NodeJS.ProcessEnv = {
        ...withoutVariables(baseEnvironment, ['GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL', 'EMAIL'], process.platform),
        HOME: box.home,
        USERPROFILE: box.home,
        GIT_CONFIG_GLOBAL: join(box.home, 'no-gitconfig'),
        GIT_CONFIG_NOSYSTEM: '1',
        LC_ALL: 'C',
      };
      git(box.repo, 'config', '--unset-all', 'user.name');
      git(box.repo, 'config', '--unset-all', 'user.email');
      git(box.repo, 'config', 'user.useConfigOnly', 'true');
      const run = (env: NodeJS.ProcessEnv = {}): Promise<Finished> => node([cli, 'commit'], { cwd: box.repo, env: { ...environment, ...env } });
      const state = (): unknown => [git(box.repo, 'rev-parse', 'HEAD'), git(box.repo, 'count-objects'), git(box.repo, 'status', '--porcelain'), box.checkpoint.ledger.lastSequence(runId)];
      const before = state();
      const refusal = (who: string): RegExp => new RegExp(`^refused: git has no ${who} identity for the commits \\(.+\\); set user\\.name and user\\.email with git config, in this repository or with --global for every repository, and run the command again\n$`);

      const unset = await run();
      assert.equal(unset.status, 2, unset.stderr);
      assert.match(unset.stderr, refusal('author'));
      assert.deepEqual(state(), before, 'no object, no moved HEAD and no event');

      // Each of these traces writes to stderr after git's reason, and none of them takes its place in the refusal.
      for (const trace of ['GIT_TRACE2', 'GIT_TRACE2_PERF', 'GIT_TRACE2_EVENT', 'GIT_TRACE_PERFORMANCE']) {
        const traced = await run({ [trace]: '1' });
        assert.equal(traced.status, 2, traced.stderr);
        assert.match(traced.stderr, /^refused: git has no author identity for the commits \(no (?:name|email) was given and auto-detection is disabled\); /, `${trace}: ${traced.stderr}`);
      }

      // An author from the environment, as git takes it, still leaves the committer.
      const author = await run({ GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.invalid' });
      assert.equal(author.status, 2, author.stderr);
      assert.match(author.stderr, refusal('committer'));
      assert.deepEqual(state(), before);

      git(box.repo, 'config', 'user.name', 'Test');
      git(box.repo, 'config', 'user.email', 'test@example.invalid');
      // A date git cannot read is no missing identity: the settings the refusal names would not correct it.
      const dated = await run({ GIT_AUTHOR_DATE: 'no date' });
      assert.equal(dated.status, 1, dated.stderr);
      assert.match(dated.stderr, /invalid date format/);

      const made = await run();
      assert.equal(made.status, 0, made.stderr);
      assert.match(made.stdout, /^[0-9a-f]{12} fix\(a\): Return 0 for a null text\n[0-9a-f]{12} fix\(b\): Import parse\n$/);
    });

    it('passes over a run this engine cannot read when it picks the run, commits the newest one it can, and refuses the unreadable run by name', () => {
      // Newer in the ledger than the fix run, so a choice of the newest run that ignored readability would take it.
      const unreadable = box.unreadableRun();
      const sequence = box.checkpoint.ledger.lastSequence(unreadable);
      const logs: string[] = [];
      const log = (line: string): void => {
        logs.push(line);
      };
      assert.throws(
        () => commitRun({ checkpoint: box.checkpoint, worktree: box.repo, runId: unreadable, log }),
        (error: unknown) => error instanceof UnreadableRunError && error.runId === unreadable && error.unknown.engine === otherEngine && error.unknown.sequence === sequence,
      );
      assert.deepEqual(logs, [], 'a named run is refused, not passed over');
      const outcome = commitRun({ checkpoint: box.checkpoint, worktree: box.repo, log });
      assert.equal(outcome.runId, runId);
      assert.deepEqual(outcome.commits.map((commit) => commit.subject), ['fix(a): Return 0 for a null text', 'fix(b): Import parse']);
      assert.deepEqual(logs, [`run ${unreadable}: passed over: it holds phase.finished@99 at sequence ${String(sequence)}, written by engine ${otherEngine}, which this engine (0.0.0-test) does not declare; an engine that declares it, such as the one that wrote it, can read the run`]);
      assert.equal(box.checkpoint.ledger.lastSequence(unreadable), sequence, 'nothing was appended to the run passed over');
    });

    it('refuses the chosen run by name when another engine makes it unreadable before its lock is taken, and commits nothing', () => {
      const head = git(box.repo, 'rev-parse', 'HEAD');
      // The engine that wrote the run appends an event this one does not declare right after the choice, before the run lock.
      const late = afterFind(box.checkpoint, () => {
        box.addUnknownEvent(runId);
      });
      assert.throws(() => commitRun({ checkpoint: late.checkpoint, worktree: box.repo }), (error: unknown) => error instanceof UnreadableRunError && error.runId === runId && error.unknown.engine === otherEngine);
      assert.equal(late.acted(), true);
      assert.equal(git(box.repo, 'rev-parse', 'HEAD'), head, 'no commit was made');
    });
  });
});

describe('a failed move of the ref', () => {
  // What commit.ts's git() throws: its own message, with the runner's error as the cause.
  const thrown = (cause: unknown): Error => new Error('git update-ref -m deep-review commit refs/heads/main last head failed: detail', { cause });

  it('reports a timed-out update-ref as an error saying the ref may have moved and its lock may remain, not as a refusal', () => {
    // A real timeout of the runner, which ends the child and throws with code ETIMEDOUT.
    let timedOut: unknown;
    try {
      execFileSync(process.execPath, ['-e', 'setTimeout(() => {}, 30_000)'], { timeout: 200, stdio: 'ignore', windowsHide: true });
    } catch (error) {
      timedOut = error;
    }
    assert.equal((timedOut as { code?: string } | undefined)?.code, 'ETIMEDOUT');
    const failure = moveFailure('refs/heads/main', 'last', thrown(timedOut));
    assert.equal(failure instanceof ReviewRefusedError, false, 'not a refusal, which would say the ref was left where it is');
    assert.match(failure.message, /^git update-ref timed out and was ended, so refs\/heads\/main may or may not point at last now, the commits are not recorded on the run, and git may have left refs\/heads\/main\.lock behind/);
    assert.match(failure.message, /: git update-ref -m deep-review commit refs\/heads\/main last head failed: detail$/);
  });

  it('reports any other failure as the ref having moved and been left where it is', () => {
    const failure = moveFailure('HEAD', 'last', thrown(Object.assign(new Error('Command failed'), { status: 128 })));
    assert.ok(failure instanceof ReviewRefusedError);
    assert.match(failure.message, /^HEAD moved while the commits were built, so it was left where it is and the commits are unreferenced: git update-ref/);
  });
});

describe('reading the branch HEAD names', () => {
  it('names the git command when git fails other than for a detached HEAD, as a timeout or a failed spawn does', () => {
    // A worktree that does not exist fails the spawn itself, with status null and no stderr, as a timed-out git throws.
    const missing = join(import.meta.dirname, 'no-such-worktree');
    assert.equal(existsSync(missing), false);
    assert.throws(() => currentBranch(missing), (error: Error) => {
      assert.match(error.message, /^git symbolic-ref -q HEAD failed: spawnSync .+ ENOENT$/);
      assert.equal((error.cause as { code?: string } | undefined)?.code, 'ENOENT');
      return true;
    });
  });
});
