import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { emptyRelatedState } from '../../src/checkpoint/related-state.ts';
import { relatedGapFacts } from '../../src/related/gaps.ts';
import { checkNamerAnswer } from '../../src/related/names.ts';
import { relatedReportSection } from '../../src/related/report.ts';
import { relatedSection } from '../../src/related/scope.ts';
import { relatedJson } from '../../src/review/brief-json.ts';
import { namerOutputSchema, indexedNamerOutputSchema, type IndexedNamerOutput } from '../../src/review/schemas.ts';
import { guidelines, identity, policyEntry, policyQuote } from '../helpers/related-sandbox.ts';

const wildcard = 'git.example.com/shop/*';
const workerId = '00000000-0000-4000-8000-000000000001';
const commit = 'a'.repeat(40);
type Entry = IndexedNamerOutput['entries'][number];
const file: Entry = { ...policyEntry, source: { ...policyEntry.source, kind: 'file', path: 'README.md', document: null } };
function check(entries: Entry[], permitted = [identity]) {
  return checkNamerAnswer({ entries, note: '' }, {
    permitted, owners: [], reviewed: null, commits: [{ commit, message: policyQuote }], pullRequest: { title: policyQuote, body: null },
    fileOf: () => ({ base: policyQuote, change: null }),
    documentText: (number) => number === 'C1D2' ? policyQuote + ' ' + 'x'.repeat(301) : null,
  });
}

describe('a policy as the fourth namer source', () => {
  it('reads each context document once per answer, including missing documents, and verifies again on retry', () => {
    const answer = indexedNamerOutputSchema.parse({ entries: Array<Entry>(20).fill(policyEntry), note: '' });
    const text = (policyQuote + ' \n').repeat(Math.ceil(1024 * 1024 / policyQuote.length));
    let reads = 0;
    let available = true;
    let corrupt = false;
    const input = {
      permitted: [identity], owners: [], reviewed: null, commits: [], pullRequest: null, fileOf: () => assert.fail('unexpected file'),
      documentText: () => {
        reads++;
        if (corrupt) throw new Error('Evidence corruption');
        return available ? text : null;
      },
    };
    assert.deepEqual(checkNamerAnswer(answer, input).entries.map((entry) => entry.state), ['accepted', ...Array<string>(19).fill('duplicate')]);
    assert.equal(reads, 1, 'one verified read per document in an answer');
    available = false;
    assert.ok(checkNamerAnswer(answer, input).entries.every((entry) => entry.state === 'no-source'));
    assert.equal(reads, 2, 'missing lookups are also cached within the next answer');
    corrupt = true;
    assert.throws(() => checkNamerAnswer(answer, input), /Evidence corruption/);
    assert.equal(reads, 3, 'later attempts must verify evidence again');
  });

  const conflicts: { name: string; source: Entry['source']; extra: Partial<Entry['source']> }[] = [
    { name: 'file with a commit', source: file.source, extra: { commit } },
    { name: 'commit with a path', source: { ...file.source, kind: 'commit', commit, path: null }, extra: { path: 'README.md' } },
    { name: 'pull request with a commit', source: { ...file.source, kind: 'pull-request', path: null }, extra: { commit } },
    { name: 'pull request with a path', source: { ...file.source, kind: 'pull-request', path: null }, extra: { path: 'README.md' } },
  ];
  for (const { name, source, extra } of conflicts) {
    it(`rejects an indexed ${name} before normalizing its source`, () => {
      const valid = { ...policyEntry, source };
      const conflicting = { ...valid, source: { ...source, ...extra } };
      const answer = indexedNamerOutputSchema.parse({ entries: [conflicting, valid], note: '' });
      assert.deepEqual(check(answer.entries).entries.map((entry) => entry.state), ['no-source', 'accepted']);
      assert.equal(check([conflicting]).entries[0]!.found, null);
      assert.equal(check([conflicting], []).entries[0]!.state, 'no-source');
      const malformed: Entry[] = [
        { ...conflicting, repository: 'not a repository' },
        { ...conflicting, revision: { kind: 'commit', name: 'invalid' } },
        { ...conflicting, source: { ...conflicting.source, quote: 'x'.repeat(301) } },
      ];
      assert.deepEqual(check(malformed).entries.map((entry) => entry.state), ['malformed', 'malformed', 'malformed']);
    });
  }

  it('keeps the ordinary schema frozen and checks the raw fields before discarding any', () => {
    const answer = { entries: [policyEntry], note: '' };
    assert.ok(indexedNamerOutputSchema.safeParse(answer).success);
    assert.ok(!namerOutputSchema.safeParse(answer).success);
    const { document, ...ordinary } = policyEntry.source;
    assert.ok(!namerOutputSchema.safeParse({ ...answer, entries: [{ ...policyEntry, source: ordinary }] }).success);
    assert.ok(!indexedNamerOutputSchema.safeParse({ ...answer, entries: [{ ...file, source: { ...ordinary, kind: 'file' } }] }).success);
    const variants = [
      { document: null }, { document: 'C1D1' }, { document: 'C2D1' }, { quote: 'absent' }, { path: 'README.md' },
      { commit: 'a'.repeat(40) }, { kind: 'pull-request' as const }, { kind: 'file' as const, path: 'README.md' }, { quote: 'x x' },
    ].map((fields) => ({ ...policyEntry, source: { ...policyEntry.source, ...fields } }));
    assert.ok(check(variants).entries.every((e) => e.state === 'no-source' && e.found === null));
    assert.equal(document, 'C1D2');
    const quotes = ['x'.repeat(301), 'x'.repeat(300), 'Originals\n are in', 'xxx'];
    assert.deepEqual(check(quotes.map((quote) => ({ ...policyEntry, source: { ...policyEntry.source, quote } }))).entries.map((e) => e.state), ['malformed', 'accepted', 'duplicate', 'duplicate']);
    assert.equal(check([policyEntry], [guidelines]).entries[0]!.state, 'outside-list');
    const targets = Array.from({ length: 6 }, (_, i) => ({ ...policyEntry, repository: 'docs/r' + String(i) }));
    assert.deepEqual(check(targets, targets.map((e) => e.repository)).entries.map((e) => e.state), [...Array<string>(5).fill('accepted'), 'limit']);
  });

  it('suppresses only the covered wildcard request in both orders, keeping the failure to fetch the accepted target', () => {
    for (const entries of [[policyEntry, file], [file, policyEntry]]) {
      const named = { ...check(entries, [wildcard]), workerId };
      assert.deepEqual(named.entries.map((e) => e.state).sort(), ['accepted', 'needs-exact']);
      const place = named.entries.findIndex((e) => e.state === 'accepted') + 1;
      const state = { ...emptyRelatedState([wildcard]), named, resolved: { entries: [{ place, commit: null, by: null, cause: 'timeout' as const, detail: 'late' }], fetches: [] } };
      assert.deepEqual(relatedGapFacts(state).map((gap) => gap.form), ['entry']);
      assert.deepEqual(relatedJson(state)!.notRead.map((item) => item.cause), ['timeout']);
      const scope = relatedSection({ state, directoryOf: () => '' })!;
      assert.match(scope, /time limit/);
      assert.doesNotMatch(scope + relatedReportSection(state, null)!.join('\n'), /wildcard/);
      const distinct = { ...file, revision: { kind: 'branch' as const, name: 'main' } };
      const other = { ...state, named: { ...check([policyEntry, distinct], [wildcard]), workerId }, resolved: null };
      assert.deepEqual(relatedGapFacts(other).map((gap) => gap.form), ['list']);
      assert.equal(relatedJson(other)!.notRead[0]!.cause, 'needs-exact');
    }
  });
});
