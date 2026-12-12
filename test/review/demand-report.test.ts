import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { demandOf } from '../../src/checkpoint/demand-state.ts';
import type { RunState } from '../../src/checkpoint/fold.ts';
import { briefOf } from '../../src/review/brief.ts';
import { briefJson, briefJsonV10 } from '../../src/review/brief-json.ts';
import { findingBlockOf, renderReport } from '../../src/review/report.ts';
import { settingsNotes } from '../../src/review/settings-report.ts';
import { describeRun } from '../../src/review/status.ts';
import { claudeAdapter } from '../../src/runtime/claude.ts';
import { answer, carriedEntry, departure, fixStatistics, originDecisions, originOfValue, readOnlyReported, reportInput, respondingFixRun, respondingPullRequest, withCarried, withOrigins } from '../helpers/review-history.ts';

const local = { copy: '/repo/.git/deep-review-checkpoint/reports/2026-12-06-run-1.md', record: '/repo/.git/deep-review-checkpoint/artifacts/abc', repository: '/repo', store: '/repo/.git/deep-review-checkpoint/artifacts', continueCommand: null };

/** RIPPLE-1, a major fix, with the origin `value`. */
const ripple = (value = 'existing'): Record<string, unknown> => ({ ...originDecisions[0]!, origin: originOfValue(value) });
/** SWEEP-1, a minor finding left as outside the change, `existing`. */
const sweepLeft = originDecisions[1]!;
/** SWEEP-1 as a minor fix with the origin `value`. */
const sweepFix = (value = 'existing'): Record<string, unknown> => ({ ...sweepLeft, decision: 'fix', fix: originDecisions[0]!.fix, leave: null, origin: originOfValue(value) });

/** The line of the block of `id` that gives its demand, or none. */
const demandLine = (state: RunState, id: string): string[] => findingBlockOf(state, id)!.filter((line) => /^- (Not asked|Asked|No decision applies)/.test(line));

const render = (state: RunState): string => renderReport(state, reportInput);

// R14, R20, R21 of what a review asks.
describe('the line of the demand in the block of a finding', () => {
  it('names the setting that leaves a finding, its value, its layer and the origin, and a finding listed for a later change says so', () => {
    const state = respondingPullRequest({ major: 'follow-up', minor: 'leave' }, [ripple(), sweepFix()]).fold();
    assert.deepEqual(demandLine(state, 'RIPPLE-1'), ["- Not asked of this change: `findings.existing.major` is `follow-up` (the repository's file), and the origin is `existing`. Listed for a later change."]);
    assert.deepEqual(demandLine(state, 'SWEEP-1'), ["- Not asked of this change: `findings.existing.minor` is `leave` (the repository's file), and the origin is `existing`."]);
  });

  it('says a finding is asked of the change when its fix removes a finding the review asks for (R8)', () => {
    const superseded = { ...sweepLeft, leave: { reason: 'superseded', supersededBy: 'RIPPLE-1' }, origin: originOfValue('introduced') };
    const state = respondingPullRequest({ major: 'follow-up' }, [ripple(), superseded]).fold();
    assert.deepEqual(demandLine(state, 'RIPPLE-1'), ['- Asked of this change: `findings.existing.major` is `follow-up`, but the fix of this finding removes finding 2.']);
    assert.deepEqual(demandLine(state, 'SWEEP-1'), []);
  });

  it('says no decision applies when a person contradicts a decision to leave a finding as outside the change, and what a new review gets (R20)', () => {
    const judged = { id: 'SWEEP-1', value: 'introduced', note: null };
    const pulled = respondingPullRequest({}, originDecisions).add('origin.judged', judged).fold();
    assert.deepEqual(demandLine(pulled, 'SWEEP-1'), ['- No decision applies: a person recorded the origin `introduced`, and the decision says that the change did not make the defect. A new review of the pull request gets this origin.']);
    const unpulled = withOrigins(readOnlyReported()).add('origin.judged', judged).fold();
    assert.deepEqual(demandLine(unpulled, 'SWEEP-1'), ['- No decision applies: a person recorded the origin `introduced`, and the decision says that the change did not make the defect. A new review does not get this origin.']);
    assert.match(briefOf(unpulled).leftAs!, /finding 2, with no decision that applies, since a person's origin contradicts it/);
  });

  it('says a finding the fix plan left by a setting is asked after the plan when a person\'s origin makes it an edit, and is not fixed (R21)', () => {
    const history = respondingFixRun({ major: 'follow-up' }, [ripple(), sweepLeft]).add('origin.judged', { id: 'RIPPLE-1', value: 'introduced', note: null });
    const state = history.fold();
    assert.deepEqual(demandLine(state, 'RIPPLE-1'), ['- Asked of this change after the fix plan: a person recorded the origin `introduced` after the fix plan left this finding by a setting, so no fixer saw it. A new review does not get this origin.']);
    assert.deepEqual(briefOf(state).findings.map((finding) => finding.status), ['not-fixed', 'left']);
  });

  it('names no origin when a person\'s answer, not an origin, makes a finding the fix plan left by a setting an edit (R9, R21)', () => {
    const state = respondingFixRun({ major: 'follow-up' }, [{ ...ripple(), departure }, sweepLeft]).add('answer.recorded', answer('RIPPLE-1', 'accept')).fold();
    assert.equal(demandOf(state.review!, 'RIPPLE-1').kind, 'edit');
    assert.deepEqual(demandLine(state, 'RIPPLE-1'), []);
    const block = findingBlockOf(state, 'RIPPLE-1')!;
    assert.ok(block.some((line) => line.startsWith('- Answer: ')), block.join('\n'));
    const brief = briefOf(state);
    assert.deepEqual(brief.findings.map((finding) => finding.status), ['not-fixed', 'left']);
    const item = brief.needs.find((need) => need.finding === 1 && need.rank === 4)!;
    assert.match(item.lines[0]!, /no answer pass applied it yet, and `[^`]*answer[^`]*--accept`/);
    assert.doesNotMatch(item.lines[0]!, /origin/);
  });

  it('names the origin of the finding that its fix removes when that origin made a finding the fix plan left by a setting an edit (R8, R21)', () => {
    const superseded = { ...sweepLeft, leave: { reason: 'superseded', supersededBy: 'RIPPLE-1' }, origin: originOfValue('existing') };
    const plan = respondingFixRun({ major: 'follow-up', minor: 'leave' }, [ripple(), superseded]);
    assert.equal(demandOf(plan.fold().review!, 'RIPPLE-1').kind, 'nothing');
    const state = plan.add('origin.judged', { id: 'SWEEP-1', value: 'introduced', note: null }).fold();
    assert.deepEqual(demandOf(state.review!, 'RIPPLE-1').kept, ['SWEEP-1']);
    assert.deepEqual(demandLine(state, 'RIPPLE-1'), ['- Asked of this change: `findings.existing.major` is `follow-up`, but the fix of this finding removes finding 2.']);
    const item = briefOf(state).needs.find((need) => need.finding === 1 && need.rank === 4)!;
    assert.equal(item.lines[0], '**Finding 1 is not fixed: a person recorded the origin of finding 2, which its fix removes, after the fix plan left it by a setting, so no fixer saw it, and a new review does not get that origin.** If you do nothing, the finding stays as it is.');
  });

  it('names no origin when a person recorded `existing`, which lifts no setting, before an answer that does (R9, R21)', () => {
    const state = respondingFixRun({ major: 'follow-up' }, [{ ...ripple(), departure }, sweepLeft]).add('origin.judged', { id: 'RIPPLE-1', value: 'existing', note: null }).add('answer.recorded', answer('RIPPLE-1', 'accept')).fold();
    assert.equal(demandOf(state.review!, 'RIPPLE-1').kind, 'edit');
    assert.deepEqual(demandLine(state, 'RIPPLE-1'), []);
  });

  it('gives no line for a finding whose demand is what its decision says', () => {
    const state = respondingPullRequest({}, [ripple(), sweepFix()]).fold();
    for (const id of ['RIPPLE-1', 'SWEEP-1']) assert.deepEqual(demandLine(state, id), [], id);
  });
});

// R24 of what a review asks.
describe('a carried origin in the report and the JSON form', () => {
  const match = { 'RIPPLE-1': { run: 'run-0', finding: 'RIPPLE-1', reason: 'the same read of the null' } };
  const entries = [carriedEntry('run-0', 'RIPPLE-1', 'existing', { note: 'the base has it' }), carriedEntry('run-0', 'OLD-1', 'introduced', { number: 2, summary: 'a bound is off by one' })];
  const carried = (): RunState => withCarried(respondingPullRequest({ major: 'follow-up' }, [ripple('introduced'), sweepLeft]), entries, match).fold();

  it('gives the earlier finding, its run, the note and the reason of the match in the field Origin', () => {
    const origin = findingBlockOf(carried(), 'RIPPLE-1')!.find((line) => line.startsWith('- Origin: '));
    assert.equal(origin, '- Origin: `existing`, recorded by a person on 2026-12-05T00:00:00.000Z for finding 1 of run run-0. Note: the base has it. deep-review matched that finding to this one: the same read of the null. deep-review recorded `introduced`: compared the base with the head at src/a.ts:4 (introduced).');
  });

  it('names the earlier finding and its run in the list for a later change, in the words of the field Origin', () => {
    assert.match(render(carried()), /\n## For a later change\n\n.+\n\n- \[Finding 1\]\(#finding-1\), major, src\/a\.ts:4: null dereference\. Origin: `existing`, recorded by a person on 2026-12-05T00:00:00\.000Z for finding 1 of run run-0; deep-review's basis: /);
  });

  it('lists each earlier judgment no decision matched, after the findings of the report and in version 10 of the JSON form', () => {
    const state = carried();
    const report = render(state);
    assert.match(report, /^## Earlier judgments not matched\n\n.+\n\n- Finding 2 of run run-0, src\/a\.ts:4: a bound is off by one\. A person recorded `introduced` on 2026-12-05T00:00:00\.000Z\.$/m);
    assert.ok(report.indexOf('\n## Earlier judgments not matched\n') > report.indexOf('\n## Findings\n'), 'after the findings');
    const json = briefJson(briefOf(state), local, [], null);
    assert.equal(briefJsonV10.safeParse(json).success, true);
    assert.deepEqual(json.unmatchedJudgments.map((entry) => [entry.run, entry.finding, entry.value]), [['run-0', 'OLD-1', 'introduced']]);
    assert.deepEqual(json.findings[0]!.origin?.carried, { run: 'run-0', finding: 'RIPPLE-1', number: 1, at: '2026-12-05T00:00:00.000Z', reason: 'the same read of the null' });
    assert.deepEqual(json.findings[0]!.demand, { kind: 'nothing', reason: 'setting', setting: { name: 'findings.existing.major', value: 'follow-up', layer: 'repository' }, kept: [], later: true });
  });
});

// R12, R13, R16, R17 of what a review asks.
describe('the findings a setting leaves in the report, status and the JSON form', () => {
  it('lists a finding for a later change with its number, severity, place, summary and origin, before the findings, and only then', () => {
    const report = render(respondingPullRequest({ major: 'follow-up' }, [ripple(), sweepLeft]).fold());
    assert.match(report, /\n## For a later change\n\nThis review does not ask this change to correct these findings, since the change did not make them: `findings\.existing\.major` is `follow-up` \(the repository's file\)\. A later change can correct them\.\n\n- \[Finding 1\]\(#finding-1\), major, src\/a\.ts:4: null dereference\. Origin: `existing`, recorded by deep-review; deep-review's basis: compared the base with the head at src\/a\.ts:4 \(existing\)\.\n\n## Findings\n/);
    assert.doesNotMatch(render(respondingPullRequest({}, [ripple(), sweepLeft]).fold()), /For a later change/, 'act for each severity');
  });

  it('gives the note of an added line as a second line of the entry', () => {
    const report = render(respondingPullRequest({ major: 'follow-up' }, [ripple(), sweepLeft], 'clean', undefined, ['RIPPLE-1']).fold());
    assert.match(report, /^- \[Finding 1\]\(#finding-1\), major, [^\n]+\(existing\)\.\n {2}Check this origin: the change added the line of this finding\.\n/m);
  });

  it('lists a finding the decider left as outside the change when its response is follow-up, and gives a finding a setting leaves its own reason among those left as is', () => {
    const brief = briefOf(respondingPullRequest({ major: 'leave', minor: 'follow-up' }, [ripple(), sweepLeft]).fold());
    assert.equal(brief.leftAs, "Left as is: finding 1, as `findings.existing.major` is `leave`. For a later change: finding 2, which this review does not ask the change to correct.");
    assert.equal(briefOf(respondingPullRequest({}, [ripple(), sweepLeft]).fold()).leftAs, 'Left as is: finding 2, outside the change, and not a regression.');
  });

  it('gives each setting of the response that is not act, with its layer and the count of the findings it leaves, in the report and in status', () => {
    const state = respondingPullRequest({ major: 'follow-up', minor: 'leave', layer: 'operator' }, [ripple(), sweepFix()]).fold();
    const lines = ["Response: findings.existing.major is follow-up, set by the operator's file; it leaves 1 finding, listed for a later change.", "Response: findings.existing.minor is leave, set by the operator's file; it leaves 1 finding as is."];
    assert.deepEqual(settingsNotes(state.review!.configuration, state.review!).slice(-2), lines);
    for (const line of lines) assert.ok(render(state).includes(line), line);
    const status = describeRun(state, claudeAdapter, (blob) => blob.sha256).lines;
    for (const line of lines) assert.ok(status.includes(line), status.join('\n'));
    assert.deepEqual(settingsNotes(state.review!.configuration, respondingPullRequest().fold().review!), [], 'act for each severity');
  });

  it('counts apart in status the findings the fix plan left by a setting', () => {
    const history = respondingFixRun({ major: 'follow-up' }, [ripple(), sweepLeft]);
    const status = describeRun(history.fold(), claudeAdapter, (blob) => blob.sha256).lines;
    assert.ok(status.includes('Fix pass: no batch; 1 no fixer sees, as decided; 1 left by a setting'), status.join('\n'));
    assert.match(renderReport(history.fold(), { ...reportInput, statistics: fixStatistics, fix: { patches: [], continueCommand: null } }), /1 left by decision, 0 asked, kept as is, 1 left by a setting;/);
  });

  it('gives each finding its demand in version 10 of the JSON form, and an older run the demand of its record with no setting', () => {
    const json = briefJson(briefOf(respondingPullRequest({ minor: 'follow-up' }, [ripple(), sweepLeft]).fold()), local, [], null);
    assert.deepEqual(json.findings.map((finding) => finding.demand), [
      { kind: 'edit', reason: 'fix', setting: null, kept: [], later: false },
      { kind: 'nothing', reason: 'left', setting: null, kept: [], later: true },
    ]);
    const older = briefJson(briefOf(readOnlyReported().fold()), local, [], null);
    assert.equal(briefJsonV10.safeParse(older).success, true);
    assert.deepEqual(older.findings.map((finding) => [finding.demand.reason, finding.demand.setting, finding.origin]), [['fix', null, null], ['left', null, null]]);
    assert.deepEqual(older.unmatchedJudgments, []);
  });
});
