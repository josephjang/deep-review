/**
 * The limits of a review that reads related repositories (TD10 of its
 * design). They are constants: no run gave a number for them yet, and a
 * setting follows only when a run shows the need.
 */

/** The most related trees a run reads; the check records each later accepted entry with the cause `limit` (on 2026-12-09 the author set it to 5). */
export const maxRelatedTrees = 5;

/** How long one call of git for a related repository may run before code kills it and each process below it. */
export const relatedGitTimeoutMs = 300_000;

/** How long one call to GitHub about a related repository may run, its visibility or a commit of it. The first call that passes it is the last one of its step, so a host that does not answer costs one wait in each step (TD5 of the related repositories of a listed owner). */
export const relatedHostTimeoutMs = 30_000;

/** The longest quote the check of the answer of the namer accepts; a longer one gets the cause `malformed`. */
export const maxQuoteLength = 300;

/** How many levels below a directory of `related.clones` the search for clones goes; `<host>/<owner>/<repository>` needs 3 (PD22 of the requirements). */
export const maxCloneLevels = 3;

/** The most directories the search for clones reads in one run, for all the paths of `related.clones` together. */
export const maxCloneDirectories = 2000;

/** How long `git worktree add` of a related tree may run, as for the worktree of the base. */
export const relatedCheckoutTimeoutMs = 600_000;

/** How long code waits for the lock of a store that a second process holds. */
export const storeLockTimeoutMs = 300_000;
