import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { artifactTargets, digestTree, pluginVersion, type ArtifactTarget } from '../../src/build/artifacts.ts';
import type { EngineBundleOptions } from '../../src/build/bundle.ts';
import { formatOutcome, runBuild } from '../../src/build/run.ts';

const write = (root: string, path: string, content: string): void => {
  const absolute = join(root, ...path.split('/'));
  mkdirSync(join(absolute, '..'), { recursive: true });
  writeFileSync(absolute, content);
};

const targets: readonly ArtifactTarget[] = [
  { name: 'alpha', source: 'skill/alpha', destination: 'dist/alpha', engine: '.' },
  { name: 'beta', source: 'skill/beta', destination: 'dist/beta', engine: '.' },
];

/** A small stand-in engine of `repository`: an entry module, roles and a version, which esbuild bundles in a moment. */
const stubEngine = (repository: string, text = 'engine'): EngineBundleOptions => {
  write(repository, 'engine-src/cli.ts', `console.log(${JSON.stringify(text)});\n`);
  write(repository, 'roles/fragments/a.md', 'alpha\n');
  return { entry: join(repository, 'engine-src/cli.ts'), rolesRoot: join(repository, 'roles'), version: '9.9.9', workingDirectory: repository };
};

/** The sources of the repository targets: each SKILL.md, the source manifest of the Codex plugin, and the package.json whose version the manifest and the default engine read. */
const seedArtifactSources = (repository: string): void => {
  for (const target of artifactTargets) write(repository, `${target.source}/SKILL.md`, target.name);
  write(repository, 'skill/codex/plugin.json', '{ "name": "deep-review" }\n');
  write(repository, 'package.json', '{ "version": "9.9.9" }\n');
};

/** A repository whose sources and dist/ agree, as after a committed build. */
const seedMatchingRepository = (repository: string): void => {
  write(repository, 'skill/alpha/SKILL.md', 'alpha\r\n');
  write(repository, 'skill/alpha/agents/openai.yaml', 'interface: {}\n');
  write(repository, 'skill/beta/SKILL.md', 'beta\n');
  write(repository, 'dist/alpha/SKILL.md', 'alpha\r\n');
  write(repository, 'dist/alpha/agents/openai.yaml', 'interface: {}\n');
  write(repository, 'dist/beta/SKILL.md', 'beta\n');
};

describe('runBuild', () => {
  let repository: string;
  let stagingParent: string;
  beforeEach(() => {
    repository = mkdtempSync(join(tmpdir(), 'deep-review-run-'));
    stagingParent = join(repository, '.staging');
    mkdirSync(stagingParent);
  });
  afterEach(() => rmSync(repository, { recursive: true, force: true }));

  it('verifies a matching dist/ without touching it', async () => {
    seedMatchingRepository(repository);
    const outcome = await runBuild({ repositoryRoot: repository, verify: true, targets, stagingParent, engine: null });
    assert.equal(outcome.ok, true);
    assert.deepEqual(outcome.outcomes.map((o) => [o.target.name, o.files, o.differences, o.published]), [
      ['alpha', 2, [], false],
      ['beta', 1, [], false],
    ]);
  });

  it('reports every kind of difference per target and fails verification', async () => {
    seedMatchingRepository(repository);
    write(repository, 'skill/alpha/SKILL.md', 'alpha changed\n');
    write(repository, 'skill/beta/new.md', 'new');
    write(repository, 'dist/beta/stale.md', 'stale');
    const outcome = await runBuild({ repositoryRoot: repository, verify: true, targets, stagingParent, engine: null });
    assert.equal(outcome.ok, false);
    assert.deepEqual(outcome.outcomes[0]?.differences, [{ path: 'SKILL.md', kind: 'changed' }]);
    assert.deepEqual(outcome.outcomes[1]?.differences, [
      { path: 'new.md', kind: 'missing' },
      { path: 'stale.md', kind: 'extra' },
    ]);
    assert.equal(readFileSync(join(repository, 'dist/alpha/SKILL.md'), 'utf8'), 'alpha\r\n', 'verify never writes');
    assert.equal(existsSync(join(repository, 'dist/beta/stale.md')), true, 'verify never deletes');
  });

  it('treats an absent dist/ as every file missing', async () => {
    seedMatchingRepository(repository);
    rmSync(join(repository, 'dist'), { recursive: true });
    const outcome = await runBuild({ repositoryRoot: repository, verify: true, targets, stagingParent, engine: null });
    assert.equal(outcome.ok, false);
    assert.deepEqual(outcome.outcomes.map((o) => o.differences.map((d) => d.kind)), [['missing', 'missing'], ['missing']]);
  });

  it('build mode replaces dist/ so that a following verify passes', async () => {
    seedMatchingRepository(repository);
    write(repository, 'skill/alpha/SKILL.md', 'alpha changed\n');
    write(repository, 'dist/beta/stale.md', 'stale');
    const built = await runBuild({ repositoryRoot: repository, verify: false, targets, stagingParent, engine: null });
    assert.equal(built.ok, true);
    assert.deepEqual(built.outcomes.map((o) => [o.published, o.differences.length]), [[true, 1], [true, 1]]);
    assert.equal(readFileSync(join(repository, 'dist/alpha/SKILL.md'), 'utf8'), 'alpha changed\n');
    assert.equal(existsSync(join(repository, 'dist/beta/stale.md')), false);
    assert.equal((await runBuild({ repositoryRoot: repository, verify: true, targets, stagingParent, engine: null })).ok, true);
  });

  it('build mode on an already current dist/ reports it unchanged', async () => {
    seedMatchingRepository(repository);
    const built = await runBuild({ repositoryRoot: repository, verify: false, targets, stagingParent, engine: null });
    assert.equal(built.ok, true);
    assert.deepEqual(built.outcomes.map((o) => o.differences), [[], []]);
  });

  it('removes its staging directory even when a target cannot be assembled', async () => {
    write(repository, 'skill/alpha/SKILL.md', 'alpha');
    await assert.rejects(runBuild({ repositoryRoot: repository, verify: true, targets, stagingParent, engine: null }), /source does not exist/);
    assert.deepEqual(readdirSync(stagingParent), []);
  });

  it('publishes nothing when a later target cannot be assembled', async () => {
    seedMatchingRepository(repository);
    write(repository, 'skill/alpha/SKILL.md', 'alpha changed\n');
    rmSync(join(repository, 'skill/beta'), { recursive: true });
    await assert.rejects(runBuild({ repositoryRoot: repository, verify: false, targets, stagingParent, engine: null }), /source does not exist/);
    assert.equal(readFileSync(join(repository, 'dist/alpha/SKILL.md'), 'utf8'), 'alpha\r\n', 'alpha was assembled but must not be published');
    assert.deepEqual(readdirSync(stagingParent), []);
  });

  it('build mode publishes a tree staged on another filesystem than the repository', async (t) => {
    const elsewhere = '/dev/shm';
    if (!existsSync(elsewhere) || statSync(elsewhere).dev === statSync(repository).dev) return t.skip(`${elsewhere} is not a filesystem apart from ${tmpdir()} here`);
    let staging: string;
    try {
      staging = mkdtempSync(join(elsewhere, 'deep-review-run-'));
    } catch (error) {
      return t.skip(`${elsewhere} cannot be written here: ${(error as Error).message}`);
    }
    seedMatchingRepository(repository);
    write(repository, 'skill/alpha/SKILL.md', 'alpha changed\n');
    try {
      await runBuild({ repositoryRoot: repository, verify: false, targets, stagingParent: staging, engine: null });
    } finally {
      rmSync(staging, { recursive: true, force: true });
    }
    assert.equal(readFileSync(join(repository, 'dist/alpha/SKILL.md'), 'utf8'), 'alpha changed\n');
    assert.deepEqual(readdirSync(join(repository, 'dist')), ['alpha', 'beta'], 'nothing of the publish is left beside the artifacts');
  });

  it('bundles the engine into the directory of the artifact that each target names', async () => {
    seedMatchingRepository(repository);
    const nested: readonly ArtifactTarget[] = [targets[0]!, { ...targets[1]!, engine: 'skills/beta' }];
    const outcome = await runBuild({ repositoryRoot: repository, verify: false, targets: nested, stagingParent, engine: stubEngine(repository) });
    assert.equal(outcome.ok, true);
    assert.equal(existsSync(join(repository, 'dist/alpha/engine/main.mjs')), true);
    assert.equal(existsSync(join(repository, 'dist/beta/skills/beta/engine/main.mjs')), true);
    assert.equal(existsSync(join(repository, 'dist/beta/engine')), false);
    assert.equal(readFileSync(join(repository, 'dist/beta/skills/beta/engine/roles/fragments/a.md'), 'utf8'), 'alpha\n');
  });

  it('refuses 2 artifacts whose engines differ, naming both targets and the first path, and writes nothing', async () => {
    seedMatchingRepository(repository);
    write(repository, 'skill/beta/engine/stray.txt', 'not of the engine\n');
    for (const verify of [false, true]) {
      await assert.rejects(
        runBuild({ repositoryRoot: repository, verify, targets, stagingParent, engine: stubEngine(repository) }),
        { message: 'The engines of alpha and beta differ, first at engine/stray.txt (extra in beta)' },
      );
    }
    assert.equal(existsSync(join(repository, 'dist/alpha/engine')), false, 'a refused build publishes nothing');
    assert.deepEqual(readdirSync(stagingParent), []);
  });

  it('accepts 2 artifacts with one engine, in build mode and in verify mode', async () => {
    seedMatchingRepository(repository);
    const nested: readonly ArtifactTarget[] = [targets[0]!, { ...targets[1]!, engine: 'skills/beta' }];
    const engine = stubEngine(repository);
    assert.equal((await runBuild({ repositoryRoot: repository, verify: false, targets: nested, stagingParent, engine })).ok, true);
    assert.equal((await runBuild({ repositoryRoot: repository, verify: true, targets: nested, stagingParent, engine })).ok, true);
  });

  it('compares no engines when it bundles none', async () => {
    seedMatchingRepository(repository);
    write(repository, 'skill/beta/engine/stray.txt', 'not of the engine\n');
    write(repository, 'dist/beta/engine/stray.txt', 'not of the engine\n');
    const outcome = await runBuild({ repositoryRoot: repository, verify: true, targets, stagingParent, engine: null });
    assert.equal(outcome.ok, true);
  });

  describe('with a manifest', () => {
    const manifested: readonly ArtifactTarget[] = [targets[0]!, { ...targets[1]!, manifest: 'plugin.json' }];
    const source = '{\n  "$schema": "https://example.invalid/schema.json",\n  "name": "beta",\n  "description": "Beta"\n}\n';
    beforeEach(() => {
      seedMatchingRepository(repository);
      write(repository, 'skill/beta/plugin.json', source);
      write(repository, 'package.json', '{ "version": "9.9.9" }\n');
    });

    it('writes the version computed from the tree with the source manifest, after the name, with 2 spaces and a final line feed', async () => {
      await runBuild({ repositoryRoot: repository, verify: false, targets: manifested, stagingParent, engine: null });
      const version = pluginVersion('9.9.9', digestTree(join(repository, 'skill/beta')));
      assert.equal(
        readFileSync(join(repository, 'dist/beta/plugin.json'), 'utf8'),
        `{\n  "$schema": "https://example.invalid/schema.json",\n  "name": "beta",\n  "version": "${version}",\n  "description": "Beta"\n}\n`,
      );
      assert.equal(readFileSync(join(repository, 'skill/beta/plugin.json'), 'utf8'), source, 'the source keeps no version');
      assert.equal((await runBuild({ repositoryRoot: repository, verify: true, targets: manifested, stagingParent, engine: null })).ok, true);
    });

    it('fails verify on one changed byte of the plugin with 2 differences: the file and the manifest', async () => {
      await runBuild({ repositoryRoot: repository, verify: false, targets: manifested, stagingParent, engine: null });
      write(repository, 'skill/beta/SKILL.md', 'beta!\n');
      const outcome = await runBuild({ repositoryRoot: repository, verify: true, targets: manifested, stagingParent, engine: null });
      assert.equal(outcome.ok, false);
      assert.deepEqual(outcome.outcomes[1]?.differences, [{ path: 'SKILL.md', kind: 'changed' }, { path: 'plugin.json', kind: 'changed' }]);
    });

    it('refuses a source manifest that states a version', async () => {
      write(repository, 'skill/beta/plugin.json', '{ "name": "beta", "version": "1.0.0" }\n');
      await assert.rejects(runBuild({ repositoryRoot: repository, verify: false, targets: manifested, stagingParent, engine: null }), /skill\/beta\/plugin\.json states a version/);
      assert.equal(existsSync(join(repository, 'dist/beta/plugin.json')), false);
    });

    it('refuses a target whose manifest does not exist, naming the target and the path', async () => {
      rmSync(join(repository, 'skill/beta/plugin.json'));
      await assert.rejects(
        runBuild({ repositoryRoot: repository, verify: true, targets: manifested, stagingParent, engine: null }),
        { message: 'The manifest of target beta does not exist: skill/beta/plugin.json' },
      );
      assert.deepEqual(readdirSync(stagingParent), []);
    });
  });

  it('defaults to the repository targets', async () => {
    seedArtifactSources(repository);
    const outcome = await runBuild({ repositoryRoot: repository, verify: false, stagingParent, engine: null });
    assert.deepEqual(outcome.outcomes.map((o) => o.target), artifactTargets);
    for (const target of artifactTargets) assert.equal(readFileSync(join(repository, target.destination, 'SKILL.md'), 'utf8'), target.name);
  });
});

describe('formatOutcome', () => {
  const alpha = targets[0]!;

  it('prints a match line per target in verify mode', () => {
    const text = formatOutcome({ ok: true, outcomes: [{ target: alpha, files: 1, differences: [], published: false }] });
    assert.equal(text, 'alpha: 1 file, matches dist/alpha');
  });

  it('prints each difference under its target and a closing instruction', () => {
    const text = formatOutcome({
      ok: false,
      outcomes: [{ target: alpha, files: 2, differences: [{ path: 'a.md', kind: 'changed' }, { path: 'b/c.md', kind: 'missing' }], published: false }],
    });
    assert.equal(text, [
      'alpha: 2 files, differs from dist/alpha',
      '  changed a.md',
      '  missing b/c.md',
      'dist/ is out of date: run `npm run build` and commit the result',
    ].join('\n'));
  });

  it('says what build mode wrote, and when nothing changed', () => {
    assert.equal(formatOutcome({ ok: true, outcomes: [{ target: alpha, files: 0, differences: [], published: true }] }), 'alpha: 0 files, dist/alpha unchanged');
    assert.equal(
      formatOutcome({ ok: true, outcomes: [{ target: alpha, files: 3, differences: [{ path: 'x', kind: 'extra' }], published: true }] }),
      'alpha: 3 files, wrote dist/alpha (1 changed)\n  extra   x',
    );
  });
});

describe('scripts/build.ts', () => {
  const script = resolve(import.meta.dirname, '../../scripts/build.ts');
  let repository: string;
  beforeEach(() => {
    repository = mkdtempSync(join(tmpdir(), 'deep-review-cli-'));
    seedArtifactSources(repository);
    // The script bundles the repository's engine into every artifact: a small stand-in entry and roles here.
    write(repository, 'src/cli.ts', 'console.log("engine");\n');
    write(repository, 'roles/manifest.json', JSON.stringify({ schemaVersion: 1, roles: { only: ['a.md'] } }));
    write(repository, 'roles/fragments/a.md', 'alpha\n');
  });
  afterEach(() => rmSync(repository, { recursive: true, force: true }));

  const run = (...args: string[]) => spawnSync(process.execPath, [script, '--root', repository, ...args], { encoding: 'utf8' });

  it('exits 1 from --verify when dist/ is missing and 0 once it is built, with the engine in every artifact', () => {
    const failed = run('--verify');
    assert.equal(failed.status, 1, failed.stderr);
    assert.match(failed.stdout, /claude: 5 files, differs from dist\/claude/);
    assert.match(failed.stdout, /missing SKILL\.md/);
    assert.match(failed.stdout, /missing engine\/main\.mjs/);
    const built = run();
    assert.equal(built.status, 0, built.stderr);
    assert.match(built.stdout, /wrote dist\/claude/);
    const verified = run('--verify');
    assert.equal(verified.status, 0, verified.stderr);
    assert.match(verified.stdout, /codex: 6 files, matches dist\/codex/);
    assert.match((JSON.parse(readFileSync(join(repository, 'dist', 'codex', 'plugin.json'), 'utf8')) as { version: string }).version, /^9\.9\.9\+[0-9a-f]{12}$/);
    assert.equal(readFileSync(join(repository, 'dist', 'codex', 'skills', 'deep-review', 'engine', 'roles', 'fragments', 'a.md'), 'utf8'), 'alpha\n');
    assert.equal(existsSync(join(repository, 'dist', 'codex', 'engine')), false);
    assert.equal((JSON.parse(readFileSync(join(repository, 'dist', 'claude', 'engine', 'engine.json'), 'utf8')) as { version: string }).version, '9.9.9');
    assert.match(readFileSync(join(repository, 'dist', 'claude', 'engine', 'main.mjs'), 'utf8'), /console\.log\("engine"\)/);
  });

  it('rejects an unknown flag', () => {
    const result = run('--bogus');
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /bogus/);
  });
});
