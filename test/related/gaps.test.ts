// The gaps of the related repositories (R10, R14 of a review that reads
// related repositories): an entry with no commit from a source and a lost
// tree each a gap of its own with its action, the entries outside the
// list one gap with one line to add for each identity, the failure of the
// namer, and no gap for an entry that is not one.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RelatedEntry } from '../../src/checkpoint/events.ts';
import { emptyRelatedState, rejectedEntries, type RelatedState } from '../../src/checkpoint/related-state.ts';
import { relatedGapFacts, relatedGapText } from '../../src/related/gaps.ts';

const entry = (repository: string, change: Partial<RelatedEntry> = {}): RelatedEntry => ({ repository, revision: { kind: 'tag', name: 'v2.3.0' }, reason: 'r', source: { kind: 'pull-request', quote: 'q' }, state: 'accepted', found: null, ...change });

const state = (entries: readonly RelatedEntry[], change: Partial<RelatedState> = {}): RelatedState => ({ ...emptyRelatedState(['github.com/acme/**']), named: { workerId: '00000000-0000-4000-8000-000000000031', entries: [...entries], note: '' }, ...change });

describe('the gaps of the related repositories', () => {
  it('gives each entry with no commit and each lost tree a gap, and the entries outside the list one gap with each identity once', () => {
    const related = state([
      entry('github.com/acme/api', { revision: { kind: 'branch', name: 'main' } }),
      entry('github.com/acme/web'),
      entry('gitlab.com/other/lib', { state: 'outside-list' }),
      entry('gitlab.com/Other/Lib', { state: 'outside-list', revision: null }),
      entry('github.com/acme/tools', { state: 'needs-exact' }),
      entry('github.com/acme/docs', { state: 'no-source' }),
      entry('github.com/acme/same', { state: 'duplicate' }),
    ], {
      resolved: { entries: [{ place: 1, commit: null, by: null, cause: 'unreachable', detail: 'Could not resolve host: github.com' }, { place: 2, commit: '2'.repeat(40), by: 'remote', cause: null, detail: null }], fetches: [] },
      lost: [{ place: 2, phase: 'fixes', detail: 'the store has no commit 2222222', sequence: 80 }],
    });
    const gaps = relatedGapFacts(related);
    assert.deepEqual(gaps, [
      { kind: 'related', form: 'entry', repository: 'github.com/acme/api', revision: { kind: 'branch', name: 'main' }, cause: 'unreachable', detail: 'Could not resolve host: github.com' },
      { kind: 'related', form: 'entry', repository: 'github.com/acme/web', revision: { kind: 'tag', name: 'v2.3.0' }, cause: 'lost', detail: 'the store has no commit 2222222' },
      { kind: 'related', form: 'list', additions: [{ identity: 'gitlab.com/other/lib', cause: 'outside-list' }, { identity: 'github.com/acme/tools', cause: 'needs-exact' }] },
    ]);
    assert.equal(relatedGapText(gaps[0]!), 'The review did not read the related repository github.com/acme/api at the branch main. git did not read the remote, and no local clone gave the commit. The detail: Could not resolve host: github.com. Examine the access of git on this machine to the repository, or name a clone of the repository in `related.clones`. The run called the repository at the form of the address of a remote of the clone under review on the same host, when it has one, else over https: examine it at that form, for example with `git ls-remote https://github.com/acme/api`, or with the SSH address when the clone under review reaches that host over SSH.');
    assert.match(relatedGapText(gaps[1]!), /^A later invocation lost the related tree of github\.com\/acme\/web at the tag v2\.3\.0\. .* Then run the review again\.$/);
    assert.equal(relatedGapText(gaps[2]!), 'The permitted list did not let the review read gitlab.com/other/lib (no pattern of the list matches it) and github.com/acme/tools (only a pattern with a wildcard character matches it). If a review must read one of them, add its line to `related.repositories`: `"gitlab.com/other/lib"` and `"github.com/acme/tools"`. For a repository a pattern with a wildcard character matches, add the exact identity only if each change can name it.');
  });

  it('gives an entry whose readers code did not confirm in the gap of the list, with one more sentence, and with no reason (R11 of the related repositories of a listed owner)', () => {
    const [gap] = relatedGapFacts(state([entry('gitlab.com/other/lib', { state: 'outside-list' }), entry('github.com/shop/secret', { state: 'not-confirmed' }), entry('github.com/shop/secret', { state: 'not-confirmed', revision: null })]));
    assert.deepEqual(gap, { kind: 'related', form: 'list', additions: [{ identity: 'gitlab.com/other/lib', cause: 'outside-list' }, { identity: 'github.com/shop/secret', cause: 'not-confirmed' }] });
    assert.equal(relatedGapText(gap!), 'The permitted list did not let the review read gitlab.com/other/lib (no pattern of the list matches it) and github.com/shop/secret (its owner is in the owner list, and code did not confirm that each reader of the review can read it). If a review must read one of them, add its line to `related.repositories`: `"gitlab.com/other/lib"` and `"github.com/shop/secret"`. For a repository a pattern with a wildcard character matches, add the exact identity only if each change can name it. For a repository whose owner is in the owner list, add the exact identity only if the code of the repository can go to each reader of the review.');
  });

  it('shows no entry whose readers code did not confirm when the run accepted a different entry for the same revision of the repository', () => {
    const covered = state([entry('github.com/shop/api', { state: 'not-confirmed' }), entry('github.com/Shop/API')], { resolved: { entries: [{ place: 2, commit: '1'.repeat(40), by: 'remote', cause: null, detail: null }], fetches: [] } });
    assert.deepEqual(relatedGapFacts(covered), []);
    assert.deepEqual(rejectedEntries(covered), []);
    // A different revision is a different target.
    assert.equal(relatedGapFacts({ ...covered, named: { ...covered.named!, entries: [entry('github.com/shop/api', { state: 'not-confirmed', revision: null }), covered.named!.entries[1]!] } }).length, 1);
  });

  it('gives a commit that GitHub did not confirm a gap of its own, with the line to add and the access of gh to examine (TD10 of the related repositories of a listed owner)', () => {
    const [gap] = relatedGapFacts(state([entry('github.com/shop/api')], { resolved: { entries: [{ place: 1, commit: null, by: null, cause: 'commit-not-confirmed', detail: 'GitHub answered with status 404' }], fetches: [] } }));
    assert.equal(relatedGapText(gap!), 'The review did not read the related repository github.com/shop/api at the tag v2.3.0. GitHub did not confirm that the repository contains this commit. The detail: GitHub answered with status 404. If the code of the repository can go to each reader of the review, add its exact identity to `related.repositories`: `"github.com/shop/api"`. Also examine the access of `gh` on this machine to the repository.');
  });

  it('credits no detail to git, since the engine writes some, and adds no second stop to a detail that ends a sentence', () => {
    const unresolved = relatedGapText({ kind: 'related', form: 'entry', repository: 'github.com/acme/api', revision: { kind: 'branch', name: 'feature/x' }, cause: 'unresolved', detail: 'the remote has no branch feature/x' });
    assert.equal(unresolved, 'The review did not read the related repository github.com/acme/api at the branch feature/x. No source gave exactly one commit for the revision. The detail: the remote has no branch feature/x. Give the full name of the commit in the text that names the repository.');
    const timeout = relatedGapText({ kind: 'related', form: 'entry', repository: 'github.com/acme/api', revision: null, cause: 'timeout', detail: 'a second process used the store of this repository for longer than 300 seconds.' });
    assert.doesNotMatch(timeout, /git said/);
    assert.match(timeout, / The detail: a second process used the store of this repository for longer than 300 seconds\. Run the review again/);
  });

  it('gives the failure of the namer as its one gap, and none for a run with no part or with nothing missing', () => {
    const failed = relatedGapFacts({ ...emptyRelatedState(['github.com/acme/**']), failure: 'the namer gave no JSON 2 times' });
    assert.deepEqual(failed, [{ kind: 'related', form: 'failure', reason: 'the namer gave no JSON 2 times' }]);
    assert.equal(relatedGapText(failed[0]!), 'The namer failed 2 times, so the review read no related repository: the namer gave no JSON 2 times. Run the review again.');
    assert.deepEqual(relatedGapFacts(null), []);
    assert.deepEqual(relatedGapFacts(state([entry('github.com/acme/api')], { resolved: { entries: [{ place: 1, commit: '1'.repeat(40), by: 'remote', cause: null, detail: null }], fetches: [] } })), []);
  });
});
