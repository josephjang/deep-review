import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { NewEvent } from '../../src/checkpoint/checkpoint.ts';
import { attemptFailedV6, eventRegistry } from '../../src/checkpoint/events.ts';
import { lookupEvent } from '../../src/checkpoint/registry.ts';
import type { ArtifactReference } from '../../src/evidence/store.ts';
import type { AssembledRole } from '../../src/roles/assemble.ts';
import { flagCheckSettings, noCheckSettings } from '../../src/review/checks/discover.ts';
import { lastSurvey } from '../../src/checkpoint/survey-state.ts';
import { contributionOf, groupCandidates, invocationFor, standingSurvey, taskFor, type PhaseContext } from '../../src/review/phases.ts';
import type { SurveyInputs } from '../../src/review/survey.ts';
import { fixerOutputSchema, namerOutputSchema, outputSchemaOf, repairOutputSchema, verifierOutputSchemaV2, verifierOutputSchemaV3 } from '../../src/review/schemas.ts';
import { fixPlanOf, type Unit } from '../../src/review/steps.ts';
import { reviewRoles, type ReviewRole } from '../../src/review/vocabulary.ts';
import type { ShellRun } from '../../src/runtime/adapter.ts';
import type { WorkerReceipt } from '../../src/runtime/launcher.ts';
import { EvidenceStore } from '../../src/evidence/store.ts';
import type { RunState } from '../../src/checkpoint/fold.ts';
import type { ReviewState } from '../../src/checkpoint/review-fold.ts';
import { deciderAnswer, fixerAnswer } from '../helpers/fake-runtime.ts';
import { LauncherSandbox } from '../helpers/launcher.ts';
import { answer, askDecision, candidate, permittedList, relatedConfigured, surveyAnswer, baselined, checkRun, decidedFixRun, documentationAnswer, documentationAnswered, documentationItems, endCheck, fixAnswer, fixRevision, noSecondRound, passToReport, ranOnBase, withBaseChecks, withCitedRuns, withDocumentationStep, withPullRequest, withReportForm, type History, finish, launch, checksPhase, configuration, configured, continuedRun, continuedSurvey, decidedOf, decisions, fixPlan, fixRun, found, mergeRanked, pin, ranked, ranking, readOnlyReported, reported, surveyConfigured, surveyConfiguredFix, swept, triaged, verified, withDecisions, withFixPass, withSurvey, worker } from '../helpers/review-history.ts';
import { markerHash } from '../../src/review/claims.ts';

const reference = { sha256: 'a'.repeat(64), bytes: 1 };
const receipt = (output: unknown, change: Partial<WorkerReceipt> = {}): WorkerReceipt => ({
  workerId: '00000000-0000-4000-8000-0000000000aa',
  outcome: 'completed',
  error: null,
  cause: null,
  finish: null,
  process: { exitCode: 0, signal: null, termination: 'exited', startedAt: '2026-09-27T00:00:00.000Z', endedAt: '2026-09-27T00:00:01.000Z' },
  runtime: { name: 'claude', version: '2.1.283', sessionIds: [], usage: null },
  denials: [],
  runs: [],
  output,
  evidence: { prompt: reference, schema: reference, stdout: reference, stderr: reference, finalMessage: null, output: reference },
  ...change,
});
const unit = (phase: Unit['phase'], key: string, role: ReviewRole): Unit => ({ phase, key, role });
/** What an invocation knows for its survey in these tests: Linux, no flag, no user-level rules file and no hint. */
const noSurveyInputs: SurveyInputs = { platform: 'linux', checkSettings: noCheckSettings, userFiles: [], hints: [], authorship: { identity: 'unset' } };

/** The one event a reading unit's receipt becomes; a reading unit freezes and compares nothing, so the evidence store refuses every write and the comparison every call, and every read but the decision unit's of the patch the run captured, which is `patch` (R7 of the origin of a finding). */
const contribution = (of: Unit, answer: WorkerReceipt, state: RunState, worktree: string, survey: SurveyInputs = noSurveyInputs, patch = ''): NewEvent => {
  const read = (reference: ArtifactReference): Buffer => {
    if (of.phase === 'decision' && reference.sha256 === state.scope?.patch.sha256) return Buffer.from(patch);
    throw new Error('a reading unit reads nothing frozen');
  };
  const events = contributionOf(of, answer, { state, worktree, evidence: { put: () => { throw new Error('a reading unit freezes nothing'); }, read }, match: () => { throw new Error('a reading unit compares no file'); }, claims: null, survey: () => survey, claimsLost: false, log: () => {} });
  assert.equal(events.length, 1, JSON.stringify(events));
  return events[0]!;
};
const leads = ['REMOVALS', 'RIPPLE', 'FOOTGUNS', 'WRAPPERS', 'EFFICIENCY', 'DESIGN', 'DUPLICATION', 'ALTITUDE', 'CONVENTIONS'].map((angle) => ({ angle, lead: angle === 'DESIGN' ? 'the new helper' : null }));

describe('taskFor', () => {
  it('writes each phase its task from the fold', () => {
    assert.match(taskFor(unit('triage', 'SCAN', 'triage'), configured().review(), { commitMessages: { kind: 'read', messages: [], withTree: false } }), /Run the `SCAN` angle/);
    assert.match(taskFor(unit('finders', 'RIPPLE', 'finder-RIPPLE'), triaged().review()), /^Angle: RIPPLE\nSCAN lead: the callers of parse\(\)/);
    assert.match(taskFor(unit('finders', 'DESIGN', 'finder-DESIGN'), triaged().review()), /^Angle: DESIGN\nLead: none/);
    assert.match(taskFor(unit('deduplication', 'deduplication', 'deduplication'), found().review()), /2 candidates, numbered \[0\] to \[1\]\.[\s\S]*\[0\] SCAN-1[\s\S]*\[1\] RIPPLE-1/);
    assert.match(taskFor(unit('verification', 'g1', 'verifier'), verified().review()), /^Group g1: 1 candidate, numbered \[0\] to \[0\][\s\S]*\[0\] RIPPLE-1/);
    const sweep = taskFor(unit('sweep', 'sweep', 'sweep'), verified().review());
    assert.match(sweep, /These angles did not run, so their territory is yours to cover: FOOTGUNS/);
    assert.match(sweep, /- RIPPLE-1 \(RIPPLE\) at src\/a\.ts:4: RIPPLE-1 summary \[CONFIRMED\]/);
    assert.match(taskFor(unit('merge-rank', 'merge-rank', 'merge-rank'), swept().review()), /3 findings, numbered \[0\] to \[2\][\s\S]*\[0\] RIPPLE-1[\s\S]*verdict: CONFIRMED[\s\S]*\[1\] SWEEP-1[\s\S]*verdict: PLAUSIBLE \(unverified\)/);
    assert.throws(() => taskFor(unit('report', 'report', 'merge-rank'), ranked().review()), /no worker/);
    assert.throws(() => groupCandidates(verified().review(), 'verification', 'g9'), /no planned group g9/);
  });

  it('gives the decider every ranked finding in rank order, each with every candidate\'s own verdict and evidence (R2 of the decision step)', () => {
    const task = taskFor(unit('decision', 'decision', 'decider'), decidedOf(mergeRanked(), null).start('decision').review());
    assert.match(task, /^The review's 2 findings, numbered \[0\] to \[1\]/);
    assert.match(task, /^\[0\] RIPPLE-1 \[major\] CONFIRMED: null dereference\n {4}merge and rank: same root cause at lines 4 and 7\n {4}- RIPPLE-1 \(RIPPLE\) primary at src\/a\.ts:4: CONFIRMED\n[\s\S]* {8}evidence: line 4 dereferences null\n {4}- SWEEP-2 \(SCAN\) at src\/a\.ts:7: PLAUSIBLE \(unverified\)\n[\s\S]* {8}evidence: none; the group's verifier failed twice\n\[1\] SWEEP-1 \[minor\] PLAUSIBLE: extract the helper\n/m);
  });

  it('gives a fixer the primary with its own verdict beside its own evidence, never under the finding\'s merged verdict (R7 of the decision step)', () => {
    // SWEEP-2, its group unverified, is the primary; RIPPLE-1, CONFIRMED, is merged into it, so the finding is CONFIRMED.
    const rankedOnSweep = swept().start('merge-rank').worker(40, 'merge-rank merge-rank:merge-rank').add('ranking.recorded', { workerId: worker(40), findings: [{ id: 'SWEEP-2', members: ['RIPPLE-1'], severity: 'major', summary: 'null dereference', reason: 'same root cause at lines 7 and 4' }, ranking[1]] }).finish('merge-rank');
    const history = checksPhase(decidedOf(withFixPass(rankedOnSweep), [{ ...decisions[0], id: 'SWEEP-2' }, decisions[1]]), 'baseline-checks').start('fixes');
    history.add('fixes.planned', fixPlanOf(history.review()));
    const task = taskFor(unit('fixes', 'c1-1', 'fixer'), history.review(), { editing: { snapshotCommand: 'snapshot', claimCommand: 'claim', unelevatedSandbox: false }, evidence: { read: () => Buffer.alloc(0), pathOf: () => '/evidence' } });
    assert.match(task, /^\[0\] SWEEP-2 \[major\] CONFIRMED \(SCAN\) at src\/a\.ts:7\n {4}summary: null dereference\n {4}reason: same root cause at lines 7 and 4\n {4}primary: SWEEP-2 \(SCAN\) at src\/a\.ts:7: PLAUSIBLE \(unverified\)\n {8}summary: [^\n]*\n {8}detail: [^\n]*\n {8}evidence: none; the group's verifier failed twice\n {4}merged: RIPPLE-1 \(RIPPLE\) at src\/a\.ts:4: CONFIRMED\n {8}summary: [^\n]*\n {8}detail: [^\n]*\n {8}evidence: line 4 dereferences null\n/m);
  });
});

describe('the answer pass\'s task (R5, R7 of answers)', () => {
  const opened = (): History => decidedFixRun().add('answer.recorded', answer('SWEEP-1', 1, 'the operator reads it')).add('answer.recorded', answer('RIPPLE-1', 'reject')).add('answer.pass', { ids: ['SWEEP-1', 'RIPPLE-1'] }).start('answer');
  const options = { editing: { snapshotCommand: 'snapshot', claimCommand: null, unelevatedSandbox: false }, evidence: { read: () => Buffer.alloc(0), pathOf: () => '/evidence' } };

  it('gives the pass\'s findings in rank order, each with what the run did and the answer, and what the pass owns', () => {
    const task = taskFor(unit('answer', 'pass-1', 'fixer'), opened().review(), options);
    assert.match(task, /^Answer pass pass-1: 2 findings, numbered \[0\] to \[1\]/m);
    assert.match(task, /^\[0\] RIPPLE-1 [\s\S]*\n\[1\] SWEEP-1 /m, 'in rank order, whatever order the pass names them in');
    assert.match(task, /^ {8}the author rejected the departure: follow the rule "parse throws on a null input" as docs\/parse\.md states it/m);
    assert.match(task, /^ {8}before the answer: the run's last fixer of it answered applied: RIPPLE-1 applied, in src\/a\.ts$/m);
    assert.match(task, /^ {8}answered by the author: option 2, "accept it and return an empty result", for which the decider wrote the rule "parse accepts an empty input"\. Note: the operator reads it$/m);
    assert.match(task, /^ {8}before the answer: no fixer saw it before$/m, 'SWEEP-1 was held');
    assert.match(task, /^Files you own: [^\n]*\n- src\/a\.ts\n\nYou may edit any other file/m);
    assert.doesNotMatch(task, /may already hold part of this work/);
  });

  it('warns of earlier work after a failed attempt of the pass, not after an earlier pass', () => {
    const failed = opened().add('attempt.failed', { phase: 'answer', key: 'pass-1', workerId: worker(71), reason: 'failed', fault: 'unit' }, 6);
    assert.match(taskFor(unit('answer', 'pass-1', 'fixer'), failed.review(), options), /may already hold part of this work/);
    const second = passToReport(decidedFixRun().add('answer.recorded', answer('SWEEP-1', 1)).add('answer.pass', { ids: ['SWEEP-1'] }), 1, [['SWEEP-1', 'deferred']], 1).add('answer.pass', { ids: ['SWEEP-1'] }).start('answer', 2);
    const task = taskFor(unit('answer', 'pass-2', 'fixer'), second.review(), options);
    assert.doesNotMatch(task, /may already hold part of this work/, 'the first pass\'s attempt is not this one\'s');
    assert.match(task, /^ {8}before the answer: the run's last fixer of it answered deferred: SWEEP-1 answered$/m, 'the first pass\'s answer is what the run did before');
  });

  it('lists the commit messages it is given in the triage\'s task, and refuses a triage without them (R6 of the brief of a run)', () => {
    const task = taskFor(unit('triage', 'SCAN', 'triage'), configured().review(), { commitMessages: { kind: 'read', messages: [{ commit: 'c'.repeat(40), message: 'feat: Parse the input\n\nAn empty file is valid.' }], withTree: false } });
    assert.match(task, /^c{12} feat: Parse the input$/m);
    assert.match(task, /^An empty file is valid\.$/m);
    assert.throws(() => taskFor(unit('triage', 'SCAN', 'triage'), configured().review()), /The triage's task lists the commit messages of the change and needs them/);
  });

  it('refuses a pass the fold does not have', () => {
    assert.throws(() => taskFor(unit('answer', 'pass-2', 'fixer'), opened().review(), options), /The answer pass pass-2 is not recorded/);
  });
});

describe('invocationFor', () => {
  const roles = new Map<string, AssembledRole>(reviewRoles.map((key) => [key, { key, fragments: [], prompt: `You are ${key}.\n`, sha256: 'b'.repeat(64) }]));
  const context = (state = triaged().fold()): PhaseContext => ({
    state,
    worktree: '/w',
    roles,
    configuration: { ...configuration, roles: reviewRoles.map((role) => ({ role, model: role === 'finder-RIPPLE' ? 'sonnet' : 'opus', effort: 'high' as const, budgetUsd: role === 'triage' ? null : 8, timeoutMs: 600_000 })) },
    scopeBlock: () => '## Scope\n\nRepository: /w',
    survey: () => noSurveyInputs,
    commitMessages: () => ({ kind: 'read', messages: [{ commit: 'c'.repeat(40), message: 'feat: Parse the input' }], withTree: false }),
    evidence: { read: () => Buffer.alloc(0), pathOf: () => '/evidence' },
    newScratch: () => '/scratch/new',
    snapshotCommand: (into) => `node "/engine/main.mjs" snapshot --finding <index> --into "${into}"`,
    unelevatedEditors: false,
    readerScratch: true,
    withholdShell: true,
    claims: { directoryOf: () => '/scratch/claims/run/round-1', command: (key, directory) => `node "/engine/main.mjs" claim --path '<path>' --unit ${key} --in "${directory}"`, live: () => null, caseInsensitive: () => false },
    documentation: () => ({ patches: [], exclude: [] }),
  });

  it('launches the namer read-only, without a shell where the runtime can withhold one, with its task and its schema (the section "The phase and the role" of a review that reads related repositories)', () => {
    const state = relatedConfigured(permittedList, true).start('survey').worker(30, 'survey').add('survey.recorded', surveyAnswer(worker(30))).finish('survey').start('related').fold();
    const namer: Unit = { phase: 'related', key: 'related', role: 'namer' };
    const withNamer = (withholdShell: boolean): PhaseContext => ({ ...context(state), withholdShell, namer: () => ({ repository: 'git.example.com/shop/storefront', pullRequest: null }) });
    const invocation = invocationFor(namer, withNamer(true));
    assert.equal(invocation.access, 'read-only');
    assert.equal(invocation.shell, false);
    assert.equal(invocation.outputSchema, namerOutputSchema);
    assert.equal(invocation.label, 'namer related:related');
    assert.match(invocation.prompt, /The identity of the repository under review is `git\.example\.com\/shop\/storefront`\./);
    assert.match(invocation.prompt, /feat: Parse the input/);
    assert.equal(invocationFor(namer, withNamer(false)).shell, true, 'the read-only sandbox of a verifier elsewhere');
    assert.throws(() => invocationFor(namer, context(state)), /The namer is launched with the repository under review and the pull request/);
  });

  it('builds a read-only invocation with a shell from the pinned role, labelled with its unit, prompt composed from the role and task', () => {
    const invocation = invocationFor(unit('finders', 'RIPPLE', 'finder-RIPPLE'), context());
    assert.equal(invocation.runtime, 'claude');
    assert.equal(invocation.executable, '/bin/claude');
    assert.equal(invocation.model, 'sonnet');
    assert.equal(invocation.effort, 'high');
    assert.equal(invocation.access, 'read-only');
    assert.equal(invocation.shell, true);
    assert.equal(invocation.budgetUsd, 8);
    assert.equal(invocation.timeoutMs, 600_000);
    assert.equal(invocation.label, 'finder-RIPPLE finders:RIPPLE');
    assert.equal(invocation.outputSchema, outputSchemaOf('finder-RIPPLE'));
    assert.match(invocation.prompt, /^You are finder-RIPPLE\.\n\n## Task\n\nRole: finder-RIPPLE\nUnit: RIPPLE\nPhase: finders\n\nAngle: RIPPLE\nSCAN lead: the callers of parse\(\)\n[\s\S]*## Scope\n\nRepository: \/w\n\nReturn only the JSON your schema describes\.\n$/);
  });

  it('leaves the budget out for a role pinned without one, and refuses a role without a prompt', () => {
    const invocation = invocationFor(unit('triage', 'SCAN', 'triage'), context(configured().fold()));
    assert.equal('budgetUsd' in invocation, false);
    assert.match(invocation.prompt, /^c{12} feat: Parse the input$/m, 'the triage\'s task lists the commit messages its context reads');
    let read = 0;
    invocationFor(unit('finders', 'RIPPLE', 'finder-RIPPLE'), { ...context(), commitMessages: () => { read += 1; return { kind: 'read', messages: [], withTree: false }; } });
    assert.equal(read, 0, 'no other unit reads them');
    assert.throws(() => invocationFor(unit('finders', 'RIPPLE', 'finder-RIPPLE'), { ...context(), roles: new Map() }), /No assembled prompt for role finder-RIPPLE/);
  });

  it('shares the round\'s claims directory with a fixer, quotes its claim command, and lists the claims its directory holds at the launch; the repair and a reader share nothing (R2, R8 of commit series integrity)', () => {
    const planned = baselined().start('fixes').add('fixes.planned', fixPlan).fold();
    const marker = { whole: true as const, hash: markerHash('docs/notes.md', false), generation: 1, path: 'docs/notes.md', cluster: 'c1', unit: 'c1-1', claimedAt: '2026-10-09T01:00:00.000Z' };
    const fixer = invocationFor(unit('fixes', 'c1-1', 'fixer'), { ...context(planned), claims: { ...context().claims, live: () => ({ markers: [marker], caseInsensitive: false }) } });
    assert.equal(fixer.access, 'edit');
    assert.equal(fixer.shared, '/scratch/claims/run/round-1');
    assert.match(fixer.prompt, /^ {4}node "\/engine\/main\.mjs" claim --path '<path>' --unit c1-1 --in "\/scratch\/claims\/run\/round-1"$/m);
    assert.match(fixer.prompt, /no other worker edits:\n- src\/a\.ts\n- docs\/notes\.md \(claimed\)\n/, 'the live marker, not yet on the ledger, is in the task');
    assert.equal(planned.review!.fix!.claims.length, 0, 'and the fold it was read with is left as it was');
    const repair = invocationFor(unit('repair', 'repair', 'fixer'), context(fixRun().fold()));
    assert.equal(repair.access, 'edit');
    assert.equal('shared' in repair, false);
    assert.doesNotMatch(repair.prompt, / claim --path /);
    assert.equal('shared' in invocationFor(unit('finders', 'RIPPLE', 'finder-RIPPLE'), context()), false);
    const pass = invocationFor(unit('answer', 'pass-1', 'fixer'), context(decidedFixRun().add('answer.recorded', answer('RIPPLE-1', 'reject')).add('answer.pass', { ids: ['RIPPLE-1'] }).start('answer').fold()));
    assert.equal(pass.access, 'edit', 'an answer pass edits');
    assert.equal(pass.scratch, '/scratch/new');
    assert.equal('shared' in pass, false, 'and claims nothing');
    assert.equal(pass.label, 'fixer answer:pass-1');
    assert.doesNotMatch(pass.prompt, / claim --path /);
  });

  it('gives the surveyor the scope block of its own phase, read-only, and every later worker the one of theirs (R7, TD10 of the repository survey)', () => {
    const blocks = (phase: Unit['phase']): string => (phase === 'survey' ? '## Scope\n\nthe surveyor\'s block' : '## Scope\n\nthe later block');
    const surveyed = invocationFor(unit('survey', 'survey', 'surveyor'), { ...context(surveyConfigured().start('survey').fold()), scopeBlock: blocks });
    assert.equal(surveyed.access, 'read-only');
    assert.equal(surveyed.label, 'surveyor survey:survey');
    assert.equal(surveyed.outputSchema, outputSchemaOf('surveyor'));
    assert.match(surveyed.prompt, /the surveyor's block/);
    assert.match(invocationFor(unit('finders', 'RIPPLE', 'finder-RIPPLE'), { ...context(), scopeBlock: blocks }).prompt, /the later block/);
  });
});

describe('the surveyor\'s task', () => {
  const inputs = (change: Partial<SurveyInputs> = {}): SurveyInputs => ({ ...noSurveyInputs, ...change });
  const hints = [
    { kind: 'build' as const, command: null, rule: 'none' as const, reading: 'nothing names it' },
    { kind: 'lint' as const, command: 'npm run lint', rule: 'package' as const, reading: 'the package.json script `lint` through npm' },
    { kind: 'test' as const, command: 'npm run test', rule: 'package' as const, reading: 'the package.json script `test` through npm' },
  ];

  it('asks a read-only run for no check, and offers no user-level file when none exists', () => {
    const task = taskFor(unit('survey', 'survey', 'surveyor'), surveyConfigured().review(), { survey: inputs() });
    assert.match(task, /^Kinds to choose: none; this run does not fix, so it runs no check, and `checks` is null$/m);
    assert.match(task, /^User-level rules files offered: none$/m);
    assert.match(task, /No user-level rules file exists on this machine/);
    assert.doesNotMatch(task, /Mechanical guesses/);
  });

  it('offers each user-level file under judge, and says the policy settles them under apply and ignore', () => {
    const files = ['/home/me/.claude/CLAUDE.md', '/home/me/.codex/AGENTS.md'];
    const judged = taskFor(unit('survey', 'survey', 'surveyor'), surveyConfigured().review(), { survey: inputs({ userFiles: files }) });
    assert.match(judged, /^User-level rules files offered:\n- \/home\/me\/\.claude\/CLAUDE\.md\n- \/home\/me\/\.codex\/AGENTS\.md\n\nThese exist on this machine and are the reviewer's own rules/m);
    // The reviewer's authorship is the engine's fact, in counts: the surveyor's shell cannot see the git identity, and is never given the address.
    assert.match(judged, /^What the reviewer's git configuration, which your own shell does not see, says of this repository's history: no `user\.email` is configured for it, so no commit here can be attributed to the reviewer\.$/m);
    const authored = taskFor(unit('survey', 'survey', 'surveyor'), surveyConfigured().review(), { survey: inputs({ userFiles: files, authorship: { identity: 'set', commits: 200, byReviewer: 187 } }) });
    assert.match(authored, /says of this repository's history: 187 of the last 200 commits on HEAD were authored with the reviewer's email or with an address the repository's `\.mailmap` gives as the reviewer's\.$/m);
    assert.doesNotMatch(authored, /@/, 'no address reaches the task');
    for (const userRules of ['apply', 'ignore'] as const) {
      const settled = taskFor(unit('survey', 'survey', 'surveyor'), surveyConfigured({ survey: { userRules } }).review(), { survey: inputs({ userFiles: files }) });
      assert.match(settled, /^User-level rules files offered: none$/m, userRules);
      assert.match(settled, /The review policy settles whether the reviewer's own rules apply/, userRules);
      assert.ok(!settled.includes(files[0]!), `${userRules} names no file`);
    }
  });

  it('reads the reviewer\'s authorship only for a task that offers a user-level file, which is the only one that prints it', () => {
    // The authorship costs three git commands, so a task that never prints it must not ask for it.
    let reads = 0;
    const counted = (change: Partial<SurveyInputs>): SurveyInputs => ({
      ...noSurveyInputs,
      ...change,
      get authorship() {
        reads += 1;
        return { identity: 'set', commits: 3, byReviewer: 2 } as const;
      },
    });
    const files = ['/home/me/.claude/CLAUDE.md'];
    const none = taskFor(unit('survey', 'survey', 'surveyor'), surveyConfigured().review(), { survey: counted({}) });
    assert.doesNotMatch(none, /What the reviewer's git configuration/);
    assert.equal(reads, 0, 'no user-level file exists');
    for (const userRules of ['apply', 'ignore'] as const) {
      taskFor(unit('survey', 'survey', 'surveyor'), surveyConfigured({ survey: { userRules } }).review(), { survey: counted({ userFiles: files }) });
      assert.equal(reads, 0, `${userRules} offers none`);
    }
    taskFor(unit('survey', 'survey', 'surveyor'), surveyConfiguredFix().review(), { survey: counted({}) });
    assert.equal(reads, 0, 'a fix run offering no file');
    const judged = taskFor(unit('survey', 'survey', 'surveyor'), surveyConfigured().review(), { survey: counted({ userFiles: files }) });
    assert.match(judged, /says of this repository's history: 2 of the last 3 commits on HEAD were authored with the reviewer's email or with an address the repository's `\.mailmap` gives as the reviewer's\.$/m);
    assert.equal(reads, 1, 'judge offers the file and prints the authorship');
  });

  it('names the kinds to choose in a fix run, the ones the flags settled, the shell a check runs in, and a hint per kind to choose', () => {
    const fixing = surveyConfiguredFix().review();
    const task = taskFor(unit('survey', 'survey', 'surveyor'), fixing, { survey: inputs({ checkSettings: flagCheckSettings({ typecheck: 'tsc -p .' }, ['lint']), hints: hints.filter((hint) => hint.kind !== 'lint') }) });
    assert.match(task, /^Kinds to choose: build, test$/m);
    assert.match(task, /^- typecheck: `tsc -p \.` \(--check\)$/m);
    assert.match(task, /^- lint: dropped by --no-check$/m);
    assert.match(task, /as `\/bin\/sh -c "<command>"`[\s\S]*`command -v <tool>`/);
    assert.match(task, /^- build: none \(nothing names it\)$/m);
    assert.match(task, /^- test: `npm run test` \(the package\.json script `test` through npm\)$/m);
    // What a command starts is looked up; a tool it runs through what provides it needs only that.
    assert.match(task, /look up what each command starts as that shell resolves it/);
    assert.match(task, /such as `uv run` with a dependency group or `npx` with a project dependency, needs only that to resolve/);
    const windows = taskFor(unit('survey', 'survey', 'surveyor'), fixing, { survey: inputs({ platform: 'win32', hints }) });
    assert.match(windows, /on this machine \(win32\) as `cmd\.exe \/d \/s \/c "<command>"`[\s\S]*`where\.exe <tool>`/);
    const all = taskFor(unit('survey', 'survey', 'surveyor'), fixing, { survey: inputs({ checkSettings: flagCheckSettings({ build: 'a', typecheck: 'b', lint: 'c', test: 'd' }, []) }) });
    assert.match(all, /^Kinds to choose: none$/m);
    assert.match(all, /Every kind is settled, so return `checks` empty\./);
    assert.throws(() => taskFor(unit('survey', 'survey', 'surveyor'), fixing), /needs it/);
  });

  it('asks a continued run\'s surveyor for the checks alone, its survey standing, until the checks are planned (R4 of fix pass continuation)', () => {
    const continued = continuedRun().start('survey', 2);
    const task = taskFor(unit('survey', 'survey', 'surveyor'), continued.review(), { survey: inputs({ checkSettings: flagCheckSettings({ build: 'make' }, []), hints }) });
    assert.match(task, /^This run was reviewed read-only and is now continued into the fix pass\./);
    assert.match(task, /^Convention sources recorded:\n- none$/m, 'the quiet survey recorded none');
    assert.match(task, /^Kinds to choose: typecheck, lint, test$/m);
    assert.deepEqual(standingSurvey(continued.review()), lastSurvey(continued.review().survey!));
    // Once planned, or on a run never continued, the survey stands on nothing.
    assert.equal(standingSurvey(continuedSurvey(continuedRun()).review()), null);
    assert.equal(standingSurvey(readOnlyReported().review()), null);
    assert.equal(standingSurvey(surveyConfiguredFix().start('survey').review()), null);
    assert.doesNotMatch(taskFor(unit('survey', 'survey', 'surveyor'), surveyConfiguredFix().review(), { survey: inputs() }), /continued into the fix pass/);
  });
});

describe('contributionOf', () => {
  let worktree: string;
  beforeEach(() => {
    worktree = mkdtempSync(join(tmpdir(), 'deep-review-phases-'));
    mkdirSync(join(worktree, 'src'));
    writeFileSync(join(worktree, 'src', 'a.ts'), 'one\ntwo\nthree\nfour\nfive\n');
  });
  afterEach(() => rmSync(worktree, { recursive: true, force: true }));

  it('records the survey\'s answer with its paths in the worktree\'s spelling, under the kind whose schema it satisfies, and refuses one naming no file', () => {
    const answer = { conventions: [{ path: 'src\\a.ts', level: 'repository', governs: 'how a.ts is written', appliesTo: ['src/**'], grounds: null }], userRules: [], checks: null, note: 'n' };
    const event = contribution(unit('survey', 'survey', 'surveyor'), receipt(answer), surveyConfigured().start('survey').fold(), worktree);
    assert.deepEqual(event, { kind: 'survey.recorded', version: 1, payload: { workerId: '00000000-0000-4000-8000-0000000000aa', conventions: [{ ...answer.conventions[0], path: 'src/a.ts' }], userRules: [], checks: null, note: 'n' } });
    assert.ok(lookupEvent(eventRegistry, event.kind, event.version)?.schema.safeParse(event.payload).success);
    const fixing = contribution(unit('survey', 'survey', 'surveyor'), receipt({ ...answer, checks: [] }), surveyConfiguredFix().start('survey').fold(), worktree, { ...noSurveyInputs, checkSettings: flagCheckSettings({ build: 'a', typecheck: 'b', lint: 'c', test: 'd' }, []) });
    assert.equal(fixing.kind, 'survey.recorded');
    const missing = contribution(unit('survey', 'survey', 'surveyor'), receipt({ ...answer, conventions: [{ ...answer.conventions[0], path: 'CONTRIBUTING.md' }] }), surveyConfigured().start('survey').fold(), worktree);
    assert.equal(missing.kind, 'attempt.failed');
    assert.match((missing.payload as { reason: string }).reason, /^structural check: The convention source "CONTRIBUTING\.md" is not a regular file of the repository$/);
    // A path the file system refuses to resolve costs the attempt, never the run.
    const unresolvable = contribution(unit('survey', 'survey', 'surveyor'), receipt({ ...answer, conventions: [{ ...answer.conventions[0], path: '/foo\u0000bar' }] }), surveyConfigured().start('survey').fold(), worktree);
    assert.equal(unresolvable.kind, 'attempt.failed');
    assert.match((unresolvable.payload as { reason: string }).reason, /^structural check: The convention source "\/foo\\u0000bar" contains a NUL character$/);
  });

  it('records a continued run\'s survey answer with the conventions its survey recorded, and fails one that names its own (R4 of fix pass continuation)', () => {
    const standing = { conventions: [{ path: 'src/a.ts', level: 'repository', governs: 'how a.ts is written', appliesTo: null, grounds: null }], userRules: [] };
    const readOnly = withDecisions(withSurvey(reported(), (history) => history.start('survey').worker(80, 'surveyor survey:survey').add('survey.recorded', { workerId: worker(80), checks: null, note: '', ...standing }).finish('survey')));
    const continued = readOnly.add('fix.pinned', pin()).start('survey', 2).fold();
    const checks = [{ kind: 'build', command: null, basis: null, source: null, missingTool: null, reason: 'none' }, { kind: 'typecheck', command: null, basis: null, source: null, missingTool: null, reason: 'none' }, { kind: 'lint', command: null, basis: null, source: null, missingTool: null, reason: 'none' }, { kind: 'test', command: null, basis: null, source: null, missingTool: null, reason: 'none' }];
    const event = contribution(unit('survey', 'survey', 'surveyor'), receipt({ conventions: [], userRules: [], checks, note: 'checks only' }), continued, worktree);
    assert.deepEqual(event, { kind: 'survey.recorded', version: 1, payload: { workerId: '00000000-0000-4000-8000-0000000000aa', ...standing, checks, note: 'checks only' } });
    const own = contribution(unit('survey', 'survey', 'surveyor'), receipt({ ...standing, checks, note: '' }), continued, worktree);
    assert.equal(own.kind, 'attempt.failed');
    assert.match((own.payload as { reason: string }).reason, /^structural check: The answer names conventions or user-level decisions, which this continued run recorded already and does not ask for$/);
  });

  it('records a failed attempt for a receipt that did not complete, with the outcome and error', () => {
    const event = contribution(unit('finders', 'RIPPLE', 'finder-RIPPLE'), receipt(null, { outcome: 'timeout', error: 'The worker ran past its timeout' }), triaged().fold(), worktree);
    assert.deepEqual(event, { kind: 'attempt.failed', version: 6, payload: { phase: 'finders', key: 'RIPPLE', workerId: '00000000-0000-4000-8000-0000000000aa', reason: 'timeout: The worker ran past its timeout', fault: 'unit' } });
  });

  it('cuts a failed attempt\'s reason to what the ledger records, marking the cut', () => {
    const event = contribution(unit('finders', 'RIPPLE', 'finder-RIPPLE'), receipt(null, { outcome: 'failed', error: 'e'.repeat(4000) }), triaged().fold(), worktree);
    const payload = attemptFailedV6.parse(event.payload);
    assert.equal(payload.reason.length, 4000);
    assert.match(payload.reason, /^failed: e+ \[truncated\]$/);
  });

  it('records the triage with ids, located candidates, and leads in angle order', () => {
    writeFileSync(join(worktree, 'src', 'caller.ts'), 'one\ntwo\n');
    const output = {
      candidates: [
        { file: 'src\\a.ts', line: 2, summary: 's', detail: 'd' },
        { file: 'src/a.ts', line: 9, summary: 'past the end', detail: 'd' },
        { file: 'SRC/Caller.ts', line: 2, summary: 'a caller', detail: 'd' },
      ],
      leads: [...leads].reverse(),
      change: {
        title: '  Parse an empty input ',
        what: 'The parser returns no value for an empty input.\n',
        why: '   ',
        whyFrom: ['c'.repeat(40)],
        restsOn: ['src/a.ts', ' src/a.ts', ''],
        publicInterface: { holds: false, what: 'nothing', files: ['src/a.ts'] },
        wideEffect: { holds: true, what: 'Every caller reads the null.', files: ['src/caller.ts'] },
      },
    };
    const event = contribution(unit('triage', 'SCAN', 'triage'), receipt(output), configured().fold(), worktree);
    assert.equal(event.kind, 'candidates.recorded');
    assert.equal(event.version, 2);
    const payload = event.payload as { candidates: Record<string, unknown>[]; leads: { angle: string }[]; key: string; phase: string; change: unknown };
    assert.deepEqual(payload.change, {
      title: 'Parse an empty input',
      what: 'The parser returns no value for an empty input.',
      why: null,
      whyFrom: [],
      restsOn: ['src/a.ts'],
      publicInterface: { holds: false, what: null, files: [] },
      wideEffect: { holds: true, what: 'Every caller reads the null.', files: ['src/caller.ts'] },
    }, 'the account as normalizeTriageChange leaves it (R3 of the brief of a run)');
    assert.equal(payload.phase, 'triage');
    assert.equal(payload.key, 'SCAN');
    assert.deepEqual(payload.candidates[0], { id: 'SCAN-1', angle: 'SCAN', file: 'src/a.ts', line: 2, located: true, inScope: true, rawFile: 'src\\a.ts', rawLine: 2, summary: 's', detail: 'd' });
    assert.deepEqual(payload.candidates[1], { id: 'SCAN-2', angle: 'SCAN', file: null, line: null, located: false, inScope: false, rawFile: 'src/a.ts', rawLine: 9, summary: 'past the end', detail: 'd' });
    assert.deepEqual(payload.candidates[2], { id: 'SCAN-3', angle: 'SCAN', file: 'src/caller.ts', line: 2, located: true, inScope: false, rawFile: 'SRC/Caller.ts', rawLine: 2, summary: 'a caller', detail: 'd' }, 'an unchanged file, in the tree\'s spelling');
    assert.deepEqual(payload.leads.map((lead) => lead.angle), ['REMOVALS', 'RIPPLE', 'FOOTGUNS', 'WRAPPERS', 'EFFICIENCY', 'DESIGN', 'DUPLICATION', 'ALTITUDE', 'CONVENTIONS']);
  });

  it('turns a structural failure into a failed attempt naming the check', () => {
    const output = { candidates: [], leads: [...leads.slice(1), leads[1]], change: null };
    const event = contribution(unit('triage', 'SCAN', 'triage'), receipt(output), configured().fold(), worktree);
    assert.equal(event.kind, 'attempt.failed');
    assert.match((event.payload as { reason: string }).reason, /^structural check: The triage returned two leads for angle RIPPLE/);
  });

  it('records a finder, a sweep with each candidate\'s angle, and ids numbered from 1 per unit', () => {
    const finder = contribution(unit('finders', 'DESIGN', 'finder-DESIGN'), receipt({ candidates: [{ file: 'src/a.ts', line: 1, summary: 's', detail: 'd' }] }), triaged().fold(), worktree);
    assert.deepEqual((finder.payload as { candidates: { id: string; angle: string }[] }).candidates.map((candidate) => [candidate.id, candidate.angle]), [['DESIGN-1', 'DESIGN']]);
    const sweep = contribution(unit('sweep', 'sweep', 'sweep'), receipt({ candidates: [{ file: 'src/a.ts', line: 1, summary: 's', detail: 'd', angle: 'CONVENTIONS' }, { file: 'x', line: 1, summary: 's', detail: 'd', angle: 'SCAN' }] }), verified().fold(), worktree);
    assert.deepEqual((sweep.payload as { candidates: { id: string; angle: string; located: boolean }[] }).candidates.map((candidate) => [candidate.id, candidate.angle, candidate.located]), [['SWEEP-1', 'CONVENTIONS', true], ['SWEEP-2', 'SCAN', false]]);
  });

  it('records every contribution under the kind whose schema its payload satisfies', () => {
    const decodes = (event: NewEvent): boolean => lookupEvent(eventRegistry, event.kind, event.version)?.schema.safeParse(event.payload).success === true;
    const contributions = [
      contribution(unit('triage', 'SCAN', 'triage'), receipt({ candidates: [], leads, change: null }), configured().fold(), worktree),
      contribution(unit('triage', 'SCAN', 'triage'), receipt({ candidates: [], leads, change: { title: 't', what: 'w', why: 'y', whyFrom: [], restsOn: [], publicInterface: { holds: false, what: 'x', files: ['f'] }, wideEffect: { holds: true, what: null, files: [] } } }), configured().fold(), worktree),
      contribution(unit('finders', 'DESIGN', 'finder-DESIGN'), receipt({ candidates: [] }), triaged().fold(), worktree),
      contribution(unit('sweep', 'sweep', 'sweep'), receipt({ candidates: [] }), verified().fold(), worktree),
      contribution(unit('deduplication', 'deduplication', 'deduplication'), receipt({ groups: [] }), found().fold(), worktree),
      contribution(unit('sweep-deduplication', 'sweep-deduplication', 'deduplication'), receipt({ groups: [{ members: [0, 1], keep: 1, reason: 'same' }] }), swept().fold(), worktree),
      contribution(unit('verification', 'g1', 'verifier'), receipt({ verdicts: [{ index: 0, verdict: 'REFUTED', evidence: 'e' }] }), verified().fold(), worktree),
      contribution(unit('sweep-verification', 'g1', 'verifier'), receipt({ verdicts: [{ index: 0, verdict: 'PLAUSIBLE', evidence: 'e' }, { index: 1, verdict: 'CONFIRMED', evidence: 'e' }] }), swept().fold(), worktree),
      contribution(unit('merge-rank', 'merge-rank', 'merge-rank'), receipt({ findings: [{ primary: 0, members: [1, 2], severity: 'major', summary: 's', reason: 'r' }] }), swept().fold(), worktree),
    ];
    assert.deepEqual(contributions.map((event) => event.kind), ['candidates.recorded', 'candidates.recorded', 'candidates.recorded', 'candidates.recorded', 'deduplication.recorded', 'deduplication.recorded', 'verdicts.recorded', 'verdicts.recorded', 'ranking.recorded']);
    for (const event of contributions) assert.ok(decodes(event), `${event.kind} decodes under its own schema: ${JSON.stringify(event.payload)}`);
  });

  it('resolves dedup, verifier and merge-rank indexes against the same fold the task numbered them from', () => {
    const dedup = contribution(unit('deduplication', 'deduplication', 'deduplication'), receipt({ groups: [{ members: [1, 0], keep: 1, reason: 'same' }] }), found().fold(), worktree);
    assert.deepEqual(dedup.payload, { phase: 'deduplication', workerId: '00000000-0000-4000-8000-0000000000aa', groups: [{ members: ['RIPPLE-1', 'SCAN-1'], keep: 'RIPPLE-1', reason: 'same' }] });
    const verdicts = contribution(unit('verification', 'g1', 'verifier'), receipt({ verdicts: [{ index: 0, verdict: 'REFUTED', evidence: 'e' }] }), verified().fold(), worktree);
    assert.deepEqual(verdicts.payload, { phase: 'verification', groupId: 'g1', workerId: '00000000-0000-4000-8000-0000000000aa', verdicts: [{ id: 'RIPPLE-1', verdict: 'REFUTED', evidence: 'e' }] });
    const outOfRange = contribution(unit('verification', 'g1', 'verifier'), receipt({ verdicts: [{ index: 3, verdict: 'REFUTED', evidence: 'e' }] }), verified().fold(), worktree);
    assert.match((outOfRange.payload as { reason: string }).reason, /^structural check: A verdict names index 3/);
    // The working list of the swept run is [RIPPLE-1, SWEEP-1, SWEEP-2]; the worker's order is advisory and the engine's order puts the major CONFIRMED finding first.
    const ranking = contribution(unit('merge-rank', 'merge-rank', 'merge-rank'), receipt({ findings: [
      { primary: 1, members: [], severity: 'minor', summary: 'design', reason: 'r' },
      { primary: 0, members: [2], severity: 'major', summary: 'null', reason: 'r' },
    ] }), swept().fold(), worktree);
    assert.deepEqual((ranking.payload as { findings: { id: string; members: string[] }[] }).findings.map((finding) => [finding.id, finding.members]), [['RIPPLE-1', ['SWEEP-2']], ['SWEEP-1', []]]);
  });

  it('records the decider\'s answer under decisions.recorded@3, each index resolved to the finding it numbered and a superseding index to its finding, in the answer\'s order, with the choice each settles and its origin (R10 of the decision step; R2 of the settled choice; R1 of the origin of a finding)', () => {
    const state = decidedOf(mergeRanked(), null).start('decision').fold();
    const answer = deciderAnswer([{ decision: 'leave', reason: 'superseded', supersededBy: 1, settledBy: 'kept' }, { departs: true }]) as { decisions: unknown[] };
    const event = contribution(unit('decision', 'decision', 'decider'), receipt({ decisions: [...answer.decisions].reverse() }), state, worktree);
    assert.equal(event.kind, 'decisions.recorded');
    assert.equal(event.version, 3);
    assert.ok(lookupEvent(eventRegistry, event.kind, event.version)?.schema.safeParse(event.payload).success === true, JSON.stringify(event.payload));
    const decided = (event.payload as { decisions: { id: string; decision: string; leave: unknown; departure: unknown }[] }).decisions;
    // The fold holds them in the ranking's order, so the event keeps the decider's.
    assert.deepEqual(decided.map((decision) => [decision.id, decision.decision]), [['SWEEP-1', 'fix'], ['RIPPLE-1', 'leave']]);
    assert.deepEqual(decided[1]!.leave, { reason: 'superseded', supersededBy: 'SWEEP-1' });
    assert.notEqual(decided[0]!.departure, null);
    assert.ok(!('index' in decided[0]!), 'the ledger records ids, never the task\'s indexes');
    assert.deepEqual((event.payload as { decisions: { settled: unknown }[] }).decisions.map((decision) => decision.settled), [[], [{ for: [], choice: 'fake choice settled for [0]', by: 'kept', source: 'fake source of the step for [0]' }]]);
    assert.deepEqual((event.payload as { decisions: { origin: unknown }[] }).decisions.map((decision) => decision.origin), [
      { value: 'introduced', basis: 'fake basis for [1]: compared src/a.ts:1 at the base and the head' },
      { value: 'introduced', basis: 'fake basis for [0]: compared src/a.ts:1 at the base and the head' },
    ]);
    assert.deepEqual((event.payload as { addedLines: unknown }).addedLines, [], 'the patch adds no line');
  });

  it('records the findings whose primary candidate is on a line the patch adds, and no finding on a context line, on a file with no patch or with no place (R7, TD5 of the origin of a finding)', () => {
    // RIPPLE-1's primary is at src/a.ts:4, and SWEEP-1 has no place in the repository.
    const state = decidedOf(mergeRanked(), null).start('decision').fold();
    const header = 'diff --git a/src/a.ts b/src/a.ts\nindex 1111111..2222222 100644\n--- a/src/a.ts\n+++ b/src/a.ts\n';
    const added = `${header}@@ -1,4 +1,4 @@\n one\n two\n three\n-four\n+FOUR\n`;
    const context = `${header}@@ -1,5 +1,5 @@\n one\n two\n three\n four\n-five\n+FIVE\n`;
    const other = 'diff --git a/src/b.ts b/src/b.ts\nindex 1111111..2222222 100644\n--- a/src/b.ts\n+++ b/src/b.ts\n@@ -1 +1 @@\n-x\n+y\n';
    const addedLinesWith = (patch: string): unknown => contribution(unit('decision', 'decision', 'decider'), receipt(deciderAnswer([{}, { decision: 'leave' }])), state, worktree, noSurveyInputs, patch).payload;
    assert.deepEqual((addedLinesWith(added) as { addedLines: unknown }).addedLines, ['RIPPLE-1']);
    assert.deepEqual((addedLinesWith(context) as { addedLines: unknown }).addedLines, []);
    assert.deepEqual((addedLinesWith(other) as { addedLines: unknown }).addedLines, [], 'src/a.ts has no part of the patch');
  });

  it('holds the answer to the choice each finding\'s verifier named, refusing a fix that settles none of a finding whose verifier named one (R2 of the settled choice)', () => {
    const folded = decidedOf(mergeRanked(), null).start('decision').fold();
    const ripple = folded.review!.candidates['RIPPLE-1']!;
    const state = { ...folded, review: { ...folded.review!, candidates: { ...folded.review!.candidates, 'RIPPLE-1': { ...ripple, verdict: { ...ripple.verdict!, authorChoice: 'Whether parse should throw or return null on an empty input.' } } } } };
    const unsettled = contribution(unit('decision', 'decision', 'decider'), receipt(deciderAnswer([{}, {}])), state, worktree);
    assert.equal(unsettled.kind, 'attempt.failed');
    assert.match((unsettled.payload as { reason: string }).reason, /^structural check: Decision \[0\] is a fix with no departure and settles no choice for RIPPLE-1, whose verifier named one for the author; name each such candidate in the `for` of one entry$/);
    const unnamed = contribution(unit('decision', 'decision', 'decider'), receipt(deciderAnswer([{ settledBy: 'intent' }, {}])), state, worktree);
    assert.equal(unnamed.kind, 'attempt.failed', 'a settled choice whose `for` does not name the candidate answers no verifier');
    const settled = contribution(unit('decision', 'decision', 'decider'), receipt(deciderAnswer([{ settledBy: 'intent', settledFor: ['RIPPLE-1'] }, {}])), state, worktree);
    assert.equal(settled.kind, 'decisions.recorded', 'the finding whose verifier named none needs no settled choice');
    const task = taskFor(unit('decision', 'decision', 'decider'), state.review);
    assert.equal(task.split('choice left to the author by RIPPLE-1\'s verifier: Whether parse should throw or return null on an empty input.').length, 2, 'the decider is told the choice, once, on its candidate');
  });

  it('turns a decider answer the structural check refuses into a failed attempt naming the check', () => {
    const state = decidedOf(mergeRanked(), null).start('decision').fold();
    const short = contribution(unit('decision', 'decision', 'decider'), receipt(deciderAnswer([{}])), state, worktree);
    assert.equal(short.kind, 'attempt.failed');
    assert.match((short.payload as { reason: string }).reason, /^structural check: The answer leaves out finding \[1\] of the 2 the task gave$/);
    const superseded = contribution(unit('decision', 'decision', 'decider'), receipt(deciderAnswer([{ decision: 'leave', reason: 'superseded', supersededBy: 1 }, { decision: 'ask' }])), state, worktree);
    assert.match((superseded.payload as { reason: string }).reason, /^structural check: Decision \[0\] is superseded by \[1\], which is not another finding of the task decided fix$/);
  });

  it('tells the decider\'s next attempt what the engine refused its earlier answer for, and nothing of another failure, until a resume clears them (R9 of the settled choice)', () => {
    const history = decidedOf(mergeRanked(), null).start('decision');
    const refused = contribution(unit('decision', 'decision', 'decider'), receipt(deciderAnswer([{}, { decision: 'leave', reason: 'settled', settledBy: null }])), history.fold(), worktree);
    assert.equal(refused.kind, 'attempt.failed');
    history.add(refused.kind, refused.payload, refused.version);
    history.add('attempt.failed', { phase: 'decision', key: 'decision', workerId: worker(46), reason: 'failed: The answer does not match the output schema', fault: 'unit' }, refused.version);
    const task = taskFor(unit('decision', 'decision', 'decider'), history.review());
    const section = task.slice(task.indexOf('### What failed in the earlier answer'));
    assert.match(section, /^- Decision \[1\] is a leave as settled and settles no choice, which a leave as settled always does$/m, 'the decision by its index, and the rule');
    assert.doesNotMatch(section, /output schema/, 'a failure no structural check made is not the answer\'s to change');
    const resumed = history.finish('decision', 'blocked', 1, { code: 'worker-failed', detail: 'the decider failed twice', action: 'resume' }).start('decision', 2);
    assert.doesNotMatch(taskFor(unit('decision', 'decision', 'decider'), resumed.review()), /What failed in the earlier answer/, 'a resume gives the unit fresh attempts');
  });
});

// R2, R4 and TD9 of the documentation step.
describe('the documentation step\'s task', () => {
  const editing = { snapshotCommand: 'snapshot', claimCommand: null, unelevatedSandbox: false };
  const evidence = { read: () => Buffer.alloc(0), pathOf: (artifact: { readonly sha256: string }) => `/store/artifacts/${artifact.sha256.slice(0, 4)}` };
  const patch = { sha256: '1'.repeat(64), bytes: 10 };
  /** A decided fix run with the step, RIPPLE-1 decided as `decided` says, its fixer reporting two lines on one document, and the step planned. */
  const planned = (decided: readonly unknown[] = [askDecision('RIPPLE-1', true), askDecision('SWEEP-1', false)]): History => {
    const history = withDocumentationStep(checksPhase(decidedOf(withFixPass(mergeRanked()), decided), 'baseline-checks'), null)
      .start('fixes').add('fixes.planned', fixPlan).worker(50, 'fixer fixes:c1-1')
      .add('fix.recorded', fixAnswer(worker(50), { drift: [{ file: './docs/parse.md', what: 'parse throws on a null' }, { file: 'docs/parse.md', what: 'the example returns 4' }] }))
      .add('tree.revised', fixRevision(worker(50))).add('fixes.replanned', noSecondRound).add('worktree.checked', endCheck('fixes'), 2).finish('fixes')
      .start('documentation');
    return history.add('documentation.planned', { items: documentationItems(history) });
  };
  const task = (review: ReviewState): string => taskFor(unit('documentation', 'documentation', 'documentation'), review, { editing, evidence, documentation: { patches: [{ reference: patch, subject: 'fix: Guard the null' }], exclude: ['dist/**'] } });

  it('gives the step its plan, what the fixer did and the path of each patch of the fixes in the store, the files it owns and the patterns left out', () => {
    const text = task(planned().review());
    assert.match(text, /^Documentation: 2 items, numbered \[0\] to \[1\]\./);
    assert.match(text, /^\[0\] doc-1: \.\/docs\/parse\.md, the repository path docs\/parse\.md\n {4}c1-1: parse throws on a null\n {4}c1-1 \(as docs\/parse\.md\): the example returns 4\n\[1\] search: /m);
    assert.match(text, /^- c1-1 RIPPLE-1 applied: guarded the null; edited src\/a\.ts, committed as "fix: Guard the null"$/m);
    assert.match(text, /^- \/store\/artifacts\/1111 \(fix: Guard the null\)$/m);
    assert.match(text, /^Files you own: [^\n]*\n- docs\/parse\.md\n- src\/a\.ts\n/m);
    assert.match(text, /^- dist\/\*\*$/m);
  });

  it('words an ask with the option in place while it is open, and with the author\'s answer once it is given', () => {
    const review = planned().review();
    assert.match(task(review), /^ {4}decided: ask the author "Should parse accept an empty input\?", still open; the option in place: "reject it with an error"$/m);
    const answered: ReviewState = { ...review, answers: [{ id: 'RIPPLE-1', answer: { kind: 'option', option: 1 }, note: null, at: '2026-10-23T00:00:00.000Z', appliedBy: { phase: 'fixes', key: 'c1-1' } }] };
    assert.match(task(answered), /^ {4}decided: ask the author "Should parse accept an empty input\?"; answered by the author: option 2, "accept it and return an empty result"$/m);
    // An answer no fix has applied yet, which a later answer pass owes: the tree does not hold it, and the step documents the tree (R4 of the documentation step).
    const owed: ReviewState = { ...review, answers: [{ ...answered.answers[0]!, appliedBy: null }] };
    assert.match(task(owed), /^ {4}decided: ask the author "Should parse accept an empty input\?"; answered by the author: option 2, "accept it and return an empty result", which no fix of the run has applied yet, so the tree does not hold it yet$/m);
  });

  it('words a fix with the rule it departs from, which it amends, and the author\'s word on the departure', () => {
    const departing = { ...decisions[0], departure: { rule: 'parse throws on a null', source: 'docs/parse.md', reason: 'every caller passes the null' } };
    const review = planned([departing, decisions[1]]).review();
    assert.match(task(review), /^ {4}decided: fix: guard the null once, before parse reads it, departing from the rule "parse throws on a null" \(docs\/parse\.md\), which the fix amends$/m);
    const word = (kind: 'accept' | 'reject', appliedBy: ReviewState['answers'][number]['appliedBy'] = { phase: 'fixes', key: 'c1-1' }): string => task({ ...review, answers: [{ id: 'RIPPLE-1', answer: { kind }, note: null, at: '2026-10-23T00:00:00.000Z', appliedBy }] });
    assert.match(word('accept', 'tree'), /which the fix amends; the author accepted the departure$/m);
    assert.match(word('reject'), /which the fix amends; the author rejected the departure, so the rule stands as its source states it$/m);
    assert.match(word('reject', null), /which the fix amends; the author rejected the departure, which no fix of the run has applied yet, so the tree does not hold it yet$/m);
  });

  it('refuses a step with no plan or no patches', () => {
    const unplanned = planned().review();
    const review: ReviewState = { ...unplanned, fix: { ...unplanned.fix!, documentation: null } };
    assert.throws(() => task(review), /runs only once it is planned/);
    assert.throws(() => taskFor(unit('documentation', 'documentation', 'documentation'), unplanned, { editing, evidence }), /needs them/);
  });

  it('gives the repair the step\'s files as the step\'s, beside the fixers\', and what the step did (R9)', () => {
    const history = planned().worker(55, 'documentation documentation:documentation')
      .add('fix.recorded', documentationAnswer(worker(55), [['doc-1', 'applied'], ['search', 'already-applied']], { findings: [{ id: 'doc-1', status: 'applied', file: 'docs/parse.md', line: null, note: 'docs/parse.md says parse guards the null', message: { subject: 'docs: Say parse guards the null', body: 'Why.' }, files: ['docs/parse.md'], corrections: [], validation: [], requiredFiles: [] }, { id: 'search', status: 'already-applied', file: '.', line: null, note: 'nothing else is stale', message: null, files: [], corrections: [], validation: [], requiredFiles: [] }] }), 3)
      .add('tree.revised', { phase: 'documentation', source: { kind: 'fix', key: 'documentation', workerId: worker(55) }, change: { findings: ['doc-1'], message: { subject: 'docs: Say parse guards the null', body: 'Why.' } }, files: [{ path: 'docs/parse.md', status: 'modified', before: { blob: reference }, beforeSymlink: false, symlink: false, after: { blob: patch } }] }, 3)
      .add('worktree.checked', endCheck('documentation'), 7).finish('documentation');
    const repairing = checksPhase(history, 'checks', { test: 'failed' }).start('repair');
    const text = taskFor(unit('repair', 'repair', 'fixer'), repairing.review(), { editing, evidence });
    assert.match(text, /^Repair: 1 check, numbered \[0\] to \[0\], fails after the edits of the fixers and the documentation step\./);
    assert.match(text, /^Files you own: every file the fixers and the documentation step changed\.\n- docs\/parse\.md\n- src\/a\.ts\n/m);
    assert.match(text, /^What the documentation step did:\n- doc-1 applied: docs\/parse\.md says parse guards the null\n- search already-applied: nothing else is stale$/m);
  });
});

// R2, TD6 and TD13 of the facts before a merge.
describe('the repair of a run with the checks on the base', () => {
  const editing = { snapshotCommand: 'snapshot', claimCommand: null, unelevatedSandbox: false };
  const onBaseOutput = { sha256: '9'.repeat(64), bytes: 1 };
  const evidence = { read: (artifact: { readonly sha256: string }) => Buffer.from(artifact.sha256 === onBaseOutput.sha256 ? '3 lint errors on the base\n' : 'output\n'), pathOf: (artifact: { readonly sha256: string }) => `/store/artifacts/${artifact.sha256.slice(0, 4)}` };
  /** A decided fix run with the documentation step, lint failing before the fixes, through its checks after them, where lint and test fail; with the checks on the base unless `compared` is false. */
  const checked = (compared = true): History => {
    const atBaseline = withDocumentationStep(checksPhase(decidedOf(withFixPass(mergeRanked())), 'baseline-checks', { lint: 'failed' }), null);
    const fixed = (compared ? withBaseChecks(atBaseline) : atBaseline).start('fixes').add('fixes.planned', fixPlan).worker(50, 'fixer fixes:c1-1')
      .add('fix.recorded', fixAnswer(worker(50))).add('tree.revised', fixRevision(worker(50))).add('fixes.replanned', noSecondRound).add('worktree.checked', endCheck('fixes'), 2).finish('fixes');
    return checksPhase(documentationAnswered(fixed), 'checks', { lint: 'failed', test: 'failed' });
  };
  /** The same run with build passing on the base and lint as `onBase` records it, at the start of its repair. */
  const repairing = (onBase: (history: History) => History): ReviewState => onBase(ranOnBase(checked().start('base-checks'), 'build', 'passed')).finish('base-checks').start('repair').review();
  const task = (review: ReviewState): string => taskFor(unit('repair', 'repair', 'fixer'), review, { editing, evidence });
  const roles = new Map<string, AssembledRole>(reviewRoles.map((key) => [key, { key, fragments: [], prompt: `You are ${key}.\n`, sha256: 'b'.repeat(64) }]));
  const context = (state: RunState): PhaseContext => ({
    state, worktree: '/w', roles,
    configuration: { ...configuration, roles: reviewRoles.map((role) => ({ role, model: 'opus', effort: 'high' as const, budgetUsd: 8, timeoutMs: 600_000 })) },
    scopeBlock: () => '## Scope', survey: () => noSurveyInputs, commitMessages: () => ({ kind: 'read', messages: [], withTree: false }), evidence,
    newScratch: () => '/scratch/new', snapshotCommand: (into) => `node "/engine/main.mjs" snapshot --finding <index> --into "${into}"`, unelevatedEditors: false, readerScratch: true, withholdShell: true,
    claims: { directoryOf: () => '/scratch/claims/run/round-1', command: () => 'claim', live: () => null, caseInsensitive: () => false },
    documentation: () => ({ patches: [], exclude: [] }),
  });
  /** The invocation of the repair of the run with lint failing on the base too. */
  const comparingRepair = () => invocationFor(unit('repair', 'repair', 'fixer'), context(ranOnBase(ranOnBase(checked().start('base-checks'), 'build', 'passed'), 'lint', 'failed').finish('base-checks').start('repair').fold()));

  it('gives each check that failed before the fixes its run on the base, and no other check, with its output when it failed there', () => {
    const text = task(repairing((history) => ranOnBase(history, 'lint', 'failed', 1, null, { stdout: onBaseOutput })));
    assert.match(text, /^Repair: 2 checks, numbered \[0\] to \[1\]/);
    assert.match(text, /^\[0\] lint: npm run lint\n[\s\S]*? {4}It failed before any fixer edited the tree too[\s\S]*? {4}It exited with code 1 on the base of the change, [^\n]*\n {4}stdout, its last 26 bytes \(the whole is at \/store\/artifacts\/9999\):\n```text\n3 lint errors on the base\n```\n {4}stderr, [\s\S]*?\n\[1\] test: /m);
    assert.match(text, /^\[1\] test: npm run test\n[\s\S]*?\n {4}It passed before any fixer edited the tree\.\n\n/m, 'test passed before the fixes, so it has no run on the base');
    assert.doesNotMatch(text, /^\[\d\] build:/m, 'build ran on the base only to prepare it, and is no check of the repair');
    assert.match(text, / Return `comparisons` once for the whole answer/);
  });

  it('gives a base that passed, one skipped after a failed build there, and one that did not start, with why', () => {
    assert.match(task(repairing((history) => ranOnBase(history, 'lint', 'passed'))), /^ {4}It passes on the base of the change, /m);
    const skipped = ranOnBase(checked().start('base-checks'), 'build', 'failed').add('check.ran', { ...checkRun('base-checks', 'lint', 'skipped'), replaces: null }, 4);
    assert.match(task(skipped.finish('base-checks').start('repair').review()), /^ {4}It did not run on the base of the change, the Base the scope names, so give no entry for it in `comparisons`: the build did not pass on the base$/m);
    assert.match(task(repairing((history) => ranOnBase(history, 'lint', 'not-started'))), /^ {4}It did not start on the base of the change, the Base the scope names, so give no entry for it in `comparisons`: spawn ENOENT$/m);
  });

  it('says nothing of the base or of comparisons in a run configured before the checks on the base', () => {
    const text = task(checked(false).start('repair').review());
    assert.match(text, /^\[0\] lint: npm run lint\n/m);
    assert.doesNotMatch(text, /base of the change|comparisons/);
  });

  it('is answered in the repair\'s own schema, while the fixers of the same run and the repair of an older run keep the fixer\'s', () => {
    assert.equal(comparingRepair().outputSchema, repairOutputSchema);
    assert.equal(invocationFor(unit('repair', 'repair', 'fixer'), context(checked(false).start('repair').fold())).outputSchema, fixerOutputSchema);
    const fixing = withBaseChecks(withDocumentationStep(checksPhase(decidedOf(withFixPass(mergeRanked())), 'baseline-checks'), null)).start('fixes').add('fixes.planned', fixPlan).fold();
    assert.equal(invocationFor(unit('fixes', 'c1-1', 'fixer'), context(fixing)).outputSchema, fixerOutputSchema);
  });

  describe('at the launch', () => {
    let box: LauncherSandbox;
    beforeEach(() => {
      box = new LauncherSandbox();
    });
    afterEach(() => {
      box.close();
    });
    const answer = (comparisons: readonly unknown[] | null): string => JSON.stringify({ ...(fixerAnswer([{ status: 'deferred' }]) as object), ...(comparisons === null ? {} : { comparisons }) });
    const same = { kind: 'lint', reading: 'same', words: 'the same lint errors as on the base' };
    const required = (text: string): string[] => (JSON.parse(text) as { required: string[] }).required;

    it('hands each runtime the schema its invocation gives the repair, and takes an answer with its comparisons and refuses one without', async () => {
      const comparing = { outputSchema: comparingRepair().outputSchema };
      const claude = await box.run(box.claude(comparing), { FAKE_OUTPUT: answer([same]) });
      assert.equal(claude.outcome, 'completed', claude.error ?? '');
      assert.deepEqual((claude.output as { comparisons: unknown }).comparisons, [same]);
      const argv = box.recorded().argv;
      assert.ok(required(argv[argv.indexOf('--json-schema') + 1]!).includes('comparisons'), 'Claude Code gets the schema on its command line');
      const codex = await box.run(box.codex(comparing), { FAKE_OUTPUT: answer([same]) });
      assert.equal(codex.outcome, 'completed', codex.error ?? '');
      assert.ok(required(box.checkpoint.evidence.read(codex.evidence.schema).toString('utf8')).includes('comparisons'), 'Codex gets the schema in the file it is pointed at, which the launcher froze');
      const without = await box.run(box.claude(comparing), { FAKE_OUTPUT: answer(null) });
      assert.equal(without.outcome, 'failed');
      assert.match(without.error ?? '', /does not match the output schema[\s\S]*comparisons/);
      const fixer = await box.run(box.claude({ outputSchema: fixerOutputSchema }), { FAKE_OUTPUT: answer([same]) });
      assert.equal(fixer.outcome, 'failed', 'a fixer\'s schema has no comparisons');
    });

    it('takes the fake worker\'s default answer to the repair\'s task, which compares nothing', async () => {
      const script = join(box.directory, 'script.json');
      writeFileSync(script, '{}');
      const invocation = comparingRepair();
      const receipt = await box.run(box.codex({ prompt: invocation.prompt, outputSchema: invocation.outputSchema }), { FAKE_SCRIPT: script });
      assert.equal(receipt.outcome, 'completed', receipt.error ?? '');
      assert.deepEqual((receipt.output as { comparisons: unknown }).comparisons, []);
    });
  });
});

// R2, R3, R4, R5, TD5 and PD3 of runs on the record.
describe('the verifier of a run with runs on the record', () => {
  const verifierId = '00000000-0000-4000-8000-0000000000aa';
  /** A decided run with the documentation step and the checks on the base, configured at version 9 unless `cited` is false, with its first verification group planned and its verifier launched with `scratch`. */
  const planned = (cited: boolean, scratch: string | null = null): History => {
    const history = found()
      .start('deduplication').worker(20, 'deduplication deduplication:deduplication').add('deduplication.recorded', { phase: 'deduplication', workerId: worker(20), groups: [] }).finish('deduplication')
      .start('verification').add('verification.planned', { phase: 'verification', groups: [{ id: 'g1', candidateIds: ['RIPPLE-1'] }] });
    const base = withBaseChecks(withDocumentationStep(decidedOf(history, null), null));
    return (cited ? withCitedRuns(base) : base).add('worker.launched', { ...launch(verifierId, 'verifier verification:g1'), scratch });
  };
  const roles = new Map<string, AssembledRole>(reviewRoles.map((key) => [key, { key, fragments: [], prompt: `You are ${key}.\n`, sha256: 'b'.repeat(64) }]));
  const context = (state: RunState, readerScratch = true): PhaseContext => ({
    state, worktree: '/w', roles,
    configuration: { ...configuration, roles: reviewRoles.map((role) => ({ role, model: 'opus', effort: 'high' as const, budgetUsd: 8, timeoutMs: 600_000 })) },
    scopeBlock: () => '## Scope', survey: () => noSurveyInputs, commitMessages: () => ({ kind: 'read', messages: [], withTree: false }), evidence: { read: () => Buffer.alloc(0), pathOf: () => '/evidence' },
    newScratch: () => '/scratch/new', snapshotCommand: () => 'snapshot', unelevatedEditors: false, readerScratch, withholdShell: true,
    claims: { directoryOf: () => '/scratch/claims', command: () => 'claim', live: () => null, caseInsensitive: () => false },
    documentation: () => ({ patches: [], exclude: [] }),
  });
  const verifier = unit('verification', 'g1', 'verifier');

  it('answers in its own schema, and asks for the basis and the runs, a probe file where it has a scratch directory and a command where it has none', () => {
    const invocation = invocationFor(verifier, context(planned(true).fold()));
    assert.equal(invocation.outputSchema, verifierOutputSchemaV2);
    assert.match(invocation.prompt, /Give each verdict a `basis`: `ran` when a run of code showed the result, `traced` when you followed the code line by line to it, `read` when the lines alone settle the claim\./);
    assert.match(invocation.prompt, /an answer that cites a run not there is discarded whole and the group is run again\. Name a probe's file in the command that runs it, not through a loop or a variable that builds the name, and copy the cited lines in the order the run printed them, since a run is found only by its probe's name and its lines in that order\. When your rubric has you run a probe, write it as a file in your scratch directory, of at most 64 KiB, run that file, and give its path in `probe`/);
    assert.match(invocationFor(verifier, context(planned(true).fold(), false)).prompt, /When your rubric has you run a probe, run it as a command: you have no scratch directory to write a file in, so give `probe` as null\./);
  });

  it('keeps the schema and the task of a run configured before runs on the record, also when this engine resumes it (TD5)', () => {
    const invocation = invocationFor(verifier, context(planned(false).fold()));
    assert.equal(invocation.outputSchema, outputSchemaOf('verifier'));
    assert.doesNotMatch(invocation.prompt, /basis|`runs`|probe/);
  });

  describe('its answer', () => {
    let root: string;
    let scratch: string;
    let evidence: EvidenceStore;
    beforeEach(() => {
      root = mkdtempSync(join(tmpdir(), 'deep-review-cited-'));
      scratch = join(root, 'scratch');
      mkdirSync(scratch);
      writeFileSync(join(scratch, 'probe-1.mjs'), 'parse(null);\n');
      evidence = new EvidenceStore(join(root, 'artifacts'));
    });
    afterEach(() => rmSync(root, { recursive: true, force: true }));
    const record = (): ShellRun[] => [
      { command: 'ls', output: 'probe-1.mjs\n', exitCode: 0 },
      { command: `node ${join(scratch, 'probe-1.mjs')}`, output: 'Exit code 1\nTypeError: Cannot read properties of null\n', exitCode: 1 },
    ];
    const cited = (change: Record<string, unknown> = {}): Record<string, unknown> => ({ command: 'node probe-1.mjs', printed: ['TypeError: Cannot read properties of null'], probe: 'probe-1.mjs', ...change });
    const answer = (runs: readonly unknown[], basis = 'ran'): unknown => ({ verdicts: [{ index: 0, verdict: 'CONFIRMED', evidence: 'the probe threw', basis, runs }] });
    const events = (output: unknown, history: History, runs: readonly ShellRun[] | null = record()): NewEvent[] =>
      contributionOf(verifier, receipt(output, { runs }), { state: history.fold(), worktree: '/w', evidence, match: () => false, claims: null, survey: () => noSurveyInputs, claimsLost: false, log: () => {} });

    it('records a verdict whose cited run is in its record at version 2, with the run\'s place, its exit code and its probe frozen, which the fold takes', () => {
      const history = planned(true, scratch);
      const [event] = events(answer([cited()]), history);
      assert.equal(event?.kind, 'verdicts.recorded');
      assert.equal(event?.version, 2);
      const run = (event!.payload as { verdicts: { runs: Record<string, unknown>[] }[] }).verdicts[0]!.runs[0]!;
      assert.deepEqual({ ...run, probe: null }, { command: 'node probe-1.mjs', printed: ['TypeError: Cannot read properties of null'], probe: null, at: 2, exitCode: 1 });
      const probe = run.probe as { blob: { sha256: string; bytes: number }; name: string };
      assert.equal(probe.name, 'probe-1.mjs');
      assert.equal(evidence.read(probe.blob).toString('utf8'), 'parse(null);\n');
      const verdict = history.add('worker.finished', finish(verifierId)).add(event!.kind, event!.payload, event!.version).review().candidates['RIPPLE-1']!.verdict;
      assert.equal(verdict?.basis, 'ran');
      assert.deepEqual(verdict?.runs.map((entry) => [entry.at, entry.exitCode, entry.probe?.name]), [[2, 1, 'probe-1.mjs']]);
    });

    it('records a verdict that rests on no run with its basis and no run', () => {
      const [event] = events(answer([], 'read'), planned(true, scratch));
      assert.deepEqual((event!.payload as { verdicts: unknown[] }).verdicts, [{ id: 'RIPPLE-1', verdict: 'CONFIRMED', evidence: 'the probe threw', basis: 'read', runs: [] }]);
    });

    it('fails the attempt of an answer that cites a run its record does not hold, naming the run, and freezes nothing for it (PD3)', () => {
      const missing = events(answer([cited(), cited({ printed: ['TypeError: Cannot read properties of undefined'] })]), planned(true, scratch));
      assert.deepEqual(missing.map((event) => event.kind), ['attempt.failed']);
      assert.match((missing[0]!.payload as { reason: string }).reason, /^structural check: The verdict for index 0 cites a run that the record of its shell runs does not hold: node probe-1\.mjs$/);
      assert.equal(readdirSync(join(root, 'artifacts')).length, 0, 'no probe is frozen for an answer refused for a missing run');
      assert.deepEqual(events(answer([cited()]), planned(true, scratch), null).map((event) => event.kind), ['attempt.failed'], 'a worker with no record holds no run');
    });

    it('fails the attempt of an answer whose probe cannot be frozen: outside the scratch directory, or of a worker with none', () => {
      writeFileSync(join(root, 'probe-1.mjs'), 'outside\n');
      const outside = events(answer([cited({ probe: '../probe-1.mjs' })]), planned(true, scratch));
      assert.match((outside[0]!.payload as { reason: string }).reason, /^structural check: The verdict for index 0 cites a probe the engine cannot freeze: the probe \.\.\/probe-1\.mjs is outside the scratch directory/);
      const none = events(answer([cited()]), planned(true, null));
      assert.match((none[0]!.payload as { reason: string }).reason, /the worker had no scratch directory$/);
    });

    it('fails the attempt of an answer whose basis and runs disagree, or that cites a blank line', () => {
      const reasons = [answer([], 'ran'), answer([cited()], 'traced'), answer([cited({ printed: ['  '] })])].map((output) => (events(output, planned(true, scratch))[0]!.payload as { reason: string }).reason);
      assert.deepEqual(reasons, [
        'structural check: The verdict for index 0 rests on a run and cites none',
        'structural check: The verdict for index 0 is traced and cites a run, which only a verdict that rests on a run does',
        'structural check: The verdict for index 0 cites a blank line of what a run printed',
      ]);
    });

    it('records a version 1 verdict for a run configured before runs on the record, whatever runs its record holds', () => {
      const [event] = events({ verdicts: [{ index: 0, verdict: 'REFUTED', evidence: 'e' }] }, planned(false, scratch));
      assert.equal(event?.version, 1);
      assert.deepEqual((event!.payload as { verdicts: unknown[] }).verdicts, [{ id: 'RIPPLE-1', verdict: 'REFUTED', evidence: 'e' }]);
    });
  });

  it('tells the next verifier of a group what the engine refused an earlier answer for, in both verification phases, and nothing of another failure or after a resume', () => {
    const refusal = 'The verdict for index 0 is traced and cites a run, which only a verdict that rests on a run does';
    const heading = '### What failed in the earlier answer';
    const failure = (n: number, reason: string, phase = 'verification', key = 'g1'): Record<string, unknown> => ({ phase, key, workerId: worker(n), reason });
    const taskIn = (history: History): string => taskFor(verifier, history.review(), { readerScratch: true });

    const history = planned(true);
    const first = taskIn(history);
    assert.ok(!first.includes(heading));
    // On a history of its own: a group gets two attempts, so after a timeout and a refusal no verifier is launched.
    const timedOut = planned(true).add('attempt.failed', failure(41, 'timeout: The worker ran past its timeout'));
    assert.equal(taskIn(timedOut), first, 'a failure no structural check made is not the answer\'s to change');
    history.add('attempt.failed', failure(42, `structural check: ${refusal}`));
    const second = taskIn(history);
    assert.ok(second.startsWith(`${first}\n\n${heading}\n`), second);
    assert.ok(second.endsWith(`\n- ${refusal}`), second);
    history.finish('verification', 'blocked', 1, { code: 'worker-failed', detail: 'stopped', action: 'resume' }).start('verification', 2);
    assert.equal(taskIn(history), first, 'a resume gives the group fresh attempts');

    // The two phases number their groups from g1 each, so a refusal reaches only the group of its own phase.
    const sweeping = verified()
      .start('sweep').worker(30, 'sweep sweep:sweep').add('candidates.recorded', { phase: 'sweep', key: 'sweep', workerId: worker(30), candidates: [candidate('SWEEP-1', 'SCAN')], leads: null }).finish('sweep')
      .start('sweep-deduplication').worker(31, 'deduplication sweep-deduplication:sweep-deduplication').add('deduplication.recorded', { phase: 'sweep-deduplication', workerId: worker(31), groups: [] }).finish('sweep-deduplication')
      .start('sweep-verification').add('verification.planned', { phase: 'sweep-verification', groups: [{ id: 'g1', candidateIds: ['SWEEP-1'] }] })
      .add('attempt.failed', failure(43, 'structural check: No verdict for index 0 of the 1 candidates in the group', 'sweep-verification'));
    assert.match(taskFor(unit('sweep-verification', 'g1', 'verifier'), sweeping.review()), /\n- No verdict for index 0 of the 1 candidates in the group$/, 'also in a run configured before runs on the record');
    assert.ok(!taskFor(verifier, sweeping.review()).includes(heading));
  });

  // R7, R9, TD1 of the review that reads as a report.
  describe('in a run whose review reads as a report', () => {
    /** The same planned run, of a pull request configured at version 11. */
    const reporting = (): History => withReportForm(withPullRequest(planned(true)));
    const unconfirmed = { kind: 'fact', text: 'whether a caller outside the change passes null is not settled here' };
    const noted = (verdict: string, notes: Record<string, unknown>): unknown => ({ verdicts: [{ index: 0, verdict, evidence: 'line 4 reads the value. Not CONFIRMED: one caller.', basis: 'read', runs: [], ...notes }] });
    const events = (output: unknown, history: History): NewEvent[] =>
      contributionOf(verifier, receipt(output, { runs: [] }), { state: history.fold(), worktree: '/w', evidence: { put: () => { throw new Error('no probe is frozen'); }, read: () => Buffer.alloc(0), pathOf: () => '/evidence' } as unknown as EvidenceStore, match: () => false, claims: null, survey: () => noSurveyInputs, claimsLost: false, log: () => {} });
    const reasonOf = (output: unknown): string => {
      const [event] = events(output, reporting());
      assert.equal(event?.kind, 'attempt.failed', JSON.stringify(event));
      return (event!.payload as { reason: string }).reason;
    };

    it('answers in the schema with the two notes, and its task asks for them and says what refuses an answer', () => {
      const invocation = invocationFor(verifier, context(reporting().fold()));
      assert.equal(invocation.outputSchema, verifierOutputSchemaV3);
      assert.match(invocation.prompt, /Give each verdict `unconfirmed` and `authorChoice`\. A PLAUSIBLE verdict gives in `unconfirmed` what keeps it from CONFIRMED/);
      assert.match(invocation.prompt, /An answer that gives a PLAUSIBLE verdict no `unconfirmed`, or another verdict one, is discarded whole and the group is run again\./);
      const older = invocationFor(verifier, context(withPullRequest(planned(true)).fold()));
      assert.equal(older.outputSchema, verifierOutputSchemaV2, 'a run of a pull request configured at version 10 keeps its schema, also when this engine resumes it');
      assert.doesNotMatch(older.prompt, /authorChoice/);
    });

    it('records each verdict at version 3 with its notes, which the fold takes', () => {
      const output = noted('PLAUSIBLE', { unconfirmed, authorChoice: 'return null, or throw a named error' });
      const [event] = events(output, reporting());
      assert.deepEqual([event?.kind, event?.version], ['verdicts.recorded', 3]);
      assert.deepEqual((event!.payload as { verdicts: unknown[] }).verdicts, [{ id: 'RIPPLE-1', verdict: 'PLAUSIBLE', evidence: 'line 4 reads the value. Not CONFIRMED: one caller.', basis: 'read', runs: [], unconfirmed, authorChoice: 'return null, or throw a named error' }]);
      const verdict = reporting().add('worker.finished', finish(verifierId)).add(event!.kind, event!.payload, event!.version).review().candidates['RIPPLE-1']!.verdict;
      assert.deepEqual([verdict?.unconfirmed, verdict?.authorChoice], [unconfirmed, 'return null, or throw a named error']);
      const [confirmed] = events(noted('CONFIRMED', { unconfirmed: null, authorChoice: null }), reporting());
      assert.deepEqual((confirmed!.payload as { verdicts: { unconfirmed: unknown; authorChoice: unknown }[] }).verdicts.map((entry) => [entry.unconfirmed, entry.authorChoice]), [[null, null]]);
    });

    it('fails the attempt of a PLAUSIBLE verdict that says nothing of what keeps it from CONFIRMED, of another verdict that does, and of a blank note', () => {
      assert.equal(reasonOf(noted('PLAUSIBLE', { unconfirmed: null, authorChoice: null })), 'structural check: The verdict for index 0 is PLAUSIBLE and gives no unconfirmed, the fact not settled or the choice that keeps it from CONFIRMED');
      assert.equal(reasonOf(noted('CONFIRMED', { unconfirmed, authorChoice: null })), 'structural check: The verdict for index 0 is CONFIRMED and gives unconfirmed, which only a PLAUSIBLE verdict does');
      assert.equal(reasonOf(noted('REFUTED', { unconfirmed: { kind: 'choice', text: 'which caller' }, authorChoice: null })), 'structural check: The verdict for index 0 is REFUTED and gives unconfirmed, which only a PLAUSIBLE verdict does');
      assert.equal(reasonOf(noted('PLAUSIBLE', { unconfirmed: { kind: 'fact', text: '   ' }, authorChoice: null })), 'structural check: The verdict for index 0 gives a blank unconfirmed');
      assert.equal(reasonOf(noted('CONFIRMED', { unconfirmed: null, authorChoice: ' ' })), 'structural check: The verdict for index 0 gives a blank authorChoice; give null when the code leaves the author no choice');
    });
  });
});
