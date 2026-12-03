import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { RunState } from '../../src/checkpoint/fold.ts';
import type { WriterAnswer } from '../../src/review/explanation.ts';
import { maxPostedLength } from '../../src/review/pull-request-form.ts';
import { pullRequestLanguages, pullRequestWordTables } from '../../src/review/pull-request-words.ts';
import { riskGrades } from '../../src/review/vocabulary.ts';
import { fragmentsDirectoryName, repositoryRolesRoot } from '../../src/roles/assemble.ts';
import { formOf, pullRequestRun, renderedOf, withSettings, writerAnswer } from '../helpers/pull-request-review.ts';
import { assessorAnswers, assessorFails, explanation, withAssessment, withWrittenForm, worker, type History } from '../helpers/review-history.ts';

const head = '2'.repeat(40);
const base = '1'.repeat(40);
const includes = (text: string, part: string): void => assert.ok(text.includes(part), `${JSON.stringify(part)} in:\n${text}`);
const excludes = (text: string, part: string): void => assert.ok(!text.includes(part), `no ${JSON.stringify(part)} in:\n${text}`);
/** The section of the body under a heading, up to the next heading of its level. */
const section = (body: string, heading: string): string => {
  const from = body.indexOf(`${heading}\n`);
  assert.ok(from !== -1, `${heading} in:\n${body}`);
  const end = body.indexOf('\n### ', from + heading.length);
  return body.slice(from, end === -1 ? undefined : end);
};
const heading = '### How much is at stake in this change';

/** The assessed run of the pull request, its assessment as `assess` records it, its explanation as `recorded`. */
const assessed = (assess: (history: History) => History = assessorAnswers(), recorded: Record<string, unknown> = explanation(worker(60)), language = 'en'): History =>
  withAssessment(withWrittenForm(withSettings(pullRequestRun(undefined, recorded), { 'review.language': language }, { 'review.language': 'repository' })), assess);
const written: NonNullable<WriterAnswer['risk']> = { text: 'A program that reads the result can meet an empty one.', unconfirmed: ['Nobody could see who calls it from outside.'] };
const answerOf = (risk: WriterAnswer['risk']): WriterAnswer => ({ ...writerAnswer(), risk });
const bodyOf = (state: RunState, risk: WriterAnswer['risk'] = written): string => formOf(state, answerOf(risk)).body;
const dropped = explanation(worker(60), { dropped: [{ part: 'risk', failures: ['x'] }] });

describe('the risk in the review on a pull request (R10 to R14 of the risk of a change)', () => {
  it('comes right after the core with the two grades as facts, what they mean, the writer\'s text, an item for each fact and the folded reasons with links at the head', () => {
    const body = bodyOf(assessed().fold());
    assert.ok(body.indexOf('### What this change does') < body.indexOf(heading) && body.indexOf(heading) < body.indexOf('### Summary'));
    assert.equal(section(body, heading), [
      heading,
      '',
      'Risk of the change: medium. Worst case: high.',
      '',
      pullRequestWordTables.en.riskMeanings,
      '',
      'A program that reads the result can meet an empty one.',
      '',
      '- **Not confirmed.** Nobody could see who calls it from outside.',
      '',
      '<details><summary>The reasons for the grade, in the words of deep-review\'s assessor</summary>',
      '',
      `- parse() returns null for an empty input, where it threw before. Files that show it: [\`src/a.ts\`](https://github.com/octo/parse/blob/${head}/src/a.ts).`,
      `- The import of a file calls parse() and stores what it returns. Files that show it: [\`src/a.ts\`](https://github.com/octo/parse/blob/${head}/src/a.ts), [\`src/import.ts\`](https://github.com/octo/parse/blob/${head}/src/import.ts).`,
      '',
      '</details>',
      '',
    ].join('\n'));
  });

  it('gives the grade alone when the worst case is the same, and links a file that the change removed at the merge base', () => {
    const state = assessed(assessorAnswers({ worstCase: 'medium', unconfirmed: [], reasons: [{ fact: 'It removes a file.', files: ['src/gone.ts'] }] })).fold();
    const removed = { ...state, scope: { ...state.scope!, files: [...state.scope!.files, { path: 'src/gone.ts', status: 'deleted' as const, symlink: false, before: null, after: null }] } };
    const risk = section(bodyOf(removed, { text: 't', unconfirmed: [] }), heading);
    includes(risk, '\nRisk of the change: medium.\n');
    excludes(risk, 'Worst case:');
    includes(risk, `(https://github.com/octo/parse/blob/${base}/src/gone.ts)`);
  });

  it('gives the assessor\'s own sentences under the label that names it when the writer\'s part was dropped, and names the part among those the review lacks', () => {
    const body = bodyOf(assessed(assessorAnswers(), dropped).fold(), null);
    const risk = section(body, heading);
    includes(risk, 'In the words of deep-review\'s assessor, which graded the risk: A caller of parse() that reads its result meets a null it never met before.');
    includes(risk, '- **Not confirmed.** In the words of deep-review\'s assessor, which graded the risk: Whether code outside the repository calls parse(). Looked at: every import of src/a.ts. What it would change: ');
    assert.match(section(body, '### How far to trust this review'), /Parts of the writer's answer this review lacks: [^\n]*the risk of the change/);
    assert.doesNotMatch(section(bodyOf(assessed().fold()), '### How far to trust this review'), /lacks: [^\n]*the risk of the change/);
  });

  it('gives a person\'s grade with its note, cleaned, right under deep-review\'s grades and what they mean', () => {
    const risk = section(bodyOf(assessed().add('risk.graded', { grade: 'high', note: 'readers in /home/me/elsewhere' }).fold()), heading);
    includes(risk, `${pullRequestWordTables.en.riskMeanings}\n\nA person's grade of the risk: high. Their note: readers in `);
    excludes(risk, '/home/me');
  });

  it('says that a run whose assessment failed was not assessed, with a person\'s grade under it, and that no condition was judged (R13)', () => {
    const failed = assessed(assessorFails);
    const body = bodyOf(failed.fold(), null);
    assert.equal(section(body, heading), `${heading}\n\nThe risk of this change was not assessed.\n`);
    excludes(body, 'chose the grade of the risk');
    assert.doesNotMatch(section(body, '### How far to trust this review'), /lacks: [^\n]*the risk of the change/, 'a part that such a run does not have is not missing');
    includes(section(body, pullRequestWordTables.en.notExaminedHeading), '- The risk of the change was not assessed, and the two conditions were not judged: yes.');
    excludes(body, 'It changes a public interface.');
    includes(section(bodyOf(failed.add('risk.graded', { grade: 'low', note: null }).fold(), null), heading), 'The risk of this change was not assessed.\n\nA person\'s grade of the risk: low.\n');
  });

  it('gives an older run its fixed line in the place of the risk, and no heading (R14)', () => {
    const body = bodyOf(withWrittenForm(pullRequestRun()).fold(), null);
    includes(body, '\n\nThis run was configured before deep-review assessed the risk of a change.\n\n### Summary');
    excludes(body, heading);
    excludes(body, 'chose the grade of the risk');
  });

  it('names the assessor among the roles only for a run that has one, in every language (R14)', () => {
    for (const language of pullRequestLanguages) {
      const words = pullRequestWordTables[language];
      const older = bodyOf(withWrittenForm(withSettings(pullRequestRun(), { 'review.language': language }, { 'review.language': 'repository' })).fold(), null);
      includes(section(older, words.howHeading), words.rolesNoticeOlder);
      excludes(older, words.rolesNotice);
      for (const assess of [assessorAnswers(), assessorFails]) includes(section(bodyOf(assessed(assess, undefined, language).fold(), assess === assessorFails ? null : written), words.howHeading), words.rolesNotice);
    }
    excludes(bodyOf(withWrittenForm(pullRequestRun()).fold(), null), 'ssessor');
  });

  it('labels the recorded words of a condition by the assessor, its judge', () => {
    includes(section(bodyOf(assessed().fold()), '### What needs a person'), '**It changes a public interface.** In the words of deep-review\'s assessor, which graded the risk: parse() can now return null.');
  });

  it('says where it says how far to trust the review that a model chose the grade and no verifier examined it', () => {
    includes(section(bodyOf(assessed().fold()), '### How far to trust this review'), 'A model, deep-review\'s assessor, chose the grade of the risk from the code, and no verifier examined it.');
  });

  it('gives every label and notice in Korean, with the grades as they are', () => {
    const words = pullRequestWordTables.ko;
    const body = bodyOf(assessed(assessorAnswers(), dropped, 'ko').add('risk.graded', { grade: 'high', note: 'n' }).fold(), null);
    const risk = section(body, words.riskHeading);
    includes(risk, '변경의 위험: medium. 최악의 경우: high.');
    for (const text of [words.riskMeanings, `${words.personGradeLabel}: high.`, `${words.recorded.assessor}: `, words.notConfirmedLabel, words.riskReasonsSummary]) includes(risk, text);
    includes(body, words.riskModelNotice);
    includes(bodyOf(assessed(assessorFails, undefined, 'ko').fold(), null), `${words.riskHeading}\n\n${words.riskNotAssessed}\n`);
    const older = withWrittenForm(withSettings(pullRequestRun(), { 'review.language': 'ko' }, { 'review.language': 'repository' }));
    includes(bodyOf(older.fold(), null), words.riskOlder);
  });

  it('explains the three grades of the rubric, in its order, in every language', () => {
    const rubric = readFileSync(join(repositoryRolesRoot(), fragmentsDirectoryName, 'assessor-rubric.md'), 'utf8');
    const grades = [...rubric.matchAll(/^\| `([a-z]+)` \|/gm)].map((match) => match[1]);
    assert.deepEqual(grades, [...riskGrades]);
    for (const language of pullRequestLanguages) assert.deepEqual([...pullRequestWordTables[language].riskMeanings.matchAll(/`([a-z]+)`/g)].map((match) => match[1]), grades, language);
  });
});

describe('a review whose text of the risk does not fit (R10 of the risk of a change)', () => {
  /** Reasons whose fold alone is over the limit, with short files. */
  const long = (length: number) => assessorAnswers({ reasons: Array.from({ length: 6 }, () => ({ fact: 'f'.repeat(length), files: Array.from({ length: 10 }, (_, index) => `src/${String(index)}/${'p'.repeat(900)}.ts`) })) });

  it('leaves out the fold of the reasons whole, names it in the notice, and gives the command that prints the brief in its place, and keeps the rest', () => {
    const form = renderedOf(assessed(long(2000)).fold(), answerOf(written));
    assert.ok(form.body.length <= maxPostedLength);
    assert.equal(form.leftOut.body.at(-1)?.piece, 'risk-reasons');
    assert.ok(form.leftOut.body.every((step) => step.piece !== 'record'), 'before the record of any finding');
    const risk = section(form.body, heading);
    includes(risk, 'Risk of the change: medium. Worst case: high.');
    includes(risk, '- **Not confirmed.** Nobody could see who calls it from outside.');
    includes(risk, 'the reasons for the grade are left out; the report of the run, on the machine of the person who ran the review, prints them. Command that prints it: `deep-review report --run run-1 --brief`.');
    excludes(risk, '<details>');
    assert.match(form.body, /This review does not hold all of the run: [^\n]*the reasons for the grade of the risk/);
  });

  it('still gives the two grades, what they mean and that a model chose them in its floor, or the fixed line of a run with no grade', () => {
    const floorOf = (state: RunState): string => {
      const form = renderedOf(state, { ...answerOf({ text: 'q'.repeat(maxPostedLength), unconfirmed: ['u'] }), summary: 'q'.repeat(maxPostedLength) });
      assert.equal(form.leftOut.body.at(-1)?.piece, 'floor');
      return form.body;
    };
    const floor = floorOf(assessed().fold());
    includes(floor, `\n\nRisk of the change: medium. Worst case: high.\n\n${pullRequestWordTables.en.riskMeanings}\n\n### Summary`);
    includes(section(floor, '### How far to trust this review'), pullRequestWordTables.en.riskModelNotice);
    const failed = floorOf(assessed(assessorFails).fold());
    includes(failed, '\n\nThe risk of this change was not assessed.\n\n### Summary');
    includes(section(failed, '### What needs a person'), 'Reasons to look: not judged for this run.');
    // A person's grade stands beside deep-review's, without its note, or after the line that none was given (R12).
    const graded = (assess: (history: History) => History): string => floorOf(assessed(assess).add('risk.graded', { grade: 'low', note: 'readers elsewhere' }).fold());
    includes(graded(assessorAnswers()), `\n\nRisk of the change: medium. Worst case: high. A person's grade of the risk: low.\n\n${pullRequestWordTables.en.riskMeanings}\n\n### Summary`);
    includes(graded(assessorFails), '\n\nThe risk of this change was not assessed. A person\'s grade of the risk: low.\n\n### Summary');
    excludes(graded(assessorAnswers()), 'readers elsewhere');
    excludes(failed, pullRequestWordTables.en.riskModelNotice);
    includes(floorOf(withWrittenForm(pullRequestRun()).fold()), '\n\nThis run was configured before deep-review assessed the risk of a change.\n\n### Summary');
  });
});
