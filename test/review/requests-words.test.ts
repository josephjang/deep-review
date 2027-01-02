import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RunState } from '../../src/checkpoint/fold.ts';
import type { ShortFinding } from '../../src/review/explanation.ts';
import { namedFindings, type NamedId } from '../../src/review/finding-names.ts';
import { languageFailures } from '../../src/review/language-rules.ts';
import { pullRequestWordTables } from '../../src/review/pull-request-words.ts';
import { countedText, filled, requestsNaming, requestsWords, requestsWordTables } from '../../src/review/requests-words.ts';
import { inKorean, minorState, recording } from '../helpers/minor-form.ts';
import { filesWith, korean, pullRequestRun } from '../helpers/pull-request-review.ts';
import { answer, decisions } from '../helpers/review-history.ts';
import { requestsOf, requestsRun, shortAnswer, shortAsk, shortFix } from '../helpers/requests-form.ts';

// R14, R15 and TD8 of the review that gives requests: the fixed words of the form `requests`, in English and in Korean, follow the rules of the language that code counts.

const languages = ['en', 'ko'] as const;
type Language = (typeof languages)[number];

/** Each text of a table by its path. */
function textsOf(value: unknown, path = ''): [string, string][] {
  if (typeof value === 'string') return [[path, value]];
  return Object.entries(value as Record<string, unknown>).flatMap(([key, entry]) => textsOf(entry, path === '' ? key : `${path}.${key}`));
}

/** The 3 lists of words that the form takes from the form `report` (R15). */
const taken = (language: Language): [string, string][] => {
  const { layers, relatedCauses, contextCauses, searches } = pullRequestWordTables[language];
  // A run that did not find the related repositories has a line of its own, so the form does not take the cause `failed`.
  return textsOf({ layers, relatedCauses, contextCauses, searches }).filter(([key]) => key !== 'relatedCauses.failed');
};

/** A value for each name in braces, as a review gives it: a number, a name of the record in a code span, or a text of the writer with no sentence of its own. */
const sample: Readonly<Record<string, string>> = {
  n: '12', severity: 'critical', severities: '12 critical, 12 major, 12 minor', title: 'the export stops', place: '`src/a.ts:4`', policy: 'clean', file: 'x', login: 'x', name: '`x`', value: 'x',
  grade: 'medium', worst: 'high', own: 'medium', patterns: '`dist/**`, `docs/**`', paths: '`src/a.ts`', numbers: '1, 2, 3', names: '`github.com/acme/billing`', causes: 'x', cause: 'x', list: '`github.com/acme/billing`', visibility: 'private',
  text: 'Return a value.', rule: 'Return a value.', run: 'x', range: '11111111..22222222', version: '0.0.0', conclusion: 'x', limit: '12',
};

describe('the tables of the fixed words', () => {
  it('have the same keys in the 2 languages, and the same names in braces for each key', () => {
    const english = textsOf(requestsWordTables.en);
    const korean = textsOf(requestsWordTables.ko);
    assert.deepEqual(korean.map(([key]) => key), english.map(([key]) => key));
    const namesOf = (text: string): string[] => [...new Set([...text.matchAll(/\{(\w+)\}/g)].map(([, name]) => name!))].sort();
    for (const [index, [key, text]] of english.entries()) assert.deepEqual(namesOf(korean[index]![1]), namesOf(text), key);
  });

  for (const language of languages) {
    it(`fail no rule of the language, with the 4 lists of the form report, in ${language}`, () => {
      for (const [key, text] of [...textsOf(requestsWordTables[language]), ...taken(language)]) assert.deepEqual(languageFailures(filled(text, sample), language), [], `${key}: ${text}`);
    });
  }

  it('have no Korean word that the form does not use for a pull request, a merge or a comment (Table 7)', () => {
    for (const [key, text] of [...textsOf(requestsWordTables.ko), ...taken('ko')]) assert.doesNotMatch(text, /풀 ?리퀘스트|병합|댓글/, key);
  });

  it('are those of the language by its primary subtag, and English for a language with no table', () => {
    assert.equal(requestsWords('ko-KR'), requestsWordTables.ko);
    assert.equal(requestsWords('EN'), requestsWordTables.en);
    assert.equal(requestsWords('ja'), requestsWordTables.en);
    assert.equal(requestsWords('constructor'), requestsWordTables.en);
  });
});

describe('a fixed text with its values', () => {
  it('has each value once, and a value with braces of its own stays as it is', () => {
    assert.equal(filled('{a} and {b}', { a: '{b}', b: 'x' }), '{b} and x');
    assert.throws(() => filled('{a} and {b}', { a: 'x' }), /no value for b/);
  });

  it('has one form for the number 1 and one for each other number, in English', () => {
    const { findings } = requestsWordTables.en;
    assert.deepEqual([0, 1, 2].map((n) => countedText(findings, n)), ['deep-review has 0 findings for this change.', 'deep-review has 1 finding for this change.', 'deep-review has 2 findings for this change.']);
  });
});

describe('the name of a refuted candidate (Table 7)', () => {
  const names = new Map<string, NamedId>([['RIPPLE-1', { kind: 'finding', number: 1 }], ['RIPPLE-2', { kind: 'refuted' }]]);
  const named = (text: string, language: string): string => namedFindings(text, names, requestsNaming(language));

  it('is that of the form in English, with one article and with no word of the writer said twice', () => {
    for (const [text, expected] of [
      ['RIPPLE-2 names this function.', 'A ruled-out possible defect names this function.'],
      ['See RIPPLE-2.', 'See a ruled-out possible defect.'],
      ['See an RIPPLE-2.', 'See a ruled-out possible defect.'],
      ['See this RIPPLE-2 and the candidate RIPPLE-2.', 'See this ruled-out possible defect and the ruled-out possible defect.'],
      ['See the refuted RIPPLE-2 and the refuted candidate `RIPPLE-2`.', 'See the ruled-out possible defect and the ruled-out possible defect.'],
      ['See an refuted RIPPLE-2 candidate.', 'See a ruled-out possible defect.'],
      ['See the RIPPLE-2 candidates.', 'See the ruled-out possible defects.'],
      ['The check refuted RIPPLE-2.', 'The check refuted a ruled-out possible defect.'],
      ['The test that refuted RIPPLE-2 stays.', 'The test that refuted ruled-out possible defect stays.'],
      ['This refuted RIPPLE-2.', 'This refuted ruled-out possible defect.'],
      ['The 2 tests each refuted RIPPLE-2.', 'The 2 tests each refuted ruled-out possible defect.'],
      ['See the line of RIPPLE-2\'s guard and a RIPPLE-2-like one.', 'See the line of a ruled-out possible defect\'s guard and a ruled-out possible defect-like one.'],
    ] as const) assert.equal(named(text, 'en'), expected);
  });

  it('is that of the form in Korean, with the particle that agrees with it', () => {
    for (const [text, expected] of [
      ['RIPPLE-2은 이 함수를 씁니다.', 'deep-review가 결함이 아니라고 판단한 후보는 이 함수를 씁니다.'],
      ['후보 RIPPLE-2을 봅니다.', 'deep-review가 결함이 아니라고 판단한 후보를 봅니다.'],
      ['반박된 RIPPLE-2과 반박된 후보 RIPPLE-2을 봅니다.', 'deep-review가 결함이 아니라고 판단한 후보와 deep-review가 결함이 아니라고 판단한 후보를 봅니다.'],
    ] as const) assert.equal(named(text, 'ko-KR'), expected);
  });

  it('changes no other name', () => {
    assert.equal(named('An RIPPLE-1 finding stays.', 'en'), 'Finding 1 stays.');
    assert.equal(named('RIPPLE-1은 남습니다.', 'ko'), '지적 사항 1은 남습니다.');
    assert.equal(named('RIPPLE-2 stays.', 'ja'), 'A ruled-out possible defect stays.');
  });

  for (const [language, name] of [['en', 'A ruled-out possible defect'], ['ko', 'deep-review가 결함이 아니라고 판단한 후보']] as const) {
    it(`is in a short text and in a recorded text of the review, in ${language}`, () => {
      const decided = [{ ...decisions[0]!, fix: { ...decisions[0]!.fix!, approach: 'RIPPLE-2 has the same guard.' } }, decisions[1]!];
      const history = pullRequestRun(decided);
      const state = (language === 'ko' ? korean(history) : history).fold();
      const look = [{ path: 'src/a.ts', name: 'parse', condition: null, text: 'RIPPLE-2 names this function.' }];
      const short = requestsOf(state, shortAnswer({ look })).body;
      assert.ok(short.includes(`: ${name} names this function.`), short);
      const recorded = requestsOf(state, null).comments.map((comment) => comment.body).join('\n');
      assert.ok(recorded.includes(`${requestsWordTables[language].recordedLabel} ${name} has the same guard.`), recorded);
      for (const text of [short, recorded]) assert.doesNotMatch(text, /refuted|반박|RIPPLE-2/i);
    });
  }
});

/** The short texts in Korean, for the review of a run in Korean. */
const koreanShort: Partial<NonNullable<ReturnType<typeof shortAnswer>['short']>> = {
  change: '이 변경은 `parse()`의 검사를 없앱니다.',
  look: [{ path: 'src/a.ts', name: 'parse', condition: 'public-interface', text: '빈 파일을 가져오면 오류가 발생합니다.' }],
  risk: ['이 저장소 밖의 코드가 `parse()`를 호출합니까?'],
  findings: [
    { ...shortFix, title: '`parse()`가 검사 전에 null을 읽습니다.', problem: '빈 파일을 가져오면 `parse()`가 오류를 내고 멈춥니다.', unconfirmed: '가져오기 작업이 빈 파일을 전달합니까?', fix: { request: '읽기 전에 검사를 하나 추가합니다.', departure: '각 호출자가 입력을 검사해야 합니다. 이 수정은 검사를 한곳에 둡니다.', choice: '빈 파일에 null을 줄지 오류를 낼지 정합니다.', done: '빈 파일에 오류가 없습니다.' } },
    { ...shortAsk, title: '빈 입력의 동작이 분명하지 않습니다.', problem: '코드가 빈 입력에 두 가지 결과를 줍니다.', ask: { question: '`parse()`는 빈 입력에 무엇을 해야 합니까?', options: [{ number: 1, means: '코드를 그대로 둡니다.', cost: '호출자가 두 결과를 알아야 합니다.', rule: '호출자가 빈 입력을 검사합니다.' }, { number: 2, means: '`parse()`가 빈 목록을 줍니다.', cost: '호출자 하나를 바꿔야 합니다.', rule: '`parse()`가 빈 입력을 받습니다.' }], recommendation: '선택지 2는 모든 호출자에게 같은 결과를 줍니다.' } },
  ],
  accepted: [{ id: 'SWEEP-2', text: '빈 파일에 null을 줍니다. 커밋 메시지가 이 결과를 적고 있습니다.' }],
};
const englishShort: typeof koreanShort = {
  look: [{ path: 'src/a.ts', name: 'parse', condition: 'public-interface', text: 'A caller of this function gets null for an empty file.' }],
  risk: ['Does code outside this repository call `parse()`?'],
  findings: [{ ...shortFix, unconfirmed: 'Does an import job give an empty file to `parse()`?', fix: { ...shortFix.fix!, choice: 'Give null or an error for an empty file.' } }, shortAsk] satisfies ShortFinding[],
  accepted: [{ id: 'SWEEP-2', text: 'A caller gets null for an empty file. The commit message states this result.' }],
};

/** The recorded words of the runs here, which the rules do not apply to (R14). */
const recordedWords = [
  'Parse an empty input.', 'The parser returns no value for an empty input, where it threw before. Its callers check for that.', 'An empty file is a valid input, as the commit says.', 'Whether code outside the repository calls parse(). A caller that stores the result would lose what it stored, which is hard to undo.',
  'Null dereference', 'Extract the helper', 'An empty input gives null. The commit message states it.', 'Finding 1 detail.', 'Finding 3 detail.', '지적 사항 1 detail.', '지적 사항 3 detail.', 'Guard the null once, before parse reads it.', 'Parse throws on a null input. docs/parse.md. Every caller passes the null on an empty input.',
  'Whether an empty input gives null or an error.', 'Whether a caller outside the change passes an empty input is not settled here.', 'Should parse accept an empty input?', 'Keep accepting it.', 'Callers that pass one now see the change.', 'Parse rejects an empty input.', 'Accept it and return an empty result.', 'An empty input passes silently.', 'Parse accepts an empty input.', 'Parse throws on a null input.',
];

/** The paragraphs of a posted text as a reader sees them, with each link as its text, no tag, no marker and no mark of a list, and without the recorded words. */
function readable(text: string): string[] {
  const words = recordedWords.reduce((rest, recorded) => rest.replaceAll(recorded, ''), text);
  return words.replace(/<!--.*?-->/g, '').replace(/<\/?(?:details|summary)>/g, '\n').replace(/\]\(https:[^)]*\)/g, ']').split('\n').map((line) => line.replace(/^(?:- |#+ )/, '').trim()).filter((line) => line !== '');
}

describe('the text of a review in the form requests (R14)', () => {
  const answers = {
    en: { short: shortAnswer(englishShort), report: null },
    ko: { short: shortAnswer(koreanShort), report: null },
  } as const;
  const inLanguage = (state: RunState, language: Language): RunState => (language === 'ko' ? inKorean(state) : state);
  /** Each review that this test reads: with the short texts, with the recorded words, after a person's record, continued into the fix pass, with the notice of a review too long, and with the lines of `counted`. */
  const reviews = (language: Language): string[] => {
    const { short } = answers[language];
    const state = inLanguage(requestsRun().fold(), language);
    const long = { ...short, short: { ...short.short!, findings: short.short!.findings!.map((finding) => (finding.id === 'SWEEP-1' ? { ...finding, problem: 'x'.repeat(70_000) } : finding)) } };
    const tooLong = { ...long, short: { ...long.short, findings: long.short.findings.map((finding) => ({ ...finding, title: `${'x'.repeat(70_000)}.` })) } };
    const minor = recording(inLanguage(minorState([{ id: 'FIX-1', line: 5, decision: 'fix' }]), language), { fix: 'counted', ask: 'counted' });
    return [
      requestsOf(state, short),
      requestsOf(state, short, []),
      requestsOf(state, null),
      requestsOf(state, null, []),
      requestsOf(inLanguage(requestsRun().add('answer.recorded', answer('SWEEP-1', 1)).add('answer.recorded', answer('RIPPLE-1', 'accept')).fold(), language), short),
      requestsOf(inLanguage(requestsRun().add('answer.recorded', answer('SWEEP-1', 1)).add('answer.recorded', answer('RIPPLE-1', 'reject')).fold(), language), short),
      requestsOf(state, short, filesWith(), { fixPass: 'continued' }),
      requestsOf(state, long),
      requestsOf(state, tooLong),
      requestsOf(minor, short, filesWith(), {}, { fix: 'counted', ask: 'counted' }),
    ].flatMap((form) => [form.body, ...form.comments.map((comment) => comment.body)]);
  };

  for (const language of languages) {
    it(`fails no rule that code counts, in ${language}, with the recorded words left out`, () => {
      const texts = reviews(language);
      const notice = requestsWordTables[language].tooLong;
      assert.ok(texts.some((text) => text.includes(notice)), 'one of the reviews has the notice of a review that is too long');
      assert.ok(texts.some((text) => text.includes(requestsWordTables[language].commentTooLong)), 'one of the comments has only its fixed lines');
      for (const text of texts) for (const line of readable(text)) assert.deepEqual(languageFailures(line, language), [], line);
    });

    it(`has no name of deep-review that a reader does not know, and no word of the record for a verdict, in ${language}`, () => {
      for (const text of reviews(language)) {
        for (const line of readable(text)) {
          assert.doesNotMatch(line, /\b(?:verifier|decider|assessor|fixer|fix pass|left as is|ledger|checkpoint)\b|작업자|수정 단계|체크포인트|풀 리퀘스트|병합|댓글/i);
          assert.doesNotMatch(line, /\b(?:CONFIRMED|PLAUSIBLE|REFUTED)\b/);
        }
      }
    });
  }
});
