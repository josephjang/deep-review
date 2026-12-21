import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { InvalidHistoryError } from '../../src/checkpoint/errors.ts';
import { recordedMinorOf } from '../../src/checkpoint/publish-fold.ts';
import { settingOf } from '../../src/config/record.ts';
import { citationPairKey, permittedBy, rejectedEntries, relatedTrees, resolvedEntries, treesAnyWorkerHad } from '../../src/checkpoint/related-state.ts';
import { decidedOf, History, launch, mergeRanked, namedEntry, ownerList, ownersConfigured, permittedList, pin, quietSurveyedChecks, reference, relatedConfigured, resolvedEntry, respondingPullRequest, statistics, surveyAnswer, withAssessment, withBaseChecks, withCitedRuns, withDocumentationStep, withOrigins, withRelated, withResponses, worker } from '../helpers/review-history.ts';

const namer = worker(31);

/** A run configured with the permitted list, its survey done and the phase `related` started. */
const relatedStarted = (pullRequest = true): History =>
  relatedConfigured(permittedList, pullRequest)
    .start('survey').worker(30, 'survey').add('survey.recorded', surveyAnswer(worker(30))).finish('survey')
    .start('related').add('worker.launched', launch(namer, 'related:related'));

/** The same, with the answer of the namer: 2 accepted entries and one outside the list. */
const named = (): History =>
  relatedStarted().add('related.named', {
    workerId: namer,
    entries: [namedEntry('git.example.com/shop/billing-db'), namedEntry('github.com/acme/api', { revision: null }), namedEntry('gitlab.com/other/lib', { state: 'outside-list' })],
    note: '',
  });

/** The same, with the commits of the 2 accepted entries. */
const resolved = (): History => named().add('related.resolved', { entries: [resolvedEntry(1), resolvedEntry(2, { by: 'local' })], fetches: [{ place: 1, from: 'remote', startedAt: '2026-09-27T00:00:01.000Z', endedAt: '2026-09-27T00:00:02.000Z' }] });

const refuses = (history: () => History, message: RegExp): void => {
  assert.throws(() => history().fold(), (error: unknown) => error instanceof InvalidHistoryError && message.test(error.message));
};

describe('the fold of the related repositories', () => {
  it('reads a run configured before this change, at version 18, as one with the empty list: no related part, its phase skipped (R21)', () => {
    const review = respondingPullRequest().review();
    assert.equal(review.relatedStep, false);
    assert.equal(review.related, null);
    assert.equal(review.phases.related.status, 'skipped');
  });

  it('gives a run at version 19 or 20 with the empty list no related part and skips its phase, and one with a list the phase and the list (R3, TD9)', () => {
    for (const pullRequest of [true, false]) {
      const empty = relatedConfigured([], pullRequest).review();
      assert.equal(empty.relatedStep, true, `the list is recorded, pull request ${String(pullRequest)}`);
      assert.equal(empty.related, null);
      assert.equal(empty.phases.related.status, 'skipped');
      const listed = relatedConfigured(permittedList, pullRequest).review();
      assert.equal(listed.relatedStep, true);
      assert.deepEqual(listed.related, { permitted: permittedList, owners: [], requested: [], context: [], namerId: null, named: null, readers: null, resolved: null, failure: null, lost: [], citations: [] });
      assert.equal(listed.phases.related.status, 'pending');
    }
  });

  it('gives a run at version 25 or 26 the phase when one of the 2 lists has a value, and skips it when both are empty, in words that name the 2 lists (R2 of the related repositories of a listed owner)', () => {
    for (const pullRequest of [true, false]) {
      const cases = [
        { owners: ownerList, permitted: [] },
        { owners: [], permitted: permittedList },
        { owners: ownerList, permitted: permittedList },
      ];
      for (const { owners, permitted } of cases) {
        const review = ownersConfigured(owners, permitted, pullRequest).review();
        assert.equal(review.relatedStep, true);
        assert.deepEqual([review.related?.permitted, review.related?.owners, review.phases.related.status], [permitted, owners, 'pending']);
        assert.equal(review.worstCaseLimits, pullRequest, 'a run of a pull request keeps the 2 limits of each policy');
        assert.equal(recordedMinorOf(review) === null, !pullRequest, 'and the settings of the minor findings');
      }
      const empty = ownersConfigured([], [], pullRequest);
      assert.equal(empty.review().related, null);
      assert.equal(empty.review().phases.related.status, 'skipped');
      refuses(() => empty.clone().add('phase.started', { phase: 'related', attempt: 1 }, 9), /which this run skips: its 2 lists of related repositories, the permitted list and the owner list, are empty/);
    }
  });

  it('reads the owner list of a run configured before it existed as the empty list (R15 of the related repositories of a listed owner)', () => {
    for (const pullRequest of [true, false]) {
      const review = relatedConfigured(permittedList, pullRequest).review();
      assert.deepEqual(review.related?.owners, []);
      assert.deepEqual(settingOf(review.configuration, 'related.owners'), { value: [], layer: null });
    }
    assert.deepEqual(settingOf(ownersConfigured().review().configuration, 'related.owners'), { value: ownerList, layer: 'repository' });
  });

  it('folds the answer, the commits, a lost tree and the citations, and gives the related trees in the order of the answer', () => {
    const history = resolved().finish('related');
    const lostAt = history.events.length + 1;
    history.add('related.lost', { phase: 'triage', entries: [{ place: 2, detail: 'the store has no commit 2222222' }] });
    history.add('related.cited', { citations: [{ text: 'git.example.com/shop/billing-db@1111111:src/close.sql:12', repository: 'git.example.com/shop/billing-db', commit: '1111111', path: 'src/close.sql', line: 12, place: { kind: 'finding', id: 'RIPPLE-1' }, result: 'found' }] });
    const review = history.review();
    const related = review.related!;
    assert.equal(review.phases.related.status, 'completed');
    assert.equal(related.named?.entries.length, 3);
    assert.deepEqual(resolvedEntries(related).map((tree) => [tree.place, tree.entry.repository, tree.resolution.by]), [[1, 'git.example.com/shop/billing-db', 'remote'], [2, 'github.com/acme/api', 'local']]);
    assert.deepEqual(related.lost, [{ place: 2, phase: 'triage', detail: 'the store has no commit 2222222', sequence: lostAt }]);
    assert.deepEqual(relatedTrees(related).map((tree) => tree.place), [1], 'a lost tree is no tree of a later worker');
    assert.deepEqual(relatedTrees(related, lostAt - 1).map((tree) => tree.place), [1, 2], 'a worker that started before the loss had it');
    assert.deepEqual(relatedTrees(related, lostAt).map((tree) => tree.place), [1], 'a worker that started at the loss did not');
    assert.deepEqual(treesAnyWorkerHad(related).map((tree) => tree.place), [1, 2], 'some worker had the lost tree');
    assert.equal(related.citations.length, 1);
    assert.equal(review.units.related.related?.answeredBy, namer, 'the answer settles the namer\'s unit');
  });

  it('keeps no tree of an entry with a cause, and the commit of a checkout that failed', () => {
    const history = named().add('related.resolved', { entries: [resolvedEntry(1, { commit: null, by: null, cause: 'not-found', detail: 'no tag v2.3.0' }), resolvedEntry(2, { cause: 'checkout', detail: 'a path is too long' })], fetches: [] });
    const related = history.review().related!;
    assert.deepEqual(relatedTrees(related), []);
    assert.deepEqual(treesAnyWorkerHad(related), [], 'no worker had the tree of an entry with a cause');
    assert.equal(resolvedEntries(related)[1]!.resolution.commit, '2'.repeat(40));
  });

  it('folds the failure of the namer, after which no answer comes', () => {
    const history = relatedStarted().add('related.failed', { reason: 'the namer gave no JSON 2 times' });
    assert.equal(history.review().related?.failure, 'the namer gave no JSON 2 times');
    refuses(() => history.clone().add('related.named', { workerId: namer, entries: [], note: '' }), /after the namer failed/);
    refuses(() => history.clone().add('related.failed', { reason: 'again' }), /failed twice/);
  });

  it('refuses a history the engine could not have written', () => {
    refuses(() => relatedConfigured([]).start('survey').worker(30, 'survey').add('survey.recorded', surveyAnswer(worker(30))).finish('survey').add('related.failed', { reason: 'r' }), /reads no related repository/);
    refuses(() => relatedConfigured().add('related.failed', { reason: 'r' }), /related/);
    refuses(() => relatedStarted().add('related.named', { workerId: namer, entries: [namedEntry('gitlab.com/other/lib')], note: '' }), /no pattern of the permitted list matches/);
    refuses(() => relatedStarted().add('related.named', { workerId: namer, entries: [namedEntry('github.com/acme/api'), namedEntry('GitHub.com/acme/API')], note: '' }), /same identity and the same revision/);
    refuses(() => named().add('related.named', { workerId: namer, entries: [], note: '' }), /twice/);
    refuses(() => relatedStarted().add('related.resolved', { entries: [], fetches: [] }), /before the answer of the namer/);
    refuses(() => named().add('related.resolved', { entries: [resolvedEntry(1)], fetches: [] }), /leaves the accepted entry 2/);
    refuses(() => named().add('related.resolved', { entries: [resolvedEntry(1), resolvedEntry(2), resolvedEntry(3)], fetches: [] }), /entry 3, which the answer of the namer did not accept/);
    refuses(() => named().add('related.resolved', { entries: [resolvedEntry(1), resolvedEntry(2)], fetches: [{ place: 3, from: 'remote', startedAt: '2026-09-27T00:00:01.000Z', endedAt: '2026-09-27T00:00:02.000Z' }] }), /fetches for entry 3/);
    refuses(() => resolved().add('related.resolved', { entries: [resolvedEntry(1), resolvedEntry(2)], fetches: [] }), /twice/);
    refuses(() => named().add('related.lost', { phase: 'triage', entries: [{ place: 1, detail: 'd' }] }), /before the commits are recorded/);
    refuses(() => named().add('related.resolved', { entries: [resolvedEntry(1, { commit: null, by: null, cause: 'timeout', detail: 'd' }), resolvedEntry(2)], fetches: [] }).add('related.lost', { phase: 'triage', entries: [{ place: 1, detail: 'd' }] }), /which has no tree/);
    refuses(() => resolved().add('related.lost', { phase: 'triage', entries: [{ place: 1, detail: 'd' }] }).add('related.lost', { phase: 'finders', entries: [{ place: 1, detail: 'd' }] }), /twice/);
    const citation = { text: 't', repository: 'github.com/acme/api', commit: '2222222', path: 'a', line: 1, place: { kind: 'finding', id: 'RIPPLE-1' }, result: 'found' };
    refuses(() => resolved().add('related.cited', { citations: [citation] }).add('related.cited', { citations: [{ ...citation, result: 'no-line' }] }), /twice/);
  });

  it('refuses only the pairs of a citation and its place that the check of citations would skip', () => {
    const citation = { text: 't', repository: 'github.com/acme/api', commit: '2222222', path: 'a', line: 1, place: { kind: 'finding', id: 'RIPPLE-1' }, result: 'found' } as const;
    const joined = { ...citation, text: 't\0finding\0RIPPLE-1', place: { kind: 'verdict', id: 'X' } } as const;
    const split = { ...citation, place: { kind: 'finding', id: 'RIPPLE-1\0verdict\0X' } } as const;
    assert.notEqual(citationPairKey(joined), citationPairKey(split));
    const again = { ...citation, result: 'no-line' } as const;
    assert.equal(citationPairKey(citation), citationPairKey(again), 'the result is no part of the pair');
    const related = resolved().add('related.cited', { citations: [joined, split, { ...citation, place: { kind: 'verdict', id: 'RIPPLE-1' } }] }).review().related!;
    assert.equal(related.citations.length, 3);
  });
});

// R3 to R9 of the related repositories of a listed owner: the answer of the namer at version 3, what GitHub answered about the readers, and the commits at version 2. The pull request of these runs is of github.com/octo/parse.
describe('the fold of the readers of the related repositories', () => {
  const reviewed = 'github.com/octo/parse';
  const waits = { state: 'waits' };
  /** A run with the 2 lists up to the start of its namer. */
  const started = (permitted: readonly string[] = [], pullRequest = true, owners: readonly string[] = ['github.com/octo', 'github.com/shop', 'git.example.com/shop']): History =>
    ownersConfigured(owners, permitted, pullRequest)
      .start('survey').worker(30, 'survey').add('survey.recorded', surveyAnswer(worker(30), pullRequest ? {} : { checks: quietSurveyedChecks() })).finish('survey')
      .start('related').add('worker.launched', launch(namer, 'related:related'));
  const answered = (entries: readonly Record<string, unknown>[], history = started()): History => history.add('related.named', { workerId: namer, entries, note: '' }, 3);
  const visible = (repository: string, visibility: string | null): Record<string, unknown> => ({ repository, visibility, detail: visibility === null ? 'GitHub answered with status 404' : null });
  const readers = (history: History, repositories: readonly Record<string, unknown>[], ...states: readonly (readonly [number, string])[]): History => history.add('related.readers', { repositories, entries: states.map(([place, state]) => ({ place, state })) });
  const api = namedEntry('github.com/shop/api', waits);
  const lib = namedEntry('github.com/octo/lib', waits);

  it('is a run of a pull request of the repository that these tests name', () => {
    const { host, owner, repository } = started().fold().scope!.pullRequest!;
    assert.equal(`${host}/${owner}/${repository}`, reviewed);
  });

  it('writes each last state into the entries of the answer and keeps what GitHub answered', () => {
    const outside = namedEntry('gitlab.com/other/lib', { state: 'outside-list' });
    const history = readers(answered([api, outside, lib, namedEntry(reviewed, waits)]), [visible('github.com/shop/api', 'public'), visible('github.com/octo/lib', null)], [1, 'accepted'], [3, 'not-confirmed'], [4, 'accepted']);
    const related = history.review().related!;
    assert.deepEqual(related.named?.entries.map((entry) => entry.state), ['accepted', 'outside-list', 'not-confirmed', 'accepted']);
    assert.deepEqual(related.readers?.repositories.map(({ repository, visibility }) => [repository, visibility]), [['github.com/shop/api', 'public'], ['github.com/octo/lib', null]]);
    assert.deepEqual(rejectedEntries(related).map(({ place, cause }) => [place, cause]), [[2, 'outside-list'], [3, 'not-confirmed']]);
    assert.deepEqual(related.named?.entries.filter((entry) => entry.state === 'accepted').map((entry) => permittedBy(related, entry)), ['owner', 'owner']);
    const resolved = history.add('related.resolved', { entries: [resolvedEntry(1), resolvedEntry(4, { commit: null, by: null, cause: 'commit-not-confirmed', detail: 'd' })], fetches: [] }, 2).review().related!;
    assert.deepEqual(relatedTrees(resolved).map(({ place }) => place), [1]);
  });

  it('gives an entry that waits no cause', () => {
    assert.deepEqual(rejectedEntries(answered([api]).review().related!), []);
  });

  it('accepts an entry of a listed owner with no answer of GitHub only in a run of no pull request and for the repository under review', () => {
    const accepted = namedEntry('github.com/shop/api');
    assert.equal(answered([accepted, namedEntry('git.example.com/shop/db')], started([], false)).review().related?.named?.entries.length, 2);
    assert.equal(answered([namedEntry('github.com/Octo/Parse')]).review().related?.named?.entries.length, 1);
    refuses(() => answered([accepted]), /github\.com\/shop\/api, which neither the permitted list nor a listed owner permits without an answer of GitHub/);
    refuses(() => answered([namedEntry('github.com/other/api')], started([], false)), /which neither the permitted list nor a listed owner permits/);
  });

  it('judges the permitted list of an answer at version 3 by the rule of the check, so a wildcard pattern alone permits only a quote from a file at the base that names the repository', () => {
    const permitted = ['github.com/shop/*'];
    const fromBase = namedEntry('github.com/shop/api', { source: { kind: 'file', path: 'deploy.yaml', quote: 'image built from github.com/shop/api' }, found: { base: true, change: false } });
    const related = answered([fromBase], started(permitted)).review().related!;
    assert.equal(permittedBy(related, related.named!.entries[0]!), 'wildcard');
    assert.equal(answered([namedEntry('github.com/shop/api')], started(permitted, false)).review().related?.named?.entries[0]?.state, 'accepted');
    refuses(() => answered([namedEntry('github.com/shop/api')], started(permitted)), /github\.com\/shop\/api, which neither the permitted list nor a listed owner permits without an answer of GitHub/);
    refuses(() => answered([namedEntry('github.com/shop/api', { source: { kind: 'file', path: 'deploy.yaml', quote: 'image built from github.com/shop/api' }, found: { base: false, change: true } })], started(permitted)), /neither the permitted list nor a listed owner permits/);
  });

  it('accepts each row of Table 1 whose condition is true, and refuses the others', () => {
    const own = 'github.com/octo/lib';
    const other = 'github.com/shop/api';
    const rows: readonly (readonly [string, string | null, string | null | undefined, boolean])[] = [
      [own, 'public', undefined, true], [other, 'public', undefined, true],
      [own, 'internal', 'internal', true], [other, 'internal', 'internal', true],
      [own, 'internal', 'private', true], [other, 'internal', 'private', false],
      [own, 'internal', 'public', false], [own, 'internal', null, false], [own, 'internal', undefined, false],
      [own, 'private', 'private', false], [own, null, 'private', false],
    ];
    for (const [repository, visibility, under, holds] of rows) {
      const history = (): History => readers(answered([namedEntry(repository, waits)]), [visible(repository, visibility), ...(under === undefined ? [] : [visible(reviewed, under)])], [1, 'accepted']);
      if (holds) assert.equal(history().review().related?.named?.entries[0]?.state, 'accepted', JSON.stringify([repository, visibility, under]));
      else refuses(history, /neither the permitted list nor a listed owner with its recorded visibility permits/);
    }
    refuses(() => readers(answered([api]), [], [1, 'accepted']), /neither the permitted list nor a listed owner/);
  });

  it('refuses readers that accept an entry of a listed owner that GitHub cannot answer for: of a different host, or with a path that is not an owner and a name', () => {
    const owners = ['github.com/shop/team', 'git.example.com/shop'];
    for (const repository of ['git.example.com/shop/db', 'github.com/shop/team/api']) {
      refuses(() => readers(answered([namedEntry(repository, waits)], started([], true, owners)), [visible(repository, 'public')], [1, 'accepted']), /neither the permitted list nor a listed owner with its recorded visibility permits/);
    }
    const public_ = 'github.com/shop/api';
    assert.equal(readers(answered([namedEntry(public_, waits)], started([], true, [...owners, 'github.com/shop'])), [visible(public_, 'public')], [1, 'accepted']).review().related?.named?.entries[0]?.state, 'accepted');
  });

  it('accepts the repository under review after a public one that waits, with no visibility of its own', () => {
    const related = readers(answered([api, namedEntry(reviewed, waits)]), [visible('github.com/shop/api', 'public')], [1, 'accepted'], [2, 'accepted']).review().related!;
    assert.deepEqual(related.named?.entries.map((entry) => entry.state), ['accepted', 'accepted']);
  });

  it('accepts an entry that waited because of an earlier one by the permitted list', () => {
    const permitted = ['github.com/other/lib'];
    const related = readers(answered([api, namedEntry('github.com/other/lib', waits)], started(permitted)), [visible('github.com/shop/api', 'private')], [1, 'not-confirmed'], [2, 'accepted']).review().related!;
    assert.deepEqual(related.named?.entries.map((entry) => entry.state), ['not-confirmed', 'accepted']);
    assert.equal(permittedBy(related, related.named!.entries[1]!), 'exact');
  });

  it('refuses the readers in each place where the engine cannot write them', () => {
    const answer = [visible('github.com/shop/api', 'public')];
    refuses(() => readers(started(), answer, [1, 'accepted']), /before the answer of the namer/);
    refuses(() => readers(readers(answered([api]), answer, [1, 'accepted']), answer, [1, 'accepted']), /twice/);
    refuses(() => readers(answered([namedEntry('gitlab.com/other/lib', { state: 'outside-list' })]), answer, [1, 'accepted']), /no entry that waits/);
    refuses(() => readers(answered([]).add('related.resolved', { entries: [], fetches: [] }, 2), answer, [1, 'accepted']), /after their commits/);
  });

  it('refuses readers that do not give one last state for each entry that waits, and for no other', () => {
    const answer = [visible('github.com/shop/api', 'public'), visible('github.com/octo/lib', 'public')];
    refuses(() => readers(answered([api, lib]), answer, [1, 'accepted']), /leaves the entry 2 that waits with no last state/);
    refuses(() => readers(answered([api, namedEntry('gitlab.com/other/lib', { state: 'outside-list' })]), answer, [1, 'accepted'], [2, 'accepted']), /entry 2, which does not wait/);
    refuses(() => readers(answered([api]), answer, [1, 'accepted'], [2, 'accepted']), /entry 2, which does not wait/);
  });

  it('refuses 2 accepted entries of one target and more than 5 accepted entries in the 2 events together', () => {
    const permitted = ['github.com/other/lib'];
    const other = (tag: string, change: Record<string, unknown> = {}): Record<string, unknown> => namedEntry('github.com/other/lib', { revision: { kind: 'tag', name: tag }, ...change });
    const answer = [visible('github.com/shop/api', 'public')];
    refuses(() => readers(answered([api, api]), answer, [1, 'accepted'], [2, 'accepted']), /same identity and the same revision/);
    refuses(() => readers(answered([other('v1'), api, other('v1', waits)], started(permitted)), answer, [2, 'accepted'], [3, 'accepted']), /same identity and the same revision/);
    refuses(() => readers(answered([...['1', '2', '3', '4'].map((tag) => other(tag)), api, other('5', waits)], started(permitted)), answer, [5, 'accepted'], [6, 'accepted']), /accepts 6 entries .* over the limit of 5/);
  });

  it('refuses the commits while an entry waits, and each event at a version of a different run', () => {
    refuses(() => answered([api]).add('related.resolved', { entries: [], fetches: [] }, 2), /while an entry waits/);
    refuses(() => started().add('related.named', { workerId: namer, entries: [], note: '' }, 1), /at version 1 in a run whose owner list has a value, which records it at version 3/);
    refuses(() => relatedStarted().add('related.named', { workerId: namer, entries: [], note: '' }, 3), /at version 3 in a run that records it at version 1/);
    refuses(() => answered([]).add('related.resolved', { entries: [], fetches: [] }, 1), /at version 1 in a run that records them at version 2/);
    refuses(() => named().add('related.resolved', { entries: [resolvedEntry(1), resolvedEntry(2)], fetches: [] }, 2), /at version 2 in a run that records them at version 1/);
  });
});

// TD9 and the test strategy of R17 of a review that reads related repositories: a run that `--fix` continues keeps its configuration, its list and its commits.
describe('the fold of a continued run with a related tree', () => {
  /** The namer of these histories, a worker no other unit of them launches. */
  const continuedNamer = worker(97);

  /** The fix side of the settings that `fix.pinned@2` records. */
  const fixSide = {
    values: { 'checks.build': 'npm run build', 'checks.typecheck': false, 'checks.lint': null, 'checks.test': 'npm test', 'tools.path': [] },
    layers: { 'checks.build': 'repository', 'checks.typecheck': 'flag', 'checks.lint': 'default', 'checks.test': 'repository', 'checks.timeout_minutes': 'default', 'tools.path': 'default' },
    files: [], repository: { state: 'absent', commit: '1'.repeat(40), edited: false }, notFollowed: [], ignored: [],
  };

  /** `history` with the phase `related` after its survey: the namer's answer of one accepted entry, and its commit. */
  const withRelatedPhase = (history: History): History => {
    const result = new History();
    for (const event of history.events) {
      result.add(event.kind, event.payload, event.version);
      const finished = event.payload as { phase?: string };
      if (event.kind !== 'phase.finished' || finished.phase !== 'survey') continue;
      result.start('related').add('worker.launched', launch(continuedNamer, 'namer related:related'))
        .add('related.named', { workerId: continuedNamer, entries: [namedEntry('git.example.com/shop/billing-db')], note: '' })
        .add('related.resolved', { entries: [resolvedEntry(1)], fetches: [{ place: 1, from: 'remote', startedAt: '2026-09-27T00:00:01.000Z', endedAt: '2026-09-27T00:00:02.000Z' }] })
        .finish('related');
    }
    return result;
  };

  /** A read-only run with no pull request configured at version 19, to its report. */
  const readOnlyAt19 = (): History =>
    withRelatedPhase(withRelated(withResponses(withAssessment(withCitedRuns(withBaseChecks(withDocumentationStep(withOrigins(decidedOf(mergeRanked())), null))))), permittedList))
      .start('report').add('report.written', { report: reference('9', 4096), statistics, patches: [] }, 4).finish('report');

  /** A read-only run of a pull request configured at version 20, to its report. */
  const pullRequestAt20 = (): History => withRelatedPhase(withRelated(respondingPullRequest(), permittedList));

  it('keeps the related part, its phase completed and its tree when fix.pinned@2 follows review.configured@19 or @20', () => {
    for (const [version, history] of [[19, readOnlyAt19()], [20, pullRequestAt20()]] as const) {
      assert.equal(history.events.find((event) => event.kind === 'review.configured')?.version, version);
      const before = history.review();
      const continued = history.add('fix.pinned', { ...pin(), settings: fixSide }, 2).review();
      assert.notEqual(continued.continuedFrom, null, `the run at version ${String(version)} is continued`);
      assert.equal(continued.relatedStep, true);
      assert.deepEqual(continued.related, before.related, `the run at version ${String(version)} keeps its list, its answer and its commits`);
      assert.deepEqual(continued.phases.related, { status: 'completed', attempt: 1 });
      assert.deepEqual(relatedTrees(continued.related!).map((tree) => [tree.place, tree.resolution.commit]), [[1, '1'.repeat(40)]]);
    }
  });
});
