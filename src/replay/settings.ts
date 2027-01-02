/**
 * What a replayed worker is launched with. The replays of the
 * verifiers, the sweep, merge-rank, the decider, the writer and the
 * assessor take it here. So each answers the same way where a setting
 * comes from. The valuer's replay does not: it always runs with the
 * policy of the roles it is given.
 */
import type { Effort, WorkerLaunch } from '../checkpoint/events.ts';
import type { RunState } from '../checkpoint/fold.ts';
import { settingOf } from '../config/record.ts';
import { listed } from '../review/markdown.ts';
import { pinnedRole, readPolicy, resolvePolicy, type ResolvedPolicy } from '../review/policy.ts';
import type { ReviewRole } from '../review/vocabulary.ts';
import { assembleRoles, type AssembledRole } from '../roles/assemble.ts';
import type { RuntimeAdapter } from '../runtime/adapter.ts';
import type { PinnedRuntimeOptions } from '../runtime/runtimes.ts';
import { ReplayRefusedError } from './errors.ts';

/** The settings that the flags of a replay can name. */
const namedSettings = ['model', 'effort'] as const;
export type NamedSetting = (typeof namedSettings)[number];

/** The settings of a replayed worker, those that the operator named, and whether the recorded launch or the role policy gives the others. */
export interface ReplaySettings {
  readonly from: 'recorded' | 'policy';
  /** None for a replay that takes no flag for a setting. */
  readonly named: readonly NamedSetting[];
  readonly model: string;
  readonly effort: Effort;
  readonly timeoutMs: number;
  readonly budgetUsd: number | null;
  readonly pinned: PinnedRuntimeOptions;
  /** The directories of `tools.path` that the run recorded, first on the PATH of the replayed worker as on that of the recorded one; none when it recorded none. They do not depend on the runtime, so they are the run's on another runtime too. The replay of the verifiers does not pass them to its workers. */
  readonly toolsPath: readonly string[];
}

/** The worker to replay: its role, the runtime it runs on, the run with the launch it recorded for the role, if any, and the settings that the operator names. */
interface ReplayedWorker {
  readonly role: ReviewRole;
  readonly adapter: RuntimeAdapter;
  readonly state: RunState;
  readonly recorded: WorkerLaunch | null;
  readonly model?: string | undefined;
  readonly effort?: Effort | undefined;
}

/** The settings that the operator named. */
const settingsNamed = (worker: Pick<ReplayedWorker, NamedSetting>): NamedSetting[] => namedSettings.filter((name) => worker[name] !== undefined);

/**
 * The settings a replayed worker of `role` runs with. On the runtime that
 * the recorded worker ran on, they are what its launch recorded, so the
 * replay differs from the record in nothing that it does not say. On
 * another runtime, and for a run that recorded no launch of the role, they
 * are the role policy's for the runtime. A model or an effort that the
 * operator names replaces that one setting in either case, and the
 * directories of `tools.path` are the run's in each case. An empty model,
 * as an unset shell variable gives, and an effort that the runtime does not
 * have are refused.
 */
export function replaySettings({ resolved, role, adapter, state, recorded, model, effort: namedEffort }: ReplayedWorker & { readonly resolved: ResolvedPolicy }): ReplaySettings {
  if (model === '') throw new ReplayRefusedError('The model named is empty; name one, or leave --model out to take the default');
  const policy = pinnedRole(resolved.roles, role);
  const launch = recorded?.runtime === adapter.name ? recorded : null;
  const source = launch ?? policy;
  const effort = namedEffort ?? source.effort;
  const levels = adapter.capabilities.effortLevels;
  if (!levels.includes(effort)) throw new ReplayRefusedError(`Runtime ${adapter.name} has no effort ${effort}${namedEffort === undefined ? `, at which the run's ${role} ran` : ''}; it has ${levels.join(', ')}`);
  const codex = (launch === null ? null : state.review?.configuration.codex) ?? resolved.codex;
  const configuration = state.review?.configuration ?? null;
  return {
    from: launch === null ? 'policy' : 'recorded',
    named: settingsNamed({ model, effort: namedEffort }),
    model: model ?? source.model,
    effort,
    timeoutMs: source.timeoutMs,
    budgetUsd: adapter.capabilities.budgetCap ? source.budgetUsd ?? policy.budgetUsd : null,
    pinned: codex === null ? {} : { codex },
    // A continuation records directories of its own for the fix pass, and each replayed role ran before it with those that the run started with.
    toolsPath: configuration === null ? [] : settingOf({ ...configuration, fixSettings: null }, 'tools.path').value ?? [],
  };
}

/**
 * The role of a replayed worker as the roles directory `rolesRoot`
 * assembles it, and the settings it runs with, for a replay of one worker
 * at a time. Refused when the directory assembles no such role. The replays
 * of the verifiers and the assessor call `replaySettings` themselves, since
 * they also read from the policy how many workers run at once.
 */
export function replayedRole({ rolesRoot, platform, ...worker }: ReplayedWorker & { readonly rolesRoot: string; readonly platform: NodeJS.Platform }): { readonly assembled: AssembledRole; readonly settings: ReplaySettings } {
  const roles = assembleRoles(rolesRoot);
  const assembled = roles.find((candidate) => candidate.key === worker.role);
  if (assembled === undefined) throw new ReplayRefusedError(`The roles directory ${rolesRoot} assembles no ${worker.role} role`);
  return { assembled, settings: replaySettings({ ...worker, resolved: resolvePolicy(readPolicy(rolesRoot), roles, worker.adapter, {}, platform) }) };
}

/** The head of the facts that a replay of one worker compares with the recorded one: the run, and what the worker ran with. */
export interface ReplayedSettingsFacts {
  readonly run: string;
  readonly runtime: string;
  readonly model: string;
  readonly effort: Effort;
  /** Where the settings that no flag named come from: the recorded launch, or the policy of the roles. */
  readonly settingsFrom: ReplaySettings['from'];
  /** The settings that a flag named. */
  readonly named: readonly NamedSetting[];
  readonly roles: string;
}

/** The head of the facts of a replay of `run`, in the order that `facts.json` has it. */
export const settingsFacts = (run: string, runtime: string, { model, effort, from, named }: ReplaySettings, roles: string): ReplayedSettingsFacts =>
  ({ run, runtime, model, effort, settingsFrom: from, named, roles });

/** What a replayed worker runs on, as the log says it, with the settings that the flags named. */
export const runsOnWords = (runtime: string, { model, effort, named }: ReplaySettings): string =>
  `${runtime} ${model} at effort ${effort}${named.length === 0 ? '' : ` (the ${listed(named)} as the flags give ${named.length === 1 ? 'it' : 'them'})`}`;

/** The line of the log that says what a replayed worker runs on and where its other settings come from. For a replay whose run always recorded such a worker, on `recordedRuntime`. */
export const workerLine = (runtime: string, settings: ReplaySettings, recordedRuntime: string): string =>
  `the worker runs on ${runsOnWords(runtime, settings)}, with the other settings ${settings.from === 'recorded' ? 'of the recorded launch' : `of the policy of the roles, since the recorded worker ran on ${recordedRuntime}`}`;

/** Say which directories a replayed worker finds first on its PATH, so the operator sees why its preflight or its shell finds a tool; nothing when there are none. */
export function logToolsPath({ toolsPath }: ReplaySettings, log: (line: string) => void): void {
  if (toolsPath.length > 0) log(`the directories of tools.path that the run recorded are first on the worker's PATH: ${toolsPath.join(', ')}`);
}
