/**
 * What a review asks of the change for a finding, its demand (R1, R2,
 * TD2, TD3 of what a review asks): the one place that states the rules,
 * which every part of the engine that needs the fact reads, the reducer
 * of the fix plan through `routeOf` among them. It reads the fold alone:
 * the decision, the last answer of a person and the severity of the
 * finding, so the same record always gives the same demand.
 *
 * The view `decided` reads nothing a person recorded in the run, so its
 * demand does not change after the decisions of the run: the places of
 * the review on a pull request, the texts of the writer and the counts
 * beside them read it. The view `current` reads each answer.
 */
import type { DemandKind, DemandReason } from '../review/vocabulary.ts';
import { standingAnswer } from './answer-state.ts';
import type { FoldedDecision } from './events.ts';
import type { ReviewState } from './review-fold.ts';

/** Which records of a person the demand reads: none, as decided, or each, as it stands. */
export type DemandView = 'current' | 'decided';

/**
 * The demand of a finding (R1): its kind and the case of Table 3 that
 * gives it; the setting that leaves the finding, or null; the findings
 * whose fix this finding's fix removes when a setting did not apply
 * because of them (R8), else none; and whether the finding is in the list
 * for a later change.
 */
export interface Demand {
  readonly kind: DemandKind;
  readonly reason: DemandReason;
  readonly setting: null;
  readonly kept: readonly string[];
  readonly later: boolean;
}

/** What the demand reads of the review state. */
export type DemandState = Pick<ReviewState, 'decisions' | 'answers'>;

const demand = (kind: DemandKind, reason: DemandReason): Demand => ({ kind, reason, setting: null, kept: [], later: false });

/**
 * The demand by the decision and the last answer (step 4 of "The function
 * `demandOf`" of the design): a fix asks for an edit; a finding left as
 * superseded asks for the edit of the fix that removes it; any other left
 * finding asks nothing; a question asks for an answer until a person
 * chose an option, which then asks for an edit or for nothing as the
 * option edits the code or keeps it. In the view `decided`, a question
 * always asks for its answer.
 */
function decidedDemand(review: DemandState, decision: FoldedDecision, view: DemandView): Demand {
  switch (decision.decision) {
    case 'fix':
      return demand('edit', 'fix');
    case 'leave':
      return decision.leave.reason === 'superseded' ? demand('edit', 'removed-by-fix') : demand('nothing', 'left');
    case 'ask': {
      const standing = view === 'current' ? standingAnswer(review, decision.id) : null;
      if (standing === null || standing.answer.kind !== 'option') return demand('answer', 'question');
      return decision.ask.options[standing.answer.option]?.edits === false ? demand('nothing', 'answer-keeps') : demand('edit', 'answer-edits');
    }
  }
}

/** The demand of the finding `id` in `view`: a decision, when the run has none for it; else as its decision and its answer give it. */
export function demandOf(review: DemandState, id: string, view: DemandView = 'current'): Demand {
  const decision = review.decisions?.find((candidate) => candidate.id === id);
  if (decision === undefined) return demand('undecided', 'no-decision');
  return decidedDemand(review, decision, view);
}

/**
 * Whether a finding acts, by its demand as decided (Table 2 of the
 * design): it asks for an answer, or for an edit by its own fix. The
 * writer explains each such finding and the form of the pull request
 * posts it as an action; a finding left as is, one whose removal is the
 * fix of another finding, and one with no decision do neither.
 */
export function actsOf(review: DemandState, id: string): boolean {
  const { kind, reason } = demandOf(review, id, 'decided');
  return kind === 'answer' || (kind === 'edit' && reason === 'fix');
}
