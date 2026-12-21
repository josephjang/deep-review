/**
 * The reader condition of an entry of a listed owner in a run of a pull
 * request (R4 of the related repositories of a listed owner): whether each
 * reader of the review can read the repository, from the visibilities that
 * GitHub gave. The step that asks GitHub and the fold that checks its record
 * read this one function, so the two cannot disagree. Pure: nothing here
 * talks to GitHub.
 */
import { ownerOf } from './identity.ts';
import type { Visibility } from '../review/vocabulary.ts';

/** The visibility of a repository as the run has it: null when GitHub gave none, and undefined when code did not ask. */
export type VisibilityOf = (identity: string) => Visibility | null | undefined;

/** What Table 1 of the requirements gives: whether the condition is true, or the repository whose visibility it needs first. */
export type ReaderCondition = { readonly kind: 'decided'; readonly holds: boolean } | { readonly kind: 'needs'; readonly repository: string };

/**
 * Table 1 of the requirements. A `public` repository passes for each
 * review, and a `private` one for none. An `internal` one passes when the
 * repository under review is `internal`, whose owner can be a different
 * one, or `private` with the owner of the entry. No visibility passes
 * nothing.
 */
export function readerCondition(repository: string, reviewed: string, visibilityOf: VisibilityOf): ReaderCondition {
  const own = visibilityOf(repository);
  if (own === undefined) return { kind: 'needs', repository };
  if (own !== 'internal') return { kind: 'decided', holds: own === 'public' };
  const under = visibilityOf(reviewed);
  if (under === undefined) return { kind: 'needs', repository: reviewed };
  return { kind: 'decided', holds: under === 'internal' || (under === 'private' && ownerOf(repository) === ownerOf(reviewed)) };
}
