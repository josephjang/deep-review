/**
 * The form `requests` of the review that `deep-review publish` posts (R3
 * to R16, TD8 of the review that gives requests): what a reader of the
 * pull request must do or decide, in short texts, and the count of each
 * other finding. The form `report` of the same run is in
 * `pull-request-form.ts`, and both read one view of the run.
 *
 * Code writes each fact with the fixed words of `requests-words.ts`. The
 * writer writes the rest, from the part `short` of its answer. When one of
 * these short texts is absent, the form gives the text that the writer
 * wrote for the form `report` (R6, R13): the title of the change; the
 * title, the problem and the action of a finding, and the parts of its
 * question or of its fix against a written rule; and the title and the
 * reason of a finding whose result the change accepts. When that text is
 * absent too, the form gives the recorded words of the run below one label.
 * For a fact that is not confirmed, and for a choice that no decision
 * settled, an absent short text gives the recorded words at once, also when
 * the writer wrote a text for the form `report`. Each text of a worker
 * passes the Speaker, which cleans it, as in the form `report`.
 *
 * The form tells its reader to run no command, since a reader of the pull
 * request has neither the run nor its report: the count lines are the one
 * place that says how many findings the review does not show (R4).
 */
import { minorSettingNames } from '../checkpoint/publish-fold.ts';
import { firstSentence, type GapFacts } from './brief.ts';
import { boldLine, inlineText, paragraphText, sentenceText, valueList } from './markdown.ts';
import { findingMarker, markerLine, publicationMarker } from './markers.ts';
import { firstFit } from './pull-request-fit.ts';
import type { LineNote } from './pull-request-words.ts';
import { approvalSourceOf, approvedOf, blocks, citationLinksOf, decidedApproval, details, fileLink, heldConditionsOf, lineNoteOf, locationLink, maxPostedLength, policyFileCase, relatedTreesShown, shortCommit, speakerOf, unconfirmedOfApproval, writerConditionOf, type Cleaned, type FormComment, type RecordedPlace, type Speaker } from './pull-request-form.ts';
import { editsNow, isMinor, needLineOf, openDeparture, openQuestion, type FindingPlacement, type FindingView, type PullRequestFormInput } from './pull-request-view.ts';
import { checkedOf, minorFixes, requestOf, requestsViewOf, waits, type RequestsView } from './requests-view.ts';
import { countedText, filled, requestsNaming, requestsWords, type LeftPiece, type NeedLine, type RequestKind, type RequestsWords } from './requests-words.ts';
import { shortRunId } from './runs.ts';
import { openChoices, recordedReason } from './state.ts';
import { reviewLanguage } from './explanation.ts';
import { findingPlaces, severities, type ChangeConditionName, type Severity } from './vocabulary.ts';

/**
 * A piece that the body leaves out to fit, in the order of R16: the text of
 * a minor finding in the list; the text of a finding with no line comment
 * that waits for nobody; the items of the writer in the places to look;
 * the text of a finding that waits for a person, in either part; or each
 * text whose length the run decides, which leaves the shortest form.
 */
export type RequestsStep =
  | { readonly piece: 'minor-text' | 'text' | 'waiting-text'; readonly finding: string }
  | { readonly piece: 'looks' | 'shortest' };

/** What a comment left out to fit (R16): the paragraph of what deep-review did not confirm, that one and the problem, or each text, which leaves 3 fixed lines. */
export type RequestsCommentCut = 'unconfirmed' | 'problem' | 'text';

/** What the form left out to fit: the steps taken from the body, in order, and each comment that lost a text. */
export interface RequestsLeftOut {
  readonly body: readonly RequestsStep[];
  readonly comments: readonly { readonly finding: string; readonly piece: RequestsCommentCut }[];
}

/** The review in the form `requests`: as `PullRequestForm`, with what this form left out to fit. */
export interface RequestsForm {
  readonly body: string;
  readonly comments: readonly FormComment[];
  readonly places: readonly RecordedPlace[];
  readonly secrets: number;
  readonly leftOut: RequestsLeftOut;
}

/** The view as one render reads it: with its fixed words, and what the steps took. */
interface Page extends RequestsView {
  readonly fixed: RequestsWords;
  /** The findings whose text a step took. */
  readonly texts: ReadonlySet<string>;
  readonly looksLeft: boolean;
  readonly shortest: boolean;
  /** How many comments lost a text. */
  readonly commentsCut: number;
}

const bold = (label: string): string => `**${label}**`;

/** The conclusion of the heading (R4): an approval, then each kind of request with its count, the fixes by severity first; or that the review asks for nothing. */
function conclusion(page: Page): string {
  const words = page.fixed.conclusion;
  const count = (kind: RequestKind, severity?: Severity): number => page.asked.filter((finding) => requestOf(finding) === kind && (severity === undefined || finding.finding.severity === severity)).length;
  const counted = (n: number, text: { readonly one: string; readonly other: string }): string[] => (n === 0 ? [] : [countedText(text, n)]);
  const questions = count('answer');
  const requests = [
    ...severities.flatMap((severity) => counted(count('fix', severity), words.fixes[severity])),
    ...(questions === 0 && page.asked.some(editsNow) ? [words.noQuestion] : counted(questions, words.questions)),
    ...counted(count('accept-or-reject'), words.departures),
    ...counted(count('choice'), words.choices),
    ...(count('new-review') === 0 ? [] : [words.newReview]),
  ];
  return [...(approvedOf(page) === null ? [] : [words.approved]), ...(page.asked.length === 0 ? [words.nothing] : requests)].join(', ');
}

/** The count of each severity in `findings`, worst first, the ones with none left out. */
function severityCounts(page: Page, findings: readonly FindingView[]): string {
  return valueList(severities.flatMap((severity) => {
    const n = findings.filter((finding) => finding.finding.severity === severity).length;
    return n === 0 ? [] : [filled(page.fixed.severityCount, { n: String(n), severity })];
  }));
}

/**
 * The count lines (R4): the findings of the run and what the review asks
 * about them, each by the demand as it stands; that no critical or major
 * finding needs something, when each of them asks for nothing and the fix
 * of no finding removes one; then a line for each setting that left
 * findings, and for each setting of the minor findings that leaves their
 * texts out.
 */
function countLines(page: Page): string[][] {
  const { fixed, findings, asked } = page;
  const line = (n: number, text: string): string[] => (n === 0 ? [] : [filled(text, { n: String(n) })]);
  const counts = [
    findings.length === 0 ? fixed.noFinding : countedText(fixed.findings, findings.length),
    ...line(asked.filter(editsNow).length, fixed.asksFixes),
    ...line(asked.filter(openQuestion).length, fixed.asksQuestions),
    ...line(asked.filter((finding) => requestOf(finding) === 'new-review').length, fixed.asksNewReviews),
    ...line(findings.filter((finding) => requestOf(finding) === null).length, fixed.asksNothing),
    ...(findings.every((finding) => isMinor(finding) || finding.demand.current.kind === 'nothing') ? [fixed.noMajor] : []),
  ];
  const settings = new Map<string, { readonly value: string; count: number }>();
  for (const { demand } of findings) {
    const { setting } = demand.current;
    if (setting === null) continue;
    const known = settings.get(setting.name);
    if (known === undefined) settings.set(setting.name, { value: setting.value, count: 1 });
    else known.count += 1;
  }
  const left = [...settings].map(([name, { value, count }]) => [countedText(fixed.leftBySetting, count, { name, value })]);
  return [[counts.join(' ')], ...left, ...countedOutLines(page)];
}

/** A line for each setting of the minor findings with the value `counted`, named by the decision, with the count of the fixes and of the questions of which the review gives no text (R4, R12). */
function countedOutLines(page: Page): string[][] {
  const out = page.asked.filter((finding) => finding.placement.place === 'not-in-the-review');
  return (['fix', 'ask'] as const).flatMap((decision) => (['fix', 'question'] as const).flatMap((asks) => {
    const count = out.filter((finding) => finding.decision?.decision === decision && openQuestion(finding) === (asks === 'question')).length;
    return count === 0 ? [] : [[countedText(page.fixed.countedOut[asks], count, { name: minorSettingNames[decision] })]];
  }));
}

/** The notice of the pieces that left to fit, with one item for each (R16); none for a review that fits. */
function tooLongNotice(page: Page): string[] {
  const { fixed } = page;
  const taken = (place: FindingPlacement['place']): number => page.asked.filter((finding) => finding.placement.place === place && (page.shortest || page.texts.has(finding.finding.id))).length;
  const pieces: readonly (readonly [LeftPiece, number])[] = [
    ['change', page.shortest && hasChange(page) ? 1 : 0],
    ['titles', page.shortest && listedRequests(page).length > 0 ? 1 : 0],
    ['texts', taken('body')],
    ['looks', page.looksLeft || (page.shortest && (writtenLooks(page) || page.accepted.length > 0)) ? 1 : 0],
    ['gaps', page.shortest && (namesGap(page) || unconfirmedFacts(page).length > 0) ? 1 : 0],
    ['minor-texts', taken('minor-list')],
    ['comments', page.commentsCut],
  ];
  const items = pieces.flatMap(([piece, count]) => (count === 0 ? [] : [`- ${countedText(fixed.leftPieces[piece], count)}`]));
  return items.length === 0 ? [] : [fixed.tooLong, '', ...items];
}

/**
 * The lines of an approving policy (R5): for an approval, that
 * deep-review approved and where the policy comes from, what the policy
 * requires, whose data it used and, for a policy with no limit for the
 * worst case, that the worst case is above the grade; for a comment, that
 * deep-review does not approve and why. Neither has a fold, and the policy
 * `never` gives no line.
 */
function approvalLines(page: Page): string[][] {
  const { fixed } = page;
  const approved = approvedOf(page);
  if (approved !== null) {
    const { approval, policy, worstCase, login } = approved;
    const facts = unconfirmedOfApproval(page, approved);
    return [
      [filled(fixed.approved, { policy, file: page.words.layers[approval.layer], login })],
      [fixed.policyMeanings[policy]],
      [fixed.approvedBy[approvalSourceOf(approval)]],
      ...(facts === 0 ? [] : [[countedText(fixed.approvedWorstCase, facts, { grade: worstCase.worstCase })]]),
    ];
  }
  const decided = decidedApproval(page);
  if (decided?.event !== 'COMMENT') return [];
  const { policy, conditions, reasons } = decided.approval;
  const items = reasons.flatMap((reason): string[] => {
    switch (reason) {
      case 'policy-never':
        return [];
      case 'findings':
        return conditions.findings === null ? [] : [countedText(fixed.notApprovedFindings[policy], conditions.findings.findings.length)];
      case 'policy-file':
        return [fixed.notApprovedPolicyFile[policyFileCase(page.scope)]];
      case 'grade':
        return conditions.grade === null ? [] : [filled(fixed.notApprovedReasons.grade, { grade: conditions.grade.grade })];
      case 'worst-case': {
        const worstCase = conditions['worst-case'];
        return worstCase === null ? [] : [filled(fixed.notApprovedReasons['worst-case'], { grade: worstCase.worstCase })];
      }
      default:
        return [fixed.notApprovedReasons[reason]];
    }
  });
  return [[filled(fixed.notApproved, { policy }), '', ...items.map((item) => `- ${item}`)]];
}

/** Whether the run has an account of the change. */
const hasChange = (page: Page): boolean => page.short.change !== null || page.core.kind !== 'none';

/** The change (R6): the writer's short text, else the title of the writer's core, else the account of the run as its recorded words; none for a run with no account. */
function changeLines(page: Page, say: Speaker): string[][] {
  const { fixed, core } = page;
  const label = bold(fixed.changeLabel);
  if (page.short.change !== null) return [[`${label} ${sentenceText(say.prose(page.short.change))}`]];
  if (core.kind === 'writer') return [[`${label} ${sentenceText(say.prose(core.core.title))}`]];
  if (core.kind === 'none') return [];
  const { what, why } = core.change;
  return [[label], [fixed.recordedLabel], [paragraphText(say.sentence(core.title))], [paragraphText(say.sentence(what))], ...(why === null ? [] : [[paragraphText(say.sentence(why))]])];
}

/** A title without the period of its sentence, since the form goes on after it. */
const asTitle = (text: string): string => text.replace(/(?<![.。])[.。]$/, '');

/** The writer's title of a finding: its short title, else the title it gave the finding as one left as is or in the form `report`; null when it gave none (R11). */
function writtenTitle(page: Page, finding: FindingView, say: Speaker): string | null {
  const title = page.short.findings.get(finding.finding.id)?.title ?? finding.left?.title ?? finding.written?.title ?? null;
  return title === null ? null : asTitle(say.prose(title));
}

/** The one sentence that the run recorded of a finding, for a finding with no title of the writer. */
const recordedTitle = (finding: FindingView, say: Speaker): string => say.sentence(firstSentence(finding.entry.finding.summary));

/** The kinds of request, in the order of "To do" (R7). */
const requestKinds = ['answer', 'accept-or-reject', 'choice', 'new-review', 'fix'] as const satisfies readonly RequestKind[];

/** The requests that get a line of their own in "To do", in the order of R7: each question, fix against a rule, choice and new review, then each critical or major fix. A question of which the review gives no text has no line. */
const listedRequests = (page: Page): FindingView[] => requestKinds.flatMap((kind) => page.asked.filter((finding) => requestOf(finding) === kind && finding.placement.place !== 'not-in-the-review' && (kind !== 'fix' || !isMinor(finding))));

/** The line of the minor fixes: their count, and where their texts are (R7). */
function minorFixesLine(page: Page): string[] {
  const { fixed } = page;
  const fixes = minorFixes(page);
  if (fixes.length === 0) return [];
  const places = findingPlaces.map((place) => ({ place, count: fixes.filter((finding) => finding.placement.place === place).length })).filter(({ count }) => count > 0);
  const where = places.length === 1
    ? countedText(fixed.minorFixesPlace[places[0]!.place], fixes.length)
    : `${places.map(({ place, count }) => filled(fixed.minorFixesPlaces[place], { n: String(count) })).join(fixed.minorFixesPlacesBetween)}.`;
  return [`- ${countedText(fixed.minorFixes, fixes.length)} ${where}`];
}

/** The counts of the requests in the shortest form, a line for each kind (R16). */
function requestCountLines(page: Page): string[] {
  const { fixed } = page;
  const listed = [...listedRequests(page), ...minorFixes(page)];
  return requestKinds.flatMap((kind) => {
    const findings = listed.filter((finding) => requestOf(finding) === kind);
    return findings.length === 0 ? [] : [`- ${filled(fixed.requestCounts[kind], { n: String(findings.length), severities: severityCounts(page, findings) })}`];
  });
}

/**
 * "To do" (R7): the requests of each kind below one line that says what to
 * do, then the line of the minor fixes, and what a reader must know when
 * deep-review started to make the fixes before the post. It names no
 * command, since a reader of the pull request does not have the run. Absent
 * when the review asks for nothing that it shows or counts here.
 */
function requestLines(page: Page, say: Speaker): string[][] {
  const { fixed } = page;
  const line = (finding: FindingView): string => {
    const { placement } = finding;
    const title = writtenTitle(page, finding, say) ?? `${fixed.recordedLabel} ${asTitle(recordedTitle(finding, say))}`;
    const place = placement.place === 'line' ? locationLink(page, placement.location) : fixed.bodyPlace;
    return `  - ${filled(fixed.request, { n: String(finding.finding.number), severity: finding.finding.severity, title, place })}`;
  };
  const kindLines = (kind: RequestKind): string[] => {
    const findings = listedRequests(page).filter((finding) => requestOf(finding) === kind);
    return findings.length === 0 ? [] : [`- ${countedText(fixed.requests[kind], findings.length)}`, ...findings.map(line)];
  };
  const items = page.shortest ? requestCountLines(page) : [...requestKinds.flatMap(kindLines), ...minorFixesLine(page)];
  const started = page.fixPass === 'continued' && page.asked.some(editsNow) ? [fixed.fixesStarted] : [];
  return items.length === 0 ? [] : [[bold(fixed.requestsHeading)], items, started];
}

/** The line of the risk grade in its 5 cases (R8): the grade, with the worst case when it is above it; a person's grade beside the one of deep-review, or alone; or that deep-review gave none. */
function gradeLine(page: Page): string {
  const { fixed } = page;
  const { risk } = page.brief;
  const person = risk.state === 'older' ? null : risk.person;
  if (risk.state !== 'assessed') return person === null ? fixed.noGrade : filled(fixed.gradeOfPersonOnly, { grade: person.grade });
  const own = risk.grade;
  if (person !== null) return filled(fixed.gradeOfPerson, { grade: person.grade, own });
  if (risk.worstCase === risk.grade) return filled(fixed.grade, { grade: own });
  return countedText(fixed.gradeWorstCase, risk.unconfirmed.length, { grade: own, worst: risk.worstCase });
}

/** What the writer said of a condition that it cannot explain from the code, or null (R13). */
const unexplainedCondition = (view: RequestsView, condition: ChangeConditionName): string | null => writerConditionOf(view, condition)?.unexplained ?? null;

/** Whether the places to look have a text of the writer, which a step of the fit takes: the order has that step only then. */
const writtenLooks = (view: RequestsView): boolean => (view.short.look ?? []).length > 0 || heldConditionsOf(view).some(({ condition }) => unexplainedCondition(view, condition) !== null);

/**
 * "Where an engineer must look" (R8, R9): the grade; each item of the
 * writer, a file with a name from its code; each condition that is true
 * and has no item, by its name, with what the writer said when it cannot
 * explain it; and a line for each finding whose result the change accepts,
 * which says beside the severity when the finding is confirmed in part, and
 * gives no reason, because the review asks for no fix of it (R5 of the
 * unconfirmed part of a merged finding).
 */
function lookLines(page: Page, say: Speaker): string[][] {
  const { fixed } = page;
  const taken = page.looksLeft || page.shortest;
  const looks = taken ? [] : page.short.look ?? [];
  const items = looks.map(({ path, name, text }) => `- ${valueList([fileLink(page, path, say), ...(name === null ? [] : [say.code(name)])])}: ${sentenceText(say.prose(text))}`);
  const conditions = heldConditionsOf(page).flatMap(({ condition, what }) => {
    if (looks.some((look) => look.condition === condition)) return [];
    const unexplained = taken ? null : unexplainedCondition(page, condition);
    // Also when the writer gave another place: the merge takes the items and the texts of the conditions from different answers, so neither is sure to name a true condition.
    if (unexplained === null) return [`- ${fixed.conditions[condition]}`];
    const recorded = what === null ? [] : [`${fixed.recordedLabel} ${say.sentence(what)}`];
    return [`- ${[fixed.conditions[condition], `${fixed.unexplainedLabel} ${sentenceText(say.prose(unexplained))}`, ...recorded].join(' ')}`];
  });
  const accepted = page.shortest ? [] : page.accepted.map((finding) => `- ${filled(fixed.acceptedByTheChange, { n: String(finding.finding.number), severity: valueList([finding.finding.severity, ...partWords(page, finding)]) })} ${acceptedText(page, finding, say)}`);
  return [[bold(fixed.looksHeading)], [gradeLine(page)], [...items, ...conditions, ...accepted]];
}

/** What goes wrong with a finding whose result the change accepts, and what the change states: the writer's short text, else its title and its reason of a finding left as is, else the recorded words of the run (R9, R13). */
function acceptedText(page: Page, finding: FindingView, say: Speaker): string {
  const text = page.short.accepted.get(finding.finding.id);
  if (text !== undefined) return sentenceText(say.prose(text));
  if (finding.left !== null) return `${sentenceText(say.prose(finding.left.title))} ${sentenceText(say.prose(finding.left.why))}`;
  return [page.fixed.recordedLabel, recordedTitle(finding, say), ...(finding.decision === null ? [] : [say.sentence(finding.decision.grounds)])].join(' ');
}

/** The facts that the assessment of the risk did not confirm. */
const unconfirmedFacts = (page: Page): readonly { readonly fact: string; readonly effect: string }[] => (page.brief.risk.state === 'assessed' ? page.brief.risk.unconfirmed : []);

/** The numbers of findings, in order. */
const numbered = (findings: readonly number[]): string => valueList([...findings].sort((a, b) => a - b).map(String));

/**
 * The gaps of the review, with one gap for all that no verifier examined
 * (R10). The brief has one for each group of candidates, with a number for
 * each candidate, so 2 groups can name one finding, and one group can name
 * it 2 times. The joined gap is at the place of the first and names each
 * finding one time.
 */
function gapsOf(page: Page): GapFacts[] {
  const gaps = page.brief.notExamined.map((gap) => gap.facts);
  const unverified = gaps.filter((gap) => gap.kind === 'unverified');
  if (unverified.length === 0) return gaps;
  const joined: GapFacts = {
    kind: 'unverified',
    findings: [...new Set(unverified.flatMap((gap) => gap.findings))],
    merged: [...new Set(unverified.flatMap((gap) => gap.merged))],
    others: unverified.reduce((total, gap) => total + gap.others, 0),
  };
  return gaps.flatMap((gap): GapFacts[] => (gap.kind !== 'unverified' ? [gap] : gap === unverified[0] ? [joined] : []));
}

/** The most searches that one sentence names: any 3 of their names fit the limit of a sentence in both languages, and some 4 do not (R14). */
const maxNamesInSentence = 3;

/** The line of the searches that reached their limit of candidates (R4 of a search at its limit): the sentence on the limit, then as many sentences with their names, in order, as the limit of a sentence asks for. */
function candidateLimitLine({ fixed, words }: Page, gap: Extract<GapFacts, { readonly kind: 'candidate-limit' }>): string {
  const names = gap.searches.map((search) => words.searches[search]);
  const groups = Array.from({ length: Math.ceil(names.length / maxNamesInSentence) }, (_, index) => names.slice(index * maxNamesInSentence, (index + 1) * maxNamesInSentence));
  return [countedText(fixed.gapCandidateLimit, names.length, { limit: String(gap.limit) }), ...groups.map((group) => filled(fixed.gapCandidateLimitNames, { names: valueList(group) }))].join(' ');
}

/** The lines of a gap of the review (R10): none for a gap of the fix pass, which a review on a pull request does not have. */
function gapLine(page: Page, gap: GapFacts, say: Speaker): string[] {
  const { fixed, words } = page;
  switch (gap.kind) {
    case 'excluded':
      return [countedText(fixed.gapExcluded, gap.count, { patterns: valueList(gap.patterns.map((pattern) => say.code(pattern))) })];
    case 'oversized':
      return [countedText(fixed.gapOversized, gap.paths.length, { paths: valueList(gap.paths.map((path) => say.code(path))) })];
    case 'angle':
      return [filled(fixed.gapAngle, { name: gap.pass })];
    case 'unverified':
      return [
        ...(gap.findings.length === 0 ? [] : [countedText(fixed.gapUnverified, gap.findings.length, { numbers: numbered(gap.findings) })]),
        ...(gap.merged.length === 0 ? [] : [countedText(fixed.gapMergedUnverified, gap.merged.length, { numbers: numbered(gap.merged) })]),
        ...(gap.others === 0 ? [] : [countedText(fixed.gapOthers, gap.others)]),
      ];
    case 'workers':
      return [countedText(fixed.gapWorkers, gap.count)];
    case 'assessment':
      return [fixed.gapAssessment];
    case 'candidate-limit':
      return [candidateLimitLine(page, gap)];
    case 'related':
      switch (gap.form) {
        case 'context':
          return [filled(fixed.gapContext, { name: say.code(gap.repository), cause: words.contextCauses[gap.cause] })];
        case 'entry':
          return [countedText(fixed.gapRelated, 1, { names: say.code(gap.repository), causes: words.relatedCauses[gap.cause] })];
        case 'list':
          return [countedText(fixed.gapRelated, gap.additions.length, { names: valueList(gap.additions.map((addition) => say.code(addition.identity))), causes: valueList([...new Set(gap.additions.map((addition) => words.relatedCauses[addition.cause]))]) })];
        case 'failure':
          return [fixed.gapRelatedFailure];
      }
    case 'check':
    case 'budget':
    case 'series':
    case 'documentation':
      return [];
  }
}

/** The counts of the shortest form, by the kind of what it counts. */
type GapCounts = Readonly<Record<keyof RequestsWords['gapCounts'], number>>;

/**
 * What a gap adds to the shortest form (R16): a number to a count, or a
 * fixed line, the same as in the full form; nothing for a gap of the fix
 * pass. The switch names each kind, as that of `gapLine` does, so a new
 * kind or a new form of a related gap does not compile until it has a
 * place here. It stands apart from `gapLine` since the Speaker counts the
 * secrets of each text it cleans, and this form posts none of those texts.
 */
function shortestGap({ fixed }: Page, gap: GapFacts): { readonly counts?: Partial<GapCounts>; readonly line?: string } {
  switch (gap.kind) {
    case 'excluded':
      return { counts: { excluded: gap.count } };
    case 'oversized':
      return { counts: { oversized: gap.paths.length } };
    case 'angle':
      return { counts: { angles: 1 } };
    case 'unverified':
      return { counts: { unverified: new Set([...gap.findings, ...gap.merged]).size, others: gap.others } };
    case 'workers':
      return { line: countedText(fixed.gapWorkers, gap.count) };
    case 'assessment':
      return { line: fixed.gapAssessment };
    case 'candidate-limit':
      return { counts: { searches: gap.searches.length } };
    case 'check':
    case 'budget':
    case 'series':
    case 'documentation':
      return {};
    // Last, so that a form with no case reaches the end of the function, which does not compile, and not the case of a different kind.
    case 'related':
      switch (gap.form) {
        case 'context':
          return { counts: { contexts: 1 } };
        case 'entry':
          return { counts: { related: 1 } };
        case 'list':
          return { counts: { related: gap.additions.length } };
        case 'failure':
          return { line: fixed.gapRelatedFailure };
      }
  }
}

/** The counts of the gaps in the shortest form, in the order of their lines (R16). */
function gapCountsOf(page: Page): GapCounts {
  const counts: Record<keyof GapCounts, number> = { excluded: 0, oversized: 0, unverified: 0, others: 0, angles: 0, related: 0, contexts: 0, searches: 0 };
  const keys = Object.keys(counts) as (keyof GapCounts)[];
  for (const gap of gapsOf(page)) {
    const added = shortestGap(page, gap).counts;
    for (const key of keys) counts[key] += added?.[key] ?? 0;
  }
  return counts;
}

/** Whether the full form names something in a gap, a path, a pattern or a number, which the shortest form leaves out: each kind with a count but the other possible defects, whose line has only a count in the 2 forms. */
const namesGap = (page: Page): boolean => Object.entries(gapCountsOf(page)).some(([kind, count]) => kind !== 'others' && count > 0);

/** The lines of the gaps in the shortest form (R16): each count, then each fixed line, and last the count of the searches at their limit, since each of these did run (R1 of a search at its limit). */
function gapCountLines(page: Page): string[] {
  const counts = gapCountsOf(page);
  const countLine = (key: keyof GapCounts): string[] => (counts[key] > 0 ? [filled(page.fixed.gapCounts[key], { n: String(counts[key]) })] : []);
  return [
    ...(Object.keys(counts) as (keyof GapCounts)[]).filter((key) => key !== 'searches').flatMap(countLine),
    ...gapsOf(page).flatMap((gap) => shortestGap(page, gap).line ?? []),
    ...countLine('searches'),
  ];
}

/** "What this review did not examine" (R10): a line for each gap, the line of the checks, and each fact of the risk that is not confirmed. */
function gapLines(page: Page, say: Speaker): string[][] {
  const { fixed } = page;
  const gaps = page.shortest ? gapCountLines(page) : gapsOf(page).flatMap((gap) => gapLine(page, gap, say));
  const facts = page.shortest ? [] : unconfirmedFacts(page).map((entry, index) => {
    const written = page.short.risk?.[index];
    const text = written === undefined ? `${fixed.recordedLabel} ${say.sentence(entry.fact)} ${say.sentence(entry.effect)}` : sentenceText(say.prose(written));
    return `${fixed.unconfirmedRisk} ${text}`;
  });
  return [[bold(fixed.gapsHeading)], [...gaps, fixed.noChecks[page.fixPass], ...facts].map((line) => `- ${line}`)];
}

/** What the second line of a finding says (R11), from the need and the answers that a person recorded: for a choice after a review of the fix, the result of that review first. */
function needsOf(finding: FindingView): NeedLine[] {
  const { key, departure } = needLineOf(finding);
  switch (key) {
    case 'newReview':
      return ['new-review'];
    case 'answer':
      return ['answer'];
    case 'acceptOrReject':
      return ['accept-or-reject'];
    case 'choice':
      return [...(departure === null ? [] : [departure]), 'choice'];
    case 'answerEdits':
      return ['answer-edits'];
    case 'accepted':
    case 'rejected':
      return [key];
    default:
      return [];
  }
}

/** The words that say that one part or some parts of a finding are not confirmed, for the values beside its name; none for a finding that is not confirmed in part (R5 of the unconfirmed part of a merged finding). */
const partWords = ({ fixed }: Page, finding: FindingView): string[] => (finding.inPart === null ? [] : [countedText(fixed.partNotConfirmed, finding.inPart.unconfirmed.length)]);

/** The first line of a finding (R11): its number, its title in bold when `title` has one, its severity and how deep-review checked it. */
const firstLine = (page: Page, finding: FindingView, title: string | null): string => {
  const { fixed } = page;
  const n = String(finding.finding.number);
  const name = title === null ? filled(fixed.findingName, { n }) : filled(fixed.findingTitle, { n, title });
  return `${boldLine(name)} (${valueList([finding.finding.severity, fixed.checked[checkedOf(finding)], ...partWords(page, finding)])})`;
};

/** The place of a finding in the body: its line as a link to the code (R11); none for a finding with no place, whose line about the place says so. */
const codeLine = (page: Page, finding: FindingView): string[] => (finding.placement.location === null ? [] : [filled(page.fixed.codePlace, { place: locationLink(page, finding.placement.location) })]);

/** The note about the place of a finding (R11). A finding that a person brought back has the reason `left`, so its place and its diff say what the reason of a different finding says. */
function placeNoteOf(placement: FindingPlacement): LineNote | null {
  if (placement.location === null) return 'no-place';
  return placement.diff === 'no-patch' ? 'no-patch' : lineNoteOf(placement);
}

/** The problem of a finding (R11): the writer's text, else what the writer said when it cannot explain the finding, and the recorded words of the run, with the recorded title when the writer gave none. */
function problemBlocks(page: Page, finding: FindingView, say: Speaker, titled: boolean): string[][] {
  const { fixed } = page;
  const written = page.short.findings.get(finding.finding.id)?.problem ?? finding.written?.problem ?? null;
  if (written !== null) return say.paragraphs(written).map((paragraph) => [paragraph]);
  const { explained } = finding;
  const unexplained = explained.kind === 'unexplained' && explained.reason !== null ? [[`${fixed.unexplainedLabel} ${sentenceText(say.prose(explained.reason))}`]] : [];
  return [...unexplained, [fixed.recordedLabel], ...(titled ? [] : [[paragraphText(recordedTitle(finding, say))]]), [paragraphText(say.sentence(finding.entry.primary.detail))]];
}

/** A labeled paragraph: the writer's text, or else the recorded words after the label that says so. */
const labeled = (page: Page, label: string, written: string | null, recorded: () => string, say: Speaker): string[] => [`${bold(label)} ${written === null ? `${page.fixed.recordedLabel} ${recorded()}` : sentenceText(say.prose(written))}`];

/** Whether a person rejected the fix of a finding, which must then follow the rule (R11), also when a choice is still open beside the rejection. */
const rejected = (finding: FindingView): boolean => {
  const { key, departure } = needLineOf(finding);
  return key === 'rejected' || departure === 'rejected';
};

/** The option that a person chose for a question whose answer edits the code, or null. */
const chosenOption = (finding: FindingView): number | null => (needLineOf(finding).key === 'answerEdits' ? finding.question?.answer?.option ?? null : null);

/**
 * The request of a fix (R11): what to change, by the writer, or the
 * recorded approach; the change of the option that a person chose; or,
 * after a rejection, a fix that follows the rule. Then the rule that the
 * fix goes against, but not after a rejection, and the choice that no
 * decision settled.
 */
function requestBlocks(page: Page, finding: FindingView, say: Speaker): string[][] {
  const { fixed } = page;
  if (!editsNow(finding)) return [];
  const short = page.short.findings.get(finding.finding.id)?.fix ?? null;
  const { decision, departure } = finding;
  const chosen = chosenOption(finding);
  const label = bold(fixed.requestLabel);
  if (chosen !== null) return [[`${label} ${filled(fixed.requestOfAnswer, { n: String(chosen), text: optionText(page, finding, chosen, 'means', say) })}`]];
  if (decision?.decision !== 'fix') return [];
  const request = rejected(finding) && departure !== null
    ? [`${label} ${filled(fixed.requestOfRejection, { rule: say.sentence(departure.rule) })}`]
    : labeled(page, fixed.requestLabel, short?.request ?? finding.written?.action ?? null, () => say.sentence(decision.fix.approach), say);
  const rule = departure === null || rejected(finding) ? [] : labeled(page, fixed.ruleLabel, short?.departure ?? finding.written?.fix?.departure ?? null, () => [departure.rule, departure.source, departure.fact].map((text) => say.sentence(text)).join(' '), say);
  const open = openChoices(finding.choices, decision.settled);
  const choice = open.length === 0 ? [] : labeled(page, fixed.choiceLabel, short?.choice ?? null, () => open.map((text) => say.sentence(text)).join(' '), say);
  return [request, rule, choice];
}

/** The question of a finding in the writer's words: those of the short form, else those of the form `report`; null when it gave neither. */
const writtenAsk = (page: Page, finding: FindingView): NonNullable<FindingView['written']>['ask'] => page.short.findings.get(finding.finding.id)?.ask ?? finding.written?.ask ?? null;

/** One text of an option of a question: the writer's, or the recorded one. */
function optionText(page: Page, finding: FindingView, number: number, field: 'means' | 'cost' | 'rule', say: Speaker): string {
  const written = writtenAsk(page, finding)?.options.find((option) => option.number === number);
  if (written !== undefined) return sentenceText(say.prose(written[field]));
  const recorded = finding.question!.options.find((option) => option.number === number)!;
  return say.sentence(field === 'means' ? recorded.option : recorded[field]);
}

/**
 * The question of a finding (R11): what the engineer must decide, each
 * option with its marks and its 3 texts, and why deep-review recommends
 * its option. After an answer that edits the code, only the option of that
 * answer, and no recommendation.
 */
function questionBlocks(page: Page, finding: FindingView, say: Speaker): string[][] {
  const { fixed } = page;
  const { question } = finding;
  const chosen = chosenOption(finding);
  if (question === null || (chosen === null && !openQuestion(finding))) return [];
  const ask = writtenAsk(page, finding);
  const marks = fixed.optionMarks;
  const options = question.options.filter((option) => chosen === null || option.number === chosen).map((option) => [
    `${bold(filled(fixed.optionLabel, { n: String(option.number) }))} (${valueList([
      ...(option.number === question.choice ? [marks.recommended] : []),
      ...(chosen === null && option.number === question.default ? [marks.stands] : []),
      ...(option.number === chosen ? [marks.chosen] : []),
      option.edits ? marks.edits : marks.keeps,
    ])})`,
    ...(['means', 'cost', 'rule'] as const).map((field) => `- ${bold(fixed.optionTexts[field])} ${optionText(page, finding, option.number, field, say)}`),
  ]);
  return [
    ...(ask === null ? [[fixed.recordedLabel]] : []),
    [`${bold(fixed.questionLabel)} ${ask === null ? say.sentence(question.question) : sentenceText(say.prose(ask.question))}`],
    ...options,
    ...(ask === null || chosen !== null ? [] : [[`${bold(fixed.recommendationLabel)} ${sentenceText(say.prose(ask.recommendation))}`]]),
  ];
}

/** A line for each finding that the fix of this one removes, which deep-review left for that reason (R9, R11). None after a person rejected the fix: the decision says it of that fix alone, and nobody established it for the one that must follow the rule. */
function removedLines(page: Page, finding: FindingView): string[] {
  if (!editsNow(finding) || rejected(finding)) return [];
  const removed = page.findings.filter((other) => other.decision?.decision === 'leave' && other.decision.leave.supersededBy === finding.finding.id);
  return removed.map((other) => filled(page.fixed.alsoRemoves, { n: String(other.finding.number), severity: other.finding.severity }));
}

/**
 * What deep-review did not confirm of a finding (R11): the fact or the
 * choice of a finding that a verifier examined and did not confirm, or the
 * facts of one that is confirmed in part, with a sentence for the part or
 * the parts that no verifier examined (R5 of the unconfirmed part of a
 * merged finding).
 */
function unconfirmedBlock(page: Page, finding: FindingView, say: Speaker): string[] {
  const { fixed } = page;
  const written = page.short.findings.get(finding.finding.id)?.unconfirmed ?? null;
  if (finding.inPart !== null) {
    const { unconfirmed: parts } = finding.inPart;
    const unexamined = parts.filter(({ resolution }) => resolution.unverified).length;
    const recorded = parts.flatMap((resolved) => recordedReason(resolved) ?? []);
    if (written === null && recorded.length === 0) return [];
    const text = labeled(page, fixed.unconfirmedLabel, written, () => recorded.map(({ text: words }) => say.sentence(words)).join(' '), say);
    return unexamined === 0 ? text : [[...text, countedText(fixed.partNotExamined, unexamined)].join(' ')];
  }
  const { unconfirmed } = finding;
  if (checkedOf(finding) !== 'not-confirmed' || unconfirmed === null) return [];
  return labeled(page, fixed.unconfirmedLabel, written, () => say.sentence(unconfirmed.text), say);
}

/** The condition that closes the thread of a finding, or that completes one in the body (R11): the writer's for a fix, and code's after an answer, after a rejection, and while a question or a fix against a rule is open. None for a new review, and for a fix with no short text. */
function completeBlock(page: Page, finding: FindingView, say: Speaker, surface: 'thread' | 'body'): string[] {
  const { fixed } = page;
  const chosen = chosenOption(finding);
  const done = page.short.findings.get(finding.finding.id)?.fix?.done ?? null;
  let condition: string;
  if (chosen !== null) condition = filled(fixed.completeWhen['answer-edits'], { n: String(chosen) });
  else if (rejected(finding)) condition = fixed.completeWhen.rejected;
  else if (openQuestion(finding) || openDeparture(finding)) condition = fixed.completeWhen.answer[surface];
  else if (editsNow(finding) && done !== null) condition = sentenceText(say.prose(done));
  else return [];
  return [`${bold(fixed.complete[surface])} ${condition}`];
}

/** What a finding loses to fit: nothing, what a comment loses, or for one in the body its text, which leaves its first line and its place. */
type Cut = 'nothing' | RequestsCommentCut;

/**
 * A finding in the order of R11, for its comment (`thread`) and for the
 * body, where its place is the second line. A comment that lost its text
 * has its first line with no title, what the finding needs, and the line
 * that says why (R16).
 */
function findingBlocks(page: Page, finding: FindingView, say: Speaker, surface: 'thread' | 'body', cut: Cut): string[][] {
  const { fixed } = page;
  const needs = needsOf(finding).map((need) => fixed.needs[need]).join(' ');
  const need = needs === '' ? [] : [needs];
  if (cut === 'text' && surface === 'thread') return [[firstLine(page, finding, null)], need, [fixed.commentTooLong]];
  const title = writtenTitle(page, finding, say);
  const first = [firstLine(page, finding, title)];
  const place = surface === 'body' ? codeLine(page, finding) : [];
  if (cut === 'text') return [first, place];
  const note = placeNoteOf(finding.placement);
  return [
    first,
    place,
    need,
    note === null ? [] : [fixed.lineNotes[note]],
    ...(cut === 'problem' ? [] : problemBlocks(page, finding, say, title !== null)),
    ...questionBlocks(page, finding, say),
    ...requestBlocks(page, finding, say),
    removedLines(page, finding),
    cut === 'nothing' ? unconfirmedBlock(page, finding, say) : [],
    completeBlock(page, finding, say, surface),
  ];
}

/** The blocks of a finding in the body, without its text when a step took it. */
const bodyFinding = (page: Page, finding: FindingView, say: Speaker): string[][] => findingBlocks(page, finding, say, 'body', page.texts.has(finding.finding.id) ? 'text' : 'nothing');

/** The findings that the review asks about and that have `place`, in rank order. */
const askedAt = (view: RequestsView, place: FindingPlacement['place']): FindingView[] => view.asked.filter((finding) => finding.placement.place === place);

/** The part "Findings with no line comment" (R3): each finding that the review asks about and that is in the body. */
function bodyFindings(page: Page, say: Speaker): string[][] {
  const findings = page.shortest ? [] : askedAt(page, 'body');
  return findings.length === 0 ? [] : [[bold(page.fixed.bodyFindingsHeading)], ...findings.flatMap((finding) => bodyFinding(page, finding, say))];
}

/** The list of the minor findings, in a fold (R12): each in the form of a line comment. */
function minorList(page: Page, say: Speaker): string[] {
  const findings = page.shortest ? [] : askedAt(page, 'minor-list');
  return findings.length === 0 ? [] : details(filled(page.fixed.minorListTitle, { n: String(findings.length) }), ...findings.flatMap((finding) => bodyFinding(page, finding, say)));
}

/** The last lines (R3): the run, the commits it read and the version of deep-review; the related repositories it read; and the marker of the publication. */
function lastLines(page: Page): string[][] {
  const { fixed, scope } = page;
  const notes = fixed.relatedNotes;
  const owner = { public: notes.public, 'internal-internal': filled(notes.internal, { visibility: 'internal' }), 'internal-private': filled(notes.internal, { visibility: 'private' }), 'other-owner': notes['other-owner'], 'under-review': notes['under-review'] };
  // Each note has brackets of its own, since a note holds commas and the rules of the language permit no semicolon.
  const trees = relatedTreesShown(page, { local: notes.local, unconfirmed: notes.unconfirmed, owner }).map((shown) => [shown.tree, ...[...shown.commit, ...shown.owner].map((note) => `(${note})`)].join(' '));
  return [
    [filled(fixed.lastLine, { run: shortRunId(page.state.id), range: `${shortCommit(scope.base)}..${shortCommit(scope.head)}`, version: inlineText(page.input.engine) })],
    trees.length === 0 ? [] : [countedText(fixed.relatedTrees, trees.length, { list: valueList(trees) })],
    [markerLine(publicationMarker(page.state.id, page.input.serial))],
  ];
}

/** The body with what the page took left out, in the order of Table 3 of the requirements, and the secrets its cleaning replaced. */
function renderBody(page: Page, speaker: () => Speaker): { readonly text: string; readonly secrets: number } {
  const say = speaker();
  const text = blocks(
    [filled(page.fixed.heading, { conclusion: conclusion(page) })],
    ...countLines(page),
    tooLongNotice(page),
    ...approvalLines(page),
    ...(page.shortest ? [] : changeLines(page, say)),
    ...requestLines(page, say),
    ...lookLines(page, say),
    ...gapLines(page, say),
    ...bodyFindings(page, say),
    minorList(page, say),
    ...lastLines(page),
  ).join('\n');
  return { text, secrets: say.secrets() };
}

/**
 * The order in which a body too long for GitHub loses its texts (R16):
 * the minor findings of the list, the findings with no line comment that
 * wait for nobody, the items of the writer in the places to look, when it
 * gave some, and each finding that waits for a person, the last-ranked
 * finding first in each; then the shortest form.
 */
export function requestsFitOrder(view: RequestsView): RequestsStep[] {
  const lastFirst = (findings: readonly FindingView[]): string[] => [...findings].sort((a, b) => b.finding.number - a.finding.number).map((finding) => finding.finding.id);
  const listed = askedAt(view, 'minor-list');
  const inBody = askedAt(view, 'body');
  const steps = (piece: 'minor-text' | 'text' | 'waiting-text', findings: readonly FindingView[]): RequestsStep[] => lastFirst(findings).map((finding) => ({ piece, finding }));
  return [
    ...steps('minor-text', listed.filter((finding) => !waits(finding))),
    ...steps('text', inBody.filter((finding) => !waits(finding))),
    ...(writtenLooks(view) ? [{ piece: 'looks' } as const] : []),
    ...steps('waiting-text', [...inBody, ...listed].filter(waits)),
    { piece: 'shortest' },
  ];
}

/** The page after the first steps of the order. */
function pageOf(view: RequestsView, fixed: RequestsWords, steps: readonly RequestsStep[], commentsCut: number): Page {
  const took = (piece: RequestsStep['piece']): boolean => steps.some((step) => step.piece === piece);
  return { ...view, fixed, texts: new Set(steps.flatMap((step) => ('finding' in step ? [step.finding] : []))), looksLeft: took('looks'), shortest: took('shortest'), commentsCut };
}

/** What a step changes in the body beside the text it takes: the notice of the pieces and its counts, far under this bound in each language. */
const stepElsewhere = 1_000;

/** The comment of a finding on its line, the longest of its 4 forms that fits, with its marker last (R11, R16); the shortest has no text whose length the run decides, so it always fits. */
function commentOf(page: Page, finding: FindingView & { readonly placement: Extract<FindingPlacement, { place: 'line' }> }, speaker: () => Speaker): { readonly comment: FormComment; readonly secrets: number; readonly cut: RequestsCommentCut | null } {
  const { location } = finding.placement;
  const cuts = ['nothing', 'unconfirmed', 'problem', 'text'] as const;
  for (const cut of cuts) {
    const say = speaker();
    const body = blocks(...findingBlocks(page, finding, say, 'thread', cut), [markerLine(findingMarker(page.state.id, finding.finding.id))]).join('\n');
    if (body.length <= maxPostedLength) return { comment: { finding: finding.finding.id, path: location.path, line: location.line, body }, secrets: say.secrets(), cut: cut === 'nothing' ? null : cut };
  }
  throw new Error(`The shortest comment of finding ${finding.finding.id} of run ${page.state.id} is over the ${String(maxPostedLength)} characters a review posts`);
}

/**
 * The review of a read-only run of a pull request in the form `requests`
 * (R3 to R16): the body, with the first steps of its order after which it
 * fits left out, and the marker of the publication as its last line; a
 * comment for each finding with the place `line`, fitted alone; and the
 * places, the secrets the cleaning replaced and what was left out. The
 * places of `input` are those of the form `requests` (`placeFindings`).
 */
export function requestsForm(input: PullRequestFormInput): RequestsForm {
  const view = requestsViewOf(input);
  const language = reviewLanguage(view.review);
  const fixed = requestsWords(language);
  // The words of the form `report`, with the name that this form gives a refuted candidate.
  const words = { ...view.words, naming: requestsNaming(language) };
  // The cleaned texts are kept between renders, which changes no result.
  const cache = new Map<string, Cleaned>();
  const links = citationLinksOf(view);
  const speaker = (): Speaker => speakerOf(input.machine, words, view.names, cache, links);
  const comments: FormComment[] = [];
  const cuts: { readonly finding: string; readonly piece: RequestsCommentCut }[] = [];
  let secrets = 0;
  // Each comment is fitted alone and before the body, whose notice counts the comments that lost a text.
  for (const finding of view.asked) {
    if (finding.placement.place !== 'line') continue;
    const rendered = commentOf(pageOf(view, fixed, [], 0), { ...finding, placement: finding.placement }, speaker);
    comments.push(rendered.comment);
    if (rendered.cut !== null) cuts.push({ finding: finding.finding.id, piece: rendered.cut });
    secrets += rendered.secrets;
  }
  const order = requestsFitOrder(view);
  const whole = pageOf(view, fixed, [], cuts.length);
  // What a step can take at most: the text of its finding, and no bound for a step that is about no one finding, so `firstFit` renders the body after it.
  const most = (step: number): number => {
    const taken = order[step]!;
    if (!('finding' in taken)) return Infinity;
    const finding = view.findings.find((candidate) => candidate.finding.id === taken.finding)!;
    return blocks(...bodyFinding(whole, finding, speaker())).join('\n').length + stepElsewhere;
  };
  let body = { text: '', secrets: 0 };
  const made = firstFit(order.length, (prefix) => {
    body = renderBody(pageOf(view, fixed, order.slice(0, prefix), cuts.length), speaker);
    return body.text.length;
  }, most, maxPostedLength);
  // The shortest form holds no text whose length a run decides, so one over the limit is a defect of the form.
  if (body.text.length > maxPostedLength) throw new Error(`The shortest form of the review of run ${view.state.id} is ${String(body.text.length)} characters, over the ${String(maxPostedLength)} a review posts`);
  return {
    body: body.text,
    comments,
    places: input.places.map(({ finding, place, reason }) => ({ finding, place, reason })),
    secrets: secrets + body.secrets,
    leftOut: { body: order.slice(0, made), comments: cuts },
  };
}
