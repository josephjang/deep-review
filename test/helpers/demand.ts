/**
 * The review state that the demand of a finding reads (`DemandState`),
 * built from the parts a test gives, each other part as a run with no
 * answer, no origin of a person, no earlier judgment and no recorded
 * response has it.
 */
import type { PersonOrigin, RecordedAnswer } from '../../src/checkpoint/answer-state.ts';
import type { DemandState } from '../../src/checkpoint/demand-state.ts';
import type { CarriedEntry, FoldedDecision, RankedFinding } from '../../src/checkpoint/events.ts';
import type { RecordedLayer } from '../../src/checkpoint/settings-state.ts';
import type { ExistingResponse, Severity } from '../../src/review/vocabulary.ts';

/** The responses a run recorded, by severity, with the layer that set them; none for a run configured before the 3 settings. */
export interface Responses {
  readonly critical?: ExistingResponse;
  readonly major?: ExistingResponse;
  readonly minor?: ExistingResponse;
  readonly layer?: RecordedLayer;
}

/** What a test gives of the state: each part may be partial for what a test does not read. */
export interface DemandParts {
  readonly decisions?: readonly unknown[] | null;
  readonly answers?: readonly RecordedAnswer[];
  readonly personOrigins?: Readonly<Record<string, PersonOrigin>>;
  readonly carried?: readonly CarriedEntry[] | null;
  readonly addedLines?: readonly string[];
  readonly ranking?: readonly unknown[] | null;
  readonly responses?: Responses | null;
}

/** The settings block of a run that recorded `responses`: each severity `act` unless given, all set by one layer. */
export function responsesRecord(responses: Responses): { readonly values: Record<string, unknown>; readonly layers: Record<string, RecordedLayer> } {
  const layer = responses.layer ?? 'repository';
  const severities: readonly Severity[] = ['critical', 'major', 'minor'];
  return {
    values: Object.fromEntries(severities.map((severity) => [`findings.existing.${severity}`, responses[severity] ?? 'act'])),
    layers: Object.fromEntries(severities.map((severity) => [`findings.existing.${severity}`, layer])),
  };
}

/** The state of `parts`: no decision and nothing a person recorded unless a part gives them. */
export const demandStateOf = (parts: DemandParts = {}): DemandState => ({
  decisions: (parts.decisions ?? null) as readonly FoldedDecision[] | null,
  answers: parts.answers ?? [],
  personOrigins: parts.personOrigins ?? {},
  carried: parts.carried ?? null,
  addedLines: parts.addedLines ?? [],
  ranking: (parts.ranking ?? null) as readonly RankedFinding[] | null,
  configuration: { settings: (parts.responses == null ? null : responsesRecord(parts.responses)) as DemandState['configuration']['settings'], fixSettings: null },
});

/** A standing answer to the finding `id`, recorded and applied as `appliedBy` says. */
export const recordedAnswer = (id: string, answer: RecordedAnswer['answer'], appliedBy: RecordedAnswer['appliedBy'] = null): RecordedAnswer => ({ id, answer, note: null, at: '2026-12-06T00:00:00.000Z', appliedBy });
