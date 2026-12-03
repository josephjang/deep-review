import assert from 'node:assert/strict';
import { describe, it, type TestContext } from 'node:test';
import { assessmentRecordedV1, changeTextLengthV1, type ScopeFile } from '../../src/checkpoint/events.ts';
import { checkAssessment, shownFailure, type AssessmentCheckInput } from '../../src/review/assessment.ts';
import { StructuralCheckError } from '../../src/review/errors.ts';
import { assessorOutputSchema, type AssessorOutput } from '../../src/review/schemas.ts';
import { assessorTask, assessorTextLimit } from '../../src/review/tasks.ts';
import { riskGrades } from '../../src/review/vocabulary.ts';
import { git, link, repositoryWith, temporaryDirectory, write } from '../helpers/repository.ts';

const none = { holds: false, what: null, files: [] };
const reason = { fact: 'It renames a local variable.', files: ['src/a.ts'] };
const fact = { fact: 'Who reads the file.', looked: 'every import in the repository', effect: 'It would be medium.' };
const answer = (change: Partial<AssessorOutput> = {}): AssessorOutput => ({ grade: 'low', worstCase: 'low', summary: 'Nothing a caller meets changes.', reasons: [reason], unconfirmed: [], publicInterface: none, wideEffect: none, ...change });

const changedFile = (path: string, status: ScopeFile['status']): ScopeFile => ({ path, status, symlink: false, before: null, after: null });

/** A repository whose head holds src/a.ts and src/caller.ts, with a change that edits the first, removes src/removed.ts and adds an untracked src/new.ts. */
function input(t: TestContext): AssessmentCheckInput {
  const worktree = repositoryWith(temporaryDirectory(t, 'deep-review-assessment-'), { 'src/a.ts': 'a\n', 'src/caller.ts': 'caller\n' });
  write(worktree, 'src/new.ts', 'new\n');
  return { worktree, scope: { head: git(worktree, 'rev-parse', 'HEAD'), files: [changedFile('src/a.ts', 'modified'), changedFile('src/removed.ts', 'deleted'), changedFile('src/new.ts', 'added')] } };
}

/** Whether the answer is refused with a message that matches. */
const refuses = (output: AssessorOutput, context: AssessmentCheckInput, message: RegExp): void => {
  assert.throws(() => checkAssessment(output, context), (error: unknown) => error instanceof StructuralCheckError && message.test(error.message), message.source);
};

describe('checkAssessment (R3, R5, TD10 of the risk of a change)', () => {
  it('gives an answer as the ledger records it', (t) => {
    const checked = checkAssessment(answer({ grade: 'medium', worstCase: 'high', unconfirmed: [fact], publicInterface: { holds: true, what: '  The name of a flag. ', files: ['src/a.ts', 'src/a.ts', ' '] }, wideEffect: { holds: false, what: 'left over', files: ['src/a.ts'] } }), input(t));
    assert.deepEqual(checked.publicInterface, { holds: true, what: 'The name of a flag.', files: ['src/a.ts'] });
    assert.deepEqual(checked.wideEffect, none, 'a condition that does not hold has no sentence and no files, and refuses nothing');
    assert.equal(assessmentRecordedV1.safeParse({ workerId: '00000000-0000-4000-8000-000000000001', ...checked }).success, true);
  });

  it('refuses a worst case below the grade, a fact with equal grades, and different grades with no fact', (t) => {
    const context = input(t);
    refuses(answer({ grade: 'high', worstCase: 'low', unconfirmed: [fact] }), context, /the worst case is below the grade/);
    refuses(answer({ unconfirmed: [fact] }), context, /`unconfirmed` lists a fact while the grade and the worst case are the same/);
    refuses(answer({ worstCase: 'medium' }), context, /the worst case is above the grade, and no fact is listed/);
    for (const grade of riskGrades) checkAssessment(answer({ grade, worstCase: grade }), context);
  });

  it('takes a changed path, a removed one and an untracked added one among them, and any file of the repository at the head commit', (t) => {
    checkAssessment(answer({ reasons: [{ ...reason, files: ['src/a.ts', 'src/removed.ts', 'src/new.ts', 'src/caller.ts'] }] }), input(t));
  });

  it('refuses a path that is neither, whatever its shape, and names it', (t) => {
    const context = input(t);
    write(context.worktree, 'src/stray.ts', 'not of the change\n');
    for (const path of ['src/missing.ts', 'src/stray.ts', 'src', 'src/', './src/a.ts', '../outside.ts', '/etc/hostname', 'C:\\repo\\src\\a.ts', 'src/a.ts:3', '*.ts', ':(top)src/a.ts']) {
      refuses(answer({ reasons: [reason, { ...reason, files: ['src/caller.ts', path] }] }), context, new RegExp(`the reasons name ${JSON.stringify(path).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}, which is neither a changed file nor a file of the repository`));
    }
  });

  it('takes an unchanged file of the head commit whose name has a backslash or begins like a drive', { skip: process.platform === 'win32' && 'Windows has no such file names' }, (t) => {
    const context = input(t);
    const names = ['scripts\\run.sh', 'c:notes.txt'];
    for (const name of names) {
      write(context.worktree, name, 'named\n');
      git(context.worktree, 'add', '--', `:(literal)${name}`);
    }
    git(context.worktree, 'commit', '-q', '-m', 'names');
    const scope = { ...context.scope, head: git(context.worktree, 'rev-parse', 'HEAD') };
    for (const name of names) checkAssessment(answer({ reasons: [{ ...reason, files: [name] }] }), { ...context, scope });
  });

  it('refuses the longest list of paths an answer can hold with a refusal, giving git none of them', (t) => {
    const context = input(t);
    const path = (index: number): string => `${String(index).padStart(2, '0')}/`.padEnd(1000, 'x');
    const reasons = Array.from({ length: 6 }, (_, at) => ({ ...reason, files: Array.from({ length: 10 }, (_, index) => path(at * 10 + index)) }));
    assert.equal(assessorOutputSchema.safeParse(answer({ reasons })).success, true);
    refuses(answer({ reasons }), context, /which are neither changed files nor files of the repository at its head commit/);
    // A NUL byte fails the start of any command that carries it, on every platform, as a command line over the limit does on Windows.
    refuses(answer({ reasons: [{ ...reason, files: ['src/\0.ts'] }] }), context, /which is neither a changed file nor a file of the repository at its head commit/);
  });

  it('asks git nothing when every path is a changed one', (t) => {
    checkAssessment(answer(), { ...input(t), worktree: temporaryDirectory(t, 'deep-review-no-repository-') });
  });

  it('refuses a symlink that the change does not hold, which is no regular file', (t) => {
    const context = input(t);
    if (!link(context.worktree, 'src/link.ts', 'caller.ts')) return;
    git(context.worktree, 'add', 'src/link.ts');
    git(context.worktree, 'commit', '-q', '-m', 'link');
    refuses(answer({ reasons: [{ ...reason, files: ['src/link.ts'] }] }), { ...context, scope: { ...context.scope, head: git(context.worktree, 'rev-parse', 'HEAD') } }, /"src\/link\.ts"/);
  });

  it('reads the head commit of the scope, so a worktree that moved checks the same files', (t) => {
    const context = input(t);
    git(context.worktree, 'rm', '-q', 'src/caller.ts');
    git(context.worktree, 'commit', '-q', '-m', 'moved on');
    checkAssessment(answer({ reasons: [{ ...reason, files: ['src/caller.ts'] }] }), context);
  });

  it('refuses a blank text, and names every fault in one refusal', (t) => {
    const context = input(t);
    refuses(answer({ summary: '  ' }), context, /`summary` is empty/);
    refuses(answer({ reasons: [{ ...reason, fact: '\n' }] }), context, /the fact of reason 1 is empty/);
    refuses(answer({ worstCase: 'high', unconfirmed: [{ ...fact, looked: ' ' }] }), context, /the `looked` of fact 1 not confirmed is empty/);
    refuses(answer({ summary: ' ', worstCase: 'high', reasons: [{ ...reason, files: ['nowhere.ts'] }] }), context, /is above the grade.*`summary` is empty.*"nowhere\.ts"/);
  });
});

describe('shownFailure (R13 of the risk of a change)', () => {
  it('leaves out each grade that is a whole word, in any case and between any marks, and keeps the rest', () => {
    for (const grade of riskGrades) {
      for (const word of [grade, grade.toUpperCase(), `${grade.charAt(0).toUpperCase()}${grade.slice(1)}`]) {
        assert.equal(shownFailure(word), '[grade left out]', word);
        assert.equal(shownFailure(`failed: {"grade":"${word}"}, _${word}_, ${word}-risk;\n${word}: it`), 'failed: {"grade":"[grade left out]"}, _[grade left out]_, [grade left out]-risk;\n[grade left out]: it', word);
      }
    }
    assert.equal(shownFailure('low, medium or high'), '[grade left out], [grade left out] or [grade left out]');
  });

  it('keeps a text that names no grade, and a word that only holds one', () => {
    for (const text of ['', 'timeout: The worker ran past its timeout of 600000 ms', 'below the highest, slower, mediums, highlight, low2']) assert.equal(shownFailure(text), text);
  });
});

describe('the assessor\'s answer and its task (R2 to R7 of the risk of a change)', () => {
  const accepts = (change: Record<string, unknown>): boolean => assessorOutputSchema.safeParse({ ...answer(), ...change }).success;

  it('holds one to six reasons of one to ten files, at most four facts, and each text to the limit the ledger records', () => {
    assert.equal(accepts({}), true);
    assert.equal(accepts({ reasons: [] }), false);
    assert.equal(accepts({ reasons: Array.from({ length: 6 }, () => reason) }), true);
    assert.equal(accepts({ reasons: Array.from({ length: 7 }, () => reason) }), false);
    assert.equal(accepts({ reasons: [{ ...reason, files: [] }] }), false);
    assert.equal(accepts({ reasons: [{ ...reason, files: Array.from({ length: 11 }, () => 'src/a.ts') }] }), false);
    assert.equal(accepts({ unconfirmed: Array.from({ length: 4 }, () => fact) }), true);
    assert.equal(accepts({ unconfirmed: Array.from({ length: 5 }, () => fact) }), false);
    assert.equal(accepts({ summary: 'x'.repeat(changeTextLengthV1) }), true);
    assert.equal(accepts({ summary: 'x'.repeat(changeTextLengthV1 + 1) }), false);
    assert.equal(accepts({ grade: 'critical' }), false, 'a severity is no grade');
    assert.equal(accepts({ confidence: 'high' }), false, 'no level of confidence (PD10)');
  });

  it('asks for each field, a short text, and lists the commit messages as statements that confirm nothing', () => {
    const task = assessorTask({ kind: 'read', messages: [{ commit: 'b'.repeat(40), message: 'feat: Drop the column' }], withTree: false });
    for (const field of Object.keys(assessorOutputSchema.shape)) assert.match(task, new RegExp(`^- \`${field}\`: `, 'm'), field);
    assert.ok(task.includes(`Keep each text within ${String(assessorTextLimit)} characters.`));
    assert.ok(assessorTextLimit < changeTextLengthV1);
    assert.match(task, /confirms no fact by itself[\s\S]*bbbbbbbbbbbb feat: Drop the column/);
  });
});
