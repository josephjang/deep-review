/**
 * The writer's explanation of the review of a pull request (R18, R19,
 * TD8, TD9 of the review on the pull request; R4, R10, R11, R13, TD2 of
 * the review that reads as a report): which findings it explains, the
 * merge of an answer, checked part by part in `explanation-checks.ts`,
 * with the earlier one of its unit, and what `explanation.recorded`
 * records of them; `writer-task.ts` gives the writer's task. A run
 * configured at `review.configured@27` or `@28` with the form `requests` has its
 * writer answer in the sixth form, which adds the short texts of that form
 * (R13, TD5 of the review that gives requests), recorded at version 6; any
 * other run configured at `review.configured@15` or later keeps the fifth
 * form, which adds what is at stake in the change (R11, TD9 of the risk of
 * a change), recorded at version 5; a run configured at version 13 keeps
 * the fourth form, in which it writes every sentence of the review (TD1,
 * TD2 of the review in the writer's words), recorded at version 4; a run
 * configured at version 12 keeps the third form, which
 * adds the core of the change and the sentences of the conditions (R2,
 * R3, R5, R8, TD2 of the core of the change on the pull request),
 * recorded at version 3; a run configured at version 11 keeps the second
 * form, with the areas and the refuted lines and no account, recorded at
 * version 2; and a run configured before keeps the first, at version 1.
 * The answer as
 * the evidence store freezes it reads as one `WriterAnswer` whatever
 * its version, which the form of the pull request renders beside the
 * ledger's own words.
 */
import { z } from 'zod';
import type { NewEvent } from '../checkpoint/checkpoint.ts';
import { recordedLanguageFailuresV1, recordedTextLengthV1, type DroppedPart, type DroppedPartV1, type DroppedPartV2, type DroppedPartV3, type DroppedPartV4, type DroppedPartV5, type DroppedPartV6, type ExplanationRecorded, type ExplanationRecordedV1, type ExplanationRecordedV2, type ExplanationRecordedV3, type ExplanationRecordedV4, type ExplanationRecordedV5, type ExplanationRecordedV6, type LanguageFailure, type ScopeState } from '../checkpoint/events.ts';
import type { RunState } from '../checkpoint/fold.ts';
import { actsOf } from '../checkpoint/demand-state.ts';
import { conditionsJudgeOf, explanationVersionOf, versionHasRisk, versionHasShort, type ExplanationVersion, type ReviewState, type UnitFailure, type UnitState } from '../checkpoint/review-fold.ts';
import { defaultLanguage } from '../config/settings.ts';
import type { ArtifactReference, EvidenceStore } from '../evidence/store.ts';
import { commitIdsOrNull } from '../scope/git.ts';
import { StructuralCheckError } from './errors.ts';
import { checkAnswer, checkWrittenAnswer, gitLineCounts, heldConditions, shortTexts, type AnswerCheckInput, type CheckedAnswer, type CheckedPart, type CheckedWrittenAnswer, type CoreCheckInput, type DecisionFacts, type ReportCheckInput, type ShortCheckInput, type ShortText } from './explanation-checks.ts';
import { languageFailures, shortLimits } from './language-rules.ts';
import { writerOutputSchema, writerOutputSchemaOf, writerOutputSchemaV2, writerOutputSchemaV3, writerOutputSchemaV4, writerOutputSchemaV5, writerOutputSchemaV6, type CitedSide, type WriterOutput, type WriterOutputV2, type WriterOutputV3, type WriterOutputV4, type WriterOutputV5, type WriterOutputV6 } from './schemas.ts';
import { acceptedByTheChange, confirmedInPart, openChoices, rankedFindings, refuted, type ReportFinding } from './state.ts';
import { degradesOnNextFailure, truncated } from './steps.ts';
import { singleUnitKey, type ExplanationPart, type FindingKind } from './vocabulary.ts';

const writerOutputShape = writerOutputSchema.shape;
const writerOutputShapeV2 = writerOutputSchemaV2.shape;
const writerOutputShapeV3 = writerOutputSchemaV3.shape;
const writerOutputShapeV4 = writerOutputSchemaV4.shape;
const explanationShape = writerOutputShape.findings.element.shape.explanation.unwrap().shape;
const explanationShapeV2 = writerOutputShapeV2.findings.element.shape.explanation.unwrap().shape;
const explanationShapeV4 = writerOutputShapeV4.findings.element.shape.explanation.unwrap().shape;

/** The writer's answer as it gave it, of any version. */
export type AnyWriterOutput = WriterOutput | WriterOutputV2 | WriterOutputV3;

/** The conclusion as the writer gives it: why the pull request needs what it needs, a sentence for each action by the id of its finding, and a diagram or none. */
export type Conclusion = WriterOutput['conclusion'];
/** The account of the pull request, which only an answer of version 1 gives: the terms a newcomer needs, the problem before the change and the change, each with a diagram or none. */
export type Account = WriterOutput['account'];
/** An area of the major findings that ask a person to act (R4 of the review that reads as a report): a title that says what goes wrong for whom, an intro of one or two sentences, a diagram or none, and the ids of its findings. */
export type Area = WriterOutputV2['areas'][number];
/** The line of a refuted candidate (R11 of the review that reads as a report): its id, one sentence of its claim and one of why it was refuted. */
export type RefutedLine = WriterOutputV2['refuted'][number];
/** The core of the change as the writer gives it (R2, R3 of the core of the change on the pull request): a title, what the change does, why in its own words or null, the commits and files the reason comes from, and a diagram or none. */
export type Core = WriterOutputV3['core'];
/** The writer's sentences on a condition of principle 8 that its judge, the assessor or in an older run the triage, judged to hold (R8 of the core of the change on the pull request): its explanation from the code, or what the writer found instead. */
export type ConditionSentence = WriterOutputV3['conditions'][number];
/** One case in which a finding breaks: a sentence and the lines that show it. */
export type CitedCase = z.infer<typeof explanationShape.cases.element>;
/** The lines a case cites: a range of a path at the head, or at the merge base for lines the change removed. */
export type CitedLines = CitedCase['lines'];

/** A finding the writer explained, as an answer of version 1 freezes it. */
const explainedFindingSchema = z.strictObject({ id: z.string(), unexplained: z.literal(false), ...explanationShape });
/** A finding the writer explained, as an answer of version 2 freezes it: also how its verifier checked it, and its kind. */
const explainedFindingSchemaV2 = z.strictObject({ id: z.string(), unexplained: z.literal(false), ...explanationShapeV2 });
/**
 * A finding the writer explained, from an answer of either version: the
 * cause in one sentence, the problem as who meets what, the cases, a
 * diagram or none, and its words on the decision; and one line of how its
 * verifier checked it (R10) and, for a minor finding that asks a person to
 * act, its kind (R13), each null in an answer of version 1, and the kind
 * null for every other finding. `recordedAnswerOf` gives both for an
 * answer of either version.
 */
export type ExplainedFinding = z.infer<typeof explainedFindingSchema> & { readonly checked: string | null; readonly kind: FindingKind | null };
/** A finding the writer could not explain from its evidence and the code, with the reason: the review gives it in the ledger's words with the mark (R19). */
const unexplainedFindingSchema = z.strictObject({ id: z.string(), unexplained: z.literal(true), reason: z.string() });
export type UnexplainedFinding = z.infer<typeof unexplainedFindingSchema>;
export type FindingExplanation = ExplainedFinding | UnexplainedFinding;

/** The fix of a finding decided `fix`, in the writer's words, in an answer of version 4 (R2 of the review in the writer's words): what it changes and settles, and the text of a departure, or null. */
export type WriterFix = NonNullable<NonNullable<WriterOutputV4['findings'][number]['explanation']>['fix']>;
/** The question of a finding decided `ask`, in the writer's words, in an answer of version 4 (R3 of the review in the writer's words): what is asked, each option by its number, and why deep-review recommends its option. */
export type WriterAsk = NonNullable<NonNullable<WriterOutputV4['findings'][number]['explanation']>['ask']>;
/** The title and the reason of a finding left as is, in an answer of version 4 (R2, PD10 of the review in the writer's words). */
export type LeftLine = WriterOutputV4['left'][number];
/** What is at stake in the change and why, in the writer's words, with a sentence for each fact the assessor did not confirm, in an answer of version 5 (R11 of the risk of a change). */
export type RiskText = NonNullable<WriterOutputV5['risk']>;
/** A place where a person must look, in the short texts of an answer of version 6 (R8 of the review that gives requests): its file, a name from the code or null, what to look at, and the condition of principle 8 it is about or null. */
export type ShortLook = WriterOutputV6['short']['look'][number];
/** The short texts of a finding that the review asks about, in an answer of version 6 (R11 of the review that gives requests): its title, its problem, the fact not confirmed or null, and its fix or its question. */
export type ShortFinding = WriterOutputV6['short']['findings'][number];
/** What the change accepts for a finding that its stated intent settled, in an answer of version 6 (R9 of the review that gives requests). */
export type ShortAccepted = WriterOutputV6['short']['accepted'][number];

/**
 * A finding the writer explained in an answer of version 4 (R2, R3 of the
 * review in the writer's words): the parts of version 3 but its decision,
 * and one sentence of what deep-review would do; `unconfirmed`, why a
 * PLAUSIBLE verdict whose verifier recorded why is not confirmed, or
 * which part of a finding confirmed in part is not and why, null for each
 * other finding; and the fix in full or the question, the other null.
 */
export interface ExplainedFindingV4 {
  readonly id: string;
  readonly unexplained: false;
  readonly title: string;
  readonly problem: string;
  readonly cases: readonly CitedCase[];
  readonly diagram: string | null;
  readonly checked: string;
  readonly kind: FindingKind | null;
  readonly action: string;
  readonly unconfirmed: string | null;
  readonly fix: WriterFix | null;
  readonly ask: WriterAsk | null;
}
export type FindingExplanationV4 = ExplainedFindingV4 | UnexplainedFinding;

/**
 * The parts of an answer of version 4 that a merge keeps, each null when
 * no answer passed it, and each finding kept in the order of the findings
 * to explain (TD2 of the review in the writer's words).
 */
export interface AnswerV4 {
  readonly core: Core | null;
  readonly conditions: ConditionSentence[] | null;
  readonly summary: string | null;
  readonly areas: Area[] | null;
  readonly findings: FindingExplanationV4[];
  readonly left: LeftLine[] | null;
  readonly refuted: RefutedLine[] | null;
  readonly notExamined: string | null;
}

/** The parts of an answer of version 5 that a merge keeps: those of version 4, and what is at stake in the change, null when no answer passed it, or in a run with no recorded assessment, which has no such part (TD9 of the risk of a change). */
export interface AnswerV5 extends AnswerV4 {
  readonly risk: RiskText | null;
}

/**
 * The short texts that a merge keeps of the answers of version 6 (R13, TD5
 * of the review that gives requests): the change, the places to look and
 * the facts not confirmed of the risk, each null when no answer passed it,
 * and an entry for each finding and each accepted finding whose piece
 * passed, in rank order.
 */
export interface ShortAnswer {
  readonly change: string | null;
  readonly look: ShortLook[] | null;
  readonly risk: string[] | null;
  readonly findings: ShortFinding[];
  readonly accepted: ShortAccepted[];
}

/** The parts of an answer of version 6 that a merge keeps: those of version 5, and the short texts. */
export interface AnswerV6 extends AnswerV5 {
  readonly short: ShortAnswer;
}

/** The parts of an answer of version 4, 5 or 6 that a merge keeps, with null for the short texts of a version that has none. */
export interface WrittenAnswer extends AnswerV5 {
  readonly short: ShortAnswer | null;
}

/**
 * The writer's answer as the evidence store freezes it at version 1, the
 * reference `explanation.recorded@1` holds: each part that an answer
 * passed, and none that no answer passed, which the record lists as
 * dropped. A dropped conclusion or account is null, and a dropped finding
 * has no entry; each finding kept is in the rank of the findings.
 */
export const recordedAnswerSchema = z.strictObject({
  conclusion: writerOutputShape.conclusion.nullable(),
  account: writerOutputShape.account.nullable(),
  findings: z.array(z.discriminatedUnion('unexplained', [explainedFindingSchema, unexplainedFindingSchema])),
});

/** The writer's answer as the evidence store freezes it at version 2, the reference `explanation.recorded@2` holds: as version 1, with the areas and the refuted lines, each null when dropped, and no account. */
export const recordedAnswerSchemaV2 = z.strictObject({
  conclusion: writerOutputShapeV2.conclusion.nullable(),
  areas: writerOutputShapeV2.areas.nullable(),
  refuted: writerOutputShapeV2.refuted.nullable(),
  findings: z.array(z.discriminatedUnion('unexplained', [explainedFindingSchemaV2, unexplainedFindingSchema])),
});

/** The writer's answer as the evidence store freezes it at version 3, the reference `explanation.recorded@3` holds: as version 2, with the core of the change and the sentences of the conditions, each null when dropped. */
export const recordedAnswerSchemaV3 = z.strictObject({
  ...recordedAnswerSchemaV2.shape,
  core: writerOutputShapeV3.core.nullable(),
  conditions: writerOutputShapeV3.conditions.nullable(),
});

/** The writer's answer as the evidence store freezes it at version 4, the reference `explanation.recorded@4` holds: `AnswerV4`, each part null when dropped, and a dropped finding with no entry. */
export const recordedAnswerSchemaV4 = z.strictObject({
  core: writerOutputShapeV4.core.nullable(),
  conditions: writerOutputShapeV4.conditions.nullable(),
  summary: writerOutputShapeV4.summary.nullable(),
  areas: writerOutputShapeV4.areas.nullable(),
  findings: z.array(z.discriminatedUnion('unexplained', [z.strictObject({ id: z.string(), unexplained: z.literal(false), ...explanationShapeV4 }), unexplainedFindingSchema])),
  left: writerOutputShapeV4.left.nullable(),
  refuted: writerOutputShapeV4.refuted.nullable(),
  notExamined: writerOutputShapeV4.notExamined.nullable(),
}) satisfies z.ZodType<AnswerV4>;

/** The writer's answer as the evidence store freezes it at version 5, the reference `explanation.recorded@5` holds: `AnswerV5`. */
export const recordedAnswerSchemaV5 = z.strictObject({
  ...recordedAnswerSchemaV4.shape,
  risk: writerOutputSchemaV5.shape.risk,
}) satisfies z.ZodType<AnswerV5>;

const shortShapeV6 = writerOutputSchemaV6.shape.short.shape;

/** The writer's answer as the evidence store freezes it at version 6, the reference `explanation.recorded@6` holds: `AnswerV6`. */
export const recordedAnswerSchemaV6 = z.strictObject({
  ...recordedAnswerSchemaV5.shape,
  short: z.strictObject({ change: shortShapeV6.change.nullable(), look: shortShapeV6.look.nullable(), risk: shortShapeV6.risk.nullable(), findings: shortShapeV6.findings, accepted: shortShapeV6.accepted }),
}) satisfies z.ZodType<AnswerV6>;

/** The answer `explanation.recorded@4`, `@5` or `@6` froze, or null when no answer passed any part; one of version 4 says nothing of what is at stake, and only one of version 6 has the short texts. */
export function frozenWrittenAnswerOf(recorded: Pick<ExplanationRecorded, 'answer' | 'version'>, evidence: Pick<EvidenceStore, 'read'>): WrittenAnswer | null {
  if (!writesReview(recorded.version)) throw new Error(`An explanation recorded at version ${String(recorded.version)} froze no answer of version 4, 5 or 6`);
  if (recorded.answer === null) return null;
  const frozen: unknown = JSON.parse(evidence.read(recorded.answer).toString('utf8'));
  if (recorded.version === 6) return recordedAnswerSchemaV6.parse(frozen);
  return recorded.version === 5 ? { ...recordedAnswerSchemaV5.parse(frozen), short: null } : { ...recordedAnswerSchemaV4.parse(frozen), risk: null, short: null };
}

/**
 * The answer a merge of answers of version 1 to 3 keeps, in the shape of
 * its version's parts: each part an answer passed, and null for a part
 * dropped or one its version does not have. The account is an answer of
 * version 1's alone; the areas, the refuted lines and each finding's
 * `checked` and `kind` are an answer of version 2's or 3's; the core and
 * the conditions are an answer of version 3's alone.
 */
export interface OlderAnswer {
  readonly conclusion: Conclusion | null;
  readonly account: Account | null;
  readonly areas: Area[] | null;
  readonly refuted: RefutedLine[] | null;
  readonly core: Core | null;
  readonly conditions: ConditionSentence[] | null;
  readonly findings: FindingExplanation[];
}

/**
 * A finding the writer explained, as the form reads it from an answer of
 * any version (TD5 of the review in the writer's words): the parts of
 * version 4, each null that the answer's version does not have, so the
 * form treats a part an older answer lacks as one the checks dropped.
 */
export interface RecordedFinding {
  readonly id: string;
  readonly unexplained: false;
  readonly title: string;
  readonly problem: string;
  readonly cases: readonly CitedCase[];
  readonly diagram: string | null;
  readonly checked: string | null;
  readonly kind: FindingKind | null;
  readonly action: string | null;
  readonly unconfirmed: string | null;
  readonly fix: WriterFix | null;
  readonly ask: WriterAsk | null;
}

/**
 * The writer's answer as the form reads it, whatever version froze it
 * (R10, TD5 of the review in the writer's words): the parts of version 5,
 * and the short texts of version 6, each null when the answer has none, because the checks dropped it or
 * its version does not have it. `recordedAnswerOf` reads an answer of
 * any version into it, so the form has no branch by version.
 */
export interface WriterAnswer {
  readonly core: Core | null;
  readonly conditions: readonly ConditionSentence[] | null;
  readonly summary: string | null;
  readonly areas: readonly Area[] | null;
  readonly findings: readonly (RecordedFinding | UnexplainedFinding)[];
  readonly left: readonly LeftLine[] | null;
  readonly refuted: readonly RefutedLine[] | null;
  readonly notExamined: string | null;
  readonly risk: RiskText | null;
  readonly short: ShortAnswer | null;
}

/**
 * The recorded answer of an explanation, read by the version of its event
 * into the one shape the form reads (TD5 of the review in the writer's
 * words), or null when no answer passed any part. An answer of version 6
 * is that shape, one of version 5 is but for the short texts, and one of
 * version 4 also but for what is at stake. From an older one it takes what the older version
 * holds: from version 3 the core and the conditions; from versions 2 and
 * 3 the areas, the refuted lines and each finding's `checked` and `kind`;
 * from every version the summary, as `conclusion.why`, and each finding's
 * title, problem, cases and diagram, with its sentence of what
 * deep-review would do from `conclusion.actions` when `review` decided
 * the finding `fix`. The sentence of a question, which the checks of
 * versions 1 to 3 did not hold, and the account of version 1 are not
 * taken.
 */
export function recordedAnswerOf(recorded: Pick<ExplanationRecorded, 'answer' | 'version'>, evidence: Pick<EvidenceStore, 'read'>, review: Pick<ReviewState, 'decisions'>): WriterAnswer | null {
  if (recorded.answer === null) return null;
  if (writesReview(recorded.version)) return frozenWrittenAnswerOf(recorded, evidence);
  const frozen: unknown = JSON.parse(evidence.read(recorded.answer).toString('utf8'));
  const older: OlderAnswer = recorded.version === 3
    ? { ...recordedAnswerSchemaV3.parse(frozen), account: null }
    : recorded.version === 2
      ? { ...recordedAnswerSchemaV2.parse(frozen), account: null, core: null, conditions: null }
      : (({ findings, ...answer }) => ({ ...answer, areas: null, refuted: null, core: null, conditions: null, findings: findings.map((finding) => (finding.unexplained ? finding : { ...finding, checked: null, kind: null })) }))(recordedAnswerSchema.parse(frozen));
  const fixes = new Set((review.decisions ?? []).filter((decision) => decision.decision === 'fix').map((decision) => decision.id));
  const actionOf = (id: string): string | null => (fixes.has(id) ? older.conclusion?.actions.find((action) => action.id === id)?.sentence ?? null : null);
  return {
    core: older.core,
    conditions: older.conditions,
    summary: older.conclusion?.why ?? null,
    areas: older.areas,
    findings: older.findings.map((finding): RecordedFinding | UnexplainedFinding => (finding.unexplained ? finding : {
      id: finding.id,
      unexplained: false,
      title: finding.title,
      problem: finding.problem,
      cases: finding.cases,
      diagram: finding.diagram,
      checked: finding.checked,
      kind: finding.kind,
      action: actionOf(finding.id),
      unconfirmed: null,
      fix: null,
      ask: null,
    })),
    left: null,
    refuted: older.refuted,
    notExamined: null,
    risk: null,
    short: null,
  };
}

/** The answer as the evidence store freezes it at `version`: the parts that version has, each finding in its shape. */
function frozenAnswer(version: ExplanationVersion, { conclusion, account, areas, refuted: lines, core, conditions, findings }: OlderAnswer): object {
  if (version === 3) return { conclusion, areas, refuted: lines, core, conditions, findings };
  if (version === 2) return { conclusion, areas, refuted: lines, findings };
  return { conclusion, account, findings: findings.map((finding) => (finding.unexplained ? finding : (({ checked: _checked, kind: _kind, ...rest }) => rest)(finding))) };
}

/**
 * The findings the writer explains, by id in rank order: each that goes on
 * its line or in full in the body of the review, which is each that acts
 * by its demand as decided (`actsOf`, Table 2 of what a review asks), a
 * decided `fix`, with a departure or without, or `ask` (R9, R10, R18 of
 * the review on the pull request). A finding left as is gets no
 * explanation.
 */
export function findingsToExplain(review: ReviewState): string[] {
  return rankedFindings(review).flatMap((entry) => (actsOf(review, entry.finding.id) ? [entry.finding.id] : []));
}

/** Whether a finding of a severity is major, as the areas hold it (R4 of the review that reads as a report): critical or major, not minor. */
export const isMajor = (entry: ReportFinding): boolean => entry.finding.severity !== 'minor';

/** What the run holds an answer of version 2 to (`ReportCheckInput`). */
export function reportCheckInputOf(review: ReviewState): ReportCheckInput {
  const ids = new Set(findingsToExplain(review));
  return {
    major: rankedFindings(review).filter((entry) => ids.has(entry.finding.id) && isMajor(entry)).map((entry) => entry.finding.id),
    asks: (review.decisions ?? []).filter((decision) => ids.has(decision.id) && decision.decision === 'ask').map((decision) => decision.id),
    refuted: refuted(review).map(({ candidate }) => candidate.id),
  };
}

/** A part of the answer as `explanation.recorded` names a dropped one: the conclusion, the account, the areas, the refuted lines, the core, the conditions, and so on, with the id of its finding for a part of one finding, as `finding <id>`. */
export type PartName = 'conclusion' | 'account' | 'areas' | 'refuted' | 'core' | 'conditions' | 'left' | 'not-examined' | 'risk' | 'short-change' | 'short-look' | 'short-risk' | `${'finding' | 'short-finding' | 'short-accepted'} ${string}`;

/** The most failures a dropped part records, as `explanation.recorded` holds them. */
const maxPartFailures = 100;

/** The failures a dropped part records: the latest answer's, then `extra`, each cut to what the ledger holds; a part no answer gave at all says so. */
function recordedFailures(failures: readonly string[], extra: readonly string[]): string[] {
  const all = [...failures, ...extra];
  return (all.length === 0 ? ['no answer of the writer gave it'] : all).slice(0, maxPartFailures).map((failure) => truncated(failure, recordedTextLengthV1));
}

/** Whether an answer passed a part: it gave the part, and the part passed every check. */
const passes = <T>(part: CheckedPart<T> | null): part is CheckedPart<T> => part !== null && part.value !== null && part.failures.length === 0;

/** Take a part from the first answer that passed it, or drop it: `null` stands for an answer that does not give the part. */
type PickPart = <T>(parts: readonly (CheckedPart<T> | null)[], drop: (failures: string[]) => DroppedPart) => T | null;

/**
 * What a merge of a unit's answers, of any version, takes each part with,
 * and the parts it dropped, in the order it picked them: a part is taken
 * from the first answer that passed it, and a part that no answer passed
 * is dropped with the failures of the latest answer that gave it and
 * `extra`.
 */
function merger(extra: readonly string[]): { readonly pick: PickPart; readonly dropped: readonly DroppedPart[] } {
  const dropped: DroppedPart[] = [];
  const pick: PickPart = <T>(parts: readonly (CheckedPart<T> | null)[], drop: (failures: string[]) => DroppedPart): T | null => {
    const given = parts.filter((part): part is CheckedPart<T> => part !== null);
    const passed = given.find(passes);
    if (passed !== undefined) return passed.value;
    dropped.push(drop(recordedFailures(given.at(-1)?.failures ?? [], extra)));
    return null;
  };
  return { pick, dropped };
}

/**
 * The answers the summary and the areas are taken from, as one answer
 * since the summary names the areas: the first that passed both, else the
 * first that passed the areas, whose summary then failed; with none, every
 * answer, so the summary is taken as any other part.
 */
function summarySource<A extends { readonly conclusion: CheckedPart<unknown> | null; readonly areas: CheckedPart<unknown> | null }>(answers: readonly A[]): readonly A[] {
  const from = answers.find((answer) => passes(answer.conclusion) && passes(answer.areas)) ?? answers.find((answer) => passes(answer.areas));
  return from === undefined ? answers : [from];
}

/** A version of the answer before the writer wrote every sentence of the review, whose merge and record differ from those of version 4 and later. */
export type OlderVersion = Exclude<ExplanationVersion, 4 | 5 | 6>;
/** A version of the answer in which the writer writes every sentence of the review. */
export type WrittenVersion = Exclude<ExplanationVersion, OlderVersion>;
/** Whether an answer of `version` writes every sentence of the review, as version 4 and each later one do. */
export const writesReview = (version: ExplanationVersion): version is WrittenVersion => version >= 4;

/** What the merge of a unit's answers keeps, and each part none of them passed. */
export interface MergedAnswer {
  readonly answer: OlderAnswer;
  readonly dropped: readonly DroppedPart[];
}

/**
 * The answers of one unit merged, in the order they were given (R19,
 * TD9): each part of the answer's `version` is taken from the first answer
 * that passed it, so a retry replaces only the parts that failed, and a
 * part that passed the first time is kept; a part that no answer passed is
 * dropped, with the failures of the latest answer that gave it and
 * `extra`, such as why no other answer came. A finding kept is in the
 * order of `ids`. A part the version does not have is null.
 *
 * The core and the conditions of an answer of version 3 are taken each
 * on its own, as a finding is (TD2 of the core of the change on the pull
 * request): the summary names neither.
 *
 * In an answer of version 2 or 3 the conclusion's `why` is the summary that
 * names the areas (R1, PD6 of the review that reads as a report), so the
 * two are taken from one answer: the first that passed both. When none
 * did, the areas are taken from the first answer that passed them, and
 * the conclusion of that answer failed, so it is dropped with that
 * answer's failures; with no areas kept, the conclusion is taken as any
 * other part, since the body then posts no summary.
 */
export function mergeAnswers(version: OlderVersion, answers: readonly CheckedAnswer[], ids: readonly string[], extra: readonly string[] = []): MergedAnswer {
  const { pick, dropped } = merger(extra);
  const pairedSource = version === 1 ? answers : summarySource(answers);
  const conclusion = pick(pairedSource.map((answer) => answer.conclusion), (failures) => ({ part: 'conclusion', failures }));
  const account = version === 1 ? pick(answers.map((answer) => answer.account), (failures) => ({ part: 'account', failures })) : null;
  const areas = version === 1 ? null : pick(pairedSource.map((answer) => answer.areas), (failures) => ({ part: 'areas', failures }));
  const lines = version === 1 ? null : pick(answers.map((answer) => answer.refuted), (failures) => ({ part: 'refuted', failures }));
  const core = version === 3 ? pick(answers.map((answer) => answer.core), (failures) => ({ part: 'core', failures })) : null;
  const conditions = version === 3 ? pick(answers.map((answer) => answer.conditions), (failures) => ({ part: 'conditions', failures })) : null;
  const findings = ids.flatMap((id) => {
    const kept = pick(answers.map((answer) => answer.findings.get(id)!), (failures) => ({ part: 'finding', finding: id, failures }));
    return kept === null ? [] : [kept];
  });
  return { answer: { conclusion, account, areas, refuted: lines, core, conditions, findings }, dropped };
}

/** What the merge of a unit's answers of version 4 to 6 keeps, and each part none of them passed. */
export interface MergedWrittenAnswer {
  readonly answer: WrittenAnswer;
  readonly dropped: readonly DroppedPart[];
}

/**
 * The answers of version 4 to 6 of one unit merged, in the order they were
 * given (TD2 of the review in the writer's words), as `mergeAnswers`
 * merges an answer of version 3: each part taken from the first answer
 * that passed it, and a part that no answer passed dropped with the
 * failures of the latest answer and `extra`. Each finding, with its
 * sentence of what deep-review would do and the text of its decision,
 * is one part, so a failure in it drops that finding alone. The summary
 * keeps the part name `conclusion` and, since it names the areas, is taken
 * with them from one answer when one passed both; when no answer passed the
 * areas, it is taken from the first answer that passed it, and the view
 * then withholds it. What is at stake in the change is picked only where
 * the answer has the part (`riskFactsOf`), so a run whose assessment failed
 * drops nothing for it and asks no second writer for it (TD9 of the risk
 * of a change). In answers of version 6, `accepted` names the findings the
 * change accepts, and each piece of the short texts is picked alone
 * (`mergeShortTexts`); it is null for a version that has none.
 */
export function mergeWrittenAnswers(answers: readonly CheckedWrittenAnswer[], ids: readonly string[], extra: readonly string[], hasRisk: boolean, accepted: readonly string[] | null = null): MergedWrittenAnswer {
  const { pick, dropped } = merger(extra);
  const pairedSource = summarySource(answers);
  const summary = pick(pairedSource.map((answer) => answer.conclusion), (failures) => ({ part: 'conclusion', failures }));
  const areas = pick(pairedSource.map((answer) => answer.areas), (failures) => ({ part: 'areas', failures }));
  const core = pick(answers.map((answer) => answer.core), (failures) => ({ part: 'core', failures }));
  const conditions = pick(answers.map((answer) => answer.conditions), (failures) => ({ part: 'conditions', failures }));
  const findings = ids.flatMap((id) => {
    const kept = pick(answers.map((answer) => answer.findings.get(id)!), (failures) => ({ part: 'finding', finding: id, failures }));
    return kept === null ? [] : [kept];
  });
  const left = pick(answers.map((answer) => answer.left), (failures) => ({ part: 'left', failures }));
  const lines = pick(answers.map((answer) => answer.refuted), (failures) => ({ part: 'refuted', failures }));
  const notExamined = pick(answers.map((answer) => answer.notExamined), (failures) => ({ part: 'not-examined', failures }));
  const risk = hasRisk ? pick(answers.map((answer) => answer.risk), (failures) => ({ part: 'risk', failures })) : null;
  const short = accepted === null ? null : mergeShortTexts(pick, answers, ids, accepted, new Set(findings.filter((finding) => finding.unexplained).map((finding) => finding.id)));
  return { answer: { core, conditions, summary, areas, findings, left, refuted: lines, notExamined, risk, short }, dropped };
}

/**
 * The short texts of the answers of version 6 of one unit merged (TD5 of
 * the review that gives requests): each piece, which for a finding is its
 * whole entry, from the first answer that passed it. A finding that the
 * merge keeps as unexplained has no short texts, so its piece is neither
 * kept nor dropped.
 */
function mergeShortTexts(pick: PickPart, answers: readonly CheckedWrittenAnswer[], ids: readonly string[], accepted: readonly string[], unexplained: ReadonlySet<string>): ShortAnswer {
  const given = answers.map((answer) => {
    if (answer.short === null) throw new Error('An answer merged with its short texts was checked without them');
    return answer.short;
  });
  const change = pick(given.map((short) => short.change), (failures) => ({ part: 'short-change', failures }));
  const look = pick(given.map((short) => short.look), (failures) => ({ part: 'short-look', failures }));
  const risk = pick(given.map((short) => short.risk), (failures) => ({ part: 'short-risk', failures }));
  const findings = ids.filter((id) => !unexplained.has(id)).flatMap((id) => pick(given.map((short) => short.findings.get(id)!), (failures) => ({ part: 'short-finding', finding: id, failures })) ?? []);
  const entries = accepted.flatMap((id) => pick(given.map((short) => short.accepted.get(id)!), (failures) => ({ part: 'short-accepted', finding: id, failures })) ?? []);
  return { change, look, risk, findings, accepted: entries };
}

/**
 * The failures of the language that stay in the short texts a merge keeps
 * (R14, TD6 of the review that gives requests), with the limits of each
 * field: one entry for each text and each rule it fails, and no text. They
 * are counted after the merge, so none of them can drop a piece or ask for
 * a second writer. No more are given than the ledger records.
 */
export function shortLanguageFailures(short: ShortAnswer, language: string): LanguageFailure[] {
  const failuresOf = <P extends object>(piece: P, texts: readonly ShortText[]): (P & Pick<LanguageFailure, 'field' | 'rule'>)[] =>
    texts.flatMap(({ field, text }) => languageFailures(text, language, shortLimits[field]).map((rule) => ({ ...piece, field, rule })));
  return [
    ...failuresOf({ part: 'short-change' as const }, shortTexts.change(short.change)),
    ...failuresOf({ part: 'short-look' as const }, shortTexts.look(short.look)),
    ...failuresOf({ part: 'short-risk' as const }, shortTexts.risk(short.risk)),
    ...short.findings.flatMap((entry) => failuresOf({ part: 'short-finding' as const, finding: entry.id }, shortTexts.finding(entry))),
    ...short.accepted.flatMap((entry) => failuresOf({ part: 'short-accepted' as const, finding: entry.id }, shortTexts.accepted(entry))),
  ].slice(0, recordedLanguageFailuresV1);
}

/** Whether the merge kept any part. */
const keptAny = ({ answer }: MergedAnswer): boolean => answer.conclusion !== null || answer.account !== null || answer.areas !== null || answer.refuted !== null || answer.core !== null || answer.conditions !== null || answer.findings.length > 0;

/** A dropped part by its name, as the reason of a refused answer and the next writer's task give it: its kind, such as `conclusion` or `short-look`, with the id of its finding for a part of one finding, as `finding <id>`. */
export const partNameOf = (part: DroppedPart): PartName => ('finding' in part ? `${part.part} ${part.finding}` : part.part);

/** The event that records a writer's explanation, at the version of its answer, typed as a pair. */
export type ExplanationEvent =
  | { readonly kind: 'explanation.recorded'; readonly version: 1; readonly payload: ExplanationRecordedV1 }
  | { readonly kind: 'explanation.recorded'; readonly version: 2; readonly payload: ExplanationRecordedV2 }
  | { readonly kind: 'explanation.recorded'; readonly version: 3; readonly payload: ExplanationRecordedV3 }
  | { readonly kind: 'explanation.recorded'; readonly version: 4; readonly payload: ExplanationRecordedV4 }
  | { readonly kind: 'explanation.recorded'; readonly version: 5; readonly payload: ExplanationRecordedV5 }
  | { readonly kind: 'explanation.recorded'; readonly version: 6; readonly payload: ExplanationRecordedV6 };

/** The name of each piece of the short texts among the parts of an answer. */
type ShortPart = Extract<ExplanationPart, `short-${string}`>;
/** The field of the answer that holds each piece of the short texts, stated for each, so a later piece says it or fails to type-check. */
export const shortPartFields = { 'short-change': 'short.change', 'short-look': 'short.look', 'short-risk': 'short.risk', 'short-finding': 'short.findings', 'short-accepted': 'short.accepted' } as const satisfies Readonly<Record<ShortPart, string>>;
/** Whether a dropped part is a piece of the short texts. */
export const isShortPart = (part: DroppedPart): part is Extract<DroppedPart, { readonly part: ShortPart }> => Object.hasOwn(shortPartFields, part.part);

/** Whether a dropped part is one version 1 names. */
const isPartV1 = (part: DroppedPart): part is DroppedPartV1 => part.part === 'conclusion' || part.part === 'account' || part.part === 'finding';
/** Whether a dropped part is one version 2 names. */
const isPartV2 = (part: DroppedPart): part is DroppedPartV2 => part.part === 'conclusion' || part.part === 'areas' || part.part === 'refuted' || part.part === 'finding';
/** Whether a dropped part is one version 3 names. */
const isPartV3 = (part: DroppedPart): part is DroppedPartV3 => part.part === 'conclusion' || part.part === 'areas' || part.part === 'refuted' || part.part === 'finding' || part.part === 'core' || part.part === 'conditions';
/** Whether a dropped part is one version 6 names: any but the account. */
const isPartV6 = (part: DroppedPart): part is DroppedPartV6 => part.part !== 'account';
/** Whether a dropped part is one version 5 names: any of version 6 but a piece of the short texts. */
const isPartV5 = (part: DroppedPart): part is DroppedPartV5 => isPartV6(part) && !isShortPart(part);
/** Whether a dropped part is one version 4 names: any of version 5 but what is at stake in the change. */
const isPartV4 = (part: DroppedPart): part is DroppedPartV4 => isPartV5(part) && part.part !== 'risk';

/**
 * What `explanation.recorded` records of a merge, at `version`: the writer
 * whose answer completed the unit, or null when the phase degraded
 * without one; the kept answer frozen in the evidence store in the shape
 * of its version, always for a writer that completed the unit and
 * otherwise when it keeps any part; each part dropped with its failures;
 * and the findings marked unexplained.
 */
export function explanationRecord(version: OlderVersion, workerId: string | null, merged: MergedAnswer, evidence: Pick<EvidenceStore, 'put'>): ExplanationEvent {
  const answer: ArtifactReference | null = workerId !== null || keptAny(merged) ? evidence.put(`${JSON.stringify(frozenAnswer(version, merged.answer))}\n`) : null;
  const unexplained = merged.answer.findings.filter((finding) => finding.unexplained).map((finding) => finding.id);
  if (version === 3) return { kind: 'explanation.recorded', version: 3, payload: { workerId, answer, dropped: merged.dropped.filter(isPartV3), unexplained } };
  if (version === 2) return { kind: 'explanation.recorded', version: 2, payload: { workerId, answer, dropped: merged.dropped.filter(isPartV2), unexplained } };
  return { kind: 'explanation.recorded', version: 1, payload: { workerId, answer, dropped: merged.dropped.filter(isPartV1), unexplained } };
}

/** Whether a merge kept any piece of the short texts. */
const keptAnyShort = (short: ShortAnswer | null): boolean => short !== null && (short.change !== null || short.look !== null || short.risk !== null || short.findings.length > 0 || short.accepted.length > 0);

/** Whether the merge of answers of version 4 to 6 kept any part. */
const keptAnyWritten = ({ answer }: MergedWrittenAnswer): boolean => keptAnyShort(answer.short) || answer.core !== null || answer.conditions !== null || answer.summary !== null || answer.areas !== null || answer.findings.length > 0 || answer.left !== null || answer.refuted !== null || answer.notExamined !== null || answer.risk !== null;

/**
 * What `explanation.recorded@4`, `@5` or `@6`, by `version`, records of a merge
 * of such answers (TD2 of the review in the writer's words; TD9 of the
 * risk of a change), as `explanationRecord` records an older one: the
 * writer whose answer completed the unit, or null; the kept answer frozen
 * as `AnswerV4`, `AnswerV5` or `AnswerV6`, each part null that no answer passed; each
 * part dropped with its failures; the findings marked unexplained; and at
 * version 6 the failures of the language, the review's, that stay in the
 * short texts it keeps (TD6 of the review that gives requests).
 */
export function writtenExplanationRecord(version: WrittenVersion, workerId: string | null, merged: MergedWrittenAnswer, evidence: Pick<EvidenceStore, 'put'>, language: string): ExplanationEvent {
  const { risk, short, ...answerV4 } = merged.answer;
  const frozen = { 4: answerV4, 5: { ...answerV4, risk }, 6: { ...answerV4, risk, short } }[version];
  const answer: ArtifactReference | null = workerId !== null || keptAnyWritten(merged) ? evidence.put(`${JSON.stringify(frozen)}\n`) : null;
  const unexplained = merged.answer.findings.filter((finding) => finding.unexplained).map((finding) => finding.id);
  if (version === 6) {
    if (short === null) throw new Error('An explanation of version 6 records the short texts, which this merge does not have');
    return { kind: 'explanation.recorded', version: 6, payload: { workerId, answer, dropped: merged.dropped.filter(isPartV6), unexplained, language: shortLanguageFailures(short, language) } };
  }
  if (version === 5) return { kind: 'explanation.recorded', version: 5, payload: { workerId, answer, dropped: merged.dropped.filter(isPartV5), unexplained } };
  return { kind: 'explanation.recorded', version: 4, payload: { workerId, answer, dropped: merged.dropped.filter(isPartV4), unexplained } };
}

/** What recording or retrying the writer's answer needs beyond the fold: the worktree git reads the commits in, and the evidence store the earlier answers are read from and the kept answer is frozen in. */
export interface ExplanationContext {
  readonly worktree: string;
  readonly evidence: Pick<EvidenceStore, 'put' | 'read'>;
}

/** The review of a run that explains it, configured at `review.configured@10` or 11. */
export function requireReview(state: RunState): ReviewState {
  if (state.review === null || !state.review.explanationStep) throw new Error(`Run ${state.id} does not explain its review`);
  return state.review;
}

/** The failures of the writer's unit in the phase's current attempt, which a re-entered phase clears. */
const writerUnit = (review: ReviewState): UnitState | undefined => review.units.explanation[singleUnitKey('explanation')];
const writerFailures = (review: ReviewState): readonly UnitFailure[] => writerUnit(review)?.failures ?? [];

/**
 * The answers of the writers whose attempts at the unit failed in the
 * phase's current attempt, in order, as the evidence store froze them,
 * each that parses in `schema`, the schema of the run's answer: the
 * earlier answers a later one is merged with. An attempt that ended with
 * no answer, or one a re-entered phase cleared, gives none.
 */
function earlierAnswers<T>(state: RunState, review: ReviewState, evidence: Pick<EvidenceStore, 'read'>, schema: z.ZodType<T>): T[] {
  return writerFailures(review).flatMap((failure) => {
    const worker = Object.hasOwn(state.workers, failure.workerId) ? state.workers[failure.workerId] : undefined;
    if (worker?.status !== 'finished' || worker.finish.output === null) return [];
    const parsed = schema.safeParse(JSON.parse(evidence.read(worker.finish.output).toString('utf8')));
    return parsed.success ? [parsed.data] : [];
  });
}

/** An answer of any version, as far as the lines its cases cite and, in one of version 6, the places it tells a person to look at. */
interface CitingAnswer {
  readonly short?: { readonly look: readonly { readonly path: string }[] };
  readonly findings: readonly { readonly explanation: { readonly cases: readonly { readonly lines: { readonly side: CitedSide; readonly path: string } }[] } | null }[];
}

/** The line counts of every path the cases of `answers` cite, read at once on the side each cites, and of every place to look, at the head. */
function citedLineCounts(worktree: string, scope: ScopeState, answers: readonly CitingAnswer[]): AnswerCheckInput['lineCount'] {
  const cited = answers.flatMap((answer) => answer.findings.flatMap((entry) => entry.explanation?.cases ?? []).map((cited) => cited.lines));
  const citedAt = (side: CitedSide): string[] => cited.filter((lines) => lines.side === side).map((lines) => lines.path);
  return gitLineCounts(worktree, scope, { head: [...citedAt('head'), ...answers.flatMap((answer) => answer.short?.look ?? []).map((item) => item.path)], base: citedAt('base') });
}

/** The answers of the unit's earlier attempts and `latest`, checked against the run, in order, the lines of every path their cases cite read at once. */
export function checkedAnswers(state: RunState, review: ReviewState, context: { readonly worktree: string; readonly evidence: Pick<EvidenceStore, 'read'> }, ids: readonly string[], latest: AnyWriterOutput | null): CheckedAnswer[] {
  if (state.scope === null) throw new Error(`Run ${state.id} has no scope`);
  const version = explanationVersionOf(review);
  if (writesReview(version)) throw new Error(`Run ${state.id} has its writer answer in the fourth form or a later one, whose answers \`checkedWrittenAnswers\` reads`);
  const answers = [...earlierAnswers<AnyWriterOutput>(state, review, context.evidence, writerOutputSchemaOf(version)), ...(latest === null ? [] : [latest])];
  const lineCount = citedLineCounts(context.worktree, state.scope, answers);
  const report = version === 1 ? {} : { report: reportCheckInputOf(review) };
  const core = version === 3 && answers.length > 0 ? { core: coreCheckInputOf(review, state.scope, context.worktree) } : {};
  return answers.map((answer) => checkAnswer(answer, { ids, lineCount, ...report, ...core }));
}

/** The findings left as is, by id in rank order: each ranked finding that does not ask a person to act, which an answer of version 4 gives a title and a reason (R2, PD10 of the review in the writer's words). */
export function findingsLeftAsIs(review: ReviewState): string[] {
  const acting = new Set(findingsToExplain(review));
  return rankedFindings(review).map((entry) => entry.finding.id).filter((id) => !acting.has(id));
}

/**
 * What the decision of each finding to explain holds an answer of version
 * 4 to (`DecisionFacts`): a fix or a question; whether the fix departs from
 * a written rule; the count of options the question records; and why it is
 * due an `unconfirmed`, since it is confirmed in part, or since a verifier
 * examined its PLAUSIBLE verdict and recorded why it is not confirmed. The
 * decision as decided, which no answer changes (R6 of the review in the
 * writer's words).
 */
export function decisionFactsOf(review: ReviewState): Map<string, DecisionFacts> {
  const acting = new Set(findingsToExplain(review));
  const decided = new Map((review.decisions ?? []).map((decision) => [decision.id, decision]));
  return new Map(rankedFindings(review).flatMap((entry): [string, DecisionFacts][] => {
    const decision = decided.get(entry.finding.id);
    if (!acting.has(entry.finding.id) || decision === undefined || decision.decision === 'leave') return [];
    const { resolution } = entry;
    const plausible = resolution.verdict === 'PLAUSIBLE' && !resolution.unverified && resolution.unconfirmed !== null;
    return [[entry.finding.id, {
      decision: decision.decision,
      departs: decision.decision === 'fix' && decision.departure !== null,
      options: decision.decision === 'ask' ? decision.ask.options.length : 0,
      unconfirmed: confirmedInPart(entry) !== null ? 'in-part' : plausible ? 'plausible' : null,
    }]];
  }));
}

/**
 * The count of the facts not confirmed that an answer of `version`
 * restates, which makes `risk` a part of it (R11, TD9 of the risk of a
 * change), or null where it is none: in an answer of a version without the
 * part (`versionHasRisk`), and in a run with no recorded assessment.
 */
export const riskFactsOf = (review: Pick<ReviewState, 'assessment'>, version: ExplanationVersion): number | null =>
  (versionHasRisk[version] && review.assessment?.kind === 'recorded' ? review.assessment.assessment.unconfirmed.length : null);

/**
 * What the run holds the short texts of an answer of version 6 to
 * (`ShortCheckInput`): the findings the change accepts, in rank order;
 * the findings to explain that are decided `fix` and whose decision left a
 * choice of a verifier open, by the same reading as the form's
 * (`openChoices`); the count of the facts not confirmed that the
 * assessment recorded; and the paths the change removed.
 */
export function shortCheckInputOf(review: ReviewState, scope: Pick<ScopeState, 'files'>): ShortCheckInput {
  const fixes = new Map((review.decisions ?? []).flatMap((decision) => (decision.decision === 'fix' ? [[decision.id, decision] as const] : [])));
  return {
    accepted: findingsAccepted(review),
    openChoices: new Set(rankedFindings(review).flatMap((entry) => {
      const decision = fixes.get(entry.finding.id);
      return decision !== undefined && openChoices(entry.choices, decision.settled).length > 0 ? [entry.finding.id] : [];
    })),
    unconfirmed: review.assessment?.kind === 'recorded' ? review.assessment.assessment.unconfirmed.length : 0,
    removed: new Set(scope.files.filter((file) => file.status === 'deleted').map((file) => file.path)),
  };
}

/** The findings that the change accepts by its stated intent (`acceptedByTheChange`), by id in rank order: an answer of version 6 says what the change accepts for each (R9 of the review that gives requests). */
export const findingsAccepted = (review: ReviewState): string[] => rankedFindings(review).filter((entry) => acceptedByTheChange(review, entry)).map((entry) => entry.finding.id);

/** The answer of a writer in which it writes every sentence of the review, as it gave it. */
export type WrittenOutput = WriterOutputV4 | WriterOutputV5 | WriterOutputV6;

/**
 * Answers of `version`, 4 to 6, checked against the run, in order, the
 * lines of every path their cases cite read at once: the answers of the
 * unit's earlier attempts that parse at the version, then `latest`. The
 * replay of the writer gives a run whose unit has no earlier attempt, and
 * the answers its own writers gave.
 */
export function checkedWrittenAnswers(state: RunState, review: ReviewState, context: { readonly worktree: string; readonly evidence: Pick<EvidenceStore, 'read'> }, ids: readonly string[], latest: readonly WrittenOutput[], version: WrittenVersion): CheckedWrittenAnswer[] {
  if (state.scope === null) throw new Error(`Run ${state.id} has no scope`);
  const answers = [...earlierAnswers<WrittenOutput>(state, review, context.evidence, writerOutputSchemaOf(version)), ...latest];
  if (answers.length === 0) return [];
  const input = { ids, lineCount: citedLineCounts(context.worktree, state.scope, answers), report: reportCheckInputOf(review), core: coreCheckInputOf(review, state.scope, context.worktree), decided: decisionFactsOf(review), left: findingsLeftAsIs(review), unconfirmed: riskFactsOf(review, version), ...(versionHasShort[version] ? { short: shortCheckInputOf(review, state.scope) } : {}) };
  return answers.map((answer) => checkWrittenAnswer(answer, input));
}

/**
 * Checked answers of `version` merged as the run holds them: with `risk`
 * where it is a part of the answer, and with the short texts where they
 * are one (`versionHasShort`). The record of an answer, the record of a
 * phase that degraded, the task of the next writer and the replay all
 * merge here, so a part of a version is taken into account by each of
 * them. `extra` is as in `mergeAnswers`.
 */
export function mergedForRun(review: ReviewState, version: WrittenVersion, answers: readonly CheckedWrittenAnswer[], extra: readonly string[] = []): MergedWrittenAnswer {
  return mergeWrittenAnswers(answers, findingsToExplain(review), extra, riskFactsOf(review, version) !== null, versionHasShort[version] ? findingsAccepted(review) : null);
}

/**
 * What the run holds the core and the conditions of an answer of version 3
 * to (`CoreCheckInput`): the commits of the change, read with git in the
 * worktree from the base and the head the run recorded, so a check of a
 * resumed run sees the same ones (TD3 of the core of the change on the
 * pull request), or null when git cannot read them, which leaves the
 * writer to name the files; the paths of the files the scope captured;
 * the ids of the run's candidates; and the conditions judged to hold, with
 * their judge.
 */
function coreCheckInputOf(review: ReviewState, scope: ScopeState, worktree: string): CoreCheckInput {
  // A history git cannot read costs the writer its commits as sources, never the run: a source that names one fails its check, and the retry is told why.
  const commits = commitIdsOrNull(worktree, scope.base, scope.head);
  return { commits, files: scope.files.map((file) => file.path), candidates: Object.keys(review.candidates), held: heldConditions(review), judge: conditionsJudgeOf(review) };
}

/** The failures of the parts a merge dropped, as one reason of an attempt that failed and as the task of the next names them. */
function droppedWords(dropped: readonly DroppedPart[]): string {
  return dropped.map((part) => `${partNameOf(part)}: ${part.failures.join('; ')}`).join('. ');
}

/**
 * The record of the writer's answer (R18, R19, TD9): the answer merged
 * with the earlier answers of its unit in this attempt of the phase, at
 * the version of the run's answer. When every part passed in some answer,
 * it is recorded; when one did not and the unit has an attempt left, the
 * answer is refused with the failures of each part, and the next writer
 * is given them (`writerTask`); on the unit's last attempt, a part that
 * still fails is dropped, and the answer completes the unit. An attempt
 * after one lost with its engine or stopped from outside is no last
 * attempt: that unit blocks and is given fresh attempts, as every unit
 * is, so an interruption never drops a part. Throws `StructuralCheckError`
 * for an answer refused.
 */
export function writerContribution(state: RunState, receipt: { readonly workerId: string; readonly output: unknown }, context: ExplanationContext & { readonly log: (line: string) => void }): ExplanationEvent {
  const review = requireReview(state);
  const ids = findingsToExplain(review);
  const version = explanationVersionOf(review);
  const logStrays = (strays: readonly string[]): void => {
    if (strays.length > 0) context.log(`the answer explains ${strays.join(', ')}, which ${strays.length === 1 ? 'is no finding' : 'are no findings'} of the run that asks a person to act; not kept`);
  };
  // The launcher held the answer to the schema of the run's version (`writerOutputSchemaFor`).
  if (writesReview(version)) {
    const answers = checkedWrittenAnswers(state, review, context, ids, [receipt.output as WrittenOutput], version);
    logStrays(answers.at(-1)!.strays);
    const merged = mergedForRun(review, version, answers);
    refuseOnFailure(review, merged.dropped);
    return writtenExplanationRecord(version, receipt.workerId, merged, context.evidence, reviewLanguage(review));
  }
  const answers = checkedAnswers(state, review, context, ids, receipt.output as AnyWriterOutput);
  logStrays(answers.at(-1)!.strays);
  const merged = mergeAnswers(version, answers, ids);
  refuseOnFailure(review, merged.dropped);
  return explanationRecord(version, receipt.workerId, merged, context.evidence);
}

/** Refuse an answer a part of which no answer passed, while the writer's unit has an attempt left; on its last attempt, the part is dropped instead. */
function refuseOnFailure(review: ReviewState, dropped: readonly DroppedPart[]): void {
  if (dropped.length > 0 && !degradesOnNextFailure(writerUnit(review))) throw new StructuralCheckError(`the answer fails the engine's checks: ${droppedWords(dropped)}`);
}

/**
 * The explanation a phase records when it degrades without an answer that
 * completed its unit (R18): its writer failed twice with no answer
 * recorded, or the run budget stopped it. Each part that an earlier answer
 * of this attempt of the phase passed is kept, and every other is dropped
 * with `reason` among its failures, so a step that decides nothing never
 * holds the report back.
 */
export function droppedExplanation(state: RunState, context: ExplanationContext, reason: string): NewEvent {
  const review = requireReview(state);
  const ids = findingsToExplain(review);
  const version = explanationVersionOf(review);
  if (writesReview(version)) return writtenExplanationRecord(version, null, mergedForRun(review, version, checkedWrittenAnswers(state, review, context, ids, [], version), [reason]), context.evidence, reviewLanguage(review));
  return explanationRecord(version, null, mergeAnswers(version, checkedAnswers(state, review, context, ids, null), ids, [reason]), context.evidence);
}

/** The language the run recorded for its review (R20): `review.language` of its settings, or the default language for a run that recorded none. */
export function reviewLanguage(review: ReviewState): string {
  const values = review.configuration.settings?.values;
  return values !== undefined && 'review.language' in values ? values['review.language'] : defaultLanguage;
}
