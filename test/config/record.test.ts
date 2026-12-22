import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';
import { z } from 'zod';
import { fixSettingsRecordedV1, languageTagSchemaV1, recordedSettingsV1, recordedSettingsV2, recordedSettingsV3, recordedSettingsV4, recordedSettingsV5, recordedSettingsV6, recordedSettingsV7, recordedSettingsV8, recordedSettingsV9, recordedSettingsV10, recordedSettingsV11, recordedSettingsV12, recordedSettingsV13, recordedSettingsV14, reviewConfiguredV6, reviewConfiguredV9, reviewConfiguredV15, reviewConfiguredV16, reviewConfiguredV22, reviewConfiguredV21, reviewConfiguredV23, reviewConfiguredV24, reviewConfiguredV25, reviewConfiguredV26, reviewConfiguredV27, settingsRecordedV1, type ReviewConfiguration } from '../../src/checkpoint/events.ts';
import { recordedSetting } from '../../src/checkpoint/settings-state.ts';
import { repositoryConfigPath, type ConfigFile } from '../../src/config/files.ts';
import { fixSettingsRecordOf, recordedNames, settingOf, settingsRecordOf, settingsRecordV2Of, settingsRecordV3Of, settingsRecordV9Of, settingsRecordV8Of, settingsRecordV10Of, settingsRecordV11Of, settingsRecordV12Of, settingsRecordV13Of, settingsRecordV14Of, settingsRecordVersion } from '../../src/config/record.ts';
import { flagLayerOf, noFlags, resolveSettings, type FlagLayer } from '../../src/config/resolve.ts';
import { checkSettingNames, languageTagSchema, layers, fileLayers, scopeDefaults, settingNames, settings, type SettingName } from '../../src/config/settings.ts';
import { repositoryRolesRoot } from '../../src/roles/assemble.ts';
import { readPolicy } from '../../src/review/policy.ts';
import { approvalPolicies, minorValues, publishForms } from '../../src/review/vocabulary.ts';
import { configuration, pin, readOnlyReported, settingsBlock, settingsConfigured } from '../helpers/review-history.ts';

const policy = readPolicy(repositoryRolesRoot());

/** The values the setting of the form of the review takes. */
const formsTaken = publishForms.filter((form) => settings['publish.form'].value.safeParse(form).success);
const commit = '1'.repeat(40);

const file = (layer: ConfigFile['layer'], values: Partial<Record<SettingName, unknown>>): ConfigFile => ({
  layer,
  path: layer === 'repository' ? repositoryConfigPath : resolve(`/${layer}.toml`),
  sha256: 'a'.repeat(64),
  commit: layer === 'repository' ? commit : null,
  values: new Map(Object.entries(values) as [SettingName, unknown][]),
  ignored: layer === 'operator' ? ['report.formats'] : [],
});

const resolved = (files: readonly ConfigFile[] = [], flags: FlagLayer = noFlags, runtime = 'claude') =>
  resolveSettings({ policy, runtime, costInUsd: runtime === 'claude', files, flags, repository: files.some((entry) => entry.layer === 'repository') ? { state: 'read', commit } : { state: 'absent', commit }, worktree: resolve('/w'), originHead: () => 'origin/main' });

/** A version 5 payload, as a run configured with the policy's values pins it. */
const v5 = (fix: boolean, runtime = 'claude') => ({
  runtime,
  executable: '/bin/claude',
  executableArgs: ['--x'],
  version: '2.1.310',
  models: { strong: 'opus', fast: 'sonnet' },
  roles: [{ role: 'triage', model: 'opus', effort: 'high' as const, budgetUsd: 8, timeoutMs: 600_000 }],
  rolesDigest: 'd'.repeat(64),
  concurrency: 4,
  runBudgetUsd: runtime === 'claude' ? 60 : null,
  fix,
  checks: fix ? { timeoutMs: 1_200_000 } : null,
  fixes: fix ? { batchSize: 4 } : null,
  survey: { userRules: 'judge' as const },
  codex: runtime === 'codex' ? { windowsSandbox: 'none' as const } : null,
});

describe('the record of the settings', () => {
  it('freezes in the events the registry\'s names, layers and values of scope.default', () => {
    const existing = ['findings.existing.critical', 'findings.existing.major', 'findings.existing.minor'];
    const related = ['related.repositories', 'related.clones'];
    const minor = ['publish.minor.all', 'publish.minor.fix', 'publish.minor.ask'];
    assert.deepEqual([...recordedSettingsV14.names], settingNames, 'version 14 of the record has each name of the registry');
    assert.deepEqual([...recordedSettingsV14.names], [...recordedSettingsV13.names, 'publish.form'], 'version 14 of the record added the form of the review to version 13, and nothing else');
    assert.deepEqual([...recordedSettingsV14.publishForms], [...publishForms], 'the record takes the values the form of the review has');
    assert.deepEqual([...recordedSettingsV11.names], recordedSettingsV13.names.filter((name) => name !== 'related.owners'), 'version 13 of the record added the owner list to version 11, and nothing else');
    assert.deepEqual([...recordedSettingsV8.names], recordedSettingsV12.names.filter((name) => name !== 'related.owners'), 'version 12 of the record added the owner list to version 8, and nothing else');
    assert.deepEqual([...recordedSettingsV11.names], [...recordedSettingsV10.names, ...minor], 'version 11 of the record added the 3 settings of the minor findings to version 10, and nothing else');
    assert.deepEqual([...recordedSettingsV11.minor], minor, 'version 11 of the record lists the 3 settings of the minor findings it added');
    assert.deepEqual([...recordedSettingsV11.minorValues], [...minorValues],'the record takes the values the settings of the minor findings take');
    assert.deepEqual([...recordedSettingsV9.names], settingNames.filter((name) => name !== 'related.owners' && name !== 'publish.form' && !minor.includes(name)), 'version 9 of the record has each name of the registry but the owner list, the 3 settings of the minor findings and the form of the review');
    assert.deepEqual(recordedSettingsV8.names.filter((name) => name !== 'related.context'), recordedSettingsV6.names);
    assert.deepEqual([...recordedSettingsV7.names], settingNames.filter((name) => name !== 'related.context' && name !== 'related.owners' && name !== 'publish.form' && !minor.includes(name)));
    assert.deepEqual([...recordedSettingsV6.names], recordedSettingsV7.names.filter((name) => !['review.language', 'review.approval', 'github.executable', 'github.args'].includes(name)), 'version 6 of the record added the 2 settings of the related repositories to version 4, and nothing else');
    assert.deepEqual([...recordedSettingsV5.names], recordedSettingsV7.names.filter((name) => !related.includes(name)), 'version 7 of the record added the 2 settings of the related repositories to version 5, and nothing else');
    assert.deepEqual([...recordedSettingsV4.names], recordedSettingsV5.names.filter((name) => !['review.language', 'review.approval', 'github.executable', 'github.args'].includes(name)), 'version 4 of the record added the 3 settings of the response to version 1, and nothing else');
    assert.deepEqual([...recordedSettingsV4.existing], existing);
    assert.deepEqual([...recordedSettingsV3.names], recordedSettingsV5.names.filter((name) => !existing.includes(name)), 'version 5 of the record added the 3 settings of the response to version 3, and nothing else');
    assert.deepEqual([...recordedSettingsV2.names], recordedSettingsV3.names.filter((name) => name !== 'review.approval'), 'version 3 of the record added the policy of the review, and nothing else');
    assert.deepEqual([...recordedSettingsV1.names], recordedSettingsV3.names.filter((name) => !['review.language', 'review.approval', 'github.executable', 'github.args'].includes(name)), 'version 2 of the record added the language and the executable of gh with its arguments, and nothing else');
    assert.deepEqual([...recordedSettingsV10.approvalPolicies], [...approvalPolicies], 'the record takes the values of the policy the setting takes');
    assert.deepEqual([...recordedSettingsV3.approvalPolicies], approvalPolicies.filter((value) => value !== 'minor-ok-any-worst-case'), 'version 10 of the record added minor-ok-any-worst-case to the values of version 3, and nothing else');
    assert.deepEqual(recordedSettingsV10.names, recordedSettingsV9.names, 'version 10 of the record adds no name');
    assert.deepEqual([...recordedSettingsV1.layers], [...layers]);
    assert.deepEqual([...recordedSettingsV1.fileLayers], [...fileLayers]);
    assert.deepEqual([...recordedSettingsV1.scopeDefaults], [...scopeDefaults]);
    assert.deepEqual([...recordedSettingsV1.checkNames], checkSettingNames);
    assert.deepEqual(z.toJSONSchema(languageTagSchemaV1), z.toJSONSchema(languageTagSchema), 'the record takes the language tags the setting takes');
  });

  it('records the settings that shape every run, the checks only in a fix run, and only the run\'s runtime\'s', () => {
    const readOnly = recordedNames(v5(false));
    assert.ok(!readOnly.some((name) => name.startsWith('checks.')), 'a read-only run records no check setting');
    assert.ok(!readOnly.some((name) => name.startsWith('runtimes.codex.')));
    const fixing = recordedNames(v5(true));
    for (const name of [...checkSettingNames, 'checks.timeout_minutes'] as const) assert.ok(fixing.includes(name), name);
    const codex = recordedNames(v5(false, 'codex'));
    assert.ok(codex.includes('runtimes.codex.windows_sandbox'));
    assert.ok(!codex.some((name) => name.startsWith('runtimes.claude.')));
    assert.ok(!recordedNames({ ...v5(false, 'codex'), codex: null }).includes('runtimes.codex.windows_sandbox'), 'a Codex run off Windows pins no sandbox');
  });

  it('names at each version of the record the settings that version adds to version 1, and only the ones it names (R10 of what a review asks)', () => {
    const v2 = ['review.language', 'github.executable', 'github.args'];
    const existing = ['findings.existing.critical', 'findings.existing.major', 'findings.existing.minor'];
    const related = ['related.repositories', 'related.clones'];
    const versions = [
      { version: 1, record: recordedSettingsV1, added: [] },
      { version: 2, record: recordedSettingsV2, added: v2 },
      { version: 3, record: recordedSettingsV3, added: [...v2, 'review.approval'] },
      { version: 4, record: recordedSettingsV4, added: existing },
      { version: 5, record: recordedSettingsV5, added: [...v2, 'review.approval', ...existing] },
      { version: 6, record: recordedSettingsV6, added: [...existing, ...related] },
      { version: 7, record: recordedSettingsV7, added: [...v2, 'review.approval', ...existing, ...related] },
      { version: 8, record: recordedSettingsV8, added: [...existing, ...related, 'related.context'] },
      { version: 9, record: recordedSettingsV9, added: [...v2, 'review.approval', ...existing, ...related, 'related.context'] },
      { version: 10, record: recordedSettingsV10, added: [...v2, 'review.approval', ...existing, ...related, 'related.context'] },
      { version: 11, record: recordedSettingsV11, added: [...v2, 'review.approval', ...existing, ...related, 'related.context', 'publish.minor.all', 'publish.minor.fix', 'publish.minor.ask'] },
      { version: 12, record: recordedSettingsV12, added: [...existing, ...related, 'related.context', 'related.owners'] },
      { version: 13, record: recordedSettingsV13, added: [...v2, 'review.approval', ...existing, ...related, 'related.context', 'publish.minor.all', 'publish.minor.fix', 'publish.minor.ask', 'related.owners'] },
      { version: 14, record: recordedSettingsV14, added: [...v2, 'review.approval', ...existing, ...related, 'related.context', 'publish.minor.all', 'publish.minor.fix', 'publish.minor.ask', 'related.owners', 'publish.form'] },
    ] as const;
    for (const configuration of [v5(true), v5(true, 'codex')]) {
      const first = recordedNames(configuration);
      for (const { version, record, added } of versions) {
        const names = recordedNames(configuration, version);
        assert.deepEqual(names, [...first, ...added], `version ${version}`);
        assert.deepEqual(names.filter((name) => !(record.names as readonly string[]).includes(name)), [], `version ${version} of the record names each of them`);
      }
    }
  });

  it('builds a block version 6 records, for a read-only and a fix run, with a file, a flag and a value not followed', () => {
    const settings = resolved([file('repository', { 'checks.test': 'npm test', 'scope.exclude': ['dist/**'] }), file('operator', { 'run.concurrency': 2 })], flagLayerOf([{ name: 'checks.test', value: 'npm run test:fast', flag: '--check' }]));
    for (const fix of [false, true]) {
      const block = settingsRecordOf(settings, v5(fix));
      const parsed = reviewConfiguredV6.safeParse({ ...v5(fix), settings: block });
      assert.ok(parsed.success, parsed.success ? '' : parsed.error.message);
      assert.deepEqual(Object.keys(block.layers).sort(), recordedNames(v5(fix)).sort());
      assert.equal(block.layers['run.concurrency'], 'operator');
      assert.deepEqual(block.values['scope.exclude'], ['dist/**']);
      assert.deepEqual(block.notFollowed.map((entry) => entry.name), fix ? ['checks.test'] : [], 'a check setting is not followed only where the run records it');
      assert.deepEqual(block.ignored.map((entry) => entry.name), ['report.formats']);
    }
    assert.equal(settingsRecordOf(settings, v5(true)).values['checks.test'], 'npm run test:fast');
  });

  it('records version 1 of the record for every run the engine configures, whatever the files say of the language and of gh (R5 of the review on the pull request)', () => {
    const settings = resolved([
      file('repository', { 'review.language': 'ko' }),
      file('operator', { 'github.executable': '/opt/gh/bin/gh', 'github.args': ['--hostname', 'ghe.example.com'] }),
      file('clone', { 'review.language': 'en' }),
    ]);
    assert.deepEqual(settings.notFollowed.map((entry) => entry.name), ['review.language'], 'the resolution sees the language the run does not follow');
    for (const configuration of [v5(false), v5(true), v5(false, 'codex')]) {
      const block = settingsRecordOf(settings, configuration);
      assert.ok(settingsRecordedV1.safeParse(block).success, 'the block is version 1 of the record');
      assert.ok(reviewConfiguredV9.safeParse({ ...configuration, settings: block }).success, 'and version 9 of the configuration holds it');
      assert.deepEqual(Object.keys(block.layers).filter((name) => !(recordedSettingsV1.names as readonly string[]).includes(name)), []);
      assert.deepEqual(block.notFollowed, [], 'the language the run does not record is no value it did not follow');
    }
    const side = fixSettingsRecordOf(settings);
    assert.ok(fixSettingsRecordedV1.safeParse(side).success, 'the fix side keeps version 1');
    assert.deepEqual(side.notFollowed, []);
  });

  it('records the policy of the review and its layer at version 3 of the record, which review.configured@16 holds, with the value of the repository\'s file it did not follow (R1, TD1 of the review that approves)', () => {
    const repository = resolved([file('repository', { 'review.approval': 'clean' })]);
    const block = settingsRecordV3Of(repository, v5(false));
    assert.equal(block.values['review.approval'], 'clean');
    assert.equal(block.layers['review.approval'], 'repository');
    assert.ok(reviewConfiguredV16.safeParse({ ...v5(false), settings: block }).success, 'version 16 of the configuration holds it');
    assert.ok(!reviewConfiguredV15.safeParse({ ...v5(false), settings: block }).success, 'and version 15 does not');
    assert.equal(settingsRecordVersion({ settings: block }), 3);
    assert.deepEqual(recordedNames(v5(false), 3).filter((name) => !recordedNames(v5(false), 2).includes(name)), ['review.approval']);
    const flagged = resolved([file('repository', { 'review.approval': 'never' }), file('operator', { 'review.approval': 'clean' })], flagLayerOf([{ name: 'review.approval', value: 'minor-ok', flag: '--set' }]));
    const replaced = settingsRecordV3Of(flagged, v5(false));
    assert.deepEqual([replaced.values['review.approval'], replaced.layers['review.approval']], ['minor-ok', 'flag']);
    assert.deepEqual(replaced.notFollowed, [{ name: 'review.approval', repository: 'never', value: 'minor-ok', layer: 'flag' }]);
    const operator = settingsRecordV3Of(resolved([file('operator', { 'review.approval': 'minor-ok' })]), v5(false));
    assert.deepEqual([operator.values['review.approval'], operator.layers['review.approval'], operator.notFollowed], ['minor-ok', 'operator', []], 'the operator\'s file sets the policy when the repository\'s file sets none (PD24)');
    const nothing = settingsRecordV3Of(resolved(), v5(false));
    assert.deepEqual([nothing.values['review.approval'], nothing.layers['review.approval']], ['never', 'default']);
    assert.deepEqual(settingsRecordV2Of(repository, v5(false)).notFollowed, [], 'version 2 records no policy');
  });

  it('records each of the 4 values of the policy at version 10 of the record, from each layer, which review.configured@23 holds (R1, TD4 of a policy that approves with any worst case)', () => {
    for (const value of approvalPolicies) {
      const fromFiles = (['repository', 'operator', 'clone', 'invocation'] as const).map((layer) => [layer, resolved([file(layer, { 'review.approval': value })])] as const);
      const fromFlag = ['flag', resolved([], flagLayerOf([{ name: 'review.approval', value, flag: '--set' }]))] as const;
      for (const [layer, settings] of [...fromFiles, fromFlag]) {
        const block = settingsRecordV10Of(settings, v5(false));
        assert.deepEqual([block.values['review.approval'], block.layers['review.approval']], [value, layer], `${value} from ${layer}`);
        const parsed = reviewConfiguredV23.safeParse({ ...v5(false), settings: block });
        assert.ok(parsed.success, parsed.success ? '' : parsed.error.message);
        assert.equal(settingsRecordVersion({ settings: block }), 9, 'version 10 reads as version 9, whose names it holds');
        if (value === 'minor-ok-any-worst-case') {
          assert.ok(!reviewConfiguredV22.safeParse({ ...v5(false), settings: block }).success, 'version 22 does not take the new value');
          assert.throws(() => settingsRecordV9Of(settings, v5(false)), /only version 10 of the record holds/);
        } else {
          assert.deepEqual(block, settingsRecordV9Of(settings, v5(false)), `with ${value}, version 10 holds what version 9 holds`);
        }
      }
    }
  });

  it('records the 3 settings of the minor findings at version 11 of the record, from each layer and from the general setting, which review.configured@24 holds (R1, R16, TD5 of the minor findings in the posted review)', () => {
    const minor = ['publish.minor.all', 'publish.minor.fix', 'publish.minor.ask'] as const;
    const recordOf = (settings: ReturnType<typeof resolved>) => {
      const block = settingsRecordV11Of(settings, v5(false));
      const parsed = reviewConfiguredV24.safeParse({ ...v5(false), settings: block });
      assert.ok(parsed.success, parsed.success ? '' : parsed.error.message);
      assert.equal(settingsRecordVersion({ settings: block }), 11);
      assert.equal(reviewConfiguredV23.safeParse({ ...v5(false), settings: block }).success, false, 'version 23 does not take them');
      return block;
    };
    const nothing = recordOf(resolved());
    assert.deepEqual(minor.map((name) => [nothing.values[name], nothing.layers[name]]), [[null, 'default'], ['individual', 'default'], ['individual', 'default']]);
    const older = settingsRecordV10Of(resolved(), v5(false));
    assert.deepEqual([nothing.files, nothing.repository, nothing.notFollowed, nothing.ignored], [older.files, older.repository, older.notFollowed, older.ignored], 'the rest of the record is version 10\'s');
    for (const value of minorValues) {
      const fromFiles = (['repository', 'operator', 'clone', 'invocation'] as const).map((layer) => [layer, resolved([file(layer, { 'publish.minor.fix': value, 'publish.minor.ask': value })])] as const);
      const fromFlag = ['flag', resolved([], flagLayerOf([{ name: 'publish.minor.fix', value, flag: '--set' }, { name: 'publish.minor.ask', value, flag: '--set' }]))] as const;
      for (const [layer, settings] of [...fromFiles, fromFlag]) {
        const block = recordOf(settings);
        assert.deepEqual(minor.map((name) => [block.values[name], block.layers[name]]), [[null, 'default'], [value, layer], [value, layer]], `${value} from ${layer}`);
      }
      const general = recordOf(resolved([file('operator', { 'publish.minor.all': value })]));
      assert.deepEqual(minor.map((name) => [general.values[name], general.layers[name]]), [[value, 'operator'], [value, 'operator'], [value, 'operator']], `${value} from the general setting`);
    }
    const flagged = recordOf(resolved([file('repository', { 'publish.minor.all': 'listed' })], flagLayerOf([{ name: 'publish.minor.ask', value: 'counted', flag: '--set' }])));
    assert.deepEqual(flagged.notFollowed, [{ name: 'publish.minor.ask', repository: 'listed', value: 'counted', layer: 'flag' }], 'a flag over the general setting of the repository\'s file is a value not followed of the setting, and not of the general setting (R16)');
  });

  it('records the owner list with its layer at version 12 of the record for a run of no pull request and at version 13 for one, which review.configured@25 and @26 hold (R1, TD9 of the related repositories of a listed owner)', () => {
    const cases = [
      { recordOf: settingsRecordV12Of, olderOf: settingsRecordV8Of, schema: reviewConfiguredV25, older: reviewConfiguredV21, other: reviewConfiguredV26, version: 12, fixes: [false, true] },
      { recordOf: settingsRecordV13Of, olderOf: settingsRecordV11Of, schema: reviewConfiguredV26, older: reviewConfiguredV24, other: reviewConfiguredV25, version: 13, fixes: [false] },
    ] as const;
    for (const { recordOf, olderOf, schema, older, other, version, fixes } of cases) {
      for (const fix of fixes) {
        const recorded = (settings: ReturnType<typeof resolved>) => {
          const block = recordOf(settings, v5(fix));
          const parsed = schema.safeParse({ ...v5(fix), settings: block });
          assert.ok(parsed.success, parsed.success ? '' : parsed.error.message);
          assert.equal(older.safeParse({ ...v5(fix), settings: block }).success, false, 'the version before does not take the owner list');
          assert.equal(other.safeParse({ ...v5(fix), settings: block }).success, false, 'the version of the other kind of run does not take the record');
          assert.equal(settingsRecordVersion({ settings: block }), version);
          return block;
        };
        const nothing = recorded(resolved());
        assert.deepEqual([nothing.values['related.owners'], nothing.layers['related.owners']], [[], 'default']);
        const before = olderOf(resolved(), v5(fix));
        const without = (record: object): Record<string, unknown> => Object.fromEntries(Object.entries(record).filter(([name]) => name !== 'related.owners'));
        const recordedLayers = without(nothing.layers);
        assert.deepEqual({ ...nothing, values: without(nothing.values), layers: recordedLayers }, before, 'the rest of the record is the one of the version before');
        for (const layer of ['repository', 'operator', 'clone', 'invocation'] as const) {
          const block = recorded(resolved([file(layer, { 'related.owners': ['github.com/acme', 'git.example.com/Shop'] })]));
          assert.deepEqual([block.values['related.owners'], block.layers['related.owners']], [['github.com/acme', 'git.example.com/Shop'], layer]);
        }
        const { notFollowed } = recorded(resolved([file('repository', { 'related.owners': ['github.com/acme'] }), file('clone', { 'related.owners': [] })]));
        assert.deepEqual(notFollowed, [{ name: 'related.owners', repository: ['github.com/acme'], value: [], layer: 'clone' }], 'a list of the repository\'s file that the run did not follow');
        // The record refuses what the setting refuses.
        for (const owners of [['GitHub.com/acme'], ['github.com/acme', 'github.com/ACME'], ['github.com/*'], ['github.com'], Array.from({ length: 51 }, (_, index) => `github.com/o${String(index)}`)]) {
          assert.equal(schema.safeParse({ ...v5(fix), settings: { ...nothing, values: { ...nothing.values, 'related.owners': owners } } }).success, false, JSON.stringify(owners.slice(0, 2)));
        }
        assert.equal(schema.safeParse({ ...v5(fix), settings: { ...nothing, layers: recordedLayers } }).success, false, 'the layer of the owner list is recorded');
      }
    }
  });

  it('records the form of the review with its layer at version 14 of the record, from each layer, which review.configured@27 holds (R1, TD1 of the review that gives requests)', () => {
    const recorded = (settings: ReturnType<typeof resolved>) => {
      const block = settingsRecordV14Of(settings, v5(false));
      const parsed = reviewConfiguredV27.safeParse({ ...v5(false), settings: block });
      assert.ok(parsed.success, parsed.success ? '' : parsed.error.message);
      assert.equal(settingsRecordVersion({ settings: block }), 14);
      assert.equal(reviewConfiguredV26.safeParse({ ...v5(false), settings: block }).success, false, 'version 26 does not take the form');
      return block;
    };
    const nothing = recorded(resolved());
    assert.deepEqual([nothing.values['publish.form'], nothing.layers['publish.form']], ['report', 'default']);
    const without = (record: object): Record<string, unknown> => Object.fromEntries(Object.entries(record).filter(([name]) => name !== 'publish.form'));
    assert.deepEqual({ ...nothing, values: without(nothing.values), layers: without(nothing.layers) }, settingsRecordV13Of(resolved(), v5(false)), 'the rest of the record is version 13\'s');
    for (const value of formsTaken) {
      const fromFiles = (['repository', 'operator', 'clone', 'invocation'] as const).map((layer) => [layer, resolved([file(layer, { 'publish.form': value })])] as const);
      const fromFlag = ['flag', resolved([], flagLayerOf([{ name: 'publish.form', value, flag: '--set' }]))] as const;
      for (const [layer, settings] of [...fromFiles, fromFlag]) {
        const block = recorded(settings);
        assert.deepEqual([block.values['publish.form'], block.layers['publish.form']], [value, layer], `${value} from ${layer}`);
      }
    }
    // The record takes both forms and no other value, and the record of version 13 stays without the form.
    const withForm = (value: unknown): boolean => reviewConfiguredV27.safeParse({ ...v5(false), settings: { ...nothing, values: { ...nothing.values, 'publish.form': value } } }).success;
    for (const value of publishForms) assert.equal(withForm(value), true, value);
    for (const value of ['Report', 'request', '', null, true]) assert.equal(withForm(value), false, JSON.stringify(value));
    assert.equal(reviewConfiguredV27.safeParse({ ...v5(false), settings: { ...nothing, layers: without(nothing.layers) } }).success, false, 'the layer of the form is recorded');
    assert.equal(reviewConfiguredV27.safeParse({ ...v5(false), settings: settingsRecordV13Of(resolved(), v5(false)) }).success, false, 'and a record without the form is not version 14\'s');
  });

  it('builds the fix side a version 2 pin records', () => {
    const side = fixSettingsRecordOf(resolved([file('clone', { 'tools.path': ['bin'], 'checks.lint': false })]));
    assert.ok(fixSettingsRecordedV1.safeParse(side).success);
    assert.deepEqual(side.values['tools.path'], [resolve('/w/bin')]);
    assert.equal(side.values['checks.lint'], false);
    assert.equal(side.layers['checks.lint'], 'clone');
    assert.equal(side.layers['checks.timeout_minutes'], 'default');
  });

  it('records the same sources in the block and the fix side, each with only its own settings not followed', () => {
    const settings = resolved([file('repository', { 'checks.test': 'npm test', 'scope.exclude': ['dist/**'] }), file('operator', { 'run.concurrency': 2 }), file('clone', { 'scope.exclude': ['build/**'] })], flagLayerOf([{ name: 'checks.test', value: 'npm run test:fast', flag: '--check' }]));
    const block = settingsRecordOf(settings, v5(true));
    const side = fixSettingsRecordOf(settings);
    assert.deepEqual(block.notFollowed.map((entry) => entry.name).sort(), ['checks.test', 'scope.exclude']);
    assert.deepEqual(side.notFollowed, [{ name: 'checks.test', repository: 'npm test', value: 'npm run test:fast', layer: 'flag' }], 'the fix side records no value it does not record');
    assert.deepEqual({ files: side.files, repository: side.repository, ignored: side.ignored }, { files: block.files, repository: block.repository, ignored: block.ignored });
    assert.equal(side.files.length, 3);
    assert.deepEqual(side.ignored.map((entry) => entry.name), ['report.formats']);
  });
});

describe('settingOf', () => {
  it('reads a run configured before the settings as its defaults and flags, with no layer (R17)', () => {
    const recorded: ReviewConfiguration = { ...configuration, settings: null, fixSettings: null };
    assert.deepEqual(settingOf(recorded, 'run.concurrency'), { value: 4, layer: null });
    assert.deepEqual(settingOf(recorded, 'budget.usd'), { value: 30, layer: null });
    assert.deepEqual(settingOf(recorded, 'runtimes.claude.strong'), { value: 'opus', layer: null });
    assert.deepEqual(settingOf(recorded, 'runtimes.claude.executable'), { value: '/bin/claude', layer: null });
    assert.deepEqual(settingOf(recorded, 'conventions.user_rules'), { value: 'apply', layer: null });
    assert.deepEqual(settingOf(recorded, 'scope.exclude'), { value: [], layer: null }, 'nothing was left out');
    assert.deepEqual(settingOf(recorded, 'tools.path'), { value: [], layer: null });
    assert.deepEqual(settingOf(recorded, 'review.base'), { value: null, layer: null });
    assert.deepEqual(settingOf(recorded, 'checks.test'), { value: null, layer: null });
    assert.deepEqual(settingOf(recorded, 'checks.timeout_minutes'), { value: null, layer: null }, 'a read-only run pins no check timeout');
    assert.deepEqual(settingOf(recorded, 'runtimes.codex.strong'), { value: null, layer: null }, 'another runtime\'s setting has no value');
  });

  it('reads a version 6 run\'s values from version 5\'s fields and the block, each with its layer', () => {
    const values = { 'review.base': 'origin/main', 'scope.default': 'branch', 'scope.exclude': ['dist/**'], 'tools.path': ['/w/bin'], 'checks.build': null, 'checks.typecheck': null, 'checks.lint': false, 'checks.test': 'npm test' };
    const block = settingsBlock(true, { values, layers: { ...(settingsBlock(true).layers as object), 'checks.test': 'repository', 'checks.lint': 'flag', 'run.concurrency': 'operator', 'checks.timeout_minutes': 'repository' } });
    const recorded = settingsConfigured(true, block).review().configuration;
    assert.deepEqual(settingOf(recorded, 'checks.test'), { value: 'npm test', layer: 'repository' });
    assert.deepEqual(settingOf(recorded, 'checks.lint'), { value: false, layer: 'flag' });
    assert.deepEqual(settingOf(recorded, 'scope.exclude'), { value: ['dist/**'], layer: 'default' });
    assert.deepEqual(settingOf(recorded, 'run.concurrency'), { value: 4, layer: 'operator' });
    assert.deepEqual(settingOf(recorded, 'checks.timeout_minutes'), { value: 10, layer: 'repository' });
    assert.deepEqual(settingOf(recorded, 'scope.default'), { value: 'branch', layer: 'default' });
  });

  it('reads the fix side of a version 2 pin over the configuration\'s, and the rest from the configuration', () => {
    const fixSide = {
      values: { 'checks.build': 'npm run build', 'checks.typecheck': null, 'checks.lint': null, 'checks.test': 'npm test', 'tools.path': ['/w/.venv/bin'] },
      layers: { 'checks.build': 'repository', 'checks.typecheck': 'default', 'checks.lint': 'default', 'checks.test': 'clone', 'checks.timeout_minutes': 'operator', 'tools.path': 'clone' },
      files: [], repository: { state: 'absent', commit: '1'.repeat(40), edited: false }, notFollowed: [], ignored: [],
    };
    const recorded = readOnlyReported().add('fix.pinned', { ...pin(), settings: fixSide }, 2).review().configuration;
    assert.deepEqual(settingOf(recorded, 'checks.test'), { value: 'npm test', layer: 'clone' });
    assert.deepEqual(settingOf(recorded, 'tools.path'), { value: ['/w/.venv/bin'], layer: 'clone' });
    assert.deepEqual(settingOf(recorded, 'checks.timeout_minutes'), { value: 5, layer: 'operator' }, 'the value the pin\'s checks hold, the layer its fix side gives');
    assert.deepEqual(settingOf(recorded, 'run.concurrency'), { value: 4, layer: null }, 'the configuration recorded no settings');
    // A version 6 configuration whose block holds another tools.path: the pin's fix side wins for the settings it records.
    const block = settingsBlock(false, { values: { 'review.base': null, 'scope.default': 'auto', 'scope.exclude': ['dist/**'], 'tools.path': ['/old'] } });
    const both: ReviewConfiguration = { ...recorded, settings: block as unknown as ReviewConfiguration['settings'] };
    assert.deepEqual(settingOf(both, 'tools.path'), { value: ['/w/.venv/bin'], layer: 'clone' });
    assert.deepEqual(settingOf(both, 'scope.exclude'), { value: ['dist/**'], layer: 'default' }, 'a setting the fix side does not record comes from the block');
    // The fold reads a plan of checks against the same record, through recordedSetting.
    assert.deepEqual(recordedSetting(both, 'checks.test'), { value: 'npm test', layer: 'clone' });
    assert.deepEqual(recordedSetting(both, 'scope.exclude'), { value: ['dist/**'], layer: 'default' });
    assert.deepEqual(recordedSetting(both, 'checks.timeout_minutes'), { value: undefined, layer: 'operator' }, 'the pin\'s checks hold its value');
  });

  it('has recordedSetting name no setting a run did not record, so settingOf gives it no layer', () => {
    const before: ReviewConfiguration = { ...configuration, settings: null, fixSettings: null };
    assert.equal(recordedSetting(before, 'checks.test'), undefined);
    const readOnly = settingsConfigured(false).review().configuration;
    assert.equal(recordedSetting(readOnly, 'checks.test'), undefined, 'a run that does not fix records no check setting');
    assert.deepEqual(settingOf(readOnly, 'checks.test'), { value: null, layer: null });
    assert.notEqual(recordedSetting(readOnly, 'scope.exclude'), undefined);
  });
});
