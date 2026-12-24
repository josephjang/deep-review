// `deep-review answer --review-value` (R10, T7 of the review value of a
// finding): a person's own review value of a finding, which the ledger
// holds beside the facts of the valuer.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { reviewValueOf } from '../../src/checkpoint/value-state.ts';
import { judgeValue, whyNotValued } from '../../src/review/answer.ts';
import { ReviewRefusedError } from '../../src/review/errors.ts';
import { reportCopyPath } from '../../src/review/report-copy.ts';
import { deciderAnswer, valuerAnswer, type Script } from '../helpers/fake-runtime.ts';
import { noLeads, reviewScript } from '../helpers/fix-pass-fixture.ts';
import { baseEnvironment, node, type Finished } from '../helpers/launcher.ts';
import { pullRequestGh, pullRequestSource } from '../helpers/replay-pull-request.ts';
import { commitAll, git, write } from '../helpers/repository.ts';
import { configured, fixAndAsk, formPullRequest, originDecisions, recordedValue, valuedPullRequest, valuerAnswers, valuerFails } from '../helpers/review-history.ts';
import { ReviewSandbox, reportText, sandboxConcurrency } from '../helpers/review-sandbox.ts';

const cli = resolve(import.meta.dirname, '../../src/cli.ts');

describe('whyNotValued', () => {
  it('takes a complete run of this worktree with an answer of the valuer', () => {
    const history = valuedPullRequest(valuerAnswers([recordedValue('RIPPLE-1'), recordedValue('SWEEP-1')]));
    assert.equal(whyNotValued(history.fold(), '/w'), null);
    assert.match(whyNotValued(history.fold(), '/elsewhere')!, /was reviewed in worktree \/w, not \/elsewhere/);
  });

  it('refuses a run that is not complete, one with no valuer, one whose valuer failed and one that asks about nothing, each with its reason', () => {
    assert.match(whyNotValued(configured().fold(), '/w')!, /^run run-1 is active, and a review value is given to a run that wrote its report; resume or abandon it first$/);
    assert.match(whyNotValued(formPullRequest('report', {}, fixAndAsk).fold(), '/w')!, /^run run-1 has no review value, since it started no valuer; only a review of a pull request that does not start with --fix starts one/);
    assert.equal(whyNotValued(valuedPullRequest(valuerFails).fold(), '/w'), 'run run-1 has no review value, since its valuer gave no facts: failed: The answer does not match the output schema');
    const nothing = valuedPullRequest((history) => history, [{ ...originDecisions[1]!, id: 'RIPPLE-1' }, originDecisions[1]!]);
    assert.equal(whyNotValued(nothing.fold(), '/w'), 'run run-1 has no review value, since the review asks about none of its findings');
  });
});

describe('deep-review answer --review-value', { timeout: 600_000, concurrency: sandboxConcurrency }, () => {
  /** A review of a pull request with a critical finding to fix, a minor one to fix whose entry the engine refuses, and one that the decider left. */
  const valued: Script = {
    ...reviewScript,
    'merge-rank': { output: { findings: [0, 1, 2].map((primary) => ({ primary, members: [], severity: primary === 0 ? 'critical' : 'minor', summary: `finding [${String(primary)}]`, reason: 'r' })) } },
    decider: { output: deciderAnswer([{}, {}, { decision: 'leave' }]) },
    valuer: { output: valuerAnswer([{}, { actionability: { value: 'removes', basis: ' ' } }]) },
  };
  const environment = (box: ReviewSandbox): NodeJS.ProcessEnv => ({ ...baseEnvironment, FAKE_SCRIPT: box.scriptFile });
  const run = (box: ReviewSandbox, ...args: string[]): Promise<Finished> => node([cli, ...args], { cwd: box.repo, env: environment(box) });
  const give = (box: ReviewSandbox, ...args: string[]): Promise<Finished> => run(box, 'answer', ...args);
  const treeOf = (box: ReviewSandbox): string => git(box.repo, 'status', '--porcelain=v1', '--untracked-files=all') + git(box.repo, 'rev-parse', 'HEAD');
  async function valuedSandbox(t: TestContext, script: Script = valued): Promise<ReviewSandbox> {
    const box = ReviewSandbox.forTest(t, script);
    reportText(await box.review('claude', { scope: pullRequestSource(box, pullRequestGh(box)) }));
    return box;
  }
  /** Review one more commit of the sandbox, which is no pull request, with `script`. */
  async function reviewAgain(box: ReviewSandbox, script: Script): Promise<string> {
    const before = new Set(box.checkpoint.foldRuns().map((state) => state.id));
    box.script(script);
    write(box.repo, 'src/c.ts', `export const c = ${String(before.size)};\n`);
    commitAll(box.repo, 'another change');
    await box.review('claude');
    return box.checkpoint.foldRuns().find((state) => !before.has(state.id))!.id;
  }
  const personLine = /^- Review value: `(high|low)`, recorded by a person on [0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z\. /;

  it('records the value, prints it, the block and the path, writes the copy again, starts no worker and edits no file, and the last value of a finding applies', async (t) => {
    const box = await valuedSandbox(t);
    const reviewed = box.run();
    const [critical, refused] = reviewed.review!.ranking!.map((finding) => finding.id);
    assert.deepEqual([reviewValueOf(reviewed.review!, critical!)?.value, reviewValueOf(reviewed.review!, refused!)?.value], ['high', null]);
    const tree = treeOf(box);

    // A person can record `low` for a critical finding, and the report says why deep-review read `high`.
    const first = await give(box, '--finding', '1', '--review-value', 'low', '--note', 'the team knows it');
    assert.equal(first.status, 0, first.stderr);
    const lines = first.stdout.trimEnd().split('\n');
    assert.equal(lines[0], `review value recorded: run ${reviewed.id}, finding 1, low`);
    assert.equal(lines[1], '<a id="finding-1"></a>', 'then the block of the finding');
    const field = lines.find((line) => line.startsWith('- Review value: '))!;
    assert.match(field, personLine);
    assert.ok(field.includes('Note: the team knows it. deep-review read `high`, because the severity is `critical`. A model gave these facts, and no verifier examined them. The change does not state this result'), field);
    assert.equal(lines.at(-1), reportCopyPath(box.checkpoint.root, reviewed));
    assert.ok(readFileSync(lines.at(-1)!, 'utf8').includes(field), 'the copy is written again');

    // A later value of the same finding applies, and the id names the finding as its number does.
    const second = await give(box, '--finding', critical!, '--review-value', 'high', '--run', reviewed.id.slice(0, 8));
    assert.equal(second.status, 0, second.stderr);
    assert.equal(second.stdout.split('\n')[0], `review value recorded: run ${reviewed.id}, finding 1, high`);

    // A person can give a value to a finding whose entry the engine refused, and code read none.
    const third = await give(box, '--finding', '2', '--review-value', 'high');
    assert.equal(third.status, 0, third.stderr);
    assert.ok(third.stdout.includes(' A model gave no valid facts for this finding: the basis of the actionability is blank.\n'), third.stdout);

    const state = box.checkpoint.fold(reviewed.id);
    const events = box.checkpoint.ledger.events(reviewed.id).filter((event) => event.kind === 'value.judged').map((event) => [event.version, JSON.parse(event.payload)]);
    assert.deepEqual(events, [
      [1, { id: critical, value: 'low', note: 'the team knows it', read: 'high' }],
      [1, { id: critical, value: 'high', note: null, read: 'high' }],
      [1, { id: refused, value: 'high', note: null, read: null }],
    ]);
    const applied = reviewValueOf(state.review!, critical!)!;
    assert.deepEqual([applied.value, applied.by, applied.person!.note, reviewValueOf(state.review!, refused!)!.value], ['high', 'person', null, 'high']);
    assert.deepEqual([state.review!.answers, state.review!.answerPasses, Object.keys(state.workers).length], [[], [], Object.keys(reviewed.workers).length], 'no answer, no pass and no worker');
    assert.equal(treeOf(box), tree, 'no file of the worktree changes');
    const json = JSON.parse((await run(box, 'report', '--json')).stdout) as { findings: { reviewValue: { value: string; by: string } | null }[] };
    assert.deepEqual(json.findings.map((finding) => finding.reviewValue === null ? null : [finding.reviewValue.value, finding.reviewValue.by]), [['high', 'person'], ['high', 'person'], null]);
  });

  it('refuses a flag of an answer, a grade or an origin, a value it does not know, no finding and an empty note as usage errors, and records nothing', async (t) => {
    const box = await valuedSandbox(t);
    const usage = async (message: RegExp, ...args: string[]): Promise<void> => {
      const result = await give(box, ...args);
      assert.equal(result.status, 1, args.join(' '));
      assert.match(result.stderr, message);
    };
    const given = ['--finding', '1', '--review-value', 'low'];
    await Promise.all([
      ...[['--option', '1'], ['--accept'], ['--reject'], ['--record-only'], ['--budget-usd', '5'], ['--roles', box.rolesRoot]].map((stray) => usage(new RegExp(`--review-value records your review value .* does not go with ${stray[0]!}\n`), ...given, ...stray)),
      usage(/--origin records your origin .* does not go with --review-value\n/, ...given, '--origin', 'existing'),
      usage(/--risk gives a grade of the change.* does not go with --finding, --review-value\n/, ...given, '--risk', 'low'),
      usage(/--review-value takes one of high, low, not "medium"/, '--finding', '1', '--review-value', 'medium'),
      usage(/--review-value needs --finding/, '--review-value', 'low'),
      usage(/--note needs text/, ...given, '--note', ' '),
      usage(/^Unknown run ffffffff$/m, ...given, '--run', 'ffffffff'),
    ]);
    assert.deepEqual(box.run().review!.personValues, {});
  });

  it('refuses a finding that the run does not have or that the valuer did not get, with exit 2 and the reason', async (t) => {
    const box = await valuedSandbox(t);
    const { id } = box.run();
    for (const [finding, reason] of [['4', `run ${id} has 3 findings, so it has no finding 4`], ['NOPE-1', `run ${id} has no finding NOPE-1`], ['3', `finding 3 of run ${id} has no review value, since the review asked nothing about it when its valuer started`]] as const) {
      const result = await give(box, '--finding', finding, '--review-value', 'low');
      assert.equal(result.status, 2, finding);
      assert.ok(result.stderr.includes(reason), result.stderr);
    }
    assert.deepEqual(box.run().review!.personValues, {});
  });

  it('uses the newest complete run and names a later run that is not complete, but goes back to no older run when the newest complete one has no answer of the valuer', async (t) => {
    const box = await valuedSandbox(t);
    const first = box.run().id;
    const blocked = await reviewAgain(box, { triage: { exit: 2 } });
    const passed = await give(box, '--finding', '1', '--review-value', 'low');
    assert.equal(passed.status, 0, passed.stderr);
    assert.deepEqual(passed.stdout.split('\n').slice(0, 2), [`Not shown: run ${blocked.slice(0, 8)}, a later run, is blocked (worker-failed).`, `review value recorded: run ${first}, finding 1, low`]);
    // The blocked run is abandoned, so the next review is a new run, which completes with no valuer.
    assert.equal((await run(box, 'abandon', '--run', blocked, '--reason', 'test')).status, 0);
    const complete = await reviewAgain(box, { triage: { output: { candidates: [], leads: noLeads, change: null } } });
    const refused = await give(box, '--finding', '1', '--review-value', 'high');
    assert.equal(refused.status, 2);
    assert.match(refused.stderr, new RegExp(`run ${complete} has no review value, since it started no valuer; .*; name another run with --run <id>`));
    const named = await give(box, '--finding', '1', '--review-value', 'high', '--run', first);
    assert.equal(named.status, 0, named.stderr);
    assert.deepEqual(Object.values(box.checkpoint.fold(first).review!.personValues).map((value) => value.value), ['high']);
  });

  it('refuses a worktree with no complete run, and a named run that is not complete', async (t) => {
    const box = ReviewSandbox.forTest(t, { triage: { exit: 2 } });
    await box.review('claude');
    const options = { checkpoint: box.checkpoint, worktree: box.repo, finding: '1', value: 'low', note: null, log: () => {} } as const;
    assert.throws(() => judgeValue(options), (error: unknown) => error instanceof ReviewRefusedError && /^no run of worktree .* is complete, so none takes a review value; deep-review status --all lists the runs$/.test(error.message));
    assert.throws(() => judgeValue({ ...options, runId: box.run().id }), (error: unknown) => error instanceof ReviewRefusedError && /is blocked, and a review value is given to a run that wrote its report/.test(error.message));
  });
});
