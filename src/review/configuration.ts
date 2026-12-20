/**
 * The settings in a run (R1, R4, R6, R11 of the configuration): the source
 * of a caller that gives none, what the role policy and the checks read of
 * the resolved settings, the check settings a run recorded, and the lines
 * the run prints when it is configured from the settings and when a
 * resumed run meets settings other than the ones it recorded.
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { ReviewConfiguration } from '../checkpoint/events.ts';
import { recordedSetting } from '../checkpoint/settings-state.ts';
import { dedicatedFlagValues } from '../config/flags.ts';
import { fixSideNames, recordedNames, settingOf, settingsRecordVersion } from '../config/record.ts';
import { resolvedValue, type FlagLayer, type ResolvedSettings } from '../config/resolve.ts';
import { checkSettingName, checkSettingNames, checkTimeoutMs, fileWords, generalThatGave, isConfiguredRuntime, layerWords, runtimeSettingNames, valueWords, type FileLayer, type Layer, type SettingName } from '../config/settings.ts';
import { configurationSource, type ConfigurationSource } from '../config/source.ts';
import { canonicalPath, isFile } from '../paths.ts';
import { noCheckSettings, settledLayer, type CheckSettings } from './checks/discover.ts';
import { ReviewRefusedError } from './errors.ts';
import type { PolicyFlags, PolicyOverrides } from './policy.ts';
import { checkKinds, type CheckKind } from './vocabulary.ts';

/** What a caller that gives no configuration source names of its flags. */
export interface UnconfiguredOptions {
  readonly worktree: string;
  readonly runtime: string;
  readonly flags: PolicyFlags;
  readonly fix?: CheckSettings | null;
  readonly executable: string | ((configured: string | null) => string);
  readonly executableArgs?: readonly string[];
}

/**
 * The configuration of a caller that gives none, a library caller or a
 * test: no operator's, clone's or invocation file, the repository's file
 * read at the base as a command's is, and a flag layer of the caller's
 * flags, its check flags, and its executable when it names one. The
 * flags are not checked here: the role policy checks them as it checks a
 * command's (`refuseInvocationFlags`), with the messages a caller knows.
 */
export function unconfiguredSource(options: UnconfiguredOptions): ConfigurationSource {
  const values = dedicatedFlagValues({
    runtime: options.runtime,
    policy: options.flags,
    checks: options.fix ?? null,
    ...(typeof options.executable === 'string' ? { executable: options.executable } : {}),
    ...(options.executableArgs === undefined ? {} : { executableArgs: options.executableArgs }),
  });
  const flags: FlagLayer = new Map(values.map((value) => [value.name, value]));
  return configurationSource({ worktree: options.worktree, locations: null, repositoryConfig: true, flags });
}

/** The values the role policy reads of the resolved settings (R12): the models, the concurrency, the run budget, the Codex Windows sandbox, the check timeout and the reviewer's own rules. */
export function policyOverridesOf(resolved: ResolvedSettings): PolicyOverrides {
  const runtime = isConfiguredRuntime(resolved.runtime) ? runtimeSettingNames(resolved.runtime) : null;
  const strong = runtime === null ? null : (resolved.values[runtime.strong].value as string | null);
  const fast = runtime === null ? null : (resolved.values[runtime.fast].value as string | null);
  const sandbox = resolvedValue(resolved, 'runtimes.codex.windows_sandbox');
  const minutes = resolvedValue(resolved, 'checks.timeout_minutes');
  const userRules = resolvedValue(resolved, 'conventions.user_rules');
  const concurrency = resolvedValue(resolved, 'run.concurrency');
  return {
    ...(strong === null ? {} : { strongModel: strong }),
    ...(fast === null ? {} : { fastModel: fast }),
    ...(concurrency === null ? {} : { concurrency }),
    budgetUsd: resolvedValue(resolved, 'budget.usd'),
    ...(resolved.runtime !== 'codex' || sandbox === null ? {} : { codexWindowsSandbox: sandbox }),
    ...(minutes === null ? {} : { checksTimeoutMs: checkTimeoutMs(minutes) }),
    ...(userRules === null ? {} : { userRules }),
  };
}

/** The runtime's executable and arguments as the settings resolved them: the executable null when no layer names one. */
export function executableOf(resolved: ResolvedSettings): { executable: string | null; args: readonly string[] } {
  if (!isConfiguredRuntime(resolved.runtime)) return { executable: null, args: [] };
  const names = runtimeSettingNames(resolved.runtime);
  return { executable: resolved.values[names.executable].value as string | null, args: (resolved.values[names.args].value as string[] | null) ?? [] };
}

/** How one check kind is settled: its command, or `false` for no check, and the layer that settled it. */
interface SettledCheck {
  readonly value: string | false;
  readonly layer: Exclude<Layer, 'default'>;
}

/** The check settings of the kinds `settled` settles, each with its layer: `false` drops the kind, a command runs it, and null leaves it to the survey. */
function checkSettingsFrom(settled: (kind: CheckKind) => SettledCheck | null): CheckSettings {
  const commands: Partial<Record<CheckKind, string>> = {};
  const dropped: CheckKind[] = [];
  const layers: Partial<Record<CheckKind, Exclude<Layer, 'default'>>> = {};
  for (const kind of checkKinds) {
    const check = settled(kind);
    if (check === null) continue;
    if (check.value === false) dropped.push(kind);
    else commands[kind] = check.value;
    layers[kind] = check.layer;
  }
  return { commands, dropped, layers };
}

/** The checks the resolved settings settle, each with its layer (R11): a command, `false` for a dropped kind, or nothing, which the survey decides. */
export function checkSettingsOfResolved(resolved: ResolvedSettings): CheckSettings {
  return checkSettingsFrom((kind) => {
    const { value, layer } = resolved.values[checkSettingName(kind)];
    return value === null || layer === 'default' ? null : { value: value as string | false, layer };
  });
}

/**
 * The checks a run recorded the settings of (R11): the configuration's, or
 * a version 2 pin's fix side, each kind's command or drop with its layer;
 * null for a run that recorded none, a read-only run's or one configured
 * before the settings, whose check flags are its invocation's.
 */
export function recordedCheckSettings(configuration: ReviewConfiguration): CheckSettings | null {
  const recorded = (kind: CheckKind): ReturnType<typeof recordedSetting> => recordedSetting(configuration, checkSettingName(kind));
  if (checkKinds.every((kind) => recorded(kind) === undefined)) return null;
  return checkSettingsFrom((kind) => {
    const setting = recorded(kind);
    return setting === undefined || setting.value === null || setting.layer === 'default' ? null : { value: setting.value as string | false, layer: setting.layer };
  });
}

/**
 * The check settings in force for a fix run that has not planned its
 * checks (R11 of the configuration, TD6 of the repository survey): the
 * ones the run recorded, each kind this invocation's `--check`,
 * `--no-check` or `--set checks.<kind>` settles taking the flag's place,
 * since a flag settles its kind for the invocation that gives it, as a
 * blocker's action asks; a run that recorded none has the flags alone.
 */
export function checkSettingsInForce(recorded: CheckSettings | null, invocation: CheckSettings | null): CheckSettings {
  const flags = invocation ?? noCheckSettings;
  if (recorded === null) return flags;
  const of = (source: CheckSettings, kind: CheckKind): string | false | null => (source.dropped.includes(kind) ? false : (source.commands[kind] ?? null));
  return checkSettingsFrom((kind) => {
    const flagged = of(flags, kind);
    if (flagged !== null) return { value: flagged, layer: 'flag' };
    const value = of(recorded, kind);
    return value === null ? null : { value, layer: settledLayer(recorded, kind) };
  });
}

/** The oldest Node the engine runs on, as `package.json` says: what a fixer's `snapshot` and `claim` commands need. */
export const minimumNodeMajor = 26;

/** Ask a `node` executable its version, as `node --version` prints it. */
const nodeVersionOf = (executable: string): string => execFileSync(executable, ['--version'], { encoding: 'utf8', timeout: 10_000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });

/**
 * Refuse a `tools.path` whose `node` is older than the engine needs (R11
 * of the configuration): the fixers run the engine's `snapshot` and
 * `claim` commands as `node` on their `PATH`, which these directories
 * come first on, so such a `node` would run them and fail. Each
 * directory's `node`, other than the engine's own, is asked its version,
 * and one older than 26, or that cannot answer, refuses the run before it
 * exists. A directory with no `node` is left alone. Only `node.exe` on
 * Windows and `node` elsewhere is probed, in the directories that exist
 * when the run is configured or continued: a shim a fixer's shell also
 * resolves (`node.cmd`, `node.bat`, `node.ps1`, an extensionless `node`
 * on Windows), a directory created later and a `node` swapped in after
 * the probe are not.
 */
export function refuseOldNode(toolsPath: readonly string[], platform: NodeJS.Platform, versionOf: (executable: string) => string = nodeVersionOf): void {
  const own = canonicalPath(process.execPath);
  for (const directory of toolsPath) {
    const executable = join(directory, platform === 'win32' ? 'node.exe' : 'node');
    if (!isFile(executable) || canonicalPath(executable) === own) continue;
    const action = `a fixer runs the engine's snapshot and claim commands with the first node on its PATH, which tools.path comes first on, and they need Node ${String(minimumNodeMajor)} or newer; remove ${directory} from tools.path, or put a newer node there`;
    let version: string;
    try {
      version = versionOf(executable).trim();
    } catch (error) {
      throw new ReviewRefusedError(`tools.path names ${directory}, whose node cannot be asked its version: ${error instanceof Error ? error.message : String(error)}; ${action}`);
    }
    const major = /^v?(\d+)\./.exec(version)?.[1];
    if (major === undefined || Number(major) < minimumNodeMajor) throw new ReviewRefusedError(`tools.path names ${directory}, whose node is ${version}; ${action}`);
  }
}

/**
 * What a new run configured from the settings says on stderr (R4, R5,
 * R11): the files it read, each with its layer, or that it read none; a
 * repository's file skipped by `--no-repository-config`, or edited by the
 * change, whose edit applies to later changes; each setting ignored; and
 * each `tools.path` directory that does not exist yet, which is kept, since
 * a check can create it.
 */
export function configuredLines(runId: string, resolved: ResolvedSettings): string[] {
  const files = resolved.files.map(fileWords);
  const tools = resolvedValue(resolved, 'tools.path') ?? [];
  return [
    `run ${runId}: settings from ${files.length === 0 ? 'the defaults and the flags; no configuration file' : files.join(', ')}`,
    ...(resolved.repository.state === 'skipped' ? [`run ${runId}: the repository's file was skipped by --no-repository-config, so the run does not apply the policy of the repository`] : []),
    ...(resolved.repository.edited ? [`run ${runId}: this change edits .deep-review/config.toml; the edit applies to later changes, and this review reads the file as its base holds it`] : []),
    ...resolved.ignored.map((entry) => `run ${runId}: ignored ${entry.name} in ${entry.path}: ${entry.reason}`),
    ...tools.filter((directory) => !existsSync(directory)).map((directory) => `run ${runId}: tools.path names ${directory}, which does not exist yet; it goes first on PATH anyway`),
  ];
}

/**
 * Why a file a run recorded is not among the files read now: the
 * repository's file skipped by `--no-repository-config`; the invocation
 * file not named by `--config`, since a `--config` file that does not
 * exist refuses the read; or any other file gone.
 */
function missingWords(layer: FileLayer, now: ResolvedSettings): string {
  if (layer === 'repository' && now.repository.state === 'skipped') return 'is skipped by --no-repository-config';
  if (layer === 'invocation') return 'is not given again with --config';
  return 'is gone since the run recorded it';
}

/** The settings a run records but does not keep: each command that calls gh resolves them again (R15 of the review on the pull request), and each invocation reads the local clones again (the section "A resumed run, a continued run and a replay" of the design of a review that reads related repositories). */
const perCommand: readonly SettingName[] = ['github.executable', 'github.args', 'related.clones'];

/** A setting's value as a run pins it: the check timeout in whole milliseconds, so a value the pin rounded reads as unchanged. */
const comparable = (name: SettingName, value: unknown): unknown => (name === 'checks.timeout_minutes' && typeof value === 'number' ? checkTimeoutMs(value) : value);

/**
 * What a resumed run says of the settings as they are now (R6): each file
 * it recorded that changed, is gone or is not read now, and each recorded
 * setting whose value now differs, which the run does not apply. A flag
 * of the run's models or the Codex Windows sandbox, `--set` or its
 * dedicated flag alike, is left to the resume's own line for it; the
 * concurrency, the run budget and, until the checks are planned, the
 * check settings a flag gives apply per invocation; and a setting the
 * run recorded from a flag is compared only with a flag given now, since
 * a resume keeps it without the flag typed again. A value the general
 * setting gave, now or in the record, names the general setting, and the
 * general setting's flag is the flag given for it. The
 * run pinned the path its executable setting resolved to, so the path
 * `resolveExecutable` gives the setting now is the one compared, and a
 * setting it cannot resolve now is named with why, without stopping the
 * resume; a string is the path whatever the setting.
 */
export function unappliedLines(runId: string, configuration: ReviewConfiguration, now: ResolvedSettings, flags: FlagLayer, resolveExecutable: string | ((configured: string | null) => string)): string[] {
  // A continuation read the files again, so its record is the one the files are compared with.
  const recordedFiles = (configuration.fixSettings ?? configuration.settings)?.files ?? [];
  const fileLines = recordedFiles.flatMap((file) => {
    const current = now.files.find((candidate) => candidate.layer === file.layer && candidate.path === file.path);
    if (current === undefined) return [`run ${runId}: ${layerWords[file.layer]} ${file.path} ${missingWords(file.layer, now)}; the run keeps what it recorded`];
    return current.sha256 === file.sha256 ? [] : [`run ${runId}: ${layerWords[file.layer]} ${file.path} changed since the run recorded it; the run keeps what it recorded`];
  });
  const newFiles = now.files.filter((file) => !recordedFiles.some((recorded) => recorded.layer === file.layer && recorded.path === file.path)).map((file) => `run ${runId}: ${layerWords[file.layer]} ${file.path} is new since the run recorded its settings; it does not apply`);
  // A run configured before the settings recorded only its fix side, if a continuation recorded one.
  const names = [...new Set<SettingName>([...(configuration.settings === null ? [] : recordedNames(configuration, settingsRecordVersion(configuration))), ...(configuration.fixSettings === null ? [] : fixSideNames)])];
  const runtime = isConfiguredRuntime(configuration.runtime) ? runtimeSettingNames(configuration.runtime) : null;
  const executable = runtime?.executable ?? null;
  // The settings a flag gives that the resume names or applies on its own, whichever flag gave them.
  const ownLine: readonly SettingName[] = [...(runtime === null ? [] : [runtime.strong, runtime.fast]), 'runtimes.codex.windows_sandbox', 'run.concurrency', 'budget.usd', ...checkSettingNames];
  // The words for a layer name the general setting when it gave the value, now or in the record (R16 of the minor findings in the posted review).
  const inLayer = (general: SettingName | null, layer: Layer): string => `${general === null ? '' : `${general} in `}${layerWords[layer]}`;
  const settingLines = names.flatMap((name) => {
    // Each command that calls gh resolves its executable and arguments anew (R15 of the review on the pull request), so the run keeps no value of them to compare.
    if (perCommand.includes(name)) return [];
    const current = now.values[name];
    const general = generalThatGave(name, (other) => now.values[other]);
    // A general setting's flag gives the value of a setting with no flag of its own, so that flag is the one given now.
    const flag = flags.get(name) ?? (general === null ? undefined : flags.get(general));
    if (flag !== undefined && ownLine.includes(name)) return [];
    const recorded = settingOf(configuration, name);
    // A flag an earlier invocation gave is kept without being typed again, so only a flag given now is compared with it.
    if (recorded.layer === 'flag' && flag === undefined) return [];
    const from = flag?.flag ?? inLayer(general, current.layer);
    const recordedGeneral = generalThatGave(name, (other) => recordedSetting(configuration, other));
    const kept = `the run keeps ${valueWords(recorded.value)}${recorded.layer === null ? '' : ` from ${inLayer(recordedGeneral, recorded.layer)}`}`;
    let value = current.value;
    if (name === executable) {
      try {
        value = typeof resolveExecutable === 'string' ? resolveExecutable : resolveExecutable(current.value as string | null);
      } catch (error) {
        return [`run ${runId}: ${name} is now ${valueWords(current.value)} from ${from}, which is not applied and does not resolve now: ${error instanceof Error ? error.message : String(error)}; ${kept}`];
      }
    }
    if (JSON.stringify(comparable(name, recorded.value)) === JSON.stringify(comparable(name, value))) return [];
    return [`run ${runId}: ${name} is now ${valueWords(value)} from ${from}, which is not applied; ${kept}`];
  });
  return [...fileLines, ...newFiles, ...settingLines];
}
