import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { FoldedDecision, RankedFinding, Spend } from '../../src/checkpoint/events.ts';
import { compareDecisions, decisionFacts, readFindings, renderDecisionComparison } from '../../src/replay/decision-facts.ts';
import type { LeaveReason, Severity } from '../../src/review/vocabulary.ts';

const ranked = (id: string, severity: Severity, reason: string): RankedFinding => ({ id, members: [], severity, summary: id, reason });

/** Six ranked findings: three with the effect `none`, and two whose reason gives no single effect. */
const findings = readFindings([
  ranked('A-1', 'major', 'Effect `wrong`: a. Reach `common`: b. Recovery `needs-fix`: c.'),
  ranked('A-2', 'minor', 'Effect none: a. Reach rare: b. Recovery needs-fix: c.'),
  ranked('A-3', 'minor', 'Effect none: a. Reach rare: b. Recovery needs-fix: c.'),
  ranked('A-4', 'minor', 'Effect none: a. Reach rare: b. Recovery needs-fix: c.'),
  ranked('A-5', 'minor', 'Effect none to costly. Reach rare.'),
  ranked('A-6', 'minor', 'A cleanup.'),
]);

const fix = (id: string, rejected = 0): FoldedDecision => ({ id, decision: 'fix', fix: { approach: 'a', rejected: Array.from({ length: rejected }, () => ({ option: 'o', reason: 'r' })) }, leave: null, ask: null, departure: null, grounds: 'g', settled: [], origin: null, match: null });
const leave = (id: string, reason: LeaveReason): FoldedDecision => ({ id, decision: 'leave', fix: null, leave: { reason, supersededBy: reason === 'superseded' ? 'A-1' : null }, ask: null, departure: null, grounds: 'g', settled: [], origin: null, match: null });
const ask = (id: string): FoldedDecision => ({ id, decision: 'ask', fix: null, leave: null, ask: { question: 'q', options: [{ option: 'a', cost: 'c', rule: 'r', edits: false }, { option: 'b', cost: 'c', rule: 'r', edits: true }], recommended: 0, applied: 0, searched: ['s'] }, departure: null, grounds: 'g', settled: [], origin: null, match: null });

const recorded = decisionFacts(findings, [fix('A-1'), fix('A-2'), fix('A-3', 1), leave('A-4', 'settled'), fix('A-5'), ask('A-6')]);
const replayedDecisions = [fix('A-1'), leave('A-2', 'settled'), fix('A-3', 1), leave('A-4', 'superseded'), ask('A-5'), ask('A-6')];
const replayed = decisionFacts(findings, replayedDecisions);
const comparison = compareDecisions(findings, [fix('A-1'), fix('A-2'), fix('A-3', 1), leave('A-4', 'settled'), fix('A-5'), ask('A-6')], replayedDecisions);

describe('decisionFacts', () => {
  it('counts the decisions, each reason of a leave, and the decisions of each severity', () => {
    assert.equal(recorded.findings, 6);
    assert.deepEqual(recorded.decisions, { fix: 4, leave: 1, ask: 1 });
    assert.deepEqual(recorded.leaveReasons, { 'outside-change-not-regression': 0, superseded: 0, intended: 0, settled: 1 });
    assert.deepEqual(recorded.bySeverity, { critical: { fix: 0, leave: 0, ask: 0 }, major: { fix: 1, leave: 0, ask: 0 }, minor: { fix: 3, leave: 1, ask: 1 } });
  });

  it('counts the decisions of each effect, with a finding whose reason gives no effect, or more than one, apart from the known effects', () => {
    assert.deepEqual(recorded.byEffect, {
      loss: { fix: 0, leave: 0, ask: 0 },
      wrong: { fix: 1, leave: 0, ask: 0 },
      costly: { fix: 0, leave: 0, ask: 0 },
      none: { fix: 2, leave: 1, ask: 0 },
      notRead: { fix: 1, leave: 0, ask: 1 },
    });
    assert.deepEqual(findings.filter(({ effect }) => effect.kind === 'not-read').map(({ finding, id, effect }) => [finding, id, effect]), [[5, 'A-5', { kind: 'not-read', named: ['none', 'costly'] }], [6, 'A-6', { kind: 'not-read', named: [] }]]);
  });

  it('names the fixes of findings with the effect none that record no rejected alternative, and no other fix', () => {
    assert.deepEqual(recorded.effectNone, { findings: 3, fixed: 2, withoutRejected: { count: 1, ids: ['A-2'] } }, 'A-1 has another effect and A-5 none that can be read');
    assert.deepEqual(replayed.effectNone, { findings: 3, fixed: 1, withoutRejected: { count: 0, ids: [] } });
  });

  it('refuses decisions that are not one for each finding', () => {
    assert.throws(() => decisionFacts(findings, [fix('A-1')]), /no decision of finding A-2/);
  });
});

describe('compareDecisions', () => {
  it('gives each finding with another decision, with both decisions, its severity and its effect, and apart from them each one left for another reason', () => {
    assert.equal(comparison.same, 3);
    assert.deepEqual(comparison.changed, [
      { finding: 2, id: 'A-2', severity: 'minor', effect: { kind: 'read', value: 'none' }, recorded: { decision: 'fix', leave: null }, replayed: { decision: 'leave', leave: 'settled' } },
      { finding: 5, id: 'A-5', severity: 'minor', effect: { kind: 'not-read', named: ['none', 'costly'] }, recorded: { decision: 'fix', leave: null }, replayed: { decision: 'ask', leave: null } },
    ]);
    assert.deepEqual(comparison.otherReason.map(({ id, recorded: one, replayed: other }) => [id, one.leave, other.leave]), [['A-4', 'settled', 'superseded']]);
  });
});

describe('renderDecisionComparison', () => {
  const spend: Spend = { workers: 1, seconds: 61.25, costUsd: null, costUnreported: null, inputTokens: 900, cachedInputTokens: 0, outputTokens: null };
  const side = { runtime: 'codex', model: 'model-a', effort: 'high' };
  const render = (toldOfRefusal: boolean): string[] => renderDecisionComparison('run-1', { ...side, facts: recorded, spend, toldOfRefusal }, { runtime: 'claude', model: 'model-b', effort: 'low', facts: replayed, spend: { ...spend, costUsd: 0.5, costUnreported: 0 }, toldOfRefusal: false }, comparison, findings, { rolePrompt: false, task: true, scopeBlock: true }).split('\n');
  const lines = render(false);

  it('puts both deciders side by side and says which decisions changed', () => {
    for (const line of [
      '# The decisions of run run-1, replayed',
      'Recorded: codex model-a at effort high. Replayed: claude model-b at effort low.',
      'The role prompt of the replay is not the recorded one, its task, which lists the findings, is the recorded one, and its scope block, which gives the conventions, the account of the change and the patch, is the recorded one, apart from the paths.',
      '| `fix` | 4 | 2 |',
      '| `leave` as `superseded` | 0 | 1 |',
      '| minor | 5 | 3 | 1 | 1 | 1 | 2 | 2 |',
      '| none | 3 | 2 | 1 | 0 | 1 | 2 | 0 |',
      '| not read | 2 | 1 | 0 | 1 | 0 | 0 | 2 |',
      '- Finding 5 (A-5): not read (none and costly).',
      '- Finding 6 (A-6): not read.',
      '| Findings with the effect `none` | 3 | 3 |',
      '| Those with a fix | 2 | 1 |',
      '| Those fixes that record no rejected alternative | 1 | 0 |',
      '- Recorded: A-2.',
      '### Findings with another decision: 2',
      '- Finding 2 (A-2), minor, effect none: `fix` to `leave` as `settled`.',
      '- Finding 5 (A-5), minor, effect not read (none and costly): `fix` to `ask`.',
      '### Findings left for another reason: 1',
      '- Finding 4 (A-4), minor, effect none: `leave` as `settled` to `leave` as `superseded`.',
      '| Output tokens | not reported | not reported |',
      '| USD | not reported | 0.50 |',
    ]) assert.ok(lines.includes(line), `${line}\n\n${lines.join('\n')}`);
  });

  it('says when a side was told of a refusal, which the other worker was not', () => {
    const told = 'The recorded decisions come from a later worker, which was also told what the check refused an earlier answer for.';
    assert.ok(!lines.includes(told));
    assert.ok(render(true).includes(told));
  });
});
