import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { Checkpoint } from '../../src/checkpoint/checkpoint.ts';
import { approvalOfRecorded } from '../../src/replay/approval-of.ts';
import { ReplayRefusedError } from '../../src/replay/errors.ts';

// The script of the acceptance runs of the review that approves, on the runs of the newest golden fixture.

const script = resolve(import.meta.dirname, '../../scripts/approval-of.ts');
const fixturesRoot = resolve(import.meta.dirname, '../fixtures/checkpoints');
const newest = readdirSync(fixturesRoot).filter((name) => /^schema-1-\d+$/.test(name)).sort((a, b) => Number(a.split('-')[2]) - Number(b.split('-')[2])).at(-1)!;

describe('approval-of', () => {
  let directory: string;
  const ids = new Map<string, string>();
  before(() => {
    directory = mkdtempSync(join(tmpdir(), 'deep-review-approval-of-'));
    cpSync(join(fixturesRoot, newest), join(directory, 'checkpoint'), { recursive: true });
    const checkpoint = Checkpoint.open(join(directory, 'checkpoint'), { engine: 'approval-of-test' });
    try {
      for (const run of checkpoint.foldRuns()) if ('worktree' in run) ids.set(run.worktree, run.id);
    } finally {
      checkpoint.close();
    }
  });
  after(() => {
    rmSync(directory, { recursive: true, force: true });
  });
  const of = (worktree: string, policy: string, grades: string | null = null, personGrade = false, responses: string | null = null) => approvalOfRecorded({ checkpoint: join(directory, 'checkpoint'), run: ids.get(worktree)!, policy, grades, personGrade, responses });

  it('prints the seven conditions of a run that approves, and of the run whose approval GitHub refused', () => {
    const approved = of('/fixture/approved', 'clean');
    assert.deepEqual([approved.reasons, approved.grades?.source, Object.keys(approved.conditions)], [[], 'assessor', ['findings', 'graded', 'grade', 'worst-case', 'policy-file', 'continuation', 'refusal']]);
    assert.deepEqual(of('/fixture/approval-refused', 'clean').reasons, ['github-refused']);
  });

  it("uses the policy of its flag on a run that records none, the assessor's grades, which M2 and M5 measure, a person's grade only with --person-grade, and the grades of --grades in their place", () => {
    const assessed = of('/fixture/assessed', 'minor-ok');
    assert.deepEqual(assessed.grades, { source: 'assessor', grade: 'medium', worstCase: 'high', assessor: null }, 'the assessor\'s grades by default, though a person graded the run high');
    const graded = of('/fixture/assessed', 'minor-ok', null, true);
    assert.deepEqual([graded.grades?.source, graded.grades?.grade, graded.reasons.includes('grade')], ['person', 'high', true]);
    assert.throws(() => of('/fixture/assessed', 'minor-ok', 'low,low', true), (error: unknown) => error instanceof ReplayRefusedError && /takes no --person-grade/.test(error.message));
    const replayed = of('/fixture/assessed', 'minor-ok', 'low,medium');
    assert.deepEqual([replayed.grades, replayed.conditions.grade?.holds, replayed.conditions['worst-case']?.holds], [{ source: 'assessor', grade: 'low', worstCase: 'medium', assessor: null }, true, true]);
    assert.deepEqual(of('/fixture/assessment-failed', 'clean').conditions.graded, { holds: false, source: null });
  });

  it('evaluates minor-ok-any-worst-case, whose worst case has the limit high, on the run it approved and on a run that minor-ok does not approve (R10 of a policy that approves with any worst case)', () => {
    const approved = of('/fixture/any-worst-case', 'minor-ok-any-worst-case');
    assert.deepEqual([approved.reasons, approved.conditions.grade, approved.conditions['worst-case']], [[], { holds: true, grade: 'medium', limit: 'medium' }, { holds: true, worstCase: 'high', limit: 'high' }]);
    assert.deepEqual(of('/fixture/any-worst-case', 'minor-ok').reasons, ['worst-case']);
    const result = spawnSync(process.execPath, [script, '--checkpoint', join(directory, 'checkpoint'), '--run', ids.get('/fixture/any-worst-case')!, '--policy', 'minor-ok-any-worst-case'], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    const printed = JSON.parse(result.stdout) as { policy: string; reasons: string[]; conditions: Record<string, unknown> };
    assert.deepEqual([printed.policy, printed.reasons, printed.conditions['worst-case']], ['minor-ok-any-worst-case', [], { holds: true, worstCase: 'high', limit: 'high' }]);
  });

  it('refuses never, a policy it does not know and grades it cannot read', () => {
    for (const [policy, grades, pattern] of [['never', null, /since never evaluates no condition/], ['strict', null, /--policy takes clean, minor-ok or minor-ok-any-worst-case, since never evaluates no condition; not "strict"/], ['clean', 'low', /--grades takes <grade>,<worst case>/], ['clean', 'low,extreme', /--grades takes/]] as const) {
      assert.throws(() => of('/fixture/approved', policy, grades), (error: unknown) => error instanceof ReplayRefusedError && pattern.test(error.message));
    }
  });

  it('uses the 3 responses of --responses in place of the recorded ones (part 3 of the acceptance runs of what a review asks)', () => {
    const recorded = of('/fixture/carried', 'clean');
    assert.deepEqual([recorded.conditions.findings?.holds, recorded.conditions.findings?.findings], [true, []], 'the setting of major leaves SCAN-1');
    const acting = of('/fixture/carried', 'clean', null, false, 'act,act,act');
    assert.deepEqual([acting.conditions.findings?.holds, acting.conditions.findings?.findings, acting.reasons], [false, ['SCAN-1'], ['findings', 'continued']]);
    assert.throws(() => of('/fixture/carried', 'clean', null, false, 'leave,act,act'), (error: unknown) => error instanceof ReplayRefusedError && /act or follow-up for critical/.test(error.message));
  });

  it('is what scripts/approval-of.ts runs, which prints one JSON object and appends nothing', () => {
    const checkpoint = join(directory, 'checkpoint');
    const before = readdirSync(checkpoint).length;
    const result = spawnSync(process.execPath, [script, '--checkpoint', checkpoint, '--run', ids.get('/fixture/approved')!, '--policy', 'clean'], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    const printed = JSON.parse(result.stdout) as { runId: string; reasons: string[] };
    assert.deepEqual([printed.runId, printed.reasons], [ids.get('/fixture/approved'), []]);
    assert.equal(readdirSync(checkpoint).length, before);
  });
});
