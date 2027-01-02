/**
 * Copying the ledger of a recorded run, which a replay reads and never
 * writes, whether its run finished, was killed or is still writing. Every
 * replay that reads a run with `readRecordedRun` reads such a copy. The
 * verifiers' replay does not: it opens the checkpoint that it is given, and
 * tells its operator to give it a copy.
 */
import { copyFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ledgerFileName } from '../checkpoint/ledger.ts';
import { ReplayRefusedError } from './errors.ts';

/** How many times a ledger is copied at most. A run writes an event in a moment and then waits for its workers, so a second copy is nearly always whole. */
export const maxLedgerCopies = 20;

/** The write-ahead log of the ledger at `path`, which holds the events that are not in the ledger file yet. */
const logOf = (path: string): string => `${path}-wal`;

/** The size and the time of the last change of `file`, which differ after each write to it, or `absent` when there is none. */
const stampOf = (file: string): string => {
  const stat = statSync(file, { bigint: true, throwIfNoEntry: false });
  return stat === undefined ? 'absent' : `${String(stat.size)} bytes at ${String(stat.mtimeNs)}`;
};

/**
 * A copy of the ledger at `path` in the directory `copy`, which leaves the
 * directory of the ledger as it was. SQLite never opens the recorded
 * ledger, since even a read-only connection writes beside it: it makes a
 * `-wal` and a `-shm` file for a closed ledger, and writes the `-shm` file
 * of a killed run again. So the ledger is copied as a file, and then its
 * write-ahead log when it has one, which SQLite reads when the copy is
 * opened. The `-shm` file is only an index of the log, which SQLite makes
 * again, so it is not copied.
 *
 * Two files copied with no change in between are one consistent state,
 * also while a run holds the ledger open: the log holds each event until it
 * is in the ledger, and SQLite checks each frame of the log. When a run
 * changed either file meanwhile, or closed the ledger, which removes the
 * log, both are copied again. Refused when the ledger changed during each
 * of `maxLedgerCopies` copies, since no copy is then known to be whole.
 * `copyFile` is given by a test that changes the ledger between two copies.
 */
export function snapshotLedger(path: string, copy: string, copyFile: (from: string, to: string) => void = copyFileSync): void {
  const target = join(copy, ledgerFileName);
  for (let copies = 0; copies < maxLedgerCopies; copies += 1) {
    const ledger = stampOf(path);
    const log = stampOf(logOf(path));
    const unchanged = (): boolean => stampOf(path) === ledger && stampOf(logOf(path)) === log;
    try {
      copyFile(path, target);
      if (log !== 'absent') copyFile(logOf(path), logOf(target));
      if (unchanged()) return;
    } catch (error) {
      // A file that is gone is a change like any other, and one that is missing with no change would be missing again.
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT' || unchanged()) throw error;
    }
    for (const file of [target, logOf(target)]) rmSync(file, { force: true });
  }
  throw new ReplayRefusedError(`The ledger ${path} changed during each of ${String(maxLedgerCopies)} copies, so none of them is known to hold one state of it; replay the run when no other run writes to that checkpoint`);
}
