import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { RecordedAnswer } from '../../src/checkpoint/answer-state.ts';
import { actsOf, demandOf, type Demand } from '../../src/checkpoint/demand-state.ts';
import { askDecision } from '../helpers/review-history.ts';
import { demandStateOf, recordedAnswer } from '../helpers/demand.ts';

const fix = (id: string, departure: object | null = null): Record<string, unknown> => ({ id, decision: 'fix', grounds: 'g', fix: { approach: 'a', rejected: [] }, leave: null, ask: null, departure, settled: [], origin: null });
const leave = (id: string, reason: string, supersededBy: string | null = null): Record<string, unknown> => ({ id, decision: 'leave', grounds: 'g', fix: null, leave: { reason, supersededBy }, ask: null, departure: null, settled: [], origin: null });
const ask = (id: string, edits: boolean): Record<string, unknown> => ({ ...askDecision(id, edits), settled: [], origin: null });

/** A demand with no setting, none kept and not in the list for a later change. */
const plain = (kind: Demand['kind'], reason: Demand['reason']): Demand => ({ kind, reason, setting: null, kept: [], later: false });

describe('demandOf with the rules from before the settings (step 4 of the design)', () => {
  const option = (option: number): RecordedAnswer => recordedAnswer('A-1', { kind: 'option', option });
  // Each row: the decision, the answers, the demand as it stands, and the demand as decided.
  const rows: [string, Record<string, unknown>, RecordedAnswer[], Demand, Demand][] = [
    ['a fix', fix('A-1'), [], plain('edit', 'fix'), plain('edit', 'fix')],
    ['a fix whose departure a person accepted', fix('A-1', { rule: 'r', source: 's', reason: 'x' }), [recordedAnswer('A-1', { kind: 'accept' })], plain('edit', 'fix'), plain('edit', 'fix')],
    ['a fix whose departure a person rejected', fix('A-1', { rule: 'r', source: 's', reason: 'x' }), [recordedAnswer('A-1', { kind: 'reject' })], plain('edit', 'fix'), plain('edit', 'fix')],
    ['a leave as superseded', leave('A-1', 'superseded', 'B-1'), [], plain('edit', 'removed-by-fix'), plain('edit', 'removed-by-fix')],
    ['a leave outside the change', leave('A-1', 'outside-change-not-regression'), [], plain('nothing', 'left'), plain('nothing', 'left')],
    ['a leave as intended', leave('A-1', 'intended'), [], plain('nothing', 'left'), plain('nothing', 'left')],
    ['a leave as settled', leave('A-1', 'settled'), [], plain('nothing', 'left'), plain('nothing', 'left')],
    ['an ask nobody answered, whose default edits', ask('A-1', true), [], plain('answer', 'question'), plain('answer', 'question')],
    ['an ask nobody answered, whose default keeps the code', ask('A-1', false), [], plain('answer', 'question'), plain('answer', 'question')],
    ['an ask answered with an option that keeps the code', ask('A-1', false), [option(0)], plain('nothing', 'answer-keeps'), plain('answer', 'question')],
    ['an ask answered with an option that edits', ask('A-1', false), [option(1)], plain('edit', 'answer-edits'), plain('answer', 'question')],
    ['an ask answered twice, the last answer standing', ask('A-1', false), [option(1), option(0)], plain('nothing', 'answer-keeps'), plain('answer', 'question')],
  ];
  for (const [name, decision, answers, current, decided] of rows) {
    it(`gives ${name} its demand in each view`, () => {
      const review = demandStateOf({ decisions: [decision, fix('B-1')], answers });
      assert.deepEqual(demandOf(review, 'A-1'), current);
      assert.deepEqual(demandOf(review, 'A-1', 'current'), current, 'the view current is the default');
      assert.deepEqual(demandOf(review, 'A-1', 'decided'), decided);
    });
  }

  it('asks for a decision for a finding with no decision, also in a run with no decision at all', () => {
    assert.deepEqual(demandOf(demandStateOf({ decisions: [fix('B-1')] }), 'A-1'), plain('undecided', 'no-decision'));
    assert.deepEqual(demandOf(demandStateOf(), 'A-1', 'decided'), plain('undecided', 'no-decision'));
  });
});

describe('actsOf (Table 2 of the design)', () => {
  it('acts for a fix and a question, as decided, and for no finding left, removed by another fix, or not decided', () => {
    const review = demandStateOf({
      decisions: [fix('F-1'), ask('Q-1', false), ask('Q-2', true), leave('L-1', 'intended'), leave('S-1', 'superseded', 'F-1')],
      answers: [recordedAnswer('Q-1', { kind: 'option', option: 0 })],
    });
    assert.deepEqual(['F-1', 'Q-1', 'Q-2', 'L-1', 'S-1', 'N-1'].map((id) => actsOf(review, id)), [true, true, true, false, false, false]);
  });
});

describe('the one place of the rules (TD2 of the design)', () => {
  /** Every source file of the engine, by its path from the repository root. */
  const sources = (directory: string): string[] => readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? sources(path) : entry.name.endsWith('.ts') ? [path] : [];
  });
  const files = [...sources('src'), ...sources('scripts')].map((path) => ({ path, text: readFileSync(path, 'utf8') }));

  it('has no reader of asksToAct, which the demand replaces', () => {
    assert.deepEqual(files.filter((file) => /\basksToAct\b/.test(file.text)).map((file) => file.path), []);
  });

  it('has no reader of routeOfDecision outside its module', () => {
    assert.deepEqual(files.filter((file) => /\brouteOfDecision\b/.test(file.text)).map((file) => file.path), [join('src', 'checkpoint', 'fix-state.ts')]);
    assert.doesNotMatch(readFileSync(join('src', 'checkpoint', 'fix-state.ts'), 'utf8'), /export function routeOfDecision/);
  });
});
