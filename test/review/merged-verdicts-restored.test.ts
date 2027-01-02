import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { WriterAnswer } from '../../src/review/explanation.ts';
import { factOf, withVerdicts, type CandidateVerdict } from '../helpers/merged-verdicts.ts';
import { korean, renderedOf, writerAnswer } from '../helpers/pull-request-review.ts';
import { departure, originDecisions, originOfValue, respondingPullRequest } from '../helpers/review-history.ts';

// The unconfirmed part of a fix that a setting left and that an origin of a person brings back before the post, in the form `report` (R4 of the unconfirmed part of a merged finding). The fix stays in the list of the findings left as is or for a later change, and the review asks for it.

const place = (line: number): string => `[\`src/a.ts:${String(line)}\`](https://github.com/octo/parse/blob/${'2'.repeat(40)}/src/a.ts#L${String(line)})`;
const places = `CONFIRMED: ${place(7)}. PLAUSIBLE: ${place(4)}.`;
const expected = {
  en: {
    status: 'Current status: to fix',
    verdict: 'Verdict: CONFIRMED in part. Checked by: tracing the code.',
    reason: `**What is not CONFIRMED, and why: a fact not settled.** ${places} In the words of its verifier: ${factOf('RIPPLE-1')}.`,
    title: 'What is not CONFIRMED',
  },
  ko: {
    status: '현재 상태: 수정 예정',
    verdict: '판정: 일부만 CONFIRMED. 확인 방법: 코드를 따라가 확인함.',
    reason: `**CONFIRMED가 아닌 부분과 그 이유: 확인하지 못한 사실.** ${places} 검증 작업자의 원문: ${factOf('RIPPLE-1')}.`,
    title: 'CONFIRMED가 아닌 부분',
  },
} as const;

interface Example {
  readonly language?: keyof typeof expected;
  readonly setting?: 'leave' | 'follow-up';
  readonly against?: boolean;
  readonly origin?: string | null;
  readonly primary?: CandidateVerdict;
  readonly merged?: CandidateVerdict;
  readonly answer?: WriterAnswer | null;
}

/** The body of the review of a run whose setting left finding 1, a major fix, after the origin that a person recorded, if any. */
function bodyOf({ language = 'en', setting = 'leave', against = false, origin = 'introduced', primary = 'fact', merged = 'confirmed', answer = null }: Example): string {
  const fix = { ...originDecisions[0]!, departure: against ? departure : null, origin: originOfValue('existing') };
  const responding = respondingPullRequest({ major: setting }, [fix, originDecisions[1]!]);
  const history = language === 'ko' ? korean(responding) : responding;
  if (origin !== null) history.add('origin.judged', { id: 'RIPPLE-1', value: origin, note: null });
  const form = renderedOf(withVerdicts(history.fold(), { 'RIPPLE-1': primary, 'SWEEP-2': merged }), answer);
  assert.deepEqual(form.comments, [], 'the finding stays in its list, with no comment');
  return form.body;
}

/** The answer of a writer that was told that finding 1 is left as is. */
const leftAnswer: WriterAnswer = { ...writerAnswer(), findings: [], left: [{ id: 'RIPPLE-1', title: 'parse() reads the null before any guard.', why: 'It is older.' }] };

describe('a fix that is confirmed in part and that an origin restores before the post (R4)', () => {
  for (const language of ['en', 'ko'] as const) {
    const words = expected[language];
    for (const against of [false, true]) {
      it(`says once, below its verdict, which part is not confirmed and why, for a fix ${against ? 'against a written rule' : 'with no departure'}, in ${language}`, () => {
        for (const setting of ['leave', 'follow-up'] as const) {
          for (const answer of [null, leftAnswer]) {
            const body = bodyOf({ language, setting, against, answer });
            const blocks = body.split('\n\n');
            assert.ok(body.includes(words.status), 'the review asks for the fix');
            assert.equal(blocks[blocks.indexOf(words.verdict) + 1], words.reason);
            assert.equal(body.split(factOf('RIPPLE-1')).length, 2, 'the fact once');
            assert.equal(body.split(words.reason).length, 2, 'the reason once');
          }
        }
      });
    }

    it(`keeps the mark alone for a fix that the review still leaves, in ${language}`, () => {
      for (const origin of [null, 'existing']) {
        const body = bodyOf({ language, origin });
        assert.ok(body.includes(words.verdict), 'the mark');
        assert.ok(!body.includes(words.title) && !body.includes(factOf('RIPPLE-1')), `no reason for the origin ${String(origin)}`);
      }
    });
  }

  it('gives no reason for a restored fix that is PLAUSIBLE, confirmed in full, or mixed by a choice only (R6, R11)', () => {
    for (const [primary, merged] of [['fact', 'fact'], ['confirmed', 'confirmed'], ['confirmed', 'choice']] as const) {
      const body = bodyOf({ primary, merged });
      assert.ok(body.includes(expected.en.status), 'the review asks for the fix');
      for (const text of ['in part', expected.en.title, 'Why it is not CONFIRMED', factOf('RIPPLE-1')]) assert.ok(!body.includes(text), `${primary}, ${merged}: no ${text}`);
    }
  });
});
