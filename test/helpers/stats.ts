// What `report --stats` prints of a run, for the tests that read it.
import type { RunState } from '../../src/checkpoint/fold.ts';
import type { ReportInput } from '../../src/review/report.ts';
import { assessorSpendOf } from '../../src/review/spend.ts';
import { renderStats } from '../../src/review/stats-report.ts';
import { defaultRuntimes } from '../../src/runtime/runtimes.ts';

/** The text of `report --stats` with the statistics given, the assessor's spend read from the run by its own runtime's adapter, as the command reads it. */
export const statsText = (state: RunState, statistics: ReportInput['statistics']): string =>
  renderStats(state, statistics, assessorSpendOf(state, defaultRuntimes().get(state.review!.configuration.runtime))).join('\n');
