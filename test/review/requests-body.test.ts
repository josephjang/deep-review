import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RunState } from '../../src/checkpoint/fold.ts';
import { approvalOf, type ApprovalOutcome } from '../../src/review/approval.ts';
import type { RequestsForm } from '../../src/review/requests-form.ts';
import { requestsWordTables } from '../../src/review/requests-words.ts';
import { minorValues, type MinorValue } from '../../src/review/vocabulary.ts';
import { mergedRun, withVerdicts, type CandidateVerdict } from '../helpers/merged-verdicts.ts';
import { inKorean, minorState, recording } from '../helpers/minor-form.ts';
import { filesWith, pullRequestRun as run } from '../helpers/pull-request-review.ts';
import { assessorAnswers, assessorFails, answer, askDecision, decisions, departure, leftExisting, lowRisk, originDecisions, originOfValue, respondingPullRequest, worstCaseLimitsPullRequest } from '../helpers/review-history.ts';
import { excludes, head, includes, intended, partOf, plausible, requestsOf, requestsRun, shortAnswer, shortAsk, shortFix } from '../helpers/requests-form.ts';

// R3 to R10 and R12: the body of a review in the form `requests`.

const link = (path: string, line: number | null = null): string => `[\`${path}${line === null ? '' : `:${String(line)}`}\`](https://github.com/octo/parse/blob/${head}/${path}${line === null ? '' : `#L${String(line)}`})`;

/** The heading of a body and its count lines, each paragraph an entry. */
const topOf = (form: RequestsForm): string[] => {
  const blocks = form.body.split('\n\n');
  return blocks.slice(0, blocks.findIndex((block) => block.startsWith('**')));
};
/** The items of a list, or of the first list of a text. */
const itemsOf = (text: string): string[] => text.split('\n').filter((line) => line.startsWith('- '));
/** The bold headings of the parts of a body, and the title of its fold, in order. */
const partsOf = (body: string): string[] => body.split('\n\n').flatMap((block) => /^\*\*([^*]+)\*\*(?=$| [^(])/.exec(block)?.[1] ?? /^<details><summary>([^<]+)/.exec(block)?.[1] ?? []).filter((part) => part === 'What this review understands of the change.' || !/\.$|^This finding/.test(part));

/** The short texts of each finding of `requestsRun`, with what the change accepts of SWEEP-2. */
const fullAnswer = (change: Parameters<typeof shortAnswer>[0] = {}) => shortAnswer({
  look: [{ path: 'src/a.ts', name: 'parse', condition: 'public-interface', text: 'A caller of this function gets null for an empty file.' }],
  risk: ['Does code outside this repository call `parse()`?'],
  findings: [{ ...shortFix, unconfirmed: 'Does an import job give an empty file to `parse()`?', fix: { ...shortFix.fix!, choice: 'Give null or an error for an empty file.' } }, shortAsk],
  accepted: [{ id: 'SWEEP-2', text: 'A caller gets null for an empty file. The commit message states this result.' }],
  ...change,
});

describe('the parts of the body (R3)', () => {
  it('come in one order, with the last lines at the end', () => {
    const state = recording(requestsRun().fold(), { fix: 'individual', ask: 'listed' });
    const body = requestsOf(state, fullAnswer(), filesWith(), {}, { fix: 'individual', ask: 'listed' }).body;
    assert.deepEqual(partsOf(body), ['What this review understands of the change.', 'To do', 'Where an engineer must look', 'What this review did not examine', 'Minor findings: 1']);
    assert.deepEqual(body.split('\n').slice(-3), ['Run `run-1`. Commits: 11111111..22222222. deep-review 0.0.0+dev.', '', '<!-- deep-review publication run-1 1 -->']);
    const withBody = requestsOf(state, fullAnswer(), [], {}, { fix: 'individual', ask: 'listed' }).body;
    assert.deepEqual(partsOf(withBody).slice(-2), ['Findings with no line comment', 'Minor findings: 1']);
  });

  it('are absent with their headings when they have no content', () => {
    const state = run([{ ...decisions[1]!, id: 'RIPPLE-1' }, decisions[1]]).fold();
    const body = requestsOf(state, null).body;
    assert.deepEqual(partsOf(body), ['Where an engineer must look', 'What this review did not examine']);
  });

  it('name no command of the report, no table, no anchor and no link into the body', () => {
    for (const state of [requestsRun().fold(), run().fold()]) {
      const form = requestsOf(state, fullAnswer());
      for (const text of [form.body, ...form.comments.map((comment) => comment.body)]) {
        excludes(text, 'deep-review report');
        excludes(text, '<a id=');
        excludes(text, '](#');
        excludes(text, '\n| ');
      }
    }
  });
});

// Each kind of request of R4: the conclusion of the heading and the count lines, in the 2 languages.
describe('the conclusion and the count lines (R4)', () => {
  const plain = { ...decisions[0] };
  const choice = (state: RunState): RunState => {
    const candidate = state.review!.candidates['RIPPLE-1']!;
    return { ...state, review: { ...state.review!, candidates: { ...state.review!.candidates, 'RIPPLE-1': { ...candidate, verdict: { ...candidate.verdict!, authorChoice: plausible.authorChoice } } } } };
  };
  const cases: readonly { readonly name: string; readonly state: () => RunState; readonly en: readonly string[]; readonly ko: readonly string[] }[] = [
    {
      name: 'a fix, with no question',
      state: () => run([plain, decisions[1]]).fold(),
      en: ['## deep-review: 1 major fix, no open question', 'deep-review has 2 findings for this change. It asks for a fix of 1 of them. It asks nothing about 1 of them.'],
      ko: ['## deep-review: major 수정 1건, 미답변 질문 없음', 'deep-review는 이 변경에서 지적 사항 2건을 찾았습니다. 그중 1건에 수정을 요청합니다. 그중 1건에는 아무것도 요청하지 않습니다.'],
    },
    {
      name: 'a question alone',
      state: () => run([{ ...decisions[1]!, id: 'RIPPLE-1' }, askDecision('SWEEP-1', false)]).fold(),
      en: ['## deep-review: 1 open question', 'deep-review has 2 findings for this change. It asks a question about 1 of them. It asks nothing about 1 of them. No critical or major finding needs a fix or an answer.'],
      ko: ['## deep-review: 미답변 질문 1건', 'deep-review는 이 변경에서 지적 사항 2건을 찾았습니다. 그중 1건은 질문입니다. 그중 1건에는 아무것도 요청하지 않습니다. critical이나 major 지적 사항 가운데 수정이나 답변이 필요한 것은 없습니다.'],
    },
    {
      name: 'a fix against a written rule and a question',
      state: () => run([{ ...plain, departure }, askDecision('SWEEP-1', false)]).fold(),
      en: ['## deep-review: 1 open question, 1 fix to accept or reject', 'deep-review has 2 findings for this change. It asks for a fix of 1 of them. It asks a question about 1 of them.'],
      ko: ['## deep-review: 미답변 질문 1건, 수락하거나 거부할 수정 1건', 'deep-review는 이 변경에서 지적 사항 2건을 찾았습니다. 그중 1건에 수정을 요청합니다. 그중 1건은 질문입니다.'],
    },
    {
      name: 'a fix with a choice that no decision settled',
      state: () => choice(run([plain, decisions[1]]).fold()),
      en: ['## deep-review: no open question, 1 choice to settle', 'deep-review has 2 findings for this change. It asks for a fix of 1 of them. It asks nothing about 1 of them.'],
      ko: ['## deep-review: 미답변 질문 없음, 정할 선택 1건', 'deep-review는 이 변경에서 지적 사항 2건을 찾았습니다. 그중 1건에 수정을 요청합니다. 그중 1건에는 아무것도 요청하지 않습니다.'],
    },
    {
      name: 'a finding that needs a new review',
      state: () => respondingPullRequest({}, [originDecisions[0]!, originDecisions[1]!]).add('origin.judged', { id: 'SWEEP-1', value: 'introduced', note: null }).fold(),
      en: ['## deep-review: 1 major fix, no open question, new review necessary', 'deep-review has 2 findings for this change. It asks for a fix of 1 of them. A new review is necessary for 1 of them.'],
      ko: ['## deep-review: major 수정 1건, 미답변 질문 없음, 새 리뷰 필요', 'deep-review는 이 변경에서 지적 사항 2건을 찾았습니다. 그중 1건에 수정을 요청합니다. 그중 1건은 새 리뷰가 필요합니다.'],
    },
    {
      name: 'no request',
      state: () => run([{ ...decisions[1]!, id: 'RIPPLE-1' }, decisions[1]]).fold(),
      en: ['## deep-review: no request', 'deep-review has 2 findings for this change. It asks nothing about 2 of them. No critical or major finding needs a fix or an answer.'],
      ko: ['## deep-review: 요청 없음', 'deep-review는 이 변경에서 지적 사항 2건을 찾았습니다. 그중 2건에는 아무것도 요청하지 않습니다. critical이나 major 지적 사항 가운데 수정이나 답변이 필요한 것은 없습니다.'],
    },
    {
      name: 'the fixes of each severity',
      state: () => {
        const state = minorState([{ id: 'MAJOR-1', line: 5, decision: 'fix', severity: 'major' }, { id: 'MINOR-1', line: 6, decision: 'fix' }], 'leave');
        return { ...state, review: { ...state.review!, ranking: state.review!.ranking!.map((finding) => (finding.id === 'RIPPLE-1' ? { ...finding, severity: 'critical' as const } : finding)) } };
      },
      en: ['## deep-review: 1 critical fix, 1 major fix, 1 minor fix, no open question', 'deep-review has 4 findings for this change. It asks for a fix of 3 of them. It asks nothing about 1 of them.'],
      ko: ['## deep-review: critical 수정 1건, major 수정 1건, minor 수정 1건, 미답변 질문 없음', 'deep-review는 이 변경에서 지적 사항 4건을 찾았습니다. 그중 3건에 수정을 요청합니다. 그중 1건에는 아무것도 요청하지 않습니다.'],
    },
  ];
  for (const { name, state, en, ko } of cases) {
    it(`give ${name}`, () => {
      assert.deepEqual(topOf(requestsOf(state(), null)), en);
      assert.deepEqual(topOf(requestsOf(inKorean(state()), null)), ko);
    });
  }

  it('say that the change has no finding, with no count', () => {
    const state = run([{ ...decisions[1]!, id: 'RIPPLE-1' }, decisions[1]]).fold();
    const none = { ...state, review: { ...state.review!, ranking: [], decisions: [] } };
    assert.deepEqual(topOf(requestsOf(none, null)), ['## deep-review: no request', 'deep-review has no finding for this change. No critical or major finding needs a fix or an answer.']);
  });

  it('do not say that no major finding needs something when the fix of a minor finding also removes one', () => {
    const removed = { ...originDecisions[1]!, id: 'RIPPLE-1', leave: { reason: 'superseded', supersededBy: 'SWEEP-1' } };
    const fix = { ...originDecisions[0]!, id: 'SWEEP-1' };
    const [, counts] = topOf(requestsOf(respondingPullRequest({}, [removed, fix]).fold(), null));
    assert.equal(counts, 'deep-review has 2 findings for this change. It asks for a fix of 1 of them. It asks nothing about 1 of them.');
  });

  it('name each setting that left findings, with their count', () => {
    const existing = { ...originDecisions[0]!, origin: originOfValue('existing') };
    const history = respondingPullRequest({ major: 'leave', minor: 'follow-up' }, [existing, { ...existing, id: 'SWEEP-1' }]);
    assert.deepEqual(topOf(requestsOf(history.fold(), null)).slice(2), [
      'The setting `findings.existing.major` has the value `leave`. Thus the review does not ask about 1 finding.',
      'The setting `findings.existing.minor` has the value `follow-up`. Thus the review does not ask about 1 finding.',
    ]);
  });
});

describe('the minor findings by their settings (R4, R7, R12)', () => {
  /** 2 fixes on the diff and one that is not confirmed, and a question with no line. */
  const state = minorState([{ id: 'FIX-1', line: 5, decision: 'fix' }, { id: 'FIX-2', line: 6, decision: 'fix', verdict: 'PLAUSIBLE' }]);
  const formWith = (fix: MinorValue, ask: MinorValue, files = filesWith()): RequestsForm => requestsOf(recording(state, { fix, ask }), shortAnswer(), files, {}, { fix, ask });
  /** The last line of "To do", which gives the minor fixes. */
  const lineOf = (form: RequestsForm): string => itemsOf(partOf(form.body, 'To do')).at(-1)!;

  it('gives the minor fixes in one line of "To do", with where their texts are', () => {
    assert.equal(lineOf(formWith('individual', 'individual')), '- Make the 3 minor fixes. Each has a comment on its line.');
    assert.equal(lineOf(formWith('listed', 'individual')), '- Make the 3 minor fixes. The list at the end of this review has them.');
    assert.equal(lineOf(formWith('individual', 'individual', [])), '- Make the 3 minor fixes. The part "Findings with no line comment" has them.');
    assert.equal(lineOf(formWith('counted', 'individual')), '- Make the 3 minor fixes. List at the end: 1. No text in this review: 2.');
  });

  it('gives a line of counted for each setting that has it, by what the findings ask, and no line of such a question in "To do"', () => {
    const counted = formWith('counted', 'counted');
    assert.equal(topOf(counted)[0], '## deep-review: 3 minor fixes, 1 open question');
    assert.deepEqual(topOf(counted).slice(2), [
      'The setting `publish.minor.fix` has the value `counted`. Thus this review gives no text of 2 minor fixes.',
      'The setting `publish.minor.ask` has the value `counted`. Thus this review gives no text of 1 minor question.',
    ]);
    assert.deepEqual(itemsOf(partOf(counted.body, 'To do')), ['- Make the 3 minor fixes. List at the end: 1. No text in this review: 2.']);
    const listed = formWith('listed', 'listed');
    assert.equal(topOf(listed).length, 2);
    assert.equal(itemsOf(partOf(listed.body, 'To do'))[0], '- Answer this question:');
  });

  it('counts a question answered with an edit by the setting of the questions, as a fix', () => {
    const decided = state.review!;
    const answered = { ...recording(state, { fix: 'individual', ask: 'counted' }) };
    const history = run([decisions[0], askDecision('SWEEP-1', false)]).add('answer.recorded', answer('SWEEP-1', 1)).fold();
    const form = requestsOf({ ...answered, review: { ...answered.review!, answers: history.review!.answers, decisions: decided.decisions } }, shortAnswer(), filesWith(), {}, { fix: 'individual', ask: 'counted' });
    assert.deepEqual(topOf(form).slice(2), ['The setting `publish.minor.ask` has the value `counted`. Thus this review gives no text of 1 minor fix.']);
    assert.equal(topOf(form)[0], '## deep-review: 4 minor fixes, no open question');
  });

  it('holds each minor finding with the value listed in one fold, in the form of a line comment, and has no fold with individual', () => {
    for (const ask of minorValues) {
      const body = formWith('individual', ask).body;
      assert.equal(body.includes('<details>'), ask === 'listed', ask);
    }
    const body = formWith('listed', 'individual').body;
    const fold = body.slice(body.indexOf('<details>'), body.indexOf('</details>'));
    includes(fold, '<details><summary>Minor findings: 3</summary>');
    includes(fold, `**Finding 2: \`parse()\` reads a null value before its guard** (minor, confirmed in the code)\n\nCode: ${link('src/a.ts', 4)}.\n\nAn empty file makes`);
    includes(fold, '**Request.** Add one guard to `parse()` before the read.');
    includes(fold, '**This finding is complete when** `parse()` returns no error for an empty file.');
    excludes(fold, 'Close this thread');
  });
});

describe('the change (R6)', () => {
  const blockOf = (answer: Parameters<typeof requestsOf>[1]): string => {
    const { body } = requestsOf(requestsRun().fold(), answer);
    const start = body.indexOf('**What this review understands');
    return start === -1 ? '' : body.slice(start, body.indexOf('\n\n**To do**'));
  };
  const core = { title: 'Accept an empty input', what: 'w', why: null, whyFrom: [], diagram: null };

  it('gives the short text of the writer', () => assert.equal(blockOf(fullAnswer()), '**What this review understands of the change.** The change removes a guard from `parse()`.'));
  it('gives the title of the core of the writer when the short text is absent', () => assert.equal(blockOf({ ...fullAnswer({ change: null }), core: core as never }), '**What this review understands of the change.** Accept an empty input.'));
  it('gives the recorded words of the run below their label when the writer gave no core', () => {
    assert.equal(blockOf(null), '**What this review understands of the change.**\n\nRecorded during the review:\n\nParse an empty input.\n\nThe parser returns no value for an empty input, where it threw before. Its callers check for that.\n\nAn empty file is a valid input, as the commit says.');
  });
});

describe('"To do" (R7)', () => {
  /** A state with one request of each kind: a question, a fix against a rule, a choice, a finding that a person brought back, a critical fix, a major fix and a minor one. */
  const everyKind = (): RunState => {
    const base = requestsRun({ decided: [{ ...originDecisions[0]!, departure }, { ...originDecisions[1]!, id: 'SWEEP-1' }, { ...originDecisions[0]!, id: 'SWEEP-2' }], severity: { 'RIPPLE-1': 'major' }, verdict: { authorChoice: null } })
      .add('origin.judged', { id: 'SWEEP-1', value: 'introduced', note: null }).fold();
    const review = base.review!;
    const candidate = review.candidates['RIPPLE-1']!;
    const fix = { ...review.decisions!.find((decision) => decision.id === 'RIPPLE-1')!, departure: null };
    const more = [['ASK-1', 'major', 5, 'the first request'], ['CHOICE-1', 'major', 6, 'the third request'], ['CRIT-1', 'critical', 2, 'the fifth request'], ['MINOR-1', 'minor', 3, 'the last request']] as const;
    return {
      ...base,
      review: {
        ...review,
        candidates: { ...review.candidates, ...Object.fromEntries(more.map(([id, , line, summary]) => [id, { ...candidate, id, line, rawLine: line, summary, verdict: { ...candidate.verdict!, authorChoice: id === 'CHOICE-1' ? plausible.authorChoice : null } }])) },
        ranking: [...review.ranking!, ...more.map(([id, severity, , summary]) => ({ id, members: [], severity, summary, reason: 'r' }))],
        decisions: [...review.decisions!, ...more.map(([id]) => (id === 'ASK-1' ? { ...fix, ...askDecision(id, false), settled: [] } : { ...fix, id }))],
      } as RunState['review'],
    };
  };
  const everyLine: Parameters<typeof requestsOf>[2] = [{ path: 'src/a.ts', status: 'modified', previousPath: null, patch: '@@ -1,6 +1,6 @@\n-old\n+new 1\n line 2\n line 3\n line 4\n line 5\n line 6' }];

  it('gives the requests of each kind below one line, in the order of R7, with each phrase one time', () => {
    const form = requestsOf(everyKind(), null, everyLine);
    const [items, ...rest] = partOf(form.body, 'To do').split('\n\n');
    assert.deepEqual(items!.split('\n').map((item) => item.replace(/Finding \d+/, 'Finding').replace(/\(\[`src\/a\.ts:\d+`\]\(https:[^)]*\)\)$/, '(line)')), [
      '- Answer this question:',
      '  - Finding (major): Recorded during the review: The first request (line)',
      '- Accept or reject this fix:',
      '  - Finding (major): Recorded during the review: Null dereference (line)',
      '- Make this choice:',
      '  - Finding (major): Recorded during the review: The third request (line)',
      '- Start a new review for this finding:',
      '  - Finding (minor): Recorded during the review: Extract the helper (below)',
      '- Make these fixes:',
      '  - Finding (critical): Recorded during the review: The fifth request (line)',
      '  - Finding (major): Recorded during the review: An empty input gives null (below)',
      '- Make the 1 minor fix. It has a comment on its line.',
    ]);
    assert.deepEqual(rest, []);
  });

  it('gives the line of a kind in Korean, with the severity in English', () => {
    const items = partOf(requestsOf(inKorean(everyKind()), null, everyLine).body, requestsWordTables.ko.requestsHeading).split('\n');
    assert.deepEqual(items.filter((item) => item.startsWith('- ')), ['- 다음 질문에 답변합니다.', '- 다음 수정을 수락하거나 거부합니다.', '- 다음 선택을 정합니다.', '- 다음 지적 사항 때문에 새 리뷰를 실행합니다.', '- 다음 문제를 수정합니다.', '- minor 수정 1건을 반영합니다. 각각 해당 줄에 코멘트가 있습니다.']);
    assert.match(items.find((item) => item.startsWith('  - '))!, /^ {2}- 지적 사항 \d+\(major\): /);
  });

  it('tells the reader to run no command, before and after the start of a fix pass', () => {
    for (const fixPass of ['to-come', 'continued'] as const) {
      const form = requestsOf(everyKind(), fullAnswer(), everyLine, { fixPass });
      for (const text of [form.body, ...form.comments.map((comment) => comment.body)]) for (const command of ['deep-review review', 'deep-review answer', '--fix', '--option', '--accept', '--reject']) excludes(text, command);
    }
  });

  it('claims no result of a fix pass that the run continued into', () => {
    const started = 'deep-review started to make the fixes in the clone of the person who ran the review. This review does not say which fixes are complete. A fix reaches this branch when that person pushes it.';
    const body = requestsOf(requestsRun().fold(), fullAnswer(), filesWith(), { fixPass: 'continued' }).body;
    includes(body, started);
    includes(body, '- This review has no result of a check of the repository, such as a test or a build.');
    excludes(body, 'deep-review ran no check');
    excludes(requestsOf(requestsRun().fold(), fullAnswer()).body, started);
  });
});

describe('"Where an engineer must look" (R8, R9)', () => {
  it('gives the grade and the worst case in English in a Korean review, as the severity', () => {
    const [grade] = partOf(requestsOf(inKorean(requestsRun().fold()), null).body, requestsWordTables.ko.looksHeading).split('\n\n');
    assert.equal(grade, '변경의 위험 등급: medium. 확인하지 못한 사실이 1건 있어서 최악의 경우는 high입니다.');
  });

  const lookOf = (state: RunState, answer: Parameters<typeof requestsOf>[1] = fullAnswer({ look: null, accepted: [] })): string[] => partOf(requestsOf(state, answer).body, 'Where an engineer must look').split('\n\n');
  const assessed = (change: Record<string, unknown>) => requestsRun({ assess: assessorAnswers(change) });

  it('gives the grade in its 5 cases', () => {
    assert.equal(lookOf(assessed({ grade: 'medium', worstCase: 'medium', unconfirmed: [] }).fold())[0], 'Risk grade of the change: medium.');
    assert.equal(lookOf(requestsRun().fold())[0], 'Risk grade of the change: medium. The worst case is high, because deep-review did not confirm 1 fact.');
    assert.equal(lookOf(requestsRun().add('risk.graded', { grade: 'low', note: null }).fold())[0], 'Risk grade of the change: low. An engineer recorded this grade. The grade of deep-review is medium.');
    assert.equal(lookOf(requestsRun({ assess: assessorFails }).add('risk.graded', { grade: 'high', note: null }).fold())[0], 'Risk grade of the change: high. An engineer recorded this grade. deep-review did not grade the risk.');
    assert.equal(lookOf(requestsRun({ assess: assessorFails }).fold())[0], 'deep-review did not grade the risk of this change.');
    assert.equal(lookOf(run().fold())[0], 'deep-review did not grade the risk of this change.', 'a run before the grade');
  });

  it('gives at most 3 items of the writer, each a file with a name from its code, then the line of each finding of the exception', () => {
    const look = [
      { path: 'src/a.ts', name: 'parse', condition: 'public-interface', text: 'A caller of this function gets null for an empty file.' },
      { path: 'src/b.ts', name: null, condition: null, text: 'The import stops with an error.' },
      { path: 'src/c.ts', name: null, condition: null, text: 'The report has no line for the file.' },
    ] as const;
    assert.deepEqual(itemsOf(lookOf(requestsRun().fold(), fullAnswer({ look: [...look] }))[1]!), [
      `- ${link('src/a.ts')}, \`parse\`: A caller of this function gets null for an empty file.`,
      `- ${link('src/b.ts')}: The import stops with an error.`,
      `- ${link('src/c.ts')}: The report has no line for the file.`,
      '- deep-review asks for no fix of finding 2 (major), because the change says that it accepts this result. A caller gets null for an empty file. The commit message states this result.',
    ]);
  });

  it('gives the name of each condition that is true when the writer gave no item', () => {
    const both = assessed({ wideEffect: { holds: true, what: 'Each import calls it.', files: ['src/a.ts'] } }).fold();
    assert.deepEqual(itemsOf(lookOf(both)[1]!).slice(0, 2), ['- The change alters a public interface.', '- The change has an effect on many files.']);
  });

  it('gives the name of a condition that is true when the items of the writer name another place and nothing says why', () => {
    const answer = { ...fullAnswer({ look: [{ path: 'src/b.ts', name: null, condition: null, text: 'The import stops with an error.' }], accepted: [] }), conditions: null };
    assert.deepEqual(itemsOf(lookOf(requestsRun().fold(), answer)[1]!).slice(0, 2), [`- ${link('src/b.ts')}: The import stops with an error.`, '- The change alters a public interface.']);
    const named = { ...answer, short: { ...answer.short!, look: [{ ...answer.short!.look![0]!, condition: 'public-interface' as const }] } };
    excludes(lookOf(requestsRun().fold(), named)[1]!, 'The change alters a public interface.');
  });

  it('gives what the writer said of a condition that it cannot explain, and the recorded words', () => {
    const answer = { ...fullAnswer({ look: [] }), conditions: [{ condition: 'public-interface', explanation: null, unexplained: 'No file of the change shows the caller.' }] as never };
    assert.equal(itemsOf(lookOf(requestsRun().fold(), answer)[1]!)[0], '- The change alters a public interface. deep-review cannot explain this from the code: No file of the change shows the caller. Recorded during the review: parse() can now return null.');
  });

  it('gives the text of the writer for a finding of the exception, then its texts for the form report, then the recorded words', () => {
    const lineOf = (answer: Parameters<typeof requestsOf>[1]): string => itemsOf(lookOf(requestsRun().fold(), answer)[1]!).at(-1)!.split('accepts this result. ')[1]!;
    assert.equal(lineOf(fullAnswer()), 'A caller gets null for an empty file. The commit message states this result.');
    assert.equal(lineOf({ ...fullAnswer({ accepted: [] }), left: [{ id: 'SWEEP-2', title: 'An empty input gives null', why: 'The change says so.' }] }), 'An empty input gives null. The change says so.');
    assert.equal(lineOf(null), 'Recorded during the review: An empty input gives null. The commit message states it.');
  });

  for (const [language, before, after, mark] of [
    ['en', '- deep-review asks for no fix of finding 1 (major', '), because the change says that it accepts this result. Recorded during the review: ', ', one part not confirmed'],
    ['ko', '- deep-review는 지적 사항 1(major', ')에 수정을 요청하지 않습니다. 변경이 이 결과를 받아들인다고 적고 있기 때문입니다. 리뷰 중에 기록한 내용: ', ', 일부 미확인'],
  ] as const) {
    it(`says beside the severity of a finding of the exception that one part is not confirmed, and gives no reason, in ${language} (R5 of the unconfirmed part of a merged finding)`, () => {
      const accepted = { ...originDecisions[1]!, id: 'RIPPLE-1', grounds: 'the commit message states it', leave: { reason: 'intended', supersededBy: null }, settled: [intended], origin: originOfValue('introduced') };
      const lineOf = (primary: CandidateVerdict, merged: CandidateVerdict): string => {
        const state = withVerdicts(mergedRun('requests', language, [accepted, originDecisions[1]!]), { 'RIPPLE-1': primary, 'SWEEP-2': merged });
        return itemsOf(partOf(requestsOf(state, null).body, requestsWordTables[language].looksHeading)).at(-1)!;
      };
      const text = 'Null dereference. The commit message states it.';
      for (const [primary, merged] of [['fact', 'confirmed'], ['confirmed', 'fact'], ['confirmed', 'unexamined']] as const) assert.equal(lineOf(primary, merged), `${before}${mark}${after}${text}`, `${primary}, ${merged}`);
      for (const [primary, merged] of [['confirmed', 'confirmed'], ['confirmed', 'choice'], ['fact', 'fact']] as const) assert.equal(lineOf(primary, merged), `${before}${after}${text}`, `${primary}, ${merged}`);
    });
  }

  it('gives no text of any other finding that deep-review left', () => {
    const left = requestsRun({ decided: [originDecisions[0]!, originDecisions[1]!, { ...originDecisions[1]!, id: 'SWEEP-2' }], verdict: {} }).fold();
    const body = requestsOf(left, { ...fullAnswer(), left: [{ id: 'SWEEP-2', title: 'An empty input gives null', why: 'The change says so.' }] }).body;
    excludes(body, 'An empty input gives null');
    excludes(body, 'asks for no fix of finding');
  });
});

describe('"What this review did not examine" (R10)', () => {
  const gapsOf = (state: RunState, answer: Parameters<typeof requestsOf>[1]): string[] => itemsOf(partOf(requestsOf(state, answer).body, 'What this review did not examine'));

  it('gives the gaps of the record, the checks that did not run, and each fact of the risk that is not confirmed', () => {
    assert.deepEqual(gapsOf(requestsRun().fold(), fullAnswer()), [
      '- One part of the review did not run: `FOOTGUNS`.',
      '- deep-review did not examine the evidence of these findings: 2, 3.',
      '- deep-review ran no check of the repository, such as a test or a build.',
      '- Not confirmed: Does code outside this repository call `parse()`?',
    ]);
  });

  it('gives the recorded fact and its effect when the short text is absent, and no text that the writer wrote for the form report', () => {
    const items = gapsOf(requestsRun().fold(), { ...fullAnswer({ risk: null }), notExamined: 'A paragraph of the writer.', risk: { text: 'The text of the risk.', unconfirmed: ['A long text of the risk.'] } });
    assert.equal(items.at(-1), '- Not confirmed: Recorded during the review: Whether code outside the repository calls parse(). A caller that stores the result would lose what it stored, which is hard to undo.');
    assert.equal(items.length, 4);
  });

  it('gives the recorded words for what is not confirmed of a finding when its short text is absent, and no text that the writer wrote for the form report', () => {
    const base = fullAnswer({ findings: [shortAsk] });
    const answer = { ...base, findings: base.findings.map((finding) => (finding.id === 'RIPPLE-1' ? { ...finding, unconfirmed: 'A long text of the finding.' } : finding)) } as typeof base;
    const form = requestsOf(requestsRun().fold(), answer);
    const { body } = form.comments.find((comment) => comment.finding === 'RIPPLE-1')!;
    includes(body, 'A caller that passes an empty file meets a crash.');
    includes(body, '**Not confirmed.** Recorded during the review: Whether a caller outside the change passes an empty input is not settled here.');
    for (const text of [form.body, body]) excludes(text, 'A long text of the finding.');
  });
});

describe('the lines of an approving policy (R5)', () => {
  const decisionOf = (state: RunState, login: string | null = 'acme-review-bot'): ApprovalOutcome => {
    const settings = state.review!.configuration.settings!;
    return approvalOf({ reviewed: state, run: state, policy: { policy: (settings.values as { 'review.approval': 'clean' })['review.approval'], layer: 'repository' }, author: 'octo-author', readAccount: () => login });
  };
  /** The blocks between the count lines and the next part. */
  const approvalOfBody = (state: RunState, approval: ApprovalOutcome | null): string[] => topOf(requestsOf(state, null, filesWith(), { approval })).slice(2);
  const approved = (policy: string, assess = lowRisk) => worstCaseLimitsPullRequest(policy, assess, leftExisting).fold();

  it('give an approval of each policy with what the policy requires and whose data it used, and no fold', () => {
    for (const policy of ['clean', 'minor-ok', 'minor-ok-any-worst-case'] as const) {
      const state = approved(policy);
      const form = requestsOf(state, null, filesWith(), { approval: decisionOf(state) });
      assert.equal(topOf(form)[0], '## deep-review: approved, no request');
      const [given, required, by, ...rest] = topOf(form).slice(2);
      includes(given!, `\`${policy}\``);
      includes(given!, '`acme-review-bot`');
      assert.equal(required, requestsWordTables.en.policyMeanings[policy]);
      assert.equal(by, requestsWordTables.en.approvedBy.code);
      assert.deepEqual(rest, []);
      excludes(form.body, '<details>');
    }
  });

  it('give the worst case above the grade for the policy with no limit for it', () => {
    const state = approved('minor-ok-any-worst-case', assessorAnswers());
    assert.equal(approvalOfBody(state, decisionOf(state)).at(-1), 'deep-review did not confirm 1 fact, and the worst case of the risk is high. This did not prevent the approval, because the policy has no limit for the worst case.');
  });

  it('give no line of the facts not confirmed for a policy with a limit for the worst case, or when the grade of a person replaces both grades', () => {
    const limited = approved('minor-ok', assessorAnswers({ grade: 'low', worstCase: 'medium' }));
    const graded = worstCaseLimitsPullRequest('minor-ok-any-worst-case', assessorAnswers(), leftExisting).add('risk.graded', { grade: 'medium', note: null }).fold();
    for (const [state, by] of [[limited, 'code'], [graded, 'person']] as const) {
      const approval = decisionOf(state);
      assert.equal(approval.event, 'APPROVE');
      assert.equal(approvalOfBody(state, approval).at(-1), requestsWordTables.en.approvedBy[by]);
    }
  });

  it('give the reasons of no approval as a list', () => {
    const state = requestsRun({ policy: 'clean' }).fold();
    const [block, ...rest] = approvalOfBody(state, decisionOf(state));
    assert.match(block!, /^deep-review does not approve this change with the policy `clean`\./);
    assert.deepEqual(rest.flatMap(itemsOf), ['- 2 findings need a fix or an answer', '- the risk grade is medium', '- the worst case is high']);
  });

  it('are absent with the policy never and with no decision on an approval', () => {
    const state = worstCaseLimitsPullRequest('never', lowRisk, leftExisting).fold();
    assert.deepEqual(approvalOfBody(state, decisionOf(state)), []);
    assert.deepEqual(approvalOfBody(state, null), []);
  });
});

