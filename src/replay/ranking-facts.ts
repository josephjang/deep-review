/**
 * What a ranking of merge-rank says, counted: its severities, the three
 * values its reasons name, whether each severity follows from them by the
 * rubric, and its merged findings; and how the ranking of a replay differs
 * from the recorded one over the same candidates. No model and no ledger
 * is read here.
 */
import type { RankedFinding, Spend } from '../checkpoint/events.ts';
import { counted, factsTable, idList, listed } from '../review/markdown.ts';
import { severities, type Severity, type Verdict } from '../review/vocabulary.ts';
import { pairsOf } from './samples.ts';
import { axisNames, readSeverityValues, severityAxes, severityOf, valuesRead, type AxisReading, type AxisValue, type SeverityAxis, type SeverityReading, type SeverityValues } from './severity-values.ts';

/** A count and its share of a whole, from 0 to 1, or null when the whole is empty. */
export interface Share {
  readonly count: number;
  readonly share: number | null;
}

/** A finding whose severity is not the one that its three values give. */
export interface TableDifference {
  readonly id: string;
  readonly severity: Severity;
  readonly byRubric: Severity;
  readonly values: SeverityValues;
}

/** A finding whose reason does not give each of the three values plainly, with what it says of each axis. */
export interface UnreadFinding {
  readonly id: string;
  readonly severity: Severity;
  readonly values: SeverityReading;
}

/** A finding that holds more than one candidate, with the candidates of each verdict. */
export interface MergedFinding {
  readonly id: string;
  readonly members: readonly string[];
  readonly confirmed: readonly string[];
  readonly plausible: readonly string[];
}

/** What one ranking says, counted. */
export interface RankingFacts {
  readonly findings: number;
  readonly severities: Readonly<Record<Severity, Share>>;
  /** How many reasons give each value of each axis, and how many give the axis none or more than one, which count under no value. A reason that takes one value and names another that also fits counts under the one it takes. */
  readonly values: { readonly [A in SeverityAxis]: Readonly<Record<AxisValue<A>, number>> & { readonly notRead: number } };
  /** Among the findings with the effect `loss` or `wrong`: those with the recovery `unnoticed`, as a share of the ones whose recovery was read, and the ones whose recovery was not. */
  readonly unnoticedOfLossOrWrong: Share & { readonly of: number; readonly recoveryNotRead: number };
  /** Where each `critical` comes from. The four parts add up to `count`. */
  readonly critical: {
    readonly count: number;
    /** The table gives `critical` for the effect and the reach, and the recovery does not lower it. */
    readonly fromTable: number;
    /** The table gives `major`, which the recovery `unnoticed` raises. */
    readonly raisedForUnnoticed: number;
    /** The three values give another severity. */
    readonly againstRubric: number;
    readonly notRead: number;
  };
  /** The findings whose three values were read, and how many of them have the severity that the values give by the rubric. */
  readonly rubric: { readonly read: number; readonly agree: number; readonly differ: readonly TableDifference[]; readonly notRead: readonly UnreadFinding[] };
  /** The findings that hold more than one candidate, and how many of them hold a CONFIRMED and a PLAUSIBLE one. */
  readonly merged: { readonly count: number; readonly mixed: number; readonly findings: readonly MergedFinding[] };
}

/** A recorded finding whose severity the replay changed, with the replayed finding it is matched with. */
export interface ChangedSeverity {
  readonly id: string;
  /** The id of the replayed finding, which differs when the replay merged the candidate into another one. */
  readonly replayedId: string;
  readonly from: Severity;
  readonly to: Severity;
  readonly recordedValues: SeverityReading;
  readonly replayedValues: SeverityReading;
}

/**
 * How a replayed ranking differs from the recorded one. Each recorded
 * finding is matched with the replayed finding that holds its primary
 * candidate, as the primary or as a member. So each recorded finding has
 * exactly one match, one replayed finding can match several, and one that
 * holds no recorded primary matches none and is in `split`.
 */
export interface RankingComparison {
  /** How many recorded findings have each severity (the outer key) and are matched with a replayed finding of each severity (the inner key). */
  readonly matrix: Readonly<Record<Severity, Readonly<Record<Severity, number>>>>;
  readonly changed: readonly ChangedSeverity[];
  /** The replayed findings that match more than one recorded finding, which the replay merged. */
  readonly joined: readonly { readonly id: string; readonly recorded: readonly string[] }[];
  /** The replayed findings that match no recorded finding: candidates that the recorded run had merged into another. */
  readonly split: readonly { readonly id: string; readonly severity: Severity; readonly recordedIn: string }[];
  /** The pairs of candidates that stand in one finding, in each ranking and in both, and the Jaccard index: both over either, or null when neither ranking merged any. */
  readonly pairs: { readonly recorded: number; readonly replayed: number; readonly both: number; readonly jaccard: number | null };
}

/** A part of a whole to four decimals, or null when the whole is empty. */
const ratio = (part: number, whole: number): number | null => (whole === 0 ? null : Math.round((part / whole) * 10_000) / 10_000);

/** The candidates of a finding, primary first. */
const candidatesOf = (finding: RankedFinding): string[] => [finding.id, ...finding.members];

/** A record of one value for each severity, most severe first. */
const bySeverity = <T>(of: (severity: Severity) => T): Record<Severity, T> => Object.fromEntries(severities.map((severity) => [severity, of(severity)])) as Record<Severity, T>;

/** Where a `critical` comes from: one of the parts that `RankingFacts` counts. */
type CriticalOrigin = Exclude<keyof RankingFacts['critical'], 'count'>;

/** The origin of a `critical` finding, given what the rubric gives for its values, or null when they were not read. */
function originOf(rubric: ReturnType<typeof severityOf> | null): CriticalOrigin {
  if (rubric === null) return 'notRead';
  if (rubric.severity !== 'critical') return 'againstRubric';
  return rubric.table === 'critical' ? 'fromTable' : 'raisedForUnnoticed';
}

/** The facts of a ranking, given the verdict of each candidate on the working list. */
export function rankingFacts(ranking: readonly RankedFinding[], verdictOf: (id: string) => Verdict): RankingFacts {
  const read = ranking.map((finding) => {
    const reading = readSeverityValues(finding.reason);
    const values = valuesRead(reading);
    return { finding, reading, values, rubric: values === null ? null : severityOf(values) };
  });
  const valuesOf = (axis: SeverityAxis): Record<string, number> => ({
    ...Object.fromEntries(severityAxes[axis].map((value) => [value, read.filter(({ reading }) => reading[axis].kind === 'read' && reading[axis].value === value).length])),
    notRead: read.filter(({ reading }) => reading[axis].kind === 'not-read').length,
  });
  const harmful = read.filter(({ reading: { effect } }) => effect.kind === 'read' && (effect.value === 'loss' || effect.value === 'wrong')).map(({ reading }) => reading.recovery);
  const recovered = harmful.filter((recovery) => recovery.kind === 'read');
  const unnoticed = recovered.filter((recovery) => recovery.value === 'unnoticed').length;
  const origins = read.filter(({ finding }) => finding.severity === 'critical').map(({ rubric }) => originOf(rubric));
  const ofOrigin = (origin: CriticalOrigin): number => origins.filter((one) => one === origin).length;
  const differ = read.flatMap(({ finding: { id, severity }, values, rubric }): TableDifference[] => (values === null || rubric === null || rubric.severity === severity ? [] : [{ id, severity, byRubric: rubric.severity, values }]));
  const notRead = read.flatMap(({ finding: { id, severity }, reading, values }): UnreadFinding[] => (values === null ? [{ id, severity, values: reading }] : []));
  const merged = ranking.filter((finding) => finding.members.length > 0).map((finding): MergedFinding => {
    const of = (verdict: Verdict): string[] => candidatesOf(finding).filter((id) => verdictOf(id) === verdict);
    return { id: finding.id, members: finding.members, confirmed: of('CONFIRMED'), plausible: of('PLAUSIBLE') };
  });
  return {
    findings: ranking.length,
    severities: bySeverity((severity) => {
      const count = ranking.filter((finding) => finding.severity === severity).length;
      return { count, share: ratio(count, ranking.length) };
    }),
    values: Object.fromEntries(axisNames.map((axis) => [axis, valuesOf(axis)])) as unknown as RankingFacts['values'],
    unnoticedOfLossOrWrong: { count: unnoticed, of: recovered.length, share: ratio(unnoticed, recovered.length), recoveryNotRead: harmful.length - recovered.length },
    critical: {
      count: origins.length,
      fromTable: ofOrigin('fromTable'),
      raisedForUnnoticed: ofOrigin('raisedForUnnoticed'),
      againstRubric: ofOrigin('againstRubric'),
      notRead: ofOrigin('notRead'),
    },
    rubric: { read: ranking.length - notRead.length, agree: ranking.length - notRead.length - differ.length, differ, notRead },
    merged: { count: merged.length, mixed: merged.filter(({ confirmed, plausible }) => confirmed.length > 0 && plausible.length > 0).length, findings: merged },
  };
}

/** Each pair of candidates that stand in one finding, as one key whatever their order. */
function mergedPairs(ranking: readonly RankedFinding[]): Set<string> {
  return new Set(ranking.flatMap((finding) => pairsOf(candidatesOf(finding).sort()).map(([one, other]) => `${one} ${other}`)));
}

/** How `replayed` differs from `recorded`, two rankings of the same candidates. */
export function compareRankings(recorded: readonly RankedFinding[], replayed: readonly RankedFinding[]): RankingComparison {
  const holderIn = (ranking: readonly RankedFinding[]): ReadonlyMap<string, RankedFinding> => new Map(ranking.flatMap((finding) => candidatesOf(finding).map((id) => [id, finding] as const)));
  const replayedHolder = holderIn(replayed);
  const recordedHolder = holderIn(recorded);
  const matches = recorded.map((finding) => {
    const match = replayedHolder.get(finding.id);
    if (match === undefined) throw new Error(`The replayed ranking holds no candidate ${finding.id}, which the recorded one does`);
    return { finding, match };
  });
  const recordedPairs = mergedPairs(recorded);
  const replayedPairs = mergedPairs(replayed);
  const both = [...recordedPairs].filter((pair) => replayedPairs.has(pair)).length;
  const matchedBy = replayed.map((finding) => ({ finding, recorded: matches.filter(({ match }) => match === finding).map((entry) => entry.finding.id) }));
  return {
    matrix: bySeverity((from) => bySeverity((to) => matches.filter(({ finding, match }) => finding.severity === from && match.severity === to).length)),
    changed: matches.filter(({ finding, match }) => finding.severity !== match.severity).map(({ finding, match }) => ({
      id: finding.id,
      replayedId: match.id,
      from: finding.severity,
      to: match.severity,
      recordedValues: readSeverityValues(finding.reason),
      replayedValues: readSeverityValues(match.reason),
    })),
    joined: matchedBy.filter((entry) => entry.recorded.length > 1).map((entry) => ({ id: entry.finding.id, recorded: entry.recorded })),
    split: matchedBy.filter((entry) => entry.recorded.length === 0).map(({ finding }) => ({ id: finding.id, severity: finding.severity, recordedIn: recordedHolder.get(finding.id)!.id })),
    pairs: { recorded: recordedPairs.size, replayed: replayedPairs.size, both, jaccard: ratio(both, recordedPairs.size + replayedPairs.size - both) },
  };
}

/** One ranking of the comparison: what gave it, its facts, and what its workers spent. */
export interface RankingSide {
  readonly runtime: string;
  readonly model: string;
  readonly effort: string;
  readonly facts: RankingFacts;
  readonly spend: Spend;
}

const percent = (share: number | null): string => (share === null ? 'no share' : `${(share * 100).toFixed(0)}%`);

/** A number a runtime may not report, which is never shown as zero. */
const reported = (value: number | null, words: (value: number) => string = String): string => (value === null ? 'not reported' : words(value));

const readingWords = (reading: AxisReading): string => (reading.kind === 'read' ? reading.value : reading.named.length === 0 ? 'not read' : `not read (${listed(reading.named)})`);

const valueWords = (values: SeverityReading): string => axisNames.map((axis) => `${axis} ${readingWords(values[axis])}`).join(', ');

/** A list, or the words that stand for an empty one. */
const listOr = (items: readonly string[], none: string): string[] => (items.length === 0 ? [none] : items.map((item) => `- ${item}`));

const sidesOf = (recorded: RankingFacts, replayed: RankingFacts, read: (facts: RankingFacts) => number | string): string[] => [String(read(recorded)), String(read(replayed))];

/** Which parts of the prompt of a replay are the ones the recorded worker was sent. */
export interface SameAsRecorded {
  readonly rolePrompt: boolean;
  readonly task: boolean;
  readonly scopeBlock: boolean;
}

/** The comparison as Markdown: the same facts of both rankings side by side, then what the replay changed. `same` says whether both workers were sent the same role prompt, the same task and the same scope block. */
export function renderRankingComparison(run: string, recorded: RankingSide, replayed: RankingSide, comparison: RankingComparison, same: SameAsRecorded): string {
  const one = recorded.facts;
  const other = replayed.facts;
  const row = (name: string, read: (facts: RankingFacts) => number | string): string[] => [name, ...sidesOf(one, other, read)];
  const spendRow = (name: string, read: (spend: Spend) => string): string[] => [name, read(recorded.spend), read(replayed.spend)];
  const side = ({ runtime, model, effort }: RankingSide): string => `${runtime} ${model} at effort ${effort}`;
  const columns = ['', 'Recorded', 'Replayed'];
  const exceptions = (name: string, facts: RankingFacts): string[] => [
    ...facts.rubric.differ.map((entry) => `${name}, ${entry.id}: ${entry.severity}, and the rubric gives ${entry.byRubric} for effect ${entry.values.effect}, reach ${entry.values.reach}, recovery ${entry.values.recovery}.`),
    ...facts.rubric.notRead.map((entry) => `${name}, ${entry.id}: ${entry.severity}, and its values cannot all be read: ${valueWords(entry.values)}.`),
  ];
  const mergedLines = (name: string, facts: RankingFacts): string[] => facts.merged.findings.map((entry) => `${name}, ${entry.id} with ${idList(entry.members)}: ${listed([...(entry.confirmed.length === 0 ? [] : [`CONFIRMED ${idList(entry.confirmed)}`]), ...(entry.plausible.length === 0 ? [] : [`PLAUSIBLE ${idList(entry.plausible)}`])])}.`);
  const { pairs } = comparison;
  const recordedOr = (is: boolean): string => (is ? 'the recorded one' : 'not the recorded one');
  return `${[
    `# The ranking of run ${run}, replayed`,
    '',
    `Recorded: ${side(recorded)}. Replayed: ${side(replayed)}.`,
    `The role prompt of the replay is ${recordedOr(same.rolePrompt)}, its task, which lists the findings, is ${recordedOr(same.task)}, and its scope block, which gives the conventions, the account of the change and the patch, is ${recordedOr(same.scopeBlock)}, apart from the paths.`,
    '',
    '## Severities',
    '',
    ...factsTable(columns, [
      row('Findings', (facts) => facts.findings),
      ...severities.map((severity) => row(severity, ({ severities: { [severity]: { count, share } } }) => `${String(count)} (${percent(share)})`)),
    ]),
    '',
    '## The three values that the reasons name',
    '',
    'A value is read from the words of the reason. "Not read" counts the reasons that give the axis no value, or more than one, as in `none to costly`. A value that a reason only names beside the one it takes does not count.',
    '',
    ...factsTable(['Axis', 'Value', 'Recorded', 'Replayed'], axisNames.flatMap((axis) => [...severityAxes[axis], 'notRead'].map((value) => [axis, value === 'notRead' ? 'not read' : value, ...sidesOf(one, other, (facts) => (facts.values[axis] as Readonly<Record<string, number>>)[value]!)]))),
    '',
    ...factsTable(columns, [
      row('`unnoticed` among the findings with the effect `loss` or `wrong` whose recovery was read', ({ unnoticedOfLossOrWrong: { count, of, share } }) => `${String(count)} of ${String(of)} (${percent(share)})`),
      row('The same findings whose recovery was not read', (facts) => facts.unnoticedOfLossOrWrong.recoveryNotRead),
    ]),
    '',
    '## Where the severities come from',
    '',
    ...factsTable(columns, [
      row('`critical` findings', (facts) => facts.critical.count),
      row('`critical` from the table of effect and reach', (facts) => facts.critical.fromTable),
      row('`critical` raised from `major` for `unnoticed`', (facts) => facts.critical.raisedForUnnoticed),
      row('`critical` against the rubric', (facts) => facts.critical.againstRubric),
      row('`critical` with values that cannot be read', (facts) => facts.critical.notRead),
      row('Findings that agree with the rubric, of those with three values read', ({ rubric }) => `${String(rubric.agree)} of ${String(rubric.read)}`),
    ]),
    '',
    ...listOr([...exceptions('Recorded', one), ...exceptions('Replayed', other)], 'Each finding of both rankings has the severity that its three values give.'),
    '',
    '## Merged findings',
    '',
    ...factsTable(columns, [
      row('Findings that hold more than one candidate', (facts) => facts.merged.count),
      row('Those that hold CONFIRMED and PLAUSIBLE candidates', (facts) => facts.merged.mixed),
      ['Pairs of candidates in one finding', String(pairs.recorded), String(pairs.replayed)],
    ]),
    '',
    pairs.jaccard === null ? 'Neither ranking merged any candidates, so the merged pairs have no agreement to give.' : `${counted(pairs.both, 'pair is', 'pairs are')} in both rankings. The agreement of the merged pairs (Jaccard: the pairs in both over the pairs in either) is ${pairs.jaccard.toFixed(2)}.`,
    ...(one.merged.count + other.merged.count === 0 ? [] : ['', ...listOr([...mergedLines('Recorded', one), ...mergedLines('Replayed', other)], '')]),
    '',
    '## Each recorded finding in the replay',
    '',
    'A recorded finding is matched with the replayed finding that holds its primary candidate. Each row holds the recorded findings of one severity, and the columns give the severity of their matches.',
    '',
    ...factsTable(['Recorded', ...severities.map((severity) => `Replayed ${severity}`)], severities.map((from) => [from, ...severities.map((to) => String(comparison.matrix[from][to]))])),
    '',
    `### Findings with another severity: ${String(comparison.changed.length)}`,
    '',
    ...listOr(comparison.changed.map((entry) => `${entry.id}${entry.replayedId === entry.id ? '' : `, now in ${entry.replayedId}`}: ${entry.from} to ${entry.to}. Recorded: ${valueWords(entry.recordedValues)}. Replayed: ${valueWords(entry.replayedValues)}.`), 'None.'),
    '',
    `### Findings that only the replay merged: ${String(comparison.joined.length)}`,
    '',
    ...listOr(comparison.joined.map((entry) => `${entry.id} holds the recorded findings ${idList(entry.recorded)}.`), 'None.'),
    '',
    `### Findings that the replay split off: ${String(comparison.split.length)}`,
    '',
    'These match no recorded finding, so the table above does not count them.',
    '',
    ...listOr(comparison.split.map((entry) => `${entry.id}, ${entry.severity}: the recorded run had merged it into ${entry.recordedIn}.`), 'None.'),
    '',
    '## Cost',
    '',
    'The input tokens include the cached ones.',
    '',
    ...factsTable(columns, [
      spendRow('Workers', (spend) => String(spend.workers)),
      spendRow('Input tokens', (spend) => reported(spend.inputTokens)),
      spendRow('Cached input tokens', (spend) => reported(spend.cachedInputTokens)),
      spendRow('Output tokens', (spend) => reported(spend.outputTokens)),
      spendRow('Seconds', (spend) => spend.seconds.toFixed(1)),
      spendRow('USD', (spend) => `${reported(spend.costUsd, (usd) => usd.toFixed(2))}${spend.costUsd !== null && (spend.costUnreported ?? 0) > 0 ? `, and ${counted(spend.costUnreported!, 'worker', 'workers')} reported none` : ''}`),
    ]),
  ].join('\n')}\n`;
}
