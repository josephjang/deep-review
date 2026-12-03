import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';
import { riskGrades } from '../../src/review/vocabulary.ts';
import { assessorAnswer, type ScriptStep } from '../helpers/fake-runtime.ts';
import { baseEnvironment, node } from '../helpers/launcher.ts';
import { ReviewSandbox, reportText, sandboxConcurrency } from '../helpers/review-sandbox.ts';

// A run whose assessor failed twice, by an answer the engine refuses or in its runtime, has no grade, and no form of it names one (R13 of the risk of a change).

const cli = resolve(import.meta.dirname, '../../src/cli.ts');
const fact = { fact: 'Who reads the file.', looked: 'every import', effect: 'More would be at stake.' };
const refused: readonly [name: string, answer: Readonly<Record<string, unknown>>, why: RegExp][] = [
  ['lists a fact while the two grades are the same', { grade: 'low', worstCase: 'low', unconfirmed: [fact] }, /`unconfirmed` lists a fact while the grade and the worst case are the same/],
  ['gives a worst case below the grade', { grade: 'high', worstCase: 'low', unconfirmed: [fact] }, /the worst case is below the grade/],
  ['gives a worst case above the grade and lists no fact', { grade: 'low', worstCase: 'medium' }, /the worst case is above the grade, and no fact is listed/],
  ['gives a grade that is not one of the three', { grade: 'severe' }, /is not a grade of the risk/],
];
/** The words of V8 for a text that is not JSON, which quote how it begins. */
function jsonFault(text: string): string {
  try {
    JSON.parse(text);
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error(`${text} is JSON`);
}
/** Failures whose text is the runtime's and quotes the model, so no wording of the engine's keeps a grade out of it. */
const quoted: readonly [name: string, words: string, why: RegExp][] = [
  ['ends in its runtime with words that give a grade', 'The risk is high: it deletes a column', /is_error true: The risk is \[grade left out\]: it deletes a column/],
  ['ends in its runtime with a JSON error that quotes a grade with a capital', jsonFault('High: deletes a column'), /is_error true: .*"\[grade left out\]: dele/],
];
const failing: readonly [name: string, step: ScriptStep, why: RegExp, raw: string | null][] = [
  ...refused.map(([name, answer, why]): [string, ScriptStep, RegExp, null] => [name, { output: assessorAnswer(['src/a.ts'], answer) }, why, null]),
  ...quoted.map(([name, words, why]): [string, ScriptStep, RegExp, string] => [name, { limit: words }, why, words]),
];
const gradeName = new RegExp(`\\b(?:${riskGrades.join('|')})\\b`, 'i');

describe('a run whose assessor fails twice', { timeout: 600_000, concurrency: sandboxConcurrency }, () => {
  for (const [name, step, why, raw] of failing) {
    it(`names no grade in its report, its statistics and its JSON form when the assessor ${name}`, async (t) => {
      const box = ReviewSandbox.forTest(t, { assessor: step });
      const report = reportText(await box.review('claude'));
      const run = box.run();
      const assessment = run.review!.assessment;
      assert.ok(assessment?.kind === 'failed');
      if (raw !== null) assert.ok(assessment.reason.includes(raw), 'the ledger keeps the words of the runtime whole');
      const form = async (flag: string): Promise<string> => {
        const result = await node([cli, 'report', '--run', run.id, flag], { cwd: box.repo, env: { ...baseEnvironment, FAKE_SCRIPT: box.scriptFile } });
        assert.equal(result.status, 0, result.stderr);
        return result.stdout;
      };
      const lineOf = (text: string, start: string): string => text.split('\n').find((line) => line.startsWith(start)) ?? '';
      const json = JSON.parse(await form('--json')) as { risk: unknown; notExamined: unknown };
      const forms = {
        report: lineOf(report, '- The assessment of the change did not run'),
        statistics: lineOf(await form('--stats'), 'The assessor of the risk:'),
        json: JSON.stringify(json.risk),
      };
      for (const [form, text] of Object.entries(forms)) {
        assert.match(form === 'json' ? (json.risk as { reason: string }).reason : text, why, form);
        assert.doesNotMatch(text, gradeName, form);
      }
      // The brief of the report, down to the findings, says nothing of a grade either.
      assert.doesNotMatch(report.slice(0, report.indexOf('\n## Findings')), gradeName);
      assert.doesNotMatch(JSON.stringify(json.notExamined), gradeName);
    });
  }
});
