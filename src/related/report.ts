/**
 * The part "Related repositories" of the section "What the review covered"
 * of the report (R14 of a review that reads related repositories, the
 * section "The gaps, the report and the JSON form" of its design): the
 * note of the namer, a table of the related trees with what permitted each
 * one (R10 of the related repositories of a listed owner), or the sentence
 * that takes its place, each entry that is not a gap with its cause, and each
 * citation whose check did not find it as written, with its place.
 */
import type { RelatedCited } from '../checkpoint/events.ts';
import { rejectedEntries, fromLocalFallback, isUnconfirmed, lostTreeOf, permittedBy, treesAnyWorkerHad, type RelatedState, type RelatedTree } from '../checkpoint/related-state.ts';
import { codeSpan, inlineText, tableCell } from '../review/markdown.ts';
import type { CitationResult } from '../review/vocabulary.ts';
import { isRelatedListedCause } from './gaps.ts';
import { ownerGrounds, type OwnerGrounds } from './readers.ts';
import { causeSentences, revisionWords, shownCommitLength, selectionWords, sourceWords } from './scope.ts';

/** Why a check did not find a citation as written (Table 6 of the design). */
export const citationResultWords: Readonly<Record<Exclude<CitationResult, 'found'>, string>> = {
  'no-tree': 'the run has no related tree of that repository at that commit',
  'no-file': 'the path is not a file at that commit',
  'no-line': 'the file has fewer lines',
  'unchecked': 'the store did not contain the commit when the citation was checked',
};

/** The text that holds a citation, as the report names it. */
export function placeWords(place: RelatedCited['citations'][number]['place']): string {
  switch (place.kind) {
    case 'candidate':
      return `candidate ${place.id}`;
    case 'finding':
      return `finding ${place.id}`;
    case 'verdict':
      return `the verdict on candidate ${place.id}`;
    case 'decision':
      return `the decision ${place.id}`;
    case 'triage':
      return 'the account of the triage';
    case 'assessor':
      return 'the assessment of the risk';
    case 'writer':
      return 'the explanation of the writer';
    case 'fixer':
      return 'the answer of a fixer';
    case 'documentation':
      return 'the answer of the documentation worker';
    case 'valuer':
      return 'the facts of the valuer';
  }
}

/** What gave the commit of a tree, with what the reader must know of it. */
function commitSource(tree: RelatedTree): string {
  if (tree.resolution.by === 'text') return 'the text, by its full name';
  if (fromLocalFallback(tree)) return 'a local clone, because the remote did not answer';
  return tree.resolution.by === 'local' ? 'a local clone' : 'the remote';
}

/** The notes of a row: an unconfirmed commit, and a tree a later invocation lost. */
function rowNotes(related: RelatedState, tree: RelatedTree): string {
  const lost = lostTreeOf(related, tree.place);
  const notes = [
    ...(isUnconfirmed(tree) ? ['code did not confirm that a branch or a tag of the repository contains this commit'] : []),
    ...(lost === undefined ? [] : [`a later invocation lost this tree, so no worker from the phase ${lost.phase} on read it`]),
  ];
  return notes.length === 0 ? '' : ` (${notes.join('; ')})`;
}

/** Why a run of a pull request read a tree that only a listed owner permitted, after the words "the owner list" (Table 1 of the design of the related repositories of a listed owner). */
function groundsWords(grounds: OwnerGrounds): string {
  switch (grounds.kind) {
    case 'under-review':
      return 'it is the repository under review';
    case 'public':
      return 'the host gives the visibility `public`';
    case 'internal':
      return `the host gives the visibility \`internal\` for it and \`${grounds.reviewed}\` for the repository under review${grounds.otherOwner ? '. The 2 repositories have different owners, and code did not confirm that the owners are in one enterprise.' : ''}`;
  }
}

/** What permitted a tree, from the record: a pattern of the permitted list, or a listed owner and why each reader of the review can read the repository. */
function permissionWords(related: RelatedState, tree: RelatedTree, reviewed: string | null): string {
  switch (permittedBy(related, tree.entry)) {
    case 'exact':
      return 'an exact identity of the permitted list';
    case 'wildcard':
      return 'a wildcard pattern of the permitted list';
    case 'owner':
      return `the owner list, and ${reviewed === null ? 'the run has no pull request, so the operator is its reader' : groundsWords(ownerGrounds(tree.entry.repository, reviewed, related.readers))}`;
  }
}

/** The part for a run with the phase `related`, as lines with its `## ` heading; null for a run without it. `reviewed` is the repository of the pull request of the run, or null. */
export function relatedReportSection(related: RelatedState | null, reviewed: string | null): string[] | null {
  if (related === null) return null;
  const lines = ['## Related repositories', ''];
  if (related.context.length > 0) {
    lines.push('Guidelines for the namer', '', '| Repository | Default HEAD | Resolved by | Objects from | Documents available | Failure |', '|---|---|---|---|---|---|');
    for (const result of related.context) {
      const failure = result.cause === null ? '-' : tableCell(`${result.cause} (${inlineText(result.detail!)})`);
      lines.push(`| ${tableCell(codeSpan(result.repository))} | ${result.commit ?? '-'} | ${result.by === 'local' ? 'local fallback' : result.by ?? '-'} | ${result.from ?? '-'} | ${String(result.documents.length)} | ${failure} |`);
    }
    lines.push('');
  }
  const named = related.named;
  if (named !== null && named.note.trim() !== '') lines.push(`The note of the namer: ${inlineText(named.note.trim())}`, '');
  const trees = treesAnyWorkerHad(related);
  if (trees.length > 0) {
    lines.push('The review read these related repositories, each at one commit:', '', '| Repository | Commit | Given by | Revision | Named by | Permitted by | Reason |', '|---|---|---|---|---|---|---|');
    for (const tree of trees) {
      const { entry, resolution } = tree;
      lines.push(`| ${tableCell(inlineText(entry.repository))} | ${resolution.commit!.slice(0, shownCommitLength)}${rowNotes(related, tree)} | ${commitSource(tree)} | ${tableCell(revisionWords(entry.revision))} | ${tableCell(selectionWords(entry.source, related, ': '))} | ${permissionWords(related, tree, reviewed)} | ${tableCell(inlineText(entry.reason))} |`);
    }
  } else if (related.failure !== null) lines.push('The namer failed, so the review read no related repository.');
  else if (named === null || named.entries.length === 0) lines.push('The namer named no related repository.');
  else lines.push('The namer named related repositories, and the review read none of them.');
  const listed = rejectedEntries(related).filter(({ cause }) => isRelatedListedCause(cause));
  if (listed.length > 0) {
    lines.push('', 'The review did not read these entries of the namer, and none of them is a gap:', '');
    for (const { entry, cause } of listed) lines.push(`- ${inlineText(entry.repository)} at ${revisionWords(entry.revision)}, named by ${sourceWords(entry.source, related)}: ${causeSentences[cause]}`);
  }
  const missed = related.citations.flatMap((citation) => (citation.result === 'found' ? [] : [{ citation, result: citation.result }]));
  if (missed.length > 0) {
    lines.push('', 'A check did not find these citations of related trees as written:', '');
    for (const { citation, result } of missed) lines.push(`- \`${citation.text}\` in ${placeWords(citation.place)}: ${citationResultWords[result]}.`);
  }
  return lines;
}
