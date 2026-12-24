/**
 * The checks of the valuer's answer (R7, R9, TD6, TD7, TD15, TD16 of the
 * review value of a finding): one entry for each finding of the task, each
 * basis with words, a quote that its source contains, and `outside-fact`
 * only for a finding with an open fact. The engine refuses an answer with
 * a fault while the valuer has an attempt left. On its last attempt, each
 * entry with no fault is recorded, and each other finding of the task is
 * recorded as refused, with the reason (`valuerContribution` in
 * `phases.ts`; the replay of the valuer checks its answers here too).
 */
import { valueLimitsV1, type RankedFinding, type RecordedValue, type ScopeState, type StatementSource, type ValuesRecorded } from '../checkpoint/events.ts';
import type { ReviewState } from '../checkpoint/review-fold.ts';
import { findingsToValue, hasOpenFact } from '../checkpoint/value-state.ts';
import { spaced } from '../related/identity.ts';
import { maxQuoteLength } from '../related/limits.ts';
import { changeFileStates, characters, commitNamed, holds, pullRequestHolds, shortestQuote, spacedHolds, type FileStates } from '../related/names.ts';
import { documentPath, sourcePath } from '../related/paths.ts';
import { filesNotIgnored, type CommitMessage } from '../scope/git.ts';
import { changeShapeOf } from './brief.ts';
import { inlineText } from './markdown.ts';
import { faultsMessage, type ValuerOutput } from './schemas.ts';
import { truncated } from './steps.ts';
import type { ChangeMessages, PullRequestText } from './tasks.ts';
import { maxRecordedTextLength } from './vocabulary.ts';

/** The texts of the change that a statement can come from (R2), as the valuer's task gave them. */
export interface ValueCheckInput {
  /** The commits of the change from the base to the head, with their messages; none for a history git could not read. */
  readonly commits: readonly CommitMessage[];
  /** The title and the description of the pull request, the description cut as the task cut it; null in a run of no pull request. */
  readonly pullRequest: PullRequestText | null;
  /** The 2 states of a path from the root of the repository, which the check asks only for a path that `sourcePath` accepts, since git gives an error for a path outside the repository. */
  readonly fileOf: (path: string) => FileStates;
}

/** The texts of the change `scope` as the checks read them: `messages` and `pullRequest` as the task gave them, and the 2 states of each file in `worktree`, whose uncommitted files count for a change that holds them. */
export const changeTextsOf = (worktree: string, scope: Pick<ScopeState, 'mode' | 'base' | 'head'>, messages: ChangeMessages, pullRequest: PullRequestText | null): ValueCheckInput => ({
  commits: messages.kind === 'read' ? messages.messages : [],
  pullRequest,
  fileOf: changeShapeOf(scope) === 'commit' ? changeFileStates(worktree, scope, false) : worktreeFilesOf(worktree, scope),
});

/** The 2 states of a path for a change that holds the working tree (TD6). A file counts as left by the change only when git tracks it or lists it as untracked and not ignored: an ignored file, such as one of a dependency, and a file inside a submodule are in no commit of the change. Git lists the files once, for the first path that is asked for. */
function worktreeFilesOf(worktree: string, scope: Pick<ScopeState, 'base' | 'head'>): (path: string) => FileStates {
  const statesOf = changeFileStates(worktree, scope, true);
  let listed: ReadonlySet<string> | null = null;
  return (path) => {
    listed ??= new Set(filesNotIgnored(worktree));
    const states = statesOf(path);
    return listed.has(path) ? states : { ...states, change: null };
  };
}

type ValuerEntry = ValuerOutput['entries'][number];

/** The answer of the valuer after its checks: what the record holds of it, and the indexes it gives that no finding of the task has, in the order of the answer. */
export interface CheckedValues extends Pick<ValuesRecorded, 'entries' | 'refused'> {
  readonly strays: readonly number[];
}

/** A check that found its value, or the faults that keep it from one, each a clause for a reader who did not see the answer. */
type Checked<T> = { readonly value: T } | { readonly faults: readonly string[] };

/** What keeps a basis from the record, if anything. */
function basisFaults(fact: string, basis: string): string[] {
  if (basis.trim() === '') return [`the basis of the ${fact} is blank`];
  return basis.length > valueLimitsV1.basis ? [`the basis of the ${fact} has more than ${String(valueLimitsV1.basis)} characters`] : [];
}

/** The columns that a text at the start of a line of Markdown takes, with a tab up to the next multiple of 4. */
const columnsOf = (text: string): number => [...text].reduce((columns, character) => (character === '\t' ? columns + 4 - (columns % 4) : columns + 1), 0);

/** The column where the content of a list item begins, when a line opens one, or null. As CommonMark reads it, a mark needs white space or the end of the line after it, and only an item with text, whose number is 1 if it has a number, ends a paragraph above it. */
function itemContent(line: string, afterParagraph: boolean): number | null {
  const item = /^( {0,3}(?:[-*+]|(\d{1,9})[.)]))(?:([ \t]+)(.*))?$/.exec(line);
  if (item === null) return null;
  const [, mark = '', number, space = '', text = ''] = item;
  if (afterParagraph && (text.trim() === '' || (number !== undefined && Number(number) !== 1))) return null;
  const end = columnsOf(mark);
  const content = columnsOf(mark + space);
  // An item with no text, or one that begins with indented code, has its content one column after the mark.
  return text === '' || content - end > 4 ? end + 1 : content;
}

/** Whether a line is one of a quote, of a table (a row that begins with `|`, or the line below the names of its columns), or of HTML, for which a tag is enough and a link in `<` and `>` is not. */
const opensOtherBlock = (line: string): boolean => /^ {0,3}(?:[>|]|:?-+:?[ \t]*\||<(?:[!?]|\/?[a-z][a-z\d-]*(?:[\s/>]|$)))/i.test(line);

/**
 * The text of the first heading of a document in Markdown, or null for one
 * with none: an ATX heading, or the paragraph above a line of `=` or `-`.
 * The front matter, each fenced block and each HTML comment that begins a
 * line have none, and a line of a list item, a quote, a table or HTML is no
 * line of such a paragraph.
 */
export function firstHeading(document: string): string | null {
  const lines = document.replace(/^\uFEFF/, '').split(/\r\n|[\n\r]/);
  let at = 0;
  if (lines[0]?.trimEnd() === '---') {
    const end = lines.findIndex((line, index) => index > 0 && /^(---|\.\.\.)\s*$/.test(line));
    if (end !== -1) at = end + 1;
  }
  let fence: string | null = null;
  // Whether the lines being read are in an HTML comment, which ends with the line that holds its end mark, or with the document.
  let comment = false;
  let paragraph: string[] = [];
  // The block that is no plain paragraph and holds the lines being read, by the column from which a line belongs to it after a blank line: that of the content of a list item, and none for a quote, a table or HTML, which a blank line ends.
  let block: number | null = null;
  // Whether a line with less indentation can continue that block, as it does with no blank line, no fenced block and no comment between them.
  let continues = false;
  for (; at < lines.length; at += 1) {
    const line = lines[at]!;
    // A line of 3 backticks or more with one more after them starts no fenced block: it is text with a code span, as CommonMark reads it. The author of a change writes these lines, so each expression here takes a time in proportion to the length of the line.
    const mark = /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})(.*)$/s.exec(line);
    if (fence !== null) {
      if (mark !== null && mark[1]!.startsWith(fence) && mark[2]!.trim() === '') fence = null;
      continue;
    }
    if (comment) {
      comment = !line.includes('-->');
      continue;
    }
    const indent = columnsOf(/^[ \t]*/.exec(line)![0]);
    if (mark !== null || /^ {0,3}<!--/.test(line)) {
      if (mark !== null) fence = mark[1]!;
      else comment = !line.includes('-->');
      paragraph = [];
      if (block !== null && indent < block) block = null;
      continues = false;
      continue;
    }
    if (line.trim() === '') {
      paragraph = [];
      if (block === Infinity) block = null;
      continues = false;
      continue;
    }
    const heading = /^ {0,3}#{1,6}(?:[ \t](.*))?$/s.exec(line);
    if (heading !== null) return (heading[1] ?? '').trim().replace(/(?:^|[ \t])#+$/, '').trim();
    if (paragraph.length > 0 && /^ {0,3}(=+|-+)[ \t]*$/.test(line)) return paragraph.join(' ').trim();
    if (block !== null && indent >= block) {
      continues = true;
      continue;
    }
    if (!continues) block = null;
    // A line of 3 or more `-`, `*` or `_` is a rule between blocks, also below a list or a quote.
    if (/^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(line)) {
      paragraph = [];
      block = null;
      continue;
    }
    const opened = itemContent(line, paragraph.length > 0) ?? (opensOtherBlock(line) ? Infinity : null);
    if (opened !== null) {
      paragraph = [];
      block = opened;
      continues = true;
      continue;
    }
    // A line that continues the block, and indented code, start no paragraph that a line below can turn into a heading.
    if (block === null && (paragraph.length > 0 || indent < 4)) paragraph.push(line.trim());
  }
  return null;
}

/** Whether a text contains `name` at a place where the text before it and the text after it let it stand as a whole. */
function standsIn(text: string, name: string, whole: (before: string, after: string) => boolean): boolean {
  for (let at = text.indexOf(name); at !== -1; at = text.indexOf(name, at + 1)) {
    if (whole(text.slice(0, at), text.slice(at + name.length))) return true;
  }
  return false;
}

/** Whether a text names a document by its complete path (TD16): no character of a longer path before it, or a link of GitHub, whose path follows `/blob/` and one name; and none after it, where a period counts only with a letter or a digit after it. */
const namesPath = (text: string, path: string): boolean =>
  standsIn(text, path, (before, after) => (!/[\p{L}\p{N}_\-./]$/u.test(before) || /\/blob\/[^/\s]+\/$/.test(before)) && !/^(?:[\p{L}\p{N}_\-/]|\.[\p{L}\p{N}])/u.test(after));

/** Whether a text names a document by its complete heading (TD16), with each run of white space as one space: no letter, digit or `_` directly before or after it, and no `.` or `-` that joins it to a letter or a digit, so `Release 1` stands in "prepare Release 1." and not in "Release 12" or "Release 1.2". */
const namesHeading = (text: string, heading: string): boolean =>
  standsIn(spaced(text), spaced(heading), (before, after) => !/(?:[\p{L}\p{N}_]|[\p{L}\p{N}][.-])$/u.test(before) && !/^(?:[\p{L}\p{N}_]|[.-][\p{L}\p{N}])/u.test(after));

/**
 * Whether the change names a document (R2, TD16): its title, its
 * description or a commit message contains the complete path of the
 * document, or its complete first heading as the change leaves it, as
 * words of their own: a letter of any script next to the heading makes it
 * part of a longer word, since a wrong match can give a wrong `low`. A
 * heading of one word names nothing, since a text can contain that word
 * for a different reason.
 */
export function namesDocument(input: Pick<ValueCheckInput, 'commits' | 'pullRequest'>, path: string, document: string): boolean {
  const texts = [...(input.pullRequest === null ? [] : [input.pullRequest.title, input.pullRequest.body ?? '']), ...input.commits.map((commit) => commit.message)];
  if (texts.some((text) => namesPath(text, path))) return true;
  const heading = firstHeading(document);
  return heading !== null && heading.split(/\s+/).length >= 2 && texts.some((text) => namesHeading(text, heading));
}

/** A file as the checks of one answer search it: its 2 states with each run of white space as one space, and whether the change names it as a document. */
interface SearchedFile {
  readonly base: string | null;
  readonly change: string | null;
  readonly named: () => boolean;
}

/** What the checks of one answer read: the texts of the change, and each file as they search it. */
interface AnswerCheckInput extends Pick<ValueCheckInput, 'commits' | 'pullRequest'> {
  readonly searched: (path: string) => SearchedFile;
}

/** The input of the checks of one answer. Its entries can quote one large file many times, so each file is normalized once, and its first heading is searched for once, at the first entry that needs it. */
function answerCheckInput(input: ValueCheckInput): AnswerCheckInput {
  const files = new Map<string, SearchedFile>();
  const searched = (path: string): SearchedFile => {
    let file = files.get(path);
    if (file === undefined) {
      const { base, change } = input.fileOf(path);
      let named: boolean | null = null;
      file = {
        base: base === null ? null : spaced(base),
        change: change === null ? null : spaced(change),
        named: () => (named ??= change !== null && namesDocument(input, path, change)),
      };
      files.set(path, file);
    }
    return file;
  };
  return { commits: input.commits, pullRequest: input.pullRequest, searched };
}

/** A source of the kind `file` (R7, TD16): the file as the change leaves it contains the quote, and the file before the change does not, unless it is a document that the change names, whose older words are recorded as `older`. */
function checkedFile(given: NonNullable<ValuerEntry['addedInformation']['source']>, quote: string, input: AnswerCheckInput): Checked<{ source: StatementSource; older: boolean }> {
  const { path, part } = given;
  if (path === null || part === null) return { faults: [`the source is a file and gives no ${path === null ? 'path' : 'part'}`] };
  const named = `the file ${truncated(inlineText(path), 200)}`;
  if (path.length > valueLimitsV1.path) return { faults: [`the path of the source has more than ${String(valueLimitsV1.path)} characters`] };
  if (!sourcePath(path)) return { faults: [`${named} is not named by its path from the root of the repository`] };
  if (part === 'document' && !documentPath(path)) return { faults: [`${named} is no Markdown file, so it is no document`] };
  const file = input.searched(path);
  // With no file at the base either, a file can still be on disk, such as one that git ignores, so the reason speaks of the change alone.
  if (file.change === null) return { faults: [`the change ${file.base === null ? 'holds' : 'leaves'} no file at ${truncated(inlineText(path), 200)}`] };
  if (!spacedHolds(file.change, quote)) return { faults: [`${named} does not contain the quote`] };
  const older = file.base !== null && spacedHolds(file.base, quote);
  if (older && part !== 'document') return { faults: [`${named} already contained the quote before the change`] };
  if (older && !file.named()) return { faults: [`${named} already contained the quote before the change, and no text of the change names this document by its complete path from the root or by its complete title of 2 words or more`] };
  return { value: { source: { kind: 'file', path, part }, older } };
}

/** The source of a statement, with only the fields of its kind, once its text contains the quote. */
function checkedSource(given: NonNullable<ValuerEntry['addedInformation']['source']>, quote: string, input: AnswerCheckInput): Checked<{ source: StatementSource; older: boolean }> {
  switch (given.kind) {
    case 'pull-request':
      return pullRequestHolds(input.pullRequest, quote) ? { value: { source: { kind: 'pull-request' }, older: false } } : { faults: ['the title and the description of the pull request do not contain the quote'] };
    case 'commit': {
      if (given.commit === null) return { faults: ['the source is a commit and gives no name of a commit'] };
      const commit = given.commit.toLowerCase();
      const named = commitNamed(input.commits, commit);
      if (named === null) return { faults: [`${truncated(inlineText(given.commit), 80) || 'a blank text'} is not the start of the name of exactly one commit of the change`] };
      // The record has the full name, since the start that the answer gave can be too short for a reader to find the commit.
      return holds(named.message, quote) ? { value: { source: { kind: 'commit', commit: named.commit }, older: false } } : { faults: [`the message of the commit ${commit} does not contain the quote`] };
    }
    case 'file':
      return checkedFile(given, quote, input);
  }
}

/** The added information of an entry, with its statement and its source for `already-stated` and neither for `not-stated`. */
function checkedAddedInformation({ value, basis, quote, source }: ValuerEntry['addedInformation'], input: AnswerCheckInput): Checked<RecordedValue['addedInformation']> {
  const faults = basisFaults('added information', basis);
  if (value === 'not-stated') {
    if (quote !== null || source !== null) faults.push(`the added information is \`not-stated\` and gives a ${quote === null ? 'source' : 'quote'}`);
    return faults.length > 0 ? { faults } : { value: { value, basis } };
  }
  if (quote === null || source === null) return { faults: [...faults, `the added information is \`already-stated\` and gives no ${quote === null ? 'quote' : 'source'}`] };
  if (characters(quote.replaceAll(/\s/g, '')) < shortestQuote) return { faults: [...faults, `the quote has fewer than ${String(shortestQuote)} characters that are not white space`] };
  if (characters(quote) > maxQuoteLength) return { faults: [...faults, `the quote has more than ${String(maxQuoteLength)} characters`] };
  const found = checkedSource(source, quote, input);
  if ('faults' in found) return { faults: [...faults, ...found.faults] };
  return faults.length > 0 ? { faults } : { value: { value, basis, quote, ...found.value } };
}

/** One entry of the answer as the record holds it, or its faults. */
function checkedEntry(entry: ValuerEntry, finding: RankedFinding, review: Pick<ReviewState, 'candidates'>, input: AnswerCheckInput): Checked<RecordedValue> {
  const { actionability, actionCost } = entry;
  const addedInformation = checkedAddedInformation(entry.addedInformation, input);
  const faults = [...('faults' in addedInformation ? addedInformation.faults : []), ...basisFaults('actionability', actionability.basis), ...basisFaults('action cost', actionCost.basis)];
  if (actionCost.check === 'outside-fact' && !hasOpenFact(review, finding)) faults.push('the action cost is `outside-fact`, and no verifier of the finding left a fact open');
  if ('faults' in addedInformation || faults.length > 0) return { faults };
  return { value: { id: finding.id, addedInformation: addedInformation.value, actionability: { ...actionability }, actionCost: { ...actionCost } } };
}

/**
 * The valuer's answer against the findings of its task, which its indexes
 * number (`findingsToValue`): each entry with no fault as the record holds
 * it, each other finding of the task with why its entry is refused, both
 * in the order of the findings, and each index that names no finding.
 */
export function checkValues(output: ValuerOutput, review: ReviewState, input: ValueCheckInput): CheckedValues {
  const findings = findingsToValue(review);
  const answerInput = answerCheckInput(input);
  const entries: RecordedValue[] = [];
  const refused: ValuesRecorded['refused'] = [];
  for (const [index, finding] of findings.entries()) {
    const given = output.entries.filter((entry) => entry.index === index);
    const checked = given.length === 1 ? checkedEntry(given[0]!, finding, review, answerInput) : { faults: [given.length === 0 ? 'the answer has no entry for the finding' : `the answer has ${String(given.length)} entries for the finding`] };
    if ('value' in checked) entries.push(checked.value);
    else refused.push({ id: finding.id, reason: truncated(checked.faults.join('; '), maxRecordedTextLength) });
  }
  return { entries, refused, strays: output.entries.map((entry) => entry.index).filter((index) => index >= findings.length) };
}

/** Why an answer with a fault fails an attempt that is not the last one: each index that names no finding, and each refused finding by its index with the reason, which the next attempt is told. Null for an answer with no fault. */
export function valueFaults({ refused, strays }: CheckedValues, review: ReviewState): string | null {
  const ids = findingsToValue(review).map((finding) => finding.id);
  const faults = [
    ...strays.map((index) => `Entry [${String(index)}] names no finding of the task, whose findings are numbered [0] to [${String(ids.length - 1)}]`),
    ...refused.map(({ id, reason }) => `Finding [${String(ids.indexOf(id))}]: ${reason}`),
  ];
  return faults.length === 0 ? null : faultsMessage(faults);
}
