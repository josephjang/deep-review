import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { InvalidHistoryError } from '../../src/checkpoint/errors.ts';
import { recordedMinorOf } from '../../src/checkpoint/publish-fold.ts';
import { settingOf } from '../../src/config/record.ts';
import { citationPairKey, relatedTrees, resolvedEntries, treesAnyWorkerHad } from '../../src/checkpoint/related-state.ts';
import { decidedOf, History, launch, mergeRanked, namedEntry, ownerList, ownersConfigured, permittedList, pin, reference, relatedConfigured, resolvedEntry, respondingPullRequest, statistics, surveyAnswer, withAssessment, withBaseChecks, withCitedRuns, withDocumentationStep, withOrigins, withRelated, withResponses, worker } from '../helpers/review-history.ts';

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
      assert.deepEqual(listed.related, { permitted: permittedList, owners: [], requested: [], context: [], namerId: null, named: null, resolved: null, failure: null, lost: [], citations: [] });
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
