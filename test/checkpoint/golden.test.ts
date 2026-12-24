import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { Checkpoint } from '../../src/checkpoint/checkpoint.ts';
import { RunClosedError } from '../../src/checkpoint/errors.ts';
import { checkpointIdentity, type CheckpointIdentity } from '../../src/checkpoint/identity.ts';
import { ledgerFileName } from '../../src/checkpoint/ledger.ts';
import type { RunState } from '../../src/checkpoint/fold.ts';
import { originOf } from '../../src/checkpoint/answer-state.ts';
import { demandOf } from '../../src/checkpoint/demand-state.ts';
import { recordedFormOf, recordedResponse, recordsResponses } from '../../src/checkpoint/settings-state.ts';
import { postedReviewOf, recordedMinorOf, recordedPolicyOf } from '../../src/checkpoint/publish-fold.ts';
import { conditionsOf } from '../../src/checkpoint/review-fold.ts';
import { reviewValueOf } from '../../src/checkpoint/value-state.ts';
import { permittedBy, rejectedEntries, relatedTrees, resolvedEntries } from '../../src/checkpoint/related-state.ts';
import type { ArtifactReference } from '../../src/evidence/store.ts';
import { findingsAccepted, frozenWrittenAnswerOf, partNameOf, recordedAnswerOf, shortLanguageFailures } from '../../src/review/explanation.ts';
import { settingOf } from '../../src/config/record.ts';
import { answerPhases, fixPhases } from '../../src/review/vocabulary.ts';

const fixturesRoot = resolve(import.meta.dirname, '../fixtures/checkpoints');
/** Fixture directories are schema-<schema>-<serial>; the serial advances when the registry changes. */
const fixturePattern = /^schema-(\d+)-(\d+)$/;
const fixtures = readdirSync(fixturesRoot)
  .filter((name) => fixturePattern.test(name))
  .sort((a, b) => {
    const [, schemaA, serialA] = fixturePattern.exec(a)!;
    const [, schemaB, serialB] = fixturePattern.exec(b)!;
    return Number(schemaA) - Number(schemaB) || Number(serialA) - Number(serialB);
  });

/** The fixture directory to write after `newest` for a ledger at `schema`: the next serial, at the width `newest` spells it. */
function nextFixtureName(newest: string, schema: number): string {
  const match = fixturePattern.exec(newest);
  assert.ok(match !== null, `${newest} is a fixture directory`);
  const serial = match[2]!;
  return `schema-${String(schema)}-${String(Number(serial) + 1).padStart(serial.length, '0')}`;
}

interface Expected {
  readonly runs: RunState[];
  readonly evidence: ArtifactReference[];
}

/**
 * Hold `actual` to every fact `recorded` holds: each key of a recorded
 * object, at any depth, with the value recorded there, and each array
 * element by element and of the recorded length; a key `actual` has and
 * `recorded` lacks is a field a newer engine added, and is allowed.
 */
function assertHolds(actual: unknown, recorded: unknown, path: string): void {
  if (Array.isArray(recorded)) {
    assert.ok(Array.isArray(actual), `${path} is a list`);
    assert.equal(actual.length, recorded.length, `${path} length`);
    recorded.forEach((value: unknown, index) => assertHolds((actual as unknown[])[index], value, `${path}[${String(index)}]`));
    return;
  }
  if (recorded !== null && typeof recorded === 'object') {
    assert.ok(actual !== null && typeof actual === 'object' && !Array.isArray(actual), `${path} is an object`);
    for (const [key, value] of Object.entries(recorded)) assertHolds((actual as Record<string, unknown>)[key], value, `${path}.${key}`);
    return;
  }
  assert.deepEqual(actual, recorded, path);
}

interface LegacyFailure {
  readonly workerId: string;
  readonly reason: string;
  readonly lost?: boolean;
}

/**
 * The run as recorded, each unit failure an engine recorded before
 * failures had a cause, with only `lost`, in the shape the fold now
 * gives: a lost worker's as `lost`, any other as the unit's, since no
 * fault was recorded before `attempt.failed@5` (R12 of commit series
 * integrity).
 */
function withFailureCauses(recorded: RunState): RunState {
  const review = recorded.review as { readonly units?: Record<string, Record<string, { readonly failures: readonly LegacyFailure[] }>> } | null;
  if (review?.units === undefined) return recorded;
  const cause = ({ lost, ...failure }: LegacyFailure): object => (lost === undefined ? failure : { ...failure, cause: lost ? 'lost' : 'unit' });
  const units = Object.fromEntries(Object.entries(review.units).map(([phase, ofPhase]) => [phase, Object.fromEntries(Object.entries(ofPhase).map(([key, unit]) => [key, { ...unit, failures: unit.failures.map(cause) }]))]));
  return { ...recorded, review: { ...review, units } } as unknown as RunState;
}

/**
 * The run as recorded, its fix state's commits, which an engine recorded
 * before answers as one series or null, in the shape the fold now gives: a
 * list of every series, of that one or none (R8 of answers).
 */
function withCommitSeries(recorded: RunState): RunState {
  const review = recorded.review as { readonly fix?: { readonly commits?: unknown } | null } | null;
  const commits = review?.fix?.commits;
  if (commits === undefined || Array.isArray(commits)) return recorded;
  return { ...recorded, review: { ...review, fix: { ...review!.fix, commits: commits === null ? [] : [commits] } } } as unknown as RunState;
}

/**
 * The run as recorded, each planned check a flag settled, which an engine
 * recorded before the settings with the origin `flag`, in the shape the
 * fold now gives: a setting of the flag layer (R11 of the configuration).
 */
function withSettingOrigins(recorded: RunState): RunState {
  const review = recorded.review as { readonly fix?: { readonly checks?: { readonly planned?: { readonly checks: readonly { readonly origin: string }[] } | null } } | null } | null;
  const planned = review?.fix?.checks?.planned;
  if (planned === undefined || planned === null) return recorded;
  const checks = planned.checks.map((check) => (check.origin === 'flag' ? { ...check, origin: 'setting', layer: 'flag' } : check));
  return { ...recorded, review: { ...review, fix: { ...review!.fix, checks: { ...review!.fix!.checks, planned: { ...planned, checks } } } } } as unknown as RunState;
}

describe('golden checkpoints', () => {
  let sandbox: string;
  const opened: Checkpoint[] = [];
  beforeEach(() => {
    sandbox = mkdtempSync(join(tmpdir(), 'deep-review-golden-'));
  });
  afterEach(() => {
    for (const checkpoint of opened.splice(0)) checkpoint.close();
    rmSync(sandbox, { recursive: true, force: true });
  });

  it('has at least one committed fixture', () => {
    assert.ok(fixtures.length >= 1, 'run `npm run golden` to create the first fixture');
  });

  for (const name of fixtures) {
    it(`opens ${name}, folds every run as recorded, and verifies its evidence`, () => {
      const copy = join(sandbox, name);
      cpSync(join(fixturesRoot, name), copy, { recursive: true });
      const expected = JSON.parse(readFileSync(join(copy, 'expected.json'), 'utf8')) as Expected;
      const checkpoint = Checkpoint.open(copy, { engine: 'golden-test' });
      opened.push(checkpoint);
      const runs = checkpoint.foldRuns();
      if (name === fixtures.at(-1)) assert.deepEqual(runs, expected.runs);
      else {
        // An older fixture was recorded by an engine whose state had fewer
        // fields. Every fact it recorded must still hold, at any depth; new
        // fields may exist beside them.
        assert.equal(runs.length, expected.runs.length);
        for (const [index, recorded] of expected.runs.entries()) {
          const actual: Record<string, unknown> = { ...runs[index] };
          assertHolds(actual, withSettingOrigins(withCommitSeries(withFailureCauses(recorded))), `${name} run ${String(index)}`);
          // A run recorded before workers existed has none (R11 of the runtime adapter).
          if (!('workers' in recorded)) assert.deepEqual(actual.workers, {}, `${name} run ${String(index)} workers`);
          // A run recorded before reviews existed has no review (R10 of the read-only review).
          if (!('review' in recorded)) assert.equal(actual.review, null, `${name} run ${String(index)} review`);
          // A review recorded before the fix pass existed reads as one without it: no fix state, and each phase of the fix pass skipped (TD9 of the fix pass).
          const review = runs[index]!.review;
          if (review !== null && !('fix' in ((recorded as { review?: object | null }).review ?? {}))) {
            assert.equal(review.fix, null, `${name} run ${String(index)} fix`);
            assert.equal(review.configuration.fix, false, `${name} run ${String(index)} configuration.fix`);
            for (const phase of fixPhases) assert.equal(review.phases[phase].status, 'skipped', `${name} run ${String(index)} ${phase}`);
          }
          // A review recorded before the survey existed reads as one that applied the reviewer's own rules and was not surveyed: no survey state, its survey skipped (R12 of the repository survey).
          if (review !== null && !('survey' in ((recorded as { review?: object | null }).review ?? {}))) {
            assert.equal(review.survey, null, `${name} run ${String(index)} survey`);
            assert.deepEqual(review.configuration.survey, { userRules: 'apply' }, `${name} run ${String(index)} configuration.survey`);
            assert.equal(review.phases.survey.status, 'skipped', `${name} run ${String(index)} survey phase`);
          }
          // A review recorded before the decision step existed reads as one that skipped it and decided nothing (R10 of the decision step).
          if (review !== null && !('decisions' in ((recorded as { review?: object | null }).review ?? {}))) {
            assert.equal(review.decisions, null, `${name} run ${String(index)} decisions`);
            assert.equal(review.phases.decision.status, 'skipped', `${name} run ${String(index)} decision phase`);
          }
          // A fix state recorded before claims existed reads as one with none made and none lost (R3 of commit series integrity).
          const recordedFix = (recorded as { review?: { fix?: object | null } | null }).review?.fix ?? null;
          if (review?.fix != null && recordedFix !== null && !('claims' in recordedFix)) {
            assert.deepEqual(review.fix.claims, [], `${name} run ${String(index)} fix.claims`);
            assert.deepEqual(review.fix.lostClaims, [], `${name} run ${String(index)} fix.lostClaims`);
          }
          // A review recorded before answers existed reads as one nobody answered, its answer pass's two phases skipped (R9 of answers).
          if (review !== null && !('answers' in ((recorded as { review?: object | null }).review ?? {}))) {
            assert.deepEqual(review.answers, [], `${name} run ${String(index)} answers`);
            assert.deepEqual(review.answerPasses, [], `${name} run ${String(index)} answerPasses`);
            for (const phase of answerPhases) assert.equal(review.phases[phase].status, 'skipped', `${name} run ${String(index)} ${phase}`);
          }
          // A review recorded before the documentation step existed reads as one without it: its phase skipped and no plan (R11 of the documentation step).
          if (review !== null && !('documentationStep' in ((recorded as { review?: object | null }).review ?? {}))) {
            assert.equal(review.documentationStep, false, `${name} run ${String(index)} documentationStep`);
            assert.equal(review.phases.documentation.status, 'skipped', `${name} run ${String(index)} documentation phase`);
            if (review.fix !== null) assert.equal(review.fix.documentation, null, `${name} run ${String(index)} fix.documentation`);
          }
          // A review recorded before the checks on the base existed reads as one without them: the phase skipped, no run on the base and no comparison with it (R10 of the facts before a merge).
          if (review !== null && !('baseChecksStep' in ((recorded as { review?: object | null }).review ?? {}))) {
            assert.equal(review.baseChecksStep, false, `${name} run ${String(index)} baseChecksStep`);
            assert.equal(review.phases['base-checks'].status, 'skipped', `${name} run ${String(index)} base-checks phase`);
            if (review.fix !== null) {
              assert.deepEqual(review.fix.checks.runs['base-checks'], [], `${name} run ${String(index)} runs on the base`);
              for (const answer of Object.values(review.fix.answers).flatMap((ofPhase) => Object.values(ofPhase))) assert.deepEqual(answer.comparisons, [], `${name} run ${String(index)} ${answer.phase}:${answer.key} comparisons`);
            }
          }
          // A review recorded before runs on the record reads as one without them: no cited runs asked for, each verdict with no basis and no run, and each validation entry citing no run (R9 of runs on the record).
          if (review !== null && !('citedRuns' in ((recorded as { review?: object | null }).review ?? {}))) {
            assert.equal(review.citedRuns, false, `${name} run ${String(index)} citedRuns`);
            for (const candidate of Object.values(review.candidates)) {
              if (candidate.verdict !== null) assert.deepEqual([candidate.verdict.basis, candidate.verdict.runs], [null, []], `${name} run ${String(index)} ${candidate.id} verdict`);
            }
            const entries = Object.values(review.fix?.answers ?? {}).flatMap((ofPhase) => Object.values(ofPhase)).flatMap((answer) => answer.findings.flatMap((finding) => finding.validation));
            for (const entry of entries) assert.deepEqual(entry.runs, [], `${name} run ${String(index)} validation runs`);
          }
          // A run recorded before the review on the pull request reads as one of no pull request, never explained or published, its explanation skipped (R5 of the review on the pull request).
          if (!('publications' in recorded)) {
            assert.deepEqual(actual.publications, [], `${name} run ${String(index)} publications`);
            assert.equal(actual.explanation, null, `${name} run ${String(index)} explanation`);
            if (runs[index]!.scope !== null) assert.equal(runs[index]!.scope!.pullRequest, null, `${name} run ${String(index)} scope.pullRequest`);
            if (review !== null) {
              assert.equal(review.explanationStep, false, `${name} run ${String(index)} explanationStep`);
              assert.equal(review.phases.explanation.status, 'skipped', `${name} run ${String(index)} explanation phase`);
            }
          }
          // A review recorded before the triage's account of the change reads as one whose account is unrecorded (R18 of the brief of a run).
          if (review !== null && !('change' in ((recorded as { review?: object | null }).review ?? {}))) {
            assert.deepEqual(review.change, { kind: 'unrecorded' }, `${name} run ${String(index)} change`);
          }
          // A configuration recorded before the Codex Windows sandbox was pinned reads as unelevated for a Codex run on Windows, the only sandbox the engine used there then, and as none for a Codex run whose worktree is rooted at / or for another runtime (R3 of the Codex sandbox).
          const recordedConfiguration = (recorded as { review?: { configuration?: object } | null }).review?.configuration;
          if (review !== null && recordedConfiguration !== undefined && !('codex' in recordedConfiguration)) {
            const onWindows = !runs[index]!.worktree.startsWith('/');
            assert.deepEqual(review.configuration.codex, review.configuration.runtime === 'codex' && onWindows ? { windowsSandbox: 'unelevated' } : null, `${name} run ${String(index)} configuration.codex`);
          }
          // A review recorded before the related repositories existed reads as one that permitted none: no related state, its phase skipped (R3 and R21 of a review that reads related repositories).
          if (review !== null && !('relatedStep' in ((recorded as { review?: object | null }).review ?? {}))) {
            assert.equal(review.relatedStep, false, `${name} run ${String(index)} relatedStep`);
            assert.equal(review.related, null, `${name} run ${String(index)} related`);
            assert.equal(review.phases.related.status, 'skipped', `${name} run ${String(index)} related phase`);
          }
          // A review recorded before a policy that approves with any worst case reads as one not configured at review.configured@23, whose publications are prepared at version 3 or lower (TD7 of that policy).
          if (review !== null && !('worstCaseLimits' in ((recorded as { review?: object | null }).review ?? {}))) {
            assert.equal(review.worstCaseLimits, false, `${name} run ${String(index)} worstCaseLimits`);
          }
          // A review recorded before the review value of a finding reads as one with no valuer, no facts and no value of a person (R16 of the review value of a finding).
          if (review !== null && !('valueStep' in ((recorded as { review?: object | null }).review ?? {}))) {
            assert.deepEqual([review.valueStep, review.values, review.personValues], [false, null, {}], `${name} run ${String(index)} review value`);
            for (const finding of review.ranking ?? []) assert.equal(reviewValueOf(review, finding.id), null, `${name} run ${String(index)} ${finding.id}`);
          }
        }
      }
      for (const reference of expected.evidence) {
        assert.doesNotThrow(() => checkpoint.evidence.verify(reference));
        assert.equal(checkpoint.evidence.read(reference).length, reference.bytes);
      }
      // The fixture is still writable by this engine: an active run accepts events, a closed one does not.
      const active = expected.runs.find((run) => run.status === 'active');
      const abandoned = expected.runs.find((run) => run.status === 'abandoned');
      assert.ok(active !== undefined && abandoned !== undefined, 'the fixture holds one active and one abandoned run');
      assert.equal(checkpoint.append(active.id, active.lastSequence, [{ kind: 'run.abandoned', version: 1, payload: { reason: 'test' } }]).status, 'abandoned');
      assert.throws(() => checkpoint.append(abandoned.id, abandoned.lastSequence, [{ kind: 'run.abandoned', version: 1, payload: { reason: 'again' } }]), RunClosedError);
    });
  }

  // The run continued into the fix pass, which every fixture from schema-1-10 on holds (R6 of fix pass continuation).
  for (const name of fixtures.filter((fixture) => Number(fixturePattern.exec(fixture)![2]) >= 10)) {
    it(`folds ${name}'s continued run as a fix run, its read-only report beside its second`, () => {
      const copy = join(sandbox, name);
      cpSync(join(fixturesRoot, name), copy, { recursive: true });
      const checkpoint = Checkpoint.open(copy, { engine: 'golden-test' });
      opened.push(checkpoint);
      const run = checkpoint.foldRuns().find((candidate) => candidate.worktree === '/fixture/continued');
      assert.ok(run?.review !== null && run?.review !== undefined, 'the fixture holds the continued run');
      const { review } = run;
      assert.equal(review.configuration.fix, true, 'the configuration folds as a fix run\'s');
      assert.deepEqual(review.configuration.checks, { timeoutMs: 1_200_000 }, 'with the timeout the pin carries');
      assert.deepEqual(review.configuration.fixes, { batchSize: 4 });
      assert.ok(review.continuedFrom !== null, 'the read-only report is kept');
      assert.deepEqual(review.continuedFrom.report.patches, [], 'the read-only report has no patch');
      assert.notDeepEqual(review.continuedFrom.report.report, review.report?.report, 'the second report is another artifact');
      assert.deepEqual(review.phases.survey, { status: 'completed', attempt: 2 }, 'the survey asked again for the checks');
      assert.equal(review.survey?.answers.length, 2);
      assert.deepEqual(review.survey?.answers[1]?.conventions, review.survey?.answers[0]?.conventions, 'the conventions stand');
      assert.deepEqual(review.phases.report, { status: 'completed', attempt: 2 });
      assert.equal(review.report?.patches.length, 1, 'the second report has the fixer\'s patch');
      assert.equal(review.fix?.revisions.length, 1);
      assert.equal(review.limits.runBudgetUsd, 80, 'the budget raised after the pin is in force');
    });
  }

  // The answered run, which every fixture from schema-1-11 on holds (R9 of answers).
  for (const name of fixtures.filter((fixture) => Number(fixturePattern.exec(fixture)![2]) >= 11)) {
    it(`folds ${name}'s answered run: the answer, the pass, the report before it beside the second, and two series of commits`, () => {
      const copy = join(sandbox, name);
      cpSync(join(fixturesRoot, name), copy, { recursive: true });
      const checkpoint = Checkpoint.open(copy, { engine: 'golden-test' });
      opened.push(checkpoint);
      const run = checkpoint.foldRuns().find((candidate) => candidate.worktree === '/fixture/answered');
      assert.ok(run?.review !== null && run?.review !== undefined && run.review.fix !== null, 'the fixture holds the answered fix run');
      const { review } = run;
      const fix = review.fix!;
      assert.deepEqual(review.answers.map((answer) => [answer.id, answer.answer, answer.appliedBy]), [['DESIGN-1', { kind: 'option', option: 1 }, { phase: 'answer', key: 'pass-1' }]]);
      assert.equal(review.answerPasses.length, 1);
      assert.deepEqual(review.answerPasses[0]!.ids, ['DESIGN-1']);
      assert.equal(review.answerPasses[0]!.reportBefore.patches.length, 1, 'the report before the pass had the fix\'s patch alone');
      assert.notDeepEqual(review.answerPasses[0]!.reportBefore.report, review.report?.report, 'the second report is another artifact');
      assert.equal(review.report?.patches.length, 2, 'the second report has the pass\'s patch too');
      for (const phase of ['answer', 'answer-checks', 'report'] as const) assert.equal(review.phases[phase].status, 'completed', phase);
      assert.deepEqual(review.phases.report, { status: 'completed', attempt: 2 });
      assert.deepEqual(fix.revisions.map((revision) => revision.phase), ['fixes', 'answer']);
      assert.equal(fix.checks.runs['answer-checks'].length, 2);
      assert.deepEqual(fix.commits.map((series) => series.commits.map((commit) => commit.revision)), [['change', 0], [1]]);
      assert.equal(fix.commits[1]!.from, fix.commits[0]!.to, 'the later series stands on the first one\'s last commit');
    });
  }

  // Every run of a fixture before schema-1-12 was recorded before the settings: it reads as a run whose values came from the defaults and its flags, whose scope left nothing out (R17 of the configuration).
  for (const name of fixtures.filter((fixture) => Number(fixturePattern.exec(fixture)![2]) < 12)) {
    it(`reads ${name}'s runs as recorded before the settings`, () => {
      const copy = join(sandbox, name);
      cpSync(join(fixturesRoot, name), copy, { recursive: true });
      const checkpoint = Checkpoint.open(copy, { engine: 'golden-test' });
      opened.push(checkpoint);
      for (const run of checkpoint.foldRuns()) {
        if (run.scope !== null) {
          assert.deepEqual(run.scope.request.exclude, [], run.worktree);
          assert.deepEqual(run.scope.excluded, { paths: [], count: 0 }, run.worktree);
        }
        if (run.review !== null) {
          assert.equal(run.review.configuration.settings, null, run.worktree);
          assert.equal(run.review.configuration.fixSettings, null, run.worktree);
        }
      }
    });
  }

  // The runs configured from the settings, which every fixture from schema-1-12 on holds (R6, R10, R11 of the configuration).
  for (const name of fixtures.filter((fixture) => Number(fixturePattern.exec(fixture)![2]) >= 12)) {
    it(`folds ${name}'s runs configured from the settings: the paths left out, the layers, the settings' checks and the fix side`, () => {
      const copy = join(sandbox, name);
      cpSync(join(fixturesRoot, name), copy, { recursive: true });
      const checkpoint = Checkpoint.open(copy, { engine: 'golden-test' });
      opened.push(checkpoint);
      const runs = checkpoint.foldRuns();
      const settled = runs.find((candidate) => candidate.worktree === '/fixture/settled');
      assert.ok(settled?.review?.configuration.settings !== null && settled?.review?.configuration.settings !== undefined, 'the fixture holds the run configured from the settings');
      assert.deepEqual(settled.scope?.request.exclude, ['dist/**']);
      assert.deepEqual(settled.scope?.excluded, { paths: ['dist/changed.js'], count: 1 });
      const { settings } = settled.review.configuration;
      assert.equal(settings.layers['scope.exclude'], 'repository');
      assert.deepEqual(settings.notFollowed.map((entry) => [entry.name, entry.layer]), [['checks.test', 'clone']]);
      assert.deepEqual(settled.review.fix?.checks.planned?.checks.map((check) => [check.kind, check.origin, check.layer]), [['build', 'survey', null], ['typecheck', 'none', null], ['lint', 'setting', 'repository'], ['test', 'setting', 'clone']]);
      const repinned = runs.find((candidate) => candidate.worktree === '/fixture/repinned');
      assert.ok(repinned?.review !== null && repinned?.review !== undefined, 'the fixture holds the run continued by a version 2 pin');
      assert.equal(repinned.review.configuration.fix, true);
      assert.deepEqual(repinned.review.configuration.fixSettings?.values['tools.path'], ['/fixture/repinned/.venv/bin']);
      assert.ok(repinned.review.fix?.checks.planned?.checks.every((check) => check.origin === 'setting'), 'the settings planned every check with the pin');
      assert.deepEqual(repinned.review.phases.survey, { status: 'completed', attempt: 1 }, 'the survey is not asked again');
    });
  }

  // The triage's account of the change, which the resumed run of every fixture from schema-1-14 on records (R3 of the brief of a run); the documented run of every fixture from schema-1-15 on, the compared run of every fixture from schema-1-16 on, the cited run of every fixture from schema-1-17 on, the run of a pull request of every fixture from schema-1-18 on, the run whose review reads as a report of every fixture from schema-1-19 on, and the run whose decisions settle choices of every fixture from schema-1-20 on, record that its triage gave none; the run whose review opens with the core of the change, of every fixture from schema-1-21 on, the run whose writer writes the review, of every fixture from schema-1-22 on, and the runs that assess the risk of their change, of every fixture from schema-1-23 on, record an account their own tests hold; every other run's triage recorded version 1.
  for (const name of fixtures.filter((fixture) => Number(fixturePattern.exec(fixture)![2]) >= 14)) {
    it(`folds ${name}'s triage account of the change, and every older triage's as unrecorded`, () => {
      const copy = join(sandbox, name);
      cpSync(join(fixturesRoot, name), copy, { recursive: true });
      const checkpoint = Checkpoint.open(copy, { engine: 'golden-test' });
      opened.push(checkpoint);
      const runs = checkpoint.foldRuns();
      const resumed = runs.find((candidate) => candidate.worktree === '/fixture/resumed');
      assert.ok(resumed?.review !== null && resumed?.review !== undefined, 'the fixture holds the resumed run');
      const { change } = resumed.review;
      assert.equal(change.kind, 'given');
      assert.equal(change.kind === 'given' ? change.reading.title : null, 'Accept an empty input');
      assert.equal(conditionsOf(resumed.review)?.publicInterface.holds, true);
      const gaveNone = runs.filter((candidate) => ['/fixture/documented', '/fixture/compared', '/fixture/cited', '/fixture/pull-request', '/fixture/report-form', '/fixture/settled-choice'].includes(candidate.worktree));
      for (const run of gaveNone) assert.deepEqual(run.review?.change, { kind: 'none' }, run.worktree);
      for (const run of runs.filter((candidate) => candidate !== resumed && candidate.worktree !== '/fixture/core-form' && candidate.worktree !== '/fixture/written-form' && !candidate.review?.assessmentStep && !gaveNone.includes(candidate) && candidate.review !== null && candidate.review.leads !== null)) {
        assert.deepEqual(run.review!.change, { kind: 'unrecorded' }, run.worktree);
      }
    });
  }

  // The run with the documentation step, which every fixture from schema-1-15 on holds (R1, R2, R5 of the documentation step).
  for (const name of fixtures.filter((fixture) => Number(fixturePattern.exec(fixture)![2]) >= 15)) {
    it(`folds ${name}'s documented run: the step's plan of its document and the search, its answer and its revision, after the fixes and before their checks`, () => {
      const copy = join(sandbox, name);
      cpSync(join(fixturesRoot, name), copy, { recursive: true });
      const checkpoint = Checkpoint.open(copy, { engine: 'golden-test' });
      opened.push(checkpoint);
      const documented = checkpoint.foldRuns().find((candidate) => candidate.worktree === '/fixture/documented')?.review;
      assert.ok(documented !== null && documented !== undefined && documented.fix !== null, 'the fixture holds the documented run');
      assert.equal(documented.documentationStep, true);
      assert.deepEqual(documented.phases.documentation, { status: 'completed', attempt: 1 });
      assert.deepEqual(documented.fix.documentation?.items.map((item) => [item.id, item.path, item.drift.length]), [['doc-1', 'docs/testing.md', 2], ['search', null, 0]]);
      assert.deepEqual(documented.fix.answers.documentation.documentation?.findings.map((finding) => [finding.id, finding.status]), [['doc-1', 'applied'], ['search', 'already-applied']]);
      assert.deepEqual(documented.fix.revisions.map((revision) => [revision.phase, revision.change.findings]), [['fixes', ['SCAN-1']], ['documentation', ['doc-1']]]);
      assert.equal(documented.report?.patches.length, 2);
    });
  }

  // The run with the checks on the base, which every fixture from schema-1-16 on holds (R1, R2, R10 of the facts before a merge).
  for (const name of fixtures.filter((fixture) => Number(fixturePattern.exec(fixture)![2]) >= 16)) {
    it(`folds ${name}'s compared run: a build and the typecheck on the base, after the checks after the fixes and before the repair, whose answer reads the typecheck's failures as the base's`, () => {
      const copy = join(sandbox, name);
      cpSync(join(fixturesRoot, name), copy, { recursive: true });
      const checkpoint = Checkpoint.open(copy, { engine: 'golden-test' });
      opened.push(checkpoint);
      const runs = checkpoint.foldRuns();
      const compared = runs.find((candidate) => candidate.worktree === '/fixture/compared')?.review;
      assert.ok(compared !== null && compared !== undefined && compared.fix !== null, 'the fixture holds the compared run');
      assert.equal(compared.baseChecksStep, true);
      assert.deepEqual(compared.phases['base-checks'], { status: 'completed', attempt: 1 });
      assert.deepEqual(compared.fix.checks.runs['base-checks'].map((run) => [run.kind, run.outcome]), [['build', 'passed'], ['typecheck', 'failed']]);
      assert.deepEqual(compared.fix.answers.repair.repair?.comparisons.map((comparison) => [comparison.kind, comparison.reading]), [['typecheck', 'same']]);
      assert.deepEqual(compared.fix.answers.fixes['c1-1']?.comparisons, [], 'only the repair compares');
      assert.ok(compared.report?.statistics.phases.some((row) => row.phase === 'base-checks'), 'the report has the row of the checks on the base');
      const documented = runs.find((candidate) => candidate.worktree === '/fixture/documented')?.review;
      assert.equal(documented?.baseChecksStep, false, 'a run configured at version 7 has no checks on the base');
      assert.equal(documented?.phases['base-checks'].status, 'skipped');
    });
  }

  // The run with runs on the record, which every fixture from schema-1-17 on holds (R5, R7, R9 of runs on the record).
  for (const name of fixtures.filter((fixture) => Number(fixturePattern.exec(fixture)![2]) >= 17)) {
    it(`folds ${name}'s cited run: a verdict that rests on a run with its probe frozen, and a validation with one run found and one not`, () => {
      const copy = join(sandbox, name);
      cpSync(join(fixturesRoot, name), copy, { recursive: true });
      const checkpoint = Checkpoint.open(copy, { engine: 'golden-test' });
      opened.push(checkpoint);
      const runs = checkpoint.foldRuns();
      const cited = runs.find((candidate) => candidate.worktree === '/fixture/cited')?.review;
      assert.ok(cited !== null && cited !== undefined && cited.fix !== null, 'the fixture holds the cited run');
      assert.equal(cited.citedRuns, true);
      const verdict = cited.candidates['SCAN-1']?.verdict;
      assert.equal(verdict?.basis, 'ran');
      assert.deepEqual(verdict?.runs.map((run) => [run.command, run.at, run.exitCode, run.probe?.name]), [['node probe-1.mjs', 2, 0, 'probe-1.mjs']]);
      assert.match(checkpoint.evidence.read(verdict!.runs[0]!.probe!.blob).toString('utf8'), /changed\("keep"\)/, 'the probe is frozen in the evidence store');
      const entry = cited.fix.answers.fixes['c1-1']?.findings[0]?.validation[0];
      assert.deepEqual(entry?.runs.map((run) => [run.command, run.found]), [['node probe-1.mjs', { at: 5, exitCode: 0 }], ['npm test -- test/changed.test.ts', null]]);
      const compared = runs.find((candidate) => candidate.worktree === '/fixture/compared')?.review;
      assert.equal(compared?.citedRuns, false, 'a run configured at version 8 cites no run');
      assert.equal(compared?.candidates['SCAN-1']?.verdict?.basis, null);
    });
  }

  // The read-only run of a pull request, which every fixture from schema-1-18 on holds (R3, R13, R18, TD8 of the review on the pull request).
  for (const name of fixtures.filter((fixture) => Number(fixturePattern.exec(fixture)![2]) >= 18)) {
    it(`folds ${name}'s run of a pull request: its capture, its explanation after a failed and a lost writer, and a publication dropped then one posted`, () => {
      const copy = join(sandbox, name);
      cpSync(join(fixturesRoot, name), copy, { recursive: true });
      const checkpoint = Checkpoint.open(copy, { engine: 'golden-test' });
      opened.push(checkpoint);
      const run = checkpoint.foldRuns().find((candidate) => candidate.worktree === '/fixture/pull-request');
      assert.ok(run?.review !== null && run?.review !== undefined && run.scope !== null, 'the fixture holds the run of a pull request');
      const { review, scope } = run;
      assert.deepEqual([scope.mode, scope.request.range, scope.request.pullRequest], ['range', { from: scope.base, to: 'HEAD', mergeBase: false }, { number: 42, repository: null }]);
      assert.equal(scope.pullRequest?.url, 'https://github.com/fixture/changed/pull/42');
      assert.match(checkpoint.evidence.read(scope.pullRequest!.body!).toString('utf8'), /An empty input crashed changed\(\)/, 'the body is frozen in the evidence store');
      assert.equal(review.explanationStep, true);
      assert.equal(review.configuration.fix, false);
      assert.equal((review.configuration.settings?.values as Record<string, unknown> | undefined)?.['review.language'], 'ko', 'the language the repository\'s file gave');
      assert.deepEqual(review.phases.explanation, { status: 'completed', attempt: 2 });
      assert.equal(review.units.explanation.explanation?.answeredBy, run.explanation?.workerId);
      assert.deepEqual([run.explanation?.dropped.map((part) => part.part), run.explanation?.unexplained], [['finding'], ['DESIGN-1']]);
      assert.ok(review.report?.statistics.phases.some((row) => row.phase === 'explanation'), 'the report has the row of the explanation');
      assert.deepEqual(run.publications.map((publication) => publication.status), ['dropped', 'posted']);
      const [dropped, posted] = run.publications;
      assert.ok(dropped?.status === 'dropped' && dropped.dropped.reason === 'refused' && dropped.dropped.status === 422);
      assert.ok(posted?.status === 'posted');
      assert.deepEqual(posted.posted.comments.map((comment) => comment.finding), ['SCAN-1']);
      assert.equal(posted.prepared.marker, `deep-review publication ${run.id} 2`);
    });
  }

  // The run whose review reads as a report, which every fixture from schema-1-19 on holds (R7, R9, TD1, TD2 of the review that reads as a report).
  for (const name of fixtures.filter((fixture) => Number(fixturePattern.exec(fixture)![2]) >= 19)) {
    it(`folds ${name}'s run whose review reads as a report: verdicts with what keeps them from CONFIRMED and the choice left to the author, and an explanation at version 2`, () => {
      const copy = join(sandbox, name);
      cpSync(join(fixturesRoot, name), copy, { recursive: true });
      const checkpoint = Checkpoint.open(copy, { engine: 'golden-test' });
      opened.push(checkpoint);
      const runs = checkpoint.foldRuns();
      const run = runs.find((candidate) => candidate.worktree === '/fixture/report-form');
      assert.ok(run?.review !== null && run?.review !== undefined, 'the fixture holds the run whose review reads as a report');
      const { review } = run;
      assert.equal(review.reportForm, true);
      assert.equal(review.explanationStep, true);
      const design = review.candidates['DESIGN-1']?.verdict;
      assert.deepEqual([design?.verdict, design?.unconfirmed?.kind, design?.authorChoice], ['PLAUSIBLE', 'choice', 'export the helper for callers, or keep it private to the module']);
      assert.deepEqual(['SCAN-1', 'SCAN-2'].map((id) => [review.candidates[id]?.verdict?.verdict, review.candidates[id]?.verdict?.unconfirmed, review.candidates[id]?.verdict?.authorChoice]), [['CONFIRMED', null, null], ['REFUTED', null, null]]);
      assert.deepEqual([run.explanation?.version, run.explanation?.dropped.map((part) => part.part)], [2, ['refuted']]);
      const answer = recordedAnswerOf(run.explanation!, checkpoint.evidence, review);
      assert.deepEqual([answer?.core, answer?.left, answer?.refuted, answer?.areas?.map((area) => area.findings)], [null, null, null, [['SCAN-1']]], 'the frozen answer of version 2 reads into the one shape');
      assert.deepEqual(answer?.findings.map((finding) => (finding.unexplained ? null : [finding.id, finding.kind])), [['SCAN-1', null], ['DESIGN-1', 'code']]);
      assert.deepEqual(review.phases.explanation, { status: 'degraded', attempt: 1 });
      const older = runs.find((candidate) => candidate.worktree === '/fixture/pull-request');
      assert.equal(older?.review?.reportForm, false, 'a run configured at version 10 keeps its answers');
      assert.equal(older?.explanation?.version, 1);
      assert.deepEqual([older?.review?.candidates['DESIGN-1']?.verdict?.unconfirmed, older?.review?.candidates['DESIGN-1']?.verdict?.authorChoice], [null, null], 'its PLAUSIBLE verdict has neither note');
    });
  }

  // The run whose decider settles the choices its verifiers named, which every fixture from schema-1-20 on holds (R2, R3, TD1, PD9 of the settled choice).
  for (const name of fixtures.filter((fixture) => Number(fixturePattern.exec(fixture)![2]) >= 20)) {
    it(`folds ${name}'s run whose decisions settle the choices its verifiers named, at version 2, and every older run's decisions with none`, () => {
      const copy = join(sandbox, name);
      cpSync(join(fixturesRoot, name), copy, { recursive: true });
      const checkpoint = Checkpoint.open(copy, { engine: 'golden-test' });
      opened.push(checkpoint);
      const runs = checkpoint.foldRuns();
      const run = runs.find((candidate) => candidate.worktree === '/fixture/settled-choice');
      assert.ok(run?.review !== null && run?.review !== undefined, 'the fixture holds the run whose decisions settle choices');
      const decided = (run.review.decisions ?? []).map((decision) => [decision.id, decision.decision, decision.leave?.reason ?? null, decision.settled.map((entry) => [entry.for, entry.by])]);
      assert.deepEqual(decided, [
        ['SCAN-1', 'fix', null, [[['SCAN-1'], 'intent'], [['SCAN-3'], 'scope']]],
        ['SCAN-2', 'leave', 'intended', [[['SCAN-2'], 'contract']]],
        ['DESIGN-1', 'leave', 'settled', [[['DESIGN-1'], 'shape']]],
        ['DUPLICATION-1', 'leave', 'outside-change-not-regression', []],
      ]);
      assert.deepEqual(run.review.ranking?.[0]?.members, ['SCAN-3'], 'the fix settles the choices of a finding that merges two candidates');
      assert.notEqual(run.review.candidates['SCAN-1']?.verdict?.authorChoice, run.review.candidates['SCAN-3']?.verdict?.authorChoice, 'whose verifiers named different choices');
      assert.ok(Object.values(run.review.candidates).every((candidate) => candidate.verdict?.authorChoice !== null), 'each verifier named a choice for the author');
      const older = runs.find((candidate) => candidate.worktree === '/fixture/report-form');
      assert.deepEqual(older?.review?.decisions?.map((decision) => decision.settled), [[], []], 'a run decided at version 1 settles no choice');
    });
  }

  // The run whose review opens with the core of the change, which every fixture from schema-1-21 on holds (TD1, TD2 of the core of the change on the pull request).
  for (const name of fixtures.filter((fixture) => Number(fixturePattern.exec(fixture)![2]) >= 21)) {
    it(`folds ${name}'s run whose review opens with the core of the change: its triage's two conditions, and an explanation at version 3 that keeps the core and drops the conditions`, () => {
      const copy = join(sandbox, name);
      cpSync(join(fixturesRoot, name), copy, { recursive: true });
      const checkpoint = Checkpoint.open(copy, { engine: 'golden-test' });
      opened.push(checkpoint);
      const runs = checkpoint.foldRuns();
      const run = runs.find((candidate) => candidate.worktree === '/fixture/core-form');
      assert.ok(run?.review !== null && run?.review !== undefined, 'the fixture holds the run whose review opens with the core of the change');
      const { review } = run;
      assert.deepEqual([review.coreForm, review.reportForm, review.explanationStep], [true, true, true]);
      const judged = conditionsOf(review);
      assert.deepEqual([judged?.judge, judged?.publicInterface.holds, judged?.wideEffect.holds], ['triage', true, true]);
      assert.deepEqual([run.explanation?.version, run.explanation?.dropped.map((part) => part.part)], [3, ['conditions']]);
      const answer = recordedAnswerOf(run.explanation!, checkpoint.evidence, review);
      assert.deepEqual([answer?.core?.title, answer?.core?.whyFrom, answer?.conditions, answer?.notExamined], ['changed() accepts an empty input', ['222222222222', 'src/changed.ts'], null, null], 'the frozen answer of version 3 reads into the one shape');
      const fix = answer?.findings.find((finding) => finding.id === 'SCAN-1');
      assert.deepEqual(fix?.unexplained === false ? [fix.action, fix.fix, fix.ask] : null, ['deep-review would guard the null before changed() reads it.', null, null], 'a fix takes its action from the conclusion');
      assert.deepEqual(review.phases.explanation, { status: 'degraded', attempt: 1 });
      for (const worktree of ['/fixture/report-form', '/fixture/pull-request']) assert.equal(runs.find((candidate) => candidate.worktree === worktree)?.review?.coreForm, false, `${worktree}, configured before version 12, keeps its answers`);
    });
  }

  // The run whose writer writes every sentence of the review, which every fixture from schema-1-22 on holds (TD1, TD2 of the review in the writer's words).
  for (const name of fixtures.filter((fixture) => Number(fixturePattern.exec(fixture)![2]) >= 22)) {
    it(`folds ${name}'s run whose writer writes the review: an explanation at version 4 that keeps the fix, the question and the finding left as is, and drops what the review did not examine`, () => {
      const copy = join(sandbox, name);
      cpSync(join(fixturesRoot, name), copy, { recursive: true });
      const checkpoint = Checkpoint.open(copy, { engine: 'golden-test' });
      opened.push(checkpoint);
      const runs = checkpoint.foldRuns();
      const run = runs.find((candidate) => candidate.worktree === '/fixture/written-form');
      assert.ok(run?.review !== null && run?.review !== undefined, 'the fixture holds the run whose writer writes the review');
      const { review } = run;
      assert.deepEqual([review.writtenForm, review.coreForm, review.reportForm, review.explanationStep], [true, true, true, true]);
      assert.deepEqual([run.explanation?.version, run.explanation?.dropped.map((part) => part.part)], [4, ['not-examined']]);
      const answer = recordedAnswerOf(run.explanation!, checkpoint.evidence, review);
      assert.deepEqual(answer, frozenWrittenAnswerOf(run.explanation!, checkpoint.evidence), 'an answer of version 4 is the one shape');
      assert.deepEqual(answer?.findings.map((finding) => (finding.unexplained ? null : [finding.id, finding.fix === null ? null : 'fix', finding.ask?.options.length ?? null])), [['SCAN-1', 'fix', null], ['SCAN-3', null, 2]], 'the frozen answer reads as version 4');
      assert.deepEqual([answer?.left?.map((line) => line.id), answer?.notExamined, answer?.summary?.startsWith('The review found')], [['SCAN-2'], null, true]);
      assert.deepEqual(review.phases.explanation, { status: 'degraded', attempt: 1 });
      for (const worktree of ['/fixture/core-form', '/fixture/report-form', '/fixture/pull-request']) assert.equal(runs.find((candidate) => candidate.worktree === worktree)?.review?.writtenForm, false, `${worktree}, configured before version 13, keeps its answers`);
    });
  }

  // The runs that assess the risk of their change, which every fixture from schema-1-23 on holds (R9, R12, R13, TD2 of the risk of a change).
  for (const name of fixtures.filter((fixture) => Number(fixturePattern.exec(fixture)![2]) >= 23)) {
    it(`folds ${name}'s three runs that assess the risk of their change: a recorded assessment with a person's grade, one with the writer's part at version 5, and one whose assessment failed`, () => {
      const copy = join(sandbox, name);
      cpSync(join(fixturesRoot, name), copy, { recursive: true });
      const checkpoint = Checkpoint.open(copy, { engine: 'golden-test' });
      opened.push(checkpoint);
      const runs = checkpoint.foldRuns();
      const reviewOf = (worktree: string) => {
        const run = runs.find((candidate) => candidate.worktree === worktree);
        assert.ok(run?.review !== null && run?.review !== undefined, `the fixture holds ${worktree}`);
        return { run, review: run.review };
      };
      const graded = reviewOf('/fixture/assessed').review;
      assert.deepEqual([graded.assessmentStep, graded.explanationStep, graded.phases.finders.status], [true, false, 'completed']);
      const assessment = graded.assessment?.kind === 'recorded' ? graded.assessment.assessment : null;
      assert.deepEqual([assessment?.grade, assessment?.worstCase, assessment?.reasons.length, assessment?.unconfirmed.length], ['medium', 'high', 2, 1]);
      assert.deepEqual([graded.personGrade?.grade, graded.personGrade?.note], ['high', 'the readers of changed() are in another repository']);
      assert.deepEqual([conditionsOf(graded)?.judge, conditionsOf(graded)?.publicInterface.holds], ['assessor', true]);
      assert.equal(graded.change.kind === 'given' && 'publicInterface' in graded.change.reading, false, 'the triage of such a run judges no condition');
      const written = reviewOf('/fixture/assessed-pull-request');
      assert.deepEqual([written.review.assessmentStep, written.review.writtenForm, written.run.explanation?.version], [true, true, 5]);
      assert.deepEqual(written.run.explanation?.dropped, []);
      const writtenRisk = recordedAnswerOf(written.run.explanation!, checkpoint.evidence, written.review)?.risk;
      assert.deepEqual([writtenRisk?.text.startsWith('A program that reads'), writtenRisk?.unconfirmed.length], [true, 1], 'the frozen answer reads as version 5');
      const failed = reviewOf('/fixture/assessment-failed').review;
      assert.equal(failed.assessment?.kind, 'failed');
      assert.deepEqual([conditionsOf(failed), failed.phases.finders.status, failed.personGrade], [null, 'degraded', null]);
      for (const worktree of ['/fixture/written-form', '/fixture/cited']) {
        const older = reviewOf(worktree).review;
        assert.deepEqual([older.assessmentStep, older.assessment, older.personGrade], [false, null, null], `${worktree}, configured before version 14, has no assessor`);
      }
    });
  }

  // The runs that record the policy of their review, which every fixture from schema-1-24 on holds (R1, R8, R12, TD1, TD2 of the review that approves).
  for (const name of fixtures.filter((fixture) => Number(fixturePattern.exec(fixture)![2]) >= 24)) {
    it(`folds ${name}'s two runs that record the policy of their review: an approval posted, and an approval refused then a comment that names it`, () => {
      const copy = join(sandbox, name);
      cpSync(join(fixturesRoot, name), copy, { recursive: true });
      const checkpoint = Checkpoint.open(copy, { engine: 'golden-test' });
      opened.push(checkpoint);
      const runs = checkpoint.foldRuns();
      const runOf = (worktree: string) => {
        const run = runs.find((candidate) => candidate.worktree === worktree);
        assert.ok(run?.review !== null && run?.review !== undefined, `the fixture holds ${worktree}`);
        return { run, review: run.review };
      };
      const approved = runOf('/fixture/approved');
      assert.deepEqual(recordedPolicyOf(approved.review), { policy: 'clean', layer: 'repository' });
      assert.deepEqual([approved.review.assessmentStep, approved.run.explanation?.version], [true, 5]);
      assert.deepEqual(approved.run.publications.map((publication) => [publication.status, 'event' in publication.prepared ? publication.prepared.event : null]), [['posted', 'APPROVE']]);
      assert.deepEqual(postedReviewOf(approved.run)?.state, 'APPROVED');
      const refused = runOf('/fixture/approval-refused');
      assert.deepEqual(refused.run.publications.map((publication) => [publication.status, 'event' in publication.prepared ? publication.prepared.event : null]), [['dropped', 'APPROVE'], ['posted', 'COMMENT']]);
      const comment = refused.run.publications[1]!.prepared;
      assert.deepEqual('approval' in comment ? comment.approval.reasons : null, ['github-refused']);
      assert.equal(postedReviewOf(refused.run)?.state, 'COMMENTED');
      assert.equal(recordedPolicyOf(runOf('/fixture/assessed-pull-request').review), null, 'a run configured at version 15 records no policy');
    });
  }

  // The run whose decider records the origin of each finding, which every fixture from schema-1-25 on holds (R1, R7, R8, R9 of the origin of a finding).
  for (const name of fixtures.filter((fixture) => Number(fixturePattern.exec(fixture)![2]) >= 25)) {
    it(`folds ${name}'s run whose decider records an origin for each finding, with an added line and a person's origin in place of the decider's`, () => {
      const copy = join(sandbox, name);
      cpSync(join(fixturesRoot, name), copy, { recursive: true });
      const checkpoint = Checkpoint.open(copy, { engine: 'golden-test' });
      opened.push(checkpoint);
      const runs = checkpoint.foldRuns();
      const review = runs.find((candidate) => candidate.worktree === '/fixture/origins')?.review;
      assert.ok(review !== null && review !== undefined, 'the fixture holds the run');
      assert.deepEqual(review.decisions?.map((decision) => [decision.id, decision.decision, decision.origin?.value]), [['SCAN-1', 'fix', 'introduced'], ['SCAN-2', 'ask', 'worsened'], ['SCAN-3', 'leave', 'existing']]);
      assert.deepEqual(review.addedLines, ['SCAN-3']);
      const origin = originOf(review, 'SCAN-3');
      assert.deepEqual([origin?.value, origin?.by, origin?.decider.value, origin?.person?.note, origin?.addedLine], ['introduced', 'person', 'existing', 'the new caller of changed() reaches the log', false]);
      assert.equal(originOf(runs.find((candidate) => candidate.worktree === '/fixture/assessed-pull-request')!.review!, 'SCAN-1'), null, 'a run that decided at version 2 has no origin');
    });
  }

  // The runs that record the 3 settings of the response, which every fixture from schema-1-26 on holds (R5, R10, R15, R21, R22, R23 of what a review asks).
  for (const name of fixtures.filter((fixture) => Number(fixturePattern.exec(fixture)![2]) >= 26)) {
    it(`folds ${name}'s three runs that record the responses: a person's origin, the earlier judgment carried and matched, an approval that names the finding a setting leaves, and two fix plans that hold it`, () => {
      const copy = join(sandbox, name);
      cpSync(join(fixturesRoot, name), copy, { recursive: true });
      const checkpoint = Checkpoint.open(copy, { engine: 'golden-test' });
      opened.push(checkpoint);
      const runs = checkpoint.foldRuns();
      const runOf = (worktree: string) => {
        const run = runs.find((candidate) => candidate.worktree === worktree);
        assert.ok(run?.review !== null && run?.review !== undefined, `the fixture holds ${worktree}`);
        return { run, review: run.review };
      };
      const responded = runOf('/fixture/responded');
      assert.deepEqual(recordedResponse(responded.review.configuration, 'major'), { name: 'findings.existing.major', value: 'follow-up', layer: 'repository' });
      assert.deepEqual([demandOf(responded.review, 'SCAN-1').reason, demandOf(responded.review, 'SCAN-1', 'decided').reason], ['setting', 'fix'], 'a person said SCAN-1 was there before');
      const carried = runOf('/fixture/carried');
      assert.deepEqual(carried.review.carried?.map((entry) => [entry.run, entry.finding, entry.value]), [[responded.run.id, 'SCAN-1', 'existing']]);
      assert.deepEqual(carried.review.decisions?.map((decision) => decision.match?.run), [responded.run.id]);
      assert.deepEqual(originOf(carried.review, 'SCAN-1')?.person?.carried?.run, responded.run.id);
      assert.deepEqual(demandOf(carried.review, 'SCAN-1', 'decided'), { kind: 'nothing', reason: 'setting', setting: { name: 'findings.existing.major', value: 'follow-up', layer: 'repository' }, kept: [], later: true });
      const prepared = carried.run.publications[0]!.prepared;
      assert.deepEqual('approval' in prepared ? [prepared.event, prepared.approval.conditions.findings] : null, ['APPROVE', { holds: true, findings: [], answers: [], left: [{ finding: 'SCAN-1', setting: 'findings.existing.major', value: 'follow-up', layer: 'repository', source: 'carried' }] }]);
      assert.deepEqual(carried.review.fix?.plan?.routes, [{ id: 'SCAN-1', route: 'held' }]);
      const fixing = runOf('/fixture/responded-fix');
      assert.equal(fixing.run.scope?.pullRequest ?? null, null);
      assert.deepEqual(fixing.review.fix?.plan?.routes, [{ id: 'SCAN-1', route: 'held' }, { id: 'SCAN-2', route: 'fixer' }]);
      assert.equal(recordsResponses(runOf('/fixture/approved').review.configuration), false, 'a run configured at version 16 records no response');
    });
  }

  // The runs that read related repositories, which every fixture from schema-1-27 on holds (R15, R17, R21 of a review that reads related repositories).
  for (const name of fixtures.filter((fixture) => Number(fixturePattern.exec(fixture)![2]) >= 27)) {
    it(`folds ${name}'s four runs that read related repositories: the causes of the check and of the commits, a failed namer and a lost tree`, () => {
      const copy = join(sandbox, name);
      cpSync(join(fixturesRoot, name), copy, { recursive: true });
      const checkpoint = Checkpoint.open(copy, { engine: 'golden-test' });
      opened.push(checkpoint);
      const runs = checkpoint.foldRuns();
      const reviewOf = (worktree: string) => {
        const review = runs.find((candidate) => candidate.worktree === worktree)?.review;
        assert.ok(review !== null && review !== undefined && review.related !== null, `the fixture holds ${worktree} with its related repositories`);
        return { review, related: review.related };
      };
      const read = reviewOf('/fixture/related');
      assert.deepEqual(read.related.permitted, ['git.example.com/shop/billing-db', 'git.example.com/shop/*', 'github.com/fixture/**']);
      assert.deepEqual(read.related.named?.entries.map((entry) => entry.state), ['accepted', 'accepted', 'accepted', 'accepted', 'accepted', 'malformed', 'no-source', 'outside-list', 'needs-exact', 'duplicate', 'limit']);
      assert.deepEqual(relatedTrees(read.related).map((tree) => [tree.place, tree.resolution.by]), [[1, 'remote'], [2, 'remote'], [3, 'text'], [4, 'local'], [5, 'remote']]);
      assert.deepEqual(read.related.citations.map((citation) => citation.result), ['found', 'no-file']);
      assert.deepEqual(read.review.phases.related, { status: 'completed', attempt: 2 }, 'the namer failed once and was lost once');
      assert.notEqual(read.review.report, null);
      const unresolved = reviewOf('/fixture/related-unresolved');
      assert.deepEqual(unresolved.related.resolved?.entries.map((entry) => entry.cause), ['not-found', 'unreachable', 'unresolved', 'timeout', 'checkout']);
      assert.deepEqual(relatedTrees(unresolved.related), [], 'no entry has a tree');
      const failed = reviewOf('/fixture/related-failed');
      assert.equal(failed.review.configuration.fix, true);
      assert.equal(failed.related.failure, 'failed: The answer does not match the output schema');
      assert.deepEqual(failed.review.phases.related, { status: 'degraded', attempt: 1 });
      const lost = reviewOf('/fixture/related-lost');
      assert.deepEqual(lost.related.lost.map((tree) => [tree.place, tree.phase]), [[1, 'triage']]);
      assert.deepEqual(relatedTrees(lost.related), [], 'a worker after the loss has no tree');
      assert.deepEqual(relatedTrees(lost.related, lost.related.lost[0]!.sequence - 1).map((tree) => tree.place), [1], 'a worker before it had the tree');
    });
  }

  for (const name of fixtures.filter((fixture) => Number(fixturePattern.exec(fixture)![2]) >= 28)) {
    it(`folds ${name}'s context permissions, frozen document, failure and policy quote`, () => {
      const copy = join(sandbox, name);
      cpSync(join(fixturesRoot, name), copy, { recursive: true });
      const checkpoint = Checkpoint.open(copy, { engine: 'golden-test' });
      opened.push(checkpoint);
      const runs = checkpoint.foldRuns();
      const related = (worktree: string) => runs.find((run) => run.worktree === worktree)!.review!.related!;
      assert.deepEqual(related('/fixture/related').requested, []);
      assert.deepEqual(related('/fixture/context-fix').requested, ['docs/policies', 'docs/missing']);
      const state = related('/fixture/context');
      assert.deepEqual(state.context.map((result) => result.cause), [null, 'unresolved']);
      const original = checkpoint.evidence.read(state.context[0]!.documents[0]!.blob).toString();
      assert.deepEqual(state.named!.entries[0]!.source, { kind: 'context', document: 'C1D1', quote: original });
    });
  }

  // The run of a policy that approves with any worst case, which every fixture from schema-1-29 on holds (R1 to R3, TD4, TD7 of that policy).
  for (const name of fixtures.filter((fixture) => Number(fixturePattern.exec(fixture)![2]) >= 29)) {
    it(`folds ${name}'s run configured at version 23, posted as an approval of minor-ok-any-worst-case whose worst case is high`, () => {
      const copy = join(sandbox, name);
      cpSync(join(fixturesRoot, name), copy, { recursive: true });
      const checkpoint = Checkpoint.open(copy, { engine: 'golden-test' });
      opened.push(checkpoint);
      const runs = checkpoint.foldRuns();
      const run = runs.find((candidate) => candidate.worktree === '/fixture/any-worst-case');
      assert.ok(run?.review != null, 'the fixture holds /fixture/any-worst-case');
      assert.deepEqual(recordedPolicyOf(run.review), { policy: 'minor-ok-any-worst-case', layer: 'repository' });
      assert.equal(run.review.worstCaseLimits, true);
      assert.deepEqual(runs.filter((candidate) => candidate.review?.worstCaseLimits === true && recordedMinorOf(candidate.review) === null).map((candidate) => candidate.worktree), ['/fixture/any-worst-case'], 'no other run is configured at version 23');
      const assessed = run.review.assessment?.kind === 'recorded' ? run.review.assessment.assessment : null;
      assert.deepEqual([assessed?.grade, assessed?.worstCase, assessed?.unconfirmed.length], ['medium', 'high', 1]);
      const versions = checkpoint.ledger.events(run.id).filter((row) => row.kind === 'review.configured' || row.kind.startsWith('publish.')).map((row) => [row.kind, row.version]);
      assert.deepEqual(versions, [['review.configured', 23], ['publish.prepared', 4], ['publish.posted', 2]]);
      const prepared = run.publications[0]!.prepared;
      assert.deepEqual('approval' in prepared ? [prepared.event, prepared.approval.conditions['worst-case'], prepared.approval.reasons] : null, ['APPROVE', { holds: true, worstCase: 'high', limit: 'high' }, []]);
      assert.equal(postedReviewOf(run)?.state, 'APPROVED');
    });
  }

  // The run that records the settings of the minor findings, which every fixture from schema-1-30 on holds (R1, R10, R16, TD5 of the minor findings in the posted review).
  for (const name of fixtures.filter((fixture) => Number(fixturePattern.exec(fixture)![2]) >= 30)) {
    it(`folds ${name}'s run configured at version 24, whose publication at version 5 lists 2 minor findings and leaves one out`, () => {
      const copy = join(sandbox, name);
      cpSync(join(fixturesRoot, name), copy, { recursive: true });
      const checkpoint = Checkpoint.open(copy, { engine: 'golden-test' });
      opened.push(checkpoint);
      const runs = checkpoint.foldRuns();
      const run = runs.find((candidate) => candidate.worktree === '/fixture/minor-findings');
      assert.ok(run?.review != null, 'the fixture holds /fixture/minor-findings');
      assert.deepEqual(recordedMinorOf(run.review), { fix: { value: 'counted', layer: 'repository', general: false }, ask: { value: 'listed', layer: 'repository', general: true } });
      assert.deepEqual(runs.filter((candidate) => candidate.review != null && recordedMinorOf(candidate.review) !== null && settingOf(candidate.review.configuration, 'related.owners').layer === null).map((candidate) => candidate.worktree), ['/fixture/minor-findings'], 'no other run is configured at version 24');
      const versions = checkpoint.ledger.events(run.id).filter((row) => row.kind === 'review.configured' || row.kind.startsWith('publish.')).map((row) => [row.kind, row.version]);
      assert.deepEqual(versions, [['review.configured', 24], ['publish.prepared', 5], ['publish.posted', 2]]);
      const prepared = run.publications[0]!.prepared;
      assert.deepEqual(prepared.places.map((place) => [place.finding, place.place, place.reason]), [['SCAN-4', 'line', 'on-the-diff'], ['SCAN-1', 'not-in-the-review', 'on-the-diff'], ['SCAN-2', 'minor-list', 'on-the-diff'], ['SCAN-3', 'minor-list', 'on-the-diff']]);
      const publication = run.publications[0]!;
      assert.deepEqual(publication.status === 'posted' ? [postedReviewOf(run)?.state, publication.posted.comments.map((comment) => comment.finding)] : null, ['COMMENTED', ['SCAN-4']], 'the one line comment is the comment of SCAN-4');
    });
  }

  // The run that records the form of its review, which every fixture from schema-1-33 on holds (R1, R17, TD1, TD2 of the review that gives requests).
  for (const name of fixtures.filter((fixture) => Number(fixturePattern.exec(fixture)![2]) >= 33)) {
    it(`folds ${name}'s run configured at version 27 with the form report, whose publication at version 6 names the form and has the places of the run at version 24`, () => {
      const copy = join(sandbox, name);
      cpSync(join(fixturesRoot, name), copy, { recursive: true });
      const checkpoint = Checkpoint.open(copy, { engine: 'golden-test' });
      opened.push(checkpoint);
      const runs = checkpoint.foldRuns();
      const run = runs.find((candidate) => candidate.worktree === '/fixture/publish-form');
      assert.ok(run?.review != null, 'the fixture holds /fixture/publish-form');
      assert.deepEqual(recordedFormOf(run.review), { value: 'report', layer: 'repository' });
      const versions = checkpoint.ledger.events(run.id).filter((row) => row.kind === 'review.configured' || row.kind.startsWith('publish.')).map((row) => [row.kind, row.version]);
      assert.deepEqual(versions, [['review.configured', 27], ['publish.prepared', 6], ['publish.posted', 2]]);
      const { prepared } = run.publications[0]!;
      assert.equal('form' in prepared ? prepared.form : null, 'report');
      const older = runs.find((candidate) => candidate.worktree === '/fixture/minor-findings')!;
      assert.equal(recordedFormOf(older.review!), null, 'a run at version 24 recorded no form');
      assert.deepEqual(prepared.places, older.publications[0]!.prepared.places);
      assert.equal(postedReviewOf(run)?.state, 'COMMENTED');
    });
  }

  // The run of the form requests, which every fixture from schema-1-34 on holds (R9, R13, R17, TD6, TD10 of the review that gives requests).
  for (const name of fixtures.filter((fixture) => Number(fixturePattern.exec(fixture)![2]) >= 34)) {
    it(`folds ${name}'s run configured at version 27 with the form requests: the short texts with one failure of the language and one dropped piece, and a publication that leaves 2 findings out`, () => {
      const copy = join(sandbox, name);
      cpSync(join(fixturesRoot, name), copy, { recursive: true });
      const checkpoint = Checkpoint.open(copy, { engine: 'golden-test' });
      opened.push(checkpoint);
      const run = checkpoint.foldRuns().find((candidate) => candidate.worktree === '/fixture/requests-form');
      assert.ok(run?.review != null, 'the fixture holds /fixture/requests-form');
      assert.deepEqual(recordedFormOf(run.review), { value: 'requests', layer: 'repository' });
      const versions = checkpoint.ledger.events(run.id).filter((row) => row.kind === 'review.configured' || row.kind === 'explanation.recorded' || row.kind.startsWith('publish.')).map((row) => [row.kind, row.version]);
      assert.deepEqual(versions, [['review.configured', 27], ['explanation.recorded', 6], ['publish.prepared', 6], ['publish.posted', 2]]);
      assert.deepEqual(run.explanation?.language, [{ part: 'short-finding', finding: 'SCAN-4', field: 'problem', rule: 'sentence-length' }]);
      assert.deepEqual(run.explanation?.dropped.map(partNameOf), ['short-finding SCAN-3']);
      const answer = frozenWrittenAnswerOf(run.explanation!, checkpoint.evidence);
      assert.deepEqual([answer?.short?.findings.map((entry) => entry.id), answer?.short?.accepted.map((entry) => entry.id)], [['SCAN-4', 'SCAN-1'], ['SCAN-2']]);
      assert.deepEqual(shortLanguageFailures(answer!.short!, 'en'), run.explanation?.language, 'the check of today gives the recorded failure');
      assert.deepEqual(findingsAccepted(run.review), ['SCAN-2']);
      const { prepared } = run.publications[0]!;
      assert.equal('form' in prepared ? prepared.form : null, 'requests');
      assert.deepEqual(prepared.places.map((place) => [place.finding, place.place, place.reason]), [['SCAN-4', 'line', 'on-the-diff'], ['SCAN-3', 'line', 'on-the-diff'], ['SCAN-2', 'body', 'left'], ['SCAN-1', 'not-in-the-review', 'on-the-diff'], ['SCAN-5', 'not-in-the-review', 'left']]);
      assert.equal(postedReviewOf(run)?.state, 'COMMENTED');
    });
  }

  // The runs that record the owner list, which every fixture from schema-1-31 on holds (R1, R2, TD9 of the related repositories of a listed owner).
  for (const name of fixtures.filter((fixture) => Number(fixturePattern.exec(fixture)![2]) >= 31)) {
    it(`folds ${name}'s runs configured at versions 25 and 26, the owner list of one with the empty permitted list`, () => {
      const copy = join(sandbox, name);
      cpSync(join(fixturesRoot, name), copy, { recursive: true });
      const checkpoint = Checkpoint.open(copy, { engine: 'golden-test' });
      opened.push(checkpoint);
      const runs = checkpoint.foldRuns();
      for (const { worktree, version, permitted, status } of [
        { worktree: '/fixture/owner-list', version: 26, permitted: [], status: 'running' },
        { worktree: '/fixture/owner-list-fix', version: 25, permitted: ['git.example.com/shop/billing-db', 'git.example.com/shop/*', 'github.com/fixture/**'], status: 'pending' },
      ]) {
        const run = runs.find((candidate) => candidate.worktree === worktree);
        assert.ok(run?.review?.related != null, `the fixture holds ${worktree}`);
        assert.equal(checkpoint.ledger.events(run.id).find((row) => row.kind === 'review.configured')!.version, version);
        assert.deepEqual([run.review.related.permitted, run.review.related.owners], [permitted, ['git.example.com/shop']]);
        assert.deepEqual(settingOf(run.review.configuration, 'related.owners'), { value: ['git.example.com/shop'], layer: 'repository' });
        assert.equal(run.review.phases.related.status, status, 'one of the 2 lists gives the run the phase');
        assert.equal(run.review.related.named, null, 'no answer of the namer in this run');
      }
    });
  }

  for (const name of fixtures.filter((fixture) => Number(fixturePattern.exec(fixture)![2]) >= 32)) {
    it(`folds ${name}'s runs with an answer of the namer under an owner list: the last states, what permitted each tree, and the commit that GitHub did not confirm`, () => {
      const copy = join(sandbox, name);
      cpSync(join(fixturesRoot, name), copy, { recursive: true });
      const checkpoint = Checkpoint.open(copy, { engine: 'golden-test' });
      opened.push(checkpoint);
      const runs = checkpoint.foldRuns();
      const relatedOf = (worktree: string) => {
        const related = runs.find((candidate) => candidate.worktree === worktree)?.review?.related;
        assert.ok(related != null, `the fixture holds ${worktree}`);
        return related;
      };
      const read = relatedOf('/fixture/owner-list-readers');
      assert.deepEqual(read.named?.entries.map((entry) => entry.state), ['accepted', 'not-confirmed', 'accepted', 'accepted', 'duplicate', 'not-confirmed', 'not-confirmed', 'outside-list']);
      assert.deepEqual(read.readers?.repositories.map(({ visibility }) => visibility), ['public', 'private', 'internal', 'internal', null]);
      assert.deepEqual(rejectedEntries(read).map(({ place, cause }) => [place, cause]), [[2, 'not-confirmed'], [5, 'duplicate'], [6, 'not-confirmed'], [7, 'not-confirmed'], [8, 'outside-list']]);
      assert.deepEqual(resolvedEntries(read).map(({ place, entry, resolution }) => [place, permittedBy(read, entry), resolution.cause]), [[1, 'owner', null], [3, 'owner', 'commit-not-confirmed'], [4, 'owner', null]]);
      const local = relatedOf('/fixture/owner-list-local');
      assert.equal(local.readers, null, 'a run of no pull request asks GitHub nothing');
      assert.deepEqual(relatedTrees(local).map(({ place, entry }) => [place, permittedBy(local, entry)]), [[1, 'owner']]);
    });
  }

  // The 2 runs with the valuer, which every fixture from schema-1-35 on holds (R1, R9, R10, TD2, TD3, TD15, TD17 of the review value of a finding).
  for (const name of fixtures.filter((fixture) => Number(fixturePattern.exec(fixture)![2]) >= 35)) {
    it(`folds ${name}'s 2 runs configured at version 28: the facts of 3 findings with one refused entry and the values of a person, and a valuer that failed`, () => {
      const copy = join(sandbox, name);
      cpSync(join(fixturesRoot, name), copy, { recursive: true });
      const checkpoint = Checkpoint.open(copy, { engine: 'golden-test' });
      opened.push(checkpoint);
      const runs = checkpoint.foldRuns();
      const valued = runs.find((candidate) => candidate.worktree === '/fixture/review-value');
      assert.ok(valued?.review != null, 'the fixture holds /fixture/review-value');
      assert.deepEqual(runs.filter((candidate) => candidate.review?.valueStep === true).map((candidate) => candidate.worktree), ['/fixture/review-value', '/fixture/review-value-failed'], 'no other run has the valuer');
      const versions = checkpoint.ledger.events(valued.id).filter((row) => row.kind === 'review.configured' || row.kind === 'related.cited' || /^values?\./.test(row.kind)).map((row) => [row.kind, row.version]);
      assert.deepEqual(versions, [['review.configured', 28], ['values.recorded', 1], ['related.cited', 2], ['value.judged', 1], ['value.judged', 1], ['value.judged', 1]]);
      const given = (valued.review.ranking ?? []).map((finding) => {
        const value = reviewValueOf(valued.review!, finding.id);
        return [finding.id, value?.value, value?.by, value?.fromFacts, value?.response, value?.refused, value?.person?.note ?? null];
      });
      assert.deepEqual(given, [
        ['SCAN-4', 'high', 'person', 'low', 'edit', null, 'the document is old, and no reader of the change knows it'],
        ['SCAN-1', 'low', 'facts', 'low', 'edit', null, null],
        ['SCAN-2', 'low', 'facts', 'low', 'edit', null, null],
        ['SCAN-3', 'low', 'person', null, 'answer', 'the source of the statement does not contain the quote', null],
      ]);
      assert.deepEqual(valued.review.related?.citations.map((citation) => [citation.place.kind, citation.result]), [['valuer', 'found']]);
      const failed = runs.find((candidate) => candidate.worktree === '/fixture/review-value-failed');
      assert.deepEqual(failed?.review?.values, { kind: 'failed', reason: 'failed: The answer does not match the output schema' });
      assert.equal(failed?.review?.explanationDegraded, false, 'a failure of the valuer is no degradation of the explanation');
      assert.equal(reviewValueOf(failed!.review!, 'SCAN-4'), null);
    });
  }

  it('gives no accepted entry of a run with the empty owner list the permission of a listed owner, in each fixture (TD4 of the related repositories of a listed owner)', () => {
    let accepted = 0;
    for (const name of fixtures) {
      const copy = join(sandbox, name);
      cpSync(join(fixturesRoot, name), copy, { recursive: true });
      const checkpoint = Checkpoint.open(copy, { engine: 'golden-test' });
      opened.push(checkpoint);
      for (const { review, worktree } of checkpoint.foldRuns()) {
        const related = review?.related ?? null;
        if (related === null || related.owners.length > 0) continue;
        for (const entry of related.named?.entries ?? []) {
          assert.notEqual(entry.state, 'waits', `${name} ${worktree}`);
          if (entry.state !== 'accepted') continue;
          accepted += 1;
          assert.notEqual(permittedBy(related, entry), 'owner', `${name} ${worktree} ${entry.repository}`);
        }
      }
    }
    assert.ok(accepted > 0, 'the fixtures hold accepted entries');
  });

  it('matches the newest fixture\'s identity, so a schema or registry change needs a new fixture', () => {
    const newest = fixtures.at(-1)!;
    const recorded = JSON.parse(readFileSync(join(fixturesRoot, newest, 'identity.json'), 'utf8')) as CheckpointIdentity;
    const current = checkpointIdentity();
    assert.deepEqual(
      current,
      recorded,
      `The ledger DDL or the event registry changed since ${newest} was written. Run \`npm run golden -- --output test/fixtures/checkpoints/${nextFixtureName(newest, current.schema)}\` and commit the result.`,
    );
  });

  it('names the fixture to write next with the next serial, which the fixture pattern reads', () => {
    for (const [newest, schema, next] of [['schema-1-07', 1, 'schema-1-08'], ['schema-1-09', 1, 'schema-1-10'], ['schema-1-07', 2, 'schema-2-08'], ['schema-2-99', 2, 'schema-2-100']] as const) {
      const name = nextFixtureName(newest, schema);
      assert.equal(name, next);
      assert.match(name, fixturePattern);
    }
  });

  it('is what the golden script writes', () => {
    const output = join(sandbox, 'generated');
    const result = spawnSync(process.execPath, [resolve(import.meta.dirname, '../../scripts/golden-checkpoint.ts'), '--output', output], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(readdirSync(output).sort(), ['artifacts', 'expected.json', 'identity.json', ledgerFileName]);
    assert.equal(existsSync(join(output, `${ledgerFileName}-wal`)), false);
    const generated = JSON.parse(readFileSync(join(output, 'expected.json'), 'utf8')) as Expected;
    const committed = JSON.parse(readFileSync(join(fixturesRoot, fixtures.at(-1)!, 'expected.json'), 'utf8')) as Expected;
    assert.deepEqual(generated, committed, 'the script is deterministic, so regenerating gives the committed expectation');
    assert.notEqual(spawnSync(process.execPath, [resolve(import.meta.dirname, '../../scripts/golden-checkpoint.ts'), '--output', output], { encoding: 'utf8' }).status, 0, 'an existing output is refused');
  });
});
