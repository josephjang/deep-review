import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RequestsForm } from '../../src/review/requests-form.ts';
import { answer } from '../helpers/review-history.ts';
import { commentFor, plausible, requestsOf, requestsRun, shortAnswer, threeDecisions } from '../helpers/requests-form.ts';

// R11 of the review that gives requests: what a comment says of the findings that a fix against a written rule also removes, before and after a person reviews that fix.

/** A run whose fix against a written rule, of RIPPLE-1, also removes SWEEP-2, with and without a choice that no decision settled. */
const removing = (open: boolean) => requestsRun({
  decided: threeDecisions.map((decision) => (decision.id === 'SWEEP-2' ? { ...decision, grounds: 'the fix of the first finding removes it', leave: { reason: 'superseded', supersededBy: 'RIPPLE-1' }, settled: [] } : decision)),
  verdict: { ...plausible, authorChoice: open ? plausible.authorChoice : null },
});
/** The blocks of the comment of RIPPLE-1. */
const blocksOf = (form: RequestsForm): string[] => commentFor(form, 'RIPPLE-1').body.split('\n\n');
const line = 'This fix also removes finding 2 (major).';

describe('the line about a finding that a fix against a written rule also removes (R11)', () => {
  for (const open of [false, true]) {
    const choice = open ? 'with an open choice' : 'with no open choice';

    it(`is in the comment while the fix waits for a person, and after the person accepted it, ${choice}`, () => {
      assert.ok(blocksOf(requestsOf(removing(open).fold(), shortAnswer())).includes(line));
      assert.ok(blocksOf(requestsOf(removing(open).add('answer.recorded', answer('RIPPLE-1', 'accept')).fold(), shortAnswer())).includes(line));
    });

    it(`is not in the review after the person rejected the fix, ${choice}, since nobody established it for a different fix`, () => {
      const form = requestsOf(removing(open).add('answer.recorded', answer('RIPPLE-1', 'reject')).fold(), shortAnswer());
      const blocks = blocksOf(form);
      assert.ok(blocks.includes('**Request.** Make a fix that follows this rule: Parse throws on a null input.'), blocks.join('\n\n'));
      assert.equal(blocks.some((block) => block.startsWith('**Choice.**')), open);
      assert.ok(![form.body, ...blocks].some((text) => text.includes('also removes')), blocks.join('\n\n'));
    });
  }
});
