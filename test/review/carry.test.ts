import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Checkpoint } from '../../src/checkpoint/checkpoint.ts';
import type { CarriedEntry } from '../../src/checkpoint/events.ts';
import type { RunState } from '../../src/checkpoint/fold.ts';
import { StructuralCheckError } from '../../src/review/errors.ts';
import { earlierJudgments } from '../../src/review/earlier-judgments.ts';
import { deciderFindings, matchedDecisions } from '../../src/review/phases.ts';
import { checkDecisions, deciderOutputSchema, deciderOutputSchemaFor, deciderOutputSchemaV2, type DeciderOutputV2 } from '../../src/review/schemas.ts';
import { rankedFindings } from '../../src/review/state.ts';
import { deciderTask } from '../../src/review/tasks.ts';
import { deciderAnswer } from '../helpers/fake-runtime.ts';
import { carriedEntry, readOnlyReported, respondingPullRequest, withCarried } from '../helpers/review-history.ts';

// R22, R23 and R25 of what a review asks: the carry of a person's origin into a later run of the same pull request.

/** The state of `history` as run `id`, created at `minute`, its scope naming pull request `number` of `owner`, each person's origin recorded at the minute `at` gives it. */
function runOf(state: RunState, id: string, minute: number, change: { readonly number?: number | null; readonly owner?: string; readonly at?: Readonly<Record<string, number>> } = {}): RunState {
  const scope = state.scope!;
  const pullRequest = change.number === null ? null : { ...scope.pullRequest!, number: change.number ?? scope.pullRequest!.number, owner: change.owner ?? scope.pullRequest!.owner };
  const review = state.review!;
  const personOrigins = Object.fromEntries(Object.entries(review.personOrigins).map(([finding, person]) => [finding, { ...person, at: `2026-12-0${String(change.at?.[finding] ?? minute).padStart(1, '0')}T00:00:00.000Z` }]));
  return { ...state, id, createdAt: `2026-12-01T00:${String(minute).padStart(2, '0')}:00.000Z`, scope: { ...scope, pullRequest }, review: { ...review, personOrigins } };
}

/** A checkpoint whose runs are `runs`, in the order they were created, as `readableRuns` lists them. */
const checkpointOf = (runs: readonly RunState[]): Checkpoint => ({ listRuns: () => runs, engine: '0.0.0-test' }) as unknown as Checkpoint;

/** A run of pull request #42 with RIPPLE-1 and SWEEP-1, each person's origin `judged` gives recorded on it. */
function judged(origins: Readonly<Record<string, string>>, history = respondingPullRequest()): RunState {
  for (const [id, value] of Object.entries(origins)) history.add('origin.judged', { id, value, note: id === 'RIPPLE-1' ? 'the change added the read' : null });
  return history.fold();
}

describe('earlierJudgments (R22)', () => {
  it('gives an entry for each finding a person judged in an earlier run of the same pull request, the newest first, with what the decider of that run recorded', () => {
    const first = runOf(judged({ 'RIPPLE-1': 'introduced', 'SWEEP-1': 'introduced' }), 'run-a', 1, { at: { 'RIPPLE-1': 2, 'SWEEP-1': 3 } });
    const other = runOf(judged({ 'RIPPLE-1': 'existing' }), 'run-b', 2, { number: 43 });
    const unscoped = runOf(judged({ 'RIPPLE-1': 'existing' }), 'run-c', 3, { number: null });
    const current = runOf(respondingPullRequest().fold(), 'run-d', 4, { owner: 'OCTO' });
    const later = runOf(judged({ 'RIPPLE-1': 'existing' }), 'run-e', 5);
    const { entries, leftOut } = earlierJudgments(checkpointOf([first, other, unscoped, current, later]), current, () => {});
    assert.equal(leftOut, 0);
    assert.deepEqual(entries, [
      { run: 'run-a', finding: 'SWEEP-1', number: 2, summary: 'extract the helper', place: null, value: 'introduced', note: null, at: '2026-12-03T00:00:00.000Z', decider: { value: 'existing', basis: 'compared the base with the head at src/a.ts:4 (existing)' }, follows: null },
      { run: 'run-a', finding: 'RIPPLE-1', number: 1, summary: 'null dereference', place: { file: 'src/a.ts', line: 4 }, value: 'introduced', note: 'the change added the read', at: '2026-12-02T00:00:00.000Z', decider: { value: 'introduced', basis: 'compared the base with the head at src/a.ts:4 (introduced)' }, follows: null },
    ]);
  });

  it('keeps an earlier judgment that a later run matched and a person judged again, and the later entry names the one it follows', () => {
    const first = runOf(judged({ 'RIPPLE-1': 'introduced' }), 'run-a', 1, { at: { 'RIPPLE-1': 2 } });
    const matched = withCarried(respondingPullRequest(), [carriedEntry('run-a', 'RIPPLE-1', 'introduced')], { 'RIPPLE-1': { run: 'run-a', finding: 'RIPPLE-1', reason: 'the same read of the null' } });
    const second = runOf(judged({ 'RIPPLE-1': 'existing' }, matched), 'run-b', 2, { at: { 'RIPPLE-1': 4 } });
    const current = runOf(respondingPullRequest().fold(), 'run-c', 3);
    const { entries } = earlierJudgments(checkpointOf([first, second, current]), current, () => {});
    assert.deepEqual(entries.map((entry) => [entry.run, entry.finding, entry.value, entry.follows]), [['run-b', 'RIPPLE-1', 'existing', { run: 'run-a', finding: 'RIPPLE-1' }], ['run-a', 'RIPPLE-1', 'introduced', null]]);
  });

  it('keeps the newest 50 and counts the rest, and gives none to a run whose scope names no pull request', () => {
    const runs = Array.from({ length: 26 }, (_, index) => runOf(judged({ 'RIPPLE-1': 'existing', 'SWEEP-1': 'introduced' }), `run-${String(index).padStart(2, '0')}`, index, { at: { 'RIPPLE-1': 1, 'SWEEP-1': 1 } }));
    const dated = runs.map((run, index) => ({ ...run, review: { ...run.review!, personOrigins: Object.fromEntries(Object.entries(run.review!.personOrigins).map(([id, person]) => [id, { ...person, at: new Date(Date.UTC(2026, 11, 1, 0, index, id === 'SWEEP-1' ? 30 : 0)).toISOString() }])) } }));
    const current = runOf(respondingPullRequest().fold(), 'run-now', 59);
    const { entries, leftOut } = earlierJudgments(checkpointOf([...dated, current]), current, () => {});
    assert.equal(entries.length, 50);
    assert.equal(leftOut, 2);
    assert.deepEqual(entries.slice(0, 2).map((entry) => [entry.run, entry.finding]), [['run-25', 'SWEEP-1'], ['run-25', 'RIPPLE-1']]);
    assert.deepEqual(entries.at(-1)!.run, 'run-01');
    assert.deepEqual(earlierJudgments(checkpointOf([...dated, current]), runOf(current, 'run-now', 59, { number: null }), () => {}), { entries: [], leftOut: 0 });
  });

  it('keeps the newer of judgments recorded in the same millisecond when the limit cuts through them, the later run first and, within a run, the later judgment', () => {
    const runs = Array.from({ length: 26 }, (_, index) => runOf(judged({ 'RIPPLE-1': 'existing', 'SWEEP-1': 'introduced' }), `run-${String(index).padStart(2, '0')}`, index, { at: { 'RIPPLE-1': 1, 'SWEEP-1': 1 } }));
    const current = runOf(respondingPullRequest().fold(), 'run-now', 59);
    const { entries, leftOut } = earlierJudgments(checkpointOf([...runs, current]), current, () => {});
    assert.equal(entries.length, 50);
    assert.equal(leftOut, 2);
    assert.deepEqual(entries.slice(0, 2).map((entry) => [entry.run, entry.finding]), [['run-25', 'SWEEP-1'], ['run-25', 'RIPPLE-1']]);
    assert.deepEqual(entries.at(-1)!.run, 'run-01');
    assert.ok(entries.every((entry) => entry.run !== 'run-00'), 'the oldest run of the tie is the one left out');
  });
});

/** The earlier judgments of the tests below: RIPPLE-1 judged `introduced`, then OLD-1 judged `existing`, the newest first. */
const entries = [carriedEntry('run-0', 'OLD-1', 'existing', { number: 3, at: '2026-12-05T01:00:00.000Z', note: 'the base has it' }), carriedEntry('run-0', 'RIPPLE-1', 'introduced')] as unknown as CarriedEntry[];

describe('the task of the decider with earlier judgments (R23, R25)', () => {
  const findings = deciderFindings(readOnlyReported().fold().review!);

  it('gives no part and no match in a run with no entry, the bytes of the task before the carry', () => {
    const task = deciderTask(findings, []);
    assert.equal(deciderTask(findings, [], []), task);
    assert.doesNotMatch(task, /Earlier judgments|`match`/);
  });

  it('lists each entry by its index, the newest first, with the question, the rules and the part of the answer', () => {
    const task = deciderTask(findings, [], entries);
    assert.match(task, /^### Earlier judgments of this pull request\n\nIn earlier reviews of this pull request, a person recorded the origin of a finding\. These are those 2 judgments, numbered \[0\] to \[1\], the newest first\./m);
    assert.match(task, /^\[0\] finding 3 of run run-0, at src\/a\.ts:4: parse reads a null on an empty input\n {4}the origin a person recorded on 2026-12-05T01:00:00\.000Z: `existing`; the person's note: the base has it\n {4}the origin that run's decider recorded: `existing`: the base holds the same division at src\/a\.ts:4$/m);
    assert.match(task, /^\[1\] finding 1 of run run-0, at src\/a\.ts:4: /m);
    assert.match(task, /When you are not sure, give the match only if the origin of the person asks more of the change than your own `origin`\./);
    assert.match(task, /^- A judgment `existing` matches one finding at most\./m);
    assert.match(task, /Change the decision, and keep the match\./);
    assert.match(task, /`match` gives the `index` of the earlier judgment that names the same defect and its `reason`, as above, or null, for every decision\. Every index appears exactly once\./);
    assert.ok(task.indexOf('### Earlier judgments') > task.indexOf('The engine refuses an answer that breaks one of these:'), 'after the part of the origin');
  });
});

describe('the answer of the decider with earlier judgments (R23, R25)', () => {
  const review = readOnlyReported().fold().review!;
  const findings = rankedFindings(review);
  const choices = findings.map((entry) => entry.choices);
  const answer = (matches: readonly ({ index: number; reason: string } | null)[], decided: readonly Record<string, unknown>[] = [{}, { decision: 'leave' }]): DeciderOutputV2 => deciderAnswer(decided.map((decision, position) => ({ ...decision, match: matches[position] ?? null }))) as DeciderOutputV2;
  const refusal = (output: DeciderOutputV2): string => {
    try {
      checkDecisions(output, choices, entries);
    } catch (error) {
      if (error instanceof StructuralCheckError) return error.message;
      throw error;
    }
    return 'accepted';
  };

  it('takes the schema with a match only in a run whose event has an entry', () => {
    assert.equal(deciderOutputSchemaFor(entries), deciderOutputSchemaV2);
    assert.equal(deciderOutputSchemaFor([]), deciderOutputSchema);
    assert.equal(deciderOutputSchemaFor(null), deciderOutputSchema);
    assert.equal(deciderOutputSchema.safeParse(answer([null, null])).success, false, 'version 1 refuses a match');
    assert.equal(deciderOutputSchemaV2.safeParse(answer([{ index: 1, reason: 'the same read' }, null])).success, true);
    assert.equal(deciderOutputSchemaV2.safeParse(deciderAnswer([{}, { decision: 'leave' }])).success, false, 'version 2 needs a match, null or not');
  });

  it('accepts a match of each finding, and 2 matches of one judgment introduced', () => {
    assert.equal(refusal(answer([{ index: 1, reason: 'the same read' }, { index: 0, reason: 'the same helper' }])), 'accepted');
    assert.equal(refusal(answer([{ index: 1, reason: 'the same read' }, { index: 1, reason: 'the same read, at its second site' }], [{}, {}])), 'accepted');
  });

  it('refuses a match that names no judgment, a blank reason, 2 matches of one judgment existing, and a decision left as outside the change whose match says the change made it', () => {
    assert.match(refusal(answer([{ index: 2, reason: 'the same read' }, null])), /^Decision \[0\] matches earlier judgment \[2\], but the task numbers its earlier judgments \[0\] to \[1\]$/);
    assert.match(refusal(answer([{ index: 1, reason: ' . ' }, null])), /^Decision \[0\], matched to earlier judgment \[1\], gives a match whose reason is blank/);
    assert.match(refusal(answer([{ index: 0, reason: 'the same read' }, { index: 0, reason: 'the same helper' }], [{}, {}])), /^Decisions \[0\] and \[1\] each match earlier judgment \[0\], whose judgment `existing` names one finding at most/);
    assert.match(refusal(answer([null, { index: 1, reason: 'the same helper' }])), /^Decision \[1\], matched to earlier judgment \[1\], is left as `outside-change-not-regression`, and its match names an earlier judgment of a person, `introduced`: .+ keep the match$/);
  });

  it('records each match by the run and the finding of its judgment', () => {
    const decided = matchedDecisions(answer([{ index: 1, reason: 'the same read' }, null]), findings, entries);
    assert.deepEqual(decided.map((decision) => [decision.id, decision.match]), [['RIPPLE-1', { run: 'run-0', finding: 'RIPPLE-1', reason: 'the same read' }], ['SWEEP-1', null]]);
  });
});
