import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { Checkpoint, evidenceDirectoryName } from '../../src/checkpoint/checkpoint.ts';
import { InvalidHistoryError } from '../../src/checkpoint/errors.ts';
import type { WorkerLaunch } from '../../src/checkpoint/events.ts';
import { Ledger, ledgerFileName, type EventRow } from '../../src/checkpoint/ledger.ts';
import { answerFileName, promptFileName } from '../../src/replay/attempts.ts';
import { comparisonFileName, decisionsFileName, factsFileName, readRecordedRun, replayDecider, reviewFileName, type DeciderReplayFacts, type DeciderReplayOptions, type DeciderReplayOutcome } from '../../src/replay/decider.ts';
import { ReplayRefusedError } from '../../src/replay/errors.ts';
import { replayCheckpointDirectoryName } from '../../src/replay/run.ts';
import { closingSentence } from '../../src/review/prompts.ts';
import { directoryContents } from '../helpers/directory-contents.ts';
import { deciderAnswer, type Script } from '../helpers/fake-runtime.ts';
import { reviewScript } from '../helpers/fix-pass-fixture.ts';
import { baseEnvironment, fakeClaude, fakeCodex } from '../helpers/launcher.ts';
import { writeRecordedCheckpoint } from '../helpers/recorded-checkpoint.ts';
import { pullRequestGh, pullRequestSource } from '../helpers/replay-pull-request.ts';
import { reportText, ReviewSandbox } from '../helpers/review-sandbox.ts';

const replayScript = resolve(import.meta.dirname, '../../scripts/replay-decider.ts');

/** The choice the verifier of SWEEP-1 leaves to the author. */
const sweepChoice = 'Either inline other() into its one caller, or keep it as a function of its own.';

/** The answer of the recorded decider: two fixes, of which that of SCAN-2 records no rejected alternative, and SWEEP-1 left as outside the change. */
const recordedAnswer = deciderAnswer([{}, { rejected: false }, { decision: 'leave', reason: 'outside-change-not-regression' }]);

/**
 * The recorded review: reviewScript's, ranked SCAN-1, SCAN-2 and SWEEP-1,
 * whose verifier names a choice for the author, with the effects `wrong`,
 * `none` and one that the reason does not give.
 */
const recordedScript: Script = {
  ...reviewScript,
  'merge-rank': { output: { findings: ['Effect `wrong`: a. Reach `rare`: b. Recovery `needs-fix`: c.', 'Effect `none`: a. Reach `rare`: b. Recovery `needs-fix`: c.', 'A cleanup.'].map((reason, index) => ({ primary: index, members: [], severity: 'minor', summary: `finding [${String(index)}]`, reason })) } },
  decider: { output: recordedAnswer, costUsd: 0.25 },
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

  const factsOf = (output: string): DeciderReplayFacts => JSON.parse(read(output, factsFileName)) as DeciderReplayFacts;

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

    assert.deepEqual(outcome, { runId, attempts: [], decisions: null, review: null, comparison: null });
    const { recorded, sameAsRecorded } = factsOf(output);
    assert.deepEqual([recorded.decisions, sameAsRecorded], [null, { rolePrompt: true, task: true, scopeBlock: true }], 'the decisions are missing from the facts and stop nothing');
    assert.match(recorded.noDecisions!, /decisions/);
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

  it('writes the recorded decisions, both attempts and what they spent when the check refuses both answers, and no new decisions', async () => {
    // A fix of SWEEP-1 that settles no choice, though its verifier named one: the check refuses it each time.
    box.script({ decider: { output: deciderAnswer([{}, {}, { decision: 'fix' }]), costUsd: 0.5 } });
    const output = newDirectory('refused-twice');

    const outcome = await replay({ output });

    assert.deepEqual([outcome.decisions, outcome.review, outcome.comparison], [null, null, null]);
    const facts = factsOf(output);
    assert.deepEqual([facts.accepted, facts.replayed, facts.comparison, 'choices' in facts], [false, null, null, false]);
    assert.deepEqual(facts.attempts, outcome.attempts);
    assert.deepEqual([facts.attempts.map((attempt) => attempt.outcome), facts.spend!.workers, facts.spend!.costUsd], [['refused', 'refused'], 2, 1]);
    assert.match(facts.roleNote!, /of the recorded decider's launch\.$/);
    assert.deepEqual(facts.recorded.decisions!.decisions, { fix: 2, leave: 1, ask: 0 });
    for (const name of [decisionsFileName, reviewFileName, comparisonFileName]) assert.ok(!existsSync(join(output, name)), name);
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

  it('has facts of an accepted answer that do not typecheck without what the gate\'s metrics read', () => {
    // The typecheck is the assertion: each directive fails `npm run typecheck` if the facts could lack the field again.
    type Accepted = DeciderReplayFacts & { readonly accepted: true };
    void ((facts: Accepted): DeciderReplayFacts => facts);
    // @ts-expect-error: an accepted answer always has its needs of a person
    void ((facts: Omit<Accepted, 'needsAPerson'>): DeciderReplayFacts => facts);
    // @ts-expect-error: an accepted answer always has its fixes
    void ((facts: Omit<Accepted, 'fixes'>): DeciderReplayFacts => facts);
    // @ts-expect-error: an accepted answer always has its findings on added lines, without which demand-of refuses the replay
    void ((facts: Omit<Accepted, 'addedLines'>): DeciderReplayFacts => facts);
    // @ts-expect-error: an accepted answer always has its choices
    void ((facts: Omit<Accepted, 'choices'>): DeciderReplayFacts => facts);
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
    assert.ok(other.log.endsWith(` on codex ${other.model} at effort medium (the effort as the flags give it), with the other settings as the roles' policy has it, since the run recorded no decider launch on this runtime`), other.log);
    assert.equal(other.roleNote, 'The decider ran with the role prompt above and this engine, not with the roles the run pinned, and with the effort that the flags named and the other settings of the roles\' policy, since the run recorded no decider launch on this runtime.');
  });

  it('refuses an effort that the runtime does not have, before it writes anything', async () => {
    const output = newDirectory('effort');
    await assert.rejects(replay({ output, runtime: 'codex', executableArgs: [fakeCodex], effort: 'max' }), (error: unknown) => error instanceof ReplayRefusedError && /^Runtime codex has no effort max; it has /.test(error.message));
    assert.ok(!existsSync(output));
  });

  it('refuses a model that is named and empty, before it writes anything', async () => {
    for (const printTask of [true, false]) {
      const output = newDirectory('empty-model');
      await assert.rejects(replay({ output, model: '', printTask }), { name: 'ReplayRefusedError', message: 'The model named is empty; name one, or leave --model out to take the default' });
      assert.ok(!existsSync(output));
    }
  });

  it('counts the recorded decisions and says which parts of the prompt are the recorded ones, with no worker and no change to the recorded checkpoint', async () => {
    const root = checkpointOf(recordedRows());
    const before = directoryContents(root);
    const output = newDirectory('print-facts');
    const lines: string[] = [];

    await replay({ checkpoint: root, output, printTask: true, log: (line) => lines.push(line) });

    assert.deepEqual(readdirSync(output).sort(), [promptFileName(1), factsFileName].sort());
    const facts = factsOf(output);
    assert.deepEqual(Object.keys(facts), ['run', 'runtime', 'model', 'effort', 'settingsFrom', 'named', 'roles', 'sameAsRecorded', 'effectsNotRead', 'recorded', 'attempts', 'accepted', 'spend', 'replayed', 'comparison'], 'the order of the fields in facts.json');
    assert.deepEqual([facts.accepted, facts.attempts, facts.spend, facts.replayed, facts.comparison, 'roleNote' in facts], [false, [], null, null, null, false]);
    assert.deepEqual(facts.sameAsRecorded, { rolePrompt: true, task: true, scopeBlock: true });
    assert.deepEqual(facts.effectsNotRead, [{ finding: 3, id: 'SWEEP-1', severity: 'minor', effect: { kind: 'not-read', named: [] } }]);
    const { decisions, noDecisions, spend, toldOfRefusal, runtime } = facts.recorded;
    assert.deepEqual([runtime, noDecisions, toldOfRefusal, spend!.workers, spend!.costUsd, spend!.inputTokens], ['claude', null, false, 1, 0.25, 7]);
    assert.deepEqual(decisions!.decisions, { fix: 2, leave: 1, ask: 0 });
    assert.deepEqual(decisions!.leaveReasons, { 'outside-change-not-regression': 1, superseded: 0, intended: 0, settled: 0 });
    assert.deepEqual(decisions!.bySeverity.minor, { fix: 2, leave: 1, ask: 0 });
    assert.deepEqual([decisions!.byEffect.wrong, decisions!.byEffect.none, decisions!.byEffect.notRead], [{ fix: 1, leave: 0, ask: 0 }, { fix: 1, leave: 0, ask: 0 }, { fix: 0, leave: 1, ask: 0 }]);
    assert.deepEqual(decisions!.effectNone, { findings: 1, fixed: 1, withoutRejected: { count: 1, ids: ['SCAN-2'] } });
    assert.ok(lines.some((line) => line.startsWith('the recorded decisions, by claude ') && line.endsWith(': 3 findings, 2 fix, 1 leave, 0 ask; a fix for 1 of the 1 with the effect none, 1 of these with no rejected alternative; the effect of 1 is not read')), lines.join('\n'));
    assert.deepEqual(directoryContents(root), before, 'no file of the recorded checkpoint was made, written or removed');
  });

  it('counts the replayed decisions beside the recorded ones and writes their comparison, on another runtime that reports no cost', async () => {
    box.script({ decider: { output: deciderAnswer([{}, { decision: 'leave', reason: 'settled' }, { decision: 'ask' }]) } });
    const output = newDirectory('compared');

    const outcome = await replay({ output, runtime: 'codex', executableArgs: [fakeCodex], model: 'model-b' });

    assert.equal(outcome.comparison, join(output, comparisonFileName));
    const facts = factsOf(output);
    assert.deepEqual([facts.recorded.decisions!.decisions, facts.replayed!.decisions], [{ fix: 2, leave: 1, ask: 0 }, { fix: 1, leave: 1, ask: 1 }]);
    assert.deepEqual(facts.replayed!.effectNone, { findings: 1, fixed: 0, withoutRejected: { count: 0, ids: [] } });
    assert.deepEqual(facts.comparison!.changed.map(({ id, recorded, replayed }) => [id, recorded, replayed]), [
      ['SCAN-2', { decision: 'fix', leave: null }, { decision: 'leave', leave: 'settled' }],
      ['SWEEP-1', { decision: 'leave', leave: 'outside-change-not-regression' }, { decision: 'ask', leave: null }],
    ]);
    assert.deepEqual([facts.spend!.workers, facts.spend!.costUsd, facts.attempts[0]!.costUsd, typeof facts.attempts[0]!.inputTokens], [1, null, null, 'number']);
    const comparison = read(output, comparisonFileName).split('\n');
    for (const line of [
      '- Finding 2 (SCAN-2), minor, effect none: `fix` to `leave` as `settled`.',
      '- Finding 3 (SWEEP-1), minor, effect not read: `leave` as `outside-change-not-regression` to `ask`.',
      '| USD | 0.25 | not reported |',
    ]) assert.ok(comparison.includes(line), `${line}\n\n${comparison.join('\n')}`);
  });

  it('says in the facts, the comparison and the log that a changed role prompt is not the recorded one', async () => {
    const roles = newDirectory('roles');
    cpSync(box.rolesRoot, roles, { recursive: true });
    appendFileSync(join(roles, 'fragments', 'decider-rubric.md'), '\nOne more sentence of the rubric.\n');
    box.script({ decider: { output: recordedAnswer } });
    const output = newDirectory('other-roles');
    const lines: string[] = [];

    await replay({ output, rolesRoot: roles, log: (line) => lines.push(line) });

    assert.deepEqual(factsOf(output).sameAsRecorded, { rolePrompt: false, task: true, scopeBlock: true });
    assert.match(read(output, comparisonFileName), /^The role prompt of the replay is not the recorded one, its task, .*, is the recorded one, and its scope block, .*, is the recorded one, apart from the paths\.$/m);
    assert.ok(lines.includes(`the role prompt of ${roles} is not the one the recorded worker was sent, the task with its findings is the same, and the scope block, its paths aside, is the same`), lines.join('\n'));
  });

  it('says that the task or the scope block is not the recorded one when the recorded one has one more paragraph at its start or its end', async () => {
    const rows = recordedRows();
    const decider = rows.find((row) => row.kind === 'worker.launched' && (JSON.parse(row.payload) as WorkerLaunch).label!.startsWith('decider '))!;
    const launch = JSON.parse(decider.payload) as WorkerLaunch;
    const recordedPrompt = box.checkpoint.evidence.read(launch.prompt).toString('utf8');
    const paragraph = 'One more paragraph that an older engine wrote.';
    const phaseLine = '\nPhase: decision\n\n';
    const scopeHeading = '\n\n## Scope\n\nRepository: ';
    const closing = `\n\n${closingSentence}\n`;
    for (const [name, anchor, longer, same] of [
      ['task-start', phaseLine, `${phaseLine}${paragraph}\n\n`, { task: false, scopeBlock: true }],
      ['task-end', scopeHeading, `\n\n${paragraph}${scopeHeading}`, { task: false, scopeBlock: true }],
      ['block-end', closing, `\n\n${paragraph}${closing}`, { task: true, scopeBlock: false }],
    ] as const) {
      assert.equal(recordedPrompt.split(anchor).length, 2, `${name}: the prompt has the anchor once`);
      const prompt = box.checkpoint.evidence.put(Buffer.from(recordedPrompt.replace(anchor, () => longer)));
      const output = newDirectory(name);
      await replay({ checkpoint: checkpointOf(rows.map((row) => (row === decider ? { ...row, payload: JSON.stringify({ ...launch, prompt }) } : row))), output, printTask: true });
      assert.deepEqual(factsOf(output).sameAsRecorded, { rolePrompt: true, ...same }, name);
    }
  });

  it('says that the recorded decider was told of a refusal, and compares the task with the one of the decider before it', async () => {
    const refused = new ReviewSandbox();
    try {
      // The check refuses a superseded finding that names itself.
      refused.script({ ...reviewScript, decider: [{ output: deciderAnswer([{ decision: 'leave', reason: 'superseded', supersededBy: 0 }, {}, {}]), costUsd: 0.5 }, { output: deciderAnswer([{}, {}, {}]), costUsd: 0.25 }] });
      reportText(await refused.review('claude'));
      const output = newDirectory('told');

      await replay({ checkpoint: refused.checkpoint.root, run: refused.run().id, tree: refused.repo, rolesRoot: refused.rolesRoot, output, printTask: true });

      const { recorded, sameAsRecorded } = factsOf(output);
      assert.deepEqual([recorded.toldOfRefusal, recorded.spend!.workers, recorded.spend!.costUsd, recorded.decisions!.decisions], [true, 2, 0.75, { fix: 3, leave: 0, ask: 0 }]);
      assert.deepEqual(sameAsRecorded, { rolePrompt: true, task: true, scopeBlock: true });
    } finally {
      refused.close();
    }
  });

  it('replays a run whose recorded decider prompt, or a file that only its comparison reads, cannot be read, and says why the prompts are not compared', async () => {
    const rows = recordedRows();
    const decider = rows.find((row) => row.kind === 'worker.launched' && (JSON.parse(row.payload) as WorkerLaunch).label!.startsWith('decider '))!;
    const launch = JSON.parse(decider.payload) as WorkerLaunch;
    const body = box.run().scope!.pullRequest!.body!;
    const without = (sha256: string) => (): string => {
      const root = checkpointOf(rows);
      rmSync(join(root, evidenceDirectoryName, sha256));
      return root;
    };
    box.script({ decider: { output: recordedAnswer } });
    for (const [name, rootOf, reason] of [
      ['no-prompt', without(launch.prompt.sha256), `Evidence is missing: ${launch.prompt.sha256}`],
      ['no-pull-request-body', without(body.sha256), `Evidence is missing: ${body.sha256}`],
      ['no-task-section', () => checkpointOf(rows.map((row) => (row === decider ? { ...row, payload: JSON.stringify({ ...launch, prompt: box.checkpoint.evidence.put('A prompt with no task.') }) } : row))), 'The recorded prompt has no task section, so its role prompt cannot be told from its task'],
    ] as const) {
      const root = rootOf();
      for (const printTask of [true, false]) {
        const output = newDirectory(name);
        const lines: string[] = [];

        const outcome = await replay({ checkpoint: root, output, printTask, log: (line) => lines.push(line) });

        const { recorded, sameAsRecorded, comparison } = factsOf(output);
        assert.deepEqual([sameAsRecorded, recorded.toldOfRefusal, recorded.promptNotCompared, recorded.decisions!.decisions], [null, null, reason, { fix: 2, leave: 1, ask: 0 }], name);
        assert.ok(lines.includes(`it is not known whether the role prompt of ${box.rolesRoot}, the task and the scope block are the ones the recorded worker was sent, since its prompt could not be compared: ${reason}`), lines.join('\n'));
        assert.ok(!lines.some((line) => line.includes('the one the recorded worker was sent')), lines.join('\n'));
        assert.equal(comparison?.same, printTask ? undefined : 3, 'the decisions are still compared');
        if (printTask) continue;
        const written = readFileSync(outcome.comparison!, 'utf8');
        assert.ok(written.includes(`\nIt is not known whether the role prompt, the task and the scope block of the replay are the recorded ones, since the recorded prompt could not be compared: ${reason}.\nFor the same reason it is not known whether the worker that gave the recorded decisions was told what the check refused an earlier answer for.\n`), written);
        assert.doesNotMatch(written, /not the recorded one|later worker/);
      }
    }
  });

  it('stops when a file that the prompt of the replay itself needs cannot be read', async () => {
    const root = checkpointOf(recordedRows());
    const { patch } = box.run().scope!;
    rmSync(join(root, evidenceDirectoryName, patch.sha256));
    const output = newDirectory('no-patch');
    await assert.rejects(replay({ checkpoint: root, output, printTask: true }), { name: 'EvidenceError', message: `Evidence is missing: ${patch.sha256}` });
    assert.ok(!existsSync(output));
  });

  it('replays a run that recorded no decisions, and compares nothing', async () => {
    const rows = recordedRows();
    const root = checkpointOf(rows.slice(0, rows.findIndex((row) => row.kind === 'decisions.recorded')));
    box.script({ decider: { output: recordedAnswer } });
    const output = newDirectory('no-decisions');
    const lines: string[] = [];

    const outcome = await replay({ checkpoint: root, output, log: (line) => lines.push(line) });

    assert.deepEqual([outcome.attempts.map((attempt) => attempt.outcome), outcome.comparison], [['accepted'], null]);
    const facts = factsOf(output);
    assert.deepEqual([facts.recorded.decisions, facts.recorded.noDecisions, facts.comparison, facts.replayed!.decisions], [null, `Run ${runId} recorded no decisions`, null, { fix: 2, leave: 1, ask: 0 }]);
    assert.ok(lines.includes(`no recorded decisions are compared: Run ${runId} recorded no decisions`), lines.join('\n'));
    assert.ok(!existsSync(join(output, comparisonFileName)));
  });

  it('is what scripts/replay-decider.ts runs, which names each file it wrote and exits 1 when no answer was accepted', () => {
    const scratch = newDirectory('script-scratch');
    mkdirSync(scratch);
    const run = (script: Script, output: string, ...more: string[]) => {
      box.script(script);
      const flags = ['--checkpoint', box.checkpoint.root, '--run', runId, '--tree', box.repo, '--output', output, '--runtime', 'claude', '--executable', process.execPath, '--executable-arg', fakeClaude, '--roles', box.rolesRoot, ...more];
      return spawnSync(process.execPath, [replayScript, ...flags], { encoding: 'utf8', env: { ...baseEnvironment, FAKE_SCRIPT: box.scriptFile, TEMP: scratch, TMP: scratch, TMPDIR: scratch } });
    };
    const output = newDirectory('script');
    const answered = run({ decider: { output: recordedAnswer } }, output, '--model', 'named-model', '--effort', 'low');
    assert.equal(answered.status, 0, `${answered.stdout}\n${answered.stderr}`);
    for (const [name, file] of [['decisions', decisionsFileName], ['review', reviewFileName], ['comparison', comparisonFileName], ['facts', factsFileName]] as const) assert.ok(answered.stdout.includes(`${name}: ${join(output, file)}`), answered.stdout);
    assert.deepEqual([factsOf(output).model, factsOf(output).effort], ['named-model', 'low']);
    assert.equal(run({ decider: { exit: 1 } }, newDirectory('script')).status, 1);
    const printed = newDirectory('script');
    const task = run({}, printed, '--print-task');
    assert.equal(task.status, 0, `${task.stdout}\n${task.stderr}`);
    assert.ok(task.stdout.endsWith(`facts: ${join(printed, factsFileName)}\n`), task.stdout);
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

  it('refuses a checkpoint that holds the ledger alone, and makes no directory in it', async () => {
    const root = checkpointOf(recordedRows());
    rmSync(join(root, evidenceDirectoryName), { recursive: true });
    const output = newDirectory('ledger-alone');
    await assert.rejects(replay({ checkpoint: root, output, printTask: true }), { name: 'ReplayRefusedError', message: `${root} holds no directory artifacts, so the files that run ${runId} froze cannot be read; give the whole checkpoint directory of the run, not its ledger alone` });
    assert.deepEqual(readdirSync(root), [ledgerFileName]);
    assert.ok(!existsSync(output));
  });

  it('refuses an output directory inside the recorded checkpoint, or the checkpoint itself, and writes nothing there', async () => {
    const root = checkpointOf(recordedRows());
    const before = directoryContents(root);
    const inside = join(root, 'replays', 'out');
    for (const printTask of [true, false]) {
      await assert.rejects(replay({ checkpoint: root, output: inside, printTask }), { name: 'ReplayRefusedError', message: `The output directory ${inside} is inside the recorded checkpoint ${root}, which a replay only reads; give it an output directory outside the checkpoint` });
    }
    await assert.rejects(replay({ checkpoint: root, output: root, printTask: true }), ReplayRefusedError);
    assert.ok(!existsSync(join(root, 'replays')), 'no directory is made in the recorded checkpoint');
    assert.deepEqual(directoryContents(root), before);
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
