import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { PersonOrigin, RecordedAnswer } from '../../src/checkpoint/answer-state.ts';
import { actsOf, demandAsks, demandOf, leavingResponseOf, type Demand } from '../../src/checkpoint/demand-state.ts';
import { demandReasons } from '../../src/review/vocabulary.ts';
import { askDecision, carriedEntry } from '../helpers/review-history.ts';
import { demandStateOf, recordedAnswer, type DemandParts, type Responses } from '../helpers/demand.ts';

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

describe('demandOf with the settings (R6, R8, R9, R20 of what a review asks)', () => {
  /** `decision` with the decider's origin `value`. */
  const decided = (decision: Record<string, unknown>, value: string): Record<string, unknown> => ({ ...decision, origin: { value, basis: 'b' }, match: null });
  const ranked = (...findings: [string, string][]): unknown[] => findings.map(([id, severity]) => ({ id, severity }));
  const judged = (id: string, value: string): Record<string, PersonOrigin> => ({ [id]: { id, value, note: null, at: '2026-12-06T01:00:00.000Z' } as PersonOrigin });
  const state = (decisions: unknown[], ranking: unknown[], responses: Responses | null, parts: DemandParts = {}) => demandStateOf({ decisions, ranking, responses, ...parts });
  const left = (name: string, value: string, later = value === 'follow-up', layer = 'repository'): Demand => ({ kind: 'nothing', reason: 'setting', setting: { name, value, layer } as Demand['setting'], kept: [], later });
  const both = (review: ReturnType<typeof state>, id: string): [Demand, Demand] => [demandOf(review, id), demandOf(review, id, 'decided')];

  it('reads a run that recorded no response as act, whatever the origin', () => {
    const review = state([decided(fix('A-1'), 'existing')], ranked(['A-1', 'major']), null);
    assert.deepEqual(both(review, 'A-1'), [plain('edit', 'fix'), plain('edit', 'fix')]);
  });

  it('leaves an existing finding by the response for its severity, follow-up in the list for a later change and leave not, and acts on act', () => {
    const decisions = [decided(fix('C-1'), 'existing'), decided(fix('M-1'), 'existing'), decided(ask('N-1', true), 'existing')];
    const review = state(decisions, ranked(['C-1', 'critical'], ['M-1', 'major'], ['N-1', 'minor']), { critical: 'follow-up', major: 'leave', layer: 'operator' });
    assert.deepEqual(both(review, 'C-1'), [left('findings.existing.critical', 'follow-up', true, 'operator'), left('findings.existing.critical', 'follow-up', true, 'operator')]);
    assert.deepEqual(both(review, 'M-1'), [left('findings.existing.major', 'leave', false, 'operator'), left('findings.existing.major', 'leave', false, 'operator')]);
    assert.deepEqual(both(review, 'N-1'), [plain('answer', 'question'), plain('answer', 'question')], 'minor is act');
  });

  it('leaves no finding the change made or made worse, and none the run did not rank', () => {
    const review = state([decided(fix('I-1'), 'introduced'), decided(fix('W-1'), 'worsened'), decided(fix('U-1'), 'existing')], ranked(['I-1', 'minor'], ['W-1', 'minor']), { minor: 'leave' });
    for (const id of ['I-1', 'W-1', 'U-1']) assert.deepEqual(both(review, id), [plain('edit', 'fix'), plain('edit', 'fix')], id);
  });

  it('reads the origin of a person in the view current and the origin as decided in the view decided', () => {
    const decisions = [decided(fix('A-1'), 'introduced'), decided(fix('B-1'), 'existing')];
    const review = state(decisions, ranked(['A-1', 'major'], ['B-1', 'major']), { major: 'follow-up' }, { personOrigins: { ...judged('A-1', 'existing'), ...judged('B-1', 'worsened') } });
    assert.deepEqual(both(review, 'A-1'), [left('findings.existing.major', 'follow-up'), plain('edit', 'fix')]);
    assert.deepEqual(both(review, 'B-1'), [plain('edit', 'fix'), left('findings.existing.major', 'follow-up')]);
  });

  it('lets an answer of a person apply before a setting, in the view current alone (R9)', () => {
    const decisions = [decided(ask('Q-1', false), 'existing'), decided(fix('D-1', { rule: 'r', source: 's', reason: 'x' }), 'existing')];
    const answers = [recordedAnswer('Q-1', { kind: 'option', option: 1 }), recordedAnswer('D-1', { kind: 'accept' })];
    const review = state(decisions, ranked(['Q-1', 'major'], ['D-1', 'major']), { major: 'leave' }, { answers });
    assert.deepEqual(both(review, 'Q-1'), [plain('edit', 'answer-edits'), left('findings.existing.major', 'leave')]);
    assert.deepEqual(both(review, 'D-1'), [plain('edit', 'fix'), left('findings.existing.major', 'leave')]);
  });

  it('lists a finding the decider left as outside the change for a later change by the response follow-up, and no other finding left', () => {
    const decisions = [decided(leave('O-1', 'outside-change-not-regression'), 'existing'), decided(leave('O-2', 'outside-change-not-regression'), 'existing'), decided(leave('T-1', 'intended'), 'existing')];
    const review = state(decisions, ranked(['O-1', 'major'], ['O-2', 'minor'], ['T-1', 'major']), { major: 'follow-up', minor: 'leave' });
    assert.deepEqual(both(review, 'O-1'), [{ ...plain('nothing', 'left'), later: true }, { ...plain('nothing', 'left'), later: true }]);
    assert.deepEqual(both(review, 'O-2'), [plain('nothing', 'left'), plain('nothing', 'left')]);
    assert.deepEqual(both(review, 'T-1'), [plain('nothing', 'left'), plain('nothing', 'left')]);
  });

  it('names the response that leaves a finding: its setting, or the response of a finding the decider left in the list for a later change, and none for a finding left otherwise or that acts', () => {
    const decisions = [decided(fix('S-1'), 'existing'), decided(fix('L-1'), 'existing'), decided(leave('O-1', 'outside-change-not-regression'), 'existing'), decided(leave('O-2', 'outside-change-not-regression'), 'existing'), decided(leave('T-1', 'intended'), 'existing'), decided(fix('A-1'), 'introduced')];
    const review = state(decisions, ranked(['S-1', 'major'], ['L-1', 'minor'], ['O-1', 'major'], ['O-2', 'minor'], ['T-1', 'major'], ['A-1', 'major']), { major: 'follow-up', minor: 'leave' });
    const leaving = (id: string) => leavingResponseOf(review, id, demandOf(review, id, 'decided'));
    assert.deepEqual(leaving('S-1'), { name: 'findings.existing.major', value: 'follow-up', layer: 'repository' });
    assert.deepEqual(leaving('L-1'), { name: 'findings.existing.minor', value: 'leave', layer: 'repository' });
    assert.deepEqual(leaving('O-1'), { name: 'findings.existing.major', value: 'follow-up', layer: 'repository' }, 'the decider left it, and no setting did');
    assert.equal(demandOf(review, 'O-1', 'decided').setting, null);
    assert.equal(leaving('O-2'), null, 'leave does not list it for a later change');
    assert.equal(leaving('T-1'), null, 'left as intended, so no response leaves it');
    assert.equal(leaving('A-1'), null, 'the change made it, so it acts');
  });

  it('leaves a finding and each finding its fix removes, or none of them (R8)', () => {
    const decisions = (b: string) => [decided(fix('A-1'), 'existing'), decided(leave('B-1', 'superseded', 'A-1'), b)];
    const kept = state(decisions('existing'), ranked(['A-1', 'major'], ['B-1', 'minor']), { major: 'leave' });
    assert.deepEqual(both(kept, 'A-1'), [{ ...plain('edit', 'fix'), kept: ['B-1'] }, { ...plain('edit', 'fix'), kept: ['B-1'] }], 'B-1 is minor, which acts');
    assert.deepEqual(both(kept, 'B-1'), [plain('edit', 'removed-by-fix'), plain('edit', 'removed-by-fix')]);
    const all = state(decisions('existing'), ranked(['A-1', 'major'], ['B-1', 'minor']), { major: 'leave', minor: 'follow-up' });
    assert.deepEqual(both(all, 'A-1'), [left('findings.existing.major', 'leave'), left('findings.existing.major', 'leave')]);
    assert.deepEqual(both(all, 'B-1'), [left('findings.existing.minor', 'follow-up'), left('findings.existing.minor', 'follow-up')]);
    const actsOnA = state(decisions('existing'), ranked(['A-1', 'major'], ['B-1', 'minor']), { minor: 'follow-up' });
    assert.deepEqual(both(actsOnA, 'B-1'), [plain('edit', 'removed-by-fix'), plain('edit', 'removed-by-fix')], 'the review asks for A-1, whose fix removes B-1');
    const judgedB = state(decisions('existing'), ranked(['A-1', 'major'], ['B-1', 'minor']), { major: 'leave', minor: 'follow-up' }, { personOrigins: judged('B-1', 'introduced') });
    assert.deepEqual(both(judgedB, 'A-1'), [{ ...plain('edit', 'fix'), kept: ['B-1'] }, left('findings.existing.major', 'leave')], 'a person said the change made B-1');
    assert.deepEqual(both(judgedB, 'B-1'), [plain('edit', 'removed-by-fix'), left('findings.existing.minor', 'follow-up')]);
  });

  it('gives a decision that a person contradicts no decision that applies, in the view current alone (R20)', () => {
    const decisions = [decided(leave('O-1', 'outside-change-not-regression'), 'existing'), decided(leave('O-2', 'outside-change-not-regression'), 'existing'), decided(leave('T-1', 'intended'), 'existing')];
    const review = state(decisions, ranked(['O-1', 'major'], ['O-2', 'major'], ['T-1', 'major']), null, { personOrigins: { ...judged('O-1', 'introduced'), ...judged('O-2', 'existing'), ...judged('T-1', 'worsened') } });
    assert.deepEqual(both(review, 'O-1'), [plain('undecided', 'contradicted'), plain('nothing', 'left')], 'also in a run that recorded no response');
    assert.deepEqual(both(review, 'O-2'), [plain('nothing', 'left'), plain('nothing', 'left')]);
    assert.deepEqual(both(review, 'T-1'), [plain('nothing', 'left'), plain('nothing', 'left')], 'a leave for another reason does not say where the defect came from');
  });

  it('applies a carried origin as an origin of a person, and as the origin as decided, below an origin of a person in the run (R23)', () => {
    const match = { run: 'run-0', finding: 'X-1', reason: 'the same division' };
    const decisions = [{ ...decided(fix('A-1'), 'introduced'), match }, { ...decided(fix('B-1'), 'introduced'), match }];
    const review = state(decisions, ranked(['A-1', 'major'], ['B-1', 'major']), { major: 'follow-up' }, { carried: [carriedEntry('run-0', 'X-1', 'existing')] as never, personOrigins: judged('B-1', 'introduced') });
    assert.deepEqual(both(review, 'A-1'), [left('findings.existing.major', 'follow-up'), left('findings.existing.major', 'follow-up')]);
    assert.deepEqual(both(review, 'B-1'), [plain('edit', 'fix'), left('findings.existing.major', 'follow-up')]);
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

describe('demandAsks (Table 4 of the design of the review that gives requests)', () => {
  it('asks for a fix of the finding, an answer and a new review, and for no other reason of a demand', () => {
    const kinds: Readonly<Record<Demand['reason'], Demand['kind']>> = { fix: 'edit', 'answer-edits': 'edit', 'removed-by-fix': 'edit', question: 'answer', left: 'nothing', 'answer-keeps': 'nothing', setting: 'nothing', 'no-decision': 'undecided', contradicted: 'undecided' };
    assert.deepEqual(demandReasons.filter((reason) => demandAsks(plain(kinds[reason], reason))), ['fix', 'answer-edits', 'question', 'contradicted']);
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
