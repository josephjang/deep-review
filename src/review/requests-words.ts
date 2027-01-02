/**
 * The fixed words of a review in the form `requests` (R14, R15, TD8 of
 * the review that gives requests): one table in English and one in
 * Korean, each with the text of Table 8 of the requirements, or of Table 1
 * of the proposal of the plainer words of this form, which replaces some
 * rows. A key that a later change adds goes into the table of its proposal,
 * where a reader of Korean reads its text.
 *
 * Every entry is a string, with each value of the record in braces, which
 * `filled` puts in. So a table shows each text as a reader sees it, and
 * one test applies the rules of the language (`language-rules.ts`) to
 * every entry. A text whose English form changes with a number has 2
 * forms (`Counted`).
 *
 * A severity and a grade of the risk stay in English in each language, as
 * the values of closed lists that they are, so no table has words for them.
 *
 * The form takes 4 lists of words from `pull-request-words.ts`: the names
 * of the files that set a setting, the causes of a related repository and
 * of guidelines not read, and what each search looks for. It takes the
 * naming of a finding by its id from there too, with its own name for a
 * refuted candidate (`requestsNaming`).
 */
import type { FindingNaming } from './finding-names.ts';
import { primarySubtag } from './language-rules.ts';
import { pullRequestWords, type ApprovalSource, type LineNote } from './pull-request-words.ts';
import type { FixPass, Need } from './pull-request-view.ts';
import type { ApprovalReason, ApprovingPolicy, ChangeConditionName, FindingPlace, Severity } from './vocabulary.ts';

/** A text with one form for the number 1 and one for each other number. A Korean text has the same form for both. */
export interface Counted {
  readonly one: string;
  readonly other: string;
}

/** What a review asks about a finding (R4, R7): the needs of a finding that waits for a person, and `fix` for a fix that waits for nobody. */
export type RequestKind = Exclude<Need, 'nothing'> | 'fix';

/** How deep-review checked a finding (Table 5 of the requirements). */
export type Checked = 'not-examined' | 'reproduced' | 'confirmed-in-the-code' | 'confirmed' | 'not-confirmed';

/** What the second line of a finding says (R11): what it needs from a person, or what a person decided. */
export type NeedLine = 'answer' | 'accept-or-reject' | 'choice' | 'new-review' | 'answer-edits' | 'accepted' | 'rejected';

/** The pieces that a review too long for GitHub leaves out, as the notice at its top names them (R16). */
export type LeftPiece = 'minor-texts' | 'texts' | 'looks' | 'titles' | 'change' | 'gaps' | 'comments';

/** The fixed words of the form `requests` in one language (Table 8 of the requirements). */
export interface RequestsWords {
  readonly heading: string;
  /** The items of the conclusion, which the heading gives with commas between them (R4). */
  readonly conclusion: {
    readonly fixes: Readonly<Record<Severity, Counted>>;
    readonly questions: Counted;
    readonly noQuestion: string;
    readonly departures: Counted;
    readonly choices: Counted;
    readonly newReview: string;
    readonly nothing: string;
    readonly approved: string;
  };

  readonly approved: string;
  readonly policyMeanings: Readonly<Record<ApprovingPolicy, string>>;
  readonly approvedBy: Readonly<Record<ApprovalSource, string>>;
  readonly approvedWorstCase: Counted;
  readonly notApproved: string;
  /** The reasons of no approval, each an item of the list below `notApproved` (R5). */
  readonly notApprovedReasons: Readonly<Record<Exclude<ApprovalReason, 'policy-never' | 'findings' | 'policy-file'>, string>>;
  readonly notApprovedFindings: Readonly<Record<ApprovingPolicy, Counted>>;
  readonly notApprovedPolicyFile: Readonly<Record<'edits' | 'unnamed', string>>;

  readonly findings: Counted;
  readonly noFinding: string;
  readonly asksFixes: string;
  readonly asksQuestions: string;
  readonly asksNewReviews: string;
  readonly asksNothing: string;
  /** The count of one severity, an item of the fixes of the shortest form. */
  readonly severityCount: string;
  readonly noMajor: string;
  readonly leftBySetting: Counted;
  /** The line of a setting of the minor findings with the value `counted`, by what the findings ask at the post. */
  readonly countedOut: Readonly<Record<'fix' | 'question', Counted>>;

  readonly changeLabel: string;

  readonly requestsHeading: string;
  /** The line above the requests of one kind, by their number, and the line of each of them (R7). */
  readonly requests: Readonly<Record<RequestKind, Counted>>;
  readonly request: string;
  /** The lines of the requests in the shortest form: a count for each kind. */
  readonly requestCounts: Readonly<Record<RequestKind, string>>;
  readonly minorFixes: Counted;
  readonly minorFixesPlace: Readonly<Record<FindingPlace, Counted>>;
  /** The places of the minor fixes when they have more than one: an item for each place, and the text between 2 items. A period ends the last item. */
  readonly minorFixesPlaces: Readonly<Record<FindingPlace, string>>;
  readonly minorFixesPlacesBetween: string;
  readonly bodyPlace: string;
  /** What a reader must know of the fixes in a run that continued into its fix pass before the post. */
  readonly fixesStarted: string;

  readonly looksHeading: string;
  readonly conditions: Readonly<Record<ChangeConditionName, string>>;
  readonly grade: string;
  readonly gradeWorstCase: Counted;
  readonly gradeOfPerson: string;
  readonly gradeOfPersonOnly: string;
  readonly noGrade: string;
  readonly acceptedByTheChange: string;

  readonly gapsHeading: string;
  readonly gapExcluded: Counted;
  readonly noChecks: Readonly<Record<FixPass, string>>;
  readonly unconfirmedRisk: string;
  readonly gapAngle: string;
  readonly gapUnverified: Counted;
  readonly gapMergedUnverified: Counted;
  readonly gapOthers: Counted;
  readonly gapOversized: Counted;
  readonly gapWorkers: Counted;
  readonly gapAssessment: string;
  readonly gapRelated: Counted;
  readonly gapRelatedFailure: string;
  readonly gapContext: string;
  /** The searches that reached their limit of candidates, and a sentence with what some of them look for, which repeats until each is named (R4 of a search at its limit). */
  readonly gapCandidateLimit: Counted;
  readonly gapCandidateLimitNames: string;
  /** The lines of the gaps in the shortest form: a count for each kind that has a name, a path or a pattern in the full form. */
  readonly gapCounts: Readonly<Record<'excluded' | 'oversized' | 'unverified' | 'others' | 'angles' | 'related' | 'contexts' | 'searches', string>>;

  readonly relatedTrees: Counted;
  readonly relatedNotes: Readonly<Record<'local' | 'unconfirmed' | 'public' | 'internal' | 'other-owner' | 'under-review', string>>;

  /** The name of a finding in its first line, in bold, with its title or, when the title is absent, without it. The severity and `checked` follow in parentheses. */
  readonly findingTitle: string;
  readonly findingName: string;
  readonly checked: Readonly<Record<Checked, string>>;
  /** What is open of a finding that is confirmed in part, by how many of its candidates are not confirmed, and by how many no verifier examined. No form for several gives a number, since 2 candidates can leave one fact open (R5 of the unconfirmed part of a merged finding). */
  readonly partNotConfirmed: Counted;
  readonly partNotExamined: Counted;
  readonly needs: Readonly<Record<NeedLine, string>>;
  readonly choiceLabel: string;
  readonly requestLabel: string;
  readonly requestOfAnswer: string;
  readonly requestOfRejection: string;
  readonly unconfirmedLabel: string;
  readonly ruleLabel: string;
  readonly questionLabel: string;
  readonly optionLabel: string;
  readonly recommendationLabel: string;
  readonly optionTexts: Readonly<Record<'means' | 'cost' | 'rule', string>>;
  readonly optionMarks: Readonly<Record<'recommended' | 'stands' | 'chosen' | 'edits' | 'keeps', string>>;
  readonly recordedLabel: string;
  readonly unexplainedLabel: string;
  /** The name of a candidate that a verifier refuted, in place of its id in a worker's text, with no article: Table 7 has no `refuted`, and the form has no list of these candidates. */
  readonly ruledOut: Counted;
  readonly lineNotes: Readonly<Record<LineNote, string>>;
  readonly codePlace: string;
  /** The label of the last text of a finding, for one with a thread and for one in the body, which its condition follows. */
  readonly complete: Readonly<Record<'thread' | 'body', string>>;
  /** The conditions that code writes: for a question and an open fix against a rule, which says where the answer goes, after an answer, and after a rejected fix. */
  readonly completeWhen: Readonly<Record<'answer-edits' | 'rejected', string>> & { readonly answer: Readonly<Record<'thread' | 'body', string>> };
  readonly alsoRemoves: string;
  readonly bodyFindingsHeading: string;
  readonly minorListTitle: string;
  readonly commentTooLong: string;

  readonly tooLong: string;
  readonly leftPieces: Readonly<Record<LeftPiece, Counted>>;

  readonly lastLine: string;
}

/** A text that has one form for each number. */
const same = (text: string): Counted => ({ one: text, other: text });

const english: RequestsWords = {
  heading: '## deep-review: {conclusion}',
  conclusion: {
    fixes: {
      critical: { one: '{n} critical fix', other: '{n} critical fixes' },
      major: { one: '{n} major fix', other: '{n} major fixes' },
      minor: { one: '{n} minor fix', other: '{n} minor fixes' },
    },
    questions: { one: '{n} open question', other: '{n} open questions' },
    noQuestion: 'no open question',
    departures: { one: '{n} fix to accept or reject', other: '{n} fixes to accept or reject' },
    choices: { one: '{n} choice to settle', other: '{n} choices to settle' },
    newReview: 'new review necessary',
    nothing: 'no request',
    approved: 'approved',
  },

  approved: 'deep-review approved this change with the policy `{policy}`. The policy comes from {file}. On GitHub, this is the approval of the account `{login}`.',
  policyMeanings: {
    clean: 'The policy requires that no finding needs a fix or an answer. It requires a low risk grade and a low worst case. It requires that the change does not edit the settings file of the repository.',
    'minor-ok': 'The policy requires that no critical or major finding needs a fix or an answer. It requires a risk grade and a worst case of medium or low. It requires that the change does not edit the settings file of the repository.',
    'minor-ok-any-worst-case': 'The policy requires that no critical or major finding needs a fix or an answer. It requires a risk grade of medium or low, and it has no limit for the worst case. It requires that the change does not edit the settings file of the repository.',
  },
  approvedBy: {
    code: 'Code of deep-review gave this approval from the record of the run. No person read the diff for this approval. A model gave the grade and the decisions, and no person checked them.',
    person: 'Code of deep-review gave this approval from the record of the run. It also used data that the command `deep-review answer` recorded, and deep-review does not know who ran that command. No person checked the judgments of the model.',
  },
  approvedWorstCase: {
    one: 'deep-review did not confirm {n} fact, and the worst case of the risk is {grade}. This did not prevent the approval, because the policy has no limit for the worst case.',
    other: 'deep-review did not confirm {n} facts, and the worst case of the risk is {grade}. This did not prevent the approval, because the policy has no limit for the worst case.',
  },
  notApproved: 'deep-review does not approve this change with the policy `{policy}`. The list below gives the reasons.',
  notApprovedReasons: {
    'not-graded': 'the change has no risk grade',
    grade: 'the risk grade is {grade}',
    'worst-case': 'the worst case is {grade}',
    continued: 'deep-review started to make the fixes',
    'github-refused': 'GitHub refused the approval',
    'account-unknown': 'deep-review does not know the name of the account that posts',
    'own-pull-request': 'the account that posts opened this pull request',
  },
  notApprovedFindings: {
    clean: { one: '{n} finding needs a fix or an answer', other: '{n} findings need a fix or an answer' },
    'minor-ok': { one: '{n} critical or major finding needs a fix or an answer', other: '{n} critical or major findings need a fix or an answer' },
    'minor-ok-any-worst-case': { one: '{n} critical or major finding needs a fix or an answer', other: '{n} critical or major findings need a fix or an answer' },
  },
  notApprovedPolicyFile: {
    edits: 'the change edits the settings file of the repository',
    unnamed: 'the review left out files with no record of their names, so deep-review does not know if the change edits the settings file',
  },

  findings: { one: 'deep-review has {n} finding for this change.', other: 'deep-review has {n} findings for this change.' },
  noFinding: 'deep-review has no finding for this change.',
  asksFixes: 'It asks for a fix of {n} of them.',
  asksQuestions: 'It asks a question about {n} of them.',
  asksNewReviews: 'A new review is necessary for {n} of them.',
  asksNothing: 'It asks nothing about {n} of them.',
  severityCount: '{n} {severity}',
  noMajor: 'No critical or major finding needs a fix or an answer.',
  leftBySetting: {
    one: 'The setting `{name}` has the value `{value}`. Thus the review does not ask about {n} finding.',
    other: 'The setting `{name}` has the value `{value}`. Thus the review does not ask about {n} findings.',
  },
  countedOut: {
    fix: {
      one: 'The setting `{name}` has the value `counted`. Thus this review gives no text of {n} minor fix.',
      other: 'The setting `{name}` has the value `counted`. Thus this review gives no text of {n} minor fixes.',
    },
    question: {
      one: 'The setting `{name}` has the value `counted`. Thus this review gives no text of {n} minor question.',
      other: 'The setting `{name}` has the value `counted`. Thus this review gives no text of {n} minor questions.',
    },
  },

  changeLabel: 'What this review understands of the change.',

  requestsHeading: 'To do',
  requests: {
    answer: { one: 'Answer this question:', other: 'Answer these questions:' },
    'accept-or-reject': { one: 'Accept or reject this fix:', other: 'Accept or reject these fixes:' },
    choice: { one: 'Make this choice:', other: 'Make these choices:' },
    'new-review': { one: 'Start a new review for this finding:', other: 'Start a new review for these findings:' },
    fix: { one: 'Make this fix:', other: 'Make these fixes:' },
  },
  request: 'Finding {n} ({severity}): {title} ({place})',
  requestCounts: {
    answer: 'Questions to answer: {n}.',
    'accept-or-reject': 'Fixes to accept or reject: {n}.',
    choice: 'Choices to make: {n}.',
    'new-review': 'Findings that need a new review: {n}.',
    fix: 'Fixes to make: {severities}.',
  },
  minorFixes: { one: 'Make the {n} minor fix.', other: 'Make the {n} minor fixes.' },
  minorFixesPlace: {
    line: { one: 'It has a comment on its line.', other: 'Each has a comment on its line.' },
    'minor-list': { one: 'The list at the end of this review has it.', other: 'The list at the end of this review has them.' },
    body: { one: 'The part "Findings with no line comment" has it.', other: 'The part "Findings with no line comment" has them.' },
    'not-in-the-review': { one: 'This review gives no text of it.', other: 'This review gives no text of them.' },
  },
  minorFixesPlaces: {
    line: 'Comments on lines: {n}',
    'minor-list': 'List at the end: {n}',
    body: '"Findings with no line comment": {n}',
    'not-in-the-review': 'No text in this review: {n}',
  },
  minorFixesPlacesBetween: '. ',
  bodyPlace: 'below',
  fixesStarted: 'deep-review started to make the fixes in the clone of the person who ran the review. This review does not say which fixes are complete. A fix reaches this branch when that person pushes it.',

  looksHeading: 'Where an engineer must look',
  conditions: {
    'public-interface': 'The change alters a public interface.',
    'wide-effect': 'The change has an effect on many files.',
  },
  grade: 'Risk grade of the change: {grade}.',
  gradeWorstCase: {
    one: 'Risk grade of the change: {grade}. The worst case is {worst}, because deep-review did not confirm {n} fact.',
    other: 'Risk grade of the change: {grade}. The worst case is {worst}, because deep-review did not confirm {n} facts.',
  },
  gradeOfPerson: 'Risk grade of the change: {grade}. An engineer recorded this grade. The grade of deep-review is {own}.',
  gradeOfPersonOnly: 'Risk grade of the change: {grade}. An engineer recorded this grade. deep-review did not grade the risk.',
  noGrade: 'deep-review did not grade the risk of this change.',
  acceptedByTheChange: 'deep-review asks for no fix of finding {n} ({severity}), because the change says that it accepts this result.',

  gapsHeading: 'What this review did not examine',
  gapExcluded: {
    one: '{n} changed file that the setting `scope.exclude` leaves out: {patterns}.',
    other: '{n} changed files that the setting `scope.exclude` leaves out: {patterns}.',
  },
  noChecks: {
    'to-come': 'deep-review ran no check of the repository, such as a test or a build.',
    continued: 'This review has no result of a check of the repository, such as a test or a build.',
  },
  unconfirmedRisk: 'Not confirmed:',
  gapAngle: 'One part of the review did not run: `{name}`.',
  gapUnverified: {
    one: 'deep-review did not examine the evidence of this finding: {numbers}.',
    other: 'deep-review did not examine the evidence of these findings: {numbers}.',
  },
  gapMergedUnverified: {
    one: 'deep-review did not examine one part of the evidence of this finding: {numbers}.',
    other: 'deep-review did not examine one part of the evidence of these findings: {numbers}.',
  },
  gapOthers: { one: 'deep-review did not examine {n} other possible defect.', other: 'deep-review did not examine {n} other possible defects.' },
  gapOversized: { one: '{n} file was too large to read: {paths}.', other: '{n} files were too large to read: {paths}.' },
  gapWorkers: { one: 'A stop ended {n} step of this review.', other: 'A stop ended {n} steps of this review.' },
  gapAssessment: 'deep-review did not judge if the change alters a public interface or has an effect on many files.',
  gapRelated: {
    one: 'deep-review did not read this related repository: {names}. Cause: {causes}.',
    other: 'deep-review did not read these related repositories: {names}. Cause: {causes}.',
  },
  gapRelatedFailure: 'deep-review did not find which repositories relate to this change, so it read none.',
  gapContext: 'deep-review selected the related repositories without the guidelines of {name}. Cause: {cause}.',
  gapCandidateLimit: {
    one: 'The search for this kind of problem reached its limit of {limit} possible defects.',
    other: 'The search for each of these kinds of problem reached its limit of {limit} possible defects.',
  },
  gapCandidateLimitNames: 'There can be more: {names}.',
  gapCounts: {
    excluded: 'Changed files that `scope.exclude` leaves out: {n}.',
    oversized: 'Files too large to read: {n}.',
    unverified: 'Findings with evidence not examined: {n}.',
    others: 'Other possible defects not examined: {n}.',
    angles: 'Parts of the review that did not run: {n}.',
    related: 'Related repositories not read: {n}.',
    contexts: 'Repositories with guidelines not read: {n}.',
    searches: 'Kinds of problem for which the search reached its limit of possible defects, so there can be more: {n}.',
  },

  relatedTrees: { one: 'This review also read this repository: {list}.', other: 'This review also read these repositories: {list}.' },
  relatedNotes: {
    local: 'the commit comes from a local clone',
    unconfirmed: 'deep-review did not confirm the commit',
    public: 'the settings permit its owner, and GitHub says that it is `public`',
    internal: 'the settings permit its owner, and GitHub says that it is `internal` and that this repository is `{visibility}`',
    'other-owner': 'deep-review did not confirm that the 2 owners are in one enterprise',
    'under-review': 'it is the repository of this pull request',
  },

  findingTitle: 'Finding {n}: {title}',
  findingName: 'Finding {n}',
  checked: {
    'not-examined': 'not examined',
    reproduced: 'reproduced',
    'confirmed-in-the-code': 'confirmed in the code',
    confirmed: 'confirmed',
    'not-confirmed': 'not confirmed',
  },
  partNotConfirmed: { one: 'one part not confirmed', other: 'some parts not confirmed' },
  partNotExamined: { one: 'deep-review did not examine one part of this finding.', other: 'deep-review did not examine some parts of this finding.' },
  needs: {
    answer: 'This question waits for an answer.',
    'accept-or-reject': 'This fix goes against a written rule. An engineer accepts it or rejects it.',
    choice: 'The author of the change must make the choice below before the fix.',
    'new-review': 'This finding needs a new review of the pull request.',
    'answer-edits': 'An engineer answered this question. The answer asks for a fix.',
    accepted: 'This fix goes against a written rule. An engineer accepted it.',
    rejected: 'An engineer rejected a fix that goes against a written rule. The fix must follow the rule.',
  },
  choiceLabel: 'Choice.',
  requestLabel: 'Request.',
  requestOfAnswer: 'Make the change of option {n}: {text}',
  requestOfRejection: 'Make a fix that follows this rule: {rule}',
  unconfirmedLabel: 'Not confirmed.',
  ruleLabel: 'Rule.',
  questionLabel: 'Question.',
  optionLabel: 'Option {n}.',
  recommendationLabel: 'Recommendation.',
  optionTexts: { means: 'What it means.', cost: 'What it costs.', rule: 'The rule from then on.' },
  optionMarks: { recommended: 'recommended', stands: 'applies until an answer', chosen: 'chosen by an engineer', edits: 'edits the code', keeps: 'keeps the code' },
  recordedLabel: 'Recorded during the review:',
  unexplainedLabel: 'deep-review cannot explain this from the code:',
  ruledOut: { one: 'ruled-out possible defect', other: 'ruled-out possible defects' },
  lineNotes: {
    'line-not-changed': 'This pull request does not change this line.',
    'file-not-changed': 'This pull request does not change this file.',
    'no-patch': 'GitHub shows no diff of this file.',
    'no-place': 'This finding has no place in the repository.',
  },
  codePlace: 'Code: {place}.',
  complete: { thread: 'Close this thread when', body: 'This finding is complete when' },
  completeWhen: {
    answer: { thread: 'the answer is in this thread.', body: 'the answer is in a comment on this pull request.' },
    'answer-edits': 'the branch has the change of option {n}.',
    rejected: 'the branch has a fix that follows the rule.',
  },
  alsoRemoves: 'This fix also removes finding {n} ({severity}).',
  bodyFindingsHeading: 'Findings with no line comment',
  minorListTitle: 'Minor findings: {n}',
  commentTooLong: 'The text of this finding is too long for GitHub.',

  tooLong: 'This review is too long for GitHub. The list below gives the texts that are not in it.',
  leftPieces: {
    'minor-texts': { one: 'the text of {n} minor finding', other: 'the texts of {n} minor findings' },
    texts: { one: 'the text of {n} finding with no line comment', other: 'the texts of {n} findings with no line comment' },
    looks: same('the places to look'),
    titles: same('the titles of the requests'),
    change: same('the text of the change'),
    gaps: same('the names and the facts of what this review did not examine'),
    comments: { one: 'some texts of {n} comment', other: 'some texts of {n} comments' },
  },

  lastLine: 'Run `{run}`. Commits: {range}. deep-review {version}.',
};

const korean: RequestsWords = {
  heading: '## deep-review: {conclusion}',
  conclusion: {
    fixes: { critical: same('critical 수정 {n}건'), major: same('major 수정 {n}건'), minor: same('minor 수정 {n}건') },
    questions: same('미답변 질문 {n}건'),
    noQuestion: '미답변 질문 없음',
    departures: same('수락하거나 거부할 수정 {n}건'),
    choices: same('정할 선택 {n}건'),
    newReview: '새 리뷰 필요',
    nothing: '요청 없음',
    approved: '승인함',
  },

  approved: 'deep-review가 정책 `{policy}`에 따라 이 변경을 승인했습니다. 정책을 설정한 곳은 {file}입니다. GitHub에서 이 승인은 계정 `{login}`의 승인입니다.',
  policyMeanings: {
    clean: '이 정책으로 승인하려면 수정이나 답변이 필요한 지적 사항이 없어야 합니다. 위험 등급과 최악의 경우가 모두 low여야 합니다. 변경이 저장소의 설정 파일을 고치지 않아야 합니다.',
    'minor-ok': '이 정책으로 승인하려면 수정이나 답변이 필요한 critical이나 major 지적 사항이 없어야 합니다. 위험 등급과 최악의 경우가 모두 medium 이하여야 합니다. 변경이 저장소의 설정 파일을 고치지 않아야 합니다.',
    'minor-ok-any-worst-case': '이 정책으로 승인하려면 수정이나 답변이 필요한 critical이나 major 지적 사항이 없어야 합니다. 위험 등급이 medium 이하여야 하며, 최악의 경우에는 한도가 없습니다. 변경이 저장소의 설정 파일을 고치지 않아야 합니다.',
  },
  approvedBy: {
    code: 'deep-review의 코드가 실행 기록에 따라 승인했습니다. 이 승인을 위해 diff를 읽은 사람은 없습니다. 등급과 결정은 모델이 정했고, 사람이 확인하지 않았습니다.',
    person: 'deep-review의 코드가 실행 기록에 따라 승인했습니다. `deep-review answer` 명령이 기록한 데이터도 사용했으며, 그 명령을 누가 실행했는지는 deep-review가 알지 못합니다. 모델의 판단은 사람이 확인하지 않았습니다.',
  },
  approvedWorstCase: same('deep-review가 확인하지 못한 사실이 {n}건 있고, 위험의 최악의 경우는 {grade}입니다. 이 정책은 최악의 경우에 한도를 두지 않으므로, 이 점이 승인을 막지 않았습니다.'),
  notApproved: 'deep-review는 정책 `{policy}`에 따라 이 변경을 승인하지 않습니다. 이유는 아래 목록에 있습니다.',
  notApprovedReasons: {
    'not-graded': '위험 등급이 없음',
    grade: '위험 등급이 {grade}임',
    'worst-case': '최악의 경우가 {grade}임',
    continued: 'deep-review가 수정을 시작함',
    'github-refused': 'GitHub가 승인을 거부함',
    'account-unknown': '리뷰를 게시하는 계정의 이름을 알 수 없음',
    'own-pull-request': '리뷰를 게시하는 계정이 이 PR을 열었음',
  },
  notApprovedFindings: {
    clean: same('수정이나 답변이 필요한 지적 사항이 {n}건 있음'),
    'minor-ok': same('수정이나 답변이 필요한 critical이나 major 지적 사항이 {n}건 있음'),
    'minor-ok-any-worst-case': same('수정이나 답변이 필요한 critical이나 major 지적 사항이 {n}건 있음'),
  },
  notApprovedPolicyFile: {
    edits: '변경이 저장소의 설정 파일을 고침',
    unnamed: '제외한 파일 가운데 이름이 기록되지 않은 파일이 있어서, 변경이 저장소의 설정 파일을 고치는지 알 수 없음',
  },

  findings: same('deep-review는 이 변경에서 지적 사항 {n}건을 찾았습니다.'),
  noFinding: 'deep-review는 이 변경에서 지적 사항을 찾지 못했습니다.',
  asksFixes: '그중 {n}건에 수정을 요청합니다.',
  asksQuestions: '그중 {n}건은 질문입니다.',
  asksNewReviews: '그중 {n}건은 새 리뷰가 필요합니다.',
  asksNothing: '그중 {n}건에는 아무것도 요청하지 않습니다.',
  severityCount: '{severity} {n}건',
  noMajor: 'critical이나 major 지적 사항 가운데 수정이나 답변이 필요한 것은 없습니다.',
  leftBySetting: same('설정 `{name}`의 값이 `{value}`입니다. 그래서 지적 사항 {n}건에는 수정이나 답변을 요청하지 않습니다.'),
  countedOut: {
    fix: same('설정 `{name}`의 값이 `counted`입니다. 그래서 이 리뷰는 minor 수정 {n}건의 내용을 보여 주지 않습니다.'),
    question: same('설정 `{name}`의 값이 `counted`입니다. 그래서 이 리뷰는 minor 질문 {n}건의 내용을 보여 주지 않습니다.'),
  },

  changeLabel: '이 리뷰가 이해한 변경.',

  requestsHeading: '엔지니어가 할 일',
  requests: {
    answer: same('다음 질문에 답변합니다.'),
    'accept-or-reject': same('다음 수정을 수락하거나 거부합니다.'),
    choice: same('다음 선택을 정합니다.'),
    'new-review': same('다음 지적 사항 때문에 새 리뷰를 실행합니다.'),
    fix: same('다음 문제를 수정합니다.'),
  },
  request: '지적 사항 {n}({severity}): {title} ({place})',
  requestCounts: {
    answer: '답변할 질문: {n}건.',
    'accept-or-reject': '수락하거나 거부할 수정: {n}건.',
    choice: '정할 선택: {n}건.',
    'new-review': '새 리뷰가 필요한 지적 사항: {n}건.',
    fix: '반영할 수정: {severities}.',
  },
  minorFixes: same('minor 수정 {n}건을 반영합니다.'),
  minorFixesPlace: {
    line: same('각각 해당 줄에 코멘트가 있습니다.'),
    'minor-list': same('이 리뷰 끝의 목록에 있습니다.'),
    body: same('"줄 코멘트가 없는 지적 사항"에 있습니다.'),
    'not-in-the-review': same('이 리뷰는 그 내용을 보여 주지 않습니다.'),
  },
  minorFixesPlaces: {
    line: '줄 코멘트 {n}건',
    'minor-list': '끝의 목록 {n}건',
    body: '"줄 코멘트가 없는 지적 사항" {n}건',
    'not-in-the-review': '이 리뷰에 내용이 없는 것 {n}건',
  },
  minorFixesPlacesBetween: ', ',
  bodyPlace: '아래',
  fixesStarted: 'deep-review가 리뷰를 실행한 사람의 클론에서 수정을 시작했습니다. 이 리뷰는 어떤 수정이 끝났는지 알려 주지 않습니다. 그 사람이 푸시하면 수정이 이 브랜치에 반영됩니다.',

  looksHeading: '엔지니어가 살펴볼 곳',
  conditions: {
    'public-interface': '변경이 공개 인터페이스를 바꿉니다.',
    'wide-effect': '변경이 많은 파일에 영향을 줍니다.',
  },
  grade: '변경의 위험 등급: {grade}.',
  gradeWorstCase: same('변경의 위험 등급: {grade}. 확인하지 못한 사실이 {n}건 있어서 최악의 경우는 {worst}입니다.'),
  gradeOfPerson: '변경의 위험 등급: {grade}. 엔지니어가 기록한 등급입니다. deep-review가 매긴 등급은 {own}입니다.',
  gradeOfPersonOnly: '변경의 위험 등급: {grade}. 엔지니어가 기록한 등급입니다. deep-review는 위험을 평가하지 않았습니다.',
  noGrade: 'deep-review는 이 변경의 위험을 평가하지 않았습니다.',
  acceptedByTheChange: 'deep-review는 지적 사항 {n}({severity})에 수정을 요청하지 않습니다. 변경이 이 결과를 받아들인다고 적고 있기 때문입니다.',

  gapsHeading: '이 리뷰가 검토하지 않은 것',
  gapExcluded: same('설정 `scope.exclude`가 제외한 변경 파일 {n}개: {patterns}.'),
  noChecks: {
    'to-come': 'deep-review는 테스트나 빌드 같은 저장소의 검사를 실행하지 않았습니다.',
    continued: '이 리뷰에는 테스트나 빌드 같은 저장소 검사의 결과가 없습니다.',
  },
  unconfirmedRisk: '미확인:',
  gapAngle: '리뷰의 한 부분을 실행하지 않았습니다: `{name}`.',
  gapUnverified: same('다음 지적 사항의 근거를 검토하지 않았습니다: {numbers}.'),
  gapMergedUnverified: same('다음 지적 사항의 근거 가운데 일부를 검토하지 않았습니다: {numbers}.'),
  gapOthers: same('결함일 수 있는 다른 {n}건을 검토하지 않았습니다.'),
  gapOversized: same('너무 커서 읽지 못한 파일 {n}개: {paths}.'),
  gapWorkers: same('중단 때문에 끝나지 못한 리뷰 작업이 {n}건 있습니다.'),
  gapAssessment: '변경이 공개 인터페이스를 바꾸는지, 많은 파일에 영향을 주는지 판단하지 않았습니다.',
  gapRelated: same('읽지 않은 관련 저장소가 있습니다: {names}. 원인: {causes}.'),
  gapRelatedFailure: '이 변경과 관련된 저장소를 찾지 못해서, 관련 저장소를 읽지 않았습니다.',
  gapContext: '관련 저장소를 고를 때 {name}의 지침을 사용하지 못했습니다. 원인: {cause}.',
  gapCandidateLimit: {
    one: '다음 종류의 문제를 찾는 탐색은 결함 후보를 한도인 {limit}건까지 찾았습니다.',
    other: '다음 종류의 문제를 찾는 탐색은 각각 결함 후보를 한도인 {limit}건까지 찾았습니다.',
  },
  gapCandidateLimitNames: '문제가 더 있을 수 있습니다: {names}.',
  gapCounts: {
    excluded: '`scope.exclude`가 제외한 변경 파일: {n}개.',
    oversized: '너무 커서 읽지 못한 파일: {n}개.',
    unverified: '근거를 검토하지 않은 지적 사항: {n}건.',
    others: '검토하지 않은 다른 결함 후보: {n}건.',
    angles: '실행하지 않은 리뷰 부분: {n}건.',
    related: '읽지 않은 관련 저장소: {n}개.',
    contexts: '지침을 읽지 못한 저장소: {n}개.',
    searches: '탐색이 결함 후보 한도에 도달해서 더 있을 수 있는 문제의 종류: {n}개.',
  },

  relatedTrees: same('이 리뷰는 다음 저장소도 읽었습니다: {list}.'),
  relatedNotes: {
    local: '로컬 클론에서 가져온 커밋',
    unconfirmed: '확인하지 않은 커밋',
    public: '설정이 이 저장소의 소유자를 허용하고, GitHub에 따르면 이 저장소는 `public`임',
    internal: '설정이 이 저장소의 소유자를 허용하고, GitHub에 따르면 이 저장소는 `internal`, 이 PR의 저장소는 `{visibility}`임',
    'other-owner': '두 소유자가 같은 엔터프라이즈에 있는지 확인하지 못함',
    'under-review': '이 PR의 저장소',
  },

  findingTitle: '지적 사항 {n}: {title}',
  findingName: '지적 사항 {n}',
  checked: {
    'not-examined': '미검토',
    reproduced: '재현함',
    'confirmed-in-the-code': '코드에서 확인함',
    confirmed: '확인함',
    'not-confirmed': '미확인',
  },
  partNotConfirmed: same('일부 미확인'),
  partNotExamined: same('이 지적 사항의 일부를 검토하지 않았습니다.'),
  needs: {
    answer: '미답변 질문입니다.',
    'accept-or-reject': '이 수정은 적힌 규칙과 다릅니다. 엔지니어가 수락하거나 거부합니다.',
    choice: '수정하기 전에 변경의 작성자가 아래의 선택을 정해야 합니다.',
    'new-review': '이 지적 사항 때문에 PR을 새로 리뷰해야 합니다.',
    'answer-edits': '엔지니어가 이 질문에 답변했습니다. 답변에 따라 코드를 수정해야 합니다.',
    accepted: '이 수정은 적힌 규칙과 다릅니다. 엔지니어가 이 수정을 수락했습니다.',
    rejected: '엔지니어가 적힌 규칙과 다른 수정을 거부했습니다. 규칙에 맞게 수정해야 합니다.',
  },
  choiceLabel: '선택.',
  requestLabel: '요청.',
  requestOfAnswer: '선택지 {n}대로 수정합니다: {text}',
  requestOfRejection: '다음 규칙에 맞게 수정합니다: {rule}',
  unconfirmedLabel: '미확인.',
  ruleLabel: '적힌 규칙.',
  questionLabel: '질문.',
  optionLabel: '선택지 {n}.',
  recommendationLabel: '권장 이유.',
  optionTexts: { means: '의미.', cost: '비용.', rule: '이후 규칙.' },
  optionMarks: { recommended: '권장', stands: '미답변 시 적용', chosen: '엔지니어가 선택함', edits: '코드 수정', keeps: '코드 변경 없음' },
  recordedLabel: '리뷰 중에 기록한 내용:',
  unexplainedLabel: 'deep-review가 코드에서 설명하지 못한 내용:',
  ruledOut: same('deep-review가 결함이 아니라고 판단한 후보'),
  lineNotes: {
    'line-not-changed': '이 PR이 바꾸지 않은 줄입니다.',
    'file-not-changed': '이 PR이 바꾸지 않은 파일입니다.',
    'no-patch': 'GitHub가 이 파일의 diff를 보여 주지 않습니다.',
    'no-place': '저장소에 해당하는 위치가 없습니다.',
  },
  codePlace: '코드: {place}.',
  complete: { thread: '이 스레드를 닫는 조건:', body: '이 지적 사항의 완료 조건:' },
  completeWhen: {
    answer: { thread: '답변이 이 스레드에 있습니다.', body: '답변이 이 PR의 코멘트에 있습니다.' },
    'answer-edits': '선택지 {n}의 수정이 브랜치에 있습니다.',
    rejected: '규칙에 맞는 수정이 브랜치에 있습니다.',
  },
  alsoRemoves: '이 수정으로 지적 사항 {n}({severity})도 없어집니다.',
  bodyFindingsHeading: '줄 코멘트가 없는 지적 사항',
  minorListTitle: 'minor 지적 사항: {n}건',
  commentTooLong: '이 지적 사항의 내용이 GitHub의 길이 제한을 넘습니다.',

  tooLong: '리뷰가 GitHub의 길이 제한을 넘습니다. 이 리뷰에 없는 내용은 아래 목록에 있습니다.',
  leftPieces: {
    'minor-texts': same('minor 지적 사항 {n}건의 내용'),
    texts: same('줄 코멘트가 없는 지적 사항 {n}건의 내용'),
    looks: same('살펴볼 곳'),
    titles: same('요청의 제목'),
    change: same('변경에 대한 설명'),
    gaps: same('이 리뷰가 검토하지 않은 것의 이름과 사실'),
    comments: same('코멘트 {n}건의 일부 내용'),
  },

  lastLine: '실행 `{run}`. 커밋: {range}. deep-review {version}.',
};

/** The table of each language of the form, which the tests of the tables read whole. */
export const requestsWordTables = { en: english, ko: korean } as const satisfies Readonly<Record<string, RequestsWords>>;

/** The language of the tables for a language tag, by its primary subtag; English for a language with no table. */
function tableLanguage(language: string): keyof typeof requestsWordTables {
  const primary = primarySubtag(language);
  return Object.hasOwn(requestsWordTables, primary) ? primary as keyof typeof requestsWordTables : 'en';
}

/** The fixed words of the form `requests` for a language tag. */
export const requestsWords = (language: string): RequestsWords => requestsWordTables[tableLanguage(language)];

/**
 * The word for `refuted` that a writer put before an id, as in `the
 * refuted DESIGN-1` or `the refuted candidate DESIGN-1`, which the name of
 * this form takes in. In English only after a word that determines the
 * noun and cannot be the subject of a verb, since `the check refuted
 * DESIGN-1`, `the check that refuted DESIGN-1` and `this refuted DESIGN-1`
 * have a verb there, which must stay.
 */
const refutedBefore = {
  en: /(?<=\b(?:the|a|an|its|our|their|every|no)\s+)refuted\s+(?=(?:(?:candidate|finding)\s+)?$)/i,
  ko: /(?<!\p{Script=Hangul})반박된\s*(?=(?:(?:후보|지적\s*사항)\s*)?$)/u,
} as const satisfies Readonly<Record<keyof typeof requestsWordTables, RegExp>>;

/** The name of a refuted candidate as the form `report` writes it, without its article. */
const reportName = { en: /(?:refuted )?candidate(s?)$/i, ko: /(?:반박된 )?후보()$/ } as const satisfies typeof refutedBefore;

/**
 * How the form names a finding by its id in a worker's text: as the form
 * `report` does, with `ruledOut` for a refuted candidate. The rules for
 * the article, and for a noun written before or after the id, are those of
 * the form `report`.
 */
export function requestsNaming(language: string): FindingNaming {
  const key = tableLanguage(language);
  const { naming } = pullRequestWords(language);
  const { ruledOut } = requestsWordTables[key];
  return {
    ...naming,
    refuted: (before, after) => {
      const said = refutedBefore[key].exec(before);
      const unsaid = said === null ? before : before.slice(0, said.index) + before.slice(said.index + said[0].length);
      const given = naming.refuted(unsaid, after);
      return { ...given, name: given.name.replace(reportName[key], (_, plural: string) => (plural === '' ? ruledOut.one : ruledOut.other)), before: given.before + (said?.[0].length ?? 0) };
    },
  };
}

/** `text` with each name in braces replaced by its value, once, so a value that has braces of its own stays as it is. A name with no value is a defect of the form. */
export function filled(text: string, values: Readonly<Record<string, string>>): string {
  return text.replace(/\{(\w+)\}/g, (_, name: string) => {
    const value = values[name];
    if (value === undefined) throw new Error(`The fixed text ${JSON.stringify(text)} has no value for ${name}`);
    return value;
  });
}

/** The form of `text` for the number `n`, with `n` and the other `values` put in. */
export const countedText = (text: Counted, n: number, values: Readonly<Record<string, string>> = {}): string => filled(n === 1 ? text.one : text.other, { n: String(n), ...values });
