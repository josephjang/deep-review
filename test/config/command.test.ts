import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it, type TestContext } from 'node:test';
import { main, type CommandIo } from '../../src/command.ts';
import { locateCheckpoint } from '../../src/checkpoint/locate.ts';
import { explainLines, initText, tomlValue, validateBytes } from '../../src/config/command.ts';
import { baseNameOf, scopeLine } from '../../src/scope/scope-line.ts';
import { cloneConfigName, parseConfig, repositoryConfigPath } from '../../src/config/files.ts';
import { fileLayers, layerSettings, settingNames, settings } from '../../src/config/settings.ts';
import { repositoryRolesRoot } from '../../src/roles/assemble.ts';
import { readPolicy } from '../../src/review/policy.ts';
import { commitAll, git, repositoryWith, write } from '../helpers/repository.ts';
import { fakeGh, fakeGhWith, type FakeGhStep } from '../helpers/fake-gh.ts';

const policy = readPolicy(repositoryRolesRoot());

describe('the config command\'s text', () => {
  it('explains every setting with its owner, default and sentence, and one setting alone', () => {
    const all = explainLines()!.join('\n');
    for (const name of settingNames) {
      assert.match(all, new RegExp(`^${name.replaceAll('.', '\\.')}$`, 'm'), name);
      assert.ok(all.includes(settings[name].describe), name);
    }
    assert.deepEqual(explainLines('scope.exclude'), [
      'scope.exclude',
      '  owner: repository-first: the repository\'s file wins over the operator\'s file',
      '  default: none',
      `  ${settings['scope.exclude'].describe}`,
    ]);
    assert.equal(explainLines('scope.include'), null);
  });

  it('writes for each layer a file that sets nothing and that its layer reads, each setting it can set commented at its default', () => {
    for (const layer of fileLayers) {
      const text = initText(layer, policy);
      const read = parseConfig(layer, 'config.toml', Buffer.from(text), null);
      assert.deepEqual(read.problems, [], layer);
      assert.equal(read.file?.values.size, 0, `${layer}: every setting is a comment`);
      for (const name of layerSettings(layer)) assert.match(text, new RegExp(`^# ${RegExp.escape(name)} = `, 'm'), `${layer} ${name}`);
      // Uncommented, every line is a value the layer takes.
      const uncommented = text.replace(/^# ([a-z_.]+ = .*)$/gm, '$1');
      const all = parseConfig(layer, 'config.toml', Buffer.from(uncommented), null);
      assert.deepEqual(all.problems, [], `${layer} uncommented`);
      assert.equal(all.file?.values.size, layerSettings(layer).length);
    }
    assert.doesNotMatch(initText('repository', policy), /^# tools\.path = /m, 'the repository\'s file cannot set an operator-only setting');
    assert.match(initText('operator', policy), /^# budget\.usd = 60$/m, 'the role policy\'s default');
    const custom = JSON.parse(JSON.stringify(policy));
    custom.runtimes.codex = { ...custom.runtimes.codex, strong: 'custom-astra', fast: 'custom-sol' };
    for (const supplied of [policy, custom]) {
      const lines = initText('operator', supplied).split('\n');
      assert.ok(lines.includes(`# runtimes.codex.strong = "${supplied.runtimes.codex.strong}"`), 'a runtime\'s own default');
      assert.ok(lines.includes(`# runtimes.codex.fast = "${supplied.runtimes.codex.fast}"`), 'a runtime\'s own default');
    }
    assert.match(initText('clone', policy), /^# checks\.test = "npm test"$/m, 'an example where the engine decides');
  });

  it('gives the Scope line with no count of commits when git gave none, the empty tree by its name, and one of each in the singular (R12 of the questions in the chat)', () => {
    const shown = { mode: 'last-commit', pullRequest: null, base: '4b825dc642cb6eb9a060e54bf8d69288fbee4904', baseName: 'the parent of HEAD', target: 'a'.repeat(40), commits: null, fileCount: 1, excludedCount: 1, uncommitted: null, empty: null } as const;
    assert.equal(scopeLine(shown), `Scope: last-commit, 1 file (1 more path left out by scope.exclude), from the empty tree to ${'a'.repeat(8)}`);
    assert.equal(scopeLine({ ...shown, mode: 'worktree', base: 'b'.repeat(40), baseName: 'HEAD', target: null, commits: 0, excludedCount: 0, uncommitted: 1 }), `Scope: worktree, no commit and 1 file, from HEAD (${'b'.repeat(8)}) to the working tree, where 1 file holds uncommitted changes`);
    assert.equal(scopeLine({ ...shown, mode: 'ref', base: 'b'.repeat(40), baseName: 'v1.0', target: null, commits: 1, excludedCount: 0, uncommitted: 0 }), `Scope: ref, 1 commit and 1 file, from v1.0 (${'b'.repeat(8)}) to the working tree, which has no uncommitted change`);
    assert.equal(baseNameOf('branch', { range: { from: 'origin/main', to: 'HEAD', mergeBase: true } }), 'the merge base with origin/main');
    assert.equal(baseNameOf('range', { range: { from: 'v1', to: 'HEAD', mergeBase: false } }), 'v1');
    assert.equal(baseNameOf('ref', { ref: 'v1' }), 'v1');
    assert.equal(baseNameOf('worktree', {}), 'HEAD');
    assert.equal(baseNameOf('last-commit', {}), 'the parent of HEAD');
  });

  it('explains and validates operator-only exact context identities', () => {
    assert.match(explainLines('related.context')!.join('\n'), /operator-only/);
    assert.match(initText('operator', policy), /^# related\.context = \[\]$/m);
    assert.doesNotMatch(initText('repository', policy), /related\.context =/);
    const config = (names: string[]) => Buffer.from('schema = 1\nrelated.context = ' + JSON.stringify(names));
    assert.equal(validateBytes('repository', 'c.toml', config([])).valid, false);
    assert.equal(validateBytes('operator', 'o.toml', config(['docs/guidelines', 'd/a', 'd/b', 'd/c', 'd/d'])).valid, true);
    for (const bad of ['docs/*', 'docs/**', 'https://docs/a', './docs', '/tmp/path', 'docs/a@main', 'DOCS/Guidelines']) {
      const result = validateBytes('invocation', 'i.toml', config(['docs/guidelines', bad]));
      assert.equal(result.valid, false);
      assert.ok(result.lines.join('\n').includes(bad));
    }
    assert.equal(validateBytes('clone', 'c.toml', config(['d/a', 'd/b', 'd/c', 'd/d', 'd/e', 'd/f'])).valid, false);
  });

  it('explains, writes and validates the 2 settings of the related repositories, related.clones only in a layer that can set it (R1, R9 of a review that reads related repositories)', () => {
    assert.deepEqual(explainLines('related.clones')!.slice(0, 3), ['related.clones', '  owner: operator-only: the repository\'s file cannot set it', '  default: none']);
    assert.deepEqual(explainLines('related.repositories')!.slice(0, 3), ['related.repositories', '  owner: repository-first: the repository\'s file wins over the operator\'s file', '  default: none: when related.owners is empty too, a run reads no related repository and starts no namer']);
    assert.match(initText('repository', policy), /^# related\.repositories = \[\]$/m);
    assert.doesNotMatch(initText('repository', policy), /related\.clones =/, 'the repository\'s file gets no line of related.clones');
    for (const layer of ['operator', 'clone'] as const) assert.match(initText(layer, policy), /^# related\.clones = \[\]$/m, layer);
    assert.deepEqual(validateBytes('repository', 'c.toml', Buffer.from('schema = 1\nrelated.repositories = ["git.example.com/shop/billing-db", "github.com/acme/**"]\n')), { valid: true, lines: ['valid: c.toml as the repository\'s file, setting related.repositories'] });
    const bad = validateBytes('repository', 'c.toml', Buffer.from('schema = 1\nrelated.repositories = ["https://git.example.com/shop/billing-db"]\nrelated.clones = ["~/src"]\n'));
    assert.equal(bad.valid, false);
    assert.match(bad.lines.join('\n'), /related\.repositories: \[0\] "https:\/\/git\.example\.com\/shop\/billing-db" is not a pattern of a repository/);
    assert.match(bad.lines.join('\n'), /related\.clones: the repository's file cannot set it, since it is operator-only/);
    assert.equal(validateBytes('operator', 'o.toml', Buffer.from('schema = 1\nrelated.clones = ["~/src", "clones"]\n')).valid, true);
  });

  it('explains, writes and validates related.owners in each layer, and names the 2 lists for the settings that read both (R1 of the related repositories of a listed owner)', () => {
    assert.deepEqual(explainLines('related.owners')!.slice(0, 3), ['related.owners', '  owner: repository-first: the repository\'s file wins over the operator\'s file', '  default: none: when related.repositories is empty too, a run reads no related repository and starts no namer']);
    for (const layer of ['repository', 'operator', 'clone'] as const) assert.match(initText(layer, policy), /^# related\.owners = \[\]$/m, layer);
    assert.deepEqual(validateBytes('repository', 'c.toml', Buffer.from('schema = 1\nrelated.owners = ["git.example.com/shop"]\n')), { valid: true, lines: ['valid: c.toml as the repository\'s file, setting related.owners'] });
    const bad = validateBytes('repository', 'c.toml', Buffer.from('schema = 1\nrelated.owners = ["git.example.com/*"]\n'));
    assert.equal(bad.valid, false);
    assert.match(bad.lines.join('\n'), /"git\.example\.com\/\*" is not an owner: an owner holds no wildcard character\. Give a host and a path, such as git\.example\.com\/shop/);
    for (const name of ['related.repositories', 'related.clones', 'related.context'] as const) {
      const words = explainLines(name)!.join('\n');
      assert.match(words, /related\.owners/, `${name} names the owner list as a permission too`);
    }
  });

  it('explains review.approval with the 2 sentences of minor-ok-any-worst-case, and validates the value in each file that can set it (R1, R8 of a policy that approves with any worst case)', () => {
    const explained = explainLines('review.approval')!.join('\n');
    assert.ok(explained.includes('minor-ok-any-worst-case approves when deep-review decides no fix and no question for a critical or major finding, and the grade of the risk is low or medium. With this value, the worst case prevents no approval.'), explained);
    for (const layer of fileLayers) assert.deepEqual(validateBytes(layer, 'c.toml', Buffer.from('schema = 1\nreview.approval = "minor-ok-any-worst-case"\n')).valid, true, layer);
    const bad = validateBytes('repository', 'c.toml', Buffer.from('schema = 1\nreview.approval = "any-worst-case"\n'));
    assert.equal(bad.valid, false);
    assert.match(bad.lines.join('\n'), /review\.approval/);
  });

  it('explains and validates the 3 settings of the minor findings in each file that can set them (R11, R16 of the minor findings in the posted review)', () => {
    assert.deepEqual(explainLines('publish.minor.all'), [
      'publish.minor.all',
      '  owner: repository-first: the repository\'s file wins over the operator\'s file',
      '  default: no value',
      `  ${settings['publish.minor.all'].describe}`,
    ]);
    assert.match(explainLines('publish.minor.fix')!.join('\n'), /^ {2}default: individual$/m);
    assert.match(explainLines('publish.minor.ask')!.join('\n'), /counted is an experiment/);
    for (const layer of fileLayers) {
      assert.equal(validateBytes(layer, 'c.toml', Buffer.from('schema = 1\n[publish.minor]\nall = "listed"\nfix = "counted"\nask = "individual"\n')).valid, true, layer);
      assert.match(initText(layer, policy), /^# publish\.minor\.all = "listed"$/m, `${layer}: the example of the general setting, which has no default`);
      assert.match(initText(layer, policy), /^# publish\.minor\.fix = "individual"$/m, layer);
    }
    const bad = validateBytes('repository', 'c.toml', Buffer.from('schema = 1\npublish.minor.all = "folded"\n'));
    assert.equal(bad.valid, false);
    assert.match(bad.lines.join('\n'), /publish\.minor\.all/);
  });

  it('explains publish.form with the 2 forms, and validates it in each file that can set it (R1 of the review that gives requests)', () => {
    assert.deepEqual(explainLines('publish.form'), [
      'publish.form',
      '  owner: repository-first: the repository\'s file wins over the operator\'s file',
      '  default: report',
      '  The form of the review that deep-review publish posts on a pull request. report gives the report of the run: each finding in full, the findings left as is, the refuted candidates and the reasons for the grade of the risk. requests gives only what a reader of the pull request must do or decide, in short texts, and the count of each other finding. With each value, the record keeps each finding and the report of the run shows it. The setting is an experiment, and a later version keeps one of the 2 forms.',
    ]);
    for (const layer of fileLayers) {
      for (const form of ['report', 'requests']) assert.equal(validateBytes(layer, 'c.toml', Buffer.from(`schema = 1\npublish.form = "${form}"\n`)).valid, true, `${layer}: ${form}`);
      assert.match(initText(layer, policy), /^# publish\.form = "report"$/m, layer);
      const bad = validateBytes(layer, 'c.toml', Buffer.from('schema = 1\npublish.form = "short"\n'));
      assert.equal(bad.valid, false, layer);
      assert.match(bad.lines.join('\n'), /publish\.form/, layer);
    }
  });

  it('writes a value as TOML takes it back', () => {
    assert.equal(tomlValue(['dist/**', 'a "b"']), '[ "dist/**", "a \\"b\\"" ]');
    assert.equal(tomlValue(false), 'false');
    assert.equal(tomlValue(20), '20');
  });

  it('validates a file as its layer reads it, naming every problem, and the names an operator\'s file ignores', () => {
    assert.deepEqual(validateBytes('repository', 'c.toml', Buffer.from('schema = 1\nscope.exclude = ["dist/**"]\n')), { valid: true, lines: ['valid: c.toml as the repository\'s file, setting scope.exclude'] });
    const bad = validateBytes('repository', 'c.toml', Buffer.from('schema = 1\ntools.path = ["bin"]\nnope = 1\n'));
    assert.equal(bad.valid, false);
    assert.equal(bad.lines.length, 3);
    assert.deepEqual(validateBytes('operator', 'o.toml', Buffer.from('schema = 1\nnope = 1\n')), { valid: true, lines: ['valid: o.toml as the operator\'s file, setting nothing', '  ignored: nope: no such setting; the operator\'s file ignores it, and a newer engine may read it'] });
  });
});

describe('deep-review config', () => {
  let root: string;
  let repo: string;
  let out: string[];
  let err: string[];
  let io: CommandIo;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'dr-config-command-'));
    repo = repositoryWith(join(root, 'repo'), { 'src/a.ts': 'a\n' });
    write(repo, 'src/a.ts', 'b\n');
    commitAll(repo, 'the change');
    out = [];
    err = [];
    io = { stdout: (text) => out.push(text), stderr: (text) => err.push(text), environment: { APPDATA: join(root, 'appdata'), XDG_CONFIG_HOME: join(root, 'xdg') }, cwd: repo };
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });
  const config = (...args: string[]): Promise<number> => main(['config', ...args], io);

  it('shows the settings of the change a run would review, as text and as JSON, and starts no run', async () => {
    write(repo, repositoryConfigPath, 'schema = 1\nscope.exclude = ["dist/**"]\nchecks.test = "npm test"\n');
    const base = commitAll(repo, 'the policy');
    write(repo, 'src/b.ts', 'b\n');
    write(repo, 'dist/b.js', 'built\n');
    const head = commitAll(repo, 'a change under the policy');
    writeFileSync(join(locateCheckpoint(repo).commonDir, cloneConfigName), 'schema = 1\nchecks.test = "make test"\n');
    assert.equal(await config('show', '--runtime', 'claude', '--set', 'run.concurrency=2'), 0, err.join(''));
    const text = out.join('');
    // Both ends of the change, so a retelling of the line cannot take the base for the commit reviewed (R11 of the skill surface corrections), and the counts and the name of the base (R12 of the questions in the chat).
    assert.match(text, new RegExp(`^Scope: last-commit, 1 commit and 1 file \\(1 more path left out by scope\\.exclude\\), from the parent of HEAD \\(${base.slice(0, 8)}\\) to ${head.slice(0, 8)}$`, 'm'));
    assert.match(text, /^ {2}scope\.exclude +\[ "dist\/\*\*" \] {2}from the repository's file$/m);
    assert.match(text, /^ {2}checks\.test +"make test" {2}from the clone's file$/m);
    assert.match(text, /^ {2}run\.concurrency +2 {2}from a flag$/m);
    assert.match(text, /^Not followed:\n {2}checks\.test: the repository's "npm test", this run's "make test" from the clone's file$/m);
    assert.doesNotMatch(text, /runtimes\.codex/, 'only the settings of the run\'s runtime');
    out.length = 0;
    assert.equal(await config('show', '--runtime', 'claude', '--json'), 0, err.join(''));
    const json = JSON.parse(out.join('')) as { values: Record<string, { value: unknown; layer: string }>; scope: unknown; repository: { state: string } };
    assert.deepEqual(json.values['scope.exclude'], { value: ['dist/**'], layer: 'repository' });
    // The facts of the line, and the path of each reviewed file and of each path left out (PD9 of the questions in the chat).
    assert.deepEqual(json.scope, { mode: 'last-commit', pullRequest: null, base, baseName: 'the parent of HEAD', target: head, commits: 1, fileCount: 1, excludedCount: 1, uncommitted: null, empty: null, files: ['src/b.ts'], excluded: ['dist/b.js'] });
    assert.equal(json.repository.state, 'read');
    assert.equal(existsSync(join(locateCheckpoint(repo).root, 'ledger.sqlite')), false, 'no checkpoint, so no run');
  });

  it('names the general setting in the row of each setting whose value it gave (R16 of the minor findings in the posted review)', async () => {
    // Row 2 of Table 4: the general key gives publish.minor.fix its value, and the own key of publish.minor.ask gives that setting its own.
    write(repo, repositoryConfigPath, 'schema = 1\n[publish.minor]\nall = "listed"\nask = "individual"\n');
    commitAll(repo, 'the policy');
    write(repo, 'src/b.ts', 'b\n');
    commitAll(repo, 'a change under the policy');
    assert.equal(await config('show', '--runtime', 'claude'), 0, err.join(''));
    const text = out.join('');
    assert.match(text, /^ {2}publish\.minor\.all +"listed" {2}from the repository's file$/m);
    assert.match(text, /^ {2}publish\.minor\.fix +"listed" {2}from publish\.minor\.all in the repository's file$/m);
    assert.match(text, /^ {2}publish\.minor\.ask +"individual" {2}from the repository's file$/m);
    out.length = 0;
    // One layer that sets the general setting and the setting to one value names the general setting.
    assert.equal(await config('show', '--runtime', 'claude', '--set', 'publish.minor.all=counted', '--set', 'publish.minor.ask=counted'), 0, err.join(''));
    assert.match(out.join(''), /^ {2}publish\.minor\.fix +"counted" {2}from publish\.minor\.all in a flag$/m);
    assert.match(out.join(''), /^ {2}publish\.minor\.ask +"counted" {2}from publish\.minor\.all in a flag$/m);
    assert.match(out.join(''), /^Not followed:\n {2}publish\.minor\.fix: the repository's "listed", this run's "counted" from a flag\n {2}publish\.minor\.ask: the repository's "individual", this run's "counted" from a flag$/m);
  });

  it('shows the list of the clone\'s file over the repository\'s, and a list of the operator\'s file when no other file gives one, each with its layer (R1 of a review that reads related repositories)', async () => {
    write(repo, repositoryConfigPath, 'schema = 1\nrelated.repositories = ["git.example.com/shop/billing-db"]\n');
    commitAll(repo, 'the list');
    write(repo, 'src/b.ts', 'b\n');
    commitAll(repo, 'a change under the list');
    writeFileSync(join(locateCheckpoint(repo).commonDir, cloneConfigName), 'schema = 1\nrelated.repositories = ["git.example.com/shop/api"]\nrelated.clones = ["~/src", "clones"]\nrelated.context = ["DOCS/Guidelines"]\n');
    assert.equal(await config('show', '--runtime', 'claude', '--json'), 0, err.join(''));
    const json = JSON.parse(out.join('')) as { values: Record<string, { value: unknown; layer: string }> };
    assert.deepEqual(json.values['related.repositories'], { value: ['git.example.com/shop/api'], layer: 'clone' });
    assert.deepEqual(json.values['related.context'], { value: ['docs/Guidelines'], layer: 'clone' });
    assert.equal(json.values['related.clones']!.layer, 'clone');
    const [home, clones] = json.values['related.clones']!.value as string[];
    assert.ok(!home!.startsWith('~') && home!.endsWith('src'), 'a ~ starts in the home directory');
    assert.equal(clones, join(repo, 'clones'), 'a relative path starts at the root of the worktree');
    rmSync(join(locateCheckpoint(repo).commonDir, cloneConfigName));
    write(repo, repositoryConfigPath, 'schema = 1\n');
    commitAll(repo, 'no list');
    write(repo, 'src/c.ts', 'c\n');
    commitAll(repo, 'a change under no list');
    // The operator's file is under APPDATA on Windows and under XDG_CONFIG_HOME elsewhere (R2 of the settings).
    const operatorDirectory = join(root, process.platform === 'win32' ? 'appdata' : 'xdg', 'deep-review');
    mkdirSync(operatorDirectory, { recursive: true });
    writeFileSync(join(operatorDirectory, 'config.toml'), 'schema = 1\nrelated.repositories = ["github.com/acme/*"]\n');
    out.length = 0;
    assert.equal(await config('show', '--runtime', 'claude', '--json'), 0, err.join(''));
    const operator = JSON.parse(out.join('')) as { values: Record<string, { value: unknown; layer: string }> };
    assert.deepEqual(operator.values['related.repositories'], { value: ['github.com/acme/*'], layer: 'operator' });
    assert.deepEqual(operator.values['related.clones'], { value: [], layer: 'default' });
    assert.deepEqual(operator.values['related.owners'], { value: [], layer: 'default' });
    // The owner list of the clone's file wins, and the record of the host is in lower case (R1 of the related repositories of a listed owner).
    writeFileSync(join(operatorDirectory, 'config.toml'), 'schema = 1\nrelated.owners = ["github.com/acme"]\n');
    out.length = 0;
    assert.equal(await config('show', '--runtime', 'claude', '--json'), 0, err.join(''));
    assert.deepEqual((JSON.parse(out.join('')) as typeof operator).values['related.owners'], { value: ['github.com/acme'], layer: 'operator' });
    writeFileSync(join(locateCheckpoint(repo).commonDir, cloneConfigName), 'schema = 1\nrelated.owners = ["GitHub.com/Shop"]\n');
    out.length = 0;
    assert.equal(await config('show', '--runtime', 'claude', '--json'), 0, err.join(''));
    assert.deepEqual((JSON.parse(out.join('')) as typeof operator).values['related.owners'], { value: ['github.com/Shop'], layer: 'clone' });
  });

  it('shows auto and the base git status gives with no scope flag, and says when the change is empty', async () => {
    write(repo, repositoryConfigPath, 'schema = 1\nscope.exclude = ["src/**"]\n');
    commitAll(repo, 'a policy that leaves out everything the next change touches');
    write(repo, 'src/c.ts', 'c\n');
    const head = git(repo, 'rev-parse', 'HEAD');
    assert.equal(await config('show', '--runtime', 'claude'), 0, err.join(''));
    // With no mode named, the line names the mode the capture would choose (R12 of the questions in the chat).
    assert.match(out.join(''), new RegExp(`^Scope: worktree, from HEAD \\(${head.slice(0, 8)}\\) to the working tree; The change has no path left to review: scope\\.exclude \\(src/\\*\\*\\) leaves out all 1 of its changed paths$`, 'm'));
    out.length = 0;
    assert.equal(await config('show', '--runtime', 'claude', '--json'), 0, err.join(''));
    const json = JSON.parse(out.join('')) as { scope: unknown };
    assert.deepEqual(json.scope, { mode: 'worktree', pullRequest: null, base: head, baseName: 'HEAD', target: null, commits: null, fileCount: 0, excludedCount: 0, uncommitted: null, empty: 'The change has no path left to review: scope.exclude (src/**) leaves out all 1 of its changed paths', files: [], excluded: [] }, 'an empty change keeps its reason, with two empty lists');
  });

  describe('the Scope line (R12 of the questions in the chat)', () => {
    const scopeOf = async (...args: string[]): Promise<string> => {
      out.length = 0;
      assert.equal(await config('show', '--runtime', 'claude', ...args), 0, err.join(''));
      return out.join('').split('\n')[0]!;
    };
    const short = (revision: string): string => git(repo, 'rev-parse', revision).slice(0, 8);

    it('names the last commit with its parent, and the working tree with its uncommitted files', async () => {
      assert.equal(await scopeOf('--last-commit'), `Scope: last-commit, 1 commit and 1 file, from the parent of HEAD (${short('HEAD~1')}) to ${short('HEAD')}`);
      write(repo, 'src/a.ts', 'c\n');
      write(repo, 'src/new.ts', 'new\n');
      assert.equal(await scopeOf('--worktree'), `Scope: worktree, no commit and 2 files, from HEAD (${short('HEAD')}) to the working tree, where 2 files hold uncommitted changes`);
    });

    it('names a ref and a range by what the flags gave, the merge base by its ref, and says when the working tree holds no uncommitted change', async () => {
      write(repo, 'src/b.ts', 'b\n');
      commitAll(repo, 'a second commit');
      assert.equal(await scopeOf('--ref', 'HEAD~2'), `Scope: ref, 2 commits and 2 files, from HEAD~2 (${short('HEAD~2')}) to the working tree, which has no uncommitted change`);
      assert.equal(await scopeOf('--from', 'HEAD~1', '--to', 'HEAD'), `Scope: range, 1 commit and 1 file, from HEAD~1 (${short('HEAD~1')}) to the working tree, which has no uncommitted change`);
      assert.equal(await scopeOf('--from', 'HEAD~1', '--to', 'HEAD', '--merge-base'), `Scope: range, 1 commit and 1 file, from the merge base with HEAD~1 (${short('HEAD~1')}) to the working tree, which has no uncommitted change`);
    });

    it('names branch for --branch, with the merge base with the base ref, counts a merge as one commit and an uncommitted file only inside --path', async () => {
      const start = git(repo, 'rev-parse', 'HEAD');
      git(repo, 'update-ref', 'refs/remotes/origin/main', start);
      git(repo, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
      const branch = git(repo, 'rev-parse', '--abbrev-ref', 'HEAD');
      // A side branch merged into this one: two commits on it, one merge on the first parent.
      git(repo, 'checkout', '-q', '-b', 'side');
      write(repo, 'src/side.ts', 'side\n');
      commitAll(repo, 'side one');
      write(repo, 'src/side.ts', 'side two\n');
      commitAll(repo, 'side two');
      git(repo, 'checkout', '-q', branch);
      write(repo, 'src/b.ts', 'b\n');
      commitAll(repo, 'on the branch');
      git(repo, 'merge', '-q', '--no-ff', '-m', 'merge side', 'side');
      assert.equal(await scopeOf('--branch'), `Scope: branch, 2 commits and 2 files, from the merge base with origin/main (${start.slice(0, 8)}) to the working tree, which has no uncommitted change`);
      write(repo, 'src/b.ts', 'b changed\n');
      write(repo, 'src/side.ts', 'side changed\n');
      assert.equal(await scopeOf('--branch', '--path', 'src/b.ts'), `Scope: branch, 1 commit and 1 file, from the merge base with origin/main (${start.slice(0, 8)}) to the working tree, where 1 file holds uncommitted changes`, 'the commits and the uncommitted files of the path alone');
      assert.equal(await scopeOf('--branch', '--base', 'HEAD~1'), `Scope: branch, 1 commit and 2 files, from the merge base with HEAD~1 (${short('HEAD~1')}) to the working tree, where 2 files hold uncommitted changes`);
      // The same change named as a range from the merge base with review.base reads as branch, as status reads the run (R12 of the questions in the chat).
      assert.equal(await scopeOf('--from', 'origin/main', '--to', 'HEAD', '--merge-base'), `Scope: branch, 2 commits and 2 files, from the merge base with origin/main (${start.slice(0, 8)}) to the working tree, where 2 files hold uncommitted changes`);
      assert.match(await scopeOf('--from', 'origin/main', '--to', 'HEAD'), /^Scope: range, /, 'a range not from the merge base keeps its mode');
    });
  });

  it('refuses show without a runtime, a mistaken subcommand, an argument or a flag the subcommand does not take, with the usage', async () => {
    for (const args of [['show'], ['nope'], [], ['show', 'extra', '--runtime', 'claude'], ['init', 'x', '--clone'], ['explain', '--json'], ['validate', '--runtime', 'claude'], ['init'], ['init', '--repository', '--clone'], ['explain', 'nope'], ['validate', '--layer', 'managed']]) {
      err.length = 0;
      assert.equal(await config(...args), 1, args.join(' '));
      assert.match(err.join(''), /usage:/, args.join(' '));
    }
  });

  describe('--pr (R1, R6, R15 of the review on the pull request)', () => {
    /** The flags that make `gh` the stand-in under `steps`, whose script the environment names. */
    const withGh = (t: TestContext, steps: readonly FakeGhStep[]): string[] => {
      const { script } = fakeGhWith(t, steps);
      io = { ...io, environment: { ...io.environment, FAKE_GH_SCRIPT: script } };
      return ['--set', `github.executable=${JSON.stringify(process.execPath)}`, '--set', `github.args=[${JSON.stringify(fakeGh)}]`];
    };

    it('shows the scope review --pr would capture, from the merge base the fake gh gives, with the repository\'s file read there, and starts no run', async (t) => {
      const base = git(repo, 'rev-parse', 'HEAD~1');
      const head = git(repo, 'rev-parse', 'HEAD');
      const gh = withGh(t, [
        { endpoint: 'repos/{owner}/{repo}/pulls/42', pages: [{ body: { html_url: 'https://github.com/acme/widgets/pull/42', number: 42, state: 'open', merged: false, head: { sha: head }, base: { ref: 'main' }, changed_files: 1, title: 'A change', body: null, user: { login: 'octo-author' } } }] },
        { endpoint: 'repos/acme/widgets/git/ref/heads/main', pages: [{ body: { object: { sha: 'd'.repeat(40) } } }] },
        { endpoint: `repos/acme/widgets/compare/${'d'.repeat(40)}...${head}`, pages: [{ body: { merge_base_commit: { sha: base } } }] },
        { endpoint: 'repos/acme/widgets/pulls/42/files?per_page=100', pages: [{ body: [{ filename: 'src/a.ts', status: 'modified' }] }] },
      ]);
      assert.equal(await config('show', '--runtime', 'claude', '--pr', '42', ...gh), 0, err.join(''));
      assert.equal(out.join('').split('\n')[0], `Scope: pull-request #42 of acme/widgets, 1 commit and 1 file, from the merge base with main (${base.slice(0, 8)}) to the working tree, which has no uncommitted change`);
      assert.match(out.join(''), new RegExp(`^Repository's file: absent at ${base}$`, 'm'), 'pass 2 reads the repository\'s file at the merge base GitHub gave');
      assert.equal(existsSync(join(locateCheckpoint(repo).root, 'ledger.sqlite')), false, 'no checkpoint, so no run');
    });

    it('refuses what review --pr refuses, a missing gh among them, with its action and exit 2', async (t) => {
      const gh = withGh(t, [
        { endpoint: 'repos/acme/widgets/pulls/42', pages: [{ status: 404, body: { message: 'Not Found' } }] },
        { endpoint: 'repos/{owner}/{repo}/pulls/42', pages: [{ body: { html_url: 'https://github.com/acme/widgets/pull/42', number: 42, state: 'closed', merged: true, head: { sha: 'e'.repeat(40) }, base: { ref: 'main' }, changed_files: 1, title: 'A change', body: null, user: { login: 'octo-author' } } }] },
      ]);
      assert.equal(await config('show', '--runtime', 'claude', '--pr', 'https://github.com/acme/widgets/pull/42', ...gh), 2, err.join(''));
      assert.match(err.join(''), /^refused: reading pull request #42: GitHub answered 404: Not Found; run `gh auth login --hostname github\.com`, or set GH_TOKEN with an account that can read pull request #42 of github\.com\/acme\/widgets$/m);
      err.length = 0;
      assert.equal(await config('show', '--runtime', 'claude', '--pr', '42', ...gh), 2);
      assert.match(err.join(''), /^refused: pull request #42 of acme\/widgets is merged, and deep-review reviews an open pull request only$/m);
      err.length = 0;
      assert.equal(await config('show', '--runtime', 'claude', '--pr', '42', '--set', `github.executable=${JSON.stringify(join(root, 'no-gh'))}`), 2);
      assert.match(err.join(''), /no-gh is not a file; set github\.executable to the path of gh's executable/);
    });
  });

  it('refuses a --set of another runtime\'s setting, as the dedicated flag is refused, and takes one of the run\'s runtime', async () => {
    assert.equal(await config('show', '--runtime', 'claude', '--set', 'runtimes.codex.windows_sandbox=none'), 1);
    assert.match(err.join(''), /--set runtimes\.codex\.windows_sandbox applies only to runtime codex, not claude/);
    assert.match(err.join(''), /usage:/);
    err.length = 0;
    assert.equal(await config('show', '--runtime', 'codex', '--set', 'runtimes.claude.strong=x'), 1);
    assert.match(err.join(''), /--set runtimes\.claude\.strong applies only to runtime claude, not codex/);
    err.length = 0;
    assert.equal(await config('show', '--runtime', 'codex', '--set', 'runtimes.codex.windows_sandbox=none'), 0, err.join(''));
    assert.match(out.join(''), /^ {2}runtimes\.codex\.windows_sandbox +"none" {2}from a flag$/m);
  });

  it('refuses a --set of a check command without --fix, and takes the check timeout, which is no check command', async () => {
    assert.equal(await config('show', '--runtime', 'claude', '--set', 'checks.lint=npm run lint'), 1);
    assert.match(err.join(''), /--set checks\.lint applies only with --fix, as --check does/);
    err.length = 0;
    assert.equal(await config('show', '--runtime', 'claude', '--set', 'checks.timeout_minutes=5'), 0, err.join(''));
  });

  it('validates the working tree\'s repository file by default, and a file named for a layer, exiting 2 for a problem', async () => {
    write(repo, repositoryConfigPath, 'schema = 1\nscope.exclude = ["dist/**"]\n');
    assert.equal(await config('validate'), 0, err.join(''));
    assert.match(out.join(''), /^valid: .*config\.toml as the repository's file, setting scope\.exclude$/m);
    write(repo, repositoryConfigPath, 'schema = 1\nrun.concurrency = 2\n');
    assert.equal(await config('validate'), 2);
    assert.match(err.join(''), /run\.concurrency: the repository's file cannot set it/);
    out.length = 0;
    assert.equal(await config('validate', repositoryConfigPath, '--layer', 'operator'), 0, err.join(''));
    assert.match(out.join(''), /as the operator's file, setting run\.concurrency/);
    err.length = 0;
    assert.equal(await config('validate', 'missing.toml'), 2);
    assert.match(err.join(''), /is not a file to validate/);
  });

  it('refuses a directory and an oversized file as the layer\'s read words them, exiting 2', async () => {
    mkdirSync(join(root, 'directory.toml'));
    assert.equal(await config('validate', join(root, 'directory.toml'), '--layer', 'clone'), 2);
    assert.match(err.join(''), /directory\.toml: the clone's file is not a regular file; replace it with a TOML file or remove it/);
    err.length = 0;
    writeFileSync(join(root, 'large.toml'), `schema = 1\n#${'x'.repeat(65_536)}\n`);
    assert.equal(await config('validate', join(root, 'large.toml'), '--layer', 'operator'), 2);
    assert.match(err.join(''), /large\.toml: the operator's file holds \d+ bytes, more than the 65536 the engine reads/);
  });

  it('refuses a file it cannot read, or cannot stat, as a problem exiting 2, not an error exiting 1', async (t) => {
    // Windows has no unreadable mode bits and root reads through them; nothing to test then.
    if (process.platform === 'win32' || process.getuid?.() === 0) return t.skip('file modes do not deny reading here');
    writeFileSync(join(root, 'locked.toml'), 'schema = 1\n');
    chmodSync(join(root, 'locked.toml'), 0o000);
    assert.equal(await config('validate', join(root, 'locked.toml')), 2);
    assert.match(err.join(''), /locked\.toml: the repository's file cannot be read: EACCES/);
    err.length = 0;
    mkdirSync(join(root, 'closed'));
    writeFileSync(join(root, 'closed', 'config.toml'), 'schema = 1\n');
    chmodSync(join(root, 'closed'), 0o000);
    try {
      assert.equal(await config('validate', join(root, 'closed', 'config.toml'), '--layer', 'operator'), 2);
      assert.match(err.join(''), /config\.toml: the operator's file cannot be read: EACCES/);
    } finally {
      // Open again, so the tree can be removed.
      chmodSync(join(root, 'closed'), 0o700);
    }
  });

  it('writes a new file for each layer, which validates, and refuses to write over one', async () => {
    const paths = {
      repository: join(repo, ...repositoryConfigPath.split('/')),
      operator: process.platform === 'win32' ? join(root, 'appdata', 'deep-review', 'config.toml') : join(root, 'xdg', 'deep-review', 'config.toml'),
      clone: join(locateCheckpoint(repo).commonDir, cloneConfigName),
    };
    for (const layer of ['repository', 'operator', 'clone'] as const) {
      out.length = 0;
      assert.equal(await config('init', `--${layer}`), 0, err.join(''));
      assert.equal(out.join('').trim(), paths[layer]);
      assert.equal(readFileSync(paths[layer], 'utf8'), initText(layer, policy));
      out.length = 0;
      assert.equal(await config('validate', paths[layer], '--layer', layer), 0, err.join(''));
      err.length = 0;
      assert.equal(await config('init', `--${layer}`), 2, layer);
      assert.match(err.join(''), /exists, and config init writes only a new file/);
    }
  });
});
