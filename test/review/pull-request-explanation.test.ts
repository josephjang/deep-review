import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import type { CarriedEntry } from '../../src/checkpoint/events.ts';
import type { RunState } from '../../src/checkpoint/fold.ts';
import { recordedMinorOf } from '../../src/checkpoint/publish-fold.ts';
import { repositoryConfigPath } from '../../src/config/files.ts';
import { dedicatedFlagValues } from '../../src/config/flags.ts';
import { flagLayerOf, parseSetFlag } from '../../src/config/resolve.ts';
import { configurationSource, type ConfigurationSource } from '../../src/config/source.ts';
import type { Gh } from '../../src/github/gh.ts';
import { recordedAnswerOf } from '../../src/review/explanation.ts';
import { resolvePullRequestScope, type ScopeSource } from '../../src/review/controller.ts';
import { fakeGhWith, type FakeGhStep } from '../helpers/fake-gh.ts';
import { assertWriterReads, assessorAnswer, deciderAnswer, writerAnswer, type Script } from '../helpers/fake-runtime.ts';
import { reviewScript } from '../helpers/fix-pass-fixture.ts';
import { fakeClaude, type Recorded } from '../helpers/launcher.ts';
import { commitAll, git, write } from '../helpers/repository.ts';
import { captureScope } from '../../src/scope/capture.ts';
import { reportText, ReviewSandbox, sandboxConcurrency, scopeSource, withoutResponses } from '../helpers/review-sandbox.ts';

/** A file as GitHub lists it for a pull request. */
interface ListedFile {
  readonly filename: string;
  readonly status: string;
  readonly patch?: string;
}

/** The files GitHub lists for the sandbox's own change: one modified, one added, one removed. */
const sandboxFiles: readonly ListedFile[] = [
  { filename: 'src/a.ts', status: 'modified', patch: '@@ -1,3 +1,7 @@' },
  { filename: 'src/b.ts', status: 'added', patch: '@@ -0,0 +1 @@' },
  { filename: 'src/gone.ts', status: 'removed', patch: '@@ -1 +0,0 @@' },
];

/** What `gh` answers for pull request #42 of the sandbox, whose change is the last commit, with `files` as GitHub lists them. */
function pullRequestSteps(box: ReviewSandbox, files: readonly ListedFile[] = sandboxFiles): FakeGhStep[] {
  const head = git(box.repo, 'rev-parse', 'HEAD');
  const baseHead = 'd'.repeat(40);
  return [
    { endpoint: 'repos/{owner}/{repo}/pulls/42', pages: [{ body: { html_url: 'https://github.com/acme/widgets/pull/42', number: 42, state: 'open', merged: false, head: { sha: head }, base: { ref: 'main' }, changed_files: files.length, title: 'Parse with a guard', body: 'Why the parser needs a guard.', user: { login: 'octo-author' } } }] },
    { endpoint: 'repos/acme/widgets/git/ref/heads/main', pages: [{ body: { object: { sha: baseHead } } }] },
    { endpoint: `repos/acme/widgets/compare/${baseHead}...${head}`, pages: [{ body: { merge_base_commit: { sha: git(box.repo, 'rev-parse', 'HEAD~1') } } }] },
    { endpoint: 'repos/acme/widgets/pulls/42/files?per_page=100', pages: [{ body: files }] },
  ];
}

/** The scope of `review --pr 42`, read through `gh`. */
const pullRequestSource = (box: ReviewSandbox, gh: Gh): ScopeSource => ({
  named: true,
  pullRequest: true,
  choice: () => ({ mode: 'pull-request', request: { pullRequest: { number: 42, repository: null }, paths: [] } }),
  request: () => resolvePullRequestScope(box.repo, { pullRequest: { number: 42, repository: null }, paths: [] }, gh),
});

/** A sandbox scripted with `script` whose `gh` answers for pull request #42 of its last commit, listed as `files`. */
function pullRequestSandbox(t: TestContext, script: Script, files?: readonly ListedFile[], prepare: (box: ReviewSandbox) => void = () => {}): { box: ReviewSandbox; scope: ScopeSource } {
  const box = ReviewSandbox.forTest(t, script);
  prepare(box);
  const { gh } = fakeGhWith(t, pullRequestSteps(box, files));
  return { box, scope: pullRequestSource(box, gh) };
}

/** The files and flags of one invocation, as the command line builds them, the fake runtime's argument a flag as --executable-arg is; a file given is written, and one not given is left as it is. */
interface SourceOptions {
  readonly operator?: string;
  readonly clone?: string;
  readonly sets?: readonly string[];
  readonly fix?: boolean;
}

function sourceFor(box: ReviewSandbox, options: SourceOptions = {}): ConfigurationSource {
  const directory = join(box.directory, 'config');
  mkdirSync(directory, { recursive: true });
  const file = (name: string, text: string | undefined): string => {
    const path = join(directory, name);
    if (text !== undefined) writeFileSync(path, text);
    return path;
  };
  const flags = flagLayerOf([...dedicatedFlagValues({ runtime: 'claude', policy: {}, checks: options.fix === true ? ReviewSandbox.checkFlags() : null, executableArgs: [fakeClaude] }), ...(options.sets ?? []).map(parseSetFlag)]);
  return configurationSource({ worktree: box.repo, locations: { operator: file('operator.toml', options.operator), clone: file('clone.toml', options.clone), invocation: null }, repositoryConfig: true, flags });
}

/** The repository's file committed as the base of a pull request whose change adds src/c.ts. */
function repositoryFileAtBase(text: string): (box: ReviewSandbox) => void {
  return (box) => {
    write(box.repo, repositoryConfigPath, text);
    commitAll(box.repo, 'the policy');
    write(box.repo, 'src/c.ts', 'export const c = 1;\n');
    commitAll(box.repo, 'the change under review');
  };
}

/** What GitHub lists for the change `repositoryFileAtBase` makes. */
const addedC: readonly ListedFile[] = [{ filename: 'src/c.ts', status: 'added', patch: '@@ -0,0 +1 @@' }];

/** The run's events as kind and version. */
const kindsOf = (box: ReviewSandbox): { kind: string; version: number; payload: Record<string, unknown> }[] =>
  box.checkpoint.ledger.events(box.run().id).map((event) => ({ kind: event.kind, version: event.version, payload: JSON.parse(event.payload) as Record<string, unknown> }));

/** The settings the run recorded at its configuration. */
const recordedSettings = (box: ReviewSandbox): { values: Record<string, unknown>; layers: Record<string, string> } => kindsOf(box).find((event) => event.kind === 'review.configured')!.payload.settings as never;

/** The writer's explanation of SCAN-1, which cites the head's src/a.ts. */
const scanOneExplained = {
  title: 'parse() reads the length of a null text',
  problem: 'A caller that passes null meets a crash.',
  cases: [{ sentence: 'other() passes null to parse(), which reads its length.', lines: { side: 'head', path: 'src/a.ts', from: 1, to: 3 } }],
  diagram: null,
  decision: 'deep-review would guard the null before parse() reads it.',
};

// R18, R19, TD8 of the review on the pull request.
describe('the explanation of a read-only run of a pull request', { timeout: 600_000, concurrency: sandboxConcurrency }, () => {
  it('records review.configured@28 with the fourteenth record of the settings, plans explanation right after decision, launches the writer without a shell with the commit messages and records its answer at version 5', async (t) => {
    const { box, scope } = pullRequestSandbox(t, { ...reviewScript, writer: { output: writerAnswer(['SCAN-1', 'SCAN-2'], { 'SCAN-1': scanOneExplained }) }, assessor: { output: assessorAnswer(['src/a.ts'], { grade: 'medium', worstCase: 'high', unconfirmed: [{ fact: 'Who calls parse() from outside.', looked: 'the repository', effect: 'It would be high.' }], publicInterface: { holds: true, what: 'parse() is exported.', files: ['src/a.ts'] } }) } });
    const recordFile = join(box.directory, 'writer.json');
    reportText(await box.review('claude', { scope }, { FAKE_RECORD: recordFile, FAKE_RECORD_ROLE: 'writer' }));
    const events = kindsOf(box);
    const configured = events.find((event) => event.kind === 'review.configured')!;
    assert.equal(configured.version, 28, 'the version of a run of a pull request that records the policy of its review, the responses, the settings of the minor findings, the owner list and the form of the review, and has the valuer');
    const settings = recordedSettings(box);
    assert.deepEqual([settings.values['review.language'], settings.values['review.approval'], settings.values['github.executable'], settings.values['github.args']], ['en', 'never', 'gh', []]);
    assert.deepEqual([settings.layers['review.language'], settings.layers['review.approval'], settings.layers['github.executable'], settings.layers['github.args']], ['default', 'default', 'default', 'default']);
    const responses = ['findings.existing.critical', 'findings.existing.major', 'findings.existing.minor'];
    assert.deepEqual(responses.map((name) => [settings.values[name as never], settings.layers[name as never]]), responses.map(() => ['act', 'default']), 'the 3 settings of the response (R10 of what a review asks)');
    const minor = ['publish.minor.all', 'publish.minor.fix', 'publish.minor.ask'];
    assert.deepEqual(minor.map((name) => [settings.values[name as never], settings.layers[name as never]]), [[null, 'default'], ['individual', 'default'], ['individual', 'default']], 'the 3 settings of the minor findings (R1 of the minor findings in the posted review)');
    assert.deepEqual([settings.values['publish.form'], settings.layers['publish.form']], ['report', 'default'], 'the form of the review (R1 of the review that gives requests)');
    // The phases started in order, explanation right after decision.
    const started = events.filter((event) => event.kind === 'phase.started').map((event) => [event.payload.phase, event.version]);
    const decision = started.findIndex(([phase]) => phase === 'decision');
    assert.deepEqual(started.slice(decision, decision + 2).map(([phase]) => phase), ['decision', 'explanation']);
    assert.equal(started[decision + 1]![1], 8, 'phase.started@8, the first version that names the phase');
    // The writer's answer is the one recorded, with SCAN-2 marked unexplained and nothing dropped, in the fifth form.
    const recorded = events.find((event) => event.kind === 'explanation.recorded')!;
    assert.equal(recorded.version, 5);
    const state = box.run();
    const writer = Object.values(state.workers).find((worker) => worker.launch.label === 'writer explanation:explanation')!;
    assert.deepEqual([recorded.payload.workerId, recorded.payload.dropped, recorded.payload.unexplained], [writer.launch.workerId, [], ['SCAN-2']]);
    const answer = recordedAnswerOf(state.explanation!, box.checkpoint.evidence, state.review!)!;
    assert.deepEqual(answer.findings.map((finding) => [finding.id, finding.unexplained]), [['SCAN-1', false], ['SCAN-2', true]]);
    assert.deepEqual([answer.summary, answer.notExamined], ['fake: the pull request needs what its findings ask before a merge.', 'fake: what the review did not examine, and where to look.'], 'the summary and what the review did not examine are the writer\'s');
    const explained = answer.findings[0];
    assert.ok(explained !== undefined && !explained.unexplained);
    assert.deepEqual([explained.checked, explained.action, explained.fix?.text], ['fake: the verifier read the lines of SCAN-1.', 'fake: act on SCAN-1 as decided.', 'fake: what the fix of SCAN-1 changes.'], 'the finding carries its action and its fix');
    assert.ok(answer.areas !== null && answer.areas !== undefined && answer.refuted !== null && answer.refuted !== undefined, 'the areas and the refuted lines are kept');
    assert.deepEqual([answer.core?.title, answer.conditions?.map((entry) => entry.condition)], ['fake: what the change is', ['public-interface']], 'the core is kept, and the condition the assessor judged to hold is explained');
    assert.deepEqual(answer.risk, { text: 'fake: what is at stake in the change, and why.', unconfirmed: ['fake: fact 1 in plain words.'] }, 'and what is at stake (R11 of the risk of a change)');
    // Each verifier gave its notes, recorded at verdicts.recorded@3.
    assert.ok(events.filter((event) => event.kind === 'verdicts.recorded').every((event) => event.version === 3));
    assert.ok(Object.values(state.review!.candidates).every((candidate) => candidate.verdict === null || (candidate.verdict.verdict === 'PLAUSIBLE') === (candidate.verdict.unconfirmed !== null)));
    // The report counts the phase among the statistics, at report.written@8.
    assert.equal(events.find((event) => event.kind === 'report.written')!.version, 8);
    assert.ok((events.find((event) => event.kind === 'report.written')!.payload.statistics as { phases: { phase: string }[] }).phases.some((row) => row.phase === 'explanation'));
    // On Claude Code the writer reads files and runs no shell, and its prompt holds neither the title nor the body of the pull request (PD8).
    const seen = JSON.parse(readFileSync(recordFile, 'utf8')) as Recorded;
    assert.equal(seen.argv[seen.argv.indexOf('--tools') + 1], 'Read,Glob,Grep');
    assertWriterReads(seen.stdin);
    assert.doesNotMatch(seen.stdin, /Parse with a guard|Why the parser needs a guard/);
    // It is given the commit messages of the change, as the triage is (TD7 of the core of the change on the pull request).
    assert.match(seen.stdin, /^### The commit messages of the change$/m);
    assert.match(seen.stdin, /^The subjects of the \d+ commits? of the change, oldest first:$/m);
    assert.match(seen.stdin, /^The assessor judged this condition to hold\. Give one entry of `conditions` for each, by its name, and for no other:$/m);
    assert.match(seen.stdin, /^- `public-interface`, a change to a public interface: /m);
    assert.ok(box.logs.some((line) => line.startsWith(`run ${state.id}: configured for `) && line.endsWith('; it explains its review in en, its writer answering at version 5')), box.logs.join('\n'));
  });

  it('records each of the 4 values of review.approval at review.configured@28, from the operator\'s file or a --set (R1 of a policy that approves with any worst case)', async (t) => {
    for (const [index, value] of (['never', 'clean', 'minor-ok', 'minor-ok-any-worst-case'] as const).entries()) {
      const { box, scope } = pullRequestSandbox(t, { triage: { exit: 2 } });
      const configuration = index % 2 === 0 ? sourceFor(box, { operator: `schema = 1\nreview.approval = "${value}"\n` }) : sourceFor(box, { sets: [`review.approval="${value}"`] });
      await box.review('claude', { scope, configuration });
      const configured = kindsOf(box).find((event) => event.kind === 'review.configured')!;
      assert.equal(configured.version, 28, value);
      const settings = recordedSettings(box);
      assert.deepEqual([settings.values['review.approval'], settings.layers['review.approval']], [value, index % 2 === 0 ? 'operator' : 'flag'], value);
      assert.equal(box.run().review!.worstCaseLimits, true, value);
    }
  });

  it('records each pair of values of the 2 settings of the minor findings at review.configured@28 with their layers, which recordedMinorOf reads (R1, R16 of the minor findings in the posted review)', async (t) => {
    const values = ['individual', 'listed', 'counted'] as const;
    for (const [index, [fix, ask]] of values.flatMap((first) => values.map((second) => [first, second] as const)).entries()) {
      const { box, scope } = pullRequestSandbox(t, { triage: { exit: 2 } });
      const configuration = index % 2 === 0 ? sourceFor(box, { operator: `schema = 1\n[publish.minor]\nfix = "${fix}"\nask = "${ask}"\n` }) : sourceFor(box, { sets: [`publish.minor.fix="${fix}"`, `publish.minor.ask="${ask}"`] });
      await box.review('claude', { scope, configuration });
      assert.equal(kindsOf(box).find((event) => event.kind === 'review.configured')!.version, 28, `${fix} ${ask}`);
      const layer = index % 2 === 0 ? 'operator' : 'flag';
      assert.deepEqual(recordedMinorOf(box.run().review!), { fix: { value: fix, layer, general: false }, ask: { value: ask, layer, general: false } }, `${fix} ${ask}`);
    }
    // The general setting alone gives each of the 2 settings its value and its layer, and the record holds the 3 names.
    const { box, scope } = pullRequestSandbox(t, { triage: { exit: 2 } });
    await box.review('claude', { scope, configuration: sourceFor(box, { sets: ['publish.minor.all="listed"'] }) });
    const settings = recordedSettings(box);
    assert.deepEqual(['publish.minor.all', 'publish.minor.fix', 'publish.minor.ask'].map((name) => [settings.values[name], settings.layers[name]]), [['listed', 'flag'], ['listed', 'flag'], ['listed', 'flag']]);
    assert.deepEqual(recordedMinorOf(box.run().review!), { fix: { value: 'listed', layer: 'flag', general: true }, ask: { value: 'listed', layer: 'flag', general: true } });
  });

  it('neither records version 28 nor plans the explanation for a --branch run, and records both for a run of a pull request with --fix, which it configures read-only (R1 of the review of a fix run)', async (t) => {
    const branch = ReviewSandbox.forTest(t, { triage: { exit: 2 } });
    await branch.review('claude', { scope: scopeSource(() => ({ range: { from: 'HEAD~1', to: 'HEAD', mergeBase: true }, paths: [] })) });
    assert.equal(kindsOf(branch).find((event) => event.kind === 'review.configured')!.version, 25);
    assert.equal(branch.run().review!.phases.explanation.status, 'skipped');
    assert.equal('review.language' in recordedSettings(branch).values, false);
    assert.equal('review.approval' in recordedSettings(branch).values, false);
    assert.deepEqual(['publish.minor.all', 'publish.minor.fix', 'publish.minor.ask'].filter((name) => name in recordedSettings(branch).values || name in recordedSettings(branch).layers), [], 'a run with no pull request records no setting of the minor findings (R1 of the minor findings in the posted review)');
    assert.equal('publish.form' in recordedSettings(branch).values || 'publish.form' in recordedSettings(branch).layers, false, 'nor a form of the review (TD1 of the review that gives requests)');
    const fixing = pullRequestSandbox(t, { triage: { exit: 2 } });
    await fixing.box.review('claude', { scope: fixing.scope, configuration: sourceFor(fixing.box, { fix: true }), fix: ReviewSandbox.checkFlags() });
    const configured = kindsOf(fixing.box).find((event) => event.kind === 'review.configured')!;
    assert.deepEqual([configured.version, (configured.payload as { fix: boolean }).fix], [28, false]);
    assert.equal(fixing.box.run().review!.phases.explanation.status, 'pending');
    assert.equal(recordedSettings(fixing.box).values['review.language'], 'en');
  });

  it('records each part dropped and writes the report when the writer fails twice', async (t) => {
    const { box, scope } = pullRequestSandbox(t, { ...reviewScript, writer: { exit: 1 } });
    reportText(await box.review('claude', { scope }));
    const recorded = kindsOf(box).find((event) => event.kind === 'explanation.recorded')!.payload as { workerId: string | null; answer: unknown; dropped: { part: string; finding?: string; failures: string[] }[] };
    assert.equal(recorded.workerId, null);
    assert.equal(recorded.answer, null, 'no answer passed any part');
    assert.deepEqual(recorded.dropped.map((part) => part.finding ?? part.part), ['conclusion', 'areas', 'core', 'conditions', 'SCAN-1', 'SCAN-2', 'left', 'refuted', 'not-examined', 'risk']);
    assert.ok(recorded.dropped.every((part) => part.failures.some((failure) => /exited with code 1|exit code 1|exit 1/.test(failure))), JSON.stringify(recorded.dropped));
    assert.equal(box.run().review!.phases.explanation.status, 'degraded');
    assert.ok(box.logs.some((line) => line.startsWith('phase explanation: 10 parts of the explanation dropped: ')), box.logs.join('\n'));
    assert.notEqual(box.run().review!.report, null, 'the run wrote its report');
  });

  it('blocks when the writer on the fake Codex meets a 429, and the same command records the explanation with no part dropped (R2, R3 of the limits of Codex)', async (t) => {
    const limit = 'exceeded retry limit, last status: 429 Too Many Requests';
    const { box, scope } = pullRequestSandbox(t, { ...reviewScript, writer: [{ limit }, { output: writerAnswer(['SCAN-1', 'SCAN-2'], { 'SCAN-1': scanOneExplained }) }] });
    const blocked = await box.review('codex', { scope, platform: 'linux' });
    assert.equal(blocked.kind, 'blocked');
    const blocker = blocked.kind === 'blocked' ? blocked.blocker : null;
    assert.deepEqual([blocker?.phase, blocker?.code, blocker?.detail], ['explanation', 'worker-failed', `the writer worker for explanation:explanation stopped at a limit of the provider: 1 attempt did not complete: failed: Codex reported a rate limit of the provider: ${limit}`]);
    assert.equal(kindsOf(box).filter((event) => event.kind === 'explanation.recorded').length, 0, 'the writer is not given up');
    assert.equal(box.run().review!.report, null, 'the run blocked before its report');
    reportText(await box.review('codex', { scope, platform: 'linux' }));
    const recorded = kindsOf(box).find((event) => event.kind === 'explanation.recorded')!.payload as { workerId: string | null; dropped: unknown[] };
    assert.notEqual(recorded.workerId, null);
    assert.deepEqual(recorded.dropped, [], 'no part dropped');
    assert.deepEqual(box.run().review!.phases.explanation, { status: 'completed', attempt: 2 });
  });

  it('records each part dropped and writes the report when the run meets its budget before the writer', async (t) => {
    const { box, scope } = pullRequestSandbox(t, { ...reviewScript, decider: { output: deciderAnswer([{}, {}, { decision: 'leave' }]), costUsd: 5 } });
    reportText(await box.review('claude', { scope, flags: { budgetUsd: 5 } }));
    const state = box.run();
    assert.equal(Object.values(state.workers).some((worker) => worker.launch.label === 'writer explanation:explanation'), false, 'no writer launched');
    const recorded = kindsOf(box).find((event) => event.kind === 'explanation.recorded')!.payload as { dropped: { part: string; finding?: string; failures: string[] }[] };
    assert.deepEqual(recorded.dropped.map((part) => part.finding ?? part.part), ['conclusion', 'areas', 'core', 'conditions', 'SCAN-1', 'SCAN-2', 'left', 'refuted', 'not-examined', 'risk']);
    assert.ok(recorded.dropped.every((part) => part.failures.some((failure) => failure.includes('budget'))), JSON.stringify(recorded.dropped));
  });
});

// R20, PD12 of the review on the pull request.
describe('the language of the review', { timeout: 600_000, concurrency: sandboxConcurrency }, () => {
  /** The language a read-only run of a pull request recorded under these files and flags, with its layer, the run blocked at its triage. */
  async function recordedLanguage(t: TestContext, repository: string, options: SourceOptions): Promise<[unknown, string | undefined]> {
    const { box, scope } = pullRequestSandbox(t, { triage: { exit: 2 } }, addedC, repositoryFileAtBase(repository));
    const outcome = await box.review('claude', { scope, configuration: sourceFor(box, options) });
    assert.equal(outcome.kind, 'blocked', JSON.stringify(outcome));
    const settings = recordedSettings(box);
    return [settings.values['review.language'], settings.layers['review.language']];
  }

  it('takes the repository\'s file over the operator\'s, and the clone\'s file and --set over both', async (t) => {
    const repository = 'schema = 1\nreview.language = "ja"\n';
    assert.deepEqual(await recordedLanguage(t, 'schema = 1\n', { operator: 'schema = 1\nreview.language = "ko"\n' }), ['ko', 'operator'], 'the operator\'s file decides where the repository\'s sets none');
    assert.deepEqual(await recordedLanguage(t, repository, { operator: 'schema = 1\nreview.language = "ko"\n' }), ['ja', 'repository']);
    assert.deepEqual(await recordedLanguage(t, repository, { operator: 'schema = 1\nreview.language = "ko"\n', clone: 'schema = 1\nreview.language = "fr"\n' }), ['fr', 'clone']);
    assert.deepEqual(await recordedLanguage(t, repository, { clone: 'schema = 1\nreview.language = "fr"\n', sets: ['review.language="de"'] }), ['de', 'flag']);
  });

  it('records the language before the first worker, and a resume writes in it after the operator\'s file changes', async (t) => {
    const { box, scope } = pullRequestSandbox(t, { triage: { exit: 2 } });
    const first = await box.review('claude', { scope, configuration: sourceFor(box, { operator: 'schema = 1\nreview.language = "ko"\n' }) });
    assert.equal(first.kind, 'blocked', JSON.stringify(first));
    const kinds = kindsOf(box).map((event) => event.kind);
    assert.ok(kinds.indexOf('review.configured') < kinds.indexOf('worker.launched'), kinds.join(', '));
    assert.equal(recordedSettings(box).values['review.language'], 'ko');
    assert.ok(box.logs.some((line) => line.startsWith(`run ${box.run().id}: configured for `) && line.endsWith('; it explains its review in ko, its writer answering at version 5')), box.logs.join('\n'));
    box.script({});
    reportText(await box.review('claude', { scope, configuration: sourceFor(box, { operator: 'schema = 1\nreview.language = "ja"\n' }) }));
    const state = box.run();
    assert.match(box.promptOf(state, 'writer explanation:explanation'), /^Write every text of your answer in the language `ko` \(Korean\)\.$/m);
    assert.ok(box.logs.includes(`run ${state.id}: review.language is now "ja" from the operator's file, which is not applied; the run keeps "ko" from the operator's file`), box.logs.join('\n'));
  });
});

// R22 to R24 and R29 of what a review asks.
describe('the earlier judgments of a pull request in its later run', { timeout: 600_000, concurrency: sandboxConcurrency }, () => {
  const writer = { output: writerAnswer(['SCAN-1', 'SCAN-2']) };
  /** The run of `box` whose id is not `except`, folded. */
  const otherRun = (box: ReviewSandbox, except: string): RunState => box.checkpoint.foldRuns().find((run) => run.id !== except)!;
  /** The events of run `id` as kind and version, with the payload. */
  const eventsOf = (box: ReviewSandbox, id: string): { kind: string; version: number; payload: Record<string, unknown> }[] =>
    box.checkpoint.ledger.events(id).map((event) => ({ kind: event.kind, version: event.version, payload: JSON.parse(event.payload) as Record<string, unknown> }));

  it('records them before the decider, gives them in its task, records the decisions with their match and applies the origin of the person', async (t) => {
    const { box, scope } = pullRequestSandbox(t, { ...reviewScript, writer });
    reportText(await box.review('claude', { scope }));
    const first = box.run();
    box.checkpoint.append(first.id, first.lastSequence, [{ kind: 'origin.judged', version: 1, payload: { id: 'SCAN-1', value: 'existing', note: 'the base reads the length too' } }]);
    box.script({ ...reviewScript, writer, decider: { output: deciderAnswer([{ match: { index: 0, reason: 'the same read of a null text' } }, { match: null }, { decision: 'leave', match: null }]) } });
    const { gh } = fakeGhWith(t, pullRequestSteps(box));
    const report = reportText(await box.review('claude', { scope: pullRequestSource(box, gh), fresh: true }));
    const second = otherRun(box, first.id);
    const events = eventsOf(box, second.id);
    const carried = events.findIndex((event) => event.kind === 'origins.carried');
    const decider = events.findIndex((event) => event.kind === 'worker.launched' && event.payload.label === 'decider decision:decision');
    assert.ok(carried > 0 && decider > carried, 'recorded before the decider launched');
    assert.deepEqual((events[carried]!.payload.entries as CarriedEntry[]).map((entry) => [entry.run, entry.finding, entry.number, entry.value, entry.note, entry.decider.value, entry.follows]), [[first.id, 'SCAN-1', 1, 'existing', 'the base reads the length too', 'introduced', null]]);
    assert.match(box.promptOf(second, 'decider decision:decision'), new RegExp(`^\\[0\\] finding 1 of run ${first.id}, at src/a\\.ts:2: fake finding \\[0\\]$`, 'm'));
    const recorded = events.find((event) => event.kind === 'decisions.recorded')!;
    assert.equal(recorded.version, 4);
    assert.deepEqual((recorded.payload.decisions as { id: string; match: unknown }[]).map((decision) => [decision.id, decision.match]), [['SCAN-1', { run: first.id, finding: 'SCAN-1', reason: 'the same read of a null text' }], ['SCAN-2', null], ['SWEEP-1', null]]);
    assert.ok(box.logs.includes(`phase decision: 1 earlier judgment of this pull request, from 1 run`), box.logs.join('\n'));
    assert.match(report, new RegExp(`^- Origin: \`existing\`, recorded by a person on [^ ]+ for finding 1 of run ${first.id}\\. Note: the base reads the length too\\. deep-review matched that finding to this one: the same read of a null text\\. deep-review recorded \`introduced\`: `, 'm'));
  });

  it('records them with no ranked finding and lists each as not matched, and records an event with no entry for a first run', async (t) => {
    const { box, scope } = pullRequestSandbox(t, { ...reviewScript, writer });
    reportText(await box.review('claude', { scope }));
    const first = box.run();
    assert.deepEqual(eventsOf(box, first.id).filter((event) => event.kind === 'origins.carried').map((event) => event.payload), [{ entries: [] }], 'a first run records the event with no entry');
    assert.equal(eventsOf(box, first.id).find((event) => event.kind === 'decisions.recorded')!.version, 3);
    box.checkpoint.append(first.id, first.lastSequence, [{ kind: 'origin.judged', version: 1, payload: { id: 'SCAN-2', value: 'introduced', note: null } }]);
    box.script({ triage: { output: { ...(reviewScript.triage as { output: Record<string, unknown> }).output, candidates: [] } }, sweep: { output: { candidates: [] } }, writer: { output: writerAnswer([]) } });
    const { gh } = fakeGhWith(t, pullRequestSteps(box));
    const report = reportText(await box.review('claude', { scope: pullRequestSource(box, gh), fresh: true }));
    const second = otherRun(box, first.id);
    assert.deepEqual(eventsOf(box, second.id).filter((event) => event.kind === 'origins.carried').map((event) => (event.payload.entries as CarriedEntry[]).map((entry) => entry.finding)), [['SCAN-2']]);
    assert.match(report, new RegExp(`^## Earlier judgments not matched\\n\\n.+\\n\\n- Finding 2 of run ${first.id}, src/b\\.ts:1: fake finding \\[1\\]\\. A person recorded \`introduced\` on `, 'm'));
  });

  it('resumes a run configured at version 16 as it was configured: no earlier judgment, and its decisions at version 3 (R29)', async (t) => {
    const { box, scope } = pullRequestSandbox(t, { triage: { exit: 2 } });
    const blocked = await box.review('claude', { scope });
    assert.equal(blocked.kind, 'blocked');
    const stand = box.run();
    const pinned = eventsOf(box, stand.id).find((event) => event.kind === 'review.configured')!.payload;
    box.checkpoint.append(stand.id, stand.lastSequence, [{ kind: 'run.abandoned', version: 1, payload: { reason: 'stand in for an older engine' } }]);
    const { gh } = fakeGhWith(t, pullRequestSteps(box));
    const requested = pullRequestSource(box, gh).request();
    const { id } = box.checkpoint.createRun({ worktree: box.repo });
    box.checkpoint.append(id, captureScope(box.checkpoint, id, requested.request, { pullRequest: requested.pullRequest! }).lastSequence, [{ kind: 'review.configured', version: 16, payload: withoutResponses(pinned) }]);
    box.script({ ...reviewScript, writer });
    reportText(await box.review('claude'));
    const events = eventsOf(box, id);
    assert.ok(!events.some((event) => event.kind === 'origins.carried'));
    assert.equal(events.find((event) => event.kind === 'decisions.recorded')!.version, 3);
  });
});
