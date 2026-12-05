// In-process command stand-ins for the smoke script; no CLI or network is used.
import type { SpawnSyncOptionsWithStringEncoding } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';

let replacement = '';
export const fakeSpawn = (executable: string, args: string[], options: SpawnSyncOptionsWithStringEncoding) => {
  if (executable === 'git') {
    if (args[0] === 'config' && args[3]?.startsWith('url.')) replacement = args[3].slice(4, -10);
    return { pid: 1, status: 0, signal: null, stdout: '', stderr: '', output: [null, '', ''] };
  }
  const temporary = dirname(String(options.cwd));
  const plugin = join(temporary, 'marketplace', 'dist', 'codex');
  const cache = join(options.env!.CODEX_HOME!, 'plugins', 'cache', 'deep-review', 'deep-review');
  const version = () => (JSON.parse(readFileSync(join(plugin, 'plugin.json'), 'utf8')) as { version: string }).version;
  const install = () => {
    rmSync(cache, { recursive: true, force: true });
    const installedPath = join(cache, version());
    mkdirSync(cache, { recursive: true });
    cpSync(plugin, installedPath, { recursive: true });
    return { installedPath, version: version() };
  };
  let output: unknown = '';
  if (args[0] === '--version') output = 'codex smoke fixture';
  else if (args[1] === 'marketplace' && args[2] === 'add') {
    // The configured URL must still name the repository that the script made.
    if (realpathSync(replacement) !== realpathSync(join(temporary, 'marketplace'))) throw new Error('Wrong Git replacement path');
  } else if (args[1] === 'add') output = install();
  else if (args[1] === 'marketplace' && args[2] === 'upgrade') {
    if (process.env.SMOKE_TEST_UPGRADE !== 'snapshot-only') install();
  } else if (args[1] === 'list') {
    install(); // A repairing observation must not conceal a broken upgrade.
    output = { installed: [{ pluginId: 'deep-review@deep-review', version: version(), installed: true, enabled: true }] };
  } else if (args[0] === 'debug') {
    const yaml = readFileSync(join(plugin, 'skills', 'deep-review', 'agents', 'openai.yaml'), 'utf8');
    output = { prompt: yaml.includes('allow_implicit_invocation: true') ? '- deep-review:deep-review: fixture' : '' };
  } else throw new Error(`Unexpected Codex command: ${args.join(' ')}`);
  const stdout = typeof output === 'string' ? output : JSON.stringify(output);
  return { pid: 1, status: 0, signal: null, stdout, stderr: '', output: [null, stdout, ''] };
};
