import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { Ledger, ledgerFileName } from '../../src/checkpoint/ledger.ts';
import { ReplayRefusedError } from '../../src/replay/errors.ts';
import { maxLedgerCopies, snapshotLedger } from '../../src/replay/ledger-copy.ts';

const runId = 'run-1';
const logName = `${ledgerFileName}-wal`;

describe('snapshotLedger', () => {
  let directory: string;
  /** The directory of a ledger that holds the event `first`, with a log that holds `second`, as an interrupted run leaves them. */
  let recorded: string;
  let copy: string;

  const append = (ledger: Ledger, kind: string): void => {
    ledger.write((tx) => {
      if (!tx.hasRun(runId)) tx.createRun({ id: runId, createdAt: '2027-01-02T00:00:00.000Z' });
      tx.insertEvent({ runId, kind, version: 1, payload: '{}', recordedAt: '2027-01-02T00:00:00.000Z', engine: '0.0.0' });
    });
  };

  /** The kinds of the events of the ledger in `root`. */
  const kindsIn = (root: string): string[] => {
    const ledger = Ledger.open(root);
    try {
      return ledger.events(runId).map((event) => event.kind);
    } finally {
      ledger.close();
    }
  };

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'deep-review-ledger-copy-'));
    const written = join(directory, 'written');
    recorded = join(directory, 'recorded');
    copy = join(directory, 'copy');
    for (const path of [recorded, copy]) mkdirSync(path);
    const first = Ledger.open(written);
    append(first, 'first');
    first.close();
    const second = Ledger.open(written);
    try {
      append(second, 'second');
      for (const name of [ledgerFileName, logName]) copyFileSync(join(written, name), join(recorded, name));
    } finally {
      second.close();
    }
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it('copies the ledger again when its log is gone before the copy of the log, as when a run closes it', () => {
    const copied: string[] = [];
    snapshotLedger(join(recorded, ledgerFileName), copy, (from, to) => {
      // The last connection to close moves the events of the log to the ledger and removes the log.
      if (copied.length === 1) Ledger.open(recorded).close();
      copied.push(from);
      copyFileSync(from, to);
    });

    assert.deepEqual(copied, [ledgerFileName, logName, ledgerFileName].map((name) => join(recorded, name)), 'the log was gone at its copy, and the ledger alone was copied after');
    assert.ok(!existsSync(join(copy, logName)));
    assert.deepEqual(kindsIn(copy), ['first', 'second']);
  });

  it('copies the files again when a run that holds the ledger open writes an event and closes it meanwhile, and leaves nothing beside the ledger', () => {
    const run = Ledger.open(recorded);
    const copied: string[] = [];
    let open = true;
    const close = (): void => {
      if (open) run.close();
      open = false;
    };
    try {
      append(run, 'third');
      snapshotLedger(join(recorded, ledgerFileName), copy, (from, to) => {
        if (copied.length === 1) append(run, 'fourth');
        if (copied.length === 3) close();
        copied.push(from);
        copyFileSync(from, to);
      });
    } finally {
      close();
    }

    assert.deepEqual(copied, [ledgerFileName, logName, ledgerFileName, logName, ledgerFileName].map((name) => join(recorded, name)), 'copied again after the event, and again when the close removed the log');
    assert.deepEqual(readdirSync(recorded), [ledgerFileName]);
    assert.deepEqual(kindsIn(copy), ['first', 'second', 'third', 'fourth']);
  });

  it('refuses a ledger that changes during each copy, and leaves no copy that is not known to be whole', () => {
    const run = Ledger.open(recorded);
    let ledgers = 0;
    try {
      assert.throws(() => {
        snapshotLedger(join(recorded, ledgerFileName), copy, (from, to) => {
          copyFileSync(from, to);
          if (from.endsWith(logName)) return;
          ledgers += 1;
          append(run, `during copy ${String(ledgers)}`);
        });
      }, (error: unknown) => error instanceof ReplayRefusedError && error.message.startsWith(`The ledger ${join(recorded, ledgerFileName)} changed during each of ${String(maxLedgerCopies)} copies, `));
    } finally {
      run.close();
    }

    assert.equal(ledgers, maxLedgerCopies);
    assert.deepEqual(readdirSync(copy), []);
    assert.equal(kindsIn(recorded).length, 2 + maxLedgerCopies, 'the run lost no event');
  });

  it('throws an error that no change of the ledger explains, and does not copy without end', () => {
    assert.throws(() => {
      snapshotLedger(join(recorded, ledgerFileName), join(directory, 'absent'));
    }, { code: 'ENOENT' });
    assert.throws(() => {
      snapshotLedger(join(recorded, ledgerFileName), copy, () => {
        Ledger.open(recorded).close();
        throw Object.assign(new Error('no space'), { code: 'ENOSPC' });
      });
    }, { code: 'ENOSPC' });
  });
});
