import assert from 'node:assert/strict';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it, type TestContext } from 'node:test';
import {
  artifactTargets,
  assembleArtifact,
  assertUnderDist,
  compareTrees,
  digestTree,
  pluginVersion,
  publishArtifact,
  type ArtifactTarget,
} from '../../src/build/artifacts.ts';

/** Bytes a naive text copy would damage: CRLF, a NUL, and non-ASCII. */
const awkwardBytes = Buffer.from('line one\r\nline two\n\0é\n', 'utf8');

const write = (root: string, path: string, content: Buffer | string): void => {
  const absolute = join(root, ...path.split('/'));
  mkdirSync(join(absolute, '..'), { recursive: true });
  writeFileSync(absolute, content);
};

describe('digestTree', () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'deep-review-digest-'));
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('lists every file with forward-slash paths, sorted, hashed by content', () => {
    write(root, 'b.txt', 'b');
    write(root, 'nested/deeper/a.txt', 'a');
    write(root, 'nested/z.bin', awkwardBytes);
    const digest = digestTree(root);
    assert.deepEqual([...digest.keys()], ['b.txt', 'nested/deeper/a.txt', 'nested/z.bin']);
    // sha256 of the single byte "a"
    assert.equal(digest.get('nested/deeper/a.txt'), 'ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb');
    assert.notEqual(digest.get('b.txt'), digest.get('nested/deeper/a.txt'));
  });

  it('returns an empty digest for an empty directory', () => {
    assert.equal(digestTree(root).size, 0);
  });

  it('ignores empty directories, which an install cannot represent', () => {
    mkdirSync(join(root, 'empty'));
    assert.equal(digestTree(root).size, 0);
  });

  it('throws when the root does not exist', () => {
    assert.throws(() => digestTree(join(root, 'absent')), /does not exist/);
  });

  it('refuses a symlink instead of guessing what it would be after install', (t) => {
    write(root, 'real.txt', 'x');
    try {
      symlinkSync(join(root, 'real.txt'), join(root, 'link.txt'));
    } catch (error) {
      // Windows without Developer Mode denies symlink creation; nothing to test then.
      if ((error as NodeJS.ErrnoException).code === 'EPERM') return t.skip('symlinks are not permitted here');
      throw error;
    }
    assert.throws(() => digestTree(root), /Unsupported entry/);
  });
});

describe('compareTrees', () => {
  const digest = (entries: Record<string, string>): Map<string, string> => new Map(Object.entries(entries));

  it('reports nothing for identical trees', () => {
    assert.deepEqual(compareTrees(digest({ 'a': '1', 'b': '2' }), digest({ 'b': '2', 'a': '1' })), []);
  });

  it('reports nothing for two empty trees', () => {
    assert.deepEqual(compareTrees(digest({}), digest({})), []);
  });

  it('classifies missing, extra and changed paths, sorted by path', () => {
    const differences = compareTrees(digest({ 'z': '1', 'a': '1', 'm': '1' }), digest({ 'z': '1', 'a': '2', 'q': '1' }));
    assert.deepEqual(differences, [
      { path: 'a', kind: 'changed' },
      { path: 'm', kind: 'missing' },
      { path: 'q', kind: 'extra' },
    ]);
  });

  it('treats an empty expected tree as making every actual file extra', () => {
    assert.deepEqual(compareTrees(digest({}), digest({ 'x': '1' })), [{ path: 'x', kind: 'extra' }]);
  });
});

describe('pluginVersion', () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'deep-review-version-'));
    write(root, 'plugin.json', '{ "name": "sample" }\n');
    write(root, 'skills/sample/SKILL.md', awkwardBytes);
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('is the version of the package, a + and 12 hexadecimal characters of a digest of the files', () => {
    // Pinned, so that a change of the computation is a deliberate change of every version.
    assert.equal(pluginVersion('9.9.9', new Map([['a', '1'], ['b/c', '2']])), '9.9.9+491361a98182');
    assert.match(pluginVersion('0.0.0', digestTree(root)), /^0\.0\.0\+[0-9a-f]{12}$/);
  });

  it('gives the same tree the same version', () => {
    const copy = mkdtempSync(join(tmpdir(), 'deep-review-version-'));
    try {
      write(copy, 'skills/sample/SKILL.md', awkwardBytes);
      write(copy, 'plugin.json', '{ "name": "sample" }\n');
      assert.equal(pluginVersion('0.0.0', digestTree(copy)), pluginVersion('0.0.0', digestTree(root)));
    } finally {
      rmSync(copy, { recursive: true, force: true });
    }
  });

  it('gives a tree with one different byte, one more file or a moved file another version', () => {
    const before = pluginVersion('0.0.0', digestTree(root));
    write(root, 'skills/sample/SKILL.md', Buffer.concat([awkwardBytes.subarray(0, -1), Buffer.from('!')]));
    const changed = pluginVersion('0.0.0', digestTree(root));
    assert.notEqual(changed, before);
    write(root, 'skills/sample/extra.md', '');
    const added = pluginVersion('0.0.0', digestTree(root));
    assert.notEqual(added, changed);
    assert.notEqual(pluginVersion('0.0.0', new Map([['b', '1']])), pluginVersion('0.0.0', new Map([['a', '1']])));
  });

  it('gives another package version another version', () => {
    assert.notEqual(pluginVersion('0.0.1', digestTree(root)), pluginVersion('0.0.0', digestTree(root)));
  });
});

describe('assembleArtifact and publishArtifact', () => {
  let repository: string;
  let staging: string;
  const target: ArtifactTarget = { name: 'sample', source: 'skill/sample', destination: 'dist/sample', engine: '.' };

  beforeEach(() => {
    repository = mkdtempSync(join(tmpdir(), 'deep-review-repo-'));
    staging = join(repository, '.staging');
  });
  afterEach(() => rmSync(repository, { recursive: true, force: true }));

  it('copies the source tree byte for byte into staging', () => {
    write(repository, 'skill/sample/SKILL.md', awkwardBytes);
    write(repository, 'skill/sample/agents/openai.yaml', 'interface: {}\n');
    const staged = assembleArtifact(repository, target, staging);
    assert.equal(staged, join(staging, 'sample'));
    assert.deepEqual(readFileSync(join(staged, 'SKILL.md')), awkwardBytes);
    assert.deepEqual(compareTrees(digestTree(join(repository, 'skill/sample')), digestTree(staged)), []);
  });

  it('stages an empty source as an empty artifact', () => {
    mkdirSync(join(repository, 'skill/sample'), { recursive: true });
    const staged = assembleArtifact(repository, target, staging);
    assert.equal(digestTree(staged).size, 0);
  });

  it('refuses a missing source and an already used staging directory', () => {
    assert.throws(() => assembleArtifact(repository, target, staging), /source does not exist/);
    write(repository, 'skill/sample/SKILL.md', 'x');
    assembleArtifact(repository, target, staging);
    assert.throws(() => assembleArtifact(repository, target, staging), /already exists/);
  });

  it('replaces the destination wholesale, so a stale file does not survive a rebuild', () => {
    write(repository, 'skill/sample/SKILL.md', 'new');
    write(repository, 'dist/sample/SKILL.md', 'old');
    write(repository, 'dist/sample/stale.md', 'gone');
    const staged = assembleArtifact(repository, target, staging);
    publishArtifact(repository, target, staged);
    assert.equal(readFileSync(join(repository, 'dist/sample/SKILL.md'), 'utf8'), 'new');
    assert.equal(existsSync(join(repository, 'dist/sample/stale.md')), false);
    assert.deepEqual(readdirSync(join(repository, 'dist')), ['sample'], 'nothing of the publish is left beside the artifact');
  });

  it('keeps the old artifact when the new one cannot be renamed into its place', () => {
    write(repository, 'skill/sample/SKILL.md', 'new');
    write(repository, 'dist/sample/SKILL.md', 'old');
    const staged = assembleArtifact(repository, target, staging);
    const rename = (from: string, to: string): void => {
      if (from.endsWith('incoming')) throw Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' });
      renameSync(from, to);
    };
    assert.throws(() => publishArtifact(repository, target, staged, rename), /EPERM/);
    assert.equal(readFileSync(join(repository, 'dist/sample/SKILL.md'), 'utf8'), 'old');
    assert.deepEqual(readdirSync(join(repository, 'dist')), ['sample'], 'nothing of the failed publish is left beside the artifact');
  });

  it('throws both errors and names where the old tree is when it cannot be put back either', () => {
    write(repository, 'skill/sample/SKILL.md', 'new');
    write(repository, 'dist/sample/SKILL.md', 'old');
    const staged = assembleArtifact(repository, target, staging);
    const original = new Error('EXDEV: cross-device link not permitted, rename');
    const restore = new Error('EIO: i/o error, rename');
    const rename = (from: string, to: string): void => {
      if (from.endsWith('incoming')) throw original;
      if (from.endsWith('outgoing')) throw restore;
      renameSync(from, to);
    };
    let thrown: unknown;
    try {
      publishArtifact(repository, target, staged, rename);
    } catch (error) {
      thrown = error;
    }
    assert.ok(thrown instanceof AggregateError, String(thrown));
    assert.deepEqual(thrown.errors, [original, restore]);
    const [work] = readdirSync(join(repository, 'dist')).filter((name) => name.startsWith('.sample-publish-'));
    assert.ok(work, 'the work directory holding the old tree is kept');
    const outgoing = join(repository, 'dist', work, 'outgoing');
    assert.ok(thrown.message.includes(outgoing), thrown.message);
    assert.equal(readFileSync(join(outgoing, 'SKILL.md'), 'utf8'), 'old');
  });

  it('keeps the old tree when something else takes the destination while it is moved aside', () => {
    write(repository, 'skill/sample/SKILL.md', 'new');
    write(repository, 'dist/sample/SKILL.md', 'old');
    const staged = assembleArtifact(repository, target, staging);
    const rename = (from: string, to: string): void => {
      if (from.endsWith('incoming')) {
        write(repository, 'dist/sample/SKILL.md', 'intruder');
        throw Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' });
      }
      renameSync(from, to);
    };
    assert.throws(() => publishArtifact(repository, target, staged, rename), AggregateError);
    const [work] = readdirSync(join(repository, 'dist')).filter((name) => name.startsWith('.sample-publish-'));
    assert.ok(work, 'the work directory holding the old tree is kept');
    assert.equal(readFileSync(join(repository, 'dist', work, 'outgoing/SKILL.md'), 'utf8'), 'old');
  });

  it('removes the work directories an earlier publish of the target left, once it succeeds', () => {
    write(repository, 'skill/sample/SKILL.md', 'new');
    write(repository, 'dist/sample/SKILL.md', 'old');
    write(repository, 'dist/.sample-publish-x/outgoing/SKILL.md', 'older');
    write(repository, 'dist/.other-publish-y/outgoing/SKILL.md', 'another target');
    const staged = assembleArtifact(repository, target, staging);
    publishArtifact(repository, target, staged);
    assert.deepEqual(readdirSync(join(repository, 'dist')).sort(), ['.other-publish-y', 'sample']);
  });

  it('keeps the work directories an earlier publish left when this one fails', () => {
    write(repository, 'skill/sample/SKILL.md', 'new');
    write(repository, 'dist/sample/SKILL.md', 'old');
    write(repository, 'dist/.sample-publish-x/outgoing/SKILL.md', 'older');
    const staged = assembleArtifact(repository, target, staging);
    const rename = (from: string, to: string): void => {
      if (from.endsWith('incoming')) throw Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' });
      renameSync(from, to);
    };
    assert.throws(() => publishArtifact(repository, target, staged, rename), /EPERM/);
    assert.deepEqual(readdirSync(join(repository, 'dist')).sort(), ['.sample-publish-x', 'sample']);
  });

  describe('over a symlink whose target is gone', () => {
    const link = (t: TestContext): boolean => {
      mkdirSync(join(repository, 'dist'), { recursive: true });
      try {
        symlinkSync(join(repository, 'absent'), join(repository, 'dist/sample'), 'dir');
        return true;
      } catch (error) {
        // Windows without Developer Mode denies symlink creation; nothing to test then.
        if ((error as NodeJS.ErrnoException).code !== 'EPERM') throw error;
        t.skip('symlinks are not permitted here');
        return false;
      }
    };

    it('replaces the link with the new tree', (t) => {
      write(repository, 'skill/sample/SKILL.md', 'new');
      if (!link(t)) return;
      const staged = assembleArtifact(repository, target, staging);
      publishArtifact(repository, target, staged);
      assert.equal(lstatSync(join(repository, 'dist/sample')).isDirectory(), true);
      assert.equal(readFileSync(join(repository, 'dist/sample/SKILL.md'), 'utf8'), 'new');
      assert.deepEqual(readdirSync(join(repository, 'dist')), ['sample'], 'nothing of the publish is left beside the artifact');
    });

    it('puts the link back when the new tree cannot be renamed into its place', (t) => {
      write(repository, 'skill/sample/SKILL.md', 'new');
      if (!link(t)) return;
      const staged = assembleArtifact(repository, target, staging);
      const rename = (from: string, to: string): void => {
        if (from.endsWith('incoming')) throw Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' });
        renameSync(from, to);
      };
      assert.throws(() => publishArtifact(repository, target, staged, rename), /EPERM/);
      assert.equal(lstatSync(join(repository, 'dist/sample')).isSymbolicLink(), true);
      assert.deepEqual(readdirSync(join(repository, 'dist')), ['sample'], 'nothing of the failed publish is left beside the artifact');
    });
  });

  describe('when the work directory cannot be removed', () => {
    // A read-only directory keeps rmSync from removing what is inside it, except as root or on Windows.
    const skip = process.platform === 'win32' || process.getuid?.() === 0;
    const unlock = (root: string): void => {
      for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
        if (entry.isDirectory()) chmodSync(join(entry.parentPath, entry.name), 0o755);
      }
    };
    afterEach(() => unlock(repository));

    it('still publishes, leaving the work directory beside the artifact', { skip }, () => {
      write(repository, 'skill/sample/SKILL.md', 'new');
      write(repository, 'dist/sample/locked/SKILL.md', 'old');
      chmodSync(join(repository, 'dist/sample/locked'), 0o555);
      const staged = assembleArtifact(repository, target, staging);
      publishArtifact(repository, target, staged);
      assert.equal(readFileSync(join(repository, 'dist/sample/SKILL.md'), 'utf8'), 'new');
      assert.equal(existsSync(join(repository, 'dist/sample/locked')), false);
    });

    it('throws the error that failed the publish, not the removal', { skip }, () => {
      write(repository, 'skill/sample/locked/SKILL.md', 'new');
      write(repository, 'dist/sample/SKILL.md', 'old');
      const staged = assembleArtifact(repository, target, staging);
      chmodSync(join(staged, 'locked'), 0o555);
      const rename = (from: string, to: string): void => {
        if (from.endsWith('incoming')) throw Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' });
        renameSync(from, to);
      };
      assert.throws(() => publishArtifact(repository, target, staged, rename), /EPERM: operation not permitted, rename/);
      assert.equal(readFileSync(join(repository, 'dist/sample/SKILL.md'), 'utf8'), 'old');
    });
  });

  it('creates dist when it does not exist yet', () => {
    write(repository, 'skill/sample/SKILL.md', 'x');
    const staged = assembleArtifact(repository, target, staging);
    publishArtifact(repository, target, staged);
    assert.equal(readFileSync(join(repository, 'dist/sample/SKILL.md'), 'utf8'), 'x');
  });

  it('refuses to publish a staged tree that does not exist', () => {
    assert.throws(() => publishArtifact(repository, target, join(staging, 'sample')), /Staged artifact does not exist/);
  });

  it('never deletes outside dist, whatever the target says', () => {
    write(repository, 'skill/sample/SKILL.md', 'x');
    write(repository, 'precious.txt', 'keep');
    const staged = assembleArtifact(repository, target, staging);
    for (const destination of ['.', 'dist', 'dist/../precious.txt', 'skill', '../elsewhere', 'dist/..']) {
      assert.throws(() => publishArtifact(repository, { ...target, destination }, staged), /must be a directory under/, destination);
    }
    assert.equal(readFileSync(join(repository, 'precious.txt'), 'utf8'), 'keep');
  });
});

describe('assertUnderDist', () => {
  const repository = join(tmpdir(), 'repo');

  it('accepts a directory strictly inside dist', () => {
    assertUnderDist(repository, join(repository, 'dist', 'claude'));
    assertUnderDist(repository, join(repository, 'dist', 'a', 'b'));
  });

  it('rejects dist itself, its parents, siblings and absolute escapes', () => {
    for (const destination of [join(repository, 'dist'), repository, join(repository, 'skill'), join(repository, 'dist', '..', 'skill'), '/']) {
      assert.throws(() => assertUnderDist(repository, destination), /must be a directory under/, destination);
    }
  });
});

describe('artifactTargets', () => {
  it('declares one target per runtime with distinct names and destinations under dist', () => {
    const names = artifactTargets.map((target) => target.name);
    assert.deepEqual(names, ['claude', 'codex']);
    assert.equal(new Set(artifactTargets.map((target) => target.destination)).size, names.length);
    for (const target of artifactTargets) {
      assert.match(target.source, /^skill\/[a-z]+$/, target.name);
      assert.match(target.destination, /^dist\/[a-z]+$/, target.name);
      assert.doesNotThrow(() => assertUnderDist('/repo', join('/repo', target.destination)));
      assert.ok(target.engine === '.' || /^[a-z-]+(\/[a-z-]+)*$/.test(target.engine), `${target.name} names a directory inside its artifact for the engine`);
    }
  });

  it('puts the engine at the root of the Claude plugin and in the skill directory of the Codex plugin', () => {
    assert.deepEqual(artifactTargets.map((target) => [target.name, target.engine]), [['claude', '.'], ['codex', 'skills/deep-review']]);
  });

  it('gives a version to the manifest of the Codex plugin only', () => {
    assert.deepEqual(artifactTargets.map((target) => [target.name, target.manifest]), [['claude', undefined], ['codex', 'plugin.json']]);
  });
});
