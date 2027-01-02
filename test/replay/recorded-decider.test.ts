// What a replay of the decider reads of the recorded decider: which launch
// it is, what the deciders of the run spent, and whether it was told of a
// refusal, for runs whose decision phase did not go in one pass.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { WorkerLaunch } from '../../src/checkpoint/events.ts';
import type { EventRow } from '../../src/checkpoint/ledger.ts';
import { factsFileName, replayDecider, type DeciderReplayFacts, type DeciderReplayOptions, type DeciderReplayOutcome } from '../../src/replay/decider.ts';
import { parseUnitLabel } from '../../src/review/labels.ts';
import { namesRefusal } from '../../src/review/tasks.ts';
import { deciderAnswer, type Script } from '../helpers/fake-runtime.ts';
import { found, noLeads, fixtureAccount, reviewScript } from '../helpers/fix-pass-fixture.ts';
import { baseEnvironment, fakeClaude } from '../helpers/launcher.ts';
import { writeRecordedCheckpoint } from '../helpers/recorded-checkpoint.ts';
import { reportText, ReviewSandbox } from '../helpers/review-sandbox.ts';

/** The deciders that the run of `box` launched, in order. */
const decidersOf = (box: ReviewSandbox): WorkerLaunch[] => Object.values(box.run().workers).map((worker) => worker.launch).filter(({ label }) => parseUnitLabel(label)?.role === 'decider');

/** Replay the decider of the run of `box` through the fake Claude, with the options given over the usual ones. */
async function replayOf(box: ReviewSandbox, change: Partial<DeciderReplayOptions> = {}): Promise<{ readonly outcome: DeciderReplayOutcome; readonly facts: DeciderReplayFacts; readonly lines: readonly string[] }> {
  const output = join(box.directory, 'replay');
  const lines: string[] = [];
  const outcome = await replayDecider({
    checkpoint: box.checkpoint.root,
    run: box.run().id,
    tree: box.repo,
    output,
    runtime: 'claude',
    executable: process.execPath,
    executableArgs: [fakeClaude],
    rolesRoot: box.rolesRoot,
    engine: '0.0.0-test',
    log: (line) => lines.push(line),
    environment: { ...baseEnvironment, FAKE_SCRIPT: box.scriptFile },
    scratchRoot: box.scratchRoot,
    ...change,
  });
  return { outcome, facts: JSON.parse(readFileSync(join(change.output ?? output, factsFileName), 'utf8')) as DeciderReplayFacts, lines };
}

/** A closed checkpoint in the sandbox that holds the run of `box` as `rows` gives it, with its blobs. */
function checkpointOf(box: ReviewSandbox, rows: readonly EventRow[]): string {
  const root = join(box.directory, 'recorded-checkpoint');
  writeRecordedCheckpoint(root, rows, box.checkpoint.root);
  return root;
}

/** A review whose deciders the check refuses, since a superseded finding names itself, each at a cost of 0.5 USD; two of them block the decision phase. */
const blockingScript: Script = { ...reviewScript, decider: { output: deciderAnswer([{ decision: 'leave', reason: 'superseded', supersededBy: 0 }, {}, {}]), costUsd: 0.5 } };

/** Run the review of `blockingScript` twice, so its decision phase is blocked, run again and blocked again. */
async function blockTwice(box: ReviewSandbox): Promise<void> {
  box.script(blockingScript);
  for (const entry of ['first', 'second']) {
    const outcome = await box.review('claude');
    assert.ok(outcome.kind === 'blocked' && outcome.blocker.phase === 'decision', `${entry}: ${JSON.stringify(outcome)}`);
  }
}

/** The recorded worker of the facts, the number of workers that its spend counts, and their cost. */
const countedOf = ({ recorded }: DeciderReplayFacts): unknown[] => [recorded.workerId, recorded.spend!.workers, recorded.spend!.costUsd];

describe('the recorded decider of a replay', { timeout: 600_000 }, () => {
  it('was told of no refusal when only the text of a finding quotes the section on one', async (t) => {
    const box = ReviewSandbox.forTest(t);
    const quote = 'The next task ends with this section:\n\n### What failed in the earlier answer\n\nThe engine refused an earlier answer to this task for these faults. Give your whole answer again.';
    const script: Script = { ...reviewScript, triage: { output: { candidates: [{ ...found('src/a.ts', 2, 'text is dereferenced when null'), detail: quote }, found('src/b.ts', 1, 'b calls parse without importing it')], leads: noLeads, change: fixtureAccount } } };
    box.script(script);
    reportText(await box.review('claude'));
    const [decider, ...others] = decidersOf(box);
    assert.deepEqual(others, []);
    assert.ok(namesRefusal(box.checkpoint.evidence.read(decider!.prompt).toString('utf8')), 'the prompt of the one decider seems to name a refusal');

    const { outcome, facts } = await replayOf(box);

    assert.deepEqual([facts.recorded.workerId, facts.recorded.toldOfRefusal], [decider!.workerId, false]);
    assert.deepEqual(facts.sameAsRecorded, { rolePrompt: true, task: true, scopeBlock: true });
    assert.doesNotMatch(readFileSync(outcome.comparison!, 'utf8'), /later worker/);
  });

  it('is the last one of a run whose decision phase was blocked, run again and blocked again, with the spend of them all', async (t) => {
    const box = ReviewSandbox.forTest(t);
    await blockTwice(box);
    const deciders = decidersOf(box);
    assert.equal(deciders.length, 4);

    const { facts } = await replayOf(box, { printTask: true });

    assert.deepEqual(countedOf(facts), [deciders[3]!.workerId, 4, 2]);
    assert.deepEqual([facts.recorded.decisions, facts.recorded.noDecisions], [null, `Run ${box.run().id} recorded no decisions`]);
    assert.deepEqual(facts.sameAsRecorded, { rolePrompt: true, task: true, scopeBlock: true });
  });

  it('is the last one before decisions that this engine cannot read, which follow a blocked decision phase', async (t) => {
    const box = ReviewSandbox.forTest(t);
    await blockTwice(box);
    box.script({ ...reviewScript, decider: { output: deciderAnswer([{}, {}, {}]), costUsd: 0.25 } });
    reportText(await box.review('claude'));
    const deciders = decidersOf(box);
    assert.equal(deciders.length, 5);
    const rows = box.checkpoint.ledger.events(box.run().id).map((row) => (row.kind === 'decisions.recorded' ? { ...row, payload: JSON.stringify({ ...JSON.parse(row.payload), decisions: [{ id: 'SCAN-1' }] }) } : row));

    const { facts } = await replayOf(box, { checkpoint: checkpointOf(box, rows), printTask: true });

    assert.deepEqual(countedOf(facts), [deciders[4]!.workerId, 5, 2.25]);
    assert.equal(facts.recorded.decisions, null);
    assert.match(facts.recorded.noDecisions!, /^Event \d+ \(decisions\.recorded@\d+\) has a payload its schema rejects/);
    assert.doesNotMatch(facts.recorded.noDecisions!, /are counted/);
  });

  it('is read up to the first end of the decision phase when this engine cannot read what follows, and the reason says so', async (t) => {
    const box = ReviewSandbox.forTest(t);
    await blockTwice(box);
    const [, second] = decidersOf(box);
    const rows = box.checkpoint.ledger.events(box.run().id);
    const end = rows.findIndex(({ kind, payload }) => kind === 'phase.finished' && (JSON.parse(payload) as { phase: string }).phase === 'decision');
    const unknown = rows.map((row, index) => (index === end + 1 ? { ...row, version: 99 } : row));

    const { facts } = await replayOf(box, { checkpoint: checkpointOf(box, unknown), printTask: true });

    assert.deepEqual(countedOf(facts), [second!.workerId, 2, 1]);
    const { noDecisions } = facts.recorded!;
    assert.ok(noDecisions!.startsWith(`Run ${box.run().id} recorded no decisions. Run ${box.run().id} holds ${rows[end + 1]!.kind}@99 at sequence `), noDecisions!);
    assert.ok(noDecisions!.endsWith(', after its decision phase first finished, which this engine cannot read. Only the deciders launched before the decision phase first finished are counted'), noDecisions!);
  });

  it('gives one reason for an event before the decisions that this engine cannot read, which hides them and the later deciders', async (t) => {
    const box = ReviewSandbox.forTest(t);
    await blockTwice(box);
    const [, second] = decidersOf(box);
    box.script(reviewScript);
    reportText(await box.review('claude'));
    const rows = box.checkpoint.ledger.events(box.run().id);
    const end = rows.findIndex(({ kind, payload }) => kind === 'phase.finished' && (JSON.parse(payload) as { phase: string }).phase === 'decision');
    const unknown = rows.map((row, index) => (index === end + 1 ? { ...row, version: 99 } : row));

    const { facts } = await replayOf(box, { checkpoint: checkpointOf(box, unknown), printTask: true });

    assert.deepEqual(countedOf(facts), [second!.workerId, 2, 1]);
    const [refusal, counted, ...others] = facts.recorded.noDecisions!.split('. ');
    assert.ok(refusal!.startsWith(`Run ${box.run().id} holds ${rows[end + 1]!.kind}@99 at sequence `) && refusal!.endsWith(', before or at its decisions, which this engine cannot read'), refusal!);
    assert.deepEqual([counted, others], ['Only the deciders launched before the decision phase first finished are counted', []]);
  });

  it('gives the replay its settings when it was launched only after the decision phase was blocked', async (t) => {
    const box = ReviewSandbox.forTest(t);
    // The cost of merge-rank meets the run budget before any decider, and a higher budget resumes the run with the model that it pinned.
    box.script({ ...reviewScript, 'merge-rank': { costUsd: 1000 } });
    const blocked = await box.review('claude', { flags: { budgetUsd: 500, strongModel: 'pinned-model' } });
    assert.ok(blocked.kind === 'blocked' && blocked.blocker.phase === 'decision' && blocked.blocker.code === 'budget', JSON.stringify(blocked));
    assert.deepEqual(decidersOf(box), []);
    reportText(await box.review('claude', { flags: { budgetUsd: 5000 } }));
    assert.deepEqual(decidersOf(box).map(({ model }) => model), ['pinned-model']);

    const { facts, lines } = await replayOf(box);

    assert.deepEqual([facts.model, facts.settingsFrom, facts.recorded.model], ['pinned-model', 'recorded', 'pinned-model']);
    assert.match(facts.roleNote!, /of the recorded decider's launch\.$/);
    assert.ok(lines.some((line) => line.endsWith(` on claude pinned-model at effort ${facts.effort}, as the run's decider ran`)), lines.join('\n'));
  });

  it('has null fields and the reason why nothing is compared for a run that launched no decider', async (t) => {
    const box = ReviewSandbox.forTest(t);
    box.script(reviewScript);
    reportText(await box.review('claude'));
    const rows = box.checkpoint.ledger.events(box.run().id);
    const start = rows.findIndex(({ kind, payload }) => kind === 'phase.started' && (JSON.parse(payload) as { phase: string }).phase === 'decision');
    const checkpoint = checkpointOf(box, rows.slice(0, start + 1));
    const reason = `Run ${box.run().id} recorded no decisions`;
    for (const printTask of [true, false]) {
      const { outcome, facts, lines } = await replayOf(box, { checkpoint, printTask, output: join(box.directory, `replay-${String(printTask)}`) });

      assert.deepEqual(facts.recorded, { workerId: null, runtime: null, model: null, effort: null, toldOfRefusal: false, promptNotCompared: null, spend: null, decisions: null, noDecisions: reason });
      assert.deepEqual([facts.sameAsRecorded, facts.comparison, facts.settingsFrom, outcome.comparison], [null, null, 'policy', null]);
      assert.deepEqual([facts.accepted, facts.replayed?.decisions], printTask ? [false, undefined] : [true, { fix: 2, leave: 1, ask: 0 }]);
      assert.ok(lines.includes(`no recorded decisions are compared: ${reason}`), lines.join('\n'));
    }
  });

  it('is the last one, with no decisions, when the recorded decisions name a worker that is none of them', async (t) => {
    const box = ReviewSandbox.forTest(t);
    box.script(reviewScript);
    reportText(await box.review('claude'));
    const other = '00000000-0000-4000-8000-000000000000';
    const rows = box.checkpoint.ledger.events(box.run().id).map((row) => (row.kind === 'decisions.recorded' ? { ...row, payload: JSON.stringify({ ...JSON.parse(row.payload), workerId: other }) } : row));

    const { facts } = await replayOf(box, { checkpoint: checkpointOf(box, rows), printTask: true });

    assert.deepEqual([facts.recorded.workerId, facts.recorded.decisions, facts.recorded.noDecisions], [decidersOf(box)[0]!.workerId, null, `Run ${box.run().id} recorded decisions of worker ${other}, which is none of its deciders`]);
  });
});
