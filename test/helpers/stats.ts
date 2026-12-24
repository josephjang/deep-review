// What `report --stats` prints of a run, for the tests that read it.
import type { RunState } from '../../src/checkpoint/fold.ts';
import type { ReportInput } from '../../src/review/report.ts';
import { roleSpendOf } from '../../src/review/spend.ts';
import { renderStats } from '../../src/review/stats-report.ts';
import { defaultRuntimes } from '../../src/runtime/runtimes.ts';

/** The text of `report --stats` with the statistics given, the spend of the assessor and of the valuer read from the run by its own runtime's adapter, as the command reads it. */
export const statsText = (state: RunState, statistics: ReportInput['statistics']): string => {
  const adapter = defaultRuntimes().get(state.review!.configuration.runtime);
  return renderStats(state, statistics, { assessor: roleSpendOf(state, 'assessor', adapter), valuer: roleSpendOf(state, 'valuer', adapter) }).join('\n');
};
