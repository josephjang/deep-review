import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { Checkpoint } from '../../src/checkpoint/checkpoint.ts';
import { InvalidHistoryError } from '../../src/checkpoint/errors.ts';
import type { WorkerLaunch } from '../../src/checkpoint/events.ts';
import { Ledger, ledgerFileName, type EventRow } from '../../src/checkpoint/ledger.ts';
import { answerFileName, promptFileName } from '../../src/replay/attempts.ts';
import { decisionsFileName, factsFileName, readRecordedRun, replayDecider, reviewFileName, type DeciderReplayOptions, type DeciderReplayOutcome } from '../../src/replay/decider.ts';
import { ReplayRefusedError } from '../../src/replay/errors.ts';
import { replayCheckpointDirectoryName } from '../../src/replay/run.ts';
import { directoryContents } from '../helpers/directory-contents.ts';
import { deciderAnswer, type Script } from '../helpers/fake-runtime.ts';
import { reviewScript } from '../helpers/fix-pass-fixture.ts';
import { baseEnvironment, fakeClaude, fakeCodex } from '../helpers/launcher.ts';
import { writeRecordedCheckpoint } from '../helpers/recorded-checkpoint.ts';
import { pullRequestGh, pullRequestSource } from '../helpers/replay-pull-request.ts';
import { reportText, ReviewSandbox } from '../helpers/review-sandbox.ts';

/** The choice the verifier of SWEEP-1 leaves to the author. */
const sweepChoice = 'Either inline other() into its one caller, or keep it as a function of its own.';

/**
 * The recorded review: reviewScript's, ranked SCAN-1, SCAN-2 and SWEEP-1,
 * whose verifier names a choice for the author, decided by the recorded
 * decider as two fixes and a finding left as outside the change.
 */
const recordedScript: Script = {
  ...reviewScript,
  'verifier:sweep-verification:g1': { output: { verdicts: [{ index: 0, verdict: 'PLAUSIBLE', evidence: 'other() has one caller', basis: 'traced', runs: [], unconfirmed: { kind: 'choice', text: 'whether other() stays a function is a choice of shape' }, authorChoice: sweepChoice }] } },
};

describe('replayDecider', { timeout: 600_000 }, () => {
  let box: ReviewSandbox;
  let runId: string;
  let directories = 0;

  before(async () => {
    box = new ReviewSandbox();
    box.script(recordedScript);
    reportText(await box.review('claude', { scope: pullRequestSource(box, pullRequestGh(box)) }));
    runId = box.run().id;
  });

  after(() => {
    box.close();
  });

  /** A fresh directory under the sandbox, outside its repository. */
  const newDirectory = (name: string): string => join(box.directory, `${name}-${String((directories += 1))}`);

  /** The recorded run's ledger rows, in order. */
  const recordedRows = (): EventRow[] => box.checkpoint.ledger.events(runId);

  /** A closed checkpoint that holds the recorded run as `rows` gives it, with its blobs. */
  function checkpointOf(rows: readonly EventRow[]): string {
    const root = newDirectory('checkpoint');
    writeRecordedCheckpoint(root, rows, box.checkpoint.root);
    return root;
  }

  /** Replay the recorded run's decider through the fake Claude, with the options given over the usual ones. */
  const replay = (change: Partial<DeciderReplayOptions> & Pick<DeciderReplayOptions, 'output'>): Promise<DeciderReplayOutcome> =>
    replayDecider({
      checkpoint: box.checkpoint.root,
      run: runId,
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

  const read = (output: string, name: string): string => readFileSync(join(output, name), 'utf8');

  /** The launch of the first decider that a replay recorded in its own checkpoint. */
  const launchOf = (output: string): WorkerLaunch => {
    const replayed = Checkpoint.open(join(output, replayCheckpointDirectoryName), { engine: '0.0.0-test' });
    try {
      const [run] = replayed.ledger.listRuns();
      return Object.values(replayed.fold(run!.id).workers)[0]!.launch;
    } finally {
      replayed.close();
    }
  };

  it('reads the run up to its decision, never the decisions this engine refuses, and prints the task without launching', async () => {
    // The decisions as the first gate's ledgers hold them, in a shape the fold of this engine refuses.
    const rows = recordedRows().map((row) => (row.kind === 'decisions.recorded' ? { ...row, payload: JSON.stringify({ ...JSON.parse(row.payload), decisions: [{ id: 'SCAN-1', decision: 'fix', settled: null }] }) } : row));
    const root = checkpointOf(rows);
    const ledgerBefore = readFileSync(join(root, ledgerFileName));
    const output = newDirectory('print');

    const outcome = await replay({ checkpoint: root, run: runId.slice(0, 8), output, printTask: true });

    assert.deepEqual(outcome, { runId, attempts: [], decisions: null, review: null });
    const prompt = read(output, promptFileName(1));
    assert.match(prompt, /^Role: decider\nUnit: decision\nPhase: decision$/m);
    assert.match(prompt, /numbered \[0\] to \[2\]/);
    assert.ok(prompt.includes(`choice left to the author by SWEEP-1's verifier: ${sweepChoice}`), prompt);
    assert.ok(!prompt.includes('### What failed in the earlier answer'));
    assert.ok(!existsSync(join(output, replayCheckpointDirectoryName)), 'nothing was launched');
    assert.deepEqual(readFileSync(join(root, ledgerFileName)), ledgerBefore, 'the recorded ledger is only read');
    const copy = Checkpoint.open(root, { engine: '0.0.0-test' });
    try {
      assert.throws(() => copy.fold(runId), InvalidHistoryError, 'this engine refuses the run folded whole');
    } finally {
      copy.close();
    }
  });

  it('launches a second decider told what the check refused the first for, and keeps both', async () => {
    box.script({
      decider: [
        // A fix of SWEEP-1 that settles no choice, though its verifier named one: the check refuses it.
        { output: deciderAnswer([{}, {}, { decision: 'fix' }]) },
        { output: deciderAnswer([{}, {}, { decision: 'leave', reason: 'settled', settledFor: ['SWEEP-1'] }]) },
      ],
    });
    const output = newDirectory('refused');

    const outcome = await replay({ output });

    assert.deepEqual(outcome.attempts.map((attempt) => attempt.outcome), ['refused', 'accepted']);
    const refusal = outcome.attempts[0]!.reason!;
    assert.match(refusal, /\[2\]/, 'the refusal names the decision it concerns');
    assert.ok(!read(output, promptFileName(1)).includes('### What failed in the earlier answer'));
    const second = read(output, promptFileName(2));
    assert.ok(second.includes('### What failed in the earlier answer'), second);
    assert.ok(second.includes(`- ${refusal}`), `the second task names what the refusal said: ${refusal}`);
    assert.equal((JSON.parse(read(output, answerFileName(1))) as { decisions: { decision: string }[] }).decisions[2]!.decision, 'fix');

    assert.deepEqual(JSON.parse(read(output, decisionsFileName)), outcome.decisions);
    const sweep = outcome.decisions!.find((decision) => decision.id === 'SWEEP-1')!;
    assert.equal(sweep.decision, 'leave');
    assert.deepEqual(sweep.settled.map((settled) => [settled.for, settled.by]), [[['SWEEP-1'], 'shape']]);
    const facts = JSON.parse(read(output, factsFileName)) as Record<string, unknown>;
    assert.equal(facts.accepted, true);
    assert.deepEqual((facts.attempts as { outcome: string; reason: string | null; costUsd: number | null }[]).map((attempt) => [attempt.outcome, attempt.reason]), [['refused', refusal], ['accepted', null]]);
    assert.deepEqual(facts.choices, [{
      finding: 3,
      id: 'SWEEP-1',
      decision: 'leave',
      leave: 'settled',
      departure: false,
      verifiers: [{ candidate: 'SWEEP-1', choice: sweepChoice }],
      settled: sweep.settled,
      unanswered: [],
    }]);
  });

  it('renders the review as publish --dry-run prints it, from the accepted decisions and no writer', async () => {
    box.script({ decider: { output: deciderAnswer([{ decision: 'ask', edits: false }, {}, { decision: 'leave', reason: 'outside-change-not-regression' }]) } });
    const output = newDirectory('rendered');

    const outcome = await replay({ output });

    assert.deepEqual(outcome.attempts.map((attempt) => attempt.outcome), ['accepted']);
    assert.equal(outcome.review, join(output, reviewFileName), 'the outcome names the review it wrote');
    const review = read(output, reviewFileName);
    assert.ok(review.startsWith(`Dry run: run ${runId} would post one review to https://github.com/acme/widgets/pull/42`), review);
    const body = review.slice(review.indexOf('--- The body of the review'), review.indexOf('--- The end of the body ---'));
    assert.match(body, /### What needs a person\n\n- \*\*Question: [^\n]*Finding 1\*\*[^\n]*\)\. In the words of deep-review's decider: Fake question for \[0\]\?/, 'what needs a person asks the question in the decider\'s recorded words');
    assert.ok(body.includes(`Choice its verifier left to the author: ${sweepChoice} Settled as: not settled by deep-review`), 'the verifier\'s choice of the finding left as is is shown');
    assert.ok(body.includes('deep-review recorded no explanation by its writer for this run, so the review gives the record and the other workers\' own words.'), 'the review gives the record and the workers\' recorded words');
    assert.match(review, /^--- The comment of finding 2 \(SCAN-2\) on src\/b\.ts:1, /m);
    const facts = JSON.parse(read(output, factsFileName)) as { needsAPerson: unknown; fixes: unknown; addedLines: unknown; choices: { id: string; decision: string; settled: unknown[]; unanswered: unknown[] }[] };
    assert.deepEqual(facts.needsAPerson, { questions: [{ finding: 1, id: 'SCAN-1', question: 'fake question for [0]?' }], departures: [] });
    assert.deepEqual(facts.fixes, [{ finding: 2, id: 'SCAN-2', approach: 'fake approach for [1]', departure: false }]);
    assert.deepEqual(facts.choices.map((choice) => [choice.id, choice.decision, choice.settled, choice.unanswered]), [['SWEEP-1', 'leave', [], [{ candidate: 'SWEEP-1', choice: sweepChoice }]]]);
    // decisions.json holds the origin of each decision at `origin.value`, and facts.json the findings on a line the change added (R16, M4 of the origin of a finding).
    assert.deepEqual((JSON.parse(read(output, decisionsFileName)) as { id: string; origin: { value: string } }[]).map((decision) => [decision.id, decision.origin.value]), [['SCAN-1', 'introduced'], ['SCAN-2', 'introduced'], ['SWEEP-1', 'existing']]);
    assert.deepEqual(facts.addedLines, ['SCAN-1', 'SCAN-2', 'SWEEP-1'], 'each finding of the recorded review is on a line its change added');
  });

  it('reports a tree that its decider left changed, and still uses the accepted answer', async () => {
    const left = join(box.repo, 'left.txt');
    box.script({ decider: { edits: [{ writes: { 'left.txt': 'by the decider' } }], output: deciderAnswer([{}, {}, { decision: 'leave', reason: 'outside-change-not-regression' }]) } });
    const lines: string[] = [];
    const output = newDirectory('changed-tree');
    try {
      const outcome = await replay({ output, log: (line) => lines.push(line) });

      assert.ok(lines.includes('the workers left the tree changed: left.txt is changed or untracked'), lines.join('\n'));
      assert.deepEqual(outcome.attempts.map((attempt) => attempt.outcome), ['accepted']);
      assert.deepEqual(JSON.parse(read(output, decisionsFileName)), outcome.decisions);
    } finally {
      rmSync(left, { force: true });
    }
  });

  it('renders the form report for a run that recorded requests, and says that the run would post requests', async () => {
    const rows = recordedRows().map((row) => {
      if (row.kind !== 'review.configured') return row;
      const payload = JSON.parse(row.payload) as { settings: { values: Record<string, string>; layers: Record<string, string> } };
      payload.settings.values['publish.form'] = 'requests';
      payload.settings.layers['publish.form'] = 'repository';
      return { ...row, payload: JSON.stringify(payload) };
    });
    box.script({ decider: { output: deciderAnswer([{}, {}, { decision: 'leave', reason: 'outside-change-not-regression' }]) } });
    const output = newDirectory('recorded-requests');

    const outcome = await replay({ checkpoint: checkpointOf(rows), output });

    assert.deepEqual(outcome.attempts.map((attempt) => attempt.outcome), ['accepted']);
    const review = read(output, reviewFileName);
    assert.deepEqual(review.split('\n').slice(1, 4), [
      'The form of the review: publish.form = requests, set by the repository\'s file.',
      'The text below has the form report, and the run would post the form requests.',
      'Where each finding goes:',
    ]);
    assert.ok(!review.includes('**Where an engineer must look**'), 'the text has the form report');
  });

  it('writes and names no review for a run that reviewed no pull request', async () => {
    const local = new ReviewSandbox();
    try {
      local.script(reviewScript);
      reportText(await local.review('claude'));
      const localRun = local.run().id;
      local.script({ decider: { output: deciderAnswer([{}, {}, {}]) } });
      const lines: string[] = [];
      const output = newDirectory('no-pull-request');

      const outcome = await replay({
        checkpoint: local.checkpoint.root,
        run: localRun,
        tree: local.repo,
        rolesRoot: local.rolesRoot,
        environment: { ...baseEnvironment, FAKE_SCRIPT: local.scriptFile },
        scratchRoot: local.scratchRoot,
        output,
        log: (line) => lines.push(line),
      });

      assert.deepEqual(outcome.attempts.map((attempt) => attempt.outcome), ['accepted']);
      assert.notEqual(outcome.decisions, null);
      assert.ok(lines.includes(`run ${localRun} reviewed no pull request, so there is no review to render`), lines.join('\n'));
      assert.equal(outcome.review, null, 'the outcome names no review');
      assert.ok(!existsSync(join(output, reviewFileName)), 'no review was written');
    } finally {
      local.close();
    }
  });

  it('launches the decider with the recorded decider\'s settings on its runtime, and with the roles\' policy on another', async () => {
    const original = recordedRows().map((row) => ({ row, payload: JSON.parse(row.payload) as { label?: string; model?: string; runtime?: string } }));
    const decider = original.find(({ row, payload }) => row.kind === 'worker.launched' && payload.label?.startsWith('decider decision:') === true);
    assert.ok(decider !== undefined, 'the recorded run launched a decider');
    const policyModel = decider.payload.model!;
    const withLaunch = (change: Record<string, unknown>): EventRow[] => original.map(({ row, payload }) => (row === decider.row ? { ...row, payload: JSON.stringify({ ...payload, ...change }) } : row));
    box.script({ decider: { output: deciderAnswer([{}, {}, { decision: 'leave', reason: 'settled', settledFor: ['SWEEP-1'] }]) } });

    const recordedOutput = newDirectory('recorded-settings');
    await replay({ checkpoint: checkpointOf(withLaunch({ model: 'claude-recorded-model', effort: 'low', timeoutMs: 123_456, budgetUsd: 1.5 })), output: recordedOutput });

    const launched = launchOf(recordedOutput);
    assert.deepEqual([launched.model, launched.effort, launched.timeoutMs, launched.budgetUsd], ['claude-recorded-model', 'low', 123_456, 1.5]);
    const recordedFacts = JSON.parse(read(recordedOutput, factsFileName)) as { model: string; effort: string; settingsFrom: string };
    assert.deepEqual([recordedFacts.model, recordedFacts.effort, recordedFacts.settingsFrom], ['claude-recorded-model', 'low', 'recorded']);

    const otherOutput = newDirectory('policy-settings');
    await replay({ checkpoint: checkpointOf(withLaunch({ runtime: 'codex', model: 'codex-recorded-model' })), output: otherOutput });

    assert.equal(launchOf(otherOutput).model, policyModel, 'a decider recorded on another runtime gives the roles\' policy');
    assert.equal((JSON.parse(read(otherOutput, factsFileName)) as { settingsFrom: string }).settingsFrom, 'policy');
  });

  it('runs with the model and the effort that the flags name, and says in the facts and the log which settings they named', async () => {
    box.script({ decider: { output: deciderAnswer([{}, {}, { decision: 'leave', reason: 'settled', settledFor: ['SWEEP-1'] }]) } });
    const run = async (change: Partial<DeciderReplayOptions>) => {
      const output = newDirectory('named');
      const lines: string[] = [];
      await replay({ output, ...change, log: (line) => lines.push(line) });
      const facts = JSON.parse(read(output, factsFileName)) as { model: string; effort: string; settingsFrom: string; named: string[]; roleNote: string };
      const { model, effort } = launchOf(output);
      assert.deepEqual([model, effort], [facts.model, facts.effort], 'the facts say what was launched');
      return { ...facts, log: lines.find((line) => line.startsWith('the decider runs with'))! };
    };
    const recorded = await run({});
    assert.deepEqual([recorded.settingsFrom, recorded.named], ['recorded', []]);
    assert.ok(recorded.log.endsWith(` on claude ${recorded.model} at effort ${recorded.effort}, as the run's decider ran`), recorded.log);
    assert.equal(recorded.roleNote, 'The decider ran with the role prompt above and this engine, not with the roles the run pinned, and with the model, effort, timeout and budget of the recorded decider\'s launch.');

    const both = await run({ model: 'other-model', effort: 'max' });
    assert.deepEqual([both.model, both.effort, both.settingsFrom, both.named], ['other-model', 'max', 'recorded', ['model', 'effort']]);
    assert.ok(both.log.endsWith(' on claude other-model at effort max (the model and effort as the flags give them), with the other settings as the run\'s decider ran'), both.log);
    assert.ok(both.roleNote.endsWith(', and with the model and effort that the flags named and the other settings of the recorded decider\'s launch.'), both.roleNote);

    const other = await run({ runtime: 'codex', executableArgs: [fakeCodex], effort: 'medium' });
    assert.deepEqual([other.effort, other.settingsFrom, other.named], ['medium', 'policy', ['effort']]);
    assert.notEqual(other.model, recorded.model, 'the model is the one of the policy for that runtime');
  });

  it('refuses an effort that the runtime does not have, before it writes anything', async () => {
    const output = newDirectory('effort');
    await assert.rejects(replay({ output, runtime: 'codex', executableArgs: [fakeCodex], effort: 'max' }), (error: unknown) => error instanceof ReplayRefusedError && /^Runtime codex has no effort max; it has /.test(error.message));
    assert.ok(!existsSync(output));
  });

  it('reads a snapshot of a ledger still open for writing, with the events its write-ahead log holds', () => {
    const rows = recordedRows();
    const root = checkpointOf(rows.slice(0, -1));
    const writer = Ledger.open(root);
    try {
      const { runId: id, kind, version, payload, recordedAt, engine } = rows.at(-1)!;
      writer.write((tx) => {
        tx.insertEvent({ runId: id, kind, version, payload, recordedAt, engine });
      });
      assert.ok(existsSync(join(root, `${ledgerFileName}-wal`)), 'the last event is in the write-ahead log of the open ledger');

      const recorded = readRecordedRun(root, runId);

      assert.deepEqual(recorded.events.map((event) => event.kind), rows.map((row) => row.kind));
    } finally {
      writer.close();
    }
  });

  it('leaves the directory of a ledger that no run holds open as it was: no file more, no byte and no time changed', () => {
    const rows = recordedRows();
    const kinds = rows.map((row) => row.kind);
    const root = checkpointOf(rows);
    const before = directoryContents(root);
    assert.deepEqual(before.map((file) => file.path).filter((path) => path.startsWith(ledgerFileName)), [ledgerFileName], 'a closed ledger is one file');

    assert.deepEqual(readRecordedRun(root, runId).events.map((event) => event.kind), kinds);
    assert.deepEqual(directoryContents(root), before);

    // What an earlier replay left beside such a ledger: an empty log and its index.
    for (const suffix of ['-wal', '-shm']) writeFileSync(join(root, `${ledgerFileName}${suffix}`), suffix === '-wal' ? '' : Buffer.alloc(32_768));
    const left = directoryContents(root);
    assert.deepEqual(readRecordedRun(root, runId).events.map((event) => event.kind), kinds);
    assert.deepEqual(directoryContents(root), left);
  });

  it('reads the events that only the write-ahead log of an interrupted run holds, and leaves its files as they were', () => {
    const rows = recordedRows();
    const root = checkpointOf(rows.slice(0, -1));
    const interrupted = newDirectory('interrupted');
    const writer = Ledger.open(root);
    try {
      const { runId: id, kind, version, payload, recordedAt, engine } = rows.at(-1)!;
      writer.write((tx) => {
        tx.insertEvent({ runId: id, kind, version, payload, recordedAt, engine });
      });
      // The ledger, its log and the index of the log as they are on the disk when the engine is killed.
      mkdirSync(interrupted);
      for (const name of [ledgerFileName, `${ledgerFileName}-wal`, `${ledgerFileName}-shm`]) copyFileSync(join(root, name), join(interrupted, name));
    } finally {
      writer.close();
    }
    const before = directoryContents(interrupted);

    assert.deepEqual(readRecordedRun(interrupted, runId).events.map((event) => event.kind), rows.map((row) => row.kind));

    assert.deepEqual(directoryContents(interrupted), before);
  });

  it('refuses a run that never reached the decision phase', async () => {
    const rows = recordedRows();
    const decision = rows.findIndex((row) => row.kind === 'phase.started' && (JSON.parse(row.payload) as { phase: string }).phase === 'decision');
    const root = checkpointOf(rows.slice(0, decision));

    await assert.rejects(replay({ checkpoint: root, output: newDirectory('pending'), printTask: true }), (error: unknown) => error instanceof ReplayRefusedError && /never reached the decision phase: the phase is pending/.test(error.message));
  });

  it('refuses an output directory inside the tree, named directly or through a link, before anything is written', async () => {
    const link = newDirectory('tree-link');
    symlinkSync(box.repo, link, 'junction');
    for (const output of [join(box.repo, 'replay-out'), join(link, 'replay-out')]) {
      await assert.rejects(replay({ output, printTask: true }), (error: unknown) => error instanceof ReplayRefusedError && /^The output directory .* is inside the tree .*, where the decider would read the replay's files and they would read as changes to the tree; give it an output directory outside the tree$/.test(error.message), output);
      assert.ok(!existsSync(output), `nothing was written at ${output}`);
    }
  });

  it('refuses a tree that differs from the reviewed commit, and an output directory that holds anything', async () => {
    const added = join(box.repo, 'added.txt');
    writeFileSync(added, 'a change\n');
    try {
      const output = newDirectory('changed-tree');
      await assert.rejects(replay({ output, printTask: true }), (error: unknown) => error instanceof ReplayRefusedError && error.message.includes(` is not the tree run ${runId} reviewed: `));
      assert.ok(!existsSync(output));
    } finally {
      rmSync(added);
    }

    const used = newDirectory('used');
    mkdirSync(used);
    writeFileSync(join(used, 'kept.txt'), 'kept');
    await assert.rejects(replay({ output: used, printTask: true }), { name: 'ReplayRefusedError', message: `The output directory ${used} is not empty; give each replay a directory of its own` });
    assert.deepEqual(readdirSync(used), ['kept.txt']);
  });
});
