/**
 * What a review asks of the change for a finding, its demand (R1, R2,
 * TD2, TD3 of what a review asks): the one place that states the rules,
 * which every part of the engine that needs the fact reads, the reducer
 * of the fix plan through `routeOf` among them. It reads the fold alone:
 * the decision, the last answer of a person, the origin that applies, the
 * severity of the finding and the 3 settings of the response the run
 * recorded, so the same record always gives the same demand.
 *
 * The view `decided` reads nothing a person recorded in the run, no answer
 * and no origin, so its demand does not change after the decisions of the
 * run: the places of the review on a pull request, the texts of the
 * writer and the counts beside them read it. The view `current` reads
 * each of them.
 */
import type { DemandKind, DemandReason } from '../review/vocabulary.ts';
import { decisionOf, originOf, ownPersonOrigin, standingAnswer } from './answer-state.ts';
import type { FoldedDecision } from './events.ts';
import type { ReviewState } from './review-fold.ts';
import { recordedResponse, type RecordedResponse } from './settings-state.ts';

/** Which records of a person the demand reads: none, as decided, or each, as it stands. */
export type DemandView = 'current' | 'decided';

/**
 * The demand of a finding (R1): its kind and the case of Table 1 of the
 * design that gives it; the setting that leaves the finding, with its
 * value and layer, or null; the findings that this finding's fix removes
 * when a setting did not apply because of them (R8), else none; and
 * whether the finding is in the list for a later change.
 */
export interface Demand {
  readonly kind: DemandKind;
  readonly reason: DemandReason;
  readonly setting: RecordedResponse | null;
  readonly kept: readonly string[];
  readonly later: boolean;
}

/** What the demand reads of the review state. */
export type DemandState = Pick<ReviewState, 'decisions' | 'answers' | 'personOrigins' | 'carried' | 'addedLines' | 'ranking'> & {
  readonly configuration: Pick<ReviewState['configuration'], 'settings' | 'fixSettings'>;
};

const demand = (kind: DemandKind, reason: DemandReason): Demand => ({ kind, reason, setting: null, kept: [], later: false });

/** The response the run recorded for the severity of the finding `id`, or null for a run that recorded none, which reads as `act`, or for a finding the run did not rank. */
export function responseOf(review: DemandState, id: string): RecordedResponse | null {
  const severity = review.ranking?.find((finding) => finding.id === id)?.severity;
  return severity === undefined ? null : recordedResponse(review.configuration, severity);
}

/**
 * The setting that leaves the finding `id` by conditions 1, 3, 4 and 5 of
 * R6, which read the finding alone, or null: the run recorded the
 * response for its severity, which is `follow-up` or `leave`; the origin
 * that applies, or in the view `decided` the origin as decided, is
 * `existing`; and, in the view `current`, no person answered it (R9).
 */
function settingFor(review: DemandState, id: string, view: DemandView): RecordedResponse | null {
  const response = responseOf(review, id);
  if (response === null || response.value === 'act') return null;
  const origin = originOf(review, id);
  if ((view === 'decided' ? origin?.decided : origin?.value) !== 'existing') return null;
  if (view === 'current' && standingAnswer(review, id) !== null) return null;
  return response;
}

/**
 * Whether a setting leaves the finding `a`, which no other finding's fix
 * removes, by condition 6 of R6 (R8): the findings its fix removes, those
 * the decider left as superseded by it, that a setting would not leave by
 * conditions 1, 3, 4 and 5; a setting leaves `a` only when there is none.
 */
function keptBy(review: DemandState, a: string, view: DemandView): string[] {
  const removed = (review.decisions ?? []).filter((decision) => decision.decision === 'leave' && decision.leave.supersededBy === a);
  return removed.filter((decision) => settingFor(review, decision.id, view) === null).map((decision) => decision.id);
}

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

/**
 * The demand of the finding `id` in `view` (R1, R6, R8, R20), by the
 * first of these steps that gives one: a decision, when the run has none
 * for it; a decision, when a person's origin `introduced` or `worsened`
 * contradicts a decision that left it as outside the change, in the view
 * `current` alone; nothing, when a setting leaves it; else as its decision
 * and its answer give it.
 */
export function demandOf(review: DemandState, id: string, view: DemandView = 'current'): Demand {
  const decision = decisionOf(review, id);
  if (decision === undefined) return demand('undecided', 'no-decision');
  if (view === 'current' && contradicted(review, decision)) return demand('undecided', 'contradicted');
  const base = decidedDemand(review, decision, view);
  if (base.kind !== 'edit' && base.kind !== 'answer') return { ...base, later: base.reason === 'left' && listedLater(review, decision) };
  const setting = settingFor(review, id, view);
  if (setting === null) return base;
  // A superseded finding goes with the finding whose fix removes it: a setting leaves both, or neither (R8).
  const a = decision.decision === 'leave' ? decision.leave.supersededBy : null;
  const kept = keptBy(review, a ?? id, view);
  if (a !== null && (settingFor(review, a, view) === null || kept.length > 0)) return base;
  if (a === null && kept.length > 0) return { ...base, kept };
  return { kind: 'nothing', reason: 'setting', setting, kept: [], later: setting.value === 'follow-up' };
}

/**
 * Whether a person's origin contradicts the decision (R20): the decider
 * left the finding as outside the change and not a regression, and a
 * person recorded in the run that the change made the defect or made it
 * worse. A carried origin never does, since the fold refuses such a
 * decision before it records it (R25).
 */
function contradicted(review: DemandState, decision: FoldedDecision): boolean {
  if (decision.decision !== 'leave' || decision.leave.reason !== 'outside-change-not-regression') return false;
  const person = ownPersonOrigin(review, decision.id);
  return person !== null && person.value !== 'existing';
}

/** Whether a finding the decider left as outside the change is in the list for a later change: the run's response for its severity is `follow-up` (the second case of `later`). */
function listedLater(review: DemandState, decision: FoldedDecision): boolean {
  return decision.decision === 'leave' && decision.leave.reason === 'outside-change-not-regression' && responseOf(review, decision.id)?.value === 'follow-up';
}

/**
 * The response that leaves the finding `id` of the demand `demand`, or
 * null: its setting, or for a finding the decider left that the list for
 * a later change holds (`listedLater`), the response of its severity. The
 * demand keeps `setting` for a setting alone, so the readers that name the
 * response of either case read it here.
 */
export function leavingResponseOf(review: DemandState, id: string, demand: Pick<Demand, 'setting' | 'later'>): RecordedResponse | null {
  return demand.setting ?? (demand.later ? responseOf(review, id) : null);
}

/**
 * Whether a demand as decided is one of a finding that acts (Table 2 of
 * the design): it asks for an answer, or for an edit by its own fix. The
 * one place this rule is, for `actsOf` and for a reader that holds the
 * demand of a finding already.
 */
export const demandActs = ({ kind, reason }: Pick<Demand, 'kind' | 'reason'>): boolean => kind === 'answer' || (kind === 'edit' && reason === 'fix');

/**
 * Whether a demand as it stands is one of a finding that the review asks
 * something about (Table 4 of the design of the review that gives
 * requests): a fix of its own, the edit an answer chose included; an
 * answer to its question; or a new review. The one place this rule is, for
 * the places of the findings (`asksAtThePost`) and for the requests of the
 * view (`requestOf`), so the two cannot disagree.
 */
export const demandAsks = ({ kind, reason }: Pick<Demand, 'kind' | 'reason'>): boolean => kind === 'answer' || reason === 'contradicted' || (kind === 'edit' && reason !== 'removed-by-fix');

/**
 * Whether a finding acts, by its demand as decided (`demandActs`). The
 * writer explains each such finding and the form of the pull request
 * posts it as an action; a finding left as is, one whose removal is the
 * fix of another finding, and one with no decision do neither.
 */
export function actsOf(review: DemandState, id: string): boolean {
  return demandActs(demandOf(review, id, 'decided'));
}
