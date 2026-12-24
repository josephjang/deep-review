import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { FileStates } from '../../src/related/names.ts';
import { valuerOutputSchema } from '../../src/review/schemas.ts';
import { checkValues, namesDocument, type CheckedValues, type ValueCheckInput } from '../../src/review/value-checks.ts';
import { valuerAnswer, type ValuedFinding } from '../helpers/fake-runtime.ts';
import { valuedPullRequest, valuerFails } from '../helpers/review-history.ts';

/** A run whose review asks about RIPPLE-1, index 0, and SWEEP-1, index 1. */
const review = valuedPullRequest(valuerFails).review();
const commit = 'ab'.repeat(20);
/** A finding whose result the document at `path` states in the words `quote`. */
const stated = (quote: string, path: string): ValuedFinding => ({ addedInformation: { value: 'already-stated', basis: 'The text names the result.', quote, source: { kind: 'file', commit: null, path, part: 'document' } } });
/** The answer that gives `findings`, checked against a change of no pull request with one commit message. */
const check = (findings: readonly ValuedFinding[], fileOf: ValueCheckInput['fileOf'], message = 'Edit the docs'): CheckedValues =>
  checkValues(valuerOutputSchema.parse(valuerAnswer(findings)), review, { commits: [{ commit, message }], pullRequest: null, fileOf });
const unchanged = (text: string): FileStates => ({ base: text, change: text });

// R7, TD16 of the review value of a finding.
describe('the first heading that names a document', () => {
  const names = (message: string, heading: string): boolean => namesDocument({ commits: [{ commit, message }], pullRequest: null }, 'docs/a.md', `# ${heading}\n`);

  it('stands in the text as words of their own', () => {
    for (const text of ['Release 1', 'prepare Release 1.', 'prepare Release 1. Then stop.', 'Release  1, and more', '(Release 1)', '"Release 1": the plan', 'the plan - Release 1 - is old', 'See Release\n1\n', 'Release 12 follows Release 1']) assert.equal(names(text, 'Release 1'), true, text);
    for (const text of ['prepare Release 12', 'Release 1.2', 'Release 1-rc', 'prerelease Release 1-rc', 'Release 1b', 'Release 1_old', 'PreRelease 1', '2Release 1', '_Release 1', 'Pre-Release 1', 'v2.Release 1']) assert.equal(names(text, 'Release 1'), false, text);
  });

  it('is part of a longer word next to a letter of any script', () => {
    for (const text of ['The plan of parser', 'The plan of parse\u00E9', 'The plan of parse\uB97C', '\uD55CThe plan of parse']) assert.equal(names(text, 'The plan of parse'), false, text);
    assert.equal(names('\uD30C\uC11C \uACC4\uD68D\uC744 \uACE0\uCE5C\uB2E4', '\uD30C\uC11C \uACC4\uD68D'), false, 'a particle attached to the heading');
    assert.equal(names('\uD30C\uC11C \uACC4\uD68D: \uACE0\uCE5C\uB2E4', '\uD30C\uC11C \uACC4\uD68D'), true);
  });

  it('permits the older words of the document only when it is whole', () => {
    const files = (): FileStates => unchanged('# Release 1\n\nparse stops for null.\n');
    const answer = [stated('parse stops for null.', 'docs/r1.md'), {}];
    assert.deepEqual(check(answer, files, 'prepare Release 12').refused, [{ id: 'RIPPLE-1', reason: 'the file docs/r1.md already contained the quote before the change, and no text of the change names this document' }]);
    assert.deepEqual(check(answer, files, 'prepare Release 1').refused, []);
  });
});
