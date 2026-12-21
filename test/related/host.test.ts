// The questions that code asks GitHub about related repositories (R4, R7,
// R9, R12 of the related repositories of a listed owner), against a `gh`
// that a script replaces: each answer for a visibility and for a commit,
// the time limit, and a machine with no `gh`.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { relatedReadersV1, type RelatedEntry } from '../../src/checkpoint/events.ts';
import { emptyRelatedState, type RelatedState } from '../../src/checkpoint/related-state.ts';
import { RelatedHost } from '../../src/related/host.ts';
import { relatedHostTimeoutMs } from '../../src/related/limits.ts';
import type { Gh } from '../../src/github/gh.ts';
import { fakeGhCalls, fakeGhWith, type FakeGhPage, type FakeGhStep } from '../helpers/fake-gh.ts';

const reviewed = 'github.com/acme/service';
const commit = 'b'.repeat(40);

const waiting = (repository: string, tag: string | null = null): RelatedEntry => ({ repository, revision: tag === null ? null : { kind: 'tag', name: tag }, reason: 'The change ports code of it.', source: { kind: 'pull-request', quote: 'Port the parser' }, state: 'waits', found: null });
/** A run of a pull request whose entries all wait. */
const related = (...repositories: readonly string[]): RelatedState => ({
  ...emptyRelatedState([], [], ['github.com/acme', 'github.com/shop']),
  named: { workerId: '00000000-0000-4000-8000-000000000001', entries: repositories.map((repository) => waiting(repository)), note: '' },
});

/** The answer of GitHub for the facts of a repository. */
const facts = (name: string, visibility: unknown): readonly FakeGhPage[] => [{ body: { full_name: name, visibility, private: visibility !== 'public' } }];
const ask = (name: string, step: Omit<FakeGhStep, 'endpoint'>): FakeGhStep => ({ endpoint: `repos/${name}`, ...step });

/** The endpoints and the hosts of the calls that the stand-in took, in order. */
const called = (script: string): string[] => fakeGhCalls(script).map(({ args }) => `${String(args[args.indexOf('--hostname') + 1])} ${String(args.find((arg) => arg.startsWith('repos/')))}`);

describe('the visibility of a repository', () => {
  const answers: readonly { readonly name: string; readonly step: Omit<FakeGhStep, 'endpoint'>; readonly visibility: string | null; readonly state: string; readonly detail: RegExp | null }[] = [
    { name: 'public', step: { pages: facts('shop/api', 'public') }, visibility: 'public', state: 'accepted', detail: null },
    { name: 'private', step: { pages: facts('shop/api', 'private') }, visibility: 'private', state: 'not-confirmed', detail: null },
    { name: 'a status 404', step: { pages: [{ status: 404, body: { message: 'Not Found' } }] }, visibility: null, state: 'not-confirmed', detail: /404/ },
    { name: 'a status 403', step: { pages: [{ status: 403, body: { message: 'Resource not accessible by integration' } }] }, visibility: null, state: 'not-confirmed', detail: /403/ },
    { name: 'a body with no visibility', step: { pages: [{ body: { full_name: 'shop/api', private: false } }] }, visibility: null, state: 'not-confirmed', detail: /no visibility/ },
    { name: 'a body with no name', step: { pages: [{ body: { visibility: 'public' } }] }, visibility: null, state: 'not-confirmed', detail: /no name/ },
    { name: 'a visibility that the engine does not know', step: { pages: facts('shop/api', 'shared') }, visibility: null, state: 'not-confirmed', detail: /does not know/ },
    { name: 'an answer that is no JSON', step: { pages: [{ raw: '<html>' }] }, visibility: null, state: 'not-confirmed', detail: /./ },
    { name: 'no account', step: { noAccount: true }, visibility: null, state: 'not-confirmed', detail: /account/ },
    { name: 'no answer', step: { noAnswer: true }, visibility: null, state: 'not-confirmed', detail: /./ },
    { name: 'a repository that moved to a different owner', step: { pages: facts('other/api', 'public') }, visibility: null, state: 'not-confirmed', detail: /different owner/ },
    { name: 'a repository with a new name under the same owner', step: { pages: facts('Shop/api-v2', 'public') }, visibility: 'public', state: 'accepted', detail: null },
  ];
  for (const { name, step, visibility, state, detail } of answers) {
    it(`gives ${state} for ${name}`, (t) => {
      const { gh, script } = fakeGhWith(t, [ask('shop/api', step)]);
      const { payload, settled } = new RelatedHost(() => gh).checkReaders(related('github.com/shop/api'), reviewed);
      assert.deepEqual(settled, [{ place: 1, state, byReaders: true }]);
      assert.deepEqual(payload.entries, [{ place: 1, state }]);
      assert.equal(payload.repositories.length, 1);
      const [answer] = payload.repositories;
      assert.deepEqual({ repository: answer!.repository, visibility: answer!.visibility }, { repository: 'github.com/shop/api', visibility });
      if (detail === null) assert.equal(answer!.detail, null);
      else {
        assert.match(answer!.detail!, detail);
        assert.ok(!answer!.detail!.includes('\n') && answer!.detail!.length <= 300);
      }
      assert.doesNotThrow(() => relatedReadersV1.parse(payload));
      assert.deepEqual(called(script), ['github.com repos/shop/api']);
    });
  }

  it('asks for the repository under review for an internal one, each repository once, in the order of the calls', (t) => {
    const { gh, script } = fakeGhWith(t, [ask('acme/lib', { pages: facts('acme/lib', 'internal') }), ask('acme/service', { pages: facts('acme/service', 'private') }), ask('shop/api', { pages: facts('shop/api', 'internal') })]);
    const { payload } = new RelatedHost(() => gh).checkReaders(related('github.com/acme/lib', 'github.com/shop/api'), reviewed);
    assert.deepEqual(payload, {
      repositories: [
        { repository: 'github.com/acme/lib', visibility: 'internal', detail: null },
        { repository: 'github.com/acme/service', visibility: 'private', detail: null },
        { repository: 'github.com/shop/api', visibility: 'internal', detail: null },
      ],
      entries: [{ place: 1, state: 'accepted' }, { place: 2, state: 'not-confirmed' }],
    });
    assert.deepEqual(called(script), ['github.com repos/acme/lib', 'github.com repos/acme/service', 'github.com repos/shop/api']);
  });

  it('asks the host of the pull request, also when it is not github.com', (t) => {
    const { gh, script } = fakeGhWith(t, [ask('shop/api', { pages: facts('shop/api', 'public') })]);
    new RelatedHost(() => gh).checkReaders({ ...related('ghe.example.com/shop/api'), owners: ['ghe.example.com/shop'] }, 'ghe.example.com/acme/service');
    assert.deepEqual(called(script), ['ghe.example.com repos/shop/api']);
  });

  it('makes no call after one that passed its time limit, and records only the repository that it asked for', (t) => {
    const { gh, script } = fakeGhWith(t, [ask('shop/api', { hang: true }), ask('acme/lib', { pages: facts('acme/lib', 'public') })], 400);
    const { payload } = new RelatedHost(() => gh).checkReaders(related('github.com/shop/api', 'github.com/acme/lib', reviewed), reviewed);
    assert.equal(payload.repositories.length, 1);
    assert.match(payload.repositories[0]!.detail!, /./);
    assert.deepEqual(payload.entries, [{ place: 1, state: 'not-confirmed' }, { place: 2, state: 'not-confirmed' }, { place: 3, state: 'accepted' }]);
    assert.deepEqual(called(script), ['github.com repos/shop/api']);
  });

  it('gives no visibility with no gh, and makes gh once', () => {
    let made = 0;
    const missing = new RelatedHost(() => {
      made += 1;
      throw new Error('The settings file is not JSON:\n  line 3');
    });
    const { payload } = missing.checkReaders(related('github.com/shop/api', 'github.com/acme/lib'), reviewed);
    assert.deepEqual(payload.repositories.map(({ visibility, detail }) => [visibility, detail]), [[null, 'The settings file is not JSON: line 3'], [null, 'The settings file is not JSON: line 3']]);
    assert.deepEqual(payload.entries.map(({ state }) => state), ['not-confirmed', 'not-confirmed']);
    assert.equal(made, 1);
    const none = new RelatedHost(undefined).checkReaders(related('github.com/shop/api'), reviewed);
    assert.deepEqual(none.payload.entries, [{ place: 1, state: 'not-confirmed' }]);
    const absent: Gh = { executable: '/no/such/gh', args: [], cwd: process.cwd() };
    const { payload: failed } = new RelatedHost(() => absent).checkReaders(related('github.com/shop/api'), reviewed);
    assert.equal(failed.repositories[0]!.visibility, null);
    assert.doesNotThrow(() => relatedReadersV1.parse(failed));
  });

  it('gives each call a time limit of 30 seconds', () => {
    assert.equal(relatedHostTimeoutMs, 30_000);
  });
});

describe('the commit on GitHub', () => {
  const endpoint = `repos/shop/api/git/commits/${commit}`;
  const answers: readonly { readonly name: string; readonly step: Omit<FakeGhStep, 'endpoint'>; readonly detail: RegExp | null }[] = [
    { name: 'a success', step: { pages: [{ body: { sha: commit } }] }, detail: null },
    { name: 'a status 404', step: { pages: [{ status: 404, body: { message: 'Not Found' } }] }, detail: /404/ },
    { name: 'a status 422', step: { pages: [{ status: 422, body: { message: 'The object is not a commit' } }] }, detail: /422/ },
    { name: 'no account', step: { noAccount: true }, detail: /account/ },
  ];
  for (const { name, step, detail } of answers) {
    it(`gives ${detail === null ? 'a confirmed commit' : 'one line of detail'} for ${name}`, (t) => {
      const { gh, script } = fakeGhWith(t, [{ endpoint, ...step }]);
      const given = new RelatedHost(() => gh).confirmCommits()('github.com/shop/api', commit);
      if (detail === null) assert.equal(given, null);
      else assert.match(given!, detail);
      assert.deepEqual(called(script), [`github.com ${endpoint}`]);
    });
  }

  it('makes no call after one that passed its time limit, in that step alone', (t) => {
    const { gh, script } = fakeGhWith(t, [{ endpoint, hang: true }, { endpoint: `repos/acme/lib/git/commits/${commit}`, pages: [{ body: {} }] }], 400);
    const host = new RelatedHost(() => gh);
    const unconfirmed = host.confirmCommits();
    assert.notEqual(unconfirmed('github.com/shop/api', commit), null);
    assert.match(unconfirmed('github.com/acme/lib', commit)!, /did not ask GitHub/);
    assert.equal(called(script).length, 1);
    // The next step asks again: each step stops at its own first call that passes the limit (TD5).
    assert.equal(host.confirmCommits()('github.com/acme/lib', commit), null);
  });
});
