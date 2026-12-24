// The JSON form of a run as `report --json` builds it, for the tests that read it.
import type { RunState } from '../../src/checkpoint/fold.ts';
import type { RelatedState } from '../../src/checkpoint/related-state.ts';
import { briefJson, briefJsonV11, type BriefJsonV11, type BriefJsonV12, type BriefLocal } from '../../src/review/brief-json.ts';
import { briefOf } from '../../src/review/brief.ts';
import type { PassedOver } from '../../src/review/report-choice.ts';

/** The JSON form of the run `state` with the local facts given, the later runs `report` passed over, and the related repositories given in place of its own. */
export const jsonOf = (state: RunState, local: BriefLocal, notShown: readonly PassedOver[] = [], related: RelatedState | null = null): BriefJsonV12 =>
  briefJson(briefOf(state), local, notShown, { ...state.review!, related });

/** Version 11 of the JSON form, from an output of version 12 whose citations are in no text of the valuer: the same fields less the review values. */
export function asV11({ valuer: _valuer, findings, ...json }: BriefJsonV12): BriefJsonV11 {
  return briefJsonV11.parse({ ...json, version: 11, findings: findings.map(({ reviewValue: _reviewValue, ...finding }) => finding) });
}
