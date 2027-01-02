// What a replay of the decider reads of the recorded decider: which launch
// it is, what the deciders of the run spent, and whether it was told of a
// refusal, for runs whose decision phase did not go in one pass.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { WorkerLaunch } from '../../src/checkpoint/events.ts';
import { factsFileName, replayDecider, type DeciderReplayFacts, type DeciderReplayOptions, type DeciderReplayOutcome } from '../../src/replay/decider.ts';
import { parseUnitLabel } from '../../src/review/labels.ts';
import { namesRefusal } from '../../src/review/tasks.ts';
import type { Script } from '../helpers/fake-runtime.ts';
import { found, noLeads, fixtureAccount, reviewScript } from '../helpers/fix-pass-fixture.ts';
import { baseEnvironment, fakeClaude } from '../helpers/launcher.ts';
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

    assert.deepEqual([facts.recorded!.workerId, facts.recorded!.toldOfRefusal], [decider!.workerId, false]);
    assert.deepEqual(facts.sameAsRecorded, { rolePrompt: true, task: true, scopeBlock: true });
    assert.doesNotMatch(readFileSync(outcome.comparison!, 'utf8'), /later worker/);
  });
});
