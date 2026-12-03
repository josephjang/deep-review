/**
 * The engine's checks of the assessor's answer (R3, R5, TD10 of the risk of
 * a change): the order of the two grades, the facts not confirmed against
 * them, and each file that a reason names. It checks nothing of the
 * judgment: no check shows that a file bears out the fact, or that a grade
 * is right. And why an assessment failed, as the forms of its run show it
 * (R13).
 */
import type { AssessmentRecorded, ScopeState } from '../checkpoint/events.ts';
import { treeEntries } from '../scope/git.ts';
import { StructuralCheckError } from './errors.ts';
import { normalizeCondition, type AssessorOutput } from './schemas.ts';
import { riskGrades, type RiskGrade } from './vocabulary.ts';

/** What the answer is held to: the scope as the ledger records it, and the worktree git reads its head commit in. */
export interface AssessmentCheckInput {
  readonly scope: Pick<ScopeState, 'files' | 'head'>;
  readonly worktree: string;
}

/** Whether `grade` is below `other`, in the order of `riskGrades`. */
const below = (grade: RiskGrade, other: RiskGrade): boolean => riskGrades.indexOf(grade) < riskGrades.indexOf(other);

/** A grade as a whole word, in any case. An underscore ends a word, since Markdown writes emphasis with it. */
const gradeWord = new RegExp(`(?<![\\p{L}\\p{N}])(?:${riskGrades.join('|')})(?![\\p{L}\\p{N}])`, 'giu');

/** What stands in a shown failure for each grade it named. */
const gradeLeftOut = '[grade left out]';

/**
 * Why an assessment failed, as every form of its run shows it: the recorded
 * reason with each grade left out, since a run with no assessment shows no
 * grade (R13). A reason can quote the model, as when a runtime puts the
 * worker's last words in its failure, so the rule is held here, where the
 * reason is shown, whatever its source. The ledger keeps the reason whole.
 */
export const shownFailure = (reason: string): string => reason.replaceAll(gradeWord, gradeLeftOut);

/** The modes of a regular file in a git tree: plain and executable, so neither a symlink nor a submodule. */
const regularModes: ReadonlySet<string> = new Set(['100644', '100755']);

/**
 * The files of `named` that are neither a changed path of the scope, a
 * removed one among them, nor a regular file at its head commit. The
 * changed paths are the ledger's and the commit is git's, so a resume in a
 * worktree that moved checks the same files; a file that a change of the
 * working tree adds, which no commit holds, is a changed path. Git lists
 * the whole commit, and each other path is looked up in that list exactly:
 * no named path reaches a command line, so a list of any length is
 * checked, and a path of any shape is known only when the commit holds it.
 */
function unknownFiles(named: readonly string[], { scope, worktree }: AssessmentCheckInput): string[] {
  const changed = new Set(scope.files.map((file) => file.path));
  const others = [...new Set(named)].filter((path) => !changed.has(path));
  if (others.length === 0) return [];
  const entries = treeEntries(worktree, scope.head, []);
  return others.filter((path) => !regularModes.has(entries.get(path)?.mode ?? ''));
}

/**
 * Hold the assessor's answer to the rules its schema cannot express, and
 * give it as `assessment.recorded@1` records it, its conditions cut to
 * what the ledger holds by `normalizeCondition`, which refuses nothing.
 * Refused: a worst case below the grade; no fact not confirmed while the
 * two grades differ, and one while they are the same (R5); a reason that
 * names a file of neither the change nor its head commit (R3); and a blank
 * text. Every fault is in the one refusal, and none gives the value of a
 * grade, so it reads well when it becomes why the assessment failed. A
 * path that it quotes can still hold the word: `shownFailure`, and not
 * this wording, keeps a grade out of the forms (R13).
 */
export function checkAssessment(output: AssessorOutput, input: AssessmentCheckInput): Omit<AssessmentRecorded, 'workerId'> {
  const { grade, worstCase, summary, reasons, unconfirmed } = output;
  const faults: string[] = [];
  if (below(worstCase, grade)) faults.push('the worst case is below the grade');
  else if (worstCase !== grade && unconfirmed.length === 0) faults.push('the worst case is above the grade, and no fact is listed in `unconfirmed`');
  else if (worstCase === grade && unconfirmed.length > 0) faults.push('`unconfirmed` lists a fact while the grade and the worst case are the same; list a fact only when it could raise the grade');
  const texts: [string, string][] = [
    ['`summary`', summary],
    ...reasons.map((reason, index): [string, string] => [`the fact of reason ${String(index + 1)}`, reason.fact]),
    ...unconfirmed.flatMap((entry, index): [string, string][] => (['fact', 'looked', 'effect'] as const).map((field) => [`the \`${field}\` of fact ${String(index + 1)} not confirmed`, entry[field]])),
  ];
  for (const [what, text] of texts) if (text.trim() === '') faults.push(`${what} is empty`);
  const unknown = unknownFiles(reasons.flatMap((reason) => reason.files), input);
  if (unknown.length > 0) faults.push(`the reasons name ${unknown.map((path) => JSON.stringify(path)).join(', ')}, which ${unknown.length === 1 ? 'is neither a changed file nor a file' : 'are neither changed files nor files'} of the repository at its head commit`);
  if (faults.length > 0) throw new StructuralCheckError(`The assessment is refused: ${faults.join('; ')}`);
  return { grade, worstCase, summary, reasons, unconfirmed, publicInterface: normalizeCondition(output.publicInterface), wideEffect: normalizeCondition(output.wideEffect) };
}
