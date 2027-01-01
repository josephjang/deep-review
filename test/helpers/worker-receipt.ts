import type { WorkerReceipt } from '../../src/runtime/launcher.ts';
import { reference } from './review-history.ts';

/** The receipt of a worker that completed with `output`, as the launcher returns it, with `change` applied; each test names its own worker. */
export function workerReceipt(output: unknown, change: Partial<WorkerReceipt> & Pick<WorkerReceipt, 'workerId'>): WorkerReceipt {
  const artifact = reference('a');
  return {
    outcome: 'completed',
    error: null,
    cause: null,
    detail: null,
    finish: null,
    process: { exitCode: 0, signal: null, termination: 'exited', startedAt: '2026-09-27T00:00:00.000Z', endedAt: '2026-09-27T00:00:01.000Z' },
    runtime: { name: 'claude', version: '2.1.283', sessionIds: [], usage: null },
    denials: [],
    runs: [],
    output,
    evidence: { prompt: artifact, schema: artifact, stdout: artifact, stderr: artifact, finalMessage: null, output: artifact },
    ...change,
  };
}
