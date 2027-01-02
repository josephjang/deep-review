import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { compareSweeps, nearLines, placeRule, type SweepCandidate } from '../../src/replay/sweep-facts.ts';

const at = (id: string, file: string, line: number): SweepCandidate => ({ id, angle: 'DESIGN', file, line, summary: id, detail: id, duplicateOf: null, verdict: null, unverified: false, evidence: null, finding: null });

describe('compareSweeps', () => {
  it('matches the candidates of one file that are at most the near lines apart, before and after, and no others', () => {
    const recorded = [at('SWEEP-1', 'src/a.ts', 20)];
    const replayed = [at('SWEEP-1', 'src/a.ts', 20 - nearLines - 1), at('SWEEP-2', 'src/a.ts', 20 - nearLines), at('SWEEP-3', 'src/a.ts', 20 + nearLines), at('SWEEP-4', 'src/a.ts', 20 + nearLines + 1), at('SWEEP-5', 'src/b.ts', 20)];
    assert.deepEqual(compareSweeps(recorded, replayed), {
      rule: placeRule,
      recorded: [{ id: 'SWEEP-1', samePlace: ['SWEEP-2', 'SWEEP-3'] }],
      replayed: [{ id: 'SWEEP-1', samePlace: [] }, { id: 'SWEEP-2', samePlace: ['SWEEP-1'] }, { id: 'SWEEP-3', samePlace: ['SWEEP-1'] }, { id: 'SWEEP-4', samePlace: [] }, { id: 'SWEEP-5', samePlace: [] }],
      recordedWithoutMatch: [],
      replayedWithoutMatch: ['SWEEP-1', 'SWEEP-4', 'SWEEP-5'],
    });
  });

  it('lets one replayed candidate match several recorded ones, and names each candidate of a side whose other side is empty', () => {
    const recorded = [at('SWEEP-1', 'src/a.ts', 1), at('SWEEP-2', 'src/a.ts', 3)];
    assert.deepEqual(compareSweeps(recorded, [at('SWEEP-1', 'src/a.ts', 2)]).replayed, [{ id: 'SWEEP-1', samePlace: ['SWEEP-1', 'SWEEP-2'] }]);
    const { recordedWithoutMatch, replayedWithoutMatch } = compareSweeps(recorded, []);
    assert.deepEqual([recordedWithoutMatch, replayedWithoutMatch], [['SWEEP-1', 'SWEEP-2'], []]);
  });
});
