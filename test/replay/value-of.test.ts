import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, describe, it, type TestContext } from 'node:test';
import { Checkpoint } from '../../src/checkpoint/checkpoint.ts';
import type { ValuesRecorded } from '../../src/checkpoint/events.ts';
import { ReplayRefusedError } from '../../src/replay/errors.ts';
import { tableOf, valueOfRecorded, valueOfRun, type ReviewCounts, type ValueOfResult } from '../../src/replay/value-of.ts';
import type { ReplayedValues } from '../../src/replay/valuer.ts';
import { judgeValue } from '../../src/review/answer.ts';
import { reviewValueTable, type ReviewValueTable } from '../../src/review/vocabulary.ts';
import { deciderAnswer, valuerAnswer } from '../helpers/fake-runtime.ts';
import { fixtureAccount, noLeads, reviewScript } from '../helpers/fix-pass-fixture.ts';
import { pullRequestGh, pullRequestSource } from '../helpers/replay-pull-request.ts';
import { fixAndAsk, formPullRequest, originDecisions, originOfValue, recordedValue, rewritten, statedResult, valuedPullRequest, valuerAnswers, valuerFails, withSeverity, worker, type History } from '../helpers/review-history.ts';
import { reportText, ReviewSandbox } from '../helpers/review-sandbox.ts';

// The script that counts what a review asks with the review value and without it (R13, T10, PD16, TD11 of the review value of a finding), on histories of a run and on the runs of the newest golden fixture.

const script = resolve(import.meta.dirname, '../../scripts/value-of.ts');
const fixturesRoot = resolve(import.meta.dirname, '../fixtures/checkpoints');
const newest = readdirSync(fixturesRoot).filter((name) => /^schema-1-\d+$/.test(name)).sort((a, b) => Number(a.split('-')[2]) - Number(b.split('-')[2])).at(-1)!;

const none = { total: 0, answer: 0, edit: 0 };
const oneEdit = { total: 1, answer: 0, edit: 1 };
const oneAnswer = { total: 1, answer: 1, edit: 0 };

/** The facts of a finding whose result the description states, which code reads as `low`. */
const stated = (id: string): Record<string, unknown> => recordedValue(id, { addedInformation: statedResult() });
/** A run whose major RIPPLE-1 has facts that give `low`, and whose minor SWEEP-1 is a question with a value of `high`. */
const lowMajor = (): History => valuedPullRequest(valuerAnswers([stated('RIPPLE-1'), recordedValue('SWEEP-1')]));
const of = (history: History, given: ValuesRecorded | null = null, table: ReviewValueTable | null = null): ValueOfResult => valueOfRun({ runId: 'run-1', events: history.events }, given, table);
/** What a set of counts gives for one policy: the reasons that prevent the approval, the findings among them, and their count. */
const under = (counts: ReviewCounts, policy: keyof ReviewCounts['approval']) => [counts.approval[policy].reasons, counts.approval[policy].conditions.findings?.findings, counts.approval[policy].preventing];
const refuses = (call: () => unknown, message: RegExp): void => {
  assert.throws(call, (error: unknown) => error instanceof ReplayRefusedError && message.test(error.message), message.source);
};

describe('value-of', () => {
  it('counts a low major finding as a major request in the first set, and as a minor one in the second, which minor-ok approves', () => {
    const result = of(lowMajor());
    assert.deepEqual([result.values, result.table, result.removed], ['run', 'engine', []]);
    assert.deepEqual([result.asItIs.requests, result.lowAsMinor.requests], [{ critical: none, major: oneEdit }, { critical: none, major: none }]);
    assert.deepEqual(under(result.asItIs, 'minor-ok'), [['findings'], ['RIPPLE-1'], oneEdit]);
    assert.deepEqual(under(result.lowAsMinor, 'minor-ok'), [[], [], none]);
    assert.deepEqual(under(result.lowAsMinor, 'minor-ok-any-worst-case'), [[], [], none]);
    // A minor finding prevents an approval with clean alone, so the second set still has both there.
    for (const counts of [result.asItIs, result.lowAsMinor]) assert.deepEqual(under(counts, 'clean'), [['findings'], ['RIPPLE-1', 'SWEEP-1'], { total: 2, answer: 1, edit: 1 }]);
    assert.deepEqual(Object.keys(result.asItIs.approval), ['clean', 'minor-ok', 'minor-ok-any-worst-case']);
  });

  it('gives for each finding that the valuer got its severity, its decision, the verdict of each member, its facts, its response, its value and its demand', () => {
    const [ripple, sweep, ...more] = of(lowMajor()).findings;
    assert.equal(more.length, 0);
    const { demand, demandWithLowAsMinor, facts, ...rest } = ripple!;
    assert.deepEqual(rest, {
      finding: 'RIPPLE-1', number: 1, severity: 'major', decision: 'fix',
      members: [{ candidate: 'RIPPLE-1', verdict: 'CONFIRMED', unverified: false }, { candidate: 'SWEEP-2', verdict: 'PLAUSIBLE', unverified: true }],
      refused: null, response: 'edit', fromFacts: 'low', person: null, demandDiffers: false,
    });
    assert.deepEqual([facts?.addedInformation, demand.kind, demandWithLowAsMinor.kind], [statedResult(), 'edit', 'edit']);
    assert.deepEqual([sweep!.finding, sweep!.severity, sweep!.decision, sweep!.members, sweep!.response, sweep!.fromFacts], ['SWEEP-1', 'minor', 'ask', [{ candidate: 'SWEEP-1', verdict: 'PLAUSIBLE', unverified: true }], 'answer', 'high']);
  });

  it('counts a question under answer, whole and in the findings that prevent an approval', () => {
    const result = of(withSeverity(lowMajor(), 'SWEEP-1', 'major'));
    assert.deepEqual([result.asItIs.requests.major, result.lowAsMinor.requests.major], [{ total: 2, answer: 1, edit: 1 }, oneAnswer]);
    assert.deepEqual(under(result.lowAsMinor, 'minor-ok'), [['findings'], ['SWEEP-1'], oneAnswer]);
  });

  it('counts a finding that the fix of a low finding removes as a minor one too, and one that another fix removes as it is', () => {
    const superseded = { ...originDecisions[1]!, leave: { reason: 'superseded', supersededBy: 'RIPPLE-1' } };
    const removing = (entry: Record<string, unknown>): ValueOfResult => of(withSeverity(valuedPullRequest(valuerAnswers([entry]), [fixAndAsk[0]!, superseded]), 'SWEEP-1', 'major'));
    const low = removing(stated('RIPPLE-1'));
    assert.deepEqual([low.asItIs.requests, low.lowAsMinor.requests], [{ critical: none, major: oneEdit }, { critical: none, major: none }], 'the finding that the fix removes has no request of its own');
    assert.deepEqual([under(low.asItIs, 'minor-ok'), under(low.lowAsMinor, 'minor-ok')], [[['findings'], ['RIPPLE-1', 'SWEEP-1'], { total: 2, answer: 0, edit: 2 }], [[], [], none]]);
    assert.deepEqual(low.removed.map(({ finding, severity, removedBy, demandDiffers }) => [finding, severity, removedBy, demandDiffers]), [['SWEEP-1', 'major', 'RIPPLE-1', false]]);
    const high = removing(recordedValue('RIPPLE-1'));
    assert.deepEqual(high.lowAsMinor, high.asItIs, 'a run with no low finding has the same 2 sets');
  });

  it('applies the setting findings.existing.minor to a low finding with the origin existing, and marks its demand', () => {
    const existing = { ...fixAndAsk[0]!, origin: originOfValue('existing') };
    const history = rewritten(valuedPullRequest(valuerAnswers([stated('RIPPLE-1'), recordedValue('SWEEP-1')]), [existing, { ...fixAndAsk[1]!, origin: originOfValue('introduced') }]), (kind, payload) => {
      if (kind !== 'review.configured') return undefined;
      const settings = payload.settings as { values: Record<string, unknown> };
      return { ...payload, settings: { ...settings, values: { ...settings.values, 'findings.existing.minor': 'leave' } } };
    });
    const { findings, lowAsMinor } = of(history);
    assert.deepEqual(findings.map((finding) => [finding.finding, finding.demand.kind, finding.demandWithLowAsMinor.kind, finding.demandWithLowAsMinor.reason, finding.demandDiffers]), [['RIPPLE-1', 'edit', 'nothing', 'setting', true], ['SWEEP-1', 'answer', 'answer', 'question', false]]);
    assert.deepEqual(under(lowAsMinor, 'clean'), [['findings'], ['SWEEP-1'], oneAnswer]);
  });

  it('reads a different table, which changes the cells and not the 2 rules before them', (t) => {
    const facts = valuerAnswers([recordedValue('RIPPLE-1'), recordedValue('SWEEP-1')]);
    const low = { 'cited-lines': 'low', 'other-code': 'low', 'outside-fact': 'low' };
    const directory = mkdtempSync(join(tmpdir(), 'deep-review-value-table-'));
    t.after(() => {
      rmSync(directory, { recursive: true, force: true });
    });
    const file = (name: string, content: unknown): string => {
      const path = join(directory, name);
      writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content));
      return path;
    };
    const table = tableOf(file('low.json', { ...reviewValueTable, major: { removes: low, limits: low } }));
    const major = of(valuedPullRequest(facts), null, table);
    assert.deepEqual([major.table, major.findings.map((finding) => finding.fromFacts), major.lowAsMinor.requests.major], ['file', ['low', 'high'], none]);
    assert.deepEqual(of(valuedPullRequest(facts, fixAndAsk, 'critical'), null, table).findings[0]!.fromFacts, 'high', 'a critical finding is high in each table');
    const high = { 'cited-lines': 'high', 'other-code': 'high', 'outside-fact': 'high' };
    assert.equal(of(lowMajor(), null, tableOf(file('high.json', { major: { removes: high, limits: high }, minor: { removes: high, limits: high } }))).findings[0]!.fromFacts, 'low', 'a result that the change states is low in each table');
    refuses(() => tableOf(join(directory, 'absent.json')), /^--table names .*absent\.json, which does not exist$/);
    refuses(() => tableOf(file('text.json', 'high')), /is not JSON: /);
    for (const [name, content] of [['no-minor', { major: reviewValueTable.major }], ['no-cell', { ...reviewValueTable, minor: { ...reviewValueTable.minor, limits: { 'cited-lines': 'high', 'other-code': 'low' } } }], ['critical', { ...reviewValueTable, critical: reviewValueTable.major }], ['medium', { ...reviewValueTable, major: { ...reviewValueTable.major, removes: { ...high, 'other-code': 'medium' } } }]] as const) {
      refuses(() => tableOf(file(`${name}.json`, content)), /is not a table of the review value/);
    }
  });

  it('takes the answer of a replay in place of the recorded one, also for a run with no valuer and one whose valuer failed, and refuses an answer that does not fit the run', () => {
    const answer = (entries: unknown[]): ValuesRecorded => ({ workerId: worker(95), entries, refused: [] }) as unknown as ValuesRecorded;
    const given = answer([recordedValue('RIPPLE-1'), stated('SWEEP-1')]);
    const replaced = of(lowMajor(), given);
    assert.deepEqual([replaced.values, replaced.findings.map((finding) => finding.fromFacts), replaced.lowAsMinor.requests.major], ['replay', ['high', 'low'], oneEdit]);
    const older = withSeverity(formPullRequest('report', {}, fixAndAsk), 'RIPPLE-1', 'major');
    const low = answer([stated('RIPPLE-1'), recordedValue('SWEEP-1')]);
    for (const history of [older, valuedPullRequest(valuerFails)]) assert.deepEqual(of(history, low), { ...of(lowMajor()), values: 'replay' });
    refuses(() => of(older), /^Run run-1 started no valuer, so it has no review value; --values gives the answer of a replay in its place$/);
    refuses(() => of(valuedPullRequest(valuerFails)), /^Run run-1 has a valuer that gave no facts: failed: .*, so it has no review value; /);
    refuses(() => of(valuedPullRequest((same) => same)), /^Run run-1 recorded no answer of its valuer, so it has no review value; --values gives the answer of a replay in its place$/);
    refuses(() => of(older, answer([stated('RIPPLE-1')])), /^The answer of --values does not fit run run-1: it records no review value and no refused entry for SWEEP-1$/);
    refuses(() => of(older, answer([stated('RIPPLE-1'), stated('SWEEP-1'), stated('SCAN-9')])), /it records the review value of SCAN-9, which the review does not ask about$/);
    refuses(() => of(older, answer([stated('RIPPLE-1'), recordedValue('SWEEP-1', { actionCost: { check: 'outside-fact', basis: 'b' } })])), /it records outside-fact for SWEEP-1, whose verdicts leave no fact open$/);
  });

  it('refuses a run that asks about none of its findings with that reason and no offer of a replay, with a valuer or an older engine and with --values too', () => {
    const bothLeft = [{ ...originDecisions[1]!, id: 'RIPPLE-1' }, originDecisions[1]!];
    const reason = /^Run run-1 asks about none of its findings, so no finding has a review value and the 2 sets of counts would be equal; npm run approval-of gives the conditions of an approval for it$/;
    const given = { workerId: worker(95), entries: [recordedValue('RIPPLE-1'), recordedValue('SWEEP-1')], refused: [] } as unknown as ValuesRecorded;
    for (const history of [valuedPullRequest((same) => same, bothLeft), formPullRequest('report', {}, bothLeft)]) {
      refuses(() => of(history), reason);
      refuses(() => of(history, given), reason);
    }
  });

  it('does not say of a run that has not decided its findings yet that it asks about none of them', () => {
    const { events } = valuedPullRequest((same) => same);
    // Before the ranking, with a ranking whose phase did not finish, and with no decision after the phase finished.
    const ranked = events.findIndex((event) => event.kind === 'ranking.recorded');
    for (const last of [events.findIndex((event) => event.kind === 'review.configured'), ranked, events.findIndex((event, index) => index > ranked && event.kind === 'phase.finished')]) {
      const until = events.slice(0, last + 1);
      refuses(() => valueOfRun({ runId: 'run-1', events: until }, null, null), /^Run run-1 recorded no answer of its valuer, so/);
    }
  });
});

describe('value-of on a checkpoint', { timeout: 600_000 }, () => {
  let directory: string;
  const ids = new Map<string, string>();
  before(() => {
    directory = mkdtempSync(join(tmpdir(), 'deep-review-value-of-'));
    cpSync(join(fixturesRoot, newest), join(directory, 'checkpoint'), { recursive: true });
    const checkpoint = Checkpoint.open(join(directory, 'checkpoint'), { engine: 'value-of-test' });
    try {
      for (const run of checkpoint.foldRuns()) if ('worktree' in run) ids.set(run.worktree, run.id);
    } finally {
      checkpoint.close();
    }
  });
  after(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it('gives the value of a person beside the facts and the reason of a refused entry, and counts by neither', () => {
    const { findings, asItIs, lowAsMinor } = valueOfRecorded({ checkpoint: join(directory, 'checkpoint'), run: ids.get('/fixture/review-value')!, values: null, table: null });
    // The person recorded high for SCAN-4 and low for SCAN-3, whose entry the engine refused.
    assert.deepEqual(findings.map(({ finding, severity, fromFacts, person, facts, refused }) => [finding, severity, fromFacts, person?.value ?? null, facts === null, refused]), [
      ['SCAN-4', 'major', 'low', 'high', false, null],
      ['SCAN-1', 'minor', 'low', null, false, null],
      ['SCAN-2', 'minor', 'low', null, false, null],
      ['SCAN-3', 'minor', null, 'low', true, 'the source of the statement does not contain the quote'],
    ]);
    assert.equal(findings[0]!.person?.note, 'the document is old, and no reader of the change knows it');
    assert.deepEqual([asItIs.requests.major.total, lowAsMinor.requests.major.total], [1, 0], 'the facts of SCAN-4 count, and not the value of the person');
  });

  it('is what scripts/value-of.ts runs, which prints one JSON object, takes both files and appends nothing', () => {
    const checkpoint = join(directory, 'checkpoint');
    const listed = readdirSync(checkpoint);
    const run = ids.get('/fixture/review-value-failed')!;
    const recorded = valueOfRecorded({ checkpoint, run: ids.get('/fixture/review-value')!, values: null, table: null });
    const values = join(directory, 'values-1.json');
    const answer = (of: string): ReplayedValues => ({ run: of, sample: 1, values: { workerId: worker(1), entries: recorded.findings.flatMap(({ finding, facts }) => (facts === null ? [] : [{ id: finding, ...facts }])), refused: [{ id: 'SCAN-3', reason: 'r' }] } });
    writeFileSync(values, JSON.stringify(answer(run)));
    const table = join(directory, 'table.json');
    writeFileSync(table, JSON.stringify(reviewValueTable));
    const printed = (...flags: string[]) => spawnSync(process.execPath, [script, '--checkpoint', checkpoint, '--run', run, ...flags], { encoding: 'utf8' });
    const result = printed('--values', values, '--table', table);
    assert.equal(result.status, 0, result.stderr);
    const { runId, values: from, table: cells, findings } = JSON.parse(result.stdout) as ValueOfResult;
    assert.deepEqual([runId, from, cells, findings.map((finding) => finding.fromFacts)], [run, 'replay', 'file', ['low', 'low', 'low', null]]);
    assert.match(printed().stderr, /has a valuer that gave no facts/);
    writeFileSync(values, JSON.stringify(answer('another')));
    assert.match(printed('--values', values).stderr, /holds an answer for run another, not for run /);
    writeFileSync(values, '{}');
    assert.match(printed('--values', values).stderr, /is not an answer that npm run replay-valuer checked/);
    assert.deepEqual(readdirSync(checkpoint), listed);
  });

  it('refuses a review that ranked no finding as one that asks about none of them, with no offer of a replay', async (t: TestContext) => {
    const box = ReviewSandbox.forTest(t, { ...reviewScript, triage: { output: { candidates: [], leads: noLeads, change: fixtureAccount } }, sweep: { output: { candidates: [] } } });
    reportText(await box.review('claude', { scope: pullRequestSource(box, pullRequestGh(box)) }));
    const { ranking, valueStep, values } = box.run().review!;
    assert.deepEqual([ranking, valueStep, values], [null, true, null]);
    refuses(() => valueOfRecorded({ checkpoint: box.checkpoint.root, run: box.run().id, values: null, table: null }), /^Run \S+ asks about none of its findings, so no finding has a review value (?!.*--values)/);
  });

  it('reads a continued run as it was before its continuation, with a value that a person recorded after it', async (t: TestContext) => {
    const statement = { value: 'already-stated', quote: 'the parser needs a guard', source: { kind: 'pull-request', commit: null, path: null, part: null } };
    const box = ReviewSandbox.forTest(t, { ...reviewScript, decider: { output: deciderAnswer([{}, {}, { decision: 'leave' }]) }, valuer: { output: valuerAnswer([{ addedInformation: statement }, {}]) } });
    const scope = pullRequestSource(box, pullRequestGh(box));
    reportText(await box.review('claude', { scope }));
    const before = valueOfRecorded({ checkpoint: box.checkpoint.root, run: box.run().id, values: null, table: null });
    // The continuation reads the pull request from GitHub again, which answers as before.
    rmSync(join(box.directory, 'gh', 'script.json.taken'));
    reportText(await box.fix('claude', { scope }));
    const [finding] = before.findings;
    judgeValue({ checkpoint: box.checkpoint, worktree: box.repo, runId: box.run().id, finding: finding!.finding, value: 'high', note: null, log: () => {} });
    const after = valueOfRecorded({ checkpoint: box.checkpoint.root, run: box.run().id, values: null, table: null });
    assert.notEqual(box.run().review!.continuedFrom, null);
    assert.deepEqual([finding!.fromFacts, finding!.person, after.findings[0]!.person?.value], ['low', null, 'high']);
    assert.deepEqual(after.findings.map(({ person: _person, ...rest }) => rest), before.findings.map(({ person: _person, ...rest }) => rest));
    for (const counts of [after.asItIs, after.lowAsMinor]) assert.ok(counts.approval.clean.reasons.includes('continued'), 'the continuation is a condition of an approval, as approval-of gives it');
  });
});
