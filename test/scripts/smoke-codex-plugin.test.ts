import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { it, type TestContext } from 'node:test';
import { pathToFileURL } from 'node:url';
import { fakeSpawn } from '../fixtures/smoke-codex-preload.ts';

const checkout = resolve(import.meta.dirname, '../..');
const script = join(checkout, 'scripts/smoke-codex-plugin.ts');

function temporaryDirectory(t: TestContext): string {
  const directory = mkdtempSync(join(tmpdir(), 'smoke-test-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

let invocation = 0;
async function smoke(temporary: string, upgrade = 'complete') {
  const originalSpawn = childProcess.spawnSync;
  const originalLog = console.log;
  const environment = { ...process.env };
  const argv = process.argv;
  const exitCode = process.exitCode;
  const lines: string[] = [];
  try {
    Object.assign(process.env, { TMPDIR: temporary, TMP: temporary, TEMP: temporary, SMOKE_TEST_UPGRADE: upgrade });
    process.argv = [process.execPath, script];
    childProcess.spawnSync = fakeSpawn as typeof childProcess.spawnSync;
    syncBuiltinESMExports();
    console.log = (...values: unknown[]) => { lines.push(values.map(String).join(' ')); };
    await import(`${pathToFileURL(script).href}?test=${invocation++}`);
    return { status: process.exitCode, stdout: lines.join('\n'), stderr: '' };
  } finally {
    childProcess.spawnSync = originalSpawn;
    syncBuiltinESMExports();
    console.log = originalLog;
    for (const key of Object.keys(process.env)) if (!(key in environment)) delete process.env[key];
    Object.assign(process.env, environment);
    process.argv = argv;
    process.exitCode = exitCode;
  }
}

it('accepts an upgrade that replaces the installed tree', async (t) => {
  const result = await smoke(temporaryDirectory(t));
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /ok {3}control/);
});

it('rejects a snapshot-only upgrade before listing can repair the cache', async (t) => {
  const result = await smoke(temporaryDirectory(t), 'snapshot-only');
  assert.equal(result.status, 1, 'snapshot-only upgrade must fail even when listing repairs it');
  assert.match(result.stdout, /FAIL upgrade.*cache holds only/);
});
