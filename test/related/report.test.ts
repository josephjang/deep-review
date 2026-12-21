// The part "Related repositories" of the report (R14 of a review that
// reads related repositories): the note of the namer, a row for each tree
// with what gave its commit, an unconfirmed commit and a lost tree said in
// the row, the sentence for a run with no tree, the entries that are not a
// gap, and the citations a check did not find as written.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RelatedEntry } from '../../src/checkpoint/events.ts';
import { emptyRelatedState, type RelatedState } from '../../src/checkpoint/related-state.ts';
import { relatedReportSection } from '../../src/related/report.ts';

const workerId = '00000000-0000-4000-8000-000000000031';

const entry = (repository: string, change: Partial<RelatedEntry> = {}): RelatedEntry => ({
  repository,
  revision: { kind: 'tag', name: 'v2.3.0' },
  reason: 'The change ports close_month.',
  source: { kind: 'commit', commit: '9b1d44c0e2f7', quote: 'Port close_month' },
  state: 'accepted',
  found: null,
  ...change,
});

const state = (entries: readonly RelatedEntry[], change: Partial<RelatedState> = {}): RelatedState => ({ ...emptyRelatedState(['github.com/acme/**']), named: { workerId, entries: [...entries], note: '' }, ...change });

describe('the part of the related repositories in the report', () => {
  it('gives a row for each tree, with what gave its commit, an unconfirmed commit and a lost tree, and the note of the namer', () => {
    const related = state([entry('git.example.com/shop/billing-db'), entry('github.com/acme/api', { revision: { kind: 'commit', name: 'd'.repeat(40) }, source: { kind: 'pull-request', quote: 'Same | fix' } }), entry('github.com/acme/web', { revision: null })], {
      named: { workerId, note: 'The description\nnames 3 repositories.', entries: [entry('git.example.com/shop/billing-db'), entry('github.com/acme/api', { revision: { kind: 'commit', name: 'd'.repeat(40) }, source: { kind: 'pull-request', quote: 'Same | fix' } }), entry('github.com/acme/web', { revision: null })] },
      resolved: { entries: [{ place: 1, commit: '1'.repeat(40), by: 'local', cause: null, detail: null }, { place: 2, commit: 'd'.repeat(40), by: 'text', cause: null, detail: null }, { place: 3, commit: '3'.repeat(40), by: 'remote', cause: null, detail: null }], fetches: [] },
      lost: [{ place: 3, phase: 'fixes', detail: 'd', sequence: 70 }],
    });
    assert.deepEqual(relatedReportSection(related, null), [
      '## Related repositories',
      '',
      'The note of the namer: The description names 3 repositories.',
      '',
      'The review read these related repositories, each at one commit:',
      '',
      '| Repository | Commit | Given by | Revision | Named by | Permitted by | Reason |',
      '|---|---|---|---|---|---|---|',
      '| git.example.com/shop/billing-db | 111111111111 | a local clone, because the remote did not answer | the tag v2.3.0 | a commit message of the change (9b1d44c0e2f7): `Port close_month` | a wildcard pattern of the permitted list | The change ports close_month. |',
      `| github.com/acme/api | dddddddddddd (code did not confirm that a branch or a tag of the repository contains this commit) | the text, by its full name | the commit ${'d'.repeat(40)} | the title or the description of the pull request: \`Same \\| fix\` | a wildcard pattern of the permitted list | The change ports close_month. |`,
      '| github.com/acme/web | 333333333333 (a later invocation lost this tree, so no worker from the phase fixes on read it) | the remote | the default branch | a commit message of the change (9b1d44c0e2f7): `Port close_month` | a wildcard pattern of the permitted list | The change ports close_month. |',
    ]);
  });

  it('says what permitted each tree, for each row of Table 1 of the design (R10 of the related repositories of a listed owner)', () => {
    const file = { kind: 'file' as const, path: 'README.md', quote: 'Copied from acme/api' };
    const named = [
      entry('github.com/acme/lib'),
      entry('github.com/acme/api', { source: file, found: { base: true, change: true } }),
      entry('github.com/shop/api'),
      entry('github.com/shop/store'),
      entry('github.com/other/tools'),
    ];
    const reviewed = 'github.com/Shop/store';
    const related = (visibility: 'internal' | 'private'): RelatedState => ({
      ...emptyRelatedState(['github.com/acme/lib', 'github.com/acme/**'], [], ['github.com/shop', 'github.com/other']),
      named: { workerId, entries: named, note: '' },
      readers: { repositories: [{ repository: 'github.com/shop/api', visibility: 'public', detail: null }, { repository: 'github.com/other/tools', visibility: 'internal', detail: null }, { repository: 'github.com/shop/store', visibility, detail: null }], entries: [{ place: 3, state: 'accepted' }, { place: 4, state: 'accepted' }, { place: 5, state: 'accepted' }] },
      resolved: { entries: named.map((_entry, index) => ({ place: index + 1, commit: String(index + 1).repeat(40), by: 'remote', cause: null, detail: null })), fetches: [] },
    });
    /** The column "Permitted by" of each row, the column before the last. */
    const column = (state: RelatedState, of: string | null): string[] => relatedReportSection(state, of)!.filter((line) => /^\| github\.com/.test(line)).map((line) => line.split(' | ').at(-2)!);
    const lists = ['an exact identity of the permitted list', 'a wildcard pattern of the permitted list'];
    assert.deepEqual(column(related('internal'), reviewed), [
      ...lists,
      'the owner list, and the host gives the visibility `public`',
      // GitHub gave its visibility for the last entry, but the repository under review needs none.
      'the owner list, and it is the repository under review',
      'the owner list, and the host gives the visibility `internal` for it and `internal` for the repository under review. The 2 repositories have different owners, and code did not confirm that the owners are in one enterprise.',
    ]);
    // A repository of the owner of the repository under review gets no sentence about 2 owners.
    const own = { ...related('private'), named: { workerId, entries: [entry('github.com/shop/tools')], note: '' }, readers: { repositories: [{ repository: 'github.com/shop/tools', visibility: 'internal' as const, detail: null }, { repository: 'github.com/shop/store', visibility: 'private' as const, detail: null }], entries: [{ place: 1, state: 'accepted' as const }] }, resolved: { entries: [{ place: 1, commit: '1'.repeat(40), by: 'remote' as const, cause: null, detail: null }], fetches: [] } };
    assert.deepEqual(column(own, reviewed), ['the owner list, and the host gives the visibility `internal` for it and `private` for the repository under review']);
    const local = 'the owner list, and the run has no pull request, so the operator is its reader';
    assert.deepEqual(column({ ...related('internal'), readers: null }, null), [...lists, local, local, local]);
  });

  it('escapes table pipes after delimiting the source path and checked quote independently', () => {
    const source = { kind: 'file' as const, path: 'docs/a`b|c\r\nd\u2028e\u2029f.md', quote: '<!-- original --> [upstream](https://example.com/repo) | text' };
    const related = state([entry('github.com/acme/api', { source })], {
      resolved: { entries: [{ place: 1, commit: '1'.repeat(40), by: 'remote', cause: null, detail: null }], fetches: [] },
    });
    const row = relatedReportSection(related, null)!.find((line) => line.startsWith('| github.com/acme/api |'))!;
    assert.ok(row.includes('| the file ``docs/a`b\\|c d e f.md``: `<!-- original --> [upstream](https://example.com/repo) \\| text` |'), row);
    assert.doesNotMatch(row, /[\r\n\u2028\u2029]/);
  });

  it('keeps ordinary checked markup visible inside a single table cell', () => {
    const quote = '<!-- original -->\n[upstream](https://example.com/repo) | `code`';
    const sources: RelatedEntry['source'][] = [
      { kind: 'commit', commit: null, quote },
      { kind: 'pull-request', quote },
      { kind: 'file', path: 'README.md', quote },
    ];
    for (const source of sources) {
      const related = state([entry('github.com/acme/api', { source })], {
        resolved: { entries: [{ place: 1, commit: '1'.repeat(40), by: 'remote', cause: null, detail: null }], fetches: [] },
      });
      const row = relatedReportSection(related, null)!.find((line) => line.startsWith('| github.com/acme/api |'))!;
      assert.ok(row.includes(': `` <!-- original --> [upstream](https://example.com/repo) \\| `code` `` |'), row);
      assert.doesNotMatch(row, /[\r\n\u2028\u2029]/);
    }
  });

  it('says why no tree was read, and lists the entries that are not a gap and the citations not found', () => {
    assert.equal(relatedReportSection(null, null), null);
    assert.deepEqual(relatedReportSection(emptyRelatedState(['github.com/acme/**'])!, null), ['## Related repositories', '', 'The namer named no related repository.']);
    assert.deepEqual(relatedReportSection({ ...emptyRelatedState(['github.com/acme/**']), failure: 'no JSON' }, null), ['## Related repositories', '', 'The namer failed, so the review read no related repository.']);
    const related = state([entry('github.com/acme/api', { state: 'no-source' }), entry('github.com/acme/web', { state: 'outside-list' }), entry('not\nan identity', { state: 'malformed', revision: null })], {
      resolved: { entries: [], fetches: [] },
      citations: [
        { text: 'github.com/acme/api@aaaaaaa:a.ts:3', repository: 'github.com/acme/api', commit: 'aaaaaaa', path: 'a.ts', line: 3, place: { kind: 'finding', id: '2' }, result: 'no-tree' },
        { text: 'github.com/acme/api@aaaaaaa:a.ts:4', repository: 'github.com/acme/api', commit: 'aaaaaaa', path: 'a.ts', line: 4, place: { kind: 'triage', id: 'triage' }, result: 'found' },
        { text: 'github.com/acme/api@aaaaaaa:a.ts:5', repository: 'github.com/acme/api', commit: 'aaaaaaa', path: 'a.ts', line: 5, place: { kind: 'decision', id: 'd1' }, result: 'unchecked' },
      ],
    });
    assert.deepEqual(relatedReportSection(related, null), [
      '## Related repositories',
      '',
      'The namer named related repositories, and the review read none of them.',
      '',
      'The review did not read these entries of the namer, and none of them is a gap:',
      '',
      '- github.com/acme/api at the tag v2.3.0, named by a commit message of the change (9b1d44c0e2f7): The text the namer named does not contain the quoted words.',
      '- not an identity at the default branch, named by a commit message of the change (9b1d44c0e2f7): The identity or the name of the revision is not in its form, or the quote is too long.',
      '',
      'A check did not find these citations of related trees as written:',
      '',
      '- `github.com/acme/api@aaaaaaa:a.ts:3` in finding 2: the run has no related tree of that repository at that commit.',
      // An earlier result is reused at a later place, so the words name the time of the check, not of the report.
      '- `github.com/acme/api@aaaaaaa:a.ts:5` in the decision d1: the store did not contain the commit when the citation was checked.',
    ]);
  });
});
