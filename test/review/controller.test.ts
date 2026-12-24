import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { Checkpoint } from '../../src/checkpoint/checkpoint.ts';
import { InvalidHistoryError, RunClosedError, StaleRevisionError } from '../../src/checkpoint/errors.ts';
import { maxStraysPerCheck } from '../../src/checkpoint/events.ts';
import type { RunState } from '../../src/checkpoint/fold.ts';
import { dedicatedFlagValues } from '../../src/config/flags.ts';
import { flagLayerOf, parseSetFlag } from '../../src/config/resolve.ts';
import { configurationSource } from '../../src/config/source.ts';
import { flagCheckSettings } from '../../src/review/checks/discover.ts';
import { claimCommandFor, inFlightOf, presurveyRulesFiles, recordSettled, snapshotCommandFor, spendBound, type InFlight, type Settled } from '../../src/review/controller.ts';
import type { Unit } from '../../src/review/steps.ts';
import { claimPathPlaceholder } from '../../src/review/tasks.ts';
import { captureScope } from '../../src/scope/capture.ts';
import { claudeAdapter } from '../../src/runtime/claude.ts';
import { InvalidPolicyError, ReviewRefusedError } from '../../src/review/errors.ts';
import { maxConcurrency, policyFileName } from '../../src/review/policy.ts';
import { fakeClaude, until } from '../helpers/launcher.ts';
import { finish, launch, worker } from '../helpers/review-history.ts';
import { acquireRunLock, acquireStartLock, type ReleaseLock } from '../../src/review/lock.ts';
import { shortRunId } from '../../src/review/runs.ts';
import { describeRun } from '../../src/review/status.ts';
import { policyWords } from '../../src/review/survey.ts';
import { answerPhases, fixPhases, phases, type FinderRole } from '../../src/review/vocabulary.ts';
import { paddedVersionBytes } from '../helpers/fake-probe.ts';
import { assessorAnswer, deciderAnswer, type Script } from '../helpers/fake-runtime.ts';
import { afterFind, cliEntry, fakeCheckCommand, loadedRunnerTimeoutMs, otherEngine, appending, reportText, ReviewSandbox, sandboxConcurrency, scopeSource } from '../helpers/review-sandbox.ts';
import { statsText } from '../helpers/stats.ts';
import { commitAll, git, write } from '../helpers/repository.ts';

/** How a configured run's `runtime-unqualified` refusal ends: an action that works on a resume, which ignores --executable. */
const pinnedAction = (state: RunState): string => {
  const { executable } = state.review!.configuration;
  return `; make ${executable}, the executable run ${state.id} is pinned to, qualify again (reinstall the runtime version the run started with) and run the command again, or abandon the run with \`deep-review abandon --run ${state.id} --reason <text>\` and start a new one; a configured run ignores --executable`;
};

/** The nine leads with nothing in them. */
const noLeads = ['REMOVALS', 'RIPPLE', 'FOOTGUNS', 'WRAPPERS', 'EFFICIENCY', 'DESIGN', 'DUPLICATION', 'ALTITUDE', 'CONVENTIONS'].map((angle) => ({ angle, lead: null }));

/** A candidate as a finder returns it. */
const found = (file: string, line: number, summary: string): Record<string, unknown> => ({ file, line, summary, detail: `${summary}: the failure a user would see` });

/** The triage's account of the change in the full script (R3 of the brief of a run). */
const changeAccount = {
  title: 'Parse with a guard',
  what: 'The parser reads the length of its input, and another function calls it.',
  why: 'The commit says the parser needs a caller.',
  whyFrom: ['HEAD'],
  restsOn: ['src/a.ts'],
};

/** The surveyor's answer of a read-only run that names the sandbox's AGENTS.md as its one convention source. */
const surveyedAgents = { output: { conventions: [{ path: 'AGENTS.md', level: 'repository', governs: 'how globs are quoted', appliesTo: null, grounds: null }], userRules: [], checks: null, note: '' } };

/**
 * A review in which the surveyor names the rules file, the triage and RIPPLE find candidates at one line, the
 * SCAN one located and one RIPPLE one unlocated, deduplication folds the
 * located pair, the verifier refutes one and confirms the rest, the sweep
 * adds a design candidate, and merge-rank ranks them.
 */
const fullScript: Script = {
  surveyor: surveyedAgents,
  triage: { output: { candidates: [found('src/a.ts', 2, 'text is dereferenced when null'), found('src\\a.ts', 6, 'other() passes null')], leads: [
    { angle: 'REMOVALS', lead: 'src/gone.ts was deleted' }, { angle: 'RIPPLE', lead: 'callers of parse()' }, { angle: 'FOOTGUNS', lead: null }, { angle: 'WRAPPERS', lead: null },
    { angle: 'EFFICIENCY', lead: null }, { angle: 'DESIGN', lead: null }, { angle: 'DUPLICATION', lead: null }, { angle: 'ALTITUDE', lead: null }, { angle: 'CONVENTIONS', lead: null },
  ], change: changeAccount } },
  'finder-RIPPLE': { output: { candidates: [found('/somewhere/src/a.ts', 2, 'parse(null) from other()'), found('src/nowhere.ts', 1, 'a caller outside the scope')] } },
  // WRAPPERS fails once with a malformed answer, then answers.
  'finder-WRAPPERS': [{ malformed: true }, { output: { candidates: [] } }],
  'deduplication:deduplication': { output: { groups: [{ members: [0, 2], keep: 2, reason: 'the same null dereference at line 2' }] } },
  // Group g1 is src/a.ts: [0] SCAN-2 at line 6 and [1] RIPPLE-1 at line 2 sorted by line, so [0] RIPPLE-1, [1] SCAN-2; g2 is the unlocated RIPPLE-2.
  'verifier:verification:g1': { output: { verdicts: [{ index: 0, verdict: 'CONFIRMED', evidence: 'line 2 dereferences text with !' }, { index: 1, verdict: 'REFUTED', evidence: 'other() is never called' }] } },
  'verifier:verification:g2': { output: { verdicts: [{ index: 0, verdict: 'PLAUSIBLE', evidence: 'no such file in the change; a caller elsewhere may exist' }] } },
  sweep: { output: { candidates: [{ ...found('src/b.ts', 1, 'b duplicates a call parse already makes'), angle: 'DUPLICATION' }] } },
  'merge-rank': { output: { findings: [
    { primary: 0, members: [1], severity: 'major', summary: 'parse dereferences null; also at the unlocated caller', reason: 'one root cause' },
    { primary: 2, members: [], severity: 'minor', summary: 'duplicate call', reason: 'a cleanup' },
  ] } },
  // RIPPLE-1 is decided fix; SWEEP-1 asks the author, keeping the code by default.
  decider: { output: deciderAnswer([{}, { decision: 'ask', edits: false }]) },
};

/** A worker launch as another writer appends it, its prompt and schema frozen in the checkpoint's evidence store, which the append verifies. */
const frozenLaunch = (checkpoint: Checkpoint, workerId: string, label: string): Record<string, unknown> => ({ ...launch(workerId, label), prompt: checkpoint.evidence.put('a prompt'), schema: checkpoint.evidence.put('{}') });
/** A worker finish as another writer appends it, its outputs frozen in the checkpoint's evidence store. */
const frozenFinish = (checkpoint: Checkpoint, workerId: string): Record<string, unknown> => ({ ...finish(workerId), stdout: checkpoint.evidence.put('out'), stderr: checkpoint.evidence.put(''), output: checkpoint.evidence.put('{}') });

/** Whether a lock is free: this process takes it and lets it go at once, where a lock still held, by another connection in this process too, is refused. */
const lockFree = (acquire: () => ReleaseLock): boolean => {
  try {
    acquire()();
    return true;
  } catch (error) {
    if (error instanceof ReviewRefusedError && error.code === 'lock-held') return false;
    throw error;
  }
};

describe('runReview', { timeout: 600_000, concurrency: sandboxConcurrency }, () => {

  it('reviews a change through every phase on the fake Claude and writes the report', async (t) => {
    const box = ReviewSandbox.forTest(t);
    box.script(fullScript);
    const outcome = await box.review('claude');
    const text = reportText(outcome);
    const state = box.run();
    assert.equal(state.review?.report !== null, true);
    // A run without --fix surveys first, skips the related repositories of a run with the empty permitted list, decides its findings, skips the explanation of a run of a pull request and the seven phases of the fix pass, and has no fix state.
    assert.deepEqual(Object.values(state.review!.phases).map((phase) => phase.status), ['completed', 'skipped', 'completed', 'completed', 'completed', 'completed', 'completed', 'completed', 'completed', 'completed', 'completed', 'skipped', 'skipped', 'skipped', 'skipped', 'skipped', 'skipped', 'skipped', 'skipped', 'skipped', 'skipped', 'completed']);
    assert.equal(state.review!.fix, null);
    assert.equal(state.review!.configuration.fix, false);
    // Workers: survey 1, triage 1, the assessor 1, finders 9 + 1 retry, deduplication 1, verification 2 groups, sweep 1, no sweep deduplication (one candidate), sweep verification 1, merge-rank 1, decider 1.
    const workers = Object.values(state.workers);
    assert.equal(workers.length, 20);
    assert.ok(workers.every((worker) => worker.status === 'finished'));
    const labels = workers.map((worker) => worker.launch.label);
    assert.equal(labels.filter((label) => label === 'finder-WRAPPERS finders:WRAPPERS').length, 2, 'the malformed WRAPPERS answer was retried once');
    // Every phase started after the previous one finished, and every phase's check came first.
    const events = box.events(state.id);
    const kinds = events.map(([kind]) => kind);
    const run = phases.filter((phase) => ![...fixPhases, ...answerPhases, 'explanation', 'related'].includes(phase as never));
    const order = run.map((phase) => events.findIndex(([kind, payload]) => kind === 'phase.started' && payload.phase === phase));
    assert.ok(order.every((position) => position >= 0), 'every phase it runs started');
    assert.deepEqual([...order].sort((a, b) => a - b), order, 'phases start in order');
    assert.ok(!events.some(([kind, payload]) => kind === 'phase.started' && [...fixPhases, ...answerPhases].includes(payload.phase as never)), 'no phase of the fix pass or of an answer pass started');
    assert.equal(kinds.filter((kind) => kind === 'worktree.checked').length, 11);
    // The engine writes the version of each kind that carries a phase that can name the answer pass's phases, since none of its events names the documentation phase (TD5 of the documentation step), the ninth of the configuration, which says the run has the documentation step, the checks on the base and runs on the record, the second of the verdicts, which give their basis, and the second of the scope.
    const written: Record<string, number> = { 'review.configured': 25, 'scope.captured': 2, 'phase.started': 5, 'phase.finished': 6, 'worktree.checked': 5, 'attempt.failed': 6, 'report.written': 5, 'candidates.recorded': 3, 'verdicts.recorded': 2 };
    assert.deepEqual(box.checkpoint.ledger.events(state.id).filter((event) => event.kind in written && event.version !== written[event.kind]).map((event) => `${event.kind}@${String(event.version)}`), []);
    assert.ok(kinds.includes('review.configured'));
    // The survey is recorded once, and a read-only run plans no check.
    assert.deepEqual(state.review!.survey?.answers.map((answer) => answer.conventions.map((source) => source.path)), [['AGENTS.md']]);
    assert.ok(!kinds.includes('checks.planned'));
    // Candidates: ids assigned, locations normalized, the unlocated one kept.
    const candidates = state.review!.candidates;
    assert.deepEqual(Object.keys(candidates), ['SCAN-1', 'SCAN-2', 'RIPPLE-1', 'RIPPLE-2', 'SWEEP-1']);
    assert.deepEqual([candidates['SCAN-2']!.file, candidates['SCAN-2']!.line, candidates['SCAN-2']!.located], ['src/a.ts', 6, true], 'a backslash path is normalized');
    assert.deepEqual([candidates['RIPPLE-1']!.file, candidates['RIPPLE-1']!.located], ['src/a.ts', true], 'an absolute prefix is removed');
    assert.deepEqual([candidates['RIPPLE-2']!.file, candidates['RIPPLE-2']!.located, candidates['RIPPLE-2']!.rawFile], [null, false, 'src/nowhere.ts']);
    assert.equal(candidates['SCAN-1']!.duplicateOf, 'RIPPLE-1');
    assert.deepEqual(state.review!.plans.verification, [{ id: 'g1', candidateIds: ['RIPPLE-1', 'SCAN-2'] }, { id: 'g2', candidateIds: ['RIPPLE-2'] }]);
    assert.equal(candidates['RIPPLE-1']!.verdict?.verdict, 'CONFIRMED');
    assert.equal(candidates['SCAN-2']!.verdict?.verdict, 'REFUTED');
    assert.equal(candidates['SWEEP-1']!.angle, 'DUPLICATION');
    assert.deepEqual(state.review!.ranking?.map((finding) => [finding.id, finding.members, finding.severity]), [['RIPPLE-1', ['RIPPLE-2'], 'major'], ['SWEEP-1', [], 'minor']]);
    // The decisions, by finding, in the ranking's order, and the decider's task numbered them so (R2, R3, R10 of the decision step).
    assert.deepEqual(state.review!.decisions?.map((decision) => [decision.id, decision.decision]), [['RIPPLE-1', 'fix'], ['SWEEP-1', 'ask']]);
    const decider = box.promptOf(state, 'decider decision:decision');
    assert.match(decider, /^\[0\] RIPPLE-1 \[major\] CONFIRMED: parse dereferences null; also at the unlocated caller\n {4}merge and rank: one root cause\n {4}- RIPPLE-1 \(RIPPLE\) primary at src\/a\.ts:2: CONFIRMED\n[\s\S]* {8}evidence: line 2 dereferences text with !\n {4}- RIPPLE-2 \(RIPPLE\) at src\/nowhere\.ts:1 \(unlocated[^\n]*\): PLAUSIBLE\n/m);
    assert.ok(workers.some((worker) => worker.launch.label === 'decider decision:decision' && worker.launch.access === 'read-only' && worker.launch.shell), 'one decider, read-only with a shell');
    assert.ok(box.logs.includes('worker decider decision:decision: decided 1 to fix, 0 to leave, 1 to ask the author'), box.logs.join('\n'));
    // The report starts with the brief: the triage's title and account, then the question (R2, R12 of the brief of a run).
    assert.match(text, /^# Parse with a guard\n\nThe parser reads the length of its input, and another function calls it\.\n/);
    assert.match(text, /^Before a merge: 1 question whose default is (not )?deep-review's choice and 1 fix to apply\.$/m);
    assert.match(text, /^\d\. \*\*Finding 2 asks you a question, and deep-review's choice is not its default\.\*\* fake question for \[1\]\?$/m);
    // The angles and the statistics are in `report --stats` (R9 of the report for the person).
    const stats = statsText(state, state.review!.report!.statistics);
    assert.match(stats, /^\| RIPPLE \| run \| callers of parse\(\) \|$/m);
    // Each finding has one block, with what the decision step decided for it (R6 of the report for the person; R8 of the decision step).
    assert.match(text, /^- Where: src\/a\.ts:2 \(RIPPLE-1; merged into it: RIPPLE-2 at [^\n]+\)$/m);
    assert.match(text, /^- Where: src\/b\.ts:1 \(SWEEP-1\)$/m);
    assert.match(text, /^Findings: 2 \(1 CONFIRMED, 1 PLAUSIBLE\); 1 refuted at verification$/m);
    assert.match(text, /^- Option 1, the default, in place now: fake default\. /m);
    // The facts of the run name the entry the engine ran from, for a person at a terminal (R9 of the skill surface corrections), and the run, as each command of the report does (R7 of the report for the person).
    assert.ok(text.slice(text.indexOf('\n## About this run\n')).includes(`\`node "${cliEntry}" answer --run ${shortRunId(state.id)} --finding <number> --option <n>\``), text);
    assert.match(text, /^- Decision: fix: fake grounds for \[0\]\n- Plan: fake approach for \[0\]\.$/m);
    assert.match(text, /^- Decision: ask you; why it asks: fake grounds for \[1\]$/m);
    assert.doesNotMatch(text, /^## Patches$/m, 'a read-only run has no fix pass to report');
    assert.match(text, /## Refuted at verification\n\n- SCAN-2 \(SCAN\)  src\/a\.ts:6  other\(\) passes null\n  Evidence: other\(\) is never called/);
    assert.match(stats, /^\| Total \| 20 \| /m);
    assert.match(stats, /^\| decision \| 1 \| /m);
    assert.match(stats, /^\| survey \| 1 \| /m);
    assert.match(text, /- Run budget: 60\.00 USD/);
    assert.match(text, /- Unlocated candidates.*RIPPLE-2 \(src\/nowhere\.ts:1\)/);
    // The prompts: the finder got its lead, the sweep got the lists, the verifier its numbered group, and every worker after the survey the scope block and the source it named.
    const ripple = box.promptOf(state, 'finder-RIPPLE finders:RIPPLE');
    assert.match(ripple, /^SCAN lead: callers of parse\(\)$/m);
    assert.match(ripple, /^Role: finder-RIPPLE\nUnit: RIPPLE\nPhase: finders$/m);
    assert.match(ripple, /### Convention sources\n\nThe repository survey named these files as stating the conventions a change here must follow:\n\n- AGENTS\.md \(repository\): how globs are quoted\n/);
    const triage = box.promptOf(state, 'triage triage:SCAN');
    assert.match(triage, /- AGENTS\.md \(repository\): how globs are quoted/);
    // The triage's task lists the commit of the change it reviews, and the fold keeps its account (R3, R6 of the brief of a run).
    assert.match(triage, new RegExp(`^${state.scope!.head.slice(0, 12)} the change under review$`, 'm'));
    assert.match(triage, /^Then describe the change in `change`/m);
    assert.deepEqual(state.review!.change, { kind: 'given', reading: changeAccount });
    // The assessor ran beside the finders, launched first among them, and its answer is on the ledger before the report shows it (R1, R9, R10 of the risk of a change).
    assert.equal(labels.filter((label) => label?.endsWith(' finders:assessment')).length, 1);
    assert.equal(events.filter(([kind]) => kind === 'worker.launched').map(([, payload]) => payload.label as string).find((label) => label.includes(' finders:')), 'assessor finders:assessment');
    assert.ok(workers.some((worker) => worker.launch.label === 'assessor finders:assessment' && worker.launch.access === 'read-only' && worker.launch.shell));
    const assessor = box.promptOf(state, 'assessor finders:assessment');
    assert.match(assessor, new RegExp(`^${state.scope!.head.slice(0, 12)} the change under review$`, 'm'));
    assert.deepEqual([state.review!.assessment?.kind, state.review!.assessment?.kind === 'recorded' ? state.review!.assessment.assessment.grade : null], ['recorded', 'low']);
    assert.match(text, /^Risk: low$/m);
    // Every worker after the triage reads the account in its scope block; the triage and the surveyor do not (R5 of the brief of a run).
    const section = '### The change, as the triage read it\n';
    assert.ok(!triage.includes(section), 'the triage gets the block without its own account');
    assert.ok(!box.promptOf(state, 'surveyor survey:survey').includes(section));
    for (const label of ['finder-RIPPLE finders:RIPPLE', 'assessor finders:assessment', 'deduplication deduplication:deduplication', 'verifier verification:g1', 'sweep sweep:sweep', 'merge-rank merge-rank:merge-rank', 'decider decision:decision']) {
      const prompt = box.promptOf(state, label);
      assert.ok(prompt.includes(`${section}\nThis is the triage's account of the change, which no verifier examined.`), label);
      assert.match(prompt, /^Title: Parse with a guard$/m, label);
      assert.doesNotMatch(prompt, /^(Public interface|Wide effect): /m, `${label} gets no condition in its scope block (TD6 of the risk of a change)`);
      assert.ok(prompt.indexOf(section) < prompt.indexOf('### Patch'), `${label}: before the patch`);
    }
    // The surveyor's own block has no such section, and a read-only run asks it for no check.
    const surveyor = box.promptOf(state, 'surveyor survey:survey');
    assert.doesNotMatch(surveyor, /### Convention sources/);
    assert.match(surveyor, /^Kinds to choose: none; this run does not fix/m);
    assert.match(surveyor, /\| src\/gone\.ts \| deleted \| .* \| deleted \|/);
    // It judges a source's reach by the changed paths, so it is given no patch; every later worker is.
    assert.doesNotMatch(surveyor, /### Patch/);
    assert.doesNotMatch(surveyor, /```diff\n/);
    assert.ok(box.logs.includes(`run ${state.id}: convention source AGENTS.md (repository): how globs are quoted`), box.logs.join('\n'));
    assert.match(ripple, /\| src\/gone\.ts \| deleted \| .* \| deleted \|/);
    assert.match(ripple, /```diff\n/);
    const sweep = box.promptOf(state, 'sweep sweep:sweep');
    assert.match(sweep, /Every angle ran\./);
    assert.match(sweep, /- RIPPLE-1 \(RIPPLE\) at src\/a\.ts:2: parse\(null\) from other\(\) \[CONFIRMED\]/);
    assert.match(sweep, /- SCAN-2 \(SCAN\) at src\/a\.ts:6: other\(\) passes null; refuted because: other\(\) is never called/);
    assert.match(box.promptOf(state, 'verifier verification:g1'), /\[0\] RIPPLE-1 \(RIPPLE\) at src\/a\.ts:2\n[\s\S]*\[1\] SCAN-2 \(SCAN\) at src\/a\.ts:6/);
    assert.match(box.promptOf(state, 'merge-rank merge-rank:merge-rank'), /3 findings, numbered \[0\] to \[2\]/);
    assert.ok(box.logs.some((line) => /^phase triage: started \(attempt 1\); \d+ min \d+ s since the run started; spent \d+\.\d\d USD of the 60\.00 USD run budget$/.test(line)), box.logs.join('\n'));
    assert.ok(box.logs.some((line) => /^worker finder-WRAPPERS finders:WRAPPERS: attempt failed: failed: The answer does not match the output schema/.test(line)));
    assert.equal(lockFree(() => acquireRunLock(box.checkpoint.root, state.id)), true, 'the lock is released');
  });

  it('reaches its report when the assessor fails twice, and shows no grade (R13 of the risk of a change)', async (t) => {
    const box = ReviewSandbox.forTest(t);
    box.script({ assessor: [{ output: assessorAnswer(['src/nowhere.ts']) }, { exit: 1 }] });
    const text = reportText(await box.review('claude'));
    const review = box.run().review!;
    assert.equal(review.phases.finders.status, 'degraded');
    assert.match(review.assessment?.kind === 'failed' ? review.assessment.reason : '', /^2 attempts did not complete: structural check: The assessment is refused: the reasons name "src\/nowhere\.ts".*; failed: /);
    assert.match(text, /^The risk of this change was not assessed\.$/m);
    assert.doesNotMatch(text, /^Risk: /m);
    assert.ok(box.logs.some((line) => line.startsWith('phase finders: the risk of the change not assessed: 2 attempts did not complete: ')), box.logs.join('\n'));
  });

  it('lists no commit to the triage of a change of the working tree, and keeps a triage that gave no account as none (R6, R18 of the brief of a run)', async (t) => {
    const box = ReviewSandbox.forTest(t);
    write(box.repo, 'src/b.ts', 'export const b = 2;\n');
    await box.review('claude');
    const state = box.run();
    assert.equal(state.scope!.mode, 'worktree');
    const triage = box.promptOf(state, 'triage triage:SCAN');
    assert.match(triage, /^The change has no commits: it is a change of the working tree\./m);
    assert.doesNotMatch(triage, /The subjects of the/);
    assert.deepEqual(state.review!.change, { kind: 'none' });
  });

  it('tells the triage of a ref scope that the working tree may hold changes no commit message covers, and titles it with the working tree (R6 of the brief of a run)', async (t) => {
    const box = ReviewSandbox.forTest(t);
    write(box.repo, 'src/b.ts', 'export const b = 2;\n');
    commitAll(box.repo, 'feat: Add b');
    write(box.repo, 'src/b.ts', 'export const b = 3;\n');
    const report = reportText(await box.review('claude', { scope: scopeSource(() => ({ ref: 'HEAD~1', paths: ['src'] })) }));
    const state = box.run();
    assert.equal(state.scope!.mode, 'ref');
    const triage = box.promptOf(state, 'triage triage:SCAN');
    assert.match(triage, /^The subjects of the 1 commit of the change, oldest first:$/m);
    assert.match(triage, /^The change may also hold uncommitted changes of the working tree, which no commit message covers\.$/m);
    assert.match(report, /^# The change from [0-9a-f]{8} to [0-9a-f]{8}, with the working tree\n/);
  });

  it('reviews on the fake Codex, with no budget and no cost, and the report says the budget did not apply', async (t) => {
    const box = ReviewSandbox.forTest(t);
    box.script({});
    const text = reportText(await box.review('codex'));
    const state = box.run();
    assert.equal(state.review?.configuration.runtime, 'codex');
    assert.equal(state.review?.configuration.runBudgetUsd, null);
    assert.ok(state.review!.configuration.roles.every((role) => role.budgetUsd === null));
    // Nothing found: 1 survey + 1 triage + 1 assessor + 9 finders, no deduplication, verification with no group, sweep, no merge-rank.
    assert.equal(Object.values(state.workers).length, 13);
    assert.match(text, /No finding survived verification\./);
    assert.match(text, /- The run budget did not apply: runtime codex reports no cost in USD/);
    assert.match(statsText(state, state.review!.report!.statistics), /^\| Total \| 13 \| [0-9.]+ \| - \| \d+ \| 0 \| \d+ \|$/m);
    // Each phase line says how long the run has been in progress, and that Codex reports no cost (R7 of the skill surface corrections).
    const phaseLines = box.logs.filter((line) => /^phase [a-z-]+: started /.test(line));
    assert.ok(phaseLines.length >= 5, box.logs.join('\n'));
    for (const line of phaseLines) assert.match(line, /^phase [a-z-]+: started \(attempt 1\); \d+ min \d+ s since the run started; no cost reported$/);
  });

  // R7 of the skill surface corrections: a person who watches stderr sees on each phase line the time and the spend against the budget.
  it('says on each phase line the time since the run started and the spend so far against the run budget', async (t) => {
    const box = ReviewSandbox.forTest(t);
    box.script({ '*': { costUsd: 0.25 } });
    reportText(await box.review('claude'));
    const state = box.run();
    const phaseLine = (phase: string): string => {
      const line = box.logs.find((candidate) => candidate.startsWith(`phase ${phase}: started (attempt 1); `));
      assert.ok(line !== undefined, box.logs.join('\n'));
      return line;
    };
    const progress = /^phase [a-z-]+: started \(attempt 1\); (\d+) min (\d+) s since the run started; spent (\d+\.\d\d) USD of the 60\.00 USD run budget$/;
    // The first phase starts before any worker; each later one counts every worker settled before it, as the budget check does.
    assert.match(phaseLine('survey'), /; spent 0\.00 USD of the 60\.00 USD run budget$/);
    assert.match(phaseLine('triage'), /; spent 0\.25 USD of the 60\.00 USD run budget$/);
    assert.match(phaseLine('finders'), /; spent 0\.50 USD of the 60\.00 USD run budget$/);
    // The time is the engine's clock since the run was created, whole seconds under 60.
    const elapsedMs = Date.now() - Date.parse(state.createdAt);
    for (const line of box.logs.filter((candidate) => progress.test(candidate))) {
      const [, minutes, secondsPart] = progress.exec(line)!;
      assert.ok(Number(secondsPart) < 60, line);
      assert.ok((Number(minutes) * 60 + Number(secondsPart)) * 1000 <= elapsedMs, `${line} is no later than now`);
    }
    // The spend never goes down from one phase line to the next.
    const spent = box.logs.filter((line) => progress.test(line)).map((line) => Number(progress.exec(line)![3]));
    assert.deepEqual(spent, [...spent].sort((a, b) => a - b));
  });

  it('degrades an angle whose finder fails twice, tells the sweep, and names it in the report', async (t) => {
    const box = ReviewSandbox.forTest(t);
    box.script({ 'finder-FOOTGUNS': { exit: 3 }, 'finder-DESIGN': [{ malformed: true }, { hang: true }] });
    box.shortenTimeout('finder-DESIGN');
    const text = reportText(await box.review('claude'));
    const state = box.run();
    assert.deepEqual(Object.keys(state.review!.anglesNotRun).sort(), ['DESIGN', 'FOOTGUNS']);
    assert.match(state.review!.anglesNotRun.FOOTGUNS!, /^2 attempts did not complete: failed: The worker exited with code 3; failed: The worker exited with code 3$/);
    assert.match(state.review!.anglesNotRun.DESIGN!, /failed: The answer does not match the output schema.*; timeout: The worker ran past its timeout/);
    assert.equal(state.review!.phases.finders.status, 'degraded');
    assert.match(statsText(state, state.review!.report!.statistics), /^\| FOOTGUNS \| not run \(2 attempts did not complete: .*\) \| none \|$/m);
    assert.match(text, /^- The design review pass \(DESIGN\) did not run: /m, 'the evidence says why');
    assert.match(text, /The design review pass did not run, and a later pass looked for what it would have found\./);
    assert.match(box.promptOf(state, 'sweep sweep:sweep'), /These angles did not run, so their territory is yours to cover: FOOTGUNS \(.*\); DESIGN \(.*\)\./);
    assert.equal(Object.values(state.workers).filter((worker) => worker.launch.label === 'finder-FOOTGUNS finders:FOOTGUNS').length, 2);
  });

  it('marks a group unverified when its verifier fails twice, and its candidates carry PLAUSIBLE unverified into the report', async (t) => {
    const box = ReviewSandbox.forTest(t);
    box.script({ triage: { output: { candidates: [found('src/a.ts', 2, 'null deref'), found('src/b.ts', 1, 'b calls parse')], leads: noLeads, change: null } }, 'verifier:verification:g2': { exit: 1 } });
    const text = reportText(await box.review('claude'));
    const state = box.run();
    assert.deepEqual(state.review!.plans.verification, [{ id: 'g1', candidateIds: ['SCAN-1'] }, { id: 'g2', candidateIds: ['SCAN-2'] }]);
    assert.deepEqual(state.review!.unverifiedGroups.verification, { g2: '2 attempts did not complete: failed: The worker exited with code 1; failed: The worker exited with code 1' });
    assert.equal(state.review!.candidates['SCAN-2']!.unverified, true);
    assert.equal(state.review!.phases.verification.status, 'degraded');
    assert.match(text, /^- Where: src\/b\.ts:1 \(unverified\) \(SCAN-2\)$/m);
    assert.match(text, /Evidence: none; the verifier of this group failed twice/);
    assert.match(text, /No verifier examined finding \d; it counts as plausible\./);
    assert.match(text, /^- Group g2 of verification was not verified \(2 attempts did not complete: /m);
  });

  it('blocks with worker-failed when the triage fails twice, and running again retries it and completes', async (t) => {
    const box = ReviewSandbox.forTest(t);
    box.script({ triage: { exit: 2 } });
    const blocked = await box.review('claude');
    assert.equal(blocked.kind, 'blocked');
    if (blocked.kind === 'blocked') {
      assert.equal(blocked.blocker.code, 'worker-failed');
      assert.equal(blocked.blocker.phase, 'triage');
      assert.match(blocked.blocker.detail, /the triage worker for triage:SCAN failed twice/);
      assert.match(blocked.blocker.action, /run the command again/);
    }
    let state = box.run();
    assert.equal(state.review!.phases.triage.status, 'blocked');
    assert.equal(Object.values(state.workers).length, 3, 'the surveyor and the two triage workers');
    box.script({});
    // The run keeps the scope it captured: the command's is never resolved, and the log says it is ignored.
    const scope = { named: true, pullRequest: false, choice: (): never => assert.fail('a run that captured its scope asked for another'), request: (): never => assert.fail('a run that captured its scope asked for another') };
    reportText(await box.review('claude', { scope }));
    assert.ok(box.logs.includes(`run ${state.id} is active; its scope flags are ignored and the run continues`));
    state = box.run();
    assert.deepEqual(state.review!.phases.triage, { status: 'completed', attempt: 2 });
    assert.equal(state.review!.blocker, null);
    assert.equal(box.checkpoint.foldRuns().length, 1, 'the same run continued');
    // A re-entered phase's line says how far the run has come, as a started one's does (R7 of the skill surface corrections): the surveyor and the two failed triage workers spent 0.001 USD each.
    assert.ok(box.logs.some((line) => /^phase triage: re-entered \(attempt 2\), clearing the worker-failed blocker; \d+ min \d+ s since the run started; spent 0\.00 USD of the 60\.00 USD run budget$/.test(line)), box.logs.join('\n'));
  });

  it('blocks with worker-failed when the decider fails twice, with no degrade, and running again decides and completes (R9 of the decision step)', async (t) => {
    const box = ReviewSandbox.forTest(t);
    box.script({ ...fullScript, decider: { exit: 2 } });
    const blocked = await box.review('claude');
    assert.ok(blocked.kind === 'blocked' && blocked.blocker.code === 'worker-failed' && blocked.blocker.phase === 'decision', JSON.stringify(blocked));
    assert.match(blocked.kind === 'blocked' ? blocked.blocker.detail : '', /^the decider worker for decision:decision failed twice/);
    const failed = box.run();
    assert.equal(failed.review!.phases.decision.status, 'blocked');
    assert.equal(failed.review!.decisions, null, 'nothing is decided, and nothing is reported');
    assert.equal(Object.values(failed.workers).filter((worker) => worker.launch.label === 'decider decision:decision').length, 2);
    box.script(fullScript);
    const text = reportText(await box.review('claude'));
    const decided = box.run();
    assert.deepEqual(decided.review!.phases.decision, { status: 'completed', attempt: 2 });
    assert.deepEqual(decided.review!.decisions?.map((decision) => decision.decision), ['fix', 'ask']);
    assert.match(text, /^- Decision: /m);
  });

  it('decides nothing and launches no decider for a run whose ranking holds no finding', async (t) => {
    const box = ReviewSandbox.forTest(t);
    box.script({});
    reportText(await box.review('claude'));
    const state = box.run();
    assert.deepEqual(state.review!.phases.decision, { status: 'completed', attempt: 1 });
    assert.equal(state.review!.decisions, null);
    assert.ok(!Object.values(state.workers).some((worker) => worker.launch.label === 'decider decision:decision'));
  });

  it('refuses to resume a fix run configured before the decision step that has not planned its fixes, before anything is recorded, even with its own roles (R6 of the decision step)', async (t) => {
    const box = ReviewSandbox.forTest(t);
    // A run of this engine gives the configuration such a run pinned: the same one, recorded at version 4.
    box.script({ triage: { exit: 2 } });
    const first = await box.fix('claude');
    assert.ok(first.kind === 'blocked', JSON.stringify(first));
    // Version 4 recorded no settings, which version 6 adds.
    const pinned = { ...box.events(first.runId).find(([kind]) => kind === 'review.configured')![1] };
    delete pinned.settings;
    box.checkpoint.append(first.runId, box.checkpoint.fold(first.runId).lastSequence, [{ kind: 'run.abandoned', version: 1, payload: { reason: 'stand in for an older engine' } }]);
    const older = box.checkpoint.createRun({ worktree: box.repo });
    const captured = captureScope(box.checkpoint, older.id, { paths: [] });
    box.checkpoint.append(older.id, captured.lastSequence, [{ kind: 'review.configured', version: 4, payload: pinned }]);
    assert.equal(box.checkpoint.fold(older.id).review!.phases.decision.status, 'skipped', 'the run predates the decision step');
    const before = box.checkpoint.fold(older.id).lastSequence;
    await assert.rejects(box.fix('claude'), (error: unknown) => error instanceof ReviewRefusedError && new RegExp(`^run ${older.id} was configured before the decision step, which a fix run now routes its findings by, and has not planned its fixes; abandon it with \`deep-review abandon --run ${older.id} --reason <text>\` and start a new run$`).test(error.message));
    assert.equal(box.checkpoint.fold(older.id).lastSequence, before, 'nothing is recorded');
    // The same run without --fix pinned is a read-only review, which resumes and reads as it did.
    box.checkpoint.append(older.id, before, [{ kind: 'run.abandoned', version: 1, payload: { reason: 'refused' } }]);
    const readOnly = box.checkpoint.createRun({ worktree: box.repo });
    box.checkpoint.append(readOnly.id, captureScope(box.checkpoint, readOnly.id, { paths: [] }).lastSequence, [{ kind: 'review.configured', version: 4, payload: { ...pinned, fix: false, checks: null, fixes: null } }]);
    box.script({});
    const text = reportText(await box.review('claude'));
    assert.equal(box.checkpoint.fold(readOnly.id).review!.phases.decision.status, 'skipped');
    assert.doesNotMatch(text, /^- Decision: /m);
  });

  it('goes on without a fix run\'s failed survey on flags alone, reading only the user-level files, so a git history it cannot read does not stop it (R9 of the repository survey)', async (t) => {
    const box = ReviewSandbox.forTest(t);
    box.script({ surveyor: { exit: 2 } });
    const halfFlagged = flagCheckSettings({ build: ReviewSandbox.checkFlags().commands.build! }, []);
    const blocked = await box.review('claude', { fix: halfFlagged });
    assert.ok(blocked.kind === 'blocked' && blocked.blocker.code === 'worker-failed' && blocked.blocker.phase === 'survey', JSON.stringify(blocked));
    // The reviewer's authorship, which only the surveyor's task tells, is read with `git log`, which now fails; the escape hatch needs none of it.
    git(box.repo, 'config', 'log.date', 'not-a-date-format');
    assert.throws(() => git(box.repo, 'log', '-1', 'HEAD', '--'), 'git log fails in the repository');
    box.script({});
    reportText(await box.fix('claude'));
    const state = box.run();
    assert.equal(state.review!.phases.survey.status, 'degraded');
    assert.match(state.review!.survey!.failure!.reason, /^the survey blocked, /);
    assert.ok(state.review!.fix!.checks.planned!.checks.every((check) => check.origin === 'setting' && check.layer === 'flag'));
    assert.equal(box.logs.filter((line) => line.startsWith('phase survey: going on without the survey: the survey blocked, ')).length, 1, box.logs.join('\n'));
    assert.ok(box.logs.includes(`run ${state.id}: survey: no convention source`), box.logs.join('\n'));
    // The run recorded the first invocation's flags with its settings, so only the flags of a later resume need giving again (R11 of the configuration).
    assert.deepEqual(box.logs.filter((line) => line.includes('has not planned its checks')), [`run ${state.id} has not planned its checks yet; it keeps the check settings it recorded, and --check and --no-check apply over them to each invocation until it plans them, so give again every one an earlier resume gave`]);
    assert.ok(!box.logs.some((line) => line.includes('its survey was asked with')), box.logs.join('\n'));
    // The commit messages are read with `git log` too: a history git cannot read costs the triage their words, never the run (R6 of the brief of a run).
    assert.match(box.promptOf(state, 'triage triage:SCAN'), /^The engine could not read the commit messages of the change \(git log [^\n]*unknown date format[^\n]*\)\. Take the reason only from the documents the change adds or edits\.$/m);
    assert.equal(box.logs.filter((line) => line.startsWith(`run ${state.id}: could not read the commit messages of the change, so the workers whose tasks list them, the triage, the namer, the assessor, the writer and the valuer, read none from here on: git log `)).length, 1, box.logs.join('\n'));
  });

  it('names the assessor in the log when a run resumed after its triage cannot read the commit messages (PD8 of the risk of a change)', async (t) => {
    const box = ReviewSandbox.forTest(t);
    box.script({ surveyor: { costUsd: 0 }, triage: { costUsd: 10 } });
    const blocked = await box.review('claude', { flags: { budgetUsd: 8 } });
    assert.ok(blocked.kind === 'blocked' && blocked.blocker.code === 'budget', JSON.stringify(blocked));
    const unreadable = (): string[] => box.logs.filter((line) => line.includes('could not read the commit messages'));
    assert.deepEqual(unreadable(), [], 'the triage read them');
    git(box.repo, 'config', 'log.date', 'not-a-date-format');
    box.script({});
    reportText(await box.review('claude', { flags: { budgetUsd: 1000 } }));
    const state = box.run();
    const told = 'The engine could not read the commit messages of the change (git log ';
    assert.ok(!box.promptOf(state, 'triage triage:SCAN').includes(told), 'the triage had the messages');
    assert.ok(box.promptOf(state, 'assessor finders:assessment').includes(told), 'the assessor had none');
    assert.equal(unreadable().length, 1, box.logs.join('\n'));
    assert.ok(unreadable()[0]!.startsWith(`run ${state.id}: could not read the commit messages of the change, so the workers whose tasks list them, the triage, the namer, the assessor, the writer and the valuer, read none from here on: git log `), box.logs.join('\n'));
  });

  /** A surveyed check of the fake package.json, its tool missing when one is named. */
  const statedCheck = (kind: 'build' | 'typecheck' | 'lint' | 'test', missingTool: string | null = null): Record<string, unknown> =>
    ({ kind, command: missingTool === null ? fakeCheckCommand(kind) : `${missingTool} check .`, basis: 'stated', source: { path: 'package.json', quote: `"${kind}": "node ..."` }, missingTool, reason: null });

  it('keeps the check flags the run recorded when a resume before the checks are planned gives others, so the survey is not asked again for them (R11 of the configuration)', async (t) => {
    const box = ReviewSandbox.forTest(t);
    box.script({ surveyor: { output: { conventions: [], userRules: [], checks: [statedCheck('lint', 'ruff'), statedCheck('test')], note: '' } } });
    const flags = ReviewSandbox.checkFlags();
    const blocked = await box.review('claude', { fix: flagCheckSettings({ build: flags.commands.build!, typecheck: flags.commands.typecheck! }, []) });
    assert.ok(blocked.kind === 'blocked' && blocked.blocker.code === 'check-unavailable', JSON.stringify(blocked));
    // The resume answers the block with --no-check lint, and gives neither of the --check flags the run recorded.
    reportText(await box.review('claude', { fix: flagCheckSettings({}, ['lint']) }));
    const state = box.run();
    assert.ok(!box.logs.some((line) => line.includes('its survey was asked with')), box.logs.join('\n'));
    assert.equal(state.review!.survey!.answers.length, 1, 'no surveyor was asked again');
    assert.deepEqual(state.review!.fix!.checks.planned!.checks.map((check) => [check.kind, check.layer ?? check.origin]), [['build', 'flag'], ['typecheck', 'flag'], ['lint', 'flag'], ['test', 'survey']]);
    assert.deepEqual(state.review!.configuration.settings?.values['checks.build'], flags.commands.build, 'the first invocation\'s flag is recorded with the settings');
  });

  it('names the kinds an earlier invocation\'s flags settled for the survey when a resume of a run configured before the settings leaves them unsettled (TD6 of the repository survey)', async (t) => {
    const box = ReviewSandbox.forTest(t);
    box.script({ surveyor: [
      { output: { conventions: [], userRules: [], checks: [statedCheck('lint', 'ruff'), statedCheck('test')], note: '' } },
      { output: { conventions: [], userRules: [], checks: [statedCheck('build'), statedCheck('typecheck'), statedCheck('test')], note: 'asked again' } },
    ] });
    const flags = ReviewSandbox.checkFlags();
    const blocked = await box.review('claude', { fix: flagCheckSettings({ build: flags.commands.build!, typecheck: flags.commands.typecheck! }, []) });
    assert.ok(blocked.kind === 'blocked' && blocked.blocker.code === 'check-unavailable', JSON.stringify(blocked));
    // Stand in for an engine before the settings: the same run, configured at version 5, which records no flag.
    const recorded = box.checkpoint.ledger.events(blocked.runId);
    box.checkpoint.append(blocked.runId, box.checkpoint.fold(blocked.runId).lastSequence, [{ kind: 'run.abandoned', version: 1, payload: { reason: 'stand in for an older engine' } }]);
    const older = box.checkpoint.createRun({ worktree: box.repo });
    let sequence = older.lastSequence;
    for (const event of recorded.filter((candidate) => candidate.kind !== 'run.created')) {
      const configured = event.kind === 'review.configured';
      const payload = JSON.parse(event.payload) as Record<string, unknown>;
      if (configured) delete payload.settings;
      sequence = box.checkpoint.append(older.id, sequence, [{ kind: event.kind, version: configured ? 5 : event.version, payload }]).lastSequence;
    }
    assert.equal(box.checkpoint.fold(older.id).review!.configuration.settings, null, 'the run records no settings');
    // The resume answers the block with --no-check lint, and gives neither of the --check flags the survey was asked with.
    reportText(await box.review('claude', { fix: flagCheckSettings({}, ['lint']) }));
    const state = box.checkpoint.fold(older.id);
    assert.ok(box.logs.includes(`run ${state.id}: its survey was asked with --check or --no-check settling build, typecheck, which this invocation leaves unsettled, so the survey is asked again for them; give those flags again to keep them`), box.logs.join('\n'));
    assert.deepEqual(state.review!.survey!.answers.map((answer) => answer.note), ['', 'asked again']);
    assert.deepEqual(state.review!.fix!.checks.planned!.checks.map((check) => [check.kind, check.layer ?? check.origin]), [['build', 'survey'], ['typecheck', 'survey'], ['lint', 'flag'], ['test', 'survey']]);
  });

  it('lists, for a run configured before the survey existed and resumed, the rules files the engine found for it then, as its pinned role prompts expect', async (t) => {
    const box = ReviewSandbox.forTest(t);
    // A run of this engine gives the configuration such a run pinned: the same one, without the survey's setting or the Codex Windows sandbox.
    box.script({ triage: { exit: 2 } });
    const first = await box.review('claude');
    assert.ok(first.kind === 'blocked', JSON.stringify(first));
    const pinned = { ...box.events(first.runId).find(([kind]) => kind === 'review.configured')![1] };
    delete pinned.survey;
    delete pinned.codex;
    delete pinned.settings;
    box.checkpoint.append(first.runId, box.checkpoint.fold(first.runId).lastSequence, [{ kind: 'run.abandoned', version: 1, payload: { reason: 'stand in for an older engine' } }]);
    const older = box.checkpoint.createRun({ worktree: box.repo });
    const captured = captureScope(box.checkpoint, older.id, { paths: [] });
    box.checkpoint.append(older.id, captured.lastSequence, [{ kind: 'review.configured', version: 2, payload: pinned }]);
    assert.equal(box.checkpoint.fold(older.id).review!.survey, null, 'the run predates the survey');
    const userFile = join(box.home, '.codex', 'AGENTS.md');
    write(box.home, '.codex/AGENTS.md', '# the reviewer\'s rules\n');
    // Resumed, it blocks in the triage again, whose prompt is the one to read.
    const resumed = await box.review('claude');
    assert.ok(resumed.kind === 'blocked' && resumed.runId === older.id, JSON.stringify(resumed));
    const state = box.checkpoint.fold(older.id);
    assert.equal(state.review!.phases.survey.status, 'skipped');
    const triage = box.promptOf(state, 'triage triage:SCAN');
    assert.ok(triage.includes(`### Rules files that govern the change\n\n- ${userFile} (user level)\n- AGENTS.md (repository)\n\n### Patch\n`), triage);
    assert.doesNotMatch(triage, /### Convention sources/);
  });

  it('refuses to configure a run stopped after its capture under settings whose scope.exclude is not the one its scope was cut with, and configures it under the same', async (t) => {
    const box = ReviewSandbox.forTest(t, { triage: { exit: 2 } });
    write(box.repo, 'dist/c.js', 'built\n');
    write(box.repo, 'src/c.ts', 'export const c = 1;\n');
    commitAll(box.repo, 'a change with its build');
    // A run killed between its capture, with dist/ left out by a --set, and its configuration.
    const stopped = box.checkpoint.createRun({ worktree: box.repo });
    const captured = captureScope(box.checkpoint, stopped.id, { paths: [] }, { exclude: ['dist/**'] });
    assert.deepEqual(captured.scope!.excluded, { paths: ['dist/c.js'], count: 1 });
    await assert.rejects(box.review('claude'), (error: unknown) => error instanceof ReviewRefusedError
      && error.message === `run ${stopped.id} captured its scope with scope.exclude ["dist/**"], but this command's settings give []; run it with settings that give the captured patterns, as --set 'scope.exclude=["dist/**"]', or abandon it with \`deep-review abandon --run ${stopped.id} --reason <text>\``);
    assert.equal(box.checkpoint.fold(stopped.id).lastSequence, captured.lastSequence, 'nothing is recorded');
    const layer = flagLayerOf([...dedicatedFlagValues({ runtime: 'claude', policy: {}, checks: null, executableArgs: [fakeClaude] }), parseSetFlag('scope.exclude=["dist/**"]')]);
    const same = configurationSource({ worktree: box.repo, locations: { operator: null, clone: join(box.directory, 'absent.toml'), invocation: null }, repositoryConfig: true, flags: layer });
    const resumed = await box.review('claude', { configuration: same });
    assert.ok(resumed.kind === 'blocked' && resumed.runId === stopped.id, JSON.stringify(resumed));
    const settings = box.checkpoint.fold(stopped.id).review!.configuration.settings!;
    assert.deepEqual([settings.values['scope.exclude'], settings.layers['scope.exclude']], [['dist/**'], 'flag'], 'the record says what the scope was cut with');
  });

  it('records and logs a run going on without its survey the same way in a read-only review as in a fix run, the user-level files decided by the policy alone (R3, R9 of the repository survey)', async (t) => {
    const box = ReviewSandbox.forTest(t);
    const userFile = join(box.home, '.claude', 'CLAUDE.md');
    write(box.home, '.claude/CLAUDE.md', '# the reviewer\'s rules\n');
    box.script({ surveyor: { exit: 2 } });
    reportText(await box.review('claude'));
    const state = box.run();
    assert.equal(state.review!.phases.survey.status, 'degraded');
    const failed = box.events(state.id).filter(([kind]) => kind === 'survey.failed');
    assert.equal(failed.length, 1);
    assert.deepEqual(failed[0]![1].userRules, [{ path: userFile, applied: false, reason: policyWords.unjudged }]);
    const going = box.logs.filter((line) => line.startsWith('phase survey: going on without the survey: '));
    assert.deepEqual(going, [`phase survey: going on without the survey: ${state.review!.survey!.failure!.reason}`]);
    assert.match(going[0]!, /: 2 attempts did not complete: /);
    assert.ok(box.logs.includes(`run ${state.id}: survey: no convention source`), box.logs.join('\n'));
    assert.ok(box.logs.includes(`run ${state.id}: user-level rules ${userFile}: not applied, ${policyWords.unjudged}`), box.logs.join('\n'));
  });

  it('blocks on the run budget before a launch, and completes when run again with a higher --budget-usd', async (t) => {
    const box = ReviewSandbox.forTest(t);
    // The surveyor reports no cost, so the budget meets the triage and the finders as it did before the survey.
    box.script({ '*': { costUsd: 12 }, surveyor: { costUsd: 0 } });
    const blocked = await box.review('claude', { flags: { budgetUsd: 20 } });
    assert.equal(blocked.kind, 'blocked');
    if (blocked.kind === 'blocked') {
      assert.equal(blocked.blocker.code, 'budget');
      // The triage spent 12 USD; four finders then launched together under the 20 USD budget, since the check runs before a launch, not during a worker, and spent 48 more.
      assert.match(blocked.blocker.detail, /^spent 60\.00 USD of the 20\.00 USD run budget$/);
      assert.match(blocked.blocker.action, /--budget-usd above 60\.00/);
    }
    let state = box.run();
    assert.equal(Object.values(state.workers).length, 6, 'the surveyor, the triage and one batch of four finders ran before the check stopped the next launch');
    assert.equal(state.review!.configuration.runBudgetUsd, 20, 'the pinned budget is the first invocation\'s');
    assert.deepEqual(state.review!.limits, { concurrency: 4, runBudgetUsd: 20 }, 'the limits in force start as the configuration\'s');
    const limitsChanges = (): Record<string, unknown>[] => box.events(state.id).filter(([kind]) => kind === 'limits.changed').map(([, payload]) => payload);
    const spendLine = (): string | undefined => describeRun(box.run(), claudeAdapter, () => '').lines.find((line) => line.startsWith('Spend: '));
    assert.match(spendLine() ?? '', / of 20\.00 USD; /);

    // A flag equal to the budget in force changes nothing, so nothing is recorded.
    assert.equal((await box.review('claude', { flags: { budgetUsd: 20 } })).kind, 'blocked');
    assert.deepEqual(limitsChanges(), []);
    // A budget still below the spend is recorded in force, and blocks again with it.
    const still = await box.review('claude', { flags: { budgetUsd: 30 } });
    assert.ok(still.kind === 'blocked' && still.blocker.detail === 'spent 60.00 USD of the 30.00 USD run budget', JSON.stringify(still));
    assert.deepEqual(limitsChanges(), [{ concurrency: 4, runBudgetUsd: 30 }]);
    assert.match(spendLine() ?? '', / of 30\.00 USD; /, 'status shows the budget in force, not the pinned one');
    // Without the flag, the pinned budget is in force again for this invocation, and that is recorded too.
    assert.equal((await box.review('claude')).kind, 'blocked');
    assert.deepEqual(limitsChanges(), [{ concurrency: 4, runBudgetUsd: 30 }, { concurrency: 4, runBudgetUsd: 20 }]);
    assert.ok(box.logs.includes(`run ${state.id}: limits in force: concurrency 4, run budget 20.00 USD`), box.logs.join('\n'));

    const text = reportText(await box.review('claude', { flags: { budgetUsd: 1000, concurrency: 2 } }));
    state = box.run();
    assert.equal(state.review!.phases.finders.attempt, 5);
    assert.deepEqual(state.review!.limits, { concurrency: 2, runBudgetUsd: 1000 });
    assert.equal(state.review!.configuration.runBudgetUsd, 20, 'the configuration stays as pinned');
    assert.match(text, /- Run budget: 1000\.00 USD, checked before every launch; spent [0-9.]+ USD\./, 'the report records the budget in force at the end');
    assert.equal(state.review!.report!.statistics.budgetApplied, true);
    assert.match(spendLine() ?? '', / of 1000\.00 USD; /);
  });

  it('applies a budget given on a resume to a run pinned without one, and the report says it applied', async (t) => {
    const box = ReviewSandbox.forTest(t);
    box.editPolicy((policy) => ({ ...policy, runtimes: { ...policy.runtimes, claude: { ...policy.runtimes.claude!, runBudgetUsd: null } } }));
    // The triage fails twice, which blocks the first invocation, then answers.
    box.script({ '*': { costUsd: 1 }, triage: [{ malformed: true, costUsd: 1 }, { malformed: true, costUsd: 1 }, { costUsd: 1 }] });
    const blocked = await box.review('claude');
    assert.ok(blocked.kind === 'blocked' && blocked.blocker.code === 'worker-failed', JSON.stringify(blocked));
    assert.equal(box.run().review!.configuration.runBudgetUsd, null, 'the run is pinned without a budget');
    assert.deepEqual(box.run().review!.limits, { concurrency: 4, runBudgetUsd: null });
    const text = reportText(await box.review('claude', { flags: { budgetUsd: 500 } }));
    const state = box.run();
    assert.deepEqual(state.review!.limits, { concurrency: 4, runBudgetUsd: 500 });
    assert.equal(state.review!.report!.statistics.budgetApplied, true, 'the budget in force was checked before every launch of the second invocation');
    assert.match(text, /- Run budget: 500\.00 USD, checked before every launch; spent [0-9.]+ USD\./);
    assert.doesNotMatch(text, /did not apply|No run budget was set/);
  });

  it('charges a timed-out worker, which reports no cost, at its per-worker cap, so timeouts reach the run budget', async (t) => {
    const box = ReviewSandbox.forTest(t);
    // Every worker reports 0.5 USD but REMOVALS, which hangs until its timeout; every role is capped at 8 USD.
    // One worker at a time, so REMOVALS, the first angle, is the only finder launched before its timeout settles.
    box.script({ '*': { costUsd: 0.5 }, surveyor: { costUsd: 0 }, 'finder-REMOVALS': { hang: true } });
    box.shortenTimeout('finder-REMOVALS');
    const blocked = await box.review('claude', { flags: { budgetUsd: 8, concurrency: 1 } });
    assert.ok(blocked.kind === 'blocked' && blocked.blocker.code === 'budget', JSON.stringify(blocked));
    // The triage and the assessor reported 0.50 USD each and the timeout counts its 8 USD cap, so REMOVALS is not tried again.
    assert.equal(blocked.blocker.detail, 'spent 9.00 USD of the 8.00 USD run budget, counting 1 worker that reported no cost at its per-worker cap');
    const state = box.run();
    assert.equal(Object.values(state.workers).length, 4, 'the surveyor, the triage, the assessor and the one REMOVALS worker');
    assert.equal(state.review!.anglesNotRun.REMOVALS, undefined, 'the angle is blocked on the budget, not given up');
    const lines = describeRun(state, claudeAdapter, () => '').lines;
    assert.ok(lines.includes('Budget check: 9.00 USD of 8.00 USD, counting 1 worker that reported no cost at its per-worker cap'), lines.join('\n'));
    assert.ok(lines.some((line) => /^Spend: 1\.00 USD; /.test(line)), lines.join('\n'));
  });

  it('blocks with drift when a scope file changes while the triage runs, sets its answer aside, and completes once the tree is restored', async (t) => {
    const box = ReviewSandbox.forTest(t);
    const marker = join(box.directory, 'triage-may-answer');
    box.script({ triage: { waitFor: marker } });
    const original = readFileSync(join(box.repo, 'src', 'b.ts'), 'utf8');
    const pending = box.review('claude');
    // While the triage worker waits, the tree changes; the check before its answer is recorded sees it. The
    // edit waits for the triage worker on the ledger, which launches only after the scope is captured and the
    // survey answered: an edit made before the capture would be part of the scope, and one made while the
    // surveyor ran would block the survey instead.
    try {
      await until(() => box.runningWorkers().includes('triage triage:SCAN'), 'the triage worker on the ledger', 120_000);
      write(box.repo, 'src/b.ts', 'export const b = 2;\n');
    } finally {
      writeFileSync(marker, '');
    }
    const blocked = await pending;
    assert.equal(blocked.kind, 'blocked');
    let expectedAt = '';
    if (blocked.kind === 'blocked') {
      assert.equal(blocked.blocker.code, 'drift');
      assert.equal(blocked.blocker.phase, 'triage');
      // The detail names where the bytes the run expected are, so the operator can put the file back (R7 of the fix pass).
      const named = /src\/b\.ts \(modified; expected at (.+)\)$/.exec(blocked.blocker.detail);
      assert.ok(named !== null, blocked.blocker.detail);
      expectedAt = named[1]!;
      assert.match(blocked.blocker.action, /restore the named files to the bytes the run expected/);
    }
    assert.equal(readFileSync(expectedAt, 'utf8'), original, 'the evidence path holds the bytes the run expected');
    let state = box.run();
    const check = state.review!.checks.at(-1)!;
    assert.deepEqual({ ...check, files: check.files.map((file) => ({ path: file.path, outcome: file.outcome })) }, { phase: 'triage', attempt: 1, moment: 'answer', drifted: true, head: null, files: [{ path: 'src/b.ts', outcome: 'modified' }], strays: [] });
    assert.equal(state.review!.leads, null, 'the answer computed against the edited tree is not recorded');
    assert.deepEqual(state.review!.units.triage, {}, 'nor counted as a failure');
    assert.deepEqual(Object.values(state.workers).filter((worker) => worker.launch.label === 'triage triage:SCAN').map((worker) => worker.status), ['finished'], 'its finish is recorded alone, so it is not lost at the next start (R6 of resumable runs)');
    assert.ok(box.logs.some((line) => /^worker triage triage:SCAN: answer set aside: the worktree drifted from what the run expects: src\/b\.ts \(modified\)$/.test(line)), box.logs.join('\n'));
    // Still drifted: the check at the re-entered attempt's start blocks again at once, without a worker.
    const again = await box.review('claude');
    assert.ok(again.kind === 'blocked' && again.blocker.code === 'drift', JSON.stringify(again));
    assert.equal(Object.values(box.run().workers).length, 2, 'the surveyor and the first triage worker');
    // Restored from the path the blocker named.
    writeFileSync(join(box.repo, 'src', 'b.ts'), readFileSync(expectedAt));
    box.script({});
    const text = reportText(await box.review('claude'));
    state = box.run();
    assert.deepEqual(state.review!.phases.triage, { status: 'completed', attempt: 3 });
    assert.equal(Object.values(state.workers).filter((worker) => worker.launch.label === 'triage triage:SCAN').length, 2, 'the triage is launched once more');
    assert.deepEqual(box.events(state.id).filter(([kind]) => kind === 'attempt.failed'), []);
    // The survey's one check; triage attempt 1 has its clean check at the start and the drifted one before its answer; attempts 2 and 3 one each; nine more phases, the decision among them.
    assert.match(text, /- Worktree checks: 14, 2 found a difference in triage \(attempt 1: src\/b\.ts modified\); triage \(attempt 2: src\/b\.ts modified\)/);
  });

  it('appends each worker\'s finish with what it contributed, in one append (R6 of resumable runs)', async (t) => {
    const box = ReviewSandbox.forTest(t);
    const appends: string[][] = [];
    reportText(await box.review('claude', { checkpoint: appending(box.checkpoint, (events) => appends.push(events.map((event) => event.kind))) }));
    const finishing = appends.filter((kinds) => kinds.includes('worker.finished'));
    assert.ok(finishing.length >= 10, JSON.stringify(finishing));
    for (const kinds of finishing) {
      assert.equal(kinds[0], 'worker.finished', JSON.stringify(kinds));
      assert.ok(kinds.length >= 2, `a finish and its contribution: ${JSON.stringify(kinds)}`);
    }
  });

  it('leaves the finish of a worker alone on the ledger when the fold refuses its contribution, and throws (R6 of resumable runs)', async (t) => {
    const box = ReviewSandbox.forTest(t);
    let refused = false;
    const refusing = appending(box.checkpoint, (events) => {
      if (refused || !events.some((event) => event.kind === 'candidates.recorded')) return;
      refused = true;
      throw new InvalidHistoryError('the fold refuses this contribution, as the test makes it');
    });
    await assert.rejects(box.review('claude', { checkpoint: refusing }), /the fold refuses this contribution/);
    const state = box.run();
    assert.deepEqual(Object.values(state.workers).filter((worker) => worker.launch.label === 'triage triage:SCAN').map((worker) => worker.status), ['finished'], 'the finish is recorded alone');
    assert.equal(state.review!.units.triage.SCAN, undefined, 'and nothing of its answer');
  });

  it('leaves the finish of a reading worker alone on the ledger when the check of the tree before its answer throws, so it is not lost at the next start (R6 of resumable runs)', async (t) => {
    const box = ReviewSandbox.forTest(t);
    const marker = join(box.directory, 'triage-may-answer');
    box.script({ triage: { waitFor: marker } });
    const head = join(box.repo, '.git', 'HEAD');
    const original = readFileSync(head);
    const pending = box.review('claude');
    // While the triage worker waits, git stops reading the repository, so the check of its head before its answer is recorded throws.
    try {
      await until(() => box.runningWorkers().includes('triage triage:SCAN'), 'the triage worker on the ledger', 120_000);
      writeFileSync(head, 'not a head\n');
    } finally {
      writeFileSync(marker, '');
    }
    try {
      await assert.rejects(pending);
    } finally {
      writeFileSync(head, original);
    }
    const state = box.run();
    assert.deepEqual(Object.values(state.workers).filter((worker) => worker.launch.label === 'triage triage:SCAN').map((worker) => worker.status), ['finished'], 'the finish is recorded alone');
    assert.equal(state.review!.units.triage.SCAN, undefined, 'and nothing of its answer');
    box.script({});
    reportText(await box.review('claude'));
    assert.deepEqual(box.events(state.id).filter(([kind]) => kind === 'worker.lost'), [], 'no worker is recorded lost');
  });

  it('records the first strays in path order up to the event\'s cap and logs how many more, so a tree with more tracked edits outside the scope is still reviewed', async (t) => {
    const box = ReviewSandbox.forTest(t);
    // One more tracked file than a check lists, committed after the change and then edited: a ref review scoped to src/ expects none of them.
    const outside = Array.from({ length: maxStraysPerCheck + 1 }, (_, index) => `bulk/f${String(index).padStart(4, '0')}.txt`);
    for (const path of outside) write(box.repo, path, 'x\n');
    commitAll(box.repo, 'files outside the scope');
    for (const path of outside) write(box.repo, path, 'y\n');
    box.script(fullScript);
    reportText(await box.review('claude', { scope: scopeSource(() => ({ ref: 'HEAD~2', paths: ['src'] })) }));
    const checks = box.run().review!.checks;
    assert.ok(checks.length > 0);
    for (const check of checks) assert.deepEqual(check.strays, outside.slice(0, maxStraysPerCheck), `${check.phase} ${check.moment}`);
    assert.ok(box.logs.some((line) => line.startsWith('phase triage: files no worker accounts for: bulk/f0000.txt, ') && line.endsWith(`, ${outside[maxStraysPerCheck - 1]!}, and 1 more the check does not list`)), 'the log names how many strays the check leaves out');
  });

  it('sets aside a finder\'s answer when a scope file changes while it runs, lets the others settle, and relaunches it without using an attempt', async (t) => {
    const box = ReviewSandbox.forTest(t);
    const marker = join(box.directory, 'removals-may-answer');
    box.script({ 'finder-REMOVALS': { waitFor: marker } });
    const original = readFileSync(join(box.repo, 'src', 'b.ts'), 'utf8');
    const pending = box.review('claude');
    const removals = 'finder-REMOVALS finders:REMOVALS';
    try {
      await until(() => box.runningWorkers().includes(removals), 'the REMOVALS worker on the ledger', 120_000);
      write(box.repo, 'src/b.ts', 'export const b = 2;\n');
    } finally {
      writeFileSync(marker, '');
    }
    const blocked = await pending;
    assert.ok(blocked.kind === 'blocked' && blocked.blocker.code === 'drift' && blocked.blocker.phase === 'finders', JSON.stringify(blocked));
    const state = box.run();
    const drifted = state.review!.checks.filter((check) => check.drifted);
    assert.deepEqual(drifted.map((check) => [check.phase, check.attempt, check.moment, check.files.map((file) => `${file.path} ${file.outcome}`)]), [['finders', 1, 'answer', ['src/b.ts modified']]], 'one drifted check for the attempt, however many answers settle after it');
    assert.equal(state.review!.units.finders.REMOVALS, undefined, 'REMOVALS has no answer and no failure');
    assert.equal(Object.values(state.workers).filter((worker) => worker.status === 'running').length, 0, 'every worker in flight settled before the phase blocked');
    assert.deepEqual(state.review!.phases.finders, { status: 'blocked', attempt: 1 });

    write(box.repo, 'src/b.ts', original);
    box.script({});
    reportText(await box.review('claude'));
    const after = box.run();
    assert.equal(Object.values(after.workers).filter((worker) => worker.launch.label === removals).length, 2, 'REMOVALS ran once more');
    assert.equal(typeof after.review!.units.finders.REMOVALS?.answeredBy, 'string', 'and its answer is recorded');
    assert.deepEqual(after.review!.anglesNotRun, {});
    assert.deepEqual(box.events(after.id).filter(([kind]) => kind === 'attempt.failed'), [], 'the set-aside answer used no attempt');
  });

  it('waits for the workers still in flight, and records their answers, before a runtime that stops qualifying mid-run refuses the review', async (t) => {
    const box = ReviewSandbox.forTest(t);
    const removalsMayAnswer = join(box.directory, 'removals-may-answer');
    const rippleMayAnswer = join(box.directory, 'ripple-may-answer');
    const broken = join(box.directory, 'runtime-broken');
    // REMOVALS and RIPPLE launch together; once RIPPLE answers, the next finder's preflight finds the runtime broken while REMOVALS still runs.
    box.script({ 'finder-REMOVALS': { waitFor: removalsMayAnswer }, 'finder-RIPPLE': { waitFor: rippleMayAnswer } });
    let settled = false;
    const pending = box.review('claude', { flags: { concurrency: 2 } }, { FAKE_UNQUALIFIED_WHEN: broken });
    pending.then(() => (settled = true), () => (settled = true));
    try {
      await until(() => box.runningWorkers().length === 2, 'REMOVALS and RIPPLE running', 120_000);
      writeFileSync(broken, '');
      writeFileSync(rippleMayAnswer, '');
      await until(() => settled || box.logs.some((line) => /waiting for 1 worker in flight/.test(line)), 'the launcher error', 120_000);
      assert.equal(settled, false, 'the review does not end while REMOVALS runs');
      assert.deepEqual(box.runningWorkers(), ['finder-REMOVALS finders:REMOVALS']);
    } finally {
      writeFileSync(removalsMayAnswer, '');
    }
    // Refused as at startup, with the blocker code, not as an engine error; the run is configured, so the action is one a resume can take.
    const configured = box.run();
    await assert.rejects(pending, (error: unknown) => error instanceof ReviewRefusedError && error.code === 'runtime-unqualified' && /does not identify itself as claude: /.test(error.message)
      && error.message.endsWith(pinnedAction(configured)));
    const state = box.run();
    assert.deepEqual(Object.values(state.workers).filter((worker) => worker.status !== 'finished'), [], 'no worker is left running on the ledger');
    assert.notEqual(state.review!.units.finders.REMOVALS?.answeredBy ?? null, null, 'the answer REMOVALS gave while the review wound down is recorded');
    assert.equal(lockFree(() => acquireRunLock(box.checkpoint.root, state.id)), true, 'the lock is released after the last worker');
  });

  it('gives the preflight before every worker the limits the review was given, not the preflight\'s own', async (t) => {
    const box = ReviewSandbox.forTest(t);
    const surveyorMayAnswer = join(box.directory, 'surveyor-may-answer');
    const padded = join(box.directory, 'version-padded');
    // Above the help text, so the preflights at startup and before the surveyor pass; below the version output padded once the surveyor runs, which the preflight's own limit accepts.
    const maxOutputBytes = 4096;
    assert.ok(maxOutputBytes < paddedVersionBytes);
    box.script({ surveyor: { waitFor: surveyorMayAnswer } });
    let settled = false;
    const pending = box.review('claude', { preflightOptions: { timeoutMs: loadedRunnerTimeoutMs, maxOutputBytes } }, { FAKE_PADDED_WHEN: padded });
    pending.then(() => (settled = true), () => (settled = true));
    try {
      await until(() => settled || box.runningWorkers().includes('surveyor survey:survey'), 'the surveyor on the ledger', 120_000);
      writeFileSync(padded, '');
    } finally {
      writeFileSync(surveyorMayAnswer, '');
    }
    await assert.rejects(pending, (error: unknown) => error instanceof ReviewRefusedError && error.code === 'runtime-unqualified' && error.message.includes(`--version: it printed more than ${String(maxOutputBytes)} bytes`));
    assert.deepEqual(Object.values(box.run().workers).map((worker) => worker.launch.label), ['surveyor survey:survey'], 'the triage was refused at its preflight');
  });

  it('refuses to resume a run from another worktree of the repository, naming the run\'s worktree', async (t) => {
    const box = ReviewSandbox.forTest(t);
    box.script({ triage: { exit: 2 } });
    await box.review('claude');
    const runId = box.run().id;
    // A second worktree shares the checkpoint, which lives under the common git directory.
    const other = join(box.directory, 'other');
    git(box.repo, 'worktree', 'add', '--detach', other, 'HEAD');
    const otherRoot = realpathSync.native(other);
    box.script({});
    await assert.rejects(box.review('claude', { worktree: otherRoot }), (error: unknown) => error instanceof ReviewRefusedError && error.code === null
      && error.message === `run ${runId} is active in worktree ${box.repo}, not ${otherRoot}; run the command there, or abandon the run with \`deep-review abandon --run ${runId} --reason <text>\``);
    assert.equal(Object.values(box.run().workers).length, 3, 'nothing ran in the other worktree');
    // The run's own worktree still resumes it.
    reportText(await box.review('claude'));
  });

  it('resumes a configured run from its pinned configuration, whatever the policy file, the model flags and the executable say now', async (t) => {
    const box = ReviewSandbox.forTest(t);
    box.script({ triage: { exit: 2 } });
    await box.review('claude');
    const pinned = box.run().review!.configuration;
    // A policy file that no longer resolves, a model flag and an executable that would not qualify: a pinned run reads none of them.
    writeFileSync(join(box.rolesRoot, policyFileName), JSON.stringify({ schemaVersion: 1, roles: {}, runtimes: {}, concurrency: 4 }));
    box.script({});
    reportText(await box.review('claude', { executable: join(box.directory, 'absent'), executableArgs: [], flags: { strongModel: 'another-model' } }));
    const state = box.run();
    assert.deepEqual(state.review!.configuration, pinned);
    assert.ok(Object.values(state.workers).every((worker) => worker.launch.executable === pinned.executable && worker.launch.model !== 'another-model'), 'every worker ran the pinned executable and models');
    assert.ok(box.logs.includes(`run ${state.id} is pinned to models ${pinned.models.strong} and ${pinned.models.fast}; --strong-model and --fast-model are ignored`));
  });

  it('refuses to resume a run whose pinned executable no longer qualifies, with an action a resumed run can take', async (t) => {
    const box = ReviewSandbox.forTest(t);
    box.script({ triage: { exit: 2 } });
    await box.review('claude');
    const state = box.run();
    // An update replaced the pinned binary with one lacking a flag; --executable names one that would qualify, which a configured run ignores.
    await assert.rejects(box.review('claude', { executable: process.execPath }, { FAKE_HELP_OMIT: '--json-schema' }), (error: unknown) => error instanceof ReviewRefusedError && error.code === 'runtime-unqualified'
      && /lacks flags the adapter uses/.test(error.message)
      && error.message.endsWith(pinnedAction(state))
      && !/pass --executable/.test(error.message));
    assert.equal(Object.values(box.run().workers).length, 3, 'nothing ran');
  });

  it('resolves the command\'s executable only for a run not yet configured, and a refusal of it creates no run', async (t) => {
    const box = ReviewSandbox.forTest(t);
    const refused = (): never => {
      throw new ReviewRefusedError('the executable was refused', 'runtime-unqualified');
    };
    await assert.rejects(box.review('claude', { executable: refused }), (error: unknown) => error instanceof ReviewRefusedError && error.message === 'the executable was refused');
    assert.deepEqual(box.checkpoint.foldRuns(), [], 'no run was created');
    assert.equal(lockFree(() => acquireStartLock(box.checkpoint.root)), true, 'the start lock is released');
    let resolved = 0;
    const resolve = (): string => {
      resolved += 1;
      return process.execPath;
    };
    box.script({ triage: { exit: 2 } });
    assert.equal((await box.review('claude', { executable: resolve })).kind, 'blocked');
    assert.equal(resolved, 1, 'a new run resolves it once');
    assert.equal(box.run().review!.configuration.executable, process.execPath, 'and pins what it resolved');
    box.script({});
    reportText(await box.review('claude', { executable: () => assert.fail('a configured run resolved the command\'s executable') }));
  });

  it('refuses to resume a run whose role prompts changed since it was configured, naming both digests', async (t) => {
    const box = ReviewSandbox.forTest(t);
    box.script({ triage: { exit: 2 } });
    await box.review('claude');
    const state = box.run();
    writeFileSync(join(box.rolesRoot, 'fragments', 'rubrics.md'), `${readFileSync(join(box.rolesRoot, 'fragments', 'rubrics.md'), 'utf8')}\nOne more rule.\n`);
    await assert.rejects(box.review('claude'), (error: unknown) => error instanceof ReviewRefusedError && error.code === null
      && error.message.startsWith(`run ${state.id} was configured with roles digest ${state.review!.configuration.rolesDigest}, and the roles at ${box.rolesRoot} now digest `)
      && error.message.endsWith(`; run it with the roles it started with (--roles <dir>), or abandon it with \`deep-review abandon --run ${state.id} --reason <text>\``));
    assert.equal(Object.values(box.run().workers).length, 3, 'nothing ran');
  });

  it('refuses --budget-usd when resuming a run on a runtime that reports no cost, as a new run does', async (t) => {
    const box = ReviewSandbox.forTest(t);
    box.script({ triage: { exit: 2 } });
    await box.review('codex');
    await assert.rejects(box.review('codex', { flags: { budgetUsd: 5 } }), (error: unknown) => error instanceof InvalidPolicyError && /--budget-usd does not apply to runtime codex/.test(error.message));
    await assert.rejects(box.review('codex', { flags: { concurrency: 0 } }), (error: unknown) => error instanceof InvalidPolicyError && error.message === `--concurrency must be a whole number from 1 to ${String(maxConcurrency)}, not 0`);
  });

  it('refuses a resumed run whose runtime differs, and two active runs', async (t) => {
    const box = ReviewSandbox.forTest(t);
    box.script({ triage: { exit: 2 } });
    await box.review('claude');
    await assert.rejects(box.review('codex'), (error: unknown) => error instanceof ReviewRefusedError && /pinned to runtime claude, not codex/.test(error.message));
    box.checkpoint.createRun({ worktree: box.repo });
    await assert.rejects(box.review('claude'), /2 runs are active/);
  });

  it('refuses an unqualified runtime before any run exists', async (t) => {
    const box = ReviewSandbox.forTest(t);
    await assert.rejects(box.review('claude', {}, { FAKE_HELP_OMIT: '--json-schema' }), (error: unknown) => error instanceof ReviewRefusedError && error.code === 'runtime-unqualified' && /lacks flags the adapter uses/.test(error.message)
      && error.message.endsWith('; fix the runtime installation or pass --executable with a qualifying binary, then run the command again'));
    assert.deepEqual(box.checkpoint.foldRuns(), []);
  });

  it('finds or creates the run under the start lock, so an engine starting meanwhile is refused and creates no run of its own', async (t) => {
    const box = ReviewSandbox.forTest(t);
    // Another holder of the start lock, as an engine between its find and its run lock holds it; a second connection in this process is refused like another process.
    const release = acquireStartLock(box.checkpoint.root);
    try {
      await assert.rejects(box.review('claude'), (error: unknown) => error instanceof ReviewRefusedError && error.code === 'lock-held' && new RegExp(`^engine ${String(process.pid)} is starting or ending a run in this repository`).test(error.message));
      assert.deepEqual(box.checkpoint.foldRuns(), [], 'no run was created');
    } finally {
      release();
    }
    box.script({});
    reportText(await box.review('claude'));
    assert.equal(lockFree(() => acquireStartLock(box.checkpoint.root)), true, 'the start lock is released once the run is locked');
  });

  it('appends every event once: a foreign append between its plan and its append is refused as stale, not re-sent, and the lock is released', async (t) => {
    const box = ReviewSandbox.forTest(t);
    let foreign = 0;
    const log = (line: string): void => {
      box.logs.push(line);
      // Another writer breaks in between the plan that starts the first phase and its append.
      if (line.startsWith('phase survey: started (attempt 1);')) {
        const state = box.run();
        box.checkpoint.append(state.id, state.lastSequence, [{ kind: 'worker.launched', version: 1, payload: frozenLaunch(box.checkpoint, worker(90), 'another writer') }]);
        foreign += 1;
      }
    };
    await assert.rejects(box.review('claude', { log }), (error: unknown) => error instanceof StaleRevisionError);
    assert.equal(foreign, 1);
    const state = box.run();
    assert.deepEqual(box.events(state.id).filter(([kind]) => kind === 'phase.started'), [], 'the phase.started planned before the foreign append is not re-sent over it');
    assert.equal(state.workers[worker(90)]?.status, 'running', 'the foreign event stands');
    assert.equal(lockFree(() => acquireRunLock(box.checkpoint.root, state.id)), true, 'the lock is released');
  });

  it('reads a found run again once its lock is held, so a worker finished after the find is not recorded lost', async (t) => {
    const box = ReviewSandbox.forTest(t);
    box.script({ triage: { exit: 2 } });
    assert.equal((await box.review('claude')).kind, 'blocked');
    const runId = box.run().id;
    // A worker another engine launched and still runs, as the ledger says when this engine looks for its run.
    box.checkpoint.append(runId, box.run().lastSequence, [{ kind: 'worker.launched', version: 1, payload: frozenLaunch(box.checkpoint, worker(91), 'another engine') }]);
    // That engine records the worker's finish right after the find, before this one takes the run lock.
    const late = afterFind(box.checkpoint, (target) => {
      target.append(runId, target.fold(runId).lastSequence, [{ kind: 'worker.finished', version: 1, payload: frozenFinish(target, worker(91)) }]);
    });
    box.script({});
    reportText(await box.review('claude', { checkpoint: late.checkpoint }));
    assert.equal(late.acted(), true);
    const state = box.run();
    assert.equal(state.workers[worker(91)]?.status, 'finished', 'the late finish stands');
    assert.deepEqual(box.events(runId).filter(([kind]) => kind === 'worker.lost'), [], 'no worker is recorded lost');
    assert.ok(!box.logs.some((line) => /lost with the previous engine/.test(line)), box.logs.join('\n'));
  });

  it('creates a new run when the found run stops being resumable before its lock is taken, and leaves that run as it is', async (t) => {
    const box = ReviewSandbox.forTest(t);
    box.script({ triage: { exit: 2 } });
    assert.equal((await box.review('claude')).kind, 'blocked');
    const first = box.run();
    // The run is closed right after the find, as the report an engine writes as it ends would close it to a review.
    const late = afterFind(box.checkpoint, (target) => {
      target.append(first.id, target.fold(first.id).lastSequence, [{ kind: 'run.abandoned', version: 1, payload: { reason: 'closed after the find' } }]);
    });
    box.script({});
    const outcome = await box.review('claude', { checkpoint: late.checkpoint });
    assert.equal(late.acted(), true);
    reportText(outcome);
    const runs = box.checkpoint.foldRuns();
    assert.deepEqual(runs.map((run) => [run.id === first.id, run.status]), [[true, 'abandoned'], [false, 'active']]);
    assert.equal(outcome.runId, runs[1]!.id, 'the review ran a run of its own');
    assert.equal(box.checkpoint.fold(first.id).lastSequence, first.lastSequence + 1, 'nothing but the close was appended to the first run');
    assert.ok(box.logs.includes(`run ${first.id}: abandoned before its lock was taken; a new run is created`), box.logs.join('\n'));
    assert.equal(lockFree(() => acquireRunLock(box.checkpoint.root, first.id)), true, 'its lock is released');
  });

  // Issue #37: one run another engine build wrote, holding an event this engine does not declare, stopped every review of the repository.
  describe('a run this engine cannot read', () => {
    const passedOver = (box: ReviewSandbox, runId: string): string[] => box.logs.filter((line) => line.startsWith(`run ${runId}: passed over: `));

    it('is passed over, with one line naming its event and the engine that wrote it, and the review runs a run of its own', async (t) => {
      const box = ReviewSandbox.forTest(t);
      const unreadable = box.unreadableRun();
      box.script({});
      const outcome = await box.review('claude');
      reportText(outcome);
      assert.notEqual(outcome.runId, unreadable);
      assert.deepEqual(passedOver(box, unreadable), [`run ${unreadable}: passed over: it holds phase.finished@99 at sequence 2, written by engine ${otherEngine}, which this engine (0.0.0-test) does not declare; an engine that declares it, such as the one that wrote it, can read the run`]);
      assert.equal(box.checkpoint.ledger.lastSequence(unreadable), 2, 'nothing was appended to the run passed over');
      assert.deepEqual(box.checkpoint.listRuns().map((run) => run.id), [unreadable, outcome.runId]);
    });

    it('takes no part in finding the run to resume: the readable active run beside it resumes', async (t) => {
      const box = ReviewSandbox.forTest(t);
      box.script({ triage: { exit: 2 } });
      assert.equal((await box.review('claude')).kind, 'blocked');
      const first = box.run();
      const unreadable = box.unreadableRun();
      // Sequences are global to the ledger, so the run's last one follows the blocked run's events.
      const before = box.checkpoint.ledger.lastSequence(unreadable);
      box.script({});
      const outcome = await box.review('claude');
      reportText(outcome);
      assert.equal(outcome.runId, first.id, 'the blocked run resumed');
      assert.equal(passedOver(box, unreadable).length, 1, box.logs.join('\n'));
      assert.equal(box.checkpoint.ledger.lastSequence(unreadable), before, 'nothing was appended to the run passed over');
    });

    it('takes no part in the refusal of two active runs, which names the readable ones only', async (t) => {
      const box = ReviewSandbox.forTest(t);
      box.script({ triage: { exit: 2 } });
      assert.equal((await box.review('claude')).kind, 'blocked');
      const first = box.run().id;
      box.unreadableRun();
      const second = box.checkpoint.createRun({ worktree: box.repo }).id;
      await assert.rejects(box.review('claude'), (error: unknown) => error instanceof ReviewRefusedError && error.message.startsWith(`2 runs are active (${first}, ${second});`));
    });

    it('is passed over when another engine makes the found run unreadable before its lock is taken, and the lock is released', async (t) => {
      const box = ReviewSandbox.forTest(t);
      box.script({ triage: { exit: 2 } });
      assert.equal((await box.review('claude')).kind, 'blocked');
      const first = box.run();
      // The engine that held the run appends an event this one does not declare right after the find.
      const late = afterFind(box.checkpoint, () => {
        box.addUnknownEvent(first.id);
      });
      box.script({});
      const outcome = await box.review('claude', { checkpoint: late.checkpoint });
      assert.equal(late.acted(), true);
      reportText(outcome);
      assert.notEqual(outcome.runId, first.id, 'the review ran a run of its own');
      assert.equal(box.checkpoint.ledger.lastSequence(first.id), first.lastSequence + 1, 'nothing but the event of the other engine was appended to the found run');
      // The same line the find gives such a run, naming this engine as the reader and the other as the writer.
      assert.deepEqual(passedOver(box, first.id), [`run ${first.id}: passed over: it holds phase.finished@99 at sequence ${String(first.lastSequence + 1)}, written by engine ${otherEngine}, which this engine (0.0.0-test) does not declare; an engine that declares it, such as the one that wrote it, can read the run`], box.logs.join('\n'));
      assert.ok(!box.logs.some((line) => line.includes('before its lock was taken')), box.logs.join('\n'));
      assert.equal(lockFree(() => acquireRunLock(box.checkpoint.root, first.id)), true, 'its lock is released');
    });
  });
});

// A test that watches process-wide state, the unhandled rejections and the
// signal listeners every run lock adds, sees every concurrent test's too: it
// runs alone, after the concurrent tests above.
describe('runReview, alone in its process', { timeout: 600_000 }, () => {
  it('ends with the refusal of the closed run when it is abandoned under a running worker, and no rejection goes unhandled', async (t) => {
    const box = ReviewSandbox.forTest(t);
    const marker = join(box.directory, 'triage-may-answer');
    box.script({ triage: { waitFor: marker } });
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown): void => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);
    const signalListeners = process.listenerCount('SIGINT');
    try {
      const pending = box.review('claude', { flags: { concurrency: 1 } });
      let state: RunState;
      try {
        await until(() => box.runningWorkers().length > 0, 'the triage worker on the ledger', 120_000);
        assert.ok(process.listenerCount('SIGINT') > signalListeners, 'an interruption releases the held lock');
        state = box.run();
        box.checkpoint.append(state.id, state.lastSequence, [{ kind: 'run.abandoned', version: 1, payload: { reason: 'abandoned under the worker' } }]);
      } finally {
        writeFileSync(marker, '');
      }
      await assert.rejects(pending, RunClosedError);
      await new Promise((resolve) => setTimeout(resolve, 200));
      assert.deepEqual(unhandled, []);
      assert.equal(box.run().status, 'abandoned');
      assert.equal(lockFree(() => acquireRunLock(box.checkpoint.root, state.id)), true, 'the lock is released on the way out');
      assert.equal(process.listenerCount('SIGINT'), signalListeners, 'and its signal listener with it');
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });
});

describe('presurveyRulesFiles', () => {
  let sandbox: string;
  let home: string;
  let worktree: string;
  beforeEach(() => {
    sandbox = mkdtempSync(join(tmpdir(), 'deep-review-presurvey-'));
    home = join(sandbox, 'home');
    worktree = join(sandbox, 'repo');
    mkdirSync(home);
    mkdirSync(worktree);
  });
  afterEach(() => rmSync(sandbox, { recursive: true, force: true }));
  const rulesFile = (root: string, path: string): void => write(root, path, `# ${path}\n`);

  it('lists nothing when no rules file exists, and the root alone for no changed path', () => {
    assert.deepEqual(presurveyRulesFiles(worktree, ['src/a.ts'], home), []);
    rulesFile(worktree, 'AGENTS.md');
    rulesFile(worktree, 'src/AGENTS.md');
    assert.deepEqual(presurveyRulesFiles(worktree, [], home), [{ level: 'repository', path: 'AGENTS.md' }]);
  });

  it('lists the user files first, then the root and each ancestor directory of a changed file, shallowest first, as the engine did before the survey', () => {
    rulesFile(home, '.claude/CLAUDE.md');
    rulesFile(home, '.codex/AGENTS.md');
    rulesFile(worktree, 'AGENTS.md');
    rulesFile(worktree, 'CLAUDE.local.md');
    rulesFile(worktree, 'src/CLAUDE.md');
    rulesFile(worktree, 'src/deep/AGENTS.md');
    rulesFile(worktree, 'lib/CLAUDE.md');
    // A directory that holds no changed file is not an ancestor, and its rules file is left out.
    rulesFile(worktree, 'other/CLAUDE.md');
    assert.deepEqual(presurveyRulesFiles(worktree, ['src/deep/a.ts', 'src/b.ts', 'lib/c.ts', 'src/deep/d.ts'], home), [
      { level: 'user', path: join(home, '.claude', 'CLAUDE.md') },
      { level: 'user', path: join(home, '.codex', 'AGENTS.md') },
      { level: 'repository', path: 'CLAUDE.local.md' },
      { level: 'repository', path: 'AGENTS.md' },
      { level: 'repository', path: 'lib/CLAUDE.md' },
      { level: 'repository', path: 'src/CLAUDE.md' },
      { level: 'repository', path: 'src/deep/AGENTS.md' },
    ]);
  });

  it('passes over a directory named like a rules file', () => {
    mkdirSync(join(worktree, 'CLAUDE.md'));
    rulesFile(worktree, 'src/AGENTS.md');
    assert.deepEqual(presurveyRulesFiles(worktree, ['src/a.ts'], home), [{ level: 'repository', path: 'src/AGENTS.md' }]);
  });
});

describe('the fixer\'s commands', () => {
  it('single-quotes the claim command\'s entry, path placeholder and directory, and names the unit', () => {
    assert.equal(claimCommandFor('/engine/main.mjs', 'c8-1', '/scratch/key/claims/run/round-1'), 'node \'/engine/main.mjs\' claim --path \'<path>\' --unit c8-1 --in \'/scratch/key/claims/run/round-1\'');
    assert.ok(claimCommandFor('/e', 'c1-1', '/d').includes(`'${claimPathPlaceholder}'`), 'a path with a space stays one argument');
  });

  it('hands the claim command\'s entry and directory to node as written, in bash, when they hold $, a backtick, \\ or a \'', (t) => {
    if (spawnSync('bash', ['-c', 'node --version'], { windowsHide: true }).status !== 0) return t.skip('no bash here runs node');
    const scratch = mkdtempSync(join(tmpdir(), 'deep-review-claim-quoting-'));
    try {
      for (const name of ['a$b `c` \\d', "it's"]) {
        // Node refuses to load a module whose path holds a backslash where it is no separator (ERR_INVALID_MODULE_SPECIFIER on Linux and macOS),
        // so the entry's directory leaves it out; the directory argument, which node only passes on, keeps it.
        const entryDirectory = join(scratch, name.replaceAll('\\', ''));
        const entry = join(entryDirectory, 'main.mjs');
        const into = join(scratch, name, 'round-1');
        mkdirSync(entryDirectory, { recursive: true });
        writeFileSync(entry, 'process.stdout.write(JSON.stringify(process.argv.slice(2)));');
        const result = spawnSync('bash', ['-c', claimCommandFor(entry, 'c1-1', into).replace(claimPathPlaceholder, 'docs/a.md')], { encoding: 'utf8', windowsHide: true });
        assert.equal(result.status, 0, `${name}: ${result.stderr}`);
        assert.deepEqual(JSON.parse(result.stdout), ['claim', '--path', 'docs/a.md', '--unit', 'c1-1', '--in', into], name);
      }
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it('hands node a path holding a \' as one argument, in bash, once the fixer escapes it as the claim rule says', (t) => {
    if (spawnSync('bash', ['-c', 'node --version'], { windowsHide: true }).status !== 0) return t.skip('no bash here runs node');
    const scratch = mkdtempSync(join(tmpdir(), 'deep-review-claim-quoting-'));
    try {
      const entry = join(scratch, 'main.mjs');
      writeFileSync(entry, 'process.stdout.write(JSON.stringify(process.argv.slice(2)));');
      const result = spawnSync('bash', ['-c', claimCommandFor(entry, 'c1-1', scratch).replace(claimPathPlaceholder, "docs/it'\\''s.md")], { encoding: 'utf8', windowsHide: true });
      assert.equal(result.status, 0, result.stderr);
      assert.deepEqual(JSON.parse(result.stdout), ['claim', '--path', "docs/it's.md", '--unit', 'c1-1', '--in', scratch]);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it('quotes the snapshot command\'s directory beside its index placeholder', () => {
    assert.equal(snapshotCommandFor('/engine/main.mjs', '/scratch/w1/snapshots'), 'node "/engine/main.mjs" snapshot --finding <index> --into "/scratch/w1/snapshots"');
  });
});

describe('recording the workers that settled', () => {
  const finder = (angle: string): Unit => ({ phase: 'finders', key: angle, role: `finder-${angle}` as FinderRole });
  const settledWith = (angle: string): Promise<Settled> => Promise.resolve({ unit: finder(angle), error: new Error(angle) });
  /** Workers in flight by unit name, launched in this order, each started at its position. */
  const inFlightFor = (...entries: [string, Promise<Settled>][]): Map<string, InFlight> => new Map(entries.map(([angle, running], index) => [`finders:${angle}`, inFlightOf(finder(angle), index, running)]));

  // A worker's finish, with its cost, reaches the ledger only when it is recorded, and a launch checks the budget against the ledger alone: at concurrency 2, two finders that settled together must both be counted before the next launch.
  it('records every worker already settled with the first, before the next step, and leaves one still running in flight', async () => {
    const inFlight = inFlightFor(['REMOVALS', settledWith('REMOVALS')], ['SCAN', settledWith('SCAN')], ['DESIGN', new Promise<Settled>(() => {})]);
    const recorded: string[] = [];
    await recordSettled(inFlight, (settled, startedAt) => recorded.push(`${settled.unit.key} started at ${String(startedAt)}`));
    assert.deepEqual(recorded, ['REMOVALS started at 0', 'SCAN started at 1']);
    assert.deepEqual([...inFlight.keys()], ['finders:DESIGN']);
  });

  it('awaits the first to settle when none has yet', async () => {
    let settle!: (settled: Settled) => void;
    const inFlight = inFlightFor(['REMOVALS', new Promise<Settled>((resolve) => (settle = resolve))]);
    assert.equal(inFlight.get('finders:REMOVALS')!.settled(), null, 'not settled before its worker is');
    const recording = recordSettled(inFlight, () => {});
    settle({ unit: finder('REMOVALS'), error: new Error('REMOVALS') });
    await recording;
    assert.equal(inFlight.size, 0);
  });

  it('leaves the workers not yet recorded in flight when recording one throws, for the final wait to record', async () => {
    const inFlight = inFlightFor(['REMOVALS', settledWith('REMOVALS')], ['SCAN', settledWith('SCAN')]);
    await assert.rejects(
      recordSettled(inFlight, (settled) => {
        throw settled.unit.key === 'REMOVALS' ? new Error('not recorded') : new Error('recorded after a throw');
      }),
      /^Error: not recorded$/,
    );
    assert.deepEqual([...inFlight.keys()], ['finders:SCAN']);
  });
});

describe('the bound a budget refusal names', () => {
  it('rounds the spend up to the cent, so a value above the bound is above the spend', () => {
    assert.equal(spendBound(3.994), '4.00', 'not 3.99, which 3.991 is above and the budget check refuses again');
    assert.equal(spendBound(3.991), '4.00');
    assert.equal(spendBound(3.99), '3.99');
    assert.equal(spendBound(10), '10.00');
    assert.equal(spendBound(0), '0.00');
  });

  it('does not round a whole cent up for a float\'s error past it', () => {
    assert.equal(spendBound(1.1), '1.10', '1.1 * 100 is 110.00000000000001');
    assert.equal(spendBound(0.1 + 0.2), '0.30');
  });
});
