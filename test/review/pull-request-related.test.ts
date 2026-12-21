// The related repositories in the review on a pull request (R13, R14 of a
// review that reads related repositories): the line of the related trees
// among the facts of the top, a citation found on the host of the pull
// request as a link to its line, a found citation without the host as a
// link on the host of its tree, each other citation as code with the note
// of its result, and the gap of a related repository with its cause.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RunState } from '../../src/checkpoint/fold.ts';
import type { RelatedEntry } from '../../src/checkpoint/events.ts';
import { emptyRelatedState, type RelatedState } from '../../src/checkpoint/related-state.ts';
import { formOf, pullRequestRun as run, withSettings, writerAnswer, type WrittenFinding } from '../helpers/pull-request-review.ts';

const commitA = 'a'.repeat(40);
const commitB = 'b'.repeat(40);

const entry = (repository: string, change: Partial<RelatedEntry> = {}): RelatedEntry => ({ repository, revision: { kind: 'tag', name: 'v2.3.0' }, reason: 'r', source: { kind: 'pull-request', quote: 'q' }, state: 'accepted', found: null, ...change });

const citation = (text: string, result: RelatedState['citations'][number]['result']): RelatedState['citations'][number] => {
  const [, repository, commit, path, line] = /^(.+)@([0-9a-f]+):(.+):(\d+)$/.exec(text)!;
  return { text, repository: repository!, commit: commit!, path: path!, line: Number(line), place: { kind: 'writer', id: 'w' }, result };
};

/** The run of the pull request with 2 related trees, one on its host, and 3 checked citations, and a repository outside the list. */
function withRelated(state: RunState): RunState {
  const related: RelatedState = {
    ...emptyRelatedState(['github.com/acme/**', 'git.example.com/shop/billing-db']),
    named: { workerId: '00000000-0000-4000-8000-000000000031', note: '', entries: [entry('github.com/acme/billing'), entry('git.example.com/shop/billing-db'), entry('gitlab.com/other/lib', { state: 'outside-list' })] },
    resolved: { entries: [{ place: 1, commit: commitA, by: 'remote', cause: null, detail: null }, { place: 2, commit: commitB, by: 'local', cause: null, detail: null }], fetches: [] },
    citations: [citation('github.com/acme/billing@aaaaaaa:src/close_month.sql:3', 'found'), citation('github.com/acme/billing@aaaaaaa:b.sql:9', 'no-line'), citation('git.example.com/shop/billing-db@bbbbbbb:c.sql:1', 'found')],
  };
  return { ...state, review: { ...state.review!, related } };
}

describe('the related repositories in the review on a pull request', () => {
  const said = writerAnswer();
  const answer = { ...said, summary: 'It ports github.com/acme/billing@aaaaaaa:src/close_month.sql:3, unlike `github.com/acme/billing@aaaaaaa:b.sql:9`, as git.example.com/shop/billing-db@bbbbbbb:c.sql:1 does.' };
  const body = formOf(withRelated(run().fold()), answer).body;

  it('names the related trees among the facts of the top, the one on the host as a link to its commit, with the note of a commit from a local clone', () => {
    assert.ok(body.includes(`[\`github.com/acme/billing@aaaaaaaaaaaa\`](https://github.com/acme/billing/commit/${commitA})`), body);
    assert.ok(body.includes('`git.example.com/shop/billing-db@bbbbbbbbbbbb` (commit from a local clone)'), body);
  });

  it('links a citation found on the host to its line, and gives each other citation as code, with the note of its result', () => {
    assert.ok(body.includes(`It ports [\`github.com/acme/billing@aaaaaaa:src/close_month.sql:3\`](https://github.com/acme/billing/blob/${commitA}/src/close_month.sql#L3), unlike \`github.com/acme/billing@aaaaaaa:b.sql:9\` (the file has fewer lines), as \`git.example.com/shop/billing-db@bbbbbbb:c.sql:1\` does.`), body);
  });

  it('links a found citation without the host to its line on the host of the tree its record names', () => {
    const state = withRelated(run().fold());
    const written = ['acme/billing@aaaaaaa:src/close_month.sql:3', 'shop/billing-db@bbbbbbb:c.sql:1'];
    const recorded = [{ ...citation(written[0]!, 'found'), repository: 'github.com/acme/billing' }, { ...citation(written[1]!, 'found'), repository: 'git.example.com/shop/billing-db' }];
    const related = { ...state.review!.related!, citations: [...state.review!.related!.citations, ...recorded] };
    const cited = formOf({ ...state, review: { ...state.review!, related } }, { ...said, summary: `It ports ${written[0]!}, as ${written[1]!} does.` }).body;
    assert.ok(cited.includes(`It ports [\`${written[0]!}\`](https://github.com/acme/billing/blob/${commitA}/src/close_month.sql#L3), as \`${written[1]!}\` does.`), cited);
  });

  it('takes a mark the worker wrote beside a citation for no citation', () => {
    const marked = formOf(withRelated(run().fold()), { ...said, summary: 'It ports github.com/acme/billing@aaaaaaa:src/close_month.sql:3, and the tool printed \uE0009\uE001 and \uE0000\uE001 here.' }).body;
    assert.ok(marked.includes(`It ports [\`github.com/acme/billing@aaaaaaa:src/close_month.sql:3\`](https://github.com/acme/billing/blob/${commitA}/src/close_month.sql#L3), and the tool printed \uFFFD9\uFFFD and \uFFFD0\uFFFD here.`), marked);
  });

  it('counts a secret in a citation each time the text that holds it is posted, as one in plain text', () => {
    const token = `ghp_${'Ab1Cd2Ef3Gh4Ij5Kl6Mn7Op8Qr9St0Uv1Wx2'}`;
    const cited = `github.com/acme/billing@aaaaaaa:config/${token}.env:3`;
    const state = withRelated(run().fold());
    const related = { ...state.review!.related!, citations: [citation(cited, 'found')] };
    const fix = said.findings[0] as WrittenFinding;
    // A finding's title is posted in its comment and in the body.
    const titled = (title: string) => formOf({ ...state, review: { ...state.review!, related } }, { ...said, findings: [{ ...fix, title }, ...said.findings.slice(1)] });
    const posted = titled(`It reads ${cited} here.`);
    const redacted = [posted.body, ...posted.comments.map((comment) => comment.body)].join('\n').match(/\[redacted GitHub token\]/g) ?? [];
    assert.equal(redacted.length, 2);
    assert.equal(posted.secrets, 2);
    assert.equal(titled(`It reads config/${token}.env here.`).secrets, 2);
  });

  it('gives the repository outside the list as a gap with its cause', () => {
    assert.match(body, /A related repository the review did not read: `gitlab\.com\/other\/lib`/);
    assert.match(body, /Cause: not in the permitted list/);
  });

  it('gives the 2 causes of a listed owner their words in English and in Korean, with no visibility and no detail (R11 of the related repositories of a listed owner)', () => {
    const cases = [
      { language: 'en', words: ['not confirmed that each reader of this review can read it', 'GitHub did not confirm that the repository contains this commit'] },
      { language: 'ko', words: ['이 리뷰를 읽는 사람이 모두 이 저장소를 읽을 수 있는지 확인하지 못함', '저장소에 이 커밋이 있는지 GitHub에서 확인하지 못함'] },
    ];
    for (const { language, words } of cases) {
      const state = withSettings(run(), { 'review.language': language }, { 'review.language': 'repository' }).fold();
      const related: RelatedState = {
        ...emptyRelatedState([], [], ['github.com/acme']),
        named: { workerId: '00000000-0000-4000-8000-000000000031', note: '', entries: [entry('github.com/acme/secret', { state: 'not-confirmed' }), entry('github.com/acme/billing')] },
        readers: { repositories: [{ repository: 'github.com/acme/secret', visibility: null, detail: 'GitHub answered with status 404' }, { repository: 'github.com/acme/billing', visibility: 'internal', detail: null }], entries: [{ place: 1, state: 'not-confirmed' }, { place: 2, state: 'accepted' }] },
        resolved: { entries: [{ place: 2, commit: null, by: null, cause: 'commit-not-confirmed', detail: 'GitHub answered with status 422' }], fetches: [] },
      };
      const shown = formOf({ ...state, review: { ...state.review!, related } }, null).body;
      for (const text of [...words, '`github.com/acme/secret`', '`github.com/acme/billing`']) assert.ok(shown.includes(text), `${language}: ${text}\n${shown}`);
      assert.doesNotMatch(shown, /404|422|internal/);
    }
  });

  it('says why the review read a repository of a listed owner, for each row of Table 2 of the design, in English and in Korean (R10 of the related repositories of a listed owner)', () => {
    const named = [entry('github.com/acme/billing'), entry('github.com/shop/api'), entry('github.com/shop/tools'), entry('github.com/octo/parse'), entry('github.com/octo/docs')];
    const related = (visibility: 'internal' | 'private', places: readonly number[]): RelatedState => ({
      ...emptyRelatedState(['github.com/acme/billing'], [], ['github.com/octo', 'github.com/shop']),
      named: { workerId: '00000000-0000-4000-8000-000000000031', note: '', entries: named },
      readers: {
        repositories: [{ repository: 'github.com/shop/api', visibility: 'public', detail: null }, { repository: 'github.com/shop/tools', visibility: 'internal', detail: null }, { repository: 'github.com/octo/parse', visibility, detail: null }, { repository: 'github.com/octo/docs', visibility: 'internal', detail: null }],
        entries: places.map((place) => ({ place, state: 'accepted' })),
      },
      resolved: { entries: places.map((place) => ({ place, commit: String(place).repeat(40), by: place === 2 ? 'local' : 'remote', cause: null, detail: null })), fetches: [] },
    });
    const cases = [
      {
        language: 'en', visibility: 'internal' as const, places: [1, 2, 3, 4],
        notes: [
          null,
          'commit from a local clone; the settings permit its owner, and GitHub says that it is `public`',
          'the settings permit its owner, and GitHub says that it is `internal` and that this repository is `internal`; deep-review did not confirm that the 2 owners are in one enterprise',
          'it is the repository of this pull request',
        ],
      },
      { language: 'en', visibility: 'private' as const, places: [5], notes: ['the settings permit its owner, and GitHub says that it is `internal` and that this repository is `private`'] },
      {
        language: 'ko', visibility: 'internal' as const, places: [1, 2, 3, 4],
        notes: [
          null,
          '로컬 클론에서 가져온 커밋; 설정에서 이 저장소의 소유자를 허용했고, GitHub에 따르면 이 저장소는 `public`임',
          '설정에서 이 저장소의 소유자를 허용했고, GitHub에 따르면 이 저장소는 `internal`, 이 풀 리퀘스트의 저장소는 `internal`임; 두 소유자가 같은 엔터프라이즈에 있는지 deep-review가 확인하지 못함',
          '이 풀 리퀘스트의 저장소',
        ],
      },
      { language: 'ko', visibility: 'private' as const, places: [5], notes: ['설정에서 이 저장소의 소유자를 허용했고, GitHub에 따르면 이 저장소는 `internal`, 이 풀 리퀘스트의 저장소는 `private`임'] },
    ];
    for (const { language, visibility, places, notes } of cases) {
      const state = withSettings(run(), { 'review.language': language }, { 'review.language': 'repository' }).fold();
      const shown = formOf({ ...state, review: { ...state.review!, related: related(visibility, places) } }, null).body;
      const trees = places.map((place, index) => {
        const { repository } = named[place - 1]!;
        const commit = String(place).repeat(40);
        const link = `[\`${repository}@${commit.slice(0, 12)}\`](https://${repository}/commit/${commit})`;
        return notes[index] === null ? link : `${link} (${notes[index]!})`;
      });
      assert.ok(shown.includes(trees.join(', ')), `${trees.join(', ')}\n${shown}`);
    }
  });

  it('gives no note to a tree that the permitted list permitted, so the line of a run with the empty owner list keeps its bytes', () => {
    assert.deepEqual(withRelated(run().fold()).review!.related!.owners, []);
    assert.ok(body.split('\n').includes(`Related repositories: [\`github.com/acme/billing@aaaaaaaaaaaa\`](https://github.com/acme/billing/commit/${commitA}), \`git.example.com/shop/billing-db@bbbbbbbbbbbb\` (commit from a local clone).`), body);
  });

  it('shows none of it for a run with no related part', () => {
    const plain = formOf(run().fold(), answer).body;
    assert.doesNotMatch(plain, /Related repositories/);
    assert.doesNotMatch(plain, /\]\(https:\/\/github\.com\/acme\/billing/);
  });
});
