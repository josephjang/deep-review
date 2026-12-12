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
type Entry = IndexedNamerOutput['entries'][number];
const file: Entry = { ...policyEntry, source: { ...policyEntry.source, kind: 'file', path: 'README.md', document: null } };
function check(entries: Entry[], permitted = [identity]) {
  return checkNamerAnswer({ entries, note: '' }, {
    permitted, commits: [], pullRequest: { title: policyQuote, body: null },
    fileOf: () => ({ base: policyQuote, change: null }),
    documentText: (number) => number === 'C1D2' ? policyQuote + ' ' + 'x'.repeat(301) : null,
  });
}

describe('a policy as the fourth namer source', () => {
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
      assert.doesNotMatch(scope + relatedReportSection(state)!.join('\n'), /wildcard/);
      const distinct = { ...file, revision: { kind: 'branch' as const, name: 'main' } };
      const other = { ...state, named: { ...check([policyEntry, distinct], [wildcard]), workerId }, resolved: null };
      assert.deepEqual(relatedGapFacts(other).map((gap) => gap.form), ['list']);
      assert.equal(relatedJson(other)!.notRead[0]!.cause, 'needs-exact');
    }
  });
});
