/**
 * What the engine asks GitHub about a repository beside the one under
 * review (R4, R7 of the related repositories of a listed owner): its
 * visibility, and whether it contains a commit. Each question is one GET
 * through `gh api`. A call that gives no usable answer is an answer here
 * and not an error, because a failure of the host never stops a run (R12).
 */
import { z } from 'zod';
import { visibilities, type Visibility } from '../review/vocabulary.ts';
import { ghFailureOf, runGhApi, succeeded, type Gh, type GhResult } from './gh.ts';
import { repositoryPath, type GitHubRepository } from './pull-request.ts';

/** Why GitHub gave no usable answer, and whether the call passed its time limit. */
export interface NoAnswer {
  readonly detail: string;
  readonly timedOut: boolean;
}

const noAnswer = (result: GhResult): NoAnswer => ({ detail: ghFailureOf(result), timedOut: result.kind === 'timeout' });

/** The 2 fields of the answer that the engine reads: the visibility, whatever its value, and the name of the repository with its owner. */
const repositorySchema = z.object({ visibility: z.string(), full_name: z.string() });

const isVisibility = (value: string): value is Visibility => (visibilities as readonly string[]).includes(value);

/**
 * The visibility of a repository. GitHub answers a call for the old name of
 * a moved repository with the facts of its new place, and `gh` follows the
 * redirect with no message. So an answer that names a repository of a
 * different owner gives no visibility, because no person listed that owner;
 * a new name under the same owner is still the repository that the fetch
 * gets.
 */
export function readVisibility(gh: Gh, repository: GitHubRepository): Visibility | NoAnswer {
  const result = runGhApi(gh, { endpoint: repositoryPath(repository), hostname: repository.host });
  if (!succeeded(result)) return noAnswer(result);
  const read = repositorySchema.safeParse(result.bodies[0]);
  if (!read.success) return { detail: 'GitHub gave no visibility and no name for the repository', timedOut: false };
  const { visibility, full_name: name } = read.data;
  if (name.split('/')[0]!.toLowerCase() !== repository.owner.toLowerCase()) return { detail: `GitHub answered with a repository of a different owner, ${name}`, timedOut: false };
  return isVisibility(visibility) ? visibility : { detail: `GitHub gave a visibility that the engine does not know, ${visibility}`, timedOut: false };
}

/** Null when GitHub gives the commit of the repository by its full name, else why it did not. */
export function commitProblem(gh: Gh, repository: GitHubRepository, commit: string): NoAnswer | null {
  const result = runGhApi(gh, { endpoint: `${repositoryPath(repository)}/git/commits/${commit}`, hostname: repository.host });
  return succeeded(result) ? null : noAnswer(result);
}
