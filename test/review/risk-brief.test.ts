import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import type { RunState } from '../../src/checkpoint/fold.ts';
import { briefChatForm, briefLineLimit, briefMarkdown, briefOf, chatLineLimit, riskMeanings, riskNotAssessed, riskOlder } from '../../src/review/brief.ts';
import { renderReport } from '../../src/review/report.ts';
import { assessorSpendOf } from '../../src/review/spend.ts';
import { renderStats } from '../../src/review/stats-report.ts';
import { riskGrades } from '../../src/review/vocabulary.ts';
import { fragmentsDirectoryName, repositoryRolesRoot } from '../../src/roles/assemble.ts';
import { claudeAdapter } from '../../src/runtime/claude.ts';
import { assessedReported, assessment, assessorAnswers, assessorFails, changeReading, readOnlyReported, reportInput, statistics, withAssessment, withBaseChecks, withCitedRuns, withDocumentationStep } from '../helpers/review-history.ts';

const older = (): RunState => {
  const state = readOnlyReported().fold();
  return { ...state, review: { ...state.review!, change: { kind: 'given', reading: changeReading as never } } };
};
/** The part of the risk: the paragraphs between the account, whose last one says who wrote it, and the status line. */
const riskPartOf = (state: RunState): string[] => {
  const brief = briefOf(state);
  const lines = briefMarkdown(brief);
  const start = lines.findIndex((line) => line.includes('deep-review wrote this account'));
  return lines.slice(start + 2, lines.indexOf(brief.status.text) - 1);
};
const conditionsSentence = 'It changes a public interface, in deep-review\'s judgment: parse() can now return null (src/a.ts).';

describe('the risk in the brief (R9, R10, R12 to R14, TD8 of the risk of a change)', () => {
  it('is assessed, failed or older, and the conditions are judged with their judge, or not, with why', () => {
    const assessed = briefOf(assessedReported().fold());
    const { grade, worstCase, summary, reasons, unconfirmed, publicInterface, wideEffect } = assessment('');
    assert.deepEqual(assessed.risk, { state: 'assessed', grade, worstCase, summary, reasons, unconfirmed, person: null });
    assert.deepEqual(assessed.conditions, { state: 'judged', judge: 'assessor', publicInterface, wideEffect });
    const failed = briefOf(assessedReported(assessorFails).fold());
    assert.equal(failed.risk.state, 'failed');
    assert.deepEqual(failed.conditions, { state: 'unjudged', why: 'assessment-failed' });
    assert.deepEqual(failed.notExamined.filter((gap) => gap.kind === 'assessment').map((gap) => [gap.text, gap.facts]), [['The assessment of the change did not run, so its risk was not assessed, and nobody judged whether it changes a public interface or affects many files beyond its own.', { kind: 'assessment' }]]);
    assert.deepEqual(assessed.notExamined.filter((gap) => gap.kind === 'assessment'), []);
    const before = briefOf(older());
    assert.deepEqual(before.risk, { state: 'older' });
    assert.deepEqual(before.conditions, { state: 'judged', judge: 'triage', publicInterface: changeReading.publicInterface, wideEffect: changeReading.wideEffect });
    const unrecorded = readOnlyReported().fold();
    assert.deepEqual(briefOf(unrecorded).conditions, { state: 'unjudged', why: 'unrecorded' });
    assert.deepEqual(briefOf({ ...unrecorded, review: { ...unrecorded.review!, change: { kind: 'none' } } }).conditions, { state: 'unjudged', why: 'no-account' });
    const noAccount = withAssessment(withCitedRuns(withBaseChecks(withDocumentationStep(readOnlyReported(), null))), assessorAnswers(), null).fold();
    assert.equal(briefOf(noAccount).conditions.state, 'judged', 'the assessor judges the conditions of a change whose triage gave no account');
  });

  it('gives an assessed run the two grades, what the grades mean, the sentence, the facts and the reasons, and whose reading it is, right below the account', () => {
    assert.deepEqual(riskPartOf(assessedReported().fold()), [
      'Risk: medium; worst case: high',
      '',
      riskMeanings,
      '',
      'A caller of parse() that reads its result meets a null it never met before.',
      '',
      '- Not confirmed: Whether code outside the repository calls parse(). Looked at: every import of src/a.ts. What it would change: A caller that stores the result would lose what it stored, which is hard to undo.',
      '- Reason: parse() returns null for an empty input, where it threw before. (src/a.ts)',
      '- Reason: The import of a file calls parse() and stores what it returns. (src/a.ts, src/import.ts)',
      '',
      `${conditionsSentence} A model chose the grade and judged the two conditions from the code, and no verifier examined either.`,
    ]);
    assert.equal(riskPartOf(assessedReported(assessorAnswers({ worstCase: 'medium', unconfirmed: [] })).fold())[0], 'Risk: medium', 'the grade alone when the two are the same');
  });

  it('gives a person\'s grade with its note right under what the grades mean, marked as the person\'s', () => {
    const state = assessedReported().add('risk.graded', { grade: 'high', note: 'readers elsewhere\nand more' }).fold();
    assert.deepEqual(riskPartOf(state).slice(2, 5), [riskMeanings, '', `A person's grade: high, given on ${state.review!.personGrade!.at.slice(0, 10)} (UTC), with the note: readers elsewhere and more`]);
  });

  it('says that a run whose assessment failed was not assessed, with no grade of deep-review\'s, and a person\'s grade under it (R13)', () => {
    const failed = assessedReported(assessorFails);
    assert.deepEqual(riskPartOf(failed.fold()), [riskNotAssessed]);
    const graded = riskPartOf(failed.add('risk.graded', { grade: 'low', note: null }).fold());
    assert.equal(graded[0], riskNotAssessed);
    assert.match(graded[2]!, /^A person's grade: low, given on 2026-09-27 \(UTC\)$/);
    assert.equal(graded.length, 3);
  });

  it('gives an older run the fixed line, and its conditions in its account as before (R14)', () => {
    assert.deepEqual(riskPartOf(older()), [riskOlder]);
    const account = briefMarkdown(briefOf(older())).find((line) => line.includes('deep-review wrote this account'))!;
    assert.ok(account.startsWith(conditionsSentence));
    const assessed = briefMarkdown(briefOf(assessedReported().fold())).find((line) => line.includes('deep-review wrote this account'))!;
    assert.ok(assessed.startsWith('deep-review wrote this account'), 'the account of a run that assesses closes with no condition');
  });

  it('gives the chat form one line after the line of the change: the values alone, or the fixed line', () => {
    const line = (state: RunState): string => briefChatForm(briefOf(state))[2]!;
    assert.equal(line(assessedReported().fold()), 'Risk: medium; worst case: high; facts not confirmed: 1');
    assert.equal(line(assessedReported(assessorAnswers({ worstCase: 'medium', unconfirmed: [] })).fold()), 'Risk: medium');
    assert.equal(line(assessedReported(assessorFails).fold()), riskNotAssessed);
    assert.equal(line(older()), riskOlder);
  });

  it('ends the line of the chat form with a person\'s grade, marked as a person\'s and without its note, also when the assessment failed (R12)', () => {
    const line = (assess: Parameters<typeof assessedReported>[0]): string => briefChatForm(briefOf(assessedReported(assess).add('risk.graded', { grade: 'high', note: 'readers elsewhere' }).fold()))[2]!;
    assert.equal(line(assessorAnswers()), 'Risk: medium; worst case: high; facts not confirmed: 1; a person\'s grade: high');
    assert.equal(line(assessorAnswers({ worstCase: 'medium', unconfirmed: [] })), 'Risk: medium; a person\'s grade: high');
    assert.equal(line(assessorFails), `${riskNotAssessed} A person's grade: high.`);
  });

  it('adds at most 21 lines to the brief, at six reasons and four facts with a person\'s grade, and one to the chat form', () => {
    const reason = { fact: 'a\n- b', files: ['src/a.ts'] };
    const fact = { fact: 'f\nf', looked: 'l\nl', effect: 'e\ne' };
    const state = assessedReported(assessorAnswers({ summary: 's\n\ns', reasons: Array.from({ length: 6 }, () => reason), unconfirmed: Array.from({ length: 4 }, () => fact), publicInterface: { holds: true, what: 'w\nw', files: ['src/a.ts'] } })).add('risk.graded', { grade: 'low', note: 'n\nn' }).fold();
    const part = riskPartOf(state);
    assert.equal(part.length + 1, 21, 'with the blank line before it');
    assert.ok(part.every((line) => !line.includes('\n')));
    assert.deepEqual([briefLineLimit, chatLineLimit], [94, 53]);
  });

  it('explains the three grades in the words of the rubric\'s table, in its order', () => {
    const rubric = readFileSync(join(repositoryRolesRoot(), fragmentsDirectoryName, 'assessor-rubric.md'), 'utf8');
    const rows = [...rubric.matchAll(/^\| `([a-z]+)` \| (.+) \|$/gm)].map((match) => [match[1]!, match[2]!] as const);
    assert.deepEqual(rows.map(([grade]) => grade), [...riskGrades]);
    for (const [grade, when] of rows) assert.ok(riskMeanings.includes(`\`${grade}\`: ${when.charAt(0).toLowerCase()}${when.slice(1)}.`), grade);
  });
});

describe('the report and its statistics (R10, M6 of the risk of a change)', () => {
  it('renders an assessed run and one whose assessment failed exactly as the committed snapshots', () => {
    const runs = { assessed: assessedReported().add('risk.graded', { grade: 'high', note: 'readers elsewhere' }).fold(), 'assessment-failed': assessedReported(assessorFails).fold() };
    for (const [name, state] of Object.entries(runs)) {
      const path = resolve(import.meta.dirname, `../fixtures/reports/${name}.md`);
      assert.equal(renderReport(state, reportInput), readFileSync(path, 'utf8'), `the report changed; if on purpose, write the new text to ${path}`);
    }
  });

  it('says in the part on what the review covered why the assessment did not run', () => {
    const report = renderReport(assessedReported(assessorFails).fold(), reportInput);
    assert.match(report, /^- The assessment of the change did not run, .* Why: 2 attempts did not complete: .*\.$/m);
  });

  it('says in the statistics whether the assessor ran, with its wall seconds and its cost, and nothing of it for an older run', () => {
    const statsOf = (state: RunState): string => renderStats(state, statistics, assessorSpendOf(state, claudeAdapter)).join('\n');
    assert.match(statsOf(assessedReported().fold()), /^The assessor of the risk: run; 1 worker, [0-9.]+ wall seconds, cost 0\.50 USD\.$/m);
    assert.match(statsOf(assessedReported(assessorFails).fold()), /^The assessor of the risk: not run \(2 attempts did not complete: .*\); 2 workers, [0-9.]+ wall seconds, cost [0-9.]+ USD.*\.$/m);
    assert.doesNotMatch(statsOf(older()), /assessor/);
    const spend = assessorSpendOf(assessedReported().fold(), claudeAdapter);
    assert.match(renderStats(assessedReported().fold(), statistics, { ...spend!, costUsd: null, costUnreported: null }).join('\n'), /^The assessor of the risk: run; 1 worker, [0-9.]+ wall seconds, no cost reported\.$/m, 'a runtime that reports no cost');
  });
});
