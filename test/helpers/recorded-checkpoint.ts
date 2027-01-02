import { cpSync } from 'node:fs';
import { join } from 'node:path';
import { evidenceDirectoryName } from '../../src/checkpoint/checkpoint.ts';
import { Ledger, type EventRow } from '../../src/checkpoint/ledger.ts';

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
