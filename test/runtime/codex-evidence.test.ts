import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';
import { z } from 'zod';
import { type LaunchPlan } from '../../src/runtime/adapter.ts';
import { checkCitedVerdicts, validationRun } from '../../src/review/cited-runs.ts';
import { codexAdapter } from '../../src/runtime/codex.ts';
import { compileOutputSchema, parseInvocation, type Invocation, type InvocationInput } from '../../src/runtime/contract.ts';
import { textOutputs } from '../helpers/outputs.ts';

const thread = '0199a3c4-5d6e-7f80-9a1b-2c3d4e5f6a7b';
const schema = z.strictObject({ answer: z.string() });
const compiled = compileOutputSchema(schema);
const schemaFile = resolve('/checkpoint/io/w/schema.json');
const finalMessageFile = resolve('/checkpoint/io/w/final-message');

const invocation = (change: Partial<InvocationInput> = {}): Invocation =>
  parseInvocation({
    runtime: 'codex',
    executable: resolve('/bin/codex'),
    model: 'gpt-5.5',
    effort: 'high',
    access: 'read-only',
    shell: true,
    prompt: 'p',
    outputSchema: schema,
    timeoutMs: 60_000,
    ...change,
  });

const plan = (change: Partial<LaunchPlan> = {}): LaunchPlan => ({
  sessionId: null,
  resume: null,
  scratch: null,
  shared: null,
  schema: compiled,
  schemaFile,
  finalMessageFile,
  platform: 'linux',
  environment: {},
  ...change,
});


const message = '{"answer":"ok"}';
const answered = { kind: 'answer', value: { answer: 'ok' } };
function decode(items: Record<string, unknown>[], stderr = '') {
  const events = [
    { type: 'thread.started', thread_id: thread },
    ...items.map((item) => ({ type: 'item.completed', item })),
    { type: 'item.completed', item: { id: 'answer', type: 'agent_message', text: message } },
    { type: 'turn.completed' },
  ];
  return codexAdapter.decode(invocation(), plan(), textOutputs(events.map((event) => JSON.stringify(event)).join('\n'), stderr, message));
}
const command = (exit_code: number | null, status = 'completed', output = 'executed') => ({
  id: 'command', type: 'command_execution', command: 'node probe.mjs', exit_code, status, aggregated_output: output,
});

describe('Codex execution evidence', () => {
  it('excludes refusals from verifier and fixer citations while preserving completed commands without exit codes', () => {
    const refused = command(null, 'failed', 'Rejected: policy');
    const decoded = decode([command(0), refused, command(null, 'completed', 'code unavailable')]);
    assert.deepEqual(decoded.result, answered);
    const runs = decoded.runs!;
    const citation = { command: 'node probe.mjs', printed: ['Rejected: policy'], probe: null };
    assert.throws(() => checkCitedVerdicts([{ index: 0, runs: [citation] }], runs, null, { put: () => { throw new Error('unexpected freeze'); } }), /record of its shell runs does not hold/);
    assert.equal(validationRun(runs, citation, null, { put: () => { throw new Error('unexpected freeze'); } }, () => {}).found, null);
    assert.deepEqual(runs.map((run) => run.exitCode), [0, null]);
    assert.equal(checkCitedVerdicts([{ index: 0, runs: [{ ...citation, printed: ['code unavailable'] }] }], runs, null, { put: () => { throw new Error('unexpected freeze'); } })[0]![0]!.exitCode, null);
    const alone = decode([refused]);
    assert.equal(alone.result.kind, 'failed');
    assert.deepEqual(alone.runs, []);
    if (alone.result.kind === 'failed') assert.match(alone.result.error, /failed with no exit code/);
  });
});
