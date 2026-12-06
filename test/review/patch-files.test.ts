import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Checkpoint } from '../../src/checkpoint/checkpoint.ts';
import type { ScopeFile } from '../../src/checkpoint/events.ts';
import { locateCheckpoint } from '../../src/checkpoint/locate.ts';
import { newLinesOf } from '../../src/github/pull-request.ts';
import { capturedFiles, newPathOfPatchPart, patchFiles } from '../../src/review/patch-files.ts';
import { addedLinesOf } from '../../src/review/pull-request-view.ts';
import { captureScope } from '../../src/scope/capture.ts';
import { diffNameStatus, diffPatch } from '../../src/scope/git.ts';
import { commitAll, git, remove, repositoryWith, temporaryDirectory, write } from '../helpers/repository.ts';
import { reported } from '../helpers/review-history.ts';

describe('patchFiles', () => {
  it('finds the part of the patch of each file by its path, quoted by git or holding " b/", and places a finding on its line', (t) => {
    const repo = repositoryWith(temporaryDirectory(t, 'deep-review-patch-files-'), { 'plain.ts': 'one\n', 'old.ts': 'kept\nkept\nkept\nkept\n' });
    const base = git(repo, 'rev-parse', 'HEAD');
    write(repo, 'plain.ts', 'one\ntwo\n');
    write(repo, 'café.ts', 'x\n');
    write(repo, 'a b/a b/c.ts', 'y\n');
    remove(repo, 'old.ts');
    write(repo, 'new.ts', 'kept\nkept\nkept\nkept\nmore\n');
    const head = commitAll(repo, 'change');
    const statuses: Record<string, ScopeFile['status']> = { A: 'added', M: 'modified', D: 'deleted' };
    const files = diffNameStatus(repo, base, head, []).map(({ code, path }) => ({ path, status: statuses[code]! }));
    const patch = diffPatch(repo, base, head, []).toString('utf8');
    assert.match(patch, /^diff --git "a\/caf\\303\\251\.ts" "b\/caf\\303\\251\.ts"$/m, 'git quotes the path of café.ts');
    assert.match(patch, /^rename to new\.ts$/m, 'git writes the move of old.ts as a rename');

    const listed = new Map(patchFiles(files, patch).map((file) => [file.path, file.patch]));

    assert.deepEqual([...listed.keys()].sort(), ['a b/a b/c.ts', 'café.ts', 'new.ts', 'old.ts', 'plain.ts']);
    assert.equal(newLinesOf(listed.get('café.ts')!)?.get(1), 'added', 'a finding on café.ts:1 is on the diff');
    assert.ok(listed.get('café.ts')!.includes('+x\n'));
    assert.ok(listed.get('a b/a b/c.ts')!.includes('+y\n'), 'the part of the path holding " b/" is its own');
    assert.equal(newLinesOf(listed.get('plain.ts')!)?.get(2), 'added');
    assert.equal(newLinesOf(listed.get('new.ts')!)?.get(5), 'added', 'a renamed file is read from its rename line');
    assert.equal(listed.get('old.ts'), null, 'the old side of a rename has no part of its own');
  });

  it('reads the new path of a part from the header as git writes it', () => {
    assert.equal(newPathOfPatchPart('diff --git a/x b/x\nindex 1..2\n'), 'x');
    assert.equal(newPathOfPatchPart('diff --git a/x b/y b/x b/y\n'), 'x b/y');
    assert.equal(newPathOfPatchPart('diff --git "a/tab\\there" "b/tab\\there"\n'), 'tab\there');
    assert.equal(newPathOfPatchPart('diff --git "a/q\\"\\\\" "b/q\\"\\\\"\n'), 'q"\\');
    assert.equal(newPathOfPatchPart('diff --git "a/caf\\303\\251.ts" "b/caf\\303\\251.ts"\n'), 'café.ts');
    assert.equal(newPathOfPatchPart('diff --git a/old "b/caf\\303\\251.ts"\nsimilarity index 90%\nrename from old\nrename to "caf\\303\\251.ts"\n'), 'café.ts');
    assert.equal(newPathOfPatchPart('diff --git a/x b/y\n--- a/x\n+++ b/y\n'), null, 'an unquoted header of two paths names no path plainly');
    assert.equal(newPathOfPatchPart('diff --git "a/x" "b/\\q"\n'), null, 'an escape git never writes is no path');
  });
});

describe('the patch a run captures, whatever the git config of its user', () => {
  for (const [key, header] of [['diff.noprefix', 'diff --git src/a.ts src/a.ts'], ['diff.mnemonicPrefix', 'diff --git c/src/a.ts w/src/a.ts']] as const) {
    it(`keeps git's a/ and b/ prefixes under ${key}, so each file has its part and a finding on an added line is on one`, (t) => {
      const repo = repositoryWith(temporaryDirectory(t, 'deep-review-patch-prefix-'), { 'src/a.ts': 'one\ntwo\nthree\n' });
      git(repo, 'config', key, 'true');
      write(repo, 'src/a.ts', 'one\ntwo\nthree\nfour\n');
      write(repo, 'src/new.ts', 'x\n');
      assert.equal(git(repo, 'diff', 'HEAD', '--', 'src/a.ts').split('\n')[0], header, `git itself writes other prefixes under ${key}`);
      // Closed in the test, not by t.after: hooks run in the order they were added, and Windows refuses to remove the directory of an open ledger.
      const checkpoint = Checkpoint.open(locateCheckpoint(repo).root, { engine: '0.0.0-test' });
      try {
        const state = captureScope(checkpoint, checkpoint.createRun({ worktree: repo }).id, { paths: [] });

        const files = capturedFiles(state.scope!, checkpoint.evidence);

        assert.deepEqual(files.map((file) => [file.path, file.patch !== null]), [['src/a.ts', true], ['src/new.ts', true]]);
        assert.match(checkpoint.evidence.read(state.scope!.patch).toString('utf8'), /^diff --git a\/src\/new\.ts b\/src\/new\.ts$/m, 'the untracked file too');
        assert.deepEqual(addedLinesOf(reported().fold().review!, files), ['RIPPLE-1'], 'RIPPLE-1 is at src/a.ts:4, a line the change added');
      } finally {
        checkpoint.close();
      }
    });
  }
});
