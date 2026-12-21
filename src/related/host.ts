/**
 * The questions about related repositories that code asks GitHub in a run
 * of a pull request (R4, R7, R9, R12 of the related repositories of a listed
 * owner; the sections "The step `check-readers`" and "The commit on the
 * host" of its design): the visibility of a repository, for the reader
 * condition, and a commit that a listed owner permitted. Each call has a
 * time limit, and the first one that passes it is the last call of its step
 * (TD5). No failure stops a run: it gives no visibility, or a commit that
 * is not confirmed. The detail of a call for a visibility goes to the
 * record alone, never to the log (TD6).
 */
import type { RelatedReaders } from '../checkpoint/events.ts';
import type { RelatedState } from '../checkpoint/related-state.ts';
import type { Gh } from '../github/gh.ts';
import type { GitHubRepository } from '../github/pull-request.ts';
import { commitProblem, readVisibility, type NoAnswer } from '../github/repository.ts';
import type { Visibility } from '../review/vocabulary.ts';
import { cleanDetail } from './git.ts';
import { comparableIdentity, normalIdentity, parseIdentity, spaced } from './identity.ts';
import { relatedHostTimeoutMs } from './limits.ts';
import { settleReaders, type SettledEntry } from './names.ts';

/** The repository of GitHub that an identity names, whose path has 2 segments. */
function repositoryOf(identity: string): GitHubRepository {
  const parsed = parseIdentity(identity);
  const [owner, repository, ...rest] = parsed?.path.split('/') ?? [];
  if (parsed === null || owner === undefined || repository === undefined || rest.length > 0) throw new Error(`${identity} names no repository of GitHub`);
  return { host: parsed.host, owner, repository };
}

/** The questions of one invocation of a run. */
export class RelatedHost {
  readonly #make: (() => Gh) | undefined;
  #gh: Gh | NoAnswer | null = null;

  /** `make` gives the `gh` of the command, with the token of its environment; it can throw, on a machine with no `gh` or with a file of settings that the engine cannot read. */
  constructor(make: (() => Gh) | undefined) {
    this.#make = make;
  }

  /** The `gh` of the command, made at the first question of the invocation, or why there is none. */
  #ghOrProblem(): Gh | NoAnswer {
    if (this.#gh === null) {
      try {
        if (this.#make === undefined) throw new Error('the command gave no way to call GitHub');
        const gh = this.#make();
        this.#gh = { ...gh, timeoutMs: Math.min(gh.timeoutMs ?? relatedHostTimeoutMs, relatedHostTimeoutMs) };
      } catch (error) {
        this.#gh = { detail: error instanceof Error ? error.message : String(error), timedOut: false };
      }
    }
    return this.#gh;
  }

  /** Ask `question` of GitHub, or give why there is no `gh` to ask with. */
  #ask<T>(question: (gh: Gh) => T): T | NoAnswer {
    const gh = this.#ghOrProblem();
    return 'detail' in gh ? gh : question(gh);
  }

  /**
   * Ask GitHub for each visibility that the entries that wait need, one
   * call for each repository, until each of them has its last state: what
   * `related.readers@1` records, and whether the reader condition gave each
   * state, for the log. After a call that passed its time limit, code asks
   * for no more, and each later repository has no visibility.
   */
  checkReaders(related: RelatedState, reviewed: string): { readonly payload: RelatedReaders; readonly settled: readonly SettledEntry[] } {
    if (related.named === null) throw new Error('The readers of the related repositories are checked after the answer of the namer');
    const { entries } = related.named;
    const answers = new Map<string, Visibility | null>();
    const repositories: RelatedReaders['repositories'] = [];
    let stopped = false;
    for (;;) {
      const settled = settleReaders({ entries, permitted: related.permitted, reviewed, visibilityOf: (identity) => answers.get(comparableIdentity(identity)) });
      if (settled.kind === 'settled') return { payload: { repositories, entries: settled.entries.map(({ place, state }) => ({ place, state })) }, settled: settled.entries };
      const { repository } = settled;
      const key = comparableIdentity(repository);
      if (stopped) {
        answers.set(key, null);
        continue;
      }
      const answer = this.#ask((gh) => readVisibility(gh, repositoryOf(repository)));
      if (typeof answer === 'string') {
        answers.set(key, answer);
        repositories.push({ repository: normalIdentity(repository), visibility: answer, detail: null });
      } else {
        stopped = answer.timedOut;
        answers.set(key, null);
        repositories.push({ repository: normalIdentity(repository), visibility: null, detail: detailOf(answer) });
      }
    }
  }

  /** What asks GitHub for the commits of one step: null for a commit that GitHub gives, else one line of detail, also for each commit after a call that passed its time limit, for which code makes no call. */
  confirmCommits(): (repository: string, commit: string) => string | null {
    let stopped = false;
    return (repository, commit) => {
      if (stopped) return 'code did not ask GitHub, because an earlier call passed its time limit';
      const problem = this.#ask((gh) => commitProblem(gh, repositoryOf(repository), commit));
      if (problem === null) return null;
      stopped = problem.timedOut;
      return detailOf(problem);
    };
  }
}

/** Why GitHub gave no answer, as one line for the record. */
const detailOf = (answer: NoAnswer): string => cleanDetail(spaced(answer.detail));
