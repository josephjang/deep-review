import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { Checkpoint } from '../../src/checkpoint/checkpoint.ts';
import type { RunState } from '../../src/checkpoint/fold.ts';
import { answerFileName, attemptRecord, launchReplayWorker, runAttempts, type Attempts, type AttemptsInput } from '../../src/replay/attempts.ts';
import { StructuralCheckError } from '../../src/review/errors.ts';
import { defaultRuntimes } from '../../src/runtime/runtimes.ts';
import type { Script } from '../helpers/fake-runtime.ts';
import { answerSchema, baseEnvironment, fakeClaude, type Recorded } from '../helpers/launcher.ts';
import { git, repositoryWith } from '../helpers/repository.ts';

/** The prompt of a worker that the fake finds its scripted answer for. */
const prompt = 'Role: decider\nUnit: decision\nPhase: decision\n';

describe('the launch of a replayed worker', { timeout: 600_000 }, () => {
  let directory: string;
  let tree: string;
  let output: string;
  let record: string;

  beforeEach(() => {
    directory = realpathSync.native(mkdtempSync(join(tmpdir(), 'deep-review-attempts-')));
    [tree, output] = [join(directory, 'tree'), join(directory, 'output')];
    repositoryWith(tree, {});
    mkdirSync(output);
    record = join(directory, 'record.json');
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });

  /** What both launches run with, their answers given by `script`. */
  const inputOf = (script: Script) => {
    const scriptFile = join(directory, 'script.json');
    writeFileSync(scriptFile, JSON.stringify(script));
    const runtimes = defaultRuntimes();
    return {
      options: { executable: process.execPath, executableArgs: [fakeClaude], engine: '0.0.0-test', log: () => {}, environment: { ...baseEnvironment, FAKE_SCRIPT: scriptFile, FAKE_RECORD: record, GH_TOKEN: 'secret' }, scratchRoot: join(directory, 'scratch') },
      runtimes,
      adapter: runtimes.get('claude'),
      platform: process.platform,
      settings: { from: 'recorded', named: [], model: 'fake-model', effort: 'high', timeoutMs: 30_000, budgetUsd: null, pinned: {}, toolsPath: [] },
      label: 'decider decision:decision',
      outputSchema: answerSchema,
    } as const;
  };

  /** A recorded run that reviewed the one commit of the tree, as a pull request or not. */
  const stateOf = (pullRequest: object | null): RunState => ({ id: 'run-1', scope: { head: git(tree, 'rev-parse', 'HEAD'), files: [], request: { exclude: [] }, pullRequest } }) as unknown as RunState;

  const attemptsOf = (script: Script, change: Partial<AttemptsInput<string>> = {}): Promise<Attempts<string>> => runAttempts({
    ...inputOf(script),
    state: stateOf({ number: 42 }),
    tree,
    output,
    promptOf: () => prompt,
    check: (answer) => {
      const { answer: text } = answer as { readonly answer: string };
      if (text === 'refuse') throw new StructuralCheckError('it is refused');
      return text;
    },
    write: (name, text) => {
      writeFileSync(join(output, name), text);
    },
    ...change,
  });

  const seen = (): Recorded => JSON.parse(readFileSync(record, 'utf8')) as Recorded;
  const toolsOf = ({ argv }: Recorded): string => argv[argv.indexOf('--tools') + 1]!;

  it('gives each attempt a shell, and the spend of its own worker beside that of both', async () => {
    const { attempts, accepted, spend } = await attemptsOf({ decider: [{ output: { answer: 'refuse' }, costUsd: 0.5 }, { output: { answer: 'ok' }, costUsd: 0.25 }] });

    assert.deepEqual(attempts.map(({ checked, spend: own }) => [checked, own.workers, own.costUsd]), [[{ kind: 'refused', reason: 'it is refused' }, 1, 0.5], [{ kind: 'accepted', value: 'ok' }, 1, 0.25]]);
    assert.deepEqual(accepted, { workerId: attempts[1]!.workerId, value: 'ok' });
    assert.deepEqual([spend.workers, spend.costUsd], [2, 0.75]);
    assert.deepEqual(JSON.parse(readFileSync(join(output, answerFileName(1)), 'utf8')), { answer: 'refuse' });
    assert.ok(toolsOf(seen()).split(',').includes('Bash'), toolsOf(seen()));
  });

  it('records each attempt with its outcome, what it spent, and a reason only when its answer was not accepted', async () => {
    const { attempts } = await attemptsOf({ decider: [{ exit: 1 }, { output: { answer: 'ok' }, costUsd: 0.25 }] });
    const [failed, accepted] = attempts.map(attemptRecord);

    assert.deepEqual([failed!.attempt, failed!.outcome], [1, 'failed']);
    assert.match(failed!.reason!, /^failed: /);
    assert.deepEqual(accepted, { attempt: 2, workerId: attempts[1]!.workerId, outcome: 'accepted', reason: null, seconds: attempts[1]!.spend.seconds, costUsd: 0.25, inputTokens: 7, cachedInputTokens: 0, outputTokens: 2 });
    assert.deepEqual(Object.keys(accepted!), ['attempt', 'workerId', 'outcome', 'reason', 'seconds', 'costUsd', 'inputTokens', 'cachedInputTokens', 'outputTokens'], 'the order of the fields in facts.json');
  });

  it('launches no worker after an accepted answer, and has no accepted answer when the check refuses each one', async () => {
    const first = await attemptsOf({ decider: { output: { answer: 'ok' } } });
    assert.deepEqual([first.attempts.length, first.accepted], [1, { workerId: first.attempts[0]!.workerId, value: 'ok' }]);
    const none = await attemptsOf({ decider: { output: { answer: 'refuse' } } });
    assert.deepEqual([none.attempts.map(({ checked }) => checked.kind), none.accepted], [['refused', 'refused'], null]);
  });

  it('says once, after the last attempt, that the workers left the tree changed, and still runs the second attempt and uses its answer', async () => {
    const lines: string[] = [];
    const script: Script = { decider: [{ edits: [{ writes: { 'left.txt': 'by the first worker' } }], output: { answer: 'refuse' } }, { output: { answer: 'ok' } }] };
    const { options } = inputOf(script);
    const { attempts, accepted } = await attemptsOf(script, { options: { ...options, log: (line) => lines.push(line) } });

    assert.deepEqual([attempts.map(({ checked }) => checked.kind), accepted?.value], [['refused', 'accepted'], 'ok']);
    assert.deepEqual(lines.slice(2), ['the workers left the tree changed: left.txt is changed or untracked']);
  });

  it('says nothing of a tree that the workers left as it was', async () => {
    const lines: string[] = [];
    const script: Script = { decider: { output: { answer: 'ok' } } };
    await attemptsOf(script, { options: { ...inputOf(script).options, log: (line) => lines.push(line) } });
    assert.equal(lines.length, 1, lines.join('\n'));
    assert.match(lines[0]!, /^attempt 1 of 2: accepted /);
  });

  it('withholds the token for gh from the worker of a run of a pull request, and from no other', async () => {
    await attemptsOf({ decider: { output: { answer: 'ok' } } });
    assert.equal(seen().environment.GH_TOKEN, undefined);
    await attemptsOf({ decider: { output: { answer: 'ok' } } }, { state: stateOf(null) });
    assert.equal(seen().environment.GH_TOKEN, 'secret');
  });

  it('withholds the token for gh in the launch of one worker too, whatever the environment of the options holds', async () => {
    const replay = Checkpoint.open(join(directory, 'checkpoint'), { engine: '0.0.0-test' });
    try {
      const { id } = replay.createRun({ worktree: tree });
      const input = inputOf({ decider: { output: { answer: 'ok' } } });
      assert.equal(input.options.environment.GH_TOKEN, 'secret');
      await launchReplayWorker(replay, id, { ...input, state: stateOf({ number: 42 }), prompt, shell: true });
      assert.equal(seen().environment.GH_TOKEN, undefined);
      await launchReplayWorker(replay, id, { ...input, state: stateOf(null), prompt, shell: true });
      assert.equal(seen().environment.GH_TOKEN, 'secret', 'a run of no pull request keeps it');
    } finally {
      replay.close();
    }
  });

  it('launches a worker with no shell when its role gets none, and gives the spend of that worker alone', async () => {
    const replay = Checkpoint.open(join(directory, 'checkpoint'), { engine: '0.0.0-test' });
    try {
      const { id } = replay.createRun({ worktree: tree });
      const input = inputOf({ decider: [{ output: { answer: 'one' }, costUsd: 0.5 }, { output: { answer: 'two' }, costUsd: 0.25 }] });
      const launch = (shell: boolean) => launchReplayWorker(replay, id, { ...input, state: stateOf({ number: 42 }), prompt, shell });
      await launch(true);
      const { receipt, spend } = await launch(false);
      assert.deepEqual([receipt.outcome, receipt.output, spend.workers, spend.costUsd], ['completed', { answer: 'two' }, 1, 0.25]);
      assert.equal(toolsOf(seen()), 'Read,Glob,Grep');
    } finally {
      replay.close();
    }
  });
});
