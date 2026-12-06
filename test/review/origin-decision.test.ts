import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CandidateChoice } from '../../src/checkpoint/events.ts';
import { StructuralCheckError } from '../../src/review/errors.ts';
import { checkDecisions, deciderOutputSchema, type DeciderOutput } from '../../src/review/schemas.ts';
import { deciderTask } from '../../src/review/tasks.ts';
import { leaveReasons, origins } from '../../src/review/vocabulary.ts';
import { deciderAnswer, type DecidedFinding } from '../helpers/fake-runtime.ts';

const parsed = (decided: readonly DecidedFinding[]): DeciderOutput => deciderOutputSchema.parse(deciderAnswer(decided));
/** A task of `count` findings of one candidate each, none of whose verifiers named a choice for the author. */
const unnamed = (count: number): CandidateChoice[][] => Array.from({ length: count }, (_, at) => [{ id: `RIPPLE-${String(at + 1)}`, choice: null }]);
const withBasis = (output: DeciderOutput, index: number, basis: string): DeciderOutput => ({ decisions: output.decisions.map((entry) => (entry.index === index ? { ...entry, origin: { ...entry.origin, basis } } : entry)) });
const task = deciderTask([{ id: 'A-1', severity: 'minor', verdict: 'CONFIRMED', summary: 's', reason: 'r', candidates: [] }]);

describe('the origin in the decider\'s answer and its check (R1, R3, R6 of the origin of a finding)', () => {
  it('needs an origin of one of the 3 values and a basis of 1 to 400 characters in each decision', () => {
    const answer = deciderAnswer([{}]) as { decisions: Record<string, unknown>[] };
    const accepts = (origin: unknown): boolean => deciderOutputSchema.safeParse({ decisions: [{ ...answer.decisions[0], origin }] }).success;
    for (const value of origins) assert.equal(accepts({ value, basis: 'b' }), true, value);
    assert.equal(accepts(undefined), false);
    assert.equal(accepts(null), false);
    assert.equal(accepts({ value: 'old', basis: 'b' }), false);
    assert.equal(accepts({ value: 'existing', basis: '' }), false);
    assert.equal(accepts({ value: 'existing', basis: 'b'.repeat(401) }), false);
    assert.equal(accepts({ value: 'existing' }), false);
  });

  it('accepts a fix, an ask and each leave with each value, but a leave outside the change with only existing', () => {
    for (const origin of origins) {
      const decided: DecidedFinding[] = [{ origin }, { decision: 'ask', origin }, ...leaveReasons.filter((reason) => reason !== 'outside-change-not-regression').map((reason): DecidedFinding => (reason === 'superseded' ? { decision: 'leave', reason, supersededBy: 0, origin } : { decision: 'leave', reason, origin }))];
      assert.doesNotThrow(() => checkDecisions(parsed(decided), unnamed(decided.length)), origin);
    }
    assert.doesNotThrow(() => checkDecisions(parsed([{ decision: 'leave', origin: 'existing' }]), unnamed(1)));
  });

  it('refuses a leave outside the change whose origin is introduced or worsened, naming the decision and telling it to change the decision first', () => {
    for (const origin of ['introduced', 'worsened'] as const) {
      assert.throws(() => checkDecisions(parsed([{}, { decision: 'leave', origin }]), unnamed(2)), (error: unknown) => error instanceof StructuralCheckError && error.message.startsWith(`Decision [1] is left as \`outside-change-not-regression\` with the origin \`${origin}\`, and that reason needs \`existing\``) && error.message.includes('change the decision first'), origin);
    }
  });

  it('refuses a blank basis, and names it with every other fault of the answer', () => {
    assert.throws(() => checkDecisions(withBasis(parsed([{}]), 0, ' .. '), unnamed(1)), (error: unknown) => error instanceof StructuralCheckError && error.message === 'Decision [0] gives an origin whose basis is blank; state in one sentence what you compared, and cite it');
    assert.throws(() => checkDecisions(withBasis(parsed([{ decision: 'leave', origin: 'worsened' }, { decision: 'ask', edits: true }]), 1, '.'), unnamed(2)), (error: unknown) => error instanceof StructuralCheckError && /^The answer breaks 2 rules: Decision \[0\] is left as `outside-change-not-regression`.*; Decision \[1\] gives an origin whose basis is blank/.test(error.message));
  });
});

describe('the origin in the decider\'s task (R2 to R4, R6, R13 of the origin of a finding)', () => {
  it('asks the question of R2 and defines the 3 values in the order of R4, so a run with older prompts is told them too', () => {
    assert.match(task, /answer one question: without the change, does the same failure happen\?/);
    assert.match(task, /For a finding that names no failure, such as a broken convention or a cost, ask if what it names is there, to the same degree, without the change\./);
    const defined = task.slice(task.indexOf('The origin of each finding'), task.indexOf('The `basis` of the origin'));
    assert.deepEqual([...defined.matchAll(/^- `([a-z]+)`: /gm)].map((match) => match[1]), ['introduced', 'worsened', 'existing']);
    assert.match(task, /^- `existing`: yes, on the path the finding names, with the same result: the change did not change it\.$/m);
    assert.match(task, /^- `worsened`: yes, but only on another path or with a smaller result: the change adds a path to the failure or makes its result worse\.$/m);
    assert.match(task, /^- `introduced`: no: no path of the code without the change reaches the failure/m);
  });

  it('states the 2 forms of a citation of the base and forbids the path of a frozen before state', () => {
    assert.ok(task.includes('A file the patch does not change reads the same at base and head: cite it as `file:line`.'));
    assert.ok(task.includes('For a file the patch changes, cite the line of the base as `<base>:file:line`, with the short form of the base commit the scope block names.'));
    assert.ok(task.includes('Never cite the path of a frozen before state: no one else can open it.'));
    assert.ok(task.includes('When you cannot cite the base, do not give `existing`: give `worsened` if the change adds a path to the failure or makes its result worse, else `introduced`, and say in the basis that you found no such place.'));
  });

  it('states the rule for 2 values that fit and the rules the engine refuses an answer by', () => {
    assert.ok(task.includes('When two values fit, give the one that asks more of the change, in this order: `introduced`, `worsened`, `existing`; and name the other in the basis. A finding with members takes the value of the member that asks the most.'));
    assert.match(task, /^- A finding left as `outside-change-not-regression` has the origin `existing`\./m);
    assert.match(task, /^- The `basis` says more than whitespace, periods and Unicode format characters, such as a zero-width space\.$/m);
    assert.match(task, /`origin` gives the `value` of the origin and its `basis`, as above, for every decision\./);
  });

  it('shows the faults of a refused answer after the part on the origin', () => {
    const refused = deciderTask([{ id: 'A-1', severity: 'minor', verdict: 'CONFIRMED', summary: 's', reason: 'r', candidates: [] }], ['Decision [0] gives an origin whose basis is blank; state in one sentence what you compared, and cite it']);
    assert.ok(refused.indexOf('The engine refuses an answer that breaks one of these:') < refused.indexOf('### What failed in the earlier answer'));
    assert.match(refused, /^- Decision \[0\] gives an origin whose basis is blank; state in one sentence what you compared, and cite it$/m);
  });
});
