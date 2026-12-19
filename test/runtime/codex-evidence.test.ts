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
function decode(items: Record<string, unknown>[], stderr = '', rawExit?: string) {
  const events = [
    { type: 'thread.started', thread_id: thread },
    ...items.map((item) => ({ type: 'item.completed', item })),
    { type: 'item.completed', item: { id: 'answer', type: 'agent_message', text: message } },
    { type: 'turn.completed' },
  ];
  return codexAdapter.decode(invocation(), plan(), textOutputs(events.map((event) => JSON.stringify(event).replaceAll('"exit_code":"raw"', `"exit_code":${rawExit ?? 'null'}`)).join('\n'), stderr, message));
}
const command = (exit_code: number | null, status = 'completed', output = 'executed') => ({
  id: 'command', type: 'command_execution', command: 'node probe.mjs', exit_code, status, aggregated_output: output,
});

describe('Codex execution evidence', () => {
  it('bounds refusal serialization and keeps escaped command excerpts readable', (context) => {
    const stringify = JSON.stringify;
    let longest = 0;
    context.mock.method(JSON, 'stringify', (value: unknown) => {
      if (typeof value === 'string') longest = Math.max(longest, value.length);
      return stringify(value);
    });
    for (const text of ['', 'echo "hello"\n', 'x'.repeat(20 * 1024 * 1024), '\u0000"\\'.repeat(1000)]) {
      const decoded = decode([{ ...command(null, 'failed'), command: text }]);
      assert.equal(decoded.result.kind, 'failed');
      if (decoded.result.kind !== 'failed') return;
      assert.ok(longest <= 500, `serialized ${longest} command characters`);
      const detail = decoded.result.error.split('shell: ')[1]!;
      assert.ok(detail.length <= 500);
      const match = /^the command ("(?:\\.|[^"\\])*")(\.\.\.)? failed with no exit code$/.exec(detail);
      assert.ok(match, detail);
      const excerpt = JSON.parse(match[1]!) as string;
      assert.ok(text.startsWith(excerpt));
      assert.equal(match[2] === '...', excerpt.length < text.length);
    }
  });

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

describe('Codex duplicate listing fields', () => {
  for (const [tool, field, other] of [
    ['list_mcp_resources', 'resources', 'resourceTemplates'],
    ['list_mcp_resource_templates', 'resourceTemplates', 'resources'],
  ] as const) {
    const listing = (text: string) => decode([{
      id: 'listing', type: 'mcp_tool_call', server: 'codex', tool, status: 'completed',
      result: { content: [{ type: 'text', text }] },
    }]).result;
    it(`rejects duplicate recognized keys of ${tool} in either order and escaped spellings`, () => {
      for (const key of [field, other]) {
        for (const values of [['[{"server":"docs"}]', '[]'], ['[]', '[{"server":"docs"}]'], ['[]', '[]']]) {
          for (const spelling of [key, `\\u0072${key.slice(1)}`]) {
            const prefix = key === other ? `"${field}":[],` : '';
            assert.deepEqual(listing(`{${prefix}"${key}":${values[0]},"${spelling}":${values[1]}}`), {
              kind: 'failed', error: 'Codex listed MCP resources in a reply that is not a list (item listing)',
            });
          }
        }
      }
    });
    it(`keeps ancillary fields and nested keys separate for ${tool}`, () => {
      assert.deepEqual(listing(JSON.stringify({ [field]: [], nested: { [field]: [] }, text: `"${field}":[{}]` })), answered);
      assert.deepEqual(listing(`{"${field}":[],"nested":[{"${field}":[]}],"metadata":1,"metadata":2}`), answered);
    });
  }
});

describe('Codex exit codes', () => {
  it('rejects raw numeric overflow and fractional exit codes without recording them', () => {
    for (const rawExit of ['1e400', '-1e400', '0.5']) {
      for (const status of ['completed', 'failed']) {
        for (const prior of [[], [command(0)]]) {
          const decoded = decode([...prior, { ...command(null, status), exit_code: 'raw' }], '', rawExit);
          assert.equal(decoded.result.kind, 'failed', `${rawExit} ${status}`);
          if (decoded.result.kind === 'failed') assert.match(decoded.result.error, /invalid exit code/);
          assert.equal(decoded.runs!.length, prior.length);
          const refused = decode([command(null, 'failed'), { ...command(null, status), exit_code: 'raw' }], '', rawExit);
          assert.equal(refused.result.kind, 'failed');
          assert.deepEqual(refused.runs, []);
        }
      }
    }
  });
  it('accepts finite integer exits without a platform-specific range', () => {
    for (const exit of [0, 1, -1, 256, 4294967295]) {
      const decoded = decode([command(null, 'failed'), command(exit, exit === 0 ? 'completed' : 'failed')]);
      assert.deepEqual(decoded.result, answered);
      assert.deepEqual(decoded.runs!.map((run) => run.exitCode), [exit]);
    }
  });
});
