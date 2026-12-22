import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { evidenceDirectoryName } from '../../src/checkpoint/checkpoint.ts';
import { Ledger, type EventRow } from '../../src/checkpoint/ledger.ts';
import { existingSettingNames } from '../../src/checkpoint/settings-state.ts';
import { approvalOfRecorded } from '../../src/replay/approval-of.ts';
import { decisionsFileName, factsFileName, replayDecider } from '../../src/replay/decider.ts';
import { demandOfRecorded, type DemandOfResult } from '../../src/replay/demand-of.ts';
import { ReplayRefusedError } from '../../src/replay/errors.ts';
import { deciderAnswer } from '../helpers/fake-runtime.ts';
import { reviewScript } from '../helpers/fix-pass-fixture.ts';
import { baseEnvironment, fakeClaude } from '../helpers/launcher.ts';
import { pullRequestGh, pullRequestSource } from '../helpers/replay-pull-request.ts';
import { reportText, ReviewSandbox } from '../helpers/review-sandbox.ts';

// The 2 scripts of parts 2 and 3 of the acceptance runs of what a review
// asks, with the decisions of a replay of the decider (--decisions) in
// place of the recorded ones, on a run of a pull request as an engine
// before this change recorded it.

const demandScript = resolve(import.meta.dirname, '../../scripts/demand-of.ts');
const approvalScript = resolve(import.meta.dirname, '../../scripts/approval-of.ts');

describe('the decisions of a replay of the decider', { timeout: 600_000 }, () => {
  let box: ReviewSandbox;
  let runId: string;
  let checkpoint: string;
  let replay: string;
  let directories = 0;

  /** A fresh directory under the sandbox, outside its repository. */
  const newDirectory = (name: string): string => join(box.directory, `${name}-${String((directories += 1))}`);

  /**
   * The recorded run as an engine before this change holds it: configured
   * at version 16, whose settings hold none of the 3 responses and none of
   * the settings of the related repositories, and with no
   * earlier judgments; written row by row beside a copy of the blobs.
   */
  function olderCheckpoint(rows: readonly EventRow[]): string {
    // The settings of the related repositories, of the minor findings and of the form of the review are newer than version 16 too.
    const names = new Set<string>([...Object.values(existingSettingNames), 'related.repositories', 'related.owners', 'related.clones', 'related.context', 'publish.minor.all', 'publish.minor.fix', 'publish.minor.ask', 'publish.form']);
    const older = rows.filter((row) => row.kind !== 'origins.carried').map((row) => {
      if (row.kind !== 'review.configured') return row;
      const payload = JSON.parse(row.payload) as { settings: { values: Record<string, unknown>; layers: Record<string, unknown>; notFollowed: { name: string }[] } };
      const { settings } = payload;
      const without = (record: Record<string, unknown>) => Object.fromEntries(Object.entries(record).filter(([name]) => !names.has(name)));
      return { ...row, version: 16, payload: JSON.stringify({ ...payload, settings: { ...settings, values: without(settings.values), layers: without(settings.layers), notFollowed: settings.notFollowed.filter((entry) => !names.has(entry.name)) } }) };
    });
    const root = newDirectory('checkpoint');
    const ledger = Ledger.open(root);
    try {
      ledger.write((tx) => {
        tx.createRun({ id: runId, createdAt: older[0]!.recordedAt });
        for (const { runId: id, kind, version, payload, recordedAt, engine } of older) tx.insertEvent({ runId: id, kind, version, payload, recordedAt, engine });
      });
    } finally {
      ledger.close();
    }
    cpSync(join(box.checkpoint.root, evidenceDirectoryName), join(root, evidenceDirectoryName), { recursive: true });
    return root;
  }

  before(async () => {
    box = new ReviewSandbox();
    box.script(reviewScript);
    reportText(await box.review('claude', { scope: pullRequestSource(box, pullRequestGh(box)) }));
    runId = box.run().id;
    checkpoint = olderCheckpoint(box.checkpoint.ledger.events(runId));
    // The replay fixes SCAN-1 and asks about SCAN-2, each an old defect, and leaves SWEEP-1 as outside the change.
    box.script({ decider: { output: deciderAnswer([{ origin: 'existing' }, { decision: 'ask', origin: 'existing' }, { decision: 'leave', reason: 'outside-change-not-regression' }]) } });
    replay = newDirectory('replay');
    const outcome = await replayDecider({
      checkpoint,
      run: runId,
      tree: box.repo,
      output: replay,
      runtime: 'claude',
      executable: process.execPath,
      executableArgs: [fakeClaude],
      rolesRoot: box.rolesRoot,
      engine: '0.0.0-test',
      log: () => {},
      environment: { ...baseEnvironment, FAKE_SCRIPT: box.scriptFile },
      scratchRoot: box.scratchRoot,
    });
    assert.deepEqual(outcome.attempts.map((attempt) => attempt.outcome), ['accepted']);
  });

  after(() => {
    box.close();
  });

  const demands = (decisions: string, responses: string | null = null, compare = false): DemandOfResult => demandOfRecorded({ checkpoint, run: runId, responses, compare, decisions });
  const brief = (result: DemandOfResult) => result.findings.map((finding) => [finding.finding, finding.severity, finding.decision, finding.origin?.value, finding.demand.reason]);

  it('computes with the decisions of the replay, with no difference from the rules before this change for a run that recorded no response', () => {
    const result = demands(replay, null, true);
    assert.equal(result.decisions, 'replay');
    assert.deepEqual(result.responses, { critical: null, major: null, minor: null }, 'a run from before this change records no response');
    assert.deepEqual(brief(result), [['SCAN-1', 'minor', 'fix', 'existing', 'fix'], ['SCAN-2', 'minor', 'ask', 'existing', 'question'], ['SWEEP-1', 'minor', 'leave', 'existing', 'left']]);
    assert.deepEqual(result.findings.map((finding) => finding.origin?.addedLine), [true, true, true], 'the findings on a line the change added are those of the replay\'s facts.json');
    assert.deepEqual(result.differences, []);
  });

  it('gives the reason setting to an existing finding of a run from before this change, with the responses given', () => {
    const result = demands(replay, 'act,act,follow-up', true);
    assert.deepEqual(brief(result), [['SCAN-1', 'minor', 'fix', 'existing', 'setting'], ['SCAN-2', 'minor', 'ask', 'existing', 'setting'], ['SWEEP-1', 'minor', 'leave', 'existing', 'left']]);
    assert.deepEqual(result.findings.map((finding) => [finding.demand.setting?.value, finding.demand.later]), [['follow-up', true], ['follow-up', true], [undefined, true]]);
    assert.deepEqual([...new Set(result.differences!.map((difference) => difference.cause))], ['setting'], 'each difference has the setting as its cause');
  });

  it('gives the approval decision for the decisions of the replay, and refuses --person-grade with them', () => {
    const recorded = approvalOfRecorded({ checkpoint, run: runId, policy: 'clean', grades: 'low,low', responses: null, decisions: replay });
    assert.deepEqual([recorded.decisions, recorded.conditions.findings?.holds, recorded.conditions.findings?.findings], ['replay', false, ['SCAN-1', 'SCAN-2']]);
    const left = approvalOfRecorded({ checkpoint, run: runId, policy: 'clean', grades: 'low,low', responses: 'act,act,leave', decisions: replay });
    assert.deepEqual([left.conditions.findings?.holds, left.conditions.findings?.left?.map((entry) => [entry.finding, entry.value])], [true, [['SCAN-1', 'leave'], ['SCAN-2', 'leave']]]);
    assert.deepEqual([left.conditions.continuation?.holds, left.conditions.refusal?.holds], [true, true], 'the run at its decisions is neither continued nor published');
    assert.throws(() => approvalOfRecorded({ checkpoint, run: runId, policy: 'clean', grades: null, personGrade: true, decisions: replay }), (error: unknown) => error instanceof ReplayRefusedError && /takes no --person-grade/.test(error.message));
  });

  /** A copy of the replay's directory, changed by `change`. */
  function changedReplay(change: (directory: string) => void): string {
    const directory = newDirectory('changed');
    cpSync(replay, directory, { recursive: true });
    change(directory);
    return directory;
  }
  const readJson = (directory: string, name: string): Record<string, unknown> & unknown[] => JSON.parse(readFileSync(join(directory, name), 'utf8')) as Record<string, unknown> & unknown[];
  const writeJson = (directory: string, name: string, value: unknown): void => {
    writeFileSync(join(directory, name), `${JSON.stringify(value, null, 2)}\n`);
  };

  it('refuses a directory with no decisions or no facts, a replay of another run, decisions the schema refuses, and decisions of another run', () => {
    const refusals: [string, RegExp][] = [
      [changedReplay((directory) => rmSync(join(directory, decisionsFileName))), /holds no decisions\.json; --decisions names the output directory of npm run replay-decider/],
      [changedReplay((directory) => rmSync(join(directory, factsFileName))), /holds no facts\.json/],
      [changedReplay((directory) => writeJson(directory, factsFileName, { ...readJson(directory, factsFileName), run: '00000000-0000-4000-8000-000000000000' })), /holds a replay of run 00000000-0000-4000-8000-000000000000, not of run/],
      [changedReplay((directory) => writeJson(directory, factsFileName, { ...readJson(directory, factsFileName), addedLines: undefined })), /gives no addedLines: an engine before the origin of a finding made that replay/],
      [changedReplay((directory) => writeJson(directory, decisionsFileName, (readJson(directory, decisionsFileName) as Record<string, unknown>[]).map(({ origin: _origin, ...decision }) => decision))), /holds decisions that version 3 of the decisions refuses/],
      [changedReplay((directory) => {
        writeJson(directory, factsFileName, { ...readJson(directory, factsFileName), run: undefined });
        writeJson(directory, decisionsFileName, (readJson(directory, decisionsFileName) as Record<string, unknown>[]).slice(1));
      }), /The decisions of .* do not fit run .*: .*which is not every ranked finding/],
    ];
    for (const [directory, pattern] of refusals) {
      assert.throws(() => demands(directory), (error: unknown) => error instanceof ReplayRefusedError && pattern.test(error.message), String(pattern));
      assert.throws(() => approvalOfRecorded({ checkpoint, run: runId, policy: 'clean', grades: null, decisions: directory }), (error: unknown) => error instanceof ReplayRefusedError && pattern.test(error.message), String(pattern));
    }
  });

  it('is what the 2 scripts run with --decisions', () => {
    const demand = spawnSync(process.execPath, [demandScript, '--checkpoint', checkpoint, '--run', runId.slice(0, 8), '--decisions', replay, '--responses', 'act,act,leave', '--compare'], { encoding: 'utf8' });
    assert.equal(demand.status, 0, demand.stderr);
    const printed = JSON.parse(demand.stdout) as DemandOfResult;
    assert.deepEqual([printed.decisions, printed.findings.map((finding) => finding.demand.reason)], ['replay', ['setting', 'setting', 'left']]);
    const approval = spawnSync(process.execPath, [approvalScript, '--checkpoint', checkpoint, '--run', runId, '--policy', 'clean', '--decisions', replay, '--responses', 'act,act,leave'], { encoding: 'utf8' });
    assert.equal(approval.status, 0, approval.stderr);
    assert.equal((JSON.parse(approval.stdout) as { conditions: { findings: { holds: boolean } } }).conditions.findings.holds, true);
  });
});
