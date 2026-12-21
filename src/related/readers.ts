/**
 * The reader condition of an entry of a listed owner in a run of a pull
 * request (R4 of the related repositories of a listed owner): whether each
 * reader of the review can read the repository, from the visibilities that
 * GitHub gave. The step that asks GitHub and the fold that checks its record
 * read this one function, so the two cannot disagree. Also why the run read
 * a tree that only a listed owner permitted, from the record, for the
 * report and for the review on the pull request (R10 of it), which calls
 * the same function. Pure: nothing here talks to GitHub.
 */
import type { RelatedReaders } from '../checkpoint/events.ts';
import { ownerOf, sameIdentity } from './identity.ts';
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

/**
 * Why a run of a pull request read the tree of an entry that only a listed
 * owner permitted (Tables 1 and 2 of the design of the related repositories
 * of a listed owner): the entry names the repository under review, whatever
 * visibility it has; or GitHub gave the visibility `public`, or `internal`
 * with that of the repository under review, whose owner can be a different
 * one.
 */
export type OwnerGrounds =
  | { readonly kind: 'under-review' }
  | { readonly kind: 'public' }
  | { readonly kind: 'internal'; readonly reviewed: Exclude<Visibility, 'public'>; readonly otherOwner: boolean };

/**
 * Why the run read the tree of `repository`, which only a listed owner
 * permitted: `reviewed` is the repository of the pull request, and
 * `readers` is what GitHub answered, as recorded, a repository that it
 * does not name having no visibility. The grounds come from
 * `readerCondition`, which decides Table 1 for the step and the fold too.
 */
export function ownerGrounds(repository: string, reviewed: string, readers: RelatedReaders | null): OwnerGrounds {
  if (sameIdentity(repository, reviewed)) return { kind: 'under-review' };
  const visibilityOf = (identity: string): Visibility | null => readers?.repositories.find((answer) => sameIdentity(answer.repository, identity))?.visibility ?? null;
  const condition = readerCondition(repository, reviewed, visibilityOf);
  // The fold takes no other accepted entry of a listed owner.
  if (condition.kind !== 'decided' || !condition.holds) throw new Error(`The record has no visibility that permits ${repository}`);
  if (visibilityOf(repository) === 'public') return { kind: 'public' };
  // The condition holds for an `internal` repository only when the repository under review is `internal` or `private`.
  return { kind: 'internal', reviewed: visibilityOf(reviewed) === 'internal' ? 'internal' : 'private', otherOwner: ownerOf(repository) !== ownerOf(reviewed) };
}
