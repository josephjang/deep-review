/**
 * The gaps of a run that reads related repositories (R10, R14 of a review
 * that reads related repositories, the section "The gaps, the report and
 * the JSON form" of its design): the kind `related` of `GapFacts` covers
 * unavailable context guidelines, an entry the run could not read, the
 * entries the permitted list does not let it read, and the failure of the
 * namer, each with its words and action.
 */
import type { ContextCause, RelatedEntry } from '../checkpoint/events.ts';
import { rejectedEntries, lostTreeOf, resolvedEntries, type RelatedState } from '../checkpoint/related-state.ts';
import { codeSpan, inlineText, listed, sentenceText } from '../review/markdown.ts';
import { relatedCauses, type RelatedCause } from '../review/vocabulary.ts';
import { addressOf, sameIdentity } from './identity.ts';
import { causeSentences, revisionWords } from './scope.ts';

/**
 * How each cause of an entry the run did not read counts (R14): `entry`,
 * a gap of its own; `list`, an entry the permitted list does not let the
 * run read, and no listed owner either, which makes one gap with the
 * others of its kind; `none`, no gap, which the report lists. The report, the gaps and the flag `gap` of
 * the JSON form all read it, and a cause added to the vocabulary does not
 * compile until it has its place here.
 */
export const relatedCauseGaps = {
  'malformed': 'none',
  'no-source': 'none',
  'outside-list': 'list',
  'needs-exact': 'list',
  'duplicate': 'none',
  'limit': 'none',
  'not-confirmed': 'list',
  'unresolved': 'entry',
  'not-found': 'entry',
  'unreachable': 'entry',
  'timeout': 'entry',
  'checkout': 'entry',
  'commit-not-confirmed': 'entry',
  'lost': 'entry',
} as const satisfies Readonly<Record<RelatedCause, 'entry' | 'list' | 'none'>>;

/** The causes `relatedCauseGaps` counts as `gap`. */
type CausesCounted<Gap extends 'entry' | 'list' | 'none'> = { [Cause in RelatedCause]: (typeof relatedCauseGaps)[Cause] extends Gap ? Cause : never }[RelatedCause];

/** The causes of an entry that is a gap of its own. */
export type RelatedEntryGapCause = CausesCounted<'entry'>;
export const relatedEntryGapCauses: readonly RelatedEntryGapCause[] = relatedCauses.filter((cause): cause is RelatedEntryGapCause => relatedCauseGaps[cause] === 'entry');

/** The causes of an entry that neither the permitted list nor a listed owner lets the run read, which make one gap together. */
export type RelatedListCause = CausesCounted<'list'>;
export const isRelatedListCause = (cause: RelatedCause): cause is RelatedListCause => relatedCauseGaps[cause] === 'list';

/** The causes of an entry that is no gap, which the report lists. */
export type RelatedListedCause = CausesCounted<'none'>;
export const isRelatedListedCause = (cause: RelatedCause): cause is RelatedListedCause => relatedCauseGaps[cause] === 'none';

/** Whether an entry the run did not read for `cause` is a gap of the review, the flag `gap` of the JSON form. */
export const isRelatedGapCause = (cause: RelatedCause): boolean => !isRelatedListedCause(cause);

/** The kind `related` of the facts of a gap, in its 4 forms. */
export type RelatedGapFacts =
  | { readonly kind: 'related'; readonly form: 'context'; readonly repository: string; readonly cause: ContextCause; readonly detail: string }
  | { readonly kind: 'related'; readonly form: 'entry'; readonly repository: string; readonly revision: RelatedEntry['revision']; readonly cause: RelatedEntryGapCause; readonly detail: string }
  | { readonly kind: 'related'; readonly form: 'list'; readonly additions: readonly { readonly identity: string; readonly cause: RelatedListCause }[] }
  | { readonly kind: 'related'; readonly form: 'failure'; readonly reason: string };

/** The action of Table 4 for each cause of an entry that is a gap of its own. */
const entryActions: Readonly<Record<RelatedEntryGapCause, (repository: string) => string>> = {
  'unresolved': () => 'Give the full name of the commit in the text that names the repository.',
  'not-found': () => 'Examine the name of the commit, or name a clone that contains the commit in `related.clones`.',
  // The run called the address `remoteAddressOf` gave, whose form follows a remote of the clone under review, and the gap holds no address: the example names no one transport as the one the run used.
  'unreachable': (repository) => `Examine the access of git on this machine to the repository, or name a clone of the repository in \`related.clones\`. The run called the repository at the form of the address of a remote of the clone under review on the same host, when it has one, else over https: examine it at that form, for example with ${codeSpan(`git ls-remote ${addressOf(repository, null)}`)}, or with the SSH address when the clone under review reaches that host over SSH.`,
  'timeout': () => 'Run the review again, or name a clone of the repository in `related.clones`.',
  'checkout': () => 'Examine the free space and the limit of the length of a path on this machine.',
  // Only a listed owner permits this entry, and an exact identity needs no answer of GitHub (R7 of the related repositories of a listed owner).
  'commit-not-confirmed': (repository) => `If the code of the repository can go to each reader of the review, add its exact identity to \`related.repositories\`: ${codeSpan(JSON.stringify(repository))}. Also examine the access of \`gh\` on this machine to the repository.`,
  'lost': () => 'Examine the access of git on this machine to the repository and its free space, or name a clone of the repository in `related.clones`. Then run the review again.',
};

/**
 * The gaps of the related part of a run, in the order of the answer of the
 * namer: each entry with no commit from a source and each lost tree, then
 * the entries outside the list as one gap with one line to add for each
 * identity, or the failure of the namer. None for a run with no part.
 */
export function relatedGapFacts(related: RelatedState | null): RelatedGapFacts[] {
  if (related === null) return [];
  const gaps: RelatedGapFacts[] = [];
  for (const result of related.context) {
    if (result.cause !== null) gaps.push({ kind: 'related', form: 'context', repository: result.repository, cause: result.cause, detail: result.detail! });
  }
  if (related.failure !== null) return [...gaps, { kind: 'related', form: 'failure', reason: related.failure }];
  for (const { place, entry, resolution } of resolvedEntries(related)) {
    const lost = lostTreeOf(related, place);
    if (resolution.cause !== null) gaps.push({ kind: 'related', form: 'entry', repository: entry.repository, revision: entry.revision, cause: resolution.cause, detail: resolution.detail! });
    else if (lost !== undefined) gaps.push({ kind: 'related', form: 'entry', repository: entry.repository, revision: entry.revision, cause: 'lost', detail: lost.detail });
  }
  const additions: { identity: string; cause: RelatedListCause }[] = [];
  for (const { entry, cause } of rejectedEntries(related)) {
    if (!isRelatedListCause(cause)) continue;
    // One line to add for each identity, also when the namer names it at 2 revisions.
    if (!additions.some((addition) => sameIdentity(addition.identity, entry.repository))) additions.push({ identity: entry.repository, cause });
  }
  if (additions.length > 0) gaps.push({ kind: 'related', form: 'list', additions });
  return gaps;
}

/**
 * The words of each cause of the gap of the lists, after the identity
 * (Table 4 of the design; Table 3 of the design of the related repositories
 * of a listed owner). The words of `not-confirmed` are the same for a
 * repository that some reader cannot read and for a name with no
 * repository, so no text says which one it is (R11 of it).
 */
export const listCauseWords: Readonly<Record<RelatedListCause, string>> = {
  'outside-list': 'no pattern of the list matches it',
  'needs-exact': 'only a pattern with a wildcard character matches it',
  'not-confirmed': 'its owner is in the owner list, and code did not confirm that each reader of the review can read it',
};

/** A gap of the related repositories in the plain words of the brief and the report, with its action. */
export function relatedGapText(facts: RelatedGapFacts): string {
  switch (facts.form) {
    case 'context':
      return `The namer could not use guidelines from ${codeSpan(facts.repository)}. ${sentenceText(facts.detail)} ${contextActions[facts.cause]} Start a new review after repair. Resuming keeps this failure.`;
    case 'entry': {
      const what = facts.cause === 'lost' ? 'A later invocation lost the related tree of' : 'The review did not read the related repository';
      // The detail is the error of git or the engine's own words (an unresolved revision, the lock of the store, a directory it could not make), so no source is named; a detail that ends a sentence keeps its own stop.
      return `${what} ${inlineText(facts.repository)} at ${revisionWords(facts.revision)}. ${causeSentences[facts.cause]} The detail: ${sentenceText(facts.detail)} ${entryActions[facts.cause](facts.repository)}`;
    }
    case 'list': {
      const named = facts.additions.map((addition) => `${inlineText(addition.identity)} (${listCauseWords[addition.cause]})`);
      const lines = facts.additions.map((addition) => codeSpan(JSON.stringify(addition.identity)));
      const readers = facts.additions.some((addition) => addition.cause === 'not-confirmed') ? ' For a repository whose owner is in the owner list, add the exact identity only if the code of the repository can go to each reader of the review.' : '';
      return `The permitted list did not let the review read ${listed(named)}. If a review must read one of them, add its line to \`related.repositories\`: ${listed(lines)}. For a repository a pattern with a wildcard character matches, add the exact identity only if each change can name it.${readers}`;
    }
    case 'failure':
      return `The namer failed 2 times, so the review read no related repository: ${inlineText(facts.reason)}. Run the review again.`;
  }
}

export const contextActions: Record<ContextCause, string> = {
  'unresolved': 'Check the default branch and git access to its HEAD.',
  'not-found': 'Check that the remote still serves the resolved HEAD or supply a clone containing that commit through `related.clones`.',
  'unreachable': 'Check git access to the default HEAD or supply a clone through `related.clones`.',
  'timeout': 'Check the time to read the default HEAD or supply a clone through `related.clones`.',
  'no-documents': 'Check for tracked Markdown files on the default branch.',
  'document-limit': 'Select a smaller guidelines repository.',
  'invalid-document': 'Check Markdown paths and contents on the default branch.',
  'read-failed': 'Check that git can read the Markdown files on the default branch.',
};
