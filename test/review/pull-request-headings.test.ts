import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { filesWith, pullRequestRun, renderedOf, writerAnswer } from '../helpers/pull-request-review.ts';

describe('finding titles in Markdown headings', () => {
  const cases = [
    ['Parser drops a trailing #', 'Parser drops a trailing \\#'],
    ['Parser drops trailing ###', 'Parser drops trailing \\###'],
    ['Parser drops a trailing \\#', 'Parser drops a trailing \\#'],
    ['Parser drops trailing \\###', 'Parser drops trailing \\###'],
    ['Parser drops `#`', 'Parser drops `#`'],
    ['Parser drops ` ###`', 'Parser drops ` ###`'],
    ['Parser drops `text` #', 'Parser drops `text` \\#'],
    ['Parser drops `#` ###', 'Parser drops `#` \\###'],
    ['Parser reads C#', 'Parser reads C#'],
  ] as const;

  for (const [count, escaped] of [[1, 2], [2, 2], [3, 4], [4, 4]] as const) {
    it(`protects the closing bold marks after ${String(count)} backslashes`, () => {
      const writer = writerAnswer();
      const finding = writer.findings[0]!;
      assert.ok(!finding.unexplained);
      const prefix = 'Read `a\\b` and \\* before ';
      finding.title = prefix + '\\'.repeat(count);
      const state = pullRequestRun().fold();
      const comment = renderedOf(state, writer).comments.find((entry) => entry.finding === 'RIPPLE-1')!;
      const name = 'Finding 1 (major, fix against a written rule)';
      assert.equal(comment.body.split('\n')[0], `**${name}: ${prefix}${'\\'.repeat(escaped)}**`);
      const outside = renderedOf(state, writer, filesWith('@@ -1,1 +1,1 @@\n-old\n+new'));
      assert.ok(outside.body.includes(`#### ${name}: ${finding.title}\n`));
    });
  }

  for (const [title, headingTitle] of cases) {
    it(`preserves ${JSON.stringify(title)} outside the diff`, () => {
      const writer = writerAnswer();
      const finding = writer.findings[0]!;
      assert.ok(!finding.unexplained);
      finding.title = title;
      const state = pullRequestRun().fold();
      const outside = renderedOf(state, writer, filesWith('@@ -1,1 +1,1 @@\n-old\n+new'));
      const heading = outside.body.split('\n').find((line) => line.startsWith('#### Finding 1'));
      assert.equal(heading, `#### Finding 1 (major, fix against a written rule): ${headingTitle}`);
      const comment = renderedOf(state, writer).comments.find((entry) => entry.finding === 'RIPPLE-1')!;
      assert.ok(comment.body.includes(`**Finding 1 (major, fix against a written rule): ${title}**`));
    });
  }
});
