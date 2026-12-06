import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { decisionOf, decisionsVersionOf, originOf, ownPersonOrigin, passKey, passNumber, passOf, type AnswerPass, type PersonOrigin } from '../../src/checkpoint/answer-state.ts';
import type { CarriedEntry, FoldedDecision, ReportWritten } from '../../src/checkpoint/events.ts';

/** An answer pass over `ids`; the report it took the place of plays no part in finding it. */
const pass = (...ids: string[]): AnswerPass => ({ ids, at: '2026-10-12T00:00:00.000Z', reportBefore: {} as ReportWritten, openedAt: { answer: 0, checks: 0 } });

describe('answer pass keys', () => {
  it('reads back the number of every key passKey spells', () => {
    for (const n of [1, 2, 9, 10, 123]) assert.equal(passNumber(passKey(n)), n);
  });

  it('reads no number from a key passKey does not spell', () => {
    for (const key of ['pass-0', 'pass-01', 'pass-', 'pass-1a', 'pass-1.5', 'pass--1', ' pass-1', 'pass-1 ', 'c1-1', 'PASS-1', '']) assert.equal(passNumber(key), null, key);
  });

  it('finds the pass a key names by its number', () => {
    const passes = [pass('A-1'), pass('B-1'), pass('C-1')];
    assert.equal(passOf({ answerPasses: passes }, passKey(1)), passes[0]);
    assert.equal(passOf({ answerPasses: passes }, passKey(3)), passes[2]);
  });

  it('finds no pass for a number past the last pass, or for a key that is no pass key', () => {
    const passes = [pass('A-1')];
    assert.equal(passOf({ answerPasses: passes }, passKey(2)), null);
    assert.equal(passOf({ answerPasses: [] }, passKey(1)), null);
    assert.equal(passOf({ answerPasses: passes }, 'pass-01'), null);
    assert.equal(passOf({ answerPasses: passes }, 'c1-1'), null);
  });
});

describe('decisionOf', () => {
  const decisions = [{ id: 'A-1', decision: 'fix' }, { id: 'B-1', decision: 'leave' }];

  it('finds the decision of a finding by its id', () => {
    assert.equal(decisionOf({ decisions }, 'B-1'), decisions[1]);
    assert.equal(decisionOf({ decisions }, 'A-1'), decisions[0]);
  });

  it('finds none for a finding with no decision, or for a review that has no decisions yet', () => {
    assert.equal(decisionOf({ decisions }, 'C-1'), undefined);
    assert.equal(decisionOf({ decisions: [] }, 'A-1'), undefined);
    assert.equal(decisionOf({ decisions: null }, 'A-1'), undefined);
  });
});

describe('decisionsVersionOf (R23 of what a review asks)', () => {
  it('gives version 4 to a run that carried an earlier judgment of its pull request', () => {
    const entry = { run: 'run-1', finding: 'A-1', number: 1, summary: 'parse reads a null', place: { file: 'src/a.ts', line: 4 }, value: 'existing', note: null, at: '2026-10-12T00:00:00.000Z' } as unknown as CarriedEntry;
    assert.equal(decisionsVersionOf({ carried: [entry] }), 4);
  });

  it('gives version 3 to a run that carried none, and to one that recorded no carry at all', () => {
    assert.equal(decisionsVersionOf({ carried: [] }), 3);
    assert.equal(decisionsVersionOf({ carried: null }), 3);
  });
});

describe('ownPersonOrigin (R24 of what a review asks)', () => {
  const decisions = [{ id: 'A-1', decision: 'fix', origin: { value: 'introduced', basis: 'compared the base with the head' }, match: { run: 'run-0', finding: 'OLD-1', reason: 'the same read' } }] as unknown as FoldedDecision[];
  const carried = [{ run: 'run-0', finding: 'OLD-1', number: 1, value: 'existing', note: null, at: '2026-12-05T00:00:00.000Z' }] as unknown as CarriedEntry[];
  const judged = { value: 'existing', note: 'the base has it', at: '2026-12-06T00:00:00.000Z' } as unknown as PersonOrigin;

  it('gives the origin a person recorded in this run, also over the earlier judgment its decision matched', () => {
    assert.deepEqual(ownPersonOrigin({ decisions, carried, personOrigins: { 'A-1': judged }, addedLines: [] }, 'A-1'), { value: 'existing', note: 'the base has it', at: '2026-12-06T00:00:00.000Z', carried: null });
  });

  it('gives none for an origin an earlier run carried, though originOf names a person for it, and none for a finding no person judged', () => {
    const review = { decisions, carried, personOrigins: {}, addedLines: [] };
    assert.equal(originOf(review, 'A-1')?.by, 'person');
    assert.equal(ownPersonOrigin(review, 'A-1'), null);
    assert.equal(ownPersonOrigin({ ...review, carried: null }, 'A-1'), null);
    assert.equal(ownPersonOrigin(review, 'B-1'), null);
  });
});
