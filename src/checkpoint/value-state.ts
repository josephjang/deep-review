/**
 * The review value of a finding (R5, R8 to R10, TD4 of the review value of
 * a finding): whether its request is worth the time of its reader. The
 * ledger holds the 3 facts that the valuer gave and each value that a
 * person recorded, and `reviewValueOf` is the one reader of them, for the
 * report, the JSON form, the command `answer` and the scripts. No text of
 * the posted review, no fix, no demand, no approval and no status reads it
 * (R15).
 */
import { reviewValueTable, type ActionResponse, type ReviewValue, type ReviewValueTable, type Severity } from '../review/vocabulary.ts';
import { actsOf, demandOf, type DemandState } from './demand-state.ts';
import type { RankedFinding, RecordedValue, ValueJudged, ValuesRecorded } from './events.ts';
import type { RecordedVerdict, ReviewState } from './review-fold.ts';

/** What the unit of the valuer gave: its answer as recorded, or the reason for which the run has none (R9). */
export type ValuesState = { readonly kind: 'recorded'; readonly values: ValuesRecorded } | { readonly kind: 'failed'; readonly reason: string };

/** The review value a person recorded for a finding, the last one, with when (R10). */
export type PersonValue = ValueJudged & { readonly at: string };

/** The 3 facts of a finding as recorded, without its id. */
export type ValueFacts = Pick<RecordedValue, 'addedInformation' | 'actionability' | 'actionCost'>;

/**
 * The review value of a finding that the valuer got (R5, R8 to R10): the
 * value that applies, the last person's if a person recorded one and the
 * value of the facts otherwise, and who gave it; the part `response` of the
 * action cost; the value of the person, or null; and the facts with the
 * value that the table gives for them, or the reason for which the engine
 * refused the entry of the finding. A finding with a refused entry has no
 * value until a person records one.
 */
export type FindingValue = {
  readonly value: ReviewValue | null;
  readonly by: 'facts' | 'person' | null;
  readonly response: ActionResponse;
  readonly person: PersonValue | null;
} & (
  | { readonly fromFacts: ReviewValue; readonly facts: ValueFacts; readonly refused: null }
  | { readonly fromFacts: null; readonly facts: null; readonly refused: string }
);

/** What the review value reads of the review state. */
export type ValueReading = DemandState & Pick<ReviewState, 'values' | 'personValues'>;

/** The findings that the valuer gets (R1): those that act as decided, in the order of the ranking. */
export const findingsToValue = (review: DemandState): RankedFinding[] => (review.ranking ?? []).filter((finding) => actsOf(review, finding.id));

/** What keeps a verdict from `CONFIRMED` (R7, TD7): a fact or a choice, with the words of its verifier, or null when the verdict has no note of it. */
export interface OpenVerdict {
  readonly kind: 'fact' | 'choice';
  readonly text: string | null;
}

/**
 * What a recorded verdict leaves open (R7, TD7), or null for one that is
 * not `PLAUSIBLE`: the note of its verifier. A `PLAUSIBLE` verdict with no
 * note, as `verdicts.recorded@1` and `@2` record it, leaves a fact open. A
 * candidate that no verifier examined has no verdict, so it leaves nothing
 * open, though `resolutionOf` reads it as `PLAUSIBLE`.
 */
export function openOf(verdict: RecordedVerdict | null): OpenVerdict | null {
  if (verdict?.verdict !== 'PLAUSIBLE') return null;
  return verdict.unconfirmed ?? { kind: 'fact', text: null };
}

/** Whether a finding has an open fact, which the value `outside-fact` needs (R7, TD7): a member whose verdict leaves a fact open, as `openOf` reads it for the task of the valuer too. */
export function hasOpenFact(review: Pick<ReviewState, 'candidates'>, finding: Pick<RankedFinding, 'id' | 'members'>): boolean {
  return [finding.id, ...finding.members].some((id) => openOf(review.candidates[id]?.verdict ?? null)?.kind === 'fact');
}

/**
 * Why a record of the valuer's answer does not fit the run, or null (R7,
 * R9, TD6, TD7): its 2 lists together hold each finding that the review
 * asks about as decided and no other, and `outside-fact` is only for a
 * finding with an open fact. The fold checks `values.recorded` with it, and
 * `value-of` the answer of a replay.
 */
export function valuesFault(review: DemandState & Pick<ReviewState, 'candidates'>, values: Pick<ValuesRecorded, 'entries' | 'refused'>): string | null {
  const asked = new Map(findingsToValue(review).map((finding) => [finding.id, finding]));
  const named = new Set([...values.entries, ...values.refused].map((entry) => entry.id));
  const stray = [...named].find((id) => !asked.has(id));
  if (stray !== undefined) return `records the review value of ${stray}, which the review does not ask about`;
  const missing = [...asked.keys()].filter((id) => !named.has(id));
  if (missing.length > 0) return `records no review value and no refused entry for ${missing.join(', ')}`;
  const closed = values.entries.find((entry) => entry.actionCost.check === 'outside-fact' && !hasOpenFact(review, asked.get(entry.id)!));
  return closed === undefined ? null : `records outside-fact for ${closed.id}, whose verdicts leave no fact open`;
}

/** The value that code reads from the severity and the facts, by the first of the 3 rules of R8 that applies: a critical finding is `high`; one whose result the change already states is `low`; each other one has its cell of the table. */
export function valueOfFacts(severity: Severity, facts: ValueFacts, table: ReviewValueTable = reviewValueTable): ReviewValue {
  if (severity === 'critical') return 'high';
  if (facts.addedInformation.value === 'already-stated') return 'low';
  return table[severity][facts.actionability.value][facts.actionCost.check];
}

/** The part `response` of the action cost of a finding that acts (R5, TD14): the kind of its demand as decided, which no record of a person changes. */
function responseOfDemand(review: DemandState, id: string): ActionResponse {
  const { kind } = demandOf(review, id, 'decided');
  if (kind !== 'edit' && kind !== 'answer') throw new TypeError(`Finding ${id} has facts of the valuer and the demand ${kind}, which asks for no response`);
  return kind;
}

/**
 * The review value of the finding `id` (R5, R8, R10), or null for a finding
 * that the valuer did not get and in a run with no answer of the valuer.
 * `table` takes the place of the engine's own table in `value-of --table`.
 */
export function reviewValueOf(review: ValueReading, id: string, table: ReviewValueTable = reviewValueTable): FindingValue | null {
  if (review.values?.kind !== 'recorded') return null;
  const { entries, refused } = review.values.values;
  const entry = entries.find((candidate) => candidate.id === id) ?? null;
  const reason = refused.find((candidate) => candidate.id === id)?.reason ?? null;
  const severity = review.ranking?.find((finding) => finding.id === id)?.severity;
  if (severity === undefined) return null;
  const person = Object.hasOwn(review.personValues, id) ? review.personValues[id]! : null;
  if (entry !== null) {
    const facts = { addedInformation: entry.addedInformation, actionability: entry.actionability, actionCost: entry.actionCost };
    const fromFacts = valueOfFacts(severity, facts, table);
    return { value: person?.value ?? fromFacts, by: person === null ? 'facts' : 'person', fromFacts, facts, refused: null, response: responseOfDemand(review, id), person };
  }
  if (reason === null) return null;
  return { value: person?.value ?? null, by: person === null ? null : 'person', fromFacts: null, facts: null, refused: reason, response: responseOfDemand(review, id), person };
}
