import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { Checkpoint } from '../../src/checkpoint/checkpoint.ts';
import { answerFileName, attemptRecord, launchReplayWorker, runAttempts, type Attempts, type AttemptsInput } from '../../src/replay/attempts.ts';
import { StructuralCheckError } from '../../src/review/errors.ts';
import { defaultRuntimes } from '../../src/runtime/runtimes.ts';
import type { Script } from '../helpers/fake-runtime.ts';
import { answerSchema, baseEnvironment, fakeClaude, type Recorded } from '../helpers/launcher.ts';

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
    for (const path of [tree, output]) mkdirSync(path);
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
      settings: { from: 'recorded', model: 'fake-model', effort: 'high', timeoutMs: 30_000, budgetUsd: null, pinned: {}, toolsPath: [] },
      label: 'decider decision:decision',
      outputSchema: answerSchema,
    } as const;
  };

  const attemptsOf = (script: Script, change: Partial<AttemptsInput<string>> = {}): Promise<Attempts<string>> => runAttempts({
    ...inputOf(script),
    tree,
    output,
    pullRequest: true,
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
    assert.deepEqual(accepted, { attempt: 2, workerId: attempts[1]!.workerId, outcome: 'accepted', reason: null, seconds: attempts[1]!.spend.seconds, costUsd: 0.25 });
    assert.deepEqual(Object.keys(accepted!), ['attempt', 'workerId', 'outcome', 'reason', 'seconds', 'costUsd'], 'the order of the fields in facts.json');
  });

  it('launches no worker after an accepted answer, and has no accepted answer when the check refuses each one', async () => {
    const first = await attemptsOf({ decider: { output: { answer: 'ok' } } });
    assert.deepEqual([first.attempts.length, first.accepted], [1, { workerId: first.attempts[0]!.workerId, value: 'ok' }]);
    const none = await attemptsOf({ decider: { output: { answer: 'refuse' } } });
    assert.deepEqual([none.attempts.map(({ checked }) => checked.kind), none.accepted], [['refused', 'refused'], null]);
  });

  it('withholds the token for gh from the worker of a run of a pull request, and from no other', async () => {
    await attemptsOf({ decider: { output: { answer: 'ok' } } });
    assert.equal(seen().environment.GH_TOKEN, undefined);
    await attemptsOf({ decider: { output: { answer: 'ok' } } }, { pullRequest: false });
    assert.equal(seen().environment.GH_TOKEN, 'secret');
  });

  it('launches a worker with no shell when its role gets none, and gives the spend of that worker alone', async () => {
    const replay = Checkpoint.open(join(directory, 'checkpoint'), { engine: '0.0.0-test' });
    try {
      const { id } = replay.createRun({ worktree: tree });
      const input = inputOf({ decider: [{ output: { answer: 'one' }, costUsd: 0.5 }, { output: { answer: 'two' }, costUsd: 0.25 }] });
      const launch = (shell: boolean) => launchReplayWorker(replay, id, { ...input, environment: input.options.environment, prompt, shell });
      await launch(true);
      const { receipt, spend } = await launch(false);
      assert.deepEqual([receipt.outcome, receipt.output, spend.workers, spend.costUsd], ['completed', { answer: 'two' }, 1, 0.25]);
      assert.equal(toolsOf(seen()), 'Read,Glob,Grep');
    } finally {
      replay.close();
    }
  });
});
