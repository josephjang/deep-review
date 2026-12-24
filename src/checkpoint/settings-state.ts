/**
 * What a run's records of the settings say about one setting (R6 of the
 * configuration): the one rule of what a run recorded, which the fold's
 * check of a plan of checks, `settingOf` and the controller's check
 * settings all read, so a change to the precedence of the fix side or to
 * what counts as recorded reaches them alike.
 */
import type { ExistingResponse, PublishForm, Severity } from '../review/vocabulary.ts';
import type { ReviewConfiguration, SettingsRecorded } from './events.ts';

/** The layer a record names for a setting. */
export type RecordedLayer = NonNullable<SettingsRecorded['layers'][keyof SettingsRecorded['layers']]>;

/**
 * One setting as the records hold it: from the fix side a continuation's
 * `fix.pinned@2` recorded, for a setting it records, else from the
 * configuration's settings block; its layer, and the value the record
 * holds, undefined for one whose value a version 5 field or the pin's
 * `checks` holds instead. Undefined for a setting no record names: any
 * setting of a run configured before the settings, and a check setting
 * of a run that does not fix.
 */
export function recordedSetting(configuration: Pick<ReviewConfiguration, 'settings' | 'fixSettings'>, name: string): { readonly value: unknown; readonly layer: RecordedLayer } | undefined {
  const fixSide = configuration.fixSettings;
  const record = fixSide !== null && Object.hasOwn(fixSide.layers, name) ? fixSide : configuration.settings;
  const layer = (record?.layers as Readonly<Partial<Record<string, RecordedLayer>>> | undefined)?.[name];
  if (record === null || layer === undefined) return undefined;
  return { value: (record.values as Readonly<Partial<Record<string, unknown>>>)[name], layer };
}

/**
 * Whether a general setting whose value and layer are `given` gave a
 * setting the value and layer `own` it has (R16 of the minor findings in
 * the posted review): the general setting has a value, which the default
 * layer never gives, with the same layer and the same value as the
 * setting. One layer that sets both to one value reads as the general
 * setting, and the review is the same with each key. The one test of it,
 * which the fold reads on the recorded settings and the configuration
 * code on the resolved or recorded ones.
 */
export function generalGave(given: { readonly value: unknown; readonly layer: string } | undefined, own: { readonly value: unknown; readonly layer: string } | undefined): boolean {
  if (own === undefined || given === undefined || given.value === null || given.value === undefined || given.layer === 'default') return false;
  return given.layer === own.layer && JSON.stringify(given.value) === JSON.stringify(own.value);
}

/** The setting of the response to an `existing` finding of each severity (R5 of what a review asks). */
export const existingSettingNames = {
  critical: 'findings.existing.critical',
  major: 'findings.existing.major',
  minor: 'findings.existing.minor',
} as const satisfies Record<Severity, string>;
export type ExistingSettingName = (typeof existingSettingNames)[Severity];

/** The response to an `existing` finding of one severity as a run recorded it, with its setting and layer. */
export interface RecordedResponse {
  readonly name: ExistingSettingName;
  readonly value: ExistingResponse;
  readonly layer: RecordedLayer;
}

/**
 * The response a run recorded for an `existing` finding of `severity`
 * (R5, R10 of what a review asks), or null for a run that recorded none,
 * configured before the 3 settings, which every reader reads as `act`.
 * A critical `leave` is refused here, where the demand reads the response,
 * whatever way the configuration came in (PD4 of what a review asks).
 */
export function recordedResponse(configuration: Pick<ReviewConfiguration, 'settings' | 'fixSettings'>, severity: Severity): RecordedResponse | null {
  const name = existingSettingNames[severity];
  const recorded = recordedSetting(configuration, name);
  if (recorded === undefined) return null;
  const value = recorded.value as ExistingResponse;
  if (severity === 'critical' && value === 'leave') throw new Error(`${name} recorded as leave, which its schema refuses`);
  return { name, value, layer: recorded.layer };
}

/** Whether a run recorded the 3 settings of the response (condition 1 of R6 of what a review asks): a run configured at `review.configured@17` or `@18`. */
export const recordsResponses = (configuration: Pick<ReviewConfiguration, 'settings' | 'fixSettings'>): boolean => recordedSetting(configuration, existingSettingNames.critical) !== undefined;

/**
 * Whether a run records the earlier judgments of its pull request before
 * its decider starts (R22, TD7 of what a review asks): a run configured at
 * `review.configured@18`, the only version whose record holds both the
 * policy of the review and the 3 settings of the response. A run
 * configured before keeps its task and its version of the decisions, also
 * when a newer engine resumes it (R29).
 */
export const carriesJudgments = (configuration: Pick<ReviewConfiguration, 'settings' | 'fixSettings'>): boolean => recordsResponses(configuration) && recordedSetting(configuration, 'review.approval') !== undefined;

/** The form of the posted review as a run recorded it, with its layer. */
export interface RecordedForm {
  readonly value: PublishForm;
  readonly layer: RecordedLayer;
}

/**
 * The form of the posted review that a run recorded (R1, R19 of the review
 * that gives requests): a run configured at `review.configured@27` or
 * `@28`, or null for each other run, whose review has the form `report`. It is here
 * and not beside `recordedMinorOf` in `publish-fold.ts`, since
 * `review-fold.ts`, which `publish-fold.ts` imports, reads it too.
 */
export function recordedFormOf(review: { readonly configuration: Pick<ReviewConfiguration, 'settings' | 'fixSettings'> }): RecordedForm | null {
  const recorded = recordedSetting(review.configuration, 'publish.form');
  return recorded === undefined ? null : { value: recorded.value as PublishForm, layer: recorded.layer };
}
