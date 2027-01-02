/**
 * What the answer of a decider says, counted: its decisions, why it left a
 * finding, the decisions of each severity and of each effect, and the
 * fixes of findings that have no effect on behavior; and how the decisions
 * of a replay differ from the recorded ones over the same findings. No
 * model and no ledger is read here.
 */
import type { FoldedDecision, RankedFinding, Spend } from '../checkpoint/events.ts';
import { capitalized, factsTable, idList } from '../review/markdown.ts';
import { decisionCounts, decisionKinds, leaveReasons, severities, type DecisionKind, type LeaveReason, type Severity } from '../review/vocabulary.ts';
import { comparedLines, costSection, listOr, sideColumns, type ComparedWorker, type NotCompared, type SameAsRecorded } from './comparison.ts';
import { readingWords, readSeverityValues, severityAxes, type AxisReading, type AxisValue } from './severity-values.ts';

type Effect = AxisValue<'effect'>;

/** A ranked finding as its decision is counted: its number in the review, its severity, and the effect that its reason names. */
export interface ReadFinding {
  readonly finding: number;
  readonly id: string;
  readonly severity: Severity;
  readonly effect: AxisReading<Effect>;
}

/** The findings of a ranking, given in the order of the report, which numbers them from 1. */
export const readFindings = (ranking: readonly RankedFinding[]): ReadFinding[] =>
  ranking.map(({ id, severity, reason }, index) => ({ finding: index + 1, id, severity, effect: readSeverityValues(reason).effect }));

/** The findings whose reason does not give exactly one effect. */
export const effectsNotRead = (findings: readonly ReadFinding[]): ReadFinding[] => findings.filter(({ effect }) => effect.kind === 'not-read');

type DecisionCounts = Readonly<Record<DecisionKind, number>>;

/** What the decisions of one decider say, counted. */
export interface DecisionFacts {
  readonly findings: number;
  readonly decisions: DecisionCounts;
  /** The findings left for each reason. */
  readonly leaveReasons: Readonly<Record<LeaveReason, number>>;
  readonly bySeverity: Readonly<Record<Severity, DecisionCounts>>;
  /** The decisions of the findings with each effect, and under `notRead` those of the findings whose reason does not give exactly one, which count under no effect. */
  readonly byEffect: Readonly<Record<Effect | 'notRead', DecisionCounts>>;
  /** The findings with the effect `none`, how many of them got a fix, and the ones whose fix records no rejected alternative. */
  readonly effectNone: { readonly findings: number; readonly fixed: number; readonly withoutRejected: { readonly count: number; readonly ids: readonly string[] } };
}

/** Each finding with its decision, in the order of the findings. */
function decidedFindings(findings: readonly ReadFinding[], decisions: readonly FoldedDecision[]): { readonly read: ReadFinding; readonly decision: FoldedDecision }[] {
  const byId = new Map(decisions.map((decision) => [decision.id, decision]));
  return findings.map((read) => {
    const decision = byId.get(read.id);
    if (decision === undefined) throw new Error(`There is no decision of finding ${read.id}`);
    return { read, decision };
  });
}

/** A record of one value for each key. */
const recordOf = <K extends string, V>(keys: readonly K[], of: (key: K) => V): Record<K, V> => Object.fromEntries(keys.map((key) => [key, of(key)])) as Record<K, V>;

/** The effects in the order of the rubric, and the findings that give none of them plainly. */
const effectRows = [...severityAxes.effect, 'notRead'] as const;

/** The row that a finding counts in by its effect. */
const effectRowOf = ({ effect }: ReadFinding): Effect | 'notRead' => (effect.kind === 'read' ? effect.value : 'notRead');

/** The facts of the decisions of one decider over `findings`. */
export function decisionFacts(findings: readonly ReadFinding[], decisions: readonly FoldedDecision[]): DecisionFacts {
  const decided = decidedFindings(findings, decisions);
  const countsOf = (counts: (read: ReadFinding) => boolean): DecisionCounts => decisionCounts(decided.filter(({ read }) => counts(read)).map(({ decision }) => decision));
  const none = decided.filter(({ read }) => effectRowOf(read) === 'none').map(({ decision }) => decision);
  const fixed = none.filter((decision) => decision.decision === 'fix');
  const withoutRejected = fixed.filter((decision) => decision.fix.rejected.length === 0).map(({ id }) => id);
  return {
    findings: findings.length,
    decisions: countsOf(() => true),
    leaveReasons: recordOf(leaveReasons, (reason) => decided.filter(({ decision }) => decision.leave?.reason === reason).length),
    bySeverity: recordOf(severities, (severity) => countsOf((read) => read.severity === severity)),
    byEffect: recordOf(effectRows, (effect) => countsOf((read) => effectRowOf(read) === effect)),
    effectNone: { findings: none.length, fixed: fixed.length, withoutRejected: { count: withoutRejected.length, ids: withoutRejected } },
  };
}

/** A decision as the comparison names it: its kind, and the reason of a `leave`. */
export interface GivenDecision {
  readonly decision: DecisionKind;
  readonly leave: LeaveReason | null;
}

/** A finding that the two deciders did not decide alike. */
export interface ChangedDecision extends ReadFinding {
  readonly recorded: GivenDecision;
  readonly replayed: GivenDecision;
}

/** How the decisions of a replay differ from the recorded ones. The three parts add up to the findings. */
export interface DecisionComparison {
  /** The findings with the same decision, and the same reason for a `leave`. */
  readonly same: number;
  readonly changed: readonly ChangedDecision[];
  /** The findings that both deciders left, each for a different reason. */
  readonly otherReason: readonly ChangedDecision[];
}

/** How `replayed` differs from `recorded`, the decisions of two deciders over the same findings. */
export function compareDecisions(findings: readonly ReadFinding[], recorded: readonly FoldedDecision[], replayed: readonly FoldedDecision[]): DecisionComparison {
  const given = ({ decision, leave }: FoldedDecision): GivenDecision => ({ decision, leave: leave?.reason ?? null });
  const others = decidedFindings(findings, replayed);
  const both = decidedFindings(findings, recorded).map(({ read, decision }, index): ChangedDecision => ({ ...read, recorded: given(decision), replayed: given(others[index]!.decision) }));
  const changed = both.filter((entry) => entry.recorded.decision !== entry.replayed.decision);
  const otherReason = both.filter((entry) => entry.recorded.decision === entry.replayed.decision && entry.recorded.leave !== entry.replayed.leave);
  return { same: both.length - changed.length - otherReason.length, changed, otherReason };
}

/** One decider of the comparison: what it ran on, what its decisions say, what its workers spent, and whether the worker that gave them was told of a refused answer, which is null when its prompt could not be read. */
export interface DecisionSide extends ComparedWorker {
  readonly facts: DecisionFacts;
  readonly spend: Spend;
  readonly toldOfRefusal: boolean | null;
}

const decisionWords = ({ decision, leave }: GivenDecision): string => `\`${decision}\`${leave === null ? '' : ` as \`${leave}\``}`;

/** The comparison as Markdown: the facts of both deciders side by side, then each finding that they did not decide alike. `same` says whether both workers were sent the same role prompt, the same task and the same scope block, or why that is not known. */
export function renderDecisionComparison(run: string, recorded: DecisionSide, replayed: DecisionSide, comparison: DecisionComparison, findings: readonly ReadFinding[], same: SameAsRecorded | NotCompared): string {
  const sides = [['recorded', recorded], ['replayed', replayed]] as const;
  const row = (name: string, read: (facts: DecisionFacts) => number): string[] => [name, String(read(recorded.facts)), String(read(replayed.facts))];
  const told = sides.flatMap(([name, { toldOfRefusal }]) => {
    if (toldOfRefusal === null) return [`For the same reason it is not known whether the worker that gave the ${name} decisions was told what the check refused an earlier answer for.`];
    return toldOfRefusal ? [`The ${name} decisions come from a later worker, which was also told what the check refused an earlier answer for.`] : [];
  });
  /** A table with one row for each key, and in it the findings and both counts of each decision. */
  const countsTable = <K extends string>(label: string, keys: readonly K[], nameOf: (key: K) => string, read: (facts: DecisionFacts) => Readonly<Record<K, DecisionCounts>>): string[] => factsTable(
    [label, 'Findings', ...sides.flatMap(([name]) => decisionKinds.map((kind) => `${name} \`${kind}\``))],
    keys.map((key) => {
      const counts = sides.map(([, side]) => read(side.facts)[key]);
      return [nameOf(key), String(decisionKinds.reduce((total, kind) => total + counts[0]![kind], 0)), ...counts.flatMap((of) => decisionKinds.map((kind) => String(of[kind])))];
    }),
  );
  const unread = effectsNotRead(findings);
  const named = ({ finding, id }: ReadFinding): string => `Finding ${String(finding)} (${id})`;
  const changedLines = (entries: readonly ChangedDecision[]): string[] => listOr(entries.map((entry) => `${named(entry)}, ${entry.severity}, effect ${readingWords(entry.effect)}: ${decisionWords(entry.recorded)} to ${decisionWords(entry.replayed)}.`), 'None.');
  const withoutRejected = sides.flatMap(([name, { facts: { effectNone: { withoutRejected: { ids } } } }]) => (ids.length === 0 ? [] : [`${capitalized(name)}: ${idList(ids)}.`]));
  return `${[
    `# The decisions of run ${run}, replayed`,
    '',
    ...comparedLines(recorded, replayed, same),
    ...told,
    '',
    '## Decisions',
    '',
    ...factsTable(sideColumns, [
      row('Findings', (facts) => facts.findings),
      ...decisionKinds.map((kind) => row(`\`${kind}\``, (facts) => facts.decisions[kind])),
      ...leaveReasons.map((reason) => row(`\`leave\` as \`${reason}\``, (facts) => facts.leaveReasons[reason])),
    ]),
    '',
    '## Decisions by severity',
    '',
    ...countsTable('Severity', severities, (severity) => severity, (facts) => facts.bySeverity),
    '',
    '## Decisions by effect',
    '',
    'The effect is read from the words of the reason that merge-rank gave the finding. "Not read" counts the findings whose reason gives no effect, or more than one.',
    '',
    ...countsTable('Effect', effectRows, (effect) => (effect === 'notRead' ? 'not read' : effect), (facts) => facts.byEffect),
    ...(unread.length === 0 ? [] : ['', ...listOr(unread.map((entry) => `${named(entry)}: ${readingWords(entry.effect)}.`), '')]),
    '',
    '## Fixes of findings with the effect `none`',
    '',
    'Such a finding asks for a cleanup that changes no behavior.',
    '',
    ...factsTable(sideColumns, [
      row('Findings with the effect `none`', (facts) => facts.effectNone.findings),
      row('Those with a fix', (facts) => facts.effectNone.fixed),
      row('Those fixes that record no rejected alternative', (facts) => facts.effectNone.withoutRejected.count),
    ]),
    ...(withoutRejected.length === 0 ? [] : ['', 'The findings whose fix records no rejected alternative:', '', ...listOr(withoutRejected, '')]),
    '',
    `## Each finding in the replay`,
    '',
    `The replay gives ${String(comparison.same)} of the ${String(findings.length)} findings the recorded decision, with the recorded reason for a \`leave\`.`,
    '',
    `### Findings with another decision: ${String(comparison.changed.length)}`,
    '',
    ...changedLines(comparison.changed),
    '',
    `### Findings left for another reason: ${String(comparison.otherReason.length)}`,
    '',
    ...changedLines(comparison.otherReason),
    '',
    ...costSection(recorded.spend, replayed.spend),
  ].join('\n')}\n`;
}
