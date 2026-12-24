import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { eventRegistry, type RelatedCited } from '../../src/checkpoint/events.ts';
import { lookupEvent } from '../../src/checkpoint/registry.ts';
import { checkRanEvent, citedVersion, writtenVersion } from '../../src/review/event-versions.ts';
import { attemptFaults, budgetDegradingPhases, checkPhases, citationPlaceKinds, editingPhases, isCheckPhase, phases, worktreeMoments, type CitationPlaceKind, type Phase } from '../../src/review/vocabulary.ts';

// The expressions each writer chose its version with before the table, as they were written at each site.
const before = {
  phaseStarted: (phase: Phase): number => (phase === 'documentation' ? 6 : 5),
  phaseFinished: (phase: Phase): number => (phase === 'report' ? 6 : phase === 'documentation' ? 7 : 6),
  worktreeChecked: (phase: Phase, moment: string): number => (phase === 'documentation' ? 7 : moment === 'restored' ? 6 : 5),
  attemptFailed: (phase: Phase, fault: string): number => (phase === 'documentation' ? 8 : fault === 'cut' || fault === 'limit' ? 7 : 6),
  workerLost: (phase: Phase | null): number => (phase === 'documentation' ? 6 : 5),
  reportWritten: (rows: readonly Phase[]): number => (rows.some((row) => row === 'documentation') ? 6 : 5),
  treeRevised: (phase: Phase): number => ((checkPhases as readonly Phase[]).includes(phase) ? 2 : phase === 'documentation' ? 3 : 2),
  fixRecorded: (phase: Phase): number => (phase === 'documentation' ? 3 : 2),
  unitUnattempted: (phase: Phase): number => (phase === 'documentation' ? 2 : 1),
  fixReopened: (units: readonly Phase[]): number => (units.some((phase) => phase === 'documentation') ? 2 : 1),
  checkStarted: (): number => 1,
  checkRan: (): number => 3,
};

/** The phases the engine wrote before the checks on the base, the explanation and the related repositories, which the expressions above covered. */
const earlierPhases = phases.filter((phase) => phase !== 'base-checks' && phase !== 'explanation' && phase !== 'related');

/** Today's phases less the related repositories', which version 19 of the vocabulary added. */
const phasesBeforeRelated = phases.filter((phase) => phase !== 'related');

/** Every list of the phases in `of`, the empty one among them. */
const subsets = (of: readonly Phase[]): Phase[][] => of.reduce<Phase[][]>((lists, phase) => [...lists, ...lists.map((list) => [...list, phase])], [[]]);

describe('the version each event that names a phase is written at', () => {
  it('is the version each writer chose before the table, for every phase it knew and every word it carries', () => {
    for (const phase of earlierPhases) {
      assert.equal(writtenVersion('phase.started', [phase]), before.phaseStarted(phase), `phase.started ${phase}`);
      assert.equal(writtenVersion('phase.finished', [phase]), before.phaseFinished(phase), `phase.finished ${phase}`);
      for (const moment of worktreeMoments) assert.equal(writtenVersion('worktree.checked', [phase], { moment }), before.worktreeChecked(phase, moment), `worktree.checked ${phase} ${moment}`);
      for (const fault of attemptFaults) assert.equal(writtenVersion('attempt.failed', [phase], { fault }), before.attemptFailed(phase, fault), `attempt.failed ${phase} ${fault}`);
      assert.equal(writtenVersion('worker.lost', [phase]), before.workerLost(phase), `worker.lost ${phase}`);
      assert.equal(writtenVersion('report.written', [phase]), before.reportWritten([phase]), `report.written ${phase}`);
      assert.equal(writtenVersion('tree.revised', [phase]), before.treeRevised(phase), `tree.revised ${phase}`);
      assert.equal(writtenVersion('check.started', [phase]), before.checkStarted(), `check.started ${phase}`);
      assert.equal(writtenVersion('check.ran', [phase]), before.checkRan(), `check.ran ${phase}`);
    }
    for (const phase of editingPhases) {
      assert.equal(writtenVersion('fix.recorded', [phase], { comparisons: false, cites: false }), before.fixRecorded(phase), `fix.recorded ${phase}`);
      assert.equal(writtenVersion('unit.unattempted', [phase]), before.unitUnattempted(phase), `unit.unattempted ${phase}`);
    }
    assert.equal(writtenVersion('worker.lost', []), before.workerLost(null), 'a lost worker with no unit');
    assert.equal(writtenVersion('report.written', earlierPhases), before.reportWritten(earlierPhases), 'a report with a row for every phase');
    assert.equal(writtenVersion('report.written', earlierPhases.filter((phase) => phase !== 'documentation')), 5, 'a report of a run that skips the documentation step');
    for (const units of subsets(budgetDegradingPhases)) assert.equal(writtenVersion('fix.reopened', units), before.fixReopened(units), `fix.reopened [${units.join(', ')}]`);
  });

  // The versions TD7 of the facts before a merge names: each event that names the phase, and the repair's answer with its comparisons.
  it('names the checks on the base only at the versions that first hold them, and leaves every other kind at its floor', () => {
    assert.equal(writtenVersion('phase.started', ['base-checks']), 7);
    assert.equal(writtenVersion('phase.finished', ['base-checks']), 8);
    for (const moment of worktreeMoments) assert.equal(writtenVersion('worktree.checked', ['base-checks'], { moment }), 8, moment);
    assert.equal(writtenVersion('check.started', ['base-checks']), 2);
    assert.equal(writtenVersion('check.ran', ['base-checks']), 4);
    assert.equal(writtenVersion('report.written', ['base-checks']), 7);
    assert.equal(writtenVersion('report.written', phasesBeforeRelated.filter((phase) => phase !== 'explanation')), 7, 'a report with a row for every phase but the explanation, documentation among them');
    assert.equal(writtenVersion('tree.revised', ['base-checks']), 2, 'no run on the base revises the tree, so no version names it');
    assert.equal(writtenVersion('worker.lost', ['base-checks']), 5, 'the phase has no worker');
    assert.equal(writtenVersion('fix.recorded', ['repair'], { comparisons: true, cites: false }), 4);
    assert.equal(writtenVersion('fix.recorded', ['repair'], { comparisons: false, cites: false }), 2, 'the repair of a run configured before the phase');
    assert.equal(writtenVersion('fix.recorded', ['documentation'], { comparisons: false, cites: false }), 3);
    assert.equal(writtenVersion('phase.started', ['checks']), 5, 'the other check phases keep their versions');
    assert.equal(writtenVersion('check.ran', ['checks']), 3);
  });

  // The versions the design of the review on the pull request names: each of the six kinds that name the explanation, and nothing else (TD8).
  it('names the explanation only at the versions that first hold it, and leaves every other run\'s events at their versions', () => {
    assert.equal(writtenVersion('phase.started', ['explanation']), 8);
    assert.equal(writtenVersion('phase.finished', ['explanation']), 9);
    for (const moment of worktreeMoments) assert.equal(writtenVersion('worktree.checked', ['explanation'], { moment }), 9, moment);
    for (const fault of attemptFaults) assert.equal(writtenVersion('attempt.failed', ['explanation'], { fault }), 9, fault);
    assert.equal(writtenVersion('worker.lost', ['explanation']), 7);
    assert.equal(writtenVersion('report.written', ['explanation']), 8);
    assert.equal(writtenVersion('report.written', phasesBeforeRelated), 8, 'a report with a row for every phase but the related repositories\', the explanation among them');
    assert.equal(writtenVersion('tree.revised', ['explanation']), 2, 'the writer edits nothing, so no version names it');
    assert.equal(writtenVersion('check.started', ['explanation']), 1, 'the phase runs no check');
    for (const phase of phasesBeforeRelated.filter((candidate) => candidate !== 'explanation')) {
      assert.ok(writtenVersion('phase.started', [phase]) < 8, `phase.started ${phase}`);
      assert.ok(writtenVersion('phase.finished', [phase]) < 9, `phase.finished ${phase}`);
      assert.ok(writtenVersion('worker.lost', [phase]) < 7, `worker.lost ${phase}`);
      for (const fault of attemptFaults) assert.ok(writtenVersion('attempt.failed', [phase], { fault }) < 9, `attempt.failed ${phase} ${fault}`);
    }
  });

  // The versions the design of a review that reads related repositories names: each of the six kinds that name its phase, and nothing else.
  it('names the related repositories\' phase only at the versions that first hold it, and leaves every other run\'s events at their versions', () => {
    assert.equal(writtenVersion('phase.started', ['related']), 9);
    assert.equal(writtenVersion('phase.finished', ['related']), 10);
    for (const moment of worktreeMoments) assert.equal(writtenVersion('worktree.checked', ['related'], { moment }), 10, moment);
    for (const fault of attemptFaults) assert.equal(writtenVersion('attempt.failed', ['related'], { fault }), 10, fault);
    assert.equal(writtenVersion('worker.lost', ['related']), 8);
    assert.equal(writtenVersion('report.written', ['related']), 9);
    assert.equal(writtenVersion('report.written', phases), 9, 'a report with a row for every phase, the related repositories\' among them');
    assert.equal(writtenVersion('tree.revised', ['related']), 2, 'the namer edits nothing, so no version names it');
    assert.equal(writtenVersion('check.started', ['related']), 1, 'the phase runs no check');
    for (const phase of phasesBeforeRelated) {
      assert.ok(writtenVersion('phase.started', [phase]) < 9, `phase.started ${phase}`);
      assert.ok(writtenVersion('phase.finished', [phase]) < 10, `phase.finished ${phase}`);
      assert.ok(writtenVersion('worker.lost', [phase]) < 8, `worker.lost ${phase}`);
      assert.ok(writtenVersion('report.written', [phase]) < 9, `report.written ${phase}`);
      for (const moment of worktreeMoments) assert.ok(writtenVersion('worktree.checked', [phase], { moment }) < 10, `worktree.checked ${phase} ${moment}`);
      for (const fault of attemptFaults) assert.ok(writtenVersion('attempt.failed', [phase], { fault }) < 10, `attempt.failed ${phase} ${fault}`);
    }
  });

  // The version TD7 of runs on the record names: an answer whose validation cites a run, in any editing phase, the repair's with comparisons among them.
  it('writes an answer at fix.recorded@5 exactly when one of its entries cites a run', () => {
    for (const phase of editingPhases) {
      assert.equal(writtenVersion('fix.recorded', [phase], { comparisons: false, cites: true }), 5, `${phase} citing a run`);
      assert.equal(writtenVersion('fix.recorded', [phase], { comparisons: false, cites: false }), before.fixRecorded(phase), `${phase} citing none keeps its version`);
    }
    assert.equal(writtenVersion('fix.recorded', ['repair'], { comparisons: true, cites: true }), 5, 'version 5 holds the comparisons of version 4');
  });

  it('is a version whose schema holds the phase, for each kind a writer gives every phase', () => {
    const accepts = (kind: string, version: number, payload: unknown): boolean => lookupEvent(eventRegistry, kind, version)?.schema.safeParse(payload).success ?? false;
    // The phases whose units are workers, the only ones whose attempt fails or whose worker is lost.
    for (const phase of phases.filter((candidate) => !isCheckPhase(candidate) && candidate !== 'report')) {
      assert.ok(accepts('attempt.failed', writtenVersion('attempt.failed', [phase], { fault: 'unit' }), { phase, key: 'k', workerId: '00000000-0000-4000-8000-000000000001', reason: 'r', fault: 'unit' }), `attempt.failed ${phase}`);
      assert.ok(accepts('worker.lost', writtenVersion('worker.lost', [phase]), { workerId: '00000000-0000-4000-8000-000000000001', phase, key: 'k', reason: 'r' }), `worker.lost ${phase}`);
    }
    for (const phase of phases) {
      assert.ok(accepts('phase.started', writtenVersion('phase.started', [phase]), { phase, attempt: 1 }), `phase.started ${phase}`);
      assert.ok(accepts('phase.finished', writtenVersion('phase.finished', [phase]), { phase, attempt: 1, outcome: 'completed', blocker: null }), `phase.finished ${phase}`);
      for (const moment of worktreeMoments) assert.ok(accepts('worktree.checked', writtenVersion('worktree.checked', [phase], { moment }), { phase, attempt: 1, moment, drifted: false, head: null, files: [], strays: [] }), `worktree.checked ${phase} ${moment}`);
    }
    for (const phase of checkPhases) {
      assert.ok(accepts('check.started', writtenVersion('check.started', [phase]), { phase, attempt: 1, kind: 'test', command: 'npm test' }), `check.started ${phase}`);
      // The writer's own event, whose payload has the `skipReason` of a run on the base only at a version that records it.
      const skipped = checkRanEvent({ phase, attempt: 1, kind: 'test', command: 'npm test', outcome: 'skipped', exitCode: null, signal: null, termination: null, startedAt: '2026-10-28T00:00:00.000Z', endedAt: '2026-10-28T00:00:00.000Z', stdout: null, stderr: null, error: 'build failed', replaces: null, skipReason: phase === 'base-checks' ? 'build-failed' : null });
      assert.ok(accepts(skipped.kind, skipped.version, skipped.payload), `check.ran ${phase}`);
    }
  });
});

// The versions TD17 of the review value of a finding names.
describe('the version the citations of related trees are written at', () => {
  const citedIn = (kind: CitationPlaceKind): RelatedCited['citations'][number] => ({ text: 'git.example.com/shop/billing-db@1111111:src/close.sql:12', repository: 'git.example.com/shop/billing-db', commit: '1111111', path: 'src/close.sql', line: 12, place: { kind, id: 'RIPPLE-1' }, result: 'found' });
  const accepts = (version: number, citations: RelatedCited['citations']): boolean => lookupEvent(eventRegistry, 'related.cited', version)?.schema.safeParse({ citations }).success ?? false;
  const beforeValuer = citationPlaceKinds.filter((kind) => kind !== 'valuer');

  it('is 1 with no citation in a text of the valuer, and 2 with one, wherever it stands among the others', () => {
    for (const kind of beforeValuer) assert.equal(citedVersion([citedIn(kind)]), 1, kind);
    assert.equal(citedVersion(beforeValuer.map(citedIn)), 1, 'one citation in each other kind of place');
    assert.equal(citedVersion([citedIn('valuer')]), 2);
    assert.equal(citedVersion([citedIn('valuer'), ...beforeValuer.map(citedIn)]), 2, 'the valuer first');
    assert.equal(citedVersion([...beforeValuer.map(citedIn), citedIn('valuer')]), 2, 'the valuer last');
  });

  it('is the oldest version whose schema holds the place, for each kind of place of today', () => {
    for (const kind of citationPlaceKinds) {
      const citations = [citedIn(kind)];
      const version = citedVersion(citations);
      assert.ok(accepts(version, citations), `${kind} at version ${String(version)}`);
      for (let older = 1; older < version; older += 1) assert.ok(!accepts(older, citations), `${kind} at the older version ${String(older)}`);
    }
  });

  it('is the newest version for citations that no version accepts, whose schema then refuses the append', () => {
    const newest = Math.max(...Object.keys(eventRegistry['related.cited']).map(Number));
    assert.equal(citedVersion([]), newest);
    assert.ok(!accepts(newest, []));
  });
});
