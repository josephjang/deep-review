import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';
import { z } from 'zod';
import { type LaunchPlan } from '../../src/runtime/adapter.ts';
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
function listing(tool: string, result: unknown, status = 'completed') {
  const item = { id: 'listing', type: 'mcp_tool_call', server: 'codex', tool, status, result };
  const events = [
    { type: 'thread.started', thread_id: thread },
    { type: 'turn.started' },
    { type: 'item.started', item: { ...item, status: 'in_progress', result: null } },
    { type: 'item.completed', item },
    { type: 'item.completed', item: { id: 'answer', type: 'agent_message', text: message } },
    { type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1 } },
  ];
  return codexAdapter.decode(invocation(), plan(), textOutputs(events.map((event) => JSON.stringify(event)).join('\n') + '\n', '', message)).result;
}
const text = (reply: unknown) => ({ type: 'text', text: JSON.stringify(reply) });
describe('Codex listing contract', () => {
  for (const [tool, field, other] of [
    ['list_mcp_resources', 'resources', 'resourceTemplates'],
    ['list_mcp_resource_templates', 'resourceTemplates', 'resources'],
  ] as const) {
    it(`requires ${field} in every representation of ${tool}`, () => {
      const empty = { [field]: [] };
      const wrong = { [other]: [] };
      assert.deepEqual(listing(tool, { content: [text(empty)], structured_content: empty }), answered);
      for (const result of [
        { content: [text(wrong)] },
        { content: [], structured_content: wrong },
        { content: [text(wrong)], structured_content: empty },
        { content: [text(empty)], structured_content: wrong },
      ]) {
        assert.deepEqual(listing(tool, result), {
          kind: 'failed', error: 'Codex listed MCP resources in a reply that is not a list (item listing)',
        });
      }
    });
    it(`checks every multipart reply of ${tool} before reporting servers`, () => {
      const named = (server: string) => ({ [field]: [{ server }] });
      assert.deepEqual(listing(tool, {
        structured_content: named('zebra'),
        content: [text(named('beta')), text(named('alpha')), text(named('beta'))],
      }), { kind: 'failed', error: 'Codex listed MCP resources of alpha, beta, zebra, which the worker is not given' });
      for (const malformed of [text({ [field]: null }), { type: 'text', text: '{' }, { type: 'image' }]) {
        assert.deepEqual(listing(tool, {
          structured_content: named('zebra'), content: [text(named('alpha')), malformed],
        }), { kind: 'failed', error: 'Codex listed MCP resources in a reply that is not a list (item listing)' });
      }
      assert.deepEqual(listing(tool, {
        structured_content: { [field]: [] }, content: Array.from({ length: 32 }, () => text({ [field]: [], metadata: 'ignored' })),
      }), answered);
    });
    it(`checks additional recognized fields of ${tool}`, () => {
      assert.deepEqual(listing(tool, { content: [text({ [field]: [], [other]: [] })] }), answered);
      assert.deepEqual(listing(tool, { content: [text({ [field]: [], [other]: [{ server: 'docs' }] })] }), {
        kind: 'failed', error: 'Codex listed MCP resources of docs, which the worker is not given',
      });
      assert.deepEqual(listing(tool, { content: [text({ [field]: [], [other]: null })] }), {
        kind: 'failed', error: 'Codex listed MCP resources in a reply that is not a list (item listing)',
      });
    });
  }
});
