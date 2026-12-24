import assert from 'node:assert/strict';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { FileStates } from '../../src/related/names.ts';
import { valuerOutputSchema } from '../../src/review/schemas.ts';
import { changeTextsOf, checkValues, firstHeading, namesDocument, type CheckedValues, type ValueCheckInput } from '../../src/review/value-checks.ts';
import { valuerAnswer, type ValuedFinding } from '../helpers/fake-runtime.ts';
import { valuedPullRequest, valuerFails } from '../helpers/review-history.ts';
import { commitAll, createRepository, temporaryDirectory, write } from '../helpers/repository.ts';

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
    assert.deepEqual(check(answer, files, 'prepare Release 12').refused, [{ id: 'RIPPLE-1', reason: 'the file docs/r1.md already contained the quote before the change, and no text of the change names this document by its complete path from the root or by its complete title of 2 words or more' }]);
    assert.deepEqual(check(answer, files, 'prepare Release 1').refused, []);
  });
});

// R7, TD6 of the review value of a finding.
describe('the files of a change that holds the working tree', () => {
  it('are those git tracks or lists as untracked, and no ignored file and no file of a submodule', (t) => {
    const repo = createRepository(join(temporaryDirectory(t, 'dr-value-'), 'repo'));
    write(repo, '.gitignore', 'ignored/\n*.local.md\n');
    write(repo, 'docs/tracked.md', '# Contents\n');
    const base = commitAll(repo, 'base');
    write(repo, 'docs/tracked.md', '# Contents\n\nparse stops for null.\n');
    const submodule = createRepository(join(repo, 'sub'));
    write(submodule, 'README.md', 'parse stops for null.\n');
    commitAll(submodule, 'the commit of the submodule');
    const head = commitAll(repo, 'head');
    for (const path of ['docs/untracked.md', 'ignored/README.md', 'docs/note.local.md']) write(repo, path, 'parse stops for null.\n');
    const { fileOf } = changeTextsOf(repo, { mode: 'range', base, head }, { kind: 'read', messages: [], withTree: false }, null);
    const refusal = (path: string): string | null => check([stated('parse stops for null.', path), {}], fileOf).refused[0]?.reason ?? null;
    for (const path of ['docs/tracked.md', 'docs/untracked.md']) assert.equal(refusal(path), null, path);
    for (const path of ['ignored/README.md', 'docs/note.local.md', 'sub/README.md', 'docs/absent.md']) assert.equal(refusal(path), `the change holds no file at ${path}`);
  });
});

describe('a file that several entries quote', () => {
  it('is read once for the answer, and each entry gets its own result', () => {
    const asked: string[] = [];
    const files = (path: string): FileStates => {
      asked.push(path);
      return { base: '# The plan\n\nparse stops for null.\n', change: '# The plan\n\nparse stops for null.\n\nA caller gets an error.\n' };
    };
    const older = stated('parse  stops for\nnull.', 'docs/plan.md');
    const added = stated('A caller gets an error.', 'docs/plan.md');
    const olderOf = ({ entries }: CheckedValues): (boolean | null)[] => entries.map(({ addedInformation }) => (addedInformation.value === 'already-stated' ? addedInformation.older : null));
    assert.deepEqual(olderOf(check([older, added], files, 'As The plan says')), [true, false]);
    assert.deepEqual(asked, ['docs/plan.md']);
    const unnamed = check([older, older], files);
    assert.deepEqual(unnamed.refused.map(({ id }) => id), ['RIPPLE-1', 'SWEEP-1'], 'a document that no text names is refused for each entry');
    assert.deepEqual(asked, ['docs/plan.md', 'docs/plan.md'], 'the next answer reads the file again');
  });
});

describe('the first heading below a line that starts with 3 backticks', () => {
  it('is found when the line holds one more backtick after them, since such a line opens no fenced block', () => {
    const cases: readonly (readonly [string, string | null])[] = [
      ['```npm run x``` starts it.\n\n# The real title\n', 'The real title'], ['   ````a```` and more\n# The real title\n', 'The real title'], ['```js`\n# The real title\n', 'The real title'],
      ['Text\n```x``` more\n===\n', 'Text ```x``` more'], ['~~~\n```x```\n# no\n~~~\n# The real title\n', 'The real title'],
      ['```js\n# no\n```x```\n# no\n```\n# The real title\n', 'The real title'], ['~~~ a `b` c\n# no\n~~~\n# The real title\n', 'The real title'], ['~~~ a `b` c\n# no\n', null], ['````\n# no\n', null],
    ];
    for (const [document, heading] of cases) assert.equal(firstHeading(document), heading, JSON.stringify(document));
  });

  it('names its document, so the older words of the document are a statement', () => {
    const files = (): FileStates => unchanged('```npm run x``` starts it.\n\n# The real title\n\nparse stops for null.\n');
    assert.deepEqual(check([stated('parse stops for null.', 'docs/a.md'), {}], files, 'As The real title says').refused, []);
  });
});

describe('the first heading below a block that is no plain paragraph', () => {
  const each = (cases: readonly (readonly [string, string | null])[]): void => {
    for (const [document, heading] of cases) assert.equal(firstHeading(document), heading, JSON.stringify(document));
  };

  it('is no line of a list item, also not one that continues the item or follows a paragraph', () => {
    each([
      ['- item one\n  continued item text\n---\n# Real Title', 'Real Title'], ['- item one\ncontinued with no indent\n---\n# Real Title', 'Real Title'], ['- item one\ncontinued\n===\n', null],
      ['Some text\n- item one\n---', null], ['Some text\n1. item one\n---', null], ['Some text\n* item one\n+ item 2\n---\n# Real Title', 'Real Title'],
      ['- item one\n\n  Its second paragraph\n---\n# Real Title', 'Real Title'], ['- item one\n\n  Its second paragraph\ncontinued\n---\n', null],['1.  item one\n\n    Its second paragraph\n---\n', null], ['-\titem one\n\n\tIts second paragraph\n---\n', null], ['- item one\n\n  ```\n  code\n  ```\n  more of it\n---\n', null],
    ]);
  });

  it('is no line of a quote, a table or HTML up to the blank line below it', () => {
    each([
      ['> quote\ncontinued\n---\n# Real Title', 'Real Title'], ['Some text\n> quote\n---\n', null], ['Some text\n| a | b |\n| - | - |\n---\n', null], ['a | b\n--- | ---\nc | d\n---\n', null],
      ['<div>\ninside it\n---\n</div>\n', null], ['> quote\n\nOne two\n===\n', 'One two'], ['<br>\n\n  One two\n---\n', 'One two'],
    ]);
  });

  it('is a paragraph that ends the block, or that only looks like a block', () => {
    each([
      ['- item one\n\nOne two\n---\n', 'One two'], ['- item one\n---\nOne two\n===\n', 'One two'], ['- item one\n```\ncode\n```\nOne two\n===\n', 'One two'], ['***\nOne two\n===\n', 'One two'], ['Some text\n* * *\nOne two\n===\n', 'One two'],
      ['**One two**\n===', '**One two**'], ['*One* two\n---\n', '*One* two'], ['-One two\n===\n', '-One two'], ['<https://a.example> says\n---\n', '<https://a.example> says'],
      ['Some text of\n1986. A year\n===\n', 'Some text of 1986. A year'], ['Some text\n    - no item\n===\n', 'Some text - no item'], ['    code\nOne two\n===\n', 'One two'],
    ]);
  });

  it('is no line of an HTML comment, which ends at the line with its end mark', () => {
    each([
      ['<!--\n# hidden words\n-->\n# Real title', 'Real title'], ['<!-- # hidden words\n\n# more of them\n--> # and these\n# Real title', 'Real title'], ['<!--\nhidden words\n---\n-->\n# Real title', 'Real title'],
      ['<!-- hidden words -->\n# Real title', 'Real title'], ['   <!-- hidden words -->\nReal title\n===\n', 'Real title'], ['Some text\n<!-- hidden words -->\n---\n', null], ['- item one\n\n  <!-- hidden words -->\n  more of it\n---\n', null],
      ['<!--\n# hidden words\n', null], ['<!--\n```\n-->\n# Real title', 'Real title'],
      ['```\n<!--\n```\n# Real title', 'Real title'], ['    <!--\n# Real title', 'Real title'], ['Some text <!--\n# Real title\n-->\n', 'Real title'],
    ]);
  });

  it('is found in a time in proportion to the length of a line, which the author of the change writes', () => {
    const many = 100_000;
    const started = performance.now();
    each([
      [`# a${' '.repeat(many)}b`, `a${' '.repeat(many)}b`], [`# a${' '.repeat(many)}#`, 'a'], [`${'`'.repeat(many)}x\`\n# Real title`, 'Real title'],
      [`${'~'.repeat(many)}\rx`, null], [`#${' '.repeat(many)}\u2028x`, 'x'],
    ]);
    // Each of these lines took seconds when the time grew with the square of the length.
    assert.ok(performance.now() - started < 2000, `${String(performance.now() - started)} ms`);
  });

  it('ends its line at each line ending of Markdown', () => {
    each([['# Real title\rmore of it', 'Real title'], ['One two\r===\rmore', 'One two'], ['# Real title ## \r\nmore', 'Real title']]);
  });

  it('names its document, and the words of a comment above it do not', () => {
    const files = (): FileStates => unchanged('<!--\n# hidden words\n-->\n# Real title\n\nparse stops for null.\n');
    const answer = [stated('parse stops for null.', 'docs/a.md'), {}];
    assert.deepEqual(check(answer, files, 'As Real title says').refused, []);
    assert.deepEqual(check(answer, files, 'Read the hidden words').refused.map(({ id }) => id), ['RIPPLE-1']);
  });

  it('names its document, and the words of the list do not', () => {
    const files = (): FileStates => unchanged('- item one\n  continued item text\n---\n# Real Title\n\nparse stops for null.\n');
    const answer = [stated('parse stops for null.', 'docs/a.md'), {}];
    assert.deepEqual(check(answer, files, 'As Real Title says').refused, []);
    assert.deepEqual(check(answer, files, 'Read the continued item text').refused.map(({ id }) => id), ['RIPPLE-1']);
  });
});
