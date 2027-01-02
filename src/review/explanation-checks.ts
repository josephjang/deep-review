/**
 * The checks of the writer's answer (R19, TD9 of the review on the pull
 * request; R4, R10, R11, R13 of the review that reads as a report; R2,
 * R3, R5, R8, TD3, TD6 of the core of the change on the pull request):
 * what the engine can count in an answer, part by part, against what the
 * run holds it to. `explanation.ts` merges the checked answers and
 * records them, and `writer-task.ts` tells the next writer what failed.
 */
import { repositoryPath } from '../related/paths.ts';
import type { ScopeState } from '../checkpoint/events.ts';
import { conditionsOf, type ExplanationVersion, type JudgedConditions, type ReviewState } from '../checkpoint/review-fold.ts';
import { blobsRaw, treeEntries, type TreeEntry } from '../scope/git.ts';
import type { Account, AnyWriterOutput, Area, CitedLines, ConditionSentence, Conclusion, Core, FindingExplanation, FindingExplanationV4, LeftLine, RefutedLine, RiskText, ShortAccepted, ShortAnswer, ShortFinding, ShortLook, UnexplainedFinding, WriterAsk, WriterFix } from './explanation.ts';
import { idsIn } from './finding-names.ts';
import { codeSpans, counted } from './markdown.ts';
import type { CitedSide, WriterOutputV4, WriterOutputV5, WriterOutputV6 } from './schemas.ts';
import { truncated } from './steps.ts';
import { changeConditions, verdicts, type ChangeConditionName, type ShortField } from './vocabulary.ts';

/**
 * What an answer of version 2 is held to beyond the findings it explains
 * (R4, R11, R13 of the review that reads as a report): the findings to
 * explain that are major, by id in rank order, which go in the areas, the
 * others being minor and given a kind; the findings to explain that are
 * questions, by id in rank order, whose sentence in the conclusion the
 * form does not post; and the refuted candidates, by id, which each have
 * one line.
 */
export interface ReportCheckInput {
  readonly major: readonly string[];
  readonly asks: readonly string[];
  readonly refuted: readonly string[];
}

/** One part of an answer with the failures of its checks: kept when it has a value and no failure. */
export interface CheckedPart<T> {
  readonly value: T | null;
  readonly failures: readonly string[];
}

/**
 * An answer checked part by part (TD9): its conclusion; the account of an
 * answer of version 1, or the areas and the refuted lines of one of
 * version 2 or 3, each null in the other; the core and the conditions of
 * an answer of version 3, null in any other; and its explanation of each
 * finding to explain, by id.
 */
export interface CheckedAnswer {
  readonly conclusion: CheckedPart<Conclusion>;
  readonly account: CheckedPart<Account> | null;
  readonly areas: CheckedPart<Area[]> | null;
  readonly refuted: CheckedPart<RefutedLine[]> | null;
  readonly core: CheckedPart<Core> | null;
  readonly conditions: CheckedPart<ConditionSentence[]> | null;
  readonly findings: ReadonlyMap<string, CheckedPart<FindingExplanation>>;
  /** The ids of the entries of `findings` that name no finding to explain: refused, so never kept, and they cost no part. */
  readonly strays: readonly string[];
}

/**
 * A condition of principle 8 that its judge judged to hold (R4 of the
 * brief of a run; R6, R8 of the core of the change on the pull request;
 * R7 of the risk of a change): its name, the judge's sentence of what, or
 * null when it gave none, and the files that show it.
 */
export interface HeldCondition {
  readonly condition: ChangeConditionName;
  readonly what: string | null;
  readonly files: readonly string[];
}

/** For each condition, the judgment that holds it, so a condition added to the list has one or fails to type-check. */
const conditionJudgment: Readonly<Record<ChangeConditionName, 'publicInterface' | 'wideEffect'>> = { 'public-interface': 'publicInterface', 'wide-effect': 'wideEffect' };

/** Of the conditions as judged, those that hold, in the order of `changeConditions`; none where nobody judged them, which null says. The writer's task, the checks of its answer and the review on the pull request all take them from here. */
export function heldIn(conditions: JudgedConditions | null): HeldCondition[] {
  if (conditions === null) return [];
  return changeConditions.flatMap((condition) => {
    const { holds, what, files } = conditions[conditionJudgment[condition]];
    return holds ? [{ condition, what, files }] : [];
  });
}

/** The conditions judged to hold, by the run's assessor or, in a run configured before it, its triage (`conditionsOf`). */
export const heldConditions = (review: Pick<ReviewState, 'assessment' | 'change'>): HeldCondition[] => heldIn(conditionsOf(review));

/**
 * What an answer of version 3 is held to beyond version 2 (R3, R5, R8,
 * TD3, TD6 of the core of the change on the pull request): the full ids
 * of the change's commits, which a source of the core's reason names by a
 * prefix, or null when git could not read them; the paths of the change's files, which a source names whole; the
 * ids of the run's candidates, which the core names none of; and the
 * conditions judged to hold, which the conditions explain, with their
 * judge: the assessor, or the triage of a run configured before it (R7 of
 * the risk of a change).
 */
export interface CoreCheckInput {
  readonly commits: readonly string[] | null;
  readonly files: readonly string[];
  readonly candidates: readonly string[];
  readonly held: readonly HeldCondition[];
  readonly judge: JudgedConditions['judge'];
}

/** What the checks read beyond the answer: the findings to explain, the count of lines of a path at a side, or null when its commit holds no such file, for an answer of version 2 or 3 what the run holds it to, and for one of version 3 what it holds the core and the conditions to. */
export interface AnswerCheckInput {
  readonly ids: readonly string[];
  readonly lineCount: (side: CitedSide, path: string) => number | null;
  readonly report?: ReportCheckInput;
  readonly core?: CoreCheckInput;
}

/** The count of lines a file holds: each line feed ends one, and text after the last is one more. */
export function lineCountOf(bytes: Uint8Array): number {
  let count = 0;
  for (const byte of bytes) if (byte === 0x0a) count += 1;
  return bytes.length > 0 && bytes[bytes.length - 1] !== 0x0a ? count + 1 : count;
}

/** A path from the root of the repository, as git names a file: no root, no drive, no backslash, no NUL, which git cannot be given and no file name holds, and no empty, `.` or `..` name. */
export { repositoryPath };

/** The most characters of paths one `git ls-tree` of `gitLineCounts` is given, well inside the shortest command line a platform takes. */
const maxPathCharacters = 8000;

/**
 * The count of lines of a path at a side, read with git at the commit of
 * the side, the head or the merge base the run recorded, so a resume in a
 * worktree that moved checks the same lines; null when that commit holds
 * no regular file at the path. Each path and commit is read once. The
 * first count asked of a side reads every path of `paths` for that side
 * at once, with one `git ls-tree` for each few thousand characters of
 * paths and one `git cat-file --batch`; a path outside them is read alone.
 */
export function gitLineCounts(worktree: string, scope: Pick<ScopeState, 'base' | 'head'>, paths: Readonly<Partial<Record<CitedSide, readonly string[]>>> = {}): AnswerCheckInput['lineCount'] {
  const counts = new Map<string, number | null>();
  const read = (commit: string, wanted: readonly string[]): void => {
    const entries = new Map<string, TreeEntry>();
    for (let from = 0; from < wanted.length;) {
      let to = from + 1;
      for (let length = wanted[from]!.length; to < wanted.length && length + wanted[to]!.length <= maxPathCharacters; to += 1) length += wanted[to]!.length;
      for (const [path, entry] of treeEntries(worktree, commit, wanted.slice(from, to))) entries.set(path, entry);
      from = to;
    }
    const file = (path: string): TreeEntry | undefined => {
      const entry = entries.get(path);
      return entry?.mode.startsWith('100') ? entry : undefined;
    };
    const blobs = blobsRaw(worktree, wanted.flatMap((path) => file(path)?.objectId ?? []));
    for (const path of wanted) {
      const entry = file(path);
      counts.set(`${commit}:${path}`, entry === undefined ? null : lineCountOf(blobs.get(entry.objectId)!));
    }
  };
  const prefilled = new Set<CitedSide>();
  return (side, path) => {
    const commit = side === 'head' ? scope.head : scope.base;
    if (!prefilled.has(side)) {
      prefilled.add(side);
      read(commit, [...new Set(paths[side] ?? [])].filter((given) => repositoryPath(given) && !counts.has(`${commit}:${given}`)));
    }
    const key = `${commit}:${path}`;
    if (!counts.has(key)) read(commit, [path]);
    return counts.get(key)!;
  };
}

/** Each verdict of the review, which no part may hold as a word in upper case: the engine writes the verdict beside each finding (R19). */
const verdictWord = new RegExp(`\\b(${verdicts.join('|')})\\b`, 'g');

/** The failures of the texts of a part that hold a verdict of the review, each verdict once. */
function verdictFailures(what: string, texts: readonly string[]): string[] {
  const found = new Set(texts.flatMap((text) => [...text.matchAll(verdictWord)].map((match) => match[1]!)));
  return [...found].map((verdict) => `${what} holds the verdict ${verdict}, which the engine writes beside the finding`);
}

const blank = (text: string): boolean => text.trim() === '';

/**
 * The failure of the texts of a part of an answer of version 4 that hold
 * an escaped line break, the two characters backslash and n, outside a
 * code span (TD8 of the review in the writer's words): GitHub shows them
 * as they are. A diagram is never given here, since a diagram, like code,
 * may hold them as they are.
 */
function escapedBreakFailures(what: string, texts: readonly string[]): string[] {
  return texts.some((text) => text.replaceAll(codeSpans, '').includes('\\n'))
    ? [`${what} holds the two characters \\n outside a code span, which GitHub shows as they are; write a real line break where a line or paragraph should end, and put the characters in a code span where they are code`]
    : [];
}

/** An HTML entity, named or numbered, which GitHub decodes before Mermaid reads a diagram. */
const htmlEntity = /&(?:#[0-9]+|#[xX][0-9a-fA-F]+|[A-Za-z][A-Za-z0-9]*);/g;

/** The failures of one label, message or note of a diagram: an HTML entity, or a semicolon outside one. */
function labelFailures(what: string, text: string): string[] {
  const entities = [...text.matchAll(htmlEntity)].map((match) => match[0]);
  return [
    ...entities.map((entity) => `${what} holds the HTML entity ${entity}`),
    ...(text.replaceAll(htmlEntity, '').includes(';') ? [`${what} holds a semicolon`] : []),
  ];
}

/** The kinds of diagram GitHub draws, each by its first line (R19). */
const diagramHeaders: readonly [kind: 'flowchart' | 'sequenceDiagram' | 'stateDiagram-v2', header: RegExp][] = [
  ['flowchart', /^flowchart(?:\s+(?:TB|TD|BT|RL|LR))?\s*$/],
  ['sequenceDiagram', /^sequenceDiagram\s*$/],
  ['stateDiagram-v2', /^stateDiagram-v2\s*$/],
];

/** The lines of a flowchart that style or link what is drawn and hold no label. */
const flowchartStyling = /^(?:style|classDef|class|linkStyle|click)\b/;
/** The opening of a node's shape right after its id, longest first: a label follows it. */
const shapeOpening = /^(?:\(\(\(|\[\[|\[\(|\(\[|\(\(|\{\{|\[\/|\[\\|[[({>])/;
const nodeId = /^[\p{L}\p{N}_]+/u;
/**
 * The opening of the text of an edge written between its arrow's two
 * halves, as in `A -- text --> B`, `A -. text .-> B` and `A == text ==> B`:
 * `--`, `-.` or `==` that is no part of a longer arrow. A `--` or `==`
 * right before `x` or `o` is a cross or circle arrow, as `A --x B`, which
 * holds no text.
 */
const edgeTextOpening = /(?<![-=.<])<?(?:(?:--|==)(?![-=.>xo])|-\.(?![-=.>]))/y;
/** The second half of the arrow that ends the text of an edge, which a semicolon in the text would end early. */
const edgeTextClosing = /(?:-{2,}|={2,}|\.-+)[>ox]?/y;
/** The value of `label:` in the body of a node's `@{ ... }` shape, its quoted text taken out. */
const shapeLabel = /(?:^|[\s,])label\s*:\s*([^,]*)/;

/** The text of an edge whose opening is at `at`: where its text starts and ends, past each quoted label and each label between bars in it, and where its closing arrow ends; null when no edge text opens there or none closes. */
function edgeTextAt(line: string, at: number): { readonly start: number; readonly end: number; readonly closed: number } | null {
  edgeTextOpening.lastIndex = at;
  const opening = edgeTextOpening.exec(line);
  if (opening === null) return null;
  const start = at + opening[0].length;
  let end = start;
  while (end < line.length) {
    const char = line.charAt(end);
    if (char === '"' || char === '|') {
      const close = line.indexOf(char, end + 1);
      if (close === -1) return null;
      end = close + 1;
      continue;
    }
    edgeTextClosing.lastIndex = end;
    const closing = edgeTextClosing.exec(line);
    if (closing !== null) return { start, end, closed: end + closing[0].length };
    end += 1;
  }
  return null;
}

/** The failures of a subgraph's line, the text after `subgraph`: each quoted label, and the title as the rest of the line gives it, `S [title]` or a title alone. */
function subgraphFailures(rest: string, number: number): string[] {
  const quoted = /"([^"]*)"/g;
  const bare = rest.replaceAll(quoted, '');
  return [
    ...[...rest.matchAll(quoted)].flatMap((label) => labelFailures(`the label on line ${String(number)}`, label[1]!)),
    ...(bare.includes('"') ? [`line ${String(number)} opens a label it does not close`] : []),
    ...labelFailures(`the title of the subgraph on line ${String(number)}`, bare),
  ];
}

/** The failures of one line of a flowchart: each quoted label, each label between bars, each text of an edge, the title of a subgraph and the label of a node's `@{ ... }` shape, and the label of a node that is not quoted. */
function flowchartLineFailures(line: string, number: number): string[] {
  if (flowchartStyling.test(line)) return [];
  const subgraph = /^subgraph\b(.*)$/.exec(line);
  if (subgraph !== null) return subgraphFailures(subgraph[1]!, number);
  const failures: string[] = [];
  // The text of the edge the walk is in, whose words are no nodes, and which the walk leaves past its closing arrow.
  let edge: ReturnType<typeof edgeTextAt> = null;
  let at = 0;
  while (at < line.length) {
    if (edge !== null && at >= edge.end) {
      at = edge.closed;
      edge = null;
      continue;
    }
    if (edge === null) {
      edge = edgeTextAt(line, at);
      if (edge !== null) {
        // Its quoted labels and those between bars are checked as the walk meets them, so they are taken out of its text.
        failures.push(...labelFailures(`the text of an edge on line ${String(number)}`, line.slice(edge.start, edge.end).replaceAll(/"[^"]*"|\|[^|]*\|/g, '""')));
        at = edge.start;
        continue;
      }
    }
    const char = line.charAt(at);
    if (char === '"' || char === '|') {
      const close = line.indexOf(char, at + 1);
      if (close === -1) {
        failures.push(`line ${String(number)} opens a label it does not close`);
        break;
      }
      failures.push(...labelFailures(`the label on line ${String(number)}`, line.slice(at + 1, close)));
      at = close + 1;
      continue;
    }
    const id = nodeId.exec(line.slice(at));
    if (id === null) {
      at += 1;
      continue;
    }
    at += id[0].length;
    if (edge !== null) continue;
    if (line.startsWith('@{', at)) {
      // The body of the shape runs to the first `}` outside a quoted text.
      let close = at + 2;
      while (close < line.length && line.charAt(close) !== '}') close = line.charAt(close) === '"' ? line.indexOf('"', close + 1) + 1 || line.length : close + 1;
      if (close === line.length) {
        failures.push(`line ${String(number)} opens the shape of node ${id[0]} it does not close`);
        break;
      }
      const body = line.slice(at + 2, close);
      for (const quoted of body.matchAll(/"([^"]*)"/g)) failures.push(...labelFailures(`the label on line ${String(number)}`, quoted[1]!));
      const label = shapeLabel.exec(body.replaceAll(/"[^"]*"/g, '""'));
      if (label !== null) failures.push(...labelFailures(`the label of node ${id[0]} on line ${String(number)}`, label[1]!));
      at = close + 1;
      continue;
    }
    const opening = shapeOpening.exec(line.slice(at));
    if (opening === null) continue;
    at += opening[0].length;
    if (line.charAt(at) !== '"') failures.push(`the label of node ${id[0]} on line ${String(number)} is not quoted`);
  }
  return failures;
}

/** The blocks of a sequence diagram and the participants, whose text after the keyword is a label. */
const sequenceLabelled = /^(?:loop|alt|else|opt|par|and|critical|option|break|box)\s+(.+)$|^(?:participant|actor)\s+\S+\s+as\s+(.+)$/;
/** The title of a sequence diagram written with no colon, as `title The login`. */
const sequenceTitle = /^title\s+(.+)$/;

/**
 * The failures of a diagram (R19, TD9): its first line names a kind GitHub
 * draws; in a flowchart, the label of each node is quoted; and no label,
 * message or note holds an HTML entity or a semicolon: in a flowchart each
 * quoted label, each label between bars, each text of an edge, the title
 * of a subgraph and the label of an `@{ ... }` shape, and in the two other
 * kinds the text after a colon, each quoted text, each label of a block or
 * a participant, the title of a sequence diagram, and each line of a note
 * that spans lines. No line after
 * the first holds a directive, `%%{`, which Mermaid reads anywhere in a
 * diagram and which can change how it draws it; a comment, `%%` alone,
 * is no failure. A run of backticks is no failure: the form fences a
 * diagram with a longer one.
 */
export function diagramFailures(diagram: string): string[] {
  const lines = diagram.split(/\r\n|\r|\n/);
  const start = lines.findIndex((line) => !blank(line));
  const header = start === -1 ? '' : lines[start]!.trim();
  const kind = diagramHeaders.find(([, pattern]) => pattern.test(header))?.[0];
  if (kind === undefined) return [`it starts with ${header === '' ? 'nothing' : `"${truncated(header, 80)}"`}, not with flowchart, sequenceDiagram or stateDiagram-v2, the kinds GitHub draws`];
  const failures: string[] = [];
  let inNote = false;
  lines.slice(start + 1).forEach((raw, index) => {
    const line = raw.trim();
    const number = start + index + 2;
    if (line.includes('%%{')) failures.push(`line ${String(number)} holds a directive, %%{, which changes how Mermaid draws the diagram`);
    if (line === '' || line.startsWith('%%')) return;
    if (kind === 'flowchart') {
      failures.push(...flowchartLineFailures(line, number));
      return;
    }
    const where = `line ${String(number)}`;
    if (inNote) {
      if (/^end\s+note$/i.test(line)) inNote = false;
      else failures.push(...labelFailures(`the note on ${where}`, line));
      return;
    }
    if (kind === 'stateDiagram-v2' && /^note\s/i.test(line) && !line.includes(':')) {
      inNote = true;
      return;
    }
    for (const quoted of line.matchAll(/"([^"]*)"/g)) failures.push(...labelFailures(`the label on ${where}`, quoted[1]!));
    const colon = line.indexOf(':');
    if (colon !== -1) failures.push(...labelFailures(`the text after the colon on ${where}`, line.slice(colon + 1)));
    const labelled = kind === 'sequenceDiagram' && colon === -1 ? sequenceLabelled.exec(line) : null;
    if (labelled !== null) failures.push(...labelFailures(`the label on ${where}`, labelled[1] ?? labelled[2] ?? ''));
    const title = kind === 'sequenceDiagram' && colon === -1 ? sequenceTitle.exec(line) : null;
    if (title !== null) failures.push(...labelFailures(`the title on ${where}`, title[1]!));
  });
  return [...new Set(failures)];
}

/** The failures of a part's diagram, named by where it is; none for a part with no diagram. */
const diagramFailuresOf = (what: string, diagram: string | null): string[] => (diagram === null ? [] : diagramFailures(diagram).map((failure) => `${what} is no diagram GitHub draws: ${failure}`));

/** How a failure names a side. */
const sideWords: Readonly<Record<CitedSide, string>> = { head: 'the head', base: 'the merge base' };

/** The failures of the lines a case cites: a path the commit of its side holds, and a range of lines within it (R19, PD11). */
function linesFailures(what: string, lines: CitedLines, lineCount: AnswerCheckInput['lineCount']): string[] {
  const { side, path, from, to } = lines;
  if (!repositoryPath(path)) return [`${what} cites ${JSON.stringify(path)}, which is not a path from the root of the repository`];
  if (from < 1 || to < from) return [`${what} cites lines ${String(from)} to ${String(to)} of ${path}, which is no range of lines`];
  const count = lineCount(side, path);
  if (count === null) return [`${what} cites ${path} at ${sideWords[side]}, which holds no such file`];
  if (to > count) return [`${what} cites ${path}:${from === to ? String(from) : `${String(from)}-${String(to)}`}, which has ${counted(count, 'line', 'lines')} at ${sideWords[side]}`];
  return [];
}

/**
 * The conclusion checked: a why; a sentence for each finding to explain,
 * by its id, and for no other; no verdict; and, in an answer of version
 * 1, its diagram. The form of the review that reads as a report posts no
 * conclusion's diagram, and for a question it posts the decider's
 * recommended option instead of the writer's sentence, so an answer of
 * version 2 is held to neither: a question in `asks` may have any
 * sentence, or none, and still names no stray finding.
 */
function checkConclusion(conclusion: Conclusion, ids: readonly string[], version: ExplanationVersion, asks: readonly string[]): string[] {
  const held = (id: string): boolean => version === 1 || !asks.includes(id);
  const posted = ids.filter(held);
  const named = conclusion.actions.map((action) => action.id);
  const sentenceFor = (id: string): string => (named.filter((name) => name === id).length > 1 ? `the conclusion has more than one sentence for ${id}` : '');
  const diagram = version === 1 ? conclusion.diagram : null;
  const postedActions = conclusion.actions.filter((action) => held(action.id));
  return [
    ...(blank(conclusion.why) ? ['the conclusion says no why'] : []),
    ...[...new Set(named)].filter((id) => !ids.includes(id)).map((id) => `the conclusion names ${JSON.stringify(id)}, which is no finding of the run that asks a person to act`),
    ...posted.map(sentenceFor).filter((failure) => failure !== ''),
    ...posted.filter((id) => !named.includes(id)).map((id) => `the conclusion has no sentence for ${id}`),
    ...conclusion.actions.filter((action) => posted.includes(action.id) && blank(action.sentence)).map((action) => `the conclusion's sentence for ${action.id} is empty`),
    ...verdictFailures('the conclusion', [conclusion.why, ...postedActions.map((action) => action.sentence), diagram ?? '']),
    ...diagramFailuresOf('the conclusion\'s diagram', diagram),
  ];
}

/** The account checked: the problem and the change each said, each term with its meaning, no verdict, and its diagrams. */
function checkAccount(account: Account): string[] {
  return [
    ...(blank(account.problem.text) ? ['the account says no problem before the change'] : []),
    ...(blank(account.change.text) ? ['the account says nothing of the change'] : []),
    ...account.terms.filter((term) => blank(term.term) || blank(term.meaning)).map((term) => `the account's term ${JSON.stringify(term.term)} has no ${blank(term.term) ? 'name' : 'meaning'}`),
    ...verdictFailures('the account', [account.problem.text, account.problem.diagram ?? '', account.change.text, account.change.diagram ?? '', ...account.terms.flatMap((term) => [term.term, term.meaning])]),
    ...diagramFailuresOf('the diagram of the problem before the change', account.problem.diagram),
    ...diagramFailuresOf('the diagram of the change', account.change.diagram),
  ];
}

type FindingEntry = AnyWriterOutput['findings'][number];

/**
 * The entries an answer of any version gives for one finding, checked as
 * every version holds them: one entry, explained or unexplained and not
 * both, and the reason of an unexplained one said with no verdict. Gives
 * the checked part when that settles the finding, refused or unexplained,
 * and otherwise the explanation of the lone entry, which the checks of its
 * version hold to the rest.
 */
function singleEntry<E>(id: string, entries: readonly { readonly explanation: E | null; readonly unexplained: string | null }[]): { readonly settled: CheckedPart<UnexplainedFinding> } | { readonly explanation: E } {
  const refused = (failure: string) => ({ settled: { value: null, failures: [failure] } });
  if (entries.length === 0) return refused(`the answer does not explain ${id}`);
  if (entries.length > 1) return refused(`the answer explains ${id} ${String(entries.length)} times`);
  const { explanation, unexplained } = entries[0]!;
  if (explanation === null && unexplained === null) return refused(`${id} has neither an explanation nor the reason it is unexplained`);
  if (explanation !== null && unexplained !== null) return refused(`${id} has both an explanation and the reason it is unexplained`);
  if (unexplained !== null) {
    const failures = [...(blank(unexplained) ? [`the reason ${id} is unexplained is empty`] : []), ...verdictFailures(`the reason ${id} is unexplained`, [unexplained])];
    return { settled: { value: { id, unexplained: true, reason: unexplained }, failures } };
  }
  return { explanation: explanation! };
}

/**
 * The explanation of one finding checked, from the entries the answer
 * gives for its id: one entry, explained or unexplained and not both; and
 * for an explanation, its texts, at least one case, the lines of each, no
 * verdict, and its diagram. `major` is null for an answer of version 1,
 * whose explanation must say something of its decision. For an answer of
 * version 2 it is true or false, as the finding is major or not, and only
 * then do the checks of version 2 run: an explanation also says how its
 * verifier checked it, and has a kind exactly when the finding is minor;
 * its `decision`, which the form of the review that reads as a report
 * does not post, is held to nothing; and so are the cases, the diagram
 * and the check of a minor finding, whose comment posts none of them.
 */
function checkFinding(id: string, entries: readonly FindingEntry[], lineCount: AnswerCheckInput['lineCount'], major: boolean | null): CheckedPart<FindingExplanation> {
  const entry = singleEntry<NonNullable<FindingEntry['explanation']>>(id, entries);
  if ('settled' in entry) return entry.settled;
  const { explanation } = entry;
  const { title, problem, cases, diagram, decision } = explanation;
  const checked = 'checked' in explanation ? explanation.checked : null;
  const kind = 'kind' in explanation ? explanation.kind : null;
  const checkedDecision = major === null ? decision : '';
  // A minor finding's comment posts its title and problem alone, so its cases, diagram and check, posted nowhere, cannot drop it.
  const posted = major !== false;
  const postedCases = posted ? cases : [];
  const postedChecked = posted ? checked : null;
  const postedDiagram = posted ? diagram : null;
  const failures = [
    ...(blank(title) ? [`${id} has no title`] : []),
    ...(blank(problem) ? [`${id} says no problem`] : []),
    ...(major === null && blank(decision) ? [`${id} says nothing of its decision`] : []),
    ...(posted && cases.length === 0 ? [`${id} has no case`] : []),
    ...postedCases.flatMap((cited, index) => {
      const what = `case ${String(index + 1)} of ${id}`;
      return [...(blank(cited.sentence) ? [`${what} has no sentence`] : []), ...linesFailures(what, cited.lines, lineCount)];
    }),
    ...(postedChecked !== null && blank(postedChecked) ? [`${id} says nothing of how its verifier checked it`] : []),
    ...(major === false && kind === null ? [`${id} is a minor finding and has no kind`] : []),
    ...(major === true && kind !== null ? [`${id} is a major finding and has the kind ${kind}, which only a minor finding has`] : []),
    ...verdictFailures(`the explanation of ${id}`, [title, problem, checkedDecision, postedDiagram ?? '', postedChecked ?? '', ...postedCases.map((cited) => cited.sentence)]),
    ...diagramFailuresOf(`the diagram of ${id}`, postedDiagram),
  ];
  return { value: { id, unexplained: false, title, problem, cases, diagram, decision, checked, kind }, failures };
}

/** How a list of named ids covers the ids expected, one for each and none for another: each expected id named none, each named more than once with its count, and each named id not expected, once. */
interface IdCoverage {
  readonly missing: readonly string[];
  readonly repeated: readonly (readonly [id: string, count: number])[];
  readonly stray: readonly string[];
}

/** The coverage of `expected` by `named`, each list in the order of `expected` or, for the stray ids, of `named`. */
function idCoverage(named: readonly string[], expected: readonly string[]): IdCoverage {
  const counts = new Map<string, number>();
  for (const id of named) counts.set(id, (counts.get(id) ?? 0) + 1);
  return {
    missing: expected.filter((id) => !counts.has(id)),
    repeated: expected.flatMap((id) => {
      const count = counts.get(id) ?? 0;
      return count > 1 ? [[id, count] as const] : [];
    }),
    stray: [...counts.keys()].filter((id) => !expected.includes(id)),
  };
}

/**
 * The areas checked (R4, PD6 of the review that reads as a report): each
 * major finding to explain in exactly one area and no other id in any,
 * each area with a title, an intro and a finding, no verdict, and its
 * diagram.
 */
function checkAreas(areas: readonly Area[], ids: readonly string[], major: readonly string[]): string[] {
  const { missing, repeated, stray } = idCoverage(areas.flatMap((area) => area.findings), major);
  return [
    ...missing.map((id) => `the areas leave out ${id}, a major finding that asks a person to act`),
    ...repeated.map(([id, count]) => `${id} is in ${String(count)} areas, and a finding is in one`),
    ...stray.map((id) => (ids.includes(id) ? `the areas name ${id}, a minor finding, which no area holds` : `the areas name ${JSON.stringify(id)}, which is no major finding of the run that asks a person to act`)),
    ...areas.flatMap((area, index) => {
      const what = `area ${String(index + 1)}`;
      return [
        ...(blank(area.title) ? [`${what} has no title`] : []),
        ...(blank(area.intro) ? [`${what} has no intro`] : []),
        ...(area.findings.length === 0 ? [`${what} names no finding`] : []),
        ...verdictFailures(what, [area.title, area.intro, area.diagram ?? '']),
        ...diagramFailuresOf(`the diagram of ${what}`, area.diagram),
      ];
    }),
  ];
}

/** The refuted lines checked (R11 of the review that reads as a report): one line for each refuted candidate and for no other id, each with its claim and why, and no verdict. */
function checkRefuted(lines: readonly RefutedLine[], refutedIds: readonly string[]): string[] {
  const { missing, repeated, stray } = idCoverage(lines.map((line) => line.id), refutedIds);
  return [
    ...missing.map((id) => `the refuted lines have no line for ${id}`),
    ...repeated.map(([id, count]) => `the refuted lines have ${String(count)} lines for ${id}, and a candidate has one`),
    ...stray.map((id) => `the refuted lines name ${JSON.stringify(id)}, which is no refuted candidate of the run`),
    ...lines.filter((line) => refutedIds.includes(line.id)).flatMap((line) => [
      ...(blank(line.claim) ? [`the refuted line for ${line.id} says no claim`] : []),
      ...(blank(line.why) ? [`the refuted line for ${line.id} says not why it was refuted`] : []),
      ...verdictFailures(`the refuted line for ${line.id}`, [line.claim, line.why]),
    ]),
  ];
}

/** The shortest and the longest prefix of a commit's id that names it as a source of the core's reason (TD3 of the core of the change on the pull request): the 7 characters git shows by default, and the 64 of a whole id in a repository of SHA-256 ids, in either case, as git takes it. */
const commitPrefix = /^[0-9a-f]{7,64}$/i;

/** What a source of a reason names among the commits of the change: no commit, for a source no prefix of an id; none of them; the one it begins alone, by its full id; or how many it begins. */
export type CommitSource =
  | { readonly kind: 'not-a-commit' }
  | { readonly kind: 'none' }
  | { readonly kind: 'one'; readonly commit: string }
  | { readonly kind: 'many'; readonly count: number };

/**
 * The commit of the change a source of a reason names (R3, TD3, TD4 of the
 * core of the change on the pull request), the one rule both the check of
 * the core and the form's link follow: a prefix of its id that begins no
 * other of `commits`, the full ids of the change's commits, which git
 * writes in lower case, so the prefix is compared in lower case.
 */
export function resolveCommitSource(source: string, commits: readonly string[]): CommitSource {
  if (!commitPrefix.test(source)) return { kind: 'not-a-commit' };
  const prefix = source.toLowerCase();
  const begun = commits.filter((commit) => commit.startsWith(prefix));
  if (begun.length === 0) return { kind: 'none' };
  return begun.length === 1 ? { kind: 'one', commit: begun[0]! } : { kind: 'many', count: begun.length };
}

/** The failure of one source of the core's reason, or null when it is a file of the change, or a commit of the change named by a prefix of its id that begins no other commit of the change (R3, TD3). */
function sourceFailure(source: string, input: CoreCheckInput): string | null {
  if (input.files.includes(source)) return null;
  const named = JSON.stringify(source);
  const resolved = resolveCommitSource(source, input.commits ?? []);
  if (resolved.kind === 'not-a-commit') return `the core's reason names ${named}, which is neither a file the change adds, edits or removes nor a commit of the change named by 7 to 64 characters of its id`;
  if (input.commits === null) return `the core's reason names ${named}, a commit, and the engine could not read the commits of the change to check it; name the files of the change that state the reason instead`;
  if (resolved.kind === 'none') return `the core's reason names ${named}, which begins no commit of the change`;
  if (resolved.kind === 'many') return `the core's reason names ${named}, which begins ${String(resolved.count)} commits of the change; name the commit by more characters of its id`;
  return null;
}

/**
 * The core of the change checked (R2, R3, R5, TD3, TD6 of the core of the
 * change on the pull request): a title and what the change does; a reason
 * with a source, or no reason and no source; each source a commit or a
 * file of the change; no verdict of the review and no id of a candidate
 * of the run in any text or the diagram; and the diagram one GitHub
 * draws. Whether the core is true of the code and its sources state its
 * reason is left to the gate (PD5).
 */
export function checkCore(core: Core, input: CoreCheckInput): string[] {
  const texts = [core.title, core.what, core.why ?? '', core.diagram ?? ''];
  return [
    ...(blank(core.title) ? ['the core has no title'] : []),
    ...(blank(core.what) ? ['the core says nothing of what the change does'] : []),
    ...(core.why !== null && blank(core.why) ? ['the core\'s reason is empty; give null when the change states no reason'] : []),
    ...(core.why === null && core.whyFrom.length > 0 ? ['the core gives no reason and names where the reason comes from'] : []),
    ...(core.why !== null && !blank(core.why) && core.whyFrom.length === 0 ? ['the core gives a reason and names no commit or file it comes from'] : []),
    ...core.whyFrom.flatMap((source) => sourceFailure(source, input) ?? []),
    ...verdictFailures('the core', texts),
    ...idsIn(texts.join('\n'), input.candidates).map((id) => `the core names ${id}, an id of this review; the core is about the change as submitted, and names no finding or candidate`),
    ...diagramFailuresOf('the core\'s diagram', core.diagram),
  ];
}

/**
 * The conditions checked (R8 of the core of the change on the pull
 * request): one entry for each condition that `judge` judged to hold and
 * for no other, each with its explanation or the sentence of what the
 * writer found instead, not both and not neither, no empty text, and no
 * verdict of the review.
 */
export function checkConditions(conditions: readonly ConditionSentence[], held: readonly HeldCondition[], judge: JudgedConditions['judge']): string[] {
  const { missing, repeated, stray } = idCoverage(conditions.map((entry) => entry.condition), held.map((entry) => entry.condition));
  return [
    ...stray.map((condition) => `the conditions give ${condition}, which the ${judge} did not judge to hold`),
    ...repeated.map(([condition, count]) => `the conditions give ${condition} ${String(count)} times, and a condition has one entry`),
    ...missing.map((condition) => `the conditions give no entry for ${condition}, which the ${judge} judged to hold`),
    ...conditions.flatMap((entry) => {
      const { condition, explanation, unexplained } = entry;
      if (explanation === null && unexplained === null) return [`the entry for ${condition} has neither an explanation nor what the code shows instead`];
      if (explanation !== null && unexplained !== null) return [`the entry for ${condition} has both an explanation and what the code shows instead`];
      const text = explanation ?? unexplained ?? '';
      return [...(blank(text) ? [`the entry for ${condition} is empty`] : []), ...verdictFailures(`the entry for ${condition}`, [text])];
    }),
  ];
}

/**
 * An answer checked part by part, with what the engine can count (TD9):
 * each id is a finding to explain, the conclusion has a sentence for each
 * and for no other, each cited path is in the commit of its side and each
 * range within its lines, no part holds a verdict of the review, and each
 * diagram is one GitHub draws. An answer of version 1 has its account
 * checked; one of version 2 its areas, its refuted lines, how each finding
 * was checked and the kind of each minor one, against `input.report`.
 * Whether a case follows from its lines is left to the gate (PD11).
 */
export function checkAnswer(output: AnyWriterOutput, input: AnswerCheckInput): CheckedAnswer {
  const entries = new Map(input.ids.map((id): [string, FindingEntry[]] => [id, []]));
  const strays: string[] = [];
  for (const entry of output.findings) {
    const of = entries.get(entry.id);
    if (of === undefined) strays.push(entry.id);
    else of.push(entry);
  }
  const conclusion = { value: output.conclusion, failures: checkConclusion(output.conclusion, input.ids, 'account' in output ? 1 : 2, input.report?.asks ?? []) };
  if ('account' in output) {
    return { conclusion, account: { value: output.account, failures: checkAccount(output.account) }, areas: null, refuted: null, core: null, conditions: null, findings: new Map(input.ids.map((id) => [id, checkFinding(id, entries.get(id)!, input.lineCount, null)])), strays };
  }
  if (input.report === undefined) throw new Error('An answer in the form of the review that reads as a report is checked against the major findings and the refuted candidates of its run');
  const { major, refuted: refutedIds } = input.report;
  const cored = 'core' in output ? output : null;
  if (cored !== null && input.core === undefined) throw new Error('An answer with the core of the change is checked against the commits, the files and the candidates of its run and the conditions its triage judged');
  return {
    conclusion,
    account: null,
    areas: { value: output.areas, failures: checkAreas(output.areas, input.ids, major) },
    refuted: { value: output.refuted, failures: checkRefuted(output.refuted, refutedIds) },
    core: cored === null ? null : { value: cored.core, failures: checkCore(cored.core, input.core!) },
    conditions: cored === null ? null : { value: cored.conditions, failures: checkConditions(cored.conditions, input.core!.held, input.core!.judge) },
    findings: new Map(input.ids.map((id) => [id, checkFinding(id, entries.get(id)!, input.lineCount, major.includes(id))])),
    strays,
  };
}

/**
 * What the decision of a finding to explain holds an answer of version 4
 * to (R2, R3 of the review in the writer's words): whether it is a fix or
 * a question; whether the fix departs from a written rule; the count of
 * options the question records, none for a fix; and why the finding is due
 * an `unconfirmed`, null when it is due none: `plausible` when its verdict
 * is PLAUSIBLE, a verifier examined it and its verdict records why it is
 * not confirmed, and `in-part` when the finding is confirmed in part, so
 * the text is about the part that is not (R7 of the unconfirmed part of a
 * merged finding).
 */
export interface DecisionFacts {
  readonly decision: 'fix' | 'ask';
  readonly departs: boolean;
  readonly options: number;
  readonly unconfirmed: null | 'plausible' | 'in-part';
}

/**
 * What the checks of an answer of version 4 read beyond the answer: the
 * findings to explain, the count of lines of a path at a side, the
 * findings that go in the areas and the refuted candidates, what the core
 * and the conditions are held to, the decision of each finding to
 * explain, the findings left as is, by id in rank order, which `left`
 * gives a title and a reason, and in a run with a recorded assessment
 * whose writer answers at version 5 the count of the facts it did not
 * confirm, which makes `risk` a part of the answer (R11, TD9 of the risk of
 * a change); null otherwise.
 */
export interface WrittenAnswerCheckInput {
  readonly ids: readonly string[];
  readonly lineCount: AnswerCheckInput['lineCount'];
  readonly report: ReportCheckInput;
  readonly core: CoreCheckInput;
  readonly decided: ReadonlyMap<string, DecisionFacts>;
  readonly left: readonly string[];
  readonly unconfirmed: number | null;
  /** What the run holds the short texts of an answer of version 6 to; absent for an answer of version 4 or 5, which has none. */
  readonly short?: ShortCheckInput;
}

/**
 * What the short texts of an answer of version 6 are held to beyond the
 * facts of the other parts (Table 3 of the design of the review that
 * gives requests): the findings that the change accepts
 * (`acceptedByTheChange`), by id in rank order; the findings to explain
 * whose decision left a choice open; the count of the facts not confirmed
 * of the risk, 0 in a run with no recorded assessment; and the paths that
 * the change removed, which the head does not hold and a person can still
 * be told to look at.
 */
export interface ShortCheckInput {
  readonly accepted: readonly string[];
  readonly openChoices: ReadonlySet<string>;
  readonly unconfirmed: number;
  readonly removed: ReadonlySet<string>;
}

/**
 * The part `short` of an answer of version 6 checked piece by piece (TD5
 * of the review that gives requests), each piece kept or dropped alone. A
 * finding that the same answer marks unexplained has null, since the
 * answer has no short texts for it to give.
 */
export interface CheckedShort {
  readonly change: CheckedPart<string>;
  readonly look: CheckedPart<ShortLook[]>;
  readonly risk: CheckedPart<string[]>;
  readonly findings: ReadonlyMap<string, CheckedPart<ShortFinding> | null>;
  readonly accepted: ReadonlyMap<string, CheckedPart<ShortAccepted>>;
}

/**
 * An answer of version 4 to 6 checked part by part (TD2, TD7 of the review in
 * the writer's words): the core, the conditions, the summary, which keeps
 * the part name `conclusion` as the text that names the areas, the areas,
 * each finding to explain by id, the findings left as is, the refuted
 * lines and what the review did not examine; what is at stake in the
 * change, null where it is no part of the answer; and the short texts,
 * null in an answer of version 4 or 5.
 */
export interface CheckedWrittenAnswer {
  readonly core: CheckedPart<Core>;
  readonly conditions: CheckedPart<ConditionSentence[]>;
  readonly conclusion: CheckedPart<string>;
  readonly areas: CheckedPart<Area[]>;
  readonly findings: ReadonlyMap<string, CheckedPart<FindingExplanationV4>>;
  readonly left: CheckedPart<LeftLine[]>;
  readonly refuted: CheckedPart<RefutedLine[]>;
  readonly notExamined: CheckedPart<string>;
  readonly risk: CheckedPart<RiskText> | null;
  readonly short: CheckedShort | null;
  /** The ids of the entries of `findings` that name no finding to explain, and of the entries of the short texts that name no finding they are asked for: refused, so never kept, and they cost no part. */
  readonly strays: readonly string[];
}

/** One text of the writer that stands alone, the summary or what the review did not examine, checked: said, with no verdict of the review and no escaped line break. */
function checkText(what: string, text: string): string[] {
  return [...(blank(text) ? [`${what} is empty`] : []), ...verdictFailures(what, [text]), ...escapedBreakFailures(what, [text])];
}

/**
 * What is at stake in the change checked, in a run with a recorded
 * assessment (R11, TD9 of the risk of a change): given, with one sentence
 * for each of the `facts` the assessor did not confirm, no empty text, no
 * verdict of the review, no id of a candidate of the run and no escaped
 * line break, as the core is held. Whether it says what the assessment
 * says is left to the gate.
 */
export function checkRisk(risk: RiskText | null, facts: number, candidates: readonly string[]): string[] {
  if (risk === null) return ['`risk` is null, and the run has a recorded assessment to explain'];
  const texts = [risk.text, ...risk.unconfirmed];
  return [
    ...(blank(risk.text) ? ['`risk` says nothing of what is at stake in the change'] : []),
    ...(risk.unconfirmed.length === facts ? [] : [`\`risk\` restates ${String(risk.unconfirmed.length)} facts in \`unconfirmed\`, and the assessor did not confirm ${String(facts)}; give one sentence for each, in their order, and no other`]),
    ...risk.unconfirmed.flatMap((sentence, index) => (blank(sentence) ? [`sentence ${String(index + 1)} of \`risk.unconfirmed\` is empty`] : [])),
    ...verdictFailures('`risk`', texts),
    ...idsIn(texts.join('\n'), candidates).map((id) => `\`risk\` names ${id}, an id of this review; what is at stake is about the change as submitted, and names no finding or candidate`),
    ...escapedBreakFailures('`risk`', texts),
  ];
}

/**
 * The findings left as is checked (R2, PD10 of the review in the writer's
 * words; OQ4 of its design): one entry for each ranked finding that does
 * not act and for no other id, each with a title and a reason, no
 * verdict and no escaped line break.
 */
function checkLeft(lines: readonly LeftLine[], leftIds: readonly string[], acting: readonly string[]): string[] {
  const { missing, repeated, stray } = idCoverage(lines.map((line) => line.id), leftIds);
  return [
    ...missing.map((id) => `the findings left as is have no entry for ${id}`),
    ...repeated.map(([id, count]) => `the findings left as is have ${String(count)} entries for ${id}, and a finding has one`),
    ...stray.map((id) => (acting.includes(id) ? `the findings left as is name ${id}, a finding that asks a person to act, which \`findings\` explains` : `the findings left as is name ${JSON.stringify(id)}, which is no finding of the run left as is`)),
    ...lines.filter((line) => leftIds.includes(line.id)).flatMap((line) => [
      ...(blank(line.title) ? [`the entry for ${line.id} left as is has no title`] : []),
      ...(blank(line.why) ? [`the entry for ${line.id} left as is says not why deep-review leaves it`] : []),
      ...verdictFailures(`the entry for ${line.id} left as is`, [line.title, line.why]),
      ...escapedBreakFailures(`the entry for ${line.id} left as is`, [line.title, line.why]),
    ]),
  ];
}

/** The failures of the numbers of a question's options against the count its decision records: one entry for each, numbered from 1, each number once; `what` names the question. */
function optionNumberFailures(what: string, ask: WriterAsk, recorded: number): string[] {
  const expected = Array.from({ length: recorded }, (_, index) => index + 1);
  const numbers = ask.options.map((option) => option.number);
  const range = `the decision records options 1 to ${String(recorded)}`;
  return [
    ...expected.filter((number) => !numbers.includes(number)).map((number) => `${what} gives no option ${String(number)}; ${range}`),
    ...expected.flatMap((number) => {
      const count = numbers.filter((given) => given === number).length;
      return count > 1 ? [`${what} gives option ${String(number)} ${String(count)} times, and an option has one entry`] : [];
    }),
    ...[...new Set(numbers)].filter((number) => !expected.includes(number)).map((number) => `${what} gives option ${String(number)}, which the decision does not record; ${range}`),
  ];
}

/** The failures of the options of a question against the count its decision records: their numbers, and each with what it means, what it costs and its rule. */
function optionFailures(id: string, ask: WriterAsk, recorded: number): string[] {
  return [
    ...optionNumberFailures(`the question of ${id}`, ask, recorded),
    ...ask.options.flatMap((option) => {
      const what = `option ${String(option.number)} of ${id}`;
      return [
        ...(blank(option.means) ? [`${what} says not what it means`] : []),
        ...(blank(option.cost) ? [`${what} says not what it costs`] : []),
        ...(blank(option.rule) ? [`${what} says not the rule it would become`] : []),
      ];
    }),
  ];
}

/**
 * The text of a finding's decision checked against the decision (R2, R3
 * of the review in the writer's words): a fix for a finding decided `fix`
 * and a question for one decided `ask`, never both; the text of a
 * departure exactly when the fix departs from a written rule; and the
 * options of a question as the decision records them.
 */
function decisionTextFailures(id: string, fix: WriterFix | null, ask: WriterAsk | null, facts: DecisionFacts): string[] {
  if (facts.decision === 'fix') {
    if (fix === null) return [`${id} is decided fix and gives no fix`, ...(ask === null ? [] : [`${id} is decided fix and gives a question, which only a finding decided ask has`])];
    return [
      ...(ask === null ? [] : [`${id} is decided fix and gives a question, which only a finding decided ask has`]),
      ...(blank(fix.text) ? [`the fix of ${id} says not what it changes`] : []),
      ...(facts.departs && (fix.departure === null || blank(fix.departure)) ? [`${id} departs from a written rule, and its fix does not say the rule, the fact against it and what the fix does instead`] : []),
      ...(!facts.departs && fix.departure !== null && blank(fix.departure) ? [`${id} gives an empty departure; give null, since it departs from no written rule`] : []),
      ...(!facts.departs && fix.departure !== null && !blank(fix.departure) ? [`${id} departs from no written rule, and its fix gives the text of a departure`] : []),
    ];
  }
  if (ask === null) return [`${id} is decided ask and gives no question`, ...(fix === null ? [] : [`${id} is decided ask and gives a fix, which only a finding decided fix has`])];
  return [
    ...(fix === null ? [] : [`${id} is decided ask and gives a fix, which only a finding decided fix has`]),
    ...(blank(ask.question) ? [`the question of ${id} says not what it asks`] : []),
    ...(blank(ask.recommendation) ? [`the question of ${id} says not why deep-review recommends its option`] : []),
    ...optionFailures(id, ask, facts.options),
  ];
}

type FindingEntryV4 = WriterOutputV4['findings'][number];

/**
 * The findings that have an `unconfirmed`, as the failure of a text that is
 * not due names them. A finding that is confirmed in part is one of them
 * only in a run that has such a finding to explain, so the failures of each
 * other run keep their words (R11 of the unconfirmed part of a merged
 * finding).
 */
function unconfirmedHolders(decided: ReadonlyMap<string, DecisionFacts>): string {
  const inPart = [...decided.values()].some((facts) => facts.unconfirmed === 'in-part');
  return `a finding whose PLAUSIBLE verdict records why${inPart ? ', or a finding that is CONFIRMED in part,' : ''}`;
}

/**
 * The explanation of one finding of an answer of version 4 checked: what
 * version 3 holds it to, `major` as there; one sentence of what
 * deep-review would do; the text of its decision against the decision;
 * and `unconfirmed` exactly when its PLAUSIBLE verdict records why it is
 * not confirmed or the finding is confirmed in part. Every text of the
 * explanation is held to no verdict of the review but `unconfirmed`,
 * whose subject is why a PLAUSIBLE verdict is not CONFIRMED, or which
 * part of a finding confirmed in part is not and why, and beside which
 * the review shows the verdict of the ledger (TD8 of the review in the
 * writer's words). Every text it posts, `unconfirmed` and the reason of an
 * unexplained finding too, is held to no escaped line break.
 */
function checkFindingV4(id: string, entries: readonly FindingEntryV4[], lineCount: AnswerCheckInput['lineCount'], major: boolean, facts: DecisionFacts, holders: string): CheckedPart<FindingExplanationV4> {
  const entry = singleEntry(id, entries);
  if ('settled' in entry) {
    const { settled } = entry;
    return settled.value === null ? settled : { value: settled.value, failures: [...settled.failures, ...escapedBreakFailures(`the reason ${id} is unexplained`, [settled.value.reason])] };
  }
  const { title, problem, cases, diagram, checked, kind, action, unconfirmed, fix, ask } = entry.explanation;
  // A minor finding's comment posts no case, diagram or check of its own, so those cannot drop it, as in version 2.
  const posted = major;
  const postedCases = posted ? cases : [];
  const postedChecked = posted ? checked : null;
  const postedDiagram = posted ? diagram : null;
  const decisionTexts = [...(fix === null ? [] : [fix.text, fix.departure ?? '']), ...(ask === null ? [] : [ask.question, ask.recommendation, ...ask.options.flatMap((option) => [option.means, option.cost, option.rule])])];
  const failures = [
    ...(blank(title) ? [`${id} has no title`] : []),
    ...(blank(problem) ? [`${id} says no problem`] : []),
    ...(posted && cases.length === 0 ? [`${id} has no case`] : []),
    ...postedCases.flatMap((cited, index) => {
      const what = `case ${String(index + 1)} of ${id}`;
      return [...(blank(cited.sentence) ? [`${what} has no sentence`] : []), ...linesFailures(what, cited.lines, lineCount)];
    }),
    ...(postedChecked !== null && blank(postedChecked) ? [`${id} says nothing of how its verifier checked it`] : []),
    ...(!major && kind === null ? [`${id} is a minor finding and has no kind`] : []),
    ...(major && kind !== null ? [`${id} is a major finding and has the kind ${kind}, which only a minor finding has`] : []),
    ...(blank(action) ? [`${id} says not what deep-review would do`] : []),
    ...decisionTextFailures(id, fix, ask, facts),
    ...(facts.unconfirmed !== null && (unconfirmed === null || blank(unconfirmed)) ? [facts.unconfirmed === 'in-part' ? `${id} is CONFIRMED in part, and the explanation does not say in \`unconfirmed\` which part is not confirmed and why` : `${id} has a PLAUSIBLE verdict whose verifier says why it is not confirmed, and the explanation does not say why`] : []),
    ...(facts.unconfirmed === null && unconfirmed !== null && blank(unconfirmed) ? [`${id} gives an empty unconfirmed; give null, since its verdict records no reason it is not confirmed`] : []),
    ...(facts.unconfirmed === null && unconfirmed !== null && !blank(unconfirmed) ? [`${id} says why it is not confirmed, which only ${holders} has`] : []),
    ...verdictFailures(`the explanation of ${id}`, [title, problem, action, postedDiagram ?? '', postedChecked ?? '', ...postedCases.map((cited) => cited.sentence), ...decisionTexts]),
    ...escapedBreakFailures(`the explanation of ${id}`, [title, problem, action, postedChecked ?? '', unconfirmed ?? '', ...postedCases.map((cited) => cited.sentence), ...decisionTexts]),
    ...diagramFailuresOf(`the diagram of ${id}`, postedDiagram),
  ];
  return { value: { id, unexplained: false, title, problem, cases, diagram, checked, kind, action, unconfirmed, fix, ask }, failures };
}

/** One short text of an answer: the field of Table 1 that holds it, how a failure names it, and the text. */
export interface ShortText {
  readonly field: ShortField;
  readonly what: string;
  readonly text: string;
}

/** The text of a field that can be null, or none where the answer gives null. */
const textOrNone = (field: ShortField, what: string, text: string | null): ShortText[] => (text === null ? [] : [{ field, what, text }]);

/** The short texts of the entry of one finding, in the order of Table 1. */
function shortFindingTexts({ id, title, problem, unconfirmed, fix, ask }: ShortFinding): ShortText[] {
  return [
    { field: 'title', what: `the short title of ${id}`, text: title },
    { field: 'problem', what: `the short problem of ${id}`, text: problem },
    ...textOrNone('unconfirmed', `the short \`unconfirmed\` of ${id}`, unconfirmed),
    ...(fix === null ? [] : [
      { field: 'request' as const, what: `the request of ${id}`, text: fix.request },
      { field: 'done' as const, what: `the condition \`done\` of ${id}`, text: fix.done },
      ...textOrNone('departure', `the short departure of ${id}`, fix.departure),
      ...textOrNone('choice', `the short choice of ${id}`, fix.choice),
    ]),
    ...(ask === null ? [] : [
      { field: 'question' as const, what: `the short question of ${id}`, text: ask.question },
      ...ask.options.flatMap((option): ShortText[] => {
        const what = `the short option ${String(option.number)} of ${id}`;
        return [
          { field: 'means', what: `what ${what} means`, text: option.means },
          { field: 'cost', what: `the cost of ${what}`, text: option.cost },
          { field: 'rule', what: `the rule of ${what}`, text: option.rule },
        ];
      }),
      { field: 'recommendation' as const, what: `the short recommendation of ${id}`, text: ask.recommendation },
    ]),
  ];
}

/**
 * The texts of each piece of the short texts, by the piece, each text with
 * its field (Table 1 of the design of the review that gives requests). The
 * checks of the facts and the count of the language both read the texts
 * from here, so no text of a piece escapes either. A piece that `short`
 * does not have gives no text.
 */
export const shortTexts = {
  change: (change: ShortAnswer['change']): ShortText[] => textOrNone('change', '`short.change`', change),
  look: (look: ShortAnswer['look']): ShortText[] => (look ?? []).map((item, index) => ({ field: 'text', what: `the text of item ${String(index + 1)} of \`short.look\``, text: item.text })),
  risk: (risk: ShortAnswer['risk']): ShortText[] => (risk ?? []).map((text, index) => ({ field: 'risk', what: `sentence ${String(index + 1)} of \`short.risk\``, text })),
  finding: shortFindingTexts,
  accepted: ({ id, text }: ShortAccepted): ShortText[] => [{ field: 'text', what: `what the change accepts for ${id}`, text }],
} as const;

/** The failures of a fact that each short text can have (Table 3): it is empty, it holds a verdict of the review outside a code span, or it holds an escaped line break. */
function shortTextFailures(texts: readonly ShortText[]): string[] {
  return texts.flatMap(({ what, text }) => [...(blank(text) ? [`${what} is empty`] : []), ...verdictFailures(what, [text.replaceAll(codeSpans, '')]), ...escapedBreakFailures(what, [text])]);
}

/** The most places to look that the short texts give (R8 of the review that gives requests). */
export const maxShortLook = 3;

/**
 * The places to look checked: 3 at most; each path a file at the head, or
 * one the change removed; each condition one that is true for the run,
 * with one item; and an item for each true condition but one that the same
 * answer could not explain from the code, for which `conditions` says what
 * the code shows.
 */
function checkShortLook(look: readonly ShortLook[], conditions: readonly ConditionSentence[], input: WrittenAnswerCheckInput, removed: ReadonlySet<string>): string[] {
  const held = input.core.held.map((entry) => entry.condition);
  const unexplained = new Set(conditions.filter((entry) => entry.unexplained !== null).map((entry) => entry.condition));
  const { missing, repeated, stray } = idCoverage(look.flatMap((item) => item.condition ?? []), held);
  return [
    ...(look.length > maxShortLook ? [`\`short.look\` has ${String(look.length)} items, and it has ${String(maxShortLook)} at most`] : []),
    ...look.flatMap(({ path, name }, index) => {
      const what = `item ${String(index + 1)} of \`short.look\``;
      if (!repositoryPath(path)) return [`${what} names ${JSON.stringify(path)}, which is not a path from the root of the repository`];
      return [
        ...(input.lineCount('head', path) === null && !removed.has(path) ? [`${what} names ${path}, which is no file at the head and no file that the change removes`] : []),
        ...(name !== null && blank(name) ? [`the name of ${what} is empty; give null for a place with no name`] : []),
      ];
    }),
    ...stray.map((condition) => `\`short.look\` gives ${condition}, which the ${input.core.judge} did not judge to hold`),
    ...repeated.map(([condition, count]) => `\`short.look\` gives ${condition} in ${String(count)} items, and a condition has one`),
    ...missing.filter((condition) => !unexplained.has(condition as ChangeConditionName)).map((condition) => `\`short.look\` has no item for ${condition}, which the ${input.core.judge} judged to hold`),
    ...shortTextFailures(shortTexts.look([...look])),
  ];
}

/** Whether a field that is given only where the decision or the verdict needs it is given there and nowhere else: `missing` says that it is due and absent, and `extra` that it is given and not due. */
function dueFailures(due: boolean, text: string | null, missing: string, extra: string): string[] {
  if (due) return text === null ? [missing] : [];
  return text === null ? [] : [extra];
}

/**
 * The short texts of one finding that the review asks about, checked from
 * the entries the answer gives for its id: one entry; `fix` or `ask` as
 * the decision says; `unconfirmed`, `departure` and `choice` exactly where
 * the verdict, the decision and the open choices need them; and the
 * numbers of the options as the decision records them.
 */
function checkShortFinding(id: string, entries: readonly ShortFinding[], facts: DecisionFacts, openChoice: boolean, holders: string): CheckedPart<ShortFinding> {
  if (entries.length === 0) return { value: null, failures: [`\`short.findings\` has no entry for ${id}`] };
  if (entries.length > 1) return { value: null, failures: [`\`short.findings\` has ${String(entries.length)} entries for ${id}, and a finding has one`] };
  const entry = entries[0]!;
  const { unconfirmed, fix, ask } = entry;
  const decided = facts.decision === 'fix' ? { due: fix, other: ask, dueName: 'fix', otherName: 'ask' } : { due: ask, other: fix, dueName: 'ask', otherName: 'fix' };
  return {
    value: entry,
    failures: [
      ...(decided.due === null ? [`${id} is decided ${decided.dueName} and its entry of \`short.findings\` gives no \`${decided.dueName}\``] : []),
      ...(decided.other === null ? [] : [`${id} is decided ${decided.dueName} and its entry of \`short.findings\` gives \`${decided.otherName}\`, which only a finding decided ${decided.otherName} has`]),
      ...dueFailures(facts.unconfirmed !== null, unconfirmed, `the entry of ${id} in \`short.findings\` does not say ${facts.unconfirmed === 'in-part' ? 'in \`unconfirmed\` which part of it is not confirmed' : 'why its PLAUSIBLE verdict is not confirmed, which its verifier recorded'}`, `the entry of ${id} in \`short.findings\` gives \`unconfirmed\`, which only ${holders} has`),
      ...(facts.decision !== 'fix' || fix === null ? [] : [
        ...dueFailures(facts.departs, fix.departure, `${id} departs from a written rule, and its entry of \`short.findings\` does not say the rule, the fact against it and what the fix does`, `${id} departs from no written rule, and its entry of \`short.findings\` gives a \`departure\``),
        ...dueFailures(openChoice, fix.choice, `${id} has a choice that no decision settled, and its entry of \`short.findings\` does not give it`, `${id} has no choice that the decision left open, and its entry of \`short.findings\` gives a \`choice\``),
      ]),
      ...(facts.decision !== 'ask' || ask === null ? [] : optionNumberFailures(`the entry of ${id} in \`short.findings\``, ask, facts.options)),
      ...shortTextFailures(shortTexts.finding(entry)),
    ],
  };
}

/** What the change accepts for one finding, checked: one entry for its id, and `strays`, the failures that the entries for other ids give each piece. */
function checkShortAccepted(id: string, entries: readonly ShortAccepted[], strays: readonly string[]): CheckedPart<ShortAccepted> {
  const own = entries.filter((entry) => entry.id === id);
  if (own.length === 0) return { value: null, failures: [`\`short.accepted\` has no entry for ${id}`, ...strays] };
  if (own.length > 1) return { value: null, failures: [`\`short.accepted\` has ${String(own.length)} entries for ${id}, and a finding has one`, ...strays] };
  return { value: own[0]!, failures: [...shortTextFailures(shortTexts.accepted(own[0]!)), ...strays] };
}

/**
 * The short texts of an answer of version 6 checked piece by piece against
 * the facts of the run (R13, TD5, Table 3 of the review that gives
 * requests). An entry of `findings` that names no finding the review asks
 * about is a stray one, as in the other parts; so is an entry of
 * `accepted` in a run where the change accepts no finding. No failure of
 * the language is here: the engine counts those after the merge, since
 * they remove no text (TD6).
 */
function checkShort(output: WriterOutputV6, input: WrittenAnswerCheckInput, held: ShortCheckInput, factsOf: (id: string) => DecisionFacts): { readonly short: CheckedShort; readonly strays: readonly string[] } {
  const { change, look, risk, findings, accepted } = output.short;
  const unexplained = new Set(output.findings.filter((entry) => entry.explanation === null && entry.unexplained !== null).map((entry) => entry.id));
  const notAccepted = [...new Set(accepted.map((entry) => entry.id))].filter((id) => !held.accepted.includes(id));
  const acceptedStrays = notAccepted.map((id) => `\`short.accepted\` names ${JSON.stringify(id)}, which is no finding that the stated intent of the change settled`);
  return {
    short: {
      change: { value: change, failures: [...shortTextFailures(shortTexts.change(change)), ...idsIn(change, input.core.candidates).map((id) => `\`short.change\` names ${id}, an id of this review; it is about the change as submitted, and names no finding or candidate`)] },
      look: { value: look, failures: checkShortLook(look, output.conditions, input, held.removed) },
      risk: { value: risk, failures: [...(risk.length === held.unconfirmed ? [] : [`\`short.risk\` has ${String(risk.length)} sentences, and the assessor did not confirm ${counted(held.unconfirmed, 'fact', 'facts')}; give one sentence for each, in their order, and no other`]), ...shortTextFailures(shortTexts.risk(risk))] },
      findings: new Map(input.ids.map((id) => [id, unexplained.has(id) ? null : checkShortFinding(id, findings.filter((entry) => entry.id === id), factsOf(id), held.openChoices.has(id), unconfirmedHolders(input.decided))])),
      accepted: new Map(held.accepted.map((id) => [id, checkShortAccepted(id, accepted, acceptedStrays)])),
    },
    strays: [...findings.map((entry) => entry.id).filter((id) => !input.ids.includes(id)), ...(held.accepted.length === 0 ? notAccepted : [])],
  };
}

/**
 * An answer of version 4 to 6 checked part by part (R2, R3, PD11, TD2, TD7,
 * TD8 of the review in the writer's words; R11 of the risk of a change):
 * each part of version 3 that
 * it keeps as version 3 checks it; the summary and what the review did
 * not examine said, with no verdict; each finding to explain against its
 * decision; and one entry of `left` for each finding left as is. Every
 * text but a diagram is held to no escaped line break, which version 3
 * is not. No check holds a text to a length (TD7) or to a form (TD8). The
 * short texts of an answer of version 6 are checked against `input.short`,
 * each piece alone, so a failure in them never drops one of these parts,
 * and none of these drops one of them (TD5 of the review that gives
 * requests).
 */
export function checkWrittenAnswer(output: WriterOutputV4 | WriterOutputV5 | WriterOutputV6, input: WrittenAnswerCheckInput): CheckedWrittenAnswer {
  const entries = new Map(input.ids.map((id): [string, FindingEntryV4[]] => [id, []]));
  const strays: string[] = [];
  for (const entry of output.findings) {
    const of = entries.get(entry.id);
    if (of === undefined) strays.push(entry.id);
    else of.push(entry);
  }
  const { major, refuted: refutedIds } = input.report;
  const facts = (id: string): DecisionFacts => {
    const given = input.decided.get(id);
    if (given === undefined) throw new Error(`Finding ${id} to explain has no decision that asks a person to act`);
    return given;
  };
  const { core, conditions, areas, refuted } = output;
  const risk = 'risk' in output ? output.risk : null;
  if ('short' in output && input.short === undefined) throw new Error('An answer with the short texts of the form `requests` is checked against the findings the change accepts, the open choices and the facts not confirmed of its run');
  const short = 'short' in output ? checkShort(output, input, input.short!, facts) : null;
  return {
    core: { value: core, failures: [...checkCore(core, input.core), ...escapedBreakFailures('the core', [core.title, core.what, core.why ?? ''])] },
    conditions: { value: conditions, failures: [...checkConditions(conditions, input.core.held, input.core.judge), ...conditions.flatMap((entry) => escapedBreakFailures(`the entry for ${entry.condition}`, [entry.explanation ?? '', entry.unexplained ?? '']))] },
    conclusion: { value: output.summary, failures: checkText('the summary', output.summary) },
    areas: { value: areas, failures: [...checkAreas(areas, input.ids, major), ...areas.flatMap((area, index) => escapedBreakFailures(`area ${String(index + 1)}`, [area.title, area.intro]))] },
    findings: new Map(input.ids.map((id) => [id, checkFindingV4(id, entries.get(id)!, input.lineCount, major.includes(id), facts(id), unconfirmedHolders(input.decided))])),
    left: { value: output.left, failures: checkLeft(output.left, input.left, input.ids) },
    refuted: { value: refuted, failures: [...checkRefuted(refuted, refutedIds), ...refuted.flatMap((line) => escapedBreakFailures(`the refuted line for ${line.id}`, [line.claim, line.why]))] },
    notExamined: { value: output.notExamined, failures: checkText('what the review did not examine', output.notExamined) },
    risk: input.unconfirmed === null ? null : { value: risk, failures: checkRisk(risk, input.unconfirmed, input.core.candidates) },
    short: short?.short ?? null,
    strays: short === null ? strays : [...new Set([...strays, ...short.strays])],
  };
}
