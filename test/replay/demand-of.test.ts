import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { Checkpoint } from '../../src/checkpoint/checkpoint.ts';
import { demandOfRecorded, responsesOf } from '../../src/replay/demand-of.ts';
import { ReplayRefusedError } from '../../src/replay/errors.ts';

// The script of parts 2 and 3 of the acceptance runs of what a review asks, on the runs of the newest golden fixture.

const script = resolve(import.meta.dirname, '../../scripts/demand-of.ts');
const fixturesRoot = resolve(import.meta.dirname, '../fixtures/checkpoints');
const newest = readdirSync(fixturesRoot).filter((name) => /^schema-1-\d+$/.test(name)).sort((a, b) => Number(a.split('-')[2]) - Number(b.split('-')[2])).at(-1)!;

describe('demand-of', () => {
  let directory: string;
  const ids = new Map<string, string>();
  before(() => {
    directory = mkdtempSync(join(tmpdir(), 'deep-review-demand-of-'));
    cpSync(join(fixturesRoot, newest), join(directory, 'checkpoint'), { recursive: true });
    const checkpoint = Checkpoint.open(join(directory, 'checkpoint'), { engine: 'demand-of-test' });
    try {
      for (const run of checkpoint.foldRuns()) if ('worktree' in run) ids.set(run.worktree, run.id);
    } finally {
      checkpoint.close();
    }
  });
  after(() => {
    rmSync(directory, { recursive: true, force: true });
  });
  const of = (worktree: string, responses: string | null = null, compare = true) => demandOfRecorded({ checkpoint: join(directory, 'checkpoint'), run: ids.get(worktree)!, responses, compare });
  const brief = (result: ReturnType<typeof of>) => result.findings.map((finding) => [finding.finding, finding.demand.kind, finding.demand.reason, finding.acts]);

  it('prints the demand of each finding with the responses the run recorded, and with no difference for a run from before this change', () => {
    const older = of('/fixture/pull-request');
    assert.deepEqual(brief(older), [['SCAN-1', 'edit', 'fix', true], ['SCAN-2', 'edit', 'removed-by-fix', false], ['DESIGN-1', 'answer', 'question', true]]);
    assert.deepEqual([older.responses, older.differences], [{ critical: null, major: null, minor: null }, []]);
    const carried = of('/fixture/carried', null, false);
    assert.deepEqual([brief(carried), carried.responses.major, carried.differences], [[['SCAN-1', 'nothing', 'setting', false]], { name: 'findings.existing.major', value: 'follow-up', layer: 'repository' }, null]);
  });

  it('gives each difference with its cause: a setting, a contradicted decision, or the plan the run recorded under other responses', () => {
    assert.deepEqual(of('/fixture/carried').differences, ['place', 'approval', 'route'].map((part) => ({ finding: 'SCAN-1', number: 1, part, before: part === 'place' ? 'acts' : part === 'approval' ? 'prevents' : 'fixer', after: part === 'place' ? 'body' : part === 'approval' ? 'allows' : 'held', cause: 'setting' })));
    assert.deepEqual(of('/fixture/origins').differences, [{ finding: 'SCAN-3', number: 3, part: 'approval', before: 'allows', after: 'prevents', cause: 'contradicted' }]);
    const acting = of('/fixture/responded-fix', 'act,act,act');
    assert.deepEqual([acting.responses.major?.layer, brief(acting), acting.differences], ['flag', [['SCAN-1', 'edit', 'fix', true], ['SCAN-2', 'edit', 'fix', true]], [{ finding: 'SCAN-1', number: 1, part: 'status', before: 'left', after: 'not-fixed', cause: 'recorded-plan' }]]);
  });

  it('refuses responses it cannot read, and leave for critical', () => {
    for (const [value, pattern] of [['act,act', /takes <critical>,<major>,<minor>/], ['act,act,ignore', /each one of act, follow-up, leave/], ['leave,act,act', /act or follow-up for critical/]] as const) {
      assert.throws(() => responsesOf(value), (error: unknown) => error instanceof ReplayRefusedError && pattern.test(error.message), value);
    }
  });

  it('is what scripts/demand-of.ts runs, which prints one JSON object and appends nothing', () => {
    const checkpoint = join(directory, 'checkpoint');
    const before = readdirSync(checkpoint).length;
    const result = spawnSync(process.execPath, [script, '--checkpoint', checkpoint, '--run', ids.get('/fixture/responded')!, '--responses', 'act,act,act', '--compare'], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    const printed = JSON.parse(result.stdout) as { runId: string; findings: { demand: { kind: string } }[]; differences: unknown[] };
    assert.deepEqual([printed.runId, printed.findings.map((finding) => finding.demand.kind), printed.differences], [ids.get('/fixture/responded'), ['edit'], []]);
    assert.equal(readdirSync(checkpoint).length, before);
  });
});
