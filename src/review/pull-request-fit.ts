/**
 * The order in which a review on the pull request that is longer than
 * GitHub takes leaves out its pieces (R2 to R5, TD1, TD2 of the review
 * that always posts). `fitOrder` builds the order of a run as a list of
 * steps, each a piece to leave out; the form takes a prefix of it, one
 * step more at a time, until the body fits, and `leftOutOf` folds such a
 * prefix into what each section of the body reads. Pure: it renders
 * nothing.
 */
import { asksLate, diagramsShown, hasRecord, inFull, inList, isMinor, leftAsIs, minorActing, notShown, openDeparture, openQuestion, riskReasonsShown, unsettledChoices, type FindingView, type FormView } from './pull-request-view.ts';

/**
 * One piece of the body to leave out (R2): the explanation that is the
 * same in each review, the notice of the workers, the fixed diagram and
 * the meanings (TD2 of the review body that gives the status first); the
 * fold of the reasons for the grade of the risk; the record of the
 * decision of a finding; the refuted candidates; a finding left as is;
 * every diagram of the body, those of the areas, of the core of the
 * change and of each finding in full; the list of the minor findings; the
 * text of a finding in full; the line of a minor finding in full; or
 * everything but the floor.
 */
export type FitStep =
  | { readonly piece: 'static-explanation' }
  | { readonly piece: 'risk-reasons' }
  | { readonly piece: 'record'; readonly finding: string }
  | { readonly piece: 'refuted' }
  | { readonly piece: 'left'; readonly finding: string }
  | { readonly piece: 'diagrams' }
  | { readonly piece: 'minor-index' }
  | { readonly piece: 'text'; readonly finding: string }
  | { readonly piece: 'line'; readonly finding: string }
  | { readonly piece: 'floor' };

/** A step that takes a piece of the body whole, of no one finding. */
export type WholeStep = Exclude<FitStep, { readonly finding: string }>;

/** The pieces of the body that leave whole, the floor among them. */
export type WholeStepPiece = WholeStep['piece'];

/** The pieces of the body that leave whole, the floor aside, as the notice at the top of the body names them, in the order the steps take them (R15 of the review body that gives the status first). */
export type WholePiece = Exclude<WholeStepPiece, 'floor'>;

/** The pieces that one finding loses, from the least to the most. */
export type FindingPiece = 'record' | 'text' | 'line' | 'left';

/** How much of a finding a piece takes: a piece takes every piece before it in this order from the finding too. */
const pieceRank: Readonly<Record<FindingPiece, number>> = { record: 1, text: 2, line: 3, left: 4 };

/**
 * Whether a finding waits on a person (R4, the term of the requirements):
 * its question has no answer with an option, its fix against a written
 * rule has no review, or, for any decision but a question, which settles
 * no choice by rule, a verifier named a choice that no settled choice of
 * the decision answers. It does not read `needOf`, which gives one value
 * and so gives a new review to a finding whose choice no one settled
 * when an origin of a person contradicts its decision; the order keeps
 * such a finding as before (TD3 of the review body that gives the status
 * first).
 */
export function waitsOnPerson(finding: FindingView): boolean {
  return openQuestion(finding) || openDeparture(finding) || unsettledChoices(finding) > 0;
}

/** The findings in the order a row takes them: the last-ranked first (R3, TD2). */
const lastRankedFirst = (findings: readonly FindingView[]): FindingView[] => [...findings].sort((a, b) => b.finding.number - a.finding.number);

/**
 * The order of R2 for a run, as its steps (TD1): only the steps that name
 * a piece the run has, each row's findings the last-ranked first, a
 * finding that waits on a person skipped by rows 2, 4, 6 and 7 and taken
 * by rows 8 and 9, and the floor last. A critical or major finding that
 * asks after an answer or an origin of a person (`asksLate`) is kept as
 * long as one that waits on a person, since the summary and the major
 * findings link it. The explanation that is the same in each review is
 * the first step of each run, and the list of the minor findings, the
 * index a reader scans, comes after the diagrams (R15 of the review body
 * that gives the status first). The fold of the reasons for the
 * grade is the first piece of row 2, whole, before the record of any
 * finding: like a record, it is a text that a reader opens to check a
 * statement that stays (R10 of the risk of a change).
 *
 * A finding that the list of the minor findings holds in full is taken as
 * one in full: its record in row 3 with them, the last-ranked first, and
 * in row 10 when it waits on a person. Before the list leaves, the text of
 * each such finding that does not wait on a person leaves, the
 * last-ranked first, and the list leaves only when it holds a finding: a
 * finding the review does not show is not in it (R8, TD10 of the minor
 * findings in the posted review).
 */
export function fitOrder(view: FormView): FitStep[] {
  const left = lastRankedFirst(leftAsIs(view));
  const full = lastRankedFirst(view.findings.filter(inFull));
  const listed = lastRankedFirst(view.findings.filter(inList));
  const kept = (finding: FindingView): boolean => waitsOnPerson(finding) || asksLate(finding);
  const free = (finding: FindingView): boolean => !kept(finding);
  const record = (finding: FindingView): FitStep => ({ piece: 'record', finding: finding.finding.id });
  const freeFull = full.filter(free);
  const freeListed = listed.filter(free);
  return [
    { piece: 'static-explanation' },
    ...(riskReasonsShown(view) ? [{ piece: 'risk-reasons' } as const] : []),
    ...left.filter((finding) => free(finding) && hasRecord(finding)).map(record),
    ...lastRankedFirst([...freeFull, ...freeListed]).filter(hasRecord).map(record),
    ...(view.refuted.length > 0 ? [{ piece: 'refuted' } as const] : []),
    ...left.filter(free).map((finding): FitStep => ({ piece: 'left', finding: finding.finding.id })),
    ...(diagramsShown(view) ? [{ piece: 'diagrams' } as const] : []),
    ...freeListed.map((finding): FitStep => ({ piece: 'text', finding: finding.finding.id })),
    ...(minorActing(view).some((finding) => !notShown(finding)) ? [{ piece: 'minor-index' } as const] : []),
    ...freeFull.map((finding): FitStep => ({ piece: 'text', finding: finding.finding.id })),
    ...freeFull.filter(isMinor).map((finding): FitStep => ({ piece: 'line', finding: finding.finding.id })),
    ...lastRankedFirst([...left, ...full, ...listed]).filter((finding) => kept(finding) && hasRecord(finding)).map(record),
    ...left.filter(kept).map((finding): FitStep => ({ piece: 'left', finding: finding.finding.id })),
    { piece: 'floor' },
  ];
}

/** What a prefix of the order leaves out, as the sections of the body read it. */
export interface LeftOut {
  readonly staticExplanation: boolean;
  readonly minorIndex: boolean;
  readonly riskReasons: boolean;
  readonly refuted: boolean;
  readonly diagrams: boolean;
  readonly floor: boolean;
  /** The pieces taken whole, the floor aside, in the order the steps took them, as the notice of what was left out names them. */
  readonly wholes: readonly WholePiece[];
  /** For each finding of the body a step took a piece from, the most it took. */
  readonly findings: ReadonlyMap<string, FindingPiece>;
}

/** Nothing left out, as a body that fits renders. */
export const nothingLeftOut: LeftOut = leftOutOf([]);

/**
 * A prefix of the order folded into what the sections read ("The body
 * with pieces left out" of the design). `wholes` is the one record of
 * the whole pieces taken; each flag of a whole piece is read from it, so
 * the two cannot disagree.
 */
export function leftOutOf(steps: readonly FitStep[]): LeftOut {
  const findings = new Map<string, FindingPiece>();
  const wholes: WholePiece[] = [];
  let floor = false;
  for (const step of steps) {
    if (step.piece === 'floor') floor = true;
    else if ('finding' in step) {
      const known = findings.get(step.finding);
      if (known === undefined || pieceRank[step.piece] > pieceRank[known]) findings.set(step.finding, step.piece);
    } else wholes.push(step.piece);
  }
  return {
    staticExplanation: wholes.includes('static-explanation'),
    minorIndex: wholes.includes('minor-index'),
    riskReasons: wholes.includes('risk-reasons'),
    refuted: wholes.includes('refuted'),
    diagrams: wholes.includes('diagrams'),
    floor,
    wholes,
    findings,
  };
}

/** Whether what is left out takes `piece` from a finding: the piece itself, or one that takes more. */
export function takes(leftOut: LeftOut, finding: string, piece: FindingPiece): boolean {
  const known = leftOut.findings.get(finding);
  return known !== undefined && pieceRank[known] >= pieceRank[piece];
}

/**
 * The shortest prefix of an order of `steps` steps after which a text
 * fits `limit` (TD3, OQ1 of the review that always posts), or `steps`
 * when none fits before the last. `size(prefix)` renders the text with
 * the first `prefix` steps taken, and `most(step)` bounds from above how
 * much step `step` can shorten it. A prefix that the bounds prove still
 * over the limit is not rendered: from a text of size S at prefix p, each
 * prefix q for which S, less the bounds of the steps from p to q, is over
 * the limit holds a text over the limit too. So the prefix is the one a
 * render after each step finds, with fewer renders.
 */
export function firstFit(steps: number, size: (prefix: number) => number, most: (step: number) => number, limit: number): number {
  let prefix = 0;
  let over = size(0) - limit;
  while (over > 0 && prefix < steps) {
    do {
      over -= most(prefix);
      prefix += 1;
    } while (over > 0 && prefix < steps);
    over = size(prefix) - limit;
  }
  return prefix;
}
