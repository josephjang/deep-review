// Install the Codex plugin from this checkout with the codex program of the
// machine, and check what Codex does with it (R10 of the Codex plugin):
//   npm run smoke:codex-plugin [-- --codex <path>]
// `codex` on PATH by default. A relative path is read from the directory in
// which npm run started, which npm gives in INIT_CWD. It needs no account, no network and no model:
// Codex runs in a new, empty Codex home, and the marketplace is a local Git
// repository of 2 commits made from the files of this checkout. Codex is
// given an HTTPS address, which the script's own Git configuration replaces
// with the path of that repository, so Codex treats it as a Git marketplace
// and upgrades it (TD7 of the design). The checks:
//   install   the version of dist/codex/plugin.json, and the files of dist/codex
//   hidden    at the first commit, the skill is not in the list of skills the
//             model sees, because of allow_implicit_invocation: false
//   upgrade   after the second commit, and before any other codex command,
//             the files of that commit and no directory of the first version;
//             then the version that codex plugin list gives
//   control   the second commit permits implicit invocation, so the list now
//             has the skill, by the name deep-review:deep-review
// Each git and codex process runs with HOME, CODEX_HOME and the Git
// configuration of the temporary directory, in an empty directory outside
// each repository, so no setting of the user and no AGENTS.md of the
// checkout changes the result. It refuses a temporary directory that is in a
// checkout or a marketplace, also through a symbolic link, before it starts
// a process, and asks for another TMPDIR. The commands it runs are debugging
// and plugin commands of the Codex version that the README names, and a
// later version can change them. It prints the version of Codex and one line
// per check, removes its temporary directory whatever happens, and exits 1
// when a check fails. On Windows, pass the path of codex.exe: a .cmd shim
// cannot be started without a shell.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { compareTrees, digestTree } from '../src/build/artifacts.ts';
import { pinVariables } from '../src/runtime/environment.ts';
import { runGitSync } from '../src/runtime/git-sync.ts';

const { values } = parseArgs({ options: { codex: { type: 'string', default: 'codex' } }, strict: true });
const codexPath = values.codex.includes('/') || (process.platform === 'win32' && (values.codex.includes('\\') || /^[A-Za-z]:/.test(values.codex)));
// Each process runs in an empty directory, so a relative path becomes absolute first; a bare name stays a name on PATH.
const invocationDirectory = process.env['INIT_CWD'] ?? process.cwd();
const codexExecutable = !isAbsolute(values.codex) && codexPath ? resolve(invocationDirectory, values.codex) : values.codex;

const checkout = resolve(import.meta.dirname, '..');
/** The address Codex is given; the Git configuration of the script replaces it with the local repository. */
const address = 'https://deep-review.invalid/marketplace.git';
const marketplace = 'deep-review';
const pluginId = 'deep-review@deep-review';
/** The start of the skill's entry in the list of skills that `codex debug prompt-input` prints. */
const skillEntry = '- deep-review:deep-review: ';

let failed = false;
const check = (ok: boolean, name: string, text: string): void => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(8)} ${text}`);
  if (!ok) failed = true;
};

/** Every string in a parsed JSON value. */
const stringsOf = (value: unknown): string[] => {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(stringsOf);
  if (typeof value === 'object' && value !== null) return Object.values(value).flatMap(stringsOf);
  return [];
};

/** Whether the prompt input lists the skill as an entry of its list of skills, and not only names it in other text. */
const listsSkill = (promptInput: string): boolean => stringsOf(JSON.parse(promptInput)).some((text) => text.split('\n').some((line) => line.startsWith(skillEntry)));

const manifestVersion = (plugin: string): string => {
  const { version } = JSON.parse(readFileSync(join(plugin, 'plugin.json'), 'utf8')) as { version?: unknown };
  if (typeof version !== 'string') throw new Error(`${join(plugin, 'plugin.json')} has no version: run npm run build`);
  return version;
};

const sameTree = (expected: string, actual: string): string => {
  const differences = compareTrees(digestTree(expected), digestTree(actual));
  return differences.length === 0 ? '' : differences.slice(0, 5).map((difference) => `${difference.kind} ${difference.path}`).join(', ');
};

const temporary = mkdtempSync(join(tmpdir(), 'deep-review-smoke-codex-'));
try {
  // Resolve symlinks before walking ancestors: TMPDIR can point into a checkout.
  const discoveryMarkers = ['.git', '.agents/plugins/marketplace.json', '.agents/plugins/api_marketplace.json', '.claude-plugin/marketplace.json', '.cursor-plugin/marketplace.json'];
  for (let directory = realpathSync(temporary); ; directory = dirname(directory)) {
    const marker = discoveryMarkers.find((candidate) => existsSync(join(directory, candidate)));
    if (marker !== undefined) throw new Error(`Temporary directory is inside a checkout or marketplace: ${join(directory, marker)}. Choose TMPDIR (or TEMP/TMP on Windows) outside every checkout and marketplace.`);
    if (dirname(directory) === directory) break;
  }
  const codexHome = join(temporary, 'codex-home');
  const home = join(temporary, 'home');
  const empty = join(temporary, 'cwd');
  const repository = join(temporary, 'marketplace');
  const gitConfig = join(temporary, 'gitconfig');
  for (const directory of [codexHome, home, empty, repository]) mkdirSync(directory);
  writeFileSync(gitConfig, '');

  // No variable of the user's Git or Codex reaches a process: the script's own homes and Git configuration replace them.
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(GIT_|CODEX_)/i.test(name)));
  const environment = pinVariables(inherited, {
    HOME: home,
    USERPROFILE: home,
    XDG_CONFIG_HOME: join(home, '.config'),
    XDG_CACHE_HOME: join(home, '.cache'),
    XDG_DATA_HOME: join(home, '.local', 'share'),
    XDG_STATE_HOME: join(home, '.local', 'state'),
    CODEX_HOME: codexHome,
    GIT_CONFIG_GLOBAL: gitConfig,
    GIT_CONFIG_NOSYSTEM: '1',
  }, process.platform);

  const run = (executable: string, args: readonly string[]): string => {
    const result = spawnSync(executable, args, { cwd: empty, env: environment, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true });
    const command = [executable, ...args].join(' ');
    if (result.error !== undefined) throw new Error(`${command} could not start: ${result.error.message}`);
    if (result.status !== 0) throw new Error(`${command} exited with ${result.status ?? result.signal}:\n${result.stderr}${result.stdout}`);
    return result.stdout;
  };
  const git = (...args: string[]): string => runGitSync(['-C', repository, ...args], { cwd: empty, env: environment, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const codex = (...args: string[]): string => run(codexExecutable, args);

  console.log(`Codex: ${codex('--version').trim()}`);

  git('config', '--file', gitConfig, 'user.name', 'deep-review smoke');
  git('config', '--file', gitConfig, 'user.email', 'smoke@deep-review.invalid');
  const gitRepository = process.platform === 'win32' ? repository.replaceAll('\\', '/') : repository;
  git('config', '--file', gitConfig, `url.${gitRepository}.insteadOf`, address);

  // An empty template, so that no hook of the user runs.
  git('init', '--quiet', '--template=', '--initial-branch=main');
  mkdirSync(join(repository, '.agents', 'plugins'), { recursive: true });
  cpSync(join(checkout, '.agents', 'plugins', 'marketplace.json'), join(repository, '.agents', 'plugins', 'marketplace.json'));
  const plugin = join(repository, 'dist', 'codex');
  cpSync(join(checkout, 'dist', 'codex'), plugin, { recursive: true });
  git('add', '--all');
  git('commit', '--quiet', '--message', 'The plugin of the checkout');

  codex('plugin', 'marketplace', 'add', address);
  const added = JSON.parse(codex('plugin', 'add', pluginId, '--json')) as { version?: unknown; installedPath?: unknown };
  const firstVersion = manifestVersion(join(checkout, 'dist', 'codex'));
  check(added.version === firstVersion, 'install', `version ${String(added.version)}, the version of dist/codex/plugin.json is ${firstVersion}`);
  const installedDifferences = typeof added.installedPath === 'string' ? sameTree(join(checkout, 'dist', 'codex'), added.installedPath) : 'no installedPath';
  check(installedDifferences === '', 'install', `the installed copy has the files of dist/codex${installedDifferences === '' ? '' : `: ${installedDifferences}`}`);

  check(!listsSkill(codex('debug', 'prompt-input')), 'hidden', 'the list of skills that the model sees has no deep-review:deep-review');

  // The second commit: the skill permits implicit invocation, as the control of the last check, and the manifest another version.
  const policy = join(plugin, 'skills', 'deep-review', 'agents', 'openai.yaml');
  const yaml = readFileSync(policy, 'utf8');
  if (!yaml.includes('allow_implicit_invocation: false')) throw new Error(`${policy} does not say allow_implicit_invocation: false`);
  writeFileSync(policy, yaml.replace('allow_implicit_invocation: false', 'allow_implicit_invocation: true'));
  const secondVersion = `${firstVersion}-second`;
  const manifestPath = join(plugin, 'plugin.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<string, unknown>;
  manifest['version'] = secondVersion;
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  git('commit', '--quiet', '--all', '--message', 'The second revision');

  codex('plugin', 'marketplace', 'upgrade', marketplace);
  // Read the cache before any other codex command: a list of the plugins can install the plugin again and so hide an upgrade that did not replace the installed copy (C16 of the design).
  const cache = join(codexHome, 'plugins', 'cache', marketplace, 'deep-review');
  const versions = readdirSync(cache);
  check(versions.length === 1 && versions[0] === secondVersion, 'upgrade', `the cache holds only the directory of the second version: ${versions.join(', ')}`);
  const upgradedDifferences = sameTree(plugin, join(cache, secondVersion));
  check(upgradedDifferences === '', 'upgrade', `the installed copy has the files of the second commit${upgradedDifferences === '' ? '' : `: ${upgradedDifferences}`}`);

  const listed = JSON.parse(codex('plugin', 'list', '--json')) as { installed?: { pluginId?: unknown; version?: unknown; installed?: unknown; enabled?: unknown }[] };
  const entry = listed.installed?.find((candidate) => candidate.pluginId === pluginId);
  check(entry?.version === secondVersion && entry.installed === true && entry.enabled === true, 'upgrade', `codex plugin list gives ${pluginId} ${String(entry?.version)}, installed and enabled; the second commit has ${secondVersion}`);

  check(listsSkill(codex('debug', 'prompt-input')), 'control', 'with allow_implicit_invocation: true, the list of skills that the model sees has deep-review:deep-review');
} catch (error) {
  check(false, 'error', error instanceof Error ? error.message : String(error));
} finally {
  rmSync(temporary, { recursive: true, force: true, maxRetries: 3 });
}
process.exitCode = failed ? 1 : 0;
