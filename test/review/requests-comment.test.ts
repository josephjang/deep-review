import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RunState } from '../../src/checkpoint/fold.ts';
import type { PullRequestFile } from '../../src/github/pull-request.ts';
import type { ShortFinding } from '../../src/review/explanation.ts';
import type { RequestsForm } from '../../src/review/requests-form.ts';
import { inKorean, minorState } from '../helpers/minor-form.ts';
import { filesWith, pullRequestRun as run } from '../helpers/pull-request-review.ts';
import { answer, askDecision, decisions, originDecisions, originOfValue, respondingPullRequest } from '../helpers/review-history.ts';
import { commentFor, partOf, plausible, requestsOf, requestsRun, shortAnswer, shortAsk, shortFix } from '../helpers/requests-form.ts';

// R11 and R13: a line comment of the form `requests`, and a finding with no line comment; and each of them after a person answered, reviewed or judged before the post.

const head = '2'.repeat(40);
const includes = (text: string, part: string): void => assert.ok(text.includes(part), `${JSON.stringify(part)} in:\n${text}`);
const excludes = (text: string, part: string): void => assert.ok(!text.includes(part), `no ${JSON.stringify(part)} in:\n${text}`);

/** A short text for each part of the fix of RIPPLE-1. */
const wholeFix: ShortFinding = { ...shortFix, unconfirmed: 'Does an import job give an empty file to `parse()`?', fix: { ...shortFix.fix!, choice: 'Give null or an error for an empty file.' } };
/** The blocks of the comment of RIPPLE-1. */
const blocksOf = (form: RequestsForm, finding = 'RIPPLE-1'): string[] => commentFor(form, finding).body.split('\n\n');
const marker = '<!-- deep-review finding run-1 RIPPLE-1 -->';

/** The options of the question of `askDecision` in the words of the writer. */
const optionTexts = [
  '- **What it means.** The code stays as it is.\n- **What it costs.** Each caller must know the 2 results.\n- **The rule from then on.** A caller guards an empty input.',
  '- **What it means.** `parse()` returns an empty list.\n- **What it costs.** One caller must change.\n- **The rule from then on.** `parse()` accepts an empty input.',
] as const;
/** The short texts of the question, for RIPPLE-1. */
const askOfRipple: ShortFinding = { ...shortAsk, id: 'RIPPLE-1' };

describe('a line comment (R11)', () => {
  it('gives a fix as its title, its problem, the request and the condition that closes the thread', () => {
    const comment = commentFor(requestsOf(run([decisions[0], decisions[1]]).fold()), 'RIPPLE-1');
    assert.deepEqual([comment.path, comment.line], ['src/a.ts', 4]);
    assert.deepEqual(comment.body.split('\n\n'), [
      '**Finding 1: `parse()` reads a null value before its guard** (major, confirmed in the code)',
      'An empty file makes `parse()` stop with an error.',
      '**Request.** Add one guard to `parse()` before the read.',
      '**Close this thread when** `parse()` returns no error for an empty file.',
      marker,
    ]);
  });

  it('gives a fix against a written rule with what it needs, the rule, the choice and what is not confirmed, in this order', () => {
    assert.deepEqual(blocksOf(requestsOf(requestsRun().fold(), shortAnswer({ findings: [wholeFix, shortAsk] }))), [
      '**Finding 1: `parse()` reads a null value before its guard** (critical, not confirmed)',
      'This fix goes against a written rule. An engineer accepts it or rejects it.',
      'An empty file makes `parse()` stop with an error.',
      '**Request.** Add one guard to `parse()` before the read.',
      '**Rule.** Each caller must guard its input. This fix puts one guard in `parse()`.',
      '**Choice.** Give null or an error for an empty file.',
      '**Not confirmed.** Does an import job give an empty file to `parse()`?',
      '**Close this thread when** the answer is on the record of the run.',
      marker,
    ]);
  });

  it('gives a question with each option, its marks and its 3 texts, and the recommendation', () => {
    assert.deepEqual(blocksOf(requestsOf(run([askDecision('RIPPLE-1', false), decisions[1]]).fold(), shortAnswer({ findings: [askOfRipple] }))), [
      '**Finding 1: The behavior for an empty input is not clear** (major, confirmed in the code)',
      'This question waits for an answer.',
      'The code gives 2 different results for an empty input.',
      '**Question.** What must `parse()` do with an empty input?',
      `**Option 1.** (applies until an answer, keeps the code)\n${optionTexts[0]}`,
      `**Option 2.** (recommended, edits the code)\n${optionTexts[1]}`,
      '**Recommendation.** Option 2 gives one result to each caller.',
      '**Close this thread when** the answer is on the record of the run.',
      marker,
    ]);
  });

  it('says how deep-review checked the finding, by the first row of Table 5 that applies', () => {
    const base = run([decisions[0], decisions[1]]).fold();
    const checkedAs = (verdict: Record<string, unknown>): string => {
      const candidate = base.review!.candidates['RIPPLE-1']!;
      const state = { ...base, review: { ...base.review!, candidates: { ...base.review!.candidates, 'RIPPLE-1': { ...candidate, verdict: { ...candidate.verdict!, ...verdict } } } } };
      return /\(major, ([^)]+)\)/.exec(blocksOf(requestsOf(state))[0]!)![1]!;
    };
    assert.equal(checkedAs({ basis: 'ran' }), 'reproduced');
    assert.equal(checkedAs({ basis: 'read' }), 'confirmed in the code');
    assert.equal(checkedAs({ basis: 'traced' }), 'confirmed in the code');
    assert.equal(checkedAs({ basis: null }), 'confirmed');
    assert.equal(checkedAs({ verdict: 'PLAUSIBLE', basis: 'ran' }), 'not confirmed');
    includes(requestsOf(run().fold()).body, '** (minor, not examined)');
  });

  it('says that the fix also removes each finding that deep-review left for it', () => {
    const superseded = { ...decisions[1]!, leave: { reason: 'superseded', supersededBy: 'RIPPLE-1' } };
    const blocks = blocksOf(requestsOf(run([decisions[0], superseded]).fold()));
    assert.equal(blocks[3], 'This fix also removes finding 2 (minor).');
  });

  it('has no word of the record for a verdict, no case, no diagram, no rejected option and no identifier of the run in view', () => {
    const form = requestsOf(requestsRun().fold(), shortAnswer({ findings: [wholeFix, shortAsk] }));
    for (const text of [form.body, commentFor(form, 'RIPPLE-1').body]) {
      const visible = text.replace(/<!--.*?-->/g, '');
      for (const word of ['CONFIRMED', 'PLAUSIBLE', 'REFUTED', 'RIPPLE-1', 'SWEEP-1', 'mermaid', 'sequenceDiagram', 'An empty file reaches the read', 'catch the throw in each caller']) excludes(visible, word);
    }
    excludes(commentFor(form, 'RIPPLE-1').body.replace(/<!--.*?-->/g, ''), 'run-1');
  });

  it('takes the text of the form report for each short text that is absent, and then the recorded words below their label', () => {
    const written = requestsOf(requestsRun().fold(), { ...shortAnswer({ findings: [] }) });
    assert.deepEqual(blocksOf(written).slice(0, 5), [
      '**Finding 1: `parse()` reads the null before any guard** (critical, not confirmed)'.replace('`parse()`', 'parse()'),
      'This fix goes against a written rule. An engineer accepts it or rejects it.',
      'A caller that passes an empty file meets a crash.',
      '**Request.** Guard the null before parse reads it.',
      '**Rule.** The rule says each caller guards its own input; the fix guards it once in parse() instead, since every caller passes the same file.',
    ]);
    includes(blocksOf(written)[5]!, '**Choice.** Recorded during the review: Whether an empty input gives null or an error.');
    const plain = run([decisions[0], decisions[1]]).fold();
    assert.ok(!commentFor(requestsOf(plain, { ...shortAnswer({ findings: [] }) }), 'RIPPLE-1').body.includes('Close this thread'), 'a fix with no short text has no condition');
    assert.deepEqual(blocksOf(requestsOf(plain, null)), [
      '**Finding 1** (major, confirmed in the code)',
      'Recorded during the review:',
      'Null dereference.',
      'Finding 1 detail.',
      '**Request.** Recorded during the review: Guard the null once, before parse reads it.',
      marker,
    ]);
  });

  it('gives what the writer said of a finding that it cannot explain, and the recorded words', () => {
    const answered = { ...shortAnswer({ findings: [] }), findings: [{ id: 'RIPPLE-1', unexplained: true as const, reason: 'Its evidence names no line of the head.' }] };
    assert.deepEqual(blocksOf(requestsOf(run([decisions[0], decisions[1]]).fold(), answered)).slice(1, 5), [
      'deep-review cannot explain this from the code: Its evidence names no line of the head.',
      'Recorded during the review:',
      'Null dereference.',
      'Finding 1 detail.',
    ]);
  });

  it('gives a problem of more than one paragraph as paragraphs', () => {
    const blocks = blocksOf(requestsOf(run([decisions[0], decisions[1]]).fold(), shortAnswer({ findings: [{ ...shortFix, problem: 'The first paragraph.\n\nThe second paragraph.' }] })));
    assert.deepEqual(blocks.slice(1, 3), ['The first paragraph.', 'The second paragraph.']);
  });

  it('says that the pull request does not change the line, for a line of the context', () => {
    const context: PullRequestFile[] = [{ path: 'src/a.ts', status: 'modified', previousPath: null, patch: '@@ -1,6 +1,6 @@\n-old\n+new 1\n line 2\n line 3\n line 4\n line 5\n line 6' }];
    assert.equal(blocksOf(requestsOf(run([decisions[0], decisions[1]]).fold(), shortAnswer(), context))[1], 'This pull request does not change this line.');
  });

  it('gives the fixed words in Korean for a run in Korean', () => {
    const blocks = blocksOf(requestsOf(inKorean(requestsRun().fold()), shortAnswer({ findings: [wholeFix, shortAsk] })));
    assert.match(blocks[0]!, /^\*\*지적 사항 1: .*\*\* \(critical, 미확인\)$/);
    assert.equal(blocks[1], '이 수정은 적힌 규칙과 다릅니다. 엔지니어가 수락하거나 거부합니다.');
    assert.deepEqual(blocks.slice(3, 8).map((block) => /^\*\*[^*]+\*\*/.exec(block)![0]), ['**요청.**', '**적힌 규칙.**', '**선택.**', '**미확인.**', '**이 스레드를 닫는 조건:**']);
  });
});

describe('a finding with no line comment (R11)', () => {
  it('has its place as a link to the code, the note about its place, and the condition that completes it', () => {
    const body = requestsOf(run([decisions[0], decisions[1]]).fold(), shortAnswer(), []).body;
    assert.deepEqual(partOf(body, 'Findings with no line comment').split('\n\n'), [
      '**Finding 1: `parse()` reads a null value before its guard** (major, confirmed in the code)',
      `Code: [\`src/a.ts:4\`](https://github.com/octo/parse/blob/${head}/src/a.ts#L4).`,
      'This pull request does not change this file.',
      'An empty file makes `parse()` stop with an error.',
      '**Request.** Add one guard to `parse()` before the read.',
      '**This finding is complete when** `parse()` returns no error for an empty file.',
    ]);
  });

  it('says that GitHub gives no diff of its file, and that a finding with no place has none', () => {
    const noPatch = filesWith(null);
    includes(requestsOf(run([decisions[0], decisions[1]]).fold(), shortAnswer(), noPatch).body, 'GitHub shows no diff of this file.');
    includes(requestsOf(run().fold()).body, 'This finding has no place in the repository.');
  });
});

// R4, R7, R9 and R11: what the form says of a finding after a person's record before the post.
describe('a finding after a person answered, reviewed or judged it before the post', () => {
  const headingOf = (form: RequestsForm): string => form.body.split('\n')[0]!;
  const asked = () => run([askDecision('RIPPLE-1', false), decisions[1]]);
  const askedAnswer = shortAnswer({ findings: [askOfRipple] });

  it('is a request for a fix when the answer edits the code: the question, the option of the answer alone, that change, and a condition of code', () => {
    const form = requestsOf(asked().add('answer.recorded', answer('RIPPLE-1', 1)).fold(), askedAnswer);
    assert.equal(headingOf(form), '## deep-review: 1 major fix, no open question');
    assert.deepEqual(blocksOf(form), [
      '**Finding 1: The behavior for an empty input is not clear** (major, confirmed in the code)',
      'An engineer answered this question. The answer asks for a fix.',
      'The code gives 2 different results for an empty input.',
      '**Question.** What must `parse()` do with an empty input?',
      `**Option 2.** (recommended, chosen by an engineer, edits the code)\n${optionTexts[1]}`,
      '**Request.** Make the change of option 2: `parse()` returns an empty list.',
      '**Close this thread when** the branch has the change of option 2.',
      marker,
    ]);
    includes(partOf(form.body, 'To do'), '- Make the fix of finding 1 (major): The behavior for an empty input is not clear (comment on ');
    excludes(form.body, 'To answer');
  });

  it('has no text when the answer keeps the code, and the count lines count it', () => {
    const form = requestsOf(asked().add('answer.recorded', answer('RIPPLE-1', 0)).fold(), askedAnswer);
    assert.equal(headingOf(form), '## deep-review: no request');
    assert.deepEqual(form.comments, []);
    includes(form.body, 'It asks nothing about 2 of them (1 major, 1 minor).');
    excludes(form.body, 'The behavior for an empty input');
  });

  /** A run with a fix against a written rule of RIPPLE-1, with and without a choice that no decision settled. */
  const departed = (open: boolean) => requestsRun({ verdict: open ? plausible : { ...plausible, authorChoice: null } });
  const departedAnswer = shortAnswer({ findings: [wholeFix, shortAsk] });

  it('has the request and the condition of the writer when a person accepted the fix, with no open choice', () => {
    const form = requestsOf(departed(false).add('answer.recorded', answer('RIPPLE-1', 'accept')).fold(), departedAnswer);
    assert.equal(headingOf(form), '## deep-review: 1 critical fix, 1 open question');
    assert.deepEqual(blocksOf(form).slice(1), [
      'This fix goes against a written rule. An engineer accepted it.',
      'An empty file makes `parse()` stop with an error.',
      '**Request.** Add one guard to `parse()` before the read.',
      '**Rule.** Each caller must guard its input. This fix puts one guard in `parse()`.',
      '**Not confirmed.** Does an import job give an empty file to `parse()`?',
      '**Close this thread when** `parse()` returns no error for an empty file.',
      marker,
    ]);
    excludes(form.body, '--accept');
  });

  it('asks for the choice after the result of the review of the fix, when a person accepted the fix and a choice is open', () => {
    const form = requestsOf(departed(true).add('answer.recorded', answer('RIPPLE-1', 'accept')).fold(), departedAnswer);
    assert.equal(headingOf(form), '## deep-review: 1 open question, 1 choice to settle');
    const blocks = blocksOf(form);
    assert.equal(blocks[1], 'This fix goes against a written rule. An engineer accepted it. The author of the change must make the choice below before the fix.');
    assert.equal(blocks[5], '**Choice.** Give null or an error for an empty file.');
    assert.equal(blocks.at(-2), '**Close this thread when** `parse()` returns no error for an empty file.');
    includes(partOf(form.body, 'To do'), '- Make the choice of finding 1 (critical): ');
  });

  for (const open of [false, true]) {
    it(`asks for a fix that follows the rule when a person rejected the fix, ${open ? 'with' : 'without'} an open choice, with nothing of the writer about the rejected fix`, () => {
      const form = requestsOf(departed(open).add('answer.recorded', answer('RIPPLE-1', 'reject')).fold(), departedAnswer);
      const blocks = blocksOf(form);
      assert.equal(blocks[1], `An engineer rejected a fix that goes against a written rule. The fix must follow the rule.${open ? ' The author of the change must make the choice below before the fix.' : ''}`);
      assert.equal(blocks[3], '**Request.** Make a fix that follows this rule: Parse throws on a null input.');
      assert.equal(blocks.at(-2), '**Close this thread when** the branch has a fix that follows the rule.');
      excludes(blocks.join('\n'), 'Add one guard');
      excludes(blocks.join('\n'), '**Rule.**');
      assert.equal(blocks.some((block) => block.startsWith('**Choice.**')), open);
    });
  }

  it('is in the part of the findings with no line comment when a person brought it back, with the title of the writer for a left finding, the recorded words and no request', () => {
    const history = respondingPullRequest({}, [originDecisions[0]!, originDecisions[1]!]).add('origin.judged', { id: 'SWEEP-1', value: 'introduced', note: null });
    const form = requestsOf(history.fold(), { ...shortAnswer({ findings: [shortFix] }), findings: [], left: [{ id: 'SWEEP-1', title: 'A second copy of the helper.', why: 'It is outside the change.' }] });
    assert.deepEqual(partOf(form.body, 'Findings with no line comment').split('\n\n'), [
      '**Finding 2: A second copy of the helper** (minor, not examined)',
      'This finding needs a new review of the pull request.',
      'This finding has no place in the repository.',
      'Recorded during the review:',
      'Finding 2 detail.',
    ]);
    includes(partOf(form.body, 'To do'), '- Start a new review for finding 2 (minor): A second copy of the helper (below).');
    excludes(form.body, 'It is outside the change.');
  });

  it('is in that part with its recorded request when the origin of a person takes it from the setting that left it', () => {
    const existing = { ...originDecisions[0]!, origin: originOfValue('existing') };
    const history = respondingPullRequest({ major: 'follow-up' }, [existing, originDecisions[1]!]);
    assert.equal(headingOf(requestsOf(history.fold(), null)), '## deep-review: no request');
    const form = requestsOf(history.add('origin.judged', { id: 'RIPPLE-1', value: 'introduced', note: null }).fold(), { ...shortAnswer({ findings: [] }), findings: [], left: [{ id: 'RIPPLE-1', title: 'parse() reads the null before any guard.', why: 'It is older.' }] });
    assert.equal(headingOf(form), '## deep-review: 1 major fix, no open question');
    assert.deepEqual(form.comments, []);
    const part = partOf(form.body, 'Findings with no line comment');
    includes(part, '**Finding 1: parse() reads the null before any guard** (major, confirmed in the code)');
    includes(part, '**Request.** Recorded during the review: Guard the null once, before parse reads it.');
    excludes(part, 'It is older.');
    excludes(form.body, 'The setting `findings.existing.major`');
  });

  it('has no text when the origin of a person lets a setting leave it, and a count line names the setting', () => {
    const history = respondingPullRequest({ major: 'leave' }).add('origin.judged', { id: 'RIPPLE-1', value: 'existing', note: null });
    const form = requestsOf(history.fold());
    assert.equal(headingOf(form), '## deep-review: no request');
    assert.deepEqual(form.comments, []);
    includes(form.body, 'The setting `findings.existing.major` has the value `leave`. Thus the review does not ask about 1 finding.');
    excludes(form.body, '`parse()` reads a null value');
  });
});

describe('the comments of a run with more than one finding', () => {
  it('come in rank order, one for each finding that has the place line, each with its own marker', () => {
    const state: RunState = minorState([{ id: 'FIX-1', line: 5, decision: 'fix' }, { id: 'ASK-1', line: 6, decision: 'ask' }]);
    const form = requestsOf(state);
    const byLine = form.places.filter((place) => place.place === 'line').map((place) => place.finding);
    assert.deepEqual([...form.comments.map((comment) => comment.finding)].sort(), [...byLine].sort());
    assert.equal(form.comments.length, 3);
    for (const comment of form.comments) assert.equal(comment.body.split('\n').at(-1), `<!-- deep-review finding run-1 ${comment.finding} -->`);
  });
});

