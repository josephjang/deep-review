import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findingMarker } from '../../src/review/markers.ts';
import { maxPostedLength } from '../../src/review/pull-request-form.ts';
import { pullRequestWordTables, type PullRequestWords } from '../../src/review/pull-request-words.ts';
import { filesWith, korean, renderedOf, reranked, stepsOf, writerAnswer, type WrittenFinding } from '../helpers/pull-request-review.ts';
import { answer, askDecision, departure, originDecisions, respondingPullRequest, withMergedConfirmed } from '../helpers/review-history.ts';

const { en, ko } = pullRequestWordTables;
const id = 'RIPPLE-1';
const outside = filesWith('@@ -1,1 +1,1 @@\n-old\n+new');
const context = filesWith('@@ -2,4 +2,4 @@\n line 2\n line 3\n line 4\n-old 5\n+new 5');
const link = `[\`src/a.ts:4\`](https://github.com/octo/parse/blob/${'2'.repeat(40)}/src/a.ts#L4)`;
const choice = 'Should parse throw?';
const secret = 'ghp_abcdefghijklmnopqrstuvwxyz0123';

interface Example {
  major?: boolean;
  cases?: boolean;
  context?: boolean;
  reason?: 'writer' | 'verifier' | 'older' | 'unverified';
  choice?: boolean;
  departure?: 'open' | 'accept' | 'reject';
  question?: 'open' | 'edits' | 'keeps' | 'no option' | 'recorded';
  left?: boolean;
  noAction?: boolean;
  unexplained?: boolean;
}

interface ExpectedNeed {
  need: keyof PullRequestWords['needValues'];
  notice: keyof PullRequestWords['needSentences'];
  status: keyof PullRequestWords['statusValues'] | null;
  departureStatus?: 'accepted' | 'rejected';
  answeredOn?: boolean;
}

const examples: Record<string, Example & { expected: ExpectedNeed }> = {
  'a minor fix on an added line': { expected: { need: 'nothing', notice: 'fix', status: null } },
  'a minor fix on a context line': { context: true, expected: { need: 'nothing', notice: 'fix', status: null } },
  'a major fix with cases': { major: true, cases: true, expected: { need: 'nothing', notice: 'fix', status: null } },
  'a major fix without cases': { major: true, expected: { need: 'nothing', notice: 'fix', status: null } },
  'a reason from the writer': { reason: 'writer', expected: { need: 'nothing', notice: 'fix', status: null } },
  'a recorded reason': { reason: 'verifier', expected: { need: 'nothing', notice: 'fix', status: null } },
  'a verdict before the reason': { reason: 'older', expected: { need: 'nothing', notice: 'fix', status: null } },
  'an unverified finding': { reason: 'unverified', expected: { need: 'nothing', notice: 'fix', status: null } },
  'a choice to settle': { choice: true, expected: { need: 'choice', notice: 'choice', status: null } },
  'an open departure': { departure: 'open', expected: { need: 'accept-or-reject', notice: 'acceptOrReject', status: null } },
  'an accepted departure': { departure: 'accept', expected: { need: 'nothing', notice: 'accepted', status: null, answeredOn: true } },
  'a rejected departure': { departure: 'reject', expected: { need: 'nothing', notice: 'rejected', status: 'planned', answeredOn: true } },
  'an acceptance with a choice left': { departure: 'accept', choice: true, expected: { need: 'choice', notice: 'choice', status: null, departureStatus: 'accepted', answeredOn: true } },
  'a rejection with a choice left': { departure: 'reject', choice: true, expected: { need: 'choice', notice: 'choice', status: 'planned', departureStatus: 'rejected', answeredOn: true } },
  'an open question': { question: 'open', expected: { need: 'answer', notice: 'answer', status: null } },
  'an answer that edits': { question: 'edits', reason: 'writer', expected: { need: 'nothing', notice: 'answerEdits', status: 'planned', answeredOn: true } },
  'an answer that keeps the code': { question: 'keeps', expected: { need: 'nothing', notice: 'answerKeeps', status: 'left', answeredOn: true } },
  'an answer without an option': { question: 'no option', expected: { need: 'answer', notice: 'answer', status: null } },
  'a question without a restatement': { question: 'recorded', expected: { need: 'answer', notice: 'answer', status: null } },
  'an unexplained finding': { unexplained: true, expected: { need: 'nothing', notice: 'fix', status: null } },
  'a fix now left by a setting': { left: true, expected: { need: 'nothing', notice: 'setting', status: 'left' } },
  'a question now left by a setting': { left: true, question: 'open', expected: { need: 'nothing', notice: 'setting', status: 'left' } },
  'the same question without an action': { left: true, question: 'open', noAction: true, expected: { need: 'nothing', notice: 'setting', status: 'left' } },
};

const restated = {
  question: 'Is empty input valid?',
  options: [
    { number: 1, means: 'Keep the parser', cost: 'Callers must check', rule: 'Check each file' },
    { number: 2, means: 'Return nothing', cost: 'Errors are silent', rule: 'Allow empty files' },
  ],
  recommendation: 'Avoid breaking callers',
};

function fixture(example: Example, words: PullRequestWords) {
  const decision = { ...originDecisions[0], ...(example.question ? askDecision(id, false) : {}), departure: example.departure ? departure : null };
  const responding = respondingPullRequest({ major: 'leave', minor: 'leave' }, [decision, originDecisions[1]!]);
  // A PLAUSIBLE finding here has no CONFIRMED candidate, and a CONFIRMED one has no other, so neither is confirmed in part.
  const run = example.reason ? responding : withMergedConfirmed(responding);
  const history = reranked(words === ko ? korean(run) : run, (entry) => entry.id === id ? { ...entry, severity: example.major ? 'major' : 'minor' } : entry);
  if (example.left) history.add('origin.judged', { id, value: 'existing', note: null });
  if (example.departure && example.departure !== 'open') history.add('answer.recorded', answer(id, example.departure));
  if (example.question === 'edits' || example.question === 'keeps') history.add('answer.recorded', answer(id, example.question === 'keeps' ? 0 : 1));
  const state = history.fold();
  const review = state.review!;
  const candidate = review.candidates[id]!;
  const unverified = example.reason === 'unverified';
  const verdict = unverified ? null : {
    ...candidate.verdict!,
    verdict: example.reason ? 'PLAUSIBLE' as const : 'CONFIRMED' as const,
    unconfirmed: example.reason === 'writer' || example.reason === 'verifier' ? { kind: 'fact' as const, text: 'No test covers it' } : null,
    authorChoice: example.choice ? choice : null,
  };
  // The brief can carry an answer with no option. A normal question on the ledger only accepts an option.
  const answers = example.question === 'no option' ? [{ id, answer: { kind: 'accept' as const }, at: 't', appliedBy: null, note: null }] : review.answers;
  const changed = { ...state, review: { ...review, answers, candidates: { ...review.candidates, [id]: { ...candidate, verdict, unverified } } } };
  const title = words === ko ? '빈 파일을 읽습니다' : example.context ? 'Empty input (parser)' : 'Empty input in `parse`';
  const written: WrittenFinding = {
    id, title, unexplained: false, problem: 'Empty files crash.', checked: 'Traced the call.', diagram: null, kind: null,
    cases: example.cases ? [{ sentence: 'The call', lines: { side: 'head', path: 'src/a.ts', from: 3, to: 3 } }] : [],
    action: example.question ? example.noAction ? null : `Choose an option for ${secret}.` : 'Guard the input.',
    unconfirmed: example.reason === 'writer' ? 'No test exists.' : null,
    fix: example.question ? null : { text: 'Guard it once.', departure: example.departure ? 'The rule misses this case.' : null },
    ask: example.question && example.question !== 'recorded' ? restated : null,
  };
  const writer = { ...writerAnswer(), findings: example.unexplained ? [] : [written] };
  return { state: changed, writer, written, title, time: history.events.at(-1)!.recordedAt };
}

// Whole comments use the order and wording of E1 to E6. The block in E7 shares everything below the place except the command notice.
const recordNotice = 'These are the words that deep-review recorded. An answer and a fix by deep-review apply them.';
const commandNotice = 'deep-review does not read a reply to this comment yet. "What needs a person" in the body of this review says how to answer.';
const check = '<details><summary>How the verifier checked it</summary>\n\nTraced the call.\n\n</details>';
const fixRecord = [
  '- Approach: Guard the null once, before parse reads it.',
  '- Rejected: Catch the throw in each caller. Why: Leaves the null in parse.',
];
const departureRecord = [
  '- Rule: parse throws on a null input.',
  '- Source: docs/parse.md.',
  "- The decider's reason: Every caller passes the null on an empty input.",
];
const optionRecord = [
  '- Option 1: Keep accepting it. Cost: Callers that pass one now see the change. Rule: Parse rejects an empty input.',
  '- Option 2: Accept it and return an empty result. Cost: An empty input passes silently. Rule: Parse accepts an empty input.',
  '- Grounds: Nothing in the repository states which behavior is meant.',
];

function questionText(example: Example): string[] {
  if (example.left) return [];
  const recorded = example.question === 'recorded';
  const edits = example.question === 'edits';
  const keeps = example.question === 'keeps';
  const open = !edits && !keeps;
  return [
    recorded ? "**The question.** In the words of deep-review's decider: Should parse accept an empty input?" : '**The question.** Is empty input valid?',
    `**Option 1** (${open ? 'stands until an answer, ' : keeps ? 'chosen by a person, ' : ''}no edit of the code)\n` + (recorded
      ? "- In the words of deep-review's decider: Keep accepting it.\n- What it costs: Callers that pass one now see the change.\n- The rule from then on: Parse rejects an empty input."
      : '- What it means: Keep the parser.\n- What it costs: Callers must check.\n- The rule from then on: Check each file.'),
    `**Option 2** (recommended, ${edits ? 'chosen by a person, ' : ''}edits the code)\n` + (recorded
      ? "- In the words of deep-review's decider: Accept it and return an empty result.\n- What it costs: An empty input passes silently.\n- The rule from then on: Parse accepts an empty input."
      : '- What it means: Return nothing.\n- What it costs: Errors are silent.\n- The rule from then on: Allow empty files.'),
    ...(recorded ? [] : ['**Why deep-review recommends it.** Avoid breaking callers.']),
    ...(open ? [`Command: \`deep-review answer --run run-1 --finding 1 --option <k>\`. ${commandNotice}`] : []),
  ];
}

function expectedText(example: Example, time: string): string[] {
  const { question, unexplained, reason } = example;
  const summary = question ? 'The options and the grounds as deep-review recorded them' : unexplained ? 'The decision as deep-review recorded it' : 'The fix in full, and the decision as deep-review recorded it';
  const record = question ? [...(example.left ? ['- Question: Should parse accept an empty input?'] : []), ...optionRecord] : [
    ...fixRecord,
    ...(example.departure ? departureRecord : []),
    '- Grounds: Parse reads the null on an empty input, at lines 4 and 7.',
    ...(example.choice ? ['- Choice its verifier left to the author: Should parse throw? Settled as: not settled by deep-review'] : []),
  ];
  return [
    ...(unexplained ? [
      "In the words of deep-review's ranking: null dereference",
      "deep-review's writer did not explain this finding, so it is given in the other workers' own words: look at it yourself.",
      'In the words of the finder: Finding 1 detail',
    ] : ['**What goes wrong.** Empty files crash.']),
    ...(example.left ? [`After the writer wrote this review, a person recorded an origin, and a setting now leaves this finding: this review no longer asks the change to correct it. Origin a person recorded: \`existing\`. Recorded on: ${time}.`] : []),
    ...(question ? questionText(example) : [unexplained ? "**What deep-review would do.** In the words of deep-review's decider: Guard the null once, before parse reads it." : '**What deep-review would do.** Guard the input.']),
    ...(example.departure ? ['**Against a written rule.** The rule misses this case.'] : []),
    ...(example.departure === 'open' ? [`Command to accept: \`deep-review answer --run run-1 --finding 1 --accept\`. Command to reject: \`deep-review answer --run run-1 --finding 1 --reject\`. ${commandNotice}`] : []),
    `<details><summary>${summary}</summary>`,
    recordNotice,
    ...(question || unexplained ? [] : ['**The fix.** Guard it once.']),
    "In the words of deep-review's decider:\n" + record.join('\n'),
    '</details>',
    reason === 'unverified' ? 'Verdict: PLAUSIBLE, unverified. No verifier examined it, since its verifier failed twice.' :
      `Verdict: ${reason ? 'PLAUSIBLE' : 'CONFIRMED'}. Checked by: tracing the code.` + (reason === 'older' ? ' This verdict was recorded before verifiers gave their reason on its own; the report of the run holds its evidence.' : ''),
    ...(reason === 'writer' || reason === 'verifier' ? ['<details><summary>Why it is not CONFIRMED: a fact not settled</summary>', reason === 'writer' ? 'No test exists.' : 'In the words of its verifier: No test covers it.', '</details>'] : []),
    ...(example.major ? [check] : []),
    ...(example.cases ? [`Referenced code:\n- [\`src/a.ts:3\`](https://github.com/octo/parse/blob/${'2'.repeat(40)}/src/a.ts#L3) The call.`] : []),
  ];
}


function secondLine(expected: ExpectedNeed, words: PullRequestWords, time: string): string {
  const { need, notice, status, departureStatus, answeredOn } = expected;
  return [
    `${words.needLabel}: ${words.needValues[need]}. ${words.needSentences[notice]}`,
    ...(departureStatus ? [`${words.departureStatusLabel}: ${words.departureStatus[departureStatus]}.`] : []),
    ...(answeredOn ? [`${words.answeredOnLabel}: ${time}.`] : []),
    ...(status ? [`${words.currentStatusLabel}: ${words.statusValues[status]}.`] : []),
  ].join(' ');
}

describe('a finding on a line and in full outside the diff', () => {
  for (const [name, example] of Object.entries(examples)) {
    for (const words of [en, ko]) {
      it(`${words === en ? 'en' : 'ko'} renders ${name}`, () => {
        const { state, writer, written, title, time } = fixture(example, words);
        const files = example.context ? context : filesWith();
        const form = renderedOf(state, writer, files);
        const comment = form.comments[0]!.body;
        const body = renderedOf(state, writer, outside).body;
        const decision = example.question ? 'ask' : example.departure ? 'fix-against-rule' : 'fix';
        const marks = example.reason === 'unverified' ? `, PLAUSIBLE, ${words.unverifiedMark}` : example.reason ? ', PLAUSIBLE' : '';
        const first = `${words.findingLabel} 1 (${example.major ? 'major' : 'minor'}, ${words.decisionValues[decision]}${marks})${example.unexplained ? '' : ': ' + title}`;
        const need = secondLine(example.expected, words, time);
        const note = `${words.lineLabel}: ${words.lineNotes['line-not-changed']}.`;
        const place = `${words.codeLabel}: ${link}. ${note}`;
        const start = [`**${first}**`, need, ...(example.context ? [note] : [])];
        const heading = ['<a id="finding-1"></a>', `#### ${first}`, need, place];
        assert.deepEqual(comment.split('\n\n').slice(0, start.length), start);
        assert.ok(body.includes(heading.join('\n\n')), heading.join('\n'));
        assert.ok(!comment.includes(link));
        const block = body.slice(body.indexOf(heading[0]!)).split('\n### ')[0]!;
        const verdict = example.reason === 'unverified' ? `${words.verdictLabel}: PLAUSIBLE, ${words.unverifiedMark}. ${words.unconfirmedUnverified}` :
          `${words.verdictLabel}: ${example.reason ? 'PLAUSIBLE' : 'CONFIRMED'}. ${words.checkedByLabel}: ${words.basisValues.traced}.` + (example.reason === 'older' ? ' ' + words.unconfirmedBefore : '');
        for (const text of [comment, block]) {
          assert.ok(text.split('\n\n').includes(verdict), verdict);
          if (example.unexplained) assert.ok(text.indexOf(need) < text.indexOf(words.recorded.ranking));
          if (example.departure && example.departure !== 'open') assert.doesNotMatch(text, /--accept|--reject/);
          if (example.left) assert.doesNotMatch(text, /Choose an option|--option|redacted/);
        }
        const open = example.departure === 'open' || (example.question && !example.left && !['edits', 'keeps'].includes(example.question));
        assert.equal(comment.includes(words.commentAnswerNotice), Boolean(open));
        assert.equal(block.includes(words.blockAnswerNotice), Boolean(open));
        assert.equal(form.secrets, example.question && !example.left ? 1 : 0);
        if (words === en) {
          const parts = expectedText(example, time);
          assert.equal(comment, [...start, ...parts, '<sub>Finding: `RIPPLE-1`. Run: `run-1`.</sub>', `<!-- ${findingMarker('run-1', id)} -->`].join('\n\n'));
          assert.ok(body.includes([...heading, ...parts].join('\n\n').replace(commandNotice, en.blockAnswerNotice)));
        } else {
          assert.doesNotMatch(first, /심각도:|결정:|판정:/);
          for (const line of [place, verdict]) assert.ok(line.split(': ').length <= 3);
          if (example.question === 'open' && !example.left) {
            assert.ok(comment.includes('- 비용: Callers must check.'));
            assert.ok(comment.includes('비용: Callers that pass one now see the change.'));
          }
        }
        if (example.choice && example.departure) {
          written.problem = 'x'.repeat(maxPostedLength);
          const shortest = renderedOf(state, writer, files).comments[0]!.body;
          assert.deepEqual(shortest.split('\n\n').slice(0, 3), [`**${first.split(': ')[0]!}**`, need, verdict]);
          assert.doesNotMatch(shortest, /--accept|--reject/);
          assert.ok(shortest.includes(choice));
        }
      });
    }
  }
});

it('keeps a fence in the writer\'s reason from hiding the end of the fold', () => {
  const { state, writer, written } = fixture({ reason: 'writer' }, en);
  written.unconfirmed = '~~~ts\nmissing case\n~~~';
  const expected = '<summary>Why it is not CONFIRMED: a fact not settled</summary>\n\n\\~~~ts missing case ~~~.\n\n</details>';
  assert.ok(renderedOf(state, writer).comments[0]!.body.includes(expected));
  assert.ok(renderedOf(state, writer, outside).body.includes(expected));
});

it('keeps four complete cards and joins line breaks in list items', () => {
  const { state, writer, written } = fixture({ question: 'open' }, en);
  const ask = state.review!.decisions!.find((entry) => entry.id === id)!;
  assert.equal(ask.decision, 'ask');
  const options = Array.from({ length: 4 }, (_, i) => ({
    number: i + 1,
    means: `Meaning ${String(i)}`.padEnd(399, 'm') + '.',
    cost: `Cost ${String(i)}`.padEnd(399, 'c') + '.',
    rule: `Rule ${String(i)}`.padEnd(399, 'r') + '.',
  }));
  written.ask = { ...restated, options };
  const expanded = { ...ask, ask: { ...ask.ask, options: [...ask.ask.options, ...ask.ask.options] } };
  const changed = { ...state, review: { ...state.review!, decisions: [expanded, ...state.review!.decisions!.slice(1)] } };
  const render = (): string => renderedOf(changed, writer).comments[0]!.body;
  const text = render();
  for (const option of options) assert.ok(text.includes(`- What it means: ${option.means}\n- What it costs: ${option.cost}\n- The rule from then on: ${option.rule}`));
  options[0]!.means = 'One line\n- a new list?';
  assert.ok(render().includes('- What it means: One line - a new list?\n- What it costs:'));
});

it('keeps only general answer instructions at the floor and omits the secrets of the question action', () => {
  const { state, writer } = fixture({ question: 'open' }, en);
  const floor = renderedOf(state, { ...writer, summary: 's'.repeat(maxPostedLength) });
  assert.equal(stepsOf(floor).at(-1), 'floor');
  assert.ok(floor.body.includes(en.bodyAnswerNotices['to-come']));
  assert.doesNotMatch(floor.body, /Choose an option|Question: Finding/);
  assert.equal(floor.secrets, 0);
});

it('fits the shortest comment even when every writer text on a context line exceeds the limit', () => {
  const { state, writer, written } = fixture({ context: true, major: true, reason: 'writer' }, en);
  const long = 'x'.repeat(maxPostedLength);
  Object.assign(written, { title: long, action: long, problem: long, checked: long, unconfirmed: long, fix: { text: long, departure: null } });
  const comment = renderedOf(state, writer, context).comments[0]!.body;
  assert.ok(comment.length < maxPostedLength);
  assert.deepEqual(comment.split('\n\n').slice(0, 4), ['**Finding 1 (major, fix, PLAUSIBLE)**', `Needs from a person: nothing. ${en.needSentences.fix}`, 'Its line: not changed by this pull request.', 'Verdict: PLAUSIBLE. Checked by: tracing the code.']);
  assert.ok(comment.includes('deep-review report --run run-1 --finding 1'));
  assert.ok(!comment.includes(long));
});
