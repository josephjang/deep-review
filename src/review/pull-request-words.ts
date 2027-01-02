/**
 * The engine's own words in a review on the pull request (R20 of the
 * review on the pull request; R1, R7, R9, TD4 of the review in the
 * writer's words): the headings, the label of each fact, the name of each
 * value of a closed list, and the fixed notices that are the same in
 * every review, one table for each language this change writes. A
 * language with no table takes English. Every entry is a string, or a
 * record of strings keyed by a closed list, so no entry can take a number
 * or a text and build a sentence of the run around it: the writer writes
 * every sentence that says something of the run or of the change, and
 * the form shows each fact beside it as data (`markdown.ts`). `naming` is
 * the one exception: it gives a finding its name inside a worker's own
 * sentence and builds none of its own (NG3). Verdicts, severities,
 * identifiers, paths and commands are shown as they are and never
 * translated.
 */
import type { ContextCause } from '../checkpoint/events.ts';
import type { Layer } from '../config/settings.ts';
import { riskMeanings, riskNotAssessed, riskOlder, type FindingStatus, type GapFacts } from './brief.ts';
import { koreanParticle, type FindingNaming, type IdName } from './finding-names.ts';
import { minorSettingNames } from '../checkpoint/publish-fold.ts';
import { capitalized, codeSpan } from './markdown.ts';
import type { WholePiece } from './pull-request-fit.ts';
import type { FixPass, Need, NeedKey } from './pull-request-view.ts';
import type { RelatedEntryGapCause, RelatedListCause } from '../related/gaps.ts';
import { leaveReasonWords, searchTargets, settleStepWords, type ApprovalReason, type CitationResult, type ApprovingPolicy, type ChangeConditionName, type FindingKind, type LeaveReason, type Search, type SettleStep, type VerdictBasis, type Visibility } from './vocabulary.ts';

/** The kinds of a gap of what the review did not examine, as the form labels each. */
export type GapKind = GapFacts['kind'];

/** Whose recorded words the review shows under a label where the writer's text is missing (R8 of the review in the writer's words). */
export type RecordedSpeaker = 'triage' | 'assessor' | 'finder' | 'ranking' | 'decider' | 'verifier';

/** The parts of the writer's answer, as the review names one that is missing. */
export type WriterPart = 'core' | 'risk' | 'conditions' | 'summary' | 'areas' | 'findings' | 'left' | 'refuted' | 'not-examined';

/** What the pull request does to a finding's line, as its facts line names it; nothing for an added line. */
export type LineNote = 'line-not-changed' | 'file-not-changed' | 'no-patch' | 'no-place';

/** Where the next step of the review is: the fix pass still to come, the fix pass the run went on into, or no step, since deep-review asks for no change. */
export type NextStep = FixPass | 'nothing';

/** The kinds of piece the notice at the top of the body counts: the pieces left out whole, then each kind taken one finding at a time, in the body and in the comments (R6 of the review that always posts). */
export type LeftOutKind = 'whole' | 'records' | 'left' | 'texts' | 'lines' | 'commentRecords' | 'commentTexts';

/** The decision on a finding as its facts name it, a fix against a written rule apart. */
export type DecisionValue = 'fix' | 'fix-against-rule' | 'ask' | 'leave';

/** The words of the status table besides its labels and the names of the needs (R2 of the review body that gives the status first): the answered questions, the list for a later change, the worst case and a person's grade, each before a colon and its value, and the fixed values of a run with no grade of deep-review's. */
export type StatusWord = 'answered' | 'later' | 'worstCase' | 'personGraded' | 'notAssessed' | 'older';

/** The labels of the counts of the run that the review shows as tables. */
export interface CountLabels {
  readonly findings: string;
  readonly critical: string;
  readonly major: string;
  readonly minor: string;
  readonly fix: string;
  readonly ask: string;
  readonly leave: string;
  readonly candidates: string;
  readonly groups: string;
  readonly refuted: string;
  readonly kept: string;
  readonly merged: string;
}

/** The node texts of the fixed diagram of how the review worked; the form adds the pull request's number as a value. */
export interface DiagramNodes {
  readonly finders: string;
  readonly verifier: string;
  readonly decider: string;
  readonly writer: string;
  readonly done: string;
  readonly publish: string;
  readonly answer: string;
  readonly fixers: string;
  readonly continued: string;
}

/** The words of a review on the pull request in one language (R9, TD4 of the review in the writer's words). */
export interface PullRequestWords {
  readonly heading: string;
  /** The head of the first column of the status table, the name of each need a finding can have, and the other words of its cells (R2, R17 of the review body that gives the status first). */
  readonly waitingLabel: string;
  readonly needValues: Readonly<Record<Need, string>>;
  readonly statusWords: Readonly<Record<StatusWord, string>>;
  readonly filesLabel: string;
  readonly afterLabel: string;
  readonly afterValues: Readonly<Record<FixPass, string>>;
  readonly continuedNotice: string;

  readonly coreHeading: string;
  readonly whyLabel: string;
  readonly reasonLabel: string;
  readonly noReason: string;
  readonly sourcesLabel: string;
  readonly coreWhoseWriter: string;
  readonly coreWhoseTriage: string;
  /** The title of the fold of the core, before the counts of what it holds (R4 of the status first). */
  readonly coreMoreLabel: string;
  readonly coreMoreLabels: Readonly<Record<'paragraphs' | 'sources' | 'diagrams', string>>;
  readonly coreNone: Readonly<Record<'none' | 'unrecorded', string>>;
  readonly recorded: Readonly<Record<RecordedSpeaker, string>>;

  readonly riskGradeLabel: string;
  readonly riskWorstCaseLabel: string;
  readonly riskMeanings: string;
  readonly riskNotAssessed: string;
  readonly riskOlder: string;
  readonly personGradeLabel: string;
  readonly personNoteLabel: string;
  readonly notConfirmedLabel: string;
  readonly lookedLabel: string;
  readonly effectLabel: string;
  readonly riskReasonsSummary: string;
  readonly riskReasonsCut: string;
  readonly riskModelNotice: string;

  /** The heading of the summary and the findings, in place of the headings of the summary and of the major findings (R6 of the status first). */
  readonly findingsHeading: string;
  readonly counts: CountLabels;
  readonly nextNotices: Readonly<Record<NextStep, string>>;
  readonly fixCommandLabel: string;
  /** The labels of the line below the status table that gives the demand as it stands, when an answer or an origin of a person changed it after the writer wrote (R1 of the consistency fixes of the review on a pull request). */
  readonly currentDemandLabels: Readonly<Record<'fixNow' | 'openQuestions' | 'needsNewReview' | 'changedByOrigin', string>>;
  /** The notice of what happens next for a finding whose decision an origin of a person contradicts, which gives no `--fix` command (R1 of the consistency fixes; R20 of what a review asks). */
  readonly contradictedNextNotice: string;

  readonly needsHeading: string;
  readonly findingLabel: string;
  readonly questionItem: string;
  readonly departureItem: string;
  readonly recommendedLabel: string;
  readonly standingLabel: string;
  readonly editsLabel: string;
  /** Three labels, so no comment gives two meanings under one (R3 of the consistency fixes of the review on a pull request): what became of a finding once an answer or an origin of a person changed it, whether its question is answered, and whether a person reviewed its departure. */
  readonly currentStatusLabel: string;
  readonly questionStatusLabel: string;
  readonly departureStatusLabel: string;
  readonly answeredLabel: string;
  readonly answeredOnLabel: string;
  readonly yesNo: Readonly<Record<'yes' | 'no', string>>;
  readonly questionStatus: Readonly<Record<'open' | 'answered', string>>;
  readonly departureStatus: Readonly<Record<'stands' | 'accepted' | 'rejected', string>>;
  readonly conditionLabels: Readonly<Record<ChangeConditionName, string>>;
  readonly writerUnexplainedLabel: string;
  readonly filesShowLabel: string;
  readonly plausibleFixesLabel: string;
  readonly inPartFixesLabel: string;
  readonly questionsLabel: string;
  readonly departuresLabel: string;
  readonly conditionsLabel: string;
  readonly none: string;
  readonly notJudged: string;
  readonly bodyAnswerNotices: Readonly<Record<FixPass, string>>;
  readonly commandLabel: string;
  readonly flagsLabel: string;
  /** The word before what a finding needs from a person, in a short line and an item of what needs a person. */
  readonly needsWord: string;
  /** Where a reader finds the text of a finding, in a short line, an item of what needs a person and the line of the other findings that need a person. */
  readonly shortPlaces: Readonly<Record<'line' | 'body' | 'left' | 'later' | 'list' | 'needFold', string>>;
  readonly otherNeedsLabel: string;
  readonly looksHeading: string;
  readonly looksNotice: string;

  readonly notExaminedHeading: string;
  readonly checksRunLabel: string;
  readonly noCheckContinued: string;
  readonly gapLabels: Readonly<Record<GapKind, string>>;
  /** The label of the cause of a gap of a related repository, and a fixed label for each cause (R14 of a review that reads related repositories). */
  readonly contextRepair: string;
  readonly contextLabel: string;
  readonly contextCauses: Readonly<Record<ContextCause, string>>;
  readonly relatedCauseLabel: string;
  readonly relatedCauses: Readonly<Record<RelatedEntryGapCause | RelatedListCause | 'failed', string>>;
  /** The short note after a citation of a related tree that a check did not find as written (R13 of a review that reads related repositories). */
  readonly citationNotes: Readonly<Record<Exclude<CitationResult, 'found'>, string>>;
  /** The label of the line of the related trees among the facts of the top, and the notes of a commit from a local clone and of an unconfirmed commit (R14 of a review that reads related repositories). */
  readonly relatedTreesLabel: string;
  readonly relatedLocalNote: string;
  readonly relatedUnconfirmedNote: string;
  /** The notes of a related tree that only a listed owner permitted (R10, Table 2 of the design of the related repositories of a listed owner): GitHub gave `public`; GitHub gave `internal`, by the visibility of the repository of the pull request; the 2 repositories have different owners; and the tree is of the repository of the pull request. */
  readonly relatedOwnerNotes: Readonly<Record<'public' | `internal-${Exclude<Visibility, 'public'>}` | 'other-owner' | 'under-review', string>>;
  /** What each search looks for, for the entry of the searches that reached their limit of candidates, and the label of that limit (Table 2 of a search at its limit). */
  readonly searches: Readonly<Record<Search, string>>;
  readonly searchLimitLabel: string;
  readonly mergedUnverifiedLabel: string;
  readonly otherCandidatesLabel: string;
  readonly pathsLabel: string;
  readonly setByLabel: string;
  readonly gapsLabel: string;
  readonly layers: Readonly<Record<Layer, string>>;
  readonly refutedLabel: string;
  readonly refutedSummary: string;
  readonly refutedWhyLabel: string;
  readonly evidenceLabel: string;
  readonly inReport: string;
  readonly noPlace: string;
  readonly refutedCut: string;
  readonly notListedLabel: string;

  /** The heading above the 2 folded lists and the fold of what is the same in each review, and the title of that fold before the names of the parts it holds (R11, R12 of the status first). */
  readonly othersHeading: string;
  readonly aboutLabel: string;
  readonly aboutParts: Readonly<Record<'how' | 'words' | 'trust', string>>;
  readonly rolesNotice: string;
  /** The notice of the roles for a run configured before the assessment, which names no assessor (R14 of the risk of a change). */
  readonly rolesNoticeOlder: string;
  readonly diagram: DiagramNodes;
  readonly verdictMeanings: string;
  readonly unverifiedMeaning: string;
  readonly inPartMeaning: string;
  readonly severityMeanings: string;
  /** What each need of a finding means, each after the words that the status table and the short lines show for it (R12 of the status first). */
  readonly needMeanings: Readonly<Record<'waiting' | Exclude<Need, 'nothing'>, string>>;

  readonly findingsArea: string;
  readonly noMajor: string;
  /** In place of `noMajor` when a critical or major finding that did not act as decided asks for a fix, a question or a new review as it stands, and the label of those findings, which names both an answer and an origin of a person, since either can bring one back (R1 of the consistency fixes). */
  readonly noMajorDecided: string;
  readonly lateMajorLabel: string;
  readonly areaDiagramsCut: string;

  readonly needLabel: string;
  readonly needSentences: Readonly<Record<NeedKey, string>>;
  readonly optionMarks: Readonly<Record<'recommended' | 'stands' | 'chosen' | 'edits' | 'keeps', string>>;
  readonly commentAnswerNotice: string;
  readonly blockAnswerNotice: string;
  readonly fixRecordSummary: string;
  readonly questionRecordSummary: string;
  readonly unconfirmedSummary: string;
  readonly recordNotice: string;
  readonly noCommentNotice: string;
  readonly verdictLabel: string;
  readonly checkedByLabel: string;
  readonly lineLabel: string;
  readonly unverifiedMark: string;
  readonly basisValues: Readonly<Record<VerdictBasis, string>>;
  readonly decisionValues: Readonly<Record<DecisionValue, string>>;
  readonly statusValues: Readonly<Record<FindingStatus, string>>;
  readonly lineNotes: Readonly<Record<LineNote, string>>;
  readonly unexplainedNotice: string;
  readonly writerReasonLabel: string;
  readonly problemLabel: string;
  readonly unconfirmedKinds: Readonly<Record<'fact' | 'choice', string>>;
  readonly unconfirmedBefore: string;
  readonly unconfirmedUnverified: string;
  readonly inPartVerdict: string;
  readonly inPartSummary: string;
  readonly inPartChoiceLabel: string;
  readonly inPartUnverified: string;
  readonly inPartBefore: string;
  /** The labels that take the place of the 2 sentences above when a fold is about more than one candidate, each before the places of those it is about (PD4 of the unconfirmed part of a merged finding). */
  readonly inPartUnverifiedLabel: string;
  readonly inPartBeforeLabel: string;
  readonly actionLabel: string;
  readonly departureLabel: string;
  readonly ruleLabel: string;
  readonly sourceLabel: string;
  readonly factLabel: string;
  readonly acceptLabel: string;
  readonly rejectLabel: string;
  readonly questionLabel: string;
  readonly optionColumns: Readonly<Record<'means' | 'cost' | 'rule', string>>;
  readonly recommendationLabel: string;
  readonly settledByLabel: string;
  readonly settleSteps: Readonly<Record<SettleStep, string>>;
  readonly checkedSummary: string;
  readonly basisNotices: Readonly<Record<VerdictBasis, string>>;
  readonly noBasis: string;
  readonly notVerified: string;
  readonly codeLabel: string;
  readonly atBaseLabel: string;
  readonly recordSummary: string;
  readonly fixTextLabel: string;
  readonly approachLabel: string;
  readonly rejectedLabel: string;
  readonly rejectedWhyLabel: string;
  /** The label of the decider's question in the record of an ask the review does not ask, since a setting leaves its finding. */
  readonly questionRecordLabel: string;
  readonly optionLabel: string;
  readonly costLabel: string;
  readonly groundsLabel: string;
  readonly verifierChoiceLabel: string;
  readonly settledChoiceLabel: string;
  readonly notSettled: string;
  readonly runLabel: string;
  readonly diagramBroken: string;
  readonly diagramNamesIds: string;
  readonly naming: FindingNaming;

  /** The labels of the fold of the minor findings: its title, and each group by what its findings reach (R7 of the status first). */
  readonly minorLabels: Readonly<Record<'total' | FindingKind | 'none', string>>;
  /** The words of the counts in parentheses in the title of the fold of the minor findings, by the demand as decided. */
  readonly minorFoldLabels: Readonly<Record<'fix' | 'ask', string>>;
  readonly minorCut: string;
  /** The notices of the list of the minor findings when it holds a finding in full (R4, R8 of the minor findings in the posted review): one for each setting that put a finding in it, and the last sentence. When the fit took texts of the list, the form gives in place of the last sentence the words `before` of `minorTextsCut`, a space, their count, and the words `after`, which start right after the count. */
  readonly minorListNotices: Readonly<Record<'fix' | 'ask' | 'texts', string>>;
  readonly minorTextsCut: Readonly<Record<'before' | 'after', string>>;
  /** The title of the fold of the minor findings that need a person, which stays when the list leaves, and the notice in place of `minorCut` above it (R8 of the minor findings in the posted review). */
  readonly minorNeedSummary: string;
  readonly minorNeedCut: string;
  /**
   * The sentence of a setting of the minor findings (R4, R5 of the minor
   * findings in the posted review): the form gives `label`, the setting
   * and its value, then `setBy` and the words of its layer. When the
   * general setting gave the value, the words of its layer are those of
   * `generalLayers`, which name it (R16).
   */
  readonly settingWords: Readonly<Record<'label' | 'setBy', string>>;
  readonly generalLayers: Readonly<Record<Exclude<Layer, 'default'>, string>>;
  /**
   * The pieces of the lines below the status table of the minor fixes and
   * of the minor questions that the review does not show (R5 of the minor
   * findings in the posted review): the label of each count, the end of a
   * count, which starts right after the count, the sentence of what such
   * a fix needs, the sentence of the report and the sentence of the
   * answer. The form gives the label, the count and its end, then the
   * sentences with the sentence of the setting. The label of the count of
   * such questions in what needs a person (R6) follows.
   */
  readonly notShownLines: Readonly<Record<'fix' | 'ask' | 'countEnd' | 'fixNeeds' | 'report' | 'answer', string>>;
  readonly questionsNotShownLabel: string;
  readonly outsideHeading: string;
  readonly outsideNotice: string;

  readonly leftSummary: string;
  readonly leaveReasons: Readonly<Record<LeaveReason, string>>;
  readonly supersededByLabel: string;
  readonly leftWhyLabel: string;
  readonly leftCut: string;

  /** The words of the list for a later change, of the notice below a finding that a setting leaves, and of the notices of an origin a person recorded after the writer wrote (R12, R14, R19, R20 of what a review asks). */
  readonly laterSummary: string;
  readonly laterCut: string;
  readonly settingNotices: Readonly<Record<'follow-up' | 'leave', string>>;
  readonly settingLabel: string;
  readonly originLabel: string;
  readonly originByLabel: string;
  readonly originBy: Readonly<Record<'decider' | 'carried', string>>;
  readonly originBasisLabel: string;
  readonly carriedLabel: string;
  readonly matchLabel: string;
  readonly addedLineNotice: string;
  readonly lateOriginNotices: Readonly<Record<'left' | 'asked' | 'contradicted', string>>;
  /** The notice below a decided setting notice when a standing answer of a person lifted that setting after the writer wrote (R9 of what a review asks; R1 of the consistency fixes). */
  readonly lateAnswerSettingNotice: string;
  readonly lateOriginLabel: string;
  readonly recordedOnLabel: string;
  readonly noteLabel: string;
  readonly tiedOriginLabel: string;

  readonly verdictColumns: Readonly<Record<'verdict' | 'findings' | 'major' | 'majorRan' | 'unverified', string>>;
  readonly basisColumns: Readonly<Record<'basis' | 'findings', string>>;
  readonly noBasisValue: string;
  readonly modelNotice: string;
  readonly noExplanation: string;
  readonly missingLabel: string;
  readonly writerParts: Readonly<Record<WriterPart, string>>;
  readonly answeredAfterLabel: string;

  readonly lastLabels: Readonly<Record<'engine' | 'runtime' | 'models' | 'run' | 'commits', string>>;

  readonly leftOutNotice: string;
  /** The title and the text of the fold below the notice of what was left out, which says where a reader finds each kind of piece (PD17 of the review body that gives the status first). */
  readonly leftOutMoreSummary: string;
  readonly leftOutMore: string;
  readonly leftOutLabels: Readonly<Record<LeftOutKind, string>>;
  readonly wholePieces: Readonly<Record<WholePiece, string>>;
  readonly reportCommandLabel: string;
  readonly recordLeftOut: string;
  readonly printCommandLabel: string;
  readonly fixTextSummary: string;
  readonly textsLeftLabel: string;
  readonly textsLeftNotice: string;
  readonly linesLeftNotice: string;
  readonly coreDiagramCut: string;
  readonly findingDiagramCut: string;
  readonly floorNotice: string;
  readonly commentFactsNotice: string;

  /** The words of the approval block and of the line of no approval (R9, R10, R11 of the review that approves). */
  readonly approvalLabel: string;
  readonly approvalValues: Readonly<Record<'given' | 'not-given', string>>;
  readonly policyLabel: string;
  readonly accountLabel: string;
  readonly policyMeanings: Readonly<Record<ApprovingPolicy, string>>;
  readonly approvalNotices: Readonly<Record<ApprovalSource, string>>;
  readonly approvalColumns: Readonly<Record<'condition' | 'requires' | 'review', string>>;
  readonly approvalFindingsRows: Readonly<Record<ApprovingPolicy, string>>;
  readonly policyFileRow: string;
  readonly personGradeValue: string;
  readonly answersUsedLabel: string;
  readonly optionValues: Readonly<Record<'keeps' | 'edits', string>>;
  readonly otherAnswersLabel: string;
  readonly notUsedLabels: Readonly<Record<'left' | 'minor' | 'assessor', string>>;
  readonly notUsedValue: string;
  readonly noAssessorGrade: string;
  readonly policyReadAtLabel: string;
  readonly baseBranchLabel: string;
  readonly repositoryFileValues: Readonly<Record<'absent' | 'skipped', string>>;
  readonly repositoryValueLabel: string;
  readonly excludeDiffersLabel: string;
  /** The title of the fold of the approval block, and the label of the path of the repository's file in its last line (R14 of the status first). */
  readonly approvalMoreSummary: string;
  readonly policyFileLabel: string;
  readonly approvalTrust: Readonly<Record<ApprovalSource, string>>;
  readonly notMetLabel: string;
  readonly requiresNone: string;
  readonly requiresLimit: string;
  /** The label of each reason of the line of no approval but the findings and the repository's file, which `findingsReasonLabels` and `policyFileReasonLabels` label. */
  readonly approvalReasonLabels: Readonly<Record<Exclude<ApprovalReason, 'policy-never' | 'findings' | 'policy-file'>, string>>;
  /** The label of the findings in the line of no approval, by the policy, since `minor-ok` weighs only the critical and major findings. */
  readonly findingsReasonLabels: Readonly<Record<ApprovingPolicy, string>>;
  /** The label of the repository's file in the line of no approval: the change edits it, or the run does not name each path it excluded and so cannot tell. */
  readonly policyFileReasonLabels: Readonly<Record<'edits' | 'unnamed', string>>;
  /** The line of the approval block on the findings a setting leaves, and the label of such a minor finding among those `minor-ok` does not weigh (R15 of what a review asks). */
  readonly approvalLeftLabel: string;
  readonly approvalLeftLabels: Readonly<Record<'settings' | 'person' | 'carried' | 'others', string>>;
  readonly leftBySettingValue: string;
  /** The value of the row of the worst case for a policy that sets no limit for it, whose record gives the limit `high` (R4, TD1 of a policy that approves with any worst case). */
  readonly noLimitValue: string;
  /** The label of the count of the facts not confirmed and the 2 fixed sentences after it, for one fact and for 2 or more, in the line of an approval whose worst case is above its grade under a policy that sets no limit for it (R5, Table 5 of a policy that approves with any worst case). */
  readonly unconfirmedLabel: string;
  readonly unconfirmedNotices: Readonly<Record<'one' | 'many', string>>;
}

/** Whose data an approval used: only the record of the run, or also an answer or a grade that a person recorded with `deep-review answer` (R9, R10 of the review that approves). */
export type ApprovalSource = 'code' | 'person';

/** The end of a text before an id that already says finding: `finding` or `findings`, or a list of numbers after `findings` that goes on, as `findings 1 and `, so each number of the list is said alone. */
const englishFindingSaid = /\b(?:findings?\s+|findings\s+\d+(?:(?:\s*,\s*|\s+(?:and|or)\s+|,\s+(?:and|or)\s+)\d+)*(?:\s*,\s*|\s+(?:and|or)\s+|,\s+(?:and|or)\s+))$/i;

/** An English word that determines the noun after it, so a name after it takes no article of its own. */
const englishDeterminer = String.raw`\b(?:the|a|an|this|that|its|our|their|each|every|another|any|no)\s+`;

/** The article `a` or `an` that ends a text before an id, which a writer chose for the id's sound and not for the name's. */
const englishIndefinite = /(?<![\w-])an?\s+$/i;

/** The start of a text after an id that a hyphen joins to a word, as `-style fix` after `RIPPLE-2`: the id names what the word is like, and an article before the id is the word's. */
const englishCompound = /^-\p{L}/u;

/**
 * The English name of a numbered finding (R1, R5 of the finding names in
 * the review), `finding 3`, or its number alone after a text that already
 * says finding. A numbered finding takes no article, so the name takes in
 * an `a` or `an` right before the id, as `an ALTITUDE-6` names `finding
 * 10`, and a noun after the id that says finding, as `the RIPPLE-2
 * finding` names `the finding 3`. In a word that a hyphen joins to the id,
 * as `a RIPPLE-2-style fix`, the article is the word's: an `a` stays, and
 * an `an` becomes `a`, as `an ALTITUDE-6-style fix` names `a finding
 * 10-style fix`.
 */
function englishFinding(number: number, before: string, after: string): IdName {
  const said = englishFindingSaid.test(before);
  const plain = said ? String(number) : `finding ${String(number)}`;
  if (englishCompound.test(after)) {
    const an = said ? '' : /(?<![\w-])an\s+$/i.exec(before)?.[0] ?? '';
    return { name: an === '' ? plain : `a ${plain}`, before: an.length, after: 0 };
  }
  return {
    name: plain,
    before: said ? 0 : englishIndefinite.exec(before)?.[0].length ?? 0,
    after: /^\s+findings?\b/i.exec(after)?.[0].length ?? 0,
  };
}

/**
 * The English name of a refuted candidate (R2, R5 of the finding names in
 * the review), which says each of its words once with the words around
 * the id: a noun `candidate` right before the id or right after it, or
 * `finding` right before it, is taken into the name, a `refuted` already written before it is not
 * written again, and the name takes the article `a` only when no
 * determiner comes before it and its noun is not plural, as `this
 * DESIGN-1` names `this refuted candidate` and `The candidate DESIGN-1`
 * names `The refuted candidate` and `DESIGN-1 candidate was` names
 * `A refuted candidate was`. An `an` before it, which a writer chose for
 * an id such as `EFFICIENCY-1`, is taken in and the name writes its own
 * article, as `an EFFICIENCY-1` names `a refuted candidate`. In a word
 * that a hyphen joins to the id, the article is the word's, so the name
 * writes none but the `a` in place of an `an`, as `DESIGN-1-based fixes`
 * names `refuted candidate-based fixes`.
 */
function englishRefuted(before: string, after: string): IdName {
  const preceding = /(?<![\w-])(?:candidate|finding)\s+$/i.exec(before)?.[0] ?? '';
  const unsaid = before.slice(0, before.length - preceding.length);
  const said = /\brefuted\s+$/i.test(unsaid);
  const an = said ? '' : /(?<![\w-])an\s+$/i.exec(unsaid)?.[0] ?? '';
  const rest = unsaid.slice(0, unsaid.length - an.length);
  const following = /^\s+(candidates?)\b/i.exec(after);
  const determined = new RegExp(`${englishDeterminer}${said ? String.raw`refuted\s+` : ''}$`, 'i').test(rest);
  const article = englishCompound.test(after) ? (an === '' ? '' : 'a') : determined || /s$/i.test(following?.[1] ?? '') ? '' : 'a';
  const words = [article, said ? '' : 'refuted', following?.[1] ?? 'candidate'].filter((word) => word !== '');
  return { name: words.join(' '), before: preceding.length + an.length, after: following?.[0].length ?? 0 };
}

/**
 * The `generalLayers` of a language (R16 of the minor findings in the
 * posted review): for each layer but the default, `say` joins the words
 * of the layer, as the language's `layers` gives them, and the name of
 * the general setting, so the words of a layer and the name of the
 * setting each have one home.
 */
function generalLayerWords(layerWords: Readonly<Record<Layer, string>>, say: (layer: string, setting: string) => string): Readonly<Record<Exclude<Layer, 'default'>, string>> {
  const setting = codeSpan(minorSettingNames.all);
  const of = (layer: Exclude<Layer, 'default'>): string => say(layerWords[layer], setting);
  return { operator: of('operator'), repository: of('repository'), clone: of('clone'), invocation: of('invocation'), flag: of('flag') };
}

const englishLayers: Readonly<Record<Layer, string>> = { default: 'the default', operator: 'the operator\'s file', repository: 'the repository\'s file', clone: 'the clone\'s file', invocation: 'the --config file', flag: 'a flag' };

const english: PullRequestWords = {
  heading: '## deep-review\'s review of this pull request',
  waitingLabel: 'Waiting on a person',
  needValues: { nothing: 'nothing', answer: 'an answer', 'accept-or-reject': 'accept or reject', choice: 'a choice to settle', 'new-review': 'a new review' },
  statusWords: { answered: 'answered', later: 'for a later change', worstCase: 'worst case', personGraded: 'a person graded', notAssessed: 'not assessed', older: 'not assessed, older run' },
  filesLabel: 'Files changed',
  afterLabel: 'After the review',
  afterValues: { 'to-come': 'no file changed', continued: 'the run went on into its fix pass' },
  continuedNotice: 'The fix pass ran on the machine of the person who ran the review. Its edits are not part of this review; once it ends, the report of the run on that machine says what each fix did.',

  coreHeading: '### What this change does',
  whyLabel: '**Why.**',
  reasonLabel: 'Reason',
  noReason: 'none stated in the change\'s commit messages or documents',
  sourcesLabel: 'Sources',
  coreWhoseWriter: 'A model wrote this account from the code and the commit messages of the change. No verifier examined it.',
  coreWhoseTriage: 'This is the account of deep-review\'s triage, the first worker to read the change, written before the review in its own words; no verifier examined it.',
  coreMoreLabel: 'More about this change',
  coreMoreLabels: { paragraphs: 'Paragraphs', sources: 'Sources', diagrams: 'Diagrams' },
  coreNone: {
    none: 'deep-review has no account of this change: its triage, the first worker to read the change, gave none.',
    unrecorded: 'deep-review has no account of this change, because an engine before the account reviewed it.',
  },
  recorded: {
    triage: 'In the words of deep-review\'s triage',
    assessor: 'In the words of deep-review\'s assessor, which graded the risk',
    finder: 'In the words of the finder',
    ranking: 'In the words of deep-review\'s ranking',
    decider: 'In the words of deep-review\'s decider',
    verifier: 'In the words of its verifier',
  },

  riskGradeLabel: 'Risk of the change',
  riskWorstCaseLabel: 'Worst case',
  riskMeanings,
  riskNotAssessed,
  riskOlder,
  personGradeLabel: 'A person\'s grade of the risk',
  personNoteLabel: 'Their note',
  notConfirmedLabel: '**Not confirmed.**',
  lookedLabel: 'Looked at',
  effectLabel: 'What it would change',
  riskReasonsSummary: 'The reasons for the grade, in the words of deep-review\'s assessor',
  riskReasonsCut: 'To fit the length GitHub takes, the reasons for the grade are left out; the report of the run, on the machine of the person who ran the review, prints them.',
  riskModelNotice: 'A model, deep-review\'s assessor, chose the grade of the risk from the code, and no verifier examined it.',

  findingsHeading: '### Summary and findings',
  counts: {
    findings: 'Findings',
    critical: 'Critical',
    major: 'Major',
    minor: 'Minor',
    fix: 'To fix',
    ask: 'To ask the author',
    leave: 'Left as is',
    candidates: 'Candidates',
    groups: 'After merging duplicates',
    refuted: 'Refuted',
    kept: 'Kept',
    merged: 'Joined another finding',
  },
  nextNotices: {
    'to-come': 'Nothing on this branch changes until the person who ran the review applies the fixes, and the answers given by then, in their clone with the command below, and pushes them.',
    continued: 'What the fix pass changes reaches this branch only when the person who ran the review pushes it.',
    nothing: 'deep-review asks for no change, so nothing on this branch needs to change.',
  },
  fixCommandLabel: 'Command that applies the fixes',
  currentDemandLabels: { fixNow: 'To fix now', openQuestions: 'Open questions', needsNewReview: 'Needs a new review', changedByOrigin: 'Changed by a recorded origin' },
  contradictedNextNotice: 'A recorded origin contradicts the decision on at least one finding; each such finding receives no fix from the fix pass and needs a new review of the pull request.',

  needsHeading: '### What needs a person',
  findingLabel: 'Finding',
  questionItem: 'Question',
  departureItem: 'Fix against a written rule',
  recommendedLabel: 'Recommended option',
  standingLabel: 'Option that stands until an answer',
  editsLabel: 'Edits the code',
  currentStatusLabel: 'Current status',
  questionStatusLabel: 'Question status',
  departureStatusLabel: 'Departure review',
  answeredLabel: 'Answered with option',
  answeredOnLabel: 'Answered on',
  yesNo: { yes: 'yes', no: 'no' },
  questionStatus: { open: 'not answered', answered: 'answered' },
  departureStatus: { stands: 'not reviewed, stands', accepted: 'accepted', rejected: 'rejected, so the fix follows the rule' },
  conditionLabels: { 'public-interface': '**It changes a public interface.**', 'wide-effect': '**It affects many files beyond the ones it changes.**' },
  writerUnexplainedLabel: 'deep-review\'s writer could not explain it from the code',
  filesShowLabel: 'Files that show it',
  plausibleFixesLabel: 'Fixes on a PLAUSIBLE verdict',
  inPartFixesLabel: 'Fixes on a verdict CONFIRMED in part',
  questionsLabel: 'Questions',
  departuresLabel: 'Fixes against a written rule',
  conditionsLabel: 'Reasons to look',
  none: 'none',
  notJudged: 'not judged for this run',
  bodyAnswerNotices: {
    'to-come': 'To answer, run the command below in the clone that ran this review. The fix pass then applies the answer. deep-review does not read a reply on this pull request yet. If you did not run this review, give your answer to the person who ran it.',
    continued: 'After the fix pass of this run ends, run the command below in the clone that ran this review. The command then applies the answer. deep-review does not read a reply on this pull request yet. If you did not run this review, give your answer to the person who ran it.',
  },
  commandLabel: 'Command',
  flagsLabel: 'With one of',
  needsWord: 'needs',
  shortPlaces: { line: 'comment on that line', body: 'text in this body', left: 'text in the fold of the findings left as is', later: 'text in the fold of the findings for a later change', list: 'text in the list of the minor findings', needFold: 'text in the fold of the minor findings that need a person' },
  otherNeedsLabel: 'Other findings that need a person',
  looksHeading: '### Where a person should look',
  looksNotice: 'Nothing waits on the items of this section, and no command answers them.',

  notExaminedHeading: '### What this review did not examine',
  checksRunLabel: 'Checks run in this review',
  noCheckContinued: 'No check ran in this review. The fix pass that followed runs the repository\'s checks on the machine that ran it, and once it ends, its report there holds their results.',
  gapLabels: {
    angle: 'A review pass that did not run',
    unverified: 'Findings no verifier examined',
    excluded: 'Changed paths left out by `scope.exclude`',
    oversized: 'Files too large to give a worker',
    check: 'A check that did not run',
    budget: 'Steps the run budget stopped',
    series: 'Commits not prepared',
    documentation: 'The documentation step did not run',
    workers: 'Workers a stop ended',
    assessment: 'The risk of the change was not assessed, and the two conditions were not judged',
    related: 'A related repository the review did not read',
    'candidate-limit': 'Searches that reached their limit of candidates, so there can be more',
  },
  contextRepair: 'Start a new review after repair. Resuming keeps this failure.',
  contextLabel: 'Guidelines unavailable to the namer',
  contextCauses: {
    'unresolved': 'default HEAD missing. Check the default branch and git access',
    'not-found': 'objects missing. Check the resolved HEAD or supply a clone in related.clones',
    'unreachable': 'access failed. Check git access to HEAD or supply a clone in related.clones',
    'timeout': 'timeout. Check access to HEAD or supply a clone in related.clones',
    'no-documents': 'no tracked Markdown. Check the default branch',
    'document-limit': 'input too large. Choose a smaller repository',
    'invalid-document': 'invalid Markdown input. Check paths and contents',
    'read-failed': 'read failed. Check git access to the Markdown files',
  },
  relatedCauseLabel: 'Cause',
  relatedCauses: {
    'unresolved': 'no single commit for the revision',
    'not-found': 'the remote did not give the commit',
    'unreachable': 'the remote did not answer',
    'timeout': 'a call of git passed its time limit',
    'checkout': 'git did not write the files',
    'commit-not-confirmed': 'GitHub did not confirm that the repository contains this commit',
    'lost': 'a later invocation lost the tree',
    'outside-list': 'not in the permitted list',
    'needs-exact': 'only a pattern with a wildcard matches',
    'not-confirmed': 'not confirmed that each reader of this review can read it',
    'failed': 'the namer failed',
  },
  citationNotes: {
    'no-tree': 'no related tree at this commit',
    'no-file': 'no such file at this commit',
    'no-line': 'the file has fewer lines',
    'unchecked': 'not checked',
  },
  relatedTreesLabel: 'Related repositories',
  relatedLocalNote: 'commit from a local clone',
  relatedUnconfirmedNote: 'commit not confirmed',
  relatedOwnerNotes: {
    'public': 'the settings permit its owner, and GitHub says that it is `public`',
    'internal-internal': 'the settings permit its owner, and GitHub says that it is `internal` and that this repository is `internal`',
    'internal-private': 'the settings permit its owner, and GitHub says that it is `internal` and that this repository is `private`',
    'other-owner': 'deep-review did not confirm that the 2 owners are in one enterprise',
    'under-review': 'it is the repository of this pull request',
  },
  searches: searchTargets,
  searchLimitLabel: 'Limit for each search',
  mergedUnverifiedLabel: 'Findings with a merged candidate no verifier examined',
  otherCandidatesLabel: 'Other candidates no verifier examined',
  pathsLabel: 'Patterns',
  setByLabel: 'Set by',
  gapsLabel: 'Gaps',
  layers: englishLayers,
  refutedLabel: 'Candidates the verifiers refuted',
  refutedSummary: 'The refuted candidates',
  refutedWhyLabel: '**Why it was refuted.**',
  evidenceLabel: 'Evidence',
  inReport: 'the report of the run',
  noPlace: 'no place in the repository',
  refutedCut: 'To fit the length GitHub takes, the refuted candidates are not listed here; the report of the run holds each with its evidence.',
  notListedLabel: 'Not listed here',

  othersHeading: '### Other parts of this review',
  aboutLabel: 'About this review',
  aboutParts: { how: 'how it worked', words: 'what its words mean', trust: 'how far to trust it' },
  rolesNoticeOlder: 'deep-review runs model sessions, called workers, each in one role. Finders propose candidate defects from several angles, a verifier checks each candidate by reading the code or running it, a decider chooses to fix, to ask the author, or to leave as is, and a writer writes this review from their records.',
  rolesNotice: 'deep-review runs model sessions, called workers, each in one role. An assessor grades the risk of the change apart from any defect in it, finders propose candidate defects from several angles, a verifier checks each candidate by reading the code or running it, a decider chooses to fix, to ask the author, or to leave as is, and a writer writes this review from their records.',
  diagram: {
    finders: 'Finders propose candidates',
    verifier: 'A verifier runs or traces each one',
    decider: 'A decider chooses: fix, ask or leave',
    writer: 'The writer writes the review',
    done: 'read-only: done',
    publish: 'publish cleans the text and posts this review',
    answer: 'The person who ran the review answers the questions',
    fixers: 'fixers apply and test each fix',
    continued: 'The fix pass started on the machine that ran the review, and once it ends, its report there holds what it changed',
  },
  verdictMeanings: 'CONFIRMED means a verifier reproduced the problem by running it or traced the code path to the wrong result. PLAUSIBLE means the claim holds as far as it was checked but was not confirmed, either because a fact could not be settled or because a choice remains; each such finding says which, or that its verdict was recorded before verifiers gave that reason on its own.',
  unverifiedMeaning: 'A PLAUSIBLE finding marked unverified is one that no verifier examined, since its verifier failed twice.',
  inPartMeaning: 'CONFIRMED in part means that the finding holds several claims with one cause and that not all of them were confirmed; each such finding that deep-review fixes or asks about says what is not confirmed, and why.',
  severityMeanings: 'The severity is a worker\'s judgment: a critical or major finding is what matters before the merge, and a minor one is smaller, such as a message that misleads its reader only a little or repeated code that the next change can let drift. A message that leads its reader into a serious mistake is graded by that mistake.',
  needMeanings: {
    waiting: 'the findings that need something from a person.',
    answer: 'the question of the finding has no answer. The person who ran the review answers it with the command of "What needs a person".',
    'accept-or-reject': 'no person reviewed the fix against a written rule. The person who ran the review accepts or rejects it with the same command.',
    choice: 'a verifier left a choice to the author, and deep-review did not settle it. The author of the change makes the choice.',
    'new-review': 'deep-review left the finding as a defect from before the change. A person recorded that the change made it or made it worse. The pull request needs a new review.',
  },

  findingsArea: 'The major findings that deep-review would fix or asks about',
  noMajor: 'No major finding asks for a fix or a question.',
  noMajorDecided: 'No critical or major finding asked for a fix or a question when this review was written.',
  lateMajorLabel: 'Critical or major findings asking after a recorded answer or origin',
  areaDiagramsCut: 'To fit the length GitHub takes, the diagrams of the areas are left out; the writer\'s answer on the machine that holds the run keeps them.',

  needLabel: 'Needs from a person',
  needSentences: {
    fix: 'deep-review decided this fix, but this branch does not change by itself. The person who ran the review applies the fix, or the author makes it.',
    accepted: 'A person accepted this fix against a written rule.',
    rejected: 'A person rejected this fix against a written rule, so the fix follows the rule.',
    answerEdits: 'A person answered the question, and the answer changes the code.',
    answerKeeps: 'A person answered the question, and the answer changes no code.',
    setting: 'A setting leaves this finding.',
    left: 'deep-review leaves this finding as is.',
    removedByFix: 'The fix of another finding removes this finding.',
    noDecision: 'This run recorded no decision for this finding.',
    answer: 'The question is not answered.',
    acceptOrReject: 'No person reviewed this fix against a written rule. Until a person does, the fix stands as decided.',
    choice: 'A verifier left a choice to the author, and deep-review did not settle it.',
    newReview: 'A person recorded an origin that contradicts the decision of deep-review.',
  },
  optionMarks: {
    recommended: 'recommended',
    stands: 'stands until an answer',
    chosen: 'chosen by a person',
    edits: 'edits the code',
    keeps: 'no edit of the code',
  },
  commentAnswerNotice: 'deep-review does not read a reply to this comment yet. "What needs a person" in the body of this review says how to answer.',
  blockAnswerNotice: 'deep-review does not read a reply on this pull request yet. "What needs a person" above says how to answer.',
  fixRecordSummary: 'The fix in full, and the decision as deep-review recorded it',
  questionRecordSummary: 'The options and the grounds as deep-review recorded them',
  unconfirmedSummary: 'Why it is not CONFIRMED',
  recordNotice: 'These are the words that deep-review recorded. An answer and a fix by deep-review apply them.',
  noCommentNotice: 'deep-review puts a line comment only on a finding that it fixes or asks about. No finding of this list has a line comment.',
  verdictLabel: 'Verdict',
  checkedByLabel: 'Checked by',
  lineLabel: 'Its line',
  unverifiedMark: 'unverified',
  basisValues: { ran: 'running it', traced: 'tracing the code', read: 'reading the code' },
  decisionValues: { fix: 'fix', 'fix-against-rule': 'fix against a written rule', ask: 'ask the author', leave: 'leave as is' },
  statusValues: {
    question: 'asked',
    fixed: 'fixed',
    'fixed-against-rule': 'fixed against a written rule',
    'not-fixed': 'not fixed',
    left: 'left as is',
    planned: 'to fix',
    'planned-against-rule': 'to fix against a written rule',
  },
  lineNotes: {
    'line-not-changed': 'not changed by this pull request',
    'file-not-changed': 'in a file this pull request does not change',
    'no-patch': 'in a file GitHub shows no diff of',
    'no-place': 'no place in the repository',
  },
  unexplainedNotice: 'deep-review\'s writer did not explain this finding, so it is given in the other workers\' own words: look at it yourself.',
  writerReasonLabel: 'The writer\'s reason',
  problemLabel: '**What goes wrong.**',
  unconfirmedKinds: { fact: 'a fact not settled', choice: 'a choice that remains' },
  unconfirmedBefore: 'This verdict was recorded before verifiers gave their reason on its own; the report of the run holds its evidence.',
  unconfirmedUnverified: 'No verifier examined it, since its verifier failed twice.',
  inPartVerdict: 'CONFIRMED in part',
  inPartSummary: 'What is not CONFIRMED, and why',
  inPartChoiceLabel: 'The problem is there, and a choice remains',
  inPartUnverified: 'No verifier examined this part, since its verifier failed twice.',
  inPartBefore: 'The verdict of this part was recorded before verifiers gave their reason on its own; the report of the run holds its evidence.',
  inPartUnverifiedLabel: 'Not examined by a verifier, since its verifier failed twice',
  inPartBeforeLabel: 'Verdict recorded before verifiers gave their reason on its own, with its evidence in the report of the run',
  actionLabel: '**What deep-review would do.**',
  departureLabel: '**Against a written rule.**',
  ruleLabel: 'Rule',
  sourceLabel: 'Source',
  factLabel: 'The decider\'s reason',
  acceptLabel: 'Command to accept',
  rejectLabel: 'Command to reject',
  questionLabel: '**The question.**',
  optionColumns: { means: 'What it means', cost: 'What it costs', rule: 'The rule from then on' },
  recommendationLabel: '**Why deep-review recommends it.**',
  settledByLabel: 'Choices settled by',
  settleSteps: settleStepWords,
  checkedSummary: 'How the verifier checked it',
  basisNotices: {
    ran: 'The verifier ran code to check it; the report of the run holds what it ran and what it saw.',
    traced: 'The verifier traced the code to the result; the report of the run holds its evidence.',
    read: 'The verifier read the lines, which alone settle it; the report of the run holds its evidence.',
  },
  noBasis: 'The verifier\'s record gives no basis; the report of the run holds its evidence.',
  notVerified: 'No verifier examined it, since its verifier failed twice.',
  codeLabel: 'Referenced code',
  atBaseLabel: 'At the merge base',
  recordSummary: 'The decision as deep-review recorded it',
  fixTextLabel: '**The fix.**',
  approachLabel: 'Approach',
  rejectedLabel: 'Rejected',
  rejectedWhyLabel: 'Why',
  questionRecordLabel: 'Question',
  optionLabel: 'Option',
  costLabel: 'Cost',
  groundsLabel: 'Grounds',
  verifierChoiceLabel: 'Choice its verifier left to the author',
  settledChoiceLabel: 'Settled as',
  notSettled: 'not settled by deep-review',
  runLabel: 'Run',
  diagramBroken: 'A diagram is left out here, because cleaning it of secrets and of the places of the machine that ran this review broke it; the writer\'s answer on the machine that holds the run keeps it.',
  diagramNamesIds: 'A diagram is left out here, because it names a finding or a candidate by deep-review\'s internal id where the review cannot put its name; the writer\'s answer on the machine that holds the run keeps it.',
  naming: {
    finding: englishFinding,
    refuted: englishRefuted,
    starting: capitalized,
    particle: (_name, particle) => particle,
  },

  minorLabels: { total: 'Minor findings', user: 'Reach what a user sees', code: 'About the code alone', none: 'Reach not given' },
  minorFoldLabels: { fix: 'to fix', ask: 'to ask' },
  minorCut: 'To fit the length that GitHub takes, the list of the minor findings is left out. The report of the run holds them all.',
  minorListNotices: {
    fix: 'This review puts no line comment on a minor finding to fix.',
    ask: 'This review puts no line comment on a minor finding to ask about.',
    texts: 'This list holds the text of each such finding that is in this review.',
  },
  minorTextsCut: { before: 'To fit the length that GitHub takes, this list does not hold the text of', after: ' of these findings. The line of each one gives the command that prints it.' },
  minorNeedSummary: 'The minor findings that need a person',
  minorNeedCut: 'To fit the length that GitHub takes, the list of the minor findings is left out. Only the minor findings that need a person stay, in the fold below. The report of the run holds them all.',
  settingWords: { label: 'Setting', setBy: 'set by' },
  generalLayers: generalLayerWords(englishLayers, (layer, setting) => `${setting} in ${layer}`),
  notShownLines: {
    fix: 'Minor fixes not in this review',
    ask: 'Minor questions not in this review',
    countEnd: '.',
    fixNeeds: 'Each one has the verdict `CONFIRMED` and needs nothing from a person.',
    report: 'The report of the run holds each one, and that report is only on the machine that ran the review.',
    answer: 'The operator answers with `deep-review answer`.',
  },
  questionsNotShownLabel: 'Questions not in this review',
  outsideHeading: '### Findings outside the diff',
  outsideNotice: 'GitHub takes a line comment only on a line of the diff. No finding below has such a line.',

  leftSummary: 'The findings left as is',
  leaveReasons: leaveReasonWords,
  supersededByLabel: 'Superseded by',
  leftWhyLabel: '**Why deep-review originally left it.**',
  leftCut: 'To fit the length GitHub takes, these findings left as is are not listed here; the report of the run holds each.',

  laterSummary: 'The findings for a later change',
  laterCut: 'To fit the length GitHub takes, these findings for a later change are not listed here; the report of the run holds each.',
  settingNotices: {
    'follow-up': 'This review does not ask this change to correct this defect, which the change did not make. The setting below lists it for a later change.',
    leave: 'This review does not ask this change to correct this defect, which the change did not make, as the setting below says.',
  },
  settingLabel: 'Setting',
  originLabel: 'Origin',
  originByLabel: 'Recorded by',
  originBy: { decider: 'deep-review', carried: 'a person, in an earlier run' },
  originBasisLabel: 'Basis',
  carriedLabel: 'Earlier judgment',
  matchLabel: 'Why it matches',
  addedLineNotice: 'The change added the line of this finding, so check this origin.',
  lateOriginNotices: {
    left: 'After the writer wrote this review, a person recorded an origin, and a setting now leaves this finding: this review no longer asks the change to correct it.',
    asked: 'After the writer wrote this review, a person recorded an origin, and this review now asks the change to correct this finding, as deep-review decided.',
    contradicted: 'After the writer wrote this review, a person recorded an origin that contradicts the decision, so the decision no longer applies. A new review of the pull request gets this origin.',
  },
  lateAnswerSettingNotice: 'After the writer wrote this review, a person recorded an answer that lifts the setting above, so what this review asks now follows that answer.',
  lateOriginLabel: 'Origin a person recorded',
  recordedOnLabel: 'Recorded on',
  noteLabel: 'Note',
  tiedOriginLabel: 'Changed with the origin of',

  verdictColumns: { verdict: 'Verdict', findings: 'Findings', major: 'Critical or major', majorRan: 'Critical or major, reproduced by running', unverified: 'Of them unverified' },
  basisColumns: { basis: 'Checked by', findings: 'Findings' },
  noBasisValue: 'no basis on record',
  modelNotice: 'A model wrote the sentences of this review from the verifiers\' evidence, which the report of the run holds, and from deep-review\'s decisions; only that evidence was verified. The tables and the labeled values are deep-review\'s own record, and where a sentence differs from them, the tables and values stand.',
  noExplanation: 'deep-review recorded no explanation by its writer for this run, so the review gives the record and the other workers\' own words.',
  missingLabel: 'Parts of the writer\'s answer this review lacks',
  writerParts: { core: 'the core of the change', risk: 'the risk of the change', conditions: 'the reasons to look', summary: 'the summary', areas: 'the areas', findings: 'findings', left: 'the findings left as is', refuted: 'the refuted candidates', 'not-examined': 'what the review did not examine' },
  answeredAfterLabel: 'Answered after the writer wrote',

  lastLabels: { engine: 'Reviewed by', runtime: 'Runtime', models: 'Models', run: 'Run', commits: 'Commits' },

  leftOutNotice: 'This review does not hold all of the run. To fit the length that GitHub takes, the pieces below are left out.',
  leftOutMoreSummary: 'Where to read what is left out',
  leftOutMore: 'The report of the run is on the machine of the person who ran the review. The command above prints a finding from it, with its evidence and its decision in the words of the workers that recorded them. A text of deep-review\'s writer that is left out is kept in its answer on that machine, and no command prints it. Examples are a diagram, the text of a finding, the line of a refuted candidate and the reason of a finding left as is. No command prints the explanation that is the same in each review either.',
  leftOutLabels: {
    whole: 'Left out whole',
    records: 'Findings whose recorded decision is left out',
    left: 'Findings left as is that are not listed',
    texts: 'Findings whose text is left out',
    lines: 'Findings that are not listed',
    commentRecords: 'Comments without their recorded decision',
    commentTexts: 'Comments with their facts alone',
  },
  wholePieces: { 'static-explanation': 'the explanation that is the same in each review', 'risk-reasons': 'the reasons for the grade of the risk', refuted: 'the refuted candidates', diagrams: 'the diagrams', 'minor-index': 'the list of the minor findings' },
  reportCommandLabel: 'Command that prints a finding',
  recordLeftOut: 'The decision as deep-review recorded it is left out here to fit the length GitHub takes.',
  printCommandLabel: 'Command that prints it',
  fixTextSummary: 'The fix in full, in the writer\'s words',
  textsLeftLabel: '**Findings whose text is left out.**',
  textsLeftNotice: 'To fit the length GitHub takes, the text of each of these findings is left out; the report of the run prints each, in the words of the workers that recorded it.',
  linesLeftNotice: 'To fit the length GitHub takes, these findings are not listed here; the report of the run prints each.',
  coreDiagramCut: 'To fit the length GitHub takes, the diagram of the change is left out; the writer\'s answer on the machine that holds the run keeps it.',
  findingDiagramCut: 'To fit the length GitHub takes, the diagram of this finding is left out; the writer\'s answer on the machine that holds the run keeps it.',
  floorNotice: 'The text of this review does not fit the length GitHub takes, so it gives only the counts of the run, what waits on a person, and where to read the rest. The report of the run, on the machine of the person who ran the review, prints each finding with its evidence and its decision in the words of the workers that recorded them, with the command below; the texts of deep-review\'s writer are kept in its answer on that machine, and no command prints them.',
  commentFactsNotice: 'The text of this finding does not fit the length GitHub takes for a comment; the report of the run prints the finding, in the words of the workers that recorded it, and deep-review\'s writer\'s text of it is kept in its answer on the machine of the person who ran the review.',

  approvalLabel: 'Approval',
  approvalValues: { given: 'given', 'not-given': 'not given' },
  policyLabel: 'Policy',
  accountLabel: 'Account',
  policyMeanings: {
    clean: '`clean`: deep-review approves when no finding is left to fix or to ask, when the grade and the worst case of the risk are `low`, and when the change does not edit the repository\'s file.',
    'minor-ok': '`minor-ok`: deep-review approves when no critical or major finding is left to fix or to ask, when the grade and the worst case of the risk are `medium` at most, and when the change does not edit the repository\'s file.',
    'minor-ok-any-worst-case': '`minor-ok-any-worst-case`: deep-review approves when no critical or major finding is left to fix or to ask, when the grade of the risk is `medium` at most, and when the change does not edit the repository\'s file. The worst case of the risk prevents no approval.',
  },
  approvalNotices: {
    code: 'Code of deep-review gave this approval. It used the record of this review and the policy above. No person read the diff to give this approval. On GitHub, this is the approval of the account above.',
    person: 'Code of deep-review gave this approval. It used the record of this review and the policy above. The command `deep-review answer` recorded data that this approval used, and deep-review does not know who ran that command. On GitHub, this is the approval of the account above.',
  },
  approvalColumns: { condition: 'Condition', requires: 'The policy requires', review: 'This review' },
  approvalFindingsRows: { clean: 'Findings to fix or to ask', 'minor-ok': 'Critical or major findings to fix or to ask', 'minor-ok-any-worst-case': 'Critical or major findings to fix or to ask' },
  policyFileRow: 'Edit of the repository\'s file',
  personGradeValue: 'graded by a person',
  answersUsedLabel: 'Answers the conditions used',
  optionValues: { keeps: 'keeps the code', edits: 'edits the code' },
  otherAnswersLabel: 'Other answers',
  notUsedLabels: { left: 'Findings left as is', minor: 'Minor findings the policy does not weigh', assessor: 'deep-review\'s grade and worst case' },
  notUsedValue: 'not used by the conditions',
  noAssessorGrade: 'none, since the assessment failed',
  policyReadAtLabel: 'Policy read at',
  baseBranchLabel: 'Base branch',
  repositoryFileValues: { absent: 'no such file at the base', skipped: 'the file skipped by --no-repository-config' },
  repositoryValueLabel: 'Value in the repository\'s file',
  excludeDiffersLabel: 'Other patterns of `scope.exclude` in the repository\'s file',
  approvalMoreSummary: 'The conditions of this approval, what it did not use, the reasons to look and the gaps',
  policyFileLabel: 'File of the repository',
  approvalTrust: {
    code: 'This approval uses the grade and the decisions of a model, and no person checked them.',
    person: 'This approval uses judgments of a model and values that the command `deep-review answer` recorded. No person checked the judgments of the model, and deep-review does not know who ran that command.',
  },
  notMetLabel: 'Not met',
  requiresNone: 'the policy requires none',
  requiresLimit: 'the policy requires',
  findingsReasonLabels: { clean: 'findings to fix or to ask', 'minor-ok': 'critical or major findings to fix or to ask', 'minor-ok-any-worst-case': 'critical or major findings to fix or to ask' },
  policyFileReasonLabels: { edits: 'the change edits the repository\'s file', unnamed: 'the run does not name each path it excluded, so the change can edit the repository\'s file' },
  approvalLeftLabel: 'Findings a setting leaves',
  approvalLeftLabels: { settings: 'Settings', person: 'With an origin a person recorded in this run', carried: 'With an origin from an earlier run', others: 'Other findings' },
  leftBySettingValue: 'left by a setting',
  noLimitValue: 'no limit',
  unconfirmedLabel: 'Facts not confirmed',
  unconfirmedNotices: {
    one: 'deep-review did not confirm this fact. It did not prevent this approval, because this policy sets no limit for the worst case.',
    many: 'deep-review did not confirm these facts. They did not prevent this approval, because this policy sets no limit for the worst case.',
  },
  approvalReasonLabels: {
    'not-graded': 'no grade of the risk',
    grade: 'risk of the change',
    'worst-case': 'worst case',
    continued: 'the run went on into its fix pass',
    'github-refused': 'GitHub refused the approval',
    'account-unknown': 'deep-review cannot name the posting account',
    'own-pull-request': 'the posting account opened this pull request',
  },
};

/** The end of a text before an id that already says finding: 지적 사항, or a list of numbers after it that goes on, joined by 과, 와 or a comma, as `지적 사항 1과 `, so each number of the list is said alone. */
const koreanFindingSaid = /지적\s*사항\s*(?:\d+(?:(?:[과와]\s*|\s*,\s*)\d+)*(?:[과와]\s*|\s*,\s*))?$/;

/** A Korean noun right after an id that says finding, 지적 사항 or 지적, followed by a particle and then no Hangul, or by no Hangul at all, so that it is no part of a longer word such as 지적했다. */
const koreanFindingNoun = /^\s*지적(?:\s*사항)?(?!\s*사항)(?=(?:으로|로|은|는|이|가|을|를|과|와|의|에서|에|도|만)?(?!\p{Script=Hangul}))/u;

/**
 * The Korean name of a refuted candidate (R2, R5 of the finding names in
 * the review), 반박된 후보, which takes into itself a noun 후보 right
 * before the id or right after it, or 지적 사항 right before it, and writes 후보 alone after a 반박된
 * already written, as `후보 DESIGN-1은` names `반박된 후보는`.
 */
function koreanRefuted(before: string, after: string): IdName {
  const preceding = /(?<!\p{Script=Hangul})(?:후보|지적\s*사항)\s*$/u.exec(before)?.[0] ?? '';
  const said = /(?<!\p{Script=Hangul})반박된\s*$/u.test(before.slice(0, before.length - preceding.length));
  // 후보자 is a person who stands for something, not the noun the name says, so only a 후보 that 자 does not follow is taken in.
  return { name: said ? '후보' : '반박된 후보', before: preceding.length, after: /^\s*후보(?!자)/.exec(after)?.[0].length ?? 0 };
}

const koreanLayers: Readonly<Record<Layer, string>> = { default: '기본값', operator: '운영자 설정 파일', repository: '저장소 설정 파일', clone: '클론 설정 파일', invocation: '--config 파일', flag: '명령줄 플래그' };

const korean: PullRequestWords = {
  heading: '## deep-review의 풀 리퀘스트 리뷰',
  waitingLabel: '엔지니어를 기다림',
  needValues: { nothing: '없음', answer: '답변', 'accept-or-reject': '수락 또는 거부', choice: '선택 결정', 'new-review': '새 리뷰' },
  statusWords: { answered: '답변함', later: '나중 변경으로 미룸', worstCase: '최악의 경우', personGraded: '사람이 매긴 등급', notAssessed: '평가하지 않음', older: '평가하지 않음, 이전 실행' },
  filesLabel: '바뀐 파일',
  afterLabel: '리뷰 뒤',
  afterValues: { 'to-come': '바꾼 파일 없음', continued: '같은 실행의 수정 단계로 넘어감' },
  continuedNotice: '수정 단계는 이 리뷰를 실행한 사람의 컴퓨터에서 진행되었습니다. 그 수정은 이 리뷰에 포함되지 않으며, 수정 단계가 끝나면 각 수정이 한 일은 그 컴퓨터에 있는 실행 보고서에 있습니다.',

  coreHeading: '### 이 변경이 하는 일',
  whyLabel: '**이유.**',
  reasonLabel: '이유',
  noReason: '변경의 커밋 메시지나 문서에 밝힌 것 없음',
  sourcesLabel: '출처',
  coreWhoseWriter: '이 설명은 모델이 변경의 코드와 커밋 메시지를 보고 썼습니다. 검증 작업자는 이 설명을 검토하지 않았습니다.',
  coreWhoseTriage: '이 내용은 변경을 가장 먼저 읽는 deep-review의 분류 작업자가 리뷰 전에 자기 말로 쓴 설명이며, 어떤 검증 작업자도 검토하지 않았습니다.',
  coreMoreLabel: '이 변경에 대해 더 보기',
  coreMoreLabels: { paragraphs: '문단', sources: '출처', diagrams: '다이어그램' },
  coreNone: {
    none: 'deep-review에는 이 변경에 대한 설명이 없습니다. 변경을 가장 먼저 읽는 분류 작업자가 설명을 내지 않았습니다.',
    unrecorded: 'deep-review에는 이 변경에 대한 설명이 없습니다. 변경 설명을 쓰기 전의 엔진이 이 실행을 리뷰했기 때문입니다.',
  },
  recorded: {
    triage: 'deep-review 분류 작업자의 원문',
    assessor: '위험을 평가한 deep-review 평가 작업자의 원문',
    finder: '찾는 작업자의 원문',
    ranking: 'deep-review 순위 작업자의 원문',
    decider: 'deep-review 결정 작업자의 원문',
    verifier: '검증 작업자의 원문',
  },

  riskGradeLabel: '변경의 위험',
  riskWorstCaseLabel: '최악의 경우',
  riskMeanings: '`low`는 변경의 영향이 작고 되돌리기 쉽다는 뜻입니다. `medium`은 소프트웨어를 쓰는 사람이 겪는 동작이나 변경 밖의 코드가 기대는 것이 바뀔 수 있다는 뜻입니다. `high`는 장애나 데이터 손실, 또는 되돌리기 어려운 영향을 일으킬 수 있다는 뜻입니다. 최악의 경우가 따로 적혀 있으면, 확인하지 못한 사실이 나쁜 쪽으로 드러났을 때의 등급입니다.',
  riskNotAssessed: '이 변경의 위험은 평가하지 않았습니다.',
  riskOlder: '이 실행은 deep-review가 변경의 위험을 평가하기 전에 설정되었습니다.',
  personGradeLabel: '사람이 매긴 위험 등급',
  personNoteLabel: '그 사람의 메모',
  notConfirmedLabel: '**확인하지 못함.**',
  lookedLabel: '살펴본 곳',
  effectLabel: '등급에 주는 차이',
  riskReasonsSummary: '등급의 이유 (deep-review 평가 작업자의 원문)',
  riskReasonsCut: 'GitHub가 받는 길이에 맞추느라 등급의 이유는 뺐습니다. 이 리뷰를 실행한 사람의 컴퓨터에 있는 실행 보고서가 보여 줍니다.',
  riskModelNotice: '위험 등급은 deep-review의 평가 작업자인 모델이 코드를 읽고 골랐으며, 어떤 검증 작업자도 검토하지 않았습니다.',

  findingsHeading: '### 요약과 지적 사항',
  counts: {
    findings: '지적 사항',
    critical: 'Critical',
    major: 'Major',
    minor: 'Minor',
    fix: '수정 필요',
    ask: '질문',
    leave: '수정 불필요',
    candidates: '후보',
    groups: '중복을 합친 뒤',
    refuted: '반박됨',
    kept: '남음',
    merged: '다른 지적 사항에 합쳐짐',
  },
  nextNotices: {
    'to-come': '이 리뷰를 실행한 사람이 아래 명령으로 수정과 그때까지 받은 답변을 자신의 클론에 적용하고 푸시하기 전까지, 이 브랜치에서는 아무것도 바뀌지 않습니다.',
    continued: '수정 단계가 바꾼 내용은 이 리뷰를 실행한 사람이 푸시해야 이 브랜치에 반영됩니다.',
    nothing: 'deep-review가 바꾸자는 것이 없으므로, 이 브랜치에서 바꿀 것은 없습니다.',
  },
  fixCommandLabel: '수정을 적용하는 명령',
  currentDemandLabels: { fixNow: '지금 수정 필요', openQuestions: '미답변 질문', needsNewReview: '새 리뷰가 필요함', changedByOrigin: '기록된 발생 시점으로 바뀐 지적 사항' },
  contradictedNextNotice: '기록된 결함 발생 시점이 결정과 맞지 않는 지적 사항이 있습니다. 그런 지적 사항은 수정 단계가 고치지 않으며, 이 풀 리퀘스트를 새로 리뷰해야 합니다.',

  needsHeading: '### 엔지니어가 할 일',
  findingLabel: '지적 사항',
  questionItem: '질문',
  departureItem: '규칙 예외 수정',
  recommendedLabel: '권장 선택지',
  standingLabel: '미답변 시 적용되는 선택지',
  editsLabel: '코드 수정',
  currentStatusLabel: '현재 상태',
  questionStatusLabel: '질문 상태',
  departureStatusLabel: '규칙 예외 검토',
  answeredLabel: '답변한 선택지',
  answeredOnLabel: '답변 시각',
  yesNo: { yes: '예', no: '아니오' },
  questionStatus: { open: '미답변', answered: '답변함' },
  departureStatus: { stands: '검토 전, 결정대로 진행', accepted: '수락함', rejected: '거부함, 수정은 규칙을 따름' },
  conditionLabels: { 'public-interface': '**공개 인터페이스를 바꿉니다.**', 'wide-effect': '**바꾼 파일 밖의 많은 파일에 영향을 줍니다.**' },
  writerUnexplainedLabel: 'deep-review 설명 작업자가 코드에서 설명하지 못함',
  filesShowLabel: '이를 보여 주는 파일',
  plausibleFixesLabel: 'PLAUSIBLE 판정에 기대는 수정',
  inPartFixesLabel: '일부만 CONFIRMED인 판정에 기대는 수정',
  questionsLabel: '질문',
  departuresLabel: '규칙 예외 수정',
  conditionsLabel: '살펴볼 이유',
  none: '없음',
  notJudged: '이 실행에서는 판단하지 않음',
  bodyAnswerNotices: {
    'to-come': '답변하려면 이 리뷰를 실행한 클론에서 아래 명령을 실행하세요. 그다음 수정 단계가 그 답변을 적용합니다. deep-review는 이 풀 리퀘스트에 단 답글을 아직 읽지 않습니다. 이 리뷰를 직접 실행하지 않았다면, 실행한 사람에게 답변을 전하세요.',
    continued: '이 실행의 수정 단계가 끝난 뒤, 이 리뷰를 실행한 클론에서 아래 명령을 실행하세요. 그 명령이 답변을 적용합니다. deep-review는 이 풀 리퀘스트에 단 답글을 아직 읽지 않습니다. 이 리뷰를 직접 실행하지 않았다면, 실행한 사람에게 답변을 전하세요.',
  },
  commandLabel: '명령',
  flagsLabel: '함께 쓰는 옵션 (하나)',
  needsWord: '필요:',
  shortPlaces: { line: '해당 줄의 댓글', body: '이 본문에 있음', left: '처음에 그대로 둔 지적 사항 목록에 있음', later: '나중 변경으로 미룬 지적 사항 목록에 있음', list: 'minor 지적 사항 목록에 있음', needFold: '엔지니어가 할 일이 있는 minor 지적 사항 목록에 있음' },
  otherNeedsLabel: '엔지니어가 할 일이 있는 다른 지적 사항',
  looksHeading: '### 엔지니어가 살펴볼 곳',
  looksNotice: '이 절의 항목을 기다리는 것은 없으며, 답변하는 명령도 없습니다.',

  notExaminedHeading: '### 이 리뷰가 검토하지 않은 것',
  checksRunLabel: '이 리뷰에서 돌린 검사',
  noCheckContinued: '이 리뷰에서는 어떤 검사도 돌리지 않았습니다. 이어진 수정 단계가 그 컴퓨터에서 저장소의 검사를 실행하며, 수정 단계가 끝나면 그 결과는 실행 보고서에 있습니다.',
  gapLabels: {
    angle: '실행되지 않은 리뷰 단계',
    unverified: '검증 작업자가 검토하지 않은 지적 사항',
    excluded: '`scope.exclude`가 제외한 바뀐 경로',
    oversized: '작업자에게 주기에 너무 큰 파일',
    check: '실행되지 않은 검사',
    budget: '실행 예산 때문에 멈춘 단계',
    series: '준비하지 못한 커밋',
    documentation: '실행되지 않은 문서화 단계',
    workers: '중단으로 끝난 작업자',
    assessment: '이 변경의 위험을 평가하지 않았고 두 조건도 판단하지 않음',
    related: '리뷰가 읽지 않은 관련 저장소',
    'candidate-limit': '후보 한도에 도달해서 문제가 더 있을 수 있는 탐색',
  },
  contextRepair: '문제를 해결한 뒤 새 리뷰를 시작하세요. 재개하면 이 실패 기록이 유지됩니다.',
  contextLabel: '저장소를 선택할 때 사용하지 못한 지침',
  contextCauses: {
    'unresolved': '기본 HEAD 없음. 기본 브랜치와 Git 접근 권한을 확인하세요',
    'not-found': '객체 없음. 확인된 HEAD를 점검하거나 related.clones에 해당 커밋이 있는 클론을 지정하세요',
    'unreachable': '접근 실패. HEAD 접근 권한을 확인하거나 related.clones에 클론을 지정하세요',
    'timeout': '시간 초과. HEAD 접근을 확인하거나 related.clones에 클론을 지정하세요',
    'no-documents': '추적하는 Markdown 파일 없음. 기본 브랜치를 확인하세요',
    'document-limit': '입력 한도 초과. 더 작은 저장소를 선택하세요',
    'invalid-document': '잘못된 Markdown 입력. 경로와 내용을 확인하세요',
    'read-failed': '읽기 실패. Git에서 Markdown 파일을 읽을 수 있는지 확인하세요',
  },
  relatedCauseLabel: '원인',
  relatedCauses: {
    'unresolved': '리비전에 맞는 커밋이 하나로 정해지지 않음',
    'not-found': '원격 저장소가 커밋을 주지 않음',
    'unreachable': '원격 저장소가 응답하지 않음',
    'timeout': 'git 호출이 시간 제한을 넘김',
    'checkout': 'git이 파일을 쓰지 못함',
    'commit-not-confirmed': '저장소에 이 커밋이 있는지 GitHub에서 확인하지 못함',
    'lost': '나중 실행에서 트리를 잃음',
    'outside-list': '허용 목록에 없음',
    'needs-exact': '와일드카드 패턴만 일치함',
    'not-confirmed': '이 리뷰를 읽는 사람이 모두 이 저장소를 읽을 수 있는지 확인하지 못함',
    'failed': '관련 저장소를 찾는 작업자가 실패함',
  },
  citationNotes: {
    'no-tree': '이 커밋의 관련 트리가 없음',
    'no-file': '이 커밋에 그런 파일이 없음',
    'no-line': '파일의 줄 수가 더 적음',
    'unchecked': '확인하지 못함',
  },
  relatedTreesLabel: '관련 저장소',
  relatedLocalNote: '로컬 클론에서 가져온 커밋',
  relatedUnconfirmedNote: '확인하지 않은 커밋',
  relatedOwnerNotes: {
    'public': '설정에서 이 저장소의 소유자를 허용했고, GitHub에 따르면 이 저장소는 `public`임',
    'internal-internal': '설정에서 이 저장소의 소유자를 허용했고, GitHub에 따르면 이 저장소는 `internal`, 이 풀 리퀘스트의 저장소는 `internal`임',
    'internal-private': '설정에서 이 저장소의 소유자를 허용했고, GitHub에 따르면 이 저장소는 `internal`, 이 풀 리퀘스트의 저장소는 `private`임',
    'other-owner': '두 소유자가 같은 엔터프라이즈에 있는지 deep-review가 확인하지 못함',
    'under-review': '이 풀 리퀘스트의 저장소',
  },
  searches: {
    SCAN: '바뀐 줄의 오류',
    REMOVALS: '변경으로 사라진 동작',
    RIPPLE: '다른 코드에 미치는 영향',
    FOOTGUNS: '프로그래밍 언어에서 흔한 실수',
    WRAPPERS: '다른 코드를 감싸는 코드의 오류',
    EFFICIENCY: '시간이나 메모리의 낭비',
    DESIGN: '설계 문제',
    DUPLICATION: '중복되거나 필요 없는 코드',
    ALTITUDE: '증상만 고친 변경',
    CONVENTIONS: '저장소의 규칙을 어긴 코드',
    SWEEP: '다른 탐색이 놓친 문제',
  },
  searchLimitLabel: '탐색마다의 한도',
  mergedUnverifiedLabel: '합쳐진 후보를 검증 작업자가 검토하지 않은 지적 사항',
  otherCandidatesLabel: '검증 작업자가 검토하지 않은 다른 후보',
  pathsLabel: '패턴',
  setByLabel: '정한 곳',
  gapsLabel: '검토하지 못한 부분',
  layers: koreanLayers,
  refutedLabel: '검증 작업자가 반박한 후보',
  refutedSummary: '반박된 후보',
  refutedWhyLabel: '**반박된 이유.**',
  evidenceLabel: '근거',
  inReport: '실행 보고서',
  noPlace: '저장소에 위치 없음',
  refutedCut: 'GitHub가 받는 길이에 맞추느라 반박된 후보는 여기에 적지 않았습니다. 각 후보와 그 근거는 실행 보고서에 있습니다.',
  notListedLabel: '여기에 적지 않음',

  othersHeading: '### 이 리뷰의 다른 부분',
  aboutLabel: '이 리뷰에 대해',
  aboutParts: { how: '진행 방식', words: '용어의 뜻', trust: '믿을 수 있는 정도' },
  rolesNoticeOlder: 'deep-review는 작업자라고 부르는 모델 세션을 역할마다 따로 실행합니다. 찾는 작업자는 여러 관점에서 결함 후보를 내고, 검증 작업자는 코드를 읽거나 실행해 각 후보를 확인하며, 결정 작업자는 수정할지, 작성자에게 질문할지, 그대로 둘지 정하고, 설명 작업자는 이들의 기록으로 이 리뷰를 씁니다.',
  rolesNotice: 'deep-review는 작업자라고 부르는 모델 세션을 역할마다 따로 실행합니다. 평가 작업자는 결함과 별개로 변경의 위험에 등급을 매기고, 찾는 작업자는 여러 관점에서 결함 후보를 내고, 검증 작업자는 코드를 읽거나 실행해 각 후보를 확인하며, 결정 작업자는 수정할지, 작성자에게 질문할지, 그대로 둘지 정하고, 설명 작업자는 이들의 기록으로 이 리뷰를 씁니다.',
  diagram: {
    finders: '찾는 작업자가 후보를 냅니다',
    verifier: '검증 작업자가 각 후보를 실행하거나 따라가 봅니다',
    decider: '결정 작업자가 수정할지, 질문할지, 그대로 둘지 정합니다',
    writer: '설명 작업자가 리뷰를 씁니다',
    done: '읽기 전용: 완료',
    publish: 'publish가 글을 정리해 이 리뷰를 올립니다',
    answer: '리뷰를 실행한 사람이 질문에 답변합니다',
    fixers: '수정 작업자가 각 수정을 적용하고 검사합니다',
    continued: '리뷰를 실행한 컴퓨터에서 수정 단계가 시작되었습니다. 수정 단계가 끝나면 바꾼 내용은 그 실행 보고서에 있습니다',
  },
  verdictMeanings: 'CONFIRMED는 검증 작업자가 문제를 실행해 재현했거나, 코드 경로를 따라가 잘못된 결과에 이르는 것을 확인했다는 뜻입니다. PLAUSIBLE은 확인한 범위에서는 주장이 맞지만 확정하지는 못했다는 뜻이며, 사실 하나를 확인하지 못했거나 선택이 남았기 때문입니다. 그런 지적 사항마다 어느 쪽인지, 또는 그 판정이 검증 작업자가 이유를 따로 밝히기 전에 기록되었는지 적었습니다.',
  unverifiedMeaning: '검증 안 됨 표시가 붙은 PLAUSIBLE 지적 사항은 검증 작업자가 두 번 실패해 아무도 검토하지 않은 것입니다.',
  inPartMeaning: '일부만 CONFIRMED는 원인이 같은 여러 주장을 담은 지적 사항에서 그중 일부를 확정하지 못했다는 뜻입니다. deep-review가 수정하거나 질문하는 지적 사항에는 어느 부분을 왜 확정하지 못했는지 적었습니다.',
  severityMeanings: '심각도는 작업자의 판단입니다. critical이나 major 지적 사항은 병합 전에 살펴야 할 것이고, minor 지적 사항은 읽는 사람을 조금 헷갈리게 하는 메시지나 다음 변경에서 서로 어긋날 수 있는 중복 코드처럼 그보다 가벼운 것입니다. 읽는 사람을 큰 실수로 이끄는 메시지는 그 실수에 따라 심각도가 매겨집니다.',
  needMeanings: {
    waiting: '엔지니어가 할 일이 있는 지적 사항입니다.',
    answer: '미답변 질문입니다. 리뷰를 실행한 사람이 "엔지니어가 할 일"의 명령으로 답변합니다.',
    'accept-or-reject': '규칙 예외 수정을 아직 아무도 검토하지 않았습니다. 리뷰를 실행한 사람이 같은 명령으로 수락하거나 거부합니다.',
    choice: '검증 작업자가 작성자에게 선택을 남겼고, deep-review는 그 선택을 정하지 않았습니다. 변경의 작성자가 선택합니다.',
    'new-review': 'deep-review는 이 지적 사항을 변경 전부터 있던 결함으로 보고 그대로 두었습니다. 사람은 이 변경이 결함을 만들었거나 더 나쁘게 했다고 기록했습니다. 이 풀 리퀘스트를 새로 리뷰해야 합니다.',
  },

  findingsArea: 'deep-review가 수정하거나 질문하는 major 지적 사항',
  noMajor: '수정하거나 질문할 major 지적 사항은 없습니다.',
  noMajorDecided: '이 리뷰를 쓸 때 수정하거나 질문할 critical 또는 major 지적 사항은 없었습니다.',
  lateMajorLabel: '기록된 답변이나 발생 시점으로 새로 요구하는 critical 또는 major 지적 사항',
  areaDiagramsCut: 'GitHub가 받는 길이에 맞추느라 영역의 다이어그램은 뺐습니다. 설명 작업자의 원래 답변은 실행 기록이 있는 컴퓨터에 남아 있습니다.',

  needLabel: '엔지니어가 할 일',
  needSentences: {
    fix: 'deep-review가 수정하기로 결정했지만, 브랜치가 자동으로 바뀌지는 않습니다. 리뷰를 실행한 사람이 수정을 적용하거나 작성자가 직접 수정하면 됩니다.',
    accepted: '엔지니어가 이 수정을 수락했습니다.',
    rejected: '엔지니어가 이 수정을 거부했으므로, 규칙에 맞게 수정합니다.',
    answerEdits: '엔지니어가 답변했으며, 답변에 따라 코드를 수정합니다.',
    answerKeeps: '엔지니어가 답변했으며, 답변에 따라 코드를 그대로 둡니다.',
    setting: '설정에 따라 그대로 둡니다.',
    left: 'deep-review가 수정이 불필요하다고 판단했습니다.',
    removedByFix: '다른 지적 사항을 수정하면 함께 해결됩니다.',
    noDecision: '이 실행에는 기록된 결정이 없습니다.',
    answer: '미답변 질문입니다.',
    acceptOrReject: '아직 검토되지 않은 수정입니다. 검토 전까지는 결정대로 진행합니다.',
    choice: '검증 작업자가 작성자에게 남긴 선택이 아직 결정되지 않았습니다.',
    newReview: '엔지니어가 기록한 결함 발생 시점이 deep-review의 결정과 다릅니다.',
  },
  optionMarks: {
    recommended: '권장',
    stands: '미답변 시 적용',
    chosen: '선택됨',
    edits: '코드 수정',
    keeps: '코드 변경 없음',
  },
  commentAnswerNotice: '이 댓글에 답글을 달아도 deep-review는 아직 읽지 못합니다. 답변 방법은 리뷰 본문의 "엔지니어가 할 일"을 참고하세요.',
  blockAnswerNotice: '이 풀 리퀘스트에 답글을 달아도 deep-review는 아직 읽지 못합니다. 답변 방법은 위의 "엔지니어가 할 일"을 참고하세요.',
  fixRecordSummary: '수정 내용 전체와 deep-review가 기록한 결정',
  questionRecordSummary: 'deep-review가 기록한 선택지와 판단 근거',
  unconfirmedSummary: 'CONFIRMED가 아닌 이유',
  recordNotice: 'deep-review가 기록한 원문입니다. 답변과 deep-review의 수정은 이 원문을 따릅니다. 원문은 영어일 수 있습니다.',
  noCommentNotice: 'deep-review는 수정하거나 질문하는 지적 사항에만 줄 댓글을 답니다. 이 목록의 지적 사항에는 줄 댓글이 없습니다.',
  verdictLabel: '판정',
  checkedByLabel: '확인 방법',
  lineLabel: '해당 줄',
  unverifiedMark: '검증 안 됨',
  basisValues: { ran: '실행해 재현함', traced: '코드를 따라가 확인함', read: '코드를 읽어 확인함' },
  decisionValues: { fix: '수정 필요', 'fix-against-rule': '수정 필요, 규칙 예외', ask: '질문', leave: '수정 불필요' },
  statusValues: {
    question: '질문',
    fixed: '수정됨',
    'fixed-against-rule': '수정됨, 규칙 예외',
    'not-fixed': '수정하지 못함',
    left: '그대로 둠',
    planned: '수정 예정',
    'planned-against-rule': '수정 예정, 규칙 예외',
  },
  lineNotes: {
    'line-not-changed': '이 풀 리퀘스트가 바꾸지 않은 줄',
    'file-not-changed': '이 풀 리퀘스트가 바꾸지 않은 파일',
    'no-patch': 'GitHub가 diff를 보여 주지 않는 파일',
    'no-place': '저장소에 위치 없음',
  },
  unexplainedNotice: 'deep-review의 설명 작업자가 이 지적 사항을 설명하지 못해, 다른 작업자의 원문으로 적었습니다. 직접 확인해 주세요.',
  writerReasonLabel: '설명 작업자가 밝힌 이유',
  problemLabel: '**무엇이 잘못되나.**',
  unconfirmedKinds: { fact: '확인하지 못한 사실', choice: '남은 선택' },
  unconfirmedBefore: '이 판정은 검증 작업자가 이유를 따로 밝히기 전에 기록되었습니다. 근거는 실행 보고서에 있습니다.',
  unconfirmedUnverified: '검증 작업자가 두 번 실패해 아무도 검토하지 않았습니다.',
  inPartVerdict: '일부만 CONFIRMED',
  inPartSummary: 'CONFIRMED가 아닌 부분과 그 이유',
  inPartChoiceLabel: '문제는 확인했고 선택이 남음',
  inPartUnverified: '이 부분은 검증 작업자가 두 번 실패해 아무도 검토하지 않았습니다.',
  inPartBefore: '이 부분의 판정은 검증 작업자가 이유를 따로 밝히기 전에 기록되었습니다. 근거는 실행 보고서에 있습니다.',
  inPartUnverifiedLabel: '검증 작업자가 두 번 실패해 아무도 검토하지 않은 곳',
  inPartBeforeLabel: '검증 작업자가 이유를 따로 밝히기 전에 판정이 기록된 곳(근거는 실행 보고서에 있음)',
  actionLabel: '**deep-review가 할 일.**',
  departureLabel: '**규칙 예외 수정.**',
  ruleLabel: '규칙',
  sourceLabel: '출처',
  factLabel: '결정 작업자의 이유',
  acceptLabel: '수락하는 명령',
  rejectLabel: '거부하는 명령',
  questionLabel: '**질문.**',
  optionColumns: { means: '의미', cost: '비용', rule: '이후 규칙' },
  recommendationLabel: '**deep-review가 권장하는 이유.**',
  settledByLabel: '선택을 정한 근거',
  settleSteps: {
    intent: '변경이 밝힌 의도',
    contract: '저장소에 적힌 규칙',
    before: '변경 전의 동작',
    kept: '원래 있던 동작을 유지함',
    shape: '주변 코드가 이미 쓰는 형태, 없으면 덜 더하는 형태',
    scope: '수정을 변경 범위 안으로 한정함',
    none: '실제로 남은 선택이 없음, 수정 방법이 하나뿐임',
  },
  checkedSummary: '검증 작업자가 확인한 방법',
  basisNotices: {
    ran: '검증 작업자가 코드를 실행해 확인했습니다. 무엇을 실행하고 무엇을 보았는지는 실행 보고서에 있습니다.',
    traced: '검증 작업자가 코드를 따라가 결과까지 확인했습니다. 근거는 실행 보고서에 있습니다.',
    read: '검증 작업자가 해당 줄을 읽었고, 그것만으로 판단할 수 있었습니다. 근거는 실행 보고서에 있습니다.',
  },
  noBasis: '검증 작업자의 기록에 확인 방법이 없습니다. 근거는 실행 보고서에 있습니다.',
  notVerified: '검증 작업자가 두 번 실패해 아무도 검토하지 않았습니다.',
  codeLabel: '근거 코드',
  atBaseLabel: 'merge base의 코드',
  recordSummary: 'deep-review가 기록한 결정',
  fixTextLabel: '**수정.**',
  approachLabel: '방법',
  rejectedLabel: '택하지 않은 방법',
  rejectedWhyLabel: '이유',
  questionRecordLabel: '질문',
  optionLabel: '선택지',
  costLabel: '비용',
  groundsLabel: '판단 근거',
  verifierChoiceLabel: '검증 작업자가 작성자에게 남긴 선택',
  settledChoiceLabel: '정한 내용',
  notSettled: 'deep-review가 정하지 않음',
  runLabel: '실행',
  diagramBroken: '이 리뷰를 실행한 컴퓨터의 경로와 비밀 값을 지우는 과정에서 다이어그램이 깨져 여기서는 뺐습니다. 설명 작업자의 원래 답변은 실행 기록이 있는 컴퓨터에 남아 있습니다.',
  diagramNamesIds: '이 다이어그램은 지적 사항이나 후보를 deep-review 내부 id로 가리키는데, 그 자리에는 리뷰가 그 이름을 쓸 수 없어 여기서는 뺐습니다. 설명 작업자의 원래 답변은 실행 기록이 있는 컴퓨터에 남아 있습니다.',
  naming: {
    finding: (number, before, after) => ({
      name: koreanFindingSaid.test(before) ? String(number) : `지적 사항 ${String(number)}`,
      before: 0,
      // A noun after the id that says finding, 지적 사항 or 지적 as in `RIPPLE-2 지적은`, is said by the name; the particle after it then follows the name.
      after: koreanFindingNoun.exec(after)?.[0].length ?? 0,
    }),
    refuted: koreanRefuted,
    starting: (name) => name,
    particle: koreanParticle,
  },

  minorLabels: { total: 'minor 지적 사항', user: '사용자가 보는 것에 영향', code: '코드에만 관한 것', none: '영향 범위를 정하지 않음' },
  minorFoldLabels: { fix: '수정 필요', ask: '질문' },
  minorCut: 'GitHub가 받는 길이에 맞추느라 minor 지적 사항 목록은 뺐습니다. 실행 보고서에 모두 있습니다.',
  minorListNotices: {
    fix: '이 리뷰는 수정이 필요한 minor 지적 사항에 줄 댓글을 달지 않습니다.',
    ask: '이 리뷰는 질문이 있는 minor 지적 사항에 줄 댓글을 달지 않습니다.',
    texts: '이 리뷰에 있는 그런 지적 사항의 본문은 이 목록에 있습니다.',
  },
  minorTextsCut: { before: 'GitHub가 받는 길이에 맞추느라 이 목록에는 그런 지적 사항', after: '건의 본문이 없습니다. 각 지적 사항의 줄에 본문을 출력하는 명령이 있습니다.' },
  minorNeedSummary: '엔지니어가 할 일이 있는 minor 지적 사항',
  minorNeedCut: 'GitHub가 받는 길이에 맞추느라 minor 지적 사항 목록은 뺐습니다. 엔지니어가 할 일이 있는 minor 지적 사항만 아래 목록에 남겼습니다. 실행 보고서에 모두 있습니다.',
  settingWords: { label: '설정', setBy: '정한 곳:' },
  generalLayers: generalLayerWords(koreanLayers, (layer, setting) => `${layer}의 ${setting}`),
  notShownLines: {
    fix: '이 리뷰에 없는 minor 수정 필요 지적 사항',
    ask: '이 리뷰에 없는 minor 질문',
    countEnd: '건.',
    fixNeeds: '각각 판정이 `CONFIRMED`이고 엔지니어가 할 일이 없습니다.',
    report: '실행 보고서에 모두 있으며, 그 보고서는 리뷰를 실행한 컴퓨터에만 있습니다.',
    answer: '운영자가 `deep-review answer`로 답변합니다.',
  },
  questionsNotShownLabel: '이 리뷰에 없는 질문',
  outsideHeading: '### diff 밖의 지적 사항',
  outsideNotice: 'GitHub는 diff에 있는 줄에만 줄 댓글을 받습니다. 아래 지적 사항에는 그런 줄이 없습니다.',

  leftSummary: '처음에 그대로 둔 지적 사항',
  leaveReasons: {
    'outside-change-not-regression': '변경 범위 밖이며 회귀가 아님',
    superseded: '다른 지적 사항의 수정으로 해결됨',
    intended: '저장소에 적힌 대로 의도된 동작임',
    settled: '코드 형태의 선택이며, 지금 코드를 유지하는 쪽으로 정함',
  },
  supersededByLabel: '해결하는 지적 사항',
  leftWhyLabel: '**처음에 그대로 둔 이유.**',
  leftCut: 'GitHub가 받는 길이에 맞추느라 처음에 그대로 둔 지적 사항들은 여기에 적지 않았습니다. 실행 보고서에 모두 있습니다.',

  laterSummary: '나중 변경으로 미룬 지적 사항',
  laterCut: 'GitHub가 받는 길이에 맞추느라 나중 변경으로 미룬 지적 사항들은 여기에 적지 않았습니다. 실행 보고서에 모두 있습니다.',
  settingNotices: {
    'follow-up': '이 리뷰는 이 변경이 만들지 않은 이 결함을 이 변경에서 고치라고 요구하지 않습니다. 아래 설정에 따라 이 결함을 나중 변경에서 고칠 목록에 올렸습니다.',
    leave: '이 리뷰는 아래 설정에 따라, 이 변경이 만들지 않은 이 결함을 이 변경에서 고치라고 요구하지 않습니다.',
  },
  settingLabel: '설정',
  originLabel: '결함이 생긴 시점',
  originByLabel: '기록한 쪽',
  originBy: { decider: 'deep-review', carried: '이전 실행의 사람' },
  originBasisLabel: '근거',
  carriedLabel: '이전 판단',
  matchLabel: '같은 결함으로 본 이유',
  addedLineNotice: '이 변경이 이 지적 사항의 줄을 추가했으므로, 결함이 생긴 시점을 확인해 주세요.',
  lateOriginNotices: {
    left: '설명 작업자가 이 리뷰를 쓴 뒤에 사람이 결함이 생긴 시점을 기록했습니다. 이제 설정에 따라 이 리뷰는 이 지적 사항을 이 변경에서 고치라고 요구하지 않습니다.',
    asked: '설명 작업자가 이 리뷰를 쓴 뒤에 사람이 결함이 생긴 시점을 기록했습니다. 이제 이 리뷰는 deep-review가 결정한 대로 이 지적 사항을 이 변경에서 고치라고 요구합니다.',
    contradicted: '설명 작업자가 이 리뷰를 쓴 뒤에 사람이 결정과 맞지 않는 결함이 생긴 시점을 기록했으므로, 이 결정은 더 이상 적용되지 않습니다. 이 풀 리퀘스트를 새로 리뷰하면 이 기록을 반영합니다.',
  },
  lateAnswerSettingNotice: '설명 작업자가 이 리뷰를 쓴 뒤에 사람이 위의 설정을 푸는 답변을 기록했습니다. 이제 이 리뷰가 요구하는 것은 그 답변을 따릅니다.',
  lateOriginLabel: '사람이 기록한 결함이 생긴 시점',
  recordedOnLabel: '기록한 시각',
  noteLabel: '메모',
  tiedOriginLabel: '함께 바뀌게 한 기록이 있는 지적 사항',

  verdictColumns: { verdict: '판정', findings: '지적 사항', major: '그중 critical 또는 major', majorRan: 'critical 또는 major 중 실행해 재현함', unverified: '그중 검증 안 됨' },
  basisColumns: { basis: '확인 방법', findings: '지적 사항' },
  noBasisValue: '기록된 확인 방법 없음',
  modelNotice: '이 리뷰의 문장은 모델이 검증 작업자의 근거와 deep-review의 결정을 바탕으로 썼으며, 그 근거는 실행 보고서에 있습니다. 검증된 것은 그 근거뿐입니다. 표와 이름 붙은 값은 deep-review 자신의 기록이며, 문장이 그와 다를 때는 표와 값이 기준입니다.',
  noExplanation: '이 실행에는 설명 작업자의 설명이 기록되지 않아, 리뷰는 기록과 다른 작업자의 원문으로 적었습니다.',
  missingLabel: '이 리뷰에 없는 설명 작업자의 답변',
  writerParts: { core: '변경의 핵심', risk: '변경의 위험', conditions: '살펴볼 이유', summary: '요약', areas: '영역', findings: '지적 사항', left: '처음에 그대로 둔 지적 사항', refuted: '반박된 후보', 'not-examined': '검토하지 않은 것' },
  answeredAfterLabel: '설명 작업자가 쓴 뒤에 답변한 것',

  lastLabels: { engine: '리뷰한 엔진', runtime: '런타임', models: '모델', run: '실행', commits: '커밋' },

  leftOutNotice: '이 리뷰에는 실행의 모든 내용이 담겨 있지 않습니다. GitHub가 받는 길이에 맞추느라 아래 조각을 뺐습니다.',
  leftOutMoreSummary: '뺀 내용을 읽을 수 있는 곳',
  leftOutMore: '실행 보고서는 이 리뷰를 실행한 사람의 컴퓨터에 있습니다. 위 명령은 그 보고서에서 지적 사항 하나를 근거와 함께 보여 주며, 결정은 그것을 기록한 작업자의 원문으로 보여 줍니다. deep-review 설명 작업자가 쓴 글 가운데 뺀 것은 그 컴퓨터에 있는 설명 작업자의 답변에 남아 있으며, 이를 보여 주는 명령은 없습니다. 다이어그램, 지적 사항의 본문, 반박된 후보의 한 줄, 처음에 그대로 둔 지적 사항의 이유가 그런 글입니다. 모든 리뷰에 똑같이 들어가는 설명을 보여 주는 명령도 없습니다.',
  leftOutLabels: {
    whole: '통째로 뺀 것',
    records: '기록된 결정을 뺀 지적 사항',
    left: '처음에 그대로 둔 지적 사항 중 적지 않은 것',
    texts: '본문을 뺀 지적 사항',
    lines: '적지 않은 지적 사항',
    commentRecords: '기록된 결정을 뺀 댓글',
    commentTexts: '사실만 남은 댓글',
  },
  wholePieces: { 'static-explanation': '모든 리뷰에 똑같이 들어가는 설명', 'risk-reasons': '위험 등급의 이유', refuted: '반박된 후보', diagrams: '다이어그램', 'minor-index': 'minor 지적 사항 목록' },
  reportCommandLabel: '지적 사항을 보여 주는 명령',
  recordLeftOut: 'GitHub가 받는 길이에 맞추느라 deep-review가 기록한 결정은 여기서 뺐습니다.',
  printCommandLabel: '이를 보여 주는 명령',
  fixTextSummary: '설명 작업자가 쓴 수정의 전문',
  textsLeftLabel: '**본문을 뺀 지적 사항.**',
  textsLeftNotice: 'GitHub가 받는 길이에 맞추느라 아래 지적 사항들의 본문은 뺐습니다. 실행 보고서가 각각을 기록한 작업자의 원문으로 보여 줍니다.',
  linesLeftNotice: 'GitHub가 받는 길이에 맞추느라 이 지적 사항들은 여기에 적지 않았습니다. 실행 보고서가 각각을 보여 줍니다.',
  coreDiagramCut: 'GitHub가 받는 길이에 맞추느라 변경의 다이어그램은 뺐습니다. 설명 작업자의 원래 답변은 실행 기록이 있는 컴퓨터에 남아 있습니다.',
  findingDiagramCut: 'GitHub가 받는 길이에 맞추느라 이 지적 사항의 다이어그램은 뺐습니다. 설명 작업자의 원래 답변은 실행 기록이 있는 컴퓨터에 남아 있습니다.',
  floorNotice: '이 리뷰의 글은 GitHub가 받는 길이에 들어가지 않아, 실행의 수, 엔지니어를 기다리는 것, 나머지를 읽을 곳만 적었습니다. 이 리뷰를 실행한 사람의 컴퓨터에 있는 실행 보고서는 아래 명령으로 각 지적 사항을 근거와 함께, 결정은 그것을 기록한 작업자의 원문으로 보여 줍니다. deep-review 설명 작업자가 쓴 글은 그 컴퓨터에 있는 설명 작업자의 답변에 남아 있으며, 이를 보여 주는 명령은 없습니다.',
  commentFactsNotice: '이 지적 사항의 본문은 GitHub가 댓글로 받는 길이에 들어가지 않습니다. 실행 보고서가 이 지적 사항을 기록한 작업자의 원문으로 보여 주며, deep-review 설명 작업자가 쓴 본문은 이 리뷰를 실행한 사람의 컴퓨터에 있는 설명 작업자의 답변에 남아 있습니다.',

  approvalLabel: '승인',
  approvalValues: { given: '승인함', 'not-given': '승인하지 않음' },
  policyLabel: '정책',
  accountLabel: '계정',
  policyMeanings: {
    clean: '`clean`: 수정하거나 질문할 지적 사항이 없고, 위험 등급과 최악의 경우가 모두 `low`이며, 변경이 저장소 설정 파일을 고치지 않을 때 deep-review가 승인합니다.',
    'minor-ok': '`minor-ok`: 수정하거나 질문할 critical 또는 major 지적 사항이 없고, 위험 등급과 최악의 경우가 모두 `medium` 이하이며, 변경이 저장소 설정 파일을 고치지 않을 때 deep-review가 승인합니다.',
    'minor-ok-any-worst-case': '`minor-ok-any-worst-case`: 수정하거나 질문할 critical 또는 major 지적 사항이 없고, 위험 등급이 `medium` 이하이며, 변경이 저장소 설정 파일을 고치지 않을 때 deep-review가 승인합니다. 위험의 최악의 경우는 승인을 막지 않습니다.',
  },
  approvalNotices: {
    code: 'deep-review의 코드가 이 리뷰의 기록과 위의 정책으로 이 승인을 했습니다. 이 승인을 위해 diff를 읽은 사람은 없습니다. GitHub에서 이 승인은 위 계정의 승인입니다.',
    person: 'deep-review의 코드가 이 리뷰의 기록과 위의 정책으로 이 승인을 했습니다. 이 승인은 `deep-review answer` 명령이 기록한 데이터를 썼으며, deep-review는 누가 그 명령을 실행했는지 알지 못합니다. GitHub에서 이 승인은 위 계정의 승인입니다.',
  },
  approvalColumns: { condition: '조건', requires: '정책의 요구', review: '이 리뷰' },
  approvalFindingsRows: { clean: '수정하거나 질문할 지적 사항', 'minor-ok': '수정하거나 질문할 critical 또는 major 지적 사항', 'minor-ok-any-worst-case': '수정하거나 질문할 critical 또는 major 지적 사항' },
  policyFileRow: '저장소 설정 파일의 수정',
  personGradeValue: '사람이 매긴 등급',
  answersUsedLabel: '조건이 쓴 답변',
  optionValues: { keeps: '코드 변경 없음', edits: '코드 수정' },
  otherAnswersLabel: '그 밖의 답변',
  notUsedLabels: { left: '결정 작업자가 그대로 두기로 한 지적 사항', minor: '정책이 따지지 않는 minor 지적 사항', assessor: 'deep-review의 등급과 최악의 경우' },
  notUsedValue: '조건에 쓰지 않음',
  noAssessorGrade: '없음, 평가가 실패함',
  policyReadAtLabel: '정책을 읽은 커밋',
  baseBranchLabel: '기준 브랜치',
  repositoryFileValues: { absent: '기준에 그런 파일이 없음', skipped: '--no-repository-config로 건너뛴 파일' },
  repositoryValueLabel: '저장소 설정 파일의 값',
  excludeDiffersLabel: '저장소 설정 파일의 다른 `scope.exclude` 패턴',
  approvalMoreSummary: '이 승인의 조건, 승인에 쓰지 않은 것, 살펴볼 이유, 검토하지 못한 부분',
  policyFileLabel: '저장소 설정 파일',
  approvalTrust: {
    code: '이 승인은 모델이 매긴 등급과 모델이 내린 결정을 쓰며, 어떤 사람도 그것을 확인하지 않았습니다.',
    person: '이 승인은 모델의 판단과 `deep-review answer` 명령이 기록한 값을 씁니다. 어떤 사람도 모델의 판단을 확인하지 않았으며, deep-review는 누가 그 명령을 실행했는지 알지 못합니다.',
  },
  notMetLabel: '충족하지 못한 조건',
  requiresNone: '정책의 요구: 없음',
  requiresLimit: '정책의 요구',
  findingsReasonLabels: { clean: '수정하거나 질문할 지적 사항', 'minor-ok': '수정하거나 질문할 critical 또는 major 지적 사항', 'minor-ok-any-worst-case': '수정하거나 질문할 critical 또는 major 지적 사항' },
  policyFileReasonLabels: { edits: '변경이 저장소 설정 파일을 고침', unnamed: '실행이 제외한 경로를 모두 밝히지 않아, 변경이 저장소 설정 파일을 고칠 수 있음' },
  approvalLeftLabel: '설정에 따라 고치라고 요구하지 않은 지적 사항',
  approvalLeftLabels: { settings: '설정', person: '이 실행에서 사람이 결함이 생긴 시점을 기록한 것', carried: '이전 실행의 기록을 반영한 것', others: '그 밖의 지적 사항' },
  leftBySettingValue: '설정에 따라 요구하지 않음',
  noLimitValue: '한도 없음',
  unconfirmedLabel: '확인하지 못한 사실',
  unconfirmedNotices: {
    one: 'deep-review가 이 사실을 확인하지 못했습니다. 이 정책은 최악의 경우에 한도를 두지 않으므로, 이 사실은 이 승인을 막지 않았습니다.',
    many: 'deep-review가 이 사실들을 확인하지 못했습니다. 이 정책은 최악의 경우에 한도를 두지 않으므로, 이 사실들은 이 승인을 막지 않았습니다.',
  },
  approvalReasonLabels: {
    'not-graded': '위험 등급 없음',
    grade: '변경의 위험',
    'worst-case': '최악의 경우',
    continued: '실행이 수정 단계로 넘어감',
    'github-refused': 'GitHub가 승인을 거부함',
    'account-unknown': '게시하는 계정의 이름을 알 수 없음',
    'own-pull-request': '게시하는 계정이 이 풀 리퀘스트를 열었음',
  },
};

/** The languages that have a table of the engine's words. */
export const pullRequestLanguages = ['en', 'ko'] as const;
export type PullRequestLanguage = (typeof pullRequestLanguages)[number];

/** The table of each language, which the test of the tables reads whole. */
export const pullRequestWordTables: Readonly<Record<PullRequestLanguage, PullRequestWords>> = { en: english, ko: korean };

/** The engine's words for a language tag, by its primary subtag, as `ko-KR` takes Korean; English for a language with no table (R20). */
export function pullRequestWords(language: string): PullRequestWords {
  const primary = language.split('-')[0]!.toLowerCase();
  return (pullRequestLanguages as readonly string[]).includes(primary) ? pullRequestWordTables[primary as PullRequestLanguage] : english;
}
