// An abandon that ends the engine (docs/changes/2026-12-29-abandon-ends-the-engine.md):
// `deep-review abandon` against a review that runs in a process of its own,
// with a worker that holds, on every system CI runs. Nothing here signals
// the engine, so what ends it is the request beside the run's lock.
import assert from 'node:assert/strict';
import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { acquireRunLock, acquireStartLock, endRequestPath } from '../src/review/lock.ts';
import { main } from '../src/command.ts';
import { reviewStatus } from '../src/review/state.ts';
import { fixedA } from './helpers/fix-pass-fixture.ts';
import { type Finished, isAlive, until } from './helpers/launcher.ts';
import { git } from './helpers/repository.ts';
import { ContractSandbox, fixScenario } from './helpers/resume-contract.ts';
import { cliEntry, sandboxConcurrency } from './helpers/review-sandbox.ts';

/** How long a review of the fakes may take to reach the worker that holds, on a loaded runner. */
const reachTimeoutMs = 240_000;

/** The engines each sandbox started, which its test leaves none of behind, also when it fails before the engine ended. */
const engines = new WeakMap<ContractSandbox, ChildProcess[]>();

function sandboxFor(t: TestContext): ContractSandbox {
  const sandbox = new ContractSandbox(fixScenario);
  engines.set(sandbox, []);
  t.after(() => {
    for (const engine of engines.get(sandbox)!) engine.kill('SIGKILL');
    sandbox.close();
  });
  return sandbox;
}

/** A review in a process of its own that holds at the worker `hold` names; `ended` gives how it ended. */
function startReview(sandbox: ContractSandbox, hold: string): { ended: Promise<Finished>; running: () => boolean } {
  const child = spawn(process.execPath, [cliEntry, ...sandbox.reviewArgs()], { cwd: sandbox.box.repo, env: sandbox.environment({ FAKE_HOLD: hold }), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  const texts = { stdout: '', stderr: '' };
  child.stdout.on('data', (chunk: Buffer) => (texts.stdout += chunk.toString('utf8')));
  child.stderr.on('data', (chunk: Buffer) => (texts.stderr += chunk.toString('utf8')));
  engines.get(sandbox)!.push(child);
  const ended = new Promise<Finished>((done) => child.once('close', (status) => done({ status, ...texts })));
  return { ended, running: () => child.exitCode === null && child.signalCode === null };
}

/** Wait until the worker FAKE_HOLD names holds, and give its pid and its grandchild's. */
async function held(sandbox: ContractSandbox, running: () => boolean): Promise<readonly number[]> {
  const started = join(sandbox.startDirectory, 'started.json');
  await until(() => existsSync(started) || !running(), 'the worker that holds', reachTimeoutMs);
  assert.ok(existsSync(started), 'the review ended before the worker that holds');
  const pids = JSON.parse(readFileSync(started, 'utf8')) as { pid: number; grandchild: number };
  return [pids.pid, pids.grandchild];
}

/** `main` in this process with a short wait, for a holder that never ends. */
async function inProcess(sandbox: ContractSandbox, abandonWaitMs: number, ...args: string[]): Promise<Finished> {
  const texts = { stdout: '', stderr: '' };
  const status = await main(args, { stdout: (text) => (texts.stdout += text), stderr: (text) => (texts.stderr += text), environment: sandbox.environment(), cwd: sandbox.box.repo, abandonWaitMs });
  return { status, ...texts };
}

const asked = (runId: string): string => `run ${runId}: an engine is running it; asked it to end, waiting up to `;

describe('abandon ends the engine of the run', { timeout: 900_000, concurrency: sandboxConcurrency }, () => {
  it('ends a review while a finder runs, with its workers, closes the run, and leaves no request (R1, R2)', async (t) => {
    const sandbox = sandboxFor(t);
    const review = startReview(sandbox, 'finder-RIPPLE finders:RIPPLE#1');
    const pids = await held(sandbox, review.running);
    const runId = sandbox.box.run().id;
    const abandoned = await sandbox.run(['abandon', '--reason', 'wrong scope']);
    assert.equal(abandoned.status, 0, abandoned.stderr);
    assert.ok(abandoned.stderr.startsWith(`${asked(runId)}30 s\n`), abandoned.stderr);
    assert.equal(abandoned.stdout, `run ${runId} abandoned: wrong scope\n`, 'a run that reached no fixes names no edits');
    const ended = await review.ended;
    assert.equal(ended.status, 143, 'as SIGTERM ends it, on every system');
    if (process.platform !== 'win32') assert.ok(ended.stderr.includes(`run ${runId}: deep-review abandon asked this engine to end`), ended.stderr);
    await until(() => !pids.some(isAlive), 'the worker and its grandchild to end');
    assert.equal(sandbox.box.checkpoint.fold(runId).status, 'abandoned');
    assert.equal(existsSync(endRequestPath(sandbox.box.checkpoint.root, runId)), false, 'no request is left');
    acquireRunLock(sandbox.box.checkpoint.root, runId)();
  });

  it('ends a review during its fixes and says that the edits stay (R2, R7)', async (t) => {
    const sandbox = sandboxFor(t);
    // One worker at a time, so the first fixer's edit is in the tree when the second one holds.
    const review = startReview(sandbox, 'fixer fixes:c2-1#1');
    const pids = await held(sandbox, review.running);
    const run = sandbox.box.run();
    const abandoned = await sandbox.run(['abandon', '--reason', 'not now']);
    assert.equal(abandoned.status, 0, abandoned.stderr);
    assert.equal(abandoned.stdout, `run ${run.id} abandoned: not now\nany edits its workers made stay in the working tree of ${run.worktree}, uncommitted and perhaps unfinished\n`);
    assert.equal((await review.ended).status, 143);
    await until(() => !pids.some(isAlive), 'the fixer and its grandchild to end');
    assert.ok(readFileSync(join(sandbox.box.repo, 'src/a.ts'), 'utf8').startsWith(fixedA), 'the edit of the first fixer is in the tree');
  });

  it('refuses a holder that does not end in time, and leaves neither a request nor a closed run (R4)', async (t) => {
    const sandbox = sandboxFor(t);
    const { checkpoint } = sandbox.box;
    const { id } = checkpoint.createRun({ worktree: sandbox.box.repo });
    // This process holds the lock and looks for no request, as an older engine or a `commit` does.
    const release = acquireRunLock(checkpoint.root, id);
    try {
      const refused = await inProcess(sandbox, 300, 'abandon', '--reason', 'stuck');
      assert.equal(refused.status, 2, refused.stderr);
      const [first, second] = refused.stderr.split('\n');
      assert.equal(first, `${asked(id)}1 s`);
      assert.ok(second!.startsWith(`blocked (lock-held): engine ${String(process.pid)} is running run ${id} (lock `), refused.stderr);
      assert.equal(existsSync(endRequestPath(checkpoint.root, id)), false);
      assert.equal(checkpoint.fold(id).status, 'active');
    } finally {
      release();
    }
  });

  it('does not end a review that another command runs, such as the pass of an answer (R4)', async (t) => {
    const { box } = sandboxFor(t);
    // The answer command runs its pass as this review runs, without endsOnRequest; a watch here would end this process.
    let request: string | null = null;
    const outcome = await box.review('claude', {
      log: (line) => {
        if (request !== null || !line.startsWith('worker ')) return;
        request = endRequestPath(box.checkpoint.root, box.run().id);
        writeFileSync(request, '');
      },
    });
    assert.equal(outcome.kind, 'report');
    assert.ok(request !== null && existsSync(request), 'nothing looked for the request');
  });

  it('waits for a review that is still opening its run rather than refuse at once (R1)', async (t) => {
    const sandbox = sandboxFor(t);
    const { checkpoint } = sandbox.box;
    const { id } = checkpoint.createRun({ worktree: sandbox.box.repo });
    const release = acquireStartLock(checkpoint.root);
    setTimeout(release, 400);
    const abandoned = await inProcess(sandbox, 60_000, 'abandon', '--reason', 'wrong scope');
    assert.equal(abandoned.status, 0, abandoned.stderr);
    assert.equal(checkpoint.fold(id).status, 'abandoned');
  });

  it('lets a later engine run past a request that was left over (R5)', async (t) => {
    const sandbox = sandboxFor(t);
    const { box } = sandbox;
    box.script({ triage: { exit: 2 } });
    // A read-only review, which ends sooner than a fix run.
    const args = sandbox.reviewArgs().slice(0, sandbox.reviewArgs().indexOf('--fix'));
    assert.equal((await sandbox.run(args)).status, 2);
    const run = box.run();
    assert.equal(reviewStatus(run), 'blocked');
    const request = endRequestPath(box.checkpoint.root, run.id);
    writeFileSync(request, '');
    box.script({});
    const resumed = await sandbox.run(args);
    assert.equal(resumed.status, 0, resumed.stderr);
    assert.equal(reviewStatus(box.run()), 'complete');
    assert.equal(existsSync(request), false);
  });

  it('refuses the run of another worktree without --run, naming both, and closes it with --run (R6)', async (t) => {
    const sandbox = sandboxFor(t);
    const { box } = sandbox;
    const other = join(box.directory, 'other');
    git(box.repo, 'worktree', 'add', '-q', '--detach', other);
    const { id } = box.checkpoint.createRun({ worktree: other });
    const refused = await sandbox.run(['abandon', '--reason', 'wrong scope']);
    assert.equal(refused.status, 2, refused.stderr);
    assert.ok(refused.stderr.includes(`run ${id} is active in worktree ${other}, not ${box.repo}`), refused.stderr);
    assert.ok(refused.stderr.includes(`deep-review abandon --run ${id} --reason <text>`), refused.stderr);
    assert.equal(box.checkpoint.fold(id).status, 'active');
    const named = await sandbox.run(['abandon', '--run', id, '--reason', 'wrong scope']);
    assert.equal(named.status, 0, named.stderr);
    assert.equal(box.checkpoint.fold(id).status, 'abandoned');
  });
});
