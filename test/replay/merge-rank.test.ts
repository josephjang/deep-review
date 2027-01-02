import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, before, describe, it } from 'node:test';
import { Checkpoint, evidenceDirectoryName } from '../../src/checkpoint/checkpoint.ts';
import type { WorkerLaunch } from '../../src/checkpoint/events.ts';
import { ledgerFileName, type EventRow } from '../../src/checkpoint/ledger.ts';
import { answerFileName, promptFileName } from '../../src/replay/attempts.ts';
import { readRecordedRun } from '../../src/replay/decider.ts';
import { ReplayRefusedError } from '../../src/replay/errors.ts';
import { comparisonFileName, foldBeforeRanking, mergeRankFactsFileName, rankingFileName, replayMergeRank, type MergeRankFacts, type MergeRankReplayOptions, type MergeRankReplayOutcome } from '../../src/replay/merge-rank.ts';
import { replayCheckpointDirectoryName } from '../../src/replay/run.ts';
import { directoryContents } from '../helpers/directory-contents.ts';
import { deciderAnswer, type Script } from '../helpers/fake-runtime.ts';
import { reviewScript } from '../helpers/fix-pass-fixture.ts';
import { git } from '../helpers/git.ts';
import { baseEnvironment, fakeClaude, fakeCodex, type Recorded } from '../helpers/launcher.ts';
import { firstOnPath, withToolsPath, writeRecordedCheckpoint } from '../helpers/recorded-checkpoint.ts';
import { ReviewSandbox, reportText } from '../helpers/review-sandbox.ts';

const replayScript = resolve(import.meta.dirname, '../../scripts/replay-merge-rank.ts');
const ledgerModule = resolve(import.meta.dirname, '../../src/checkpoint/ledger.ts');

/** One finding of a merge-rank answer over the candidates [0] SCAN-1, [1] SCAN-2 and [2] SWEEP-1. */
const ranked = (primary: number, severity: string, values: string, members: number[] = []) => {
  const [effect, reach, recovery] = values.split(' ');
  return { primary, members, severity, summary: `finding [${String(primary)}]`, reason: `Effect \`${effect!}\`: a. Reach \`${reach!}\`: b. Recovery \`${recovery!}\`: c.` };
};

/** The label of the launch of the phase's worker. */
const mergeRankLabel = 'merge-rank merge-rank:merge-rank';

/** The recorded ranking: SCAN-1, CONFIRMED, with SCAN-2, PLAUSIBLE, as one critical finding, and SWEEP-1 as a minor one. */
const recordedScript: Script = {
  ...reviewScript,
  'verifier:verification:g1': { output: { verdicts: [{ index: 0, verdict: 'CONFIRMED', evidence: 'parse(null) throws' }] } },
  'merge-rank': { output: { findings: [ranked(0, 'critical', 'wrong common unnoticed', [1]), ranked(2, 'minor', 'none rare self-fixed')] }, costUsd: 0.25 },
  decider: { output: deciderAnswer([{}, { decision: 'leave' }]) },
};

/** An answer of the replay that gives SCAN-1 a lower severity and merges SCAN-2 with SWEEP-1. */
const replayedAnswer = { findings: [ranked(2, 'minor', 'none rare self-fixed', [1]), ranked(0, 'major', 'wrong common needs-fix')] };

describe('replayMergeRank', { timeout: 600_000 }, () => {
  let box: ReviewSandbox;
  let rows: EventRow[];
  let runId: string;
  /** The recorded checkpoint of the run with no connection open to it, as a finished run leaves it. */
  let recordedRoot: string;
  let directories = 0;

  before(async () => {
    box = new ReviewSandbox();
    box.script(recordedScript);
    reportText(await box.review('claude'));
    runId = box.run().id;
    rows = box.checkpoint.ledger.events(runId);
    recordedRoot = checkpointOf(rows);
  });

  after(() => {
    box.close();
  });

  const newDirectory = (name: string): string => join(box.directory, `${name}-${String((directories += 1))}`);

  function checkpointOf(of: readonly EventRow[]): string {
    const root = newDirectory('checkpoint');
    writeRecordedCheckpoint(root, of, box.checkpoint.root);
    return root;
  }

  /** The recorded run with the payload of some events changed. */
  const changed = (change: (row: EventRow, payload: Record<string, unknown>) => Record<string, unknown>): EventRow[] => rows.map((row) => ({ ...row, payload: JSON.stringify(change(row, JSON.parse(row.payload) as Record<string, unknown>)) }));

  /** A checkpoint that holds the recorded run with other settings in the launch of its merge-rank. */
  const launchedWith = (settings: Partial<WorkerLaunch>): string => checkpointOf(changed((row, payload) => (row.kind === 'worker.launched' && payload.label === mergeRankLabel ? { ...payload, ...settings } : payload)));

  const replay = (script: Script, change: Partial<MergeRankReplayOptions> & Pick<MergeRankReplayOptions, 'output'>): Promise<MergeRankReplayOutcome> => {
    box.script(script);
    return replayMergeRank({
      checkpoint: recordedRoot,
      run: runId.slice(0, 8),
      tree: box.repo,
      runtime: 'claude',
      executable: process.execPath,
      executableArgs: [fakeClaude],
      rolesRoot: box.rolesRoot,
      engine: '0.0.0-test',
      log: () => {},
      environment: { ...baseEnvironment, FAKE_SCRIPT: box.scriptFile },
      scratchRoot: box.scratchRoot,
      ...change,
    });
  };

  const read = <T>(output: string, name: string): T => JSON.parse(readFileSync(join(output, name), 'utf8')) as T;

  /** The launch of each worker that a replay recorded in its own checkpoint. */
  const launchesOf = (output: string): WorkerLaunch[] => {
    const own = Checkpoint.open(join(output, replayCheckpointDirectoryName), { engine: '0.0.0-test' });
    try {
      return own.foldRuns().flatMap((run) => Object.values(run.workers).map((worker) => worker.launch));
    } finally {
      own.close();
    }
  };

  it('prints the prompt that the phase sent for the same findings, with the facts of the recorded ranking, and launches nothing', async () => {
    const output = newDirectory('print');
    const outcome = await replay({}, { output, printTask: true });

    // The prompt names the frozen files in the checkpoint it is given, and the launcher ends the prompt of each worker with the scratch directory of that worker.
    assert.equal(readFileSync(join(output, promptFileName(1)), 'utf8').trimEnd(), box.promptOf(box.run(), mergeRankLabel).replaceAll(box.checkpoint.root, recordedRoot).replace(/\n+Your scratch directory is [\s\S]*$/, '').trimEnd());
    assert.deepEqual(readdirSync(output).sort(), [promptFileName(1), mergeRankFactsFileName].sort(), 'no answer, no ranking and no checkpoint of a worker');
    const facts = read<MergeRankFacts>(output, mergeRankFactsFileName);
    assert.deepEqual(outcome, { ranking: null, facts });
    assert.deepEqual(Object.keys(facts), ['run', 'runtime', 'model', 'effort', 'settingsFrom', 'named', 'roles', 'sameAsRecorded', 'candidates', 'recorded', 'attempts', 'spend', 'replayed', 'comparison'], 'the order of the fields in facts.json');
    assert.deepEqual([facts.run, facts.candidates, facts.sameAsRecorded, facts.attempts, facts.spend, facts.replayed, facts.comparison], [runId, 3, { rolePrompt: true, task: true, scopeBlock: true }, [], null, null, null]);
    assert.deepEqual([facts.recorded.runtime, facts.recorded.spend.costUsd, facts.recorded.spend.inputTokens, facts.recorded.ranking.critical], ['claude', 0.25, 7, { count: 1, fromTable: 0, raisedForUnnoticed: 1, againstRubric: 0, notRead: 0 }]);
    assert.deepEqual(facts.recorded.ranking.merged, { count: 1, mixed: 1, findings: [{ id: 'SCAN-1', members: ['SCAN-2'], confirmed: ['SCAN-1'], plausible: ['SCAN-2'] }] });
  });

  it('writes the ranking in the order of the report, the facts of both rankings and the comparison, and leaves the recorded checkpoint as it was', async () => {
    const before = directoryContents(recordedRoot);
    const output = newDirectory('accepted');
    const outcome = await replay({ 'merge-rank': { output: replayedAnswer, costUsd: 0.5 } }, { output });

    assert.deepEqual(read(output, answerFileName(1)), replayedAnswer);
    assert.deepEqual(read(output, rankingFileName), outcome.ranking);
    assert.deepEqual(outcome.ranking!.map(({ id, members, severity }) => [id, members, severity]), [['SCAN-1', [], 'major'], ['SWEEP-1', ['SCAN-2'], 'minor']]);
    const facts = read<MergeRankFacts>(output, mergeRankFactsFileName);
    assert.deepEqual(facts, outcome.facts);
    assert.deepEqual(facts.attempts.map(({ seconds: _seconds, workerId: _workerId, ...rest }) => rest), [{ attempt: 1, outcome: 'accepted', reason: null, costUsd: 0.5, inputTokens: 7, cachedInputTokens: 0, outputTokens: 2 }]);
    assert.deepEqual([facts.comparison!.matrix.critical, facts.comparison!.matrix.minor], [{ critical: 0, major: 1, minor: 0 }, { critical: 0, major: 0, minor: 1 }]);
    assert.deepEqual(facts.comparison!.pairs, { recorded: 1, replayed: 1, both: 0, jaccard: 0 });
    const comparison = readFileSync(join(output, comparisonFileName), 'utf8');
    assert.ok(comparison.includes('- SCAN-1: critical to major. Recorded: effect wrong, reach common, recovery unnoticed. Replayed: effect wrong, reach common, recovery needs-fix.'), comparison);
    assert.deepEqual(directoryContents(recordedRoot), before, 'no file of the recorded checkpoint was made, written or removed');
  });

  it('replays a run whose engine was killed, and leaves each file of its checkpoint as it was, the log of the ledger and its index included', async () => {
    const root = checkpointOf(rows.slice(0, -1));
    const { kind, version, payload, recordedAt, engine } = rows.at(-1)!;
    // The process that writes the last event is killed with the ledger open, so the event is in the log alone.
    const writes = `
      const { Ledger } = await import(process.argv[1]);
      const event = JSON.parse(process.argv[3]);
      Ledger.open(process.argv[2]).write((tx) => tx.insertEvent(event));
      process.kill(process.pid, 'SIGKILL');
    `;
    const killed = spawnSync(process.execPath, ['--input-type=module', '--eval', writes, pathToFileURL(ledgerModule).href, root, JSON.stringify({ runId, kind, version, payload, recordedAt, engine })], { encoding: 'utf8' });
    assert.notEqual(killed.status, 0, killed.stderr);
    for (const name of [`${ledgerFileName}-wal`, `${ledgerFileName}-shm`]) assert.ok(statSync(join(root, name)).size > 0, `${name} is left: ${killed.stderr}`);

    const before = directoryContents(root);
    assert.equal(readRecordedRun(root, runId).events.at(-1)!.kind, kind, 'the event that only the log holds is read');
    const outcome = await replay({ 'merge-rank': { output: replayedAnswer } }, { output: newDirectory('killed'), checkpoint: root });
    assert.notEqual(outcome.ranking, null);
    assert.deepEqual(directoryContents(root), before, 'no file of the recorded checkpoint was made, written or removed');
  });

  it('launches one more worker with the same prompt when the check refuses the first answer, and counts what both spent', async () => {
    const output = newDirectory('refused');
    const outcome = await replay({ 'merge-rank': [{ output: { findings: [ranked(0, 'minor', 'none rare needs-fix')] }, costUsd: 0.5 }, { output: replayedAnswer, costUsd: 0.25 }] }, { output });

    assert.deepEqual(outcome.facts.attempts.map(({ outcome: kind, reason }) => [kind, reason]), [['refused', 'The ranking leaves out index 1, 2 of the 3 candidates on the working list'], ['accepted', null]]);
    assert.equal(readFileSync(join(output, promptFileName(2)), 'utf8'), readFileSync(join(output, promptFileName(1)), 'utf8'), 'the phase names no refusal to the next attempt');
    assert.ok(existsSync(join(output, answerFileName(1))), 'the refused answer is kept');
    assert.deepEqual([outcome.facts.spend!.workers, outcome.facts.spend!.costUsd, outcome.facts.spend!.inputTokens], [2, 0.75, 14]);
    assert.notEqual(outcome.ranking, null);
  });

  it('gives no ranking and no comparison when both attempts ran out of time, and no number for the tokens and the cost that they did not report', async () => {
    const output = newDirectory('failed');
    const outcome = await replay({ 'merge-rank': { hang: true } }, { output, checkpoint: launchedWith({ timeoutMs: 1000 }) });

    assert.equal(outcome.ranking, null);
    assert.deepEqual(outcome.facts.attempts.map(({ outcome: kind, reason, costUsd, inputTokens, cachedInputTokens, outputTokens }) => [kind, /^timeout: /.test(reason!), costUsd, inputTokens, cachedInputTokens, outputTokens]), [['failed', true, null, null, null, null], ['failed', true, null, null, null, null]]);
    assert.deepEqual([outcome.facts.spend!.costUsd, outcome.facts.spend!.costUnreported, outcome.facts.replayed, outcome.facts.comparison], [null, 2, null, null]);
    assert.deepEqual(read(output, mergeRankFactsFileName), outcome.facts);
    for (const name of [rankingFileName, comparisonFileName]) assert.ok(!existsSync(join(output, name)), name);
  });

  it('runs with the settings of the recorded launch on its runtime, with the policy of the roles on another, and with the model and the effort that the flags name on both', async () => {
    const checkpoint = launchedWith({ model: 'recorded-model', effort: 'low', timeoutMs: 123_456, budgetUsd: 1.5 });
    const script: Script = { 'merge-rank': { output: replayedAnswer } };
    const lines: string[] = [];
    const settings = async (name: string, change: Partial<MergeRankReplayOptions>): Promise<unknown[]> => {
      const output = newDirectory(name);
      const { facts } = await replay(script, { checkpoint, output, log: (line) => lines.push(line), ...change });
      const [launched] = launchesOf(output);
      assert.deepEqual([launched!.runtime, launched!.model, launched!.effort], [facts.runtime, facts.model, facts.effort], 'the facts say what was launched');
      return [launched!.model, launched!.effort, launched!.timeoutMs === 123_456, launched!.budgetUsd === 1.5, facts.settingsFrom, facts.named];
    };
    const codex = { runtime: 'codex', executableArgs: [fakeCodex] };
    const policy = await settings('policy', codex);

    assert.deepEqual(await settings('recorded', {}), ['recorded-model', 'low', true, true, 'recorded', []]);
    assert.deepEqual(policy.slice(2), [false, false, 'policy', []]);
    assert.ok(policy[0] !== 'recorded-model' && policy[1] === 'high', `the policy's model and effort: ${policy.join(', ')}`);
    assert.deepEqual(await settings('named', { model: 'other-model', effort: 'max' }), ['other-model', 'max', true, true, 'recorded', ['model', 'effort']]);
    assert.deepEqual(await settings('named-effort', { ...codex, effort: 'medium' }), [policy[0], 'medium', false, false, 'policy', ['effort']]);
    assert.deepEqual(lines.filter((line) => line.startsWith('the worker runs on ')), [
      `the worker runs on codex ${String(policy[0])} at effort high, with the other settings of the policy of the roles, since the recorded worker ran on claude`,
      'the worker runs on claude recorded-model at effort low, with the other settings of the recorded launch',
      'the worker runs on claude other-model at effort max (the model and effort as the flags give them), with the other settings of the recorded launch',
      `the worker runs on codex ${String(policy[0])} at effort medium (the effort as the flags give it), with the other settings of the policy of the roles, since the recorded worker ran on claude`,
    ]);
  });

  it('puts the directories of tools.path that the run recorded first on the PATH of its worker, on the recorded runtime and on another, and names them in the log', async () => {
    const tools = [join(box.directory, 'tools', 'bin'), join(box.directory, 'more-tools')];
    const checkpoint = checkpointOf(withToolsPath(rows, tools));
    const record = join(box.directory, 'tools-launch.json');
    const environment = { ...baseEnvironment, FAKE_SCRIPT: box.scriptFile, FAKE_RECORD: record };
    for (const [runtime, fake] of [['claude', fakeClaude], ['codex', fakeCodex]] as const) {
      const lines: string[] = [];
      await replay({ 'merge-rank': { output: replayedAnswer } }, { checkpoint, output: newDirectory('tools'), runtime, executableArgs: [fake], environment, log: (line) => lines.push(line) });
      assert.deepEqual(firstOnPath(JSON.parse(readFileSync(record, 'utf8')) as Recorded, 2), tools, runtime);
      assert.ok(lines.includes(`the directories of tools.path that the run recorded are first on the worker's PATH: ${tools.join(', ')}`), lines.join('\n'));
    }
    const lines: string[] = [];
    await replay({}, { output: newDirectory('no-tools'), printTask: true, log: (line) => lines.push(line) });
    assert.ok(!lines.some((line) => line.includes('tools.path')), 'nothing is said for a run that recorded none');
  });

  it('runs the role prompt of the roles directory it is given, and says that it is not the recorded one', async () => {
    const roles = newDirectory('roles');
    cpSync(box.rolesRoot, roles, { recursive: true });
    appendFileSync(join(roles, 'fragments', 'phase4-list.md'), '\nOne more sentence of the rubric.\n');
    const output = newDirectory('other-roles');
    const { facts } = await replay({}, { output, rolesRoot: roles, printTask: true });
    assert.deepEqual(facts.sameAsRecorded, { rolePrompt: false, task: true, scopeBlock: true });
    assert.match(readFileSync(join(output, promptFileName(1)), 'utf8'), /^One more sentence of the rubric\.$/m);
  });

  it('says in the facts, the comparison and the log that the scope block is not the recorded one, when another engine wrote it with other words or it cannot be read', async () => {
    const recordedPrompt = box.promptOf(box.run(), mergeRankLabel);
    const words = 'Your working directory is the repository above';
    assert.ok(recordedPrompt.includes(words));
    const older = box.checkpoint.evidence.put(Buffer.from(recordedPrompt.replace(words, 'The repository above is your working directory')));
    for (const [name, checkpoint] of [['other-words', launchedWith({ prompt: older })], ['unreadable', launchedWith({ scratch: join(box.directory, 'another-scratch') })]] as const) {
      const output = newDirectory(name);
      const lines: string[] = [];
      const { facts } = await replay({ 'merge-rank': { output: replayedAnswer } }, { output, checkpoint, log: (line) => lines.push(line) });
      assert.deepEqual(facts.sameAsRecorded, { rolePrompt: true, task: true, scopeBlock: false }, name);
      assert.match(readFileSync(join(output, comparisonFileName), 'utf8'), /^The role prompt of the replay is the recorded one, its task, .*, is the recorded one, and its scope block, .*, is not the recorded one, apart from the paths\.$/m);
      assert.ok(lines.some((line) => line.endsWith('the task with its findings is the same, and the scope block, its paths aside, is not the same')), lines.join('\n'));
    }
  });

  it('refuses a run it cannot replay, an effort the runtime does not have, a tree that differs and an output directory inside it or inside the recorded checkpoint, before it writes anything', async () => {
    const refuses = async (change: Partial<MergeRankReplayOptions>, message: RegExp): Promise<void> => {
      const output = newDirectory('refusal');
      await assert.rejects(replay({}, { output, ...change }), (error: unknown) => error instanceof ReplayRefusedError && message.test(error.message), message.source);
      assert.ok(!existsSync(output));
    };
    const at = rows.findIndex((row) => row.kind === 'ranking.recorded');
    await refuses({ checkpoint: checkpointOf(rows.slice(0, at)) }, /^Run .* recorded no ranking, so it has no merge-rank to replay$/);
    await refuses({ checkpoint: checkpointOf(changed((row, payload) => (row.kind === 'ranking.recorded' ? { ...payload, findings: (payload.findings as unknown[]).slice(0, 1) } : payload))) }, /^Run .* ranked other candidates than the ones this engine reads from it, so the two rankings cannot be compared: SWEEP-1$/);
    const ledgerAlone = checkpointOf(rows);
    rmSync(join(ledgerAlone, evidenceDirectoryName), { recursive: true });
    await refuses({ checkpoint: ledgerAlone }, /^.* holds no directory artifacts, so the files that run .* froze cannot be read; /);
    assert.deepEqual(readdirSync(ledgerAlone), [ledgerFileName], 'no directory is made in the recorded checkpoint');
    await refuses({ runtime: 'codex', effort: 'max', executableArgs: [fakeCodex] }, /^Runtime codex has no effort max; it has /);
    await refuses({ tree: resolve(import.meta.dirname) }, /is not the tree run/);
    await assert.rejects(replay({}, { output: join(box.repo, 'out') }), (error: unknown) => error instanceof ReplayRefusedError && /^The output directory .* is inside the tree /.test(error.message));
    assert.ok(!existsSync(join(box.repo, 'out')));
    const recorded = directoryContents(recordedRoot);
    const inside = join(recordedRoot, 'replays', 'out');
    await assert.rejects(replay({ 'merge-rank': { output: replayedAnswer } }, { output: inside }), (error: unknown) => error instanceof ReplayRefusedError && error.message.startsWith(`The output directory ${inside} is inside the recorded checkpoint ${recordedRoot}, `));
    assert.ok(!existsSync(join(recordedRoot, 'replays')));
    assert.deepEqual(directoryContents(recordedRoot), recorded);
  });

  it('reads the run up to its ranking, so an event after it that this engine cannot read does not matter', () => {
    const at = rows.findIndex((row) => row.kind === 'ranking.recorded');
    const run = readRecordedRun(recordedRoot, runId);
    const later = { ...run, events: run.events.map((event, index) => (index > at ? { ...event, version: 99 } : event)) };
    const { state, ranking, launch } = foldBeforeRanking(later);
    assert.deepEqual([state.lastSequence, state.review!.ranking, state.review!.phases['merge-rank'].status], [run.events[at - 1]!.sequence, null, 'running']);
    assert.deepEqual([ranking.map((finding) => finding.id), launch.label], [['SCAN-1', 'SWEEP-1'], mergeRankLabel]);
    const earlier = { ...run, events: run.events.map((event, index) => (index === at ? { ...event, version: 99 } : event)) };
    assert.throws(() => foldBeforeRanking(earlier), (error: unknown) => error instanceof ReplayRefusedError && /holds ranking\.recorded@99 at sequence .*, before or at its ranking, which this engine cannot read$/.test(error.message));
  });

  it('is what scripts/replay-merge-rank.ts runs, which exits 1 when no answer was accepted', () => {
    const scratch = newDirectory('script-scratch');
    mkdirSync(scratch);
    const run = (script: Script, output: string, ...more: string[]) => {
      box.script(script);
      const flags = ['--checkpoint', recordedRoot, '--run', runId, '--tree', box.repo, '--output', output, '--runtime', 'claude', '--executable', process.execPath, '--executable-arg', fakeClaude, '--roles', box.rolesRoot, ...more];
      return spawnSync(process.execPath, [replayScript, ...flags], { encoding: 'utf8', env: { ...baseEnvironment, FAKE_SCRIPT: box.scriptFile, TEMP: scratch, TMP: scratch, TMPDIR: scratch } });
    };
    const output = newDirectory('script');
    const answered = run({ 'merge-rank': { output: replayedAnswer } }, output, '--model', 'named-model', '--effort', 'low');
    assert.equal(answered.status, 0, `${answered.stdout}\n${answered.stderr}`);
    for (const [name, file] of [['ranking', rankingFileName], ['comparison', comparisonFileName], ['facts', mergeRankFactsFileName]] as const) assert.ok(answered.stdout.includes(`${name}: ${join(output, file)}`), answered.stdout);
    assert.deepEqual([read<MergeRankFacts>(output, mergeRankFactsFileName).model, read<MergeRankFacts>(output, mergeRankFactsFileName).effort], ['named-model', 'low']);
    assert.equal(run({ 'merge-rank': { exit: 1 } }, newDirectory('script')).status, 1);
    assert.equal(run({}, newDirectory('script'), '--print-task').status, 0);
  });
});

describe('replayMergeRank on a run that reviewed uncommitted changes', { timeout: 600_000 }, () => {
  it('takes the tree that holds those changes, and refuses a clean checkout of the same commit with the name of each file', async (t) => {
    const box = ReviewSandbox.forTest(t, recordedScript);
    git(box.repo, 'reset', '-q', '--soft', 'HEAD~1');
    reportText(await box.review('claude'));
    assert.equal(box.run().scope!.mode, 'worktree');
    const clean = join(box.directory, 'clean');
    git(box.directory, 'clone', '-q', box.repo, clean);
    const printed = (tree: string, output: string): Promise<MergeRankReplayOutcome> => replayMergeRank({ checkpoint: box.checkpoint.root, run: box.run().id, tree, output: join(box.directory, output), runtime: 'claude', executable: process.execPath, executableArgs: [fakeClaude], rolesRoot: box.rolesRoot, engine: '0.0.0-test', log: () => {}, environment: baseEnvironment, scratchRoot: box.scratchRoot, printTask: true });

    assert.deepEqual((await printed(box.repo, 'reviewed')).facts.sameAsRecorded, { rolePrompt: true, task: true, scopeBlock: true });
    await assert.rejects(printed(clean, 'refused'), (error: unknown) => error instanceof ReplayRefusedError && /is not the tree run .* reviewed: src\/a\.ts is modified; src\/b\.ts is deleted; src\/gone\.ts is restored$/.test(error.message));
  });
});
