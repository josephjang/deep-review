// Synthetic review histories, built event by event, for the fold, planner,
// spend and report tests: a run created, scoped and configured, then taken
// through its phases one scenario at a time.
import assert from 'node:assert/strict';
import { isClaimablePath, reviewVocabularyV1, type DocumentationItem, type ReviewConfiguration, type ReviewConfigurationV1, type ReviewConfigurationV3, type ScopeStateV1 } from '../../src/checkpoint/events.ts';
import { documentationItemsOf } from '../../src/checkpoint/fix-state.ts';
import { foldRun, type DecodedEvent, type RunState } from '../../src/checkpoint/fold.ts';
import { normalizeFileName } from '../../src/review/locations.ts';
import { responsesRecord, type Responses } from './demand.ts';
import type { ReviewState } from '../../src/checkpoint/review-fold.ts';
import { answerPhases, baseSkipReasons, finderAngles, fixPhases, type BaseSkipReason, type MinorValue, type PublishForm } from '../../src/review/vocabulary.ts';

export const reference = (fill: string, bytes = 1): { sha256: string; bytes: number } => ({ sha256: fill.repeat(64), bytes });
export const worker = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** The scope as version 1 of `scope.captured` records it, which the histories here record. */
export const scope: ScopeStateV1 = {
  mode: 'worktree',
  request: { paths: [] },
  base: '1'.repeat(40),
  head: '2'.repeat(40),
  files: [{ path: 'src/a.ts', status: 'modified', symlink: false, before: { blob: reference('a') }, after: { blob: reference('b') } }],
  patch: reference('c'),
};

/** The configuration as version 1 records it, before the fix pass existed; the histories here record it so. */
export const configurationV1: ReviewConfigurationV1 = {
  runtime: 'claude',
  executable: '/bin/claude',
  executableArgs: [],
  version: '2.1.283',
  models: { strong: 'opus', fast: 'sonnet' },
  roles: [{ role: 'triage', model: 'opus', effort: 'high', budgetUsd: 8, timeoutMs: 600_000 }],
  rolesDigest: 'd'.repeat(64),
  concurrency: 4,
  runBudgetUsd: 30,
};

/** The configuration as the fold holds it: version 1's, read as a run without the fix pass that applied the reviewer's own rules, was not surveyed, and pins no Codex Windows sandbox, being a Claude Code run. */
export const configuration: ReviewConfiguration = { ...configurationV1, fix: false, checks: null, fixes: null, survey: { userRules: 'apply' }, codex: null, settings: null, fixSettings: null };

/** A launch under a review label, capped at the 8 USD per-worker budget the configuration's roles pin, as Claude Code's launches are. */
export const launch = (workerId: string, label: string): Record<string, unknown> => ({
  workerId,
  label,
  runtime: 'claude',
  executable: '/bin/claude',
  executableArgs: [],
  version: '2.1.283',
  model: 'opus',
  effort: 'high',
  access: 'read-only',
  shell: true,
  sessionId: null,
  resumes: null,
  scratch: null,
  budgetUsd: 8,
  timeoutMs: 60_000,
  prompt: reference('a'),
  schema: reference('b'),
});

/** A finish with a Claude usage of one input, one cached and one output token per `tokens`, costing `costUsd`. */
export const finish = (workerId: string, change: Record<string, unknown> = {}, costUsd = 0.5, tokens = 100): Record<string, unknown> => ({
  workerId,
  outcome: 'completed',
  exitCode: 0,
  signal: null,
  termination: 'exited',
  startedAt: '2026-09-27T00:00:00.000Z',
  endedAt: '2026-09-27T00:00:30.000Z',
  sessionIds: [],
  usage: JSON.stringify({ usage: { input_tokens: tokens, cache_read_input_tokens: tokens, cache_creation_input_tokens: 0, output_tokens: tokens }, modelUsage: null, total_cost_usd: costUsd }),
  denials: [],
  error: null,
  stdout: reference('c'),
  stderr: reference('d', 0),
  finalMessage: null,
  output: reference('e'),
  ...change,
});

export const candidate = (id: string, angle: string, change: Record<string, unknown> = {}): Record<string, unknown> => ({
  id,
  angle,
  file: 'src/a.ts',
  line: 3,
  located: true,
  inScope: true,
  rawFile: 'src/a.ts',
  rawLine: 3,
  summary: `${id} summary`,
  detail: `${id} detail`,
  ...change,
});
export const unlocated = (id: string, angle: string): Record<string, unknown> => candidate(id, angle, { file: null, line: null, located: false, inScope: false, rawFile: 'C:\\elsewhere\\b.ts', rawLine: 9 });

export const leads = finderAngles.map((angle) => ({ angle, lead: angle === 'RIPPLE' ? 'the callers of parse()' : null }));

/** A triage's account of the change as version 2 of `candidates.recorded` records it (R3 of the brief of a run). */
export const changeReading = {
  title: 'Parse an empty input',
  what: 'The parser returns no value for an empty input, where it threw before. Its callers check for that.',
  why: 'An empty file is a valid input, as the commit says.',
  whyFrom: ['a'.repeat(40)],
  restsOn: ['src/a.ts', 'a'.repeat(40)],
  publicInterface: { holds: true, what: 'parse() can now return null.', files: ['src/a.ts'] },
  wideEffect: { holds: false, what: null, files: [] },
} as const;

/** The lowest version of `phase.started` and `worktree.checked` that can name a phase: 5 for the answer pass's, 4 for the decision, 3 for the survey, 2 for a phase of the fix pass, 1 for the rest. */
const phaseVersion = (phase: string): 1 | 2 | 3 | 4 | 5 => ((answerPhases as readonly string[]).includes(phase) ? 5 : phase === 'decision' ? 4 : phase === 'survey' ? 3 : (fixPhases as readonly string[]).includes(phase) ? 2 : 1);

/** The lowest version of `phase.finished` that can name a phase: 8 for the checks on the base, 7 for the documentation step's, 6 for the answer pass's, where it is a version past the start's, and the start's for the rest. */
const finishVersion = (phase: string): number => (phase === 'related' ? 10 : phase === 'explanation' ? 9 : phase === 'base-checks' ? 8 : phase === 'documentation' ? 7 : (answerPhases as readonly string[]).includes(phase) ? 6 : phaseVersion(phase));

/** A history builder that numbers events as it goes, so a scenario reads as its event list. */
export class History {
  readonly events: DecodedEvent[] = [];
  /** Add an event, at version 1 unless another is given. */
  add(kind: string, payload: unknown, version = 1): this {
    const sequence = this.events.length + 1;
    this.events.push({ sequence, runId: 'run-1', kind, version, payload, recordedAt: `2026-09-27T00:00:${String(sequence % 60).padStart(2, '0')}.000Z`, engine: '0.0.0' });
    return this;
  }
  /**
   * Start a phase at the given attempt and record a clean worktree check
   * for it: at version 1 for a read-only phase, as the histories here were
   * recorded, version 2 for a phase of the fix pass, version 3 for the
   * survey, which only version 3 can name, and so on (`phaseVersion`). `strays` are the files the
   * check lists that nobody accounts for, which version 1 never records.
   */
  start(phase: string, attempt = 1, strays: readonly string[] = []): this {
    // The documentation phase, the checks on the base and the explanation are the phases whose start and check need versions apart, the only ones that name each.
    if (phase === 'related') return this.add('phase.started', { phase, attempt }, 9).add('worktree.checked', { phase, attempt, moment: 'start', drifted: false, head: null, files: [], strays }, 10);
    if (phase === 'explanation') return this.add('phase.started', { phase, attempt }, 8).add('worktree.checked', { phase, attempt, moment: 'start', drifted: false, head: null, files: [], strays }, 9);
    if (phase === 'documentation') return this.add('phase.started', { phase, attempt }, 6).add('worktree.checked', { phase, attempt, moment: 'start', drifted: false, head: null, files: [], strays }, 7);
    if (phase === 'base-checks') return this.add('phase.started', { phase, attempt }, 7).add('worktree.checked', { phase, attempt, moment: 'start', drifted: false, head: null, files: [], strays }, 8);
    const version = phaseVersion(phase);
    if (version === 1) return this.add('phase.started', { phase, attempt }).add('worktree.checked', { phase, attempt, drifted: false, files: [] });
    return this.add('phase.started', { phase, attempt }, version).add('worktree.checked', { phase, attempt, moment: 'start', drifted: false, head: null, files: [], strays }, version);
  }
  finish(phase: string, outcome = 'completed', attempt = 1, blocker: unknown = null): this {
    return this.add('phase.finished', { phase, attempt, outcome, blocker }, finishVersion(phase));
  }
  /** Launch and finish one worker under a review label, so spend and lost-worker tests have a worker to count. */
  worker(n: number, label: string, change: Record<string, unknown> = {}, costUsd = 0.5, tokens = 100): this {
    return this.add('worker.launched', launch(worker(n), label)).add('worker.finished', finish(worker(n), change, costUsd, tokens));
  }
  /** Another history with the same events, to go on from without changing this one. */
  clone(): History {
    const copy = new History();
    copy.events.push(...this.events);
    return copy;
  }
  fold(): RunState {
    return foldRun(this.events);
  }
  review(): ReviewState {
    const review = this.fold().review;
    assert.ok(review !== null, 'the run is configured for review');
    return review;
  }
}

/** The history with each event `change` gives a new payload for, at its version, the others as they are. */
export function rewritten(history: History, change: (kind: string, payload: Record<string, unknown>) => unknown): History {
  const result = new History();
  for (const event of history.events) result.add(event.kind, change(event.kind, event.payload as Record<string, unknown>) ?? event.payload, event.version);
  return result;
}

/** The history with the ranking's findings and verdicts changed: `ranked` gives each finding of the ranking anew, `verdicts` each verdict of the first verification. */
export const reranked = (history: History, ranked: (finding: Record<string, unknown>) => Record<string, unknown>, verdicts: (verdict: Record<string, unknown>) => Record<string, unknown> = (verdict) => verdict): History => rewritten(history, (kind, payload) => {
  if (kind === 'ranking.recorded') return { ...payload, findings: (payload.findings as Record<string, unknown>[]).map(ranked) };
  if (kind === 'verdicts.recorded' && payload.phase === 'verification') return { ...payload, verdicts: (payload.verdicts as Record<string, unknown>[]).map(verdicts) };
  return undefined;
});

/**
 * The history whose merged candidate SWEEP-2 a verifier confirmed, in a
 * group of its own: both candidates of finding 1 are then CONFIRMED. The
 * histories here leave SWEEP-2 with no verifier, so without this finding 1
 * is confirmed in part (PD1 of the unconfirmed part of a merged finding),
 * which a test about something else does not need in its texts. The
 * verdict has the version and the fields of the one of RIPPLE-1.
 */
export function withMergedConfirmed(history: History): History {
  const result = new History();
  const given = history.events.find((event) => event.kind === 'verdicts.recorded')!;
  const verdict = { ...(given.payload as { readonly verdicts: readonly Record<string, unknown>[] }).verdicts[0]!, id: 'SWEEP-2', verdict: 'CONFIRMED', evidence: 'line 7 dereferences null too' };
  for (const event of history.events) {
    const payload = event.payload as Record<string, unknown>;
    const planned = event.kind === 'verification.planned' && payload.phase === 'sweep-verification';
    result.add(event.kind, planned ? { ...payload, groups: [{ id: 'g1', candidateIds: ['SWEEP-1'] }, { id: 'g2', candidateIds: ['SWEEP-2'] }] } : event.payload, event.version);
    if (planned) result.worker(34, 'verifier sweep-verification:g2', {}, 0, 0).add('verdicts.recorded', { phase: 'sweep-verification', groupId: 'g2', workerId: worker(34), verdicts: [verdict] }, given.version);
  }
  return result;
}

/** A run created, scoped and configured, before any phase. */
export const configured = (): History => new History().add('run.created', { worktree: '/w' }).add('scope.captured', scope).add('review.configured', configurationV1);

/** The configuration as version 3 records it: a read-only run that is surveyed, its policy judging the reviewer's own rules. */
export const configurationV3: ReviewConfigurationV3 = { ...configurationV1, fix: false, checks: null, fixes: null, survey: { userRules: 'judge' } };

/** A run configured at version 3, so its survey runs first: read-only unless `change` says otherwise. */
export const surveyConfigured = (change: Partial<ReviewConfigurationV3> = {}): History =>
  new History().add('run.created', { worktree: '/w' }).add('scope.captured', scope).add('review.configured', { ...configurationV3, ...change }, 3);

/** The same, with the fix pass and its batch size of four. */
export const surveyConfiguredFix = (change: Partial<ReviewConfiguration> = {}): History => surveyConfigured({ fix: true, checks: { timeoutMs: 600_000 }, fixes: { batchSize: 4 }, ...change });

/** A surveyed answer: no convention source and no user-level file unless given, and the checks given, null in a read-only run. */
export const surveyAnswer = (workerId: string, change: Record<string, unknown> = {}): Record<string, unknown> => ({ workerId, conventions: [], userRules: [], checks: null, note: '', ...change });

/** A surveyed check of one kind: its command from a workflow, stated, with the tool given missing; or none, with a reason. */
export const surveyedCheck = (kind: string, command: string | null, missingTool: string | null = null): Record<string, unknown> =>
  command === null
    ? { kind, command: null, basis: null, source: null, missingTool: null, reason: `no ${kind} step` }
    : { kind, command, basis: 'stated', source: { path: '.github/workflows/ci.yml', quote: `run: ${command}` }, missingTool, reason: null };

/** The run through its triage, with one SCAN candidate and the leads. */
export const triaged = (): History =>
  configured()
    .start('triage')
    .worker(1, 'triage triage:SCAN')
    .add('candidates.recorded', { phase: 'triage', key: 'SCAN', workerId: worker(1), candidates: [candidate('SCAN-1', 'SCAN')], leads })
    .finish('triage');

/**
 * The run in its finders phase: RIPPLE finds one, FOOTGUNS fails twice
 * (an answer the schema refuses, then a timeout) and is not run, WRAPPERS
 * loses its first worker with the engine and then answers, and every other
 * angle answers with nothing.
 */
export const finding = (): History => {
  const history = triaged().start('finders');
  history.worker(2, 'finder-RIPPLE finders:RIPPLE');
  history.add('candidates.recorded', { phase: 'finders', key: 'RIPPLE', workerId: worker(2), candidates: [candidate('RIPPLE-1', 'RIPPLE', { line: 4, rawLine: 4 })], leads: null });
  history.worker(3, 'finder-FOOTGUNS finders:FOOTGUNS', { outcome: 'failed', output: null, error: 'The answer does not match the output schema' });
  history.add('attempt.failed', { phase: 'finders', key: 'FOOTGUNS', workerId: worker(3), reason: 'failed: The answer does not match the output schema' });
  history.worker(4, 'finder-FOOTGUNS finders:FOOTGUNS', { outcome: 'timeout', termination: 'killed', exitCode: null, signal: 'SIGKILL', output: null, usage: null, error: 'The worker ran past its timeout' });
  history.add('attempt.failed', { phase: 'finders', key: 'FOOTGUNS', workerId: worker(4), reason: 'timeout: The worker ran past its timeout' });
  history.add('angle.failed', { angle: 'FOOTGUNS', reason: '2 attempts did not complete: failed: The answer does not match the output schema; timeout: The worker ran past its timeout' });
  history.add('worker.launched', launch(worker(5), 'finder-WRAPPERS finders:WRAPPERS'));
  history.add('worker.lost', { workerId: worker(5), phase: 'finders', key: 'WRAPPERS', reason: 'the engine exited while the worker ran' });
  for (const angle of finderAngles.filter((name) => name !== 'RIPPLE' && name !== 'FOOTGUNS')) {
    history.worker(10 + finderAngles.indexOf(angle), `finder-${angle} finders:${angle}`);
    history.add('candidates.recorded', { phase: 'finders', key: angle, workerId: worker(10 + finderAngles.indexOf(angle)), candidates: [], leads: null });
  }
  return history;
};
export const found = (): History => finding().finish('finders', 'degraded');

/** The run through deduplication and verification of the first pool. */
export const verified = (): History =>
  found()
    .start('deduplication')
    .worker(20, 'deduplication deduplication:deduplication')
    .add('deduplication.recorded', { phase: 'deduplication', workerId: worker(20), groups: [{ members: ['SCAN-1', 'RIPPLE-1'], keep: 'RIPPLE-1', reason: 'one defect at one line' }] })
    .finish('deduplication')
    .start('verification')
    .add('verification.planned', { phase: 'verification', groups: [{ id: 'g1', candidateIds: ['RIPPLE-1'] }] })
    .worker(21, 'verifier verification:g1')
    .add('verdicts.recorded', { phase: 'verification', groupId: 'g1', workerId: worker(21), verdicts: [{ id: 'RIPPLE-1', verdict: 'CONFIRMED', evidence: 'line 4 dereferences null' }] })
    .finish('verification');

/** The run through the sweep, its deduplication (no groups) and its verification, whose one group goes unverified. */
export const swept = (): History =>
  verified()
    .start('sweep')
    .worker(30, 'sweep sweep:sweep')
    .add('candidates.recorded', { phase: 'sweep', key: 'sweep', workerId: worker(30), candidates: [unlocated('SWEEP-1', 'DESIGN'), candidate('SWEEP-2', 'SCAN', { line: 7, rawLine: 7 })], leads: null })
    .finish('sweep')
    .start('sweep-deduplication')
    .worker(31, 'deduplication sweep-deduplication:sweep-deduplication')
    .add('deduplication.recorded', { phase: 'sweep-deduplication', workerId: worker(31), groups: [] })
    .finish('sweep-deduplication')
    .start('sweep-verification')
    .add('verification.planned', { phase: 'sweep-verification', groups: [{ id: 'g1', candidateIds: ['SWEEP-1', 'SWEEP-2'] }] })
    .add('attempt.failed', { phase: 'sweep-verification', key: 'g1', workerId: worker(32), reason: 'failed' })
    .add('attempt.failed', { phase: 'sweep-verification', key: 'g1', workerId: worker(33), reason: 'failed again' })
    .add('group.unverified', { phase: 'sweep-verification', groupId: 'g1', reason: '2 attempts did not complete: failed; failed again' })
    .finish('sweep-verification', 'degraded');

export const ranking = [
  { id: 'RIPPLE-1', members: ['SWEEP-2'], severity: 'major', summary: 'null dereference', reason: 'same root cause at lines 4 and 7' },
  { id: 'SWEEP-1', members: [], severity: 'minor', summary: 'extract the helper', reason: 'one improvement' },
];
/** The engine entry a rendered report names for a person at a terminal: a path with a space, as an install can have. */
export const engineEntry = '/opt/deep review/engine/main.mjs';

export const statistics = {
  phases: reviewVocabularyV1.phases.map((phase) => ({ phase, workers: 1, seconds: 2.5, costUsd: 0.5, costUnreported: phase === 'finders' ? 1 : 0, inputTokens: 100, cachedInputTokens: 20, outputTokens: 10 })),
  total: { workers: 9, seconds: 22.5, costUsd: 4.5, costUnreported: 1, inputTokens: 900, cachedInputTokens: 180, outputTokens: 90 },
  budgetApplied: true,
};

/** The input a test renders a report with, spread with what the test changes, so a new field of the input is given here once. */
// The budget check counted the reported spend alone, as for a run that charged no worker at its cap.
export const reportInput = { engineEntry, engine: '0.0.0+dev', statistics, budgetCheck: { usd: statistics.total.costUsd, charged: 0, lost: 0 }, store: '/w/.git/deep-review-checkpoint/artifacts', home: '/home/me' };

/** The run through merge and rank, before its report phase. */
export const mergeRanked = (): History =>
  swept()
    .start('merge-rank')
    .worker(40, 'merge-rank merge-rank:merge-rank')
    .add('ranking.recorded', { workerId: worker(40), findings: ranking })
    .finish('merge-rank');

/** The run through merge and rank, its report phase started and checked but not yet written. */
export const ranked = (): History => mergeRanked().start('report');

/** The whole run, report written. */
export const reported = (): History => ranked().add('report.written', { report: reference('e', 2048), statistics }).finish('report');

/** The checks a fix run pins in these histories: a package script for build, lint and test, and no typecheck. */
export const plannedChecks = {
  checks: [
    { kind: 'build', command: 'npm run build', origin: 'package', reason: null },
    { kind: 'typecheck', command: null, origin: 'none', reason: 'nothing names it' },
    { kind: 'lint', command: 'npm run lint', origin: 'package', reason: null },
    { kind: 'test', command: 'npm run test', origin: 'package', reason: null },
  ],
  manager: 'npm',
};

/** The same history, configured with the fix pass: its configuration recorded at version 2 with `fix` and the batch size, the checks pinned beside it. */
export function withFixPass(history: History, batchSize = 4): History {
  const fixed = new History();
  for (const event of history.events) {
    if (event.kind !== 'review.configured') {
      fixed.add(event.kind, event.payload, event.version);
      continue;
    }
    fixed.add('review.configured', { ...(event.payload as object), fix: true, checks: { timeoutMs: 600_000 }, fixes: { batchSize } }, 2);
    fixed.add('checks.planned', plannedChecks);
  }
  return fixed;
}

/** A run configured with the fix pass at version 2, before the survey existed, with no plan of checks recorded yet. */
export const configuredFixBeforeSurvey = (batchSize = 4): History =>
  new History().add('run.created', { worktree: '/w' }).add('scope.captured', scope).add('review.configured', { ...configurationV1, fix: true, checks: { timeoutMs: 600_000 }, fixes: { batchSize } }, 2);

/** The fields of a skipped run on the base: its reason and its error, the reason's words and the `detail` after them when given. */
export const baseSkip = (reason: BaseSkipReason, detail?: string): { skipReason: BaseSkipReason; error: string } => ({ skipReason: reason, error: detail === undefined ? baseSkipReasons[reason] : `${baseSkipReasons[reason]}: ${detail}` });

/** A check's run as `check.ran` records it: passed, failed, timed out, not started, or skipped because build did not pass; on the base with its `skipReason`, as version 4 records it. */
export function checkRun(phase: string, kind: string, outcome = 'passed', attempt = 1): Record<string, unknown> {
  const command = plannedChecks.checks.find((check) => check.kind === kind)?.command ?? 'none';
  const at = { startedAt: '2026-09-27T01:00:00.000Z', endedAt: '2026-09-27T01:00:04.000Z' };
  if (outcome === 'skipped') return { phase, attempt, kind, command, outcome, exitCode: null, signal: null, termination: null, ...at, stdout: null, stderr: null, ...(phase === 'base-checks' ? baseSkip('build-failed') : { error: 'build failed' }) };
  return {
    phase, attempt, kind, command, outcome,
    exitCode: outcome === 'passed' ? 0 : outcome === 'failed' ? 1 : null,
    signal: outcome === 'timeout' ? 'SIGKILL' : null,
    termination: outcome === 'timeout' ? 'killed' : outcome === 'not-started' ? 'not-started' : 'exited',
    ...at,
    stdout: reference('c'),
    stderr: reference('d', 0),
    error: outcome === 'not-started' ? 'spawn ENOENT' : null,
    ...(phase === 'base-checks' ? { skipReason: null } : {}),
  };
}

/** A checks phase whose available kinds ran with the outcomes given, passed otherwise. */
export function checksPhase(history: History, phase: string, outcomes: Readonly<Record<string, string>> = {}): History {
  history.start(phase);
  for (const kind of ['build', 'lint', 'test']) history.add('check.ran', checkRun(phase, kind, outcomes[kind] ?? 'passed'));
  return history.finish(phase);
}

/** The fix plan of these histories: RIPPLE-1, CONFIRMED with SWEEP-2 merged in, to a fixer that owns src/a.ts, in one batch; SWEEP-1, a PLAUSIBLE design finding, held. */
export const fixPlan = {
  routes: [{ id: 'RIPPLE-1', route: 'fixer' }, { id: 'SWEEP-1', route: 'held' }],
  clusters: [{ id: 'c1', findingIds: ['RIPPLE-1'], files: ['src/a.ts'] }],
  batches: [{ key: 'c1-1', cluster: 'c1', findingIds: ['RIPPLE-1'] }],
};

/** The second round of these histories: none, since no finding was blocked. */
export const noSecondRound = { blocked: [], clusters: [], batches: [] };

/** The answer c1-1's fixer recorded, applying RIPPLE-1. */
export const fixAnswer = (workerId: string, change: Record<string, unknown> = {}): Record<string, unknown> => ({
  phase: 'fixes', key: 'c1-1', workerId,
  findings: [{ id: 'RIPPLE-1', status: 'applied', file: 'src/a.ts', line: 4, note: 'guarded the null', message: { subject: 'fix: Guard the null', body: 'Why.' }, files: ['src/a.ts'], corrections: [], validation: [], requiredFiles: [] }],
  drift: [], tests: [], suite: { result: 'pass', command: 'npm test', failures: '' }, violations: [],
  ...change,
});

/** The revision c1-1's answer made of src/a.ts. */
export const fixRevision = (workerId: string, after = reference('f')): Record<string, unknown> => ({
  phase: 'fixes',
  source: { kind: 'fix', key: 'c1-1', workerId },
  change: { findings: ['RIPPLE-1'], message: { subject: 'fix: Guard the null', body: 'Why.' } },
  files: [{ path: 'src/a.ts', status: 'modified', before: { blob: reference('a') }, beforeSymlink: false, symlink: false, after: { blob: after } }],
});

/** The files one batch claimed, all at one time, or with none for a late claim (R3 of commit series integrity). */
export const claimed = (key: string, cluster: string, paths: readonly string[], claimedAt: string | null = '2026-10-09T01:00:00.000Z'): Record<string, unknown> => ({
  phase: 'fixes', key, cluster, files: paths.map((path) => ({ path, claimedAt })),
});

/** A clean check at an editing phase's end. */
export const endCheck = (phase: string, attempt = 1): Record<string, unknown> => ({ phase, attempt, moment: 'end', drifted: false, head: null, files: [], strays: [] });

/** A fix run through its baseline checks, each passing unless `outcomes` says otherwise. */
export const baselined = (outcomes: Readonly<Record<string, string>> = {}): History => checksPhase(withFixPass(mergeRanked()), 'baseline-checks', outcomes);

/** A fix run through its fixes: c1-1 answered and revised src/a.ts, no second round, and the end check was clean. */
export const fixed = (baseline: Readonly<Record<string, string>> = {}): History =>
  baselined(baseline)
    .start('fixes')
    .add('fixes.planned', fixPlan)
    .worker(50, 'fixer fixes:c1-1')
    .add('fix.recorded', fixAnswer(worker(50)))
    .add('tree.revised', fixRevision(worker(50)))
    .add('fixes.replanned', noSecondRound)
    .add('worktree.checked', endCheck('fixes'), 2)
    .finish('fixes');

/**
 * A whole fix run up to its report: the lint check rewrites the changed
 * file at baseline and test fails there; c1 applies RIPPLE-1 with a
 * correction, a validation, a drift line and a test, and leaves a stray,
 * which every later worktree check lists; lint fails after the fixes, the repair makes it pass and finds every
 * failure of test there before the fixes, and test still fails; SWEEP-1
 * is held for the author.
 */
export function fixRun(): History {
  return withFixPass(mergeRanked())
    .start('baseline-checks')
    .add('check.ran', checkRun('baseline-checks', 'build'))
    .add('check.ran', checkRun('baseline-checks', 'lint'))
    .add('tree.revised', { phase: 'baseline-checks', source: { kind: 'check', check: 'lint' }, change: { findings: [], message: { subject: 'chore: apply the lint check\'s rewrite', body: 'b' } }, files: [{ path: 'src/a.ts', status: 'modified', before: { blob: reference('a') }, beforeSymlink: false, symlink: false, after: { blob: reference('5') } }] })
    .add('check.ran', checkRun('baseline-checks', 'test', 'failed'))
    .finish('baseline-checks')
    .start('fixes')
    .add('fixes.planned', fixPlan)
    .worker(50, 'fixer fixes:c1-1')
    .add('fix.recorded', fixAnswer(worker(50), {
      findings: [{
        id: 'RIPPLE-1', status: 'applied', file: 'src/a.ts', line: 4, note: 'guarded the null before its use', message: { subject: 'fix: Guard the null in parse', body: 'Why.' },
        files: ['src/a.ts', 'test/a.test.ts'],
        corrections: [{ file: 'src/a.ts', anchor: 'parse', claim: 'parse is at line 4', fact: 'it moved to line 6', evidence: 'git blame' }],
        validation: [{ method: 'old-code', source: 'test/a.test.ts', evidence: 'failed on the old code for the null, passed on the fix' }],
        requiredFiles: [],
      }],
      drift: [{ file: 'README.md', what: 'parse no longer throws on null' }],
      tests: [{ file: 'test/a.test.ts', covers: 'parse(null) returns 0' }],
    }))
    .add('tree.revised', { ...fixRevision(worker(50)), change: { findings: ['RIPPLE-1'], message: { subject: 'fix: Guard the null in parse', body: 'Why.' } }, files: [
      { path: 'src/a.ts', status: 'modified', before: { blob: reference('a') }, beforeSymlink: false, symlink: false, after: { blob: reference('f') } },
      { path: 'test/a.test.ts', status: 'created', before: null, beforeSymlink: false, symlink: false, after: { blob: reference('7') } },
    ] })
    .add('worktree.checked', { ...endCheck('fixes'), strays: ['notes.txt'] }, 2)
    .finish('fixes')
    .start('checks', 1, ['notes.txt'])
    .add('check.ran', checkRun('checks', 'build'))
    .add('check.ran', checkRun('checks', 'lint', 'failed'))
    .add('check.ran', checkRun('checks', 'test', 'failed'))
    .finish('checks')
    .start('repair', 1, ['notes.txt'])
    .worker(60, 'fixer repair:repair')
    .add('fix.recorded', { ...fixAnswer(worker(60)), phase: 'repair', key: 'repair', findings: [{ id: 'lint', status: 'applied', file: 'src/a.ts', line: 4, note: 'formatted the guard', message: { subject: 'style: Format the guard', body: 'Why.' }, files: ['src/a.ts'], corrections: [], validation: [], requiredFiles: [] }, { id: 'test', status: 'deferred', file: 'test/a.test.ts', line: null, note: 'every failure was there before the fixes', message: null, files: [], corrections: [], validation: [], requiredFiles: [] }] })
    .add('tree.revised', { phase: 'repair', source: { kind: 'fix', key: 'repair', workerId: worker(60) }, change: { findings: ['lint'], message: { subject: 'style: Format the guard', body: 'Why.' } }, files: [{ path: 'src/a.ts', status: 'modified', before: { blob: reference('a') }, beforeSymlink: false, symlink: false, after: { blob: reference('8') } }] })
    .add('worktree.checked', { ...endCheck('repair'), strays: ['notes.txt'] }, 2)
    .finish('repair')
    .start('repair-checks', 1, ['notes.txt'])
    .add('check.ran', checkRun('repair-checks', 'build'))
    .add('check.ran', checkRun('repair-checks', 'lint'))
    .add('check.ran', checkRun('repair-checks', 'test', 'failed'))
    .finish('repair-checks')
    // The report's start check, the run's last, at version 2, since version 1 records no strays.
    .add('phase.started', { phase: 'report', attempt: 1 })
    .add('worktree.checked', { phase: 'report', attempt: 1, moment: 'start', drifted: false, head: null, files: [], strays: ['notes.txt'] }, 2);
}

export const fixStatistics = {
  ...statistics,
  phases: [
    ...statistics.phases.filter((row) => row.phase !== 'report'),
    ...(['baseline-checks', 'fixes', 'checks', 'repair', 'repair-checks', 'report'] as const).map((phase) => ({ phase, workers: ['fixes', 'repair'].includes(phase) ? 1 : 0, seconds: 8, costUsd: null, costUnreported: 0, inputTokens: null, cachedInputTokens: null, outputTokens: null })),
  ],
};

/**
 * The same history surveyed first: configured at version 3 under
 * `userRules`, with the fix pass when the history has it, and the survey
 * phase's events, which `survey` adds, before its first phase. A version 1
 * plan of checks is left out, since a surveyed run plans its checks in its
 * survey.
 */
export function withSurvey(history: History, survey: (history: History) => History, userRules: 'ignore' | 'apply' | 'judge' = 'judge'): History {
  const surveyed = new History();
  for (const event of history.events) {
    if (event.kind === 'checks.planned' && event.version === 1) continue;
    if (event.kind !== 'review.configured') {
      surveyed.add(event.kind, event.payload, event.version);
      continue;
    }
    surveyed.add('review.configured', { fix: false, checks: null, fixes: null, ...(event.payload as object), survey: { userRules } }, 3);
    survey(surveyed);
  }
  return surveyed;
}

/** The commands a quiet survey of a fix run chooses, as `surveyedCheck` states them: the ones these histories run, npm's build, lint and test, and no typecheck. */
const quietCommands: readonly (readonly [kind: string, command: string | null])[] = [['build', 'npm run build'], ['typecheck', null], ['lint', 'npm run lint'], ['test', 'npm run test']];

/** The checks a quiet survey of a fix run answers, one per kind. */
export const quietSurveyedChecks = (): Record<string, unknown>[] => quietCommands.map(([kind, command]) => surveyedCheck(kind, command));

/** The plan those checks give, as `checks.planned@2` records it. */
export const quietPlannedChecks = {
  checks: quietCommands.map(([kind, command]) => (command === null
    ? { kind, command: null, origin: 'none', reason: `no ${kind} step`, source: null }
    : { kind, command, origin: 'survey', reason: null, source: { path: '.github/workflows/ci.yml', quote: `run: ${command}`, basis: 'stated' } })),
};

/**
 * A survey that names no convention source and, in a fix run, chooses
 * `quietCommands` and plans them, so a surveyed fix run runs the checks
 * the unsurveyed histories pinned.
 */
export const quietSurvey = (fix: boolean) => (history: History): History => {
  history.start('survey').worker(80, 'surveyor survey:survey').add('survey.recorded', surveyAnswer(worker(80), fix ? { checks: quietSurveyedChecks() } : {}));
  if (fix) history.add('checks.planned', quietPlannedChecks, 2);
  return history.finish('survey');
};

/** The decisions of these histories: RIPPLE-1, CONFIRMED with SWEEP-2 merged in, to fix; SWEEP-1, a PLAUSIBLE design finding, left as outside the change. */
export const decisions = [
  { id: 'RIPPLE-1', decision: 'fix', grounds: 'parse reads the null on an empty input, at lines 4 and 7', fix: { approach: 'guard the null once, before parse reads it', rejected: [{ option: 'catch the throw in each caller', reason: 'leaves the null in parse' }] }, leave: null, ask: null, departure: null },
  { id: 'SWEEP-1', decision: 'leave', grounds: 'the helper would edit only lines the change does not touch', fix: null, leave: { reason: 'outside-change-not-regression', supersededBy: null }, ask: null, departure: null },
];

/** The origin of a decision as `decisions.recorded@3` records it, with a basis that cites code. */
export const originOfValue = (value: string, basis = `compared the base with the head at src/a.ts:4 (${value})`): Record<string, unknown> => ({ value, basis });

/** The decisions of these histories at version 3 (R1 of the origin of a finding): each settles no choice; RIPPLE-1 is `introduced`, and SWEEP-1, left as outside the change, is `existing`. */
export const originDecisions: readonly Record<string, unknown>[] = decisions.map((decision) => ({ ...decision, settled: [], origin: originOfValue(decision.id === 'RIPPLE-1' ? 'introduced' : 'existing') }));

/**
 * The same history with its decisions recorded at version 3, as the
 * engine of the origin of a finding records them: `decided`, each with
 * its settled choices and its origin, and `addedLines`. The history must
 * decide (`decidedOf`).
 */
export function withOrigins(history: History, decided: readonly unknown[] = originDecisions, addedLines: readonly string[] = []): History {
  const result = new History();
  for (const event of history.events) {
    if (event.kind !== 'decisions.recorded') {
      result.add(event.kind, event.payload, event.version);
      continue;
    }
    result.add('decisions.recorded', { workerId: (event.payload as { workerId: string }).workerId, decisions: decided, addedLines }, 3);
  }
  return result;
}

/** An ask whose default edits the code (`edits`) or keeps it as it is. */
export const askDecision = (id: string, edits: boolean): Record<string, unknown> => ({
  id,
  decision: 'ask',
  grounds: 'nothing in the repository states which behavior is meant',
  fix: null,
  leave: null,
  ask: {
    question: 'Should parse accept an empty input?',
    options: [
      { option: edits ? 'reject it with an error' : 'keep accepting it', cost: 'callers that pass one now see the change', rule: 'parse rejects an empty input', edits },
      { option: 'accept it and return an empty result', cost: 'an empty input passes silently', rule: 'parse accepts an empty input', edits: true },
    ],
    recommended: 1,
    applied: 0,
    searched: ['the change\'s commit message', 'README.md', 'test/a.test.ts'],
  },
  departure: null,
});

/**
 * The same history with the decision step: configured at version 5, so
 * its decision phase runs, and that phase's events after merge and rank,
 * the decider deciding as `decided` says; with `decided` null, no decision
 * phase event, for a history that stops before it. The history must be
 * surveyed (`withSurvey`), since every run with the decision step is.
 */
export function withDecisions(history: History, decided: readonly unknown[] | null = decisions): History {
  const result = new History();
  for (const event of history.events) {
    if (event.kind === 'review.configured') {
      assert.ok(event.version >= 3, 'a run with the decision step is surveyed');
      result.add('review.configured', { codex: null, ...(event.payload as object) }, 5);
      continue;
    }
    result.add(event.kind, event.payload, event.version);
    const finished = event.payload as { phase?: string; outcome?: string };
    if (decided !== null && event.kind === 'phase.finished' && finished.phase === 'merge-rank' && finished.outcome !== 'blocked') {
      result.start('decision').worker(45, 'decider decision:decision').add('decisions.recorded', { workerId: worker(45), decisions: decided }).finish('decision');
    }
  }
  return result;
}

/** The history surveyed quietly and decided as `decided` says (`withDecisions`): a run as the engine now records one. */
export function decidedOf(history: History, decided: readonly unknown[] | null = decisions): History {
  const configuredEvent = history.events.find((event) => event.kind === 'review.configured');
  const fix = (configuredEvent?.payload as { fix?: boolean } | undefined)?.fix === true;
  return withDecisions(withSurvey(history, quietSurvey(fix)), decided);
}

/** A read-only run as the engine now records one: surveyed, decided as `decided` says, and its report written. */
export const readOnlyReported = (decided: readonly unknown[] = decisions): History => decidedOf(reported(), decided);

/** The fix pass a read-only run is continued into, as `fix.pinned@1` records it: the policy's timeout and batch size, and the flags' plan of the checks or none. */
export const pin = (plannedChecks: readonly unknown[] | null = null): Record<string, unknown> => ({ checks: { timeoutMs: 300_000 }, fixes: { batchSize: 4 }, plannedChecks });

/** Every kind settled by a flag, as a plan made with the pin records it: a command for each, none for typecheck, which `--no-check` drops. */
export const flagPlan = [
  { kind: 'build', command: 'npm run build', origin: 'flag', reason: null, source: null },
  { kind: 'typecheck', command: null, origin: 'flag', reason: 'dropped by --no-check', source: null },
  { kind: 'lint', command: 'npm run lint', origin: 'flag', reason: null, source: null },
  { kind: 'test', command: 'npm run test', origin: 'flag', reason: null, source: null },
];

/** The read-only run continued into the fix pass, with its checks left to the survey (R6 of fix pass continuation). */
export const continuedRun = (decided: readonly unknown[] = decisions): History => readOnlyReported(decided).add('fix.pinned', pin());

/** The continued run's survey asked again, at its second attempt: the conventions the first answer named stand, the answer adds the checks, and they are planned. */
export const continuedSurvey = (history: History): History =>
  history.start('survey', 2).worker(81, 'surveyor survey:survey').add('survey.recorded', surveyAnswer(worker(81), { checks: quietSurveyedChecks() })).add('checks.planned', quietPlannedChecks, 2).finish('survey', 'completed', 2);

/** The continued run through its fix pass to its second report, with the one patch of c1-1's revision. */
export const continuedToReport = (): History =>
  checksPhase(
    checksPhase(continuedSurvey(continuedRun()), 'baseline-checks')
      .start('fixes')
      .add('fixes.planned', fixPlan)
      .worker(50, 'fixer fixes:c1-1')
      .add('fix.recorded', fixAnswer(worker(50)))
      .add('tree.revised', fixRevision(worker(50)))
      .add('fixes.replanned', noSecondRound)
      .add('worktree.checked', endCheck('fixes'), 2)
      .finish('fixes'),
    'checks',
  )
    .start('repair').finish('repair')
    .start('repair-checks').finish('repair-checks')
    .start('report', 2)
    .add('report.written', { report: reference('9', 4096), statistics, patches: [reference('1')] }, 4)
    .finish('report', 'completed', 2);

/** The rule RIPPLE-1's fix departs from in the answered histories, as `decisions.recorded@1` names a departure. */
export const departure = { rule: 'parse throws on a null input', source: 'docs/parse.md', reason: 'every caller passes the null on an empty input' };

/**
 * The decisions of a fix run a person can answer: RIPPLE-1 as `ripple`
 * says, a fix that departs from a rule unless another is given; SWEEP-1 an
 * ask whose default keeps the code, so no fixer sees it.
 */
export const answerableDecisions = (ripple: Record<string, unknown> = { ...decisions[0], departure }): unknown[] => [ripple, askDecision('SWEEP-1', false)];

/** The finding c1-1's fixer answers RIPPLE-1 with in the answered histories, with `status`. */
const rippleAnswered = (status: string): Record<string, unknown> => ({ id: 'RIPPLE-1', status, file: 'src/a.ts', line: 4, note: `RIPPLE-1 ${status}`, message: status === 'applied' ? { subject: 'fix: Guard the null', body: 'Why.' } : null, files: status === 'applied' ? ['src/a.ts'] : [], corrections: [], validation: [], requiredFiles: [] });

/**
 * A decided fix run to its report, as the engine now records one: c1-1's
 * fixer answers RIPPLE-1 with `status` and, when it applied it, revises
 * src/a.ts; the checks run after a revision; the repair has nothing to
 * repair; the report holds a patch per revision. SWEEP-1 is held.
 */
export function decidedFixRun(decided: readonly unknown[] = answerableDecisions(), status = 'applied'): History {
  const applied = status === 'applied';
  const history = checksPhase(decidedOf(withFixPass(mergeRanked()), decided), 'baseline-checks')
    .start('fixes')
    .add('fixes.planned', fixPlan)
    .worker(50, 'fixer fixes:c1-1')
    .add('fix.recorded', fixAnswer(worker(50), { findings: [rippleAnswered(status)] }));
  if (applied) history.add('tree.revised', fixRevision(worker(50)));
  history.add('fixes.replanned', noSecondRound).add('worktree.checked', endCheck('fixes'), 2).finish('fixes');
  const checked = applied ? checksPhase(history, 'checks') : history.start('checks').finish('checks');
  return checked
    .start('repair').finish('repair')
    .start('repair-checks').finish('repair-checks')
    .start('report')
    .add('report.written', { report: reference('9', 4096), statistics, patches: applied ? [reference('1')] : [] }, 4)
    .finish('report');
}

/** A person's answer as `answer.recorded@1` records it: an option by its index from 0, or accept or reject, with the note. */
export const answer = (id: string, given: number | 'accept' | 'reject', note: string | null = null): Record<string, unknown> => ({ id, answer: typeof given === 'number' ? { kind: 'option', option: given } : { kind: given }, note });

/** The answer pass's fixer's recorded answer for pass `n`, each finding with its status. */
export const passAnswer = (workerId: string, n: number, findings: readonly (readonly [id: string, status: string])[]): Record<string, unknown> => ({
  phase: 'answer', key: `pass-${String(n)}`, workerId,
  findings: findings.map(([id, status]) => ({ id, status, file: 'src/a.ts', line: 4, note: `${id} answered`, message: status === 'applied' ? { subject: `fix: Answer ${id}`, body: 'The author answered.' } : null, files: status === 'applied' ? ['src/a.ts'] : [], corrections: [], validation: [], requiredFiles: [] })),
  drift: [], tests: [], suite: { result: 'pass', command: 'npm test', failures: '' }, violations: [],
});

/** The revision the answer pass `n` made of src/a.ts for one finding. */
export const passRevision = (workerId: string, n: number, id: string, after = reference('6')): Record<string, unknown> => ({
  phase: 'answer',
  source: { kind: 'fix', key: `pass-${String(n)}`, workerId },
  change: { findings: [id], message: { subject: `fix: Answer ${id}`, body: 'The author answered.' } },
  files: [{ path: 'src/a.ts', status: 'modified', before: { blob: reference('f') }, beforeSymlink: false, symlink: false, after: { blob: after } }],
});

/**
 * The answer pass numbered `n` run on a history whose pass is open, to its
 * report: its fixer answers each finding with its status and revises
 * src/a.ts for each one it applied, the checks run again after a revision
 * at the attempts the pass opened them at, and the next report is written
 * with a patch per revision of the run, `patches` of them.
 */
export function passToReport(history: History, n: number, findings: readonly (readonly [id: string, status: string])[], patches: number): History {
  const workerId = worker(70 + n);
  history.start('answer', n).worker(70 + n, `fixer answer:pass-${String(n)}`).add('fix.recorded', passAnswer(workerId, n, findings), 2);
  const applied = findings.filter(([, status]) => status === 'applied').map(([id]) => id);
  for (const id of applied) history.add('tree.revised', passRevision(workerId, n, id), 2);
  history.add('worktree.checked', endCheck('answer', n), 5).finish('answer', 'completed', n);
  history.start('answer-checks', n);
  if (applied.length > 0) for (const kind of ['build', 'lint', 'test']) history.add('check.ran', checkRun('answer-checks', kind, 'passed', n), 2);
  return history.finish('answer-checks', 'completed', n)
    .start('report', n + 1)
    .add('report.written', { report: reference(String(n), 4096 + n), statistics, patches: Array.from({ length: patches }, (_, index) => reference(String.fromCharCode(97 + index))) }, 5)
    .finish('report', 'completed', n + 1);
}

/**
 * A recorded plan's checks as the fold holds them (R11 of the
 * configuration): a flag's, at version 1 or 2, as a setting of the flag
 * layer; any other with no layer; and a version 1 check, which names no
 * source, with a null one.
 */
export const foldedChecks = (checks: readonly Record<string, unknown>[]): Record<string, unknown>[] =>
  checks.map((check) => ({ source: null, ...check, ...(check.origin === 'flag' ? { origin: 'setting', layer: 'flag' } : { layer: null }) }));

/** What a version 6 configuration records of a run with no file and no setting flag: every recorded setting at its default (R6 of the configuration). */
export const settingsBlock = (fix: boolean, change: Record<string, unknown> = {}): Record<string, unknown> => ({
  files: [],
  repository: { state: 'absent', commit: '1'.repeat(40), edited: false },
  values: { 'review.base': null, 'scope.default': 'auto', 'scope.exclude': [], 'tools.path': [], ...(fix ? { 'checks.build': null, 'checks.typecheck': null, 'checks.lint': null, 'checks.test': null } : {}) },
  layers: {
    'review.base': 'default', 'scope.default': 'default', 'scope.exclude': 'default', 'tools.path': 'default', 'conventions.user_rules': 'default', 'budget.usd': 'default', 'run.concurrency': 'default',
    'runtimes.claude.strong': 'default', 'runtimes.claude.fast': 'default', 'runtimes.claude.executable': 'default', 'runtimes.claude.args': 'default',
    ...(fix ? { 'checks.build': 'default', 'checks.typecheck': 'default', 'checks.lint': 'default', 'checks.test': 'default', 'checks.timeout_minutes': 'default' } : {}),
  },
  notFollowed: [],
  ignored: [],
  ...change,
});

/** A run configured at version 6, surveyed and deciding, read-only unless `fix`, with the settings block `settings` gives over the default one. */
export const settingsConfigured = (fix = false, settings: Record<string, unknown> = {}, change: Record<string, unknown> = {}): History =>
  new History().add('run.created', { worktree: '/w' }).add('scope.captured', scope).add('review.configured', {
    ...configurationV3,
    ...(fix ? { fix: true, checks: { timeoutMs: 600_000 }, fixes: { batchSize: 4 } } : {}),
    codex: null,
    settings: settingsBlock(fix, settings),
    ...change,
  }, 6);

/** The answer of the documentation step's worker, each item with its status, editing `files` for an applied one. */
export const documentationAnswer = (workerId: string, items: readonly (readonly [id: string, status: string])[], change: Record<string, unknown> = {}): Record<string, unknown> => ({
  phase: 'documentation', key: 'documentation', workerId,
  findings: items.map(([id, status]) => ({ id, status, file: 'docs/testing.md', line: null, note: `${id} ${status}`, message: status === 'applied' ? { subject: `docs: Bring ${id} in line`, body: 'The fixes changed the behavior it states.' } : null, files: status === 'applied' ? ['docs/testing.md'] : [], corrections: [], validation: [], requiredFiles: [] })),
  drift: [], tests: [], suite: { result: 'not-run', command: '', failures: '' }, violations: [],
  ...change,
});

/** How these histories read a `drift` line's path, as `planPathOf` reads it against a worktree that holds every path: its normalized spelling, or none for a path a claim could not record. */
export const historyPath = (file: string): string | null => {
  const path = normalizeFileName(file.trim());
  return isClaimablePath(path) ? path : null;
};

/** The items a history's fixes give the documentation step, as the controller plans them with `historyPath`. */
export const documentationItems = (history: History): DocumentationItem[] => documentationItemsOf(history.review().fix!, historyPath);

/**
 * The documentation step as a run with it records it after its fixes: the
 * phase started, and when the fixes revised the tree, its plan, its
 * worker answering every item already applied, so it revises nothing and
 * the patches of the run stay the fixes', and the end check; then the
 * phase finished.
 */
export const documentationAnswered = (history: History): History => {
  history.start('documentation');
  if (!history.review().fix!.revisions.some((revision) => revision.phase === 'fixes')) return history.finish('documentation');
  const items = documentationItems(history);
  return history
    .add('documentation.planned', { items })
    .worker(55, 'documentation documentation:documentation')
    .add('fix.recorded', documentationAnswer(worker(55), items.map((item) => [item.id, 'already-applied'])), 3)
    .add('worktree.checked', endCheck('documentation'), 7)
    .finish('documentation');
};

/**
 * The same history with the documentation step (TD4 of the documentation
 * step): configured at version 7, the version 6 payload with the
 * settings at their defaults when the history recorded none, and the
 * documentation phase as `step` records it once the fixes finish, as
 * `documentationAnswered` does by default, or no event of it when `step`
 * is null, for a history that stops before it. The history must decide
 * (`decidedOf`), since every run with the step does.
 */
export function withDocumentationStep(history: History, step: ((history: History) => History) | null = documentationAnswered): History {
  const result = new History();
  for (const event of history.events) {
    if (event.kind === 'review.configured') {
      assert.ok(event.version >= 5, 'a run with the documentation step is surveyed and decides');
      const payload = event.payload as { readonly fix: boolean };
      result.add('review.configured', { settings: settingsBlock(payload.fix), ...payload }, 7);
      continue;
    }
    result.add(event.kind, event.payload, event.version);
    const finished = event.payload as { phase?: string; outcome?: string };
    if (step !== null && event.kind === 'phase.finished' && finished.phase === 'fixes' && finished.outcome !== 'blocked') step(result);
  }
  return result;
}

/**
 * The same history with the checks on the base (TD8 of the facts before a
 * merge): its configuration, recorded at version 7 with the documentation
 * step (`withDocumentationStep`), recorded at version 8 instead, whose
 * payload is the same.
 */
export function withBaseChecks(history: History): History {
  const result = new History();
  for (const event of history.events) {
    if (event.kind === 'review.configured') assert.equal(event.version, 7, 'a run with the checks on the base has the documentation step');
    result.add(event.kind, event.payload, event.kind === 'review.configured' ? 8 : event.version);
  }
  return result;
}

/**
 * The same history with runs on the record (TD6 of runs on the record):
 * its configuration, recorded at version 8 (`withBaseChecks`), recorded at
 * version 9 instead, whose payload is the same, and each verdict recorded
 * at version 2 with `change` over the basis `traced` and no run, as a
 * verifier of such a run records a verdict that rests on no run.
 */
export function withCitedRuns(history: History, change: Record<string, unknown> = {}): History {
  const result = new History();
  for (const event of history.events) {
    if (event.kind === 'review.configured') assert.equal(event.version, 8, 'a run with runs on the record has the checks on the base');
    if (event.kind === 'verdicts.recorded') {
      const payload = event.payload as { readonly verdicts: readonly Record<string, unknown>[] };
      result.add(event.kind, { ...payload, verdicts: payload.verdicts.map((verdict) => ({ ...verdict, basis: 'traced', runs: [], ...change })) }, 2);
      continue;
    }
    result.add(event.kind, event.payload, event.kind === 'review.configured' ? 9 : event.version);
  }
  return result;
}

/** One run a verdict cites as `verdicts.recorded@2` records it, found at place `at` of its verifier's record. */
export const verdictRun = (at = 3, change: Record<string, unknown> = {}): Record<string, unknown> => ({ command: 'node probe-1.mjs', printed: ['TypeError: Cannot read properties of null'], probe: { blob: reference('9', 120), name: 'probe-1.mjs' }, at, exitCode: 1, ...change });

/**
 * A decided fix run with the documentation step and the checks on the
 * base, through its checks after the fixes: each check passes before the
 * fixes and after them unless `before` and `after` say otherwise, so a
 * kind that fails in both is due on the base. c1-1's fixer applies
 * RIPPLE-1 and revises src/a.ts.
 */
export function checkedForBase(before: Readonly<Record<string, string>>, after: Readonly<Record<string, string>>): History {
  const fixesDone = withBaseChecks(withDocumentationStep(checksPhase(decidedOf(withFixPass(mergeRanked())), 'baseline-checks', before), null))
    .start('fixes').add('fixes.planned', fixPlan).worker(50, 'fixer fixes:c1-1').add('fix.recorded', fixAnswer(worker(50))).add('tree.revised', fixRevision(worker(50)))
    .add('fixes.replanned', noSecondRound).add('worktree.checked', endCheck('fixes'), 2).finish('fixes');
  return checksPhase(documentationAnswered(fixesDone), 'checks', after);
}

/** A run on the base at versions 2 and 4: its start, then its run with the outcome given, and the run it replaces, if any. */
export function ranOnBase(history: History, kind: string, outcome = 'failed', attempt = 1, replaces: Record<string, unknown> | null = null, change: Record<string, unknown> = {}): History {
  const command = plannedChecks.checks.find((check) => check.kind === kind)?.command ?? 'none';
  return history.add('check.started', { phase: 'base-checks', attempt, kind, command }, 2).add('check.ran', { ...checkRun('base-checks', kind, outcome, attempt), replaces, ...change }, 4);
}

/** The documentation step as a run with it records it, its worker answering each item with the status `items` gives and the fields `change` gives, such as its own `drift`. */
export const documentationStepAnswering = (items: readonly (readonly [id: string, status: string])[], change: Record<string, unknown> = {}) => (history: History): History => {
  history.start('documentation');
  history.add('documentation.planned', { items: documentationItems(history) });
  return history.worker(55, 'documentation documentation:documentation').add('fix.recorded', documentationAnswer(worker(55), items, change), 3).add('worktree.checked', endCheck('documentation'), 7).finish('documentation');
};

/**
 * A decided fix run with the documentation step, to its report: c1-1's
 * fixer applies RIPPLE-1, revises src/a.ts and reports `drift`; `step`
 * records the documentation phase after the fixes; the checks pass after
 * them, the repair has nothing to repair, and the report holds a patch per
 * revision. The decisions are `decided`, a departure and a question by
 * default, as `decidedFixRun`'s are.
 */
export function documentedFixRun(drift: readonly { readonly file: string; readonly what: string }[] = [], step: (history: History) => History = documentationAnswered, decided: readonly unknown[] = answerableDecisions()): History {
  const history = withDocumentationStep(checksPhase(decidedOf(withFixPass(mergeRanked()), decided), 'baseline-checks'), null)
    .start('fixes').add('fixes.planned', fixPlan).worker(50, 'fixer fixes:c1-1')
    .add('fix.recorded', fixAnswer(worker(50), { findings: [rippleAnswered('applied')], drift })).add('tree.revised', fixRevision(worker(50)))
    .add('fixes.replanned', noSecondRound).add('worktree.checked', endCheck('fixes'), 2).finish('fixes');
  step(history);
  checksPhase(history, 'checks').start('repair').finish('repair').start('repair-checks').finish('repair-checks');
  const patches = history.review().fix!.revisions.length;
  return history.start('report').add('report.written', { report: reference('9', 4096), statistics, patches: Array.from({ length: patches }, (_, index) => reference(String(index + 1))) }, 4).finish('report');
}

/** The pull request the histories here review, as GitHub gave it at the capture (R3 of the review on the pull request). */
export const pullRequestFacts = { host: 'github.com', owner: 'octo', repository: 'parse', number: 42, url: 'https://github.com/octo/parse/pull/42', baseRef: 'main', title: 'Accept an empty input in parse', body: reference('9', 40) };

/** The scope of a run of that pull request as `scope.captured@3` records it: the range from GitHub's merge base to HEAD, with the pull request named by its number. */
export const pullRequestScope = {
  ...scope,
  mode: 'range',
  request: { range: { from: scope.base, to: 'HEAD', mergeBase: false }, paths: [], exclude: [], pullRequest: { number: 42, repository: null } },
  excluded: { paths: [], count: 0 },
  pullRequest: pullRequestFacts,
};

/** What a `review.configured@10` records of a read-only run with no file and no setting flag: version 2 of the record, every setting at its default, the language and gh among them. */
export const settingsBlockV2 = (change: Record<string, unknown> = {}): Record<string, unknown> => {
  const block = settingsBlock(false) as { values: Record<string, unknown>; layers: Record<string, unknown> };
  return settingsBlock(false, {
    values: { ...block.values, 'review.language': 'en', 'github.executable': 'gh', 'github.args': [] },
    layers: { ...block.layers, 'review.language': 'default', 'github.executable': 'default', 'github.args': 'default' },
    ...change,
  });
};

/**
 * The same history as a read-only run of a pull request (TD2, TD8 of the
 * review on the pull request): its scope captured at version 3 as
 * `pullRequestScope`, its configuration, recorded at version 9
 * (`withCitedRuns`), recorded at version 10 with `settingsBlockV2`, and,
 * when `explain` is given, the phase `explanation` after the decision
 * with what `explain` records between its start and its finish.
 */
export function withPullRequest(history: History, explain: ((history: History) => History) | null = null): History {
  const result = new History();
  for (const event of history.events) {
    if (event.kind === 'scope.captured') {
      result.add(event.kind, pullRequestScope, 3);
      continue;
    }
    if (event.kind === 'review.configured') {
      assert.equal(event.version, 9, 'a run of a pull request cites its runs');
      result.add(event.kind, { ...(event.payload as object), settings: settingsBlockV2() }, 10);
      continue;
    }
    result.add(event.kind, event.payload, event.version);
    const finished = event.payload as { phase?: string; outcome?: string };
    if (explain !== null && event.kind === 'phase.finished' && finished.phase === 'decision' && finished.outcome !== 'blocked') explain(result.start('explanation')).finish('explanation');
  }
  return result;
}

/** What keeps the PLAUSIBLE verdicts of these histories from CONFIRMED, as `verdicts.recorded@3` records it. */
export const unconfirmedFact = { kind: 'fact', text: 'whether a caller outside the change passes an empty input is not settled here' } as const;

/**
 * The same run of a pull request as one whose review reads as a report
 * (TD1, TD2 of the review that reads as a report): configured at version
 * 11, each verdict recorded at version 3 with `notes` over it, by default
 * `unconfirmedFact` for a PLAUSIBLE verdict and no choice left to the
 * author, and its explanation recorded at version 2.
 */
export function withReportForm(history: History, notes: (verdict: Record<string, unknown>) => Record<string, unknown> = (verdict) => ({ unconfirmed: verdict.verdict === 'PLAUSIBLE' ? unconfirmedFact : null, authorChoice: null })): History {
  const result = new History();
  for (const event of history.events) {
    if (event.kind === 'review.configured') assert.equal(event.version, 10, 'a run whose review reads as a report explains its review');
    if (event.kind === 'verdicts.recorded') {
      const payload = event.payload as { readonly verdicts: readonly Record<string, unknown>[] };
      result.add(event.kind, { ...payload, verdicts: payload.verdicts.map((verdict) => ({ ...verdict, ...notes(verdict) })) }, 3);
      continue;
    }
    const version = event.kind === 'review.configured' ? 11 : event.kind === 'explanation.recorded' ? 2 : event.version;
    result.add(event.kind, event.payload, version);
  }
  return result;
}

/** The history of a run whose review reads as a report (`withReportForm`), configured at version 12 instead, so its review opens with the core of the change and its explanation is recorded at version 3 (TD1, TD2 of the core of the change on the pull request). */
export function withCoreForm(history: History, notes?: (verdict: Record<string, unknown>) => Record<string, unknown>): History {
  const result = new History();
  for (const event of withReportForm(history, notes).events) {
    const version = event.kind === 'review.configured' ? 12 : event.kind === 'explanation.recorded' ? 3 : event.version;
    result.add(event.kind, event.payload, version);
  }
  return result;
}

/**
 * The history with the run configured at `review.configured@13`, whose
 * writer writes every sentence of the review, and its explanation
 * recorded at version 4 (TD1, TD2 of the review in the writer's words):
 * `withCoreForm`'s history, which version 13 keeps every rule of.
 */
export function withWrittenForm(history: History, notes?: (verdict: Record<string, unknown>) => Record<string, unknown>): History {
  const result = new History();
  for (const event of withCoreForm(history, notes).events) {
    const version = event.kind === 'review.configured' ? 13 : event.kind === 'explanation.recorded' ? 4 : event.version;
    result.add(event.kind, event.payload, version);
  }
  return result;
}

/** The writer's explanation as `explanation.recorded@1` records it, the worker's answer frozen, with `change` over it. */
export const explanation = (workerId: string | null, change: Record<string, unknown> = {}): Record<string, unknown> => ({ workerId, answer: reference('8', 300), dropped: [], unexplained: [], ...change });

/** The explanation phase as a writer that answers at once records it. */
export const writerAnswers = (history: History): History => history.worker(60, 'writer explanation:explanation').add('explanation.recorded', explanation(worker(60)));

/** A read-only run of a pull request through its decision, at version 10, before its explanation. */
export const pullRequestDecided = (): History => withPullRequest(withCitedRuns(withBaseChecks(withDocumentationStep(decidedOf(mergeRanked()), null))));

/** A read-only run of a pull request as this engine's ledger records one: decided, at version 10, explained as `explain` records it, and its report written. */
export const pullRequestReported = (explain: (history: History) => History = writerAnswers, decided: readonly unknown[] = decisions): History =>
  withPullRequest(withCitedRuns(withBaseChecks(withDocumentationStep(readOnlyReported(decided), null))), explain);

/** A publication of the run `run-1` that the histories here hold, as `publish.prepared@1` records it, with `change` over it. */
export const publication = (serial: number, change: Record<string, unknown> = {}): Record<string, unknown> => ({
  marker: `deep-review publication run-1 ${String(serial)}`,
  target: { host: pullRequestFacts.host, owner: pullRequestFacts.owner, repository: pullRequestFacts.repository, number: pullRequestFacts.number },
  commit: scope.head,
  payload: reference('7', 900),
  places: [{ finding: 'RIPPLE-1', place: 'line', reason: 'on-the-diff' }, { finding: 'SWEEP-1', place: 'body', reason: 'left' }],
  secrets: 0,
  ...change,
});

/** The account of `changeReading` as version 3 of `candidates.recorded` records it, with no condition (TD5 of the risk of a change). */
export const changeReadingV2 = (({ publicInterface: _publicInterface, wideEffect: _wideEffect, ...reading }) => reading)(changeReading);

/** An assessment as `assessment.recorded@1` records it: `medium`, at worst `high` by the one fact not confirmed, with two reasons and one condition that holds, with `change` over it. */
export const assessment = (workerId: string, change: Record<string, unknown> = {}): Record<string, unknown> => ({
  workerId,
  grade: 'medium',
  worstCase: 'high',
  summary: 'A caller of parse() that reads its result meets a null it never met before.',
  reasons: [
    { fact: 'parse() returns null for an empty input, where it threw before.', files: ['src/a.ts'] },
    { fact: 'The import of a file calls parse() and stores what it returns.', files: ['src/a.ts', 'src/import.ts'] },
  ],
  unconfirmed: [{ fact: 'Whether code outside the repository calls parse().', looked: 'every import of src/a.ts', effect: 'A caller that stores the result would lose what it stored, which is hard to undo.' }],
  publicInterface: { holds: true, what: 'parse() can now return null.', files: ['src/a.ts'] },
  wideEffect: { holds: false, what: null, files: [] },
  ...change,
});

/** The assessor's unit answered at once, as the finders' phase records it. */
export const assessorAnswers = (change: Record<string, unknown> = {}) => (history: History): History => history.worker(70, 'assessor finders:assessment').add('assessment.recorded', assessment(worker(70), change));

/** The assessor's unit failed twice, so the run goes on with no assessment (R13 of the risk of a change). */
export const assessorFails = (history: History): History => {
  for (const n of [70, 71]) {
    history.worker(n, 'assessor finders:assessment', { outcome: 'failed', output: null, error: 'The answer does not match the output schema' });
    history.add('attempt.failed', { phase: 'finders', key: 'assessment', workerId: worker(n), reason: 'failed: The answer does not match the output schema' });
  }
  return history.add('assessment.failed', { reason: '2 attempts did not complete: failed: The answer does not match the output schema; failed: The answer does not match the output schema' });
};

/**
 * The same history as a run that assesses the risk of its change (TD2 of
 * the risk of a change): its configuration, recorded at version 9
 * (`withCitedRuns`) or 13 (`withWrittenForm`), recorded at version 14 or
 * 15 instead, whose payload is the same; every record of candidates at
 * version 3, the triage's with `change`; its explanation at version 5; and
 * the assessor's unit right after the start of the finders' phase, as
 * `assess` records it.
 */
export function withAssessment(history: History, assess: (history: History) => History = assessorAnswers(), change: unknown = changeReadingV2): History {
  const result = new History();
  for (const event of history.events) {
    if (event.kind === 'review.configured') {
      assert.ok(event.version === 9 || event.version === 13, 'a run that assesses was configured at version 9 or 13 before');
      result.add(event.kind, event.payload, event.version === 9 ? 14 : 15);
      continue;
    }
    if (event.kind === 'candidates.recorded') {
      const payload = event.payload as { readonly phase: string };
      result.add(event.kind, { ...payload, change: payload.phase === 'triage' ? change : null }, 3);
      continue;
    }
    result.add(event.kind, event.payload, event.kind === 'explanation.recorded' ? 5 : event.version);
    if (event.kind === 'worktree.checked' && (event.payload as { readonly phase: string }).phase === 'finders') assess(result);
  }
  return result;
}

/** A read-only run of no pull request that assesses the risk of its change, at version 14, to its report. */
export const assessedReported = (assess?: (history: History) => History, decided: readonly unknown[] = decisions): History => withAssessment(withCitedRuns(withBaseChecks(withDocumentationStep(readOnlyReported(decided), null))), assess);

/** A read-only run of a pull request that assesses the risk of its change, at version 15, explained as `explain` records it, to its report. */
export const assessedPullRequest = (assess?: (history: History) => History, explain?: (history: History) => History, decided: readonly unknown[] = decisions): History => withAssessment(withWrittenForm(pullRequestReported(explain, decided)), assess);

/** What `review.configured@16` records of the settings (R1, TD1 of the review that approves): `settingsBlockV2`'s, with the policy of the review, `policy`, set by `layer`, at version 3 of the record. */
export const settingsBlockV3 = (policy = 'clean', layer = 'repository', change: Record<string, unknown> = {}): Record<string, unknown> => {
  const block = settingsBlockV2() as { values: Record<string, unknown>; layers: Record<string, unknown> };
  return settingsBlockV2({
    values: { ...block.values, 'review.approval': policy },
    layers: { ...block.layers, 'review.approval': layer },
    ...change,
  });
};

/**
 * The same history as a run that records the policy of its review (R1,
 * TD1 of the review that approves): its configuration, recorded at
 * version 15 (`assessedPullRequest`), recorded at version 16 with its
 * settings at version 3 of the record, `policy` set by `layer`.
 */
export function withApprovalPolicy(history: History, policy = 'clean', layer = 'repository', settings: Record<string, unknown> = {}): History {
  const result = new History();
  for (const event of history.events) {
    if (event.kind !== 'review.configured') {
      result.add(event.kind, event.payload, event.version);
      continue;
    }
    assert.equal(event.version, 15, 'a run that records its policy assesses the risk of its change and explains its review');
    result.add(event.kind, { ...(event.payload as object), settings: settingsBlockV3(policy, layer, settings) }, 16);
  }
  return result;
}

/** The decisions of a run that leaves each of its two findings, RIPPLE-1 and SWEEP-1, as outside the change: a run an approving policy can approve. */
export const leftAlone = decisions.map((decision) => ({ ...decision, decision: 'leave', grounds: 'the line is outside the change, which neither caused nor worsened it', fix: null, leave: { reason: 'outside-change-not-regression', supersededBy: null }, ask: null, departure: null }));

/** `leftAlone` with no settled choices and each finding `existing`: a run an approving policy can approve. */
export const leftExisting: readonly Record<string, unknown>[] = leftAlone.map((decision) => ({ ...decision, settled: [], origin: originOfValue('existing') }));

/** An assessment of `low`, at worst `low`, with no fact it could not confirm. */
export const lowRisk = assessorAnswers({ grade: 'low', worstCase: 'low', unconfirmed: [] });

/** A read-only run of a pull request at version 16 that records `policy`, assessed as `assess` records it and decided as `decided` says, to its report. */
export const approvingPullRequest = (policy = 'clean', assess?: (history: History) => History, decided: readonly unknown[] = decisions): History => withApprovalPolicy(assessedPullRequest(assess, undefined, decided), policy);

/** `block` with the 3 settings of the response (R5, R10 of what a review asks): each one `responses` gives, `act` otherwise, all set by its layer. */
const withResponseSettings = (block: Record<string, unknown>, responses: Responses): Record<string, unknown> => {
  const { values, layers } = block as { values: Record<string, unknown>; layers: Record<string, unknown> };
  const record = responsesRecord(responses);
  return { ...block, values: { ...values, ...record.values }, layers: { ...layers, ...record.layers } };
};

/** What `review.configured@18` records of the settings: `settingsBlockV3`'s, with the 3 settings of the response, at version 5 of the record. */
export const settingsBlockV5 = (responses: Responses = {}, policy = 'clean', layer = 'repository'): Record<string, unknown> => withResponseSettings(settingsBlockV3(policy, layer), responses);

/** What `review.configured@17` records of the settings: `settingsBlock`'s, with the 3 settings of the response, at version 4 of the record. */
export const settingsBlockV4 = (fix: boolean, responses: Responses = {}): Record<string, unknown> => withResponseSettings(settingsBlock(fix), responses);

/**
 * The same history as a run that records the 3 settings of the response
 * (R10, TD4 of what a review asks): a configuration at version 16, which
 * records the policy, recorded at version 18 with its settings at version
 * 5 of the record; one at version 14 recorded at version 17 with its
 * settings at version 4.
 */
export function withResponses(history: History, responses: Responses = {}): History {
  const result = new History();
  for (const event of history.events) {
    if (event.kind !== 'review.configured') {
      result.add(event.kind, event.payload, event.version);
      continue;
    }
    const payload = event.payload as { readonly fix: boolean; readonly settings: Record<string, unknown> };
    assert.ok(event.version === 16 || event.version === 14, 'a run that records the responses was configured at version 16 or 14 before');
    result.add(event.kind, { ...payload, settings: event.version === 16 ? withResponseSettings(payload.settings, responses) : settingsBlockV4(payload.fix, responses) }, event.version === 16 ? 18 : 17);
  }
  return result;
}

/** A read-only run of a pull request at version 18 with `responses`, which records `policy`, assessed as `assess` records it and decided at version 3 as `decided` says, each decision with its origin, `addedLines` naming the findings on a line the change added, to its report. */
export function respondingPullRequest(responses: Responses = {}, decided: readonly Record<string, unknown>[] = originDecisions, policy = 'clean', assess: (history: History) => History = lowRisk, addedLines: readonly string[] = []): History {
  const withoutOrigins = decided.map(({ settled: _settled, origin: _origin, ...decision }) => decision);
  return withResponses(withApprovalPolicy(withOrigins(assessedPullRequest(assess, undefined, withoutOrigins), decided, addedLines), policy), responses);
}

/** An earlier judgment as `origins.carried@1` records it: a person judged finding `finding` of run `run` `value`, with `change` over it. */
export const carriedEntry = (run: string, finding: string, value: string, change: Record<string, unknown> = {}): Record<string, unknown> => ({
  run,
  finding,
  number: 1,
  summary: 'parse reads a null on an empty input',
  place: { file: 'src/a.ts', line: 4 },
  value,
  note: null,
  at: '2026-12-05T00:00:00.000Z',
  decider: { value: 'existing', basis: 'the base holds the same division at src/a.ts:4' },
  follows: null,
  ...change,
});

/**
 * The same history with the earlier judgments `entries` carried before its
 * decisions (R22, R23 of what a review asks): `origins.carried@1` right
 * before `decisions.recorded`, which a run with an entry records at
 * version 4, each decision with the match `matches` gives it, or none.
 * The decisions must be of version 3 (`withOrigins`).
 */
export function withCarried(history: History, entries: readonly unknown[], matches: Readonly<Record<string, unknown>> = {}): History {
  const result = new History();
  for (const event of history.events) {
    if (event.kind !== 'decisions.recorded') {
      result.add(event.kind, event.payload, event.version);
      continue;
    }
    result.add('origins.carried', { entries });
    const payload = event.payload as { readonly decisions: readonly { readonly id: string }[] };
    if (entries.length === 0) result.add(event.kind, payload, event.version);
    else result.add(event.kind, { ...payload, decisions: payload.decisions.map((decision) => ({ ...decision, match: matches[decision.id] ?? null })) }, 4);
  }
  return result;
}

/**
 * A fix run at version 17 with `responses` to its report (R21 of what a
 * review asks): surveyed, decided at version 3 as `decided` says, each
 * decision with its origin, and assessed, its checks on the base and its
 * documentation step skipped; its plan holds every finding, since no
 * finding the settings leave goes to a fixer, so no fixer runs, no check
 * runs after the fixes, and the report holds no patch.
 */
export function respondingFixRun(responses: Responses, decided: readonly Record<string, unknown>[]): History {
  const withoutOrigins = decided.map(({ settled: _settled, origin: _origin, ...decision }) => decision);
  const reviewed = withResponses(withAssessment(withCitedRuns(withBaseChecks(withDocumentationStep(withOrigins(decidedOf(withFixPass(mergeRanked()), withoutOrigins), decided), null)))), responses);
  return checksPhase(reviewed, 'baseline-checks')
    .start('fixes')
    .add('fixes.planned', { routes: decided.map((decision) => ({ id: decision.id, route: 'held' })), clusters: [], batches: [] })
    .add('fixes.replanned', noSecondRound)
    .add('worktree.checked', endCheck('fixes'), 2)
    .finish('fixes')
    .start('documentation').finish('documentation')
    .start('checks').finish('checks')
    .start('base-checks').finish('base-checks')
    .start('repair').finish('repair')
    .start('repair-checks').finish('repair-checks')
    .start('report')
    .add('report.written', { report: reference('9', 4096), statistics, patches: [] }, 4)
    .finish('report');
}

/** `block` with the 2 settings of the related repositories (R1, R9 of a review that reads related repositories): the permitted list from the repository's file, or the default when it is empty, and the local clones from the operator's file, or the default. */
export const withRelatedSettings = (block: Record<string, unknown>, permitted: readonly string[], clones: readonly string[] = []): Record<string, unknown> => {
  const { values, layers } = block as { values: Record<string, unknown>; layers: Record<string, unknown> };
  return {
    ...block,
    values: { ...values, 'related.repositories': permitted, 'related.clones': clones },
    layers: { ...layers, 'related.repositories': permitted.length === 0 ? 'default' : 'repository', 'related.clones': clones.length === 0 ? 'default' : 'operator' },
  };
};

/**
 * The same history as a run that records the related repositories (TD9 of
 * a review that reads related repositories): a configuration at version 17
 * recorded at version 19, one at version 18 at version 20, each with
 * `permitted` and `clones`.
 */
export function withRelated(history: History, permitted: readonly string[], clones: readonly string[] = []): History {
  const result = new History();
  for (const event of history.events) {
    if (event.kind !== 'review.configured') {
      result.add(event.kind, event.payload, event.version);
      continue;
    }
    const payload = event.payload as { readonly settings: Record<string, unknown> };
    assert.ok(event.version === 17 || event.version === 18, 'a run that records the related repositories was configured at version 17 or 18 before');
    result.add(event.kind, { ...payload, settings: withRelatedSettings(payload.settings, permitted, clones) }, event.version + 2);
  }
  return result;
}

/**
 * The same history as a run configured at `review.configured@23` (TD4 of
 * a policy that approves with any worst case): a configuration at version
 * 18, which records a policy and the 3 settings of the response, recorded
 * at version 23 with its settings at version 10 of the record: the related
 * repositories and the context repositories at their defaults, and
 * `policy` set by the repository's file. With `version` 22, the same
 * settings at version 9 of the record, which an engine before that change
 * configured.
 */
export function withWorstCaseLimits(history: History, policy = 'minor-ok-any-worst-case', version: 22 | 23 = 23): History {
  const result = new History();
  for (const event of history.events) {
    if (event.kind !== 'review.configured') {
      result.add(event.kind, event.payload, event.version);
      continue;
    }
    const payload = event.payload as { readonly settings: Record<string, unknown> };
    assert.equal(event.version, 18, 'a run configured at version 23 records the policy and the 3 settings of the response');
    const { values, layers } = withRelatedSettings(payload.settings, []) as { values: Record<string, unknown>; layers: Record<string, unknown> };
    const settings = { ...payload.settings, values: { ...values, 'review.approval': policy, 'related.context': [] }, layers: { ...layers, 'review.approval': 'repository', 'related.context': 'default' } };
    result.add(event.kind, { ...payload, settings }, version);
  }
  return result;
}

/** A read-only run of a pull request at version 23, or at `version`, that records `policy`, assessed as `assess` records it and decided at version 3 as `decided` says, with `responses`, to its report. */
export const worstCaseLimitsPullRequest = (policy = 'minor-ok-any-worst-case', assess: (history: History) => History = lowRisk, decided: readonly Record<string, unknown>[] = originDecisions, responses: Responses = {}, version: 22 | 23 = 23): History =>
  withWorstCaseLimits(respondingPullRequest(responses, decided, 'clean', assess), policy, version);

/** The values of the 3 settings of the minor findings a history records, each set by the repository's file; a setting not given keeps its default (R1, R16 of the minor findings in the posted review). */
export interface MinorSettings {
  readonly all?: MinorValue;
  readonly fix?: MinorValue;
  readonly ask?: MinorValue;
}

/**
 * The same history as a run configured at `review.configured@24` (TD5 of
 * the minor findings in the posted review): a configuration at version 23
 * recorded at version 24, with its settings at version 11 of the record,
 * each of the 3 settings of the minor findings as `minor` gives it, set by
 * the repository's file, and its default otherwise. A setting that is not
 * given takes the value of the general setting when that is given, with
 * its layer, as the resolver gives it.
 */
export function withMinorSettings(history: History, minor: MinorSettings = {}): History {
  const result = new History();
  for (const event of history.events) {
    if (event.kind !== 'review.configured') {
      result.add(event.kind, event.payload, event.version);
      continue;
    }
    const payload = event.payload as { readonly settings: { readonly values: Record<string, unknown>; readonly layers: Record<string, unknown> } };
    assert.equal(event.version, 23, 'a run configured at version 24 was configured at version 23 before');
    const valueOf = (given: MinorValue | undefined): [MinorValue, string] => (given !== undefined ? [given, 'repository'] : minor.all !== undefined ? [minor.all, 'repository'] : ['individual', 'default']);
    const [fix, fixLayer] = valueOf(minor.fix);
    const [ask, askLayer] = valueOf(minor.ask);
    const values = { ...payload.settings.values, 'publish.minor.all': minor.all ?? null, 'publish.minor.fix': fix, 'publish.minor.ask': ask };
    const layers = { ...payload.settings.layers, 'publish.minor.all': minor.all === undefined ? 'default' : 'repository', 'publish.minor.fix': fixLayer, 'publish.minor.ask': askLayer };
    result.add(event.kind, { ...payload, settings: { ...payload.settings, values, layers } }, 24);
  }
  return result;
}

/** The same history with the finding `id` ranked at `severity`. */
export const withSeverity = (history: History, id: string, severity: string): History => reranked(history, (finding) => (finding.id === id ? { ...finding, severity } : finding));

/** A read-only run of a pull request at version 24 with `minor`, that records `policy`, assessed as `assess` records it and decided at version 3 as `decided` says, with RIPPLE-1, CONFIRMED, ranked minor, to its report. */
export const minorPullRequest = (minor: MinorSettings = {}, decided: readonly Record<string, unknown>[] = originDecisions, policy = 'clean', assess: (history: History) => History = lowRisk): History =>
  withMinorSettings(withSeverity(worstCaseLimitsPullRequest(policy, assess, decided), 'RIPPLE-1', 'minor'), minor);

/** The permitted list of the histories of the related repositories. */
export const permittedList = ['git.example.com/shop/billing-db', 'github.com/acme/**'];

/**
 * A run configured with `permitted`, up to the configuration: a read-only
 * run of a pull request at version 20, or a fix run at version 19, and
 * before its first phase.
 */
export function relatedConfigured(permitted: readonly string[] = permittedList, pullRequest = true): History {
  const source = pullRequest ? respondingPullRequest() : respondingFixRun({}, originDecisions);
  const upTo = source.events.findIndex((event) => event.kind === 'review.configured');
  const configuredOnly = new History();
  for (const event of source.events.slice(0, upTo + 1)) configuredOnly.add(event.kind, event.payload, event.version);
  return withRelated(configuredOnly, permitted);
}

/** The owner list of the histories of the related repositories of a listed owner. */
export const ownerList = ['github.com/acme'];

/**
 * The same history as a run that records the owner list (R1, TD9 of the
 * related repositories of a listed owner): a configuration of a run of no
 * pull request, at version 19 or 21, recorded at version 25, and one of a
 * run of a pull request, at version 20 or 24, recorded at version 26. A
 * setting that the older record does not have gets its default.
 */
export function withOwners(history: History, owners: readonly string[] = ownerList): History {
  const result = new History();
  for (const event of history.events) {
    if (event.kind !== 'review.configured') {
      result.add(event.kind, event.payload, event.version);
      continue;
    }
    const payload = event.payload as { readonly settings: { readonly values: Record<string, unknown>; readonly layers: Record<string, unknown> } };
    assert.ok([19, 20, 21, 24].includes(event.version), 'a run that records the owner list was configured at version 19, 20, 21 or 24 before');
    const pullRequest = event.version === 20 || event.version === 24;
    const defaults: Record<string, unknown> = { 'related.context': [], ...(pullRequest ? { 'publish.minor.all': null, 'publish.minor.fix': 'individual', 'publish.minor.ask': 'individual' } : {}) };
    const values = { ...defaults, ...payload.settings.values, 'related.owners': owners };
    const layers = { ...Object.fromEntries(Object.keys(defaults).map((name) => [name, 'default'])), ...payload.settings.layers, 'related.owners': owners.length === 0 ? 'default' : 'repository' };
    result.add(event.kind, { ...payload, settings: { ...payload.settings, values, layers } }, pullRequest ? 26 : 25);
  }
  return result;
}

/**
 * The same history as a run configured at `review.configured@27` (TD1,
 * TD2 of the review that gives requests): a configuration at version 26
 * recorded at version 27, with its settings at version 14 of the record,
 * whose form of the review is `form`, set by `layer`. With `requests`, an
 * explanation at version 5 is recorded at version 6, with no failure of the
 * language, since the writer of such a run gives the short texts too.
 */
export function withForm(history: History, form: PublishForm = 'report', layer = 'repository'): History {
  const result = new History();
  for (const event of history.events) {
    if (event.kind === 'explanation.recorded' && form === 'requests') {
      assert.equal(event.version, 5, 'a run at version 26 recorded its explanation at version 5');
      result.add(event.kind, { ...(event.payload as Record<string, unknown>), language: [] }, 6);
      continue;
    }
    if (event.kind !== 'review.configured') {
      result.add(event.kind, event.payload, event.version);
      continue;
    }
    const payload = event.payload as { readonly settings: { readonly values: Record<string, unknown>; readonly layers: Record<string, unknown> } };
    assert.equal(event.version, 26, 'a run configured at version 27 was configured at version 26 before');
    result.add(event.kind, { ...payload, settings: { ...payload.settings, values: { ...payload.settings.values, 'publish.form': form }, layers: { ...payload.settings.layers, 'publish.form': layer } } }, 27);
  }
  return result;
}

/** The run of `minorPullRequest` configured at version 27 with `form`, set by the repository's file, and the empty owner list. */
export const formPullRequest = (form: PublishForm = 'report', minor: MinorSettings = {}, decided: readonly Record<string, unknown>[] = originDecisions, policy = 'clean', assess: (history: History) => History = lowRisk): History =>
  withForm(withOwners(minorPullRequest(minor, decided, policy, assess), []), form);

/** A run configured with the owner list and, unless `permitted` gives it a value, the empty permitted list, up to the configuration: a read-only run of a pull request at version 26, or a fix run at version 25. */
export const ownersConfigured = (owners: readonly string[] = ownerList, permitted: readonly string[] = [], pullRequest = true): History => withOwners(relatedConfigured(permitted, pullRequest), owners);

/** An entry of the answer of the namer as `related.named@1` records it: accepted unless `change` says otherwise, from a commit message of the change. */
export const namedEntry = (repository: string, change: Record<string, unknown> = {}): Record<string, unknown> => ({
  repository,
  revision: { kind: 'tag', name: 'v2.3.0' },
  reason: `The change ports code from ${repository}.`,
  source: { kind: 'commit', commit: 'c'.repeat(40), quote: `Port close_month from ${repository} v2.3.0` },
  state: 'accepted',
  found: null,
  ...change,
});

/** The commit of a resolved entry at `place`, from the remote unless `change` says otherwise. */
export const resolvedEntry = (place: number, change: Record<string, unknown> = {}): Record<string, unknown> => ({ place, commit: String(place).repeat(40), by: 'remote', cause: null, detail: null, ...change });

/** The decisions at version 3 of a run that asks for 2 responses: the fix of RIPPLE-1 and an answer for SWEEP-1. */
export const fixAndAsk: readonly Record<string, unknown>[] = [originDecisions[0]!, { ...askDecision('SWEEP-1', false), settled: [], origin: originOfValue('existing') }];

/** The facts of the finding `id` as `values.recorded@1` holds them: no text of the change states its result, an edit removes the defect, and the cited lines show it, but for `change`. */
export const recordedValue = (id: string, change: Record<string, unknown> = {}): Record<string, unknown> => ({
  id,
  addedInformation: { value: 'not-stated', basis: `No text of the change names the result of ${id}.` },
  actionability: { value: 'removes', basis: 'A guard at src/a.ts:4 removes the failure.' },
  actionCost: { check: 'cited-lines', basis: 'src/a.ts:4 shows the read and the failure.' },
  ...change,
});

/** The added information of a finding whose result the description of the pull request states, but for `change`. */
export const statedResult = (change: Record<string, unknown> = {}): Record<string, unknown> => ({ value: 'already-stated', basis: 'The description names the result.', quote: 'parse stops with an error', source: { kind: 'pull-request' }, older: false, ...change });

/** The valuer's unit answered at once: `entries` recorded, and each of `refused` with its reason. */
export const valuerAnswers = (entries: readonly unknown[], refused: readonly unknown[] = []) => (history: History): History =>
  history.worker(90, 'valuer explanation:value').add('values.recorded', { workerId: worker(90), entries, refused });

/** The valuer's unit after 2 failed attempts, its failure recorded. */
export const valuerFails = (history: History): History => {
  for (const n of [91, 92]) {
    history.worker(n, 'valuer explanation:value', { outcome: 'failed', output: null, error: 'The answer does not match the output schema' });
    history.add('attempt.failed', { phase: 'explanation', key: 'value', workerId: worker(n), reason: 'failed: The answer does not match the output schema', fault: 'unit' }, 9);
  }
  return history.add('values.failed', { reason: 'failed: The answer does not match the output schema' });
};

/**
 * The same history as a run configured at `review.configured@28` (TD2 of
 * the review value of a finding): a configuration at version 27 recorded
 * at version 28, with what `settle` adds for the valuer's unit after the
 * writer's answer, before the explanation's phase finishes.
 */
export function withValuer(history: History, settle: (history: History) => History = (same) => same): History {
  let result = new History();
  for (const event of history.events) {
    if (event.kind === 'review.configured') assert.equal(event.version, 27, 'a run configured at version 28 was configured at version 27 before');
    if (event.kind === 'phase.finished' && (event.payload as { readonly phase: string }).phase === 'explanation') result = settle(result);
    result.add(event.kind, event.payload, event.kind === 'review.configured' ? 28 : event.version);
  }
  return result;
}

/** A read-only run of a pull request at version 28 with the form report, whose decider decided as `decided` says, with RIPPLE-1, CONFIRMED, ranked at `severity` and SWEEP-1 minor and unverified, to its report. */
export const valuedPullRequest = (settle: (history: History) => History, decided: readonly Record<string, unknown>[] = fixAndAsk, severity = 'major'): History =>
  withValuer(withSeverity(formPullRequest('report', {}, decided), 'RIPPLE-1', severity), settle);
