import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';
import { originOf } from '../../src/checkpoint/answer-state.ts';
import { judgeOrigin, whyNotJudgeable } from '../../src/review/answer.ts';
import { ReviewRefusedError } from '../../src/review/errors.ts';
import { reportCopyPath } from '../../src/review/report-copy.ts';
import { baseEnvironment, node, type Finished } from '../helpers/launcher.ts';
import { commitAll, git, write } from '../helpers/repository.ts';
import { deciderAnswer, type Script } from '../helpers/fake-runtime.ts';
import { configured, readOnlyReported, reported, withOrigins } from '../helpers/review-history.ts';
import { ReviewSandbox, reportText, sandboxConcurrency } from '../helpers/review-sandbox.ts';

// `deep-review answer --origin` (R8, R9 of the origin of a finding).

const cli = resolve(import.meta.dirname, '../../src/cli.ts');
const found = (file: string, line: number, summary: string): Record<string, unknown> => ({ file, line, summary, detail: `${summary}: the failure` });
const noLeads = ['REMOVALS', 'RIPPLE', 'FOOTGUNS', 'WRAPPERS', 'EFFICIENCY', 'DESIGN', 'DUPLICATION', 'ALTITUDE', 'CONVENTIONS'].map((angle) => ({ angle, lead: null }));

/** A review whose triage finds two defects, which the decider fixes, `introduced`, and leaves as outside the change, `existing`. */
const decided: Script = {
  triage: { output: { candidates: [found('src/a.ts', 2, 'text is dereferenced when null'), found('src/b.ts', 1, 'b calls parse without importing it')], leads: noLeads, change: null } },
  decider: { output: deciderAnswer([{}, { decision: 'leave' }]) },
};

/** A review whose triage finds nothing, so it ranks no finding and records no decision. */
const nothingFound: Script = { triage: { output: { candidates: [], leads: noLeads, change: null } } };

describe('whyNotJudgeable', () => {
  it('takes a complete run of this worktree whose decisions record an origin', () => {
    assert.equal(whyNotJudgeable(withOrigins(readOnlyReported()).fold(), '/w'), null);
  });

  it('refuses an active, a blocked and an abandoned run, another worktree\'s, one that ranked no finding and one whose decisions have no origin, each with its reason', () => {
    assert.match(whyNotJudgeable(configured().fold(), '/w')!, /^run run-1 is active, and an origin is given to a run that wrote its report; resume or abandon it first$/);
    const blocked = configured().start('triage').add('phase.finished', { phase: 'triage', attempt: 1, outcome: 'blocked', blocker: { code: 'budget', detail: 'd', action: 'a' } });
    assert.match(whyNotJudgeable(blocked.fold(), '/w')!, /is blocked, and an origin is given/);
    assert.match(whyNotJudgeable(withOrigins(readOnlyReported()).add('run.abandoned', { reason: 'r' }).fold(), '/w')!, /^run run-1 is abandoned$/);
    assert.match(whyNotJudgeable(withOrigins(readOnlyReported()).fold(), '/elsewhere')!, /was reviewed in worktree \/w, not \/elsewhere/);
    const nothing = withOrigins(readOnlyReported()).fold();
    assert.equal(whyNotJudgeable({ ...nothing, review: { ...nothing.review!, ranking: [], decisions: null } }, '/w'), 'run run-1 ranked no finding, so it recorded no decision and has no origin to change');
    assert.equal(whyNotJudgeable(readOnlyReported().fold(), '/w'), 'run run-1 recorded its decisions before deep-review recorded the origin of a finding, so it has no origin to change; review the change again for a run that has');
  });

  it('refuses a run configured before the decision step, which ranked findings but recorded no decision, without saying it recorded decisions', () => {
    const legacy = reported().fold();
    assert.deepEqual([legacy.review!.phases.decision.status, legacy.review!.ranking!.length > 0, legacy.review!.decisions], ['skipped', true, null]);
    assert.equal(whyNotJudgeable(legacy, '/w'), 'run run-1 was configured before the decision step, so it recorded no decision and has no origin to change; review the change again for a run that has');
  });
});

describe('deep-review answer --origin', { timeout: 600_000, concurrency: sandboxConcurrency }, () => {
  const environment = (box: ReviewSandbox): NodeJS.ProcessEnv => ({ ...baseEnvironment, FAKE_SCRIPT: box.scriptFile });
  const run = (box: ReviewSandbox, ...args: string[]): Promise<Finished> => node([cli, 'answer', ...args], { cwd: box.repo, env: environment(box) });
  const treeOf = (box: ReviewSandbox): string => git(box.repo, 'status', '--porcelain=v1', '--untracked-files=all') + git(box.repo, 'rev-parse', 'HEAD');

  it('records the origin on the newest run with origins, passing over one that ranked no finding, prints it, the block and the path, writes the copy again, and starts no worker and edits no file', async (t) => {
    const box = ReviewSandbox.forTest(t, decided);
    reportText(await box.review('claude'));
    box.script(nothingFound);
    write(box.repo, 'src/c.ts', 'export const c = 3;\n');
    commitAll(box.repo, 'another change');
    reportText(await box.review('claude'));
    const runs = box.checkpoint.foldRuns().toSorted((a, b) => b.lastSequence - a.lastSequence);
    assert.equal(runs.length, 2);
    assert.deepEqual(runs[0]!.review!.ranking ?? [], [], 'the newest ranked no finding');
    const decidedRun = runs[1]!;
    const id = decidedRun.review!.decisions![0]!.id;
    assert.deepEqual([originOf(decidedRun.review!, id)?.value, originOf(decidedRun.review!, id)?.by], ['introduced', 'decider']);
    const tree = treeOf(box);

    const first = await run(box, '--finding', '1', '--origin', 'worsened', '--note', 'the new caller reaches it');
    assert.equal(first.status, 0, first.stderr);
    const lines = first.stdout.trimEnd().split('\n');
    assert.equal(lines[0], `origin recorded: run ${decidedRun.id}, finding 1, worsened`);
    assert.equal(lines[1], '<a id="finding-1"></a>', 'then the block of the finding');
    assert.ok(lines.some((line) => /^- Origin: `worsened`, recorded by a person on [0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z\. Note: the new caller reaches it\. deep-review recorded `introduced`: fake basis for \[0\]/.test(line)), first.stdout);
    assert.equal(lines.at(-1), reportCopyPath(box.checkpoint.root, decidedRun));
    assert.match(readFileSync(lines.at(-1)!, 'utf8'), /^- Origin: `worsened`, recorded by a person on /m, 'the copy is written again');
    const judged = box.checkpoint.fold(decidedRun.id);
    assert.deepEqual([originOf(judged.review!, id)?.value, originOf(judged.review!, id)?.by, judged.review!.answers, judged.review!.answerPasses], ['worsened', 'person', [], []]);
    assert.equal(Object.keys(judged.workers).length, Object.keys(decidedRun.workers).length, 'no worker starts');
    assert.equal(treeOf(box), tree, 'no file of the worktree changes');

    // A later origin of the same finding applies, and the id names the finding as its number does.
    const second = await run(box, '--finding', id, '--origin', 'existing', '--run', decidedRun.id.slice(0, 8));
    assert.equal(second.status, 0, second.stderr);
    assert.equal(second.stdout.split('\n')[0], `origin recorded: run ${decidedRun.id}, finding 1, existing`);
    const again = box.checkpoint.fold(decidedRun.id).review!;
    assert.deepEqual([originOf(again, id)?.value, originOf(again, id)?.person?.note], ['existing', null]);
    const json = JSON.parse((await node([cli, 'report', '--run', decidedRun.id, '--json'], { cwd: box.repo, env: environment(box) })).stdout) as { findings: { origin: { value: string; by: string } }[] };
    assert.deepEqual([json.findings[0]!.origin.value, json.findings[0]!.origin.by], ['existing', 'person']);
  });

  it('refuses a flag of an answer or a grade, an origin it does not know, no finding and an empty note as usage errors, and records nothing', async (t) => {
    const box = ReviewSandbox.forTest(t, decided);
    reportText(await box.review('claude'));
    const usage = async (message: RegExp, ...args: string[]): Promise<void> => {
      const result = await run(box, ...args);
      assert.equal(result.status, 1, args.join(' '));
      assert.match(result.stderr, message);
    };
    for (const stray of [['--option', '1'], ['--accept'], ['--reject'], ['--record-only'], ['--budget-usd', '5'], ['--roles', box.rolesRoot], ['--risk', 'low']]) await usage(new RegExp(`does not go with ${stray[0]!}\n`), '--finding', '1', '--origin', 'existing', ...stray);
    await usage(/--origin takes one of introduced, worsened, existing, not "old"/, '--finding', '1', '--origin', 'old');
    await usage(/--origin needs --finding/, '--origin', 'existing');
    await usage(/--note needs text/, '--finding', '1', '--origin', 'existing', '--note', ' ');
    await usage(/^Unknown run ffffffff$/m, '--finding', '1', '--origin', 'existing', '--run', 'ffffffff');
    assert.deepEqual(box.run().review!.personOrigins, {});
  });

  it('refuses a finding the run does not have, and a run that ranked no finding, with exit 2 and the reason', async (t) => {
    const box = ReviewSandbox.forTest(t, decided);
    reportText(await box.review('claude'));
    const judged = box.run();
    const count = judged.review!.ranking!.length;
    const past = await run(box, '--finding', String(count + 1), '--origin', 'existing');
    assert.equal(past.status, 2);
    assert.match(past.stderr, new RegExp(`run ${judged.id} has ${String(count)} findings?, so it has no finding ${String(count + 1)}`));
    const unknown = await run(box, '--finding', 'NOPE-1', '--origin', 'existing');
    assert.equal(unknown.status, 2);
    assert.match(unknown.stderr, new RegExp(`run ${judged.id} has no finding NOPE-1`));
    box.script(nothingFound);
    write(box.repo, 'src/c.ts', 'export const c = 3;\n');
    commitAll(box.repo, 'another change');
    reportText(await box.review('claude'));
    const newest = box.checkpoint.foldRuns().find((candidate) => candidate.id !== judged.id)!;
    const none = await run(box, '--finding', '1', '--origin', 'existing', '--run', newest.id);
    assert.equal(none.status, 2);
    assert.match(none.stderr, new RegExp(`run ${newest.id} ranked no finding, so it recorded no decision and has no origin to change`));
    assert.deepEqual(box.checkpoint.fold(judged.id).review!.personOrigins, {});
  });

  it('refuses a worktree with no run to take an origin, and a run that is not complete', async (t) => {
    const box = ReviewSandbox.forTest(t, { triage: { exit: 2 } });
    await box.review('claude');
    const options = { checkpoint: box.checkpoint, worktree: box.repo, finding: '1', value: 'existing', note: null, log: () => {} } as const;
    assert.throws(() => judgeOrigin(options), (error: unknown) => error instanceof ReviewRefusedError && /^no complete run of this worktree recorded the origin of its findings/.test(error.message));
    assert.throws(() => judgeOrigin({ ...options, runId: box.run().id }), (error: unknown) => error instanceof ReviewRefusedError && /is blocked, and an origin is given to a run that wrote its report/.test(error.message));
  });
});
