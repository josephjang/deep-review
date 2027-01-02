// What the command says of a run that stopped before its report (the
// decisions of a stopped run): the real command on the fake runtime, for a
// run blocked in the explanation with a decision on each finding, one
// blocked in the decision with its findings only, one blocked before the
// ranking, one with a report, and one with an earlier report that blocks
// in its fix pass, an answer pass or a reopened fix pass.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { withoutVariables } from '../src/runtime/environment.ts';
import { blockerActions, checkKinds } from '../src/review/vocabulary.ts';
import { reportCopyPath } from '../src/review/report-copy.ts';
import { shortRunId } from '../src/review/runs.ts';
import { deciderAnswer } from './helpers/fake-runtime.ts';
import { fixingReviewScript, reviewScript } from './helpers/fix-pass-fixture.ts';
import { baseEnvironment, fakeClaude, type Finished, node } from './helpers/launcher.ts';
import { pullRequestGh } from './helpers/replay-pull-request.ts';
import { ReviewSandbox, sandboxConcurrency } from './helpers/review-sandbox.ts';

const cli = resolve(import.meta.dirname, '../src/cli.ts');
/** What Claude Code says at a limit of the provider, which blocks the phase and degrades no unit. */
const limit = 'You\'ve hit your session limit · resets 12:10pm (Asia/Seoul)';
const action = `action: ${blockerActions['worker-failed']}`;
const noChecks = checkKinds.flatMap((kind) => ['--no-check', kind]);
const lastLine = (text: string): string => text.trimEnd().split('\n').at(-1)!;

describe('a run that stopped before its report', { timeout: 900_000, concurrency: sandboxConcurrency }, () => {
  const run = (box: ReviewSandbox, args: readonly string[], more: NodeJS.ProcessEnv = {}): Promise<Finished> => {
    const env = { ...withoutVariables(baseEnvironment, ['APPDATA', 'XDG_CONFIG_HOME'], process.platform), APPDATA: join(box.home, 'AppData', 'Roaming'), XDG_CONFIG_HOME: join(box.home, '.config'), FAKE_SCRIPT: box.scriptFile, FAKE_CHECKS: box.checksFile, HOME: box.home, USERPROFILE: box.home, ...more };
    return node([cli, ...args], { cwd: box.repo, env });
  };
  const review = (box: ReviewSandbox, ...more: string[]): string[] => ['review', '--runtime', 'claude', '--executable', process.execPath, '--executable-arg', fakeClaude, '--roles', box.rolesRoot, '--concurrency', '1', ...more];
  /** A review of pull request 42 of the sandbox, with a fake `gh`. */
  const onPullRequest = (box: ReviewSandbox, ...more: string[]): { args: string[]; environment: NodeJS.ProcessEnv } => {
    const gh = pullRequestGh(box);
    return { args: review(box, '--pr', '42', '--set', `github.executable=${JSON.stringify(gh.executable)}`, '--set', `github.args=${JSON.stringify(gh.args)}`, ...more), environment: { FAKE_GH_SCRIPT: gh.environment!.FAKE_GH_SCRIPT! } };
  };
  /** What both refusals of `report` say of the sandbox's one run, whose blocker is `worker-failed`, with `words` after them. */
  const assertRefusals = async (box: ReviewSandbox, words: string): Promise<void> => {
    const { id } = box.run();
    for (const [args, message] of [
      [['report', '--run', shortRunId(id)], `run ${id} has no current report, since it is blocked (worker-failed); deep-review status --run ${id} shows where it is`],
      [['report'], `no run of worktree ${box.repo} has a report; the newest, run ${id}, is blocked (worker-failed); deep-review status --all lists the runs`],
    ] as const) {
      const refused = await run(box, args);
      assert.equal(refused.status, 2, args.join(' '));
      assert.equal(refused.stdout, '', args.join(' '));
      assert.equal(refused.stderr, `refused: ${message}${words}\n`, args.join(' '));
    }
  };

  it('says that each finding has its decision when the explanation blocks, which status --json gives, and says it no more once the run has its report', async (t) => {
    const box = ReviewSandbox.forTest(t, { ...reviewScript, writer: { limit, exit: 1 } });
    const pullRequest = onPullRequest(box);
    const blocked = await run(box, pullRequest.args, pullRequest.environment);
    assert.equal(blocked.status, 2, blocked.stderr);
    const id = shortRunId(box.run().id);
    const words = `. Run ${id} has 3 findings, each with its decision, and they can be read now: deep-review status --run ${id} --json gives them in review.ranking and review.decisions. The status command changes nothing, and its output is not the report.`;
    assert.match(blocked.stderr, /^blocked in explanation \(worker-failed\): the writer worker for explanation:explanation stopped at a limit of the provider: /m);
    assert.equal(lastLine(blocked.stderr), `${action}${words}`, 'the words end the line of the action, which a skill shows');
    await assertRefusals(box, words);

    // The command that the words name gives what they say, and appends nothing.
    const before = box.run().lastSequence;
    const status = await run(box, ['status', '--run', id, '--json']);
    assert.equal(status.status, 0, status.stderr);
    const json = JSON.parse(status.stdout) as { status: string; report: unknown; blocker: { action: string }; review: { ranking: { id: string; severity: string; summary: string }[]; decisions: { id: string; decision: string; grounds: string }[] } };
    assert.deepEqual([json.status, json.report, json.blocker.action], ['blocked', null, blockerActions['worker-failed']], 'the recorded action stays as it was');
    assert.deepEqual(json.review.ranking.map((finding) => finding.id), ['SCAN-1', 'SCAN-2', 'SWEEP-1']);
    assert.ok(json.review.ranking.every((finding) => finding.severity !== '' && finding.summary !== ''));
    assert.deepEqual(json.review.decisions.map((decision) => [decision.id, decision.decision]), [['SCAN-1', 'fix'], ['SCAN-2', 'fix'], ['SWEEP-1', 'leave']]);
    assert.ok(json.review.decisions.every((decision) => decision.grounds !== ''));
    assert.equal(box.run().lastSequence, before, 'nothing is recorded');

    // The same command resumes the run to its report, whose commands then say nothing of it.
    box.script(reviewScript);
    const resumed = await run(box, pullRequest.args, pullRequest.environment);
    assert.equal(resumed.status, 0, resumed.stderr);
    assert.doesNotMatch(resumed.stderr, /can be read now/);
    for (const args of [['report'], ['report', '--run', id]]) {
      const shown = await run(box, args);
      assert.equal(shown.status, 0, shown.stderr);
      assert.equal(shown.stderr, '', args.join(' '));
      assert.equal(shown.stdout, resumed.stdout, 'the short form and the path, as the review printed them');
    }
  });

  it('names the findings and promises no decision when the decision blocks, also once the run is abandoned', async (t) => {
    const box = ReviewSandbox.forTest(t, { ...reviewScript, decider: { exit: 1 } });
    const blocked = await run(box, review(box, '--last-commit'));
    assert.equal(blocked.status, 2, blocked.stderr);
    const { id } = box.run();
    const words = `. Run ${shortRunId(id)} has 3 findings, with no decision recorded, and they can be read now: deep-review status --run ${shortRunId(id)} --json gives them in review.ranking. The status command changes nothing, and its output is not the report.`;
    assert.match(blocked.stderr, /^blocked in decision \(worker-failed\): /m);
    assert.equal(lastLine(blocked.stderr), `${action}${words}`);
    await assertRefusals(box, words);
    const json = JSON.parse((await run(box, ['status', '--run', id, '--json'])).stdout) as { review: { ranking: unknown[]; decisions: unknown } };
    assert.deepEqual([json.review.ranking.length, json.review.decisions], [3, null]);

    assert.equal((await run(box, ['abandon', '--reason', 'no time'])).status, 0);
    assert.equal((await run(box, ['report', '--run', id])).stderr, `refused: run ${id} has no current report, since it was abandoned: no time; deep-review status --run ${id} shows where it is${words}\n`);
  });

  it('says what it said before for a run that blocks before the ranking', async (t) => {
    const box = ReviewSandbox.forTest(t, { triage: { exit: 2 } });
    const blocked = await run(box, review(box, '--last-commit'));
    assert.equal(blocked.status, 2, blocked.stderr);
    assert.match(blocked.stderr, /^blocked in triage \(worker-failed\): /m);
    assert.equal(lastLine(blocked.stderr), action);
    await assertRefusals(box, '');
  });

  /** What both the last line of stderr and the refusals of `report` say of a run that wrote a report before the step it blocked in. */
  const earlierReport = (box: ReviewSandbox, path: string): string => `. Run ${shortRunId(box.run().id)} wrote a report before this step, and that report can be read now: ${path}`;
  /** The copy of the run's report, which exists. */
  const copyOf = (box: ReviewSandbox): string => {
    const copy = reportCopyPath(box.checkpoint.root, box.run());
    assert.ok(existsSync(copy), copy);
    return copy;
  };

  it('names the read-only report when one command reviews a pull request and blocks in the fix pass, which prints that report nowhere else at its end', async (t) => {
    const box = ReviewSandbox.forTest(t, { ...reviewScript, 'fixer:fixes:c1-1': { limit, exit: 1 }, 'fixer:fixes:c2-1': { limit, exit: 1 } });
    const pullRequest = onPullRequest(box, '--fix', ...noChecks);
    const blocked = await run(box, pullRequest.args, pullRequest.environment);
    assert.equal(blocked.status, 2, blocked.stderr);
    assert.equal(blocked.stdout, '', 'the short form of the read-only report is not printed');
    assert.match(blocked.stderr, /^blocked in fixes \(worker-failed\): /m);
    const copy = copyOf(box);
    const words = earlierReport(box, copy);
    assert.equal(lastLine(blocked.stderr), `${action}${words}`);
    assert.doesNotMatch(blocked.stderr, /status --run/, 'the earlier report alone is named');
    await assertRefusals(box, words);

    // The copy is the read-only report. Without it the record is named, which status names too, and without both the refusal is as before.
    const record = box.checkpoint.evidence.pathOf(box.run().review!.continuedFrom!.report.report);
    assert.equal(readFileSync(copy, 'utf8'), readFileSync(record, 'utf8'));
    rmSync(copy);
    await assertRefusals(box, earlierReport(box, record));
    assert.match((await run(box, ['status', '--run', box.run().id])).stdout, new RegExp(`^Continued from: ${RegExp.escape(record)}, `, 'm'));
    rmSync(record);
    await assertRefusals(box, '');
  });

  it('names the report before an answer pass that blocks', async (t) => {
    // The decider asks about the second finding, and its default keeps the code, so the other option opens a pass.
    const box = ReviewSandbox.forTest(t, { ...fixingReviewScript, decider: { output: deciderAnswer([{}, { decision: 'ask', edits: false }, { decision: 'leave' }]) }, 'fixer:answer:pass-1': { limit, exit: 1 } });
    const reported = await run(box, review(box, '--last-commit', '--fix', ...noChecks));
    assert.equal(reported.status, 0, reported.stderr);
    const blocked = await run(box, ['answer', '--run', box.run().id, '--finding', 'SCAN-2', '--option', '2', '--roles', box.rolesRoot]);
    assert.equal(blocked.status, 2, blocked.stderr);
    assert.match(blocked.stderr, /^blocked in answer \(worker-failed\): /m);
    const words = earlierReport(box, copyOf(box));
    assert.equal(lastLine(blocked.stderr), `${action}${words}`);
    await assertRefusals(box, words);
  });

  it('names the report before a reopened fix pass that blocks', async (t) => {
    // The first batch spends past the run budget, so the second is left, and a higher budget opens the fix pass again.
    const box = ReviewSandbox.forTest(t, { ...fixingReviewScript, 'fixer:fixes:c1-1': { ...fixingReviewScript['fixer:fixes:c1-1'], costUsd: 5 }, 'fixer:fixes:c2-1': { limit, exit: 1 } });
    const fix = (budget: string): Promise<Finished> => run(box, review(box, '--last-commit', '--fix', ...noChecks, '--budget-usd', budget));
    const reported = await fix('1');
    assert.equal(reported.status, 0, reported.stderr);
    const blocked = await fix('100');
    assert.equal(blocked.status, 2, blocked.stderr);
    assert.equal(box.run().review!.reportSetAsideBy, 'reopened-fix-pass');
    assert.match(blocked.stderr, /^blocked in fixes \(worker-failed\): /m);
    const words = earlierReport(box, copyOf(box));
    assert.equal(lastLine(blocked.stderr), `${action}${words}`);
    await assertRefusals(box, words);
  });
});
