import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RelatedEntry } from '../../src/checkpoint/events.ts';
import type { RunState } from '../../src/checkpoint/fold.ts';
import { emptyRelatedState, type RelatedState } from '../../src/checkpoint/related-state.ts';
import { atLimit, fiveSearches, withCandidates } from '../helpers/candidate-limit.ts';
import { inKorean } from '../helpers/minor-form.ts';
import { assessorFails } from '../helpers/review-history.ts';
import { partOf, requestsOf, requestsRun, shortAnswer, shortAsk, shortFix } from '../helpers/requests-form.ts';

// R3, R10 and R16 of the review that gives requests: a line for each kind of gap that the record has, in the full form and in the shortest, and the line of the related repositories.

const entry = (repository: string, change: Partial<RelatedEntry> = {}): RelatedEntry => ({ repository, revision: { kind: 'tag', name: 'v2.3.0' }, reason: 'r', source: { kind: 'pull-request', quote: 'q' }, state: 'accepted', found: null, ...change });
const workerId = '00000000-0000-4000-8000-000000000031';
const itemsOf = (body: string, heading = 'What this review did not examine'): string[] => partOf(body, heading).split('\n').filter((line) => line.startsWith('- '));

const withRelated = (state: RunState, change: Partial<RelatedState>, owners: readonly string[] = []): RunState => ({ ...state, review: { ...state.review!, related: { ...emptyRelatedState(['github.com/acme/**'], [], owners), ...change } } });

/** A run with each kind of gap: patterns, a file too large, a worker that a stop ended, an assessment that failed, and related repositories not read. */
function withEveryGap(): RunState {
  const state = requestsRun({ assess: assessorFails }).fold();
  const file = state.scope!.files[0]!;
  const lost = Object.values(state.workers)[0]!;
  const scope = {
    ...state.scope!,
    files: [file, { ...file, path: 'src/large.ts', after: { oversized: 9_000_000 } as never }],
    request: { ...state.scope!.request, exclude: ['dist/**', 'docs/**'] },
    excluded: { paths: [], count: 255 },
  };
  return withRelated({ ...state, scope, workers: { ...state.workers, lost: { ...lost, id: 'lost', key: 'finders:lost', status: 'lost' } as never } }, {
    context: [{ repository: 'github.com/acme/guides', cause: 'unreachable', detail: 'no answer' } as never],
    named: { workerId, note: '', entries: [entry('github.com/acme/billing'), entry('gitlab.com/other/lib', { state: 'outside-list' }), entry('gitlab.com/other/tools', { state: 'outside-list' }), entry('github.com/acme/secret', { state: 'needs-exact' })] },
    resolved: { entries: [{ place: 1, commit: null, by: null, cause: 'timeout', detail: 'the call passed its limit' }], fetches: [] },
  });
}

describe('the lines of the gaps (R10)', () => {
  it('give each kind of gap that the record has as one line of code', () => {
    assert.deepEqual(itemsOf(requestsOf(withEveryGap(), null).body), [
      '- One part of the review did not run: `FOOTGUNS`.',
      '- deep-review did not judge if the change alters a public interface or has an effect on many files.',
      '- deep-review did not examine the evidence of these findings: 2, 3.',
      '- 255 changed files that the setting `scope.exclude` leaves out: `dist/**`, `docs/**`.',
      '- 1 file was too large to read: `src/large.ts`.',
      '- A stop ended 1 step of this review.',
      '- deep-review selected the related repositories without the guidelines of `github.com/acme/guides`. Cause: access failed. Check git access to HEAD or supply a clone in related.clones.',
      '- deep-review did not read this related repository: `github.com/acme/billing`. Cause: a call of git passed its time limit.',
      '- deep-review did not read these related repositories: `gitlab.com/other/lib`, `gitlab.com/other/tools`, `github.com/acme/secret`. Cause: not in the permitted list, only a pattern with a wildcard matches.',
      '- deep-review ran no check of the repository, such as a test or a build.',
    ]);
  });

  it('say in one line that deep-review did not find the related repositories, with no text of the failure', () => {
    const body = requestsOf(withRelated(requestsRun().fold(), { failure: 'the worker gave no answer' }), null).body;
    assert.ok(itemsOf(body).includes('- deep-review did not find which repositories relate to this change, so it read none.'), body);
    assert.ok(!body.includes('the worker gave no answer'));
  });

  it('give in the shortest form the count of each kind that has a name, a path or a pattern, and each fixed line', () => {
    const long = shortAnswer({ findings: [{ ...shortFix, title: `${'x'.repeat(70_000)}.` }, shortAsk] });
    const form = requestsOf(withEveryGap(), long);
    assert.equal(form.leftOut.body.at(-1)?.piece, 'shortest');
    assert.deepEqual(itemsOf(form.body), [
      '- Changed files that `scope.exclude` leaves out: 255.',
      '- Files too large to read: 1.',
      '- Findings with evidence not examined: 2.',
      '- Parts of the review that did not run: 1.',
      '- Related repositories not read: 4.',
      '- Repositories with guidelines not read: 1.',
      '- deep-review did not judge if the change alters a public interface or has an effect on many files.',
      '- A stop ended 1 step of this review.',
      '- deep-review ran no check of the repository, such as a test or a build.',
    ]);
  });

  it('give in the shortest form the searches at their limit after each fixed line, as the full form does (R1 of a search at its limit)', () => {
    const long = shortAnswer({ findings: [{ ...shortFix, title: `${'x'.repeat(70_000)}.` }, shortAsk] });
    const run = withCandidates(requestsRun({ assess: assessorFails }), atLimit(fiveSearches)).fold();
    const lost = Object.values(run.workers)[0]!;
    const state = withRelated({ ...run, workers: { ...run.workers, lost: { ...lost, id: 'lost', key: 'finders:lost', status: 'lost' } as never } }, { failure: 'the worker gave no answer' });
    const form = requestsOf(state, long);
    assert.equal(form.leftOut.body.at(-1)?.piece, 'shortest');
    assert.deepEqual(itemsOf(form.body), [
      '- Findings with evidence not examined: 2.',
      '- Parts of the review that did not run: 1.',
      '- deep-review did not judge if the change alters a public interface or has an effect on many files.',
      '- A stop ended 1 step of this review.',
      '- deep-review did not find which repositories relate to this change, so it read none.',
      '- Kinds of problem for which the search reached its limit of possible defects, so there can be more: 5.',
      '- deep-review ran no check of the repository, such as a test or a build.',
    ]);
    const korean = itemsOf(requestsOf(inKorean(state), long).body, '이 리뷰가 검토하지 않은 것');
    assert.equal(korean.length, 7);
    assert.equal(korean.at(-2), '- 탐색이 결함 후보 한도에 도달해서 더 있을 수 있는 문제의 종류: 5개.');
  });

  describe('that no verifier examined', () => {
    const long = shortAnswer({ findings: [{ ...shortFix, title: `${'x'.repeat(70_000)}.` }, shortAsk] });
    /** The run with `groups` of the sweep, each left with no verifier, and `merged` as members of RIPPLE-1, which is finding 1; `first` leaves the group of RIPPLE-1 with no verifier too. */
    const unexamined = (groups: readonly (readonly string[])[], { merged = [], first = false }: { readonly merged?: readonly string[]; readonly first?: boolean } = {}): RunState => {
      const base = requestsRun().fold();
      const review = base.review!;
      const plan = groups.map((candidateIds, index) => ({ id: `g${String(index + 1)}`, candidateIds: [...candidateIds] }));
      return {
        ...base,
        review: {
          ...review,
          candidates: first ? { ...review.candidates, 'RIPPLE-1': { ...review.candidates['RIPPLE-1']!, verdict: null, unverified: true } } : review.candidates,
          plans: { ...review.plans, 'sweep-verification': plan },
          unverifiedGroups: { verification: first ? { g1: 'the attempts failed' } : {}, 'sweep-verification': Object.fromEntries(plan.map(({ id }) => [id, 'the attempts failed'])) },
          ranking: review.ranking!.filter(({ id }) => !merged.includes(id)).map((finding) => (finding.id === 'RIPPLE-1' ? { ...finding, members: [...merged] } : finding)),
          decisions: review.decisions!.filter(({ id }) => !merged.includes(id)),
        } as RunState['review'],
      };
    };
    const unexaminedOf = (state: RunState, answer: typeof long | null = null): string[] => itemsOf(requestsOf(state, answer).body).filter((line) => /not examine[ d]/.test(line));

    it('name a finding one time when 2 candidates of one group merged into it', () => {
      assert.deepEqual(unexaminedOf(unexamined([['SWEEP-1', 'SWEEP-2']], { merged: ['SWEEP-1', 'SWEEP-2'] })), ['- deep-review did not examine one part of the evidence of this finding: 1.']);
    });

    it('are one line for the findings of 2 groups, in their order, and one count of the other defects', () => {
      assert.deepEqual(unexaminedOf(unexamined([['SWEEP-1'], ['SWEEP-2']])), ['- deep-review did not examine the evidence of these findings: 2, 3.']);
      const others = itemsOf(requestsOf(unexamined([['SWEEP-1', 'OTHER-1'], ['SWEEP-2', 'OTHER-2', 'OTHER-3']]), null).body);
      assert.deepEqual(others.filter((line) => line.includes('other possible')), ['- deep-review did not examine 3 other possible defects.']);
    });

    it('name and count a finding one time when 2 groups have a candidate of it', () => {
      const both = unexamined([['SWEEP-1'], ['SWEEP-2']], { merged: ['SWEEP-1', 'SWEEP-2'] });
      assert.deepEqual(unexaminedOf(both), ['- deep-review did not examine one part of the evidence of this finding: 1.']);
      assert.deepEqual(unexaminedOf(both, long), ['- Findings with evidence not examined: 1.']);
    });

    it('count a finding one time when its own candidate is in one group and a merged one in another', () => {
      const own = unexamined([['SWEEP-1', 'SWEEP-2']], { merged: ['SWEEP-2'], first: true });
      assert.deepEqual(unexaminedOf(own), ['- deep-review did not examine the evidence of these findings: 1, 2.', '- deep-review did not examine one part of the evidence of this finding: 1.']);
      assert.deepEqual(unexaminedOf(own, long), ['- Findings with evidence not examined: 2.']);
    });
  });
});

describe('the line of the related repositories (R3)', () => {
  const named = [entry('github.com/acme/billing'), entry('github.com/shop/api'), entry('github.com/shop/tools')];
  const read = (places: readonly number[]): Partial<RelatedState> => ({
    named: { workerId, note: '', entries: named },
    readers: { repositories: [{ repository: 'github.com/shop/api', visibility: 'public', detail: null }, { repository: 'github.com/shop/tools', visibility: 'internal', detail: null }, { repository: 'github.com/octo/parse', visibility: 'internal', detail: null }], entries: places.map((place) => ({ place, state: 'accepted' })) },
    resolved: { entries: places.map((place) => ({ place, commit: String(place).repeat(40), by: place === 2 ? 'local' : 'remote', cause: null, detail: null })), fetches: [] },
  });
  /** The line above the marker, which is the last. */
  const lineOf = (state: RunState): string => requestsOf(state, null).body.split('\n').at(-3)!;
  const link = (place: number): string => `[\`${named[place - 1]!.repository}@${String(place).repeat(12)}\`](https://${named[place - 1]!.repository}/commit/${String(place).repeat(40)})`;

  it('gives each repository that the review read, with a note for its commit and for its owner, each in its own brackets', () => {
    const state = withRelated(requestsRun().fold(), read([1, 2, 3]), ['github.com/octo', 'github.com/shop']);
    const line = lineOf(state);
    assert.equal(line, `This review also read these repositories: ${[
      link(1),
      `${link(2)} (the commit comes from a local clone) (the settings permit its owner, and GitHub says that it is \`public\`)`,
      `${link(3)} (the settings permit its owner, and GitHub says that it is \`internal\` and that this repository is \`internal\`) (deep-review did not confirm that the 2 owners are in one enterprise)`,
    ].join(', ')}.`);
    assert.ok(!line.includes(';'));
    assert.match(lineOf(inKorean(state)), /^이 리뷰는 다음 저장소도 읽었습니다: .*\(로컬 클론에서 가져온 커밋\)/);
  });

  it('has a form for one repository, and is absent when the review read none', () => {
    assert.equal(lineOf(withRelated(requestsRun().fold(), read([1]))), `This review also read this repository: ${link(1)}.`);
    assert.match(lineOf(requestsRun().fold()), /^Run `run-1`\./);
  });
});
