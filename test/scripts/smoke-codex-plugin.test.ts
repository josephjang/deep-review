import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import fs, { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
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
async function smoke(temporary: string, upgrade = 'complete', fixtureRoot = temporary, executable = 'codex', beforeCommand?: (args: string[], options: Parameters<typeof fakeSpawn>[2]) => void, invocationDirectory = process.cwd()) {
  const originalSpawn = childProcess.spawnSync;
  const originalExec = childProcess.execFileSync;
  const originalExists = fs.existsSync;
  const canonicalRoot = realpathSync(fixtureRoot);
  const originalLog = console.log;
  const environment = { ...process.env };
  const argv = process.argv;
  const exitCode = process.exitCode;
  const lines: string[] = [];
  const executables: string[] = [];
  const gitCalls: { args: string[]; options: Parameters<typeof fakeSpawn>[2] }[] = [];
  try {
    Object.assign(process.env, { TMPDIR: temporary, TMP: temporary, TEMP: temporary, SMOKE_TEST_UPGRADE: upgrade, INIT_CWD: invocationDirectory });
    process.argv = [process.execPath, script, '--codex', executable];
    const dispatch: typeof fakeSpawn = (file, args, options) => {
      beforeCommand?.(args, options);
      if (file !== 'git') executables.push(file);
      return fakeSpawn(file, args, options);
    };
    childProcess.spawnSync = dispatch as typeof childProcess.spawnSync;
    const dispatchGit = (_file: string, args: string[], options: Parameters<typeof fakeSpawn>[2]) => {
      // The shared runner may first locate the Windows Git binary.
      if (args[0] === '--exec-path') return '';
      gitCalls.push({ args, options });
      return dispatch('git', args[0] === '-C' ? args.slice(2) : args, options).stdout;
    };
    childProcess.execFileSync = dispatchGit as typeof childProcess.execFileSync;
    // Treat the fixture root as the host boundary, regardless of the test runner's TMPDIR.
    fs.existsSync = (path) => {
      const within = relative(canonicalRoot, String(path));
      const outside = within === '..' || within.startsWith(`..${process.platform === 'win32' ? '\\' : '/'}`) || isAbsolute(within);
      const marker = /(?:^|[\\/])(?:\.git|marketplace\.json|api_marketplace\.json)$/.test(String(path));
      return !(outside && marker) && originalExists(path);
    };
    syncBuiltinESMExports();
    console.log = (...values: unknown[]) => { lines.push(values.map(String).join(' ')); };
    await import(`${pathToFileURL(script).href}?test=${invocation++}`);
    return { status: process.exitCode, stdout: lines.join('\n'), stderr: '', executables, gitCalls };
  } finally {
    childProcess.spawnSync = originalSpawn;
    childProcess.execFileSync = originalExec;
    fs.existsSync = originalExists;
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

it('uses the shared Git runner with the same isolated environment as Codex', async (t) => {
  const root = temporaryDirectory(t);
  let codexEnvironment: NodeJS.ProcessEnv | undefined;
  const result = await smoke(root, 'complete', root, 'codex', (args, options) => {
    if (args[0] === '--version') codexEnvironment = options.env;
  });
  assert.equal(result.status, 0, result.stdout);
  assert.equal(result.gitCalls.length, 7, 'configuration and repository commands all use execFileSync');
  assert.ok(codexEnvironment);
  for (const { args, options } of result.gitCalls) {
    assert.equal(args[0], '-C');
    assert.equal(args[1], join(dirname(String(options.cwd)), 'marketplace'));
    assert.equal(options.env, codexEnvironment);
    assert.equal(options.encoding, 'utf8');
    assert.equal(options.maxBuffer, 64 * 1024 * 1024);
    assert.equal(options.windowsHide, true);
    assert.ok(Object.hasOwn(options, 'detached'), 'the shared runner supplies platform process settings');
  }
});

for (const indentation of ['', '\t']) {
  it(`upgrades a manifest with ${indentation === '' ? 'compact' : 'tab-indented'} JSON while preserving its properties`, async (t) => {
    const root = temporaryDirectory(t);
    let original: Record<string, unknown> | undefined;
    let upgraded: string | undefined;
    const result = await smoke(root, 'complete', root, 'codex', (args, options) => {
      const path = join(dirname(String(options.cwd)), 'marketplace', 'dist', 'codex', 'plugin.json');
      if (args[0] === 'debug' && original === undefined) {
        original = JSON.parse(fs.readFileSync(path, 'utf8')) as Record<string, unknown>;
        original['extra'] = { nested: ['preserve me', 42, null] };
        writeFileSync(path, JSON.stringify(original, null, indentation));
      }
      if (args[1] === 'marketplace' && args[2] === 'upgrade') upgraded = fs.readFileSync(path, 'utf8');
    });
    assert.equal(result.status, 0, result.stdout);
    assert.ok(original);
    assert.ok(upgraded);
    const expected = { ...original, version: `${String(original['version'])}-second` };
    assert.deepEqual(JSON.parse(upgraded), expected);
    assert.equal(upgraded, `${JSON.stringify(expected, null, 2)}\n`);
  });
}

it('rejects a snapshot-only upgrade before listing can repair the cache', async (t) => {
  const result = await smoke(temporaryDirectory(t), 'snapshot-only');
  assert.equal(result.status, 1, 'snapshot-only upgrade must fail even when listing repairs it');
  assert.match(result.stdout, /FAIL upgrade.*cache holds only/);
});

for (const marker of ['.git', '.agents/plugins/marketplace.json', '.agents/plugins/api_marketplace.json', '.claude-plugin/marketplace.json', '.cursor-plugin/marketplace.json']) {
  it(`rejects a temporary directory beneath ${marker} before launching Codex`, async (t) => {
    const root = temporaryDirectory(t);
    const markerPath = join(root, marker);
    mkdirSync(dirname(markerPath), { recursive: true });
    writeFileSync(markerPath, marker === '.git' ? 'gitdir: elsewhere' : '{}');
    const nested = join(root, 'nested');
    mkdirSync(nested);
    const result = await smoke(nested, 'complete', root);
    assert.equal(result.status, 1, 'enclosing checkout or marketplace must be rejected');
    assert.match(result.stdout, /Choose.*TMPDIR.*outside/i);
    assert.doesNotMatch(result.stdout, /Codex:/);
    assert.deepEqual(readdirSync(nested), [], 'the refused temporary tree is removed');
  });
}

it('rejects a symlink to a temporary directory inside a checkout', async (t) => {
  const root = temporaryDirectory(t);
  const repository = join(root, 'repository');
  const nested = join(repository, 'nested');
  mkdirSync(join(repository, '.git'), { recursive: true });
  mkdirSync(nested);
  const link = join(root, 'alias');
  symlinkSync(nested, link, process.platform === 'win32' ? 'junction' : 'dir');
  const result = await smoke(link, 'complete', root);
  assert.equal(result.status, 1, 'a symlink must not hide the enclosing checkout');
  assert.match(result.stdout, /Choose.*TMPDIR.*outside/i);
  assert.doesNotMatch(result.stdout, /Codex:/);
});

it('accepts a temporary directory beside a checkout', async (t) => {
  const root = temporaryDirectory(t);
  mkdirSync(join(root, 'repository', '.git'), { recursive: true });
  const external = join(root, 'external');
  mkdirSync(external);
  const result = await smoke(external, 'complete', root);
  assert.equal(result.status, 0, result.stdout);
});

it('preserves a literal backslash in a POSIX Git replacement path', { skip: process.platform === 'win32' }, async (t) => {
  const root = temporaryDirectory(t);
  const temporary = join(root, 'parent\\with space');
  mkdirSync(temporary);
  const result = await smoke(temporary);
  assert.equal(result.status, 0, result.stdout);
  assert.match(result.stdout, /ok {3}control/);
});

for (const executable of ['codex', 'custom-codex', './tools/codex', 'tools/codex', '../tools/codex', resolve('tools/codex'), String.raw`tools\codex`]) {
  it(`resolves the executable ${executable} from the directory where npm run started, before changing the child cwd`, async (t) => {
    const root = temporaryDirectory(t);
    // npm runs the script from the package root and gives the directory of the user's shell in INIT_CWD.
    const invocation = join(root, 'invocation');
    const result = await smoke(root, 'complete', root, executable, undefined, invocation);
    const expected = ['codex', 'custom-codex'].includes(executable) || (process.platform !== 'win32' && executable === String.raw`tools\codex`)
      ? executable : resolve(invocation, executable);
    assert.equal(result.status, 0, result.stdout);
    assert.ok(result.executables.length > 0);
    assert.deepEqual([...new Set(result.executables)], [expected], 'every Codex command must use the invocation-relative executable');
  });
}
