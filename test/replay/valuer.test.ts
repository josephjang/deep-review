import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { Checkpoint, evidenceDirectoryName, type NewEvent } from '../../src/checkpoint/checkpoint.ts';
import { ledgerFileName } from '../../src/checkpoint/ledger.ts';
import { ReplayRefusedError } from '../../src/replay/errors.ts';
import { valueOfRecorded } from '../../src/replay/value-of.ts';
import { foldAtDecisions, replayValuer, valueDifferences, valuerAnswerFileName, valuerPromptFileName, valuerSamplesFileName, valuerValuesFileName, type ReplayedValues, type ValuerReplayOptions, type ValuerReplayResults } from '../../src/replay/valuer.ts';
import { policyFileName } from '../../src/review/policy.ts';
import { deciderAnswer, valuerAnswer, type Script } from '../helpers/fake-runtime.ts';
import { reviewScript } from '../helpers/fix-pass-fixture.ts';
import { baseEnvironment, fakeClaude, fakeCodex, type Recorded } from '../helpers/launcher.ts';
import { pullRequestGh, pullRequestSource } from '../helpers/replay-pull-request.ts';
import { originDecisions, recordedValue, statedResult, valuedPullRequest } from '../helpers/review-history.ts';
import { reportText, ReviewSandbox } from '../helpers/review-sandbox.ts';

// The replay of the valuer (R14, T10, TD12 of the review value of a finding), with the fake runtimes.

const replayScript = resolve(import.meta.dirname, '../../scripts/replay-valuer.ts');
const label = 'valuer explanation:value';

/** An entry whose quote is in the description of the pull request of the sandbox. */
const stated = { addedInformation: { value: 'already-stated', quote: 'the parser needs a guard', source: { kind: 'pull-request', commit: null, path: null, part: null } } };

describe('replayValuer', { timeout: 600_000 }, () => {
  let box: ReviewSandbox;
  let runId: string;
  let directories = 0;

  before(async () => {
    box = new ReviewSandbox();
    box.script({
      ...reviewScript,
      'merge-rank': { output: { findings: [0, 1, 2].map((primary) => ({ primary, members: [], severity: primary === 0 ? 'major' : 'minor', summary: `finding [${String(primary)}]`, reason: 'r' })) } },
      decider: { output: deciderAnswer([{}, {}, { decision: 'leave' }]) },
    });
    reportText(await box.review('claude', { scope: pullRequestSource(box, pullRequestGh(box)) }));
    runId = box.run().id;
  });

  after(() => {
    box.close();
  });

  const newOutput = (): string => join(box.directory, `valuer-${String((directories += 1))}`);
  const read = <T>(output: string, name: string): T => JSON.parse(readFileSync(join(output, name), 'utf8')) as T;
  const replay = (script: Script, change: Partial<ValuerReplayOptions> & Pick<ValuerReplayOptions, 'output'>): Promise<ValuerReplayResults> => {
    box.script(script);
    return replayValuer({
      checkpoint: box.checkpoint.root,
      run: runId.slice(0, 8),
      tree: box.repo,
      runtime: 'claude',
      executable: process.execPath,
      executableArgs: [fakeClaude],
      rolesRoot: box.rolesRoot,
      samples: 1,
      engine: '0.0.0-test',
      log: () => {},
      environment: { ...baseEnvironment, FAKE_SCRIPT: box.scriptFile },
      scratchRoot: box.scratchRoot,
      ...change,
    });
  };

  it('sends the prompt that the explanation phase sent to the valuer of the run, and writes the answer as given and after its checks, with nothing appended to the ledger of the run', async () => {
    const ledger = readFileSync(join(box.checkpoint.root, ledgerFileName));
    const output = newOutput();
    const answer = valuerAnswer([stated, { actionability: { value: 'removes', basis: ' ' } }]);
    const results = await replay({ valuer: { output: answer, costUsd: 0.5 } }, { output });
    // The launcher ends the prompt of each worker with the scratch directory of that worker.
    assert.equal(readFileSync(join(output, valuerPromptFileName), 'utf8').trimEnd(), box.promptOf(box.run(), label).replace(/\n+Your scratch directory is [\s\S]*$/, '').trimEnd(), 'the task of the phase for the same record, and the same role prompt and scope block');
    assert.deepEqual(read(output, valuerAnswerFileName(1)), answer);
    const { run, sample, values } = read<ReplayedValues>(output, valuerValuesFileName(1));
    assert.deepEqual([run, sample, values.entries.map((entry) => [entry.id, entry.addedInformation.value]), values.refused], [runId, 1, [['SCAN-1', 'already-stated']], [{ id: 'SCAN-2', reason: 'the basis of the actionability is blank' }]], 'a valid entry stays, as on the last attempt of the phase');
    assert.deepEqual(results.samples.map(({ seconds: _seconds, ...rest }) => rest), [{ sample: 1, answer: { entries: 1, refused: 1, strays: [] }, failure: null, costUsd: 0.5 }]);
    assert.deepEqual(read(output, valuerSamplesFileName), results);
    assert.deepEqual(readFileSync(join(box.checkpoint.root, ledgerFileName)), ledger, 'the recorded ledger is only read');
    assert.equal(box.checkpoint.foldRuns().length, 1);
  });

  it('runs the valuer once for each sample, writes each answer to a file, and counts for each severity the findings whose review value and whose facts differ', async () => {
    const output = newOutput();
    const results = await replay({ valuer: [{ output: valuerAnswer([stated, {}]) }, { output: valuerAnswer([{}, { actionability: { value: 'limits' } }]) }, { exit: 1 }] }, { output, samples: 3 });
    assert.deepEqual(results.samples.map((sample) => sample.answer?.entries ?? null).sort(), [2, 2, null]);
    assert.match(results.samples.find((sample) => sample.answer === null)!.failure!, /^failed: /);
    const same = { refused: 0, reviewValue: 0, addedInformation: 0, actionability: 0, actionCost: 0 };
    assert.deepEqual(results.differences, {
      critical: { findings: 0, compared: 0, ...same },
      major: { findings: 1, compared: 1, ...same, reviewValue: 1, addedInformation: 1 },
      minor: { findings: 1, compared: 1, ...same, actionability: 1 },
    });
    assert.equal(readdirSync(output).filter((name) => name.startsWith('values-')).length, 2, 'a sample with no answer writes none');
    assert.deepEqual(read(output, valuerSamplesFileName), results);
  });

  it('takes the prompt and the policy of the valuer from the roles directory it is given, and refuses one with no valuer', async () => {
    const roles = join(box.directory, 'other-roles');
    cpSync(box.rolesRoot, roles, { recursive: true });
    const brief = join(roles, 'fragments', 'valuer-brief.md');
    writeFileSync(brief, `Another valuer.\n\n${readFileSync(brief, 'utf8')}`);
    /** Change the entry of the valuer in one of the 2 files that name it. */
    const change = (name: string, to: (valuer: object) => object | undefined): void => {
      const content = JSON.parse(readFileSync(join(roles, name), 'utf8')) as { roles: Record<string, object | undefined> };
      content.roles.valuer = to(content.roles.valuer!);
      writeFileSync(join(roles, name), JSON.stringify(content, null, 2));
    };
    change(policyFileName, (valuer) => ({ ...valuer, effort: 'low' }));
    const output = newOutput();
    const results = await replay({}, { output, rolesRoot: roles });
    assert.equal(results.effort, 'low');
    assert.match(readFileSync(join(output, valuerPromptFileName), 'utf8'), /^Another valuer\.\n\nYou are the valuer /);
    for (const name of ['manifest.json', policyFileName]) change(name, () => undefined);
    for (const name of ['valuer-brief.md', 'valuer-rubric.md']) rmSync(join(roles, 'fragments', name));
    await assert.rejects(replay({}, { output: newOutput(), rolesRoot: roles }), (error: unknown) => error instanceof ReplayRefusedError && /assembles no valuer role$/.test(error.message));
  });

  it('starts the valuer with the tools that read files and no shell, on each runtime', async () => {
    for (const runtime of ['claude', 'codex'] as const) {
      const output = newOutput();
      const record = join(box.directory, `valuer-launch-${runtime}.json`);
      const results = await replay({}, { output, runtime, executableArgs: [runtime === 'claude' ? fakeClaude : fakeCodex], environment: { ...baseEnvironment, FAKE_SCRIPT: box.scriptFile, FAKE_RECORD: record, FAKE_RECORD_ROLE: 'valuer', GH_TOKEN: 'secret' } });
      assert.deepEqual([results.runtime, results.samples[0]!.answer?.entries], [runtime, 2]);
      const seen = JSON.parse(readFileSync(record, 'utf8')) as Recorded;
      if (runtime === 'claude') assert.equal(seen.argv[seen.argv.indexOf('--tools') + 1], 'Read,Glob,Grep');
      else assert.ok(seen.argv.includes('sandbox_mode="read-only"'));
    }
  });

  it('replays a run that an engine before the valuer recorded, whose answer value-of then reads', async () => {
    const events: NewEvent[] = [];
    for (const event of box.checkpoint.ledger.events(runId).slice(1)) {
      const payload = JSON.parse(event.payload) as Record<string, unknown>;
      events.push(event.kind === 'review.configured' ? { kind: event.kind, version: 27, payload: { ...payload, roles: (payload.roles as { role: string }[]).filter(({ role }) => role !== 'valuer') } } : { kind: event.kind, version: event.version, payload });
      if (event.kind === 'decisions.recorded') break;
    }
    // The frozen texts of the run, the description of the pull request among them, are in the evidence store of its checkpoint.
    cpSync(join(box.checkpoint.root, evidenceDirectoryName), join(box.directory, 'older', evidenceDirectoryName), { recursive: true });
    const older = Checkpoint.open(join(box.directory, 'older'), { engine: '0.0.0-older' });
    let run: string;
    try {
      const created = older.createRun({ worktree: box.repo });
      run = created.id;
      older.append(run, created.lastSequence, events);
      assert.equal(older.fold(run).review!.valueStep, false);
    } finally {
      older.close();
    }
    const output = newOutput();
    const results = await replay({ valuer: { output: valuerAnswer([stated, {}]) } }, { output, checkpoint: join(box.directory, 'older'), run });
    assert.deepEqual(results.samples.map((sample) => sample.answer), [{ entries: 2, refused: 0, strays: [] }]);
    const counted = valueOfRecorded({ checkpoint: join(box.directory, 'older'), run, values: join(output, valuerValuesFileName(1)), table: null });
    assert.deepEqual([counted.values, counted.findings.map((finding) => finding.fromFacts), counted.asItIs.requests.major.total, counted.lowAsMinor.requests.major.total], ['replay', ['low', 'high'], 1, 0]);
  });

  it('refuses a tree that differs, an output directory inside it or that holds anything, and no sample, before it writes anything', async () => {
    const refuses = async (change: Partial<ValuerReplayOptions> & Pick<ValuerReplayOptions, 'output'>, message: RegExp): Promise<void> => {
      await assert.rejects(replay({}, change), (error: unknown) => error instanceof ReplayRefusedError && message.test(error.message), message.source);
      assert.ok(!existsSync(join(change.output, valuerPromptFileName)));
    };
    await refuses({ output: join(box.repo, 'out') }, /^The output directory .* is inside the tree .*, where the workers would read the answers; give the replay an output directory outside the tree$/);
    await refuses({ output: box.directory }, /^The output directory .* is not empty; give each replay a directory of its own$/);
    await refuses({ output: newOutput(), samples: 0 }, /at least one sample/);
    await refuses({ output: newOutput(), run: 'ffffffff' }, /names no run/);
    await refuses({ output: newOutput(), tree: resolve(import.meta.dirname) }, /is not the tree run/);
  });

  it('is what scripts/replay-valuer.ts runs, which exits 1 when a sample gave no answer', () => {
    const run = (script: Script, output: string) => {
      box.script(script);
      const scratch = join(box.directory, 'script-scratch');
      mkdirSync(scratch, { recursive: true });
      const flags = ['--checkpoint', box.checkpoint.root, '--run', runId, '--tree', box.repo, '--output', output, '--runtime', 'claude', '--executable', process.execPath, '--executable-arg', fakeClaude, '--roles', box.rolesRoot];
      return spawnSync(process.execPath, [replayScript, ...flags], { encoding: 'utf8', env: { ...baseEnvironment, FAKE_SCRIPT: box.scriptFile, TEMP: scratch, TMP: scratch, TMPDIR: scratch } });
    };
    const output = newOutput();
    const answered = run({}, output);
    assert.equal(answered.status, 0, `${answered.stdout}\n${answered.stderr}`);
    assert.ok(answered.stdout.includes(`samples: ${join(output, valuerSamplesFileName)}`));
    assert.equal(run({ valuer: { exit: 1 } }, newOutput()).status, 1);
  });
});

describe('foldAtDecisions', () => {
  const decided = valuedPullRequest((same) => same);
  const refuses = (events: typeof decided.events, message: RegExp): void => {
    assert.throws(() => foldAtDecisions({ runId: 'run-1', events }), (error: unknown) => error instanceof ReplayRefusedError && message.test(error.message), message.source);
  };

  it('reads the run up to its decisions, and nothing after them', () => {
    const { state, review } = foldAtDecisions({ runId: 'run-1', events: decided.events });
    assert.equal(state.lastSequence, decided.events.find((event) => event.kind === 'decisions.recorded')!.sequence);
    assert.deepEqual([review.phases.decision.status, review.phases.explanation.status, review.report], ['running', 'pending', null]);
  });

  it('refuses a run with no decisions, one of no pull request, one that asks about nothing, and one with an event that this engine cannot read', () => {
    const at = decided.events.findIndex((event) => event.kind === 'decisions.recorded');
    refuses(decided.events.slice(0, at), /^Run run-1 recorded no decisions, so it has no finding for a valuer$/);
    refuses(decided.events.map((event, index) => (index === at - 1 ? { ...event, version: 99 } : event)), /^Run run-1 holds .*@99 at sequence .*, before or at its decisions, which this engine cannot read$/);
    refuses(valuedPullRequest((same) => same, [{ ...originDecisions[1]!, id: 'RIPPLE-1' }, originDecisions[1]!]).events, /^Run run-1 asks about none of its findings, so it has no finding for a valuer$/);
  });
});

describe('valueDifferences', () => {
  it('compares the findings that have facts in at least 2 answers, by severity, and counts a refused entry apart', () => {
    const review = valuedPullRequest((same) => same).review();
    const answer = (entries: unknown[], refused: unknown[] = []) => ({ entries, refused }) as Parameters<typeof valueDifferences>[1][number];
    const first = answer([recordedValue('RIPPLE-1', { addedInformation: statedResult() }), recordedValue('SWEEP-1')]);
    const second = answer([recordedValue('RIPPLE-1', { actionCost: { check: 'other-code', basis: 'b' } })], [{ id: 'SWEEP-1', reason: 'r' }]);
    const zero = { findings: 0, compared: 0, refused: 0, reviewValue: 0, addedInformation: 0, actionability: 0, actionCost: 0 };
    assert.deepEqual(valueDifferences(review, [first, second]), {
      critical: zero,
      major: { ...zero, findings: 1, compared: 1, reviewValue: 1, addedInformation: 1, actionCost: 1 },
      minor: { ...zero, findings: 1, refused: 1 },
    });
    assert.deepEqual(valueDifferences(review, [first]).major, { ...zero, findings: 1 });
  });
});
