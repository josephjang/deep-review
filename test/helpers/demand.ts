/**
 * The review state that the demand of a finding reads (`DemandState`),
 * built from the parts a test gives, each other part as a run with no
 * answer has it.
 */
import type { RecordedAnswer } from '../../src/checkpoint/answer-state.ts';
import type { DemandState } from '../../src/checkpoint/demand-state.ts';
import type { FoldedDecision } from '../../src/checkpoint/events.ts';

/** What a test gives of the state: the decisions, which may be partial for the parts a test does not read, and the answers. */
export interface DemandParts {
  readonly decisions?: readonly unknown[] | null;
  readonly answers?: readonly RecordedAnswer[];
}

/** The state of `parts`: no decision and no answer unless a part gives them. */
export const demandStateOf = (parts: DemandParts = {}): DemandState => ({
  decisions: (parts.decisions ?? null) as readonly FoldedDecision[] | null,
  answers: parts.answers ?? [],
});

/** A standing answer to the finding `id`, recorded and applied as `appliedBy` says. */
export const recordedAnswer = (id: string, answer: RecordedAnswer['answer'], appliedBy: RecordedAnswer['appliedBy'] = null): RecordedAnswer => ({ id, answer, note: null, at: '2026-12-06T00:00:00.000Z', appliedBy });
