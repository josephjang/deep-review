/**
 * The three values that a finding's severity follows from, read from the
 * words of its reason, and the severity they give. The rubric in
 * `roles/fragments/phase4-list.md` asks merge-rank to name the effect, the
 * reach and the recovery of each finding in its `reason`, and no field of
 * the ranking holds them, so a tool that counts them reads the text. A
 * value that the text does not give plainly is reported as not read: it is
 * never counted as one of the known values.
 */
import { listed } from '../review/markdown.ts';
import { severities, type Severity } from '../review/vocabulary.ts';

/** The values of each axis, in the order of the rubric. A test holds them, and the table below, to the rubric. */
export const severityAxes = {
  effect: ['loss', 'wrong', 'costly', 'none'],
  reach: ['always', 'common', 'rare'],
  recovery: ['self-fixed', 'needs-fix', 'unnoticed'],
} as const;

export type SeverityAxis = keyof typeof severityAxes;
export type AxisValue<A extends SeverityAxis> = (typeof severityAxes)[A][number];
export type SeverityValues = { readonly [A in SeverityAxis]: AxisValue<A> };

/** The axes, in the order of the rubric. */
export const axisNames = Object.keys(severityAxes) as SeverityAxis[];

/** What a reason says of one axis: its value, or the values it names when it does not name exactly one. */
export type AxisReading<V extends string = string> =
  | { readonly kind: 'read'; readonly value: V }
  | { readonly kind: 'not-read'; readonly named: readonly V[] };

export type SeverityReading = { readonly [A in SeverityAxis]: AxisReading<AxisValue<A>> };

/** What may stand between two words of a statement: spaces, and the quotes and the emphasis that a text may put around a word. */
const gap = '[\\s`\'"*_]*';

/** The start and the end of a word. `\b` takes an underscore for a letter, so these look past the underscores of emphasis: `_wrong_` is the word, and `wrong_thing` and `side_effect` are longer ones. */
const wordStart = '(?<![^\\W_]_*)';
const wordEnd = '(?!_*[^\\W_])';

/**
 * A statement of one axis: its name, then its value, with only a colon, an
 * equals sign or `is` between them, each in marks or not, as in
 * ``Effect `wrong` ``, `reach: common` or `Recovery is needs-fix`. The
 * second group is a value that the text joins to the first, as in `none to
 * costly`, which leaves the axis with no one value. A longer word that
 * starts with a value is not the value, and neither is a value that runs
 * on with `of`, as in `none of the callers`. Marks around a value set it
 * apart from the `of`, as in `` `loss` of data ``, except for `none`. Two
 * gaps never stand side by side, because each way to divide a run of marks
 * between them would be tried.
 */
const statementOf = (axis: SeverityAxis): RegExp => {
  const value = `(${severityAxes[axis].join('|')})${wordEnd}(?!-)(?!\\s+of${wordEnd})(?!(?<=none)${gap}of${wordEnd})`;
  return new RegExp(`${wordStart}${axis}${wordEnd}${gap}(?:(?:[:=]|is${wordEnd})${gap})?${value}(?:${gap}(?:to|or|and|/)${gap}${value})?`, 'gi');
};

const statements: Readonly<Record<SeverityAxis, RegExp>> = { effect: statementOf('effect'), reach: statementOf('reach'), recovery: statementOf('recovery') };

function readAxis<A extends SeverityAxis>(reason: string, axis: A): AxisReading<AxisValue<A>> {
  const values = [...reason.matchAll(statements[axis])].flatMap((match) => [match[1], match[2]]).filter((value) => value !== undefined);
  const named = [...new Set(values.map((value) => value.toLowerCase() as AxisValue<A>))];
  return named.length === 1 ? { kind: 'read', value: named[0]! } : { kind: 'not-read', named };
}

/** What a reason says of one axis, in words: the value, or that it is not read, with the values it names. */
export const readingWords = (reading: AxisReading): string => (reading.kind === 'read' ? reading.value : reading.named.length === 0 ? 'not read' : `not read (${listed(reading.named)})`);

/** What the reason of a finding says of each axis. */
export const readSeverityValues = (reason: string): SeverityReading => ({ effect: readAxis(reason, 'effect'), reach: readAxis(reason, 'reach'), recovery: readAxis(reason, 'recovery') });

/** The three values of a reading, or null when any of them was not read. */
export function valuesRead({ effect, reach, recovery }: SeverityReading): SeverityValues | null {
  return effect.kind === 'read' && reach.kind === 'read' && recovery.kind === 'read' ? { effect: effect.value, reach: reach.value, recovery: recovery.value } : null;
}

/** The rubric's table: the severity of an effect at a reach, before the step of the recovery. */
export const severityTable: { readonly [E in AxisValue<'effect'>]: { readonly [R in AxisValue<'reach'>]: Severity } } = {
  loss: { always: 'critical', common: 'critical', rare: 'major' },
  wrong: { always: 'critical', common: 'major', rare: 'minor' },
  costly: { always: 'major', common: 'minor', rare: 'minor' },
  none: { always: 'minor', common: 'minor', rare: 'minor' },
};

/** The severity `steps` above another, or below it for a negative number, which ends at the highest and the lowest. */
const stepped = (severity: Severity, steps: number): Severity => severities[Math.min(severities.length - 1, Math.max(0, severities.indexOf(severity) - steps))]!;

/**
 * The severity that three values give by the rubric, and the table's own
 * before the step of the recovery. `unnoticed` raises it one step, except
 * for the effects `costly` and `none`; `self-fixed` lowers it one step.
 */
export function severityOf({ effect, reach, recovery }: SeverityValues): { readonly table: Severity; readonly severity: Severity } {
  const table = severityTable[effect][reach];
  const raised = recovery === 'unnoticed' && effect !== 'costly' && effect !== 'none';
  return { table, severity: stepped(table, raised ? 1 : recovery === 'self-fixed' ? -1 : 0) };
}
