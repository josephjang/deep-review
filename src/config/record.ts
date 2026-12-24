/**
 * The settings as a run records them (R6, R17, TD4 of the configuration):
 * the block `review.configured@6` adds beside version 5's fields, the fix
 * side a `fix.pinned@2` records, and `settingOf`, the one reader of a
 * recorded setting, which the report, `status` and the controller use
 * whichever version recorded the run.
 */
import { recordedSettingsV1, recordedSettingsV2, recordedSettingsV3, recordedSettingsV4, recordedSettingsV5, recordedSettingsV6, recordedSettingsV7, recordedSettingsV8, recordedSettingsV9, recordedSettingsV10, recordedSettingsV11, recordedSettingsV12, recordedSettingsV13, recordedSettingsV14, type FixSettingsRecorded, type ReviewConfiguration, type ReviewConfigurationV5, type SettingsRecorded, type SettingsRecordedV2, type SettingsRecordedV3, type SettingsRecordedV4, type SettingsRecordedV5, type SettingsRecordedV6, type SettingsRecordedV7, type SettingsRecordedV8, type SettingsRecordedV9, type SettingsRecordedV10, type SettingsRecordedV11, type SettingsRecordedV12, type SettingsRecordedV13, type SettingsRecordedV14 } from '../checkpoint/events.ts';
import { recordedSetting } from '../checkpoint/settings-state.ts';
import { resolvedValue, type ResolvedSettings } from './resolve.ts';
import { defaultMinorValue, defaultPublishForm } from '../review/vocabulary.ts';
import { checkSettingNames, checkTimeoutMinutes, defaultApprovalPolicy, defaultExistingResponse, defaultGithubExecutable, defaultLanguage, defaultScope, isConfiguredRuntime, runtimeSettingNames, type Layer, type SettingName, type SettingValue } from './settings.ts';

/** A value as the record holds one: what a file or a flag gives is JSON-like. */
type JsonValue = SettingsRecorded['notFollowed'][number]['value'];

/** A setting version 1 of the record names. */
type RecordedNameV1 = SettingsRecorded['notFollowed'][number]['name'];

/** A setting version 2 of the record names. */
type RecordedNameV2 = SettingsRecordedV2['notFollowed'][number]['name'];

/** A setting version 3 of the record names. */
type RecordedNameV3 = SettingsRecordedV3['notFollowed'][number]['name'];

/** A setting version 4 of the record names. */
type RecordedNameV4 = SettingsRecordedV4['notFollowed'][number]['name'];

/** A setting version 5 of the record names. */
type RecordedNameV5 = SettingsRecordedV5['notFollowed'][number]['name'];

/** A setting version 6 of the record names. */
type RecordedNameV6 = SettingsRecordedV6['notFollowed'][number]['name'];

/** A setting version 7 of the record names. */
type RecordedNameV7 = SettingsRecordedV7['notFollowed'][number]['name'];
type RecordedNameV8 = SettingsRecordedV8['notFollowed'][number]['name'];
type RecordedNameV9 = SettingsRecordedV9['notFollowed'][number]['name'];
type RecordedNameV10 = SettingsRecordedV10['notFollowed'][number]['name'];
type RecordedNameV11 = SettingsRecordedV11['notFollowed'][number]['name'];
type RecordedNameV12 = SettingsRecordedV12['notFollowed'][number]['name'];
type RecordedNameV13 = SettingsRecordedV13['notFollowed'][number]['name'];
type RecordedNameV14 = SettingsRecordedV14['notFollowed'][number]['name'];

/** Whether version 1 of the record names a setting, as it names every setting these records hold. */
const namedByRecordV1 = (name: SettingName): name is RecordedNameV1 => (recordedSettingsV1.names as readonly string[]).includes(name);

/** Whether version 2 of the record names a setting. */
const namedByRecordV2 = (name: SettingName): name is RecordedNameV2 => (recordedSettingsV2.names as readonly string[]).includes(name);

/** Whether version 3 of the record names a setting. */
const namedByRecordV3 = (name: SettingName): name is RecordedNameV3 => (recordedSettingsV3.names as readonly string[]).includes(name);

/** Whether version 4 of the record names a setting. */
const namedByRecordV4 = (name: SettingName): name is RecordedNameV4 => (recordedSettingsV4.names as readonly string[]).includes(name);

/** Whether version 5 of the record names a setting. */
const namedByRecordV5 = (name: SettingName): name is RecordedNameV5 => (recordedSettingsV5.names as readonly string[]).includes(name);

/** Whether version 6 of the record names a setting. */
const namedByRecordV6 = (name: SettingName): name is RecordedNameV6 => (recordedSettingsV6.names as readonly string[]).includes(name);

/** Whether version 7 of the record names a setting. */
const namedByRecordV7 = (name: SettingName): name is RecordedNameV7 => (recordedSettingsV7.names as readonly string[]).includes(name);
const namedByRecordV8 = (name: SettingName): name is RecordedNameV8 => (recordedSettingsV8.names as readonly string[]).includes(name);
const namedByRecordV9 = (name: SettingName): name is RecordedNameV9 => (recordedSettingsV9.names as readonly string[]).includes(name);
const namedByRecordV10 = (name: SettingName): name is RecordedNameV10 => (recordedSettingsV10.names as readonly string[]).includes(name);
const namedByRecordV11 = (name: SettingName): name is RecordedNameV11 => (recordedSettingsV11.names as readonly string[]).includes(name);
const namedByRecordV12 = (name: SettingName): name is RecordedNameV12 => (recordedSettingsV12.names as readonly string[]).includes(name);
const namedByRecordV13 = (name: SettingName): name is RecordedNameV13 => (recordedSettingsV13.names as readonly string[]).includes(name);
const namedByRecordV14 = (name: SettingName): name is RecordedNameV14 => (recordedSettingsV14.names as readonly string[]).includes(name);

/** The settings version 2 of the record adds, which only a read-only run of a pull request records (R15, R20 of the review on the pull request). */
const recordV2Names: readonly SettingName[] = ['review.language', 'github.executable', 'github.args'];

/** The settings version 3 of the record adds, which only a read-only run of a pull request records (R1 of the review that approves). */
const recordV3Names: readonly SettingName[] = ['review.approval'];

/** The settings versions 4 and 5 of the record add, which every run of this engine records (R10 of what a review asks). */
const existingNames: readonly SettingName[] = recordedSettingsV4.existing;

/** The settings versions 6 and 7 of the record add, which every run of this engine records (TD9 of the design of a review that reads related repositories). */
const relatedNames: readonly SettingName[] = recordedSettingsV6.related;

/** A version of the record of the settings. */
export type SettingsRecordVersion = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14;

/** The settings version 11 of the record adds to version 10's, which only a read-only run of a pull request records (R1, R16 of the minor findings in the posted review). */
const minorNames: readonly SettingName[] = recordedSettingsV11.minor;

/** The settings each version of the record names beyond version 1's, one entry for each version (R10 of what a review asks): version 3 names version 2's with the policy, version 4 version 1's with the 3 settings of the response, and version 5 version 3's with them; version 10 names version 9's, as it adds only a value of the policy (TD4 of a policy that approves with any worst case); version 11 names version 10's with the 3 settings of the minor findings (TD5 of the minor findings in the posted review); versions 12 and 13 name version 8's and version 11's with the owner list (TD9 of the related repositories of a listed owner); version 14 names version 13's with the form of the posted review (TD2 of the review that gives requests). */
const addedNames: Record<SettingsRecordVersion, readonly SettingName[]> = {
  1: [],
  2: recordV2Names,
  3: [...recordV2Names, ...recordV3Names],
  4: existingNames,
  5: [...recordV2Names, ...recordV3Names, ...existingNames],
  6: [...existingNames, ...relatedNames],
  7: [...recordV2Names, ...recordV3Names, ...existingNames, ...relatedNames],
  8: [...existingNames, ...relatedNames, 'related.context'],
  9: [...recordV2Names, ...recordV3Names, ...existingNames, ...relatedNames, 'related.context'],
  10: [...recordV2Names, ...recordV3Names, ...existingNames, ...relatedNames, 'related.context'],
  11: [...recordV2Names, ...recordV3Names, ...existingNames, ...relatedNames, 'related.context', ...minorNames],
  12: [...existingNames, ...relatedNames, 'related.context', 'related.owners'],
  13: [...recordV2Names, ...recordV3Names, ...existingNames, ...relatedNames, 'related.context', ...minorNames, 'related.owners'],
  14: [...recordV2Names, ...recordV3Names, ...existingNames, ...relatedNames, 'related.context', ...minorNames, 'related.owners', 'publish.form'],
};

/** Identify the frozen record by the fields each version added. Starting
 * with record 4, each pair shares a feature and only the higher version
 * includes the approval policy of a read-only pull request review.
 * Version 10 has the names of version 9, so a record of version 10 reads
 * as version 9, whose names it holds; the fold tells the two apart by the
 * version of `review.configured` (TD7 of a policy that approves with any
 * worst case). Of the versions with no owner list, version 11 alone records
 * the settings of the minor findings (TD5 of the minor findings in the
 * posted review). Versions 12 and 13 record the owner list, and version 13
 * the settings of the minor findings too (TD9 of the related repositories
 * of a listed owner). Version 14 alone records the form of the posted
 * review (TD2 of the review that gives requests). */
export const settingsRecordVersion = (configuration: Pick<ReviewConfiguration, 'settings'>): SettingsRecordVersion => {
  if (configuration.settings === null) return 1;
  if ('publish.form' in configuration.settings.values) return 14;
  if ('related.owners' in configuration.settings.values) return 'publish.minor.fix' in configuration.settings.values ? 13 : 12;
  if ('publish.minor.fix' in configuration.settings.values) return 11;
  if ('related.context' in configuration.settings.values) return 'review.approval' in configuration.settings.values ? 9 : 8;
  // Versions 6 and 7, at `review.configured@19` and `@20`, record the 2 settings of the related repositories (TD9 of the design of a review that reads related repositories).
  if ('related.repositories' in configuration.settings.values) return 'review.approval' in configuration.settings.values ? 7 : 6;
  if ('findings.existing.major' in configuration.settings.values) return 'review.approval' in configuration.settings.values ? 5 : 4;
  if ('review.approval' in configuration.settings.values) return 3;
  return 'review.language' in configuration.settings.values ? 2 : 1;
};

/** A setting as a run recorded it: its value, and its layer, or null for a run configured before the settings existed, whose values came from the defaults or its flags, which the ledger does not tell apart. */
export interface RecordedSetting<V = unknown> {
  readonly value: V;
  readonly layer: Layer | null;
}

/** The settings a continuation records with the fix side (R6): the check commands, the check timeout and `tools.path`. */
export const fixSideNames: readonly SettingName[] = [...checkSettingNames, 'checks.timeout_minutes', 'tools.path'];

/**
 * The settings a run records, by what it is (R6): the ones that choose,
 * shape and run every review; the check settings only in a run that
 * fixes; the run budget always, null on a runtime that reports no cost;
 * the runtime's own models, executable and arguments; the Codex Windows
 * sandbox only where the run pins one; in version 2 of the record, the
 * language of the review and the executable of `gh` and its arguments
 * (R15, R20 of the review on the pull request); in version 3, the
 * policy of the review (R1 of the review that approves); in version 4,
 * version 1's with the 3 settings of the response, and in version 5,
 * version 3's with them (R10 of what a review asks). Each version names
 * its own settings, which `addedNames` lists, so version 4 names none
 * that version 2 adds.
 */
export function recordedNames(configuration: Pick<ReviewConfigurationV5, 'runtime' | 'fix' | 'codex'>, record: SettingsRecordVersion = 1): SettingName[] {
  const runtime = isConfiguredRuntime(configuration.runtime) ? Object.values(runtimeSettingNames(configuration.runtime)) : [];
  return [
    'review.base', 'scope.default', 'scope.exclude', 'tools.path', 'conventions.user_rules', 'budget.usd', 'run.concurrency',
    ...(configuration.fix ? [...checkSettingNames, 'checks.timeout_minutes' as const] : []),
    ...runtime,
    ...(configuration.codex === null ? [] : ['runtimes.codex.windows_sandbox' as const]),
    ...addedNames[record],
  ];
}

/** The most ignored settings a record names. */
export const maxRecordedIgnored = 256;

/** The longest name of an ignored setting a record holds. */
export const maxIgnoredNameLength = 1000;

/**
 * The ignored settings as a record holds them: at most 256, each name cut
 * to 1000 characters and an empty one written as its quotes. An operator's
 * or a clone's file can hold any name TOML takes, and the run must record
 * what it ignored without being refused for it.
 */
export function ignoredRecordOf(ignored: ResolvedSettings['ignored']): SettingsRecorded['ignored'] {
  return ignored.slice(0, maxRecordedIgnored).map((entry) => ({ ...entry, name: entry.name === '' ? '""' : entry.name.slice(0, maxIgnoredNameLength) }));
}

/** Where a record's settings came from, as both records hold it: the files, the state of the repository's file, the repository values not followed among the settings it records, and the settings ignored. */
function sourcesRecordOf(resolved: ResolvedSettings, names: readonly SettingName[]): Pick<SettingsRecorded, 'files' | 'repository' | 'notFollowed' | 'ignored'> {
  return {
    files: resolved.files.map((file) => ({ ...file })),
    repository: { ...resolved.repository },
    notFollowed: notFollowedOf(resolved, names, namedByRecordV1),
    ignored: ignoredRecordOf(resolved.ignored),
  };
}

/** The repository values a higher layer replaced, among the settings `names` gives that the record's version names. */
function notFollowedOf<N extends SettingName>(resolved: ResolvedSettings, names: readonly SettingName[], named: (name: SettingName) => name is N): { name: N; repository: JsonValue; value: JsonValue; layer: Layer }[] {
  return resolved.notFollowed.flatMap(({ name, repository, value, layer }) => (names.includes(name) && named(name) ? [{ name, repository: repository as JsonValue, value: value as JsonValue, layer }] : []));
}

/** The layers and replaced repository values of the settings a record's version names. */
function recordMetadataOf<N extends SettingName>(resolved: ResolvedSettings, names: readonly SettingName[], named: (name: SettingName) => name is N): { layers: Record<string, Layer>; notFollowed: ReturnType<typeof notFollowedOf<N>> } {
  return {
    layers: Object.fromEntries(names.map((name) => [name, resolved.values[name].layer])),
    notFollowed: notFollowedOf(resolved, names, named),
  };
}

/**
 * The block `review.configured@6` records for a run of this configuration
 * (R6): the files, the state of the repository's file, the values version
 * 5 has no field for, the layer of each recorded setting, the repository
 * values not followed and the settings ignored. A check setting is
 * recorded only in a run that fixes.
 */
export function settingsRecordOf(resolved: ResolvedSettings, configuration: Pick<ReviewConfigurationV5, 'runtime' | 'fix' | 'codex'>): SettingsRecorded {
  const checks = configuration.fix
    ? { 'checks.build': resolvedValue(resolved, 'checks.build'), 'checks.typecheck': resolvedValue(resolved, 'checks.typecheck'), 'checks.lint': resolvedValue(resolved, 'checks.lint'), 'checks.test': resolvedValue(resolved, 'checks.test') }
    : {};
  const names = recordedNames(configuration);
  return {
    ...sourcesRecordOf(resolved, names),
    values: {
      'review.base': resolvedValue(resolved, 'review.base'),
      'scope.default': resolvedValue(resolved, 'scope.default') ?? defaultScope,
      'scope.exclude': [...(resolvedValue(resolved, 'scope.exclude') ?? [])],
      'tools.path': [...(resolvedValue(resolved, 'tools.path') ?? [])],
      ...checks,
    },
    layers: Object.fromEntries(names.map((name) => [name, resolved.values[name].layer])),
  };
}

/**
 * Version 2 of the block, which `review.configured@10` records for a
 * read-only run of a pull request (R15, R20, TD8 of the review on the pull
 * request): version 1's, with the language of the review, which a resume
 * writes in and `publish` posts in whatever the files say by then, and
 * the executable of `gh` and its arguments as the settings gave them,
 * with their layers among the others'.
 */
export function settingsRecordV2Of(resolved: ResolvedSettings, configuration: Pick<ReviewConfigurationV5, 'runtime' | 'fix' | 'codex'>): SettingsRecordedV2 {
  const names = recordedNames(configuration, 2);
  const recorded = settingsRecordOf(resolved, configuration);
  return {
    ...recorded,
    values: {
      ...recorded.values,
      'review.language': resolvedValue(resolved, 'review.language') ?? defaultLanguage,
      'github.executable': resolvedValue(resolved, 'github.executable') ?? defaultGithubExecutable,
      'github.args': [...(resolvedValue(resolved, 'github.args') ?? [])],
    },
    layers: Object.fromEntries(names.map((name) => [name, resolved.values[name].layer])),
    notFollowed: notFollowedOf(resolved, names, namedByRecordV2),
  };
}

/**
 * Version 3 of the block, which `review.configured@16` records for a
 * read-only run of a pull request (R1, TD1 of the review that approves):
 * version 2's, with the policy of the review and its layer, which
 * `publish` reads from the record alone, whatever the files say by then.
 */
export function settingsRecordV3Of(resolved: ResolvedSettings, configuration: Pick<ReviewConfigurationV5, 'runtime' | 'fix' | 'codex'>): SettingsRecordedV3 {
  const names = recordedNames(configuration, 3);
  const recorded = settingsRecordV2Of(resolved, configuration);
  const policy = resolvedValue(resolved, 'review.approval') ?? defaultApprovalPolicy;
  // Versions 3 to 9 of the record hold the 3 values before minor-ok-any-worst-case, which only version 10 holds (R1 of a policy that approves with any worst case).
  if (policy === 'minor-ok-any-worst-case') throw new Error('review.approval resolved to minor-ok-any-worst-case, which only version 10 of the record holds');
  return {
    ...recorded,
    values: { ...recorded.values, 'review.approval': policy },
    layers: Object.fromEntries(names.map((name) => [name, resolved.values[name].layer])),
    notFollowed: notFollowedOf(resolved, names, namedByRecordV3),
  };
}

/** The values of the 3 settings of the response as the settings resolved them, each `act` when no file sets it (R5 of what a review asks). */
function existingValuesOf(resolved: ResolvedSettings): Pick<SettingsRecordedV4['values'], 'findings.existing.critical' | 'findings.existing.major' | 'findings.existing.minor'> {
  const critical = resolvedValue(resolved, 'findings.existing.critical') ?? defaultExistingResponse;
  // The registry's schema of the setting takes no `leave` (PD4 of what a review asks), so a resolved value never is.
  if (critical === 'leave') throw new Error('findings.existing.critical resolved to leave, which its schema refuses');
  return {
    'findings.existing.critical': critical,
    'findings.existing.major': resolvedValue(resolved, 'findings.existing.major') ?? defaultExistingResponse,
    'findings.existing.minor': resolvedValue(resolved, 'findings.existing.minor') ?? defaultExistingResponse,
  };
}

/**
 * Version 4 of the block, which `review.configured@17` records for a run
 * that fixes and a run whose scope names no pull request (R10, TD4 of
 * what a review asks): version 1's, with the 3 settings of the response
 * and their layers, which the demand of each finding reads from the
 * record alone, a continued run as well.
 */
export function settingsRecordV4Of(resolved: ResolvedSettings, configuration: Pick<ReviewConfigurationV5, 'runtime' | 'fix' | 'codex'>): SettingsRecordedV4 {
  const names = recordedNames(configuration, 4);
  const recorded = settingsRecordOf(resolved, configuration);
  return {
    ...recorded,
    values: { ...recorded.values, ...existingValuesOf(resolved) },
    layers: Object.fromEntries(names.map((name) => [name, resolved.values[name].layer])),
    notFollowed: notFollowedOf(resolved, names, namedByRecordV4),
  };
}

/**
 * Version 5 of the block, which `review.configured@18` records for a
 * read-only run of a pull request (R10, TD4 of what a review asks):
 * version 3's, with the 3 settings of the response and their layers.
 */
export function settingsRecordV5Of(resolved: ResolvedSettings, configuration: Pick<ReviewConfigurationV5, 'runtime' | 'fix' | 'codex'>): SettingsRecordedV5 {
  const names = recordedNames(configuration, 5);
  const recorded = settingsRecordV3Of(resolved, configuration);
  return {
    ...recorded,
    values: { ...recorded.values, ...existingValuesOf(resolved) },
    layers: Object.fromEntries(names.map((name) => [name, resolved.values[name].layer])),
    notFollowed: notFollowedOf(resolved, names, namedByRecordV5),
  };
}

/** The values of the 2 settings of the related repositories as the settings resolved them, each the empty list when no file sets it (R1, R9 of a review that reads related repositories). */
function relatedValuesOf(resolved: ResolvedSettings): Pick<SettingsRecordedV6['values'], 'related.repositories' | 'related.clones'> {
  return {
    'related.repositories': [...(resolvedValue(resolved, 'related.repositories') ?? [])],
    'related.clones': [...(resolvedValue(resolved, 'related.clones') ?? [])],
  };
}

/**
 * Version 6 of the block, which `review.configured@19` records for a run
 * that fixes and a run whose scope names no pull request (TD9 of the
 * design of a review that reads related repositories): version 4's, with
 * the permitted list and the local clones and their layers. The fold reads
 * the permitted list from the record alone, a resumed run as well.
 */
export function settingsRecordV6Of(resolved: ResolvedSettings, configuration: Pick<ReviewConfigurationV5, 'runtime' | 'fix' | 'codex'>): SettingsRecordedV6 {
  const names = recordedNames(configuration, 6);
  const recorded = settingsRecordV4Of(resolved, configuration);
  return {
    ...recorded,
    values: { ...recorded.values, ...relatedValuesOf(resolved) },
    layers: Object.fromEntries(names.map((name) => [name, resolved.values[name].layer])),
    notFollowed: notFollowedOf(resolved, names, namedByRecordV6),
  };
}

/**
 * Version 7 of the block, which `review.configured@20` records for a
 * read-only run of a pull request: version 5's, with the permitted list and
 * the local clones and their layers.
 */
export function settingsRecordV7Of(resolved: ResolvedSettings, configuration: Pick<ReviewConfigurationV5, 'runtime' | 'fix' | 'codex'>): SettingsRecordedV7 {
  const names = recordedNames(configuration, 7);
  const recorded = settingsRecordV5Of(resolved, configuration);
  return {
    ...recorded,
    values: { ...recorded.values, ...relatedValuesOf(resolved) },
    layers: Object.fromEntries(names.map((name) => [name, resolved.values[name].layer])),
    notFollowed: notFollowedOf(resolved, names, namedByRecordV7),
  };
}

export function settingsRecordV8Of(resolved: ResolvedSettings, configuration: Pick<ReviewConfigurationV5, 'runtime' | 'fix' | 'codex'>): SettingsRecordedV8 {
  const names = recordedNames(configuration, 8);
  const recorded = settingsRecordV6Of(resolved, configuration);
  return {
    ...recorded,
    values: { ...recorded.values, 'related.context': [...(resolvedValue(resolved, 'related.context') ?? [])] },
    ...recordMetadataOf(resolved, names, namedByRecordV8),
  };
}

export function settingsRecordV9Of(resolved: ResolvedSettings, configuration: Pick<ReviewConfigurationV5, 'runtime' | 'fix' | 'codex'>): SettingsRecordedV9 {
  const names = recordedNames(configuration, 9);
  const recorded = settingsRecordV7Of(resolved, configuration);
  return {
    ...recorded,
    values: { ...recorded.values, 'related.context': [...(resolvedValue(resolved, 'related.context') ?? [])] },
    ...recordMetadataOf(resolved, names, namedByRecordV9),
  };
}

/**
 * Version 10 of the block, which `review.configured@23` records for a
 * read-only run of a pull request (R1, TD4 of a policy that approves with
 * any worst case): version 9's names and values, with the policy of the
 * review from the 4 values, `minor-ok-any-worst-case` among them.
 */
export function settingsRecordV10Of(resolved: ResolvedSettings, configuration: Pick<ReviewConfigurationV5, 'runtime' | 'fix' | 'codex'>): SettingsRecordedV10 {
  const names = recordedNames(configuration, 10);
  const recorded = settingsRecordV2Of(resolved, configuration);
  return {
    ...recorded,
    values: {
      ...recorded.values,
      'review.approval': resolvedValue(resolved, 'review.approval') ?? defaultApprovalPolicy,
      ...existingValuesOf(resolved),
      ...relatedValuesOf(resolved),
      'related.context': [...(resolvedValue(resolved, 'related.context') ?? [])],
    },
    ...recordMetadataOf(resolved, names, namedByRecordV10),
  };
}

/**
 * Version 11 of the block, which `review.configured@24` records for a
 * read-only run of a pull request (R1, R16, TD5 of the minor findings in
 * the posted review): version 10's, with the value of each of the 2
 * settings of the minor findings, `individual` when no layer sets it or
 * the general setting, and the value of the general setting, null when no
 * layer sets it, each with its layer, which `publish` reads from the
 * record alone, whatever the files say by then.
 */
export function settingsRecordV11Of(resolved: ResolvedSettings, configuration: Pick<ReviewConfigurationV5, 'runtime' | 'fix' | 'codex'>): SettingsRecordedV11 {
  const names = recordedNames(configuration, 11);
  const recorded = settingsRecordV10Of(resolved, configuration);
  return {
    ...recorded,
    values: {
      ...recorded.values,
      'publish.minor.all': resolvedValue(resolved, 'publish.minor.all'),
      'publish.minor.fix': resolvedValue(resolved, 'publish.minor.fix') ?? defaultMinorValue,
      'publish.minor.ask': resolvedValue(resolved, 'publish.minor.ask') ?? defaultMinorValue,
    },
    ...recordMetadataOf(resolved, names, namedByRecordV11),
  };
}

/** The owner list as the settings resolved it, the empty list when no file sets it (R1 of the related repositories of a listed owner). */
const ownersValueOf = (resolved: ResolvedSettings): Pick<SettingsRecordedV12['values'], 'related.owners'> => ({ 'related.owners': [...(resolvedValue(resolved, 'related.owners') ?? [])] });

/**
 * Version 12 of the block, which `review.configured@25` records for a run
 * that fixes and a run whose scope names no pull request (R1, TD9 of the
 * related repositories of a listed owner): version 8's, with the owner list
 * and its layer. The fold reads the list from the record alone, a resumed
 * run as well.
 */
export function settingsRecordV12Of(resolved: ResolvedSettings, configuration: Pick<ReviewConfigurationV5, 'runtime' | 'fix' | 'codex'>): SettingsRecordedV12 {
  const names = recordedNames(configuration, 12);
  const recorded = settingsRecordV8Of(resolved, configuration);
  return {
    ...recorded,
    values: { ...recorded.values, ...ownersValueOf(resolved) },
    ...recordMetadataOf(resolved, names, namedByRecordV12),
  };
}

/**
 * Version 13 of the block, which `review.configured@26` records for a
 * read-only run of a pull request (R1, TD9 of the related repositories of a
 * listed owner): version 11's, with the owner list and its layer.
 */
export function settingsRecordV13Of(resolved: ResolvedSettings, configuration: Pick<ReviewConfigurationV5, 'runtime' | 'fix' | 'codex'>): SettingsRecordedV13 {
  const names = recordedNames(configuration, 13);
  const recorded = settingsRecordV11Of(resolved, configuration);
  return {
    ...recorded,
    values: { ...recorded.values, ...ownersValueOf(resolved) },
    ...recordMetadataOf(resolved, names, namedByRecordV13),
  };
}

/**
 * Version 14 of the block, which `review.configured@27` and `@28` record for a
 * read-only run of a pull request (R1, TD2 of the review that gives
 * requests): version 13's, with the form of the posted review and its
 * layer, which `publish` and the writer's task read from the record alone,
 * whatever the files say by then.
 */
export function settingsRecordV14Of(resolved: ResolvedSettings, configuration: Pick<ReviewConfigurationV5, 'runtime' | 'fix' | 'codex'>): SettingsRecordedV14 {
  const names = recordedNames(configuration, 14);
  const recorded = settingsRecordV13Of(resolved, configuration);
  return {
    ...recorded,
    values: { ...recorded.values, 'publish.form': resolvedValue(resolved, 'publish.form') ?? defaultPublishForm },
    ...recordMetadataOf(resolved, names, namedByRecordV14),
  };
}

/** The fix side a continuation records (R6, R7): the check commands and `tools.path` with their layers, the layer of the check timeout, whose value the pin's `checks` holds, and where it took them from: the files, the repository's file, the fix side's values not followed and the settings ignored. */
export function fixSettingsRecordOf(resolved: ResolvedSettings): FixSettingsRecorded {
  return {
    ...sourcesRecordOf(resolved, fixSideNames),
    values: {
      'checks.build': resolvedValue(resolved, 'checks.build'),
      'checks.typecheck': resolvedValue(resolved, 'checks.typecheck'),
      'checks.lint': resolvedValue(resolved, 'checks.lint'),
      'checks.test': resolvedValue(resolved, 'checks.test'),
      'tools.path': [...(resolvedValue(resolved, 'tools.path') ?? [])],
    },
    layers: {
      'checks.build': resolved.values['checks.build'].layer,
      'checks.typecheck': resolved.values['checks.typecheck'].layer,
      'checks.lint': resolved.values['checks.lint'].layer,
      'checks.test': resolved.values['checks.test'].layer,
      'checks.timeout_minutes': resolved.values['checks.timeout_minutes'].layer,
      'tools.path': resolved.values['tools.path'].layer,
    },
  };
}

/** The value version 5 records in a field of its own for a setting, or undefined for a setting it has no field for. */
function fieldValue(configuration: ReviewConfiguration, name: SettingName): unknown {
  const runtime = isConfiguredRuntime(configuration.runtime) ? runtimeSettingNames(configuration.runtime) : null;
  switch (name) {
    case 'run.concurrency':
      return configuration.concurrency;
    case 'budget.usd':
      return configuration.runBudgetUsd;
    case 'checks.timeout_minutes':
      return configuration.checks === null ? null : checkTimeoutMinutes(configuration.checks.timeoutMs);
    case 'conventions.user_rules':
      return configuration.survey.userRules;
    case 'runtimes.codex.windows_sandbox':
      return configuration.codex?.windowsSandbox ?? null;
    default:
      if (runtime === null || !name.startsWith(`runtimes.${configuration.runtime}.`)) return name.startsWith('runtimes.') ? null : undefined;
      if (name === runtime.strong) return configuration.models.strong;
      if (name === runtime.fast) return configuration.models.fast;
      if (name === runtime.executable) return configuration.executable;
      return configuration.executableArgs;
  }
}

/** A recorded setting no version 5 field holds, as a run recorded before the settings reads: nothing excluded, no tool directory, no base or default scope named, no check settled by a setting, and, for a run recorded before a review read related repositories, the empty permitted list and no local clone (R21 of it), and for one recorded before the owner list, the empty owner list (R15 of the related repositories of a listed owner). */
const unrecorded = (name: SettingName): unknown => (name === 'scope.exclude' || name === 'tools.path' || name === 'related.repositories' || name === 'related.owners' || name === 'related.clones' || name === 'related.context' ? [] : null);

/**
 * One setting as a run recorded it (R6, R17), whichever version recorded
 * the run: the value from version 5's field where it has one, else from
 * the records as `recordedSetting` reads them, the fix side of a
 * continuation first for the settings it records; the layer from the
 * same record, as the fold reads a plan of checks against it. A run
 * configured before the settings reads as its defaults and flags, with
 * no layer; a setting of another runtime than the run's has no value.
 */
export function settingOf<N extends SettingName>(configuration: ReviewConfiguration, name: N): RecordedSetting<SettingValue<N>> {
  const recorded = recordedSetting(configuration, name);
  const layer = recorded?.layer ?? null;
  const field = fieldValue(configuration, name);
  if (field !== undefined) return { value: field as SettingValue<N>, layer };
  return { value: (recorded?.value === undefined ? unrecorded(name) : recorded.value) as SettingValue<N>, layer };
}
