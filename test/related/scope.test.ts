// The section "Related repositories" of the scope block (R11, R12 of a
// review that reads related repositories): each tree with its 5 facts,
// each entry the run did not read with its cause, the rules only with a
// tree, no section for a run whose only entry is malformed, and each text
// of the namer on one line.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RelatedEntry, RelatedResolution, RelatedSource } from '../../src/checkpoint/events.ts';
import { emptyRelatedState, type RelatedState } from '../../src/checkpoint/related-state.ts';
import { relatedRules, relatedSection, selectionWords } from '../../src/related/scope.ts';

const workerId = '00000000-0000-4000-8000-000000000031';
const billing = 'git.example.com/shop/billing-db';

const entry = (repository: string, change: Partial<RelatedEntry> = {}): RelatedEntry => ({
  repository,
  revision: { kind: 'tag', name: 'v2.3.0' },
  reason: 'The change ports the procedure close_month from this repository.',
  source: { kind: 'commit', commit: '9b1d44c0e2f7a1b2c3d4e5f60718293a4b5c6d7e', quote: 'Port close_month from shop/billing-db v2.3.0' },
  state: 'accepted',
  found: null,
  ...change,
});

const resolution = (place: number, change: Partial<RelatedResolution> = {}): RelatedResolution => ({ place, commit: '4f2a9c1d03aa5b6c7d8e9f0a1b2c3d4e5f6a7b8c', by: 'remote', cause: null, detail: null, ...change });

const state = (entries: readonly RelatedEntry[], resolutions: readonly RelatedResolution[] | null, change: Partial<RelatedState> = {}): RelatedState => ({
  ...emptyRelatedState([billing, 'github.com/acme/**']),
  named: { workerId, entries: [...entries], note: '' },
  resolved: resolutions === null ? null : { entries: [...resolutions], fetches: [] },
  ...change,
});

const directoryOf = (place: number): string => `/work/storefront/.git/deep-review-checkpoint/related/trees/6c1f/${String(place)}`;

describe('the section of the related repositories in the scope block', () => {
  it('gives each tree its identity, commit, directory, reason and words, then the rules', () => {
    const section = relatedSection({ state: state([entry(billing)], [resolution(1)]), directoryOf })!;
    assert.equal(section, [
      '### Related repositories',
      '',
      'These related repositories are on this machine, each at one commit, in a directory you can read:',
      '',
      '1. git.example.com/shop/billing-db at 4f2a9c1d03aa (the text gives the tag v2.3.0)',
      '   Directory: /work/storefront/.git/deep-review-checkpoint/related/trees/6c1f/1',
      '   Why, in the words of the namer: The change ports the procedure close_month from this repository.',
      '   Named by a commit message of the change (9b1d44c0e2f7), in these words: `Port close_month from shop/billing-db v2.3.0`',
      '',
      'Rules for the related trees:',
      '',
      ...relatedRules.map((rule, index) => `${String(index + 1)}. ${rule}`),
    ].join('\n'));
  });

  it('lists each entry the run did not read with the sentence of its cause, leaves out a malformed one, and says when a local clone gave the commit or code did not confirm it', () => {
    const entries = [
      entry(billing),
      entry('github.com/acme/api', { revision: { kind: 'commit', name: 'c'.repeat(40) }, source: { kind: 'pull-request', quote: 'Same fix as acme/api' } }),
      entry('github.com/acme/web', { revision: null }),
      entry('gitlab.com/other/lib', { state: 'outside-list' }),
      entry('not an identity', { state: 'malformed' }),
      entry('github.com/acme/gone', { revision: { kind: 'branch', name: 'main' } }),
    ];
    const resolutions = [resolution(1, { by: 'local' }), resolution(2, { commit: 'c'.repeat(40), by: 'text' }), resolution(3, { commit: null, by: null, cause: 'unreachable', detail: 'could not read from remote' }), resolution(6)];
    const section = relatedSection({ state: state(entries, resolutions, { lost: [{ place: 6, phase: 'triage', detail: 'the store has no commit', sequence: 40 }] }), directoryOf })!;
    assert.match(section, /^1\. git\.example\.com\/shop\/billing-db at 4f2a9c1d03aa \(the text gives the tag v2\.3\.0\)\n(?:.*\n){3}   A local clone gave this commit, because the remote did not answer\.$/m);
    assert.match(section, /^2\. github\.com\/acme\/api at cccccccccccc \(the text gives the commit c{40}\)\n   Directory: .*\/2\n.*\n   Named by the title or the description of the pull request, in these words: `Same fix as acme\/api`\n   Code did not confirm that a branch or a tag of the repository contains this commit\.$/m);
    assert.match(section, /^The run does not read these related repositories:\n\n- github\.com\/acme\/web at the default branch: git did not read the remote, and no local clone gave the commit\.\n- gitlab\.com\/other\/lib at the tag v2\.3\.0: No pattern of the permitted list matches the identity\.\n- github\.com\/acme\/gone at the branch main: This invocation could not make the tree again, so it is not on this machine\.$/m);
    assert.doesNotMatch(section, /not an identity/);
    assert.doesNotMatch(section, /trees\/6c1f\/6/);
  });

  it('gives the 2 causes of a listed owner their words, with no detail of a call (R11 of the related repositories of a listed owner)', () => {
    const entries = [entry('github.com/shop/secret', { state: 'not-confirmed' }), entry('github.com/shop/api')];
    const section = relatedSection({ state: state(entries, [resolution(2, { commit: null, by: null, cause: 'commit-not-confirmed', detail: 'GitHub answered with status 404' })], {
      owners: ['github.com/shop'],
      readers: { repositories: [{ repository: 'github.com/shop/secret', visibility: 'private', detail: null }, { repository: 'github.com/shop/api', visibility: 'public', detail: null }], entries: [{ place: 1, state: 'not-confirmed' }, { place: 2, state: 'accepted' }] },
    }), directoryOf })!;
    assert.match(section, /^- github\.com\/shop\/secret at the tag v2\.3\.0: The owner of the identity is in the owner list, and code did not confirm that each reader of the review can read the repository\.$/m);
    assert.match(section, /^- github\.com\/shop\/api at the tag v2\.3\.0: GitHub did not confirm that the repository contains this commit\.$/m);
    assert.doesNotMatch(section, /private|public|404/);
  });

  it('gives no rules with no tree, and no section with no entry or only malformed ones', () => {
    const section = relatedSection({ state: state([entry('gitlab.com/other/lib', { state: 'outside-list' })], []), directoryOf })!;
    assert.match(section, /The run reads no related repository\./);
    assert.doesNotMatch(section, /Rules for the related trees/);
    assert.equal(relatedSection({ state: state([entry('x', { state: 'malformed' })], []), directoryOf }), null);
    assert.equal(relatedSection({ state: state([], []), directoryOf }), null);
    assert.equal(relatedSection({ state: emptyRelatedState([billing]), directoryOf }), null);
  });

  it('keeps a backtick in a source path separate from a literal HTML comment and link', () => {
    const quote = '<!-- original --> [upstream](https://example.com/repo)';
    const source = { kind: 'file' as const, path: 'docs/a`b.md', quote };
    const section = relatedSection({ state: state([entry(billing, { source })], [resolution(1)]), directoryOf })!;
    assert.ok(section.includes('   Named by the file ``docs/a`b.md``, in these words: `<!-- original --> [upstream](https://example.com/repo)`\n'), section);
    const multiline = { ...source, path: 'docs/a\r\n\tb\u2028c\u2029d|e.md' };
    assert.equal(selectionWords(multiline, emptyRelatedState([]), ': '), 'the file `docs/a b c d|e.md`: `' + quote + '`');
  });

  it('keeps each text of the namer on one line, so it cannot open a heading', () => {
    const section = relatedSection({ state: state([entry(billing, { reason: 'one\n### Patch\ntwo', source: { kind: 'file', path: 'docs/port.md', quote: 'a\r\nb' } })], [resolution(1)]), directoryOf })!;
    assert.doesNotMatch(section, /^### Patch/m);
    assert.match(section, /Why, in the words of the namer: one ### Patch two$/m);
    assert.match(section, /Named by the file `docs\/port\.md`, in these words: `a b`$/m);
  });
});

describe('checked source quotations', () => {
  const sources: { source: RelatedSource; label: string }[] = [
    { source: { kind: 'commit', commit: null, quote: '' }, label: 'a commit message of the change' },
    { source: { kind: 'pull-request', quote: '' }, label: 'the title or the description of the pull request' },
    { source: { kind: 'file', path: 'README.md', quote: '' }, label: 'the file `README.md`' },
    { source: { kind: 'context', document: 'C1D1', quote: '' }, label: 'an unknown policy' },
  ];
  for (const { source, label } of sources) {
    it(`renders ${source.kind} quotations literally on one line`, () => {
      for (const { quote, expected } of [
        { quote: 'Port upstream', expected: '`Port upstream`' },
        { quote: '<!-- original --> [upstream](https://example.com/repo)', expected: '`<!-- original --> [upstream](https://example.com/repo)`' },
        { quote: '`code` and ``ticks``', expected: '``` `code` and ``ticks`` ```' },
        { quote: ' a\r\n### Heading\n\tb\rc\u2028d\u2029e ', expected: '`  a ### Heading b c d e  `' },
      ]) {
        assert.equal(selectionWords({ ...source, quote }, emptyRelatedState([]), ': '), `${label}: ${expected}`);
      }
    });
  }
});
