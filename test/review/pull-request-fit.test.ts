import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { firstFit, fitOrder, leftOutOf, nothingLeftOut, takes, waitsOnPerson, type FitStep, type LeftOut } from '../../src/review/pull-request-fit.ts';
import { needLineOf, needOf, openDeparture, openQuestion, unsettledChoices, type FindingView, type FormView, type Need, type NeedKey } from '../../src/review/pull-request-view.ts';

/** What a built finding is: its number, severity, decision, place and what it waits on. */
interface Built {
  readonly number: number;
  readonly severity?: 'critical' | 'major' | 'minor';
  readonly decision?: 'fix' | 'ask' | 'leave' | null;
  readonly place?: 'line' | 'body' | 'minor-list' | 'not-in-the-review';
  readonly verdict?: 'CONFIRMED' | 'PLAUSIBLE';
  /** The writer's text of a finding left as is. */
  readonly leftText?: boolean;
  /** A question with no answer. */
  readonly open?: boolean;
  /** A fix against a written rule with no review. */
  readonly departure?: boolean;
  readonly reviewed?: 'accept' | 'reject';
  /** A verifier's choice, settled by the decision or not. */
  readonly choice?: 'settled' | 'open';
  /** The writer drew a diagram of the finding. */
  readonly diagram?: boolean;
  /** The demand as decided, overriding the default for `decision` when needed. */
  readonly decided?: { readonly kind: string; readonly reason: string };
  /** The demand as it stands, when an answer or an origin of a person changed it from the one decided. */
  readonly current?: { readonly kind: string; readonly reason: string };
}

/** A finding as the order reads it, built from `built`, its id `F<number>`. */
function finding(built: Built): FindingView {
  const id = `F${String(built.number)}`;
  const decision = built.decision === undefined ? 'fix' : built.decision;
  const settled = built.choice === 'settled' ? [{ for: [id], choice: 'keep it', by: 'repository', source: 'docs' }] : [];
  const [kind, reason] = decision === null ? ['undecided', 'no-decision'] : decision === 'fix' ? ['edit', 'fix'] : decision === 'ask' ? ['answer', 'question'] : ['nothing', 'left'];
  const decided = { kind, reason, ...built.decided, setting: null, kept: [], later: false };
  return {
    demand: { decided, current: built.current === undefined ? decided : { ...decided, ...built.current } },
    finding: { id, number: built.number, severity: built.severity ?? 'major', verdict: built.verdict ?? 'CONFIRMED' },
    decision: decision === null ? null : { id, decision, settled },
    placement: { finding: id, place: built.place ?? 'body', reason: 'outside-the-diff' },
    question: decision === 'ask' ? { id, answer: built.open === false ? { option: 1 } : null } : null,
    departure: built.reviewed ? { id, review: { kind: built.reviewed } } : built.departure === true ? { id, review: null } : null,
    left: built.leftText === true ? { id, title: 't', why: 'w' } : null,
    choices: built.choice === undefined ? [] : [{ id, choice: 'keep it' }],
    kind: null,
    written: built.diagram === true ? { diagram: 'flowchart LR' } : null,
  } as unknown as FindingView;
}

/** A view of built findings, with refuted candidates, a diagram of an area and a minor table as given. */
function viewOf(findings: readonly Built[], extra: { assessed?: boolean; refuted?: number; areaDiagram?: boolean; coreDiagram?: boolean } = {}): FormView {
  return {
    brief: { risk: { state: extra.assessed === true ? 'assessed' : 'older' } },
    findings: findings.map(finding),
    refuted: Array.from({ length: extra.refuted ?? 0 }, () => ({})),
    areas: extra.areaDiagram === true ? [{ title: 'a', intro: 'i', diagram: 'flowchart LR', findings: [] }] : null,
    core: extra.coreDiagram === true ? { kind: 'writer', core: { diagram: 'flowchart LR' } } : { kind: 'none', state: 'none' },
  } as unknown as FormView;
}

/** A step as a short string, `piece` or `piece:number`, for readable expectations. */
const said = (step: FitStep): string => ('finding' in step ? `${step.piece}:${step.finding.slice(1)}` : step.piece);
const orderOf = (findings: readonly Built[], extra: Parameters<typeof viewOf>[1] = {}): string[] => fitOrder(viewOf(findings, extra)).map(said);

// R2, R3, R4, TD1, TD2 of the review that always posts.
describe('the order of what leaves a body that does not fit', () => {
  it('takes the reasons for the grade of the risk whole, before the record of any finding and after the explanation that is the same in each review (R10 of the risk of a change; R15 of the status first)', () => {
    const built: Built[] = [{ number: 1 }, { number: 2, severity: 'minor' }, { number: 3, decision: 'leave', leftText: true }];
    assert.deepEqual(orderOf(built, { assessed: true }).slice(0, 5), ['static-explanation', 'risk-reasons', 'record:3', 'record:2', 'record:1']);
    assert.ok(!orderOf(built).includes('risk-reasons'), 'a run with no assessment has no such fold');
    assert.equal(leftOutOf([{ piece: 'risk-reasons' }]).riskReasons, true);
    assert.equal(leftOutOf([{ piece: 'static-explanation' }]).riskReasons, false);
  });

  it('lists the rows of R2 in order, each row\'s findings the last-ranked first, and the floor last: the explanation that is the same in each review first, and the list of the minor findings after the diagrams (R15 of the status first)', () => {
    const order = orderOf([
      { number: 1 },
      { number: 2 },
      { number: 3, severity: 'minor' },
      { number: 4, severity: 'minor', place: 'line' },
      { number: 5, decision: 'leave', leftText: true },
      { number: 6, decision: 'leave', leftText: true },
    ], { refuted: 2, areaDiagram: true });
    assert.deepEqual(order, [
      'static-explanation',
      'record:6', 'record:5',
      'record:3', 'record:2', 'record:1',
      'refuted',
      'left:6', 'left:5',
      'diagrams',
      'minor-index',
      'text:3', 'text:2', 'text:1',
      'line:3',
      'floor',
    ]);
  });

  it('takes a finding the list of the minor findings holds in full as one in full: its record in row 3, its text before the list, and its record in row 10 when it waits on a person; a finding the review does not show has no step (R8, TD10 of the minor findings in the posted review)', () => {
    const order = orderOf([
      { number: 1 },
      { number: 2, severity: 'minor', place: 'minor-list' },
      { number: 3, severity: 'minor', place: 'minor-list', decision: 'ask' },
      { number: 4, severity: 'minor', place: 'minor-list' },
      { number: 5, severity: 'minor' },
      { number: 6, severity: 'minor', place: 'not-in-the-review' },
    ], { areaDiagram: true });
    assert.deepEqual(order, [
      'static-explanation',
      'record:5', 'record:4', 'record:2', 'record:1',
      'diagrams',
      'text:4', 'text:2',
      'minor-index',
      'text:5', 'text:1',
      'line:5',
      'record:3',
      'floor',
    ]);
    assert.ok(!orderOf([{ number: 1 }, { number: 2, severity: 'minor', place: 'not-in-the-review' }]).includes('minor-index'), 'a list that would hold only findings the review does not show is no piece');
  });

  it('takes the records of the findings left as is before the record of any finding in full, whatever their numbers (R3)', () => {
    assert.deepEqual(orderOf([{ number: 1, decision: 'leave', leftText: true }, { number: 2 }]), ['static-explanation', 'record:1', 'record:2', 'left:1', 'text:2', 'floor']);
  });

  it('gives a record step only to a finding whose block folds a record: none to a finding left as is with no writer\'s text, or with no decision', () => {
    assert.deepEqual(orderOf([{ number: 1, decision: 'leave' }, { number: 2, decision: null }]), ['static-explanation', 'left:2', 'left:1', 'floor']);
  });

  it('takes nothing of a finding on its line, whose comment is fitted on its own', () => {
    assert.deepEqual(orderOf([{ number: 1, place: 'line' }, { number: 2, severity: 'minor', place: 'line' }]), ['static-explanation', 'minor-index', 'floor']);
  });

  it('names no piece the run does not have: no list of the minor findings, refuted candidates or diagrams, and the explanation that is the same in each review for each run', () => {
    assert.deepEqual(orderOf([]), ['static-explanation', 'floor']);
    assert.deepEqual(orderOf([], { refuted: 1 }), ['static-explanation', 'refuted', 'floor']);
    assert.deepEqual(orderOf([], { areaDiagram: true }), ['static-explanation', 'floor'], 'the diagram of an area with no major finding that acts is not shown');
    assert.deepEqual(orderOf([], { coreDiagram: true }), ['static-explanation', 'diagrams', 'floor']);
  });

  it('takes the diagram of a major finding in full at the diagrams step, as those of the areas and of the core, and names none for a minor finding or one on its line, whose block in the body draws none', () => {
    assert.deepEqual(orderOf([{ number: 1, diagram: true }]), ['static-explanation', 'record:1', 'diagrams', 'text:1', 'floor']);
    assert.deepEqual(orderOf([{ number: 1, diagram: true, decision: 'ask' }]), ['static-explanation', 'diagrams', 'record:1', 'floor'], 'a finding that waits on a person loses its diagram before its record');
    assert.deepEqual(orderOf([{ number: 1, severity: 'minor', diagram: true }]), ['static-explanation', 'record:1', 'minor-index', 'text:1', 'line:1', 'floor']);
    assert.deepEqual(orderOf([{ number: 1, place: 'line', diagram: true }]), ['static-explanation', 'floor']);
  });

  it('keeps a finding that waits on a person, by a question, a departure or a choice no one settled, out of rows 2, 4, 6 and 7 and takes it in rows 8 and 9 (R4)', () => {
    const order = orderOf([
      { number: 1, decision: 'ask' },
      { number: 2, departure: true, severity: 'minor' },
      { number: 3, decision: 'leave', leftText: true, choice: 'open' },
      { number: 4, decision: 'leave', choice: 'open' },
      { number: 5, choice: 'open' },
      { number: 6 },
    ]);
    assert.deepEqual(order, ['static-explanation', 'record:6', 'minor-index', 'text:6', 'record:5', 'record:3', 'record:2', 'record:1', 'left:4', 'left:3', 'floor']);
  });

  it('keeps a critical or major finding left as decided that asks for a fix or a new review as its demand stands as long as one that waits on a person, so the links to it lead to it, and a minor one as any other (R1 of the consistency fixes of the review on a pull request)', () => {
    const fix = { kind: 'edit', reason: 'fix' };
    const order = orderOf([
      { number: 1, decision: 'leave', leftText: true, current: fix },
      { number: 2, decision: 'leave', leftText: true, severity: 'critical', current: { kind: 'undecided', reason: 'contradicted' } },
      { number: 3, decision: 'leave', leftText: true, severity: 'minor', current: fix },
      { number: 4, decision: 'leave', leftText: true },
      { number: 5, severity: 'minor' },
    ]);
    assert.deepEqual(order, ['static-explanation', 'record:4', 'record:3', 'record:5', 'left:4', 'left:3', 'minor-index', 'text:5', 'line:5', 'record:2', 'record:1', 'left:2', 'left:1', 'floor']);
    assert.deepEqual(
      orderOf([
        { number: 1, decision: 'leave', leftText: true, decided: { kind: 'nothing', reason: 'setting' }, current: { kind: 'edit', reason: 'removed-by-fix' } },
        { number: 2, decision: 'leave', leftText: true, decided: { kind: 'edit', reason: 'removed-by-fix' }, current: { kind: 'edit', reason: 'removed-by-fix' } },
        { number: 3, severity: 'minor' },
      ]),
      ['static-explanation', 'record:2', 'record:3', 'left:2', 'minor-index', 'text:3', 'line:3', 'record:1', 'left:1', 'floor'],
      'a superseded major finding left by a setting and promoted late is kept, while one already superseded as decided is not',
    );
  });

  it('takes a finding left as is whose verifier named a choice the decision settled in rows 2 and 4, as any other (R4, PD8)', () => {
    assert.deepEqual(orderOf([{ number: 1, decision: 'leave', leftText: true, choice: 'settled' }]), ['static-explanation', 'record:1', 'left:1', 'floor']);
  });

  it('lets an answered question and a reviewed departure wait on no one, and a question\'s verifiers\' choices never make it wait', () => {
    assert.equal(waitsOnPerson(finding({ number: 1, decision: 'ask', open: false })), false);
    assert.equal(waitsOnPerson(finding({ number: 1, decision: 'ask', open: false, choice: 'open' })), false);
    assert.equal(waitsOnPerson(finding({ number: 1, decision: 'ask' })), true);
    assert.equal(waitsOnPerson(finding({ number: 1, departure: true })), true);
    assert.equal(waitsOnPerson(finding({ number: 1, choice: 'open' })), true);
    assert.equal(waitsOnPerson(finding({ number: 1, decision: null, choice: 'open' })), true, 'a finding with no decision settles no choice');
    assert.equal(waitsOnPerson(finding({ number: 1, choice: 'settled' })), false);
  });

  it('gives the line step to the minor findings in full only, since a major one keeps its line in its area', () => {
    assert.deepEqual(orderOf([{ number: 1 }, { number: 2, severity: 'minor' }]), ['static-explanation', 'record:2', 'record:1', 'minor-index', 'text:2', 'text:1', 'line:2', 'floor']);
  });
});

// R17 of the review body that gives the status first, and TD3 and T2 of its design.
describe('what a finding needs from a person (needOf)', () => {
  /** A demand as it stands that an origin of a person contradicts. */
  const contradicted = { kind: 'undecided', reason: 'contradicted' } as const;

  const notices: Record<NeedKey, Omit<Built, 'number'>> = {
    newReview: { decision: 'leave', current: contradicted },
    answer: { decision: 'ask' },
    acceptOrReject: { departure: true, choice: 'open' },
    choice: { reviewed: 'accept', choice: 'open' },
    setting: { current: { kind: 'nothing', reason: 'setting' } },
    answerEdits: { decision: 'ask', open: false, current: { kind: 'edit', reason: 'answer-edits' } },
    answerKeeps: { decision: 'ask', open: false, current: { kind: 'nothing', reason: 'answer-keeps' } },
    rejected: { reviewed: 'reject' },
    accepted: { reviewed: 'accept' },
    fix: {},
    removedByFix: { decision: 'leave', current: { kind: 'edit', reason: 'removed-by-fix' } },
    left: { decision: 'leave' },
    noDecision: { decision: null },
  };
  for (const [key, built] of Object.entries(notices)) {
    it(`selects the notice for ${key} from the current demand`, () => {
      assert.equal(needLineOf(finding({ number: 1, ...built })).key, key);
    });
  }

  it('agrees with the need across the fixtures, including overlapping needs', () => {
    const keys = { answer: 'answer', 'new-review': 'newReview', 'accept-or-reject': 'acceptOrReject', choice: 'choice' };
    for (const built of Object.values(notices)) {
      for (const change of [{}, { choice: 'open' }, { current: contradicted }] as const) {
        const item = finding({ number: 1, ...built, ...change });
        const { need, key } = needLineOf(item);
        assert.equal(need, needOf(item));
        if (need === 'nothing') assert.ok(!Object.values(keys).includes(key));
        else assert.equal(key, keys[need]);
      }
    }
  });

  it('gives each of its 5 values for a finding that meets the test of that value alone', () => {
    const cases: [Built, Need][] = [
      [{ number: 1 }, 'nothing'],
      [{ number: 1, decision: 'ask' }, 'answer'],
      [{ number: 1, departure: true }, 'accept-or-reject'],
      [{ number: 1, choice: 'open' }, 'choice'],
      [{ number: 1, decision: 'leave', current: contradicted }, 'new-review'],
    ];
    for (const [built, need] of cases) assert.equal(needOf(finding(built)), need, JSON.stringify(built));
  });

  it('gives the first value of its order for each pair of tests that are true together: a new review, an answer, accept or reject, a choice to settle', () => {
    const cases: [Built, Need][] = [
      [{ number: 1, decision: 'ask', current: contradicted }, 'new-review'],
      [{ number: 1, departure: true, current: contradicted }, 'new-review'],
      [{ number: 1, choice: 'open', current: contradicted }, 'new-review'],
      [{ number: 1, decision: 'ask', departure: true }, 'answer'],
      // A question settles no choice by rule, so its verifiers' choices give it no value of their own.
      [{ number: 1, decision: 'ask', choice: 'open' }, 'answer'],
      [{ number: 1, departure: true, choice: 'open' }, 'accept-or-reject'],
    ];
    for (const [built, need] of cases) assert.equal(needOf(finding(built)), need, JSON.stringify(built));
  });

  it('reads the demand as it stands: an answered question and a reviewed departure need nothing more, or the choice that no one settled', () => {
    assert.equal(needOf(finding({ number: 1, decision: 'ask', open: false })), 'nothing');
    const reviewed = { ...finding({ number: 1, departure: true, choice: 'open' }), departure: { id: 'F1', review: { kind: 'accept', at: 't' } } } as unknown as FindingView;
    assert.equal(needOf(reviewed), 'choice');
    assert.equal(needOf(finding({ number: 1, choice: 'settled' })), 'nothing');
  });

  it('leaves waitsOnPerson as it was for each finding: an open question, an open departure or a choice that no one settled, and not a contradicted decision alone (TD3)', () => {
    const built: Built[] = [
      { number: 1 },
      { number: 2, decision: 'ask' },
      { number: 3, decision: 'ask', open: false },
      { number: 4, decision: 'ask', open: false, choice: 'open' },
      { number: 5, departure: true },
      { number: 6, choice: 'open' },
      { number: 7, choice: 'settled' },
      { number: 8, decision: null, choice: 'open' },
      { number: 9, decision: 'leave', leftText: true },
      { number: 10, decision: 'leave', current: contradicted },
      { number: 11, decision: 'ask', current: contradicted },
      { number: 12, severity: 'minor', place: 'line' },
    ];
    for (const entry of built) {
      const view = finding(entry);
      assert.equal(waitsOnPerson(view), openQuestion(view) || openDeparture(view) || unsettledChoices(view) > 0, JSON.stringify(entry));
    }
    assert.equal(waitsOnPerson(finding({ number: 10, decision: 'leave', current: contradicted })), false, 'a contradicted decision alone does not make a finding wait for the order');
  });

  it('gives a new review to a finding left as outside the change, with a choice that no one settled and a decision an origin of a person contradicts, and waitsOnPerson stays true for its choice (TD3)', () => {
    const left = finding({ number: 1, decision: 'leave', choice: 'open', current: contradicted });
    assert.equal(left.demand.decided.reason, 'left');
    assert.equal(unsettledChoices(left), 1);
    assert.equal(needOf(left), 'new-review');
    assert.equal(waitsOnPerson(left), true);
  });
});

describe('what a prefix of the order leaves out', () => {
  it('keeps for each finding the most a step took from it, and the whole pieces taken', () => {
    const steps = fitOrder(viewOf([{ number: 1 }, { number: 2, severity: 'minor' }, { number: 3, decision: 'leave', leftText: true }], { refuted: 1 }));
    const atText = leftOutOf(steps.slice(0, steps.findIndex((step) => step.piece === 'text') + 1));
    assert.equal(atText.staticExplanation, true);
    assert.equal(atText.minorIndex, true);
    assert.equal(atText.refuted, true);
    assert.equal(atText.diagrams, false);
    assert.equal(atText.floor, false);
    assert.deepEqual([...atText.findings], [['F3', 'left'], ['F2', 'text'], ['F1', 'record']]);
    assert.equal(takes(atText, 'F2', 'record'), true);
    assert.equal(takes(atText, 'F2', 'line'), false);
    assert.equal(takes(atText, 'F1', 'text'), false);
    assert.equal(takes(atText, 'F9', 'record'), false);
    assert.equal(leftOutOf(steps).floor, true);
  });

  it('lists the whole pieces taken in the order the steps took them, the floor aside, so the notice follows the order', () => {
    const steps = fitOrder(viewOf([{ number: 1 }, { number: 2, severity: 'minor' }, { number: 3, decision: 'leave', leftText: true }], { assessed: true, refuted: 1 }));
    const wholes = steps.filter((step) => !('finding' in step) && step.piece !== 'floor').map((step) => step.piece);
    assert.ok(wholes.length >= 4, 'the run has several whole steps');
    assert.deepEqual(leftOutOf(steps).wholes, wholes);
    assert.deepEqual(leftOutOf([{ piece: 'minor-index' }, { piece: 'refuted' }, { piece: 'floor' }]).wholes, ['minor-index', 'refuted']);
    assert.deepEqual(leftOutOf([]).wholes, []);
  });

  it('reads each flag of a whole piece from the whole pieces taken, so a flag and the list agree, and leaves nothing out of a body that fits', () => {
    const flags = (leftOut: LeftOut): Record<string, boolean> => ({
      'static-explanation': leftOut.staticExplanation,
      'minor-index': leftOut.minorIndex,
      'risk-reasons': leftOut.riskReasons,
      refuted: leftOut.refuted,
      diagrams: leftOut.diagrams,
    });
    const pieces = ['static-explanation', 'minor-index', 'risk-reasons', 'refuted', 'diagrams'] as const;
    for (const piece of pieces) {
      const leftOut = leftOutOf([{ piece }, { piece: 'record', finding: 'F1' }]);
      assert.deepEqual(leftOut.wholes, [piece]);
      assert.deepEqual(flags(leftOut), Object.fromEntries(pieces.map((other) => [other, other === piece])), piece);
    }
    assert.deepEqual(flags(nothingLeftOut), Object.fromEntries(pieces.map((piece) => [piece, false])));
    assert.equal(nothingLeftOut.floor, false);
    assert.deepEqual(nothingLeftOut.wholes, []);
    assert.equal(nothingLeftOut.findings.size, 0);
  });
});

describe('the first prefix that fits (TD3, OQ1)', () => {
  /** The prefix a render after each step finds: the first whose size is at most the limit, else the last. */
  const naive = (sizes: readonly number[], limit: number): number => {
    const found = sizes.findIndex((size) => size <= limit);
    return found === -1 ? sizes.length - 1 : found;
  };

  it('finds the prefix a render after each step finds, for sizes that rise and fall, with every true bound of what a step shortens', () => {
    let seed = 7;
    const random = (below: number): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % below;
    };
    for (let trial = 0; trial < 2000; trial += 1) {
      const steps = 1 + random(30);
      const sizes = [200 + random(400)];
      for (let step = 0; step < steps; step += 1) sizes.push(Math.max(0, sizes.at(-1)! - random(60) + (random(4) === 0 ? random(40) : 0)));
      // A bound at least what each step shortens, often more, and unbounded for some steps.
      const bounds = sizes.slice(1).map((size, step) => (random(6) === 0 ? Infinity : Math.max(0, sizes[step]! - size) + random(3) * random(50)));
      const limit = random(600);
      const rendered: number[] = [];
      const found = firstFit(steps, (prefix) => {
        rendered.push(prefix);
        return sizes[prefix]!;
      }, (step) => bounds[step]!, limit);
      assert.equal(found, naive(sizes, limit), JSON.stringify({ sizes, bounds, limit }));
      assert.equal(rendered.at(-1), found, 'the prefix found is the last one rendered, so its render is the text posted');
      assert.deepEqual([...rendered].sort((a, b) => a - b), rendered, 'each prefix is rendered once, in order');
    }
  });

  it('renders each prefix when no bound is known, and none past the first that fits', () => {
    const rendered: number[] = [];
    assert.equal(firstFit(4, (prefix) => {
      rendered.push(prefix);
      return [10, 9, 8, 5, 1][prefix]!;
    }, () => Infinity, 6), 3);
    assert.deepEqual(rendered, [0, 1, 2, 3]);
  });
});
