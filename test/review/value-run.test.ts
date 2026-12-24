import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import type { NewEvent } from '../../src/checkpoint/checkpoint.ts';
import type { RunState } from '../../src/checkpoint/fold.ts';
import { reviewValueOf } from '../../src/checkpoint/value-state.ts';
import { dedicatedFlagValues } from '../../src/config/flags.ts';
import { flagLayerOf, parseSetFlag } from '../../src/config/resolve.ts';
import { configurationSource, type ConfigurationSource } from '../../src/config/source.ts';
import type { ReviewOptions, ReviewOutcome } from '../../src/review/controller.ts';
import { briefOf } from '../../src/review/brief.ts';
import { InvalidPolicyError } from '../../src/review/errors.ts';
import { policyFileName, rolesDigest } from '../../src/review/policy.ts';
import { assembleRoles } from '../../src/roles/assemble.ts';
import { deciderAnswer, valuerAnswer, type Script } from '../helpers/fake-runtime.ts';
import { found, noLeads, reviewScript } from '../helpers/fix-pass-fixture.ts';
import { fakeClaude, type Recorded } from '../helpers/launcher.ts';
import { identity, namerScript, relatedSandbox } from '../helpers/related-sandbox.ts';
import { pullRequestGh, pullRequestSource } from '../helpers/replay-pull-request.ts';
import { reportText, ReviewSandbox, sandboxConcurrency } from '../helpers/review-sandbox.ts';

const label = 'valuer explanation:value';
/** What Claude Code says at a limit of the provider. */
const limit = 'You\'ve hit your session limit · resets 12:10pm (Asia/Seoul)';

/** A sandbox scripted with `script`, and the review of pull request #42, which is its last commit. */
function pullRequestSandbox(t: TestContext, script: Script): { box: ReviewSandbox; review: (change?: Partial<ReviewOptions>, fake?: Record<string, string>) => Promise<ReviewOutcome> } {
  const box = ReviewSandbox.forTest(t, script);
  const scope = pullRequestSource(box, pullRequestGh(box));
  return { box, review: (change = {}, fake = {}) => box.review('claude', { scope, ...change }, fake) };
}

/** The configuration of a command that gives `sets` with --set, and no file. */
function settingsOf(box: ReviewSandbox, sets: readonly string[]): ConfigurationSource {
  const directory = join(box.directory, 'config');
  mkdirSync(directory, { recursive: true });
  const flags = flagLayerOf([...dedicatedFlagValues({ runtime: 'claude', policy: {}, checks: null, executableArgs: [fakeClaude] }), ...sets.map(parseSetFlag)]);
  return configurationSource({ worktree: box.repo, locations: { operator: join(directory, 'operator.toml'), clone: join(directory, 'clone.toml'), invocation: null }, repositoryConfig: true, flags });
}

/** The text of the report of a complete run. */
const reportOf = (box: ReviewSandbox, state: RunState): string => box.checkpoint.evidence.read(state.review!.report!.report).toString('utf8');
/** What the brief of a run says that it did not examine, and what it says of the run with no worker of the valuer. */
const gapsOf = (state: RunState): [string[], string[]] => {
  const without = { ...state, workers: Object.fromEntries(Object.entries(state.workers).filter(([, worker]) => worker.launch.label !== label)) };
  return [briefOf(state).notExamined.map((gap) => gap.text), briefOf(without).notExamined.map((gap) => gap.text)];
};
const workersOf = (state: RunState, name = label) => Object.values(state.workers).filter((worker) => worker.launch.label === name);
const kindsOf = (box: ReviewSandbox, runId: string, kind: string): { version: number; payload: Record<string, unknown> }[] =>
  box.checkpoint.ledger.events(runId).filter((event) => event.kind === kind).map((event) => ({ version: event.version, payload: JSON.parse(event.payload) as Record<string, unknown> }));
/** The prompts of the workers with a label, in the order of their launches. */
const promptsOf = (box: ReviewSandbox, state: RunState, name = label): string[] => workersOf(state, name).map((worker) => box.checkpoint.evidence.read(worker.launch.prompt).toString('utf8'));

// R1, R2, R7, T4, T14 of the review value of a finding.
describe('the valuer of a run of a pull request', { timeout: 600_000, concurrency: sandboxConcurrency }, () => {
  it('gives its facts beside the writer, from the texts of the change that no other worker but the namer gets, with no shell', async (t) => {
    const statement = { value: 'already-stated', quote: 'the parser needs a guard', source: { kind: 'pull-request', commit: null, path: null, part: null } };
    const { box, review } = pullRequestSandbox(t, { ...reviewScript, valuer: { output: valuerAnswer([{ addedInformation: statement }, { actionability: { value: 'limits' } }]) } });
    const recordFile = join(box.directory, 'valuer.json');
    reportText(await review({}, { FAKE_RECORD: recordFile, FAKE_RECORD_ROLE: 'valuer' }));
    const state = box.run();
    const [recorded, ...more] = kindsOf(box, state.id, 'values.recorded');
    assert.deepEqual([recorded?.version, recorded?.payload.workerId, more.length], [1, workersOf(state)[0]!.launch.workerId, 0]);
    assert.deepEqual(['SCAN-1', 'SCAN-2', 'SWEEP-1'].map((id) => reviewValueOf(state.review!, id)?.value ?? null), ['low', 'high', null], 'the finding that the decider left has none');
    assert.deepEqual(state.review!.phases.explanation, { status: 'completed', attempt: 1 });
    const seen = JSON.parse(readFileSync(recordFile, 'utf8')) as Recorded;
    assert.equal(seen.argv[seen.argv.indexOf('--tools') + 1], 'Read,Glob,Grep', 'the tools that read files, and no shell');
    assert.match(seen.stdin, /^Parse with a guard$/m);
    assert.match(seen.stdin, /^Why the parser needs a guard\.$/m);
    assert.match(seen.stdin, /^The subjects of the 1 commit of the change, oldest first:$/m);
    for (const worker of Object.values(state.workers)) {
      if (worker.launch.label === label) continue;
      assert.doesNotMatch(box.checkpoint.evidence.read(worker.launch.prompt).toString('utf8'), /Parse with a guard|Why the parser needs a guard/, worker.launch.label ?? '');
    }
  });

  it('gets the findings that act as decided alone, of a run with a fix, a question, a finding left, one that a fix removes and one that a setting leaves', async (t) => {
    const candidates = [1, 2, 3, 4, 5].map((line) => found('src/a.ts', line, `defect of line ${String(line)}`));
    const { box, review } = pullRequestSandbox(t, {
      triage: { output: { candidates, leads: noLeads, change: null } },
      decider: { output: deciderAnswer([{}, { decision: 'ask' }, { decision: 'leave' }, { decision: 'leave', reason: 'superseded', supersededBy: 0 }, { origin: 'existing' }]) },
    });
    reportText(await review({ configuration: settingsOf(box, ['findings.existing.minor="leave"']) }));
    const state = box.run();
    assert.deepEqual(state.review!.ranking!.map((finding) => finding.id), ['SCAN-1', 'SCAN-2', 'SCAN-3', 'SCAN-4', 'SCAN-5']);
    const [prompt] = promptsOf(box, state);
    assert.match(prompt!, /^The 2 findings that the review asks .*, numbered \[0\] to \[1\], /m);
    assert.deepEqual(prompt!.match(/^\[\d+\] \S+/gm), ['[0] SCAN-1', '[1] SCAN-2']);
    assert.deepEqual((kindsOf(box, state.id, 'values.recorded')[0]!.payload.entries as { id: string }[]).map((entry) => entry.id), ['SCAN-1', 'SCAN-2']);
  });

  it('does not start when no finding acts, and the run has no answer and no failure of it', async (t) => {
    const { box, review } = pullRequestSandbox(t, { ...reviewScript, decider: { output: deciderAnswer([{ decision: 'leave' }, { decision: 'leave' }, { decision: 'leave' }]) } });
    reportText(await review());
    const state = box.run();
    assert.deepEqual([workersOf(state).length, state.review!.values, state.review!.phases.explanation.status], [0, null, 'completed']);
  });
});

// R9, T5, PD27, TD15 of the review value of a finding.
describe('a valuer that gives no valid facts', { timeout: 600_000, concurrency: sandboxConcurrency }, () => {
  it('does not stop the run when it fails twice, and the explanation of the writer is whole', async (t) => {
    const { box, review } = pullRequestSandbox(t, { ...reviewScript, valuer: { exit: 1 } });
    reportText(await review());
    const state = box.run();
    assert.equal(workersOf(state).length, 2);
    assert.deepEqual(kindsOf(box, state.id, 'values.recorded'), []);
    const [failed] = kindsOf(box, state.id, 'values.failed');
    assert.match(failed!.payload.reason as string, /^2 attempts did not complete: /);
    assert.deepEqual([state.review!.values, state.review!.phases.explanation.status, state.review!.explanationDegraded], [{ kind: 'failed', reason: failed!.payload.reason }, 'degraded', false]);
    assert.deepEqual(kindsOf(box, state.id, 'explanation.recorded')[0]!.payload.dropped, []);
    assert.ok(box.logs.some((line) => line.startsWith('phase explanation: no worker judged the review value of a finding: 2 attempts did not complete: ')), box.logs.join('\n'));
    assert.match(reportOf(box, state), /^- No worker judged the review value of the findings, so no block of a finding gives one\. Why: 2 attempts did not complete: /m);
    assert.doesNotMatch(reportOf(box, state), /^- Review value: /m);
    const [given, without] = gapsOf(state);
    assert.deepEqual(given, without);
  });

  it('is recorded as failed when the run reaches its budget before it starts, after the writer answered', async (t) => {
    const { box, review } = pullRequestSandbox(t, { ...reviewScript, writer: { costUsd: 5 } });
    reportText(await review({ flags: { budgetUsd: 5, concurrency: 1 } }));
    const state = box.run();
    assert.equal(workersOf(state).length, 0, 'no valuer launched');
    assert.match(kindsOf(box, state.id, 'values.failed')[0]!.payload.reason as string, /^spent 5\.\d\d USD of the 5\.00 USD run budget$/);
    assert.equal(workersOf(state, 'writer explanation:explanation').length, 1, 'the writer starts first when one worker runs at a time');
    assert.deepEqual(kindsOf(box, state.id, 'explanation.recorded')[0]!.payload.dropped, []);
  });

  it('keeps each valid entry of the last attempt, refuses the finding of the fault with its reason, and tells the second attempt what failed', async (t) => {
    const faulty = valuerAnswer([{}, { addedInformation: { value: 'already-stated', quote: 'words of no text', source: { kind: 'pull-request', commit: null, path: null, part: null } } }, {}]);
    const { box, review } = pullRequestSandbox(t, { ...reviewScript, valuer: { output: faulty } });
    reportText(await review());
    const state = box.run();
    const reason = 'the title and the description of the pull request do not contain the quote';
    assert.deepEqual(kindsOf(box, state.id, 'values.failed'), []);
    const { entries, refused } = kindsOf(box, state.id, 'values.recorded')[0]!.payload as { entries: { id: string }[]; refused: unknown };
    assert.deepEqual([entries.map((entry) => entry.id), refused], [['SCAN-1'], [{ id: 'SCAN-2', reason }]]);
    const [first, second] = promptsOf(box, state);
    assert.doesNotMatch(first!, /What failed in the earlier answer/);
    assert.ok(second!.includes(`\n- The answer breaks 2 rules: Entry [2] names no finding of the task, whose findings are numbered [0] to [1]; Finding [1]: ${reason}\n`), second ?? 'no second attempt');
    assert.ok(box.logs.includes('worker valuer explanation:value: the answer has an entry for [2], which is no finding of its task; not kept'), box.logs.join('\n'));
    assert.equal(state.review!.phases.explanation.status, 'completed');
    assert.ok(reportOf(box, state).includes(`- Review value: none. A model gave no valid facts for this finding: ${reason}.\n`));
  });

  it('stops the run at a limit of the provider with none of the 2 events, and the same command completes it with the answer of the writer kept', async (t) => {
    const { box, review } = pullRequestSandbox(t, { ...reviewScript, valuer: [{ limit, exit: 1 }, {}] });
    const flags = { concurrency: 1 };
    const blocked = await review({ flags });
    assert.ok(blocked.kind === 'blocked', JSON.stringify(blocked));
    assert.deepEqual([blocked.blocker.phase, blocked.blocker.code], ['explanation', 'worker-failed']);
    assert.match(blocked.blocker.detail, /^the valuer worker for explanation:value stopped at a limit of the provider: /);
    const stopped = box.run();
    assert.deepEqual([stopped.review!.values, stopped.review!.report, kindsOf(box, stopped.id, 'explanation.recorded').length], [null, null, 1]);
    reportText(await review({ flags }));
    const state = box.run();
    assert.deepEqual([kindsOf(box, state.id, 'values.recorded').length, kindsOf(box, state.id, 'values.failed').length, workersOf(state, 'writer explanation:explanation').length], [1, 0, 1]);
    assert.deepEqual(state.review!.phases.explanation, { status: 'completed', attempt: 2 });
  });

  it('is recorded as failed when the command after the limit reaches the budget before it starts', async (t) => {
    const { box, review } = pullRequestSandbox(t, { ...reviewScript, valuer: { limit, exit: 1, costUsd: 5 } });
    assert.equal((await review({ flags: { concurrency: 1 } })).kind, 'blocked');
    reportText(await review({ flags: { concurrency: 1, budgetUsd: 5 } }));
    const state = box.run();
    assert.match(kindsOf(box, state.id, 'values.failed')[0]!.payload.reason as string, /^spent \d+\.\d\d USD of the 5\.00 USD run budget/);
    assert.equal(workersOf(state).length, 1, 'no second valuer launched');
    const [given, without] = gapsOf(state);
    assert.deepEqual(given, without);
  });
});

// R16, T9, TD2 of the review value of a finding.
describe('a run of an engine before the valuer', { timeout: 600_000, concurrency: sandboxConcurrency }, () => {
  /** Take the valuer out of the sandbox's roles, as a directory of roles of an engine before it has them. */
  const withoutValuer = (box: ReviewSandbox): void => {
    for (const name of ['manifest.json', policyFileName]) {
      const file = join(box.rolesRoot, name);
      const content = JSON.parse(readFileSync(file, 'utf8')) as { roles: Record<string, unknown> };
      delete content.roles.valuer;
      writeFileSync(file, JSON.stringify(content, null, 2));
    }
    for (const name of ['valuer-brief.md', 'valuer-rubric.md']) rmSync(join(box.rolesRoot, 'fragments', name));
  };

  it('is continued with the roles it started with, and records no review value', async (t) => {
    const { box, review } = pullRequestSandbox(t, { triage: { exit: 2 } });
    const first = await review();
    assert.ok(first.kind === 'blocked', JSON.stringify(first));
    withoutValuer(box);
    const digest = rolesDigest(assembleRoles(box.rolesRoot));
    const events: NewEvent[] = box.checkpoint.ledger.events(first.runId).slice(1).filter((event) => ['scope.captured', 'review.configured'].includes(event.kind)).map((event) => {
      const payload = JSON.parse(event.payload) as { roles: { role: string }[] };
      return event.kind === 'review.configured' ? { kind: event.kind, version: 27, payload: { ...payload, rolesDigest: digest, roles: payload.roles.filter(({ role }) => role !== 'valuer') } } : { kind: event.kind, version: event.version, payload };
    });
    box.checkpoint.append(first.runId, box.checkpoint.fold(first.runId).lastSequence, [{ kind: 'run.abandoned', version: 1, payload: { reason: 'stand in for an older engine' } }]);
    const older = box.checkpoint.createRun({ worktree: box.repo });
    box.checkpoint.append(older.id, older.lastSequence, events);
    box.script(reviewScript);
    const outcome = await review();
    reportText(outcome);
    assert.equal(outcome.runId, older.id, 'the older run is the one continued');
    const state = box.checkpoint.fold(older.id);
    assert.deepEqual([state.review!.valueStep, state.review!.values, workersOf(state).length], [false, null, 0]);
    assert.equal(reviewValueOf(state.review!, 'SCAN-1'), null);
    assert.equal(kindsOf(box, older.id, 'explanation.recorded').length, 1);
  });

  it('has roles that a new run of this engine is refused with, by the name of the role', async (t) => {
    const { box, review } = pullRequestSandbox(t, reviewScript);
    withoutValuer(box);
    await assert.rejects(review(), (error: unknown) => error instanceof InvalidPolicyError && /must name exactly the roles the review runs: it does not name valuer$/.test(error.message));
    assert.deepEqual(box.checkpoint.listRuns(), [], 'no run is created');
  });
});

// R13 of a review that reads related repositories; T8, TD17 of the review value of a finding.
describe('a citation of a related repository in a basis of the valuer', { timeout: 600_000 }, () => {
  it('is checked like that of each other worker, recorded at version 2 with its place, and marked in the report when the file has no such line', async (t) => {
    const box = ReviewSandbox.forTest(t);
    const { environment, commit, change } = relatedSandbox(box);
    const cited = `${identity}@${commit.slice(0, 7)}:sql/close_month.sql`;
    const basis = `The procedure ${cited}:1 gives the result, and ${cited}:9 does not.`;
    box.script({ ...reviewScript, ...namerScript(change), valuer: { output: valuerAnswer([{ actionability: { value: 'removes', basis } }, {}]) } });
    reportText(await box.review('claude', { scope: pullRequestSource(box, pullRequestGh(box)) }, environment));
    const state = box.run();
    const [event, ...more] = kindsOf(box, state.id, 'related.cited');
    assert.deepEqual([event?.version, more.length], [2, 0]);
    const place = { kind: 'valuer', id: workersOf(state)[0]!.launch.workerId };
    assert.deepEqual(state.review!.related!.citations.map((citation) => [citation.text, citation.place, citation.result]), [[`${cited}:1`, place, 'found'], [`${cited}:9`, place, 'no-line']]);
    const report = reportOf(box, state);
    assert.ok(report.includes(`This change can remove the defect (\`removes\`). ${basis}`), report);
    assert.ok(report.includes(`- \`${cited}:9\` in the facts of the valuer: the file has fewer lines.`), report);
    assert.ok(!report.includes(`- \`${cited}:1\``), 'the citation that the file holds has no mark');
  });
});
