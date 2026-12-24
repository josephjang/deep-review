/**
 * What a run spent (R6, R9 of the read-only review): each finished worker's
 * usage through the runtime's neutral summary, summed over the run and per
 * phase, the wall time its workers ran, and how many workers spent money no
 * summary reports, with the phase read from the worker's launch label.
 *
 * A worker that timed out, or failed after its process started but before
 * the runtime printed its usage, and a worker lost with its engine, was
 * billed but reports no cost. Its cost is unknowable, so it is left out of
 * every sum and counted instead, and the report says the run cost more
 * than its totals show. A worker whose process never started, a failed
 * spawn, spent nothing and is not counted. The budget check (R6) counts
 * each finished worker of those at its per-worker budget instead, and
 * names the lost ones without charging them: see `budgetSpendOf`.
 */
import type { Spend } from '../checkpoint/events.ts';
import type { RunState, WorkerState } from '../checkpoint/fold.ts';
import { emptyUsageSummary, type RuntimeAdapter, type UsageSummary } from '../runtime/adapter.ts';
import { parseUnitLabel } from './labels.ts';
import { isCheckPhase, phases, type CheckPhase, type Phase } from './vocabulary.ts';

type Finished = Extract<WorkerState, { status: 'finished' }>;
type Lost = Extract<WorkerState, { status: 'lost' }>;
/** A worker that is over: finished with its receipt, or lost with its engine. */
export type SettledWorker = Finished | Lost;

const isFinished = (worker: WorkerState): worker is Finished => worker.status === 'finished';

/** The workers of a run that are over, finished or lost, in ledger order; a running worker has spent nothing the ledger can know yet. */
export function settledWorkers(state: RunState): SettledWorker[] {
  return Object.values(state.workers).filter((worker): worker is SettledWorker => worker.status !== 'running');
}

/** The neutral summary of a finished worker's usage; a usage that is not JSON, which a decoder never writes, summarizes as nothing. */
export function usageOf(worker: Finished, adapter: Pick<RuntimeAdapter, 'summarizeUsage'>): UsageSummary {
  if (worker.finish.usage === null) return emptyUsageSummary;
  try {
    return adapter.summarizeUsage(JSON.parse(worker.finish.usage));
  } catch {
    return emptyUsageSummary;
  }
}

/** A number summed over the workers that report it, or null when none does: a partial cost is still a cost the operator pays. */
function sumReported(values: readonly (number | null)[]): number | null {
  const reported = values.filter((value): value is number => value !== null);
  return reported.length === 0 ? null : reported.reduce((total, value) => total + value, 0);
}

/**
 * Round to the cent, half a cent up, so a sum of floating costs prints and
 * compares as money. The value in cents is first cut to twelve significant
 * digits: `1.005 * 100` is `100.49999999999999` in binary floating point,
 * and rounding that directly would lose the half cent.
 */
const cents = (value: number | null): number | null => (value === null ? null : Math.round(Number((value * 100).toPrecision(12))) / 100);

/**
 * The wall time a set of workers ran, in seconds: the length of the union of
 * their process intervals, so workers that ran at once count once and a gap
 * with no worker running counts not at all. An interval whose end precedes
 * its start, which a clock set back can record, counts as no time.
 */
function wallSeconds(workers: readonly Finished[]): number {
  const intervals = workers
    .map((worker) => ({ start: Date.parse(worker.finish.startedAt), end: Date.parse(worker.finish.endedAt) }))
    .filter((interval) => interval.end > interval.start)
    .sort((a, b) => a.start - b.start);
  let total = 0;
  let open: { start: number; end: number } | null = null;
  for (const interval of intervals) {
    if (open !== null && interval.start <= open.end) {
      open.end = Math.max(open.end, interval.end);
      continue;
    }
    if (open !== null) total += open.end - open.start;
    open = { ...interval };
  }
  if (open !== null) total += open.end - open.start;
  return total / 1000;
}

/**
 * What a set of settled workers spent together. The finished ones give the
 * count, the wall time and the sums; a lost one only adds to the count of
 * workers whose cost is unreported, since nothing observed how it ended. A
 * finished worker that reports no cost adds to that count only when its
 * process started: one that never started was billed nothing.
 */
export function spendOf(workers: readonly SettledWorker[], adapter: Pick<RuntimeAdapter, 'summarizeUsage' | 'capabilities'>): Spend {
  const finished = workers.filter(isFinished);
  const summaries = finished.map((worker) => usageOf(worker, adapter));
  const lost = workers.length - finished.length;
  return {
    workers: finished.length,
    seconds: Math.round(wallSeconds(finished) * 10) / 10,
    costUsd: cents(sumReported(summaries.map((summary) => summary.costUsd))),
    costUnreported: adapter.capabilities.costInUsd ? lost + finished.filter((worker, index) => summaries[index]!.costUsd === null && worker.finish.termination !== 'not-started').length : null,
    inputTokens: sumReported(summaries.map((summary) => summary.inputTokens)),
    cachedInputTokens: sumReported(summaries.map((summary) => summary.cachedInputTokens)),
    outputTokens: sumReported(summaries.map((summary) => summary.outputTokens)),
  };
}

/** What the run budget check counts, and what it could not price. */
export interface BudgetSpend {
  /** The USD the check compares with the run budget, or null on a runtime that reports no cost in USD, which has no run budget. */
  readonly usd: number | null;
  /** The finished workers that ran but reported no cost, each counted in `usd` at the per-worker budget its launch recorded. */
  readonly charged: number;
  /** The workers lost with an earlier engine: nothing observed how they ended or what they cost, so `usd` leaves them out. */
  readonly lost: number;
}

/**
 * The run's spend so far as the budget check counts it (R6): every cost a
 * finished worker reported, and, for a finished worker that ran (its
 * process started) but reported no cost, such as one that timed out or
 * failed before the runtime printed its usage, the per-worker budget its
 * launch recorded, the most the runtime let it spend. Without that charge a
 * run whose workers keep timing out would never reach its budget. A worker
 * lost with an earlier engine is counted apart and not charged, so that a
 * resume after an interruption is not blocked by workers that may have
 * spent little; a worker whose process never started spent nothing; and a
 * launch that recorded no per-worker budget, which a runtime that reports
 * cost in USD and caps each worker never makes, has none to charge.
 */
export function budgetSpendOf(state: RunState, adapter: Pick<RuntimeAdapter, 'summarizeUsage' | 'capabilities'>): BudgetSpend {
  if (!adapter.capabilities.costInUsd) return { usd: null, charged: 0, lost: 0 };
  const settled = settledWorkers(state);
  const finished = settled.filter(isFinished);
  let usd = 0;
  let charged = 0;
  for (const worker of finished) {
    const reported = usageOf(worker, adapter).costUsd;
    if (reported !== null) {
      usd += reported;
    } else if (worker.finish.termination !== 'not-started' && worker.launch.budgetUsd !== null) {
      usd += worker.launch.budgetUsd;
      charged += 1;
    }
  }
  return { usd: cents(usd), charged, lost: settled.length - finished.length };
}

/** A run's spend so far against the run budget in force, as the log names it: before a continuation's first launch (PD7 of fix pass continuation) and on each phase line. */
export function spendWords(spentUsd: number | null, budgetUsd: number | null): string {
  if (spentUsd === null) return 'no cost reported';
  return budgetUsd === null ? `spent ${spentUsd.toFixed(2)} USD, no run budget` : `spent ${spentUsd.toFixed(2)} USD of the ${budgetUsd.toFixed(2)} USD run budget`;
}

/** A span of milliseconds in whole minutes and seconds, as `12 min 5 s`; a span that is negative or not a number, which a clock set back or an unreadable time gives, as none. */
function minutesAndSeconds(ms: number): string {
  const total = Number.isFinite(ms) ? Math.max(0, Math.floor(ms / 1000)) : 0;
  return `${String(Math.floor(total / 60))} min ${String(total % 60)} s`;
}

/**
 * How far a run has come, as each phase line ends (R7, PD4 of the skill
 * surface corrections): the time since the run was created, by this
 * engine's clock at `now`, and the spend as the budget check counts it
 * (`budgetSpendOf`) against the run budget in force, or that the runtime
 * reports no cost. The line is progress for the person who watches; the
 * report's Statistics hold the measured wall seconds.
 */
export function progressWords(state: RunState, adapter: Pick<RuntimeAdapter, 'summarizeUsage' | 'capabilities'>, now: number): string {
  const elapsed = minutesAndSeconds(now - Date.parse(state.createdAt));
  return `${elapsed} since the run started; ${spendWords(budgetSpendOf(state, adapter).usd, state.review?.limits.runBudgetUsd ?? null)}`;
}

const counted = (count: number, one: string, many: string): string => `${String(count)} ${count === 1 ? one : many}`;

/**
 * What the budget check counted beyond the reported costs, for the budget
 * blocker and `status`: the workers charged at their caps and the lost
 * ones left out, or null when it counted the reported costs alone.
 */
export function budgetSpendNote({ charged, lost }: Pick<BudgetSpend, 'charged' | 'lost'>): string | null {
  const parts = [
    ...(charged > 0 ? [`counting ${counted(charged, 'worker that reported no cost at its per-worker cap', 'workers that reported no cost at their per-worker caps')}`] : []),
    ...(lost > 0 ? [`${counted(lost, 'worker lost with an earlier engine is', 'workers lost with an earlier engine are')} not counted`] : []),
  ];
  return parts.length === 0 ? null : parts.join('; ');
}

/**
 * The seconds a checks phase spent running checks: the sum of each run's
 * wall time, since checks run one after another (R12 of the fix pass). A
 * skipped check ran for none.
 */
function checkSeconds(state: RunState, phase: CheckPhase): number {
  const runs = state.review?.fix?.checks.runs[phase] ?? [];
  const total = runs.filter((run) => run.outcome !== 'skipped').reduce((sum, run) => sum + Math.max(0, Date.parse(run.endedAt) - Date.parse(run.startedAt)), 0);
  return Math.round(total / 100) / 10;
}

/** What one role of a run spent, its failed attempts included, for a role whose phase counts it with another: the assessor, which the row of the finders' phase counts with the finders (M6 of the risk of a change), and the valuer, which the row of the explanation's phase counts with the writer (R11 of the review value of a finding). */
export function roleSpendOf(state: RunState, role: 'assessor' | 'valuer', adapter: Pick<RuntimeAdapter, 'summarizeUsage' | 'capabilities'>): Spend {
  return spendOf(settledWorkers(state).filter((worker) => parseUnitLabel(worker.launch.label)?.role === role), adapter);
}

/**
 * The statistics the report prints: one row per phase the run did not
 * skip, from the workers whose label names it (a checks phase has none,
 * and its seconds are its checks'), and a total over every settled worker;
 * and whether the run budget in force applied, which it does on a runtime
 * that reports cost when there is one.
 */
export function statisticsOf(state: RunState, adapter: Pick<RuntimeAdapter, 'summarizeUsage' | 'capabilities'>): { phases: (Spend & { phase: Phase })[]; total: Spend; budgetApplied: boolean } {
  const settled = settledWorkers(state);
  const listed = phases.filter((phase) => state.review?.phases[phase].status !== 'skipped');
  const byPhase = listed.map((phase) => {
    const spend = spendOf(settled.filter((worker) => parseUnitLabel(worker.launch.label)?.phase === phase), adapter);
    return { phase, ...spend, ...(isCheckPhase(phase) ? { seconds: checkSeconds(state, phase) } : {}) };
  });
  return { phases: byPhase, total: spendOf(settled, adapter), budgetApplied: adapter.capabilities.costInUsd && (state.review?.limits.runBudgetUsd ?? null) !== null };
}
