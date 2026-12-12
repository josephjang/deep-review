import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { EvidenceStore } from '../../src/evidence/store.ts';
import { freezeDocuments } from '../../src/related/context.ts';
import { RelatedGit } from '../../src/related/git.ts';
import { documentPath } from '../../src/related/paths.ts';
import { temporaryDirectory } from '../helpers/repository.ts';

describe('document paths', () => {
  for (const character of ['a', '가', '𐀀']) {
    it(`counts ${character} once at the 1000-character limit`, () => {
      const prefix = Array<string>(38).fill(character.repeat(25)).join('/') + '/';
      assert.equal(documentPath(prefix + character.repeat(9) + '.md'), true);
      assert.equal(documentPath(prefix + character.repeat(10) + '.md'), false);
    });
  }

  it('still rejects malformed, control-containing and unsafe paths', () => {
    for (const path of ['', '\ud800.md', '\udc00.md', '𐀀\n.md', '𐀀\u007f.md', '𐀀\u0085.md', '𐀀\0.md', '../𐀀.md', '.git/𐀀.md', '/𐀀.md', 'a\\𐀀.md', '𐀀.txt']) {
      assert.equal(documentPath(path), false, JSON.stringify(path));
    }
  });

  it('freezes the complete guidelines set with a 626-character supplementary path', async (t) => {
    const path = Array<string>(24).fill('𐀀'.repeat(25)).join('/') + '.md';
    assert.equal([...path].length, 626);
    assert.equal(path.length, 1226);
    const commit = 'a'.repeat(40);
    const listing = Buffer.from(['ok.md', path].map((name) => `100644 blob ${commit}\t${name}\0`).join(''));
    const git = new RelatedGit({ environment: process.env });
    git.stream = (_store, args, send, _timeout, input) => {
      if (args[0] === 'ls-tree') send(listing);
      else {
        assert.equal(input?.toString(), commit + '\n');
        assert.equal(args[0], 'cat-file');
        assert.ok(args[1] === '--batch-check' || args[1] === '--batch');
        send(Buffer.from(`${commit} blob 1\n` + (args[1] === '--batch' ? 'x\n' : '')));
      }
      return Promise.resolve({ ok: true, status: 0, stdout: '', stderr: '', timedOut: false, stdoutOverflow: false, spawnError: null });
    };
    const evidence = new EvidenceStore(temporaryDirectory(t, 'deep-review-document-paths-'));
    const result = await freezeDocuments(git, '', commit, evidence);
    assert.ok('documents' in result, JSON.stringify(result));
    assert.deepEqual(result.documents.map((document) => document.path), ['ok.md', path]);
    for (const document of result.documents) assert.equal(evidence.read(document.blob).toString(), 'x');
  });
});
