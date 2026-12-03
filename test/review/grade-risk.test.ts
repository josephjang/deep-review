import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';
import { gradeRun, whyNotGradable } from '../../src/review/answer.ts';
import { ReviewRefusedError } from '../../src/review/errors.ts';
import { reportCopyPath } from '../../src/review/report-copy.ts';
import { baseEnvironment, node, type Finished } from '../helpers/launcher.ts';
import { commitAll, write } from '../helpers/repository.ts';
import { assessedPullRequest, assessedReported, assessorFails, configured, readOnlyReported, withBaseChecks, withCitedRuns, withDocumentationStep } from '../helpers/review-history.ts';
import { ReviewSandbox, reportText, sandboxConcurrency } from '../helpers/review-sandbox.ts';

// `deep-review answer --risk` (R12, R14, TD7 of the risk of a change).

const cli = resolve(import.meta.dirname, '../../src/cli.ts');

describe('whyNotGradable', () => {
  it('takes a complete run of this worktree that assesses, whether its assessment was recorded or failed, and whether or not it ranked a finding', () => {
    assert.equal(whyNotGradable(assessedReported().fold(), '/w'), null);
    assert.equal(whyNotGradable(assessedPullRequest().fold(), '/w'), null);
    assert.equal(whyNotGradable(assessedReported(assessorFails).fold(), '/w'), null);
    const nothing = assessedReported().fold();
    assert.equal(whyNotGradable({ ...nothing, review: { ...nothing.review!, ranking: [], decisions: null } }, '/w'), null);
  });

  it('refuses an active, a blocked and an abandoned run, another worktree\'s, and one configured without the assessment, each with its reason', () => {
    assert.match(whyNotGradable(configured().fold(), '/w')!, /^run run-1 is active, and a grade is given to a run that wrote its report; resume or abandon it first$/);
    const blocked = configured().start('triage').add('phase.finished', { phase: 'triage', attempt: 1, outcome: 'blocked', blocker: { code: 'budget', detail: 'd', action: 'a' } });
    assert.match(whyNotGradable(blocked.fold(), '/w')!, /is blocked, and a grade is given/);
    assert.match(whyNotGradable(assessedReported().add('run.abandoned', { reason: 'r' }).fold(), '/w')!, /^run run-1 is abandoned$/);
    assert.match(whyNotGradable(assessedReported().fold(), '/elsewhere')!, /was reviewed in worktree \/w, not \/elsewhere/);
    const older = withCitedRuns(withBaseChecks(withDocumentationStep(readOnlyReported(), null)));
    assert.match(whyNotGradable(older.fold(), '/w')!, /^run run-1 was configured before deep-review assessed the risk of a change, so it has no risk to grade/);
  });
});

describe('deep-review answer --risk', { timeout: 600_000, concurrency: sandboxConcurrency }, () => {
  const environment = (box: ReviewSandbox): NodeJS.ProcessEnv => ({ ...baseEnvironment, FAKE_SCRIPT: box.scriptFile });
  const run = (box: ReviewSandbox, ...args: string[]): Promise<Finished> => node([cli, 'answer', ...args], { cwd: box.repo, env: environment(box) });

  it('records the grade on the newest complete run, one that ranked no finding among them, prints it, the short form and the path, and writes the copy again, opening no pass', async (t) => {
    const box = ReviewSandbox.forTest(t);
    reportText(await box.review('claude'));
    write(box.repo, 'src/c.ts', 'export const c = 3;\n');
    commitAll(box.repo, 'another change');
    reportText(await box.review('claude'));
    const runs = box.checkpoint.foldRuns();
    assert.equal(runs.length, 2);
    const newest = runs.toSorted((a, b) => b.lastSequence - a.lastSequence)[0]!;
    assert.deepEqual(newest.review!.ranking ?? [], [], 'it ranked no finding');

    const first = await run(box, '--risk', 'high', '--note', 'the readers are in another repository');
    assert.equal(first.status, 0, first.stderr);
    const lines = first.stdout.trimEnd().split('\n');
    assert.equal(lines[0], `grade recorded: run ${newest.id}, risk high`);
    assert.match(lines[1]!, /\(run [0-9a-f]{8}\)$/);
    assert.equal(lines[3], 'Risk: low; a person\'s grade: high', 'the short form gives both grades, without the note');
    assert.equal(lines.at(-1), reportCopyPath(box.checkpoint.root, newest));
    const graded = box.checkpoint.fold(newest.id);
    assert.deepEqual([graded.review!.personGrade?.grade, graded.review!.personGrade?.note, graded.review!.answers, graded.review!.answerPasses], ['high', 'the readers are in another repository', [], []]);
    assert.match(readFileSync(lines.at(-1)!, 'utf8'), /^A person's grade: high, given on [0-9-]{10} \(UTC\), with the note: the readers are in another repository$/m, 'the copy is written again');
    assert.equal(Object.keys(graded.workers).length, Object.keys(newest.workers).length, 'no fixer starts');

    // A later grade takes the place of an earlier one, and a run named by the start of its id takes one too.
    const older = runs.find((candidate) => candidate.id !== newest.id)!;
    assert.equal((await run(box, '--risk', 'low', '--run', newest.id.slice(0, 8))).status, 0);
    assert.deepEqual([box.checkpoint.fold(newest.id).review!.personGrade?.grade, box.checkpoint.fold(newest.id).review!.personGrade?.note], ['low', null]);
    assert.equal((await run(box, '--risk', 'medium', '--run', older.id)).status, 0);
    assert.equal(box.checkpoint.fold(older.id).review!.personGrade?.grade, 'medium');
    const json = JSON.parse((await node([cli, 'report', '--run', newest.id, '--json'], { cwd: box.repo, env: environment(box) })).stdout) as { risk: { grade: string; person: { grade: string } } };
    assert.deepEqual([json.risk.grade, json.risk.person.grade], ['low', 'low']);
  });

  it('refuses a flag of an answer to a finding, a grade it does not know and an empty note as usage errors, and records nothing', async (t) => {
    const box = ReviewSandbox.forTest(t);
    reportText(await box.review('claude'));
    const usage = async (message: RegExp, ...args: string[]): Promise<void> => {
      const result = await run(box, ...args);
      assert.equal(result.status, 1, args.join(' '));
      assert.match(result.stderr, message);
    };
    for (const stray of [['--finding', '1'], ['--option', '1'], ['--accept'], ['--reject'], ['--record-only'], ['--budget-usd', '5'], ['--roles', box.rolesRoot]]) await usage(new RegExp(`does not go with ${stray[0]!}\n`), '--risk', 'low', ...stray);
    await usage(/--risk takes one of low, medium, high, not "critical"/, '--risk', 'critical');
    await usage(/--note needs text/, '--risk', 'low', '--note', ' ');
    await usage(/^Unknown run ffffffff$/m, '--risk', 'low', '--run', 'ffffffff');
    assert.equal(box.run().review!.personGrade, null);
  });

  it('refuses a worktree with no run to grade, and a run that is not complete', async (t) => {
    const box = ReviewSandbox.forTest(t, { triage: { exit: 2 } });
    await box.review('claude');
    const options = { checkpoint: box.checkpoint, worktree: box.repo, grade: 'low', note: null, log: () => {} } as const;
    assert.throws(() => gradeRun(options), (error: unknown) => error instanceof ReviewRefusedError && /^no complete run of this worktree assessed the risk of its change/.test(error.message));
    assert.throws(() => gradeRun({ ...options, runId: box.run().id }), (error: unknown) => error instanceof ReviewRefusedError && /is blocked, and a grade is given to a run that wrote its report/.test(error.message));
  });
});
