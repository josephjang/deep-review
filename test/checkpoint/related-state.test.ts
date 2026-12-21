import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { emptyRelatedState, rejectedEntries, relatedTrees, type RelatedState } from '../../src/checkpoint/related-state.ts';
import { relatedGapFacts } from '../../src/related/gaps.ts';
import { checkNamerAnswer } from '../../src/related/names.ts';
import { relatedJson } from '../../src/review/brief-json.ts';
import type { NamerOutput } from '../../src/review/schemas.ts';

type Entry = NamerOutput['entries'][number];
const repository = 'git.example.com/shop/billing-db';
const quote = `Originals are in ${repository}.`;
const commit = 'a'.repeat(40);
const permitted = ['git.example.com/shop/*'];
const base: Entry = { repository, revision: null, reason: 'Compare the original', source: { kind: 'file', commit: null, path: 'README.md', quote } };
const sources: Entry['source'][] = [
  { kind: 'commit', commit, path: null, quote },
  { kind: 'pull-request', commit: null, path: null, quote },
  { kind: 'file', commit: null, path: 'added.md', quote },
];

function namedState(entries: Entry[]): RelatedState {
  const named = checkNamerAnswer({ entries, note: '' }, {
    permitted, owners: [], reviewed: null, commits: [{ commit, message: quote }], pullRequest: { title: quote, body: null },
    fileOf: (path) => ({ base: path === 'README.md' ? quote : null, change: quote }),
  });
  return { ...emptyRelatedState(permitted), named: { ...named, workerId: 'probe' } };
}

describe('rejected related targets', () => {
  for (const source of sources) {
    for (const rejectedFirst of [true, false]) {
      it(`omits a covered ${source.kind} request ${rejectedFirst ? 'before' : 'after'} its independent authorization`, () => {
        const rejected = { ...base, source };
        const state = namedState(rejectedFirst ? [rejected, base] : [base, rejected]);
        assert.deepEqual(state.named!.entries.map((entry) => entry.state), rejectedFirst ? ['needs-exact', 'accepted'] : ['accepted', 'needs-exact']);
        const ledger = structuredClone(state.named);
        const place = rejectedFirst ? 2 : 1;
        const available: RelatedState = { ...state, resolved: { entries: [{ place, commit, by: 'remote', cause: null, detail: null }], fetches: [] } };
        assert.equal(relatedTrees(available).length, 1);
        assert.deepEqual(relatedGapFacts(available), [], 'an available target must not request permission');
        assert.deepEqual(rejectedEntries(available), []);
        assert.deepEqual(relatedJson(available)!.notRead, []);

        const failed: RelatedState = { ...state, resolved: { entries: [{ place, commit: null, by: null, cause: 'timeout', detail: 'late' }], fetches: [] } };
        assert.deepEqual(relatedGapFacts(failed), [{ kind: 'related', form: 'entry', repository, revision: null, cause: 'timeout', detail: 'late' }]);
        assert.deepEqual(relatedJson(failed)!.notRead.map((entry) => entry.cause), ['timeout']);

        const lost: RelatedState = { ...available, lost: [{ place, phase: 'finders', detail: 'missing', sequence: 10 }] };
        assert.deepEqual(relatedTrees(lost), []);
        assert.deepEqual(relatedGapFacts(lost), [{ kind: 'related', form: 'entry', repository, revision: null, cause: 'lost', detail: 'missing' }]);
        assert.deepEqual(relatedJson(lost)!.notRead, []);
        assert.deepEqual(relatedJson(lost)!.trees[0]!.lost, { phase: 'finders', detail: 'missing' });
        assert.deepEqual(state.named, ledger, 'reporting must retain all recorded quotes');
      });
    }
  }

  it('keeps requests without an accepted entry for the same identity and revision', () => {
    const rejected = { ...base, source: sources[0]! };
    const branch: Entry = { ...base, revision: { kind: 'branch', name: 'main' } };
    for (const entries of [
      [rejected],
      [rejected, branch],
      [{ ...rejected, repository: 'git.example.com/shop/other' }, base],
      [{ ...rejected, revision: { kind: 'tag', name: 'main' } }, branch],
      [{ ...rejected, revision: { kind: 'branch', name: 'Main' } }, branch],
    ] satisfies Entry[][]) {
      const state = namedState(entries);
      assert.deepEqual(rejectedEntries(state).map(({ place, cause }) => ({ place, cause })), [{ place: 1, cause: 'needs-exact' }]);
      assert.equal(relatedGapFacts(state)[0]!.form, 'list');
    }
  });

  it('uses normalized identity and commit comparisons for covered requests', () => {
    const state = namedState([
      { ...base, repository: repository.toUpperCase(), revision: { kind: 'commit', name: commit.toUpperCase() }, source: sources[0]! },
      { ...base, revision: { kind: 'commit', name: commit } },
    ]);
    assert.deepEqual(state.named!.entries.map((entry) => entry.state), ['needs-exact', 'accepted']);
    assert.deepEqual(rejectedEntries(state), []);
  });

  it('keeps other rejection causes and their original places', () => {
    const state = namedState([{ ...base, source: { ...sources[0]!, quote: 'absent' } }, base, base]);
    assert.deepEqual(rejectedEntries(state).map(({ place, cause }) => ({ place, cause })), [{ place: 1, cause: 'no-source' }, { place: 3, cause: 'duplicate' }]);
    assert.deepEqual(rejectedEntries(emptyRelatedState(permitted)), []);
  });
});
