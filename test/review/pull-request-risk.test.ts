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
import { aboutStart, formOf, pullRequestRun, renderedOf, withSettings, writerAnswer } from '../helpers/pull-request-review.ts';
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
const heading = '### Where a person should look';

/** The assessed run of the pull request, its assessment as `assess` records it, its explanation as `recorded`. */
const assessed = (assess: (history: History) => History = assessorAnswers(), recorded: Record<string, unknown> = explanation(worker(60)), language = 'en'): History =>
  withAssessment(withWrittenForm(withSettings(pullRequestRun(undefined, recorded), { 'review.language': language }, { 'review.language': 'repository' })), assess);
const written: NonNullable<WriterAnswer['risk']> = { text: 'A program that reads the result can meet an empty one.', unconfirmed: ['Nobody could see who calls it from outside.'] };
const answerOf = (risk: WriterAnswer['risk']): WriterAnswer => ({ ...writerAnswer(), risk });
const bodyOf = (state: RunState, risk: WriterAnswer['risk'] = written): string => formOf(state, answerOf(risk)).body;
const dropped = explanation(worker(60), { dropped: [{ part: 'risk', failures: ['x'] }] });

describe('the risk in the review on a pull request (R10 to R14 of the risk of a change)', () => {
  it('comes under its anchor after the findings and before what the review did not examine, with its notice, the two grades as facts, the writer\'s text, an item for each fact and each reason to look, and the folded reasons with links at the head (R9 of the status first)', () => {
    const body = bodyOf(assessed().fold());
    assert.ok(body.indexOf('### Summary') < body.indexOf(heading) && body.indexOf(heading) < body.indexOf('### What this review did not examine'));
    includes(body, `<a id="where-to-look"></a>\n\n${heading}\n`);
    assert.equal(section(body, heading), [
      heading,
      '',
      'Nothing waits on the items of this section, and no command answers them.',
      '',
      'Risk of the change: medium. Worst case: high.',
      '',
      'A program that reads the result can meet an empty one.',
      '',
      '- **Not confirmed.** Nobody could see who calls it from outside.',
      `- **It changes a public interface.** In the words of deep-review's assessor, which graded the risk: parse() can now return null. Files that show it: [\`src/a.ts\`](https://github.com/octo/parse/blob/${head}/src/a.ts).`,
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
    assert.match(section(body, aboutStart()), /Parts of the writer's answer this review lacks: [^\n]*the risk of the change/);
    assert.doesNotMatch(section(bodyOf(assessed().fold()), aboutStart()), /lacks: [^\n]*the risk of the change/);
  });

  it('gives a person\'s grade with its note, cleaned, right under deep-review\'s grades', () => {
    const risk = section(bodyOf(assessed().add('risk.graded', { grade: 'high', note: 'readers in /home/me/elsewhere' }).fold()), heading);
    includes(risk, 'Risk of the change: medium. Worst case: high.\n\nA person\'s grade of the risk: high. Their note: readers in ');
    excludes(risk, '/home/me');
  });

  it('says that a run whose assessment failed was not assessed, with a person\'s grade under it, and that no condition was judged (R13)', () => {
    const failed = assessed(assessorFails);
    const body = bodyOf(failed.fold(), null);
    assert.equal(section(body, heading), `${heading}\n\nNothing waits on the items of this section, and no command answers them.\n\nThe risk of this change was not assessed.\n\n- Reasons to look: not judged for this run.\n`);
    excludes(body, 'chose the grade of the risk');
    assert.doesNotMatch(section(body, aboutStart()), /lacks: [^\n]*the risk of the change/, 'a part that such a run does not have is not missing');
    includes(section(body, pullRequestWordTables.en.notExaminedHeading), '- The risk of the change was not assessed, and the two conditions were not judged: yes.');
    excludes(body, 'It changes a public interface.');
    includes(section(bodyOf(failed.add('risk.graded', { grade: 'low', note: null }).fold(), null), heading), 'The risk of this change was not assessed.\n\nA person\'s grade of the risk: low.\n');
  });

  it('gives an older run its fixed line in the place of the risk, under the heading of where a person should look (R14; R9 of the status first)', () => {
    const body = bodyOf(withWrittenForm(pullRequestRun()).fold(), null);
    includes(section(body, heading), '\n\nThis run was configured before deep-review assessed the risk of a change.\n\n- Reasons to look: not judged for this run.\n');
    excludes(body, 'chose the grade of the risk');
  });

  it('names the assessor among the roles only for a run that has one, in every language (R14)', () => {
    for (const language of pullRequestLanguages) {
      const words = pullRequestWordTables[language];
      const older = bodyOf(withWrittenForm(withSettings(pullRequestRun(), { 'review.language': language }, { 'review.language': 'repository' })).fold(), null);
      includes(section(older, aboutStart(words)), words.rolesNoticeOlder);
      excludes(older, words.rolesNotice);
      for (const assess of [assessorAnswers(), assessorFails]) includes(section(bodyOf(assessed(assess, undefined, language).fold(), assess === assessorFails ? null : written), aboutStart(words)), words.rolesNotice);
    }
    excludes(bodyOf(withWrittenForm(pullRequestRun()).fold(), null), 'ssessor');
  });

  it('labels the recorded words of a condition by the assessor, its judge', () => {
    includes(section(bodyOf(assessed().fold()), heading), '**It changes a public interface.** In the words of deep-review\'s assessor, which graded the risk: parse() can now return null.');
  });

  it('says where it says how far to trust the review that a model chose the grade and no verifier examined it', () => {
    includes(section(bodyOf(assessed().fold()), aboutStart()), 'A model, deep-review\'s assessor, chose the grade of the risk from the code, and no verifier examined it.');
  });

  it('gives every label and notice in Korean, with the grades as they are', () => {
    const words = pullRequestWordTables.ko;
    const body = bodyOf(assessed(assessorAnswers(), dropped, 'ko').add('risk.graded', { grade: 'high', note: 'n' }).fold(), null);
    const risk = section(body, words.looksHeading);
    includes(risk, '변경의 위험: medium. 최악의 경우: high.');
    for (const text of [words.looksNotice, `${words.personGradeLabel}: high.`, `${words.recorded.assessor}: `, words.notConfirmedLabel, words.riskReasonsSummary]) includes(risk, text);
    includes(body, words.riskModelNotice);
    includes(bodyOf(assessed(assessorFails, undefined, 'ko').fold(), null), `${words.looksHeading}\n\n${words.looksNotice}\n\n${words.riskNotAssessed}\n`);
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
    assert.match(form.body, /This review does not hold all of the run\. [^\n]*Left out whole: the explanation that is the same in each review, the reasons for the grade of the risk\./);
  });

  it('still gives the two grades in the status table, what they mean and that a model chose them in its floor, or the fixed value of a run with no grade', () => {
    const floorOf = (state: RunState): string => {
      const form = renderedOf(state, { ...answerOf({ text: 'q'.repeat(maxPostedLength), unconfirmed: ['u'] }), summary: 'q'.repeat(maxPostedLength) });
      assert.equal(form.leftOut.body.at(-1)?.piece, 'floor');
      return form.body;
    };
    const floor = floorOf(assessed().fold());
    includes(floor, '| medium (worst case: high) |\n\n');
    // What the grades mean is in the fold of what is the same in each review, with the meanings of the floor (block 8 of R16 of the status first).
    includes(section(floor, aboutStart()), `\n\n${pullRequestWordTables.en.riskMeanings}\n\n`);
    includes(section(floor, aboutStart()), pullRequestWordTables.en.riskModelNotice);
    const failed = floorOf(assessed(assessorFails).fold());
    includes(failed, '| not assessed |\n\n');
    excludes(failed, pullRequestWordTables.en.riskMeanings);
    includes(section(failed, heading), '- Reasons to look: not judged for this run.');
    // A person's grade stands beside deep-review's, without its note, or beside the value that none was given (R12).
    const graded = (assess: (history: History) => History): string => floorOf(assessed(assess).add('risk.graded', { grade: 'low', note: 'readers elsewhere' }).fold());
    includes(graded(assessorAnswers()), '| medium (worst case: high, a person graded: low) |\n\n');
    includes(graded(assessorFails), '| not assessed (a person graded: low) |\n\n');
    excludes(graded(assessorAnswers()), 'readers elsewhere');
    excludes(failed, pullRequestWordTables.en.riskModelNotice);
    includes(floorOf(withWrittenForm(pullRequestRun()).fold()), '| not assessed, older run |\n\n');
  });
});
