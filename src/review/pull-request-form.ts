/**
 * The form of the pull request (R9, R10, R12, TD6 of the review on the
 * pull request; R1 to R10, TD3, TD4 of the review in the writer's words):
 * the body and the comments of the one review `publish` posts, rendered
 * from one view of the run (`FormView`) that `formViewOf` in
 * `pull-request-view.ts` builds once, and nothing else. Pure: the caller
 * reads GitHub, the evidence store and the commits, places each finding
 * (`placeFindings`), and this module only renders.
 *
 * Every sentence that says something of the run or of the change is the
 * writer's, from its answer of any version read into one shape. Code
 * shows each fact as data, a labeled value, a facts line or a facts table
 * (`markdown.ts`), with its labels and the names of its values from the
 * table of the run's language (`pull-request-words.ts`), and adds the
 * fixed notices of that table. Where a part of the writer's is missing,
 * the form shows the facts and the other workers' recorded words, each
 * under a label that names its worker, and never joins one to a text of
 * the writer's. Each text of a worker, the writer among them, passes the
 * Speaker, which cleans it (R11 of the review on the pull request). Every
 * link to code is a permalink at the reviewed head, or at the merge base
 * for removed lines. A body over the limit leaves out its pieces in the
 * order of `fitOrder` (`pull-request-fit.ts`) until it fits, the floor
 * last, and a comment over the limit leaves out its record, then all but
 * its facts, so every review is posted (R1 of the review that always
 * posts).
 */
import { decisionOf, ownPersonOrigin, standingAnswer, standingAnswers } from '../checkpoint/answer-state.ts';
import type { PullRequestFacts } from '../checkpoint/events.ts';
import { minorSettingNames, recordedMinorOf } from '../checkpoint/publish-fold.ts';
import { repositoryConfigPath } from '../config/files.ts';
import { approvingPolicies, leftBySettingOf, type ApprovalDecision, type ApprovalOutcome } from './approval.ts';
import { repositoryLocation, type CandidateState } from '../checkpoint/review-fold.ts';
import { firstSentence, type BriefRisk, type FindingStatus, type GapFacts } from './brief.ts';
import { diagramFailures, heldIn, resolveCommitSource, type HeldCondition } from './explanation-checks.ts';
import type { CitedLines, ConditionSentence } from './explanation.ts';
import { namedFindings, namedInDiagram, type NamedId } from './finding-names.ts';
import { boldLine, capitalized, codeSpan, factsLine, factsTable, findingAnchor, heading4, inlineText, labeledValue, paragraphText, sentenceText, valueList } from './markdown.ts';
import { findingMarker, markerLine, publicationMarker } from './markers.ts';
import { answerArguments, answerCommand } from './needs.ts';
import { fenceFor } from './prompts.ts';
import { markdownParts, publicCode, publicProse, publicWords, withoutSecrets, type MachineContext } from './public-text.ts';
import { treesAnyWorkerHad, fromLocalFallback, isUnconfirmed, permittedBy, type RelatedState } from '../checkpoint/related-state.ts';
import { findCitations, type FoundCitation } from '../related/citations.ts';
import { parseIdentity, pullRequestIdentity, sameIdentity } from '../related/identity.ts';
import { ownerGrounds } from '../related/readers.ts';
import { shownCommitLength } from '../related/scope.ts';
import type { CitationResult } from './vocabulary.ts';
import { firstFit, fitOrder, leftOutOf, nothingLeftOut, takes, waitsOnPerson, type FitStep, type LeftOut } from './pull-request-fit.ts';
import type { ApprovalSource, DecisionValue, LeftOutKind, LineNote, PullRequestWords, RecordedSpeaker, WriterPart } from './pull-request-words.ts';
import { acts, answeredQuestion, areaDiagramsShown, asksLate, asksNow, contradictedNow, coreDiagramShown, editsNow, findingDiagramShown, fixInPart, formViewOf, hasRecord, inFull, inList, isMinor, leftAsIs, leftNoticeOf, listedLater, majorActing, minorActing, needLineOf, needOf, notShown, openDeparture, openQuestion, plausibleFix, waitingNeeds, type FindingLocation, type FindingPlacement, type FindingView, type FormView, type Need, type PullRequestFormInput } from './pull-request-view.ts';
import { shortRunId } from './runs.ts';
import { choicesShown, recordedReason, withoutKind, type MixedVerdicts, type Resolved } from './state.ts';
import { approvalPolicies, riskGrades, severities, type ApprovingPolicy, type ChangeConditionName, type FindingPlace, type PlaceReason, type RiskGrade } from './vocabulary.ts';

/** The most characters of a body or a comment, a margin under the 65,536 people report GitHub takes (R12). */
export const maxPostedLength = 60_000;

/** A commit as the form names it, by its first 8 characters, as the brief names a run. */
export const shortCommit = (commit: string): string => commit.slice(0, 8);

/** A comment on a line of the new side of the diff, with the finding it is for. */
export interface FormComment {
  readonly finding: string;
  readonly path: string;
  readonly line: number;
  readonly body: string;
}

/** What `publish.prepared@1` records of where a finding goes and why. */
export interface RecordedPlace {
  readonly finding: string;
  readonly place: FindingPlace;
  readonly reason: PlaceReason;
}

/** A comment that lost a piece to fit (R7 of the review that always posts): its record, or its text, which leaves its facts alone. */
export interface CommentLeftOut {
  readonly finding: string;
  readonly piece: 'record' | 'text';
}

/** What the form left out to fit (R9 of the review that always posts): the steps of the order taken from the body, in order, and each comment that lost a piece. */
export interface FormLeftOut {
  readonly body: readonly FitStep[];
  readonly comments: readonly CommentLeftOut[];
}

/** The review as the form renders it: the body with its marker last, a comment for each finding on its line, each place, the count of secrets the cleaning replaced, and what was left out to fit. */
export interface PullRequestForm {
  readonly body: string;
  readonly comments: readonly FormComment[];
  readonly places: readonly RecordedPlace[];
  readonly secrets: number;
  readonly leftOut: FormLeftOut;
}

/** A text as the cleaning gives it, with the secrets it replaced. */
export interface Cleaned {
  readonly text: string;
  readonly secrets: number;
}

/**
 * The cleaning of each text the engine did not write, counting the
 * secrets it replaced (R11): a worker's words and the writer's prose, each
 * on one line, the writer's prose as paragraphs, a worker's text as a code
 * span, and a diagram. Each text is put in the shape it is posted in
 * before it is cleaned, on one line or split into paragraphs, and code is
 * delimited after, so nothing done to a cleaned text turns what the
 * cleaning read as code into Markdown: a fence joined onto one line, or
 * split at a blank line, would no longer be code, and its text would be
 * posted as it was written. A diagram is checked again once cleaned, since
 * a mark the cleaning wrote can break a diagram that passed the checks,
 * and one that no longer passes is left out with the line that says so
 * (R19).
 */
export interface Speaker {
  readonly words: (text: string) => string;
  readonly prose: (text: string) => string;
  readonly paragraphs: (text: string) => string[];
  readonly code: (text: string) => string;
  /** A worker's text as a sentence, its first word capitalized when it is a plain lower-case word, alone or followed by a space, as a decider's approach or option often starts. */
  readonly sentence: (text: string) => string;
  readonly diagram: (text: string) => string;
  readonly secrets: () => number;
}

/**
 * What the form needs to show a citation of a related tree (R13, R14 of a
 * review that reads related repositories): the host of the pull request,
 * the result of each checked citation by its text with the identity the
 * record gives it, which for a citation without the host is the identity
 * of its tree, and the full commit of a tree of the run by its identity
 * and a name the commit starts with.
 */
export interface CitationLinks {
  readonly host: string;
  readonly checked: ReadonlyMap<string, { readonly repository: string; readonly result: CitationResult }>;
  readonly commitOf: (repository: string, name: string) => string | null;
}

/** What the form needs to show the citations of related trees of the run of `view`, or null for a run with no related part. */
export function citationLinksOf(view: FormView): CitationLinks | null {
  const related = view.review.related;
  if (related === null) return null;
  const trees = treesAnyWorkerHad(related);
  return {
    host: view.pullRequest.host,
    checked: new Map(related.citations.map((citation) => [citation.text, { repository: citation.repository, result: citation.result }])),
    commitOf: (repository, name) => trees.find(({ entry, resolution }) => sameIdentity(entry.repository, repository) && resolution.commit!.startsWith(name))?.resolution.commit ?? null,
  };
}

/**
 * The web address of the repository `repository` names, to which the path
 * of a commit or of a line is added, when its identity is on `host`, the
 * host of the pull request, with 2 segments in its path (R13, R14 of a
 * review that reads related repositories); else null, and it gets no link.
 */
function repositoryWebBase(repository: string, host: string): string | null {
  const identity = parseIdentity(repository)!;
  const segments = identity.path.split('/');
  return identity.host === host && segments.length === 2 ? `https://${identity.host}/${segments.map((segment) => encodeURIComponent(segment)).join('/')}` : null;
}

/** The mark that holds the place of the `index`th citation of a text while the rest of it is cleaned: characters of the private use area, which no cleaning changes. */
const citationMark = (index: number): string => `\uE000${String(index)}\uE001`;

/**
 * The speaker of a review: each worker's text cleaned as it is posted,
 * each id of the run in `names` given the finding's name in the review's
 * language (R1 to R5 of the finding names in the review), in prose and in
 * what a diagram shows, once the text's secrets are marks, so that a name
 * splits no secret, and before the rest of the cleaning. Code a worker
 * quotes as code, given to `code`, keeps its ids.
 */
export function speakerOf(machine: MachineContext, words: PullRequestWords, names: ReadonlyMap<string, NamedId>, cache: Map<string, Cleaned> = new Map(), links: CitationLinks | null = null): Speaker {
  let secrets = 0;
  /** A text cleaned once for the form, with every secret its cleaning replaced, those of the parts cleaned inside it included. */
  const cleanedOnce = (kind: string, text: string, clean: (count: (cleaned: Cleaned) => string) => string): Cleaned => {
    const key = `${kind}\u0000${text}`;
    let known = cache.get(key);
    if (known === undefined) {
      let found = 0;
      const cleaned = clean((part) => {
        found += part.secrets;
        return part.text;
      });
      known = { text: cleaned, secrets: found };
      cache.set(key, known);
    }
    return known;
  };
  /** A cleaned text as it is posted, its secrets counted each time it is posted (OQ1 of the review that always posts). */
  const posted = (cleaned: Cleaned): string => {
    secrets += cleaned.secrets;
    return cleaned.text;
  };
  const once = (kind: string, text: string, clean: (count: (cleaned: Cleaned) => string) => string): string => posted(cleanedOnce(kind, text, clean));
  // Named before its lines are joined, so a name that starts a paragraph or a list item reads as the start of a sentence.
  const named = (count: (cleaned: Cleaned) => string, text: string): string => inlineText(namedFindings(count(withoutSecrets(text.trim(), machine)), names, words.naming)).trim();
  const codeOf = (text: string): Cleaned => cleanedOnce('code', text, (count) => codeSpan(count(publicCode(inlineText(text), machine))));
  const code = (text: string): string => posted(codeOf(text));
  /**
   * A citation of a related tree as the form shows it (R13, R14 of a review
   * that reads related repositories): a link to its line when the check
   * found it, the identity of its record, the identity of its tree for a
   * citation without the host, is on the host of the pull request with 2
   * segments in its path, and the cleaning of code leaves it unchanged, as
   * `sourceLink` requires of a file of the change; else as code, with the
   * note of a result other than found. Its secrets are given to `count` of
   * the text it is in, so they are counted each time that text is posted.
   */
  const citation = (count: (cleaned: Cleaned) => string, found: FoundCitation): string => {
    const shown = count(codeOf(found.text));
    const checked = links!.checked.get(found.text);
    const result = checked?.result ?? null;
    const repository = checked?.repository ?? found.repository;
    const base = parseIdentity(repository) === null ? null : repositoryWebBase(repository, links!.host);
    const commit = result === 'found' ? links!.commitOf(repository, found.commit) : null;
    if (commit !== null && shown === codeSpan(found.text) && base !== null) {
      return `[${shown}](${base}/blob/${commit}/${urlPath(found.path)}#L${String(found.line)})`;
    }
    return result === null || result === 'found' ? shown : `${shown} (${words.citationNotes[result]})`;
  };
  /**
   * `clean` of a text whose citations of related trees are found before the
   * cleaning and each kept as one part: a citation in plain text, or one
   * that is the whole content of a code span, takes a mark the cleaning
   * leaves, and the mark then takes the citation as the form shows it. A
   * citation inside a longer code span stays code. Each character of a mark
   * the worker wrote is replaced first, so the only marks are the
   * citations'.
   */
  const withCitations = (text: string, count: (cleaned: Cleaned) => string, clean: (marked: string) => string): string => {
    if (links === null || !text.includes('@')) return clean(text);
    const shown: string[] = [];
    const marked = markdownParts(text.replace(/[\uE000\uE001]/g, '\uFFFD')).map((part) => {
      if (part.code) {
        const inner = /^`([^`]+)`$/.exec(part.text)?.[1];
        const whole = inner === undefined ? [] : findCitations(inner);
        if (whole.length !== 1 || whole[0]!.text !== inner) return part.text;
        shown.push(citation(count, whole[0]!));
        return citationMark(shown.length - 1);
      }
      let at = 0;
      let out = '';
      for (const found of findCitations(part.text)) {
        out += `${part.text.slice(at, found.start)}${citationMark(shown.length)}`;
        shown.push(citation(count, found));
        at = found.end;
      }
      return `${out}${part.text.slice(at)}`;
    }).join('');
    if (shown.length === 0) return clean(text);
    return clean(marked).replace(/\uE000(\d+)\uE001/g, (mark, index: string) => shown[Number(index)] ?? mark);
  };
  const prose = (text: string): string => once('prose', text, (count) => withCitations(text, count, (marked) => count(publicProse(named(count, marked), machine))));
  return {
    words: (text) => once('words', text, (count) => withCitations(text, count, (marked) => count(publicWords(named(count, marked), machine)))),
    prose,
    paragraphs: (text) => text.split(/\r?\n[ \t]*\r?\n/).map(prose).filter((paragraph) => paragraph !== '').map(paragraphText),
    code,
    sentence: (text) => once('sentence', text, (count) => {
      const cleaned = withCitations(text, count, (marked) => count(publicWords(named(count, marked), machine)));
      return sentenceText(/^[a-z]+(?: |$)/.test(cleaned) ? capitalized(cleaned) : cleaned);
    }),
    // A diagram that cleaning broke is left out, so its secrets are counted only when it is posted.
    diagram: (text) => once('diagram', text, (count) => {
      const unsecret = withoutSecrets(text.replace(/\s+$/, ''), machine);
      const diagram = namedInDiagram(unsecret.text, names, words.naming);
      if (diagram === null) return words.diagramNamesIds;
      const cleaned = publicCode(diagram, machine);
      if (diagramFailures(cleaned.text).length > 0) return words.diagramBroken;
      return fenced(count({ text: cleaned.text, secrets: unsecret.secrets + cleaned.secrets }));
    }),
    secrets: () => secrets,
  };
}

/** A diagram in a Mermaid fence that no run of backticks in it closes. */
function fenced(diagram: string): string {
  const fence = fenceFor(diagram);
  return `${fence}mermaid\n${diagram}\n${fence}`;
}

/** Blocks of lines with one blank line between each two, an empty block left out. */
export const blocks = (...parts: readonly (readonly string[])[]): string[] => parts.filter((part) => part.length > 0).flatMap((part, index) => (index === 0 ? [...part] : ['', ...part]));

/** A fold with its summary over blocks, the blank line after the summary that GitHub needs to read them as Markdown. */
export const details = (summary: string, ...parts: readonly (readonly string[])[]): string[] => blocks([`<details><summary>${summary}</summary>`], ...parts, ['</details>']);

/** A path from the root of the repository as a URL path, each name percent-encoded, its parentheses too, so no `)` of a name closes the Markdown link the URL is put in. */
const urlPath = (path: string): string => path.split('/').map((name) => encodeURIComponent(name).replace(/\(/g, '%28').replace(/\)/g, '%29')).join('/');

/** The repository of the pull request on its host, as every link of the review starts. */
const repositoryUrl = (pullRequest: PullRequestFacts): string => `https://${pullRequest.host}/${encodeURIComponent(pullRequest.owner)}/${encodeURIComponent(pullRequest.repository)}`;

/** The file `path` at `commit`, as GitHub shows it in the repository of the pull request: a permalink, which no later push moves (R14). */
const fileUrl = (pullRequest: PullRequestFacts, commit: string, path: string): string => `${repositoryUrl(pullRequest)}/blob/${commit}/${urlPath(path)}`;

/** The lines `from` to `to` of `path` at `commit`, a permalink as `fileUrl` is. */
function blobUrl(pullRequest: PullRequestFacts, commit: string, path: string, from: number, to: number): string {
  return `${fileUrl(pullRequest, commit, path)}#L${String(from)}${to === from ? '' : `-L${String(to)}`}`;
}

/** A file a worker named, as a permalink at the reviewed head, or at the merge base for one the change removed, which the head no longer holds. */
function fileSideUrl(view: FormView, path: string): string {
  const removed = view.scope.files.some((file) => file.path === path && file.status === 'deleted');
  return fileUrl(view.pullRequest, removed ? view.scope.base : view.scope.head, path);
}

/** A commit by its full id in the repository of the pull request (TD4 of the core of the change on the pull request): a permalink, which no later push moves. */
const commitUrl = (pullRequest: PullRequestFacts, commit: string): string => `${repositoryUrl(pullRequest)}/commit/${commit}`;

/**
 * A source of a reason (R3, TD4 of the core of the change on the pull
 * request), cleaned by the Speaker: a file of the change as code linked at
 * the reviewed head, or at the merge base for one the change removed, or
 * as code alone when its cleaning changed it, so no link carries what the
 * cleaning took out; a commit of the change, named as the check of the
 * core takes it (`resolveCommitSource`), linked at its permalink by its
 * full id; or code alone for a source that is neither, or a commit when
 * the caller could not read the commits.
 */
function sourceLink(view: FormView, source: string, say: Speaker): string {
  if (view.scope.files.some((entry) => entry.path === source)) {
    const shown = say.code(source);
    return shown === codeSpan(inlineText(source)) ? `[${shown}](${fileSideUrl(view, source)})` : shown;
  }
  const resolved = resolveCommitSource(source, view.input.commits ?? []);
  return resolved.kind === 'one' ? `[${codeSpan(shortCommit(resolved.commit))}](${commitUrl(view.pullRequest, resolved.commit)})` : say.code(source);
}

/** The line of a location at the reviewed head. */
const headUrl = (view: FormView, location: FindingLocation): string => blobUrl(view.pullRequest, view.scope.head, location.path, location.line, location.line);

/** A location as a link to its line at the head, its text on one line whatever line break its path holds. */
export const locationLink = (view: FormView, location: FindingLocation): string => `[${codeSpan(inlineText(`${location.path}:${String(location.line)}`))}](${headUrl(view, location)})`;

/** The forms a finding takes in a body, as `shownAs` gives them. */
type ShownAs = 'block' | 'item' | 'line' | 'none';

/**
 * The form a finding takes under what is left out (R2, R6 of the review
 * that always posts), which the link to it, the section that lists it, its
 * line and the notice that a model wrote the sentences all read: `block`,
 * its block with its anchor, which a finding on its line has in its
 * comment; `item`, a minor finding in full whose text left, as an item
 * with its anchor and its line; `line`, a major finding in full whose text
 * left, as its line in its area with no anchor; `none`, a finding the body
 * no longer holds, a finding left as is that a `left` step took, a minor
 * finding whose line left, and every finding at the floor. A finding the
 * review does not show is `none`; one that the list of the minor findings
 * holds in full is its block in the list, its item there once its text
 * left, and, once the list left, its block in the fold of the minor
 * findings that need a person when it waits on a person and `none` when
 * it does not (R4, R8, TD10 of the minor findings in the posted review).
 */
function shownAs(view: Page, finding: FindingView): ShownAs {
  if (view.leftOut.floor) return 'none';
  const { id } = finding.finding;
  if (notShown(finding)) return 'none';
  if (inList(finding)) {
    if (view.leftOut.minorIndex) return waitsOnPerson(finding) ? 'block' : 'none';
    return takes(view.leftOut, id, 'text') ? 'item' : 'block';
  }
  if (!acts(finding)) return takes(view.leftOut, id, 'left') ? 'none' : 'block';
  if (!takes(view.leftOut, id, 'text')) return 'block';
  if (!isMinor(finding)) return 'line';
  return takes(view.leftOut, id, 'line') ? 'none' : 'item';
}

/** Where the body links a finding (R14, TD4): the line its comment sits on, at the head, or its block or item in the body; none for a finding whose anchor the body no longer holds. */
const hrefOf = (view: Page, finding: FindingView): string | null => {
  if (finding.placement.place === 'line') return headUrl(view, finding.placement.location);
  const shown = shownAs(view, finding);
  return shown === 'block' || shown === 'item' ? `#${findingAnchor(finding.finding.number)}` : null;
};

/** The marks after a finding's verdict: no verifier examined it. */
const verdictMarks = (view: FormView, finding: FindingView): string[] => (finding.entry.resolution.unverified ? [view.words.unverifiedMark] : []);

/** A finding's verdict with its marks, as the facts of its block and of its comment give it. */
const verdictText = (view: FormView, finding: FindingView): string => [finding.inPart === null ? finding.finding.verdict : view.words.inPartVerdict, ...verdictMarks(view, finding)].join(', ');

/** Recorded words of another worker under the label that names it (R8 of the review in the writer's words), already cleaned by the Speaker. */
const recordedWords = (view: FormView, speaker: RecordedSpeaker, text: string): string => `${view.words.recorded[speaker]}: ${text}`;

/** A finding's number as a link to where the body or its comment gives it, with the label that says finding; as text for a finding the body no longer holds or the review does not show (R7 of the minor findings in the posted review). */
const findingRef = (view: Page, finding: FindingView): string => {
  const href = hrefOf(view, finding);
  const said = `${view.words.findingLabel} ${String(finding.finding.number)}`;
  return href === null ? said : `[${said}](${href})`;
};

/** The findings of `numbers` as links, each once, in ascending order, as `findingWords` names them; a number of no ranked finding as itself. */
function findingRefs(view: Page, numbers: readonly number[]): string {
  return valueList([...new Set(numbers)].sort((a, b) => a - b).map((number) => {
    const finding = view.findings.find((candidate) => candidate.finding.number === number);
    return finding === undefined ? String(number) : findingRef(view, finding);
  }));
}

/** The id of the anchor of where a person should look, which the line of what needs a person links (TD6 of the status first). */
const looksAnchor = 'where-to-look';

/**
 * The name of a finding as a short line and an item of what needs a
 * person give it: a link to its block or item only when the body holds it
 * there, so the name of a finding on a line, whose place links its line,
 * is no link (part 1 of `shortLine` of the status first).
 */
const findingName = (view: Page, finding: FindingView): string => (finding.placement.place === 'line' ? `${view.words.findingLabel} ${String(finding.finding.number)}` : findingRef(view, finding));

/** That the fit took the text of a finding's comment on its line, so the comment holds only its facts and the command that prints it. */
const commentLostText = (view: Page, finding: FindingView): boolean => view.commentsLeftOut.some((comment) => comment.finding === finding.finding.id && comment.piece === 'text');

/**
 * Where a reader finds the text of a finding (parts 5 and 6 of `shortLine`
 * of the status first): the comment on its line, this body, the list of
 * the minor findings or, once that list left, the fold of the minor
 * findings that need a person (R4, R8 of the minor findings in the posted
 * review), or the fold of its list for a finding left as is; or, when a
 * step took its text, or the fit took it from the comment on its line, the
 * command that prints it. A comment that lost only its record still holds
 * the text, so it is named.
 */
function textPlace(view: Page, finding: FindingView): string {
  const { words } = view;
  if (finding.placement.place === 'line') {
    if (!commentLostText(view, finding)) return words.shortPlaces.line;
  } else if (inList(finding)) {
    if (shownAs(view, finding) === 'block') return words.shortPlaces[view.leftOut.minorIndex ? 'needFold' : 'list'];
  } else if (shownAs(view, finding) === 'block') return acts(finding) ? words.shortPlaces.body : words.shortPlaces[listedLater(finding) ? 'later' : 'left'];
  return labeledValue(words.printCommandLabel, codeSpan(reportCommand(view, finding.finding.number)));
}

/** A need that no item of what needs a person answers: a choice to settle or a new review (R5 of the status first). */
type OtherNeed = Extract<Need, 'choice' | 'new-review'>;

/** The need of a finding that no item of what needs a person answers; null for any other. */
const otherNeedOf = (finding: FindingView): OtherNeed | null => {
  const need = needOf(finding);
  return need === 'choice' || need === 'new-review' ? need : null;
};

/** Whether a finding's decision asks a question that the review holds, which gives it an item of what needs a person. */
const asksQuestion = (finding: FindingView): finding is FindingView & { question: NonNullable<FindingView['question']> } => finding.decision?.decision === 'ask' && finding.question !== null;

/** That what needs a person gives the finding an item: a question, or a fix against a written rule. */
const needsItem = (finding: FindingView): boolean => asksQuestion(finding) || finding.departure !== null;

/** The findings that wait on a person and have no item in what needs a person, each with its need, so its line of the other findings names each (R5, PD20 of the status first). */
const otherNeeding = (view: FormView): { readonly finding: FindingView; readonly need: OtherNeed }[] => view.findings.flatMap((finding) => {
  const need = otherNeedOf(finding);
  return need === null || needsItem(finding) ? [] : [{ finding, need }];
});

/** The status the demand as decided gives a finding in a run that only reviewed, so a status that differs is one an answer or an origin of a person gave (R6 of the review in the writer's words; Table 2 of what a review asks). */
function decidedStatus(finding: FindingView): FindingStatus {
  const { decision } = finding;
  if (!acts(finding)) return 'left';
  if (decision?.decision === 'fix') return decision.departure === null ? 'planned' : 'planned-against-rule';
  return 'question';
}

/** What became of a finding when an answer or an origin of a person changed it, as a fact; none when its status is the one its demand as decided gives (R1 of the consistency fixes of the review on a pull request). */
const currentStatusFact = (view: FormView, finding: FindingView): (readonly [string, string])[] => (finding.finding.status === decidedStatus(finding) ? [] : [[view.words.currentStatusLabel, view.words.statusValues[finding.finding.status]]]);

/** The decision on a finding as its facts name it. */
function decisionValue(finding: FindingView): DecisionValue {
  const { decision } = finding;
  if (decision?.decision === 'fix') return decision.departure === null ? 'fix' : 'fix-against-rule';
  return decision?.decision === 'ask' ? 'ask' : 'leave';
}

/** What the pull request does to a finding's line, or that it has no place; none for an added line. */
export function lineNoteOf(placement: FindingPlacement): LineNote | null {
  if (placement.reason === 'no-place') return 'no-place';
  switch (placement.diff) {
    case 'context':
    case 'outside-the-hunks':
      return 'line-not-changed';
    case 'not-in-the-pull-request':
      return 'file-not-changed';
    case 'no-patch':
      return placement.reason === 'no-patch' ? 'no-patch' : null;
    default:
      return null;
  }
}

/** A finding's current need, followed by the answer, any reason for leaving it and the change of status. */
function needLine(view: FormView, finding: FindingView, extra: readonly (readonly [string, string])[] = []): string {
  const { words } = view;
  const { need, key, departure, answeredOn } = needLineOf(finding);
  const facts: [string, string][] = [];
  if (departure !== null) facts.push([words.departureStatusLabel, words.departureStatus[departure]]);
  if (answeredOn !== undefined) facts.push([words.answeredOnLabel, answeredOn]);
  return [
    factsLine([[words.needLabel, words.needValues[need]]]),
    words.needSentences[key],
    factsLine([...facts, ...extra, ...currentStatusFact(view, finding)]),
  ].filter(Boolean).join(' ');
}

/** GitHub already shows the line of a comment. Only a block in the body links to it. */
function placeLine(view: FormView, finding: FindingView, link: boolean): string[] {
  const { words } = view;
  const { location } = finding.placement;
  const note = location === null ? 'no-place' : lineNoteOf(finding.placement);
  const facts: [string, string][] = [];
  if (link && location !== null) facts.push([words.codeLabel, locationLink(view, location)]);
  if (note !== null) facts.push([words.lineLabel, words.lineNotes[note]]);
  return facts.length === 0 ? [] : [factsLine(facts)];
}

/** The verdict stays in view even when its evidence is folded or its text does not fit. */
function verdictLine(view: FormView, finding: FindingView): string {
  const { words } = view;
  const { basis, unverified } = finding.entry.resolution;
  const facts = factsLine([
    [words.verdictLabel, verdictText(view, finding)],
    ...(basis === null ? [] : [[words.checkedByLabel, words.basisValues[basis]] as const]),
  ]);
  if (unverified) return `${facts} ${words.unconfirmedUnverified}`;
  if (finding.finding.verdict === 'PLAUSIBLE' && finding.unconfirmed === null && (finding.written?.unconfirmed ?? null) === null) return `${facts} ${words.unconfirmedBefore}`;
  return facts;
}

/**
 * The notice below a finding that a setting leaves, or that the list for
 * a later change holds, by its demand as decided (R14 of what a review
 * asks): the fixed words that the review does not ask the change to
 * correct it, with the setting, its value and layer, the origin as
 * decided with who recorded it, the earlier judgment and the reason of
 * the match for a carried one, and the basis of deep-review, then the
 * note of an added line. None for any other finding (R18).
 */
function settingNoticeLines(view: FormView, finding: FindingView, say: Speaker): string[][] {
  const { words } = view;
  const notice = leftNoticeOf(view.review, finding.finding.id);
  if (notice === null) return [];
  const { response, origin, carried } = notice;
  const facts: (readonly [string, string])[] = [
    [words.settingLabel, `${codeSpan(response.name)} = ${codeSpan(response.value)}`],
    [words.setByLabel, words.layers[response.layer]],
    ...(origin === null ? [] : [
      [words.originLabel, codeSpan(origin.decided)] as const,
      [words.originByLabel, words.originBy[carried === null ? 'decider' : 'carried']] as const,
      ...(carried === null ? [] : [[words.carriedLabel, `${words.findingLabel} ${String(carried.entry.number)}, ${words.runLabel} ${codeSpan(shortRunId(carried.entry.run))}`] as const, [words.matchLabel, recordedWords(view, 'decider', say.sentence(carried.reason))] as const]),
      [words.originBasisLabel, recordedWords(view, 'decider', say.sentence(origin.decider.basis))] as const,
    ]),
  ];
  return [[`${words.settingNotices[response.value]} ${factsLine(facts)}`], ...(origin?.addedLine === true ? [[words.addedLineNotice]] : [])];
}

/** The finding whose fix removes the finding `id` (R8), or null for a finding the decider did not leave as superseded. */
function supersederOf(view: FormView, id: string): string | null {
  const decision = decisionOf(view.review, id);
  return decision?.decision === 'leave' ? decision.leave.supersededBy : null;
}

/** The findings that R8 ties to the finding `id` with an origin a person recorded in this run: the finding whose fix removes it, and those its fix removes. */
function tiedOrigins(view: FormView, id: string): string[] {
  const by = supersederOf(view, id);
  return (view.review.decisions ?? []).filter((other) => other.id !== id && (other.id === by || (other.decision === 'leave' && other.leave.supersededBy === id)) && ownPersonOrigin(view.review, other.id) !== null).map((other) => other.id);
}

/**
 * How an origin a person recorded after the writer wrote changed what the
 * review asks of a finding (R19, R20 of what a review asks), or null: a
 * setting now leaves it, the review now asks for it, or its decision no
 * longer applies. A setting now leaving it or no longer leaving it is a
 * change of such an origin only when a person recorded one in this run
 * for the finding or for a finding R8 ties to it.
 */
function lateChangeOf(view: FormView, finding: FindingView): 'left' | 'asked' | 'contradicted' | null {
  const { decided, current } = finding.demand;
  const id = finding.finding.id;
  if (contradictedNow(finding)) return 'contradicted';
  if ((current.reason === 'setting') === (decided.reason === 'setting')) return null;
  if (ownPersonOrigin(view.review, id) === null && tiedOrigins(view, id).length === 0) return null;
  if (current.reason === 'setting') return 'left';
  // An answer of a person, on the finding or on the finding whose fix removes it, also keeps a setting from it (R8, R9), which the notice of the answers gives.
  const answered = [id, supersederOf(view, id)].some((candidate) => candidate !== null && standingAnswer(view.review, candidate) !== null);
  return answered ? null : 'asked';
}

/**
 * The notice below a finding whose demand an origin of a person changed
 * after the writer wrote (R19, R20 of what a review asks), the place of
 * the finding kept as decided (R2): what changed, then the origin with its
 * time and note; for a finding that R8 ties to such a finding and that
 * has none of its own, each finding tied to it with an origin of a person.
 */
function lateOriginLines(view: Page, finding: FindingView, say: Speaker): string[][] {
  const { words } = view;
  const change = lateChangeOf(view, finding);
  if (change === null) return [];
  const id = finding.finding.id;
  const person = ownPersonOrigin(view.review, id);
  let facts: (readonly [string, string])[];
  if (person !== null) {
    facts = [[words.lateOriginLabel, codeSpan(person.value)], [words.recordedOnLabel, person.at], ...(person.note === null ? [] : [[words.noteLabel, say.sentence(person.note)] as const])];
  } else {
    const numbers = tiedOrigins(view, id).flatMap((other) => { const number = view.brief.numbers.get(other); return number === undefined ? [] : [number]; });
    facts = numbers.length === 0 ? [] : [[words.tiedOriginLabel, findingRefs(view, numbers)]];
  }
  return [[`${words.lateOriginNotices[change]}${facts.length === 0 ? '' : ` ${factsLine(facts)}`}`]];
}

/**
 * The notice below a decided setting notice when a standing answer of a
 * person, on the finding or on the finding whose fix removes it, lifted
 * that setting after the writer wrote (R9 of what a review asks; R1 of
 * the consistency fixes): keeps the finding's place and decided setting
 * notice unchanged, and gives the fixed notice with the answer's time.
 */
function lateAnswerSettingLines(view: FormView, finding: FindingView): string[][] {
  const { words } = view;
  const id = finding.finding.id;
  if (leftNoticeOf(view.review, id) === null || finding.demand.current.reason === 'setting') return [];
  if (lateChangeOf(view, finding) !== null) return [];
  const by = supersederOf(view, id);
  const answer = standingAnswer(view.review, id) ?? (by === null ? null : standingAnswer(view.review, by));
  if (answer === null) return [];
  return [[`${words.lateAnswerSettingNotice} ${factsLine([[words.answeredOnLabel, answer.at]])}`]];
}

/** The writer's title of a finding, from its entry left as is before its entry that acts; none where the writer gave neither. */
const writtenTitle = (finding: FindingView): string | undefined => finding.left?.title ?? finding.written?.title;

/** A missing title leaves the ranking below the need and the place. */
const rankingLine = (view: FormView, finding: FindingView, say: Speaker): string[] => writtenTitle(finding) === undefined ? [titleText(view, finding, say)] : [];

/** A finding's title inside a line or a cell: the writer's, or the ranking's recorded words under their label. */
function titleText(view: FormView, finding: FindingView, say: Speaker): string {
  const written = writtenTitle(finding);
  return written === undefined ? recordedWords(view, 'ranking', say.words(firstSentence(finding.entry.finding.summary))) : say.prose(written);
}

/** The same values start the index entry, the comment and each block in the body. */
const firstValues = (view: FormView, finding: FindingView): string[] => [
  finding.finding.severity,
  view.words.decisionValues[decisionValue(finding)],
  ...(finding.finding.verdict === 'PLAUSIBLE' ? ['PLAUSIBLE'] : []),
  ...(finding.inPart === null ? [] : [view.words.inPartVerdict]),
  ...verdictMarks(view, finding),
];

function firstLine(view: FormView, finding: FindingView, say: Speaker, form: 'bold' | 'heading' | 'short'): string {
  const name = `${view.words.findingLabel} ${String(finding.finding.number)} (${valueList(firstValues(view, finding))})`;
  const title = form === 'short' ? undefined : writtenTitle(finding);
  const line = title === undefined ? name : `${name}: ${say.prose(title)}`;
  return form === 'heading' ? heading4(line) : boldLine(line);
}

/** The facts beside a question in "What needs a person": the option recommended, and the answer or the option that stands until one. */
function questionFacts(view: FormView, finding: FindingView): (readonly [string, string])[] {
  const { words } = view;
  const { question } = finding;
  if (question === null) return [];
  const given = question.answer;
  const answer = given !== null && given.option !== null
    ? [[words.questionStatusLabel, words.questionStatus.answered], [words.answeredLabel, String(given.option)], [words.answeredOnLabel, given.at]] as const
    : [[words.standingLabel, String(question.default)], [words.editsLabel, question.options[question.default - 1]!.edits ? words.yesNo.yes : words.yesNo.no], [words.questionStatusLabel, words.questionStatus.open]] as const;
  return [[words.recommendedLabel, String(question.choice)], ...answer];
}

/** The facts of a fix against a written rule: whether it stands, or the answer, and when. */
function departureFacts(view: FormView, finding: FindingView): (readonly [string, string])[] {
  const { words } = view;
  const given = finding.departure?.review ?? null;
  if (given === null) return [[words.departureStatusLabel, words.departureStatus.stands]];
  return [[words.departureStatusLabel, given.kind === 'reject' ? words.departureStatus.rejected : words.departureStatus.accepted], [words.answeredOnLabel, given.at]];
}

/** The mark of a finding the writer did not explain, with its reason (R19 of the review on the pull request); none for one it explained or a run with no explanation. */
function unexplainedBlocks(view: FormView, finding: FindingView, say: Speaker): string[][] {
  const { explained } = finding;
  if (explained.kind !== 'unexplained') return [];
  return [[[view.words.unexplainedNotice, ...(explained.reason === null ? [] : [`${view.words.writerReasonLabel}: ${sentenceText(say.prose(explained.reason))}`])].join(' ')]];
}

/** What goes wrong: the writer's problem, its first paragraph under its label, or the finder's own account as its recorded words. */
function problemBlocks(view: FormView, finding: FindingView, say: Speaker): string[][] {
  const written = finding.written;
  if (written === null) return [[recordedWords(view, 'finder', paragraphText(say.words(finding.entry.primary.detail)))]];
  const paragraphs = say.paragraphs(written.problem);
  return paragraphs.map((paragraph, index) => [index === 0 ? `${view.words.problemLabel} ${paragraph}` : paragraph]);
}

/** The place of a candidate: its line as a link, or the words for a candidate with no place in the repository. */
const candidatePlace = (view: FormView, candidate: CandidateState): string =>
  (repositoryLocation(candidate) === null ? view.words.noPlace : locationLink(view, { path: candidate.file!, line: candidate.line! }));

/** The places of some candidates of a finding, each once, as links, since a reader of the pull request knows no id of a candidate (PD4 of the unconfirmed part of a merged finding). */
const candidatePlaces = (view: FormView, candidates: readonly Resolved[]): string =>
  valueList([...new Set(candidates.map(({ candidate }) => candidatePlace(view, candidate)))]);

/**
 * What is not confirmed of a finding that is confirmed in part, and why
 * (R4, R6 of the unconfirmed part of a merged finding): the kinds of the
 * reasons; the places of the candidates by what their verdicts establish,
 * those with a recorded choice under words that say that the problem is
 * there, and each other one that is not CONFIRMED by its verdict; the
 * writer's text, or the recorded words of each verifier that could not
 * settle a fact and the finder's summary of each candidate that no
 * verifier examined; and a sentence for each way in which the ledger holds
 * no reason (R3), or, when the texts can be about more than one candidate,
 * a label with the places of those it is about, since `this part` would
 * not say which one it means (PD4).
 */
function partReason(view: FormView, finding: FindingView, { confirmed, unconfirmed, choices, choicesByAngle }: MixedVerdicts, say: Speaker, shape: 'folded' | 'inline'): string[] {
  const { words } = view;
  const reasons = unconfirmed.flatMap((resolved) => recordedReason(resolved) ?? []);
  const factsLeft = reasons.filter(({ speaker }) => speaker === 'verifier');
  const claims = reasons.filter(({ speaker }) => speaker === 'finder');
  const unexamined = unconfirmed.filter(({ resolution }) => resolution.unverified);
  const plausible = [...unconfirmed, ...choicesByAngle];
  const before = plausible.filter(withoutKind);
  const noReason = (candidates: readonly Resolved[], sentence: string, label: string): string[] =>
    (candidates.length === 0 ? [] : [plausible.length === 1 ? sentence : factsLine([[label, candidatePlaces(view, candidates)]])]);
  const kinds = [...(factsLeft.length === 0 ? [] : [words.unconfirmedKinds.fact]), ...(unexamined.length === 0 ? [] : [words.unverifiedMark])];
  const summary = kinds.length === 0 ? words.inPartSummary : labeledValue(words.inPartSummary, valueList(kinds));
  const places = factsLine([
    ['CONFIRMED', candidatePlaces(view, confirmed)],
    ['PLAUSIBLE', candidatePlaces(view, plausible)],
    ...(choices.length === 0 ? [] : [[words.inPartChoiceLabel, candidatePlaces(view, choices)] as const]),
  ]);
  const written = shape === 'folded' ? finding.written?.unconfirmed ?? null : null;
  const texts = [
    ...(written !== null
      ? [paragraphText(sentenceText(say.prose(written)))]
      : [...factsLeft, ...claims].map(({ speaker, text }) => recordedWords(view, speaker, sentenceText(say.words(text))))),
    ...noReason(unexamined, words.inPartUnverified, words.inPartUnverifiedLabel),
    ...noReason(before, words.inPartBefore, words.inPartBeforeLabel),
  ];
  return shape === 'inline' ? [`**${summary}.** ${[places, ...texts].join(' ')}`] : details(summary, [places], ...texts.map((text) => [text]));
}

/**
 * Why a finding is not CONFIRMED, or which part of it is not and why, in a
 * fold, or `inline` in the block of a list, which is already a fold. Only
 * a question and a restored fix that is confirmed in part have it there
 * (`leftBlock`), in the recorded words, since the writer was told that the
 * finding was left.
 */
function unconfirmedReason(view: FormView, finding: FindingView, say: Speaker, shape: 'folded' | 'inline'): string[] {
  if (finding.inPart !== null) return partReason(view, finding, finding.inPart, say, shape);
  if (finding.finding.verdict !== 'PLAUSIBLE' || finding.entry.resolution.unverified) return [];
  const { words } = view;
  const written = shape === 'folded' ? finding.written?.unconfirmed ?? null : null;
  const given = finding.unconfirmed;
  const summary = given === null ? words.unconfirmedSummary : labeledValue(words.unconfirmedSummary, words.unconfirmedKinds[given.kind]);
  if (written !== null) return details(summary, [paragraphText(sentenceText(say.prose(written)))]);
  if (given === null) return [];
  const text = recordedWords(view, 'verifier', sentenceText(say.words(given.text)));
  return shape === 'inline' ? [`**${summary}.** ${text}`] : details(summary, [text]);
}

/** The steps that settled the choices a decision makes, as a facts line; none for a decision that settles none. */
function settledFacts(view: FormView, finding: FindingView): string[][] {
  const settled = finding.decision?.settled ?? [];
  if (settled.length === 0) return [];
  return [[factsLine([[view.words.settledByLabel, valueList([...new Set(settled.map((entry) => view.words.settleSteps[entry.by]))])]])]];
}

type Surface = 'comment' | 'block';

interface DecisionContent {
  readonly ask: NonNullable<FindingView['written']>['ask'];
  readonly departure: string | null;
  readonly listApproach: string | null;
  readonly record: {
    readonly approach: boolean;
    readonly departure: boolean;
    readonly options: boolean;
  };
}

/** Select the details and their complementary record once, independently of notices and folds. */
function decisionContent(finding: FindingView, source: 'writer-first' | 'recorded-details'): DecisionContent {
  const written = source === 'writer-first' ? finding.written : null;
  const departure = written?.fix?.departure ?? null;
  const fix = finding.decision?.decision === 'fix' && finding.demand.current.reason === 'fix' ? finding.decision.fix : null;
  const listApproach = source === 'recorded-details' ? finding.departure?.fix ?? fix?.approach ?? null : null;
  return {
    ask: written?.ask ?? null,
    departure,
    listApproach,
    record: {
      approach: listApproach === null,
      departure: departure !== null || finding.departure === null,
      options: source === 'writer-first' || finding.question === null,
    },
  };
}

const answerNotice = (words: PullRequestWords, surface: Surface): string => surface === 'comment' ? words.commentAnswerNotice : words.blockAnswerNotice;

/** A departure restored to a list needs the full recorded approach even when the separate record does not fit. */
function departureBlocks(view: FormView, finding: FindingView, say: Speaker, surface: Surface, content: DecisionContent): string[][] {
  const { words } = view;
  const { departure } = finding;
  if (departure === null) return [];
  const written = content.departure;
  const text: string[][] = [];
  if (written !== null) {
    text.push([`${words.departureLabel} ${sentenceText(say.prose(written))}`]);
  } else {
    const record = departureRecord(view, finding, say);
    if (content.listApproach !== null) record.push(`- ${words.approachLabel}: ${say.sentence(content.listApproach)}`);
    text.push([words.departureLabel], record);
  }
  if (openDeparture(finding)) {
    const commands = factsLine([[words.acceptLabel, codeSpan(departure.accept)], [words.rejectLabel, codeSpan(departure.reject)]]);
    text.push([`${commands} ${answerNotice(words, surface)}`]);
  }
  return text;
}

/**
 * The decider's rule, source and fact of a departure, each its recorded
 * words under its label: the brief's, or the decision's for a fix whose
 * finding a setting leaves, which the brief gives no departure, since the
 * review makes none for it (R7 of what a review asks).
 */
function departureRecord(view: FormView, finding: FindingView, say: Speaker): string[] {
  const { words } = view;
  const planned = finding.decision?.decision === 'fix' ? finding.decision.departure : null;
  const departure = finding.departure ?? (planned === null ? null : { rule: planned.rule, source: planned.source, fact: planned.reason });
  if (departure === null) return [];
  const sentence = (text: string): string => sentenceText(say.words(text));
  return [`- ${words.ruleLabel}: ${sentence(departure.rule)}`, `- ${words.sourceLabel}: ${sentence(departure.source)}`, `- ${words.factLabel}: ${say.sentence(departure.fact)}`];
}

type Question = NonNullable<FindingView['question']>;

/** Keep each option and its marks together even in a narrow diff. */
function optionsCards(words: PullRequestWords, question: Question, ask: NonNullable<FindingView['written']>['ask'], say: Speaker): string[][] {
  const open = question.answer === null || question.answer.option === null;
  const columns = words.optionColumns;
  const text = (writer: string | undefined, recorded: string): string => writer === undefined ? say.sentence(recorded) : sentenceText(say.prose(writer));
  return question.options.map((option) => {
    const marks = words.optionMarks;
    const values: string[] = [];
    if (option.number === question.choice) values.push(marks.recommended);
    if (open && option.number === question.default) values.push(marks.stands);
    if (!open && option.number === question.answer?.option) values.push(marks.chosen);
    values.push(option.edits ? marks.edits : marks.keeps);
    const given = ask?.options.find((entry) => entry.number === option.number);
    return [
      `**${words.optionLabel} ${String(option.number)}** (${valueList(values)})`,
      `- ${given === undefined ? words.recorded.decider : columns.means}: ${text(given?.means, option.option)}`,
      `- ${columns.cost}: ${text(given?.cost, option.cost)}`,
      `- ${columns.rule}: ${text(given?.rule, option.rule)}`,
    ];
  });
}

function questionBlocks(view: FormView, finding: FindingView, say: Speaker, surface: Surface, content: DecisionContent): string[][] {
  const { words } = view;
  const { question } = finding;
  if (question === null) return [];
  const { ask } = content;
  const asked = ask === null ? recordedWords(view, 'decider', say.sentence(question.question)) : sentenceText(say.prose(ask.question));
  const open = openQuestion(finding);
  const parts = [[`${words.questionLabel} ${asked}`], ...optionsCards(words, question, ask, say)];
  if (ask !== null) parts.push([`${words.recommendationLabel} ${sentenceText(say.prose(ask.recommendation))}`]);
  if (open) {
    const command = factsLine([[words.commandLabel, codeSpan(answerCommand(view.state.id, finding.finding.number, '--option <k>'))]]);
    parts.push([`${command} ${answerNotice(words, surface)}`]);
  }
  return parts;
}

/**
 * The decision as deep-review recorded it (R4 of the review in the
 * writer's words): the writer's text of the fix first, paragraph by
 * paragraph, its first under its label, then the recorded words, each under
 * its label, beside the notice that an answer and the fix pass apply them
 * for a fix or a question, and no notice for a finding left as is: the
 * approach and each option rejected, or each option of a
 * question with its cost and its rule, the question too where a setting
 * leaves it unasked, the departure's rule, source and fact where the
 * writer restated it or a setting leaves the fix, the grounds of the decision, and
 * each choice a verifier left to the author beside the choice that
 * settles it and its source, or that deep-review did not settle it.
 * Folded in the parts of a finding, whether it stands beside the writer's
 * text or in for it, since a block with no writer's text shows the
 * decider's words in view; in view in the block of a finding left as is,
 * which is in a fold already (R11 of the review body that gives the
 * status first). None for a finding with no record (`hasRecord`), which
 * the order gives no record step either.
 */
function recordBlocks(view: Page, finding: FindingView, say: Speaker, shape: 'folded' | 'inline', content: DecisionContent): string[] {
  const { words } = view;
  if (!hasRecord(finding)) return [];
  const { decision } = finding;
  const fixText = finding.written?.fix?.text ?? null;
  // Paragraph by paragraph, as the writer's problem is, since a text of a fix that covers several choices is long.
  const writerText = fixText === null ? [] : say.paragraphs(fixText).map((paragraph, index) => [index === 0 ? `${words.fixTextLabel} ${paragraph}` : paragraph]);
  if (takes(view.leftOut, finding.finding.id, 'record')) {
    // The record leaves the fold, which keeps the writer's text of a fix alone; the command that prints the record and each choice no one settled stand after it (R2, R4, R6 of the review that always posts).
    const fold = writerText.length === 0 ? [] : shape === 'folded' ? details(words.fixTextSummary, ...writerText) : blocks(...writerText);
    return blocks(fold, [`${words.recordLeftOut} ${factsLine([[words.printCommandLabel, codeSpan(reportCommand(view, finding.finding.number))]])}`], choiceRecord(view, finding, say, 'open'));
  }
  // The content policy keeps details complete even when this record is cut.
  const recorded: string[] = [];
  if (decision.decision === 'fix') {
    if (content.record.approach) recorded.push(`- ${words.approachLabel}: ${say.sentence(decision.fix.approach)}`);
    for (const option of decision.fix.rejected) recorded.push(`- ${words.rejectedLabel}: ${say.sentence(option.option)} ${words.rejectedWhyLabel}: ${say.sentence(option.reason)}`);
    // Here when the writer restated the departure, so the block holds no recorded words of it, or when the brief gives none since a setting leaves the finding, so the record keeps the departure the decider planned (R7 of what a review asks).
    if (decision.departure !== null && content.record.departure) recorded.push(...departureRecord(view, finding, say));
  }
  // The question and the options come from the decision, since the brief gives no question for an ask that a setting leaves (R7 of what a review asks).
  if (decision.decision === 'ask' && content.record.options) {
    if (finding.question === null) recorded.push(`- ${words.questionRecordLabel}: ${say.sentence(decision.ask.question)}`);
    decision.ask.options.forEach((option, index) => recorded.push(`- ${words.optionLabel} ${String(index + 1)}: ${say.sentence(option.option)} ${words.costLabel}: ${say.sentence(option.cost)} ${words.ruleLabel}: ${say.sentence(option.rule)}`));
  }
  recorded.push(`- ${words.groundsLabel}: ${say.sentence(decision.grounds)}`, ...choiceRecord(view, finding, say));
  // A finding left as is takes no answer and the fix pass applies nothing to it, so its record carries no notice that they apply these words; nor does one a setting leaves as decided.
  const notice = decision.decision === 'leave' || finding.demand.decided.reason === 'setting' ? [] : [words.recordNotice];
  const parts = [...writerText, [`${words.recorded.decider}:`, ...recorded]];
  if (shape === 'inline') return blocks(notice, ...parts);
  const summary = decision.decision === 'ask' ? words.questionRecordSummary : writerText.length > 0 ? words.fixRecordSummary : words.recordSummary;
  return details(summary, notice, ...parts);
}

/** The command that prints a finding of the run from the ledger, with its evidence and its decision in the words of the workers that recorded them: the finding's number, or `<n>` in its place. */
const reportCommand = (view: FormView, finding: number | '<n>'): string => `deep-review report --run ${shortRunId(view.state.id)} --finding ${String(finding)}`;

/** What deep-review would do about a finding of R5's order, each a block: its action, the steps that settled its choices and its departure for a fix, or its question, then the decision as recorded. */
function decisionBlocks(view: Page, finding: FindingView, say: Speaker, surface: Surface): string[][] {
  const { words } = view;
  const { decision } = finding;
  const content = decisionContent(finding, 'writer-first');
  if (decision?.decision === 'fix') {
    const writtenAction = finding.written?.action ?? null;
    const action = writtenAction === null
      ? recordedWords(view, 'decider', say.sentence(firstSentence(decision.fix.approach)))
      : sentenceText(say.prose(writtenAction));
    return [[`${words.actionLabel} ${action}`], ...settledFacts(view, finding), ...departureBlocks(view, finding, say, surface, content), recordBlocks(view, finding, say, 'folded', content)];
  }
  if (decision?.decision === 'ask') return [...questionBlocks(view, finding, say, surface, content), recordBlocks(view, finding, say, 'folded', content)];
  return [];
}

/** How the verifier checked a finding, folded (R10): the writer's line, or the notice of the verdict's basis. */
function checkedLines(view: FormView, finding: FindingView, say: Speaker): string[] {
  const { words } = view;
  const { resolution } = finding.entry;
  const fallback = resolution.unverified ? words.notVerified : resolution.basis === null ? words.noBasis : words.basisNotices[resolution.basis];
  const written = finding.written?.checked ?? null;
  return details(words.checkedSummary, [written === null || written === '' ? fallback : paragraphText(sentenceText(say.prose(written)))]);
}

/** The lines a case cites, as a link at the commit of its side: the head, or the merge base for lines the change removed, under its label (R14); its text is on one line whatever line break the path holds. */
function caseLink(view: FormView, cited: CitedLines): string {
  const range = cited.from === cited.to ? String(cited.from) : `${String(cited.from)}-${String(cited.to)}`;
  const link = `[${codeSpan(inlineText(`${cited.path}:${range}`))}](${blobUrl(view.pullRequest, cited.side === 'head' ? view.scope.head : view.scope.base, cited.path, cited.from, cited.to)})`;
  return cited.side === 'head' ? link : labeledValue(view.words.atBaseLabel, link);
}

/** The parts of a finding's block, which a comment and the body share. */
interface FindingParts {
  readonly status: string[];
  readonly explanation: string[];
  readonly decision: string[];
  readonly evidence: string[];
  readonly code: string[];
}

/** Put what the reader needs to decide before the evidence in both places. */
function findingParts(view: Page, finding: FindingView, say: Speaker, surface: 'comment' | 'block'): FindingParts {
  const minor = isMinor(finding);
  const cases = !minor && finding.written !== null ? finding.written.cases : [];
  const drawn = findingDiagramShown(finding) ? finding.written?.diagram ?? null : null;
  const diagram = drawn === null ? [] : view.leftOut.diagrams ? [[view.words.findingDiagramCut]] : [[say.diagram(drawn)]];
  return {
    status: blocks([needLine(view, finding)], placeLine(view, finding, surface === 'block')),
    explanation: blocks(rankingLine(view, finding, say), ...unexplainedBlocks(view, finding, say), ...problemBlocks(view, finding, say), ...diagram),
    decision: blocks(...lateOriginLines(view, finding, say), ...decisionBlocks(view, finding, say, surface)),
    evidence: blocks([verdictLine(view, finding)], unconfirmedReason(view, finding, say, 'folded'), minor ? [] : checkedLines(view, finding, say)),
    code: cases.length > 0 ? [`${view.words.codeLabel}:`, ...cases.map((cited) => `- ${caseLink(view, cited.lines)} ${sentenceText(say.prose(cited.sentence))}`)] : [],
  };
}

const joinedParts = (parts: FindingParts): string[] => blocks(parts.status, parts.explanation, parts.decision, parts.evidence, parts.code);

/** The line that traces a finding to the run, as labeled values. */
const traceLine = (view: FormView, finding: FindingView): string => `<sub>${factsLine([[view.words.findingLabel, codeSpan(inlineText(finding.finding.id))], [view.words.runLabel, codeSpan(shortRunId(view.state.id))]])}</sub>`;

/**
 * The comment of a finding on its line, with the id of the finding and its
 * marker as its last lines, and what it left out to fit (R7 of the review
 * that always posts): the comment in full; over the limit, without the
 * record of its decision; still over, its facts form, which holds the
 * label and the number of the finding, its facts, the notice that its
 * text did not fit and the command that prints it, then each choice its
 * verifiers left to the author that deep-review did not settle, labeled
 * as the verifier's, since what waits on a person stays in view (R4, R7).
 * Those choices are the one text of a worker in the facts form, so a
 * facts form they would carry over the limit leaves them out, and the
 * form always fits. A comment is fitted alone, so what it loses changes
 * no other comment.
 */
function commentOf(view: FormView, finding: FindingView & { readonly placement: Extract<FindingPlacement, { place: 'line' }> }, cache: Map<string, Cleaned>): { readonly comment: FormComment; readonly secrets: number; readonly leftOut: CommentLeftOut['piece'] | null } {
  const { location } = finding.placement;
  const trace = [[traceLine(view, finding)], [markerLine(findingMarker(view.state.id, finding.finding.id))]];
  const render = (leftOut: LeftOut): { readonly body: string; readonly secrets: number } => {
    const page: Page = { ...view, leftOut, commentsLeftOut: [] };
    const say = speakerOf(view.input.machine, view.words, view.names, cache, citationLinksOf(view));
    return { body: blocks([firstLine(page, finding, say, 'bold')], joinedParts(findingParts(page, finding, say, 'comment')), ...trace).join('\n'), secrets: say.secrets() };
  };
  const placed = (body: string): FormComment => ({ finding: finding.finding.id, path: location.path, line: location.line, body });
  const whole = render(nothingLeftOut);
  if (whole.body.length <= maxPostedLength) return { comment: placed(whole.body), secrets: whole.secrets, leftOut: null };
  const unrecorded = render(leftOutOf([{ piece: 'record', finding: finding.finding.id }]));
  if (unrecorded.body.length <= maxPostedLength) return { comment: placed(unrecorded.body), secrets: unrecorded.secrets, leftOut: 'record' };
  const { words } = view;
  const say = speakerOf(view.input.machine, view.words, view.names, cache, citationLinksOf(view));
  const factsForm = (choices: readonly string[]): string => blocks(
    [firstLine(view, finding, say, 'short')],
    [needLine(view, finding)],
    placeLine(view, finding, false),
    [verdictLine(view, finding)],
    [`${words.commentFactsNotice} ${factsLine([[words.printCommandLabel, codeSpan(reportCommand(view, finding.finding.number))]])}`],
    [...choices],
    ...trace,
  ).join('\n');
  const open = factsForm(choiceRecord(view, finding, say, 'open'));
  if (open.length <= maxPostedLength) return { comment: placed(open), secrets: say.secrets(), leftOut: 'text' };
  return { comment: placed(factsForm([])), secrets: 0, leftOut: 'text' };
}

/** The view as the body renders it with a prefix of the order left out (`leftOutOf`). */
interface Page extends FormView {
  readonly leftOut: LeftOut;
  /** The comments that lost a piece to fit, which the notice at the top of the body counts. */
  readonly commentsLeftOut: readonly CommentLeftOut[];
}

/** One section of the body, as its lines; a section with none is left out of the body. */
interface Section {
  readonly lines: readonly string[];
}

/** The command that continues the run into its fix pass, as a person types it. */
const fixCommandText = (view: FormView): string => `deep-review review --pr ${String(view.pullRequest.number)} --fix`;

/** The same command as code. */
const fixCommand = (view: FormView): string => codeSpan(fixCommandText(view));

/** The command that answers a question or a fix against a written rule, with the place of the number of the finding and no flag, as a person types it. */
const answerCommandText = (view: FormView): string => `deep-review ${answerArguments(view.state.id, '<n>', '').trimEnd()}`;

/** The heading and the status table with the lines below it (R2 of the review body that gives the status first), then the approval block or the line of no approval (TD6 of the review that approves), then the notice of what was left out to fit (R6, PD10 of the review that always posts). */
function headingSection(view: Page, say: Speaker): Section {
  return { lines: blocks([view.words.heading], ...statusLines(view), ...approvalBlock(view, say), noApprovalLine(view), ...leftOutNotice(view)) };
}

/** An approval decision of a policy that is not `never`, the only one the body renders. */
export interface DecidedApproval extends ApprovalOutcome {
  readonly approval: ApprovalDecision & { readonly policy: ApprovingPolicy };
}

/** Whether `outcome` is of a policy that is not `never`. */
const decides = (outcome: ApprovalOutcome): outcome is DecidedApproval => outcome.approval.policy !== 'never';

/** The approval decision of the review when the run records a policy that is not `never`, else null: the review is then rendered as before the review that approves (R2 of it). This is the one place the body leaves out `never`. */
export const decidedApproval = (view: FormView): DecidedApproval | null => (view.input.approval !== null && decides(view.input.approval) ? view.input.approval : null);

/**
 * Whether an approval used data that `deep-review answer` recorded: an
 * answer of a person, a grade of one (R9, R10 of the review that
 * approves), or an origin of a person by which a setting leaves a
 * finding, recorded in the run or carried from an earlier run (R15, PD14
 * of what a review asks).
 */
export const approvalSourceOf = (approval: ApprovalDecision): ApprovalSource => {
  const { findings, graded } = approval.conditions;
  return (findings?.answers.length ?? 0) > 0 || graded?.source === 'person' || leftBySettingOf(findings).some((entry) => entry.source !== 'decider') ? 'person' : 'code';
};

type ApprovalConditions = ApprovalDecision['conditions'];

/** An approving decision as the approval block reads it: its record, its policy, and the conditions the block gives, each evaluated, with the login of the posting account. */
export interface ApprovedDecision {
  readonly approval: ApprovalDecision;
  readonly policy: ApprovingPolicy;
  readonly findings: NonNullable<ApprovalConditions['findings']>;
  readonly grade: NonNullable<ApprovalConditions['grade']>;
  readonly worstCase: NonNullable<ApprovalConditions['worst-case']>;
  readonly login: string;
}

/**
 * The approving decision of the review, or null for any other review. An
 * approval means each condition was evaluated and true, which the ledger
 * checks (TD3 of the review that approves) but the record's type, with
 * each condition nullable, does not say; this is the one step that
 * narrows it, so the approval block and the sentence on trust read the
 * conditions with no assertion.
 */
export function approvedOf(view: FormView): ApprovedDecision | null {
  const decided = decidedApproval(view);
  if (decided?.event !== 'APPROVE') return null;
  const { approval } = decided;
  const { policy, conditions: { findings, grade, account } } = approval;
  const worstCase = approval.conditions['worst-case'];
  if (findings === null || grade === null || worstCase === null || account?.login == null) return null;
  return { approval, policy, findings, grade, worstCase, login: account.login };
}

/**
 * The count of the facts not confirmed that an approving review names, in
 * each form of the review: the ones of the recorded assessment when the
 * decision sets no limit for the worst case, which is the limit `high`, and
 * its worst case is above its grade (R5, TD5 of a policy that approves with
 * any worst case); 0 in any other case, and the review then names none. The
 * ledger takes an assessment whose 2 grades differ only with a fact not
 * confirmed, so the count is 1 or more in the first case.
 */
export function unconfirmedOfApproval(view: FormView, { grade, worstCase }: ApprovedDecision): number {
  if (worstCase.limit !== 'high' || riskGrades.indexOf(worstCase.worstCase) <= riskGrades.indexOf(grade.grade)) return 0;
  return view.brief.risk.state === 'assessed' ? view.brief.risk.unconfirmed.length : 0;
}

/** The most answers the approval block names one by one; it counts the others. */
const maxNamedAnswers = 5;

/** A grade as the approval block and the line of no approval give it, with the fixed value of a grade that a person recorded. */
const gradeValue = (view: FormView, grade: RiskGrade, person: boolean): string => (person ? `${codeSpan(grade)} (${view.words.personGradeValue})` : codeSpan(grade));

/**
 * The approval block of an approving review (R9, R10, TD6 of the review
 * that approves), none for any other: the approval with its policy, the
 * layer that set it and the posting account; what the policy approves;
 * the fixed notice of who approves; under a policy that sets no limit for
 * the worst case, the line of the facts not confirmed (R5 of a policy
 * that approves with any worst case); then, in one fold (R14 of the review
 * body that gives the status first), the table of the conditions; the
 * answers the conditions used; what the policy did not use; the reasons to
 * look and the gaps as a list; and where the engine read the repository's file.
 * Each value is of a closed list, a number, a commit or a login, but for
 * the base branch, a text of GitHub, which passes the cleaning and which
 * the floor leaves out (`say` null), so the block has a length no run
 * decides.
 */
function approvalBlock(view: FormView, say: Speaker | null): string[][] {
  const approved = approvedOf(view);
  if (approved === null) return [];
  const { words } = view;
  const { approval, policy, findings, grade, worstCase, login } = approved;
  const person = approval.conditions.graded?.source === 'person';
  const used = findings.answers;
  const head = factsLine([[words.approvalLabel, words.approvalValues.given], [words.policyLabel, codeSpan(policy)], [words.setByLabel, words.layers[approval.layer]], [words.accountLabel, codeSpan(login)]]);
  const table = factsTable([words.approvalColumns.condition, words.approvalColumns.requires, words.approvalColumns.review], [
    [words.approvalFindingsRows[policy], words.none, String(findings.findings.length)],
    [words.riskGradeLabel, codeSpan(grade.limit), gradeValue(view, grade.grade, person)],
    // The limit `high` excludes no worst case, so the row gives the fixed value of no limit (R4, TD1 of a policy that approves with any worst case).
    [words.riskWorstCaseLabel, worstCase.limit === 'high' ? words.noLimitValue : codeSpan(worstCase.limit), gradeValue(view, worstCase.worstCase, person)],
    [words.policyFileRow, words.none, words.none],
  ]);
  // The name of a finding from its number in `view.names`, with no link and no words after it, also for a finding the review does not show (R7, R9 of the minor findings in the posted review).
  const name = (id: string): string => {
    const named = view.names.get(id);
    return `${words.findingLabel} ${named?.kind === 'finding' ? String(named.number) : '?'}`;
  };
  const answers = used.length === 0 ? [] : [factsLine([
    [words.answersUsedLabel, valueList(used.slice(0, maxNamedAnswers).map((given) => `${name(given.finding)}: ${words.optionLabel} ${String(given.option + 1)}, ${words.optionValues[given.edits ? 'edits' : 'keeps']}`))],
    ...(used.length > maxNamedAnswers ? [[words.otherAnswersLabel, String(used.length - maxNamedAnswers)] as const] : []),
  ])];
  return [[head], [words.policyMeanings[policy]], [words.approvalNotices[approvalSourceOf(approval)]], unconfirmedLine(view, approved, say), details(words.approvalMoreSummary, table, answers, leftBySettingLine(view, findings), [notUsedLine(view, policy, approval)], looksItems(view), repositoryLine(view, say))];
}

/**
 * The line of the facts not confirmed of an approval under a policy that
 * sets no limit for the worst case (R5, TD5 of a policy that approves with
 * any worst case), none when `unconfirmedOfApproval` counts none: that
 * count, a link to where to look but in the floor (`say` null), which
 * lists no fact; the worst case; and the 2 fixed sentences, in their form
 * for one fact or for more. Each value is a number, a grade or a fixed
 * text, so the line has a length no run decides.
 */
function unconfirmedLine(view: FormView, approved: ApprovedDecision, say: Speaker | null): string[] {
  const count = unconfirmedOfApproval(view, approved);
  if (count === 0) return [];
  const { words } = view;
  const number = say === null ? String(count) : `[${String(count)}](#${looksAnchor})`;
  return [`${factsLine([[words.unconfirmedLabel, number], [words.riskWorstCaseLabel, codeSpan(approved.worstCase.worstCase)]])} ${words.unconfirmedNotices[count === 1 ? 'one' : 'many']}`];
}

/**
 * The line of the approval block on the findings a setting leaves (R15 of
 * what a review asks), none when the decision names none: their count by
 * severity with the numbers of `maxNamedAnswers` of them and the count of
 * the others, the settings with their layers, and how many have an
 * origin a person recorded in the run and how many a carried one.
 */
function leftBySettingLine(view: FormView, findings: ApprovedDecision['findings']): string[] {
  const left = leftBySettingOf(findings);
  if (left.length === 0) return [];
  const { words } = view;
  const severityOf = (id: string): string | undefined => view.findings.find((finding) => finding.finding.id === id)?.finding.severity;
  const named = left.slice(0, maxNamedAnswers).map((entry) => `${words.findingLabel} ${String(view.brief.numbers.get(entry.finding) ?? '?')}`);
  const settings = [...new Map(left.map((entry) => [`${entry.setting} ${entry.value} ${entry.layer}`, entry])).values()].map((entry) => `${codeSpan(entry.setting)} = ${codeSpan(entry.value)}, ${words.layers[entry.layer]}`);
  return [factsLine([
    [words.approvalLeftLabel, `${String(left.length)} (${severityCounts(left.map((entry) => severityOf(entry.finding)))}): ${valueList(named)}`],
    ...(left.length > maxNamedAnswers ? [[words.approvalLeftLabels.others, String(left.length - maxNamedAnswers)] as const] : []),
    [words.approvalLeftLabels.settings, valueList(settings)],
    [words.approvalLeftLabels.person, String(left.filter((entry) => entry.source === 'person').length)],
    [words.approvalLeftLabels.carried, String(left.filter((entry) => entry.source === 'carried').length)],
  ])];
}

/**
 * The count of each severity in `severityOfEach`, worst first and the
 * ones with none left out, as `critical 1, major 2`; empty when no entry
 * has a severity. Both lines of the approval block that count findings by
 * severity list them with it.
 */
function severityCounts(severityOfEach: readonly (string | undefined)[]): string {
  return valueList(severities.flatMap((severity) => {
    const count = severityOfEach.filter((each) => each === severity).length;
    return count === 0 ? [] : [`${severity} ${String(count)}`];
  }));
}

/** What the policy did not use (R9 of the review that approves): the findings left as is, by severity; with a policy that does not weigh a minor finding, `minor-ok` and `minor-ok-any-worst-case`, the minor findings it does not weigh, by decision; and beside a person's grade, deep-review's own grade and worst case, or that it has none. */
function notUsedLine(view: FormView, policy: ApprovingPolicy, approval: ApprovalDecision): string {
  const { words } = view;
  const bySeverity = (findings: readonly FindingView[]): string => {
    const counts = severityCounts(findings.map((finding) => finding.finding.severity));
    return counts === '' ? '0' : `${String(findings.length)} (${counts})`;
  };
  const left = view.findings.filter((finding) => finding.decision?.decision === 'leave');
  const minor = view.findings.filter((finding) => finding.finding.severity === 'minor' && finding.decision !== null && finding.decision.decision !== 'leave');
  // A minor finding a setting leaves is counted under a label of its own, not by its decision (R15 of what a review asks), by the demand the approval used.
  const bySetting = minor.filter((finding) => finding.demand.current.reason === 'setting').length;
  const byDecision = minor.filter((finding) => finding.demand.current.reason !== 'setting');
  const minorFacts = approvingPolicies[policy].severities.includes('minor') ? [] : [[words.notUsedLabels.minor, valueList([...(['fix', 'ask', 'fix-against-rule'] as const).map((value) => `${words.decisionValues[value]} ${String(byDecision.filter((finding) => decisionValue(finding) === value).length)}`), ...(bySetting === 0 ? [] : [`${words.leftBySettingValue} ${String(bySetting)}`])])] as const];
  const { grade, graded } = approval.conditions;
  const worstCase = approval.conditions['worst-case'];
  const assessor = graded?.source !== 'person' ? [] : [[words.notUsedLabels.assessor, grade?.assessor == null || worstCase?.assessor == null ? words.noAssessorGrade : `${codeSpan(grade.assessor)}, ${codeSpan(worstCase.assessor)} (${words.notUsedValue})`] as const];
  return factsLine([[words.notUsedLabels.left, bySeverity(left)], ...minorFacts, ...assessor]);
}

/** The fixed line of the checks: in a run that continued into its fix pass, the notice that the fix pass runs them, and otherwise that no check ran. */
function checksLine(view: FormView): string {
  const { words } = view;
  return view.fixPass === 'continued' ? words.noCheckContinued : factsLine([[words.checksRunLabel, words.none]]);
}

/** Context and missing code share a gap kind but need distinct labels. */
function gapLabels(view: FormView): string[] {
  const { words } = view;
  return [...new Set(view.brief.notExamined.map(({ facts }) =>
    facts.kind === 'related' && facts.form === 'context' ? words.contextLabel : words.gapLabels[facts.kind]))];
}

/** The reasons to look and what the review did not examine, as the approval block gives them (R9 of the review that approves), each an item of a list (R14 of the review body that gives the status first): each condition that holds by its label, with the fixes on a PLAUSIBLE verdict and those on one CONFIRMED in part, or that none holds or none was judged; that no check ran, or that the fix pass runs them; each kind of gap by its label, or none; and the changed paths `scope.exclude` excluded, with the layer that set it, only when it excluded one. */
function looksItems(view: FormView): string[] {
  const { words } = view;
  const reasons = lookReasonsOf(view);
  const held = reasons.filter((reason) => reason.kind === 'condition').map((reason) => lookLabel(view, reason));
  const others = reasons.filter((reason) => reason.kind !== 'condition').map((reason) => lookLabel(view, reason));
  const kinds = gapLabels(view);
  const excluded = view.scope.excluded.count;
  const layer = view.review.configuration.settings?.layers['scope.exclude'] ?? null;
  // A label of a condition is a sentence in bold, which ends the fact, so it takes no period of its own.
  const looks = held.length > 0 ? labeledValue(words.conditionsLabel, held.join(' ')) : factsLine([[words.conditionsLabel, noConditionsValue(view)]]);
  return [
    [looks, ...others].join(' '),
    checksLine(view),
    factsLine([[words.gapsLabel, kinds.length === 0 ? words.none : valueList(kinds)]]),
    ...(excluded === 0 ? [] : [factsLine([[words.gapLabels.excluded, String(excluded)], ...(layer === null ? [] : [[words.setByLabel, words.layers[layer]] as const])])]),
  ].map((item) => `- ${item}`);
}

/** Where the engine read the repository's file (R9 of the review that approves): its path (R14 of the review body that gives the status first), the commit, and the base branch through the cleaning but in the floor; or that the base holds no such file, or that the run skipped it; then the value of `review.approval` in the file that the run did not follow, and whether the file gives other patterns for `scope.exclude`. */
function repositoryLine(view: FormView, say: Speaker | null): string[] {
  const { words } = view;
  const settings = view.review.configuration.settings;
  if (settings === null) return [];
  const { repository } = settings;
  const read = repository.state === 'read' && repository.commit !== null
    ? [[words.policyReadAtLabel, codeSpan(shortCommit(repository.commit))] as const, ...(say === null ? [] : [[words.baseBranchLabel, say.code(view.pullRequest.baseRef)] as const])]
    : [[words.policyReadAtLabel, words.repositoryFileValues[repository.state === 'skipped' ? 'skipped' : 'absent']] as const];
  const notFollowed = settings.notFollowed as readonly { readonly name: string; readonly repository: unknown }[];
  const value = notFollowed.find((entry) => entry.name === 'review.approval')?.repository;
  const policies: readonly unknown[] = approvalPolicies;
  return [factsLine([
    [words.policyFileLabel, codeSpan(repositoryConfigPath)],
    ...read,
    ...(policies.includes(value) ? [[words.repositoryValueLabel, codeSpan(value as string)] as const] : []),
    ...(notFollowed.some((entry) => entry.name === 'scope.exclude') ? [[words.excludeDiffersLabel, words.yesNo.yes] as const] : []),
  ])];
}

/**
 * The line of no approval of a comment of a run with an approving policy
 * (R11, PD21 of the review that approves), none for any other review:
 * that it gives no approval, the policy, and the label of each condition
 * that is not true, in the order of the decision; the findings with their
 * count and what the policy requires, and the grade and the worst case
 * with the limit. It names no finding, no login and no path, so it has a
 * length no run decides and the floor holds it whole.
 */
function noApprovalLine(view: FormView): string[] {
  const decided = decidedApproval(view);
  if (decided?.event !== 'COMMENT') return [];
  const { words } = view;
  const { approval } = decided;
  const { conditions } = approval;
  const person = conditions.graded?.source === 'person';
  const items = approval.reasons.flatMap((reason) => {
    if (reason === 'policy-never') return [];
    // The findings are labeled by the policy: under `minor-ok` only a critical or major finding prevents the approval, and the count is of those.
    if (reason === 'findings') {
      const label = words.findingsReasonLabels[approval.policy];
      return [conditions.findings === null ? label : `${label}: ${String(conditions.findings.findings.length)} (${words.requiresNone})`];
    }
    if (reason === 'policy-file') return [words.policyFileReasonLabels[policyFileCase(view.scope)]];
    const label = words.approvalReasonLabels[reason];
    if (reason === 'grade' && conditions.grade !== null) return [`${label}: ${gradeValue(view, conditions.grade.grade, person)} (${words.requiresLimit} ${codeSpan(conditions.grade.limit)})`];
    const worstCase = conditions['worst-case'];
    if (reason === 'worst-case' && worstCase !== null) return [`${label}: ${gradeValue(view, worstCase.worstCase, person)} (${words.requiresLimit} ${codeSpan(worstCase.limit)})`];
    return [label];
  });
  return [factsLine([[words.approvalLabel, words.approvalValues['not-given']], [words.policyLabel, codeSpan(approval.policy)], [words.notMetLabel, items.join('; ')]])];
}

/**
 * Which case of the repository's file the line of no approval gives for
 * the reason `policy-file` (PD22 of the review that approves): the change
 * edits it when its files or the paths it excluded name it, even if the
 * run also leaves paths it excluded unnamed; else, when it leaves some
 * unnamed, the file can be among them, which the run cannot tell.
 */
export function policyFileCase(scope: FormView['scope']): 'edits' | 'unnamed' {
  const named = scope.files.some((file) => file.path === repositoryConfigPath) || scope.excluded.paths.includes(repositoryConfigPath);
  return named || scope.excluded.count === scope.excluded.paths.length ? 'edits' : 'unnamed';
}

/** The fixed sentence on trust of an approving review (R10 of the review that approves), none for any other. */
function approvalTrust(view: FormView): string[] {
  const approved = approvedOf(view);
  return approved === null ? [] : [view.words.approvalTrust[approvalSourceOf(approved.approval)]];
}

/**
 * The status table (R2 of the review body that gives the status first),
 * which the body and the floor give below the heading: one row of 5
 * cells, each a number or a value of a closed list with more counts in
 * parentheses, a count of 0 left out. The findings that need something of
 * a person, by `needOf` and so by the demand as it stands, with the count
 * of each need; the findings to fix, to ask and to leave as is, by the
 * demand as decided, which the writer's summary reads (PD2), the fixes by
 * severity, the questions answered with an option, and the list for a
 * later change; and the grade of the risk with the worst case when it
 * differs and a person's grade, or the fixed value of a run with no grade
 * of deep-review's. Below it, when an answer or an origin of a person
 * changed the demand of a finding after the writer wrote, the counts of
 * the demand as it stands, with the findings an origin changed as links
 * except at the floor (R1 of the consistency fixes of the review on a
 * pull request); then the notice of a run that went on into its fix pass
 * (PD12).
 */
function statusLines(view: Page): string[][] {
  const { words, decided } = view;
  const counted = (count: number, parts: readonly string[]): string => (parts.length === 0 ? String(count) : `${String(count)} (${valueList(parts)})`);
  const needs = view.findings.map(needOf);
  const waiting = needs.filter((need) => need !== 'nothing');
  const byNeed = waitingNeeds.flatMap((need) => {
    const count = needs.filter((each) => each === need).length;
    return count === 0 ? [] : [labeledValue(words.needValues[need], String(count))];
  });
  const fixes = severityCounts(decided.fixSeverities);
  const answered = view.findings.filter((finding) => acts(finding) && finding.decision?.decision === 'ask' && answeredQuestion(finding)).length;
  const cells = [
    counted(waiting.length, byNeed),
    counted(decided.fix, fixes === '' ? [] : [fixes]),
    counted(decided.ask, answered === 0 ? [] : [labeledValue(words.statusWords.answered, String(answered))]),
    counted(decided.leave, decided.later === 0 ? [] : [labeledValue(words.statusWords.later, String(decided.later))]),
    riskCell(view),
  ];
  const table = factsTable([words.waitingLabel, words.counts.fix, words.counts.ask, words.counts.leave, words.riskGradeLabel], [cells]);
  const changed = view.findings.filter((finding) => lateChangeOf(view, finding) !== null);
  const diverges = changed.length > 0 || view.findings.some((finding) => finding.demand.current.kind !== finding.demand.decided.kind);
  const current = words.currentDemandLabels;
  const currentLine = !diverges ? [] : [[factsLine([
    [current.fixNow, String(view.findings.filter(editsNow).length)],
    [current.openQuestions, String(view.findings.filter(openQuestion).length)],
    [current.needsNewReview, String(view.findings.filter(contradictedNow).length)],
    // The links leave at the floor, which holds no list whose length a run decides (RK3 of the consistency fixes).
    ...(view.leftOut.floor || changed.length === 0 ? [] : [[current.changedByOrigin, findingRefs(view, changed.map((finding) => finding.finding.number))] as const]),
  ])]];
  return [table, ...currentLine, ...notShownLines(view), view.fixPass === 'continued' ? [words.continuedNotice] : []];
}

/** The minor findings that the review does not show whose decision is `decision`. */
const notShownOf = (view: FormView, decision: 'fix' | 'ask'): FindingView[] => view.findings.filter((finding) => notShown(finding) && finding.decision?.decision === decision);

/**
 * The setting of the minor findings of `decision` as the run recorded it,
 * as one sentence of the words of its language: its name, its value, and
 * the words of the layer that gave it, which name the general setting when
 * that gave the value (R4, R5, R16 of the minor findings in the posted
 * review). Only a run that records the settings places a finding by them.
 */
function minorSettingFact(view: FormView, decision: 'fix' | 'ask'): string {
  const recorded = recordedMinorOf(view.review);
  if (recorded === null) throw new Error(`Run ${view.state.id} places a minor finding by a setting it did not record`);
  const { words } = view;
  const { value, layer, general } = recorded[decision];
  const layerText = general && layer !== 'default' ? words.generalLayers[layer] : words.layers[layer];
  return `${words.settingWords.label}: ${codeSpan(minorSettingNames[decision])} = ${codeSpan(value)}, ${words.settingWords.setBy} ${layerText}.`;
}

/**
 * The lines below the status table of the minor fixes and of the minor
 * questions that the review does not show, each with its count and its
 * setting, the fixes first; a line is absent when its count is 0 (R5 of
 * the minor findings in the posted review). The body and the floor give
 * them.
 */
function notShownLines(view: FormView): string[][] {
  return (['fix', 'ask'] as const).flatMap((decision) => {
    const count = notShownOf(view, decision).length;
    if (count === 0) return [];
    const lines = view.words.notShownLines;
    const sentences = decision === 'fix' ? [lines.fixNeeds, minorSettingFact(view, decision), lines.report] : [minorSettingFact(view, decision), lines.report, lines.answer];
    return [[[`${lines[decision]}: ${String(count)}${lines.countEnd}`, ...sentences].join(' ')]];
  });
}

/** The fact of the questions that the review does not show, as what needs a person and the floor give it, none when there are none (R6 of the minor findings in the posted review). */
function questionsNotShownFact(view: FormView): (readonly [string, string])[] {
  const count = notShownOf(view, 'ask').length;
  return count === 0 ? [] : [[view.words.questionsNotShownLabel, String(count)]];
}

/** The cell of the risk in the status table: deep-review's grade, with the worst case when it differs and a person's grade in parentheses; for a run whose assessment failed, the fixed value with a person's grade, which an approval can use (TD7); for an older run, its fixed value. */
function riskCell(view: FormView): string {
  const { words } = view;
  const { risk } = view.brief;
  if (risk.state === 'older') return words.statusWords.older;
  const person = risk.person === null ? [] : [labeledValue(words.statusWords.personGraded, risk.person.grade)];
  const [value, parts] = risk.state === 'failed'
    ? [words.statusWords.notAssessed, person]
    : [risk.grade, [...(risk.worstCase === risk.grade ? [] : [labeledValue(words.statusWords.worstCase, risk.worstCase)]), ...person]];
  return parts.length === 0 ? value : `${value} (${valueList(parts)})`;
}

/**
 * The notice of what happens next, by the demand as it stands, with the
 * command that applies the fixes; the notice of a contradicted decision,
 * which gives no `--fix` command; or the notice that nothing on the branch
 * needs to change (R1 of the consistency fixes of the review on a pull
 * request). None for a run with no finding. The summary and the floor
 * give them.
 */
function nextLines(view: FormView): string[][] {
  const { words } = view;
  if (view.findings.length === 0) return [];
  const asking = view.findings.some(asksNow);
  const contradicted = view.findings.some(contradictedNow);
  const next = !asking ? [] : view.fixPass === 'continued' ? [[words.nextNotices.continued]] : [[`${words.nextNotices['to-come']} ${factsLine([[words.fixCommandLabel, fixCommand(view)]])}`]];
  return [...next, ...(contradicted ? [[words.contradictedNextNotice]] : []), ...(asking || contradicted ? [] : [[words.nextNotices.nothing]])];
}

/** The words of the notes of a related tree, in the table of the form that shows it. */
export interface TreeNotes {
  readonly local: string;
  readonly unconfirmed: string;
  readonly owner: PullRequestWords['relatedOwnerNotes'];
}

/** The notes of a related tree that only a listed owner permitted: why each reader of the pull request can read its repository, as the record has it (R10, Table 2 of the design of the related repositories of a listed owner). */
function ownerNotes(view: FormView, related: RelatedState, repository: string, words: TreeNotes['owner']): string[] {
  const grounds = ownerGrounds(repository, pullRequestIdentity(view.pullRequest), related.readers);
  switch (grounds.kind) {
    case 'under-review':
      return [words['under-review']];
    case 'public':
      return [words.public];
    case 'internal':
      return [words[`internal-${grounds.reviewed}`], ...(grounds.otherOwner ? [words['other-owner']] : [])];
  }
}

/**
 * The related trees that a review names (R14 of a review that reads
 * related repositories): each tree by its identity and
 * commit, a link to the commit when its identity is on the host of the
 * pull request with 2 segments in its path, with a note for a commit a
 * local clone gave because the remote did not answer, for an
 * unconfirmed commit and for a tree that only a listed owner permitted;
 * none for a run with no tree. An identity holds only
 * the characters of its form, so it is shown as code as it is. The 2
 * forms give the same facts, each with its own words and its own marks
 * between the notes, so this gives the notes apart: those of the commit,
 * and those of a listed owner, which hold commas of their own.
 */
export function relatedTreesShown(view: FormView, words: TreeNotes): { readonly tree: string; readonly commit: readonly string[]; readonly owner: readonly string[] }[] {
  const related = view.review.related;
  const trees = related === null ? [] : treesAnyWorkerHad(related);
  return trees.map((tree) => {
    const base = repositoryWebBase(tree.entry.repository, view.pullRequest.host);
    const commit = tree.resolution.commit!;
    const text = codeSpan(`${tree.entry.repository}@${commit.slice(0, shownCommitLength)}`);
    const linked = base === null ? text : `[${text}](${base}/commit/${commit})`;
    const notes = [...(fromLocalFallback(tree) ? [words.local] : []), ...(isUnconfirmed(tree) ? [words.unconfirmed] : [])];
    const owner = permittedBy(related!, tree.entry) === 'owner' ? ownerNotes(view, related!, tree.entry.repository, words.owner) : [];
    return { tree: linked, commit: notes, owner };
  });
}

/** The line of the related trees below the last line, none for a run with no tree. */
function relatedTreesLine(view: FormView): string[] {
  const { words } = view;
  const shown = relatedTreesShown(view, { local: words.relatedLocalNote, unconfirmed: words.relatedUnconfirmedNote, owner: words.relatedOwnerNotes })
    .map(({ tree, commit, owner }) => (commit.length + owner.length === 0 ? tree : `${tree} (${[...commit, ...owner].join(owner.length === 0 ? ', ' : '; ')})`));
  return shown.length === 0 ? [] : [factsLine([[words.relatedTreesLabel, valueList(shown)]])];
}

/**
 * The notice of what was left out to fit (R6 of the review that always
 * posts), none when nothing was, as 2 blocks (PD17 of the review body
 * that gives the status first): the short fixed notice, then as facts
 * each piece left out whole, in the order the steps take them, the count
 * of each kind taken one finding at a time at the last state the order
 * left it in, the count of the comments that lost a piece, and the
 * command that prints a finding; then the fold that says where a reader
 * finds each kind of piece.
 */
function leftOutNotice(view: Page): string[][] {
  const { words, leftOut } = view;
  const whole = leftOut.wholes;
  const states = [...leftOut.findings.values()];
  const counts: Readonly<Record<Exclude<LeftOutKind, 'whole' | 'commentRecords' | 'commentTexts'>, number>> = {
    records: states.filter((state) => state === 'record').length,
    left: states.filter((state) => state === 'left').length,
    texts: states.filter((state) => state === 'text').length,
    lines: states.filter((state) => state === 'line').length,
  };
  const counted = [...(Object.keys(counts) as (keyof typeof counts)[]).filter((kind) => counts[kind] > 0).map((kind) => [words.leftOutLabels[kind], String(counts[kind])] as const), ...commentCounts(view)];
  if (whole.length === 0 && counted.length === 0) return [];
  const facts = factsLine([
    ...(whole.length === 0 ? [] : [[words.leftOutLabels.whole, valueList(whole.map((piece) => words.wholePieces[piece]))] as const]),
    ...counted,
    [words.reportCommandLabel, codeSpan(reportCommand(view, '<n>'))],
  ]);
  return [[`${words.leftOutNotice} ${facts}`], details(words.leftOutMoreSummary, [words.leftOutMore])];
}

/** The count of the comments that lost their record and of those that lost their text, each under its label and only when above zero, as the notice at the top of the body and the floor give them (R6, R7 of the review that always posts). */
function commentCounts(view: Page): (readonly [string, string])[] {
  const { words } = view;
  const counts = [[words.leftOutLabels.commentRecords, 'record'], [words.leftOutLabels.commentTexts, 'text']] as const;
  return counts.map(([label, piece]) => [label, view.commentsLeftOut.filter((comment) => comment.piece === piece).length] as const).filter(([, count]) => count > 0).map(([label, count]) => [label, String(count)] as const);
}

/**
 * The floor (R5, TD6 of the review that always posts): the body a
 * review posts when nothing less fits, which holds no text of a worker
 * and no text whose length a run decides. In this order: the heading
 * with the status table, the counts of the demand as it stands with no
 * link and the notice of a run that went on into its fix pass (R2, R3
 * of the status first); the approval; the notice in its form for the
 * floor, with the count of the comments that lost a piece and the
 * command that prints a finding; the notice of what happens next; the
 * heading of what needs a person, with the command that answers a
 * question or a fix and the count of the other findings that wait on a
 * person; the heading of where a person should look with its fixed
 * notice that nothing waits on its items, then each condition that
 * holds, as its label, or the fixed value that none holds or that none
 * was judged, the number of fixes on a PLAUSIBLE verdict and the number
 * of those on a verdict CONFIRMED in part, as the full body gives them
 * (R16 of the status first); the fixed line that no check ran in the
 * review, or that the fix pass runs the checks, then each kind of gap
 * the run has, as its label, or that it has none;
 * the heading of the other parts and the fold about the review, with
 * the findings by severity, the meanings that the first step of the
 * order takes from the full body, the tables of the verdicts and of how
 * the findings were checked, the notices about models, and the notice
 * that a model wrote the sentences when a comment posted with the floor
 * holds a text of the writer (R16 of the status first); the last line
 * with what the run reviewed, with no version of the runtime and no
 * model, which are strings the form does not bound; and the marker of
 * the publication, by which a stopped publication is found again.
 */
function floorBody(view: Page): string {
  const { words } = view;
  const notice = `${words.floorNotice} ${factsLine([...commentCounts(view), [words.reportCommandLabel, codeSpan(reportCommand(view, '<n>'))]])}`;
  const reasons = lookReasonsOf(view);
  // With no condition listed, the fixed label says that none holds or that none was judged, as the full body says it, so a run whose conditions were never judged does not read as one where none hold.
  const noCondition = reasons.some((reason) => reason.kind === 'condition') ? [] : [factsLine([[words.conditionsLabel, noConditionsValue(view)]])];
  const looks = [...noCondition, ...reasons.map((reason) => lookLabel(view, reason))].map((item) => `- ${item}`);
  // Every finding whose need is a choice to settle or a new review, even one with a reviewed departure or an answered question, since the floor lists no item that would name its need, so what needs a person names each finding the status table counts.
  const others = view.findings.filter((finding) => otherNeedOf(finding) !== null).length;
  // The questions the review does not show come first, as what needs a person gives them (R6 of the minor findings in the posted review).
  const floorNeeds = [...questionsNotShownFact(view), ...(others === 0 ? [] : [[words.otherNeedsLabel, String(others)] as const])];
  const kinds = gapLabels(view);
  // The fixed line that no check ran, or that the fix pass runs them, first, as the full body gives it, so the floor claims no coverage the run did not have.
  const gaps = [checksLine(view), ...(kinds.length === 0 ? [factsLine([[words.gapsLabel, words.none]])] : kinds)].map((item) => `- ${item}`);
  return blocks(
    [words.heading],
    ...statusLines(view),
    ...approvalBlock(view, null),
    noApprovalLine(view),
    [notice],
    ...nextLines(view),
    [words.needsHeading],
    answerLine(view),
    floorNeeds.length === 0 ? [] : [factsLine(floorNeeds)],
    [words.looksHeading],
    [words.looksNotice],
    looks,
    [words.notExaminedHeading],
    gaps,
    [words.othersHeading],
    aboutFold(view, { how: [[severityLine(view)]], meanings: meaningBlocks(view), trust: [...trustTables(view), ...modelNotes(view)] }),
    ...lastLines(view, null),
  ).join('\n');
}

/**
 * The core of the change (R1 to R4, R10, R11 of the core of the change on
 * the pull request): the writer's title, what the change does, why, the
 * sources of the reason as links, its diagram, and whose reading it is;
 * or the triage's title, account and reason as its recorded words, with
 * the sources, and that it is the triage's; or that the run has no
 * account, and why. Its text leaves only with the floor, and its diagram
 * with the step that leaves out the diagrams, where a notice of its own
 * stands in its place (R2 row 5 of the review that always posts).
 */
function coreSection(view: Page, say: Speaker): Section {
  const { words, core } = view;
  if (core.kind === 'none') return { lines: [words.coreHeading, '', words.coreNone[core.state]] };
  const noReason = [factsLine([[words.reasonLabel, words.noReason]])];
  if (core.kind === 'writer') {
    const { title, what, why, whyFrom, diagram } = core.core;
    const reason = why === null ? noReason : [`${words.whyLabel} ${sentenceText(say.prose(why))}`];
    const [first, ...more] = say.paragraphs(what);
    // Through the predicate the order reads, so the order and the core agree on whether the core shows a diagram.
    const fold = coreFold(view, say, { sources: whyFrom, paragraphs: more, diagram: coreDiagramShown(view) ? diagram : null });
    return { lines: blocks([words.coreHeading], [`**${say.prose(title)}**`], first === undefined ? [] : [first], reason, [words.coreWhoseWriter], fold) };
  }
  const { title, change } = core;
  // The triage's title, account and reason are its recorded words, under its label once, as the notice after them says.
  const reason = change.why === null ? noReason : [`${words.whyLabel} ${sentenceText(say.words(change.why))}`];
  const fold = coreFold(view, say, { sources: change.whyFrom, paragraphs: [], diagram: null });
  return { lines: blocks([words.coreHeading], [`${words.recorded.triage}: **${say.words(title)}**`], [paragraphText(say.words(change.what))], reason, [words.coreWhoseTriage], fold) };
}

/** What the fold of the core holds: the sources of the reason, the paragraphs after the first, and the diagram the core shows, or null for none. */
interface CoreMore {
  readonly sources: readonly string[];
  readonly paragraphs: readonly string[];
  readonly diagram: string | null;
}

/**
 * The fold of the core (R4 of the status first): the sources as links, the
 * paragraphs after the first and the diagram, under a title with the count
 * of each that is above 0; none when it holds nothing. A diagram the order
 * took leaves its notice in the fold and counts 0.
 */
function coreFold(view: Page, say: Speaker, more: CoreMore): string[] {
  const { words } = view;
  const sources = more.sources.length === 0 ? [] : [factsLine([[words.sourcesLabel, valueList(more.sources.map((source) => sourceLink(view, source, say)))]])];
  const drawn = more.diagram === null ? [] : view.leftOut.diagrams ? [words.coreDiagramCut] : [say.diagram(more.diagram)];
  const diagrams = more.diagram === null || view.leftOut.diagrams ? 0 : 1;
  const counts = ([['paragraphs', more.paragraphs.length], ['sources', more.sources.length], ['diagrams', diagrams]] as const).filter(([, count]) => count > 0);
  const title = counts.length === 0 ? words.coreMoreLabel : `${words.coreMoreLabel}. ${factsLine(counts.map(([key, count]) => [words.coreMoreLabels[key], String(count)]))}`;
  const parts = [sources, ...more.paragraphs.map((paragraph) => [paragraph]), drawn].filter((part) => part.length > 0);
  return parts.length === 0 ? [] : details(title, ...parts);
}

/** deep-review's two grades as one line of facts, the worst case when it differs from the grade (R10 of the risk of a change). */
const gradeFacts = (view: FormView, risk: Extract<BriefRisk, { readonly state: 'assessed' }>): string =>
  factsLine([[view.words.riskGradeLabel, risk.grade], ...(risk.worstCase === risk.grade ? [] : [[view.words.riskWorstCaseLabel, risk.worstCase] as const])]);

/** A person's grade as a labeled value with its note, a person's text that is cleaned as a worker's is, or none (R12 of the risk of a change). */
function personGradeLine(view: FormView, risk: Exclude<BriefRisk, { readonly state: 'older' }>, say: Speaker): string[] {
  const { words } = view;
  if (risk.person === null) return [];
  return [[factsLine([[words.personGradeLabel, risk.person.grade]]), ...(risk.person.note === null ? [] : [`${words.personNoteLabel}: ${sentenceText(say.words(risk.person.note))}`])].join(' ')];
}

/** The command that prints the brief of the run, with the risk and its reasons. */
const briefCommand = (view: FormView): string => codeSpan(`deep-review report --run ${shortRunId(view.state.id)} --brief`);

/**
 * Where a person should look (R9 of the status first; R10 to R14 of the
 * risk of a change), under its anchor: the fixed notice that nothing waits
 * on its items; for an assessed run, the two grades as facts, a person's
 * grade when one was recorded before the review is made, the writer's
 * text of what is at stake or, when its part is missing, the assessor's
 * sentence as its recorded words, and an item for each fact not confirmed
 * in the writer's sentence or the assessor's words; for a run whose
 * assessment failed, the fixed line that the risk was not assessed and a
 * person's grade under it; for an older run, its fixed line alone. Then
 * the reasons to look, after the fixed value that none holds or that none
 * was judged when no condition holds; then, for an assessed run, folded
 * the assessor's reasons as recorded, each file a link at the reviewed
 * head or at the merge base, or, when the order took the fold, the notice
 * and the command that prints them.
 */
function looksSection(view: Page, say: Speaker): Section {
  const { words } = view;
  const { risk } = view.brief;
  const head = [[`<a id="${looksAnchor}"></a>`], [words.looksHeading], [words.looksNotice]];
  const none = heldConditionsOf(view).length > 0 ? [] : [`- ${factsLine([[words.conditionsLabel, noConditionsValue(view)]])}`];
  if (risk.state !== 'assessed') {
    const grade = risk.state === 'older' ? [[words.riskOlder]] : [[words.riskNotAssessed], personGradeLine(view, risk, say)];
    return { lines: blocks(...head, ...grade, [...none, ...reasonsToLook(view, say)]) };
  }
  const written = view.risk;
  const text = written === null ? [[recordedWords(view, 'assessor', sentenceText(say.words(risk.summary)))]] : say.paragraphs(written.text).map((paragraph) => [paragraph]);
  const facts = risk.unconfirmed.map((entry, index) => {
    const said = written?.unconfirmed[index];
    if (said !== undefined) return `- ${words.notConfirmedLabel} ${sentenceText(say.prose(said))}`;
    const recorded = recordedWords(view, 'assessor', sentenceText(say.words(entry.fact)));
    return `- ${words.notConfirmedLabel} ${recorded} ${words.lookedLabel}: ${sentenceText(say.words(entry.looked))} ${words.effectLabel}: ${sentenceText(say.words(entry.effect))}`;
  });
  // The facts not confirmed and the reasons to look are one list, so it reads as the items of the section.
  const items = [...facts, ...none, ...reasonsToLook(view, say)];
  const reasons = risk.reasons.map((reason) => `- ${sentenceText(say.words(reason.fact))} ${factsLine([[words.filesShowLabel, valueList(reason.files.map((file) => fileLink(view, file, say)))]])}`);
  const fold = view.leftOut.riskReasons ? [`${words.riskReasonsCut} ${factsLine([[words.printCommandLabel, briefCommand(view)]])}`] : details(words.riskReasonsSummary, reasons);
  return { lines: blocks(...head, [gradeFacts(view, risk)], personGradeLine(view, risk, say), ...text, items, fold) };
}

/** The fixed sentence that a model chose the grade and no verifier examined it, where the review says how far to trust it, only for a review that shows a grade of deep-review's (R10 of the risk of a change). */
const riskTrust = (view: FormView): string[] => (view.brief.risk.state === 'assessed' ? [view.words.riskModelNotice] : []);

/** A path as the repository names a file: relative, with forward slashes and no empty, `.` or `..` name, and no drive. */
const repositoryPathLike = (path: string): boolean => path !== '' && !path.includes('\\') && !/^[A-Za-z]:/.test(path) && path.split('/').every((name) => name !== '' && name !== '.' && name !== '..');

/** A file a worker named, as code linked at the reviewed head, or at the merge base for one the change removed; as code alone when it is no path of the repository, or its cleaning changed it, so no link carries what the cleaning took out. */
export function fileLink(view: FormView, path: string, say: Speaker): string {
  const shown = say.code(path);
  if (!repositoryPathLike(path) || shown !== codeSpan(inlineText(path))) return shown;
  return `[${shown}](${fileSideUrl(view, path)})`;
}

/** The writer's sentences on a condition, or null when its answer kept none for it. */
export const writerConditionOf = (view: FormView, condition: ChangeConditionName): ConditionSentence | null => view.conditions?.find((entry) => entry.condition === condition) ?? null;

/** The conditions judged to hold, by the assessor or, in an older run, the triage, in the order of `changeConditions`; none for a run in which nobody judged them. */
export const heldConditionsOf = (view: FormView): HeldCondition[] => heldIn(view.brief.conditions.state === 'judged' ? view.brief.conditions : null);

/** The value of the conditions when none holds: none when someone judged them, not judged for a run in which nobody did; the approval block, the floor, the reasons to look and what needs a person each give it. */
const noConditionsValue = (view: FormView): string => (view.brief.conditions.state === 'judged' ? view.words.none : view.words.notJudged);

/** A reason to look, one item of where a person should look: a condition that holds, or the fixes whose verdict is PLAUSIBLE or CONFIRMED in part, under the label that says which. */
type LookReason = { readonly kind: 'condition'; readonly held: HeldCondition } | { readonly kind: 'fixes'; readonly label: string; readonly findings: readonly FindingView[] };

/** The reasons to look as data, one for each item `reasonsToLook` lists: each condition that holds, then the fixes on a PLAUSIBLE verdict, then those on a verdict CONFIRMED in part, each when there are any. */
function lookReasonsOf(view: FormView): LookReason[] {
  const fixes = (label: string, findings: readonly FindingView[]): LookReason[] => (findings.length === 0 ? [] : [{ kind: 'fixes', label, findings }]);
  return [
    ...heldConditionsOf(view).map((held): LookReason => ({ kind: 'condition', held })),
    ...fixes(view.words.plausibleFixesLabel, view.findings.filter(plausibleFix)),
    ...fixes(view.words.inPartFixesLabel, view.findings.filter(fixInPart)),
  ];
}

/** A reason to look in its short form, as the approval block and the floor list it: a condition by its label, the fixes on a verdict that is not CONFIRMED in full by their count. */
function lookLabel(view: FormView, reason: LookReason): string {
  switch (reason.kind) {
    case 'condition':
      return view.words.conditionLabels[reason.held.condition];
    case 'fixes':
      return factsLine([[reason.label, String(reason.findings.length)]]);
  }
}

/**
 * The reasons to look (R6, R8 of the core of the change on the pull
 * request), each a list item that nothing waits on: each condition the
 * assessor judged to hold, or in an older run the triage (R7 of the risk
 * of a change), under its label, with the writer's sentence on it; or,
 * when the writer could not explain it from the code, the writer's
 * sentence under its label and the judge's recorded words; or the judge's
 * recorded words alone; then the files that show it. Then
 * the fixes whose verdict is PLAUSIBLE, as one labeled value, and those
 * whose verdict is CONFIRMED in part, as another.
 */
function reasonsToLook(view: Page, say: Speaker): string[] {
  const { words } = view;
  const judge = view.brief.conditions.state === 'judged' ? view.brief.conditions.judge : 'triage';
  const item = (reason: LookReason): string => {
    if (reason.kind === 'fixes') return factsLine([[reason.label, valueList(reason.findings.map((finding) => findingRef(view, finding)))]]);
    const { condition, what, files } = reason.held;
    const judged = what === null ? [] : [recordedWords(view, judge, sentenceText(say.words(what)))];
    const given = writerConditionOf(view, condition);
    const text = given?.explanation !== null && given?.explanation !== undefined
      ? [sentenceText(say.prose(given.explanation))]
      : given?.unexplained !== null && given?.unexplained !== undefined
        ? [`${words.writerUnexplainedLabel}: ${sentenceText(say.prose(given.unexplained))}`, ...judged]
        : judged;
    return [words.conditionLabels[condition], ...text, ...(files.length === 0 ? [] : [factsLine([[words.filesShowLabel, valueList(files.map((file) => fileLink(view, file, say)))]])])].join(' ');
  };
  return lookReasonsOf(view).map((reason) => `- ${item(reason)}`);
}

/**
 * What needs a person (R2, R8; R5 of the status first): each question and
 * each fix against a written rule, its name a link only to a block the
 * body holds, its place and where its text is, with what else it needs
 * from a person, then the writer's text and its facts; the notice of how
 * a person answers with the command; and the line of the questions the
 * review does not show and of the other findings that wait on a person.
 * With no item, one line of facts: no question, or the count of the
 * questions the review does not show, no fix against a written rule, the
 * count of the reasons to look as a link to where a person should look,
 * or that there are none or that none was judged, and the other findings
 * that wait. A question the review does not show has no item (R6 of the
 * minor findings in the posted review).
 */
function needsSection(view: Page, say: Speaker): Section {
  const { words } = view;
  const item = (label: string, finding: FindingView, text: readonly string[], facts: readonly (readonly [string, string])[]): string => {
    const need = otherNeedOf(finding);
    const where = valueList([textPlace(view, finding), ...(need === null ? [] : [`${words.needsWord} ${words.needValues[need]}`])]);
    const place = finding.placement.location === null ? '' : ` - ${locationLink(view, finding.placement.location)}`;
    return `- ${[`**${label}: ${findingName(view, finding)}**${place} (${where}).`, ...text, factsLine(facts)].join(' ')}`;
  };
  const questions = view.findings.flatMap((finding) => {
    if (!asksQuestion(finding) || notShown(finding)) return [];
    const { question } = finding;
    const action = finding.written?.action ?? null;
    const text = action === null ? [recordedWords(view, 'decider', say.sentence(question.question))] : [sentenceText(say.prose(action))];
    return [item(words.questionItem, finding, text, questionFacts(view, finding))];
  });
  const departures = view.findings.flatMap((finding) => {
    const { departure } = finding;
    if (departure === null) return [];
    const written = finding.written?.fix?.departure ?? null;
    const text = written === null ? [`${words.ruleLabel}: ${recordedWords(view, 'decider', sentenceText(say.words(departure.rule)))}`] : [sentenceText(say.prose(written))];
    return [item(words.departureItem, finding, text, departureFacts(view, finding))];
  });
  const items = [...questions, ...departures];
  const others = otherNeeding(view).map(({ finding, need }) => {
    const place = finding.placement.location === null ? [] : [locationLink(view, finding.placement.location)];
    return `${findingName(view, finding)} (${valueList([words.needValues[need], ...place, textPlace(view, finding)])})`;
  });
  const other = others.length === 0 ? [] : [[words.otherNeedsLabel, valueList(others)] as const];
  const hidden = questionsNotShownFact(view);
  const after = [...hidden, ...other];
  if (items.length > 0) return { lines: blocks([words.needsHeading], items, answerLine(view), after.length === 0 ? [] : [factsLine(after)]) };
  const reasons = lookReasonsOf(view).length;
  const looks = reasons > 0 ? `[${String(reasons)}](#${looksAnchor})` : noConditionsValue(view);
  const questionsFact = hidden.length === 0 ? [[words.questionsLabel, words.none] as const] : hidden;
  return { lines: blocks([words.needsHeading], [factsLine([...questionsFact, [words.departuresLabel, words.none], [words.conditionsLabel, looks], ...other])]) };
}

/**
 * The notice of who answers a question or a departure and how, with the
 * command and the flags of the kinds that still have an open item, so an
 * answered question or a reviewed departure lists no flag; none when no
 * item is open (R2 of the consistency fixes of the review on a pull
 * request). The full body and the floor give it.
 */
function answerLine(view: FormView): string[] {
  const { words } = view;
  // A question the review does not show has no item, so no flag is given for it (R6 of the minor findings in the posted review).
  const shown = view.findings.filter((finding) => !notShown(finding));
  const questions = shown.some(openQuestion);
  const departures = shown.some(openDeparture);
  if (!questions && !departures) return [];
  const flags = [...(questions ? ['--option <k>'] : []), ...(departures ? ['--accept', '--reject'] : [])].map(codeSpan);
  return [`${words.bodyAnswerNotices[view.fixPass]} ${factsLine([[words.commandLabel, codeSpan(answerCommandText(view))], [words.flagsLabel, valueList(flags)]])}`];
}

/** A gap of what the review did not examine as facts under the label of its kind (R5, R8 of the review in the writer's words). */
function gapFacts(view: Page, gap: GapFacts, say: Speaker): string {
  const { words } = view;
  const labels = words.gapLabels;
  switch (gap.kind) {
    case 'angle':
      return factsLine([[labels.angle, codeSpan(gap.pass)]]);
    case 'unverified':
      return factsLine([
        ...(gap.findings.length === 0 ? [] : [[labels.unverified, findingRefs(view, gap.findings)] as const]),
        ...(gap.merged.length === 0 ? [] : [[words.mergedUnverifiedLabel, findingRefs(view, gap.merged)] as const]),
        ...(gap.others === 0 ? [] : [[words.otherCandidatesLabel, String(gap.others)] as const]),
      ]);
    case 'excluded': {
      const layer = view.review.configuration.settings?.layers['scope.exclude'] ?? null;
      return factsLine([[labels.excluded, String(gap.count)], [words.pathsLabel, valueList(gap.patterns.map((pattern) => say.code(pattern)))], ...(layer === null ? [] : [[words.setByLabel, words.layers[layer]] as const])]);
    }
    case 'oversized':
      return factsLine([[labels.oversized, valueList(gap.paths.map((path) => say.code(path)))]]);
    case 'check':
      return factsLine([[labels.check, codeSpan(gap.check)]]);
    case 'budget':
      return factsLine([[labels.budget, valueList(gap.steps.map((step) => codeSpan(step)))]]);
    case 'series':
      return factsLine([[labels.series, words.yesNo.yes]]);
    case 'documentation':
      return factsLine([[labels.documentation, codeSpan(gap.cause)]]);
    case 'workers':
      return factsLine([[labels.workers, String(gap.count)]]);
    case 'assessment':
      return factsLine([[labels.assessment, words.yesNo.yes]]);
    case 'candidate-limit':
      return factsLine([[labels['candidate-limit'], valueList(gap.searches.map((search) => words.searches[search]))], [words.searchLimitLabel, String(gap.limit)]]);
    case 'related':
      switch (gap.form) {
        case 'context':
          return factsLine([[words.contextLabel, say.code(gap.repository)], [words.relatedCauseLabel, words.contextCauses[gap.cause]]]) + ' ' + words.contextRepair;
        case 'entry':
          return factsLine([[labels.related, say.code(gap.repository)], [words.relatedCauseLabel, words.relatedCauses[gap.cause]]]);
        case 'list':
          return factsLine([[labels.related, valueList(gap.additions.map((addition) => say.code(addition.identity)))], [words.relatedCauseLabel, valueList([...new Set(gap.additions.map((addition) => words.relatedCauses[addition.cause]))])]]);
        case 'failure':
          return factsLine([[labels.related, words.none], [words.relatedCauseLabel, words.relatedCauses.failed]]);
      }
  }
}

/**
 * What the review did not examine (R11; R5 of the review in the writer's
 * words; R10 of the review body that gives the status first): the
 * writer's text; the checks line; each gap of the brief as facts under
 * the label of its kind, or that it has none; then the refuted
 * candidates, folded under their count, each with its place, the writer's
 * claim and reason or the finder's summary as its recorded words, or,
 * cut, their count and the notice as the last item of the list.
 */
function notExaminedSection(view: Page, say: Speaker): Section {
  const { words } = view;
  const gaps = view.brief.notExamined.map((gap) => gap.facts);
  const cut = view.leftOut.refuted;
  const count = view.refuted.length;
  const refutedLine = count === 0 || !cut ? [] : [`${factsLine([[words.refutedLabel, String(count)], [words.notListedLabel, String(count)]])} ${words.refutedCut}`];
  const items = [checksLine(view), ...(gaps.length === 0 ? [factsLine([[words.gapsLabel, words.none]])] : gaps.map((gap) => gapFacts(view, gap, say))), ...refutedLine].map((line) => `- ${line}`);
  const written = view.notExamined === null ? [] : say.paragraphs(view.notExamined).map((paragraph) => [paragraph]);
  if (count === 0 || cut) return { lines: blocks([words.notExaminedHeading], ...written, items) };
  const entries = view.refuted.map(({ candidate, claim, why }) => {
    const said = claim === null ? recordedWords(view, 'finder', sentenceText(say.words(candidate.summary))) : sentenceText(say.prose(claim));
    const refutedBecause = why === null ? factsLine([[words.evidenceLabel, words.inReport]]) : `${words.refutedWhyLabel} ${sentenceText(say.prose(why))}`;
    return `- ${candidatePlace(view, candidate)}: ${said} ${refutedBecause}`;
  });
  return { lines: blocks([words.notExaminedHeading], ...written, items, details(labeledValue(words.refutedSummary, String(count)), entries)) };
}

/** The 2 folded lists and the fold of what is the same in each review under their heading, so a reader does not read them as a part of what the review did not examine (R11 of the review body that gives the status first). */
const othersSection = (view: Page, say: Speaker): Section => ({ lines: blocks([view.words.othersHeading], laterFold(view, say), leftFold(view, say), aboutSection(view).lines) });

/**
 * What is the same in each review, with the tables of trust, as one fold
 * (R12 of the review body that gives the status first): what each role
 * does; the counts of the run as a table and the findings by severity;
 * the fixed diagram; what the verdicts, the severities, the grades of
 * the risk and the needs of a finding mean; then how far to trust the
 * review (`trustBlocks`). The step `static-explanation` takes what each
 * role does, the diagram and the meanings, which are the same in each
 * review; the counts and the trust stay. The title names the parts the
 * fold holds.
 */
function aboutSection(view: Page): Section {
  const { words, counts } = view;
  const labels = words.counts;
  const fixed = !view.leftOut.staticExplanation;
  const roles = fixed ? [view.brief.risk.state === 'older' ? words.rolesNoticeOlder : words.rolesNotice] : [];
  const table = factsTable([labels.candidates, labels.groups, labels.refuted, labels.kept, labels.merged, labels.findings], [[counts.candidates, counts.groups, counts.refuted, counts.kept, counts.merged, counts.findings].map(String)]);
  const diagram = fixed ? [fenced(howDiagram(view))] : [];
  return { lines: aboutFold(view, { how: [roles, table, [severityLine(view)], diagram], meanings: fixed ? meaningBlocks(view) : [], trust: trustBlocks(view) }) };
}

/** The fold of `aboutSection` and of the floor, its title the names of the parts that apply: how the review worked for one of its first blocks, what its words mean for the meanings, and how far to trust it for the tables and the notices. */
function aboutFold(view: FormView, parts: { readonly how: readonly (readonly string[])[]; readonly meanings: readonly (readonly string[])[]; readonly trust: readonly (readonly string[])[] }): string[] {
  const { words } = view;
  const holds = (part: readonly (readonly string[])[]): boolean => part.some((block) => block.length > 0);
  const names = [...(holds(parts.how) ? [words.aboutParts.how] : []), ...(holds(parts.meanings) ? [words.aboutParts.words] : []), ...(holds(parts.trust) ? [words.aboutParts.trust] : [])];
  return details(`${words.aboutLabel}: ${valueList(names)}`, ...parts.how, ...parts.meanings, ...parts.trust);
}

/** The findings by severity, which the table of the summary gave before the status table took its place: the critical ones apart from the major ones that `counts.major` includes, as that table gave them. */
function severityLine(view: FormView): string {
  const { words, counts } = view;
  const labels = words.counts;
  return factsLine([[labels.findings, String(counts.findings)], [labels.critical, String(counts.critical)], [labels.major, String(counts.major - counts.critical)], [labels.minor, String(counts.minor)]]);
}

/** What the verdicts and the severities mean, with what CONFIRMED in part means when a finding that the review shows has it (PD11 of the unconfirmed part of a merged finding), what the grades of the risk mean for a run with a grade of deep-review's, and what each need means when a finding waits on a person; not the values a severity is read from, which only a finding's reason names and the review does not show (R6 of the consistency fixes of the review on a pull request). Fixed texts, which the floor keeps. */
function meaningBlocks(view: FormView): string[][] {
  const { words, counts } = view;
  const meanings = [words.verdictMeanings, ...(counts.unverified === 0 ? [] : [words.unverifiedMeaning]), ...(view.findings.some((finding) => finding.inPart !== null && !notShown(finding)) ? [words.inPartMeaning] : []), words.severityMeanings].join(' ');
  const risk = view.brief.risk.state === 'assessed' ? [[words.riskMeanings]] : [];
  const needs = view.findings.some((finding) => needOf(finding) !== 'nothing')
    ? [[`- **${words.waitingLabel}**: ${words.needMeanings.waiting}`, ...waitingNeeds.map((need) => `- **${words.needValues[need]}**: ${words.needMeanings[need]}`)]]
    : [];
  return [[meanings], ...risk, ...needs];
}

/** The fixed diagram of how the review worked, its node texts from the table of words, with the pull request's number in the command that names the review. */
function howDiagram(view: FormView): string {
  const nodes = view.words.diagram;
  const review = `review --pr ${String(view.pullRequest.number)}`;
  const following = view.fixPass === 'continued'
    ? [`  W --> X["${nodes.continued}"]`, `  W --> P["${nodes.publish}"]`, `  P --> A["${nodes.answer}"]`]
    : [`  W --> P["${nodes.publish}"]`, `  P --> A["${nodes.answer}"]`, `  A --> X["${review} --fix: ${nodes.fixers}"]`];
  return [
    'flowchart TD',
    `  subgraph RV["${review}, ${nodes.done}"]`,
    `    F["${nodes.finders}"] --> V["${nodes.verifier}"]`,
    `    V --> D["${nodes.decider}"]`,
    `    D --> W["${nodes.writer}"]`,
    '  end',
    ...following,
  ].join('\n');
}

/** The areas the body gives: the writer's, or one under the label of the table with no diagram, for an answer that has none (R16). */
function areasOf(view: FormView, say: Speaker): { readonly title: string; readonly intro: string | null; readonly diagram: string | null; readonly findings: readonly FindingView[] }[] {
  const major = majorActing(view);
  if (view.areas === null) return [{ title: view.words.findingsArea, intro: null, diagram: null, findings: major }];
  return view.areas.map((area) => ({ title: say.prose(area.title), intro: say.prose(area.intro), diagram: area.diagram, findings: major.filter((finding) => area.findings.includes(finding.finding.id)) }));
}

/**
 * The short line of a finding (R6 of the status first): its name, a link
 * only to its block or item in the body; in parentheses its severity, its
 * decision, `PLAUSIBLE`, `CONFIRMED in part` and the mark of a finding no
 * verifier examined when they apply, what it needs from a person, and what
 * became of it when an answer or an origin of a person changed it; its
 * title; its place as a link to its line at the head; and where its text
 * is, or the command that prints it when its text is left out. Each part
 * is a fact or the writer's title, so code joins no fact into a sentence.
 */
function shortLine(view: Page, finding: FindingView, say: Speaker): string {
  const { words } = view;
  const need = needOf(finding);
  const values = [
    ...firstValues(view, finding),
    ...(need === 'nothing' ? [] : [`${words.needsWord} ${words.needValues[need]}`]),
    ...currentStatusFact(view, finding).map(([label, value]) => labeledValue(label, value)),
  ];
  const place = finding.placement.location === null ? '' : ` - ${locationLink(view, finding.placement.location)}`;
  return `**${findingName(view, finding)}** (${valueList(values)}): ${titleText(view, finding, say)}${place} (${textPlace(view, finding)})`;
}

/**
 * The summary and the findings (R6 of the status first): the writer's
 * summary; the notice of what happens next with the command that applies
 * the fixes; the major findings by area, each area's title, intro and
 * diagram, less what a cut takes, and the short line of each of its
 * findings; then the critical or major findings that did not act as
 * decided and, as their demand stands, ask for a fix, a question or a new
 * review, as links, so an answer or an origin of a person recorded after
 * the writer wrote hides none of them in a fold (R1 of the consistency
 * fixes of the review on a pull request); then the fold of the minor
 * findings. With no major finding that acts, the fixed notice that none
 * did when the review was written stands before those links, or the
 * notice that none asks when there are none.
 */
function findingsSection(view: Page, say: Speaker): Section {
  const { words } = view;
  const written = view.summary === null ? [] : say.paragraphs(view.summary).map((paragraph) => [paragraph]);
  const head = [[words.findingsHeading], ...written, ...nextLines(view)];
  const late = view.findings.filter(asksLate);
  const lateLine = late.length === 0 ? '' : factsLine([[words.lateMajorLabel, findingRefs(view, late.map((finding) => finding.finding.number))]]);
  if (majorActing(view).length === 0) return { lines: blocks(...head, [late.length === 0 ? words.noMajor : `${words.noMajorDecided} ${lateLine}`], minorFold(view, say)) };
  const diagrams = !view.leftOut.diagrams;
  // Once, since each call cleans the writer's titles and intros, and counts their secrets, again.
  const given = areasOf(view, say);
  const areas = given.flatMap((area) => {
    const lines = area.findings.map((finding) => `- ${shortLine(view, finding, say)}`);
    const intro = area.intro === null || area.intro === '' ? '' : ` ${sentenceText(area.intro)}`;
    return [[`**${sentenceText(area.title)}**${intro}`], ...(area.diagram === null || !diagrams ? [] : [[say.diagram(area.diagram)]]), lines];
  });
  const cut = !diagrams && areaDiagramsShown(view);
  return { lines: blocks(...head, ...areas, ...(late.length === 0 ? [] : [[lateLine]]), ...(cut ? [[words.areaDiagramsCut]] : []), minorFold(view, say)) };
}

/** The block of a finding in full: its anchor, its heading with the title one level under the section's, and the parts its comment would give (R1; R8 of the status first). */
function inFullBlock(view: Page, finding: FindingView, say: Speaker): string[] {
  return [`<a id="${findingAnchor(finding.finding.number)}"></a>`, '', firstLine(view, finding, say, 'heading'), '', ...joinedParts(findingParts(view, finding, say, 'block'))];
}

/**
 * The findings outside the diff (R8 of the status first; R1): under their
 * heading and the notice of why none has a line comment, each finding in
 * the body place that asks a person to act, in full, in the form of its
 * comment (a minor finding that a setting puts in the list of the minor
 * findings or leaves out of the review has no comment either, and is not
 * here: R4, R5 of the minor findings in the posted review); then, under a
 * label of their own, an item for each minor finding whose text was left
 * out, its short line with its anchor and the command that prints it,
 * apart from the blocks so no item falls under the heading of another
 * finding; then the count of those whose line was left out too (R2, R6 of
 * the review that always posts). A major finding whose text was left out
 * keeps its short line in its area. None when the body holds none of them.
 */
function outsideSection(view: Page, say: Speaker): Section {
  const { words } = view;
  const full = view.findings.filter(inFull);
  const shown = full.filter((finding) => shownAs(view, finding) === 'block');
  const items = full.filter((finding) => shownAs(view, finding) === 'item');
  const unlisted = full.filter((finding) => shownAs(view, finding) === 'none').length;
  if (shown.length + items.length + unlisted === 0) return { lines: [] };
  const blocksShown = shown.flatMap((finding, index) => [...(index === 0 ? [] : ['']), ...inFullBlock(view, finding, say)]);
  const list = items.length === 0 ? [] : [`${words.textsLeftLabel} ${words.textsLeftNotice}`, '', ...items.map((finding) => `- <a id="${findingAnchor(finding.finding.number)}"></a>${shortLine(view, finding, say)}`)];
  const count = unlisted === 0 ? [] : [`${factsLine([[words.notListedLabel, String(unlisted)]])} ${words.linesLeftNotice}`];
  return { lines: blocks([words.outsideHeading], [words.outsideNotice], blocksShown, list, count) };
}

/**
 * The fold of the minor findings that act (R7 of the status first): its
 * title gives their count, and how many are to fix and to ask by the
 * demand as decided; in it, one group for each reach that has a finding,
 * what a user sees, the code alone, then not given, each its label with
 * its count and the short lines of its findings in the order of rank.
 * When the order took the list, the same counts as one line of facts and
 * the notice in place of the fold. None when no minor finding acts.
 *
 * A finding the review does not show is not in it and not counted (R6 of
 * the minor findings in the posted review). A finding that the list holds
 * in full is its block, and the notices of R4 open the fold: one for each
 * setting that put a finding in it, and the last sentence, or the
 * sentence of R8 when the order took texts of the list. In each group the
 * blocks of the findings that wait on a person come first, then the other
 * blocks, then the short lines, each in the order of rank; a finding whose
 * text the order took is a short line with its anchor (R4, R8, TD7). Once
 * the order took the list, the blocks of the findings that wait on a
 * person stay in a fold of their own below the counts and the notice of
 * R8, which takes the place of the notice of before (TD10).
 */
function minorFold(view: Page, say: Speaker): string[] {
  const { words } = view;
  const minor = minorActing(view).filter((finding) => !notShown(finding));
  if (minor.length === 0) return [];
  const labels = words.minorLabels;
  const counts = (['fix', 'ask'] as const).map((decision) => [words.minorFoldLabels[decision], String(minor.filter((finding) => finding.decision?.decision === decision).length)] as const);
  // A finding whose kind the writer did not give is a group apart, after the code, not with it.
  const groups = (['user', 'code', 'none'] as const).map((kind) => [labels[kind], minor.filter((finding) => (finding.kind ?? 'none') === kind)] as const).filter(([, found]) => found.length > 0);
  const listed = minor.filter(inList);
  const block = (finding: FindingView): boolean => inList(finding) && shownAs(view, finding) === 'block';
  if (view.leftOut.minorIndex) {
    const countLine = [factsLine([[labels.total, String(minor.length)], ...counts.map(([label, count]) => [capitalized(label), count] as const), ...groups.map(([label, found]) => [label, String(found.length)] as const)])];
    const kept = listed.filter(block);
    if (kept.length === 0) return blocks(countLine, [words.minorCut]);
    return blocks(countLine, [words.minorNeedCut], details(words.minorNeedSummary, ...kept.map((finding) => inFullBlock(view, finding, say))));
  }
  const title = `${labeledValue(labels.total, String(minor.length))} (${valueList(counts.map(([label, count]) => labeledValue(label, count)))})`;
  return details(title, ...minorListNotices(view, listed), ...groups.flatMap(([label, found]) => {
    const shown = found.filter(block);
    const lines = found.filter((finding) => !block(finding));
    return [
      [factsLine([[label, String(found.length)]])],
      ...[...shown.filter(waitsOnPerson), ...shown.filter((finding) => !waitsOnPerson(finding))].map((finding) => inFullBlock(view, finding, say)),
      lines.map((finding) => `- ${inList(finding) ? `<a id="${findingAnchor(finding.finding.number)}"></a>` : ''}${shortLine(view, finding, say)}`),
    ];
  }));
}

/**
 * The notices that open the list of the minor findings when it holds a
 * finding in full (R4 of the minor findings in the posted review): one for
 * each setting that put a finding in it, the fixes first, each with the
 * setting as the run recorded it, then the last sentence; or, when the
 * order took the texts of some of them, the sentence of R8 with their
 * count in its place. None when the list holds no finding in full.
 */
function minorListNotices(view: Page, listed: readonly FindingView[]): string[][] {
  if (listed.length === 0) return [];
  const { words } = view;
  const decisions = (['fix', 'ask'] as const).filter((decision) => listed.some((finding) => finding.decision?.decision === decision));
  const cut = listed.filter((finding) => shownAs(view, finding) === 'item').length;
  return [...decisions.map((decision) => [`${words.minorListNotices[decision]} ${minorSettingFact(view, decision)}`]), [cut === 0 ? words.minorListNotices.texts : `${words.minorTextsCut.before} ${String(cut)}${words.minorTextsCut.after}`]];
}

/**
 * The findings left as is, folded (R2 of the review in the writer's
 * words; R4 of the settled choice): each with the writer's title and
 * reason, or the ranking's summary and the decider's grounds as recorded
 * words; its facts with the reason of the closed list and the finding
 * that supersedes it; the steps that settled its choices; its line; and
 * the decision as recorded. A finding that a `left` step of the order
 * took is not listed, and is counted, with the notice, in place of the
 * listed ones; one that waits on a person leaves last, in row 9 of R2 of
 * the review that always posts.
 */
function leftFold(view: Page, say: Speaker): string[] {
  const { words } = view;
  return listFold(view, say, leftAsIs(view).filter((finding) => !listedLater(finding)), { summary: words.leftSummary, cut: words.leftCut });
}

/**
 * The list for a later change (R12 of what a review asks), under the
 * heading of the other parts and before the findings left as is (R11 of
 * the review body that gives the status first): each finding the list holds by
 * its demand as decided, in the block of a finding left as is, with the
 * notice of its setting; one that a `left` step of the order took is
 * counted, with the notice, in place of the listed ones. None for a run
 * that lists no finding.
 */
function laterFold(view: Page, say: Speaker): string[] {
  const { words } = view;
  return listFold(view, say, view.findings.filter(listedLater), { summary: words.laterSummary, cut: words.laterCut });
}

/**
 * A list of findings in the block of one left as is, as one fold under
 * its name and count, with no heading of its own (R11 of the review body
 * that gives the status first); the count of those a step of the order
 * took and the notice `cut` close the fold. With each finding taken, the
 * list is one line of its name, that count and the notice; none for no
 * finding.
 */
function listFold(view: Page, say: Speaker, findings: readonly FindingView[], words: { readonly summary: string; readonly cut: string }): string[] {
  if (findings.length === 0) return [];
  const shown = findings.filter((finding) => shownAs(view, finding) === 'block');
  const others = findings.length - shown.length;
  if (shown.length === 0) return [`${factsLine([[words.summary, String(others)]])} ${words.cut}`];
  const cutNotice = others === 0 ? [] : [`${factsLine([[view.words.notListedLabel, String(others)]])} ${words.cut}`];
  return details(labeledValue(words.summary, String(findings.length)), [view.words.noCommentNotice], ...shown.map((finding) => leftBlock(view, finding, say)), cutNotice);
}

/**
 * The block of a finding left as is in the fold of its list (R2 of the
 * review in the writer's words; R4 of the settled choice). A question, and
 * a fix confirmed in part that the review asks for as its demand stands,
 * such as one that an origin of a person brought back, say below the
 * verdict what is not confirmed (R4 of the unconfirmed part of a merged
 * finding); a finding that the review still leaves has the mark alone.
 */
function leftBlock(view: Page, finding: FindingView, say: Speaker): string[] {
  const { words } = view;
  const content = decisionContent(finding, 'recorded-details');
  const leave = finding.decision?.decision === 'leave' ? finding.decision : null;
  const by = leave?.leave.supersededBy ?? null;
  const byFinding = by === null ? null : view.findings.find((candidate) => candidate.finding.id === by || candidate.finding.merged.includes(by)) ?? null;
  const restoredInPart = finding.inPart !== null && finding.decision?.decision === 'fix' && editsNow(finding);
  const reason = leave === null ? [] : [[words.reasonLabel, words.leaveReasons[leave.leave.reason]] as const, ...(byFinding === null ? [] : [[words.supersededByLabel, findingRef(view, byFinding)] as const])];
  const why = finding.left !== null ? [[`${words.leftWhyLabel} ${sentenceText(say.prose(finding.left.why))}`]] : leave === null ? [] : [[`${words.leftWhyLabel} ${recordedWords(view, 'decider', say.sentence(leave.grounds))}`]];
  return blocks(
    [`<a id="${findingAnchor(finding.finding.number)}"></a>`],
    [firstLine(view, finding, say, 'bold')],
    [needLine(view, finding, reason)],
    placeLine(view, finding, true),
    rankingLine(view, finding, say),
    ...why,
    ...settingNoticeLines(view, finding, say),
    ...lateOriginLines(view, finding, say),
    ...lateAnswerSettingLines(view, finding),
    finding.departure === null && content.listApproach !== null ? [`${words.actionLabel} ${recordedWords(view, 'decider', say.sentence(content.listApproach))}`] : [],
    ...questionBlocks(view, finding, say, 'block', content),
    ...departureBlocks(view, finding, say, 'block', content),
    ...settledFacts(view, finding),
    [verdictLine(view, finding)],
    finding.question !== null || restoredInPart ? unconfirmedReason(view, finding, say, 'inline') : [],
    finding.left === null ? choiceRecord(view, finding, say) : recordBlocks(view, finding, say, 'inline', content),
  );
}

/**
 * The choices beside a decision, each verifier's choice and the one that
 * settles it as recorded words under their labels, in its record or alone
 * where the writer gave no text; none when its verifiers named none and
 * it settles none. A settlement of one verifier's choice, or of none, is
 * one list item; one of several is the item, with each verifier's choice
 * an item nested under it.
 */
function choiceRecord(view: FormView, finding: FindingView, say: Speaker, only: 'all' | 'open' = 'all'): string[] {
  const { words } = view;
  return choicesShown(finding.choices, finding.decision?.settled ?? []).filter((shown) => only === 'all' || shown.settled === null).flatMap((shown) => {
    const settled = shown.settled === null
      ? labeledValue(words.settledChoiceLabel, words.notSettled)
      : `${words.settledChoiceLabel}: ${say.sentence(shown.settled.choice)} ${factsLine([[words.settledByLabel, words.settleSteps[shown.settled.by]]])} ${words.sourceLabel}: ${say.sentence(shown.settled.source)}`;
    const verifiers = shown.verifiers.map((choice) => `${words.verifierChoiceLabel}: ${say.sentence(choice)}`);
    return verifiers.length > 1 ? [`- ${settled}`, ...verifiers.map((choice) => `  - ${choice}`)] : [`- ${[...verifiers, settled].join(' ')}`];
  });
}

/** The parts of the writer's answer that this review lacks, by the names of the table and each finding as a link: dropped by the checks, or absent from an older answer, and only where the review would show one. */
function missingParts(view: Page): string[] {
  const { words } = view;
  const recorded = view.recorded;
  if (recorded === null) return [];
  const parts: WriterPart[] = [];
  if (view.core.kind !== 'writer') parts.push('core');
  if (view.brief.risk.state === 'assessed' && view.risk === null) parts.push('risk');
  if (heldConditionsOf(view).length > 0 && view.conditions === null) parts.push('conditions');
  if (view.summary === null) parts.push('summary');
  if (view.areas === null && majorActing(view).length > 0) parts.push('areas');
  if (leftAsIs(view).some((finding) => finding.left === null)) parts.push('left');
  if (view.refuted.some((line) => line.claim === null && line.why === null)) parts.push('refuted');
  if (view.notExamined === null) parts.push('not-examined');
  // A finding the review does not show has no text in it even when the writer wrote one, so its text is no part the review lacks.
  const findings = view.findings.filter((finding) => acts(finding) && !notShown(finding) && finding.explained.kind !== 'explained');
  return [...parts.map((part) => words.writerParts[part]), ...findings.map((finding) => findingRef(view, finding))];
}

/**
 * Whether the body with what is left out, or a comment, posts any text of
 * the writer (R7 of the review in the writer's words): the core, the risk, a
 * sentence on a condition, the summary, the areas when a major finding
 * acts, what the review did not examine, a refuted line or a finding left
 * as is still listed, or a finding's text. A frozen answer can post
 * none: a writer that completed its unit has its answer frozen even when
 * the checks dropped every part.
 */
function postsWriterText(view: Page): boolean {
  if (view.leftOut.floor) return view.findings.some((finding) => finding.placement.place === 'line' && postsFindingText(view, finding));
  return view.core.kind === 'writer'
    || (view.brief.risk.state === 'assessed' && view.risk !== null)
    || heldConditionsOf(view).some((entry) => writerConditionOf(view, entry.condition) !== null)
    || view.summary !== null
    || view.notExamined !== null
    || (view.areas !== null && view.areas.length > 0 && majorActing(view).length > 0)
    || (!view.leftOut.refuted && view.refuted.some((line) => line.claim !== null || line.why !== null))
    || leftAsIs(view).some((finding) => finding.left !== null && shownAs(view, finding) === 'block')
    || view.findings.some((finding) => postsNeedsText(finding) || (acts(finding) && postsFindingText(view, finding)));
}

/**
 * Whether the item of a finding under "What needs a person" posts a text
 * of the writer: a question's sentence of what it asks, or a departure's
 * text. `needsSection` lists every question and departure, wherever the
 * finding is and whatever the order took from it, until the floor.
 */
const postsNeedsText = (finding: FindingView): boolean => (asksQuestion(finding) && !notShown(finding) && (finding.written?.action ?? null) !== null)
  || (finding.departure !== null && (finding.written?.fix?.departure ?? null) !== null);

/**
 * Whether the review posts a text of the writer in the block, the line or
 * the comment of a finding that acts: its comment, unless only its facts
 * fit; its block in full, which gives the writer's reason for leaving it
 * unexplained; or, once its text is left out, its line, which holds the
 * writer's title, until its line leaves too. Its item under "What needs a
 * person", which stays after its line leaves, is counted apart, by
 * `postsNeedsText` in `postsWriterText`.
 */
function postsFindingText(view: Page, finding: FindingView): boolean {
  if (finding.placement.place === 'line') return !commentLostText(view, finding) && (finding.written !== null || (finding.explained.kind === 'unexplained' && finding.explained.reason !== null));
  const shown = shownAs(view, finding);
  if (finding.written !== null) return shown !== 'none';
  return finding.explained.kind === 'unexplained' && finding.explained.reason !== null && shown === 'block';
}

/**
 * How far to trust the review (R12; R7 of the review in the writer's
 * words), the last blocks of `aboutSection`: the verdicts, with how many
 * of the critical or major CONFIRMED ones were reproduced by running
 * them, and how the findings were checked, as tables; the candidates and
 * the refuted ones; that a model chose the grade of the risk, when one is
 * shown; the notice that a model wrote the sentences and the data is the
 * ledger's, when the review posts any text of the writer; the notice of a
 * run with no explanation; the parts of the writer's answer the review
 * lacks; and the findings answered after the writer wrote.
 */
function trustBlocks(view: Page): string[][] {
  const { words, counts } = view;
  const candidates = factsLine([[words.counts.candidates, String(counts.candidates)], [words.counts.refuted, String(counts.refuted)]]);
  const notes: string[][] = modelNotes(view);
  if (view.recorded === null) notes.push([words.noExplanation]);
  const missing = missingParts(view);
  if (missing.length > 0) notes.push([factsLine([[words.missingLabel, valueList(missing)]])]);
  // An answer is recorded on a complete run, and the explanation before the report, so every standing answer of an explained run came after it.
  if (view.recorded !== null) {
    const answered = [...standingAnswers(view.review).keys()].map((id) => view.brief.numbers.get(id)!);
    if (answered.length > 0) notes.push([factsLine([[words.answeredAfterLabel, findingRefs(view, [...new Set(answered)].sort((a, b) => a - b))]])]);
  }
  return [...trustTables(view), [candidates], ...notes];
}

/** The notices about models, as the fold about the review gives them in the full body and in the floor: that a model chose the grade of the risk, the notice of the approval, and that a model wrote the sentences when the review posts any text of the writer. */
function modelNotes(view: Page): string[][] {
  return [riskTrust(view), approvalTrust(view), ...(postsWriterText(view) ? [[view.words.modelNotice]] : [])];
}

/** The tables of the verdicts, with how many of the critical or major CONFIRMED ones were reproduced by running, and of how the findings were checked, as the fold about the review gives them in the full body and in the floor; none for a run with no finding. */
function trustTables(view: FormView): string[][] {
  const { words, counts } = view;
  if (counts.findings === 0) return [];
  const columns = words.verdictColumns;
  const unverified = counts.unverified === 0 ? [] : [columns.unverified];
  const verdicts = factsTable([columns.verdict, columns.findings, columns.major, columns.majorRan, ...unverified], [
    ['CONFIRMED', String(counts.confirmed), String(counts.majorConfirmed), String(counts.majorConfirmedRan), ...(counts.unverified === 0 ? [] : ['0'])],
    ['PLAUSIBLE', String(counts.plausible), String(counts.major - counts.majorConfirmed), '', ...(counts.unverified === 0 ? [] : [String(counts.unverified)])],
  ]);
  const bases = (['ran', 'traced', 'read'] as const).filter((basis) => counts.bases[basis] > 0).map((basis) => [words.basisValues[basis], String(counts.bases[basis])]);
  return [verdicts, factsTable([words.basisColumns.basis, words.basisColumns.findings], [...bases, ...(counts.noBasis === 0 ? [] : [[words.noBasisValue, String(counts.noBasis)]])])];
}

/**
 * The last lines (R9, R13; R3 of the review body that gives the status
 * first): the facts of the engine, the runtime and its models, the run,
 * the commits it reviewed, how many files changed between them and what
 * followed the review; the line of the related trees; then the marker of
 * the publication. The version the runtime gave and the models the
 * settings name are no text of the engine's, so they are cleaned, and the
 * floor (`say` null), which holds no text whose length a run decides,
 * leaves them out.
 */
function lastLines(view: FormView, say: Speaker | null): string[][] {
  const { configuration } = view.review;
  const { words } = view;
  const labels = words.lastLabels;
  const runtime = say === null ? [[labels.runtime, configuration.runtime] as const] : [[labels.runtime, `${configuration.runtime} ${say.words(configuration.version)}`] as const, [labels.models, valueList([say.words(configuration.models.strong), say.words(configuration.models.fast)])] as const];
  const last = factsLine([
    [labels.engine, `deep-review ${inlineText(view.input.engine)}`],
    ...runtime,
    [labels.run, codeSpan(shortRunId(view.state.id))],
    [labels.commits, `${shortCommit(view.scope.base)}..${shortCommit(view.scope.head)}`],
    [words.filesLabel, String(view.scope.files.length)],
    [words.afterLabel, words.afterValues[view.fixPass]],
  ]);
  return [[last], relatedTreesLine(view), [markerLine(publicationMarker(view.state.id, view.input.serial))]];
}

/** The last lines of the body (`lastLines`). */
function lastSection(view: Page, say: Speaker): Section {
  return { lines: blocks(...lastLines(view, say)) };
}

/**
 * The body with what `leftOut` names left out, and the secrets its
 * cleaning replaced, in the order of Table 1 of the review body that
 * gives the status first: the heading with the status table, the
 * approval and the notice of what was left out; the core of the change;
 * what needs a person; the summary and the findings; the findings outside
 * the diff; where a person should look; what the review did not examine;
 * the heading of the other parts, the list for a later change, the
 * findings left as is and the fold about the review; and the last lines.
 */
function renderBody(view: FormView, leftOut: LeftOut, commentsLeftOut: readonly CommentLeftOut[], cache: Map<string, Cleaned>): { readonly text: string; readonly secrets: number } {
  const say = speakerOf(view.input.machine, view.words, view.names, cache, citationLinksOf(view));
  const page: Page = { ...view, leftOut, commentsLeftOut };
  if (leftOut.floor) return { text: floorBody(page), secrets: 0 };
  const sections = [
    headingSection(page, say),
    coreSection(page, say),
    needsSection(page, say),
    findingsSection(page, say),
    outsideSection(page, say),
    looksSection(page, say),
    notExaminedSection(page, say),
    othersSection(page, say),
    lastSection(page, say),
  ].filter((section) => section.lines.length > 0);
  return { text: sections.map((section) => section.lines.join('\n')).join('\n\n'), secrets: say.secrets() };
}


/**
 * What the next step of the order can take from the body at most, the
 * bound by which `firstFit` renders no prefix it can prove over the limit
 * (OQ1 of the review that always posts): for a step that takes a piece of
 * a finding, its block in the body with nothing left out and its line,
 * the links to it that the body gives, each of which loses its target, and
 * what a step changes elsewhere, the counts and notices that a step can
 * drop (`stepElsewhere`); for a piece that leaves whole, no bound, so the
 * body is rendered after it.
 */
function stepBounds(view: FormView, order: readonly FitStep[], whole: string, cache: Map<string, Cleaned>): (step: number) => number {
  const say = speakerOf(view.input.machine, view.words, view.names, cache, citationLinksOf(view));
  const page: Page = { ...view, leftOut: nothingLeftOut, commentsLeftOut: [] };
  const links = new Map<string, number>();
  for (const [, number] of whole.matchAll(/\]\(#finding-(\d+)\)/g)) links.set(number!, (links.get(number!) ?? 0) + 1);
  const size = (lines: readonly string[]): number => lines.join('\n').length + 2;
  // A finding that the list of the minor findings holds in full has its block there (R8, TD10 of the minor findings in the posted review).
  const bounds = new Map(view.findings.filter((finding) => finding.placement.place === 'body' || inList(finding)).map((finding) => {
    const block = acts(finding) ? inFullBlock(page, finding, say) : leftBlock(page, finding, say);
    const link = (links.get(String(finding.finding.number)) ?? 0) * `[](#${findingAnchor(finding.finding.number)})`.length;
    return [finding.finding.id, size(block) + size([shortLine(page, finding, say)]) + link + stepElsewhere] as const;
  }));
  return (step) => {
    const taken = order[step]!;
    return 'finding' in taken ? bounds.get(taken.finding) ?? Infinity : Infinity;
  };
}

/**
 * The most that a step on one finding shortens the body beyond its block,
 * its line and the links to it: the facts of the notice at the top
 * whose count falls to none, the notice that a model wrote the sentences,
 * the label and the notice of the findings whose text is left out, the
 * blank lines of a section that empties, and the record line and the
 * command a step adds to a block before a later step takes the block. Each
 * is under a few hundred characters in each table of words, so this bound
 * is far above their sum.
 */
const stepElsewhere = 4_000;

/**
 * The review of a read-only run of a pull request, as `publish` posts it
 * (R9, R10, R12; R1, R2, R7 of the review that always posts): the body,
 * with the first prefix of `fitOrder` after which it fits left out, the
 * floor at the last, and the marker of the publication as its last line;
 * a comment on its line for each fix and each question that has one,
 * fitted alone, with the marker of its finding as its last line; the place
 * of each finding as the ledger records it; the count of the secrets the
 * cleaning replaced in what is posted; and what was left out to fit.
 */
export function pullRequestForm(input: PullRequestFormInput): PullRequestForm {
  const view = formViewOf(input);
  // The cleaned texts are kept between renders, which changes no result (OQ1 of the review that always posts).
  const cache = new Map<string, Cleaned>();
  const comments: FormComment[] = [];
  const commentsLeftOut: CommentLeftOut[] = [];
  let secrets = 0;
  // Each comment is fitted alone and before the body, whose notice counts the comments that lost a piece (R7, TD5 of the review that always posts).
  for (const finding of view.findings) {
    if (finding.placement.place !== 'line') continue;
    const rendered = commentOf(view, { ...finding, placement: finding.placement }, cache);
    comments.push(rendered.comment);
    if (rendered.leftOut !== null) commentsLeftOut.push({ finding: finding.finding.id, piece: rendered.leftOut });
    secrets += rendered.secrets;
  }
  // The order, the floor last, whose first prefix after which the body fits the form posts (R2, TD3 of the review that always posts).
  const order = fitOrder(view);
  const whole = renderBody(view, nothingLeftOut, commentsLeftOut, cache);
  const most = stepBounds(view, order, whole.text, cache);
  let body = whole;
  const made = firstFit(order.length, (prefix) => {
    body = prefix === 0 ? whole : renderBody(view, leftOutOf(order.slice(0, prefix)), commentsLeftOut, cache);
    return body.text.length;
  }, most, maxPostedLength);
  // The floor holds no text whose length a run decides, so a floor over the limit is a defect of the form (TD7 of the review that always posts).
  if (body.text.length > maxPostedLength) throw new Error(`The floor of the review of run ${view.state.id} is ${String(body.text.length)} characters, over the ${String(maxPostedLength)} a review posts`);
  return {
    body: body.text,
    comments,
    places: input.places.map(({ finding, place, reason }) => ({ finding, place, reason })),
    secrets: secrets + body.secrets,
    leftOut: { body: order.slice(0, made), comments: commentsLeftOut },
  };
}
