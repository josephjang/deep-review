import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RankedFinding, Spend } from '../../src/checkpoint/events.ts';
import { compareRankings, rankingFacts, renderRankingComparison } from '../../src/replay/ranking-facts.ts';
import type { Severity } from '../../src/review/vocabulary.ts';

const finding = (id: string, severity: Severity, values: string, members: string[] = []): RankedFinding => {
  const [effect, reach, recovery] = values.split(' ');
  return { id, members, severity, summary: id, reason: values === '' ? 'no value' : `Effect ${effect!}: a. Reach ${reach!}: b. Recovery ${recovery!}: c.` };
};

/** The recorded ranking of ten candidates, of which A-1 to A-4 are CONFIRMED and the others PLAUSIBLE. */
const recorded = [
  finding('A-1', 'critical', 'loss always needs-fix', ['B-1', 'B-2']),
  finding('A-2', 'critical', 'wrong common unnoticed', ['A-3']),
  finding('A-4', 'critical', 'costly common unnoticed'),
  finding('B-3', 'critical', ''),
  finding('B-4', 'major', 'wrong common needs-fix'),
  finding('B-5', 'minor', 'wrong rare n/a'),
  finding('B-6', 'minor', 'none rare self-fixed'),
];
const facts = rankingFacts(recorded, (id) => (id.startsWith('A-') ? 'CONFIRMED' : 'PLAUSIBLE'));

describe('rankingFacts', () => {
  it('counts each severity with its share, and each value, with the reasons that give none apart from the known values', () => {
    assert.equal(facts.findings, 7);
    assert.deepEqual(facts.severities, { critical: { count: 4, share: 0.5714 }, major: { count: 1, share: 0.1429 }, minor: { count: 2, share: 0.2857 } });
    assert.deepEqual(facts.values, {
      effect: { loss: 1, wrong: 3, costly: 1, none: 1, notRead: 1 },
      reach: { always: 1, common: 3, rare: 2, notRead: 1 },
      recovery: { 'self-fixed': 1, 'needs-fix': 2, unnoticed: 2, notRead: 2 },
    });
    assert.deepEqual(facts.unnoticedOfLossOrWrong, { count: 1, of: 3, share: 0.3333, recoveryNotRead: 1 }, 'the cost that no one notices is not one of them, and a recovery that was not read is not in the share');
  });

  it('says where each critical comes from, and names the findings that disagree with the rubric and those that cannot be read', () => {
    assert.deepEqual(facts.critical, { count: 4, fromTable: 1, raisedForUnnoticed: 1, againstRubric: 1, notRead: 1 });
    assert.deepEqual([facts.rubric.read, facts.rubric.agree], [5, 4]);
    assert.deepEqual(facts.rubric.differ, [{ id: 'A-4', severity: 'critical', byRubric: 'minor', values: { effect: 'costly', reach: 'common', recovery: 'unnoticed' } }]);
    assert.deepEqual(facts.rubric.notRead.map(({ id, values }) => [id, values.effect.kind, values.reach.kind, values.recovery.kind]), [['B-3', 'not-read', 'not-read', 'not-read'], ['B-5', 'read', 'read', 'not-read']]);
  });

  it('counts each critical under one origin, and one that the recovery lowers or leaves alone under the right one', () => {
    const origins = {
      fromTable: ['wrong always needs-fix', 'loss common unnoticed'],
      raisedForUnnoticed: ['loss rare unnoticed'],
      againstRubric: ['loss always self-fixed', 'wrong common needs-fix', 'none always unnoticed'],
      notRead: ['', 'n/a always needs-fix', 'loss n/a needs-fix', 'loss always n/a'],
    };
    const criticals = Object.values(origins).flat().map((values, index) => finding(`A-${String(index + 1)}`, 'critical', values));
    assert.deepEqual(rankingFacts(criticals, () => 'CONFIRMED').critical, { count: 10, fromTable: 2, raisedForUnnoticed: 1, againstRubric: 3, notRead: 4 });
  });

  it('counts a reason that names another value beside the one it takes under the value it takes, and one that gives an axis two values as not read', () => {
    const reasons = ['Effect wrong (loss also fits; the lower is taken). Reach common, always also fits. Recovery needs-fix.', 'Effect none to costly. Reach rare. Recovery needs-fix.'];
    const { values } = rankingFacts(reasons.map((reason, index) => ({ id: `A-${String(index)}`, members: [], severity: 'minor', summary: 's', reason })), () => 'CONFIRMED');
    assert.deepEqual(values.effect, { loss: 0, wrong: 1, costly: 0, none: 0, notRead: 1 });
    assert.deepEqual(values.reach, { always: 0, common: 1, rare: 1, notRead: 0 });
  });

  it('gives the findings with more than one candidate, and which hold both verdicts', () => {
    assert.deepEqual(facts.merged, {
      count: 2,
      mixed: 1,
      findings: [{ id: 'A-1', members: ['B-1', 'B-2'], confirmed: ['A-1'], plausible: ['B-1', 'B-2'] }, { id: 'A-2', members: ['A-3'], confirmed: ['A-2', 'A-3'], plausible: [] }],
    });
  });
});

/**
 * The same candidates ranked again: B-1 is the primary of the finding of
 * A-1, B-2 stands alone, A-2 and A-4 are one finding, and A-3 stands alone.
 */
const replayed = [
  finding('B-1', 'critical', 'loss always needs-fix', ['A-1']),
  finding('A-2', 'major', 'wrong common needs-fix', ['A-4']),
  finding('B-3', 'critical', ''),
  finding('B-4', 'major', 'wrong common needs-fix'),
  finding('A-3', 'minor', 'wrong rare needs-fix'),
  finding('B-2', 'minor', 'none rare needs-fix'),
  finding('B-5', 'minor', 'wrong rare needs-fix'),
  finding('B-6', 'minor', 'none rare self-fixed'),
];

describe('compareRankings', () => {
  const comparison = compareRankings(recorded, replayed);

  it('matches each recorded finding with the replayed one that holds its primary, so each row of the matrix adds up to the recorded count', () => {
    assert.deepEqual(comparison.matrix, { critical: { critical: 2, major: 2, minor: 0 }, major: { critical: 0, major: 1, minor: 0 }, minor: { critical: 0, major: 0, minor: 2 } });
    assert.deepEqual(comparison.changed.map(({ id, replayedId, from, to }) => [id, replayedId, from, to]), [['A-2', 'A-2', 'critical', 'major'], ['A-4', 'A-2', 'critical', 'major']]);
    assert.deepEqual([comparison.changed[0]!.recordedValues.recovery, comparison.changed[0]!.replayedValues.recovery], [{ kind: 'read', value: 'unnoticed' }, { kind: 'read', value: 'needs-fix' }], 'the values of both sides say what moved the severity');
  });

  it('names the findings that only the replay merged, and the ones it split off, which the matrix leaves out', () => {
    assert.deepEqual(comparison.joined, [{ id: 'A-2', recorded: ['A-2', 'A-4'] }]);
    assert.deepEqual(comparison.split, [{ id: 'A-3', severity: 'minor', recordedIn: 'A-2' }, { id: 'B-2', severity: 'minor', recordedIn: 'A-1' }]);
  });

  it('gives the agreement of the merged pairs, which does not depend on the primary, and none when neither ranking merged a pair', () => {
    // Recorded: A-1 B-1, A-1 B-2, B-1 B-2 and A-2 A-3. Replayed: A-1 B-1 and A-2 A-4.
    assert.deepEqual(comparison.pairs, { recorded: 4, replayed: 2, both: 1, jaccard: 0.2 });
    const apart = [finding('A-1', 'minor', ''), finding('A-2', 'minor', '')];
    assert.deepEqual(compareRankings(apart, apart).pairs, { recorded: 0, replayed: 0, both: 0, jaccard: null });
    assert.equal(compareRankings(recorded, recorded).pairs.jaccard, 1);
  });

  it('refuses a ranking that leaves a recorded finding out', () => {
    assert.throws(() => compareRankings(recorded, replayed.slice(1)), /holds no candidate A-1/);
  });
});

describe('renderRankingComparison', () => {
  const spend: Spend = { workers: 1, seconds: 61.25, costUsd: null, costUnreported: null, inputTokens: 900, cachedInputTokens: 0, outputTokens: null };
  const side = { runtime: 'codex', model: 'model-a', effort: 'high' };
  const replayedFacts = rankingFacts(replayed, () => 'PLAUSIBLE');
  const text = renderRankingComparison('run-1', { ...side, facts, spend }, { runtime: 'claude', model: 'model-b', effort: 'low', facts: replayedFacts, spend: { ...spend, workers: 2, costUsd: 0.5, costUnreported: 1 } }, compareRankings(recorded, replayed), { rolePrompt: false, task: true, scopeBlock: false });

  it('puts both rankings side by side and says what the replay changed', () => {
    for (const line of [
      'Recorded: codex model-a at effort high. Replayed: claude model-b at effort low.',
      'The role prompt of the replay is not the recorded one, its task, which lists the findings, is the recorded one, and its scope block, which gives the conventions, the account of the change and the patch, is not the recorded one, apart from the paths.',
      'A value is read from the words of the reason. "Not read" counts the reasons that give the axis no value, or more than one, as in `none to costly`. A value that a reason only names beside the one it takes does not count.',
      '| critical | 4 (57%) | 2 (25%) |',
      '| recovery | not read | 2 | 1 |',
      '| `critical` raised from `major` for `unnoticed` | 1 | 0 |',
      '- Recorded, A-4: critical, and the rubric gives minor for effect costly, reach common, recovery unnoticed.',
      '- Recorded, B-5: minor, and its values cannot all be read: effect wrong, reach rare, recovery not read.',
      '- Recorded, A-1 with B-1, B-2: CONFIRMED A-1 and PLAUSIBLE B-1, B-2.',
      '1 pair is in both rankings. The agreement of the merged pairs (Jaccard: the pairs in both over the pairs in either) is 0.20.',
      '| critical | 2 | 2 | 0 |',
      '- A-4, now in A-2: critical to major. Recorded: effect costly, reach common, recovery unnoticed. Replayed: effect wrong, reach common, recovery needs-fix.',
      '- A-2 holds the recorded findings A-2, A-4.',
      '- B-2, minor: the recorded run had merged it into A-1.',
    ]) assert.ok(text.split('\n').includes(line), `${line}\n\n${text}`);
  });

  it('keeps a number that the runtime did not report apart from zero', () => {
    for (const line of ['| Cached input tokens | 0 | 0 |', '| Output tokens | not reported | not reported |', '| USD | not reported | 0.50, and 1 worker reported none |']) assert.ok(text.split('\n').includes(line), `${line}\n\n${text}`);
  });
});
