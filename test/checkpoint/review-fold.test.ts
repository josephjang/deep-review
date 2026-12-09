import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { InvalidHistoryError } from '../../src/checkpoint/errors.ts';
import { isAnswered, isUnverified, poolCandidates, rawLocation, repositoryLocation, unverifiedGroupsOf, type ReviewState } from '../../src/checkpoint/review-fold.ts';
import { answerPhases, finderAngles, fixPhases, phases } from '../../src/review/vocabulary.ts';
import { History, askDecision, baselined, candidate, changeReading, checksPhase, configuration, configurationV1, configured, decidedFixRun, decidedOf, decisions, endCheck, finding, fixAnswer, fixPlan, fixRevision, found, launch, leads, mergeRanked, noSecondRound, pin, ranking, readOnlyReported, reference, reported, scope, settingsConfigured, statistics, surveyAnswer, surveyConfiguredFix, surveyedCheck, swept, triaged, unlocated, verdictRun, verified, withBaseChecks, withCitedRuns, withDocumentationStep, withFixPass, worker } from '../helpers/review-history.ts';

describe('the review fold', () => {
  it('leaves review null until the run is configured, and folds the configuration verbatim', () => {
    const before = new History().add('run.created', { worktree: '/w' }).add('scope.captured', scope).fold();
    assert.equal(before.review, null);
    const review = configured().review();
    // Version 1 of the configuration reads as a run without the fix pass, whose six phases are skipped, without the survey, the related repositories, the decision step and the explanation, which did not exist yet, and, as every run, with the answer pass's two phases skipped.
    assert.deepEqual(review.configuration, configuration);
    assert.equal(review.configuration.fix, false);
    assert.equal(review.fix, null);
    assert.deepEqual(review.limits, { concurrency: 4, runBudgetUsd: 30 }, 'the limits in force start as the pinned ones');
    assert.deepEqual(review.phases, Object.fromEntries(phases.map((phase) => [phase, { status: [...fixPhases, ...answerPhases].includes(phase as never) || phase === 'survey' || phase === 'related' || phase === 'decision' || phase === 'explanation' ? 'skipped' : 'pending', attempt: 0 }])));
    assert.equal(review.relatedStep, false);
    assert.equal(review.related, null);
    assert.deepEqual(review.answers, [], 'nobody has answered');
    assert.deepEqual(review.answerPasses, []);
    assert.equal(review.decisions, null);
    assert.equal(review.survey, null);
    assert.equal(review.blocker, null);
    assert.deepEqual(review.candidates, {});
    assert.deepEqual(review.deduplications, { deduplication: null, 'sweep-deduplication': null });
    assert.deepEqual(review.plans, { verification: null, 'sweep-verification': null });
    assert.equal(review.ranking, null);
    assert.equal(review.report, null);
    assert.equal(review.continuedFrom, null, 'no run is configured continued; only fix.pinned continues one (R6 of fix pass continuation)');
  });

  it('leaves a read-only run never continued with no read-only report beside its report', () => {
    const review = decidedOf(reported()).review();
    assert.notEqual(review.report, null);
    assert.equal(review.continuedFrom, null);
  });

  it('folds the Codex Windows sandbox version 4 pinned, and reads an earlier Codex run on Windows as unelevated and any other run as pinning none (R3 of the Codex sandbox)', () => {
    const configuredAt = (version: number, payload: Record<string, unknown>, worktree = 'C:\\w'): ReviewState => new History().add('run.created', { worktree }).add('scope.captured', scope).add('review.configured', payload, version).review();
    const codexV1 = { ...configurationV1, runtime: 'codex', runBudgetUsd: null };
    const codexV2 = { ...codexV1, fix: false, checks: null, fixes: null };
    const codexV3 = { ...codexV2, survey: { userRules: 'judge' } };
    for (const windowsSandbox of ['unelevated', 'elevated', 'none']) {
      const review = configuredAt(4, { ...codexV3, codex: { windowsSandbox } });
      assert.deepEqual(review.configuration.codex, { windowsSandbox }, windowsSandbox);
      assert.equal(review.phases.survey.status, 'pending', 'a version 4 run is surveyed');
    }
    assert.equal(configuredAt(4, { ...codexV3, codex: null }).configuration.codex, null, 'a Codex run off Windows');
    assert.equal(configuredAt(3, codexV3).phases.survey.status, 'pending', 'a version 3 run is still surveyed');
    // The ledger before version 4 records no platform: the fold reads it from the resolved worktree, where a path rooted at / is a run off Windows.
    const unelevated = { windowsSandbox: 'unelevated' };
    const claudeV2 = { ...configurationV1, fix: false, checks: null, fixes: null };
    const legacy = [[1, codexV1, configurationV1], [2, codexV2, claudeV2], [3, codexV3, { ...claudeV2, survey: { userRules: 'judge' } }]] as const;
    for (const [worktree, windows] of [['/w', false], ['C:\\w', true], ['\\\\srv\\share\\w', true]] as const) {
      for (const [version, codex, claude] of legacy) {
        const at = `version ${String(version)} run at ${worktree}`;
        assert.deepEqual(configuredAt(version, codex, worktree).configuration.codex, windows ? unelevated : null, `a Codex ${at}`);
        assert.equal(configuredAt(version, claude, worktree).configuration.codex, null, `a Claude Code ${at}`);
      }
    }
  });

  it('folds the triage: its candidate, its leads, its unit answered and the phase completed', () => {
    const review = triaged().review();
    assert.deepEqual(review.phases.triage, { status: 'completed', attempt: 1 });
    assert.deepEqual(review.leads, leads);
    assert.deepEqual(Object.keys(review.candidates), ['SCAN-1']);
    assert.deepEqual(review.candidates['SCAN-1'], { ...candidate('SCAN-1', 'SCAN'), phase: 'triage', workerId: worker(1), duplicateOf: null, verdict: null, unverified: false });
    assert.deepEqual(review.units.triage, { SCAN: { answeredBy: worker(1), failures: [] } });
    assert.deepEqual(review.checks, [{ phase: 'triage', attempt: 1, moment: 'start', drifted: false, head: null, files: [], strays: [] }]);
  });

  describe('the triage\'s account of the change (R3, R18 of the brief of a run)', () => {
    const triagedV2 = (change: unknown): History => configured().start('triage').add('candidates.recorded', { phase: 'triage', key: 'SCAN', workerId: worker(1), candidates: [], leads, change }, 2);

    it('leaves the account unrecorded until the triage answers', () => {
      assert.deepEqual(configured().review().change, { kind: 'unrecorded' });
      assert.deepEqual(configured().start('triage').review().change, { kind: 'unrecorded' });
    });

    it('folds a version 2 triage\'s account as given, and keeps it through the finders and the sweep, whose records give none', () => {
      const review = triagedV2(changeReading).finish('triage').start('finders')
        .add('candidates.recorded', { phase: 'finders', key: 'RIPPLE', workerId: worker(2), candidates: [], leads: null, change: null }, 2)
        .review();
      assert.deepEqual(review.change, { kind: 'given', reading: changeReading });
      assert.deepEqual(review.leads, leads, 'the leads fold as at version 1');
      assert.deepEqual(review.units.triage, { SCAN: { answeredBy: worker(1), failures: [] } });
    });

    it('folds a version 2 triage that gave no account as none, which differs from a run recorded before the account', () => {
      assert.deepEqual(triagedV2(null).review().change, { kind: 'none' });
      assert.deepEqual(triaged().review().change, { kind: 'unrecorded' }, 'a version 1 triage recorded no account');
    });

    it('takes a reason with no source, and a condition that holds with no sentence', () => {
      const reading = { ...changeReading, whyFrom: [], wideEffect: { holds: true, what: null, files: [] } };
      assert.deepEqual(triagedV2(reading).review().change, { kind: 'given', reading });
    });
  });

  it('counts failed attempts and a lost worker against their unit, marking which failure was a loss, and marks the angle that failed twice not run', () => {
    const state = found().fold();
    const review = state.review!;
    assert.equal(state.workers[worker(5)]?.status, 'lost');
    assert.deepEqual(review.units.finders.FOOTGUNS, {
      answeredBy: null,
      failures: [
        { workerId: worker(3), reason: 'failed: The answer does not match the output schema', cause: 'unit' },
        { workerId: worker(4), reason: 'timeout: The worker ran past its timeout', cause: 'unit' },
      ],
    });
    assert.deepEqual(review.units.finders.WRAPPERS, { answeredBy: worker(10 + finderAngles.indexOf('WRAPPERS')), failures: [{ workerId: worker(5), reason: 'the engine exited while the worker ran', cause: 'lost' }] });
    assert.deepEqual(review.anglesNotRun, { FOOTGUNS: '2 attempts did not complete: failed: The answer does not match the output schema; timeout: The worker ran past its timeout' });
    assert.deepEqual(review.phases.finders, { status: 'degraded', attempt: 1 });
  });

  it('records a lost worker\'s failure as lost and a failed attempt\'s as the unit\'s, in the order they came', () => {
    const review = triaged().start('finders')
      .add('worker.launched', launch(worker(6), 'finder-RIPPLE finders:RIPPLE'))
      .add('worker.lost', { workerId: worker(6), phase: 'finders', key: 'RIPPLE', reason: 'the engine exited while the worker ran' })
      .add('attempt.failed', { phase: 'finders', key: 'RIPPLE', workerId: worker(7), reason: 'timeout: ran long' })
      .review();
    assert.deepEqual(review.units.finders.RIPPLE?.failures, [
      { workerId: worker(6), reason: 'the engine exited while the worker ran', cause: 'lost' },
      { workerId: worker(7), reason: 'timeout: ran long', cause: 'unit' },
    ]);
  });

  it('folds the fault version 5 of attempt.failed records as its cause, and every earlier version as the unit\'s (R12 of commit series integrity)', () => {
    const failures = baselined().start('fixes').add('fixes.planned', fixPlan)
      .add('attempt.failed', { phase: 'fixes', key: 'c1-1', workerId: worker(51), reason: 'timeout' }, 4)
      .add('attempt.failed', { phase: 'fixes', key: 'c1-1', workerId: worker(52), reason: 'the claims directory was removed while the unit ran', fault: 'environment' }, 5)
      .add('attempt.failed', { phase: 'fixes', key: 'c1-1', workerId: worker(53), reason: 'refused', fault: 'unit' }, 5)
      .review().units.fixes['c1-1']?.failures;
    assert.deepEqual(failures?.map((failure) => [failure.workerId, failure.cause]), [[worker(51), 'unit'], [worker(52), 'environment'], [worker(53), 'unit']]);
  });

  it('folds deduplication into duplicateOf and verification into verdicts', () => {
    const review = verified().review();
    assert.equal(review.candidates['SCAN-1']?.duplicateOf, 'RIPPLE-1');
    assert.equal(review.candidates['RIPPLE-1']?.duplicateOf, null);
    assert.deepEqual(review.deduplications.deduplication, [{ members: ['SCAN-1', 'RIPPLE-1'], keep: 'RIPPLE-1', reason: 'one defect at one line' }]);
    assert.deepEqual(review.plans.verification, [{ id: 'g1', candidateIds: ['RIPPLE-1'] }]);
    assert.deepEqual(review.candidates['RIPPLE-1']?.verdict, { verdict: 'CONFIRMED', evidence: 'line 4 dereferences null', basis: null, runs: [], unconfirmed: null, authorChoice: null });
    assert.deepEqual(review.units.verification, { g1: { answeredBy: worker(21), failures: [] } });
    assert.deepEqual(review.units.deduplication, { deduplication: { answeredBy: worker(20), failures: [] } });
  });

  it('keeps the sweep pool apart, and marks an unverified group on every candidate of it', () => {
    const review = swept().review();
    assert.deepEqual(poolCandidates(review, 'sweep-deduplication').map((candidate) => candidate.id), ['SWEEP-1', 'SWEEP-2']);
    assert.deepEqual(poolCandidates(review, 'deduplication').map((candidate) => candidate.id), ['SCAN-1', 'RIPPLE-1']);
    assert.equal(review.candidates['SWEEP-1']?.unverified, true);
    assert.equal(review.candidates['SWEEP-2']?.unverified, true);
    assert.equal(review.candidates['SWEEP-1']?.verdict, null);
    assert.equal(review.candidates['RIPPLE-1']?.unverified, false);
    assert.deepEqual(review.unverifiedGroups, { verification: {}, 'sweep-verification': { g1: '2 attempts did not complete: failed; failed again' } });
    assert.deepEqual(review.candidates['SWEEP-1']?.located, false);
    assert.equal(review.candidates['SWEEP-1']?.file, null);
  });

  it('answers whether a unit contributed, not whether it has a record', () => {
    const review = found().review();
    assert.equal(isAnswered(review, 'triage', 'SCAN'), true);
    assert.equal(isAnswered(review, 'finders', 'RIPPLE'), true);
    assert.equal(isAnswered(review, 'finders', 'WRAPPERS'), true, 'answered after one failure');
    assert.equal(isAnswered(review, 'finders', 'FOOTGUNS'), false, 'failed twice: a record, no answer');
    assert.equal(isAnswered(review, 'verification', 'g1'), false, 'no record at all');
    assert.equal(isAnswered(review, 'triage', 'RIPPLE'), false, 'a key of another phase');
  });

  it('gives a located candidate its repository location and an unlocated one none, and every candidate its raw location', () => {
    const { candidates } = swept().review();
    // SWEEP-2 matched src/a.ts at line 7; SWEEP-1 named no file of the repository.
    assert.equal(repositoryLocation(candidates['SWEEP-2']!), 'src/a.ts:7');
    assert.equal(rawLocation(candidates['SWEEP-2']!), 'src/a.ts:7');
    assert.equal(repositoryLocation(candidates['SWEEP-1']!), null);
    assert.equal(rawLocation(candidates['SWEEP-1']!), 'C:\\elsewhere\\b.ts:9');
    assert.equal(rawLocation({ rawFile: './src/a.ts', rawLine: 3 }), './src/a.ts:3', 'the raw location is the finder\'s spelling, not the scope path');
    assert.equal(repositoryLocation({ located: true, file: 'src/a.ts', line: null }), null, 'a location missing its line is no repository location, whatever the flag says');
    assert.equal(repositoryLocation({ located: false, file: 'src/a.ts', line: 3 }), null, 'an unlocated candidate has no repository location even with a file and line');
  });

  it('keeps a located candidate on an unchanged file with its canonical path, outside the change', () => {
    const outside = candidate('RIPPLE-1', 'RIPPLE', { file: 'src/caller.ts', line: 12, inScope: false, rawFile: '/repo/src/caller.ts', rawLine: 12 });
    const { candidates } = triaged().start('finders').add('candidates.recorded', { phase: 'finders', key: 'RIPPLE', workerId: worker(2), candidates: [outside], leads: null }).review();
    assert.equal(candidates['RIPPLE-1']!.inScope, false);
    assert.equal(repositoryLocation(candidates['RIPPLE-1']!), 'src/caller.ts:12');
    assert.equal(rawLocation(candidates['RIPPLE-1']!), '/repo/src/caller.ts:12');
  });

  it('lists every unverified group from the plans, with its candidates and reason', () => {
    const review = swept().review();
    assert.deepEqual(unverifiedGroupsOf(review), [{ phase: 'sweep-verification', groupId: 'g1', candidateIds: ['SWEEP-1', 'SWEEP-2'], reason: '2 attempts did not complete: failed; failed again' }]);
    assert.equal(isUnverified(review, 'sweep-verification', 'g1'), true);
    assert.equal(isUnverified(review, 'verification', 'g1'), false, 'the same group id in the other phase is another group');
    assert.deepEqual(unverifiedGroupsOf(verified().review()), []);
    assert.deepEqual(unverifiedGroupsOf(configured().review()), [], 'nothing planned, nothing unverified');
  });

  it('folds the ranking and the report, with every phase completed or degraded', () => {
    const review = reported().review();
    assert.deepEqual(review.ranking, ranking);
    assert.deepEqual(review.report, { report: reference('e', 2048), statistics, patches: [] }, 'version 1 of the report reads as one with no patch');
    assert.deepEqual(Object.values(review.phases).map((phase) => phase.status), ['skipped', 'skipped', 'completed', 'degraded', 'completed', 'completed', 'completed', 'completed', 'degraded', 'completed', 'skipped', 'skipped', 'skipped', 'skipped', 'skipped', 'skipped', 'skipped', 'skipped', 'skipped', 'skipped', 'skipped', 'completed']);
  });

  it('skips the answer pass\'s two phases at every version of the configuration, fix run or not, which only an answer pass opens (R9 of answers)', () => {
    const configuredAt = (version: number, payload: Record<string, unknown>): ReviewState => new History().add('run.created', { worktree: '/w' }).add('scope.captured', scope).add('review.configured', payload, version).review();
    const v3 = { ...configurationV1, fix: false, checks: null, fixes: null, survey: { userRules: 'judge' } };
    const fixing = { fix: true, checks: { timeoutMs: 600_000 }, fixes: { batchSize: 4 } };
    const payloads: [number, Record<string, unknown>][] = [
      [1, configurationV1],
      [2, { ...configurationV1, fix: false, checks: null, fixes: null }],
      [2, { ...configurationV1, ...fixing }],
      [3, v3],
      [3, { ...v3, ...fixing }],
      [4, { ...v3, codex: null }],
      [5, { ...v3, codex: null }],
      [5, { ...v3, ...fixing, codex: null }],
    ];
    for (const [version, payload] of payloads) {
      const review = configuredAt(version, payload);
      for (const phase of answerPhases) assert.deepEqual(review.phases[phase], { status: 'skipped', attempt: 0 }, `${phase} at version ${String(version)}, fix ${String(payload.fix ?? false)}`);
    }
    assert.throws(() => reported().start('answer').fold(), (error: unknown) => error instanceof InvalidHistoryError && /starts phase answer, which this run skips: no answer pass has opened it/.test(error.message));
  });

  // R1, R11 and TD4 of the documentation step.
  describe('the documentation phase', () => {
    const skips = (history: History, reason: string): void => {
      assert.throws(() => history.start('documentation').fold(), (error: unknown) => error instanceof InvalidHistoryError && error.message.includes(`starts phase documentation, which this run skips: ${reason}`));
    };

    it('is pending in a fix run configured at version 7, and skipped in one that only reviews, as a run without the fix pass', () => {
      const fixing = withDocumentationStep(decidedOf(withFixPass(mergeRanked())), null).review();
      assert.equal(fixing.documentationStep, true);
      assert.deepEqual(fixing.phases.documentation, { status: 'pending', attempt: 0 });
      const reading = withDocumentationStep(decidedOf(mergeRanked()), null);
      assert.equal(reading.review().documentationStep, true);
      assert.deepEqual(reading.review().phases.documentation, { status: 'skipped', attempt: 0 });
      skips(reading, 'it was configured without the fix pass');
    });

    it('is skipped in a run configured at version 6 or before, as a run configured before the step existed', () => {
      for (const history of [decidedOf(withFixPass(mergeRanked())), settingsConfigured(true), withFixPass(configured())]) {
        assert.equal(history.review().documentationStep, false);
        assert.deepEqual(history.review().phases.documentation, { status: 'skipped', attempt: 0 });
        skips(history, 'it was configured before the documentation step existed');
      }
      skips(settingsConfigured(false), 'it was configured before the documentation step existed');
    });

    it('stays skipped when a run configured at version 6 continues into the fix pass, and is pending when one at version 7 does', () => {
      const older = readOnlyReported().add('fix.pinned', pin()).review();
      assert.deepEqual(older.phases.documentation, { status: 'skipped', attempt: 0 });
      assert.deepEqual(older.phases.fixes, { status: 'pending', attempt: 0 });
      const newer = withDocumentationStep(readOnlyReported()).add('fix.pinned', pin()).review();
      assert.equal(newer.documentationStep, true);
      assert.deepEqual(newer.phases.documentation, { status: 'pending', attempt: 0 });
    });

    it('starts only after the fixes, and the checks only after it', () => {
      const atBaseline = withDocumentationStep(checksPhase(decidedOf(withFixPass(mergeRanked())), 'baseline-checks'), null);
      assert.throws(() => atBaseline.clone().start('documentation').fold(), /starts phase documentation while phase fixes is pending/);
      const fixed = atBaseline.clone().start('fixes').add('fixes.planned', fixPlan).worker(50, 'fixer fixes:c1-1').add('fix.recorded', fixAnswer(worker(50))).add('tree.revised', fixRevision(worker(50))).add('fixes.replanned', noSecondRound).add('worktree.checked', endCheck('fixes'), 2).finish('fixes');
      assert.throws(() => fixed.clone().start('checks').fold(), /starts phase checks while phase documentation is pending/);
      const documented = fixed.clone().start('documentation').finish('documentation', 'degraded');
      assert.deepEqual(documented.review().phases.documentation, { status: 'degraded', attempt: 1 });
      assert.equal(checksPhase(documented, 'checks').review().phases.checks.status, 'completed');
    });

    it('folds a whole fix run with the step, which records each of its events at the version that names it', () => {
      const review = withDocumentationStep(decidedFixRun()).review();
      assert.deepEqual(review.phases.documentation, { status: 'completed', attempt: 1 });
      assert.deepEqual(review.fix?.documentation?.items.map((item) => item.id), ['search']);
      assert.equal(review.report?.patches.length, 1);
    });
  });

  // R2, R5, R9 and TD6 of runs on the record.
  describe('the cited runs', () => {
    const atBase = (): History => withBaseChecks(withDocumentationStep(decidedOf(verified(), null), null));
    const ripple = (history: History) => history.review().candidates['RIPPLE-1']!.verdict;

    it('are asked of a run configured at version 9, and of none configured before it', () => {
      assert.equal(withCitedRuns(atBase()).review().citedRuns, true);
      for (const history of [atBase(), withDocumentationStep(decidedOf(verified(), null), null), verified()]) assert.equal(history.review().citedRuns, false);
    });

    it('fold a verdict of version 2 with its basis and its runs, and one of version 1 with no basis and no run, each with neither note of version 3', () => {
      const run = verdictRun(3);
      assert.deepEqual(ripple(withCitedRuns(atBase(), { basis: 'ran', runs: [run] })), { verdict: 'CONFIRMED', evidence: 'line 4 dereferences null', basis: 'ran', runs: [run], unconfirmed: null, authorChoice: null });
      assert.deepEqual(ripple(withCitedRuns(atBase())), { verdict: 'CONFIRMED', evidence: 'line 4 dereferences null', basis: 'traced', runs: [], unconfirmed: null, authorChoice: null });
      assert.deepEqual(ripple(atBase()), { verdict: 'CONFIRMED', evidence: 'line 4 dereferences null', basis: null, runs: [], unconfirmed: null, authorChoice: null });
    });

    it('never mix the two answers in one run: version 2 is refused in a run configured before version 9, and version 1 in one configured at it', () => {
      const older = atBase();
      const verdicts = older.events.find((event) => event.kind === 'verdicts.recorded')!;
      older.events[older.events.indexOf(verdicts)] = { ...verdicts, version: 2, payload: { ...(verdicts.payload as object), verdicts: [{ id: 'RIPPLE-1', verdict: 'CONFIRMED', evidence: 'e', basis: 'read', runs: [] }] } };
      assert.throws(() => older.fold(), (error: unknown) => error instanceof InvalidHistoryError && /with their bases and runs, which a run configured before runs on the record does not/.test(error.message));
      const newer = withCitedRuns(atBase());
      const cited = newer.events.find((event) => event.kind === 'verdicts.recorded')!;
      newer.events[newer.events.indexOf(cited)] = { ...cited, version: 1, payload: { ...(cited.payload as object), verdicts: [{ id: 'RIPPLE-1', verdict: 'CONFIRMED', evidence: 'e' }] } };
      assert.throws(() => newer.fold(), (error: unknown) => error instanceof InvalidHistoryError && /without their bases and runs, which its configuration asks for/.test(error.message));
    });

    it('hold a verdict to cite runs exactly when it rests on one, and each run to a place from 1', () => {
      const refused: [string, Record<string, unknown>, RegExp][] = [
        ['a verdict that ran and cites nothing', { basis: 'ran', runs: [] }, /basis ran and 0 runs/],
        ['a verdict that traced and cites a run', { basis: 'traced', runs: [verdictRun()] }, /basis traced and 1 runs/],
        ['a verdict that read and cites a run', { basis: 'read', runs: [verdictRun()] }, /basis read and 1 runs/],
        ['a run at place 0', { basis: 'ran', runs: [verdictRun(0)] }, /before the first place of its record/],
      ];
      for (const [name, change, message] of refused) assert.throws(() => withCitedRuns(atBase(), change).fold(), (error: unknown) => error instanceof InvalidHistoryError && message.test(error.message), name);
      assert.doesNotThrow(() => withCitedRuns(atBase(), { basis: 'ran', runs: [verdictRun(1), verdictRun(7, { probe: null, exitCode: null })] }).fold());
    });
  });

  // R6, R17 of the configuration.
  describe('the settings of version 6', () => {
    it('folds a version 6 configuration with its settings, no fix side yet, and the survey and the decision pending', () => {
      const values = { 'review.base': 'origin/main', 'scope.default': 'branch', 'scope.exclude': ['dist/**'], 'tools.path': ['/w/.venv/bin'] };
      const review = settingsConfigured(false, { values, files: [{ layer: 'repository', path: '.deep-review/config.toml', sha256: 'a'.repeat(64), commit: '1'.repeat(40) }], repository: { state: 'read', commit: '1'.repeat(40), edited: true } }).review();
      assert.deepEqual(review.configuration.settings?.values, values);
      assert.deepEqual(review.configuration.settings?.repository, { state: 'read', commit: '1'.repeat(40), edited: true });
      assert.equal(review.configuration.fixSettings, null);
      assert.equal(review.phases.survey.status, 'pending');
      assert.equal(review.phases.decision.status, 'pending');
    });

    it('reads every earlier version as recording no settings', () => {
      for (const [version, payload] of [[1, configurationV1], [3, { ...configurationV1, fix: false, checks: null, fixes: null, survey: { userRules: 'judge' } }], [5, { ...configurationV1, fix: false, checks: null, fixes: null, survey: { userRules: 'judge' }, codex: null }]] as const) {
        const review = new History().add('run.created', { worktree: '/w' }).add('scope.captured', scope).add('review.configured', payload, version).review();
        assert.equal(review.configuration.settings, null, `version ${String(version)}`);
        assert.equal(review.configuration.fixSettings, null, `version ${String(version)}`);
      }
    });

    const refusals: [string, () => History][] = [
      ['a layer of a setting the version does not record', () => settingsConfigured(false, { layers: { 'report.formats': 'operator' } })],
      ['a layer of an unknown layer', () => settingsConfigured(false, { layers: { 'scope.exclude': 'managed' } })],
      ['a setting of another runtime than the run\'s', () => settingsConfigured(false, { layers: { 'runtimes.codex.strong': 'operator' } })],
      ['a value the version has a field for', () => settingsConfigured(false, { values: { 'review.base': null, 'scope.default': 'auto', 'scope.exclude': [], 'tools.path': [], 'budget.usd': 30 } })],
      ['check settings on a read-only run', () => settingsConfigured(false, { values: { 'review.base': null, 'scope.default': 'auto', 'scope.exclude': [], 'tools.path': [], 'checks.test': 'npm test' } })],
      ['a fix run without its check settings', () => settingsConfigured(true, { values: { 'review.base': null, 'scope.default': 'auto', 'scope.exclude': [], 'tools.path': [] } })],
      ['a skipped repository file with a commit', () => settingsConfigured(false, { repository: { state: 'skipped', commit: '1'.repeat(40), edited: false } })],
      ['a repository file read and not among the files', () => settingsConfigured(false, { files: [{ layer: 'repository', path: '.deep-review/config.toml', sha256: 'a'.repeat(64), commit: '1'.repeat(40) }], repository: { state: 'absent', commit: '1'.repeat(40), edited: false } })],
      ['an operator\'s file read at a commit', () => settingsConfigured(false, { files: [{ layer: 'operator', path: '/h/config.toml', sha256: 'a'.repeat(64), commit: '1'.repeat(40) }] })],
      ['a value not followed of no setting', () => settingsConfigured(false, { notFollowed: [{ name: 'nope', repository: 1, value: 2, layer: 'flag' }] })],
    ];
    for (const [name, build] of refusals) {
      it(`refuses ${name}`, () => {
        assert.throws(() => build().fold(), (error: unknown) => error instanceof InvalidHistoryError && /review\.configured@6\) has a payload its schema rejects/.test(error.message), name);
      });
    }
  });

  it('runs the decision of a run configured at version 5, and skips it at version 4 and earlier, whatever else the run does (R10 of the decision step)', () => {
    const configuredAt = (version: number, payload: Record<string, unknown>): ReviewState => new History().add('run.created', { worktree: '/w' }).add('scope.captured', scope).add('review.configured', payload, version).review();
    const v4 = { ...configurationV1, fix: false, checks: null, fixes: null, survey: { userRules: 'judge' }, codex: null };
    for (const fix of [false, true]) {
      const payload = fix ? { ...v4, fix, checks: { timeoutMs: 600_000 }, fixes: { batchSize: 4 } } : v4;
      const decided = configuredAt(5, payload);
      assert.equal(decided.phases.decision.status, 'pending', `a version 5 run, fix ${String(fix)}`);
      assert.equal(decided.phases.survey.status, 'pending', 'a version 5 run is surveyed');
      assert.equal(decided.decisions, null, 'nothing is decided at configuration');
      assert.deepEqual(decided.configuration, { ...payload, settings: null, fixSettings: null }, 'version 5 records version 4\'s payload, unchanged, and no settings (R17 of the configuration)');
      assert.equal(configuredAt(4, payload).phases.decision.status, 'skipped', `a version 4 run, fix ${String(fix)}`);
    }
    assert.equal(configuredAt(3, { ...configurationV1, fix: false, checks: null, fixes: null, survey: { userRules: 'judge' } }).phases.decision.status, 'skipped');
  });

  it('folds the decisions in the ranking\'s order, answers the decision\'s unit, and completes the phase', () => {
    const review = decidedOf(reported(), [...decisions].reverse()).review();
    assert.deepEqual(review.decisions, decisions.map((decision) => ({ ...decision, settled: [], origin: null, match: null })), 'held in the order the ranking lists the findings, whatever order they were recorded in, and at version 1 with no settled choice, no origin and no match');
    assert.deepEqual(review.phases.decision, { status: 'completed', attempt: 1 });
    assert.deepEqual(review.units.decision, { decision: { answeredBy: worker(45), failures: [] } });
    assert.equal(isAnswered(review, 'decision', 'decision'), true);
  });

  it('keeps a superseded finding\'s link to the finding decided fix that removes it, and an ask\'s question whole', () => {
    const superseded = { ...decisions[1]!, leave: { reason: 'superseded', supersededBy: 'RIPPLE-1' } };
    assert.deepEqual(decidedOf(reported(), [decisions[0]!, superseded]).review().decisions?.[1]?.leave, { reason: 'superseded', supersededBy: 'RIPPLE-1' });
    const asked = askDecision('SWEEP-1', false);
    assert.deepEqual(decidedOf(reported(), [decisions[0]!, asked]).review().decisions?.[1], { ...asked, settled: [], origin: null, match: null });
  });

  it('keeps the choices each decision of version 2 settles, and a decision that settles none with none (R2 of the settled choice)', () => {
    const settled = { for: [], choice: 'guard the null once, in parse', by: 'intent', source: 'the change says parse accepts an empty input' };
    const recorded = [{ ...decisions[0]!, settled: [settled] }, { ...decisions[1]!, settled: [] }];
    const history = new History();
    for (const event of decidedOf(reported()).events) history.add(event.kind, event.kind === 'decisions.recorded' ? { workerId: worker(45), decisions: recorded } : event.payload, event.kind === 'decisions.recorded' ? 2 : event.version);
    assert.deepEqual(history.review().decisions, recorded.map((decision) => ({ ...decision, origin: null, match: null })), 'with no origin and no match, which version 2 does not record');
    assert.deepEqual(history.review().addedLines, []);
  });

  it('records a blocker on a blocked finish and clears it, with the phase\'s failures, on the next start', () => {
    const blocker = { code: 'worker-failed', detail: 'the triage failed twice', action: 'run again' };
    const blocked = configured()
      .start('triage')
      .add('attempt.failed', { phase: 'triage', key: 'SCAN', workerId: worker(1), reason: 'failed' })
      .add('attempt.failed', { phase: 'triage', key: 'SCAN', workerId: worker(2), reason: 'failed' })
      .finish('triage', 'blocked', 1, blocker);
    let review = blocked.review();
    assert.deepEqual(review.blocker, { ...blocker, phase: 'triage' });
    assert.deepEqual(review.phases.triage, { status: 'blocked', attempt: 1 });
    assert.equal(review.units.triage.SCAN?.failures.length, 2);
    review = blocked.start('triage', 2).review();
    assert.equal(review.blocker, null);
    assert.deepEqual(review.phases.triage, { status: 'running', attempt: 2 });
    assert.deepEqual(review.units.triage.SCAN, { answeredBy: null, failures: [] });
    assert.deepEqual(review.limitBlocks, [], 'a block no usage limit caused is not kept');
  });

  it('keeps a block for the provider\'s usage limit once the run resumes past it, which clears its failure and its blocker (R14, R15 of resumable runs)', () => {
    const blocker = { code: 'worker-failed', detail: 'the triage worker for triage:SCAN stopped at the provider\'s usage limit: resets 5pm', action: 'run again' };
    const blocked = configured()
      .start('triage')
      .add('attempt.failed', { phase: 'triage', key: 'SCAN', workerId: worker(1), reason: 'session limit', fault: 'limit' }, 7)
      .finish('triage', 'blocked', 1, blocker);
    assert.deepEqual(blocked.review().limitBlocks, [], 'a block still blocking is the blocker, not a kept one');
    const resumed = blocked.start('triage', 2).review();
    assert.equal(resumed.blocker, null);
    assert.deepEqual(resumed.units.triage.SCAN, { answeredBy: null, failures: [] });
    assert.deepEqual(resumed.limitBlocks, [{ phase: 'triage', attempt: 1, detail: blocker.detail }]);
    const again = blocked
      .add('attempt.failed', { phase: 'triage', key: 'SCAN', workerId: worker(2), reason: 'session limit', fault: 'limit' }, 7)
      .finish('triage', 'blocked', 2, { ...blocker, detail: 'resets 6pm' })
      .start('triage', 3)
      .review();
    assert.deepEqual(again.limitBlocks, [{ phase: 'triage', attempt: 1, detail: blocker.detail }, { phase: 'triage', attempt: 2, detail: 'resets 6pm' }], 'each block is kept, in order');
  });

  it('forgets only the re-entered phase\'s failures, and keeps every other phase\'s and every answer', () => {
    const blocked = configured()
      .start('triage')
      .add('attempt.failed', { phase: 'triage', key: 'SCAN', workerId: worker(1), reason: 'first' })
      .add('candidates.recorded', { phase: 'triage', key: 'SCAN', workerId: worker(2), candidates: [], leads })
      .finish('triage')
      .start('finders')
      .add('attempt.failed', { phase: 'finders', key: 'RIPPLE', workerId: worker(3), reason: 'failed' })
      .add('candidates.recorded', { phase: 'finders', key: 'DESIGN', workerId: worker(4), candidates: [], leads: null })
      .finish('finders', 'blocked', 1, { code: 'budget', detail: 'spent', action: 'raise it' });
    const before = blocked.fold();
    const review = blocked.start('finders', 2).review();
    assert.deepEqual(review.units.finders, { RIPPLE: { answeredBy: null, failures: [] }, DESIGN: { answeredBy: worker(4), failures: [] } });
    assert.deepEqual(review.units.triage, { SCAN: { answeredBy: worker(2), failures: [{ workerId: worker(1), reason: 'first', cause: 'unit' }] } }, 'the triage is not re-entered, so its failure stays');
    assert.equal(before.review!.units.finders.RIPPLE?.failures.length, 1, 'the state before the start is left as it was');
  });

  it('gives a running phase\'s units fresh attempts when a resumed engine re-enters it, keeping their answers and degradations (R5 of resumable runs)', () => {
    const running = triaged()
      .start('finders')
      .add('attempt.failed', { phase: 'finders', key: 'RIPPLE', workerId: worker(2), reason: 'failed' })
      .add('worker.launched', launch(worker(3), 'finder-DESIGN finders:DESIGN'))
      .add('worker.lost', { workerId: worker(3), phase: 'finders', key: 'DESIGN', reason: 'the engine exited while the worker ran' }, 2)
      .add('attempt.failed', { phase: 'finders', key: 'WRAPPERS', workerId: worker(4), reason: 'failed' })
      .add('attempt.failed', { phase: 'finders', key: 'WRAPPERS', workerId: worker(5), reason: 'failed again' })
      .add('angle.failed', { angle: 'WRAPPERS', reason: '2 attempts did not complete' })
      .add('candidates.recorded', { phase: 'finders', key: 'REMOVALS', workerId: worker(6), candidates: [], leads: null });
    const before = running.fold();
    const review = running.add('phase.started', { phase: 'finders', attempt: 2 }).review();
    assert.deepEqual(review.phases.finders, { status: 'running', attempt: 2 });
    assert.deepEqual(review.units.finders.RIPPLE, { answeredBy: null, failures: [] }, 'a failure the stop may have caused costs the unit nothing');
    assert.deepEqual(review.units.finders.DESIGN, { answeredBy: null, failures: [] }, 'a lost worker too');
    assert.deepEqual(review.units.finders.REMOVALS, { answeredBy: worker(6), failures: [] }, 'an answer stays');
    assert.equal(review.anglesNotRun.WRAPPERS, '2 attempts did not complete', 'a degraded unit stays degraded');
    assert.equal(review.units.triage.SCAN?.answeredBy !== null, true, 'the triage is not re-entered');
    assert.equal(before.review!.units.finders.RIPPLE?.failures.length, 1, 'the state before the start is left as it was');
  });

  it('records a drift check with its files', () => {
    const review = configured()
      .add('phase.started', { phase: 'triage', attempt: 1 })
      .add('worktree.checked', { phase: 'triage', attempt: 1, drifted: true, files: [{ path: 'src/a.ts', outcome: 'modified' }] })
      .finish('triage', 'blocked', 1, { code: 'drift', detail: 'src/a.ts modified', action: 'restore it' })
      .review();
    assert.deepEqual(review.checks, [{ phase: 'triage', attempt: 1, moment: 'start', drifted: true, head: null, files: [{ path: 'src/a.ts', outcome: 'modified' }], strays: [] }], 'version 1 of the check reads as one at the start, with no head and no strays');
    assert.equal(review.blocker?.code, 'drift');
  });

  it('keeps the survey\'s own last blocker through a drift or budget block of its phase, and replaces it with the survey\'s next own one', () => {
    const failed = { code: 'worker-failed', detail: 'the surveyor worker for survey:survey failed twice: 2 attempts did not complete: a; b', action: 'run it again' };
    const drift = { code: 'drift', detail: 'src/a.ts modified', action: 'restore it' };
    const budget = { code: 'budget', detail: 'spent 31.00 USD of the 30.00 USD run budget', action: 'raise it' };
    const unavailable = { code: 'check-unavailable', detail: 'the project defines a check this machine cannot run: lint', action: 'install it' };
    const history = surveyConfiguredFix().start('survey')
      .finish('survey', 'blocked', 1, failed)
      .add('phase.started', { phase: 'survey', attempt: 2 }, 3)
      .add('worktree.checked', { phase: 'survey', attempt: 2, moment: 'start', drifted: true, head: { expected: 'a'.repeat(40), actual: 'b'.repeat(40) }, files: [], strays: [] }, 3)
      .finish('survey', 'blocked', 2, drift);
    const drifted = history.review();
    assert.equal(drifted.blocker?.code, 'drift', 'the run is blocked on the drift');
    assert.deepEqual(drifted.survey?.lastBlock, failed, 'the survey still reads as failed');
    const budgeted = history.start('survey', 3).finish('survey', 'blocked', 3, budget).review();
    assert.equal(budgeted.blocker?.code, 'budget');
    assert.deepEqual(budgeted.survey?.lastBlock, failed);
    const answered = history.start('survey', 4).worker(1, 'surveyor survey:survey')
      .add('survey.recorded', surveyAnswer(worker(1), { checks: ['build', 'typecheck', 'test'].map((kind) => surveyedCheck(kind, `make ${kind}`)).concat(surveyedCheck('lint', 'ruff check .', 'ruff')) }))
      .finish('survey', 'blocked', 4, unavailable).review();
    assert.deepEqual(answered.survey?.lastBlock, unavailable, 'the survey\'s own next block replaces it');
  });

  it('loses a worker without a unit when its label named none', () => {
    const state = configured()
      .add('worker.launched', launch(worker(9), 'smoke'))
      .add('worker.lost', { workerId: worker(9), phase: null, key: null, reason: 'engine exited' })
      .fold();
    assert.equal(state.workers[worker(9)]?.status, 'lost');
    assert.deepEqual(state.review?.units, Object.fromEntries(phases.map((phase) => [phase, {}])), 'no unit of any phase has a record');
    const unconfigured = new History().add('run.created', { worktree: '/w' }).add('worker.launched', launch(worker(9), 'smoke')).add('worker.lost', { workerId: worker(9), phase: null, key: null, reason: 'engine exited' }).fold();
    assert.equal(unconfigured.workers[worker(9)]?.status, 'lost');
  });

  it('replaces the limits in force with each limits.changed, and keeps the configuration as pinned', () => {
    const raised = triaged().add('limits.changed', { concurrency: 2, runBudgetUsd: 60 });
    assert.deepEqual(raised.review().limits, { concurrency: 2, runBudgetUsd: 60 });
    assert.deepEqual(raised.review().configuration, configuration);
    const unbudgeted = raised.start('finders').add('limits.changed', { concurrency: 16, runBudgetUsd: null }).review();
    assert.deepEqual(unbudgeted.limits, { concurrency: 16, runBudgetUsd: null }, 'a change mid-phase replaces both, and a null budget is no budget');
    assert.deepEqual(unbudgeted.phases.finders, { status: 'running', attempt: 1 }, 'a change of limits leaves the phases alone');
  });

  it('never changes a state it was handed', () => {
    const history = verified();
    const before = history.fold();
    const snapshot = structuredClone(before);
    history.start('sweep').add('candidates.recorded', { phase: 'sweep', key: 'sweep', workerId: worker(30), candidates: [unlocated('SWEEP-1', 'DESIGN')], leads: null }).fold();
    assert.deepEqual(before, snapshot);
  });

  const invalid: [name: string, build: () => History, message: RegExp][] = [
    ['configuring before the scope', () => new History().add('run.created', { worktree: '/w' }).add('review.configured', configurationV1), /before its scope is captured/],
    ['configuring twice', () => configured().add('review.configured', configurationV1), /configured for review twice/],
    ['a phase event before configuration', () => new History().add('run.created', { worktree: '/w' }).add('scope.captured', scope).add('phase.started', { phase: 'triage', attempt: 1 }), /before review.configured/],
    ['starting a phase at the wrong attempt', () => configured().add('phase.started', { phase: 'triage', attempt: 2 }), /at attempt 2 after attempt 0/],
    ['starting a later phase before the earlier one completed', () => configured().add('phase.started', { phase: 'finders', attempt: 1 }), /while phase triage is pending/],
    ['starting a completed phase again', () => triaged().add('phase.started', { phase: 'triage', attempt: 2 }), /again after it completed/],
    ['finishing a phase that is not running', () => configured().finish('triage'), /while it is pending/],
    ['finishing a phase under another attempt', () => configured().start('triage').finish('triage', 'completed', 2), /attempt 2 while it is at attempt 1/],
    ['a blocked finish without a blocker', () => configured().start('triage').finish('triage', 'blocked'), /a blocker is present exactly when the outcome is blocked/],
    ['a check for a phase that is not running', () => configured().add('worktree.checked', { phase: 'triage', attempt: 1, drifted: false, files: [] }), /while it is pending/],
    ['a drift flag that disagrees with its files', () => configured().start('triage').add('worktree.checked', { phase: 'triage', attempt: 1, drifted: true, files: [] }), /drifted exactly when some file differs/],
    ['candidates for a phase that is not running', () => configured().add('candidates.recorded', { phase: 'triage', key: 'SCAN', workerId: worker(1), candidates: [], leads }), /while it is pending/],
    ['triage candidates without leads', () => configured().start('triage').add('candidates.recorded', { phase: 'triage', key: 'SCAN', workerId: worker(1), candidates: [], leads: null }), /the triage alone returns leads/],
    ['finder candidates with leads', () => triaged().start('finders').add('candidates.recorded', { phase: 'finders', key: 'RIPPLE', workerId: worker(2), candidates: [], leads }), /the triage alone returns leads/],
    ['leads that miss an angle', () => configured().start('triage').add('candidates.recorded', { phase: 'triage', key: 'SCAN', workerId: worker(1), candidates: [], leads: [...leads.slice(1), leads[1]] }), /one lead per finder angle/],
    ['an account of the change on a finder\'s record', () => triaged().start('finders').add('candidates.recorded', { phase: 'finders', key: 'RIPPLE', workerId: worker(2), candidates: [], leads: null, change: changeReading }, 2), /the triage alone gives an account of the change/],
    ['an account of the change on the sweep\'s record', () => verified().start('sweep').add('candidates.recorded', { phase: 'sweep', key: 'sweep', workerId: worker(30), candidates: [], leads: null, change: changeReading }, 2), /the triage alone gives an account of the change/],
    ['a version 2 triage record without its account', () => configured().start('triage').add('candidates.recorded', { phase: 'triage', key: 'SCAN', workerId: worker(1), candidates: [], leads }, 2), /change/],
    ['a version 2 triage record without its leads', () => configured().start('triage').add('candidates.recorded', { phase: 'triage', key: 'SCAN', workerId: worker(1), candidates: [], leads: null, change: null }, 2), /the triage alone returns leads/],
    ['a condition that does not hold but has a sentence', () => configured().start('triage').add('candidates.recorded', { phase: 'triage', key: 'SCAN', workerId: worker(1), candidates: [], leads, change: { ...changeReading, wideEffect: { holds: false, what: 'many callers', files: [] } } }, 2), /a condition that does not hold has no sentence and no files/],
    ['a condition that does not hold but has files', () => configured().start('triage').add('candidates.recorded', { phase: 'triage', key: 'SCAN', workerId: worker(1), candidates: [], leads, change: { ...changeReading, publicInterface: { holds: false, what: null, files: ['src/a.ts'] } } }, 2), /a condition that does not hold has no sentence and no files/],
    ['a reason the change does not state, with sources', () => configured().start('triage').add('candidates.recorded', { phase: 'triage', key: 'SCAN', workerId: worker(1), candidates: [], leads, change: { ...changeReading, why: null } }, 2), /a reason the change does not state has no sources/],
    ['an account with an empty title', () => configured().start('triage').add('candidates.recorded', { phase: 'triage', key: 'SCAN', workerId: worker(1), candidates: [], leads, change: { ...changeReading, title: '' } }, 2), /title/],
    ['an account whose text passes the wide limit', () => configured().start('triage').add('candidates.recorded', { phase: 'triage', key: 'SCAN', workerId: worker(1), candidates: [], leads, change: { ...changeReading, what: 'x'.repeat(2001) } }, 2), /what/],
    ['triage candidates under another key', () => configured().start('triage').add('candidates.recorded', { phase: 'triage', key: 'RIPPLE', workerId: worker(1), candidates: [], leads }), /under unit RIPPLE, not SCAN/],
    ['finder candidates under a key that is not an angle', () => triaged().start('finders').add('candidates.recorded', { phase: 'finders', key: 'SCAN', workerId: worker(2), candidates: [], leads: null }), /not a finder angle/],
    ['a candidate whose id names another angle', () => triaged().start('finders').add('candidates.recorded', { phase: 'finders', key: 'RIPPLE', workerId: worker(2), candidates: [candidate('DESIGN-1', 'RIPPLE')], leads: null }), /whose ids start with RIPPLE-/],
    ['a candidate whose angle is not its unit\'s', () => triaged().start('finders').add('candidates.recorded', { phase: 'finders', key: 'RIPPLE', workerId: worker(2), candidates: [candidate('RIPPLE-1', 'DESIGN')], leads: null }), /with angle DESIGN under unit RIPPLE/],
    ['sweep candidates under another key', () => verified().start('sweep').add('candidates.recorded', { phase: 'sweep', key: 'SWEEP', workerId: worker(30), candidates: [], leads: null }), /records sweep candidates under unit SWEEP, not sweep/],
    ['a sweep candidate whose id is not SWEEP', () => verified().start('sweep').add('candidates.recorded', { phase: 'sweep', key: 'sweep', workerId: worker(30), candidates: [candidate('DESIGN-9', 'DESIGN')], leads: null }), /whose ids start with SWEEP-/],
    ['a unit answered twice', () => triaged().add('candidates.recorded', { phase: 'triage', key: 'SCAN', workerId: worker(2), candidates: [], leads }), /while it is completed/],
    ['a unit answered twice within its phase', () => triaged().start('finders').add('candidates.recorded', { phase: 'finders', key: 'RIPPLE', workerId: worker(2), candidates: [], leads: null }).add('candidates.recorded', { phase: 'finders', key: 'RIPPLE', workerId: worker(3), candidates: [], leads: null }), /already answered/],
    ['a candidate id recorded twice', () => triaged().start('finders').add('candidates.recorded', { phase: 'finders', key: 'RIPPLE', workerId: worker(2), candidates: [candidate('RIPPLE-1', 'RIPPLE'), candidate('RIPPLE-1', 'RIPPLE')], leads: null }), /candidate ids are unique/],
    ['a located candidate without a line', () => configured().start('triage').add('candidates.recorded', { phase: 'triage', key: 'SCAN', workerId: worker(1), candidates: [candidate('SCAN-1', 'SCAN', { line: null })], leads }), /a located candidate has a file and a line/],
    ['an unlocated candidate in the change', () => configured().start('triage').add('candidates.recorded', { phase: 'triage', key: 'SCAN', workerId: worker(1), candidates: [candidate('SCAN-1', 'SCAN', { file: null, line: null, located: false, inScope: true })], leads }), /a candidate in the change is located/],
    ['a candidate in the change on a path the scope does not hold', () => configured().start('triage').add('candidates.recorded', { phase: 'triage', key: 'SCAN', workerId: worker(1), candidates: [candidate('SCAN-1', 'SCAN', { file: 'src/caller.ts' })], leads }), /on src\/caller\.ts as in the change, which the scope does not hold/],
    ['a candidate outside the change on a changed path', () => configured().start('triage').add('candidates.recorded', { phase: 'triage', key: 'SCAN', workerId: worker(1), candidates: [candidate('SCAN-1', 'SCAN', { inScope: false })], leads }), /on src\/a\.ts as outside the change, which the scope holds/],
    ['candidates for an angle that failed', () => finding().add('candidates.recorded', { phase: 'finders', key: 'FOOTGUNS', workerId: worker(6), candidates: [], leads: null }), /after it failed/],
    ['a failure for an answered unit', () => triaged().start('finders').add('candidates.recorded', { phase: 'finders', key: 'RIPPLE', workerId: worker(2), candidates: [], leads: null }).add('attempt.failed', { phase: 'finders', key: 'RIPPLE', workerId: worker(3), reason: 'late' }), /already answered/],
    ['an angle failed twice', () => finding().add('angle.failed', { angle: 'FOOTGUNS', reason: 'again' }), /fails angle FOOTGUNS twice/],
    ['a failure for the environment outside the fixes phase', () => triaged().start('finders').add('attempt.failed', { phase: 'finders', key: 'RIPPLE', workerId: worker(3), reason: 'gone', fault: 'environment' }, 5), /fails finders:RIPPLE for its environment, which only a fixes-phase unit records/],
    ['a lost claims directory blocking a phase other than the fixes', () => triaged().start('finders').add('phase.finished', { phase: 'finders', attempt: 1, outcome: 'blocked', blocker: { code: 'claims-lost', detail: 'gone', action: 'run it again' } }, 5), /blocks phase finders on a lost claims directory, which only the fixes phase has/],
    ['deduplication of a candidate outside its pool', () => found().start('deduplication').add('deduplication.recorded', { phase: 'deduplication', workerId: worker(20), groups: [{ members: ['SCAN-1', 'SWEEP-1'], keep: 'SCAN-1', reason: 'r' }] }), /not in the deduplication pool/],
    ['deduplication grouping a candidate twice', () => found().start('deduplication').add('deduplication.recorded', { phase: 'deduplication', workerId: worker(20), groups: [{ members: ['SCAN-1', 'RIPPLE-1'], keep: 'SCAN-1', reason: 'r' }, { members: ['RIPPLE-1', 'SCAN-1'], keep: 'RIPPLE-1', reason: 'r' }] }), /groups candidate .* twice/],
    ['deduplication keeping a non-member', () => found().start('deduplication').add('deduplication.recorded', { phase: 'deduplication', workerId: worker(20), groups: [{ members: ['SCAN-1', 'RIPPLE-1'], keep: 'SWEEP-1', reason: 'r' }] }), /the kept candidate is a member/],
    ['deduplication recorded twice', () => verified().add('phase.started', { phase: 'deduplication', attempt: 2 }), /again after it completed/],
    ['a plan naming a duplicate', () => found().start('deduplication').add('deduplication.recorded', { phase: 'deduplication', workerId: worker(20), groups: [{ members: ['SCAN-1', 'RIPPLE-1'], keep: 'RIPPLE-1', reason: 'r' }] }).finish('deduplication').start('verification').add('verification.planned', { phase: 'verification', groups: [{ id: 'g1', candidateIds: ['SCAN-1'] }] }), /a duplicate of RIPPLE-1/],
    ['a plan naming a candidate twice', () => found().start('deduplication').add('deduplication.recorded', { phase: 'deduplication', workerId: worker(20), groups: [] }).finish('deduplication').start('verification').add('verification.planned', { phase: 'verification', groups: [{ id: 'g1', candidateIds: ['SCAN-1'] }, { id: 'g2', candidateIds: ['SCAN-1'] }] }), /in two groups/],
    ['a plan with a group id twice', () => found().start('deduplication').add('deduplication.recorded', { phase: 'deduplication', workerId: worker(20), groups: [] }).finish('deduplication').start('verification').add('verification.planned', { phase: 'verification', groups: [{ id: 'g1', candidateIds: ['SCAN-1'] }, { id: 'g1', candidateIds: ['RIPPLE-1'] }] }), /plans group g1 twice/],
    ['a plan recorded twice', () => found().start('deduplication').add('deduplication.recorded', { phase: 'deduplication', workerId: worker(20), groups: [] }).finish('deduplication').start('verification').add('verification.planned', { phase: 'verification', groups: [] }).add('verification.planned', { phase: 'verification', groups: [] }), /plans verification twice/],
    ['verdicts before a plan', () => found().start('deduplication').add('deduplication.recorded', { phase: 'deduplication', workerId: worker(20), groups: [] }).finish('deduplication').start('verification').add('verdicts.recorded', { phase: 'verification', groupId: 'g1', workerId: worker(21), verdicts: [{ id: 'SCAN-1', verdict: 'REFUTED', evidence: 'e' }] }), /before it is planned/],
    ['verdicts for an unplanned group', () => verified().add('phase.started', { phase: 'verification', attempt: 2 }), /again after it completed/],
    ['verdicts for a candidate outside the group', () => found().start('deduplication').add('deduplication.recorded', { phase: 'deduplication', workerId: worker(20), groups: [] }).finish('deduplication').start('verification').add('verification.planned', { phase: 'verification', groups: [{ id: 'g1', candidateIds: ['SCAN-1'] }] }).add('verdicts.recorded', { phase: 'verification', groupId: 'g1', workerId: worker(21), verdicts: [{ id: 'RIPPLE-1', verdict: 'REFUTED', evidence: 'e' }] }), /which holds \[SCAN-1\]/],
    ['verdicts that miss a candidate of the group', () => found().start('deduplication').add('deduplication.recorded', { phase: 'deduplication', workerId: worker(20), groups: [] }).finish('deduplication').start('verification').add('verification.planned', { phase: 'verification', groups: [{ id: 'g1', candidateIds: ['SCAN-1', 'RIPPLE-1'] }] }).add('verdicts.recorded', { phase: 'verification', groupId: 'g1', workerId: worker(21), verdicts: [{ id: 'RIPPLE-1', verdict: 'REFUTED', evidence: 'e' }] }), /which holds \[SCAN-1, RIPPLE-1\]/],
    ['two verdicts for one candidate', () => found().start('deduplication').add('deduplication.recorded', { phase: 'deduplication', workerId: worker(20), groups: [] }).finish('deduplication').start('verification').add('verification.planned', { phase: 'verification', groups: [{ id: 'g1', candidateIds: ['SCAN-1', 'RIPPLE-1'] }] }).add('verdicts.recorded', { phase: 'verification', groupId: 'g1', workerId: worker(21), verdicts: [{ id: 'RIPPLE-1', verdict: 'REFUTED', evidence: 'e' }, { id: 'RIPPLE-1', verdict: 'CONFIRMED', evidence: 'e' }] }), /two verdicts for one candidate/],
    ['verdicts for an unverified group', () => swept().add('phase.started', { phase: 'sweep-verification', attempt: 2 }), /again after it degraded/],
    ['an unverified mark for a group with verdicts', () => found().start('deduplication').add('deduplication.recorded', { phase: 'deduplication', workerId: worker(20), groups: [] }).finish('deduplication').start('verification').add('verification.planned', { phase: 'verification', groups: [{ id: 'g1', candidateIds: ['SCAN-1', 'RIPPLE-1'] }] }).add('verdicts.recorded', { phase: 'verification', groupId: 'g1', workerId: worker(21), verdicts: [{ id: 'SCAN-1', verdict: 'REFUTED', evidence: 'e' }, { id: 'RIPPLE-1', verdict: 'CONFIRMED', evidence: 'e' }] }).add('group.unverified', { phase: 'verification', groupId: 'g1', reason: 'r' }), /already answered/],
    ['a ranking of an unknown candidate', () => swept().start('merge-rank').add('ranking.recorded', { workerId: worker(40), findings: [{ id: 'RIPPLE-9', members: [], severity: 'major', summary: 's', reason: 'r' }] }), /never recorded/],
    ['a ranking naming a candidate twice', () => swept().start('merge-rank').add('ranking.recorded', { workerId: worker(40), findings: [{ id: 'RIPPLE-1', members: ['SWEEP-1'], severity: 'major', summary: 's', reason: 'r' }, { id: 'SWEEP-1', members: [], severity: 'minor', summary: 's', reason: 'r' }] }), /ranks candidate SWEEP-1 twice/],
    ['a ranking recorded twice', () => swept().start('merge-rank').add('ranking.recorded', { workerId: worker(40), findings: ranking }).add('ranking.recorded', { workerId: worker(41), findings: ranking }), /ranking twice/],
    ['a report before its phase', () => swept().add('report.written', { report: reference('e', 2), statistics }), /while it is pending/],
    ['a report written twice', () => reported().add('report.written', { report: reference('e', 2), statistics }), /while it is completed/],
    ['a limits change before configuration', () => new History().add('run.created', { worktree: '/w' }).add('scope.captured', scope).add('limits.changed', { concurrency: 4, runBudgetUsd: 30 }), /has limits.changed before review.configured/],
    ['a limits change after the report', () => reported().add('limits.changed', { concurrency: 4, runBudgetUsd: 60 }), /changes its limits after its report/],
    ['a concurrency outside 1 to 16', () => configured().add('limits.changed', { concurrency: 17, runBudgetUsd: 30 }), /concurrency/],
    ['a run budget of zero', () => configured().add('limits.changed', { concurrency: 4, runBudgetUsd: 0 }), /runBudgetUsd/],
    ['losing a worker never launched', () => configured().add('worker.lost', { workerId: worker(9), phase: null, key: null, reason: 'r' }), /without launching it/],
    ['losing a finished worker', () => configured().add('worker.launched', launch(worker(9), 'x')).add('worker.finished', { workerId: worker(9), outcome: 'failed', exitCode: 1, signal: null, termination: 'exited', startedAt: '2026-09-27T00:00:00.000Z', endedAt: '2026-09-27T00:00:01.000Z', sessionIds: [], usage: null, denials: null, error: 'x', stdout: reference('a'), stderr: reference('b'), finalMessage: null, output: null }).add('worker.lost', { workerId: worker(9), phase: null, key: null, reason: 'r' }), /after it finished/],
    ['losing a worker twice', () => configured().add('worker.launched', launch(worker(9), 'x')).add('worker.lost', { workerId: worker(9), phase: null, key: null, reason: 'r' }).add('worker.lost', { workerId: worker(9), phase: null, key: null, reason: 'r' }), /after it was lost/],
    ['a lost worker naming a phase without a key', () => configured().add('worker.launched', launch(worker(9), 'x')).add('worker.lost', { workerId: worker(9), phase: 'finders', key: null, reason: 'r' }), /both its phase and its unit key, or neither/],
    ['a lost worker with a unit before review is configured', () => new History().add('run.created', { worktree: '/w' }).add('worker.launched', launch(worker(9), 'x')).add('worker.lost', { workerId: worker(9), phase: 'finders', key: 'RIPPLE', reason: 'r' }), /before review.configured/],
    ['starting the decision of a run configured before the decision step', () => mergeRanked().start('decision'), /starts phase decision, which this run skips: it was configured before the decision step existed/],
    ['starting the fix pass of a run configured without it', () => mergeRanked().start('baseline-checks'), /starts phase baseline-checks, which this run skips: it was configured without the fix pass/],
    ['starting the report of a run with the decision step before its decision', () => decidedOf(mergeRanked(), null).start('report'), /starts phase report while phase decision is pending/],
    ['decisions before the decision phase runs', () => decidedOf(mergeRanked(), null).add('decisions.recorded', { workerId: worker(45), decisions }), /for phase decision while it is pending/],
    ['decisions recorded twice', () => decidedOf(mergeRanked(), null).start('decision').add('decisions.recorded', { workerId: worker(45), decisions }).add('decisions.recorded', { workerId: worker(46), decisions }), /records its decisions twice/],
    ['decisions that leave a ranked finding out', () => decidedOf(mergeRanked(), null).start('decision').add('decisions.recorded', { workerId: worker(45), decisions: [decisions[0]] }), /decides \[RIPPLE-1\], which is not every ranked finding \[RIPPLE-1, SWEEP-1\] once/],
    ['decisions for a finding the ranking does not hold', () => decidedOf(mergeRanked(), null).start('decision').add('decisions.recorded', { workerId: worker(45), decisions: [decisions[0], { ...decisions[1], id: 'SWEEP-2' }] }), /decides \[RIPPLE-1, SWEEP-2\]/],
    ['a finding decided twice', () => decidedOf(mergeRanked(), null).start('decision').add('decisions.recorded', { workerId: worker(45), decisions: [decisions[0], decisions[0], decisions[1]] }), /each finding is decided once/],
    ['a finding superseded by one left', () => decidedOf(mergeRanked(), null).start('decision').add('decisions.recorded', { workerId: worker(45), decisions: [{ ...decisions[0], decision: 'leave', fix: null, leave: { reason: 'intended', supersededBy: null } }, { ...decisions[1], leave: { reason: 'superseded', supersededBy: 'RIPPLE-1' } }] }), /superseded by RIPPLE-1, which is not another finding decided fix/],
    ['a finding superseded by itself', () => decidedOf(mergeRanked(), null).start('decision').add('decisions.recorded', { workerId: worker(45), decisions: [decisions[0], { ...decisions[1], leave: { reason: 'superseded', supersededBy: 'SWEEP-1' } }] }), /superseded by SWEEP-1/],
  ];
  for (const [name, build, message] of invalid) {
    it(`refuses ${name}`, () => {
      assert.throws(() => build().fold(), (error: unknown) => error instanceof InvalidHistoryError && message.test(error.message), name);
    });
  }
});
