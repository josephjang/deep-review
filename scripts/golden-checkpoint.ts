// Write a golden checkpoint fixture: a ledger and evidence store produced by
// this engine, with the fold results and identity a later engine must
// reproduce. Run it when the schema or the event registry changes:
//   npm run golden -- --output test/fixtures/checkpoints/schema-<schema>-<serial>
// The serial advances whenever the registry changes; older fixtures stay and
// must still open, which is the forward-compatibility proof.
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { Checkpoint, type NewEvent } from '../src/checkpoint/checkpoint.ts';
import { reviewVocabularyV1, reviewVocabularyV2, reviewVocabularyV3, reviewVocabularyV4, reviewVocabularyV6, reviewVocabularyV8, reviewVocabularyV9, reviewVocabularyV11, reviewVocabularyV19, type RecordedCandidate, type ReviewConfigurationV1, type ScopeStateV1, type WorkerFinish, type WorkerLaunch } from '../src/checkpoint/events.ts';
import { checkpointIdentity } from '../src/checkpoint/identity.ts';
import { ledgerFileName } from '../src/checkpoint/ledger.ts';
import { finderAngles, type Angle, type Phase } from '../src/review/vocabulary.ts';

const { values } = parseArgs({ options: { output: { type: 'string' } }, strict: true });
if (values.output === undefined) throw new Error('--output DIRECTORY is required');
const output = resolve(values.output);
if (existsSync(output)) throw new Error(`Fixture output must not exist yet: ${output}`);

/** What a phase that finishes blocked records as its blocker. */
interface PhaseBlocker {
  readonly code: string;
  readonly detail: string;
  readonly action: string;
}

/**
 * Appends the reviewed run's events one at a time, as the controller does,
 * so a fixture reader sees one event per sequence; and keeps the launch and
 * finish of each synthetic worker to one line each here.
 */
class ReviewHistory {
  #lastSequence: number;
  readonly #checkpoint: Checkpoint;
  readonly #runId: string;
  readonly #attempts: Record<string, number> = {};

  constructor(checkpoint: Checkpoint, runId: string, lastSequence: number) {
    this.#checkpoint = checkpoint;
    this.#runId = runId;
    this.#lastSequence = lastSequence;
  }

  /** A worker id from a short tag, so the events read against the code that wrote them. */
  id(tag: string): string {
    return `00000000-0000-4000-8000-0000000${tag.padStart(5, '0')}`;
  }

  add(kind: string, payload: unknown, version = 1): void {
    this.addAll([{ kind, version, payload }]);
  }

  /** Append several events in one append, as the engine records what one step decided together. */
  addAll(events: readonly NewEvent[]): void {
    this.#lastSequence = this.#checkpoint.append(this.#runId, this.#lastSequence, events).lastSequence;
  }

  /**
   * Start a phase at `attempt` with a clean worktree check, as the engine
   * now writes them, and nothing more: a phase a stop cuts is never
   * finished, and the next engine starts it again at the next attempt.
   */
  startedAt(phase: Phase, attempt: number): void {
    this.#attempts[phase] = attempt;
    this.add('phase.started', { phase, attempt }, 5);
    this.add('worktree.checked', { phase, attempt, moment: 'start', drifted: false, head: null, files: [], strays: [] }, 6);
  }

  /** Finish a phase at its current attempt, as the engine now writes it. */
  finishedAt(phase: Phase, finish: 'completed' | 'degraded' | PhaseBlocker = 'completed'): void {
    const attempt = this.#attempts[phase] ?? 1;
    const finished = typeof finish === 'string' ? { outcome: finish, blocker: null } : { outcome: 'blocked', blocker: finish };
    this.add('phase.finished', { phase, attempt, ...finished }, 6);
  }

  /** One check's start and its run at version 3 (R3, R4, R7 of resumable runs), at the phase's current attempt: what it ended as and the run it replaces, if any. */
  checkV3(phase: 'baseline-checks' | 'checks' | 'repair-checks' | 'answer-checks', kind: string, command: string, outcome: 'passed' | 'failed' | 'cut' | 'timeout', replaces: { attempt: number; outcome: string } | null = null): void {
    this.#startAndRun(phase, kind, command, outcome, replaces, 1, 3);
  }

  /** One check's start and its run on the base, at versions 2 and 4, the only ones that name the checks on the base (TD7 of the facts before a merge). */
  checkOnBase(kind: string, command: string, outcome: 'passed' | 'failed' | 'timeout'): void {
    this.#startAndRun('base-checks', kind, command, outcome, null, 2, 4);
  }

  #startAndRun(phase: Phase, kind: string, command: string, outcome: 'passed' | 'failed' | 'cut' | 'timeout', replaces: { attempt: number; outcome: string } | null, startedVersion: number, ranVersion: number): void {
    const attempt = this.#attempts[phase] ?? 1;
    this.add('check.started', { phase, attempt, kind, command }, startedVersion);
    const ended = {
      passed: { exitCode: 0, signal: null, termination: 'exited' },
      failed: { exitCode: 1, signal: null, termination: 'exited' },
      cut: { exitCode: 143, signal: null, termination: 'exited' },
      timeout: { exitCode: null, signal: 'SIGKILL', termination: 'killed' },
    }[outcome];
    this.add('check.ran', {
      phase, attempt, kind, command, outcome, ...ended,
      startedAt: '2026-10-19T02:00:00.000Z', endedAt: '2026-10-19T02:00:04.000Z',
      stdout: this.#checkpoint.evidence.put(`${kind} ${outcome}\n`), stderr: this.#checkpoint.evidence.put(''), error: null, replaces,
      // Version 4 records why a run on the base was skipped, which a run that ran was not.
      ...(ranVersion >= 4 ? { skipReason: null } : {}),
    }, ranVersion);
  }

  /** Start a phase at its next attempt with a clean worktree check at version 2, as the fix pass's engine wrote them, run `body`, and finish it. */
  phaseV2(phase: Phase, body: () => void, outcome: 'completed' | 'degraded' = 'completed', check: { strays?: string[]; end?: boolean } = {}): void {
    this.phaseAt(2, phase, body, outcome, check);
  }

  /** The same at version 3, as the survey's engine wrote them. */
  phaseV3(phase: Phase, body: () => void, outcome: 'completed' | 'degraded' = 'completed', check: { strays?: string[]; end?: boolean } = {}): void {
    this.phaseAt(3, phase, body, outcome, check);
  }

  /** The same at version 4, as the decision step's engine wrote them. */
  phaseV4(phase: Phase, body: () => void, outcome: 'completed' | 'degraded' = 'completed', check: { strays?: string[]; end?: boolean } = {}): void {
    this.phaseAt(4, phase, body, outcome, check);
  }

  /** The same as the engine now writes them: started and checked at version 4, finished at version 5, which a blocker of the claims needs. */
  phaseV5(phase: Phase, body: () => void, finish: 'completed' | 'degraded' | PhaseBlocker = 'completed', check: { strays?: string[]; end?: boolean } = {}): void {
    this.phaseAt(4, phase, body, finish, check, 5);
  }

  /** The same as the engine now writes them since answers: started and checked at version 5, finished at version 6, which can name the answer pass's phases. */
  phaseV6(phase: Phase, body: () => void, finish: 'completed' | 'degraded' | PhaseBlocker = 'completed', check: { strays?: string[]; end?: boolean } = {}): void {
    this.phaseAt(5, phase, body, finish, check, 6);
  }

  /**
   * The documentation phase at its next attempt as the engine now writes
   * it: started at version 6, checked at its start and its end and
   * finished at version 7, the only versions that name it (TD5 of the
   * documentation step), with `body` between the two checks.
   */
  documentationPhase(body: () => void): void {
    const attempt = (this.#attempts.documentation ?? 0) + 1;
    this.#attempts.documentation = attempt;
    const check = (moment: 'start' | 'end') => ({ phase: 'documentation', attempt, moment, drifted: false, head: null, files: [], strays: [] });
    this.add('phase.started', { phase: 'documentation', attempt }, 6);
    this.add('worktree.checked', check('start'), 7);
    body();
    this.add('worktree.checked', check('end'), 7);
    this.add('phase.finished', { phase: 'documentation', attempt, outcome: 'completed', blocker: null }, 7);
  }

  /**
   * The checks on the base at their next attempt as the engine now writes
   * them: started at version 7, checked at their start and finished at
   * version 8, the only versions that name the phase (TD7 of the facts
   * before a merge), with `body` between. A run on the base never edits
   * the reviewed worktree, so the phase has no end check.
   */
  basePhase(body: () => void): void {
    const attempt = (this.#attempts['base-checks'] ?? 0) + 1;
    this.#attempts['base-checks'] = attempt;
    this.add('phase.started', { phase: 'base-checks', attempt }, 7);
    this.add('worktree.checked', { phase: 'base-checks', attempt, moment: 'start', drifted: false, head: null, files: [], strays: [] }, 8);
    body();
    this.add('phase.finished', { phase: 'base-checks', attempt, outcome: 'completed', blocker: null }, 8);
  }

  /** Start a phase at its next attempt at version 3 with a clean check and finish it blocked, as a survey that blocks does. */
  blockedV3(phase: Phase, body: () => void, blocker: PhaseBlocker): void {
    this.phaseAt(3, phase, body, blocker);
  }

  /**
   * Start a phase at its next attempt with a clean worktree check at
   * `version`, run `body`, optionally check the worktree again at the end,
   * and finish it at `finishedVersion`, `version` unless given:
   * `completed` or `degraded`, or `blocked` on a blocker.
   */
  phaseAt(version: 2 | 3 | 4 | 5, phase: Phase, body: () => void, finish: 'completed' | 'degraded' | PhaseBlocker = 'completed', check: { strays?: string[]; end?: boolean } = {}, finishedVersion: number = version): void {
    const number = (this.#attempts[phase] ?? 0) + 1;
    this.#attempts[phase] = number;
    this.add('phase.started', { phase, attempt: number }, version);
    this.add('worktree.checked', { phase, attempt: number, moment: 'start', drifted: false, head: null, files: [], strays: [] }, version);
    body();
    if (check.end === true) this.add('worktree.checked', { phase, attempt: number, moment: 'end', drifted: false, head: null, files: [], strays: check.strays ?? [] }, version);
    const finished = typeof finish === 'string' ? { outcome: finish, blocker: null } : { outcome: 'blocked', blocker: finish };
    this.add('phase.finished', { phase, attempt: number, ...finished }, finishedVersion);
  }

  /** One check as it ran in a checks phase, four seconds long, at version 1 unless another is given. */
  check(phase: 'baseline-checks' | 'checks' | 'repair-checks' | 'answer-checks', kind: string, command: string, outcome: 'passed' | 'failed', version = 1): void {
    const attempt = this.#attempts[phase] ?? 1;
    this.add('check.ran', {
      phase, attempt, kind, command, outcome,
      exitCode: outcome === 'passed' ? 0 : 1, signal: null, termination: 'exited',
      startedAt: '2026-10-01T02:00:00.000Z', endedAt: '2026-10-01T02:00:04.000Z',
      stdout: this.#checkpoint.evidence.put(`${kind} ${outcome}\n`), stderr: this.#checkpoint.evidence.put(''), error: null,
    }, version);
  }

  /** A file's state frozen as a blob. */
  frozen(text: string): { blob: { sha256: string; bytes: number } } {
    return { blob: this.#checkpoint.evidence.put(text) };
  }

  configure(): void {
    const role = (name: string, tier: 'strong' | 'fast', effort: 'high' | 'medium' = 'high') => ({ role: name, model: tier === 'strong' ? 'opus' : 'sonnet', effort, budgetUsd: 8, timeoutMs: 600_000 });
    const configuration: ReviewConfigurationV1 = {
      runtime: 'claude',
      executable: '/fixture/bin/claude',
      executableArgs: [],
      version: '2.1.283',
      models: { strong: 'opus', fast: 'sonnet' },
      roles: [
        role('triage', 'strong'),
        ...finderAngles.map((angle) => role(`finder-${angle}`, ['REMOVALS', 'DESIGN', 'ALTITUDE'].includes(angle) ? 'strong' : 'fast', angle === 'CONVENTIONS' ? 'medium' : 'high')),
        role('deduplication', 'strong'),
        role('verifier', 'strong'),
        role('sweep', 'strong'),
        role('merge-rank', 'strong'),
      ],
      rolesDigest: '4'.repeat(64),
      concurrency: 4,
      runBudgetUsd: 30,
    };
    this.add('review.configured', configuration);
  }

  /** Start the phase at its next attempt with a clean worktree check, run `body`, and finish it. */
  phase(phase: Phase, body: () => void, outcome: 'completed' | 'degraded' = 'completed', attempt?: number): void {
    const number = attempt ?? (this.#attempts[phase] ?? 0) + 1;
    this.#attempts[phase] = number;
    this.add('phase.started', { phase, attempt: number });
    this.add('worktree.checked', { phase, attempt: number, drifted: false, files: [] });
    body();
    this.add('phase.finished', { phase, attempt: number, outcome, blocker: null });
  }

  candidate(id: string, angle: Angle, line: number): RecordedCandidate {
    return { id, angle, file: 'src/changed.ts', line, located: true, inScope: true, rawFile: 'src/changed.ts', rawLine: line, summary: `${id}: what is wrong at line ${String(line)}`, detail: `${id}: the failure or the value, as the angle asks` };
  }

  launch(tag: string, label: string): void {
    const workerId = this.id(tag);
    const launch: WorkerLaunch = {
      workerId,
      label,
      runtime: 'claude',
      executable: '/fixture/bin/claude',
      executableArgs: [],
      version: '2.1.283',
      model: label.startsWith('finder-RIPPLE') || label.startsWith('finder-FOOTGUNS') ? 'sonnet' : 'opus',
      effort: 'high',
      access: 'read-only',
      shell: true,
      sessionId: `11111111-2222-4333-8444-${tag.padStart(12, '0')}`,
      resumes: null,
      scratch: `/fixture/scratch/${workerId}`,
      budgetUsd: 8,
      timeoutMs: 600_000,
      prompt: this.#checkpoint.evidence.put(`You are ${label}.\n`),
      schema: this.#checkpoint.evidence.put('{"type":"object","properties":{},"required":[],"additionalProperties":false}'),
    };
    this.add('worker.launched', launch);
  }

  finishWorker(tag: string, outcome: 'completed' | 'failed' | 'timeout' = 'completed'): void {
    const finish: WorkerFinish = {
      workerId: this.id(tag),
      outcome,
      exitCode: outcome === 'completed' ? 0 : outcome === 'failed' ? 1 : null,
      signal: outcome === 'timeout' ? 'SIGKILL' : null,
      termination: outcome === 'timeout' ? 'killed' : 'exited',
      startedAt: '2026-09-27T01:00:00.000Z',
      endedAt: '2026-09-27T01:00:30.000Z',
      sessionIds: [`11111111-2222-4333-8444-${tag.padStart(12, '0')}`],
      usage: outcome === 'completed' ? '{"usage":{"input_tokens":800,"cache_read_input_tokens":200,"cache_creation_input_tokens":0,"output_tokens":100},"modelUsage":null,"total_cost_usd":0.5}' : null,
      denials: [],
      error: outcome === 'completed' ? null : outcome === 'failed' ? 'The answer does not match the output schema' : 'The worker ran past its timeout of 600000 ms and was killed with its process tree',
      stdout: this.#checkpoint.evidence.put(outcome === 'completed' ? '{"type":"result","subtype":"success"}\n' : ''),
      stderr: this.#checkpoint.evidence.put(''),
      finalMessage: null,
      output: outcome === 'completed' ? this.#checkpoint.evidence.put('{}') : null,
    };
    this.add('worker.finished', finish);
  }
}

// Deterministic time and ids, so the fixture's expected state is stable text.
let tick = 0;
let nextId = 0;
const checkpoint = Checkpoint.open(output, {
  engine: 'golden',
  clock: () => `2026-09-26T00:00:${String(tick++).padStart(2, '0')}.000Z`,
  ids: () => `00000000-0000-4000-8000-${String(nextId++).padStart(12, '0')}`,
});
try {
  const active = checkpoint.createRun({ worktree: '/fixture/active' });
  const closed = checkpoint.createRun({ worktree: '/fixture/abandoned' });
  // A synthetic scope, so the fixture needs no git repository: one modified
  // file with both states frozen, one added file too large to freeze, one
  // deleted file, and the patch a reader would see.
  const scope: ScopeStateV1 = {
    mode: 'worktree',
    request: { paths: [] },
    base: '1111111111111111111111111111111111111111',
    head: '2222222222222222222222222222222222222222',
    files: [
      { path: 'src/changed.ts', status: 'modified', symlink: false, before: { blob: checkpoint.evidence.put('before\n') }, after: { blob: checkpoint.evidence.put('after\n') } },
      { path: 'assets/huge.bin', status: 'added', symlink: false, before: null, after: { oversized: { sha256: '3'.repeat(64), size: 9_000_000 } } },
      { path: 'src/removed.ts', status: 'deleted', symlink: false, before: { blob: checkpoint.evidence.put('removed\n') }, after: null },
    ],
    patch: checkpoint.evidence.put('--- a/src/changed.ts\n+++ b/src/changed.ts\n@@ -1 +1 @@\n-before\n+after\n'),
  };
  const scoped = checkpoint.append(active.id, active.lastSequence, [{ kind: 'scope.captured', version: 1, payload: scope }]);
  // Two synthetic workers on the active run: one finished with every piece
  // of evidence a receipt holds, one launched and still running, as a worker
  // whose launcher died would be.
  const launch = (workerId: string, runtime: string, sessionId: string | null): WorkerLaunch => ({
    workerId,
    label: `golden ${runtime} worker`,
    runtime,
    executable: `/fixture/bin/${runtime}`,
    executableArgs: [],
    version: '1.2.3',
    model: 'fixture-model',
    effort: 'high',
    access: 'read-only',
    shell: true,
    sessionId,
    resumes: null,
    scratch: `/fixture/checkpoint/scratch/${workerId}`,
    budgetUsd: runtime === 'claude' ? 1.5 : null,
    timeoutMs: 600_000,
    prompt: checkpoint.evidence.put(`Review the change as ${runtime}.\n`),
    schema: checkpoint.evidence.put('{"type":"object","properties":{"answer":{"type":"string"}},"required":["answer"],"additionalProperties":false}'),
  });
  const finishedId = '00000000-0000-4000-8000-00000000f001';
  const runningId = '00000000-0000-4000-8000-00000000f002';
  const session = '11111111-2222-4333-8444-555555555555';
  const finish: WorkerFinish = {
    workerId: finishedId,
    outcome: 'completed',
    exitCode: 0,
    signal: null,
    termination: 'exited',
    startedAt: '2026-09-27T00:00:00.000Z',
    endedAt: '2026-09-27T00:01:00.000Z',
    sessionIds: [session],
    usage: '{"input_tokens":12,"output_tokens":3}',
    denials: [{ tool: 'Bash', detail: 'rm -rf build' }],
    error: null,
    stdout: checkpoint.evidence.put('{"type":"result","subtype":"success"}\n'),
    stderr: checkpoint.evidence.put(''),
    finalMessage: null,
    output: checkpoint.evidence.put('{"answer":"ok"}'),
  };
  checkpoint.append(active.id, scoped.lastSequence, [
    { kind: 'worker.launched', version: 1, payload: launch(finishedId, 'claude', session) },
    { kind: 'worker.finished', version: 1, payload: finish },
    { kind: 'worker.launched', version: 1, payload: launch(runningId, 'codex', null) },
  ]);
  checkpoint.append(closed.id, closed.lastSequence, [{ kind: 'run.abandoned', version: 1, payload: { reason: 'fixture run closed on purpose' } }]);
  // A third run through every kind of the read-only review: a triage, a
  // finder phase degraded by an angle that failed twice, with a lost worker
  // whose angle answered on its second attempt and a candidate on an
  // unchanged caller outside the change, deduplication, verification,
  // a sweep whose one group goes unverified, a budget block that a raised
  // budget and a later start clear, a ranking and the report.
  const reviewed = checkpoint.createRun({ worktree: '/fixture/reviewed' });
  const reviewScope: ScopeStateV1 = { ...scope, files: [scope.files[0]!], request: { paths: ['src'] } };
  const review = new ReviewHistory(checkpoint, reviewed.id, checkpoint.append(reviewed.id, reviewed.lastSequence, [{ kind: 'scope.captured', version: 1, payload: reviewScope }]).lastSequence);
  review.configure();
  review.phase('triage', () => {
    review.launch('001', 'triage triage:SCAN');
    review.finishWorker('001');
    review.add('candidates.recorded', { phase: 'triage', key: 'SCAN', workerId: review.id('001'), candidates: [review.candidate('SCAN-1', 'SCAN', 2)], leads: finderAngles.map((angle) => ({ angle, lead: angle === 'RIPPLE' ? 'callers of changed()' : null })) });
  });
  review.phase('finders', () => {
    review.launch('002', 'finder-RIPPLE finders:RIPPLE');
    review.finishWorker('002');
    review.add('candidates.recorded', { phase: 'finders', key: 'RIPPLE', workerId: review.id('002'), candidates: [review.candidate('RIPPLE-1', 'RIPPLE', 2), review.candidate('RIPPLE-2', 'RIPPLE', 1), { ...review.candidate('RIPPLE-3', 'RIPPLE', 7), file: 'src/caller.ts', inScope: false, rawFile: '/fixture/reviewed/src/caller.ts' }], leads: null });
    review.launch('003', 'finder-FOOTGUNS finders:FOOTGUNS');
    review.finishWorker('003', 'failed');
    review.add('attempt.failed', { phase: 'finders', key: 'FOOTGUNS', workerId: review.id('003'), reason: 'failed: The answer does not match the output schema' });
    review.launch('004', 'finder-FOOTGUNS finders:FOOTGUNS');
    review.finishWorker('004', 'timeout');
    review.add('attempt.failed', { phase: 'finders', key: 'FOOTGUNS', workerId: review.id('004'), reason: 'timeout: The worker ran past its timeout of 600000 ms' });
    review.add('angle.failed', { angle: 'FOOTGUNS', reason: 'two attempts did not complete: failed; timeout' });
    // WRAPPERS loses its first worker with the engine, which uses one of its attempts; its second answers below.
    review.launch('005', 'finder-WRAPPERS finders:WRAPPERS');
    review.add('worker.lost', { workerId: review.id('005'), phase: 'finders', key: 'WRAPPERS', reason: 'the engine exited while the worker ran' });
    for (const angle of finderAngles.filter((name) => name !== 'RIPPLE' && name !== 'FOOTGUNS')) {
      const workerId = `0${String(10 + finderAngles.indexOf(angle))}`;
      review.launch(workerId, `finder-${angle} finders:${angle}`);
      review.finishWorker(workerId);
      review.add('candidates.recorded', { phase: 'finders', key: angle, workerId: review.id(workerId), candidates: [], leads: null });
    }
  }, 'degraded');
  review.phase('deduplication', () => {
    review.launch('020', 'deduplication deduplication:deduplication');
    review.finishWorker('020');
    review.add('deduplication.recorded', { phase: 'deduplication', workerId: review.id('020'), groups: [{ members: ['SCAN-1', 'RIPPLE-1'], keep: 'RIPPLE-1', reason: 'the same null dereference, at the same line' }] });
  });
  review.phase('verification', () => {
    // The unchanged caller sorts before the changed file, so its group comes first.
    review.add('verification.planned', { phase: 'verification', groups: [{ id: 'g1', candidateIds: ['RIPPLE-3'] }, { id: 'g2', candidateIds: ['RIPPLE-2', 'RIPPLE-1'] }] });
    review.launch('021', 'verifier verification:g1');
    review.finishWorker('021');
    review.add('verdicts.recorded', { phase: 'verification', groupId: 'g1', workerId: review.id('021'), verdicts: [{ id: 'RIPPLE-3', verdict: 'PLAUSIBLE', evidence: 'line 7 passes the result of changed() on unchecked' }] });
    review.launch('022', 'verifier verification:g2');
    review.finishWorker('022');
    review.add('verdicts.recorded', { phase: 'verification', groupId: 'g2', workerId: review.id('022'), verdicts: [{ id: 'RIPPLE-2', verdict: 'REFUTED', evidence: 'line 1 is a comment' }, { id: 'RIPPLE-1', verdict: 'CONFIRMED', evidence: 'line 2 dereferences the null returned above' }] });
  });
  // The sweep blocks on the run budget once; the next invocation raises the
  // budget in force, and its start clears the blocker.
  review.add('phase.started', { phase: 'sweep', attempt: 1 });
  review.add('worktree.checked', { phase: 'sweep', attempt: 1, drifted: false, files: [] });
  review.add('phase.finished', { phase: 'sweep', attempt: 1, outcome: 'blocked', blocker: { code: 'budget', detail: 'spent 31.20 USD of 30.00 USD', action: 'run the command again with --budget-usd above 31.20, or abandon the run' } });
  review.add('limits.changed', { concurrency: 4, runBudgetUsd: 60 });
  review.phase('sweep', () => {
    review.launch('030', 'sweep sweep:sweep');
    review.finishWorker('030');
    review.add('candidates.recorded', { phase: 'sweep', key: 'sweep', workerId: review.id('030'), candidates: [{ ...review.candidate('SWEEP-1', 'DESIGN', 1), file: null, line: null, located: false, inScope: false, rawFile: 'C:\\elsewhere\\changed.ts' }], leads: null });
  }, 'completed', 2);
  review.phase('sweep-deduplication', () => {});
  review.phase('sweep-verification', () => {
    review.add('verification.planned', { phase: 'sweep-verification', groups: [{ id: 'g1', candidateIds: ['SWEEP-1'] }] });
    review.launch('031', 'verifier sweep-verification:g1');
    review.finishWorker('031', 'failed');
    review.add('attempt.failed', { phase: 'sweep-verification', key: 'g1', workerId: review.id('031'), reason: 'failed: The answer does not match the output schema' });
    review.launch('032', 'verifier sweep-verification:g1');
    review.finishWorker('032', 'failed');
    review.add('attempt.failed', { phase: 'sweep-verification', key: 'g1', workerId: review.id('032'), reason: 'failed: Claude Code printed no result envelope' });
    review.add('group.unverified', { phase: 'sweep-verification', groupId: 'g1', reason: 'two attempts did not complete' });
  }, 'degraded');
  review.phase('merge-rank', () => {
    review.launch('040', 'merge-rank merge-rank:merge-rank');
    review.finishWorker('040');
    review.add('ranking.recorded', { workerId: review.id('040'), findings: [
      { id: 'RIPPLE-1', members: [], severity: 'major', summary: 'changed() dereferences a null on the empty path', reason: 'a crash on reachable input' },
      { id: 'RIPPLE-3', members: [], severity: 'minor', summary: 'the caller in src/caller.ts passes the null from changed() on', reason: 'the crash reaches a second site' },
      { id: 'SWEEP-1', members: [], severity: 'minor', summary: 'the two branches of changed() duplicate their parsing', reason: 'one helper reads better' },
    ] });
  });
  review.phase('report', () => {
    // The failed, the timed-out and the lost finder, and the two failed verifiers, reported no cost.
    const spend = (workers: number, costUnreported = 0) => ({ workers, seconds: workers * 30, costUsd: workers * 0.5, costUnreported, inputTokens: workers * 1000, cachedInputTokens: workers * 200, outputTokens: workers * 100 });
    const workersPerPhase: Record<(typeof reviewVocabularyV1.phases)[number], number> = { triage: 1, finders: 10, deduplication: 1, verification: 2, sweep: 1, 'sweep-deduplication': 0, 'sweep-verification': 2, 'merge-rank': 1, report: 0 };
    const unreportedPerPhase: Partial<Record<(typeof reviewVocabularyV1.phases)[number], number>> = { finders: 3, 'sweep-verification': 2 };
    review.add('report.written', {
      report: checkpoint.evidence.put('# Deep review\n\nfixture report\n'),
      statistics: { phases: reviewVocabularyV1.phases.map((phase) => ({ phase, ...spend(workersPerPhase[phase], unreportedPerPhase[phase]) })), total: spend(18, 5), budgetApplied: true },
    });
  });
  // A fourth run through the fix pass, every event at the version the
  // engine wrote before the survey arrived, the configuration at version
  // 2, which reads as a Claude Code run with no survey and no Codex Windows
  // sandbox: a review whose plan holds one held finding and
  // two clusters, one of three findings run as three batches of one, its
  // second batch timing out after one snapshot, whose edits are recorded
  // with the failure and verified by the retry, its third not attempted
  // once the run budget was reached; a finding blocked on the other
  // cluster's file, taken by a second round that the budget leaves
  // unattempted too; a lint check that rewrites a file at baseline and a
  // test that fails there; a fixer that reports an edit to the other
  // cluster's file (a violation) and leaves a stray; the lint the fixers
  // broke, repaired, and the test still failing; the report with one patch
  // per revision; and the commits built from it afterwards.
  const fixedRun = checkpoint.createRun({ worktree: '/fixture/fixed' });
  const fixScope: ScopeStateV1 = { ...scope, files: [scope.files[0]!], request: { paths: [] } };
  const fix = new ReviewHistory(checkpoint, fixedRun.id, checkpoint.append(fixedRun.id, fixedRun.lastSequence, [{ kind: 'scope.captured', version: 1, payload: fixScope }]).lastSequence);
  const pinned = (name: string, tier: 'strong' | 'fast', effort: 'high' | 'medium' = 'high', timeoutMs = 600_000) => ({ role: name, model: tier === 'strong' ? 'opus' : 'sonnet', effort, budgetUsd: 8, timeoutMs });
  fix.add('review.configured', {
    runtime: 'claude',
    executable: '/fixture/bin/claude',
    executableArgs: [],
    version: '2.1.283',
    models: { strong: 'opus', fast: 'sonnet' },
    roles: [
      pinned('triage', 'strong'),
      ...finderAngles.map((angle) => pinned(`finder-${angle}`, ['REMOVALS', 'DESIGN', 'ALTITUDE'].includes(angle) ? 'strong' : 'fast', angle === 'CONVENTIONS' ? 'medium' : 'high')),
      pinned('deduplication', 'strong'),
      pinned('verifier', 'strong'),
      pinned('sweep', 'strong'),
      pinned('merge-rank', 'strong'),
      pinned('fixer', 'strong', 'high', 1_200_000),
    ],
    rolesDigest: '5'.repeat(64),
    concurrency: 4,
    runBudgetUsd: 30,
    fix: true,
    checks: { timeoutMs: 1_200_000 },
    // One finding per batch, so the cluster of three findings runs as three batches, one after another.
    fixes: { batchSize: 1 },
  }, 2);
  const checks = { build: 'npm run build', lint: 'npm run lint:check', test: 'npm run test' };
  fix.add('checks.planned', {
    checks: [
      { kind: 'build', command: checks.build, origin: 'package', reason: null },
      { kind: 'typecheck', command: null, origin: 'none', reason: 'no --check flag, Taskfile task, Makefile target, justfile recipe, package.json script or language default names it' },
      { kind: 'lint', command: checks.lint, origin: 'package', reason: null },
      { kind: 'test', command: checks.test, origin: 'package', reason: null },
    ],
    manager: 'npm',
  });
  fix.phaseV2('triage', () => {
    fix.launch('101', 'triage triage:SCAN');
    fix.finishWorker('101');
    fix.add('candidates.recorded', { phase: 'triage', key: 'SCAN', workerId: fix.id('101'), candidates: [fix.candidate('SCAN-1', 'SCAN', 1), fix.candidate('SCAN-2', 'SCAN', 1), fix.candidate('SCAN-3', 'SCAN', 1)], leads: finderAngles.map((angle) => ({ angle, lead: null })) });
  });
  fix.phaseV2('finders', () => {
    for (const angle of finderAngles) {
      const tag = String(110 + finderAngles.indexOf(angle));
      fix.launch(tag, `finder-${angle} finders:${angle}`);
      fix.finishWorker(tag);
      const found = angle === 'RIPPLE'
        ? [{ ...fix.candidate('RIPPLE-1', 'RIPPLE', 3), file: 'src/caller.ts', inScope: false, rawFile: 'src/caller.ts' }]
        : angle === 'DESIGN' ? [fix.candidate('DESIGN-1', 'DESIGN', 1)] : [];
      fix.add('candidates.recorded', { phase: 'finders', key: angle, workerId: fix.id(tag), candidates: found, leads: null });
    }
  });
  fix.phaseV2('deduplication', () => {
    fix.launch('120', 'deduplication deduplication:deduplication');
    fix.finishWorker('120');
    fix.add('deduplication.recorded', { phase: 'deduplication', workerId: fix.id('120'), groups: [] });
  });
  fix.phaseV2('verification', () => {
    fix.add('verification.planned', { phase: 'verification', groups: [{ id: 'g1', candidateIds: ['RIPPLE-1'] }, { id: 'g2', candidateIds: ['DESIGN-1', 'SCAN-1', 'SCAN-2', 'SCAN-3'] }] });
    fix.launch('121', 'verifier verification:g1');
    fix.finishWorker('121');
    fix.add('verdicts.recorded', { phase: 'verification', groupId: 'g1', workerId: fix.id('121'), verdicts: [{ id: 'RIPPLE-1', verdict: 'CONFIRMED', evidence: 'line 3 passes the null on' }] });
    fix.launch('122', 'verifier verification:g2');
    fix.finishWorker('122');
    fix.add('verdicts.recorded', { phase: 'verification', groupId: 'g2', workerId: fix.id('122'), verdicts: [{ id: 'DESIGN-1', verdict: 'PLAUSIBLE', evidence: 'the helper would read better' }, { id: 'SCAN-1', verdict: 'CONFIRMED', evidence: 'line 1 dereferences the null' }, { id: 'SCAN-2', verdict: 'CONFIRMED', evidence: 'line 1 also skips the guard' }, { id: 'SCAN-3', verdict: 'CONFIRMED', evidence: 'line 1 logs the raw value' }] });
  });
  fix.phaseV2('sweep', () => {
    fix.launch('130', 'sweep sweep:sweep');
    fix.finishWorker('130');
    fix.add('candidates.recorded', { phase: 'sweep', key: 'sweep', workerId: fix.id('130'), candidates: [], leads: null });
  });
  fix.phaseV2('sweep-deduplication', () => {});
  fix.phaseV2('sweep-verification', () => {
    fix.add('verification.planned', { phase: 'sweep-verification', groups: [] });
  });
  fix.phaseV2('merge-rank', () => {
    fix.launch('140', 'merge-rank merge-rank:merge-rank');
    fix.finishWorker('140');
    fix.add('ranking.recorded', { workerId: fix.id('140'), findings: [
      { id: 'SCAN-1', members: [], severity: 'major', summary: 'changed() dereferences a null', reason: 'a crash on reachable input' },
      { id: 'RIPPLE-1', members: [], severity: 'minor', summary: 'the caller passes the null on', reason: 'the crash reaches a second site' },
      { id: 'SCAN-2', members: [], severity: 'minor', summary: 'changed() skips its guard', reason: 'the guard is part of the fix' },
      { id: 'SCAN-3', members: [], severity: 'minor', summary: 'changed() logs the raw value', reason: 'the log leaks the input' },
      { id: 'DESIGN-1', members: [], severity: 'minor', summary: 'extract the helper', reason: 'one helper reads better' },
    ] });
  });
  // The lint check rewrites the changed file at baseline, and the test fails there already.
  fix.phaseV2('baseline-checks', () => {
    fix.check('baseline-checks', 'build', checks.build, 'passed');
    fix.check('baseline-checks', 'lint', checks.lint, 'passed');
    fix.add('tree.revised', { phase: 'baseline-checks', source: { kind: 'check', check: 'lint' }, change: { findings: [], message: { subject: 'chore: apply the lint check\'s rewrite', body: 'The lint check rewrote these files.' } }, files: [{ path: 'src/changed.ts', status: 'modified', before: fix.frozen('after\n'), beforeSymlink: false, symlink: false, after: fix.frozen('after;\n') }] });
    fix.check('baseline-checks', 'test', checks.test, 'failed');
  });
  const message = (subject: string) => ({ subject, body: `Why: ${subject}.` });
  const finding = (id: string, status: 'applied' | 'already-applied' | 'deferred' | 'blocked', files: string[], subject: string | null, requiredFiles: string[] = []) => ({
    id, status, file: files[0] ?? 'src/changed.ts', line: 1, note: `${id} ${status}`, message: subject === null ? null : message(subject), files,
    corrections: [], validation: [{ method: 'old-code', source: 'test/changed.test.ts', evidence: 'red before the fix, green after' }], requiredFiles,
  });
  fix.phaseV2('fixes', () => {
    fix.add('fixes.planned', {
      routes: [{ id: 'SCAN-1', route: 'fixer' }, { id: 'RIPPLE-1', route: 'fixer' }, { id: 'SCAN-2', route: 'fixer' }, { id: 'SCAN-3', route: 'fixer' }, { id: 'DESIGN-1', route: 'held' }],
      clusters: [{ id: 'c1', findingIds: ['SCAN-1', 'SCAN-2', 'SCAN-3'], files: ['src/changed.ts'] }, { id: 'c2', findingIds: ['RIPPLE-1'], files: ['src/caller.ts'] }],
      batches: [
        { key: 'c1-1', cluster: 'c1', findingIds: ['SCAN-1'] },
        { key: 'c2-1', cluster: 'c2', findingIds: ['RIPPLE-1'] },
        { key: 'c1-2', cluster: 'c1', findingIds: ['SCAN-2'] },
        { key: 'c1-3', cluster: 'c1', findingIds: ['SCAN-3'] },
      ],
    });
    fix.launch('150', 'fixer fixes:c1-1');
    fix.finishWorker('150');
    fix.add('fix.recorded', { phase: 'fixes', key: 'c1-1', workerId: fix.id('150'), findings: [finding('SCAN-1', 'applied', ['src/caller.ts', 'src/changed.ts', 'test/changed.test.ts'], 'fix: Guard the null in changed()')], drift: [{ file: 'README.md', what: 'changed() no longer throws on null' }], tests: [{ file: 'test/changed.test.ts', covers: 'changed(null) returns 0' }], suite: { result: 'pass', command: 'npm test', failures: '' }, violations: ['src/caller.ts'] });
    fix.add('tree.revised', { phase: 'fixes', source: { kind: 'fix', key: 'c1-1', workerId: fix.id('150') }, change: { findings: ['SCAN-1'], message: message('fix: Guard the null in changed()') }, files: [
      // src/caller.ts is outside the change: its state before is what the scope's head held.
      { path: 'src/caller.ts', status: 'modified', before: fix.frozen('caller(null);\n'), beforeSymlink: false, symlink: false, after: fix.frozen('caller();\n') },
      { path: 'src/changed.ts', status: 'modified', before: fix.frozen('after;\n'), beforeSymlink: false, symlink: false, after: fix.frozen('after; // guarded\n') },
      { path: 'test/changed.test.ts', status: 'created', before: null, beforeSymlink: false, symlink: false, after: fix.frozen('test();\n') },
    ] });
    fix.launch('151', 'fixer fixes:c2-1');
    fix.finishWorker('151');
    fix.add('fix.recorded', { phase: 'fixes', key: 'c2-1', workerId: fix.id('151'), findings: [finding('RIPPLE-1', 'blocked', [], null, ['src/changed.ts'])], drift: [], tests: [], suite: { result: 'not-run', command: '', failures: '' }, violations: [] });
    // c1's later batches run once c1-1 settled, on the tree it left.
    // c1-2's first attempt times out after snapshotting SCAN-2; its edits are recorded with the failure, and the retry
    // verifies them as already applied and gives the message their commit carries.
    fix.launch('152', 'fixer fixes:c1-2');
    fix.finishWorker('152', 'timeout');
    fix.add('attempt.failed', { phase: 'fixes', key: 'c1-2', workerId: fix.id('152'), reason: 'timeout: The worker ran past its timeout of 1200000 ms' }, 2);
    fix.add('tree.revised', { phase: 'fixes', source: { kind: 'attempt', key: 'c1-2', workerId: fix.id('152') }, change: { findings: ['SCAN-2'], message: { subject: 'chore: keep the edits an unfinished attempt made for SCAN-2', body: 'An attempt of batch c1-2 ended without an answer after snapshotting SCAN-2.' } }, files: [
      { path: 'src/changed.ts', status: 'modified', before: fix.frozen('after; // guarded\n'), beforeSymlink: false, symlink: false, after: fix.frozen('after; // guarded, checked\n') },
    ] });
    fix.launch('154', 'fixer fixes:c1-2');
    fix.finishWorker('154');
    fix.add('fix.recorded', { phase: 'fixes', key: 'c1-2', workerId: fix.id('154'), findings: [finding('SCAN-2', 'already-applied', ['src/changed.ts'], 'fix: Check the guard in changed()')], drift: [], tests: [], suite: { result: 'pass', command: 'npm test', failures: '' }, violations: [] });
    // The run budget is reached before c1-3 launches: it is not attempted, and the pass goes on to its checks and report.
    fix.add('unit.unattempted', { phase: 'fixes', key: 'c1-3', cause: 'budget', reason: 'spent 30.10 USD of the 30.00 USD run budget' });
    // RIPPLE-1 was blocked on c1's file, so the second round takes it into c3, owning both files; the budget is spent, so c3-1 is not attempted either.
    fix.add('fixes.replanned', { blocked: [{ id: 'RIPPLE-1', requiredFiles: ['src/changed.ts'] }], clusters: [{ id: 'c3', findingIds: ['RIPPLE-1'], files: ['src/caller.ts', 'src/changed.ts'] }], batches: [{ key: 'c3-1', cluster: 'c3', findingIds: ['RIPPLE-1'] }] });
    fix.add('unit.unattempted', { phase: 'fixes', key: 'c3-1', cause: 'budget', reason: 'spent 30.10 USD of the 30.00 USD run budget' });
  }, 'degraded', { end: true, strays: ['notes.txt'] });
  // The fixers broke lint, which the repair takes; test failed before any fix and still fails, so the
  // repair reads it too and finds every failure there before (R24).
  fix.phaseV2('checks', () => {
    fix.check('checks', 'build', checks.build, 'passed');
    fix.check('checks', 'lint', checks.lint, 'failed');
    fix.check('checks', 'test', checks.test, 'failed');
  });
  fix.phaseV2('repair', () => {
    fix.launch('160', 'fixer repair:repair');
    fix.finishWorker('160');
    fix.add('fix.recorded', { phase: 'repair', key: 'repair', workerId: fix.id('160'), findings: [finding('lint', 'applied', ['src/changed.ts'], 'style: Format the guard as lint asks'), finding('test', 'deferred', [], null)], drift: [], tests: [], suite: { result: 'pass', command: 'npm run lint:check', failures: '' }, violations: [] });
    fix.add('tree.revised', { phase: 'repair', source: { kind: 'fix', key: 'repair', workerId: fix.id('160') }, change: { findings: ['lint'], message: message('style: Format the guard as lint asks') }, files: [{ path: 'src/changed.ts', status: 'modified', before: fix.frozen('after; // guarded, checked\n'), beforeSymlink: false, symlink: false, after: fix.frozen('after; /* guarded */\n') }] });
  }, 'completed', { end: true });
  fix.phaseV2('repair-checks', () => {
    fix.check('repair-checks', 'build', checks.build, 'passed');
    fix.check('repair-checks', 'lint', checks.lint, 'passed');
    fix.check('repair-checks', 'test', checks.test, 'failed');
  });
  fix.phaseV2('report', () => {
    const spend = (workers: number) => ({ workers, seconds: workers * 30, costUsd: workers * 0.5, costUnreported: 0, inputTokens: workers * 1000, cachedInputTokens: workers * 200, outputTokens: workers * 100 });
    const workersPerPhase: Record<(typeof reviewVocabularyV2.phases)[number], number> = { triage: 1, finders: 9, deduplication: 1, verification: 2, sweep: 1, 'sweep-deduplication': 0, 'sweep-verification': 0, 'merge-rank': 1, 'baseline-checks': 0, fixes: 4, checks: 0, repair: 1, 'repair-checks': 0, report: 0 };
    fix.add('report.written', {
      report: checkpoint.evidence.put('# Deep review report\n\nfixture report of a fix run\n'),
      statistics: { phases: reviewVocabularyV2.phases.map((phase) => ({ phase, ...spend(workersPerPhase[phase]), ...(['baseline-checks', 'checks', 'repair-checks'].includes(phase) ? { seconds: 12 } : {}) })), total: spend(20), budgetApplied: true },
      patches: ['lint rewrite', 'guard', 'check the guard', 'format'].map((name) => checkpoint.evidence.put(`From 0000000000000000000000000000000000000000 Mon Sep 17 00:00:00 2001\nSubject: [PATCH] ${name}\n\n---\n`)),
    }, 2);
  });
  fix.add('commits.created', {
    commits: [
      { sha: 'a'.repeat(40), revision: 'change', subject: 'feat: The change under review' },
      { sha: 'b'.repeat(40), revision: 0, subject: 'chore: apply the lint check\'s rewrite' },
      { sha: 'c'.repeat(40), revision: 1, subject: 'fix: Guard the null in changed()' },
      { sha: 'd'.repeat(40), revision: 2, subject: 'fix: Check the guard in changed()' },
      { sha: 'e'.repeat(40), revision: 3, subject: 'style: Format the guard as lint asks' },
    ],
    from: fixScope.head,
    to: 'e'.repeat(40),
  });
  // A fifth run through the survey, every event at the version the engine
  // wrote when the survey arrived, the configuration at version 3, which
  // reads as a Claude Code run with no Codex Windows sandbox: a fix run
  // whose policy judges the reviewer's own rules; its
  // surveyor names a contributing guide and applies the reviewer's own
  // rules file, and chooses a lint command whose tool is missing, so the
  // survey blocks with check-unavailable; the next invocation drops lint
  // with --no-check, and the re-entered survey plans the checks from the
  // recorded answer with no new worker. The run goes on to an empty review,
  // its baseline checks and its report, with the survey's row in the
  // statistics.
  const surveyedRun = checkpoint.createRun({ worktree: '/fixture/surveyed' });
  const surveyed = new ReviewHistory(checkpoint, surveyedRun.id, checkpoint.append(surveyedRun.id, surveyedRun.lastSequence, [{ kind: 'scope.captured', version: 1, payload: fixScope }]).lastSequence);
  const userRules = '/fixture/home/.codex/AGENTS.md';
  surveyed.add('review.configured', {
    runtime: 'claude',
    executable: '/fixture/bin/claude',
    executableArgs: [],
    version: '2.1.290',
    models: { strong: 'opus', fast: 'sonnet' },
    roles: [
      pinned('surveyor', 'strong', 'medium'),
      pinned('triage', 'strong'),
      ...finderAngles.map((angle) => pinned(`finder-${angle}`, ['REMOVALS', 'DESIGN', 'ALTITUDE'].includes(angle) ? 'strong' : 'fast', angle === 'CONVENTIONS' ? 'medium' : 'high')),
      pinned('deduplication', 'strong'),
      pinned('verifier', 'strong'),
      pinned('sweep', 'strong'),
      pinned('merge-rank', 'strong'),
      pinned('fixer', 'strong', 'high', 1_800_000),
    ],
    rolesDigest: '6'.repeat(64),
    concurrency: 4,
    runBudgetUsd: 60,
    fix: true,
    checks: { timeoutMs: 1_200_000 },
    fixes: { batchSize: 4 },
    survey: { userRules: 'judge' },
  }, 3);
  const surveyedChecks = [
    { kind: 'build', command: null, basis: null, source: null, missingTool: null, reason: 'the project has no build step' },
    { kind: 'typecheck', command: 'uv run mypy src', basis: 'stated', source: { path: '.github/workflows/tests.yaml', quote: 'run: uv run mypy src' }, missingTool: null, reason: null },
    { kind: 'lint', command: 'pre-commit run --all-files', basis: 'stated', source: { path: '.github/workflows/tests.yaml', quote: 'run: pre-commit run --all-files' }, missingTool: 'pre-commit', reason: null },
    { kind: 'test', command: 'uv run pytest', basis: 'stated', source: { path: 'pyproject.toml', quote: 'commands = [["pytest"]]' }, missingTool: null, reason: null },
  ];
  surveyed.blockedV3('survey', () => {
    surveyed.launch('201', 'surveyor survey:survey');
    surveyed.finishWorker('201');
    surveyed.add('survey.recorded', {
      workerId: surveyed.id('201'),
      conventions: [
        { path: 'docs/contributing.md', level: 'repository', governs: 'code style, dependencies and the wrapping of Markdown', appliesTo: null, grounds: null },
        { path: 'src/AGENTS.md', level: 'repository', governs: 'how the sources are commented', appliesTo: ['src/**'], grounds: null },
        { path: userRules, level: 'user', governs: 'the reviewer\'s engineering rules', appliesTo: null, grounds: 'the repository\'s AGENTS.md imports it' },
      ],
      userRules: [{ path: userRules, applied: true, reason: 'the repository\'s AGENTS.md imports it' }],
      checks: surveyedChecks,
      note: 'docs/contributing.md links to a style page outside the repository',
    });
  }, { code: 'check-unavailable', detail: 'the project defines a check this machine cannot run: lint: `pre-commit run --all-files` (from .github/workflows/tests.yaml), pre-commit not found', action: 'install the missing tool and run the command again, or run it again with --no-check <kind> to go without that check, or with --check <kind>=<command> to name one that runs' });
  surveyed.phaseV3('survey', () => {
    surveyed.add('checks.planned', { checks: [
      { kind: 'build', command: null, origin: 'none', reason: 'the project has no build step', source: null },
      { kind: 'typecheck', command: 'uv run mypy src', origin: 'survey', reason: null, source: { path: '.github/workflows/tests.yaml', quote: 'run: uv run mypy src', basis: 'stated' } },
      { kind: 'lint', command: null, origin: 'flag', reason: 'dropped by --no-check', source: null },
      { kind: 'test', command: 'uv run pytest', origin: 'survey', reason: null, source: { path: 'pyproject.toml', quote: 'commands = [["pytest"]]', basis: 'stated' } },
    ] }, 2);
  });
  surveyed.phaseV3('triage', () => {
    surveyed.launch('202', 'triage triage:SCAN');
    surveyed.finishWorker('202');
    surveyed.add('candidates.recorded', { phase: 'triage', key: 'SCAN', workerId: surveyed.id('202'), candidates: [], leads: finderAngles.map((angle) => ({ angle, lead: null })) });
  });
  surveyed.phaseV3('finders', () => {
    for (const angle of finderAngles) {
      const tag = String(210 + finderAngles.indexOf(angle));
      surveyed.launch(tag, `finder-${angle} finders:${angle}`);
      surveyed.finishWorker(tag);
      surveyed.add('candidates.recorded', { phase: 'finders', key: angle, workerId: surveyed.id(tag), candidates: [], leads: null });
    }
  });
  surveyed.phaseV3('deduplication', () => {});
  surveyed.phaseV3('verification', () => surveyed.add('verification.planned', { phase: 'verification', groups: [] }));
  surveyed.phaseV3('sweep', () => {
    surveyed.launch('230', 'sweep sweep:sweep');
    surveyed.finishWorker('230');
    surveyed.add('candidates.recorded', { phase: 'sweep', key: 'sweep', workerId: surveyed.id('230'), candidates: [], leads: null });
  });
  surveyed.phaseV3('sweep-deduplication', () => {});
  surveyed.phaseV3('sweep-verification', () => surveyed.add('verification.planned', { phase: 'sweep-verification', groups: [] }));
  surveyed.phaseV3('merge-rank', () => {});
  surveyed.phaseV3('baseline-checks', () => {
    surveyed.check('baseline-checks', 'typecheck', 'uv run mypy src', 'passed');
    surveyed.check('baseline-checks', 'test', 'uv run pytest', 'passed');
  });
  surveyed.phaseV3('fixes', () => {
    surveyed.add('fixes.planned', { routes: [], clusters: [], batches: [] });
    surveyed.add('fixes.replanned', { blocked: [], clusters: [], batches: [] });
  });
  surveyed.phaseV3('checks', () => {});
  surveyed.phaseV3('repair', () => {});
  surveyed.phaseV3('repair-checks', () => {});
  surveyed.phaseV3('report', () => {
    const spend = (workers: number) => ({ workers, seconds: workers * 30, costUsd: workers * 0.5, costUnreported: 0, inputTokens: workers * 1000, cachedInputTokens: workers * 200, outputTokens: workers * 100 });
    const workersPerPhase: Record<(typeof reviewVocabularyV3.phases)[number], number> = { survey: 1, triage: 1, finders: 9, deduplication: 0, verification: 0, sweep: 1, 'sweep-deduplication': 0, 'sweep-verification': 0, 'merge-rank': 0, 'baseline-checks': 0, fixes: 0, checks: 0, repair: 0, 'repair-checks': 0, report: 0 };
    surveyed.add('report.written', {
      report: checkpoint.evidence.put('# Deep review report\n\nfixture report of a surveyed run\n'),
      statistics: { phases: reviewVocabularyV3.phases.map((phase) => ({ phase, ...spend(workersPerPhase[phase]), ...(phase === 'baseline-checks' ? { seconds: 8 } : {}) })), total: spend(12), budgetApplied: true },
      patches: [],
    }, 3);
  });
  // A sixth run, read-only and left active, on Codex and configured at
  // version 3 from a worktree rooted at /, so it reads as a run off
  // Windows that pins no Windows sandbox (a Windows worktree would read
  // as one under the unelevated sandbox):
  // its policy applies the reviewer's own rules, its surveyor fails twice,
  // and the run goes on without the survey, the policy's file its one
  // convention source, so CONVENTIONS still runs.
  const unsurveyedRun = checkpoint.createRun({ worktree: '/fixture/unsurveyed' });
  const unsurveyed = new ReviewHistory(checkpoint, unsurveyedRun.id, checkpoint.append(unsurveyedRun.id, unsurveyedRun.lastSequence, [{ kind: 'scope.captured', version: 1, payload: fixScope }]).lastSequence);
  unsurveyed.add('review.configured', {
    runtime: 'codex',
    executable: '/fixture/bin/codex',
    executableArgs: [],
    version: '0.157.1',
    models: { strong: 'gpt-6-astra', fast: 'gpt-5.6-terra' },
    roles: [pinned('surveyor', 'strong', 'medium'), pinned('triage', 'strong')],
    rolesDigest: '7'.repeat(64),
    concurrency: 2,
    runBudgetUsd: null,
    fix: false,
    checks: null,
    fixes: null,
    survey: { userRules: 'apply' },
  }, 3);
  unsurveyed.phaseV3('survey', () => {
    unsurveyed.launch('301', 'surveyor survey:survey');
    unsurveyed.finishWorker('301', 'failed');
    unsurveyed.add('attempt.failed', { phase: 'survey', key: 'survey', workerId: unsurveyed.id('301'), reason: 'failed: The answer does not match the output schema' }, 3);
    unsurveyed.launch('302', 'surveyor survey:survey');
    unsurveyed.finishWorker('302', 'timeout');
    unsurveyed.add('attempt.failed', { phase: 'survey', key: 'survey', workerId: unsurveyed.id('302'), reason: 'timeout: The worker ran past its timeout' }, 3);
    unsurveyed.add('survey.failed', {
      reason: '2 attempts did not complete: failed: The answer does not match the output schema; timeout: The worker ran past its timeout',
      conventions: [{ path: userRules, level: 'user', governs: 'the reviewer\'s own rules, which the review policy applies to every run', appliesTo: null, grounds: 'applied by the policy value apply' }],
      userRules: [{ path: userRules, applied: true, reason: 'applied by the policy value apply' }],
    });
  }, 'degraded');
  // A seventh run, configured at version 4, as the engine wrote it when
  // the Codex Windows sandbox arrived: a Codex fix run on Windows whose editors run in no sandbox, pinned with
  // --codex-windows-sandbox none; abandoned as its survey starts.
  const unsandboxedRun = checkpoint.createRun({ worktree: 'C:\\fixture\\unsandboxed' });
  const unsandboxed = new ReviewHistory(checkpoint, unsandboxedRun.id, checkpoint.append(unsandboxedRun.id, unsandboxedRun.lastSequence, [{ kind: 'scope.captured', version: 1, payload: fixScope }]).lastSequence);
  unsandboxed.add('review.configured', {
    runtime: 'codex',
    executable: 'C:\\fixture\\bin\\codex.exe',
    executableArgs: [],
    version: '0.160.0',
    models: { strong: 'gpt-6-astra', fast: 'gpt-6.1-sol' },
    roles: [pinned('surveyor', 'strong', 'medium'), pinned('fixer', 'strong', 'high', 1_800_000)],
    rolesDigest: '8'.repeat(64),
    concurrency: 4,
    runBudgetUsd: null,
    fix: true,
    checks: { timeoutMs: 1_200_000 },
    fixes: { batchSize: 4 },
    survey: { userRules: 'judge' },
    codex: { windowsSandbox: 'none' },
  }, 4);
  unsandboxed.add('phase.started', { phase: 'survey', attempt: 1 }, 3);
  unsandboxed.add('run.abandoned', { reason: 'fixture run abandoned as its survey starts' });
  // The roles of a run with the survey and the decision step, as the decided, claimed and continued runs pin them.
  const decidedRoles = [
    pinned('surveyor', 'strong', 'medium'),
    pinned('triage', 'strong'),
    ...finderAngles.map((angle) => pinned(`finder-${angle}`, ['REMOVALS', 'DESIGN', 'ALTITUDE'].includes(angle) ? 'strong' : 'fast', angle === 'CONVENTIONS' ? 'medium' : 'high')),
    pinned('deduplication', 'strong'),
    pinned('verifier', 'strong'),
    pinned('sweep', 'strong'),
    pinned('merge-rank', 'strong'),
    pinned('decider', 'strong', 'high', 1_800_000),
    pinned('fixer', 'strong', 'high', 1_800_000),
  ];
  // An eighth run, configured at the version the engine now writes and
  // every event at the version it writes them: a Claude Code fix run with
  // the decision step. Its review ranks three findings; the decider fixes
  // the first, departing from a comment's rule, leaves the second as
  // superseded by the first, and asks the author about the third with a
  // default that keeps the code; the plan gives a fixer the first alone,
  // which applies it; and the report is written with its one patch.
  const decidedRun = checkpoint.createRun({ worktree: '/fixture/decided' });
  const decided = new ReviewHistory(checkpoint, decidedRun.id, checkpoint.append(decidedRun.id, decidedRun.lastSequence, [{ kind: 'scope.captured', version: 1, payload: fixScope }]).lastSequence);
  decided.add('review.configured', {
    runtime: 'claude',
    executable: '/fixture/bin/claude',
    executableArgs: [],
    version: '2.1.292',
    models: { strong: 'opus', fast: 'sonnet' },
    roles: decidedRoles,
    rolesDigest: '9'.repeat(64),
    concurrency: 4,
    runBudgetUsd: 60,
    fix: true,
    checks: { timeoutMs: 1_200_000 },
    fixes: { batchSize: 4 },
    survey: { userRules: 'judge' },
    codex: null,
  }, 5);
  const decidedChecks = { build: 'npm run build', test: 'npm test' };
  decided.phaseV4('survey', () => {
    decided.launch('401', 'surveyor survey:survey');
    decided.finishWorker('401');
    decided.add('survey.recorded', {
      workerId: decided.id('401'),
      conventions: [{ path: 'CONTRIBUTING.md', level: 'repository', governs: 'code style and tests', appliesTo: null, grounds: null }],
      userRules: [],
      checks: [
        { kind: 'build', command: decidedChecks.build, basis: 'stated', source: { path: 'CONTRIBUTING.md', quote: '`npm run build`' }, missingTool: null, reason: null },
        { kind: 'typecheck', command: null, basis: null, source: null, missingTool: null, reason: 'the build typechecks' },
        { kind: 'lint', command: null, basis: null, source: null, missingTool: null, reason: 'the project has no linter' },
        { kind: 'test', command: decidedChecks.test, basis: 'stated', source: { path: 'CONTRIBUTING.md', quote: '`npm test`' }, missingTool: null, reason: null },
      ],
      note: '',
    });
    decided.add('checks.planned', { checks: [
      { kind: 'build', command: decidedChecks.build, origin: 'survey', reason: null, source: { path: 'CONTRIBUTING.md', quote: '`npm run build`', basis: 'stated' } },
      { kind: 'typecheck', command: null, origin: 'none', reason: 'the build typechecks', source: null },
      { kind: 'lint', command: null, origin: 'none', reason: 'the project has no linter', source: null },
      { kind: 'test', command: decidedChecks.test, origin: 'survey', reason: null, source: { path: 'CONTRIBUTING.md', quote: '`npm test`', basis: 'stated' } },
    ] }, 2);
  });
  decided.phaseV4('triage', () => {
    decided.launch('402', 'triage triage:SCAN');
    decided.finishWorker('402');
    decided.add('candidates.recorded', { phase: 'triage', key: 'SCAN', workerId: decided.id('402'), candidates: [decided.candidate('SCAN-1', 'SCAN', 1), decided.candidate('SCAN-2', 'SCAN', 1)], leads: finderAngles.map((angle) => ({ angle, lead: null })) });
  });
  decided.phaseV4('finders', () => {
    for (const angle of finderAngles) {
      const tag = String(410 + finderAngles.indexOf(angle));
      decided.launch(tag, `finder-${angle} finders:${angle}`);
      decided.finishWorker(tag);
      decided.add('candidates.recorded', { phase: 'finders', key: angle, workerId: decided.id(tag), candidates: angle === 'DESIGN' ? [decided.candidate('DESIGN-1', 'DESIGN', 1)] : [], leads: null });
    }
  });
  decided.phaseV4('deduplication', () => {
    decided.launch('420', 'deduplication deduplication:deduplication');
    decided.finishWorker('420');
    decided.add('deduplication.recorded', { phase: 'deduplication', workerId: decided.id('420'), groups: [] });
  });
  decided.phaseV4('verification', () => {
    decided.add('verification.planned', { phase: 'verification', groups: [{ id: 'g1', candidateIds: ['DESIGN-1', 'SCAN-1', 'SCAN-2'] }] });
    decided.launch('421', 'verifier verification:g1');
    decided.finishWorker('421');
    decided.add('verdicts.recorded', { phase: 'verification', groupId: 'g1', workerId: decided.id('421'), verdicts: [
      { id: 'DESIGN-1', verdict: 'PLAUSIBLE', evidence: 'Not CONFIRMED: whether callers may see the helper is the author\'s. Needs the author: a public helper or a private one.' },
      { id: 'SCAN-1', verdict: 'CONFIRMED', evidence: 'line 1 dereferences the null an empty input gives' },
      { id: 'SCAN-2', verdict: 'CONFIRMED', evidence: 'line 1 never checks the guard SCAN-1 adds' },
    ] });
  });
  decided.phaseV4('sweep', () => {
    decided.launch('430', 'sweep sweep:sweep');
    decided.finishWorker('430');
    decided.add('candidates.recorded', { phase: 'sweep', key: 'sweep', workerId: decided.id('430'), candidates: [], leads: null });
  });
  decided.phaseV4('sweep-deduplication', () => {});
  decided.phaseV4('sweep-verification', () => decided.add('verification.planned', { phase: 'sweep-verification', groups: [] }));
  decided.phaseV4('merge-rank', () => {
    decided.launch('440', 'merge-rank merge-rank:merge-rank');
    decided.finishWorker('440');
    decided.add('ranking.recorded', { workerId: decided.id('440'), findings: [
      { id: 'SCAN-1', members: [], severity: 'major', summary: 'changed() dereferences a null', reason: 'a crash on reachable input' },
      { id: 'SCAN-2', members: [], severity: 'minor', summary: 'changed() never checks its guard', reason: 'the guard is part of the fix' },
      { id: 'DESIGN-1', members: [], severity: 'minor', summary: 'extract the helper', reason: 'one helper reads better' },
    ] });
  });
  decided.phaseV4('decision', () => {
    decided.launch('445', 'decider decision:decision');
    decided.finishWorker('445');
    decided.add('decisions.recorded', { workerId: decided.id('445'), decisions: [
      {
        id: 'SCAN-1', decision: 'fix', grounds: 'an empty input reaches the dereference, and the change means to accept one',
        fix: { approach: 'guard the null in changed() before it is read, and drop the comment that says callers never pass one', rejected: [{ option: 'guard in every caller', reason: 'three copies of one rule' }] },
        leave: null, ask: null,
        departure: { rule: 'callers never pass null', source: 'src/changed.ts:1', reason: 'the comment came with a caller that is gone, and its reason does not reach the empty input' },
      },
      { id: 'SCAN-2', decision: 'leave', grounds: 'the guard SCAN-1 adds is the check SCAN-2 asks for', fix: null, leave: { reason: 'superseded', supersededBy: 'SCAN-1' }, ask: null, departure: null },
      {
        id: 'DESIGN-1', decision: 'ask', grounds: 'nothing in the repository says whether the helper is public', fix: null, leave: null, departure: null,
        ask: {
          question: 'Should the extracted helper be exported?',
          options: [
            { option: 'keep the code as it is', cost: 'the two copies stay', rule: 'helpers stay inline until a third caller needs one', edits: false },
            { option: 'extract a private helper', cost: 'one more function to read', rule: 'shared code moves to a private helper', edits: true },
          ],
          recommended: 1,
          applied: 0,
          searched: ['CONTRIBUTING.md', 'the change\'s commit message', 'test/changed.test.ts'],
        },
      },
    ] });
  });
  decided.phaseV4('baseline-checks', () => {
    decided.check('baseline-checks', 'build', decidedChecks.build, 'passed');
    decided.check('baseline-checks', 'test', decidedChecks.test, 'passed');
  });
  decided.phaseV4('fixes', () => {
    decided.add('fixes.planned', {
      routes: [{ id: 'SCAN-1', route: 'fixer' }, { id: 'SCAN-2', route: 'held' }, { id: 'DESIGN-1', route: 'held' }],
      clusters: [{ id: 'c1', findingIds: ['SCAN-1'], files: ['src/changed.ts'] }],
      batches: [{ key: 'c1-1', cluster: 'c1', findingIds: ['SCAN-1'] }],
    });
    decided.launch('450', 'fixer fixes:c1-1');
    decided.finishWorker('450');
    decided.add('fix.recorded', { phase: 'fixes', key: 'c1-1', workerId: decided.id('450'), findings: [finding('SCAN-1', 'applied', ['src/changed.ts'], 'fix: Guard the null in changed()')], drift: [], tests: [], suite: { result: 'pass', command: decidedChecks.test, failures: '' }, violations: [] });
    decided.add('tree.revised', { phase: 'fixes', source: { kind: 'fix', key: 'c1-1', workerId: decided.id('450') }, change: { findings: ['SCAN-1'], message: message('fix: Guard the null in changed()') }, files: [
      { path: 'src/changed.ts', status: 'modified', before: decided.frozen('after\n'), beforeSymlink: false, symlink: false, after: decided.frozen('after; // guarded\n') },
    ] });
    decided.add('fixes.replanned', { blocked: [], clusters: [], batches: [] });
  }, 'completed', { end: true });
  decided.phaseV4('checks', () => {
    decided.check('checks', 'build', decidedChecks.build, 'passed');
    decided.check('checks', 'test', decidedChecks.test, 'passed');
  });
  decided.phaseV4('repair', () => {});
  decided.phaseV4('repair-checks', () => {});
  decided.phaseV4('report', () => {
    const spend = (workers: number) => ({ workers, seconds: workers * 30, costUsd: workers * 0.5, costUnreported: 0, inputTokens: workers * 1000, cachedInputTokens: workers * 200, outputTokens: workers * 100 });
    const workersPerPhase: Record<(typeof reviewVocabularyV4.phases)[number], number> = { survey: 1, triage: 1, finders: 9, deduplication: 1, verification: 1, sweep: 1, 'sweep-deduplication': 0, 'sweep-verification': 0, 'merge-rank': 1, decision: 1, 'baseline-checks': 0, fixes: 1, checks: 0, repair: 0, 'repair-checks': 0, report: 0 };
    decided.add('report.written', {
      report: checkpoint.evidence.put('# Deep review report\n\nfixture report of a decided run\n'),
      statistics: { phases: reviewVocabularyV4.phases.map((phase) => ({ phase, ...spend(workersPerPhase[phase]), ...(phase === 'baseline-checks' || phase === 'checks' ? { seconds: 8 } : {}) })), total: spend(17), budgetApplied: true },
      patches: [checkpoint.evidence.put('From 0000000000000000000000000000000000000000 Mon Sep 17 00:00:00 2001\nSubject: [PATCH] fix: Guard the null in changed()\n\n---\n')],
    }, 4);
  });
  // A ninth run with claims, every event at the version the engine now
  // writes: a fix run of two clusters, one finding per batch. c1-1 claims a
  // shared test file and applies SCAN-1; c2-1's claim of it is refused, its
  // marker on c1's own file is left out of the ledger as lost, and it
  // answers RIPPLE-1 blocked on the test file; c1-2 edits a file nobody held
  // without claiming it, a late claim; c2-2's claims directory is removed
  // while it runs, so its attempt fails for the environment and the phase
  // blocks with claims-lost; the re-entered phase gives c2-2 a fresh attempt,
  // which answers; and the second round takes RIPPLE-1 into c3, owning c2's
  // file and the test file c1 had claimed, where c3-1 claims one more file.
  const claimedRun = checkpoint.createRun({ worktree: '/fixture/claimed' });
  const claimed = new ReviewHistory(checkpoint, claimedRun.id, checkpoint.append(claimedRun.id, claimedRun.lastSequence, [{ kind: 'scope.captured', version: 1, payload: fixScope }]).lastSequence);
  claimed.add('review.configured', {
    runtime: 'claude',
    executable: '/fixture/bin/claude',
    executableArgs: [],
    version: '2.1.297',
    models: { strong: 'opus', fast: 'sonnet' },
    roles: decidedRoles,
    rolesDigest: 'a'.repeat(64),
    concurrency: 4,
    runBudgetUsd: 60,
    fix: true,
    checks: { timeoutMs: 1_200_000 },
    fixes: { batchSize: 1 },
    survey: { userRules: 'ignore' },
    codex: null,
  }, 5);
  claimed.phaseV5('survey', () => {
    claimed.launch('601', 'surveyor survey:survey');
    claimed.finishWorker('601');
    claimed.add('survey.recorded', {
      workerId: claimed.id('601'),
      conventions: [],
      userRules: [],
      checks: [
        { kind: 'build', command: decidedChecks.build, basis: 'stated', source: { path: 'CONTRIBUTING.md', quote: '`npm run build`' }, missingTool: null, reason: null },
        { kind: 'typecheck', command: null, basis: null, source: null, missingTool: null, reason: 'the build typechecks' },
        { kind: 'lint', command: null, basis: null, source: null, missingTool: null, reason: 'the project has no linter' },
        { kind: 'test', command: decidedChecks.test, basis: 'stated', source: { path: 'CONTRIBUTING.md', quote: '`npm test`' }, missingTool: null, reason: null },
      ],
      note: '',
    });
    claimed.add('checks.planned', { checks: [
      { kind: 'build', command: decidedChecks.build, origin: 'survey', reason: null, source: { path: 'CONTRIBUTING.md', quote: '`npm run build`', basis: 'stated' } },
      { kind: 'typecheck', command: null, origin: 'none', reason: 'the build typechecks', source: null },
      { kind: 'lint', command: null, origin: 'none', reason: 'the project has no linter', source: null },
      { kind: 'test', command: decidedChecks.test, origin: 'survey', reason: null, source: { path: 'CONTRIBUTING.md', quote: '`npm test`', basis: 'stated' } },
    ] }, 2);
  });
  claimed.phaseV5('triage', () => {
    claimed.launch('602', 'triage triage:SCAN');
    claimed.finishWorker('602');
    claimed.add('candidates.recorded', { phase: 'triage', key: 'SCAN', workerId: claimed.id('602'), candidates: [claimed.candidate('SCAN-1', 'SCAN', 1), claimed.candidate('SCAN-2', 'SCAN', 1)], leads: finderAngles.map((angle) => ({ angle, lead: null })) });
  });
  claimed.phaseV5('finders', () => {
    for (const angle of finderAngles) {
      const tag = String(610 + finderAngles.indexOf(angle));
      claimed.launch(tag, `finder-${angle} finders:${angle}`);
      claimed.finishWorker(tag);
      const candidates = angle === 'RIPPLE'
        ? [1, 2].map((number) => ({ ...claimed.candidate(`RIPPLE-${String(number)}`, 'RIPPLE', number), file: 'src/caller.ts', inScope: false, rawFile: 'src/caller.ts' }))
        : [];
      claimed.add('candidates.recorded', { phase: 'finders', key: angle, workerId: claimed.id(tag), candidates, leads: null });
    }
  });
  claimed.phaseV5('deduplication', () => {
    claimed.launch('620', 'deduplication deduplication:deduplication');
    claimed.finishWorker('620');
    claimed.add('deduplication.recorded', { phase: 'deduplication', workerId: claimed.id('620'), groups: [] });
  });
  claimed.phaseV5('verification', () => {
    claimed.add('verification.planned', { phase: 'verification', groups: [{ id: 'g1', candidateIds: ['RIPPLE-1', 'RIPPLE-2', 'SCAN-1', 'SCAN-2'] }] });
    claimed.launch('621', 'verifier verification:g1');
    claimed.finishWorker('621');
    claimed.add('verdicts.recorded', { phase: 'verification', groupId: 'g1', workerId: claimed.id('621'), verdicts: [
      { id: 'RIPPLE-1', verdict: 'CONFIRMED', evidence: 'line 1 passes the null on' },
      { id: 'RIPPLE-2', verdict: 'CONFIRMED', evidence: 'line 2 logs the raw value' },
      { id: 'SCAN-1', verdict: 'CONFIRMED', evidence: 'line 1 dereferences the null' },
      { id: 'SCAN-2', verdict: 'CONFIRMED', evidence: 'line 1 skips the guard' },
    ] });
  });
  claimed.phaseV5('sweep', () => {
    claimed.launch('630', 'sweep sweep:sweep');
    claimed.finishWorker('630');
    claimed.add('candidates.recorded', { phase: 'sweep', key: 'sweep', workerId: claimed.id('630'), candidates: [], leads: null });
  });
  claimed.phaseV5('sweep-deduplication', () => {});
  claimed.phaseV5('sweep-verification', () => claimed.add('verification.planned', { phase: 'sweep-verification', groups: [] }));
  claimed.phaseV5('merge-rank', () => {
    claimed.launch('640', 'merge-rank merge-rank:merge-rank');
    claimed.finishWorker('640');
    claimed.add('ranking.recorded', { workerId: claimed.id('640'), findings: [
      { id: 'SCAN-1', members: [], severity: 'major', summary: 'changed() dereferences a null', reason: 'a crash on reachable input' },
      { id: 'RIPPLE-1', members: [], severity: 'minor', summary: 'the caller passes the null on', reason: 'the crash reaches a second site' },
      { id: 'SCAN-2', members: [], severity: 'minor', summary: 'changed() skips its guard', reason: 'the guard is part of the fix' },
      { id: 'RIPPLE-2', members: [], severity: 'minor', summary: 'the caller logs the raw value', reason: 'the log leaks the input' },
    ] });
  });
  claimed.phaseV5('decision', () => {
    claimed.launch('645', 'decider decision:decision');
    claimed.finishWorker('645');
    const fixIt = (id: string, approach: string) => ({ id, decision: 'fix', grounds: `${id} is reachable`, fix: { approach, rejected: [] }, leave: null, ask: null, departure: null });
    claimed.add('decisions.recorded', { workerId: claimed.id('645'), decisions: [
      fixIt('SCAN-1', 'guard the null in changed()'),
      fixIt('RIPPLE-1', 'stop passing the null in the caller, with the shared test'),
      fixIt('SCAN-2', 'check the guard, noting it in docs/notes.md'),
      fixIt('RIPPLE-2', 'log the checked value'),
    ] });
  });
  claimed.phaseV5('baseline-checks', () => {
    claimed.check('baseline-checks', 'build', decidedChecks.build, 'passed');
    claimed.check('baseline-checks', 'test', decidedChecks.test, 'passed');
  });
  const modified = (path: string, before: string, after: string) => ({ path, status: 'modified', before: claimed.frozen(before), beforeSymlink: false, symlink: false, after: claimed.frozen(after) });
  const added = (path: string, after: string) => ({ path, status: 'created', before: null, beforeSymlink: false, symlink: false, after: claimed.frozen(after) });
  const fixRevision = (key: string, tag: string, id: string, subject: string, files: unknown[]) => claimed.add('tree.revised', { phase: 'fixes', source: { kind: 'fix', key, workerId: claimed.id(tag) }, change: { findings: [id], message: message(subject) }, files });
  const answer = (key: string, tag: string, answered: ReturnType<typeof finding>, violations: string[] = []) => claimed.add('fix.recorded', { phase: 'fixes', key, workerId: claimed.id(tag), findings: [answered], drift: [], tests: [], suite: { result: answered.status === 'blocked' ? 'not-run' : 'pass', command: answered.status === 'blocked' ? '' : decidedChecks.test, failures: '' }, violations });
  const plan = {
    routes: [{ id: 'SCAN-1', route: 'fixer' }, { id: 'RIPPLE-1', route: 'fixer' }, { id: 'SCAN-2', route: 'fixer' }, { id: 'RIPPLE-2', route: 'fixer' }],
    clusters: [{ id: 'c1', findingIds: ['SCAN-1', 'SCAN-2'], files: ['src/changed.ts'] }, { id: 'c2', findingIds: ['RIPPLE-1', 'RIPPLE-2'], files: ['src/caller.ts'] }],
    batches: [
      { key: 'c1-1', cluster: 'c1', findingIds: ['SCAN-1'] },
      { key: 'c2-1', cluster: 'c2', findingIds: ['RIPPLE-1'] },
      { key: 'c1-2', cluster: 'c1', findingIds: ['SCAN-2'] },
      { key: 'c2-2', cluster: 'c2', findingIds: ['RIPPLE-2'] },
    ],
  };
  claimed.phaseV5('fixes', () => {
    claimed.add('fixes.planned', plan);
    claimed.launch('650', 'fixer fixes:c1-1');
    claimed.launch('651', 'fixer fixes:c2-1');
    // c1-1 settles first: its claim of the shared test reaches the ledger with its answer.
    claimed.finishWorker('650');
    claimed.add('files.claimed', { phase: 'fixes', key: 'c1-1', cluster: 'c1', files: [{ path: 'test/shared.test.ts', claimedAt: '2026-10-09T01:00:05.000Z' }] });
    answer('c1-1', '650', finding('SCAN-1', 'applied', ['src/changed.ts', 'test/shared.test.ts'], 'fix: Guard the null in changed()'));
    fixRevision('c1-1', '650', 'SCAN-1', 'fix: Guard the null in changed()', [modified('src/changed.ts', 'after\n', 'after; // guarded\n'), modified('test/shared.test.ts', 'shared();\n', 'shared(null);\n')]);
    // c2-1's marker on c1's own file is one the fold would refuse, so it is recorded as lost; its claim of the test was refused, so it answers blocked on it with no edit.
    claimed.finishWorker('651');
    claimed.add('claims.lost', { phase: 'fixes', unit: 'c2-1', cluster: 'c2', files: [{ path: 'src/changed.ts', claimedAt: '2026-10-09T01:00:07.000Z', reason: 'owned', holder: 'c1' }] });
    answer('c2-1', '651', finding('RIPPLE-1', 'blocked', [], null, ['test/shared.test.ts']));
    // c1-2 edited docs/notes.md, which nobody held, without claiming it: a late claim, appended before its answer.
    claimed.launch('652', 'fixer fixes:c1-2');
    claimed.launch('653', 'fixer fixes:c2-2');
    claimed.finishWorker('652');
    claimed.add('files.claimed', { phase: 'fixes', key: 'c1-2', cluster: 'c1', files: [{ path: 'docs/notes.md', claimedAt: null }] });
    answer('c1-2', '652', finding('SCAN-2', 'applied', ['docs/notes.md', 'src/changed.ts'], 'fix: Check the guard in changed()'));
    fixRevision('c1-2', '652', 'SCAN-2', 'fix: Check the guard in changed()', [added('docs/notes.md', 'the guard is checked\n'), modified('src/changed.ts', 'after; // guarded\n', 'after; // guarded, checked\n')]);
    // The claims directory was removed while c2-2 ran: whatever it answered, its attempt failed for the environment, with its edits kept.
    claimed.finishWorker('653');
    claimed.add('attempt.failed', { phase: 'fixes', key: 'c2-2', workerId: claimed.id('653'), reason: 'the claims directory was removed while the unit ran', fault: 'environment' }, 5);
    claimed.add('tree.revised', { phase: 'fixes', source: { kind: 'attempt', key: 'c2-2', workerId: claimed.id('653') }, change: { findings: [], message: { subject: 'chore: keep the edits an unfinished attempt left', body: 'An attempt of batch c2-2 ended without an answer after its last snapshot.' } }, files: [modified('src/caller.ts', 'caller(null);\n', 'caller(null); // checked\n')] });
  }, { code: 'claims-lost', detail: 'the claims directory /fixture/scratch/claims/round-1 was removed while the run was editing', action: 'run the command again, which seeds the claims directory from the ledger and gives the units that ran without it fresh attempts, or abandon the run' });
  claimed.phaseV5('fixes', () => {
    claimed.launch('654', 'fixer fixes:c2-2');
    claimed.finishWorker('654');
    answer('c2-2', '654', finding('RIPPLE-2', 'already-applied', ['src/caller.ts'], 'fix: Log the checked value in the caller'));
    // RIPPLE-1 was blocked on the test c1 claimed, so the second round takes it into c3, which owns c2's file and that test.
    claimed.add('fixes.replanned', { blocked: [{ id: 'RIPPLE-1', requiredFiles: ['test/shared.test.ts'] }], clusters: [{ id: 'c3', findingIds: ['RIPPLE-1'], files: ['src/caller.ts', 'test/shared.test.ts'] }], batches: [{ key: 'c3-1', cluster: 'c3', findingIds: ['RIPPLE-1'] }] });
    claimed.launch('655', 'fixer fixes:c3-1');
    claimed.finishWorker('655');
    claimed.add('files.claimed', { phase: 'fixes', key: 'c3-1', cluster: 'c3', files: [{ path: 'docs/caller.md', claimedAt: '2026-10-09T01:20:00.000Z' }] });
    answer('c3-1', '655', finding('RIPPLE-1', 'applied', ['docs/caller.md', 'src/caller.ts', 'test/shared.test.ts'], 'fix: Stop passing the null in the caller'));
    fixRevision('c3-1', '655', 'RIPPLE-1', 'fix: Stop passing the null in the caller', [added('docs/caller.md', 'the caller passes no null\n'), modified('src/caller.ts', 'caller(null); // checked\n', 'caller(); // checked\n'), modified('test/shared.test.ts', 'shared(null);\n', 'shared(null);\nshared();\n')]);
  }, 'completed', { end: true });
  claimed.phaseV5('checks', () => {
    claimed.check('checks', 'build', decidedChecks.build, 'passed');
    claimed.check('checks', 'test', decidedChecks.test, 'passed');
  });
  claimed.phaseV5('repair', () => {});
  claimed.phaseV5('repair-checks', () => {});
  claimed.phaseV5('report', () => {
    const spend = (workers: number) => ({ workers, seconds: workers * 30, costUsd: workers * 0.5, costUnreported: 0, inputTokens: workers * 1000, cachedInputTokens: workers * 200, outputTokens: workers * 100 });
    const workersPerPhase: Record<(typeof reviewVocabularyV4.phases)[number], number> = { survey: 1, triage: 1, finders: 9, deduplication: 1, verification: 1, sweep: 1, 'sweep-deduplication': 0, 'sweep-verification': 0, 'merge-rank': 1, decision: 1, 'baseline-checks': 0, fixes: 6, checks: 0, repair: 0, 'repair-checks': 0, report: 0 };
    claimed.add('report.written', {
      report: checkpoint.evidence.put('# Deep review report\n\nfixture report of a run with claims\n'),
      statistics: { phases: reviewVocabularyV4.phases.map((phase) => ({ phase, ...spend(workersPerPhase[phase]), ...(phase === 'baseline-checks' || phase === 'checks' ? { seconds: 8 } : {}) })), total: spend(22), budgetApplied: true },
      patches: ['guard', 'check the guard', 'keep the attempt', 'stop passing the null'].map((name) => checkpoint.evidence.put(`From 0000000000000000000000000000000000000000 Mon Sep 17 00:00:00 2001\nSubject: [PATCH] ${name}\n\n---\n`)),
    }, 4);
  });
  // A tenth run, read-only and continued into the fix pass (R6 of fix pass
  // continuation), every event at the version the engine now writes: its
  // review ranks two findings, the decider fixes the first and leaves the
  // second, and its read-only report is written; then the same command
  // with --fix pins the fix pass, with no check settled by a flag, and
  // raises the run budget; the survey is asked again for the checks alone,
  // its convention source standing; and the fix pass runs one fixer, which
  // applies the first finding, to a second report with its one patch.
  const continuedRun = checkpoint.createRun({ worktree: '/fixture/continued' });
  const continued = new ReviewHistory(checkpoint, continuedRun.id, checkpoint.append(continuedRun.id, continuedRun.lastSequence, [{ kind: 'scope.captured', version: 1, payload: fixScope }]).lastSequence);
  continued.add('review.configured', {
    runtime: 'claude',
    executable: '/fixture/bin/claude',
    executableArgs: [],
    version: '2.1.301',
    models: { strong: 'opus', fast: 'sonnet' },
    roles: decidedRoles,
    rolesDigest: 'b'.repeat(64),
    concurrency: 4,
    runBudgetUsd: 60,
    fix: false,
    checks: null,
    fixes: null,
    survey: { userRules: 'judge' },
    codex: null,
  }, 5);
  const contributing = { path: 'CONTRIBUTING.md', level: 'repository', governs: 'code style and tests', appliesTo: null, grounds: null };
  continued.phaseV5('survey', () => {
    continued.launch('701', 'surveyor survey:survey');
    continued.finishWorker('701');
    continued.add('survey.recorded', { workerId: continued.id('701'), conventions: [contributing], userRules: [], checks: null, note: '' });
  });
  continued.phaseV5('triage', () => {
    continued.launch('702', 'triage triage:SCAN');
    continued.finishWorker('702');
    continued.add('candidates.recorded', { phase: 'triage', key: 'SCAN', workerId: continued.id('702'), candidates: [continued.candidate('SCAN-1', 'SCAN', 1)], leads: finderAngles.map((angle) => ({ angle, lead: null })) });
  });
  continued.phaseV5('finders', () => {
    for (const angle of finderAngles) {
      const tag = String(710 + finderAngles.indexOf(angle));
      continued.launch(tag, `finder-${angle} finders:${angle}`);
      continued.finishWorker(tag);
      continued.add('candidates.recorded', { phase: 'finders', key: angle, workerId: continued.id(tag), candidates: angle === 'DESIGN' ? [continued.candidate('DESIGN-1', 'DESIGN', 1)] : [], leads: null });
    }
  });
  continued.phaseV5('deduplication', () => {
    continued.launch('720', 'deduplication deduplication:deduplication');
    continued.finishWorker('720');
    continued.add('deduplication.recorded', { phase: 'deduplication', workerId: continued.id('720'), groups: [] });
  });
  continued.phaseV5('verification', () => {
    continued.add('verification.planned', { phase: 'verification', groups: [{ id: 'g1', candidateIds: ['DESIGN-1', 'SCAN-1'] }] });
    continued.launch('721', 'verifier verification:g1');
    continued.finishWorker('721');
    continued.add('verdicts.recorded', { phase: 'verification', groupId: 'g1', workerId: continued.id('721'), verdicts: [
      { id: 'DESIGN-1', verdict: 'PLAUSIBLE', evidence: 'Not CONFIRMED: the helper reads better, which is a matter of taste.' },
      { id: 'SCAN-1', verdict: 'CONFIRMED', evidence: 'line 1 dereferences the null an empty input gives' },
    ] });
  });
  continued.phaseV5('sweep', () => {
    continued.launch('730', 'sweep sweep:sweep');
    continued.finishWorker('730');
    continued.add('candidates.recorded', { phase: 'sweep', key: 'sweep', workerId: continued.id('730'), candidates: [], leads: null });
  });
  continued.phaseV5('sweep-deduplication', () => {});
  continued.phaseV5('sweep-verification', () => continued.add('verification.planned', { phase: 'sweep-verification', groups: [] }));
  continued.phaseV5('merge-rank', () => {
    continued.launch('740', 'merge-rank merge-rank:merge-rank');
    continued.finishWorker('740');
    continued.add('ranking.recorded', { workerId: continued.id('740'), findings: [
      { id: 'SCAN-1', members: [], severity: 'major', summary: 'changed() dereferences a null', reason: 'a crash on reachable input' },
      { id: 'DESIGN-1', members: [], severity: 'minor', summary: 'extract the helper', reason: 'one helper reads better' },
    ] });
  });
  continued.phaseV5('decision', () => {
    continued.launch('745', 'decider decision:decision');
    continued.finishWorker('745');
    continued.add('decisions.recorded', { workerId: continued.id('745'), decisions: [
      { id: 'SCAN-1', decision: 'fix', grounds: 'an empty input reaches the dereference', fix: { approach: 'guard the null in changed() before it is read', rejected: [] }, leave: null, ask: null, departure: null },
      { id: 'DESIGN-1', decision: 'leave', grounds: 'the helper would edit only lines the change does not touch', fix: null, leave: { reason: 'outside-change-not-regression', supersededBy: null }, ask: null, departure: null },
    ] });
  });
  const continuedSpend = (workers: number) => ({ workers, seconds: workers * 30, costUsd: workers * 0.5, costUnreported: 0, inputTokens: workers * 1000, cachedInputTokens: workers * 200, outputTokens: workers * 100 });
  continued.phaseV5('report', () => {
    const workersPerPhase: Partial<Record<(typeof reviewVocabularyV4.phases)[number], number>> = { survey: 1, triage: 1, finders: 9, deduplication: 1, verification: 1, sweep: 1, 'merge-rank': 1, decision: 1 };
    const read = reviewVocabularyV4.phases.filter((phase) => !['baseline-checks', 'fixes', 'checks', 'repair', 'repair-checks'].includes(phase));
    continued.add('report.written', {
      report: checkpoint.evidence.put('# Deep review report\n\nfixture read-only report of a run continued later\n'),
      statistics: { phases: read.map((phase) => ({ phase, ...continuedSpend(workersPerPhase[phase] ?? 0) })), total: continuedSpend(16), budgetApplied: true },
      patches: [],
    }, 4);
  });
  // The same command with --fix, and no --check or --no-check: the fix pass is pinned with the policy's timeout and batch size, and the survey asked for every kind.
  continued.add('fix.pinned', { checks: { timeoutMs: 1_200_000 }, fixes: { batchSize: 4 }, plannedChecks: null });
  continued.add('limits.changed', { concurrency: 4, runBudgetUsd: 80 });
  const continuedChecks = { build: 'npm run build', test: 'npm test' };
  continued.phaseV5('survey', () => {
    continued.launch('751', 'surveyor survey:survey');
    continued.finishWorker('751');
    // The convention source stands as the read-only survey recorded it; the answer adds the checks.
    continued.add('survey.recorded', {
      workerId: continued.id('751'),
      conventions: [contributing],
      userRules: [],
      checks: [
        { kind: 'build', command: continuedChecks.build, basis: 'stated', source: { path: 'CONTRIBUTING.md', quote: '`npm run build`' }, missingTool: null, reason: null },
        { kind: 'typecheck', command: null, basis: null, source: null, missingTool: null, reason: 'the build typechecks' },
        { kind: 'lint', command: null, basis: null, source: null, missingTool: null, reason: 'the project has no linter' },
        { kind: 'test', command: continuedChecks.test, basis: 'stated', source: { path: 'CONTRIBUTING.md', quote: '`npm test`' }, missingTool: null, reason: null },
      ],
      note: 'checks only; the conventions stand',
    });
    continued.add('checks.planned', { checks: [
      { kind: 'build', command: continuedChecks.build, origin: 'survey', reason: null, source: { path: 'CONTRIBUTING.md', quote: '`npm run build`', basis: 'stated' } },
      { kind: 'typecheck', command: null, origin: 'none', reason: 'the build typechecks', source: null },
      { kind: 'lint', command: null, origin: 'none', reason: 'the project has no linter', source: null },
      { kind: 'test', command: continuedChecks.test, origin: 'survey', reason: null, source: { path: 'CONTRIBUTING.md', quote: '`npm test`', basis: 'stated' } },
    ] }, 2);
  });
  continued.phaseV5('baseline-checks', () => {
    continued.check('baseline-checks', 'build', continuedChecks.build, 'passed');
    continued.check('baseline-checks', 'test', continuedChecks.test, 'passed');
  });
  continued.phaseV5('fixes', () => {
    continued.add('fixes.planned', {
      routes: [{ id: 'SCAN-1', route: 'fixer' }, { id: 'DESIGN-1', route: 'held' }],
      clusters: [{ id: 'c1', findingIds: ['SCAN-1'], files: ['src/changed.ts'] }],
      batches: [{ key: 'c1-1', cluster: 'c1', findingIds: ['SCAN-1'] }],
    });
    continued.launch('760', 'fixer fixes:c1-1');
    continued.finishWorker('760');
    continued.add('fix.recorded', { phase: 'fixes', key: 'c1-1', workerId: continued.id('760'), findings: [finding('SCAN-1', 'applied', ['src/changed.ts'], 'fix: Guard the null in changed()')], drift: [], tests: [], suite: { result: 'pass', command: continuedChecks.test, failures: '' }, violations: [] });
    continued.add('tree.revised', { phase: 'fixes', source: { kind: 'fix', key: 'c1-1', workerId: continued.id('760') }, change: { findings: ['SCAN-1'], message: message('fix: Guard the null in changed()') }, files: [
      { path: 'src/changed.ts', status: 'modified', before: continued.frozen('after\n'), beforeSymlink: false, symlink: false, after: continued.frozen('after; // guarded\n') },
    ] });
    continued.add('fixes.replanned', { blocked: [], clusters: [], batches: [] });
  }, 'completed', { end: true });
  continued.phaseV5('checks', () => {
    continued.check('checks', 'build', continuedChecks.build, 'passed');
    continued.check('checks', 'test', continuedChecks.test, 'passed');
  });
  continued.phaseV5('repair', () => {});
  continued.phaseV5('repair-checks', () => {});
  continued.phaseV5('report', () => {
    // Both passes counted: the survey's two surveyors, and the one fixer.
    const workersPerPhase: Partial<Record<(typeof reviewVocabularyV4.phases)[number], number>> = { survey: 2, triage: 1, finders: 9, deduplication: 1, verification: 1, sweep: 1, 'merge-rank': 1, decision: 1, fixes: 1 };
    continued.add('report.written', {
      report: checkpoint.evidence.put('# Deep review report\n\nfixture report of a run continued into the fix pass\n'),
      statistics: { phases: reviewVocabularyV4.phases.map((phase) => ({ phase, ...continuedSpend(workersPerPhase[phase] ?? 0), ...(phase === 'baseline-checks' || phase === 'checks' ? { seconds: 8 } : {}) })), total: continuedSpend(18), budgetApplied: true },
      patches: [checkpoint.evidence.put('From 0000000000000000000000000000000000000000 Mon Sep 17 00:00:00 2001\nSubject: [PATCH] fix: Guard the null in changed()\n\n---\n')],
    }, 4);
  });
  // An eleventh run, every event at the version the engine now writes: a
  // fix run with the decision step whose review ranks two findings; the
  // decider fixes the first, departing from a rule, and asks about the
  // second with a default that keeps the code; one fixer applies the
  // first; the report is written and deep-review commit builds the first
  // series, the change and the fix. The author then answers the question
  // with its second option, which owes an edit; an answer pass opens, its
  // one fixer applies the answer in one revision, the checks run again,
  // the second report is written with both patches, and a later series
  // commits the pass's revision from the first series' last commit.
  const answeredRun = checkpoint.createRun({ worktree: '/fixture/answered' });
  const answered = new ReviewHistory(checkpoint, answeredRun.id, checkpoint.append(answeredRun.id, answeredRun.lastSequence, [{ kind: 'scope.captured', version: 1, payload: fixScope }]).lastSequence);
  const answeredChecks = { build: 'npm run build', test: 'npm test' };
  answered.add('review.configured', {
    runtime: 'claude',
    executable: '/fixture/bin/claude',
    executableArgs: [],
    version: '2.1.305',
    models: { strong: 'opus', fast: 'sonnet' },
    roles: decidedRoles,
    rolesDigest: 'c'.repeat(64),
    concurrency: 4,
    runBudgetUsd: 60,
    fix: true,
    checks: { timeoutMs: 1_200_000 },
    fixes: { batchSize: 4 },
    survey: { userRules: 'judge' },
    codex: null,
  }, 5);
  answered.phaseV6('survey', () => {
    answered.launch('801', 'surveyor survey:survey');
    answered.finishWorker('801');
    answered.add('survey.recorded', {
      workerId: answered.id('801'),
      conventions: [],
      userRules: [],
      checks: [
        { kind: 'build', command: answeredChecks.build, basis: 'stated', source: { path: 'package.json', quote: '"build"' }, missingTool: null, reason: null },
        { kind: 'typecheck', command: null, basis: null, source: null, missingTool: null, reason: 'the build typechecks' },
        { kind: 'lint', command: null, basis: null, source: null, missingTool: null, reason: 'the project has no linter' },
        { kind: 'test', command: answeredChecks.test, basis: 'stated', source: { path: 'package.json', quote: '"test"' }, missingTool: null, reason: null },
      ],
      note: '',
    });
    answered.add('checks.planned', { checks: [
      { kind: 'build', command: answeredChecks.build, origin: 'survey', reason: null, source: { path: 'package.json', quote: '"build"', basis: 'stated' } },
      { kind: 'typecheck', command: null, origin: 'none', reason: 'the build typechecks', source: null },
      { kind: 'lint', command: null, origin: 'none', reason: 'the project has no linter', source: null },
      { kind: 'test', command: answeredChecks.test, origin: 'survey', reason: null, source: { path: 'package.json', quote: '"test"', basis: 'stated' } },
    ] }, 2);
  });
  answered.phaseV6('triage', () => {
    answered.launch('802', 'triage triage:SCAN');
    answered.finishWorker('802');
    answered.add('candidates.recorded', { phase: 'triage', key: 'SCAN', workerId: answered.id('802'), candidates: [answered.candidate('SCAN-1', 'SCAN', 1)], leads: finderAngles.map((angle) => ({ angle, lead: null })) });
  });
  answered.phaseV6('finders', () => {
    for (const angle of finderAngles) {
      const tag = String(810 + finderAngles.indexOf(angle));
      answered.launch(tag, `finder-${angle} finders:${angle}`);
      answered.finishWorker(tag);
      answered.add('candidates.recorded', { phase: 'finders', key: angle, workerId: answered.id(tag), candidates: angle === 'DESIGN' ? [answered.candidate('DESIGN-1', 'DESIGN', 1)] : [], leads: null });
    }
  });
  answered.phaseV6('deduplication', () => {
    answered.launch('820', 'deduplication deduplication:deduplication');
    answered.finishWorker('820');
    answered.add('deduplication.recorded', { phase: 'deduplication', workerId: answered.id('820'), groups: [] });
  });
  answered.phaseV6('verification', () => {
    answered.add('verification.planned', { phase: 'verification', groups: [{ id: 'g1', candidateIds: ['DESIGN-1', 'SCAN-1'] }] });
    answered.launch('821', 'verifier verification:g1');
    answered.finishWorker('821');
    answered.add('verdicts.recorded', { phase: 'verification', groupId: 'g1', workerId: answered.id('821'), verdicts: [
      { id: 'DESIGN-1', verdict: 'PLAUSIBLE', evidence: 'Not CONFIRMED: whether an empty input is an error is not stated.' },
      { id: 'SCAN-1', verdict: 'CONFIRMED', evidence: 'line 1 dereferences the null an empty input gives' },
    ] });
  });
  answered.phaseV6('sweep', () => {
    answered.launch('830', 'sweep sweep:sweep');
    answered.finishWorker('830');
    answered.add('candidates.recorded', { phase: 'sweep', key: 'sweep', workerId: answered.id('830'), candidates: [], leads: null });
  });
  answered.phaseV6('sweep-deduplication', () => {});
  answered.phaseV6('sweep-verification', () => answered.add('verification.planned', { phase: 'sweep-verification', groups: [] }));
  answered.phaseV6('merge-rank', () => {
    answered.launch('840', 'merge-rank merge-rank:merge-rank');
    answered.finishWorker('840');
    answered.add('ranking.recorded', { workerId: answered.id('840'), findings: [
      { id: 'SCAN-1', members: [], severity: 'major', summary: 'changed() dereferences a null', reason: 'a crash on reachable input' },
      { id: 'DESIGN-1', members: [], severity: 'minor', summary: 'an empty input is accepted silently', reason: 'the intent is not stated' },
    ] });
  });
  answered.phaseV6('decision', () => {
    answered.launch('845', 'decider decision:decision');
    answered.finishWorker('845');
    answered.add('decisions.recorded', { workerId: answered.id('845'), decisions: [
      { id: 'SCAN-1', decision: 'fix', grounds: 'an empty input reaches the dereference', fix: { approach: 'guard the null in changed() before it is read', rejected: [] }, leave: null, ask: null, departure: { rule: 'changed() trusts its callers', source: 'src/changed.ts:1', reason: 'the caller that made it safe is gone' } },
      { id: 'DESIGN-1', decision: 'ask', grounds: 'nothing in the repository states whether an empty input is an error', fix: null, leave: null, ask: {
        question: 'Should changed() reject an empty input?',
        options: [
          { option: 'keep accepting it', cost: 'an empty input passes silently', rule: 'changed() accepts an empty input', edits: false },
          { option: 'reject it with an error', cost: 'callers that pass one now see an error', rule: 'changed() rejects an empty input', edits: true },
        ],
        recommended: 1,
        applied: 0,
        searched: ['README.md', 'src/changed.ts'],
      }, departure: null },
    ] });
  });
  answered.phaseV6('baseline-checks', () => {
    answered.check('baseline-checks', 'build', answeredChecks.build, 'passed', 2);
    answered.check('baseline-checks', 'test', answeredChecks.test, 'passed', 2);
  });
  answered.phaseV6('fixes', () => {
    answered.add('fixes.planned', {
      routes: [{ id: 'SCAN-1', route: 'fixer' }, { id: 'DESIGN-1', route: 'held' }],
      clusters: [{ id: 'c1', findingIds: ['SCAN-1'], files: ['src/changed.ts'] }],
      batches: [{ key: 'c1-1', cluster: 'c1', findingIds: ['SCAN-1'] }],
    });
    answered.launch('860', 'fixer fixes:c1-1');
    answered.finishWorker('860');
    answered.add('fix.recorded', { phase: 'fixes', key: 'c1-1', workerId: answered.id('860'), findings: [finding('SCAN-1', 'applied', ['src/changed.ts'], 'fix: Guard the null in changed()')], drift: [], tests: [], suite: { result: 'pass', command: answeredChecks.test, failures: '' }, violations: [] }, 2);
    answered.add('tree.revised', { phase: 'fixes', source: { kind: 'fix', key: 'c1-1', workerId: answered.id('860') }, change: { findings: ['SCAN-1'], message: message('fix: Guard the null in changed()') }, files: [
      { path: 'src/changed.ts', status: 'modified', before: answered.frozen('after\n'), beforeSymlink: false, symlink: false, after: answered.frozen('after; // guarded\n') },
    ] }, 2);
    answered.add('fixes.replanned', { blocked: [], clusters: [], batches: [] });
  }, 'completed', { end: true });
  answered.phaseV6('checks', () => {
    answered.check('checks', 'build', answeredChecks.build, 'passed', 2);
    answered.check('checks', 'test', answeredChecks.test, 'passed', 2);
  });
  answered.phaseV6('repair', () => {});
  answered.phaseV6('repair-checks', () => {});
  const answeredSpend = (workers: number) => ({ workers, seconds: workers * 30, costUsd: workers * 0.5, costUnreported: 0, inputTokens: workers * 1000, cachedInputTokens: workers * 200, outputTokens: workers * 100 });
  const answeredPatch = (subject: string) => checkpoint.evidence.put(`From 0000000000000000000000000000000000000000 Mon Sep 17 00:00:00 2001\nSubject: [PATCH] ${subject}\n\n---\n`);
  answered.phaseV6('report', () => {
    const workersPerPhase: Partial<Record<Phase, number>> = { survey: 1, triage: 1, finders: 9, deduplication: 1, verification: 1, sweep: 1, 'merge-rank': 1, decision: 1, fixes: 1 };
    const ran = reviewVocabularyV6.phases.filter((phase) => phase !== 'answer' && phase !== 'answer-checks');
    answered.add('report.written', {
      report: checkpoint.evidence.put('# Deep review report\n\nfixture report of a fix run before its answer\n'),
      statistics: { phases: ran.map((phase) => ({ phase, ...answeredSpend(workersPerPhase[phase] ?? 0) })), total: answeredSpend(17), budgetApplied: true },
      patches: [answeredPatch('fix: Guard the null in changed()')],
    }, 5);
  });
  // deep-review commit: the change first, in worktree mode, then the fix.
  const firstSeries = { commits: [{ sha: '7'.repeat(40), revision: 'change', subject: 'feat: Accept an empty input' }, { sha: '8'.repeat(40), revision: 0, subject: 'fix: Guard the null in changed()' }], from: fixScope.head, to: '8'.repeat(40) };
  answered.add('commits.created', firstSeries);
  // deep-review answer --finding DESIGN-1 --option 2: recorded, then the pass over it.
  answered.add('answer.recorded', { id: 'DESIGN-1', answer: { kind: 'option', option: 1 }, note: 'an empty input is a caller\'s mistake' });
  answered.add('answer.pass', { ids: ['DESIGN-1'] });
  answered.phaseV6('answer', () => {
    answered.launch('870', 'fixer answer:pass-1');
    answered.finishWorker('870');
    answered.add('fix.recorded', { phase: 'answer', key: 'pass-1', workerId: answered.id('870'), findings: [finding('DESIGN-1', 'applied', ['src/changed.ts'], 'fix: Reject an empty input, as the author chose')], drift: [], tests: [], suite: { result: 'pass', command: answeredChecks.test, failures: '' }, violations: [] }, 2);
    answered.add('tree.revised', { phase: 'answer', source: { kind: 'fix', key: 'pass-1', workerId: answered.id('870') }, change: { findings: ['DESIGN-1'], message: message('fix: Reject an empty input, as the author chose') }, files: [
      { path: 'src/changed.ts', status: 'modified', before: answered.frozen('after; // guarded\n'), beforeSymlink: false, symlink: false, after: answered.frozen('after; // guarded, empty refused\n') },
    ] }, 2);
  }, 'completed', { end: true });
  answered.phaseV6('answer-checks', () => {
    answered.check('answer-checks', 'build', answeredChecks.build, 'passed', 2);
    answered.check('answer-checks', 'test', answeredChecks.test, 'passed', 2);
  });
  answered.phaseV6('report', () => {
    const workersPerPhase: Partial<Record<Phase, number>> = { survey: 1, triage: 1, finders: 9, deduplication: 1, verification: 1, sweep: 1, 'merge-rank': 1, decision: 1, fixes: 1, answer: 1 };
    answered.add('report.written', {
      report: checkpoint.evidence.put('# Deep review report\n\nfixture report of a fix run after its answer pass\n'),
      statistics: { phases: reviewVocabularyV6.phases.map((phase) => ({ phase, ...answeredSpend(workersPerPhase[phase] ?? 0) })), total: answeredSpend(18), budgetApplied: true },
      patches: [answeredPatch('fix: Guard the null in changed()'), answeredPatch('fix: Reject an empty input, as the author chose')],
    }, 5);
  });
  // deep-review commit again: the pass's revision alone, from the first series' last commit.
  answered.add('commits.created', { commits: [{ sha: '9'.repeat(40), revision: 1, subject: 'fix: Reject an empty input, as the author chose' }], from: '8'.repeat(40), to: '9'.repeat(40) });
  // A twelfth run, configured from the settings (R6, R10, R11 of the
  // configuration), every event at the version the engine now writes: its
  // scope leaves out the build output that the repository's file names in
  // scope.exclude; its configuration records the files read, the layer of
  // each recorded setting, a repository check an operator's file did not
  // follow and an ignored name; and its survey answers for the two kinds
  // no setting settles, so its checks are planned with the two settings'
  // commands, each with its layer. It stops there, active.
  const settledRun = checkpoint.createRun({ worktree: '/fixture/settled' });
  const settledScope = {
    ...fixScope,
    request: { paths: [], exclude: ['dist/**'] },
    excluded: { paths: ['dist/changed.js'], count: 1 },
  };
  const settled = new ReviewHistory(checkpoint, settledRun.id, checkpoint.append(settledRun.id, settledRun.lastSequence, [{ kind: 'scope.captured', version: 2, payload: settledScope }]).lastSequence);
  const settledFiles = [
    { layer: 'repository', path: '.deep-review/config.toml', sha256: 'd'.repeat(64), commit: fixScope.base },
    { layer: 'operator', path: '/fixture/home/.config/deep-review/config.toml', sha256: 'e'.repeat(64), commit: null },
  ];
  settled.add('review.configured', {
    runtime: 'claude',
    executable: '/fixture/bin/claude',
    executableArgs: [],
    version: '2.1.310',
    models: { strong: 'opus', fast: 'sonnet' },
    roles: decidedRoles,
    rolesDigest: 'd'.repeat(64),
    concurrency: 4,
    runBudgetUsd: 120,
    fix: true,
    checks: { timeoutMs: 1_800_000 },
    fixes: { batchSize: 4 },
    survey: { userRules: 'judge' },
    codex: null,
    settings: {
      files: settledFiles,
      repository: { state: 'read', commit: fixScope.base, edited: false },
      values: { 'review.base': 'origin/main', 'scope.default': 'auto', 'scope.exclude': ['dist/**'], 'tools.path': [], 'checks.build': null, 'checks.typecheck': null, 'checks.lint': false, 'checks.test': 'npm run test:fast' },
      layers: {
        'review.base': 'default', 'scope.default': 'default', 'scope.exclude': 'repository', 'tools.path': 'default', 'conventions.user_rules': 'default', 'budget.usd': 'repository', 'run.concurrency': 'default',
        'checks.build': 'default', 'checks.typecheck': 'default', 'checks.lint': 'repository', 'checks.test': 'clone', 'checks.timeout_minutes': 'repository',
        'runtimes.claude.strong': 'default', 'runtimes.claude.fast': 'default', 'runtimes.claude.executable': 'flag', 'runtimes.claude.args': 'default',
      },
      notFollowed: [{ name: 'checks.test', repository: 'npm test', value: 'npm run test:fast', layer: 'clone' }],
      ignored: [{ layer: 'operator', path: '/fixture/home/.config/deep-review/config.toml', name: 'report.formats', reason: 'no such setting' }],
    },
  }, 6);
  settled.phaseV6('survey', () => {
    settled.launch('901', 'surveyor survey:survey');
    settled.finishWorker('901');
    settled.add('survey.recorded', {
      workerId: settled.id('901'),
      conventions: [],
      userRules: [],
      checks: [
        { kind: 'build', command: 'npm run build', basis: 'stated', source: { path: 'package.json', quote: '"build"' }, missingTool: null, reason: null },
        { kind: 'typecheck', command: null, basis: null, source: null, missingTool: null, reason: 'the build typechecks' },
      ],
      note: '',
    });
    settled.add('checks.planned', { checks: [
      { kind: 'build', command: 'npm run build', origin: 'survey', layer: null, reason: null, source: { path: 'package.json', quote: '"build"', basis: 'stated' } },
      { kind: 'typecheck', command: null, origin: 'none', layer: null, reason: 'the build typechecks', source: null },
      { kind: 'lint', command: null, origin: 'setting', layer: 'repository', reason: 'dropped by checks.lint = false in the repository\'s file', source: null },
      { kind: 'test', command: 'npm run test:fast', origin: 'setting', layer: 'clone', reason: null, source: null },
    ] }, 3);
  });
  // A thirteenth run, read-only and configured from the settings, its review
  // complete with no finding to rank, continued into the fix pass by a pin
  // whose settings settle every kind, so its checks are planned with it and
  // its survey is not asked again (R6 of the configuration).
  const repinnedRun = checkpoint.createRun({ worktree: '/fixture/repinned' });
  const repinned = new ReviewHistory(checkpoint, repinnedRun.id, checkpoint.append(repinnedRun.id, repinnedRun.lastSequence, [{ kind: 'scope.captured', version: 2, payload: { ...fixScope, request: { paths: [], exclude: [] }, excluded: { paths: [], count: 0 } } }]).lastSequence);
  repinned.add('review.configured', {
    runtime: 'claude',
    executable: '/fixture/bin/claude',
    executableArgs: [],
    version: '2.1.310',
    models: { strong: 'opus', fast: 'sonnet' },
    roles: decidedRoles,
    rolesDigest: 'd'.repeat(64),
    concurrency: 4,
    runBudgetUsd: 60,
    fix: false,
    checks: null,
    fixes: null,
    survey: { userRules: 'judge' },
    codex: null,
    settings: {
      files: [],
      repository: { state: 'absent', commit: fixScope.base, edited: false },
      values: { 'review.base': null, 'scope.default': 'auto', 'scope.exclude': [], 'tools.path': [] },
      layers: {
        'review.base': 'default', 'scope.default': 'default', 'scope.exclude': 'default', 'tools.path': 'default', 'conventions.user_rules': 'default', 'budget.usd': 'default', 'run.concurrency': 'default',
        'runtimes.claude.strong': 'default', 'runtimes.claude.fast': 'default', 'runtimes.claude.executable': 'default', 'runtimes.claude.args': 'default',
      },
      notFollowed: [],
      ignored: [],
    },
  }, 6);
  repinned.phaseV6('survey', () => {
    repinned.launch('951', 'surveyor survey:survey');
    repinned.finishWorker('951');
    repinned.add('survey.recorded', { workerId: repinned.id('951'), conventions: [], userRules: [], checks: null, note: '' });
  });
  repinned.phaseV6('triage', () => {
    repinned.launch('952', 'triage triage:SCAN');
    repinned.finishWorker('952');
    repinned.add('candidates.recorded', { phase: 'triage', key: 'SCAN', workerId: repinned.id('952'), candidates: [repinned.candidate('SCAN-1', 'SCAN', 1)], leads: finderAngles.map((angle) => ({ angle, lead: null })) });
  });
  repinned.phaseV6('finders', () => {
    for (const angle of finderAngles) {
      const tag = String(960 + finderAngles.indexOf(angle));
      repinned.launch(tag, `finder-${angle} finders:${angle}`);
      repinned.finishWorker(tag);
      repinned.add('candidates.recorded', { phase: 'finders', key: angle, workerId: repinned.id(tag), candidates: [], leads: null });
    }
  });
  repinned.phaseV6('deduplication', () => {
    repinned.launch('970', 'deduplication deduplication:deduplication');
    repinned.finishWorker('970');
    repinned.add('deduplication.recorded', { phase: 'deduplication', workerId: repinned.id('970'), groups: [] });
  });
  repinned.phaseV6('verification', () => {
    repinned.add('verification.planned', { phase: 'verification', groups: [{ id: 'g1', candidateIds: ['SCAN-1'] }] });
    repinned.launch('971', 'verifier verification:g1');
    repinned.finishWorker('971');
    repinned.add('verdicts.recorded', { phase: 'verification', groupId: 'g1', workerId: repinned.id('971'), verdicts: [{ id: 'SCAN-1', verdict: 'CONFIRMED', evidence: 'line 1 dereferences the null an empty input gives' }] });
  });
  repinned.phaseV6('sweep', () => {
    repinned.launch('980', 'sweep sweep:sweep');
    repinned.finishWorker('980');
    repinned.add('candidates.recorded', { phase: 'sweep', key: 'sweep', workerId: repinned.id('980'), candidates: [], leads: null });
  });
  repinned.phaseV6('sweep-deduplication', () => {});
  repinned.phaseV6('sweep-verification', () => repinned.add('verification.planned', { phase: 'sweep-verification', groups: [] }));
  repinned.phaseV6('merge-rank', () => {
    repinned.launch('990', 'merge-rank merge-rank:merge-rank');
    repinned.finishWorker('990');
    repinned.add('ranking.recorded', { workerId: repinned.id('990'), findings: [{ id: 'SCAN-1', members: [], severity: 'major', summary: 'changed() dereferences a null', reason: 'a crash on reachable input' }] });
  });
  repinned.phaseV6('decision', () => {
    repinned.launch('995', 'decider decision:decision');
    repinned.finishWorker('995');
    repinned.add('decisions.recorded', { workerId: repinned.id('995'), decisions: [
      { id: 'SCAN-1', decision: 'fix', grounds: 'an empty input reaches the dereference', fix: { approach: 'guard the null in changed() before it is read', rejected: [] }, leave: null, ask: null, departure: null },
    ] });
  });
  repinned.phaseV6('report', () => {
    const workersPerPhase: Partial<Record<Phase, number>> = { survey: 1, triage: 1, finders: 9, deduplication: 1, verification: 1, sweep: 1, 'merge-rank': 1, decision: 1 };
    const read = reviewVocabularyV6.phases.filter((phase) => !['baseline-checks', 'fixes', 'checks', 'repair', 'repair-checks', 'answer', 'answer-checks'].includes(phase));
    repinned.add('report.written', {
      report: checkpoint.evidence.put('# Deep review report\n\nfixture read-only report of a run configured from the settings\n'),
      statistics: { phases: read.map((phase) => ({ phase, ...answeredSpend(workersPerPhase[phase] ?? 0) })), total: answeredSpend(16), budgetApplied: true },
      patches: [],
    }, 5);
  });
  // The same command with --fix: the repository's file at the run's base settles build and lint, and the clone's file test and tools.path; --no-check drops typecheck.
  repinned.add('fix.pinned', {
    checks: { timeoutMs: 1_200_000 },
    fixes: { batchSize: 4 },
    plannedChecks: [
      { kind: 'build', command: 'npm run build', origin: 'setting', layer: 'repository', reason: null, source: null },
      { kind: 'typecheck', command: null, origin: 'setting', layer: 'flag', reason: 'dropped by --no-check', source: null },
      { kind: 'lint', command: 'npm run lint', origin: 'setting', layer: 'repository', reason: null, source: null },
      { kind: 'test', command: 'npm test', origin: 'setting', layer: 'clone', reason: null, source: null },
    ],
    settings: {
      values: { 'checks.build': 'npm run build', 'checks.typecheck': false, 'checks.lint': 'npm run lint', 'checks.test': 'npm test', 'tools.path': ['/fixture/repinned/.venv/bin'] },
      layers: { 'checks.build': 'repository', 'checks.typecheck': 'flag', 'checks.lint': 'repository', 'checks.test': 'clone', 'checks.timeout_minutes': 'default', 'tools.path': 'clone' },
      files: [
        { layer: 'repository', path: '.deep-review/config.toml', sha256: 'f'.repeat(64), commit: fixScope.base },
        { layer: 'clone', path: '/fixture/repinned/.git/deep-review.toml', sha256: 'a'.repeat(64), commit: null },
      ],
      repository: { state: 'read', commit: fixScope.base, edited: false },
      notFollowed: [{ name: 'checks.test', repository: 'make test', value: 'npm test', layer: 'clone' }],
      ignored: [],
    },
  }, 2);
  // A fourteenth run, a fix run that holds each record of resumable runs
  // (R16 of resumable runs). A stop cuts its finders while RIPPLE's worker,
  // ended by a kill mark, has failed and DESIGN's is in flight; the next
  // engine records DESIGN lost and starts the phase again, which gives each
  // unit fresh attempts (R5). Its baseline runs build, then test, which a
  // kill mark cuts; the engine writes back the file test wrote (R7) and
  // runs test again, which times out, and once more, which fails; a stop
  // cuts the attempt, and the next one runs the failed test again, which
  // passes (R3, R4). Its fixer meets the usage limit of Claude Code, which
  // blocks the fixes (R14); at the next attempt the run budget leaves its
  // batch not attempted, so no second round is planned, and the run writes
  // its report. The same command with a higher budget reopens the fix pass
  // in one append with the new limits (R11, TD8), whose fixer applies the
  // fix; the checks after it run, and a second report is written. Its first
  // series of commits is prepared, dropped since the branch did not move,
  // prepared again and created (R9). Its triage, its finders and its sweep
  // record their candidates at version 2, the triage with its account of
  // the change (R3 of the brief of a run).
  const resumedRun = checkpoint.createRun({ worktree: '/fixture/resumed' });
  const resumed = new ReviewHistory(checkpoint, resumedRun.id, checkpoint.append(resumedRun.id, resumedRun.lastSequence, [{ kind: 'scope.captured', version: 2, payload: { ...fixScope, request: { paths: [], exclude: [] }, excluded: { paths: [], count: 0 } } }]).lastSequence);
  const resumedChecks = { build: 'npm run build', test: 'npm test' };
  resumed.add('review.configured', {
    runtime: 'claude',
    executable: '/fixture/bin/claude',
    executableArgs: [],
    version: '2.1.320',
    models: { strong: 'opus', fast: 'sonnet' },
    roles: decidedRoles,
    rolesDigest: 'e'.repeat(64),
    concurrency: 4,
    runBudgetUsd: 20,
    fix: true,
    checks: { timeoutMs: 1_200_000 },
    fixes: { batchSize: 4 },
    survey: { userRules: 'judge' },
    codex: null,
    settings: {
      files: [],
      repository: { state: 'absent', commit: fixScope.base, edited: false },
      values: { 'review.base': null, 'scope.default': 'auto', 'scope.exclude': [], 'tools.path': [], 'checks.build': null, 'checks.typecheck': null, 'checks.lint': null, 'checks.test': null },
      layers: {
        'review.base': 'default', 'scope.default': 'default', 'scope.exclude': 'default', 'tools.path': 'default', 'conventions.user_rules': 'default', 'budget.usd': 'flag', 'run.concurrency': 'default',
        'checks.build': 'default', 'checks.typecheck': 'default', 'checks.lint': 'default', 'checks.test': 'default', 'checks.timeout_minutes': 'default',
        'runtimes.claude.strong': 'default', 'runtimes.claude.fast': 'default', 'runtimes.claude.executable': 'default', 'runtimes.claude.args': 'default',
      },
      notFollowed: [],
      ignored: [],
    },
  }, 6);
  resumed.phaseV6('survey', () => {
    resumed.launch('a01', 'surveyor survey:survey');
    resumed.finishWorker('a01');
    resumed.add('survey.recorded', {
      workerId: resumed.id('a01'),
      conventions: [],
      userRules: [],
      checks: [
        { kind: 'build', command: resumedChecks.build, basis: 'stated', source: { path: 'package.json', quote: '"build"' }, missingTool: null, reason: null },
        { kind: 'typecheck', command: null, basis: null, source: null, missingTool: null, reason: 'the build typechecks' },
        { kind: 'lint', command: null, basis: null, source: null, missingTool: null, reason: 'the project has no linter' },
        { kind: 'test', command: resumedChecks.test, basis: 'stated', source: { path: 'package.json', quote: '"test"' }, missingTool: null, reason: null },
      ],
      note: '',
    });
    resumed.add('checks.planned', { checks: [
      { kind: 'build', command: resumedChecks.build, origin: 'survey', layer: null, reason: null, source: { path: 'package.json', quote: '"build"', basis: 'stated' } },
      { kind: 'typecheck', command: null, origin: 'none', layer: null, reason: 'the build typechecks', source: null },
      { kind: 'lint', command: null, origin: 'none', layer: null, reason: 'the project has no linter', source: null },
      { kind: 'test', command: resumedChecks.test, origin: 'survey', layer: null, reason: null, source: { path: 'package.json', quote: '"test"', basis: 'stated' } },
    ] }, 3);
  });
  resumed.phaseV6('triage', () => {
    resumed.launch('a02', 'triage triage:SCAN');
    resumed.finishWorker('a02');
    resumed.add('candidates.recorded', {
      phase: 'triage',
      key: 'SCAN',
      workerId: resumed.id('a02'),
      candidates: [resumed.candidate('SCAN-1', 'SCAN', 1)],
      leads: finderAngles.map((angle) => ({ angle, lead: null })),
      change: {
        title: 'Accept an empty input',
        what: 'The parser accepts an empty input and returns no value for it, where it threw before.',
        why: 'An empty file is a valid input, the commit message says.',
        whyFrom: ['a'.repeat(40)],
        restsOn: ['src/changed.ts', 'a'.repeat(40)],
        publicInterface: { holds: true, what: 'changed() can now return null, which its callers read.', files: ['src/changed.ts'] },
        wideEffect: { holds: false, what: null, files: [] },
      },
    }, 2);
  });
  // The finders' first attempt: RIPPLE's worker ends with exit code 143, a kill mark, and DESIGN's is in flight when a stop cuts the engine.
  resumed.startedAt('finders', 1);
  for (const angle of finderAngles) {
    const tag = `a${String(10 + finderAngles.indexOf(angle))}`;
    resumed.launch(tag, `finder-${angle} finders:${angle}`);
    if (angle === 'DESIGN') continue;
    if (angle === 'RIPPLE') {
      resumed.finishWorker(tag, 'failed');
      resumed.add('attempt.failed', { phase: 'finders', key: angle, workerId: resumed.id(tag), reason: 'failed: The worker exited with code 143, a kill mark', fault: 'cut' }, 7);
      continue;
    }
    resumed.finishWorker(tag);
    resumed.add('candidates.recorded', { phase: 'finders', key: angle, workerId: resumed.id(tag), candidates: [], leads: null, change: null }, 2);
  }
  // The next engine records DESIGN lost and starts the finders again, each unit with fresh attempts.
  resumed.add('worker.lost', { workerId: resumed.id(`a${String(10 + finderAngles.indexOf('DESIGN'))}`), phase: 'finders', key: 'DESIGN', reason: 'the engine exited while the worker ran' }, 5);
  resumed.startedAt('finders', 2);
  for (const angle of ['RIPPLE', 'DESIGN'] as const) {
    const tag = `a${String(20 + finderAngles.indexOf(angle))}`;
    resumed.launch(tag, `finder-${angle} finders:${angle}`);
    resumed.finishWorker(tag);
    resumed.add('candidates.recorded', { phase: 'finders', key: angle, workerId: resumed.id(tag), candidates: [], leads: null, change: null }, 2);
  }
  resumed.finishedAt('finders');
  resumed.phaseV6('deduplication', () => {});
  resumed.phaseV6('verification', () => {
    resumed.add('verification.planned', { phase: 'verification', groups: [{ id: 'g1', candidateIds: ['SCAN-1'] }] });
    resumed.launch('a31', 'verifier verification:g1');
    resumed.finishWorker('a31');
    resumed.add('verdicts.recorded', { phase: 'verification', groupId: 'g1', workerId: resumed.id('a31'), verdicts: [{ id: 'SCAN-1', verdict: 'CONFIRMED', evidence: 'line 1 dereferences the null an empty input gives' }] });
  });
  resumed.phaseV6('sweep', () => {
    resumed.launch('a32', 'sweep sweep:sweep');
    resumed.finishWorker('a32');
    resumed.add('candidates.recorded', { phase: 'sweep', key: 'sweep', workerId: resumed.id('a32'), candidates: [], leads: null, change: null }, 2);
  });
  resumed.phaseV6('sweep-deduplication', () => {});
  resumed.phaseV6('sweep-verification', () => resumed.add('verification.planned', { phase: 'sweep-verification', groups: [] }));
  resumed.phaseV6('merge-rank', () => {
    resumed.launch('a33', 'merge-rank merge-rank:merge-rank');
    resumed.finishWorker('a33');
    resumed.add('ranking.recorded', { workerId: resumed.id('a33'), findings: [{ id: 'SCAN-1', members: [], severity: 'major', summary: 'changed() dereferences a null', reason: 'a crash on reachable input' }] });
  });
  resumed.phaseV6('decision', () => {
    resumed.launch('a34', 'decider decision:decision');
    resumed.finishWorker('a34');
    resumed.add('decisions.recorded', { workerId: resumed.id('a34'), decisions: [
      { id: 'SCAN-1', decision: 'fix', grounds: 'an empty input reaches the dereference', fix: { approach: 'guard the null in changed() before it is read', rejected: [] }, leave: null, ask: null, departure: null },
    ] });
  });
  // The baseline's first attempt: build passes; a kill mark cuts test, whose write the engine puts back before test runs again; test times out, runs once more and fails; a stop cuts the attempt there.
  resumed.startedAt('baseline-checks', 1);
  resumed.checkV3('baseline-checks', 'build', resumedChecks.build, 'passed');
  resumed.checkV3('baseline-checks', 'test', resumedChecks.test, 'cut');
  resumed.addAll([{ kind: 'tree.restored', version: 1, payload: { phase: 'baseline-checks', attempt: 1, check: { kind: 'test', attempt: 1 }, files: [
    { path: fixScope.files[0]!.path, before: resumed.frozen('after; // half a snapshot\n'), beforeSymlink: false, expected: fixScope.files[0]!.after, expectedSymlink: false },
  ] } }]);
  resumed.add('worktree.checked', { phase: 'baseline-checks', attempt: 1, moment: 'restored', drifted: false, head: null, files: [], strays: [] }, 6);
  resumed.checkV3('baseline-checks', 'test', resumedChecks.test, 'timeout', { attempt: 1, outcome: 'cut' });
  resumed.checkV3('baseline-checks', 'test', resumedChecks.test, 'failed', { attempt: 1, outcome: 'timeout' });
  // The next attempt runs again the test that failed in the cut attempt; build passed, so it stays.
  resumed.startedAt('baseline-checks', 2);
  resumed.checkV3('baseline-checks', 'test', resumedChecks.test, 'passed', { attempt: 1, outcome: 'failed' });
  resumed.finishedAt('baseline-checks');
  // The fixer meets the usage limit, which blocks the fixes; at the next attempt the budget leaves the batch not attempted.
  resumed.startedAt('fixes', 1);
  resumed.add('fixes.planned', {
    routes: [{ id: 'SCAN-1', route: 'fixer' }],
    clusters: [{ id: 'c1', findingIds: ['SCAN-1'], files: ['src/changed.ts'] }],
    batches: [{ key: 'c1-1', cluster: 'c1', findingIds: ['SCAN-1'] }],
  });
  resumed.launch('a40', 'fixer fixes:c1-1');
  resumed.finishWorker('a40', 'failed');
  resumed.add('attempt.failed', { phase: 'fixes', key: 'c1-1', workerId: resumed.id('a40'), reason: 'failed: You\'ve hit your session limit, resets 12:10pm (Asia/Seoul)', fault: 'limit' }, 7);
  resumed.finishedAt('fixes', { code: 'worker-failed', detail: 'the fixer worker for fixes:c1-1 met the usage limit of Claude Code, which resets 12:10pm (Asia/Seoul)', action: 'run the command again, which gives the failed worker two fresh attempts, or abandon the run' });
  resumed.startedAt('fixes', 2);
  resumed.add('unit.unattempted', { phase: 'fixes', key: 'c1-1', cause: 'budget', reason: 'spent 20.50 USD of the 20.00 USD run budget' });
  resumed.add('worktree.checked', { phase: 'fixes', attempt: 2, moment: 'end', drifted: false, head: null, files: [], strays: [] }, 6);
  resumed.finishedAt('fixes', 'degraded');
  resumed.phaseV6('checks', () => {});
  resumed.phaseV6('repair', () => {});
  resumed.phaseV6('repair-checks', () => {});
  const resumedSpend = (workers: number) => ({ workers, seconds: workers * 30, costUsd: workers * 0.5, costUnreported: 0, inputTokens: workers * 1000, cachedInputTokens: workers * 200, outputTokens: workers * 100 });
  resumed.phaseV6('report', () => {
    resumed.add('report.written', {
      report: checkpoint.evidence.put('# Deep review report\n\nfixture report of a fix pass the run budget stopped\n'),
      statistics: { phases: reviewVocabularyV6.phases.map((phase) => ({ phase, ...resumedSpend(0) })), total: resumedSpend(0), budgetApplied: true },
      patches: [],
    }, 5);
  });
  // The same command with --budget-usd 40 reopens the fix pass, with its new limits in the same append.
  resumed.addAll([
    { kind: 'fix.reopened', version: 1, payload: { units: [{ phase: 'fixes', key: 'c1-1' }] } },
    { kind: 'limits.changed', version: 1, payload: { concurrency: 4, runBudgetUsd: 40 } },
  ]);
  resumed.startedAt('fixes', 3);
  resumed.launch('a41', 'fixer fixes:c1-1');
  resumed.finishWorker('a41');
  resumed.add('fix.recorded', { phase: 'fixes', key: 'c1-1', workerId: resumed.id('a41'), findings: [finding('SCAN-1', 'applied', ['src/changed.ts'], 'fix: Guard the null in changed()')], drift: [], tests: [], suite: { result: 'pass', command: resumedChecks.test, failures: '' }, violations: [] }, 2);
  resumed.add('tree.revised', { phase: 'fixes', source: { kind: 'fix', key: 'c1-1', workerId: resumed.id('a41') }, change: { findings: ['SCAN-1'], message: message('fix: Guard the null in changed()') }, files: [
    { path: 'src/changed.ts', status: 'modified', before: resumed.frozen('after\n'), beforeSymlink: false, symlink: false, after: resumed.frozen('after; // guarded\n') },
  ] }, 2);
  resumed.add('fixes.replanned', { blocked: [], clusters: [], batches: [] });
  resumed.add('worktree.checked', { phase: 'fixes', attempt: 3, moment: 'end', drifted: false, head: null, files: [], strays: [] }, 6);
  resumed.finishedAt('fixes');
  resumed.startedAt('checks', 2);
  resumed.checkV3('checks', 'build', resumedChecks.build, 'passed');
  resumed.checkV3('checks', 'test', resumedChecks.test, 'passed');
  resumed.finishedAt('checks');
  resumed.startedAt('repair', 2);
  resumed.finishedAt('repair');
  resumed.startedAt('repair-checks', 2);
  resumed.finishedAt('repair-checks');
  resumed.startedAt('report', 2);
  resumed.add('report.written', {
    report: checkpoint.evidence.put('# Deep review report\n\nfixture report of a reopened fix pass\n'),
    statistics: { phases: reviewVocabularyV6.phases.map((phase) => ({ phase, ...resumedSpend(phase === 'fixes' ? 1 : 0) })), total: resumedSpend(1), budgetApplied: true },
    patches: [checkpoint.evidence.put('From 0000000000000000000000000000000000000000 Mon Sep 17 00:00:00 2001\nSubject: [PATCH] fix: Guard the null in changed()\n\n---\n')],
  }, 5);
  resumed.finishedAt('report');
  // deep-review commit prepares its series; a stop cuts it before the branch moves, so the next one drops it, and prepares and creates it again.
  const resumedSeries = { commits: [{ sha: 'a'.repeat(40), revision: 'change', subject: 'feat: Accept an empty input' }, { sha: 'b'.repeat(40), revision: 0, subject: 'fix: Guard the null in changed()' }], from: fixScope.head, to: 'b'.repeat(40) };
  resumed.add('commits.prepared', resumedSeries);
  resumed.add('commits.dropped', { from: resumedSeries.from, to: resumedSeries.to });
  resumed.add('commits.prepared', resumedSeries);
  resumed.add('commits.created', resumedSeries);
  // A fifteenth run, a fix run configured at version 7, with the
  // documentation step (R1, TD4 of the documentation step). Its fixer
  // applies SCAN-1 and reports two `drift` lines, which name one document
  // in two spellings; the step's plan holds that document and the search,
  // and its worker brings the document in line, a revision of its own,
  // and finds nothing more. The checks after the fixes run after the step,
  // and the report has a patch for each of the two revisions.
  const documentedRun = checkpoint.createRun({ worktree: '/fixture/documented' });
  const documented = new ReviewHistory(checkpoint, documentedRun.id, checkpoint.append(documentedRun.id, documentedRun.lastSequence, [{ kind: 'scope.captured', version: 2, payload: { ...fixScope, request: { paths: [], exclude: [] }, excluded: { paths: [], count: 0 } } }]).lastSequence);
  const documentedChecks = { build: 'npm run build', test: 'npm test' };
  const documentedConfiguration = {
    runtime: 'claude',
    executable: '/fixture/bin/claude',
    executableArgs: [],
    version: '2.1.330',
    models: { strong: 'opus', fast: 'sonnet' },
    roles: [...decidedRoles, { role: 'documentation', model: 'opus', effort: 'high', budgetUsd: 8, timeoutMs: 1_800_000 }],
    rolesDigest: 'f'.repeat(64),
    concurrency: 4,
    runBudgetUsd: 60,
    fix: true,
    checks: { timeoutMs: 1_200_000 },
    fixes: { batchSize: 4 },
    survey: { userRules: 'judge' },
    codex: null,
    settings: {
      files: [],
      repository: { state: 'absent', commit: fixScope.base, edited: false },
      values: { 'review.base': null, 'scope.default': 'auto', 'scope.exclude': ['dist/**'], 'tools.path': [], 'checks.build': null, 'checks.typecheck': null, 'checks.lint': null, 'checks.test': null },
      layers: {
        'review.base': 'default', 'scope.default': 'default', 'scope.exclude': 'operator', 'tools.path': 'default', 'conventions.user_rules': 'default', 'budget.usd': 'default', 'run.concurrency': 'default',
        'checks.build': 'default', 'checks.typecheck': 'default', 'checks.lint': 'default', 'checks.test': 'default', 'checks.timeout_minutes': 'default',
        'runtimes.claude.strong': 'default', 'runtimes.claude.fast': 'default', 'runtimes.claude.executable': 'default', 'runtimes.claude.args': 'default',
      },
      notFollowed: [],
      ignored: [],
    },
  };
  documented.add('review.configured', documentedConfiguration, 7);
  documented.phaseV6('survey', () => {
    documented.launch('b01', 'surveyor survey:survey');
    documented.finishWorker('b01');
    documented.add('survey.recorded', {
      workerId: documented.id('b01'),
      conventions: [],
      userRules: [],
      checks: [
        { kind: 'build', command: documentedChecks.build, basis: 'stated', source: { path: 'package.json', quote: '"build"' }, missingTool: null, reason: null },
        { kind: 'typecheck', command: null, basis: null, source: null, missingTool: null, reason: 'the build typechecks' },
        { kind: 'lint', command: null, basis: null, source: null, missingTool: null, reason: 'the project has no linter' },
        { kind: 'test', command: documentedChecks.test, basis: 'stated', source: { path: 'package.json', quote: '"test"' }, missingTool: null, reason: null },
      ],
      note: '',
    });
    documented.add('checks.planned', { checks: [
      { kind: 'build', command: documentedChecks.build, origin: 'survey', layer: null, reason: null, source: { path: 'package.json', quote: '"build"', basis: 'stated' } },
      { kind: 'typecheck', command: null, origin: 'none', layer: null, reason: 'the build typechecks', source: null },
      { kind: 'lint', command: null, origin: 'none', layer: null, reason: 'the project has no linter', source: null },
      { kind: 'test', command: documentedChecks.test, origin: 'survey', layer: null, reason: null, source: { path: 'package.json', quote: '"test"', basis: 'stated' } },
    ] }, 3);
  });
  documented.phaseV6('triage', () => {
    documented.launch('b02', 'triage triage:SCAN');
    documented.finishWorker('b02');
    documented.add('candidates.recorded', { phase: 'triage', key: 'SCAN', workerId: documented.id('b02'), candidates: [documented.candidate('SCAN-1', 'SCAN', 1)], leads: finderAngles.map((angle) => ({ angle, lead: null })), change: null }, 2);
  });
  documented.phaseV6('finders', () => {
    for (const angle of finderAngles) {
      const tag = `b${String(10 + finderAngles.indexOf(angle))}`;
      documented.launch(tag, `finder-${angle} finders:${angle}`);
      documented.finishWorker(tag);
      documented.add('candidates.recorded', { phase: 'finders', key: angle, workerId: documented.id(tag), candidates: [], leads: null, change: null }, 2);
    }
  });
  documented.phaseV6('deduplication', () => {});
  documented.phaseV6('verification', () => {
    documented.add('verification.planned', { phase: 'verification', groups: [{ id: 'g1', candidateIds: ['SCAN-1'] }] });
    documented.launch('b31', 'verifier verification:g1');
    documented.finishWorker('b31');
    documented.add('verdicts.recorded', { phase: 'verification', groupId: 'g1', workerId: documented.id('b31'), verdicts: [{ id: 'SCAN-1', verdict: 'CONFIRMED', evidence: 'line 1 echoes the bytes it was told to keep' }] });
  });
  documented.phaseV6('sweep', () => {
    documented.launch('b32', 'sweep sweep:sweep');
    documented.finishWorker('b32');
    documented.add('candidates.recorded', { phase: 'sweep', key: 'sweep', workerId: documented.id('b32'), candidates: [], leads: null, change: null }, 2);
  });
  documented.phaseV6('sweep-deduplication', () => {});
  documented.phaseV6('sweep-verification', () => documented.add('verification.planned', { phase: 'sweep-verification', groups: [] }));
  documented.phaseV6('merge-rank', () => {
    documented.launch('b33', 'merge-rank merge-rank:merge-rank');
    documented.finishWorker('b33');
    documented.add('ranking.recorded', { workerId: documented.id('b33'), findings: [{ id: 'SCAN-1', members: [], severity: 'major', summary: 'changed() removes the bytes it was told to keep', reason: 'the output differs from the input' }] });
  });
  documented.phaseV6('decision', () => {
    documented.launch('b34', 'decider decision:decision');
    documented.finishWorker('b34');
    documented.add('decisions.recorded', { workerId: documented.id('b34'), decisions: [
      { id: 'SCAN-1', decision: 'fix', grounds: 'the commit says the bytes are kept', fix: { approach: 'keep the bytes in changed()', rejected: [] }, leave: null, ask: null, departure: null },
    ] });
  });
  documented.phaseV6('baseline-checks', () => {
    documented.checkV3('baseline-checks', 'build', documentedChecks.build, 'passed');
    documented.checkV3('baseline-checks', 'test', documentedChecks.test, 'passed');
  });
  const stale = [{ file: './docs/testing.md', what: 'the echo removes the bytes from the input' }, { file: 'docs/testing.md', what: 'test_shout prints HI where it now prints hi' }];
  documented.phaseV6('fixes', () => {
    documented.add('fixes.planned', {
      routes: [{ id: 'SCAN-1', route: 'fixer' }],
      clusters: [{ id: 'c1', findingIds: ['SCAN-1'], files: ['src/changed.ts'] }],
      batches: [{ key: 'c1-1', cluster: 'c1', findingIds: ['SCAN-1'] }],
    });
    documented.launch('b40', 'fixer fixes:c1-1');
    documented.finishWorker('b40');
    documented.add('fix.recorded', { phase: 'fixes', key: 'c1-1', workerId: documented.id('b40'), findings: [finding('SCAN-1', 'applied', ['src/changed.ts'], 'fix: Keep the bytes in changed()')], drift: stale, tests: [], suite: { result: 'pass', command: documentedChecks.test, failures: '' }, violations: [] }, 2);
    documented.add('tree.revised', { phase: 'fixes', source: { kind: 'fix', key: 'c1-1', workerId: documented.id('b40') }, change: { findings: ['SCAN-1'], message: message('fix: Keep the bytes in changed()') }, files: [
      { path: 'src/changed.ts', status: 'modified', before: documented.frozen('after\n'), beforeSymlink: false, symlink: false, after: documented.frozen('after; // the bytes kept\n') },
    ] }, 2);
    documented.add('fixes.replanned', { blocked: [], clusters: [], batches: [] });
  }, 'completed', { end: true });
  documented.documentationPhase(() => {
    documented.add('documentation.planned', { items: [
      { id: 'doc-1', file: './docs/testing.md', path: 'docs/testing.md', drift: stale.map((line) => ({ key: 'c1-1', ...line })) },
      { id: 'search', file: null, path: null, drift: [] },
    ] });
    documented.launch('b50', 'documentation documentation:documentation');
    documented.finishWorker('b50');
    documented.add('fix.recorded', { phase: 'documentation', key: 'documentation', workerId: documented.id('b50'), findings: [
      { ...finding('doc-1', 'applied', ['docs/testing.md'], 'docs(testing): Say the echo keeps the bytes'), file: 'docs/testing.md' },
      { ...finding('search', 'already-applied', [], null), file: 'docs', note: 'no other document states the behavior the fix changed' },
    ], drift: [], tests: [], suite: { result: 'not-run', command: '', failures: '' }, violations: [] }, 3);
    documented.add('tree.revised', { phase: 'documentation', source: { kind: 'fix', key: 'documentation', workerId: documented.id('b50') }, change: { findings: ['doc-1'], message: message('docs(testing): Say the echo keeps the bytes') }, files: [
      { path: 'docs/testing.md', status: 'modified', before: documented.frozen('The echo removes the bytes.\n'), beforeSymlink: false, symlink: false, after: documented.frozen('The echo keeps the bytes.\n') },
    ] }, 3);
  });
  documented.phaseV6('checks', () => {
    documented.checkV3('checks', 'build', documentedChecks.build, 'passed');
    documented.checkV3('checks', 'test', documentedChecks.test, 'passed');
  });
  documented.phaseV6('repair', () => {});
  documented.phaseV6('repair-checks', () => {});
  const documentedSpend = (workers: number) => ({ workers, seconds: workers * 30, costUsd: workers * 0.5, costUnreported: 0, inputTokens: workers * 1000, cachedInputTokens: workers * 200, outputTokens: workers * 100 });
  const documentedWorkers: Partial<Record<Phase, number>> = { survey: 1, triage: 1, finders: 9, verification: 1, sweep: 1, 'merge-rank': 1, decision: 1, fixes: 1, documentation: 1 };
  documented.phaseV6('report', () => {
    documented.add('report.written', {
      report: checkpoint.evidence.put('# Deep review report\n\nfixture report of a fix run with the documentation step\n'),
      statistics: { phases: reviewVocabularyV8.phases.filter((phase) => phase !== 'answer' && phase !== 'answer-checks').map((phase) => ({ phase, ...documentedSpend(documentedWorkers[phase] ?? 0) })), total: documentedSpend(17), budgetApplied: true },
      patches: [
        checkpoint.evidence.put('From 0000000000000000000000000000000000000000 Mon Sep 17 00:00:00 2001\nSubject: [PATCH] fix: Keep the bytes in changed()\n\n---\n'),
        checkpoint.evidence.put('From 0000000000000000000000000000000000000000 Mon Sep 17 00:00:00 2001\nSubject: [PATCH] docs(testing): Say the echo keeps the bytes\n\n---\n'),
      ],
    }, 6);
  });
  // A sixteenth run, a fix run configured at version 8, with the checks on
  // the base (R1, R2, TD8 of the facts before a merge). Its typecheck fails
  // before the fixes and after them, so it runs on the base after a build
  // there, which the typecheck reads, and fails there too. The fixer
  // applies SCAN-1; the documentation step's search finds nothing; the
  // repair defers the typecheck, whose failures were all there before the
  // fixes, and reads them as the base's, recorded at version 4. The report
  // has the row of the checks on the base, so it is written at version 7.
  const comparedRun = checkpoint.createRun({ worktree: '/fixture/compared' });
  const compared = new ReviewHistory(checkpoint, comparedRun.id, checkpoint.append(comparedRun.id, comparedRun.lastSequence, [{ kind: 'scope.captured', version: 2, payload: { ...fixScope, request: { paths: [], exclude: [] }, excluded: { paths: [], count: 0 } } }]).lastSequence);
  const comparedChecks = { build: 'npm run build', typecheck: 'npm run typecheck', test: 'npm test' };
  compared.add('review.configured', documentedConfiguration, 8);
  compared.phaseV6('survey', () => {
    compared.launch('c01', 'surveyor survey:survey');
    compared.finishWorker('c01');
    compared.add('survey.recorded', {
      workerId: compared.id('c01'),
      conventions: [],
      userRules: [],
      checks: [
        { kind: 'build', command: comparedChecks.build, basis: 'stated', source: { path: 'package.json', quote: '"build"' }, missingTool: null, reason: null },
        { kind: 'typecheck', command: comparedChecks.typecheck, basis: 'stated', source: { path: 'package.json', quote: '"typecheck"' }, missingTool: null, reason: null },
        { kind: 'lint', command: null, basis: null, source: null, missingTool: null, reason: 'the project has no linter' },
        { kind: 'test', command: comparedChecks.test, basis: 'stated', source: { path: 'package.json', quote: '"test"' }, missingTool: null, reason: null },
      ],
      note: '',
    });
    compared.add('checks.planned', { checks: [
      { kind: 'build', command: comparedChecks.build, origin: 'survey', layer: null, reason: null, source: { path: 'package.json', quote: '"build"', basis: 'stated' } },
      { kind: 'typecheck', command: comparedChecks.typecheck, origin: 'survey', layer: null, reason: null, source: { path: 'package.json', quote: '"typecheck"', basis: 'stated' } },
      { kind: 'lint', command: null, origin: 'none', layer: null, reason: 'the project has no linter', source: null },
      { kind: 'test', command: comparedChecks.test, origin: 'survey', layer: null, reason: null, source: { path: 'package.json', quote: '"test"', basis: 'stated' } },
    ] }, 3);
  });
  compared.phaseV6('triage', () => {
    compared.launch('c02', 'triage triage:SCAN');
    compared.finishWorker('c02');
    compared.add('candidates.recorded', { phase: 'triage', key: 'SCAN', workerId: compared.id('c02'), candidates: [compared.candidate('SCAN-1', 'SCAN', 1)], leads: finderAngles.map((angle) => ({ angle, lead: null })), change: null }, 2);
  });
  compared.phaseV6('finders', () => {
    for (const angle of finderAngles) {
      const tag = `c${String(10 + finderAngles.indexOf(angle))}`;
      compared.launch(tag, `finder-${angle} finders:${angle}`);
      compared.finishWorker(tag);
      compared.add('candidates.recorded', { phase: 'finders', key: angle, workerId: compared.id(tag), candidates: [], leads: null, change: null }, 2);
    }
  });
  compared.phaseV6('deduplication', () => {});
  compared.phaseV6('verification', () => {
    compared.add('verification.planned', { phase: 'verification', groups: [{ id: 'g1', candidateIds: ['SCAN-1'] }] });
    compared.launch('c31', 'verifier verification:g1');
    compared.finishWorker('c31');
    compared.add('verdicts.recorded', { phase: 'verification', groupId: 'g1', workerId: compared.id('c31'), verdicts: [{ id: 'SCAN-1', verdict: 'CONFIRMED', evidence: 'line 1 echoes the bytes it was told to keep' }] });
  });
  compared.phaseV6('sweep', () => {
    compared.launch('c32', 'sweep sweep:sweep');
    compared.finishWorker('c32');
    compared.add('candidates.recorded', { phase: 'sweep', key: 'sweep', workerId: compared.id('c32'), candidates: [], leads: null, change: null }, 2);
  });
  compared.phaseV6('sweep-deduplication', () => {});
  compared.phaseV6('sweep-verification', () => compared.add('verification.planned', { phase: 'sweep-verification', groups: [] }));
  compared.phaseV6('merge-rank', () => {
    compared.launch('c33', 'merge-rank merge-rank:merge-rank');
    compared.finishWorker('c33');
    compared.add('ranking.recorded', { workerId: compared.id('c33'), findings: [{ id: 'SCAN-1', members: [], severity: 'major', summary: 'changed() removes the bytes it was told to keep', reason: 'the output differs from the input' }] });
  });
  compared.phaseV6('decision', () => {
    compared.launch('c34', 'decider decision:decision');
    compared.finishWorker('c34');
    compared.add('decisions.recorded', { workerId: compared.id('c34'), decisions: [
      { id: 'SCAN-1', decision: 'fix', grounds: 'the commit says the bytes are kept', fix: { approach: 'keep the bytes in changed()', rejected: [] }, leave: null, ask: null, departure: null },
    ] });
  });
  compared.phaseV6('baseline-checks', () => {
    compared.checkV3('baseline-checks', 'build', comparedChecks.build, 'passed');
    compared.checkV3('baseline-checks', 'typecheck', comparedChecks.typecheck, 'failed');
    compared.checkV3('baseline-checks', 'test', comparedChecks.test, 'passed');
  });
  compared.phaseV6('fixes', () => {
    compared.add('fixes.planned', {
      routes: [{ id: 'SCAN-1', route: 'fixer' }],
      clusters: [{ id: 'c1', findingIds: ['SCAN-1'], files: ['src/changed.ts'] }],
      batches: [{ key: 'c1-1', cluster: 'c1', findingIds: ['SCAN-1'] }],
    });
    compared.launch('c40', 'fixer fixes:c1-1');
    compared.finishWorker('c40');
    compared.add('fix.recorded', { phase: 'fixes', key: 'c1-1', workerId: compared.id('c40'), findings: [finding('SCAN-1', 'applied', ['src/changed.ts'], 'fix: Keep the bytes in changed()')], drift: [], tests: [], suite: { result: 'pass', command: comparedChecks.test, failures: '' }, violations: [] }, 2);
    compared.add('tree.revised', { phase: 'fixes', source: { kind: 'fix', key: 'c1-1', workerId: compared.id('c40') }, change: { findings: ['SCAN-1'], message: message('fix: Keep the bytes in changed()') }, files: [
      { path: 'src/changed.ts', status: 'modified', before: compared.frozen('after\n'), beforeSymlink: false, symlink: false, after: compared.frozen('after; // the bytes kept\n') },
    ] }, 2);
    compared.add('fixes.replanned', { blocked: [], clusters: [], batches: [] });
  }, 'completed', { end: true });
  compared.documentationPhase(() => {
    compared.add('documentation.planned', { items: [{ id: 'search', file: null, path: null, drift: [] }] });
    compared.launch('c50', 'documentation documentation:documentation');
    compared.finishWorker('c50');
    compared.add('fix.recorded', { phase: 'documentation', key: 'documentation', workerId: compared.id('c50'), findings: [
      { ...finding('search', 'already-applied', [], null), file: 'docs', note: 'no document states the behavior the fix changed' },
    ], drift: [], tests: [], suite: { result: 'not-run', command: '', failures: '' }, violations: [] }, 3);
  });
  compared.phaseV6('checks', () => {
    compared.checkV3('checks', 'build', comparedChecks.build, 'passed');
    compared.checkV3('checks', 'typecheck', comparedChecks.typecheck, 'failed');
    compared.checkV3('checks', 'test', comparedChecks.test, 'passed');
  });
  compared.basePhase(() => {
    compared.checkOnBase('build', comparedChecks.build, 'passed');
    compared.checkOnBase('typecheck', comparedChecks.typecheck, 'failed');
  });
  compared.phaseV6('repair', () => {
    compared.launch('c60', 'fixer repair:repair');
    compared.finishWorker('c60');
    compared.add('fix.recorded', {
      phase: 'repair', key: 'repair', workerId: compared.id('c60'),
      findings: [{ ...finding('typecheck', 'deferred', [], null), file: 'src/types.ts', note: 'every failure of the typecheck was there before the fixes' }],
      drift: [], tests: [], suite: { result: 'not-run', command: '', failures: '' }, violations: [],
      comparisons: [{ kind: 'typecheck', reading: 'same', words: 'the same two errors in src/types.ts before the fixes and on the base' }],
    }, 4);
  }, 'completed', { end: true });
  compared.phaseV6('repair-checks', () => {});
  const comparedWorkers: Partial<Record<Phase, number>> = { ...documentedWorkers, repair: 1 };
  compared.phaseV6('report', () => {
    compared.add('report.written', {
      report: checkpoint.evidence.put('# Deep review report\n\nfixture report of a fix run with the checks on the base\n'),
      statistics: { phases: reviewVocabularyV9.phases.filter((phase) => phase !== 'answer' && phase !== 'answer-checks').map((phase) => ({ phase, ...documentedSpend(comparedWorkers[phase] ?? 0) })), total: documentedSpend(18), budgetApplied: true },
      patches: [checkpoint.evidence.put('From 0000000000000000000000000000000000000000 Mon Sep 17 00:00:00 2001\nSubject: [PATCH] fix: Keep the bytes in changed()\n\n---\n')],
    }, 7);
  });
  // A seventeenth run, a fix run configured at version 9, with runs on the
  // record (TD6 of runs on the record). Its verifier ran a probe from its
  // scratch directory and cites the run, found at place 2 of its record,
  // with the probe frozen; it records its verdict at version 2. The fixer
  // applies SCAN-1 and cites two runs in its validation, one found in its
  // record and one not, so its answer is recorded at version 5. The run
  // stops after its fixes.
  const citedRun = checkpoint.createRun({ worktree: '/fixture/cited' });
  const cited = new ReviewHistory(checkpoint, citedRun.id, checkpoint.append(citedRun.id, citedRun.lastSequence, [{ kind: 'scope.captured', version: 2, payload: { ...fixScope, request: { paths: [], exclude: [] }, excluded: { paths: [], count: 0 } } }]).lastSequence);
  cited.add('review.configured', documentedConfiguration, 9);
  cited.phaseV6('survey', () => {
    cited.launch('d01', 'surveyor survey:survey');
    cited.finishWorker('d01');
    cited.add('survey.recorded', {
      workerId: cited.id('d01'),
      conventions: [],
      userRules: [],
      checks: [
        { kind: 'build', command: comparedChecks.build, basis: 'stated', source: { path: 'package.json', quote: '"build"' }, missingTool: null, reason: null },
        { kind: 'typecheck', command: null, basis: null, source: null, missingTool: null, reason: 'the project has no type checker' },
        { kind: 'lint', command: null, basis: null, source: null, missingTool: null, reason: 'the project has no linter' },
        { kind: 'test', command: comparedChecks.test, basis: 'stated', source: { path: 'package.json', quote: '"test"' }, missingTool: null, reason: null },
      ],
      note: '',
    });
    cited.add('checks.planned', { checks: [
      { kind: 'build', command: comparedChecks.build, origin: 'survey', layer: null, reason: null, source: { path: 'package.json', quote: '"build"', basis: 'stated' } },
      { kind: 'typecheck', command: null, origin: 'none', layer: null, reason: 'the project has no type checker', source: null },
      { kind: 'lint', command: null, origin: 'none', layer: null, reason: 'the project has no linter', source: null },
      { kind: 'test', command: comparedChecks.test, origin: 'survey', layer: null, reason: null, source: { path: 'package.json', quote: '"test"', basis: 'stated' } },
    ] }, 3);
  });
  cited.phaseV6('triage', () => {
    cited.launch('d02', 'triage triage:SCAN');
    cited.finishWorker('d02');
    cited.add('candidates.recorded', { phase: 'triage', key: 'SCAN', workerId: cited.id('d02'), candidates: [cited.candidate('SCAN-1', 'SCAN', 1)], leads: finderAngles.map((angle) => ({ angle, lead: null })), change: null }, 2);
  });
  cited.phaseV6('finders', () => {
    for (const angle of finderAngles) {
      const tag = `d${String(10 + finderAngles.indexOf(angle))}`;
      cited.launch(tag, `finder-${angle} finders:${angle}`);
      cited.finishWorker(tag);
      cited.add('candidates.recorded', { phase: 'finders', key: angle, workerId: cited.id(tag), candidates: [], leads: null, change: null }, 2);
    }
  });
  cited.phaseV6('deduplication', () => {});
  const probe = { blob: checkpoint.evidence.put('import { changed } from "../src/changed.ts";\nconsole.log(changed("keep"));\n'), name: 'probe-1.mjs' };
  cited.phaseV6('verification', () => {
    cited.add('verification.planned', { phase: 'verification', groups: [{ id: 'g1', candidateIds: ['SCAN-1'] }] });
    cited.launch('d31', 'verifier verification:g1');
    cited.finishWorker('d31');
    cited.add('verdicts.recorded', { phase: 'verification', groupId: 'g1', workerId: cited.id('d31'), verdicts: [{
      id: 'SCAN-1', verdict: 'CONFIRMED', evidence: 'the probe printed the input without the bytes it was told to keep', basis: 'ran',
      runs: [{ command: 'node probe-1.mjs', printed: ['kep'], probe, at: 2, exitCode: 0 }],
    }] }, 2);
  });
  cited.phaseV6('sweep', () => {
    cited.launch('d32', 'sweep sweep:sweep');
    cited.finishWorker('d32');
    cited.add('candidates.recorded', { phase: 'sweep', key: 'sweep', workerId: cited.id('d32'), candidates: [], leads: null, change: null }, 2);
  });
  cited.phaseV6('sweep-deduplication', () => {});
  cited.phaseV6('sweep-verification', () => cited.add('verification.planned', { phase: 'sweep-verification', groups: [] }));
  cited.phaseV6('merge-rank', () => {
    cited.launch('d33', 'merge-rank merge-rank:merge-rank');
    cited.finishWorker('d33');
    cited.add('ranking.recorded', { workerId: cited.id('d33'), findings: [{ id: 'SCAN-1', members: [], severity: 'major', summary: 'changed() removes the bytes it was told to keep', reason: 'the output differs from the input' }] });
  });
  cited.phaseV6('decision', () => {
    cited.launch('d34', 'decider decision:decision');
    cited.finishWorker('d34');
    cited.add('decisions.recorded', { workerId: cited.id('d34'), decisions: [
      { id: 'SCAN-1', decision: 'fix', grounds: 'the commit says the bytes are kept', fix: { approach: 'keep the bytes in changed()', rejected: [] }, leave: null, ask: null, departure: null },
    ] });
  });
  cited.phaseV6('baseline-checks', () => {
    cited.checkV3('baseline-checks', 'build', comparedChecks.build, 'passed');
    cited.checkV3('baseline-checks', 'test', comparedChecks.test, 'passed');
  });
  cited.phaseV6('fixes', () => {
    cited.add('fixes.planned', {
      routes: [{ id: 'SCAN-1', route: 'fixer' }],
      clusters: [{ id: 'c1', findingIds: ['SCAN-1'], files: ['src/changed.ts'] }],
      batches: [{ key: 'c1-1', cluster: 'c1', findingIds: ['SCAN-1'] }],
    });
    cited.launch('d40', 'fixer fixes:c1-1');
    cited.finishWorker('d40');
    const applied = finding('SCAN-1', 'applied', ['src/changed.ts'], 'fix: Keep the bytes in changed()');
    cited.add('fix.recorded', {
      phase: 'fixes', key: 'c1-1', workerId: cited.id('d40'),
      findings: [{ ...applied, validation: [{ ...applied.validation[0]!, runs: [
        { command: 'node probe-1.mjs', printed: ['keep'], probe: { blob: probe.blob, name: probe.name }, found: { at: 5, exitCode: 0 } },
        { command: 'npm test -- test/changed.test.ts', printed: ['1 failed'], probe: null, found: null },
      ] }] }],
      drift: [], tests: [], suite: { result: 'pass', command: comparedChecks.test, failures: '' }, violations: [], comparisons: [],
    }, 5);
    cited.add('tree.revised', { phase: 'fixes', source: { kind: 'fix', key: 'c1-1', workerId: cited.id('d40') }, change: { findings: ['SCAN-1'], message: message('fix: Keep the bytes in changed()') }, files: [
      { path: 'src/changed.ts', status: 'modified', before: cited.frozen('after\n'), beforeSymlink: false, symlink: false, after: cited.frozen('after; // the bytes kept\n') },
    ] }, 2);
    cited.add('fixes.replanned', { blocked: [], clusters: [], batches: [] });
  }, 'completed', { end: true });
  // An eighteenth run, a read-only run of a pull request (TD2, TD8 of the
  // review on the pull request): its scope is captured at version 3, the
  // range from GitHub's merge base to HEAD with the pull request beside
  // it, its body frozen; it is configured at version 10, with the language
  // of the review from the repository's file. It ranks three findings and
  // decides them, then explains its review: the writer's first answer
  // fails its checks, the second writer is lost with its engine, and the
  // next engine re-enters the phase, whose writer answers; the
  // explanation drops one finding's part and marks another unexplained.
  // The report has the row of the explanation. A first publication is
  // refused by GitHub and dropped; a second one is posted, with the
  // comment of the finding it put on its line.
  const pullRequestRun = checkpoint.createRun({ worktree: '/fixture/pull-request' });
  const pullRequestScope = {
    mode: 'range',
    request: { range: { from: fixScope.base, to: 'HEAD', mergeBase: false }, paths: [], exclude: [], pullRequest: { number: 42, repository: null } },
    base: fixScope.base,
    head: fixScope.head,
    files: fixScope.files,
    patch: fixScope.patch,
    excluded: { paths: [], count: 0 },
    pullRequest: {
      host: 'github.com', owner: 'fixture', repository: 'changed', number: 42,
      url: 'https://github.com/fixture/changed/pull/42', baseRef: 'main', title: 'Accept an empty input in changed()',
      body: checkpoint.evidence.put('An empty input crashed changed(); this guards it.\n'),
    },
  };
  const pulled = new ReviewHistory(checkpoint, pullRequestRun.id, checkpoint.append(pullRequestRun.id, pullRequestRun.lastSequence, [{ kind: 'scope.captured', version: 3, payload: pullRequestScope }]).lastSequence);
  pulled.add('review.configured', {
    ...documentedConfiguration,
    roles: [...documentedConfiguration.roles, { role: 'writer', model: 'opus', effort: 'high', budgetUsd: 8, timeoutMs: 1_800_000 }],
    fix: false,
    checks: null,
    fixes: null,
    settings: {
      files: [{ layer: 'repository', path: '.deep-review/config.toml', sha256: '7'.repeat(64), commit: fixScope.base }],
      repository: { state: 'read', commit: fixScope.base, edited: false },
      values: { 'review.base': null, 'scope.default': 'auto', 'scope.exclude': [], 'tools.path': [], 'review.language': 'ko', 'github.executable': 'gh', 'github.args': [] },
      layers: {
        'review.base': 'default', 'review.language': 'repository', 'scope.default': 'default', 'scope.exclude': 'default', 'tools.path': 'default', 'conventions.user_rules': 'default', 'budget.usd': 'default', 'run.concurrency': 'default',
        'runtimes.claude.strong': 'default', 'runtimes.claude.fast': 'default', 'runtimes.claude.executable': 'default', 'runtimes.claude.args': 'default',
        'github.executable': 'default', 'github.args': 'default',
      },
      notFollowed: [],
      ignored: [],
    },
  }, 10);
  pulled.phaseV6('survey', () => {
    pulled.launch('e01', 'surveyor survey:survey');
    pulled.finishWorker('e01');
    pulled.add('survey.recorded', { workerId: pulled.id('e01'), conventions: [], userRules: [], checks: null, note: '' });
  });
  pulled.phaseV6('triage', () => {
    pulled.launch('e02', 'triage triage:SCAN');
    pulled.finishWorker('e02');
    pulled.add('candidates.recorded', { phase: 'triage', key: 'SCAN', workerId: pulled.id('e02'), candidates: [pulled.candidate('SCAN-1', 'SCAN', 1), pulled.candidate('SCAN-2', 'SCAN', 1)], leads: finderAngles.map((angle) => ({ angle, lead: null })), change: null }, 2);
  });
  pulled.phaseV6('finders', () => {
    for (const angle of finderAngles) {
      const tag = `e${String(10 + finderAngles.indexOf(angle))}`;
      pulled.launch(tag, `finder-${angle} finders:${angle}`);
      pulled.finishWorker(tag);
      pulled.add('candidates.recorded', { phase: 'finders', key: angle, workerId: pulled.id(tag), candidates: angle === 'DESIGN' ? [pulled.candidate('DESIGN-1', 'DESIGN', 1)] : [], leads: null, change: null }, 2);
    }
  });
  pulled.phaseV6('deduplication', () => {
    pulled.launch('e20', 'deduplication deduplication:deduplication');
    pulled.finishWorker('e20');
    pulled.add('deduplication.recorded', { phase: 'deduplication', workerId: pulled.id('e20'), groups: [] });
  });
  pulled.phaseV6('verification', () => {
    pulled.add('verification.planned', { phase: 'verification', groups: [{ id: 'g1', candidateIds: ['DESIGN-1', 'SCAN-1', 'SCAN-2'] }] });
    pulled.launch('e21', 'verifier verification:g1');
    pulled.finishWorker('e21');
    pulled.add('verdicts.recorded', { phase: 'verification', groupId: 'g1', workerId: pulled.id('e21'), verdicts: [
      { id: 'DESIGN-1', verdict: 'PLAUSIBLE', evidence: 'Not CONFIRMED: whether callers may see the helper is the author\'s.', basis: 'read', runs: [] },
      { id: 'SCAN-1', verdict: 'CONFIRMED', evidence: 'line 1 dereferences the null an empty input gives', basis: 'traced', runs: [] },
      { id: 'SCAN-2', verdict: 'CONFIRMED', evidence: 'line 1 never checks the guard', basis: 'traced', runs: [] },
    ] }, 2);
  });
  pulled.phaseV6('sweep', () => {
    pulled.launch('e30', 'sweep sweep:sweep');
    pulled.finishWorker('e30');
    pulled.add('candidates.recorded', { phase: 'sweep', key: 'sweep', workerId: pulled.id('e30'), candidates: [], leads: null, change: null }, 2);
  });
  pulled.phaseV6('sweep-deduplication', () => {});
  pulled.phaseV6('sweep-verification', () => pulled.add('verification.planned', { phase: 'sweep-verification', groups: [] }));
  pulled.phaseV6('merge-rank', () => {
    pulled.launch('e31', 'merge-rank merge-rank:merge-rank');
    pulled.finishWorker('e31');
    pulled.add('ranking.recorded', { workerId: pulled.id('e31'), findings: [
      { id: 'SCAN-1', members: [], severity: 'major', summary: 'changed() dereferences a null', reason: 'a crash on reachable input' },
      { id: 'SCAN-2', members: [], severity: 'minor', summary: 'changed() never checks its guard', reason: 'the guard is part of the fix' },
      { id: 'DESIGN-1', members: [], severity: 'minor', summary: 'extract the helper', reason: 'one helper reads better' },
    ] });
  });
  pulled.phaseV6('decision', () => {
    pulled.launch('e32', 'decider decision:decision');
    pulled.finishWorker('e32');
    pulled.add('decisions.recorded', { workerId: pulled.id('e32'), decisions: [
      { id: 'SCAN-1', decision: 'fix', grounds: 'an empty input reaches the dereference', fix: { approach: 'guard the null in changed() before it is read', rejected: [] }, leave: null, ask: null, departure: null },
      { id: 'SCAN-2', decision: 'leave', grounds: 'the guard SCAN-1 adds is the check SCAN-2 asks for', fix: null, leave: { reason: 'superseded', supersededBy: 'SCAN-1' }, ask: null, departure: null },
      {
        id: 'DESIGN-1', decision: 'ask', grounds: 'nothing in the repository says whether the helper is public', fix: null, leave: null, departure: null,
        ask: {
          question: 'Should the extracted helper be exported?',
          options: [
            { option: 'keep the code as it is', cost: 'the two copies stay', rule: 'helpers stay inline until a third caller needs one', edits: false },
            { option: 'extract a private helper', cost: 'one more function to read', rule: 'shared code moves to a private helper', edits: true },
          ],
          recommended: 1,
          applied: 0,
          searched: ['CONTRIBUTING.md'],
        },
      },
    ] });
  });
  // The explanation at versions 8 and 9 of the kinds that name it, 7 of a lost worker.
  const explaining = (attempt: number): void => {
    pulled.add('phase.started', { phase: 'explanation', attempt }, 8);
    pulled.add('worktree.checked', { phase: 'explanation', attempt, moment: 'start', drifted: false, head: null, files: [], strays: [] }, 9);
  };
  explaining(1);
  pulled.launch('e40', 'writer explanation:explanation');
  pulled.finishWorker('e40');
  pulled.add('attempt.failed', { phase: 'explanation', key: 'explanation', workerId: pulled.id('e40'), reason: 'the conclusion cites src/missing.ts, which the head does not hold', fault: 'unit' }, 9);
  pulled.launch('e41', 'writer explanation:explanation');
  pulled.add('worker.lost', { workerId: pulled.id('e41'), phase: 'explanation', key: 'explanation', reason: 'the engine exited while the worker ran' }, 7);
  explaining(2);
  pulled.launch('e42', 'writer explanation:explanation');
  pulled.finishWorker('e42');
  pulled.add('explanation.recorded', {
    workerId: pulled.id('e42'),
    answer: checkpoint.evidence.put('{"conclusion":{"why":"An empty input crashes changed().","actions":[],"diagram":null}}\n'),
    dropped: [{ part: 'finding', finding: 'SCAN-1', failures: ['a case cites src/changed.ts:9, which has 1 line at the head'] }],
    unexplained: ['DESIGN-1'],
  });
  pulled.add('phase.finished', { phase: 'explanation', attempt: 2, outcome: 'completed', blocker: null }, 9);
  const pulledWorkers: Partial<Record<Phase, number>> = { survey: 1, triage: 1, finders: 9, deduplication: 1, verification: 1, sweep: 1, 'merge-rank': 1, decision: 1, explanation: 3 };
  pulled.phaseV6('report', () => {
    pulled.add('report.written', {
      report: checkpoint.evidence.put('# Deep review report\n\nfixture report of a read-only run of a pull request\n'),
      statistics: { phases: [...reviewVocabularyV11.phases.slice(0, reviewVocabularyV11.phases.indexOf('explanation') + 1), 'report' as const].map((phase) => ({ phase, ...documentedSpend(pulledWorkers[phase] ?? 0) })), total: documentedSpend(19), budgetApplied: true },
      patches: [],
    }, 8);
  });
  const publication = (serial: number) => ({
    marker: `deep-review publication ${pullRequestRun.id} ${String(serial)}`,
    target: { host: 'github.com', owner: 'fixture', repository: 'changed', number: 42 },
    commit: fixScope.head,
    payload: checkpoint.evidence.put(`{"commit_id":"${fixScope.head}","event":"COMMENT","body":"serial ${String(serial)}","comments":[]}\n`),
    places: [
      { finding: 'SCAN-1', place: 'line', reason: 'on-the-diff' },
      { finding: 'SCAN-2', place: 'body', reason: 'left' },
      { finding: 'DESIGN-1', place: 'body', reason: 'outside-the-diff' },
    ],
    secrets: serial === 1 ? 1 : 0,
  });
  pulled.add('publish.prepared', publication(1));
  pulled.add('publish.dropped', { marker: publication(1).marker, reason: 'refused', status: 422, message: 'Unprocessable Entity: pull request review thread line must be part of the diff' });
  pulled.add('publish.prepared', publication(2));
  pulled.add('publish.posted', {
    marker: publication(2).marker,
    review: { id: 2_400_000_001, url: 'https://github.com/fixture/changed/pull/42#pullrequestreview-2400000001' },
    comments: [{ finding: 'SCAN-1', comment: { id: 1_900_000_001, url: 'https://github.com/fixture/changed/pull/42#discussion_r1900000001' } }],
  });

  // A read-only run of the same pull request whose review reads as a
  // report (TD1, TD2 of the review that reads as a report): configured at
  // version 11, its verifier records version 3 of its verdicts, one
  // PLAUSIBLE with the choice that keeps it from CONFIRMED and the choice it
  // leaves to the author, one CONFIRMED and one REFUTED; it ranks a major
  // finding to fix and a minor one to ask about, and its writer answers
  // once with an area, a kind for the minor finding and how each finding
  // was checked; the explanation, at version 2, drops the refuted lines.
  const reportRun = checkpoint.createRun({ worktree: '/fixture/report-form' });
  const reported = new ReviewHistory(checkpoint, reportRun.id, checkpoint.append(reportRun.id, reportRun.lastSequence, [{ kind: 'scope.captured', version: 3, payload: { ...pullRequestScope, pullRequest: { ...pullRequestScope.pullRequest, body: null } } }]).lastSequence);
  const reportFormConfiguration = {
    ...documentedConfiguration,
    roles: [...documentedConfiguration.roles, { role: 'writer', model: 'opus', effort: 'high', budgetUsd: 8, timeoutMs: 1_800_000 }],
    fix: false,
    checks: null,
    fixes: null,
    settings: {
      files: [],
      repository: { state: 'absent', commit: fixScope.base, edited: false },
      values: { 'review.base': null, 'scope.default': 'auto', 'scope.exclude': [], 'tools.path': [], 'review.language': 'en', 'github.executable': 'gh', 'github.args': [] },
      layers: {
        'review.base': 'default', 'review.language': 'default', 'scope.default': 'default', 'scope.exclude': 'default', 'tools.path': 'default', 'conventions.user_rules': 'default', 'budget.usd': 'default', 'run.concurrency': 'default',
        'runtimes.claude.strong': 'default', 'runtimes.claude.fast': 'default', 'runtimes.claude.executable': 'default', 'runtimes.claude.args': 'default',
        'github.executable': 'default', 'github.args': 'default',
      },
      notFollowed: [],
      ignored: [],
    },
  };
  reported.add('review.configured', reportFormConfiguration, 11);
  reported.phaseV6('survey', () => {
    reported.launch('f01', 'surveyor survey:survey');
    reported.finishWorker('f01');
    reported.add('survey.recorded', { workerId: reported.id('f01'), conventions: [], userRules: [], checks: null, note: '' });
  });
  reported.phaseV6('triage', () => {
    reported.launch('f02', 'triage triage:SCAN');
    reported.finishWorker('f02');
    reported.add('candidates.recorded', { phase: 'triage', key: 'SCAN', workerId: reported.id('f02'), candidates: [reported.candidate('SCAN-1', 'SCAN', 1), reported.candidate('SCAN-2', 'SCAN', 1)], leads: finderAngles.map((angle) => ({ angle, lead: null })), change: null }, 2);
  });
  reported.phaseV6('finders', () => {
    for (const angle of finderAngles) {
      const tag = `f${String(10 + finderAngles.indexOf(angle))}`;
      reported.launch(tag, `finder-${angle} finders:${angle}`);
      reported.finishWorker(tag);
      reported.add('candidates.recorded', { phase: 'finders', key: angle, workerId: reported.id(tag), candidates: angle === 'DESIGN' ? [reported.candidate('DESIGN-1', 'DESIGN', 1)] : [], leads: null, change: null }, 2);
    }
  });
  reported.phaseV6('deduplication', () => {
    reported.launch('f20', 'deduplication deduplication:deduplication');
    reported.finishWorker('f20');
    reported.add('deduplication.recorded', { phase: 'deduplication', workerId: reported.id('f20'), groups: [] });
  });
  reported.phaseV6('verification', () => {
    reported.add('verification.planned', { phase: 'verification', groups: [{ id: 'g1', candidateIds: ['DESIGN-1', 'SCAN-1', 'SCAN-2'] }] });
    reported.launch('f21', 'verifier verification:g1');
    reported.finishWorker('f21');
    reported.add('verdicts.recorded', { phase: 'verification', groupId: 'g1', workerId: reported.id('f21'), verdicts: [
      {
        id: 'DESIGN-1', verdict: 'PLAUSIBLE', evidence: 'the two copies repeat the guard. Not CONFIRMED: whether callers may see the helper. Needs the author: export it or keep it private.', basis: 'read', runs: [],
        unconfirmed: { kind: 'choice', text: 'the two copies are there, and whether the helper is part of the public interface remains' },
        authorChoice: 'export the helper for callers, or keep it private to the module',
      },
      { id: 'SCAN-1', verdict: 'CONFIRMED', evidence: 'line 1 dereferences the null an empty input gives', basis: 'traced', runs: [], unconfirmed: null, authorChoice: null },
      { id: 'SCAN-2', verdict: 'REFUTED', evidence: 'the caller checks the guard on the line before', basis: 'read', runs: [], unconfirmed: null, authorChoice: null },
    ] }, 3);
  });
  reported.phaseV6('sweep', () => {
    reported.launch('f30', 'sweep sweep:sweep');
    reported.finishWorker('f30');
    reported.add('candidates.recorded', { phase: 'sweep', key: 'sweep', workerId: reported.id('f30'), candidates: [], leads: null, change: null }, 2);
  });
  reported.phaseV6('sweep-deduplication', () => {});
  reported.phaseV6('sweep-verification', () => reported.add('verification.planned', { phase: 'sweep-verification', groups: [] }));
  reported.phaseV6('merge-rank', () => {
    reported.launch('f31', 'merge-rank merge-rank:merge-rank');
    reported.finishWorker('f31');
    reported.add('ranking.recorded', { workerId: reported.id('f31'), findings: [
      { id: 'SCAN-1', members: [], severity: 'major', summary: 'changed() dereferences a null', reason: 'a crash on reachable input' },
      { id: 'DESIGN-1', members: [], severity: 'minor', summary: 'extract the helper', reason: 'one helper reads better' },
    ] });
  });
  reported.phaseV6('decision', () => {
    reported.launch('f32', 'decider decision:decision');
    reported.finishWorker('f32');
    reported.add('decisions.recorded', { workerId: reported.id('f32'), decisions: [
      { id: 'SCAN-1', decision: 'fix', grounds: 'an empty input reaches the dereference', fix: { approach: 'guard the null in changed() before it is read', rejected: [] }, leave: null, ask: null, departure: null },
      {
        id: 'DESIGN-1', decision: 'ask', grounds: 'nothing in the repository says whether the helper is public', fix: null, leave: null, departure: null,
        ask: {
          question: 'Should the extracted helper be exported?',
          options: [
            { option: 'keep the code as it is', cost: 'the two copies stay', rule: 'helpers stay inline until a third caller needs one', edits: false },
            { option: 'extract a private helper', cost: 'one more function to read', rule: 'shared code moves to a private helper', edits: true },
          ],
          recommended: 1,
          applied: 0,
          searched: ['CONTRIBUTING.md'],
        },
      },
    ] });
  });
  reported.add('phase.started', { phase: 'explanation', attempt: 1 }, 8);
  reported.add('worktree.checked', { phase: 'explanation', attempt: 1, moment: 'start', drifted: false, head: null, files: [], strays: [] }, 9);
  reported.launch('f40', 'writer explanation:explanation');
  reported.finishWorker('f40');
  const reportAnswer = {
    conclusion: {
      why: 'An empty input crashes changed(), so the pull request needs a guard before a merge.',
      actions: [{ id: 'SCAN-1', sentence: 'deep-review would guard the null before changed() reads it.' }, { id: 'DESIGN-1', sentence: 'deep-review asks whether the helper is exported, and keeps the code as it is until someone answers.' }],
      diagram: null,
    },
    areas: [{ title: 'An empty input crashes the caller of changed()', intro: 'A caller that passes an empty input meets a crash instead of an empty result.', diagram: 'flowchart LR\n  A["empty input"] --> B["changed() reads null"]', findings: ['SCAN-1'] }],
    refuted: null,
    findings: [
      {
        id: 'SCAN-1', unexplained: false,
        title: 'An empty input crashes the caller of changed()',
        problem: 'A caller that passes an empty input meets a crash.',
        cases: [{ sentence: 'An empty input reaches the read on line 1.', lines: { side: 'head', path: 'src/changed.ts', from: 1, to: 1 } }],
        diagram: null,
        decision: 'deep-review would guard the null once, before changed() reads it.',
        checked: 'The verifier traced an empty input from the caller to the read on line 1.',
        kind: null,
      },
      {
        id: 'DESIGN-1', unexplained: false,
        title: 'A maintainer has two copies of the guard to keep in step',
        problem: 'A maintainer who changes one copy of the guard can miss the other.',
        cases: [{ sentence: 'The guard is written out again on line 1.', lines: { side: 'head', path: 'src/changed.ts', from: 1, to: 1 } }],
        diagram: null,
        decision: 'deep-review asks whether the helper is exported.',
        checked: 'The verifier read both copies of the guard.',
        kind: 'code',
      },
    ],
  };
  reported.add('explanation.recorded', {
    workerId: reported.id('f40'),
    answer: checkpoint.evidence.put(`${JSON.stringify(reportAnswer)}\n`),
    dropped: [{ part: 'refuted', failures: ['the refuted lines have no line for SCAN-2'] }],
    unexplained: [],
  }, 2);
  reported.add('phase.finished', { phase: 'explanation', attempt: 1, outcome: 'degraded', blocker: null }, 9);
  reported.phaseV6('report', () => {
    reported.add('report.written', {
      report: checkpoint.evidence.put('# Deep review report\n\nfixture report of a run whose review reads as a report\n'),
      statistics: { phases: [...reviewVocabularyV11.phases.slice(0, reviewVocabularyV11.phases.indexOf('explanation') + 1), 'report' as const].map((phase) => ({ phase, ...documentedSpend(pulledWorkers[phase] ?? 0) })), total: documentedSpend(17), budgetApplied: true },
      patches: [],
    }, 8);
  });

  // A read-only run of the same pull request whose decider settles the
  // choices its verifiers named (R2, R3, TD1, PD9 of the settled choice):
  // configured as the run above, each of its five candidates' verifiers
  // names a choice for the author, two of them different choices of one
  // finding, and the decider records version 2 of its decisions, a fix
  // that settles each of its two candidates' choices in its own entry,
  // by the stated intent and by the scope of the fix, a leave as
  // intended settled by the stated contract, a leave as settled by the
  // shape the code uses, and a leave as outside the change that settles
  // none; its writer gives no answer, so the explanation degrades.
  const settlingRun = checkpoint.createRun({ worktree: '/fixture/settled-choice' });
  const settling = new ReviewHistory(checkpoint, settlingRun.id, checkpoint.append(settlingRun.id, settlingRun.lastSequence, [{ kind: 'scope.captured', version: 3, payload: { ...pullRequestScope, pullRequest: { ...pullRequestScope.pullRequest, body: null } } }]).lastSequence);
  settling.add('review.configured', reportFormConfiguration, 11);
  settling.phaseV6('survey', () => {
    settling.launch('1b01', 'surveyor survey:survey');
    settling.finishWorker('1b01');
    settling.add('survey.recorded', { workerId: settling.id('1b01'), conventions: [], userRules: [], checks: null, note: '' });
  });
  settling.phaseV6('triage', () => {
    settling.launch('1b02', 'triage triage:SCAN');
    settling.finishWorker('1b02');
    settling.add('candidates.recorded', { phase: 'triage', key: 'SCAN', workerId: settling.id('1b02'), candidates: [settling.candidate('SCAN-1', 'SCAN', 1), settling.candidate('SCAN-2', 'SCAN', 2), settling.candidate('SCAN-3', 'SCAN', 5)], leads: finderAngles.map((angle) => ({ angle, lead: null })), change: null }, 2);
  });
  settling.phaseV6('finders', () => {
    for (const angle of finderAngles) {
      const tag = `1b${String(10 + finderAngles.indexOf(angle))}`;
      settling.launch(tag, `finder-${angle} finders:${angle}`);
      settling.finishWorker(tag);
      const found = angle === 'DESIGN' ? [settling.candidate('DESIGN-1', 'DESIGN', 3)] : angle === 'DUPLICATION' ? [settling.candidate('DUPLICATION-1', 'DUPLICATION', 4)] : [];
      settling.add('candidates.recorded', { phase: 'finders', key: angle, workerId: settling.id(tag), candidates: found, leads: null, change: null }, 2);
    }
  });
  settling.phaseV6('deduplication', () => {
    settling.launch('1b20', 'deduplication deduplication:deduplication');
    settling.finishWorker('1b20');
    settling.add('deduplication.recorded', { phase: 'deduplication', workerId: settling.id('1b20'), groups: [] });
  });
  settling.phaseV6('verification', () => {
    settling.add('verification.planned', { phase: 'verification', groups: [{ id: 'g1', candidateIds: ['DESIGN-1', 'DUPLICATION-1', 'SCAN-1', 'SCAN-2', 'SCAN-3'] }] });
    settling.launch('1b21', 'verifier verification:g1');
    settling.finishWorker('1b21');
    settling.add('verdicts.recorded', { phase: 'verification', groupId: 'g1', workerId: settling.id('1b21'), verdicts: [
      { id: 'DESIGN-1', verdict: 'CONFIRMED', evidence: 'the guard is written out twice', basis: 'read', runs: [], unconfirmed: null, authorChoice: 'inline the guard at each site, or extract a helper' },
      { id: 'DUPLICATION-1', verdict: 'CONFIRMED', evidence: 'an untouched module repeats the parser', basis: 'read', runs: [], unconfirmed: null, authorChoice: 'merge the two parsers, or keep them apart' },
      { id: 'SCAN-1', verdict: 'CONFIRMED', evidence: 'line 1 dereferences the null an empty input gives', basis: 'traced', runs: [], unconfirmed: null, authorChoice: 'return an empty result on an empty input, or reject it' },
      { id: 'SCAN-2', verdict: 'CONFIRMED', evidence: 'line 2 keeps the trailing newline', basis: 'read', runs: [], unconfirmed: null, authorChoice: 'keep the trailing newline, or strip it' },
      { id: 'SCAN-3', verdict: 'CONFIRMED', evidence: 'line 5 reads the same null in the helper', basis: 'traced', runs: [], unconfirmed: null, authorChoice: 'guard the helper too, or leave it to its callers' },
    ] }, 3);
  });
  settling.phaseV6('sweep', () => {
    settling.launch('1b30', 'sweep sweep:sweep');
    settling.finishWorker('1b30');
    settling.add('candidates.recorded', { phase: 'sweep', key: 'sweep', workerId: settling.id('1b30'), candidates: [], leads: null, change: null }, 2);
  });
  settling.phaseV6('sweep-deduplication', () => {});
  settling.phaseV6('sweep-verification', () => settling.add('verification.planned', { phase: 'sweep-verification', groups: [] }));
  settling.phaseV6('merge-rank', () => {
    settling.launch('1b31', 'merge-rank merge-rank:merge-rank');
    settling.finishWorker('1b31');
    settling.add('ranking.recorded', { workerId: settling.id('1b31'), findings: [
      { id: 'SCAN-1', members: ['SCAN-3'], severity: 'major', summary: 'changed() and its helper dereference a null', reason: 'a crash on reachable input, at lines 1 and 5' },
      { id: 'SCAN-2', members: [], severity: 'minor', summary: 'changed() keeps the trailing newline', reason: 'a stray newline in the output' },
      { id: 'DESIGN-1', members: [], severity: 'minor', summary: 'the guard is written out twice', reason: 'two copies to keep in step' },
      { id: 'DUPLICATION-1', members: [], severity: 'minor', summary: 'an untouched module repeats the parser', reason: 'two parsers to keep in step' },
    ] });
  });
  settling.phaseV6('decision', () => {
    settling.launch('1b32', 'decider decision:decision');
    settling.finishWorker('1b32');
    settling.add('decisions.recorded', { workerId: settling.id('1b32'), decisions: [
      {
        id: 'SCAN-1', decision: 'fix', grounds: 'the change says an empty input gives an empty result', fix: { approach: 'return an empty result before changed() reads the input', rejected: [] }, leave: null, ask: null, departure: null,
        settled: [
          { for: ['SCAN-1'], choice: 'An empty input gives an empty result rather than an error.', by: 'intent', source: 'The change says that an empty input gives an empty result.' },
          { for: ['SCAN-3'], choice: 'The helper is guarded too, since the change added it.', by: 'scope', source: 'The helper is new in the change, so guarding it keeps the fix inside the change.' },
        ],
      },
      {
        id: 'SCAN-2', decision: 'leave', grounds: 'the documentation states the trailing newline', fix: null, leave: { reason: 'intended', supersededBy: null }, ask: null, departure: null,
        settled: [{ for: ['SCAN-2'], choice: 'The output keeps its trailing newline.', by: 'contract', source: 'The documentation of the output says each line ends with a newline.' }],
      },
      {
        id: 'DESIGN-1', decision: 'leave', grounds: 'the module writes each guard inline', fix: null, leave: { reason: 'settled', supersededBy: null }, ask: null, departure: null,
        settled: [{ for: ['DESIGN-1'], choice: 'The guard stays written out at each site.', by: 'shape', source: 'Every other guard of the module is written out inline.' }],
      },
      { id: 'DUPLICATION-1', decision: 'leave', grounds: 'the parser is outside the change, which did not touch it', fix: null, leave: { reason: 'outside-change-not-regression', supersededBy: null }, ask: null, departure: null, settled: [] },
    ] }, 2);
  });
  settling.add('phase.started', { phase: 'explanation', attempt: 1 }, 8);
  settling.add('worktree.checked', { phase: 'explanation', attempt: 1, moment: 'start', drifted: false, head: null, files: [], strays: [] }, 9);
  settling.add('explanation.recorded', {
    workerId: null,
    answer: null,
    dropped: [{ part: 'conclusion', failures: ['no answer'] }, { part: 'areas', failures: ['no answer'] }, { part: 'refuted', failures: ['no answer'] }],
    unexplained: [],
  }, 2);
  settling.add('phase.finished', { phase: 'explanation', attempt: 1, outcome: 'degraded', blocker: null }, 9);
  settling.phaseV6('report', () => {
    settling.add('report.written', {
      report: checkpoint.evidence.put('# Deep review report\n\nfixture report of a run whose decider settles the choices its verifier named\n'),
      statistics: { phases: [...reviewVocabularyV11.phases.slice(0, reviewVocabularyV11.phases.indexOf('explanation') + 1), 'report' as const].map((phase) => ({ phase, ...documentedSpend(pulledWorkers[phase] ?? 0) })), total: documentedSpend(16), budgetApplied: true },
      patches: [],
    }, 8);
  });
  // A read-only run of the same pull request whose review opens with the
  // core of the change (TD1, TD2 of the core of the change on the pull
  // request): configured at version 12, its triage records an account
  // that judges both conditions of principle 8 to hold; it ranks one major
  // finding to fix, and its writer answers once with the core of the
  // change, whose reason names a commit and a file of the change, and a
  // sentence for the public interface alone; the explanation, at version
  // 3, keeps the core and drops the conditions, which leave out the wide
  // effect.
  const coreRun = checkpoint.createRun({ worktree: '/fixture/core-form' });
  const cored = new ReviewHistory(checkpoint, coreRun.id, checkpoint.append(coreRun.id, coreRun.lastSequence, [{ kind: 'scope.captured', version: 3, payload: { ...pullRequestScope, pullRequest: { ...pullRequestScope.pullRequest, body: null } } }]).lastSequence);
  cored.add('review.configured', reportFormConfiguration, 12);
  cored.phaseV6('survey', () => {
    cored.launch('1c01', 'surveyor survey:survey');
    cored.finishWorker('1c01');
    cored.add('survey.recorded', { workerId: cored.id('1c01'), conventions: [], userRules: [], checks: null, note: '' });
  });
  cored.phaseV6('triage', () => {
    cored.launch('1c02', 'triage triage:SCAN');
    cored.finishWorker('1c02');
    cored.add('candidates.recorded', {
      phase: 'triage',
      key: 'SCAN',
      workerId: cored.id('1c02'),
      candidates: [cored.candidate('SCAN-1', 'SCAN', 1)],
      leads: finderAngles.map((angle) => ({ angle, lead: null })),
      change: {
        title: 'Accept an empty input in changed()',
        what: 'changed() returns no value for an empty input, where it threw before.',
        why: 'An empty file is a valid input, the commit message says.',
        whyFrom: [fixScope.head],
        restsOn: ['src/changed.ts'],
        publicInterface: { holds: true, what: 'changed() can now return null, which its callers read.', files: ['src/changed.ts'] },
        wideEffect: { holds: true, what: 'Every caller of changed() must handle the null.', files: ['src/changed.ts'] },
      },
    }, 2);
  });
  cored.phaseV6('finders', () => {
    for (const angle of finderAngles) {
      const tag = `1c${String(10 + finderAngles.indexOf(angle))}`;
      cored.launch(tag, `finder-${angle} finders:${angle}`);
      cored.finishWorker(tag);
      cored.add('candidates.recorded', { phase: 'finders', key: angle, workerId: cored.id(tag), candidates: [], leads: null, change: null }, 2);
    }
  });
  cored.phaseV6('deduplication', () => {
    cored.launch('1c20', 'deduplication deduplication:deduplication');
    cored.finishWorker('1c20');
    cored.add('deduplication.recorded', { phase: 'deduplication', workerId: cored.id('1c20'), groups: [] });
  });
  cored.phaseV6('verification', () => {
    cored.add('verification.planned', { phase: 'verification', groups: [{ id: 'g1', candidateIds: ['SCAN-1'] }] });
    cored.launch('1c21', 'verifier verification:g1');
    cored.finishWorker('1c21');
    cored.add('verdicts.recorded', { phase: 'verification', groupId: 'g1', workerId: cored.id('1c21'), verdicts: [
      { id: 'SCAN-1', verdict: 'CONFIRMED', evidence: 'line 1 dereferences the null an empty input gives', basis: 'traced', runs: [], unconfirmed: null, authorChoice: null },
    ] }, 3);
  });
  cored.phaseV6('sweep', () => {
    cored.launch('1c30', 'sweep sweep:sweep');
    cored.finishWorker('1c30');
    cored.add('candidates.recorded', { phase: 'sweep', key: 'sweep', workerId: cored.id('1c30'), candidates: [], leads: null, change: null }, 2);
  });
  cored.phaseV6('sweep-deduplication', () => {});
  cored.phaseV6('sweep-verification', () => cored.add('verification.planned', { phase: 'sweep-verification', groups: [] }));
  cored.phaseV6('merge-rank', () => {
    cored.launch('1c31', 'merge-rank merge-rank:merge-rank');
    cored.finishWorker('1c31');
    cored.add('ranking.recorded', { workerId: cored.id('1c31'), findings: [{ id: 'SCAN-1', members: [], severity: 'major', summary: 'changed() dereferences a null', reason: 'a crash on reachable input' }] });
  });
  cored.phaseV6('decision', () => {
    cored.launch('1c32', 'decider decision:decision');
    cored.finishWorker('1c32');
    cored.add('decisions.recorded', { workerId: cored.id('1c32'), decisions: [
      { id: 'SCAN-1', decision: 'fix', grounds: 'an empty input reaches the dereference', fix: { approach: 'guard the null in changed() before it is read', rejected: [] }, leave: null, ask: null, departure: null, settled: [] },
    ] }, 2);
  });
  cored.add('phase.started', { phase: 'explanation', attempt: 1 }, 8);
  cored.add('worktree.checked', { phase: 'explanation', attempt: 1, moment: 'start', drifted: false, head: null, files: [], strays: [] }, 9);
  cored.launch('1c40', 'writer explanation:explanation');
  cored.finishWorker('1c40');
  const coreAnswer = {
    conclusion: { why: 'An empty input crashes changed(), so the pull request needs a guard before a merge.', actions: [{ id: 'SCAN-1', sentence: 'deep-review would guard the null before changed() reads it.' }], diagram: null },
    areas: [{ title: 'An empty input crashes the caller of changed()', intro: 'A caller that passes an empty input meets a crash instead of an empty result.', diagram: null, findings: ['SCAN-1'] }],
    refuted: [],
    core: {
      title: 'changed() accepts an empty input',
      what: 'changed(), which reports the lines a change touches, now returns null for an empty input instead of throwing.',
      why: 'The commit says that an empty file is a valid input, so reading one must not fail.',
      whyFrom: [fixScope.head.slice(0, 12), 'src/changed.ts'],
      diagram: null,
    },
    conditions: null,
    findings: [
      {
        id: 'SCAN-1', unexplained: false,
        title: 'An empty input crashes the caller of changed()',
        problem: 'A caller that passes an empty input meets a crash.',
        cases: [{ sentence: 'An empty input reaches the read on line 1.', lines: { side: 'head', path: 'src/changed.ts', from: 1, to: 1 } }],
        diagram: null,
        decision: 'deep-review would guard the null once, before changed() reads it.',
        checked: 'The verifier traced an empty input from the caller to the read on line 1.',
        kind: null,
      },
    ],
  };
  cored.add('explanation.recorded', {
    workerId: cored.id('1c40'),
    answer: checkpoint.evidence.put(`${JSON.stringify(coreAnswer)}\n`),
    dropped: [{ part: 'conditions', failures: ['the conditions have no entry for wide-effect, which the triage judged to hold'] }],
    unexplained: [],
  }, 3);
  cored.add('phase.finished', { phase: 'explanation', attempt: 1, outcome: 'degraded', blocker: null }, 9);
  cored.phaseV6('report', () => {
    cored.add('report.written', {
      report: checkpoint.evidence.put('# Deep review report\n\nfixture report of a run whose review opens with the core of the change\n'),
      statistics: { phases: [...reviewVocabularyV11.phases.slice(0, reviewVocabularyV11.phases.indexOf('explanation') + 1), 'report' as const].map((phase) => ({ phase, ...documentedSpend(pulledWorkers[phase] ?? 0) })), total: documentedSpend(16), budgetApplied: true },
      patches: [],
    }, 8);
  });
  // A read-only run of the same pull request whose writer writes every
  // sentence of the review (TD1, TD2 of the review in the writer's words):
  // configured at version 13, it ranks a major finding to fix, a minor
  // one whose PLAUSIBLE verdict leaves a choice that deep-review asks the
  // author, and a minor one it leaves as is; its writer answers once in
  // the fourth form, with the fix in full, the question with its two
  // options, and the finding left as is; the explanation, at version 4,
  // keeps them and drops what the review did not examine.
  const writtenRun = checkpoint.createRun({ worktree: '/fixture/written-form' });
  const written = new ReviewHistory(checkpoint, writtenRun.id, checkpoint.append(writtenRun.id, writtenRun.lastSequence, [{ kind: 'scope.captured', version: 3, payload: { ...pullRequestScope, pullRequest: { ...pullRequestScope.pullRequest, body: null } } }]).lastSequence);
  written.add('review.configured', reportFormConfiguration, 13);
  written.phaseV6('survey', () => {
    written.launch('1d01', 'surveyor survey:survey');
    written.finishWorker('1d01');
    written.add('survey.recorded', { workerId: written.id('1d01'), conventions: [], userRules: [], checks: null, note: '' });
  });
  written.phaseV6('triage', () => {
    written.launch('1d02', 'triage triage:SCAN');
    written.finishWorker('1d02');
    written.add('candidates.recorded', {
      phase: 'triage',
      key: 'SCAN',
      workerId: written.id('1d02'),
      candidates: [written.candidate('SCAN-1', 'SCAN', 1), written.candidate('SCAN-2', 'SCAN', 2), written.candidate('SCAN-3', 'SCAN', 3)],
      leads: finderAngles.map((angle) => ({ angle, lead: null })),
      change: {
        title: 'Accept an empty input in changed()',
        what: 'changed() returns no value for an empty input, where it threw before.',
        why: 'An empty file is a valid input, the commit message says.',
        whyFrom: [fixScope.head],
        restsOn: ['src/changed.ts'],
        publicInterface: { holds: true, what: 'changed() can now return null, which its callers read.', files: ['src/changed.ts'] },
        wideEffect: { holds: false, what: null, files: [] },
      },
    }, 2);
  });
  written.phaseV6('finders', () => {
    for (const angle of finderAngles) {
      const tag = `1d${String(10 + finderAngles.indexOf(angle))}`;
      written.launch(tag, `finder-${angle} finders:${angle}`);
      written.finishWorker(tag);
      written.add('candidates.recorded', { phase: 'finders', key: angle, workerId: written.id(tag), candidates: [], leads: null, change: null }, 2);
    }
  });
  written.phaseV6('deduplication', () => {
    written.launch('1d20', 'deduplication deduplication:deduplication');
    written.finishWorker('1d20');
    written.add('deduplication.recorded', { phase: 'deduplication', workerId: written.id('1d20'), groups: [] });
  });
  written.phaseV6('verification', () => {
    written.add('verification.planned', { phase: 'verification', groups: [{ id: 'g1', candidateIds: ['SCAN-1', 'SCAN-2', 'SCAN-3'] }] });
    written.launch('1d21', 'verifier verification:g1');
    written.finishWorker('1d21');
    written.add('verdicts.recorded', { phase: 'verification', groupId: 'g1', workerId: written.id('1d21'), verdicts: [
      { id: 'SCAN-1', verdict: 'CONFIRMED', evidence: 'line 1 dereferences the null an empty input gives', basis: 'traced', runs: [], unconfirmed: null, authorChoice: null },
      { id: 'SCAN-2', verdict: 'CONFIRMED', evidence: 'the caller reads the result without a check', basis: 'traced', runs: [], unconfirmed: null, authorChoice: null },
      { id: 'SCAN-3', verdict: 'PLAUSIBLE', evidence: 'the same parse appears in two places', basis: 'read', runs: [], unconfirmed: { kind: 'choice', text: 'whether the helper is part of the public interface remains' }, authorChoice: 'export the helper for callers, or keep it private to the module' },
    ] }, 3);
  });
  written.phaseV6('sweep', () => {
    written.launch('1d30', 'sweep sweep:sweep');
    written.finishWorker('1d30');
    written.add('candidates.recorded', { phase: 'sweep', key: 'sweep', workerId: written.id('1d30'), candidates: [], leads: null, change: null }, 2);
  });
  written.phaseV6('sweep-deduplication', () => {});
  written.phaseV6('sweep-verification', () => written.add('verification.planned', { phase: 'sweep-verification', groups: [] }));
  written.phaseV6('merge-rank', () => {
    written.launch('1d31', 'merge-rank merge-rank:merge-rank');
    written.finishWorker('1d31');
    written.add('ranking.recorded', { workerId: written.id('1d31'), findings: [
      { id: 'SCAN-1', members: [], severity: 'major', summary: 'changed() dereferences a null', reason: 'a crash on reachable input' },
      { id: 'SCAN-3', members: [], severity: 'minor', summary: 'extract the helper', reason: 'one helper reads better' },
      { id: 'SCAN-2', members: [], severity: 'minor', summary: 'changed() never checks its guard', reason: 'the guard is part of the fix' },
    ] });
  });
  written.phaseV6('decision', () => {
    written.launch('1d32', 'decider decision:decision');
    written.finishWorker('1d32');
    written.add('decisions.recorded', { workerId: written.id('1d32'), decisions: [
      { id: 'SCAN-1', decision: 'fix', grounds: 'an empty input reaches the dereference', fix: { approach: 'guard the null in changed() before it is read', rejected: [] }, leave: null, ask: null, departure: null, settled: [] },
      {
        id: 'SCAN-3', decision: 'ask', grounds: 'nothing in the repository says whether the helper is public', fix: null, leave: null, departure: null, settled: [],
        ask: {
          question: 'Should the extracted helper be exported?',
          options: [
            { option: 'keep the code as it is', cost: 'the two copies stay', rule: 'helpers stay inline until a third caller needs one', edits: false },
            { option: 'extract a private helper', cost: 'one more function to read', rule: 'shared code moves to a private helper', edits: true },
          ],
          recommended: 1,
          applied: 0,
          searched: ['CONTRIBUTING.md'],
        },
      },
      { id: 'SCAN-2', decision: 'leave', grounds: 'the guard SCAN-1 adds is the check SCAN-2 asks for', fix: null, leave: { reason: 'superseded', supersededBy: 'SCAN-1' }, ask: null, departure: null, settled: [] },
    ] }, 2);
  });
  written.add('phase.started', { phase: 'explanation', attempt: 1 }, 8);
  written.add('worktree.checked', { phase: 'explanation', attempt: 1, moment: 'start', drifted: false, head: null, files: [], strays: [] }, 9);
  written.launch('1d40', 'writer explanation:explanation');
  written.finishWorker('1d40');
  const writtenAnswer = {
    core: {
      title: 'changed() accepts an empty input',
      what: 'changed(), which reports the lines a change touches, now returns null for an empty input instead of throwing.',
      why: 'The commit says that an empty file is a valid input, so reading one must not fail.',
      whyFrom: [fixScope.head.slice(0, 12)],
      diagram: null,
    },
    conditions: [{ condition: 'public-interface', explanation: 'changed() is exported, and every caller now reads a null it never met before.', unexplained: null }],
    summary: 'The review found a crash on an empty input, which deep-review would fix, a question on the shape of a helper, and a check it leaves as is because the fix covers it.',
    areas: [{ title: 'An empty input crashes the caller of changed()', intro: 'A caller that passes an empty input meets a crash instead of an empty result.', diagram: null, findings: ['SCAN-1'] }],
    findings: [
      {
        id: 'SCAN-1', unexplained: false,
        title: 'An empty input crashes the caller of changed()',
        problem: 'A caller that passes an empty input meets a crash.',
        cases: [{ sentence: 'An empty input reaches the read on line 1.', lines: { side: 'head', path: 'src/changed.ts', from: 1, to: 1 } }],
        diagram: null,
        checked: 'The verifier traced an empty input from the caller to the read on line 1.',
        kind: null,
        action: 'deep-review would guard the null once, before changed() reads it.',
        unconfirmed: null,
        fix: { text: 'The fix returns early from changed() on a null, before the read on line 1, so an empty input gives an empty result.', departure: null },
        ask: null,
      },
      {
        id: 'SCAN-3', unexplained: false,
        title: 'The same parsing is written twice',
        problem: 'A reader who changes how the input is parsed must change it in two places.',
        cases: [],
        diagram: null,
        checked: 'The verifier read both copies.',
        kind: 'code',
        action: 'deep-review asks whether to keep the two copies or move them to one private helper, and recommends keeping them.',
        unconfirmed: 'Whether the helper belongs to what the module offers its callers is a choice the code does not make.',
        fix: null,
        ask: {
          question: 'Should the two copies of the parsing become one helper? Nothing in the repository says when shared code moves to a helper.',
          options: [
            { number: 1, means: 'The two copies stay as they are.', cost: 'A change to the parsing is made twice.', rule: 'Code stays inline until a third place needs it.' },
            { number: 2, means: 'The parsing moves to one private helper.', cost: 'One more function to read.', rule: 'Code used in two places moves to a private helper.' },
          ],
          recommendation: 'Keeping the copies is the smaller change, and a third caller would settle the question.',
        },
      },
    ],
    left: [{ id: 'SCAN-2', title: 'The result of changed() is read without a check', why: 'The guard that the fix of SCAN-1 adds is the check this finding asks for.' }],
    refuted: [],
    notExamined: null,
  };
  written.add('explanation.recorded', {
    workerId: written.id('1d40'),
    answer: checkpoint.evidence.put(`${JSON.stringify(writtenAnswer)}\n`),
    dropped: [{ part: 'not-examined', failures: ['what the review did not examine is empty'] }],
    unexplained: [],
  }, 4);
  written.add('phase.finished', { phase: 'explanation', attempt: 1, outcome: 'degraded', blocker: null }, 9);
  written.phaseV6('report', () => {
    written.add('report.written', {
      report: checkpoint.evidence.put('# Deep review report\n\nfixture report of a run whose writer writes the review\n'),
      statistics: { phases: [...reviewVocabularyV11.phases.slice(0, reviewVocabularyV11.phases.indexOf('explanation') + 1), 'report' as const].map((phase) => ({ phase, ...documentedSpend(pulledWorkers[phase] ?? 0) })), total: documentedSpend(16), budgetApplied: true },
      patches: [],
    }, 8);
  });
  // Three runs that assess the risk of their change (R9, R12, R13, TD2 of
  // the risk of a change), each with no candidate but the run of a pull
  // request: a read-only run configured at version 14 whose assessor
  // answered, with a person's grade after its report; a run of the pull
  // request configured at version 15, whose writer answers in the fifth
  // form at version 5 of the explanation; and a run at version 14 whose
  // assessor failed twice.
  const assessedChange = {
    title: 'Accept an empty input in changed()',
    what: 'changed() returns no value for an empty input, where it threw before.',
    why: 'An empty file is a valid input, the commit message says.',
    whyFrom: [fixScope.head],
    restsOn: ['src/changed.ts'],
  };
  const assessedAnswer = {
    grade: 'medium',
    worstCase: 'high',
    summary: 'A caller of changed() that reads its result meets a null it never met before.',
    reasons: [
      { fact: 'changed() returns null for an empty input, where it threw before.', files: ['src/changed.ts'] },
      { fact: 'No test in the repository calls changed() with an empty input.', files: ['src/changed.ts', 'src/removed.ts'] },
    ],
    unconfirmed: [{ fact: 'Whether code outside the repository calls changed().', looked: 'every import of src/changed.ts in the repository', effect: 'A caller that stores the result would lose its stored value, which is hard to undo.' }],
    publicInterface: { holds: true, what: 'changed() can now return null, which its callers read.', files: ['src/changed.ts'] },
    wideEffect: { holds: false, what: null, files: [] },
  };
  const assessorRole = { role: 'assessor', model: 'opus', effort: 'high', budgetUsd: 8, timeoutMs: 600_000 };
  const assessingConfiguration = { ...reportFormConfiguration, roles: [...reportFormConfiguration.roles, assessorRole] };
  const unexplainedConfiguration = {
    ...assessingConfiguration,
    settings: {
      ...assessingConfiguration.settings,
      values: { 'review.base': null, 'scope.default': 'auto', 'scope.exclude': [], 'tools.path': [] },
      layers: Object.fromEntries(Object.entries(assessingConfiguration.settings.layers).filter(([name]) => !['review.language', 'github.executable', 'github.args'].includes(name))),
    },
  };
  /** The phases of such a run up to the sweep, each worker tagged from `prefix`: the survey, then what `relate` records between the survey and the triage, the triage with `candidates`, and the finders with the assessor first, whose end `assess` records. */
  const assessedToFinders = (history: ReviewHistory, prefix: string, candidates: readonly RecordedCandidate[], assess: () => void, finders: 'completed' | 'degraded', relate: () => void = () => {}): void => {
    history.phaseV6('survey', () => {
      history.launch(`${prefix}01`, 'surveyor survey:survey');
      history.finishWorker(`${prefix}01`);
      history.add('survey.recorded', { workerId: history.id(`${prefix}01`), conventions: [], userRules: [], checks: null, note: '' });
    });
    relate();
    history.phaseV6('triage', () => {
      history.launch(`${prefix}02`, 'triage triage:SCAN');
      history.finishWorker(`${prefix}02`);
      history.add('candidates.recorded', { phase: 'triage', key: 'SCAN', workerId: history.id(`${prefix}02`), candidates, leads: finderAngles.map((angle) => ({ angle, lead: null })), change: assessedChange }, 3);
    });
    history.phaseV6('finders', () => {
      assess();
      for (const angle of finderAngles) {
        const tag = `${prefix}${String(10 + finderAngles.indexOf(angle))}`;
        history.launch(tag, `finder-${angle} finders:${angle}`);
        history.finishWorker(tag);
        history.add('candidates.recorded', { phase: 'finders', key: angle, workerId: history.id(tag), candidates: [], leads: null, change: null }, 3);
      }
    }, finders);
  };
  /** The sweep, which finds nothing, with its deduplication and its verification. */
  const assessedSweep = (history: ReviewHistory, prefix: string): void => {
    history.phaseV6('sweep', () => {
      history.launch(`${prefix}30`, 'sweep sweep:sweep');
      history.finishWorker(`${prefix}30`);
      history.add('candidates.recorded', { phase: 'sweep', key: 'sweep', workerId: history.id(`${prefix}30`), candidates: [], leads: null, change: null }, 3);
    });
    history.phaseV6('sweep-deduplication', () => {});
    history.phaseV6('sweep-verification', () => history.add('verification.planned', { phase: 'sweep-verification', groups: [] }));
  };
  /** The assessor's unit answered at once by the worker `tag`. */
  const assessorAnswers = (history: ReviewHistory, tag: string) => (): void => {
    history.launch(tag, 'assessor finders:assessment');
    history.finishWorker(tag);
    history.add('assessment.recorded', { workerId: history.id(tag), ...assessedAnswer });
  };
  const unexplainedRun = (worktree: string): ReviewHistory => {
    const run = checkpoint.createRun({ worktree });
    const history = new ReviewHistory(checkpoint, run.id, checkpoint.append(run.id, run.lastSequence, [{ kind: 'scope.captured', version: 2, payload: { ...fixScope, request: { paths: [], exclude: [] }, excluded: { paths: [], count: 0 } } }]).lastSequence);
    history.add('review.configured', unexplainedConfiguration, 14);
    return history;
  };
  /** The rest of a run with no candidate, to its report: nothing to deduplicate, verify, rank or decide. */
  const withNothingFound = (history: ReviewHistory, prefix: string, workers: Partial<Record<Phase, number>>, total: number): void => {
    history.phaseV6('deduplication', () => {});
    history.phaseV6('verification', () => history.add('verification.planned', { phase: 'verification', groups: [] }));
    assessedSweep(history, prefix);
    history.phaseV6('merge-rank', () => {});
    history.phaseV6('decision', () => {});
    history.phaseV6('report', () => {
      history.add('report.written', {
        report: checkpoint.evidence.put('# Deep review report\n\nfixture report of a run that assesses the risk of its change\n'),
        statistics: { phases: [...reviewVocabularyV4.phases.slice(0, reviewVocabularyV4.phases.indexOf('decision') + 1), 'report' as const].map((phase) => ({ phase, ...documentedSpend(workers[phase] ?? 0) })), total: documentedSpend(total), budgetApplied: true },
        patches: [],
      }, 5);
    });
  };
  const graded = unexplainedRun('/fixture/assessed');
  assessedToFinders(graded, '1e', [], assessorAnswers(graded, '1e05'), 'completed');
  withNothingFound(graded, '1e', { survey: 1, triage: 1, finders: 10, sweep: 1 }, 13);
  graded.add('risk.graded', { grade: 'medium', note: null });
  graded.add('risk.graded', { grade: 'high', note: 'the readers of changed() are in another repository' });

  const unassessed = unexplainedRun('/fixture/assessment-failed');
  assessedToFinders(unassessed, '20', [], () => {
    for (const tag of ['2005', '2006']) {
      unassessed.launch(tag, 'assessor finders:assessment');
      unassessed.finishWorker(tag, 'timeout');
      unassessed.add('attempt.failed', { phase: 'finders', key: 'assessment', workerId: unassessed.id(tag), reason: 'timeout: The worker ran past its timeout of 600000 ms and was killed with its process tree', fault: 'unit' }, 7);
    }
    unassessed.add('assessment.failed', { reason: '2 attempts did not complete: timeout: The worker ran past its timeout of 600000 ms and was killed with its process tree; timeout: The worker ran past its timeout of 600000 ms and was killed with its process tree' });
  }, 'degraded');
  withNothingFound(unassessed, '20', { survey: 1, triage: 1, finders: 11, sweep: 1 }, 14);

  const assessedPull = checkpoint.createRun({ worktree: '/fixture/assessed-pull-request' });
  const assessedWritten = new ReviewHistory(checkpoint, assessedPull.id, checkpoint.append(assessedPull.id, assessedPull.lastSequence, [{ kind: 'scope.captured', version: 3, payload: { ...pullRequestScope, pullRequest: { ...pullRequestScope.pullRequest, body: null } } }]).lastSequence);
  assessedWritten.add('review.configured', assessingConfiguration, 15);
  assessedToFinders(assessedWritten, '1f', [assessedWritten.candidate('SCAN-1', 'SCAN', 1)], assessorAnswers(assessedWritten, '1f05'), 'completed');
  assessedWritten.phaseV6('deduplication', () => {
    assessedWritten.launch('1f20', 'deduplication deduplication:deduplication');
    assessedWritten.finishWorker('1f20');
    assessedWritten.add('deduplication.recorded', { phase: 'deduplication', workerId: assessedWritten.id('1f20'), groups: [] });
  });
  assessedWritten.phaseV6('verification', () => {
    assessedWritten.add('verification.planned', { phase: 'verification', groups: [{ id: 'g1', candidateIds: ['SCAN-1'] }] });
    assessedWritten.launch('1f21', 'verifier verification:g1');
    assessedWritten.finishWorker('1f21');
    assessedWritten.add('verdicts.recorded', { phase: 'verification', groupId: 'g1', workerId: assessedWritten.id('1f21'), verdicts: [
      { id: 'SCAN-1', verdict: 'CONFIRMED', evidence: 'line 1 dereferences the null an empty input gives', basis: 'traced', runs: [], unconfirmed: null, authorChoice: null },
    ] }, 3);
  });
  assessedSweep(assessedWritten, '1f');
  assessedWritten.phaseV6('merge-rank', () => {
    assessedWritten.launch('1f31', 'merge-rank merge-rank:merge-rank');
    assessedWritten.finishWorker('1f31');
    assessedWritten.add('ranking.recorded', { workerId: assessedWritten.id('1f31'), findings: [{ id: 'SCAN-1', members: [], severity: 'major', summary: 'changed() dereferences a null', reason: 'a crash on reachable input' }] });
  });
  assessedWritten.phaseV6('decision', () => {
    assessedWritten.launch('1f32', 'decider decision:decision');
    assessedWritten.finishWorker('1f32');
    assessedWritten.add('decisions.recorded', { workerId: assessedWritten.id('1f32'), decisions: [
      { id: 'SCAN-1', decision: 'fix', grounds: 'an empty input reaches the dereference', fix: { approach: 'guard the null in changed() before it is read', rejected: [] }, leave: null, ask: null, departure: null, settled: [] },
    ] }, 2);
  });
  assessedWritten.add('phase.started', { phase: 'explanation', attempt: 1 }, 8);
  assessedWritten.add('worktree.checked', { phase: 'explanation', attempt: 1, moment: 'start', drifted: false, head: null, files: [], strays: [] }, 9);
  assessedWritten.launch('1f40', 'writer explanation:explanation');
  assessedWritten.finishWorker('1f40');
  const assessedWriting = {
    ...writtenAnswer,
    summary: 'The review found a crash on an empty input, which deep-review would fix.',
    findings: writtenAnswer.findings.filter((finding) => finding.id === 'SCAN-1'),
    left: [],
    notExamined: 'Every review pass ran, and a verifier examined each finding.',
    risk: { text: 'A program that reads the result of changed() can meet an empty result where it met an error before.', unconfirmed: ['Nobody could see here whether a program outside this repository uses changed().'] },
  };
  assessedWritten.add('explanation.recorded', { workerId: assessedWritten.id('1f40'), answer: checkpoint.evidence.put(`${JSON.stringify(assessedWriting)}\n`), dropped: [], unexplained: [] }, 5);
  assessedWritten.add('phase.finished', { phase: 'explanation', attempt: 1, outcome: 'completed', blocker: null }, 9);
  assessedWritten.phaseV6('report', () => {
    assessedWritten.add('report.written', {
      report: checkpoint.evidence.put('# Deep review report\n\nfixture report of a run of a pull request that assesses the risk of its change\n'),
      statistics: { phases: [...reviewVocabularyV11.phases.slice(0, reviewVocabularyV11.phases.indexOf('explanation') + 1), 'report' as const].map((phase) => ({ phase, ...documentedSpend(phase === 'explanation' ? 1 : phase === 'finders' ? 10 : pulledWorkers[phase] ?? 0) })), total: documentedSpend(18), budgetApplied: true },
      patches: [],
    }, 8);
  });
  // Two read-only runs of the pull request that record the policy of
  // their review (R1, R8, R12, TD1, TD2 of the review that approves):
  // configured at version 16 with `clean` set by the repository's file,
  // each with no candidate and an assessment of `low` at worst `low`, and
  // the writer's explanation at version 5. The first is posted as an
  // approval at version 2 of the publication's events; the second's
  // approval is refused with 422 and dropped, and its comment, which
  // names that refused approval, is posted.
  const approvingConfiguration = {
    ...assessingConfiguration,
    settings: {
      ...assessingConfiguration.settings,
      files: [{ layer: 'repository', path: '.deep-review/config.toml', sha256: '8'.repeat(64), commit: fixScope.base }],
      repository: { state: 'read', commit: fixScope.base, edited: false },
      values: { ...assessingConfiguration.settings.values, 'review.approval': 'clean' },
      layers: { ...assessingConfiguration.settings.layers, 'review.approval': 'repository' },
    },
  };
  const lowAnswer = { ...assessedAnswer, grade: 'low', worstCase: 'low', unconfirmed: [], summary: 'changed() returns null for an empty input, and no caller in the repository stores the result.' };
  const approvalCondition = {
    findings: { holds: true, findings: [], answers: [] },
    graded: { holds: true, source: 'assessor' },
    grade: { holds: true, grade: 'low', limit: 'low' },
    'worst-case': { holds: true, worstCase: 'low', limit: 'low' },
    'policy-file': { holds: true },
    continuation: { holds: true },
    refusal: { holds: true },
    account: { holds: true, login: 'fixture-review-bot[bot]' },
    author: { holds: true },
  };
  /** A read-only run of the pull request with no candidate to its report, configured with `configured`, at version 16 unless it says otherwise, and assessed as `answer` says, `low` at worst `low` unless it says otherwise; `unconfirmed` is what the writer says deep-review did not confirm. */
  const approvingRun = (worktree: string, prefix: string, configured: { readonly configuration: object; readonly version: number } = { configuration: approvingConfiguration, version: 16 }, answer: object = lowAnswer, unconfirmed: readonly string[] = []): { readonly history: ReviewHistory; readonly id: string } => {
    const created = checkpoint.createRun({ worktree });
    const history = new ReviewHistory(checkpoint, created.id, checkpoint.append(created.id, created.lastSequence, [{ kind: 'scope.captured', version: 3, payload: { ...pullRequestScope, pullRequest: { ...pullRequestScope.pullRequest, body: null } } }]).lastSequence);
    history.add('review.configured', configured.configuration, configured.version);
    assessedToFinders(history, prefix, [], () => {
      history.launch(`${prefix}05`, 'assessor finders:assessment');
      history.finishWorker(`${prefix}05`);
      history.add('assessment.recorded', { workerId: history.id(`${prefix}05`), ...answer });
    }, 'completed');
    history.phaseV6('deduplication', () => {});
    history.phaseV6('verification', () => history.add('verification.planned', { phase: 'verification', groups: [] }));
    assessedSweep(history, prefix);
    history.phaseV6('merge-rank', () => {});
    history.phaseV6('decision', () => {});
    history.add('phase.started', { phase: 'explanation', attempt: 1 }, 8);
    history.add('worktree.checked', { phase: 'explanation', attempt: 1, moment: 'start', drifted: false, head: null, files: [], strays: [] }, 9);
    history.launch(`${prefix}40`, 'writer explanation:explanation');
    history.finishWorker(`${prefix}40`);
    const writing = {
      ...writtenAnswer,
      conditions: [],
      summary: 'The review found nothing to fix and nothing to ask.',
      areas: [],
      findings: [],
      left: [],
      notExamined: 'Every review pass ran.',
      risk: { text: 'A program that reads the result of changed() can meet an empty result where it met an error before, and no such program stores it.', unconfirmed },
    };
    history.add('explanation.recorded', { workerId: history.id(`${prefix}40`), answer: checkpoint.evidence.put(`${JSON.stringify(writing)}\n`), dropped: [], unexplained: [] }, 5);
    history.add('phase.finished', { phase: 'explanation', attempt: 1, outcome: 'completed', blocker: null }, 9);
    history.phaseV6('report', () => {
      history.add('report.written', {
        report: checkpoint.evidence.put('# Deep review report\n\nfixture report of a run of a pull request that records the policy of its review\n'),
        statistics: { phases: [...reviewVocabularyV11.phases.slice(0, reviewVocabularyV11.phases.indexOf('explanation') + 1), 'report' as const].map((phase) => ({ phase, ...documentedSpend(({ survey: 1, triage: 1, finders: 10, sweep: 1, explanation: 1 } as Partial<Record<Phase, number>>)[phase] ?? 0) })), total: documentedSpend(14), budgetApplied: true },
        patches: [],
      }, 8);
    });
    return { history, id: created.id };
  };
  const approvalPublication = (id: string, serial: number, event: 'APPROVE' | 'COMMENT', conditions: Record<string, unknown>, reasons: readonly string[], policy = 'clean') => ({
    marker: `deep-review publication ${id} ${String(serial)}`,
    target: { host: 'github.com', owner: 'fixture', repository: 'changed', number: 42 },
    commit: fixScope.head,
    payload: checkpoint.evidence.put(`{"commit_id":"${fixScope.head}","event":"${event}","body":"serial ${String(serial)}","comments":[]}\n`),
    places: [],
    secrets: 0,
    event,
    approval: { policy, layer: 'repository', author: 'fixture-author', conditions, reasons },
  });
  const approved = approvingRun('/fixture/approved', '21');
  approved.history.add('publish.prepared', approvalPublication(approved.id, 1, 'APPROVE', approvalCondition, []), 2);
  approved.history.add('publish.posted', {
    marker: `deep-review publication ${approved.id} 1`,
    review: { id: 2_400_000_101, url: 'https://github.com/fixture/changed/pull/42#pullrequestreview-2400000101' },
    comments: [],
    state: 'APPROVED',
    account: 'fixture-review-bot[bot]',
  }, 2);
  const refusedApproval = approvingRun('/fixture/approval-refused', '22');
  refusedApproval.history.add('publish.prepared', approvalPublication(refusedApproval.id, 1, 'APPROVE', approvalCondition, []), 2);
  refusedApproval.history.add('publish.dropped', { marker: `deep-review publication ${refusedApproval.id} 1`, reason: 'refused', status: 422, message: 'Unprocessable Entity: Can not approve your own pull request' });
  refusedApproval.history.add('publish.prepared', approvalPublication(refusedApproval.id, 2, 'COMMENT', { ...approvalCondition, refusal: { holds: false }, account: null, author: null }, ['github-refused']), 2);
  refusedApproval.history.add('publish.posted', {
    marker: `deep-review publication ${refusedApproval.id} 2`,
    review: { id: 2_400_000_102, url: 'https://github.com/fixture/changed/pull/42#pullrequestreview-2400000102' },
    comments: [],
    state: 'COMMENTED',
    account: 'fixture-author',
  }, 2);
  // A read-only run whose decider records the origin of each finding (R1,
  // R7, R8 of the origin of a finding): configured at version 14 as the
  // graded run is, with three findings of the triage decided at version 3
  // of the decisions, one for each value of the origin. SCAN-1 is
  // `introduced` and fixed, SCAN-2 is `worsened` and asked, and SCAN-3 is
  // `existing`, left as outside the change and on a line the change
  // added. A person records two origins of SCAN-3 after the report, the
  // second in place of the first.
  const originRun = unexplainedRun('/fixture/origins');
  assessedToFinders(originRun, '23', ['SCAN-1', 'SCAN-2', 'SCAN-3'].map((id, at) => originRun.candidate(id, 'SCAN', at + 1)), assessorAnswers(originRun, '2305'), 'completed');
  originRun.phaseV6('deduplication', () => {
    originRun.launch('2320', 'deduplication deduplication:deduplication');
    originRun.finishWorker('2320');
    originRun.add('deduplication.recorded', { phase: 'deduplication', workerId: originRun.id('2320'), groups: [] });
  });
  originRun.phaseV6('verification', () => {
    originRun.add('verification.planned', { phase: 'verification', groups: [{ id: 'g1', candidateIds: ['SCAN-1', 'SCAN-2', 'SCAN-3'] }] });
    originRun.launch('2321', 'verifier verification:g1');
    originRun.finishWorker('2321');
    originRun.add('verdicts.recorded', { phase: 'verification', groupId: 'g1', workerId: originRun.id('2321'), verdicts: [
      { id: 'SCAN-1', verdict: 'CONFIRMED', evidence: 'line 1 dereferences the null an empty input gives', basis: 'traced', runs: [] },
      { id: 'SCAN-2', verdict: 'CONFIRMED', evidence: 'line 2 divides by the count, which a new caller passes as 0', basis: 'traced', runs: [] },
      { id: 'SCAN-3', verdict: 'PLAUSIBLE', evidence: 'line 3 logs the raw value, as it did before the change', basis: 'read', runs: [] },
    ] }, 2);
  });
  assessedSweep(originRun, '23');
  originRun.phaseV6('merge-rank', () => {
    originRun.launch('2331', 'merge-rank merge-rank:merge-rank');
    originRun.finishWorker('2331');
    originRun.add('ranking.recorded', { workerId: originRun.id('2331'), findings: [
      { id: 'SCAN-1', members: [], severity: 'major', summary: 'changed() dereferences a null', reason: 'a crash on reachable input, which the change introduced' },
      { id: 'SCAN-2', members: [], severity: 'major', summary: 'changed() divides by a count of 0', reason: 'a crash on a count of 0, which the change makes easier to reach' },
      { id: 'SCAN-3', members: [], severity: 'minor', summary: 'changed() logs the raw value', reason: 'a value in the log, which was there before the change' },
    ] });
  });
  originRun.phaseV6('decision', () => {
    originRun.launch('2332', 'decider decision:decision');
    originRun.finishWorker('2332');
    originRun.add('decisions.recorded', { workerId: originRun.id('2332'), decisions: [
      { id: 'SCAN-1', decision: 'fix', grounds: 'an empty input reaches the dereference', fix: { approach: 'guard the null in changed() before it is read', rejected: [] }, leave: null, ask: null, departure: null, settled: [], origin: { value: 'introduced', basis: 'The change adds the read at src/changed.ts:1, and no path of the base reads the null.' } },
      { id: 'SCAN-2', decision: 'ask', grounds: 'nothing states what a count of 0 means', fix: null, leave: null, ask: {
        question: 'What should changed() do with a count of 0?',
        options: [
          { option: 'return an empty result', cost: 'a caller that passes 0 by mistake sees no error', rule: 'a count of 0 gives an empty result', edits: true },
          { option: 'throw an error', cost: 'each caller must check the count', rule: 'a count of 0 is an error', edits: true },
        ],
        recommended: 0,
        applied: 0,
        searched: ['the change\'s commit message', 'src/changed.ts'],
      }, departure: null, settled: [], origin: { value: 'worsened', basis: 'The base divides by the count at abc1234:src/changed.ts:2 for a caller that passes 0, and the change adds a second such caller; introduced does not fit, since the base reaches the failure.' } },
      { id: 'SCAN-3', decision: 'leave', grounds: 'the fix would edit only a line the change does not touch', fix: null, leave: { reason: 'outside-change-not-regression', supersededBy: null }, ask: null, departure: null, settled: [], origin: { value: 'existing', basis: 'src/changed.ts:3 logs the raw value at the base too.' } },
    ], addedLines: ['SCAN-3'] }, 3);
  });
  originRun.phaseV6('report', () => {
    originRun.add('report.written', {
      report: checkpoint.evidence.put('# Deep review report\n\nfixture report of a run whose decider records the origin of each finding\n'),
      statistics: { phases: [...reviewVocabularyV4.phases.slice(0, reviewVocabularyV4.phases.indexOf('decision') + 1), 'report' as const].map((phase) => ({ phase, ...documentedSpend(({ survey: 1, triage: 1, finders: 10, deduplication: 1, verification: 1, sweep: 1, 'merge-rank': 1, decision: 1 } as Partial<Record<Phase, number>>)[phase] ?? 0) })), total: documentedSpend(17), budgetApplied: true },
      patches: [],
    }, 5);
  });
  originRun.add('origin.judged', { id: 'SCAN-3', value: 'worsened', note: null });
  originRun.add('origin.judged', { id: 'SCAN-3', value: 'introduced', note: 'the new caller of changed() reaches the log' });
  // Three runs that record the 3 settings of the response to an `existing`
  // finding (R5, R10, R15, R21, R22, R23 of what a review asks), each with
  // the example of the requirements: `act` for critical, `follow-up` for
  // major and `leave` for minor, set by the repository's file. The first
  // two are read-only runs of the pull request at version 18. In the first,
  // the decider says the change introduced SCAN-1, and a person records
  // after the report that it was there before. The second carries that
  // judgment before its decider starts; the decider matches SCAN-1 to it,
  // so the setting lists SCAN-1 for a later change, and the review is
  // posted as an approval at version 3 of the publication, which names
  // SCAN-1 among the findings a setting leaves. The run is then continued
  // into its fix pass, whose plan holds SCAN-1, and it stops there. The
  // third is a fix run of no pull request at version 17: its plan holds
  // SCAN-1, an `existing` major finding, and gives SCAN-2, which the change
  // introduced, to a fixer. It stops after its fixes.
  const responseSettings = (settings: { readonly values: object; readonly layers: object }) => ({
    ...settings,
    files: [{ layer: 'repository', path: '.deep-review/config.toml', sha256: '9'.repeat(64), commit: fixScope.base }],
    repository: { state: 'read', commit: fixScope.base, edited: false },
    values: { ...settings.values, 'findings.existing.critical': 'act', 'findings.existing.major': 'follow-up', 'findings.existing.minor': 'leave' },
    layers: { ...settings.layers, 'findings.existing.critical': 'repository', 'findings.existing.major': 'repository', 'findings.existing.minor': 'repository' },
  });
  const respondingConfiguration = { ...approvingConfiguration, settings: responseSettings(approvingConfiguration.settings) };
  const scanFix = { id: 'SCAN-1', decision: 'fix', grounds: 'an empty input reaches the dereference', fix: { approach: 'guard the null in changed() before it is read', rejected: [] }, leave: null, ask: null, departure: null, settled: [], origin: { value: 'introduced', basis: 'The change adds the read at src/changed.ts:1, and no path of the base reads the null.' } };
  const scanRanked = { id: 'SCAN-1', members: [], severity: 'major', summary: 'changed() dereferences a null', reason: 'a crash on reachable input' };
  /**
   * A read-only run of the pull request at version 18 with one finding,
   * SCAN-1, to its report; `decide` records its decision phase\'s events
   * after the decider\'s launch. A run of the related repositories gives
   * `related`: its configuration at version 20, what `relate` records
   * between the survey and the triage, and its report, which `report`
   * records in place of the one here.
   */
  const respondingRun = (worktree: string, prefix: string, decide: (history: ReviewHistory) => void, related: { readonly configuration: object; readonly relate: (history: ReviewHistory) => void; readonly report: (history: ReviewHistory) => void } | null = null): { readonly history: ReviewHistory; readonly id: string } => {
    const created = checkpoint.createRun({ worktree });
    const history = new ReviewHistory(checkpoint, created.id, checkpoint.append(created.id, created.lastSequence, [{ kind: 'scope.captured', version: 3, payload: { ...pullRequestScope, pullRequest: { ...pullRequestScope.pullRequest, body: null } } }]).lastSequence);
    if (related === null) history.add('review.configured', respondingConfiguration, 18);
    else history.add('review.configured', related.configuration, 20);
    assessedToFinders(history, prefix, [history.candidate('SCAN-1', 'SCAN', 1)], () => {
      history.launch(`${prefix}05`, 'assessor finders:assessment');
      history.finishWorker(`${prefix}05`);
      history.add('assessment.recorded', { workerId: history.id(`${prefix}05`), ...lowAnswer });
    }, 'completed', () => related?.relate(history));
    history.phaseV6('deduplication', () => {});
    history.phaseV6('verification', () => {
      history.add('verification.planned', { phase: 'verification', groups: [{ id: 'g1', candidateIds: ['SCAN-1'] }] });
      history.launch(`${prefix}21`, 'verifier verification:g1');
      history.finishWorker(`${prefix}21`);
      history.add('verdicts.recorded', { phase: 'verification', groupId: 'g1', workerId: history.id(`${prefix}21`), verdicts: [
        { id: 'SCAN-1', verdict: 'CONFIRMED', evidence: 'line 1 dereferences the null an empty input gives', basis: 'traced', runs: [], unconfirmed: null, authorChoice: null },
      ] }, 3);
    });
    assessedSweep(history, prefix);
    history.phaseV6('merge-rank', () => {
      history.launch(`${prefix}31`, 'merge-rank merge-rank:merge-rank');
      history.finishWorker(`${prefix}31`);
      history.add('ranking.recorded', { workerId: history.id(`${prefix}31`), findings: [scanRanked] });
    });
    history.phaseV6('decision', () => {
      history.launch(`${prefix}32`, 'decider decision:decision');
      history.finishWorker(`${prefix}32`);
      decide(history);
    });
    history.add('phase.started', { phase: 'explanation', attempt: 1 }, 8);
    history.add('worktree.checked', { phase: 'explanation', attempt: 1, moment: 'start', drifted: false, head: null, files: [], strays: [] }, 9);
    history.launch(`${prefix}40`, 'writer explanation:explanation');
    history.finishWorker(`${prefix}40`);
    history.add('explanation.recorded', { workerId: history.id(`${prefix}40`), answer: checkpoint.evidence.put(`${JSON.stringify(assessedWriting)}\n`), dropped: [], unexplained: [] }, 5);
    history.add('phase.finished', { phase: 'explanation', attempt: 1, outcome: 'completed', blocker: null }, 9);
    if (related !== null) {
      related.report(history);
      return { history, id: created.id };
    }
    history.phaseV6('report', () => {
      history.add('report.written', {
        report: checkpoint.evidence.put('# Deep review report\n\nfixture report of a run of a pull request that records the 3 settings of the response\n'),
        statistics: { phases: [...reviewVocabularyV11.phases.slice(0, reviewVocabularyV11.phases.indexOf('explanation') + 1), 'report' as const].map((phase) => ({ phase, ...documentedSpend(({ survey: 1, triage: 1, finders: 10, verification: 1, sweep: 1, 'merge-rank': 1, decision: 1, explanation: 1 } as Partial<Record<Phase, number>>)[phase] ?? 0) })), total: documentedSpend(17), budgetApplied: true },
        patches: [],
      }, 8);
    });
    return { history, id: created.id };
  };
  const responded = respondingRun('/fixture/responded', '24', (history) => {
    history.add('decisions.recorded', { workerId: history.id('2432'), decisions: [scanFix], addedLines: [] }, 3);
  });
  responded.history.add('origin.judged', { id: 'SCAN-1', value: 'existing', note: 'the base reads the null in changed() too' });
  // The fixture's clock counts seconds past 59, so the entry gives a time the engine's clock could give, as it copies the time of the judgment.
  const judgedAt = '2026-09-26T01:00:00.000Z';
  const carriedRun = respondingRun('/fixture/carried', '25', (history) => {
    history.add('origins.carried', { entries: [{
      run: responded.id, finding: 'SCAN-1', number: 1, summary: scanRanked.summary, place: { file: 'src/changed.ts', line: 1 },
      value: 'existing', note: 'the base reads the null in changed() too', at: judgedAt, decider: scanFix.origin, follows: null,
    }] });
    history.add('decisions.recorded', { workerId: history.id('2532'), decisions: [
      { ...scanFix, match: { run: responded.id, finding: 'SCAN-1', reason: 'The earlier finding names the same read of the null at src/changed.ts:1.' } },
    ], addedLines: [] }, 4);
  });
  const leftBySetting = { finding: 'SCAN-1', setting: 'findings.existing.major', value: 'follow-up', layer: 'repository', source: 'carried' };
  carriedRun.history.add('publish.prepared', approvalPublication(carriedRun.id, 1, 'APPROVE', { ...approvalCondition, findings: { ...approvalCondition.findings, left: [leftBySetting] } }, []), 3);
  carriedRun.history.add('publish.posted', {
    marker: `deep-review publication ${carriedRun.id} 1`,
    review: { id: 2_400_000_103, url: 'https://github.com/fixture/changed/pull/42#pullrequestreview-2400000103' },
    comments: [],
    state: 'APPROVED',
    account: 'fixture-review-bot[bot]',
  }, 2);
  // The same command with --fix: the repository's file settles build and test, and --no-check drops typecheck and lint.
  carriedRun.history.add('fix.pinned', {
    checks: { timeoutMs: 1_200_000 },
    fixes: { batchSize: 4 },
    plannedChecks: [
      { kind: 'build', command: comparedChecks.build, origin: 'setting', layer: 'repository', reason: null, source: null },
      { kind: 'typecheck', command: null, origin: 'setting', layer: 'flag', reason: 'dropped by --no-check', source: null },
      { kind: 'lint', command: null, origin: 'setting', layer: 'flag', reason: 'dropped by --no-check', source: null },
      { kind: 'test', command: comparedChecks.test, origin: 'setting', layer: 'repository', reason: null, source: null },
    ],
    settings: {
      values: { 'checks.build': comparedChecks.build, 'checks.typecheck': false, 'checks.lint': false, 'checks.test': comparedChecks.test, 'tools.path': [] },
      layers: { 'checks.build': 'repository', 'checks.typecheck': 'flag', 'checks.lint': 'flag', 'checks.test': 'repository', 'checks.timeout_minutes': 'default', 'tools.path': 'default' },
      files: [{ layer: 'repository', path: '.deep-review/config.toml', sha256: '9'.repeat(64), commit: fixScope.base }],
      repository: { state: 'read', commit: fixScope.base, edited: false },
      notFollowed: [],
      ignored: [],
    },
  }, 2);
  carriedRun.history.phaseV6('baseline-checks', () => {
    carriedRun.history.checkV3('baseline-checks', 'build', comparedChecks.build, 'passed');
    carriedRun.history.checkV3('baseline-checks', 'test', comparedChecks.test, 'passed');
  });
  // The plan holds SCAN-1, which a setting leaves, and gives no finding to a fixer; the run stops there.
  carriedRun.history.startedAt('fixes', 1);
  carriedRun.history.add('fixes.planned', { routes: [{ id: 'SCAN-1', route: 'held' }], clusters: [], batches: [] });

  const respondingFixRun = checkpoint.createRun({ worktree: '/fixture/responded-fix' });
  const respondingFix = new ReviewHistory(checkpoint, respondingFixRun.id, checkpoint.append(respondingFixRun.id, respondingFixRun.lastSequence, [{ kind: 'scope.captured', version: 2, payload: { ...fixScope, request: { paths: [], exclude: [] }, excluded: { paths: [], count: 0 } } }]).lastSequence);
  respondingFix.add('review.configured', { ...documentedConfiguration, roles: [...documentedConfiguration.roles, assessorRole], settings: responseSettings(documentedConfiguration.settings) }, 17);
  respondingFix.phaseV6('survey', () => {
    respondingFix.launch('2601', 'surveyor survey:survey');
    respondingFix.finishWorker('2601');
    respondingFix.add('survey.recorded', {
      workerId: respondingFix.id('2601'),
      conventions: [],
      userRules: [],
      checks: [
        { kind: 'build', command: comparedChecks.build, basis: 'stated', source: { path: 'package.json', quote: '"build"' }, missingTool: null, reason: null },
        { kind: 'typecheck', command: null, basis: null, source: null, missingTool: null, reason: 'the project has no type checker' },
        { kind: 'lint', command: null, basis: null, source: null, missingTool: null, reason: 'the project has no linter' },
        { kind: 'test', command: comparedChecks.test, basis: 'stated', source: { path: 'package.json', quote: '"test"' }, missingTool: null, reason: null },
      ],
      note: '',
    });
    respondingFix.add('checks.planned', { checks: [
      { kind: 'build', command: comparedChecks.build, origin: 'survey', layer: null, reason: null, source: { path: 'package.json', quote: '"build"', basis: 'stated' } },
      { kind: 'typecheck', command: null, origin: 'none', layer: null, reason: 'the project has no type checker', source: null },
      { kind: 'lint', command: null, origin: 'none', layer: null, reason: 'the project has no linter', source: null },
      { kind: 'test', command: comparedChecks.test, origin: 'survey', layer: null, reason: null, source: { path: 'package.json', quote: '"test"', basis: 'stated' } },
    ] }, 3);
  });
  respondingFix.phaseV6('triage', () => {
    respondingFix.launch('2602', 'triage triage:SCAN');
    respondingFix.finishWorker('2602');
    respondingFix.add('candidates.recorded', { phase: 'triage', key: 'SCAN', workerId: respondingFix.id('2602'), candidates: [respondingFix.candidate('SCAN-1', 'SCAN', 1), respondingFix.candidate('SCAN-2', 'SCAN', 2)], leads: finderAngles.map((angle) => ({ angle, lead: null })), change: assessedChange }, 3);
  });
  respondingFix.phaseV6('finders', () => {
    respondingFix.launch('2605', 'assessor finders:assessment');
    respondingFix.finishWorker('2605');
    respondingFix.add('assessment.recorded', { workerId: respondingFix.id('2605'), ...lowAnswer });
    for (const angle of finderAngles) {
      const tag = `26${String(10 + finderAngles.indexOf(angle))}`;
      respondingFix.launch(tag, `finder-${angle} finders:${angle}`);
      respondingFix.finishWorker(tag);
      respondingFix.add('candidates.recorded', { phase: 'finders', key: angle, workerId: respondingFix.id(tag), candidates: [], leads: null, change: null }, 3);
    }
  });
  respondingFix.phaseV6('deduplication', () => {});
  respondingFix.phaseV6('verification', () => {
    respondingFix.add('verification.planned', { phase: 'verification', groups: [{ id: 'g1', candidateIds: ['SCAN-1', 'SCAN-2'] }] });
    respondingFix.launch('2621', 'verifier verification:g1');
    respondingFix.finishWorker('2621');
    respondingFix.add('verdicts.recorded', { phase: 'verification', groupId: 'g1', workerId: respondingFix.id('2621'), verdicts: [
      { id: 'SCAN-1', verdict: 'CONFIRMED', evidence: 'line 1 dereferences the null an empty input gives', basis: 'traced', runs: [] },
      { id: 'SCAN-2', verdict: 'CONFIRMED', evidence: 'line 2 divides by the count, which a new caller passes as 0', basis: 'traced', runs: [] },
    ] }, 2);
  });
  assessedSweep(respondingFix, '26');
  respondingFix.phaseV6('merge-rank', () => {
    respondingFix.launch('2631', 'merge-rank merge-rank:merge-rank');
    respondingFix.finishWorker('2631');
    respondingFix.add('ranking.recorded', { workerId: respondingFix.id('2631'), findings: [
      scanRanked,
      { id: 'SCAN-2', members: [], severity: 'minor', summary: 'changed() divides by a count of 0', reason: 'a crash on a count of 0, which the change introduced' },
    ] });
  });
  respondingFix.phaseV6('decision', () => {
    respondingFix.launch('2632', 'decider decision:decision');
    respondingFix.finishWorker('2632');
    respondingFix.add('decisions.recorded', { workerId: respondingFix.id('2632'), decisions: [
      { ...scanFix, origin: { value: 'existing', basis: 'The base reads the null at src/changed.ts:1 for an empty input too.' } },
      { id: 'SCAN-2', decision: 'fix', grounds: 'a count of 0 reaches the division', fix: { approach: 'return an empty result for a count of 0', rejected: [] }, leave: null, ask: null, departure: null, settled: [], origin: { value: 'introduced', basis: 'The change adds the division at src/changed.ts:2.' } },
    ], addedLines: [] }, 3);
  });
  respondingFix.phaseV6('baseline-checks', () => {
    respondingFix.checkV3('baseline-checks', 'build', comparedChecks.build, 'passed');
    respondingFix.checkV3('baseline-checks', 'test', comparedChecks.test, 'passed');
  });
  respondingFix.phaseV6('fixes', () => {
    // SCAN-1 is an `existing` major finding, which `follow-up` leaves, so no fixer gets it.
    respondingFix.add('fixes.planned', {
      routes: [{ id: 'SCAN-1', route: 'held' }, { id: 'SCAN-2', route: 'fixer' }],
      clusters: [{ id: 'c1', findingIds: ['SCAN-2'], files: ['src/changed.ts'] }],
      batches: [{ key: 'c1-1', cluster: 'c1', findingIds: ['SCAN-2'] }],
    });
    respondingFix.launch('2640', 'fixer fixes:c1-1');
    respondingFix.finishWorker('2640');
    respondingFix.add('fix.recorded', {
      phase: 'fixes', key: 'c1-1', workerId: respondingFix.id('2640'),
      findings: [(({ validation, ...applied }) => ({ ...applied, validation: validation.map((entry) => ({ ...entry, runs: [] })) }))(finding('SCAN-2', 'applied', ['src/changed.ts'], 'fix: Return an empty result for a count of 0'))],
      drift: [], tests: [], suite: { result: 'pass', command: comparedChecks.test, failures: '' }, violations: [], comparisons: [],
    }, 5);
    respondingFix.add('tree.revised', { phase: 'fixes', source: { kind: 'fix', key: 'c1-1', workerId: respondingFix.id('2640') }, change: { findings: ['SCAN-2'], message: message('fix: Return an empty result for a count of 0') }, files: [
      { path: 'src/changed.ts', status: 'modified', before: respondingFix.frozen('after\n'), beforeSymlink: false, symlink: false, after: respondingFix.frozen('after; // a count of 0 gives an empty result\n') },
    ] }, 2);
    respondingFix.add('fixes.replanned', { blocked: [], clusters: [], batches: [] });
  }, 'completed', { end: true });
  // Four runs that read related repositories (R15 of a review that reads
  // related repositories), since the check accepts at most 5 entries in one
  // run. The first is a read-only run of the pull request at version 20 to
  // its report: its namer fails once and is lost once, and the third
  // answers with 5 accepted entries and one entry of each cause of the
  // check; the commits come from the text, a remote and a local clone, and
  // the report checks 2 citations. The second has 5 accepted entries and
  // one entry of each cause of the step that finds the commits. The third,
  // a fix run of no pull request at version 19, records that the namer
  // failed. The fourth has one related tree, which the next invocation
  // loses before the triage.
  const permitted = ['git.example.com/shop/billing-db', 'git.example.com/shop/*', 'github.com/fixture/**'];
  const namerRole = { role: 'namer', model: 'opus', effort: 'medium', budgetUsd: 8, timeoutMs: 600_000 };
  const withRelatedSettings = <T extends { readonly roles: readonly object[]; readonly settings: { readonly values: object; readonly layers: object } }>(configuration: T, clones: readonly string[]) => ({
    ...configuration,
    roles: [...configuration.roles, namerRole],
    settings: {
      ...configuration.settings,
      values: { ...configuration.settings.values, 'related.repositories': permitted, 'related.clones': clones },
      layers: { ...configuration.settings.layers, 'related.repositories': 'repository', 'related.clones': clones.length === 0 ? 'default' : 'operator' },
    },
  });
  const guidelines = ['docs/policies', 'docs/missing'];
  const withContext = <T extends { settings: { values: object; layers: object } }>(configuration: T) => ({
    ...configuration, settings: {
      ...configuration.settings,
      values: { ...configuration.settings.values, 'related.context': guidelines },
      layers: { ...configuration.settings.layers, 'related.context': 'operator' },
    },
  });
  const relatedReadConfiguration = withRelatedSettings(respondingConfiguration, ['/fixture/clones']);
  /** The phase `related` at `attempt`, at versions 9 and 10 of the kinds that name it, with `body` after its start, and its finish unless the engine exited first (null). */
  const relatedPhase = (history: ReviewHistory, attempt: number, body: () => void, outcome: 'completed' | 'degraded' | null = 'completed'): void => {
    history.add('phase.started', { phase: 'related', attempt }, 9);
    history.add('worktree.checked', { phase: 'related', attempt, moment: 'start', drifted: false, head: null, files: [], strays: [] }, 10);
    body();
    if (outcome !== null) history.add('phase.finished', { phase: 'related', attempt, outcome, blocker: null }, 10);
  };
  const entry = (repository: string, revision: { kind: string; name: string } | null, source: object, state = 'accepted', found: object | null = null) => ({
    repository, revision, reason: `A reviewer of the change reads the code of ${repository} that the change ports or calls.`, source, state, found,
  });
  const commitSource = (quote: string) => ({ kind: 'commit', commit: fixScope.head, quote });
  const pullSource = (quote: string) => ({ kind: 'pull-request', quote });
  const fileSource = (quote: string) => ({ kind: 'file', path: 'README.md', quote });
  const accepted = [
    entry('git.example.com/shop/billing-db', { kind: 'tag', name: 'v2.3.0' }, commitSource('Port close_month from shop/billing-db v2.3.0')),
    entry('github.com/fixture/client', { kind: 'branch', name: 'main' }, pullSource('the client in fixture/client calls changed()')),
    entry('github.com/fixture/schema', { kind: 'commit', name: '5'.repeat(40) }, pullSource(`Depends-On: fixture/schema ${'5'.repeat(40)}`)),
    entry('git.example.com/shop/api', null, fileSource('The API lives in shop/api.'), 'accepted', { base: true, change: true }),
    entry('github.com/fixture/tools', { kind: 'pull-request', name: '17' }, commitSource('Needs fixture/tools#17')),
  ];
  const time = (second: number): string => `2026-09-27T02:00:${String(second).padStart(2, '0')}.000Z`;
  respondingRun('/fixture/related', '27', (history) => {
    history.add('decisions.recorded', { workerId: history.id('2732'), decisions: [scanFix], addedLines: [] }, 3);
  }, {
    configuration: relatedReadConfiguration,
    relate: (history) => {
      relatedPhase(history, 1, () => {
        history.launch('2750', 'namer related:related');
        history.finishWorker('2750');
        history.add('attempt.failed', { phase: 'related', key: 'related', workerId: history.id('2750'), reason: 'the answer does not match the output schema', fault: 'unit' }, 10);
        history.launch('2751', 'namer related:related');
        history.add('worker.lost', { workerId: history.id('2751'), phase: 'related', key: 'related', reason: 'the engine exited while the worker ran' }, 8);
      }, null);
      relatedPhase(history, 2, () => {
        history.launch('2752', 'namer related:related');
        history.finishWorker('2752');
        history.add('related.named', {
          workerId: history.id('2752'),
          entries: [
            ...accepted,
            entry('https://github.com/fixture/other', null, pullSource('see https://github.com/fixture/other'), 'malformed'),
            entry('github.com/fixture/ghost', null, commitSource('Ports the parser of fixture/ghost'), 'no-source'),
            entry('gitlab.com/other/lib', { kind: 'tag', name: 'v1.0.0' }, pullSource('Port the parser from other/lib v1.0.0'), 'outside-list'),
            entry('git.example.com/shop/ledger', null, pullSource('the ledger in shop/ledger reads the same table'), 'needs-exact'),
            entry('git.example.com/shop/billing-db', { kind: 'tag', name: 'v2.3.0' }, commitSource('Port close_month from shop/billing-db v2.3.0'), 'duplicate'),
            entry('github.com/fixture/extra', null, pullSource('fixture/extra uses the same format'), 'limit'),
          ],
          note: 'The description also names "the billing service", which no text turns into an identity.',
        });
        history.add('related.resolved', {
          entries: [
            { place: 1, commit: '1'.repeat(40), by: 'remote', cause: null, detail: null },
            { place: 2, commit: '2'.repeat(40), by: 'remote', cause: null, detail: null },
            { place: 3, commit: '5'.repeat(40), by: 'text', cause: null, detail: null },
            { place: 4, commit: '4'.repeat(40), by: 'local', cause: null, detail: null },
            { place: 5, commit: '6'.repeat(40), by: 'remote', cause: null, detail: null },
          ],
          fetches: [
            { place: 1, from: 'remote', startedAt: time(1), endedAt: time(2) },
            { place: 2, from: 'remote', startedAt: time(2), endedAt: time(3) },
            { place: 3, from: 'remote', startedAt: time(3), endedAt: time(4) },
            { place: 4, from: 'local', startedAt: time(4), endedAt: time(5) },
            { place: 5, from: 'remote', startedAt: time(5), endedAt: time(6) },
          ],
        });
      });
    },
    report: (history) => {
      history.phaseV6('report', () => {
        history.add('related.cited', { citations: [
          { text: `git.example.com/shop/billing-db@1111111:sql/close_month.sql:12`, repository: 'git.example.com/shop/billing-db', commit: '1111111', path: 'sql/close_month.sql', line: 12, place: { kind: 'finding', id: 'SCAN-1' }, result: 'found' },
          { text: `github.com/fixture/client@2222222:src/missing.ts:3`, repository: 'github.com/fixture/client', commit: '2222222', path: 'src/missing.ts', line: 3, place: { kind: 'decision', id: 'SCAN-1' }, result: 'no-file' },
        ] });
        history.add('report.written', {
          report: checkpoint.evidence.put('# Deep review report\n\nfixture report of a run of a pull request that read 5 related repositories\n'),
          statistics: { phases: [...reviewVocabularyV19.phases.slice(0, reviewVocabularyV19.phases.indexOf('explanation') + 1), 'report' as const].map((phase) => ({ phase, ...documentedSpend(({ survey: 1, related: 3, triage: 1, finders: 10, verification: 1, sweep: 1, 'merge-rank': 1, decision: 1, explanation: 1 } as Partial<Record<Phase, number>>)[phase] ?? 0) })), total: documentedSpend(20), budgetApplied: true },
          patches: [],
        }, 9);
      });
    },
  });
  /** A read-only pull request run configured at version 20, or as `configured` says. Each worker through the related phase uses the given prefix. */
  const relatedOnly = (worktree: string, prefix: string, relate: (history: ReviewHistory) => void, configured: { readonly configuration: object; readonly version: number } = { configuration: relatedReadConfiguration, version: 20 }): ReviewHistory => {
    const created = checkpoint.createRun({ worktree });
    const history = new ReviewHistory(checkpoint, created.id, checkpoint.append(created.id, created.lastSequence, [{ kind: 'scope.captured', version: 3, payload: { ...pullRequestScope, pullRequest: { ...pullRequestScope.pullRequest, body: null } } }]).lastSequence);
    history.add('review.configured', configured.configuration, configured.version);
    history.phaseV6('survey', () => {
      history.launch(`${prefix}01`, 'surveyor survey:survey');
      history.finishWorker(`${prefix}01`);
      history.add('survey.recorded', { workerId: history.id(`${prefix}01`), conventions: [], userRules: [], checks: null, note: '' });
    });
    relate(history);
    return history;
  };
  relatedOnly('/fixture/related-unresolved', '28', (history) => {
    relatedPhase(history, 1, () => {
      history.launch('2840', 'namer related:related');
      history.finishWorker('2840');
      history.add('related.named', { workerId: history.id('2840'), entries: accepted, note: '' });
      history.add('related.resolved', {
        entries: [
          { place: 1, commit: null, by: null, cause: 'not-found', detail: 'the remote has no tag v2.3.0' },
          { place: 2, commit: null, by: null, cause: 'unreachable', detail: 'fatal: could not read Username for https://github.com' },
          { place: 3, commit: null, by: null, cause: 'unresolved', detail: 'no ref of the remote contains the commit, and the remote does not give it by its name' },
          { place: 4, commit: null, by: null, cause: 'timeout', detail: 'git fetch ran past 300 seconds' },
          { place: 5, commit: '6'.repeat(40), by: 'remote', cause: 'checkout', detail: 'a path of the tree is too long for this file system' },
        ],
        fetches: [{ place: 5, from: 'remote', startedAt: time(1), endedAt: time(2) }],
      });
    });
  });
  /** The survey of a fix run of no pull request, with its 4 checks planned from the answer, whose worker is `workerKey`. */
  const surveyedFixRun = (history: ReviewHistory, workerKey: string): void => {
    history.phaseV6('survey', () => {
      history.launch(workerKey, 'surveyor survey:survey');
      history.finishWorker(workerKey);
      history.add('survey.recorded', {
        workerId: history.id(workerKey),
        conventions: [],
        userRules: [],
        checks: [
          { kind: 'build', command: comparedChecks.build, basis: 'stated', source: { path: 'package.json', quote: '"build"' }, missingTool: null, reason: null },
          { kind: 'typecheck', command: null, basis: null, source: null, missingTool: null, reason: 'the project has no type checker' },
          { kind: 'lint', command: null, basis: null, source: null, missingTool: null, reason: 'the project has no linter' },
          { kind: 'test', command: comparedChecks.test, basis: 'stated', source: { path: 'package.json', quote: '"test"' }, missingTool: null, reason: null },
        ],
        note: '',
      });
      history.add('checks.planned', { checks: [
        { kind: 'build', command: comparedChecks.build, origin: 'survey', layer: null, reason: null, source: { path: 'package.json', quote: '"build"', basis: 'stated' } },
        { kind: 'typecheck', command: null, origin: 'none', layer: null, reason: 'the project has no type checker', source: null },
        { kind: 'lint', command: null, origin: 'none', layer: null, reason: 'the project has no linter', source: null },
        { kind: 'test', command: comparedChecks.test, origin: 'survey', layer: null, reason: null, source: { path: 'package.json', quote: '"test"', basis: 'stated' } },
      ] }, 3);
    });
  };
  const failedRun = checkpoint.createRun({ worktree: '/fixture/related-failed' });
  const failed = new ReviewHistory(checkpoint, failedRun.id, checkpoint.append(failedRun.id, failedRun.lastSequence, [{ kind: 'scope.captured', version: 2, payload: { ...fixScope, request: { paths: [], exclude: [] }, excluded: { paths: [], count: 0 } } }]).lastSequence);
  failed.add('review.configured', withRelatedSettings({ ...documentedConfiguration, roles: [...documentedConfiguration.roles, assessorRole], settings: responseSettings(documentedConfiguration.settings) }, []), 19);
  surveyedFixRun(failed, '2901');
  relatedPhase(failed, 1, () => {
    for (const tag of ['2940', '2941']) {
      failed.launch(tag, 'namer related:related');
      failed.finishWorker(tag, 'failed');
      failed.add('attempt.failed', { phase: 'related', key: 'related', workerId: failed.id(tag), reason: 'failed: The answer does not match the output schema', fault: 'unit' }, 10);
    }
    failed.add('related.failed', { reason: 'failed: The answer does not match the output schema' });
  }, 'degraded');
  const lost = relatedOnly('/fixture/related-lost', '30', (history) => {
    relatedPhase(history, 1, () => {
      history.launch('3040', 'namer related:related');
      history.finishWorker('3040');
      history.add('related.named', { workerId: history.id('3040'), entries: [accepted[0]!], note: '' });
      history.add('related.resolved', { entries: [{ place: 1, commit: '1'.repeat(40), by: 'remote', cause: null, detail: null }], fetches: [{ place: 1, from: 'remote', startedAt: time(1), endedAt: time(2) }] });
    });
  });
  // A later invocation finds no tree and cannot make it again, so it records the loss before the triage's worker starts (R17).
  lost.startedAt('triage', 1);
  lost.add('related.lost', { phase: 'triage', entries: [{ place: 1, detail: 'the store has no commit 1111111, and git fetch could not read the remote' }] });
  const configured = checkpoint.createRun({ worktree: '/fixture/context-fix' });
  const captured = checkpoint.append(configured.id, configured.lastSequence, [{ kind: 'scope.captured', version: 2, payload: { ...fixScope, request: { paths: [], exclude: [] }, excluded: { paths: [], count: 0 } } }]);
  new ReviewHistory(checkpoint, configured.id, captured.lastSequence).add('review.configured', withContext(withRelatedSettings({ ...documentedConfiguration, roles: [...documentedConfiguration.roles, assessorRole], settings: responseSettings(documentedConfiguration.settings) }, [])), 21);
  relatedOnly('/fixture/context', '31', (history) => {
    relatedPhase(history, 1, () => {
      const quote = 'The original is in git.example.com/shop/billing-db.';
      history.add('related.context', { position: 1, repository: guidelines[0], startedAt: time(1), endedAt: time(2), commit: 'a'.repeat(40), by: 'remote', from: 'local', documents: [{ path: 'rules/db.md', blob: checkpoint.evidence.put(quote) }], cause: null, detail: null });
      history.add('related.context', { position: 2, repository: guidelines[1], startedAt: time(3), endedAt: time(4), commit: null, by: null, from: null, documents: [], cause: 'unresolved', detail: 'No default HEAD' });
      history.launch('3140', 'namer related:related');
      history.finishWorker('3140');
      history.add('related.named', { workerId: history.id('3140'), entries: [entry(permitted[0]!, null, { kind: 'context', document: 'C1D1', quote })], note: '' }, 2);
      history.add('related.resolved', { entries: [{ place: 1, commit: '1'.repeat(40), by: 'remote', cause: null, detail: null }], fetches: [] });
    });
  }, { configuration: withContext(relatedReadConfiguration), version: 22 });
  // A read-only run of the pull request configured at version 23 (R1 to
  // R3, TD4, TD7 of a policy that approves with any worst case), its
  // settings at version 10 of the record with minor-ok-any-worst-case set
  // by the repository's file, the related repositories and the context
  // repositories at their defaults. Its assessment is `medium` at worst
  // `high`, with one fact not confirmed, and it is posted as an approval at
  // version 4 of `publish.prepared`, whose condition on the worst case
  // gives the limit `high`.
  const anyWorstCaseConfiguration = {
    ...respondingConfiguration,
    settings: {
      ...respondingConfiguration.settings,
      values: { ...respondingConfiguration.settings.values, 'review.approval': 'minor-ok-any-worst-case', 'related.repositories': [], 'related.clones': [], 'related.context': [] },
      layers: { ...respondingConfiguration.settings.layers, 'related.repositories': 'default', 'related.clones': 'default', 'related.context': 'default' },
    },
  };
  const anyWorstCase = approvingRun('/fixture/any-worst-case', '32', { configuration: anyWorstCaseConfiguration, version: 23 }, assessedAnswer, ['Nobody could see here whether a program outside this repository uses changed().']);
  anyWorstCase.history.add('publish.prepared', approvalPublication(anyWorstCase.id, 1, 'APPROVE', {
    ...approvalCondition,
    findings: { ...approvalCondition.findings, left: [] },
    grade: { holds: true, grade: 'medium', limit: 'medium' },
    'worst-case': { holds: true, worstCase: 'high', limit: 'high' },
  }, [], 'minor-ok-any-worst-case'), 4);
  anyWorstCase.history.add('publish.posted', {
    marker: `deep-review publication ${anyWorstCase.id} 1`,
    review: { id: 2_400_000_104, url: 'https://github.com/fixture/changed/pull/42#pullrequestreview-2400000104' },
    comments: [],
    state: 'APPROVED',
    account: 'fixture-review-bot[bot]',
  }, 2);
  // A read-only run of the pull request configured at version 24 (R1, R2,
  // R10, R16, TD5 of the minor findings in the posted review), its
  // settings at version 11 of the record: the repository's file sets
  // publish.minor.all to listed and publish.minor.fix to counted, so the
  // questions take listed from the general setting. Of its 4 findings,
  // SCAN-4 is a major fix, SCAN-1 a minor fix with the verdict CONFIRMED,
  // SCAN-2 a minor fix with the verdict PLAUSIBLE, and SCAN-3 a minor
  // question. Its publication at version 5 puts SCAN-4 on a line, leaves
  // SCAN-1 out of the review and lists SCAN-2 and SCAN-3; the review is a
  // comment, and its one line comment is the comment of SCAN-4.
  const minorConfiguration = {
    ...anyWorstCaseConfiguration,
    settings: {
      ...anyWorstCaseConfiguration.settings,
      values: { ...anyWorstCaseConfiguration.settings.values, 'review.approval': 'clean', 'publish.minor.all': 'listed', 'publish.minor.fix': 'counted', 'publish.minor.ask': 'listed' },
      layers: { ...anyWorstCaseConfiguration.settings.layers, 'publish.minor.all': 'repository', 'publish.minor.fix': 'repository', 'publish.minor.ask': 'repository' },
    },
  };
  const minorOrigin = { value: 'introduced', basis: 'The change adds the line, and the base has no such line.' };
  /** What one run of the settings of the minor findings records beside its configuration: its verdicts, in the order of its candidates, its findings and decisions, the writer's answer as the evidence store freezes it with the rest of its record, the findings the approval waits for, and the places of its publication. */
  interface MinorContent {
    readonly verdicts: readonly { readonly id: string; readonly [field: string]: unknown }[];
    readonly findings: readonly object[];
    readonly decisions: readonly object[];
    readonly answer: object;
    readonly explained: { readonly dropped: readonly object[]; readonly unexplained: readonly string[]; readonly language?: readonly object[] };
    readonly explanationVersion: number;
    readonly asked: readonly string[];
    readonly places: readonly { readonly finding: string; readonly place: string; readonly reason: string }[];
  }
  const minorContent: MinorContent = {
    verdicts: [
      { id: 'SCAN-1', verdict: 'CONFIRMED', evidence: 'line 1 names the input "s", which says nothing', basis: 'read', runs: [], unconfirmed: null, authorChoice: null },
      { id: 'SCAN-2', verdict: 'PLAUSIBLE', evidence: 'line 2 logs the raw value', basis: 'read', runs: [], unconfirmed: { kind: 'fact', text: 'whether the log reaches a person outside the team is not settled here' }, authorChoice: null },
      { id: 'SCAN-3', verdict: 'CONFIRMED', evidence: 'line 3 and line 4 parse the input the same way', basis: 'read', runs: [], unconfirmed: null, authorChoice: null },
      { id: 'SCAN-4', verdict: 'CONFIRMED', evidence: 'line 4 dereferences the null an empty input gives', basis: 'traced', runs: [], unconfirmed: null, authorChoice: null },
    ],
    findings: [
      { id: 'SCAN-4', members: [], severity: 'major', summary: 'changed() dereferences a null', reason: 'a crash on reachable input' },
      { id: 'SCAN-1', members: [], severity: 'minor', summary: 'the input of changed() has a name that says nothing', reason: 'a name a reader must guess' },
      { id: 'SCAN-2', members: [], severity: 'minor', summary: 'changed() logs the raw value', reason: 'a value in the log' },
      { id: 'SCAN-3', members: [], severity: 'minor', summary: 'the same parsing is written twice', reason: 'one change in two places' },
    ],
    decisions: [
      { id: 'SCAN-4', decision: 'fix', grounds: 'an empty input reaches the dereference', fix: { approach: 'guard the null in changed() before it is read', rejected: [] }, leave: null, ask: null, departure: null, settled: [], origin: minorOrigin },
      { id: 'SCAN-1', decision: 'fix', grounds: 'the name says nothing of the input', fix: { approach: 'rename the input to text', rejected: [] }, leave: null, ask: null, departure: null, settled: [], origin: minorOrigin },
      { id: 'SCAN-2', decision: 'fix', grounds: 'the log can hold a value a person must not read', fix: { approach: 'log the length of the value in place of the value', rejected: [] }, leave: null, ask: null, departure: null, settled: [], origin: minorOrigin },
      { id: 'SCAN-3', decision: 'ask', grounds: 'nothing states whether a helper is wanted', fix: null, leave: null, ask: {
        question: 'Should the parsing move to one private helper?',
        options: [
          { option: 'keep the two copies', cost: 'a change to the parsing must be made twice', rule: 'short code stays where it is used', edits: false },
          { option: 'extract a private helper', cost: 'one more function to read', rule: 'shared code moves to a private helper', edits: true },
        ],
        recommended: 1,
        applied: 0,
        searched: ['the change\'s commit message', 'src/changed.ts'],
      }, departure: null, settled: [], origin: minorOrigin },
    ],
    answer: { ...assessedWriting, summary: 'The review found a crash on an empty input and 3 minor findings.' },
    explained: { dropped: [], unexplained: ['SCAN-2', 'SCAN-3', 'SCAN-4'] },
    explanationVersion: 5,
    asked: ['SCAN-4', 'SCAN-1', 'SCAN-2', 'SCAN-3'],
    places: [
      { finding: 'SCAN-4', place: 'line', reason: 'on-the-diff' },
      { finding: 'SCAN-1', place: 'not-in-the-review', reason: 'on-the-diff' },
      { finding: 'SCAN-2', place: 'minor-list', reason: 'on-the-diff' },
      { finding: 'SCAN-3', place: 'minor-list', reason: 'on-the-diff' },
    ],
  };
  /** What a run with the valuer records beside the rest: its phase `related`, what the unit of the valuer gives after the writer's answer, with the outcome of their phase, what the report's phase records before the report, and the values a person records after it. */
  interface ValuedContent {
    readonly relate: (history: ReviewHistory) => void;
    readonly value: (history: ReviewHistory) => void;
    readonly outcome: 'completed' | 'degraded';
    readonly cite: (history: ReviewHistory) => void;
    readonly judge: (history: ReviewHistory) => void;
  }
  const minorReview = (worktree: string, prefix: string, configuration: object, version: number, prepared: { readonly version: number; readonly fields: object }, review: number, content: MinorContent = minorContent, valued: ValuedContent | null = null): void => {
    const minorCreated = checkpoint.createRun({ worktree });
    const minorRun = new ReviewHistory(checkpoint, minorCreated.id, checkpoint.append(minorCreated.id, minorCreated.lastSequence, [{ kind: 'scope.captured', version: 3, payload: { ...pullRequestScope, pullRequest: { ...pullRequestScope.pullRequest, body: null } } }]).lastSequence);
    minorRun.add('review.configured', configuration, version);
    assessedToFinders(minorRun, prefix, content.verdicts.map(({ id }, at) => minorRun.candidate(id, 'SCAN', at + 1)), () => {
      minorRun.launch(`${prefix}05`, 'assessor finders:assessment');
      minorRun.finishWorker(`${prefix}05`);
      minorRun.add('assessment.recorded', { workerId: minorRun.id(`${prefix}05`), ...lowAnswer });
    }, 'completed', () => valued?.relate(minorRun));
    minorRun.phaseV6('deduplication', () => {});
    minorRun.phaseV6('verification', () => {
      minorRun.add('verification.planned', { phase: 'verification', groups: [{ id: 'g1', candidateIds: content.verdicts.map(({ id }) => id) }] });
      minorRun.launch(`${prefix}21`, 'verifier verification:g1');
      minorRun.finishWorker(`${prefix}21`);
      minorRun.add('verdicts.recorded', { phase: 'verification', groupId: 'g1', workerId: minorRun.id(`${prefix}21`), verdicts: content.verdicts }, 3);
    });
    assessedSweep(minorRun, prefix);
    minorRun.phaseV6('merge-rank', () => {
      minorRun.launch(`${prefix}31`, 'merge-rank merge-rank:merge-rank');
      minorRun.finishWorker(`${prefix}31`);
      minorRun.add('ranking.recorded', { workerId: minorRun.id(`${prefix}31`), findings: content.findings });
    });
    minorRun.phaseV6('decision', () => {
      minorRun.launch(`${prefix}32`, 'decider decision:decision');
      minorRun.finishWorker(`${prefix}32`);
      minorRun.add('decisions.recorded', { workerId: minorRun.id(`${prefix}32`), decisions: content.decisions, addedLines: [] }, 3);
    });
    minorRun.add('phase.started', { phase: 'explanation', attempt: 1 }, 8);
    minorRun.add('worktree.checked', { phase: 'explanation', attempt: 1, moment: 'start', drifted: false, head: null, files: [], strays: [] }, 9);
    minorRun.launch(`${prefix}40`, 'writer explanation:explanation');
    minorRun.finishWorker(`${prefix}40`);
    minorRun.add('explanation.recorded', { workerId: minorRun.id(`${prefix}40`), answer: checkpoint.evidence.put(`${JSON.stringify(content.answer)}\n`), ...content.explained }, content.explanationVersion);
    valued?.value(minorRun);
    minorRun.add('phase.finished', { phase: 'explanation', attempt: 1, outcome: valued?.outcome ?? (content.explained.dropped.length === 0 ? 'completed' : 'degraded'), blocker: null }, 9);
    minorRun.phaseV6('report', () => {
      valued?.cite(minorRun);
      minorRun.add('report.written', {
        report: checkpoint.evidence.put('# Deep review report\n\nfixture report of a run of a pull request that records the settings of the minor findings\n'),
        statistics: { phases: [...reviewVocabularyV11.phases.slice(0, reviewVocabularyV11.phases.indexOf('explanation') + 1), 'report' as const].map((phase) => ({ phase, ...documentedSpend(({ survey: 1, triage: 1, finders: 10, verification: 1, sweep: 1, 'merge-rank': 1, decision: 1, explanation: 1 } as Partial<Record<Phase, number>>)[phase] ?? 0) })), total: documentedSpend(17), budgetApplied: true },
        patches: [],
      }, 8);
    });
    valued?.judge(minorRun);
    minorRun.add('publish.prepared', {
      ...approvalPublication(minorCreated.id, 1, 'COMMENT', { ...approvalCondition, findings: { holds: false, findings: content.asked, answers: [], left: [] }, account: null, author: null }, ['findings']),
      places: content.places,
      ...prepared.fields,
    }, prepared.version);
    minorRun.add('publish.posted', {
      marker: `deep-review publication ${minorCreated.id} 1`,
      review: { id: review, url: `https://github.com/fixture/changed/pull/42#pullrequestreview-${String(review)}` },
      comments: content.places.filter(({ place }) => place === 'line').map(({ finding }, at) => ({ finding, comment: { id: review + 100_000_000 + at, url: `https://github.com/fixture/changed/pull/42#discussion_r${String(review + 100_000_000 + at)}` } })),
      state: 'COMMENTED',
      account: 'fixture-review-bot[bot]',
    }, 2);
  };
  minorReview('/fixture/minor-findings', '33', minorConfiguration, 24, { version: 5, fields: {} }, 2_400_000_105);
  // Two runs with an owner list (R1, R2, TD9 of the related repositories of
  // a listed owner). The first is a read-only run of the pull request
  // configured at version 26, its settings at version 13 of the record, with
  // the empty permitted list: the owner list alone gives it the phase
  // related, and the engine exits while its namer runs. The second is a fix
  // run of no pull request configured at version 25, its settings at version
  // 12 of the record, with a value in each of the 2 lists.
  const owners = ['git.example.com/shop'];
  const withOwners = <T extends { readonly roles: readonly object[]; readonly settings: { readonly values: object; readonly layers: object } }>(configuration: T, list: readonly string[]) => {
    const related = withContext(withRelatedSettings(configuration, []));
    return {
      ...related,
      settings: {
        ...related.settings,
        values: { ...related.settings.values, 'related.repositories': list, 'related.owners': owners },
        layers: { ...related.settings.layers, 'related.repositories': list.length === 0 ? 'default' : 'repository', 'related.owners': 'repository' },
      },
    };
  };
  relatedOnly('/fixture/owner-list', '34', (history) => {
    relatedPhase(history, 1, () => {
      history.add('related.context', { position: 1, repository: guidelines[0], startedAt: time(1), endedAt: time(2), commit: 'a'.repeat(40), by: 'remote', from: 'local', documents: [{ path: 'rules/db.md', blob: checkpoint.evidence.put('The original is in git.example.com/shop/billing-db.') }], cause: null, detail: null });
      history.add('related.context', { position: 2, repository: guidelines[1], startedAt: time(3), endedAt: time(4), commit: null, by: null, from: null, documents: [], cause: 'unresolved', detail: 'No default HEAD' });
      history.launch('3440', 'namer related:related');
      history.add('worker.lost', { workerId: history.id('3440'), phase: 'related', key: 'related', reason: 'the engine exited while the worker ran' }, 8);
    }, null);
  }, { configuration: withOwners(minorConfiguration, []), version: 26 });
  const ownedRun = checkpoint.createRun({ worktree: '/fixture/owner-list-fix' });
  const owned = checkpoint.append(ownedRun.id, ownedRun.lastSequence, [{ kind: 'scope.captured', version: 2, payload: { ...fixScope, request: { paths: [], exclude: [] }, excluded: { paths: [], count: 0 } } }]);
  new ReviewHistory(checkpoint, ownedRun.id, owned.lastSequence).add('review.configured', withOwners({ ...documentedConfiguration, roles: [...documentedConfiguration.roles, assessorRole], settings: responseSettings(documentedConfiguration.settings) }, permitted), 25);
  // Two runs with an answer of the namer under an owner list (R3 to R9 of the
  // related repositories of a listed owner). In the first, a read-only run of
  // the pull request with the empty permitted list, 6 entries wait. GitHub
  // gives 3 visibilities for them and none for a fourth repository, the
  // repository under review needs none, and GitHub does not confirm the
  // commit of one accepted entry. The second is a run of no pull request, in
  // which the listed owner permits an entry with no answer of GitHub.
  const withReaders = <T extends { readonly settings: { readonly values: object } }>(configuration: T, list: readonly string[]) => ({
    ...configuration, settings: { ...configuration.settings, values: { ...configuration.settings.values, 'related.context': [], 'related.owners': list } },
  });
  relatedOnly('/fixture/owner-list-readers', '35', (history) => {
    relatedPhase(history, 1, () => {
      history.launch('3540', 'namer related:related');
      history.finishWorker('3540');
      const client = entry('github.com/fixture/client', { kind: 'tag', name: 'v1.0.0' }, pullSource('Port the parser of fixture/client v1.0.0'), 'waits');
      history.add('related.named', {
        workerId: history.id('3540'),
        entries: [
          client,
          entry('github.com/fixture/tools', null, commitSource('Needs fixture/tools'), 'waits'),
          entry('github.com/partner/shared', { kind: 'branch', name: 'main' }, fileSource('The format is in partner/shared.'), 'waits', { base: true, change: true }),
          entry('github.com/fixture/changed', { kind: 'commit', name: '5'.repeat(40) }, pullSource(`Restores fixture/changed@${'5'.repeat(40)}`), 'waits'),
          client,
          entry('github.com/fixture/gone', null, pullSource('see fixture/gone'), 'waits'),
          entry('git.example.com/shop/ledger', null, pullSource('the ledger in shop/ledger reads the same table'), 'not-confirmed'),
          entry('gitlab.com/other/lib', { kind: 'tag', name: 'v1.0.0' }, pullSource('Port the parser from other/lib v1.0.0'), 'outside-list'),
        ],
        note: '',
      }, 3);
      history.add('related.readers', {
        repositories: [
          { repository: 'github.com/fixture/client', visibility: 'public', detail: null },
          { repository: 'github.com/fixture/tools', visibility: 'private', detail: null },
          { repository: 'github.com/partner/shared', visibility: 'internal', detail: null },
          { repository: 'github.com/fixture/changed', visibility: 'internal', detail: null },
          { repository: 'github.com/fixture/gone', visibility: null, detail: 'GitHub answered with status 404: Not Found' },
        ],
        entries: [
          { place: 1, state: 'accepted' },
          { place: 2, state: 'not-confirmed' },
          { place: 3, state: 'accepted' },
          { place: 4, state: 'accepted' },
          { place: 5, state: 'duplicate' },
          { place: 6, state: 'not-confirmed' },
        ],
      });
      history.add('related.resolved', {
        entries: [
          { place: 1, commit: '1'.repeat(40), by: 'remote', cause: null, detail: null },
          { place: 3, commit: null, by: null, cause: 'commit-not-confirmed', detail: 'GitHub answered with status 404: Not Found' },
          { place: 4, commit: '5'.repeat(40), by: 'text', cause: null, detail: null },
        ],
        fetches: [{ place: 1, from: 'remote', startedAt: time(1), endedAt: time(2) }, { place: 4, from: 'local', startedAt: time(2), endedAt: time(3) }],
      }, 2);
    });
  }, { configuration: withReaders(withOwners(minorConfiguration, []), ['github.com/fixture', 'github.com/partner', 'git.example.com/shop']), version: 26 });
  const localRun = checkpoint.createRun({ worktree: '/fixture/owner-list-local' });
  const local = new ReviewHistory(checkpoint, localRun.id, checkpoint.append(localRun.id, localRun.lastSequence, [{ kind: 'scope.captured', version: 2, payload: { ...fixScope, request: { paths: [], exclude: [] }, excluded: { paths: [], count: 0 } } }]).lastSequence);
  local.add('review.configured', withReaders(withOwners({ ...documentedConfiguration, roles: [...documentedConfiguration.roles, assessorRole], settings: responseSettings(documentedConfiguration.settings) }, []), ['git.example.com/shop']), 25);
  surveyedFixRun(local, '3601');
  relatedPhase(local, 1, () => {
    local.launch('3640', 'namer related:related');
    local.finishWorker('3640');
    local.add('related.named', { workerId: local.id('3640'), entries: [entry('git.example.com/shop/ledger', null, commitSource('the ledger in shop/ledger reads the same table'))], note: '' }, 3);
    local.add('related.resolved', { entries: [{ place: 1, commit: '1'.repeat(40), by: 'remote', cause: null, detail: null }], fetches: [{ place: 1, from: 'remote', startedAt: time(1), endedAt: time(2) }] }, 2);
  });
  // The run of the settings of the minor findings again, configured at
  // version 27 with its settings at version 14 of the record (R1, R17, TD2
  // of the review that gives requests): the repository's file sets
  // publish.form to report, and its publication at version 6 names the form.
  const ownedMinor = withReaders(withOwners(minorConfiguration, []), []);
  const withForm = (form: 'report' | 'requests') => ({
    ...ownedMinor,
    settings: { ...ownedMinor.settings, values: { ...ownedMinor.settings.values, 'publish.form': form }, layers: { ...ownedMinor.settings.layers, 'publish.form': 'repository' } },
  });
  minorReview('/fixture/publish-form', '37', withForm('report'), 27, { version: 6, fields: { form: 'report' } }, 2_400_000_106);
  // A run of the form `requests` (R9, R13, R17, TD6, TD10 of the review that
  // gives requests), configured as the run before it, but for the form. Of
  // its 5 findings, SCAN-4 is a major fix and SCAN-3 a major question, both
  // on the diff; SCAN-2 is a major finding that deep-review left because the
  // stated intent of the change settled its choice; SCAN-1 is a minor fix
  // that the setting `counted` leaves out; and SCAN-5 is a minor finding
  // left as settled. The writer's explanation at version 6 has the short
  // texts, drops those of SCAN-3, and holds one failure of the language in
  // the short problem of SCAN-4. The publication at version 6 names the form
  // and leaves SCAN-1 and SCAN-5 out of the review.
  const [verdictOne, verdictTwo, verdictThree, verdictFour] = minorContent.verdicts;
  const [decisionFour, decisionOne, , decisionThree] = minorContent.decisions;
  const explainedFour = assessedWriting.findings[0]!;
  const leftOf = (id: string, reason: string, by: string, choice: string, source: string): object => ({ id, decision: 'leave', grounds: source, fix: null, leave: { reason, supersededBy: null }, ask: null, departure: null, settled: [{ for: [], choice, by, source }], origin: minorOrigin });
  minorReview('/fixture/requests-form', '38', withForm('requests'), 27, { version: 6, fields: { form: 'requests' } }, 2_400_000_107, {
    verdicts: [verdictOne!, { ...verdictTwo!, verdict: 'CONFIRMED', evidence: 'line 2 returns null for an empty input', unconfirmed: null }, verdictThree!, verdictFour!, { id: 'SCAN-5', verdict: 'CONFIRMED', evidence: 'line 5 reads the length in a loop', basis: 'read', runs: [], unconfirmed: null, authorChoice: null }],
    findings: [
      { id: 'SCAN-4', members: [], severity: 'major', summary: 'changed() dereferences a null', reason: 'a crash on reachable input' },
      { id: 'SCAN-3', members: [], severity: 'major', summary: 'the same parsing is written twice', reason: 'one change in two places' },
      { id: 'SCAN-2', members: [], severity: 'major', summary: 'a caller gets null for an empty input', reason: 'a caller that does not test the result' },
      { id: 'SCAN-1', members: [], severity: 'minor', summary: 'the input of changed() has a name that says nothing', reason: 'a name a reader must guess' },
      { id: 'SCAN-5', members: [], severity: 'minor', summary: 'the length is read in a loop', reason: 'a second form of the loop' },
    ],
    decisions: [
      decisionFour!,
      decisionThree!,
      leftOf('SCAN-2', 'intended', 'intent', 'an empty input gives null', 'the commit message says that an empty file gives null'),
      decisionOne!,
      leftOf('SCAN-5', 'settled', 'shape', 'the loop keeps its form', 'the rule for a choice between 2 shapes keeps the code'),
    ],
    answer: {
      ...assessedWriting,
      summary: 'The review found a crash on an empty input and asks one question.',
      areas: [{ title: 'An empty input', intro: 'What changed() does with an empty input.', diagram: null, findings: ['SCAN-4', 'SCAN-3'] }],
      findings: [
        { ...explainedFour, id: 'SCAN-4' },
        { ...writtenAnswer.findings[1]!, kind: null, unconfirmed: null, cases: [{ sentence: 'Line 3 and line 4 parse the input.', lines: { side: 'head', path: 'src/changed.ts', from: 3, to: 4 } }] },
        { ...explainedFour, id: 'SCAN-1', title: 'The name of the input says nothing', kind: 'code' },
      ],
      left: [{ id: 'SCAN-2', title: 'A caller gets null for an empty input', why: 'The commit message states this result.' }, { id: 'SCAN-5', title: 'The loop reads the length', why: 'The rule for the shape of the code keeps it.' }],
      risk: { text: 'A program that reads the result of changed() can meet an empty result.', unconfirmed: [] },
      short: {
        change: 'The function `changed()` now returns null for an empty input.',
        look: [{ path: 'src/changed.ts', name: 'changed', text: 'A caller that does not test the result stops with an error.', condition: 'public-interface' }],
        risk: [],
        findings: [
          { id: 'SCAN-4', title: 'An empty input stops the caller', problem: 'The function reads its input before it tests if the input is empty, and thus each caller that gives it an empty file stops with an error and does not write its result.', unconfirmed: null, fix: { request: 'Test the input before the function reads it.', done: 'a test with an empty input passes.', departure: null, choice: null }, ask: null },
          { id: 'SCAN-1', title: 'The name of the input does not say what it is', problem: 'A reader of the function must find a call to know what the input is.', unconfirmed: null, fix: { request: 'Give the input the name `text`.', done: 'the input has the name `text`.', departure: null, choice: null }, ask: null },
        ],
        accepted: [{ id: 'SCAN-2', text: 'A caller gets null for an empty input. The commit message states this result.' }],
      },
    },
    explained: {
      dropped: [{ part: 'short-finding', finding: 'SCAN-3', failures: ['the entry of SCAN-3 in `short.findings` gives no option 2; the decision records options 1 to 2'] }],
      unexplained: [],
      language: [{ part: 'short-finding', finding: 'SCAN-4', field: 'problem', rule: 'sentence-length' }],
    },
    explanationVersion: 6,
    asked: ['SCAN-4', 'SCAN-3', 'SCAN-1'],
    places: [
      { finding: 'SCAN-4', place: 'line', reason: 'on-the-diff' },
      { finding: 'SCAN-3', place: 'line', reason: 'on-the-diff' },
      { finding: 'SCAN-2', place: 'body', reason: 'left' },
      { finding: 'SCAN-1', place: 'not-in-the-review', reason: 'on-the-diff' },
      { finding: 'SCAN-5', place: 'not-in-the-review', reason: 'left' },
    ],
  });
  // Two runs configured at version 28, with the valuer (R1, R7, R9, R10, TD2,
  // TD3, TD15, TD17 of the review value of a finding), each the run of the
  // form report with a permitted list, so it has the phase related. In the
  // first, the valuer gives the facts of 3 findings: the result of the major
  // SCAN-4 is in a document that the change names, in words older than the
  // change; SCAN-1 can only be limited, and its evidence is in other code, in
  // a related repository; and SCAN-2, whose verdict leaves a fact open, needs
  // that fact. The engine refused the entry of SCAN-3 on the last attempt. A
  // person records a value for SCAN-4, then a second one, and one for
  // SCAN-3. The second run has 2 failed attempts of the valuer and no facts.
  const valuedConfiguration = {
    ...withForm('report'),
    settings: {
      ...withForm('report').settings,
      values: { ...withForm('report').settings.values, 'related.repositories': permitted },
      layers: { ...withForm('report').settings.layers, 'related.repositories': 'repository' },
    },
  };
  const relateBilling = (prefix: string) => (history: ReviewHistory): void => {
    relatedPhase(history, 1, () => {
      history.launch(`${prefix}50`, 'namer related:related');
      history.finishWorker(`${prefix}50`);
      history.add('related.named', { workerId: history.id(`${prefix}50`), entries: [accepted[0]!], note: '' });
      history.add('related.resolved', { entries: [{ place: 1, commit: '1'.repeat(40), by: 'remote', cause: null, detail: null }], fetches: [{ place: 1, from: 'remote', startedAt: time(1), endedAt: time(2) }] });
    });
  };
  const citedLine = 'git.example.com/shop/billing-db@1111111:sql/close_month.sql:12';
  const fact = <T extends object>(value: T, basis: string): T & { readonly basis: string } => ({ ...value, basis });
  minorReview('/fixture/review-value', '39', valuedConfiguration, 28, { version: 6, fields: { form: 'report' } }, 2_400_000_108, minorContent, {
    relate: relateBilling('39'),
    value: (history) => {
      history.launch('3941', 'valuer explanation:value');
      history.finishWorker('3941');
      history.add('attempt.failed', { phase: 'explanation', key: 'value', workerId: history.id('3941'), reason: 'The answer names no entry for finding [3]', fault: 'unit' }, 9);
      history.launch('3942', 'valuer explanation:value');
      history.finishWorker('3942');
      history.add('values.recorded', {
        workerId: history.id('3942'),
        entries: [
          {
            id: 'SCAN-4',
            addedInformation: fact({ value: 'already-stated', quote: 'An empty input stops the caller.', source: { kind: 'file', path: 'docs/changed.md', part: 'document' }, older: true }, 'docs/changed.md:3 names the result for an empty input.'),
            actionability: fact({ value: 'removes' }, 'A guard in changed() at src/changed.ts:4 removes the failure.'),
            actionCost: fact({ check: 'cited-lines' }, 'src/changed.ts:4 shows the read of the null.'),
          },
          {
            id: 'SCAN-1',
            addedInformation: fact({ value: 'not-stated' }, 'No text of the change names the input of changed().'),
            actionability: fact({ value: 'limits' }, 'The name comes from a caller in a different repository.'),
            actionCost: fact({ check: 'other-code' }, `The caller at ${citedLine} gives the name.`),
          },
          {
            id: 'SCAN-2',
            addedInformation: fact({ value: 'already-stated', quote: 'log the raw value', source: { kind: 'commit', commit: fixScope.head.slice(0, 12) }, older: false }, 'The commit message says that the function logs the raw value.'),
            actionability: fact({ value: 'removes' }, 'An edit of the log call at src/changed.ts:2 removes the value.'),
            actionCost: fact({ check: 'outside-fact' }, 'Only the configuration of the log service says who reads the log.'),
          },
        ],
        refused: [{ id: 'SCAN-3', reason: 'the source of the statement does not contain the quote' }],
      });
    },
    outcome: 'completed',
    cite: (history) => {
      history.add('related.cited', { citations: [
        { text: citedLine, repository: 'git.example.com/shop/billing-db', commit: '1111111', path: 'sql/close_month.sql', line: 12, place: { kind: 'valuer', id: history.id('3942') }, result: 'found' },
      ] }, 2);
    },
    judge: (history) => {
      history.add('value.judged', { id: 'SCAN-4', value: 'low', note: null, read: 'low' });
      history.add('value.judged', { id: 'SCAN-4', value: 'high', note: 'the document is old, and no reader of the change knows it', read: 'low' });
      history.add('value.judged', { id: 'SCAN-3', value: 'low', note: null, read: null });
    },
  });
  minorReview('/fixture/review-value-failed', '40', valuedConfiguration, 28, { version: 6, fields: { form: 'report' } }, 2_400_000_109, minorContent, {
    relate: relateBilling('40'),
    value: (history) => {
      for (const tag of ['4041', '4042']) {
        history.launch(tag, 'valuer explanation:value');
        history.finishWorker(tag, 'failed');
        history.add('attempt.failed', { phase: 'explanation', key: 'value', workerId: history.id(tag), reason: 'failed: The answer does not match the output schema', fault: 'unit' }, 9);
      }
      history.add('values.failed', { reason: 'failed: The answer does not match the output schema' });
    },
    outcome: 'degraded',
    cite: () => {},
    judge: () => {},
  });
  const evidence = checkpoint.evidence.put('fixture evidence\r\nwith two lines\n');
  const expected = { runs: checkpoint.listRuns(), evidence: [evidence, scope.patch, finish.stdout, finish.stderr] };
  writeFileSync(join(output, 'expected.json'), `${JSON.stringify(expected, null, 2)}\n`);
  writeFileSync(join(output, 'identity.json'), `${JSON.stringify(checkpointIdentity(), null, 2)}\n`);
} finally {
  checkpoint.close();
}
const leftovers = readdirSync(output).filter((name) => name.startsWith(ledgerFileName) && name !== ledgerFileName);
if (leftovers.length > 0) throw new Error(`Closing the ledger left ${leftovers.join(', ')}; the fixture must be a single file`);
console.log(`wrote ${output}`);
