import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { pullRequestWordTables } from '../../src/review/pull-request-words.ts';
import { formOf, pullRequestRun as run, writerAnswer } from '../helpers/pull-request-review.ts';
import { unfolded, unfoldedOffset } from '../helpers/unfolded.ts';

// TD12 of the review body that gives the status first: the measure of the
// unfolded characters of a body, by which M1, M3 and M6 are measured.

describe('the unfolded characters of a body', () => {
  it('removes each fold with its summary, a fold inside a fold too, and keeps the text between them', () => {
    assert.equal(unfolded('a\n\n<details><summary>s</summary>\n\nb\n\n</details>\n\nc'), 'a\n\n\n\nc');
    assert.equal(unfolded('<details><summary>s</summary>\n\n<details><summary>t</summary>\n\nu\n\n</details>\n\nv\n\n</details>w'), 'w');
    assert.equal(unfolded('no fold'), 'no fold');
    assert.throws(() => unfolded('<details>open'), /not closed/);
    assert.throws(() => unfolded('</details>'), /no fold open/);
  });

  it('gives the offset of a heading less each character of a fold before it, and -1 for a text that only a fold holds', () => {
    const en = pullRequestWordTables.en;
    // The core with a second paragraph and its sources, which the fold after its first paragraph holds.
    const core = { title: 'parse() accepts an empty file', what: 'parse() now returns null for an empty file.\n\nIts callers check for the null.', why: 'The commit says that an empty file is a valid input.', whyFrom: ['src/a.ts'], diagram: null };
    const { body } = formOf(run().fold(), { ...writerAnswer(), core });
    const fold = body.slice(body.indexOf(`<details><summary>${en.coreMoreLabel}`), body.indexOf('</details>') + '</details>'.length);
    assert.ok(fold.includes('Its callers check for the null.'), body);
    assert.equal(unfoldedOffset(body, en.needsHeading), body.indexOf(en.needsHeading) - fold.length);
    assert.equal(unfoldedOffset(body, 'Its callers check for the null.'), -1);
  });
});
