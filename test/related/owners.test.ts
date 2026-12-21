// The check of the answer of the namer with an owner list, and the last
// state of each entry that waits (R3 to R6, R8 of the related repositories
// of a listed owner): the 4 cases of a listed owner, Table 1 of the
// requirements, and the order of the answer.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { listPermission, permittedBy, sameTarget } from '../../src/checkpoint/related-state.ts';
import type { RelatedEntry, RelatedReaders } from '../../src/checkpoint/events.ts';
import { checkNamerAnswer, settleReaders, type NamerCheckInput, type Settled } from '../../src/related/names.ts';
import { ownerGrounds, readerCondition } from '../../src/related/readers.ts';
import type { Visibility } from '../../src/review/vocabulary.ts';
import type { IndexedNamerOutput } from '../../src/review/schemas.ts';

type Entry = IndexedNamerOutput['entries'][number];
type State = RelatedEntry['state'];

const commit = 'a'.repeat(40);
/** The text that each source of these tests holds, which names each repository. */
const text = 'Port the parser of acme/lib, shop/api, tools/cli and a/b/c. See acme/service too.';
const reviewed = 'github.com/acme/service';

/** The check in a run of the pull request of `reviewed`, with 2 listed owners and the permitted list empty. */
const input: NamerCheckInput = {
  permitted: [],
  owners: ['github.com/acme', 'github.com/shop'],
  reviewed,
  commits: [{ commit, message: text }],
  pullRequest: { title: text, body: null },
  fileOf: (path) => (path === 'README.md' ? { base: text, change: text } : { base: null, change: text }),
  documentText: (number) => (number === 'C1D1' ? text : null),
};
/** The same check in a run with no pull request. */
const local: NamerCheckInput = { ...input, reviewed: null, pullRequest: null };

const none = { commit: null, path: null, document: null };
/** A source of each kind whose text contains the quote. */
const sources: Readonly<Record<string, Entry['source']>> = {
  'commit': { ...none, kind: 'commit', commit, quote: 'Port the parser' },
  'pull request': { ...none, kind: 'pull-request', quote: 'Port the parser' },
  'file of the base': { ...none, kind: 'file', path: 'README.md', quote: 'Port the parser of acme/lib, shop/api' },
  'file the change adds': { ...none, kind: 'file', path: 'added.md', quote: 'Port the parser' },
  'context document': { ...none, kind: 'context', document: 'C1D1', quote: 'Port the parser' },
};

const entry = (repository: string, name: string | null = null, source: Entry['source'] = sources.commit!): Entry => ({ repository, revision: name === null ? null : { kind: 'tag', name }, reason: 'The change ports code of it.', source });
const checked = (entries: readonly Entry[], check: NamerCheckInput = input): RelatedEntry[] => checkNamerAnswer({ entries: [...entries], note: '' }, check).entries;
const states = (entries: readonly Entry[], check: NamerCheckInput = input): State[] => checked(entries, check).map((recorded) => recorded.state);

describe('the check of the answer with an owner list', () => {
  for (const [kind, source] of Object.entries(sources)) {
    it(`makes an entry of a listed owner wait in a run of a pull request, from a ${kind}`, () => {
      assert.deepEqual(states([entry('github.com/shop/api', null, source)]), ['waits']);
    });
    if (kind === 'pull request') continue;
    it(`accepts an entry of a listed owner in a run of no pull request, from a ${kind}`, () => {
      assert.deepEqual(states([entry('github.com/shop/api', null, source)], local), ['accepted']);
    });
  }

  it('gives no entry the state waits in a run of no pull request, also on a different host or with a longer path', () => {
    const owners = ['github.com/shop', 'git.example.com/shop', 'gitlab.com/group/team'];
    assert.deepEqual(states([entry('github.com/shop/api'), entry('git.example.com/shop/billing-db'), entry('gitlab.com/group/team/tool')], { ...local, owners }), ['accepted', 'accepted', 'accepted']);
  });

  it('accepts the repository under review with no answer of GitHub, with no difference of case', () => {
    assert.deepEqual(states([entry('GitHub.com/ACME/Service', 'v1')]), ['accepted']);
  });

  it('does not confirm the readers of a repository that GitHub cannot answer for', () => {
    const owners = ['git.example.com/shop', 'github.com/group/team', 'github.com/acme'];
    // A different host, and a path that is not an owner and a name.
    assert.deepEqual(states([entry('git.example.com/shop/billing-db'), entry('github.com/group/team/tool'), entry('github.com/acme/lib')], { ...input, owners }), ['not-confirmed', 'not-confirmed', 'waits']);
  });

  it('compares the owner with no difference of case, and gives the causes of before to an owner that is not listed', () => {
    assert.deepEqual(states([entry('github.com/SHOP/api')]), ['waits']);
    assert.deepEqual(states([entry('github.com/tools/cli')]), ['outside-list']);
    assert.deepEqual(states([entry('github.com/tools/cli')], { ...input, permitted: ['github.com/tools/*'] }), ['needs-exact']);
    // An owner of 1 segment is not the owner of a repository with 3, and an owner of 2 segments is not the owner of a repository with 2.
    assert.deepEqual(states([entry('github.com/a/b/c')], { ...local, owners: ['github.com/a'] }), ['outside-list']);
    assert.deepEqual(states([entry('github.com/a/b/c')], { ...local, owners: ['github.com/a/b'] }), ['accepted']);
    assert.deepEqual(states([entry('github.com/shop/api')], { ...local, owners: ['git.example.com/shop'] }), ['outside-list']);
  });

  it('gives each condition of before its cause first', () => {
    assert.deepEqual(states([entry('github.com/shop/api', 'v1..2')]), ['malformed']);
    assert.deepEqual(states([entry('github.com/shop/api', null, { ...sources.commit!, quote: 'words of no text' })]), ['no-source']);
  });

  it('reads the permitted list before the owner list, so its entries need no answer of GitHub', () => {
    const permitted = ['github.com/shop/api', 'github.com/acme/*'];
    assert.deepEqual(states([entry('github.com/shop/api'), entry('github.com/acme/lib', null, sources['file of the base'])], { ...input, permitted }), ['accepted', 'accepted']);
    // A wildcard pattern does not permit an entry from a commit message, and the listed owner can.
    assert.deepEqual(states([entry('github.com/acme/lib')], { ...input, permitted }), ['waits']);
    assert.deepEqual(states([entry('github.com/acme/lib')], { ...local, permitted }), ['accepted']);
  });

  it('gives the same states as with no owner list to each entry that the permitted list permits, when none waits', () => {
    const permitted = ['github.com/tools/cli', 'github.com/acme/*'];
    const given = [entry('github.com/tools/cli'), entry('github.com/tools/cli'), entry('github.com/acme/lib', null, sources['file of the base']), ...['v1', 'v2', 'v3', 'v4'].map((name) => entry('github.com/tools/cli', name))];
    assert.deepEqual(states(given, { ...input, permitted }), states(given, { ...input, permitted, owners: [] }));
    assert.deepEqual(states(given, { ...input, permitted }), ['accepted', 'duplicate', 'accepted', 'accepted', 'accepted', 'accepted', 'limit']);
  });

  it('makes each permitted entry after one that waits wait too, and gives each other entry its cause', () => {
    const permitted = ['github.com/tools/cli'];
    const given = [entry('github.com/tools/cli'), entry('github.com/shop/api'), entry('github.com/tools/cli'), entry(reviewed), entry('github.com/other/x'), entry('github.com/tools/cli', 'v1')];
    assert.deepEqual(states(given, { ...input, permitted }), ['accepted', 'waits', 'waits', 'waits', 'outside-list', 'waits']);
  });

  it('gives permittedBy what the check used, for each case of the 2 lists', () => {
    const cases: readonly { readonly permitted: readonly string[]; readonly source: string; readonly by: 'exact' | 'wildcard' | 'owner' }[] = [
      { permitted: ['github.com/acme/lib'], source: 'commit', by: 'exact' },
      { permitted: ['github.com/*/lib', 'github.com/acme/lib'], source: 'file of the base', by: 'exact' },
      { permitted: ['github.com/acme/*'], source: 'file of the base', by: 'wildcard' },
      { permitted: ['github.com/acme/*'], source: 'file the change adds', by: 'owner' },
      { permitted: ['github.com/acme/*'], source: 'commit', by: 'owner' },
      { permitted: ['github.com/acme/*'], source: 'context document', by: 'owner' },
      { permitted: ['github.com/tools/*'], source: 'commit', by: 'owner' },
      { permitted: [], source: 'commit', by: 'owner' },
    ];
    for (const { permitted, source, by } of cases) {
      const check = { ...local, permitted };
      const [accepted] = checked([entry('github.com/acme/lib', null, sources[source])], check);
      assert.equal(accepted!.state, 'accepted', JSON.stringify({ permitted, source }));
      assert.equal(permittedBy(check, accepted!), by, JSON.stringify({ permitted, source }));
      // The check without the owner list accepts exactly the entries that the list permits.
      assert.equal(states([entry('github.com/acme/lib', null, sources[source])], { ...check, owners: [] })[0] === 'accepted', by !== 'owner', JSON.stringify({ permitted, source }));
      assert.equal(listPermission(permitted, accepted!) === by, by !== 'owner');
    }
  });

  it('gives permittedBy a wildcard pattern for an entry of an older engine, which no rule of today permits', () => {
    const [older] = checked([entry('github.com/acme/lib')]);
    assert.equal(permittedBy({ permitted: ['github.com/acme/*'], owners: [] }, { ...older!, state: 'accepted' }), 'wildcard');
  });
});

/** Table 1 of the requirements: the visibility of the entry, that of the repository under review, and the condition for an entry of the same owner and of a different one. */
const table: readonly { readonly own: Visibility | null; readonly under: Visibility | null; readonly same: boolean; readonly other: boolean }[] = [
  { own: 'public', under: 'public', same: true, other: true },
  { own: 'public', under: 'internal', same: true, other: true },
  { own: 'public', under: 'private', same: true, other: true },
  { own: 'public', under: null, same: true, other: true },
  { own: 'internal', under: 'public', same: false, other: false },
  { own: 'internal', under: 'internal', same: true, other: true },
  { own: 'internal', under: 'private', same: true, other: false },
  { own: 'internal', under: null, same: false, other: false },
  { own: 'private', under: 'public', same: false, other: false },
  { own: 'private', under: 'internal', same: false, other: false },
  { own: 'private', under: 'private', same: false, other: false },
  { own: 'private', under: null, same: false, other: false },
  { own: null, under: 'public', same: false, other: false },
  { own: null, under: 'internal', same: false, other: false },
  { own: null, under: 'private', same: false, other: false },
  { own: null, under: null, same: false, other: false },
];

/** Settle the answer with the visibilities of a table, as the step does: ask, add the answer, and settle again; and what was asked. */
function settledWith(entries: readonly RelatedEntry[], visibilities: Readonly<Record<string, Visibility | null>>, permitted: readonly string[] = []): { readonly asked: string[]; readonly settled: Extract<Settled, { kind: 'settled' }>['entries'] } {
  const asked: string[] = [];
  for (;;) {
    const settled = settleReaders({ entries, permitted, reviewed, visibilityOf: (identity) => (asked.includes(identity.toLowerCase()) ? visibilities[identity.toLowerCase()] ?? null : undefined) });
    if (settled.kind === 'settled') return { asked, settled: settled.entries };
    assert.ok(!asked.includes(settled.repository.toLowerCase()), `asks twice for ${settled.repository}`);
    asked.push(settled.repository.toLowerCase());
  }
}

describe('the last state of an entry that waits', () => {
  for (const { own, under, same, other } of table) {
    it(`gives Table 1 for an entry that is ${own ?? 'of no visibility'} under a review of a repository that is ${under ?? 'of no visibility'}`, () => {
      for (const [repository, holds] of [['github.com/acme/lib', same], ['github.com/shop/api', other]] as const) {
        const { asked, settled } = settledWith(checked([entry(repository)]), { [repository]: own, [reviewed]: under });
        assert.deepEqual(settled, [{ place: 1, state: holds ? 'accepted' : 'not-confirmed', byReaders: true }]);
        // Only an `internal` repository needs the visibility of the repository under review.
        assert.deepEqual(asked, own === 'internal' ? [repository, reviewed] : [repository]);
        assert.deepEqual(readerCondition(repository, reviewed, (identity) => (identity === reviewed ? under : own)), { kind: 'decided', holds });
      }
    });
  }

  for (const { own, under, same, other } of table) {
    it(`gives grounds only where Table 1 holds for an entry that is ${own ?? 'of no visibility'} under a review of a repository that is ${under ?? 'of no visibility'}`, () => {
      for (const [repository, holds] of [['github.com/acme/lib', same], ['github.com/shop/api', other]] as const) {
        // A repository with no visibility is one that the record does not name.
        const answers = [[repository, own], [reviewed, under]] as const;
        const readers: RelatedReaders = { repositories: answers.flatMap(([name, visibility]) => (visibility === null ? [] : [{ repository: name, visibility, detail: null }])), entries: [] };
        if (!holds) {
          assert.throws(() => ownerGrounds(repository, reviewed, readers), /The record has no visibility that permits/);
          continue;
        }
        const expected = own === 'public' ? { kind: 'public' } : { kind: 'internal', reviewed: under, otherOwner: repository === 'github.com/shop/api' };
        assert.deepEqual(ownerGrounds(repository, reviewed, readers), expected);
      }
    });
  }

  it('gives the grounds of the repository under review whatever the record has', () => {
    assert.deepEqual(ownerGrounds('github.com/ACME/service', reviewed, null), { kind: 'under-review' });
  });

  it('asks nothing for the repository under review, for the permitted list and for a target that an earlier entry has', () => {
    const permitted = ['github.com/tools/cli'];
    const entries = checked([entry('github.com/shop/api'), entry(reviewed, 'v1'), entry('github.com/tools/cli'), entry('github.com/SHOP/api')], { ...input, permitted });
    assert.deepEqual(entries.map((recorded) => recorded.state), ['waits', 'waits', 'waits', 'waits']);
    const { asked, settled } = settledWith(entries, { 'github.com/shop/api': 'public' }, permitted);
    assert.deepEqual(asked, ['github.com/shop/api']);
    assert.deepEqual(settled, [
      { place: 1, state: 'accepted', byReaders: true },
      { place: 2, state: 'accepted', byReaders: false },
      { place: 3, state: 'accepted', byReaders: false },
      { place: 4, state: 'duplicate', byReaders: false },
    ]);
  });

  it('frees the target and the place of an entry whose readers it does not confirm', () => {
    const permitted = ['github.com/shop/*'];
    // The commit message names the repository first, and then a file at the base, which the wildcard pattern permits.
    const entries = checked([entry('github.com/shop/api'), entry('github.com/shop/api', null, sources['file of the base'])], { ...input, permitted });
    const { settled } = settledWith(entries, { 'github.com/shop/api': 'private' }, permitted);
    assert.deepEqual(settled.map(({ state }) => state), ['not-confirmed', 'accepted']);
    const second = entries[1]!;
    assert.ok(sameTarget(entries[0]!, second));
  });

  it('gives limit by the order of the answer, and asks nothing for an entry after 5 accepted ones', () => {
    const permitted = ['github.com/tools/cli'];
    const tools = (names: readonly string[]): Entry[] => names.map((name) => entry('github.com/tools/cli', name));
    const visibilities = { 'github.com/shop/api': 'public', 'github.com/acme/lib': 'public' } as const;
    // The entry that waits takes the first place, so the sixth permitted entry gets `limit`.
    const first = settledWith(checked([entry('github.com/shop/api'), ...tools(['1', '2', '3', '4', '5'])], { ...input, permitted }), visibilities, permitted);
    assert.deepEqual(first.settled.map(({ state }) => state), ['accepted', 'accepted', 'accepted', 'accepted', 'accepted', 'limit']);
    // With no confirmed readers, the place is free.
    const refused = settledWith(checked([entry('github.com/shop/api'), ...tools(['1', '2', '3', '4', '5'])], { ...input, permitted }), {}, permitted);
    assert.deepEqual(refused.settled.map(({ state }) => state), ['not-confirmed', 'accepted', 'accepted', 'accepted', 'accepted', 'accepted']);
    // 5 entries of the answer are accepted before the 2 that wait, so code asks for neither.
    const after = settledWith(checked([...tools(['1', '2', '3', '4', '5']), entry('github.com/shop/api'), entry('github.com/acme/lib')], { ...input, permitted }), visibilities, permitted);
    assert.deepEqual(after.asked, []);
    assert.deepEqual(after.settled, [{ place: 6, state: 'limit', byReaders: false }, { place: 7, state: 'limit', byReaders: false }]);
  });

  it('asks for each repository once, also when 2 revisions of it wait', () => {
    const entries = checked([entry('github.com/acme/lib', 'v1'), entry('github.com/acme/lib', 'v2'), entry('github.com/shop/api')]);
    const { asked, settled } = settledWith(entries, { 'github.com/acme/lib': 'internal', 'github.com/shop/api': 'internal', [reviewed]: 'private' });
    assert.deepEqual(asked, ['github.com/acme/lib', reviewed, 'github.com/shop/api']);
    assert.deepEqual(settled.map(({ state }) => state), ['accepted', 'accepted', 'not-confirmed']);
  });
});
