import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { ledgerFileName } from '../../src/checkpoint/ledger.ts';
import { assessorPromptFileName, assessorSamplesFileName, assessorSummaryFileName, gradeCounts, replayAssessor, type AssessorReplayOptions, type AssessorReplayResults } from '../../src/replay/assessor.ts';
import { ReplayRefusedError } from '../../src/replay/errors.ts';
import { assessorAnswer, type Script } from '../helpers/fake-runtime.ts';
import { baseEnvironment, fakeClaude, fakeCodex } from '../helpers/launcher.ts';
import { reportText, ReviewSandbox } from '../helpers/review-sandbox.ts';

// The replay of the assessor (R16, M2, TD11 of the risk of a change).

const replayScript = resolve(import.meta.dirname, '../../scripts/replay-assessor.ts');
const high = (): unknown => assessorAnswer(['src/a.ts'], { worstCase: 'high', unconfirmed: [{ fact: 'Who calls it.', looked: 'the repository', effect: 'It would be high.' }] });

describe('replayAssessor', { timeout: 600_000 }, () => {
  let box: ReviewSandbox;
  let runId: string;
  let directories = 0;

  before(async () => {
    box = new ReviewSandbox();
    reportText(await box.review('claude'));
    runId = box.run().id;
  });
  after(() => {
    box.close();
  });

  const newOutput = (): string => join(box.directory, `assessor-${String((directories += 1))}`);
  const replay = (script: Script, change: Partial<AssessorReplayOptions> & Pick<AssessorReplayOptions, 'output'>, runtime: 'claude' | 'codex' = 'claude'): Promise<AssessorReplayResults> => {
    box.script(script);
    return replayAssessor({
      checkpoint: box.checkpoint.root,
      run: runId.slice(0, 8),
      tree: box.repo,
      runtime,
      executable: process.execPath,
      executableArgs: [runtime === 'claude' ? fakeClaude : fakeCodex],
      rolesRoot: box.rolesRoot,
      samples: 1,
      engine: '0.0.0-test',
      log: () => {},
      environment: { ...baseEnvironment, FAKE_SCRIPT: box.scriptFile },
      scratchRoot: box.scratchRoot,
      ...change,
    });
  };

  it('sends each sample the prompt of the recorded assessor, holds each answer as the run does, and counts each grade and each worst case, with nothing appended to the run\'s ledger', async () => {
    const ledger = readFileSync(join(box.checkpoint.root, ledgerFileName));
    const output = newOutput();
    const results = await replay({ assessor: { output: high(), costUsd: 0.5 } }, { output, samples: 3 });
    assert.deepEqual(results.recorded, { grade: 'low', worstCase: 'low' });
    assert.deepEqual(results.counts, { grade: { low: 3, medium: 0, high: 0 }, worstCase: { low: 0, medium: 0, high: 3 } });
    assert.deepEqual(results.samples.map((sample) => [sample.sample, sample.answer?.reasons.length, sample.answer?.unconfirmed.length, sample.failure, sample.costUsd]), [1, 2, 3].map((sample) => [sample, 1, 1, null, 0.5]));
    assert.ok(results.samples.every((sample) => sample.seconds >= 0));
    assert.deepEqual(JSON.parse(readFileSync(join(output, assessorSamplesFileName), 'utf8')), results);
    const summary = readFileSync(join(output, assessorSummaryFileName), 'utf8');
    assert.match(summary, /^The run recorded the grade low and the worst case low\.$/m);
    assert.match(summary, /^\| low \| 3 \| 0 \|\n\| medium \| 0 \| 0 \|\n\| high \| 0 \| 3 \|$/m);
    assert.equal(readFileSync(join(output, assessorPromptFileName), 'utf8'), box.promptOf(box.run(), 'assessor finders:assessment').replace(/\n+Your scratch directory is [\s\S]*$/, '\n').replace(/\n+$/, '\n'), 'the recorded prompt, its tree and its store the same here, less the launcher\'s scratch note');
    assert.deepEqual(readFileSync(join(box.checkpoint.root, ledgerFileName)), ledger);
  });

  it('keeps a sample whose answer the checks refuse, or whose worker failed, with its failure, and counts no grade for it', async () => {
    const output = newOutput();
    const results = await replay({ assessor: { output: assessorAnswer(['src/nowhere.ts']) } }, { output });
    assert.match(results.samples[0]!.failure!, /^structural check: The assessment is refused: the reasons name "src\/nowhere\.ts"/);
    assert.deepEqual(results.counts.grade, { low: 0, medium: 0, high: 0 });
    const failed = await replay({ assessor: { exit: 1 } }, { output: newOutput() });
    assert.match(failed.samples[0]!.failure!, /^failed: /);
    assert.deepEqual(gradeCounts([]).worstCase, { low: 0, medium: 0, high: 0 });
  });

  it('runs on another runtime with the policy\'s settings for it, and the recorded prompt', async () => {
    const results = await replay({}, { output: newOutput() }, 'codex');
    assert.deepEqual([results.runtime, results.samples[0]!.answer?.grade, results.samples[0]!.costUsd], ['codex', 'low', null]);
  });

  it('refuses a tree that differs, an output directory inside the tree or that holds anything, and no sample', async () => {
    const refuses = async (change: Partial<AssessorReplayOptions> & Pick<AssessorReplayOptions, 'output'>, message: RegExp): Promise<void> => {
      await assert.rejects(replay({}, change), (error: unknown) => error instanceof ReplayRefusedError && message.test(error.message), message.source);
    };
    await refuses({ output: join(box.repo, 'out') }, /is inside the tree/);
    await refuses({ output: box.directory }, /is not empty/);
    await refuses({ output: newOutput(), samples: 0 }, /at least one sample/);
    await refuses({ output: newOutput(), run: 'ffffffff' }, /names no run/);
    await refuses({ output: newOutput(), tree: resolve(import.meta.dirname) }, /is not the tree run/);
  });

  it('is what scripts/replay-assessor.ts runs, which exits 1 when a sample gave no answer', () => {
    const run = (script: Script, output: string) => {
      box.script(script);
      const scratch = join(box.directory, 'script-scratch');
      mkdirSync(scratch, { recursive: true });
      const flags = ['--checkpoint', box.checkpoint.root, '--run', runId, '--tree', box.repo, '--output', output, '--runtime', 'claude', '--samples', '2', '--executable', process.execPath, '--executable-arg', fakeClaude, '--roles', box.rolesRoot];
      return spawnSync(process.execPath, [replayScript, ...flags], { encoding: 'utf8', env: { ...baseEnvironment, FAKE_SCRIPT: box.scriptFile, TEMP: scratch, TMP: scratch, TMPDIR: scratch } });
    };
    const output = newOutput();
    const answered = run({}, output);
    assert.equal(answered.status, 0, `${answered.stdout}\n${answered.stderr}`);
    assert.ok(answered.stdout.includes(`summary: ${join(output, assessorSummaryFileName)}`));
    assert.equal(run({ assessor: { exit: 1 } }, newOutput()).status, 1);
  });
});

describe('replayAssessor on a run whose assessment failed', { timeout: 600_000 }, () => {
  it('takes the prompt of the unit\'s last worker, and says that the run recorded no assessment', async (t) => {
    const box = ReviewSandbox.forTest(t, { assessor: { exit: 1 } });
    reportText(await box.review('claude'));
    box.script({});
    const output = join(box.directory, 'replayed');
    const results = await replayAssessor({ checkpoint: box.checkpoint.root, run: box.run().id, tree: box.repo, output, runtime: 'claude', executable: process.execPath, executableArgs: [fakeClaude], rolesRoot: box.rolesRoot, samples: 1, engine: '0.0.0-test', log: () => {}, environment: { ...baseEnvironment, FAKE_SCRIPT: box.scriptFile }, scratchRoot: box.scratchRoot });
    assert.deepEqual([results.recorded, results.samples[0]!.answer?.grade], [null, 'low']);
    assert.match(readFileSync(join(output, assessorSummaryFileName), 'utf8'), /^The run recorded no assessment\.$/m);
  });
});
