import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { z } from 'zod';
import { clonePath, configuredRuntimes, fileWords, generalOf, generalThatGave, isGeneralSetting, maxRelatedEntries, isSettingName, isSettingPrefix, layerOrder, layerSettings, layers, owners, settableBy, settingNames, settings, toolDirectorySchema, valueWords, type Layer, type Owner, type SettingName } from '../../src/config/settings.ts';
import { repositoryRolesRoot } from '../../src/roles/assemble.ts';
import { readPolicy } from '../../src/review/policy.ts';
import { defaultRuntimes } from '../../src/runtime/runtimes.ts';
import { maxExcludePatterns, resolveScopeRequest } from '../../src/scope/capture.ts';
import { InvalidScopeRequestError } from '../../src/scope/errors.ts';

const policy = readPolicy(repositoryRolesRoot());

/** The table of R12, the settings of R15 and R20 of the review on the pull request, and the setting of R1 of the review that approves, the 3 settings of R5 of what a review asks, the 2 settings of R1 and R9 of a review that reads related repositories, the setting of R1 of the related repositories of a listed owner, and the 3 settings of R1 and R16 of the minor findings in the posted review, one row per setting name the registry declares, with its owner and dedicated flag. */
const expected: Readonly<Record<string, { owner: Owner; flag: string | null }>> = {
  'review.base': { owner: 'operator-only', flag: '--base' },
  'review.language': { owner: 'repository-first', flag: null },
  'review.approval': { owner: 'repository-first', flag: null },
  'findings.existing.critical': { owner: 'repository-first', flag: null },
  'findings.existing.major': { owner: 'repository-first', flag: null },
  'findings.existing.minor': { owner: 'repository-first', flag: null },
  'scope.default': { owner: 'operator-only', flag: null },
  'scope.exclude': { owner: 'repository-first', flag: null },
  'checks.build': { owner: 'repository-first', flag: '--check, --no-check' },
  'checks.typecheck': { owner: 'repository-first', flag: '--check, --no-check' },
  'checks.lint': { owner: 'repository-first', flag: '--check, --no-check' },
  'checks.test': { owner: 'repository-first', flag: '--check, --no-check' },
  'checks.timeout_minutes': { owner: 'repository-first', flag: null },
  'tools.path': { owner: 'operator-only', flag: null },
  'conventions.user_rules': { owner: 'repository-first', flag: null },
  'budget.usd': { owner: 'operator-first', flag: '--budget-usd' },
  'run.concurrency': { owner: 'operator-only', flag: '--concurrency' },
  'runtimes.claude.strong': { owner: 'operator-first', flag: '--strong-model' },
  'runtimes.claude.fast': { owner: 'operator-first', flag: '--fast-model' },
  'runtimes.claude.executable': { owner: 'operator-only', flag: '--executable' },
  'runtimes.claude.args': { owner: 'operator-only', flag: '--executable-arg' },
  'runtimes.codex.strong': { owner: 'operator-first', flag: '--strong-model' },
  'runtimes.codex.fast': { owner: 'operator-first', flag: '--fast-model' },
  'runtimes.codex.executable': { owner: 'operator-only', flag: '--executable' },
  'runtimes.codex.args': { owner: 'operator-only', flag: '--executable-arg' },
  'runtimes.codex.windows_sandbox': { owner: 'operator-only', flag: '--codex-windows-sandbox' },
  'github.executable': { owner: 'operator-only', flag: null },
  'github.args': { owner: 'operator-only', flag: null },
  'related.repositories': { owner: 'repository-first', flag: null },
  'related.owners': { owner: 'repository-first', flag: null },
  'related.clones': { owner: 'operator-only', flag: null },
  'related.context': { owner: 'operator-only', flag: null },
  'publish.minor.all': { owner: 'repository-first', flag: null },
  'publish.minor.fix': { owner: 'repository-first', flag: null },
  'publish.minor.ask': { owner: 'repository-first', flag: null },
  'publish.form': { owner: 'repository-first', flag: null },
};

describe('the settings registry', () => {
  it('declares exactly the settings of R12, each with its owner and dedicated flag', () => {
    assert.deepEqual([...settingNames].sort(), Object.keys(expected).sort());
    for (const name of settingNames) {
      assert.equal(settings[name].owner, expected[name]!.owner, name);
      assert.equal(settings[name].flag, expected[name]!.flag, name);
      assert.ok(settings[name].describe.endsWith('.'), `${name} has one sentence`);
    }
  });

  it('declares the settings of each runtime the engine ships, and of no other', () => {
    assert.deepEqual([...configuredRuntimes].sort(), [...defaultRuntimes().names()].sort());
  });

  it('orders the layers of each owner as R3 does, lowest first, with the repository\'s file outside the operator-only order', () => {
    assert.deepEqual(owners, ['repository-first', 'operator-first', 'operator-only']);
    assert.deepEqual(layerOrder['repository-first'], ['default', 'operator', 'repository', 'clone', 'invocation', 'flag']);
    assert.deepEqual(layerOrder['operator-first'], ['default', 'repository', 'operator', 'clone', 'invocation', 'flag']);
    assert.deepEqual(layerOrder['operator-only'], ['default', 'operator', 'clone', 'invocation', 'flag']);
    for (const owner of owners) assert.deepEqual(layerOrder[owner].slice(-3), ['clone', 'invocation', 'flag'], owner);
  });

  it('gives the repository\'s layer every setting but the operator-only ones, and every other layer all of them', () => {
    const operatorOnly = settingNames.filter((name) => settings[name].owner === 'operator-only');
    assert.deepEqual(operatorOnly, ['review.base', 'scope.default', 'tools.path', 'related.clones', 'related.context', 'run.concurrency', 'runtimes.claude.executable', 'runtimes.claude.args', 'runtimes.codex.executable', 'runtimes.codex.args', 'runtimes.codex.windows_sandbox', 'github.executable', 'github.args']);
    assert.deepEqual(layerSettings('repository'), settingNames.filter((name) => !operatorOnly.includes(name)));
    for (const name of operatorOnly) assert.equal(settableBy(name, 'repository'), false, name);
    for (const layer of layers.filter((candidate) => candidate !== 'repository')) assert.deepEqual(layerSettings(layer), settingNames, layer);
  });

  it('takes each default the role policy holds from the role policy, and none of its own for what the engine decides', () => {
    const defaultOf = (name: SettingName, runtime: string): unknown => settings[name].defaultOf(policy, runtime);
    assert.equal(defaultOf('checks.timeout_minutes', 'claude'), policy.checks.timeoutMs / 60_000);
    assert.equal(defaultOf('checks.timeout_minutes', 'claude'), 20);
    assert.equal(defaultOf('conventions.user_rules', 'claude'), policy.survey.userRules);
    assert.equal(defaultOf('run.concurrency', 'claude'), policy.concurrency);
    assert.equal(defaultOf('budget.usd', 'claude'), 60);
    assert.equal(defaultOf('budget.usd', 'codex'), null, 'Codex reports no cost, so its run has no budget');
    for (const runtime of configuredRuntimes) {
      assert.equal(defaultOf(`runtimes.${runtime}.strong`, runtime), policy.runtimes[runtime]!.strong);
      assert.equal(defaultOf(`runtimes.${runtime}.fast`, runtime), policy.runtimes[runtime]!.fast);
      assert.equal(defaultOf(`runtimes.${runtime}.executable`, runtime), null, 'found on PATH by the runtime\'s name');
      assert.deepEqual(defaultOf(`runtimes.${runtime}.args`, runtime), []);
    }
    assert.equal(defaultOf('runtimes.codex.windows_sandbox', 'codex'), policy.runtimes.codex!.windowsSandbox);
    assert.equal(defaultOf('scope.default', 'claude'), 'auto');
    assert.deepEqual(defaultOf('scope.exclude', 'claude'), []);
    assert.deepEqual(defaultOf('tools.path', 'claude'), []);
    for (const name of ['review.base', 'checks.build', 'checks.typecheck', 'checks.lint', 'checks.test'] as const) assert.equal(defaultOf(name, 'claude'), null, name);
    assert.equal(defaultOf('review.language', 'claude'), 'en', 'a review is in English unless a layer says otherwise (R20 of the review on the pull request)');
    assert.equal(defaultOf('github.executable', 'codex'), 'gh', 'found on PATH by its name (R15 of the review on the pull request)');
    assert.deepEqual(defaultOf('github.args', 'claude'), []);
    assert.equal(defaultOf('review.approval', 'claude'), 'never', 'a review is a comment unless a layer says otherwise (R1, R2 of the review that approves)');
  });

  it('takes never, clean, minor-ok and minor-ok-any-worst-case as review.approval, and nothing else (R1 of the review that approves, R1 of a policy that approves with any worst case)', () => {
    const approval = settings['review.approval'].value;
    for (const value of ['never', 'clean', 'minor-ok', 'minor-ok-any-worst-case']) assert.ok(approval.safeParse(value).success, value);
    for (const value of ['comment', 'always', 'Clean', '', 'minor-ok-any', 'any-worst-case', true, null]) assert.ok(!approval.safeParse(value).success, JSON.stringify(value));
  });

  it('takes individual, listed and counted as each of the 3 settings of the minor findings, with no default for the general setting (R1, R16 of the minor findings in the posted review)', () => {
    for (const name of ['publish.minor.all', 'publish.minor.fix', 'publish.minor.ask'] as const) {
      for (const value of ['individual', 'listed', 'counted']) assert.ok(settings[name].value.safeParse(value).success, `${name} = ${value}`);
      for (const value of ['Individual', 'list', 'count', 'none', '', true, null]) assert.ok(!settings[name].value.safeParse(value).success, `${name} = ${JSON.stringify(value)}`);
    }
    assert.equal(settings['publish.minor.fix'].defaultOf(policy, 'claude'), 'individual');
    assert.equal(settings['publish.minor.ask'].defaultOf(policy, 'claude'), 'individual');
    assert.equal(settings['publish.minor.all'].defaultOf(policy, 'claude'), null);
    assert.equal(settings['publish.minor.all'].defaultWords, 'no value');
    assert.equal(settings['publish.minor.all'].example, 'listed');
    assert.ok(isSettingPrefix('publish.minor'), 'a file holds the 3 as the keys all, fix and ask of the table [publish.minor]');
  });

  it('says in the description of publish.minor.fix that counted leaves out no fix of a finding that is confirmed in part (R9 of the unconfirmed part of a merged finding)', () => {
    assert.match(settings['publish.minor.fix'].describe, /counted gives no text of such a finding when its verdict is CONFIRMED and not CONFIRMED in part, /);
  });

  it('names a declared setting in each field general, with the owner and the values of the setting that names it (R16, TD11 of the minor findings in the posted review)', () => {
    const named = settingNames.filter((name) => generalOf(name) !== null);
    assert.deepEqual(named, ['publish.minor.fix', 'publish.minor.ask']);
    for (const name of named) {
      const general = generalOf(name)!;
      assert.ok(isSettingName(general), `${name} names a declared setting`);
      assert.equal(general, 'publish.minor.all');
      assert.equal(settings[general].owner, settings[name].owner, name);
      assert.deepEqual(z.toJSONSchema(settings[general].value), z.toJSONSchema(settings[name].value), `${name} takes the values of its general setting`);
      assert.equal(generalOf(general), null, 'a general setting has no general setting of its own');
    }
    assert.deepEqual(settingNames.filter(isGeneralSetting), ['publish.minor.all']);
  });

  it('finds that the general setting gave a value when it has the same layer and the same value as the setting (R16 of the minor findings in the posted review)', () => {
    const of = (values: Partial<Record<SettingName, { value: unknown; layer: Layer }>>) => (name: SettingName) => values[name];
    assert.equal(generalThatGave('publish.minor.fix', of({ 'publish.minor.all': { value: 'listed', layer: 'repository' }, 'publish.minor.fix': { value: 'listed', layer: 'repository' } })), 'publish.minor.all');
    assert.equal(generalThatGave('publish.minor.ask', of({ 'publish.minor.all': { value: 'listed', layer: 'repository' }, 'publish.minor.ask': { value: 'individual', layer: 'repository' } })), null, 'another value');
    assert.equal(generalThatGave('publish.minor.ask', of({ 'publish.minor.all': { value: 'listed', layer: 'repository' }, 'publish.minor.ask': { value: 'listed', layer: 'flag' } })), null, 'another layer');
    assert.equal(generalThatGave('publish.minor.fix', of({ 'publish.minor.all': { value: null, layer: 'default' }, 'publish.minor.fix': { value: 'individual', layer: 'default' } })), null, 'no value of the general setting');
    assert.equal(generalThatGave('publish.minor.fix', of({ 'publish.minor.fix': { value: 'listed', layer: 'repository' } })), null, 'a record with no general setting');
    assert.equal(generalThatGave('review.approval', of({ 'review.approval': { value: 'clean', layer: 'repository' } })), null, 'a setting with no general setting');
  });

  it('takes a language tag as review.language, and nothing else (R20 of the review on the pull request)', () => {
    const language = settings['review.language'].value;
    for (const tag of ['en', 'ko', 'pt-BR', 'zh-Hant-TW', 'es-419']) assert.ok(language.safeParse(tag).success, tag);
    for (const value of ['', 'e', 'english language', 'en_US', '-en', 'en-', 'ko\0', 'x'.repeat(36), 1]) assert.ok(!language.safeParse(value).success, JSON.stringify(value));
  });

  it('gives each setting an example its own schema accepts, which config init writes', () => {
    for (const name of settingNames) assert.ok(settings[name].value.safeParse(settings[name].example).success, name);
  });

  it('knows a name, and a table that is a prefix of one, but not a part of a name', () => {
    assert.ok(isSettingName('checks.test'));
    assert.ok(!isSettingName('checks'));
    assert.ok(!isSettingName('runtimes.gemini.strong'));
    assert.ok(isSettingPrefix('runtimes'));
    assert.ok(isSettingPrefix('runtimes.claude'));
    assert.ok(!isSettingPrefix('runtimes.claude.strong'));
    assert.ok(!isSettingPrefix('runt'));
  });

  it('refuses a scope.exclude pattern that git would read as magic, that leaves the repository, or that is absolute', () => {
    const exclude = settings['scope.exclude'].value;
    assert.ok(exclude.safeParse(['dist/**', 'test/fixtures/checkpoints/**', '*.min.js']).success);
    for (const pattern of [':(top)src', '../outside', 'a/../b', '/abs', 'C:/x', '', 'a\0b']) assert.ok(!exclude.safeParse([pattern]).success, JSON.stringify(pattern));
    const patterns = (count: number): string[] => Array.from({ length: count }, (_, index) => `p${String(index)}`);
    assert.ok(exclude.safeParse(patterns(maxExcludePatterns)).success, 'as many patterns as a capture takes');
    assert.ok(!exclude.safeParse(patterns(maxExcludePatterns + 1)).success, 'no more patterns than a capture takes');
  });

  it('refuses exactly the scope.exclude patterns the capture refuses', () => {
    const exclude = settings['scope.exclude'].value;
    const repo = mkdtempSync(join(tmpdir(), 'deep-review-exclude-'));
    try {
      for (const pattern of ['dist/**', '*.min.js', ':(top)src', ':!x', '../outside', 'a/../b', 'a\\..\\b', '..', '/abs', '\\abs', 'C:/x', 'c:x', 'a:b', 'a..b/c', '', 'a\0b']) {
        const capture = (() => {
          try {
            // A pattern passes the capture's own checks only to fail on the empty directory, which is no repository.
            resolveScopeRequest(repo, { paths: [] }, [pattern]);
            return true;
          } catch (error) {
            return !(error instanceof InvalidScopeRequestError);
          }
        })();
        assert.equal(exclude.safeParse([pattern]).success, capture, JSON.stringify(pattern));
      }
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  it('names a file by its layer and path, and the repository\'s by the commit it was read at', () => {
    assert.equal(fileWords({ layer: 'operator', path: '/home/config.toml', commit: null }), "the operator's file /home/config.toml");
    assert.equal(fileWords({ layer: 'repository', path: '.deep-review/config.toml', commit: 'abc123' }), "the repository's file .deep-review/config.toml at abc123");
  });

  it('words no value as none, and any other value as its JSON, so a list, false and a string read apart', () => {
    assert.equal(valueWords(null), 'none');
    assert.equal(valueWords(false), 'false');
    assert.equal(valueWords('false'), '"false"');
    assert.equal(valueWords([]), '[]');
    assert.equal(valueWords(['dist/**']), '["dist/**"]');
  });

  it('refuses a tools.path entry that holds the delimiter PATH is joined with', () => {
    for (const pathDelimiter of [':', ';']) {
      const directory = toolDirectorySchema(pathDelimiter);
      const parsed = directory.safeParse(`/opt/tools${pathDelimiter}v2`);
      assert.ok(!parsed.success, pathDelimiter);
      assert.match(parsed.error.issues[0]!.message, new RegExp(`cannot hold "${pathDelimiter}", which separates PATH entries`));
      assert.ok(directory.safeParse(pathDelimiter === ':' ? 'C;tools' : 'C:\\tools').success, `the other delimiter is a directory's own character with ${pathDelimiter}`);
    }
    const tools = settings['tools.path'].value;
    assert.ok(!tools.safeParse(['.venv/bin', `/opt/tools${delimiter}v2`]).success, 'the registry joins with the delimiter of the platform the engine runs on');
    assert.ok(tools.safeParse(['.venv/bin', `/opt/tools${delimiter === ':' ? ';' : ':'}v2`]).success);
  });

  it('takes a list of at most 50 patterns as related.repositories, each an identity whose path can hold a wildcard, and nothing else (R1 of a review that reads related repositories)', () => {
    const list = settings['related.repositories'].value;
    assert.ok(list.safeParse([]).success);
    assert.ok(list.safeParse(['git.example.com/shop/billing-db', 'github.com/acme/*', 'github.com/acme/**', 'ghe.example.com:8443/team/api-*']).success);
    for (const pattern of ['https://github.com/acme/api', 'github.com/acme/api.git', 'acme', '*.example.com/acme/api', 'github.com/acme/../api', '', 'github.com//api']) {
      const parsed = list.safeParse([pattern]);
      assert.ok(!parsed.success, JSON.stringify(pattern));
      assert.match(parsed.error.issues[0]!.message, /is not a pattern of a repository/, JSON.stringify(pattern));
    }
    assert.ok(list.safeParse(Array.from({ length: maxRelatedEntries }, (_, index) => `github.com/acme/r${String(index)}`)).success);
    assert.ok(!list.safeParse(Array.from({ length: maxRelatedEntries + 1 }, (_, index) => `github.com/acme/r${String(index)}`)).success);
    assert.deepEqual(settings['related.repositories'].defaultOf(policy, 'claude'), [], 'an empty list: the run reads no related repository (R3)');
  });

  it('takes a list of at most 50 owners as related.owners, each a host and a path of 1 to 9 segments with no wildcard character, and each one time (R1, TD8 of the related repositories of a listed owner)', () => {
    const declared = settings['related.owners'];
    const list = declared.value;
    assert.deepEqual(declared.defaultOf(policy, 'claude'), [], 'the empty list, which permits nothing');
    const nine = `git.example.com/${Array.from({ length: 9 }, (_, index) => `g${String(index)}`).join('/')}`;
    for (const owners of [[], ['git.example.com/shop'], ['github.com/acme', 'ghe.example.com:8443/team/core'], [nine]]) assert.ok(list.safeParse(owners).success, JSON.stringify(owners));
    const refused: readonly (readonly [string, RegExp])[] = [
      ['github.com/*', /an owner holds no wildcard character/],
      ['github.com/acme-*', /an owner holds no wildcard character/],
      ['*.example.com/shop', /an owner holds no wildcard character/],
      [`${nine}/g9`, /the path of an owner has 1 to 9 segments, since the path of its repository has one more/],
      ['https://github.com/acme', /is not an owner/],
      ['github.com', /is not an owner/],
      ['acme', /is not an owner/],
      ['github.com/', /is not an owner/],
      ['github.com/acme/../other', /is not an owner/],
      ['', /is not an owner/],
    ];
    for (const [owner, message] of refused) {
      const parsed = list.safeParse([owner]);
      assert.ok(!parsed.success, JSON.stringify(owner));
      assert.match(parsed.error.issues[0]!.message, message, JSON.stringify(owner));
      assert.match(parsed.error.issues[0]!.message, /\. Give a host and a path, such as git\.example\.com\/shop$/, JSON.stringify(owner));
    }
    const twice = list.safeParse(['github.com/acme', 'GitHub.com/ACME']);
    assert.ok(!twice.success, 'an owner given 2 times, with no difference of case');
    assert.deepEqual(twice.error.issues.map((issue) => issue.message), ['remove the duplicate owner "GitHub.com/ACME" (case is ignored)']);
    const owners = (count: number): string[] => Array.from({ length: count }, (_, index) => `github.com/o${String(index)}`);
    assert.ok(list.safeParse(owners(maxRelatedEntries)).success);
    assert.ok(!list.safeParse(owners(maxRelatedEntries + 1)).success);
    assert.deepEqual(declared.normalize?.(['GitHub.com/Acme'], resolve('/work/tree')), ['github.com/Acme'], 'the record keeps the host in lower case and the path as given');
  });

  it('starts a path of related.clones at ~ in the home directory, and each other relative path at the root of the worktree (R9 of a review that reads related repositories)', () => {
    const home = resolve('/home/operator');
    const worktree = resolve('/work/tree');
    assert.equal(clonePath('~', worktree, home, 'linux'), home);
    assert.equal(clonePath('~/src', worktree, home, 'linux'), join(home, 'src'));
    assert.equal(clonePath('src', worktree, home, 'linux'), join(worktree, 'src'));
    assert.equal(clonePath('~other/src', worktree, home, 'linux'), join(worktree, '~other/src'), 'only ~ alone or with a separator is the home directory');
    assert.equal(clonePath(resolve('/opt/clones'), worktree, home, 'linux'), resolve('/opt/clones'));
    assert.equal(clonePath('~\\src', worktree, home, 'win32'), join(home, 'src'), 'a backslash after ~ on Windows');
    assert.notEqual(clonePath('~\\src', worktree, home, 'linux'), join(home, 'src'), 'but not elsewhere, where it is a character of a name');
    const declared = settings['related.clones'];
    assert.deepEqual(declared.normalize?.(['src'], worktree), [join(worktree, 'src')]);
    assert.ok(!declared.value.safeParse(['']).success, 'a path has 1 to 1000 characters');
    assert.ok(!declared.value.safeParse(Array.from({ length: maxRelatedEntries + 1 }, () => 'src')).success);
    assert.deepEqual(declared.defaultOf(policy, 'claude'), []);
  });

  it('takes a check\'s command or false, and refuses true or a blank command', () => {
    const check = settings['checks.test'].value;
    assert.ok(check.safeParse('npm test').success);
    assert.ok(check.safeParse(false).success);
    for (const value of [true, '', '   ', 3]) assert.ok(!check.safeParse(value).success, JSON.stringify(value));
  });

  it('bounds the check timeout at a worker\'s longest and the concurrency at the engine\'s', () => {
    const minutes = settings['checks.timeout_minutes'].value;
    assert.ok(minutes.safeParse(60).success);
    assert.ok(minutes.safeParse(0.5).success);
    for (const value of [0, -1, 61, 1 / 120]) assert.ok(!minutes.safeParse(value).success, String(value));
    const concurrency = settings['run.concurrency'].value;
    for (const value of [0, 17, 2.5]) assert.ok(!concurrency.safeParse(value).success, String(value));
  });
});
