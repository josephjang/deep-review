import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { GitHubCallError } from '../../src/github/errors.ts';
import { readViewer, viewerQuery, type ViewerResult } from '../../src/github/viewer.ts';
import { fakeGhCalls, fakeGhWith, type FakeGhStep } from '../helpers/fake-gh.ts';

/** A step that answers the query `viewer` with `page`. */
const viewer = (page: NonNullable<FakeGhStep['pages']>[number]): FakeGhStep => ({ method: 'POST', endpoint: 'graphql', pages: [page] });

describe('readViewer', () => {
  it('posts the query viewer to the graphql endpoint of the host the run recorded, and gives the login', (t) => {
    const { gh, script } = fakeGhWith(t, [viewer({ body: { data: { viewer: { login: 'review-bot[bot]' } } } })]);
    assert.deepEqual(readViewer(gh, 'ghe.example.com'), { kind: 'named', login: 'review-bot[bot]' });
    const [call] = fakeGhCalls(script);
    assert.deepEqual(call?.args, ['api', '--include', '-X', 'POST', '--hostname', 'ghe.example.com', '--input', '-', 'graphql']);
    assert.deepEqual(JSON.parse(call.stdin), { query: viewerQuery });
  });

  it('names no account for a 403 that is no rate limit, a 200 with an error, a 200 with no login, an empty one or one longer than 100 characters', (t) => {
    const { gh } = fakeGhWith(t, [
      viewer({ status: 403, body: { message: 'Resource not accessible by integration' } }),
      viewer({ body: { data: null, errors: [{ type: 'FORBIDDEN', message: 'Resource not accessible by integration' }] } }),
      viewer({ body: { data: { viewer: null } } }),
      viewer({ body: { data: { viewer: { login: '' } } } }),
      viewer({ body: { data: { viewer: { login: 'a'.repeat(101) } } } }),
    ]);
    const results = Array.from({ length: 5 }, () => readViewer(gh, 'github.com'));
    assert.deepEqual(results.map((result) => result.kind), ['unnamed', 'unnamed', 'unnamed', 'unnamed', 'unnamed']);
    assert.deepEqual(results.slice(0, 2).map((result) => (result as Extract<ViewerResult, { kind: 'unnamed' }>).detail), ['GitHub answered 403: Resource not accessible by integration', 'GitHub answered 200: Resource not accessible by integration']);
  });

  it('gives a rate limit for a 403 with retry-after and for a 200 with an error and no request left, with the time to wait', (t) => {
    const { gh } = fakeGhWith(t, [
      viewer({ status: 403, headers: { 'Retry-After': '60' }, body: { message: 'You have exceeded a secondary rate limit' } }),
      viewer({ headers: { 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': '1800000000' }, body: { data: null, errors: [{ type: 'RATE_LIMITED', message: 'API rate limit exceeded' }] } }),
    ]);
    assert.deepEqual(readViewer(gh, 'github.com'), { kind: 'rate-limited', limit: { kind: 'pace', wait: '60 seconds' }, detail: 'GitHub answered 403: You have exceeded a secondary rate limit' });
    const hour = readViewer(gh, 'github.com');
    assert.deepEqual(hour.kind === 'rate-limited' ? hour.limit : null, { kind: 'hour', wait: `until ${new Date(1_800_000_000_000).toISOString()}` });
  });

  it('throws for no answer, a timeout, a status of 500 or more, no account and no gh, which publish handles as its other reads', (t) => {
    const { gh } = fakeGhWith(t, [{ method: 'POST', endpoint: 'graphql', noAnswer: true }, viewer({ status: 502, body: { message: 'Bad Gateway' } }), { method: 'POST', endpoint: 'graphql', noAccount: true }, { method: 'POST', endpoint: 'graphql', hang: true }], 1000);
    const kinds = Array.from({ length: 4 }, () => {
      try {
        readViewer(gh, 'github.com');
      } catch (error) {
        assert.ok(error instanceof GitHubCallError);
        return error.failure.kind === 'answer' ? error.failure.status : error.failure.kind;
      }
      return assert.fail('nothing was thrown');
    });
    assert.deepEqual(kinds, ['unreadable', 502, 'no-account', 'timeout']);
    try {
      readViewer({ ...gh, executable: '/no/such/gh' }, 'github.com');
      assert.fail('nothing was thrown');
    } catch (error) {
      assert.ok(error instanceof GitHubCallError && error.failure.kind === 'missing');
    }
  });
});
