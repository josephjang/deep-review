import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RunState } from '../../src/checkpoint/fold.ts';
import { emptyRelatedState } from '../../src/checkpoint/related-state.ts';
import type { ShortFinding, WriterAnswer } from '../../src/review/explanation.ts';
import { maxPostedLength } from '../../src/review/pull-request-form.ts';
import type { RequestsForm } from '../../src/review/requests-form.ts';
import { minorState } from '../helpers/minor-form.ts';
import { filesWith, pullRequestRun as run } from '../helpers/pull-request-review.ts';
import { assessorFails, decisions } from '../helpers/review-history.ts';
import { commentFor, partOf, requestsOf, requestsRun, shortAnswer, shortAsk, shortFix } from '../helpers/requests-form.ts';

// R16: what a review in the form `requests` leaves out when it is too long for GitHub, in which order, and its shortest form.

const includes = (text: string, part: string): void => assert.ok(text.includes(part), `${JSON.stringify(part)} in:\n${text.slice(0, 3_000)}`);
const excludes = (text: string, part: string): void => assert.ok(!text.includes(part), `no ${JSON.stringify(part)} in:\n${text.slice(0, 3_000)}`);
const stepsOf = (form: RequestsForm): string[] => form.leftOut.body.map((step) => ('finding' in step ? `${step.piece}:${step.finding}` : step.piece));
/** The list of the texts that left, below the notice. */
const noticeOf = (form: RequestsForm): string[] => {
  const blocks = form.body.split('\n\n');
  const at = blocks.indexOf('This review is too long for GitHub. The list below gives the texts that are not in it.');
  return at === -1 ? [] : blocks[at + 1]!.split('\n');
};
const longText = (length: number): string => 'x'.repeat(length);

/** The fix `id` with a problem of `length` characters. */
const fixOf = (id: string, length: number): ShortFinding => ({ ...shortFix, id, title: `The title of ${id === 'RIPPLE-1' ? 'one' : id.toLowerCase().replace('-', ' ')}.`, problem: longText(length) });
const askOf = (id: string, length: number): ShortFinding => ({ ...shortAsk, id, title: `The question of ${id.toLowerCase().replace('-', ' ')}.`, problem: longText(length) });

// 2 minor fixes and a minor question in the list, and 2 major findings with no line comment: a fix, and a question.
const listed = { fix: 'listed', ask: 'listed' } as const;
const state = (): RunState => minorState([{ id: 'FIX-1', line: 5, decision: 'fix' }, { id: 'BODY-1', line: 90, decision: 'fix', severity: 'major' }, { id: 'BODY-2', line: 91, decision: 'fix', severity: 'major' }, { id: 'WAIT-1', line: 92, decision: 'ask', severity: 'major' }]);
/** The form with each text of `lengths` characters: the list, the fixes in the body, the places to look, the findings that wait. */
const formWith = (lengths: { readonly minor?: number; readonly body?: number; readonly look?: number; readonly waiting?: number }): RequestsForm => {
  const { minor = 10, body = 10, look = 10, waiting = 10 } = lengths;
  const answer: WriterAnswer = shortAnswer({
    look: [{ path: 'src/a.ts', name: null, condition: null, text: longText(look) }],
    findings: [fixOf('RIPPLE-1', minor), fixOf('FIX-1', minor), fixOf('BODY-1', body), fixOf('BODY-2', body), askOf('WAIT-1', waiting), askOf('SWEEP-1', waiting)],
  });
  return requestsOf(state(), answer, filesWith(), {}, listed);
};

describe('the order in which a body too long for GitHub loses its texts (R16)', () => {
  it('leaves nothing out of a body that fits, and has no notice', () => {
    const form = formWith({});
    assert.deepEqual(form.leftOut, { body: [], comments: [] });
    assert.deepEqual(noticeOf(form), []);
  });

  it('takes first the minor findings of the list that wait for nobody, the last in rank first, and keeps the first line and the place of each', () => {
    const one = formWith({ minor: 35_000 });
    assert.deepEqual(noticeOf(one), ['- the text of 1 minor finding']);
    assert.equal(stepsOf(one).length, 1);
    const both = formWith({ minor: 65_000 });
    assert.deepEqual(noticeOf(both), ['- the texts of 2 minor findings']);
    assert.deepEqual(stepsOf(both).map((step) => step.split(':')[0]), ['minor-text', 'minor-text']);
    assert.equal(stepsOf(both)[0], stepsOf(one)[0]);
    assert.match(both.body, /\*\*Finding \d: The title of one\*\* \(minor, confirmed in the code\)\n\nCode: \[`src\/a\.ts:4`\]/);
    excludes(both.body, longText(100));
  });

  it('takes then the findings with no line comment that wait for nobody, then the places to look, then the findings that wait for a person', () => {
    const kinds = (form: RequestsForm): string[] => stepsOf(form).map((step) => step.split(':')[0]!);
    const body = formWith({ body: 65_000 });
    assert.deepEqual(kinds(body), ['minor-text', 'minor-text', 'text', 'text']);
    assert.deepEqual(stepsOf(body).slice(2), ['text:BODY-2', 'text:BODY-1']);
    assert.deepEqual(noticeOf(body), ['- the texts of 2 findings with no line comment', '- the texts of 2 minor findings']);
    const look = formWith({ look: 65_000 });
    assert.deepEqual(kinds(look), ['minor-text', 'minor-text', 'text', 'text', 'looks']);
    assert.deepEqual(noticeOf(look), ['- the texts of 2 findings with no line comment', '- the places to look', '- the texts of 2 minor findings']);
    const waiting = formWith({ waiting: 65_000 });
    assert.deepEqual(kinds(waiting), ['minor-text', 'minor-text', 'text', 'text', 'looks', 'waiting-text', 'waiting-text']);
    assert.deepEqual(stepsOf(waiting).slice(-2), ['waiting-text:SWEEP-1', 'waiting-text:WAIT-1']);
    assert.deepEqual(noticeOf(waiting), ['- the texts of 3 findings with no line comment', '- the places to look', '- the texts of 3 minor findings']);
    for (const form of [body, look, waiting]) assert.ok(form.body.length <= maxPostedLength);
  });

  it('keeps the texts of the findings that wait when the texts before them are enough', () => {
    includes(formWith({ body: 65_000 }).body, 'What must `parse()` do with an empty input?');
  });

  it('names the places to look as left only when the writer gave some, in the steps as in the notice', () => {
    const findings = [shortFix, { ...shortAsk, problem: longText(70_000) }];
    for (const look of [[], null]) {
      const form = requestsOf(requestsRun().fold(), shortAnswer({ look, findings }), []);
      assert.deepEqual(stepsOf(form), ['waiting-text:SWEEP-1']);
      assert.deepEqual(noticeOf(form), ['- the text of 1 finding with no line comment']);
    }
    // What the writer says of a condition that it cannot explain is a text of the places to look too.
    const unexplained = { ...shortAnswer({ look: [], findings }), conditions: [{ condition: 'public-interface' as const, explanation: null, unexplained: 'No file of the change shows the caller.' }] };
    const form = requestsOf(requestsRun().fold(), unexplained, []);
    assert.deepEqual(stepsOf(form), ['looks', 'waiting-text:SWEEP-1']);
    assert.deepEqual(noticeOf(form), ['- the text of 1 finding with no line comment', '- the places to look']);
  });

  it('gives the names of the true conditions when the items of the writer left', () => {
    const answer = shortAnswer({ look: [{ path: 'src/a.ts', name: 'parse', condition: 'public-interface', text: longText(65_000) }] });
    const form = requestsOf(requestsRun().fold(), answer);
    assert.ok(stepsOf(form).includes('looks') && !stepsOf(form).includes('shortest'), stepsOf(form).join());
    includes(form.body, '\n- The change alters a public interface.\n');
  });
});

describe('the shortest form (R16)', () => {
  /** A review whose titles alone are over the limit, with every finding in the body. */
  const shortest = (): RequestsForm => requestsOf(requestsRun().fold(), shortAnswer({ findings: [{ ...shortFix, title: `${longText(70_000)}.` }, shortAsk], accepted: [{ id: 'SWEEP-2', text: 'A caller gets null.' }] }), []);

  it('has the heading, the count lines, the notice, the counts of the requests, the 2 paragraphs, the grade, the names of the conditions, the counts of the gaps and the last lines, and no text of a model', () => {
    const form = shortest();
    assert.equal(stepsOf(form).at(-1), 'shortest');
    assert.deepEqual(form.body.split('\n\n'), [
      '## deep-review: 1 open question, 1 fix to accept or reject',
      'deep-review has 3 findings for this change. It asks for a fix of 1 of them. It asks a question about 1 of them. It asks nothing about 1 of them (1 major).',
      'This review is too long for GitHub. The list below gives the texts that are not in it.',
      '- the text of the change\n- the titles of the requests\n- the texts of 2 findings with no line comment\n- the places to look\n- the names and the facts of what this review did not examine',
      '**To do**',
      '- Questions to answer: 1.\n- Fixes to accept or reject: 1.',
      'The person who ran the review can apply all fixes with `deep-review review --pr 42 --fix`. The author of the change can also make each fix by hand.',
      'To answer, run `deep-review answer --run run-1 --finding <n>` in the clone that ran the review. deep-review does not read a reply on this pull request. If you did not run the review, give your answer to the person who ran it. Add `--option <k>` to answer a question. Add `--accept` or `--reject` for a fix against a written rule.',
      '**Where an engineer must look**',
      'Risk grade of the change: medium. The worst case is high, because deep-review did not confirm 1 fact.',
      '- The change alters a public interface.',
      '**What this review did not examine**',
      '- Findings with evidence not examined: 2.\n- Parts of the review that did not run: 1.\n- deep-review ran no check of the repository, such as a test or a build.',
      'Run `run-1`. Commits: 11111111..22222222. deep-review 0.0.0+dev.',
      '<!-- deep-review publication run-1 1 -->',
    ]);
  });

  it('gives the fixes with the count of each severity', () => {
    const form = requestsOf(state(), shortAnswer({ findings: [{ ...fixOf('BODY-1', 10), title: `${longText(70_000)}.` }] }), filesWith(), {}, listed);
    assert.equal(stepsOf(form).at(-1), 'shortest');
    includes(form.body, '- Questions to answer: 2.\n- Fixes to make: 2 major, 2 minor.');
  });

  describe('names the gaps in its notice', () => {
    const notice = '- the names and the facts of what this review did not examine';
    const long = shortAnswer({ findings: [{ ...shortFix, title: `${longText(70_000)}.` }, shortAsk] });
    /** The run with a failed assessment as its only gap, so it has no fact that is not confirmed, and `change` over its review. */
    const onlyAssessment = (change: Partial<NonNullable<RunState['review']>> = {}): RunState => {
      const base = requestsRun({ assess: assessorFails }).fold();
      return { ...base, review: { ...base.review!, unverifiedGroups: { verification: {}, 'sweep-verification': {} }, anglesNotRun: {}, ...change } };
    };
    /** The lines of the part of the gaps, in the full form and in the shortest. */
    const gapsIn = (state: RunState, answer: WriterAnswer): string => partOf(requestsOf(state, answer).body, 'What this review did not examine');
    /** The run with one group of the sweep that no verifier examined, with `candidateIds`. */
    const unexamined = (candidateIds: string[]): RunState => {
      const { plans } = requestsRun({ assess: assessorFails }).fold().review!;
      return onlyAssessment({ plans: { ...plans, 'sweep-verification': [{ id: 'g1', candidateIds }] }, unverifiedGroups: { verification: {}, 'sweep-verification': { g1: 'the attempts failed' } } } as Partial<NonNullable<RunState['review']>>);
    };

    it('not when each gap has the same fixed line in the full form', () => {
      const base = onlyAssessment();
      const lost = { ...Object.values(base.workers)[0]!, id: 'lost', key: 'finders:lost', status: 'lost' } as never;
      const related = { ...emptyRelatedState(['github.com/acme/**'], [], []), failure: 'the worker gave no answer' };
      const every = { ...base, workers: { ...base.workers, lost }, review: { ...base.review!, related } };
      for (const [state, count] of [[base, 2], [every, 4]] as const) {
        const form = requestsOf(state, long);
        assert.equal(stepsOf(form).at(-1), 'shortest');
        assert.equal(gapsIn(state, long), gapsIn(state, shortAnswer()));
        assert.equal(gapsIn(state, long).split('\n').length, count);
        assert.ok(noticeOf(form).length > 0 && !noticeOf(form).includes(notice), noticeOf(form).join());
      }
    });

    it('not for a count of the other possible defects alone, and for the number of a finding', () => {
      const others = unexamined(['OTHER-1', 'OTHER-2']);
      includes(gapsIn(others, long), '- Other possible defects not examined: 2.');
      assert.ok(!noticeOf(requestsOf(others, long)).includes(notice));
      const numbered = unexamined(['SWEEP-1', 'OTHER-1']);
      includes(gapsIn(numbered, long), '- Findings with evidence not examined: 1.');
      assert.ok(noticeOf(requestsOf(numbered, long)).includes(notice));
    });

    it('for a fact of the risk that is not confirmed, with no other gap', () => {
      const base = requestsRun().fold();
      const state = { ...base, review: { ...base.review!, unverifiedGroups: { verification: {}, 'sweep-verification': {} }, anglesNotRun: {} } };
      includes(gapsIn(state, shortAnswer()), '- Not confirmed:');
      assert.equal(gapsIn(state, long), '- deep-review ran no check of the repository, such as a test or a build.');
      assert.ok(noticeOf(requestsOf(state, long)).includes(notice));
    });
  });

  it('gives the patterns of a gap as their count, for a run whose patterns alone are over the limit', () => {
    const base = requestsRun().fold();
    const exclude = Array.from({ length: 3_000 }, (_, index) => `generated/of-the-package-${String(index)}/**`);
    const withPatterns = { ...base, scope: { ...base.scope!, request: { ...base.scope!.request, exclude }, excluded: { paths: [], count: 4_000 } } };
    const form = requestsOf(withPatterns, null);
    assert.equal(stepsOf(form).at(-1), 'shortest');
    includes(form.body, '- Changed files that `scope.exclude` leaves out: 4000.');
    excludes(form.body, 'generated/');
    assert.ok(form.body.length < 4_000, String(form.body.length));
  });
});

describe('a comment too long for GitHub (R16)', () => {
  const plain = (): RunState => run([decisions[0], decisions[1]]).fold();
  const withReason = (): RunState => requestsRun().fold();
  const commentOf = (base: RunState, change: Partial<ShortFinding>): { readonly form: RequestsForm; readonly body: string } => {
    const form = requestsOf(base, shortAnswer({ findings: [{ ...shortFix, unconfirmed: 'Is the file empty?', ...change }, shortAsk] }));
    return { form, body: commentFor(form, 'RIPPLE-1').body };
  };

  it('has 4 forms: the full one, one with no text of what is not confirmed, one with no problem too, and one with its fixed lines alone', () => {
    const full = commentOf(withReason(), {});
    assert.deepEqual(full.form.leftOut.comments, []);
    includes(full.body, '**Not confirmed.** Is the file empty?');

    const noReason = commentOf(withReason(), { unconfirmed: longText(65_000) });
    assert.deepEqual(noReason.form.leftOut.comments, [{ finding: 'RIPPLE-1', piece: 'unconfirmed' }]);
    excludes(noReason.body, '**Not confirmed.**');
    includes(noReason.body, 'An empty file makes `parse()` stop with an error.');

    const noProblem = commentOf(withReason(), { problem: longText(65_000) });
    assert.deepEqual(noProblem.form.leftOut.comments, [{ finding: 'RIPPLE-1', piece: 'problem' }]);
    excludes(noProblem.body, '**Not confirmed.**');
    excludes(noProblem.body, longText(100));
    includes(noProblem.body, '**Request.** Add one guard to `parse()` before the read.');

    const lines = commentOf(withReason(), { fix: { ...shortFix.fix!, request: longText(65_000) } });
    assert.deepEqual(lines.form.leftOut.comments, [{ finding: 'RIPPLE-1', piece: 'text' }]);
    assert.deepEqual(lines.body.split('\n\n'), [
      '**Finding 1** (critical, not confirmed)',
      'This fix goes against a written rule. An engineer accepts it or rejects it.',
      'The text of this finding is too long for GitHub.',
      '<!-- deep-review finding run-1 RIPPLE-1 -->',
    ]);
    for (const { form, body } of [noReason, noProblem, lines]) {
      assert.ok(body.length <= maxPostedLength);
      assert.deepEqual(noticeOf(form), ['- some texts of 1 comment'], 'the body says that a comment lost a text, also when the body itself fits');
    }
  });

  it('fits with a title of 70,000 characters, and so does the body', () => {
    const form = commentOf(plain(), { title: `${longText(70_000)}.` }).form;
    assert.deepEqual(form.leftOut.comments, [{ finding: 'RIPPLE-1', piece: 'text' }]);
    assert.equal(stepsOf(form).at(-1), 'shortest');
    assert.ok(form.body.length <= maxPostedLength && form.comments.every((comment) => comment.body.length <= maxPostedLength));
    includes(form.body, '- some texts of 1 comment');
    excludes(form.body, longText(100));
  });
});
