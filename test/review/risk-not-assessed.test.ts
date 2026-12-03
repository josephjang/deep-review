import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';
import { riskGrades } from '../../src/review/vocabulary.ts';
import { assessorAnswer } from '../helpers/fake-runtime.ts';
import { baseEnvironment, node } from '../helpers/launcher.ts';
import { ReviewSandbox, reportText, sandboxConcurrency } from '../helpers/review-sandbox.ts';

// A run whose assessor answered twice with an answer the engine refuses has no grade, and no form of it names one (R13 of the risk of a change).

const cli = resolve(import.meta.dirname, '../../src/cli.ts');
const fact = { fact: 'Who reads the file.', looked: 'every import', effect: 'More would be at stake.' };
const refused: readonly [name: string, answer: Readonly<Record<string, unknown>>, why: RegExp][] = [
  ['lists a fact while the two grades are the same', { grade: 'low', worstCase: 'low', unconfirmed: [fact] }, /`unconfirmed` lists a fact while the grade and the worst case are the same/],
  ['gives a worst case below the grade', { grade: 'high', worstCase: 'low', unconfirmed: [fact] }, /the worst case is below the grade/],
  ['gives a worst case above the grade and lists no fact', { grade: 'low', worstCase: 'medium' }, /the worst case is above the grade, and no fact is listed/],
  ['gives a grade that is not one of the three', { grade: 'severe' }, /is not a grade of the risk/],
];
const gradeName = new RegExp(`\\b(?:${riskGrades.join('|')})\\b`);

describe('a run whose assessor is refused twice', { timeout: 600_000, concurrency: sandboxConcurrency }, () => {
  for (const [name, answer, why] of refused) {
    it(`names no grade in its report, its statistics and its JSON form when the assessor ${name}`, async (t) => {
      const box = ReviewSandbox.forTest(t, { assessor: { output: assessorAnswer(['src/a.ts'], answer) } });
      const report = reportText(await box.review('claude'));
      const run = box.run();
      assert.equal(run.review!.assessment?.kind, 'failed');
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
        assert.match(text, why, form);
        assert.doesNotMatch(text, gradeName, form);
      }
      // The brief of the report, down to the findings, says nothing of a grade either.
      assert.doesNotMatch(report.slice(0, report.indexOf('\n## Findings')), gradeName);
      assert.doesNotMatch(JSON.stringify(json.notExamined), gradeName);
    });
  }
});
