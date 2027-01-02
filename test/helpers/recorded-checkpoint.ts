import { cpSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { evidenceDirectoryName } from '../../src/checkpoint/checkpoint.ts';
import { Ledger, type EventRow } from '../../src/checkpoint/ledger.ts';
import type { Recorded } from './launcher.ts';

/**
 * A closed checkpoint at `root` that holds one run as `rows` gives it,
 * written row by row as a ledger of another engine would hold it, beside a
 * copy of the frozen blobs of the checkpoint at `recordedRoot`.
 */
export function writeRecordedCheckpoint(root: string, rows: readonly EventRow[], recordedRoot: string): void {
  const { runId, recordedAt: createdAt } = rows[0]!;
  const ledger = Ledger.open(root);
  try {
    ledger.write((tx) => {
      tx.createRun({ id: runId, createdAt });
      for (const { kind, version, payload, recordedAt, engine } of rows) tx.insertEvent({ runId, kind, version, payload, recordedAt, engine });
    });
  } finally {
    ledger.close();
  }
  cpSync(join(recordedRoot, evidenceDirectoryName), join(root, evidenceDirectoryName), { recursive: true });
}

/** The rows of a run as one configured with `directories` for `tools.path` has them. */
export function withToolsPath(rows: readonly EventRow[], directories: readonly string[]): EventRow[] {
  return rows.map((row) => {
    if (row.kind !== 'review.configured') return row;
    const payload = JSON.parse(row.payload) as { settings: { values: Record<string, unknown>; layers: Record<string, string> } };
    payload.settings.values['tools.path'] = directories;
    payload.settings.layers['tools.path'] = 'clone';
    return { ...row, payload: JSON.stringify(payload) };
  });
}

/** The first `count` directories on the PATH that a fake worker recorded. */
export function firstOnPath({ environment }: Recorded, count: number): string[] {
  const path = Object.entries(environment).find(([name]) => name.toUpperCase() === 'PATH')?.[1] ?? '';
  return path.split(delimiter).slice(0, count);
}
