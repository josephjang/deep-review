import assert from 'node:assert/strict';
import { describe, it, type TestContext } from 'node:test';
import type { NewEvent } from '../../src/checkpoint/checkpoint.ts';
import { eventRegistry, type ScopeFile } from '../../src/checkpoint/events.ts';
import type { RunState } from '../../src/checkpoint/fold.ts';
import { lookupEvent } from '../../src/checkpoint/registry.ts';
import { noCheckSettings } from '../../src/review/checks/discover.ts';
import { contributionOf, invocationFor, taskFor, type PhaseContext } from '../../src/review/phases.ts';
import { changeSection } from '../../src/review/prompts.ts';
import { assessorOutputSchema, triageOutputSchema, triageOutputSchemaV2 } from '../../src/review/schemas.ts';
import { budgetBlocker, nextStep, unitsOf, type Live, type Unit } from '../../src/review/steps.ts';
import { finderAngles, reviewRoles } from '../../src/review/vocabulary.ts';
import type { WorkerReceipt } from '../../src/runtime/launcher.ts';
import { assessorAnswer } from '../helpers/fake-runtime.ts';
import { assessorAnswers, assessorFails, changeReading, changeReadingV2, configuration, launch, readOnlyReported, withAssessment, withBaseChecks, withCitedRuns, withDocumentationStep, worker, type History } from '../helpers/review-history.ts';
import { git, repositoryWith, temporaryDirectory } from '../helpers/repository.ts';

const idle: Live = { running: new Set(), spend: { usd: 0, charged: 0, lost: 0 }, evidencePath: () => '/evidence', checkSettings: noCheckSettings, claimsLost: null };
const assessor: Unit = { phase: 'finders', key: 'assessment', role: 'assessor' };
const atVersion9 = (): History => withCitedRuns(withBaseChecks(withDocumentationStep(readOnlyReported(), null)));
/** A run that assesses, with its finders answered and its assessor's unit as `assess` leaves it, before the finders' phase finishes. */
const findersAnswered = (assess: (history: History) => History): History => {
  const history = withAssessment(atVersion9(), (given) => given);
  history.events.splice(history.events.findIndex((event) => event.kind === 'phase.finished' && (event.payload as { phase: string }).phase === 'finders'));
  return assess(history);
};
/** A run that assesses, its finders' phase started and checked and nothing in it launched. */
const findersStarted = (): History => {
  const history = withAssessment(atVersion9(), (given) => given);
  history.events.splice(history.events.findIndex((event) => event.kind === 'worktree.checked' && (event.payload as { phase: string }).phase === 'finders') + 1);
  return history;
};

describe('the assessor\'s unit (R1, TD1, TD12 of the risk of a change)', () => {
  it('is the first of ten in the finders\' phase of a run that assesses, and not in any other run\'s', () => {
    const finders = finderAngles.map((angle) => ({ phase: 'finders', key: angle, role: `finder-${angle}` }));
    assert.deepEqual(unitsOf(findersStarted().review(), 'finders'), [assessor, ...finders]);
    assert.deepEqual(unitsOf(atVersion9().review(), 'finders'), finders);
  });

  it('launches with the first finders, under the run\'s limit of workers', () => {
    const step = nextStep(findersStarted().review(), idle);
    assert.deepEqual(step.kind === 'launch' ? step.units.map((unit) => unit.key) : [], ['assessment', ...finderAngles.slice(0, 3)]);
  });

  it('is launched once more after one failed attempt, and the run budget blocks before it as before any finder', () => {
    const once = findersAnswered((history) => history.add('attempt.failed', { phase: 'finders', key: 'assessment', workerId: worker(70), reason: 'failed' })).review();
    assert.deepEqual(nextStep(once, idle), { kind: 'launch', units: [assessor] });
    const spend = { usd: 31, charged: 0, lost: 0 };
    assert.deepEqual(nextStep(once, { ...idle, spend }), { kind: 'finish-phase', phase: 'finders', attempt: 1, outcome: 'blocked', blocker: budgetBlocker(spend, 30) });
  });

  it('records its failure after the second, and is never launched again (R13)', () => {
    const twice = findersAnswered((history) => history.add('attempt.failed', { phase: 'finders', key: 'assessment', workerId: worker(70), reason: 'first' }).add('attempt.failed', { phase: 'finders', key: 'assessment', workerId: worker(71), reason: 'second' })).review();
    assert.deepEqual(nextStep(twice, idle), { kind: 'degrade', phase: 'finders', degradations: [{ kind: 'assessment.failed', reason: '2 attempts did not complete: first; second' }] });
    assert.equal(nextStep(findersAnswered(assessorFails).review(), idle).kind, 'finish-phase');
  });

  it('blocks the phase, rather than go on without an assessment, when a worker of it was lost with its engine', () => {
    const lost = findersAnswered((history) => history
      .add('worker.launched', launch(worker(70), 'assessor finders:assessment'))
      .add('worker.lost', { workerId: worker(70), phase: 'finders', key: 'assessment', reason: 'the engine exited while the worker ran' })
      .add('attempt.failed', { phase: 'finders', key: 'assessment', workerId: worker(71), reason: 'second' })).review();
    const step = nextStep(lost, idle);
    assert.ok(step.kind === 'finish-phase' && step.outcome === 'blocked' && step.blocker?.code === 'worker-failed');
  });

  it('finishes the phase degraded when it failed, and completed when it and every finder answered, and the run goes on to the deduplication either way (R13)', () => {
    const wholeFinders = (assess: (history: History) => History): History => {
      const history = findersStarted();
      for (const angle of finderAngles) history.add('candidates.recorded', { phase: 'finders', key: angle, workerId: worker(10 + finderAngles.indexOf(angle)), candidates: [], leads: null, change: null }, 3);
      return assess(history);
    };
    for (const [assess, outcome] of [[assessorAnswers(), 'completed'], [assessorFails, 'degraded']] as const) {
      const history = wholeFinders(assess);
      assert.deepEqual(nextStep(history.review(), idle), { kind: 'finish-phase', phase: 'finders', attempt: 1, outcome, blocker: null });
      assert.deepEqual(nextStep(history.finish('finders', outcome).review(), idle), { kind: 'start-phase', phase: 'deduplication', attempt: 1 });
    }
  });
});

describe('what a run that assesses asks of its workers (R1, R7, PD8, TD5, TD6 of the risk of a change)', () => {
  const context = (state: RunState): PhaseContext => ({
    state,
    worktree: '/w',
    roles: new Map(reviewRoles.map((key) => [key, { key, fragments: [], prompt: `You are ${key}.\n`, sha256: 'b'.repeat(64) }])),
    configuration: { ...configuration, roles: reviewRoles.map((role) => ({ role, model: 'opus', effort: 'high' as const, budgetUsd: 8, timeoutMs: 600_000 })) },
    scopeBlock: () => '## Scope\n\nRepository: /w',
    survey: () => { throw new Error('no survey'); },
    commitMessages: () => ({ kind: 'read', messages: [{ commit: 'c'.repeat(40), message: 'feat: Parse the input' }], withTree: false }),
    evidence: { read: () => Buffer.alloc(0), pathOf: () => '/evidence' },
    newScratch: () => '/scratch/new',
    snapshotCommand: () => '',
    unelevatedEditors: false,
    readerScratch: true,
    withholdShell: true,
    claims: { directoryOf: () => '/claims', command: () => '', live: () => null, caseInsensitive: () => false },
    documentation: () => ({ patches: [], exclude: [] }),
  });

  it('launches the assessor read-only with a shell, with the commit messages, in its own schema', () => {
    const invocation = invocationFor(assessor, context(findersStarted().fold()));
    assert.deepEqual([invocation.access, invocation.shell, invocation.label, invocation.outputSchema], ['read-only', true, 'assessor finders:assessment', assessorOutputSchema]);
    assert.match(invocation.prompt, /^You are assessor\.\n\n## Task\n\nRole: assessor\nUnit: assessment\nPhase: finders\n\nGrade the risk of the change/);
    assert.match(invocation.prompt, /^c{12} feat: Parse the input$/m);
    assert.throws(() => taskFor(assessor, findersStarted().review()), /lists the commit messages of the change and needs them/);
  });

  it('asks its triage for no condition, in the schema without them, and an older run\'s for both', () => {
    const triage: Unit = { phase: 'triage', key: 'SCAN', role: 'triage' };
    const assessed = invocationFor(triage, context(findersStarted().fold()));
    assert.equal(assessed.outputSchema, triageOutputSchemaV2);
    assert.doesNotMatch(assessed.prompt, /publicInterface/);
    const older = invocationFor(triage, context(atVersion9().fold()));
    assert.equal(older.outputSchema, triageOutputSchema);
    assert.match(older.prompt, /publicInterface/);
  });

  it('writes the two conditions in the scope block only as an older triage recorded them', () => {
    assert.match(changeSection(changeReading as unknown as Parameters<typeof changeSection>[0]), /^Public interface: yes, .*\nWide effect: no$/m);
    assert.doesNotMatch(changeSection({ ...changeReadingV2, whyFrom: [...changeReadingV2.whyFrom], restsOn: [...changeReadingV2.restsOn] }), /Public interface|Wide effect/);
  });
});

describe('what a run that assesses records (R9, TD5 of the risk of a change)', () => {
  const reference = { sha256: 'a'.repeat(64), bytes: 1 };
  const receipt = (output: unknown): WorkerReceipt => ({
    workerId: worker(90), outcome: 'completed', error: null, cause: null, detail: null, finish: null,
    process: { exitCode: 0, signal: null, termination: 'exited', startedAt: '2026-12-03T00:00:00.000Z', endedAt: '2026-12-03T00:00:01.000Z' },
    runtime: { name: 'claude', version: '2.1.283', sessionIds: [], usage: null }, denials: [], runs: [], output,
    evidence: { prompt: reference, schema: reference, stdout: reference, stderr: reference, finalMessage: null, output: reference },
  });
  /** The one event that the unit's answer becomes in a run that assesses the one change of src/a.ts. */
  function recorded(t: TestContext, unit: Unit, output: unknown, history = findersStarted()): NewEvent {
    const worktree = repositoryWith(temporaryDirectory(t, 'deep-review-assessor-'), { 'src/a.ts': 'one\n' });
    const state = history.fold();
    const files: ScopeFile[] = [{ path: 'src/a.ts', status: 'modified', symlink: false, before: null, after: null }];
    const events = contributionOf(unit, receipt(output), {
      state: { ...state, scope: { ...state.scope!, head: git(worktree, 'rev-parse', 'HEAD'), files } }, worktree,
      evidence: { put: () => { throw new Error('freezes nothing'); }, read: () => { throw new Error('reads nothing'); } },
      match: () => { throw new Error('compares no file'); }, claims: null, survey: () => { throw new Error('no survey'); }, claimsLost: false, log: () => {},
    } as unknown as Parameters<typeof contributionOf>[2]);
    assert.equal(events.length, 1);
    return events[0]!;
  }

  it('records the assessor\'s answer as checked, under the schema it satisfies, and fails the attempt of an answer the check refuses', (t) => {
    const event = recorded(t, assessor, assessorAnswer(['src/a.ts']));
    assert.deepEqual([event.kind, event.version], ['assessment.recorded', 1]);
    assert.equal(lookupEvent(eventRegistry, event.kind, event.version)?.schema.safeParse(event.payload).success, true);
    const refused = recorded(t, assessor, assessorAnswer(['src/nowhere.ts']));
    assert.equal(refused.kind, 'attempt.failed');
    assert.deepEqual([(refused.payload as { key: string }).key, (refused.payload as { fault: string }).fault], ['assessment', 'unit']);
    assert.match((refused.payload as { reason: string }).reason, /^structural check: The assessment is refused: the reasons name "src\/nowhere\.ts"/);
  });

  it('records the candidates of every unit at version 3, the triage\'s with an account without conditions, and an older run\'s at version 2', (t) => {
    const leads = finderAngles.map((angle) => ({ angle, lead: null }));
    const account = { title: 't', what: 'w', why: null, whyFrom: [], restsOn: [] };
    const units: [Unit, unknown][] = [
      [{ phase: 'triage', key: 'SCAN', role: 'triage' }, { candidates: [], leads, change: account }],
      [{ phase: 'finders', key: 'RIPPLE', role: 'finder-RIPPLE' }, { candidates: [] }],
      [{ phase: 'sweep', key: 'sweep', role: 'sweep' }, { candidates: [] }],
    ];
    for (const [unit, output] of units) {
      const event = recorded(t, unit, output);
      assert.deepEqual([event.kind, event.version], ['candidates.recorded', 3], unit.phase);
      assert.deepEqual((event.payload as { change: unknown }).change, unit.phase === 'triage' ? account : null);
      assert.equal(lookupEvent(eventRegistry, event.kind, event.version)?.schema.safeParse(event.payload).success, true, unit.phase);
      if (unit.phase !== 'triage') assert.equal(recorded(t, unit, output, atVersion9()).version, 2, unit.phase);
    }
  });
});
