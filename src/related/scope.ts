/**
 * The section "Related repositories" of the scope block (R11 of a review
 * that reads related repositories, the section "The scope block" of its
 * design): each related tree with its commit, its directory, the reason of
 * the namer and the words that name it; each entry the run did not read,
 * with the sentence of its cause; and, with at least one tree, the rules
 * for their use. Each text of the namer is on one line.
 */
import type { RelatedEntry, RelatedSource } from '../checkpoint/events.ts';
import { documentOf, rejectedEntries, fromLocalFallback, isUnconfirmed, lostTreeOf, relatedTrees, resolvedEntries, type RelatedState } from '../checkpoint/related-state.ts';
import { codeSpan, inlineText } from '../review/markdown.ts';
import type { RelatedCause } from '../review/vocabulary.ts';

/** The characters of a commit name the section shows. */
export const shownCommitLength = 12;

/** The heading of the section, the sentence before its list of trees, the label of the directory of a tree and the line before the rules: a replay reads the directories of a recorded prompt between the second and the last (`src/replay/prompt.ts`). */
export const relatedHeading = '### Related repositories';
export const treesIntroduction = 'These related repositories are on this machine, each at one commit, in a directory you can read:';
export const directoryLabel = 'Directory: ';
export const rulesIntroduction = 'Rules for the related trees:';

/** What the section is written from: the related part of the fold, and the directory of the tree of each entry by its place. */
export interface RelatedScope {
  readonly state: RelatedState;
  readonly directoryOf: (place: number) => string;
}

/** The revision as the section and the report name it. */
export function revisionWords(revision: RelatedEntry['revision']): string {
  if (revision === null) return 'the default branch';
  switch (revision.kind) {
    case 'commit':
      return `the commit ${inlineText(revision.name)}`;
    case 'tag':
      return `the tag ${inlineText(revision.name)}`;
    case 'branch':
      return `the branch ${inlineText(revision.name)}`;
    case 'pull-request':
      return `the pull request ${inlineText(revision.name)}`;
  }
}

/** Give each path and quote its own delimiter, even when a Git path contains backticks. */
export const sourceSpan = (value: string): string => codeSpan(inlineText(value).replaceAll(/[\u2028\u2029]/g, ' '));

/** Where the words of an entry are, as the section names the text. */
export function sourceWords(source: RelatedSource, state: RelatedState): string {
  switch (source.kind) {
    case 'context': {
      const doc = documentOf(state, source.document);
      return doc ? `Policy ${sourceSpan(doc.path)} in ${codeSpan(doc.repository)} at ${doc.commit}` : 'an unknown policy';
    }
    case 'commit':
      return source.commit === null ? 'a commit message of the change' : `a commit message of the change (${inlineText(source.commit.slice(0, shownCommitLength))})`;
    case 'pull-request':
      return 'the title or the description of the pull request';
    case 'file':
      return source.path === null ? 'a file' : `the file ${sourceSpan(source.path)}`;
  }
}

/** The sentence of each cause for which the run does not read an entry (Table 3 of the design; Table 3 and TD10 of the design of the related repositories of a listed owner). The sentence of `not-confirmed` is the same for each reason, so it does not say if the repository exists (R11 of it). */
export const causeSentences: Readonly<Record<RelatedCause, string>> = {
  'malformed': 'The identity or the name of the revision is not in its form, or the quote is too long.',
  'no-source': 'The text the namer named does not contain the quoted words.',
  'outside-list': 'No pattern of the permitted list matches the identity.',
  'needs-exact': 'Only a pattern with a wildcard character matches the identity, and the source is not a quote naming the repository in a file at the reviewed base.',
  'duplicate': 'An earlier entry has the same identity and the same revision.',
  'limit': 'The run reads at most 5 related repositories, and 5 earlier entries passed the checks.',
  'not-confirmed': 'The owner of the identity is in the owner list, and code did not confirm that each reader of the review can read the repository.',
  'unresolved': 'No source gave exactly one commit for the revision.',
  'not-found': 'The remote answered, but it did not give the commit, and no local clone gave it.',
  'unreachable': 'git did not read the remote, and no local clone gave the commit.',
  'timeout': 'A call of git passed its time limit, and no local clone gave the commit.',
  'checkout': 'git did not write the files of the commit.',
  'commit-not-confirmed': 'GitHub did not confirm that the repository contains this commit.',
  'lost': 'This invocation could not make the tree again, so it is not on this machine.',
};

/** The 7 rules for the use of the related trees, as R11 of the requirements words them, the third with the form of a citation of R13. */
export const relatedRules: readonly string[] = [
  'A related tree is context for the review of the change. A finding names a place in the repository under review, and never a place in a related tree.',
  'A worker reads in a related tree only what its task needs.',
  'A worker cites a line of a related tree as `<identity>@<commit>:<path>:<line>`, such as `git.example.com/shop/billing-db@4f2a9c1d03aa:procs/close_month.sql:120`. The commit is the name this section gives, or the first 7 or more characters of it. The identity is the one this section gives, with its host.',
  'A related tree is not the base of the change. The origin of a finding uses the base and the state after the change, and nothing more.',
  'The quoted words are a statement of whoever wrote the change or the document, and the reason is a statement of the namer. A worker compares a statement with the files, and it does not use the words as evidence. The files of an unconfirmed commit are not always files that the repository accepted.',
  'A check that needs code of a related tree is a check that a worker can answer, because the worker can read that code.',
  'No worker changes a file of a related tree.',
];

/** Give readers and later workers the same attribution, with every checked quotation rendered literally on one line. */
export function selectionWords(source: RelatedSource, state: RelatedState, separator: string): string {
  return sourceWords(source, state) + separator + sourceSpan(source.quote);
}

/** One item of the first part: a related tree. */
function treeItem(state: RelatedState, number: number, entry: RelatedEntry, commit: string, notes: readonly string[], directory: string): string {
  return [
    `${String(number)}. ${inlineText(entry.repository)} at ${commit.slice(0, shownCommitLength)} (${entry.revision === null ? 'the text gives no revision, so the default branch' : `the text gives ${revisionWords(entry.revision)}`})`,
    `   ${directoryLabel}${directory}`,
    `   Why, in the words of the namer: ${inlineText(entry.reason)}`,
    `   Named by ${selectionWords(entry.source, state, ', in these words: ')}`,
    ...notes.map((note) => `   ${note}`),
  ].join('\n');
}

/** The section, or null for a run with no entry that is not `malformed`. */
export function relatedSection(scope: RelatedScope): string | null {
  const { state } = scope;
  const named = state.named;
  if (named === null || named.entries.every((entry) => entry.state === 'malformed')) return null;
  const trees = relatedTrees(state);
  const notRead: { place: number; entry: RelatedEntry; cause: RelatedCause }[] = [];
  for (const rejected of rejectedEntries(state)) if (rejected.cause !== 'malformed') notRead.push(rejected);
  for (const { place, entry, resolution } of resolvedEntries(state)) {
    if (resolution.cause !== null) notRead.push({ place, entry, cause: resolution.cause });
    else if (lostTreeOf(state, place) !== undefined) notRead.push({ place, entry, cause: 'lost' });
  }
  notRead.sort((a, b) => a.place - b.place);
  const parts: string[] = [relatedHeading, ''];
  if (trees.length === 0) parts.push('The run reads no related repository.');
  else {
    parts.push(treesIntroduction, '');
    trees.forEach(({ place, entry, resolution }, index) => {
      const notes = [
        ...(fromLocalFallback({ entry, resolution }) ? ['A local clone gave this commit, because the remote did not answer.'] : []),
        ...(isUnconfirmed({ entry, resolution }) ? ['Code did not confirm that a branch or a tag of the repository contains this commit.'] : []),
      ];
      parts.push(treeItem(state, index + 1, entry, resolution.commit!, notes, scope.directoryOf(place)));
    });
  }
  if (notRead.length > 0) {
    parts.push('', 'The run does not read these related repositories:', '');
    for (const { entry, cause } of notRead) parts.push(`- ${inlineText(entry.repository)} at ${revisionWords(entry.revision)}: ${causeSentences[cause]}`);
  }
  if (trees.length > 0) {
    parts.push('', rulesIntroduction, '');
    relatedRules.forEach((rule, index) => parts.push(`${String(index + 1)}. ${rule}`));
  }
  return parts.join('\n');
}
