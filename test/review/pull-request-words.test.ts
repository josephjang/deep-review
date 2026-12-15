import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { layers } from '../../src/config/settings.ts';
import { briefOf, findingStatuses } from '../../src/review/brief.ts';
import { pullRequestLanguages, pullRequestWords, pullRequestWordTables, type PullRequestWords } from '../../src/review/pull-request-words.ts';
import { severityValuesParagraph } from '../../src/review/report.ts';
import { leaveReasons, settleSteps, verdictBases } from '../../src/review/vocabulary.ts';
import { fragmentsDirectoryName, repositoryRolesRoot } from '../../src/roles/assemble.ts';
import { aboutStart, formOf, pullRequestRun as run, withSettings } from '../helpers/pull-request-review.ts';

/** Each text of a table, by its key, the texts of a record by `key.entry`; `naming`, the one entry of functions, left out. */
function textsOf(table: PullRequestWords): Map<string, string> {
  const texts = new Map<string, string>();
  for (const [key, value] of Object.entries(table)) {
    if (key === 'naming') continue;
    if (typeof value === 'string') texts.set(key, value);
    else for (const [entry, text] of Object.entries(value as Record<string, unknown>)) texts.set(`${key}.${entry}`, text as string);
  }
  return texts;
}

// R20 of the review on the pull request; R9, TD4 of the review in the writer's words.
describe('the tables of the engine\'s words', () => {
  it('give every key in each language, and an entry for each status, reason, layer, basis, step and gap of the vocabulary', () => {
    const english = pullRequestWordTables.en;
    for (const language of pullRequestLanguages) {
      const table = pullRequestWordTables[language];
      assert.deepEqual(Object.keys(table).sort(), Object.keys(english).sort(), language);
      for (const key of Object.keys(english) as (keyof PullRequestWords)[]) {
        if (typeof english[key] === 'object') assert.deepEqual(Object.keys(table[key]).sort(), Object.keys(english[key]).sort(), `${language} ${key}`);
      }
      assert.deepEqual(Object.keys(table.statusValues), [...findingStatuses], language);
      assert.deepEqual(Object.keys(table.leaveReasons), [...leaveReasons], language);
      assert.deepEqual(Object.keys(table.layers), [...layers], language);
      assert.deepEqual(Object.keys(table.settleSteps), [...settleSteps], language);
      for (const record of [table.basisValues, table.basisNotices]) assert.deepEqual(Object.keys(record), [...verdictBases], language);
    }
  });

  it('hold a string in every entry but `naming`, so no entry takes a number or a text and builds a sentence of the run around it (TD4)', () => {
    for (const language of pullRequestLanguages) {
      for (const [key, value] of Object.entries(pullRequestWordTables[language])) {
        if (key === 'naming') continue;
        if (typeof value === 'string') continue;
        assert.equal(typeof value, 'object', `${language} ${key}`);
        for (const [entry, text] of Object.entries(value as Record<string, unknown>)) assert.equal(typeof text, 'string', `${language} ${key}.${entry}`);
      }
    }
  });

  it('take English for a language with no table, and a table by the primary subtag of a tag', () => {
    assert.equal(pullRequestWords('en'), pullRequestWordTables.en);
    assert.equal(pullRequestWords('fr'), pullRequestWordTables.en);
    assert.equal(pullRequestWords('pt-BR'), pullRequestWordTables.en);
    assert.equal(pullRequestWords('ko'), pullRequestWordTables.ko);
    assert.equal(pullRequestWords('ko-KR'), pullRequestWordTables.ko);
    assert.equal(pullRequestWords('KO'), pullRequestWordTables.ko);
  });

  it('hold no character people rarely type: no long dash, middle dot or ellipsis', () => {
    for (const language of pullRequestLanguages) {
      for (const [key, text] of textsOf(pullRequestWordTables[language])) assert.doesNotMatch(text, /[\u2013\u2014\u00b7\u2026]/, `${language} ${key}`);
    }
  });

  it('hold in Korean one name of each worker and plain labels: no word that R18 of the status first removes, and an approval value that names what was given (T4 of the status first)', () => {
    const removed = ['검증자', '설명 모델', '(triage)', '(assessor)', '닿음', '닿는 곳', '빠진 곳', '함께 붙일 것 중 하나'];
    for (const [key, text] of textsOf(pullRequestWordTables.ko)) for (const word of removed) assert.ok(!text.includes(word), `ko ${key} holds ${word}: ${text}`);
    assert.notEqual(pullRequestWordTables.ko.approvalValues.given, '함');
    assert.match(pullRequestWordTables.ko.recordNotice, / 원문은 영어일 수 있습니다\.$/);
  });

  it('hold no node text of the diagram that a Mermaid label cannot hold: no quote, semicolon or entity', () => {
    for (const language of pullRequestLanguages) {
      for (const [entry, text] of Object.entries(pullRequestWordTables[language].diagram)) assert.doesNotMatch(text, /["";&]/, `${language} ${entry}`);
    }
  });
});

describe('a review in the language the run recorded (R15)', () => {
  const inLanguage = (language: string) => withSettings(run(), { 'review.language': language }, { 'review.language': 'repository' }).fold();
  const english = formOf(inLanguage('en'));
  const korean = formOf(inLanguage('ko'));
  const textOf = (form: typeof english): string => [form.body, ...form.comments.map((comment) => comment.body)].join('\n');

  it('takes every label and notice of the form from the Korean table', () => {
    const text = textOf(korean);
    const koreanTexts = textsOf(pullRequestWordTables.ko);
    for (const [key, word] of textsOf(pullRequestWordTables.en)) {
      // A word the two tables share, such as a heading's `#` or a severity, is no English of the table's own.
      if (word === koreanTexts.get(key) || word.length < 8) continue;
      assert.ok(!text.includes(word), `the English ${key}, ${JSON.stringify(word)}`);
    }
    assert.match(korean.body, /^## deep-review의 풀 리퀘스트 리뷰$/m);
    assert.match(korean.body, /^\| 사람을 기다림 \| 고칠 것 \| 작성자에게 물을 것 \| 그대로 둘 것 \| 변경의 위험 \|$/m);
    assert.match(korean.body, /^\| 2 \(답: 1, 받아들이거나 거부: 1\) \| 1 \(major 1\) \| 1 \| 0 \| 평가하지 않음, 이전 실행 \|$/m);
    assert.match(korean.body, / 커밋: 11111111\.\.22222222\. 바뀐 파일: 1\. 리뷰 뒤: 바꾼 파일 없음\.$/m);
    assert.match(korean.body, /^\*\*deep-review가 고치거나 묻는 major 지적 사항\.\*\*$/m, 'the area of an answer with none, in Korean');
    assert.match(korean.body, /^#### 지적 사항 2$/m);
    assert.match(korean.body, /^### diff 밖의 지적 사항$/m);
    assert.match(korean.comments[0]!.body, /^심각도: major\. 판정: CONFIRMED\. 확인 방법: 코드를 따라가 확인함\. 결정: 명문화된 규칙과 다르게 고칠 것\.$/m);
  });

  it('gives each gap of the brief as facts under the Korean label of its kind, and no English sentence of the brief', () => {
    const gaps = briefOf(inLanguage('ko')).notExamined;
    assert.ok(gaps.length > 0);
    for (const gap of gaps) {
      assert.ok(!korean.body.includes(gap.text), gap.text);
      assert.ok(korean.body.includes(`- ${pullRequestWordTables.ko.gapLabels[gap.facts.kind]}: `), gap.facts.kind);
    }
  });

  it('keeps the verdicts, the severities, the identifiers, the paths and the commands the same in each language', () => {
    const tokens = (form: typeof english): string[] => [...textOf(form).matchAll(/`[^`\n]*deep-review answer[^`\n]*`|\b(?:CONFIRMED|PLAUSIBLE|REFUTED|critical|major|minor|RIPPLE-\d|SWEEP-\d)\b|src\/[a-z]+\.ts(?::\d+(?:-\d+)?)?/g)].map((match) => match[0]);
    assert.deepEqual(new Set(tokens(korean)), new Set(tokens(english)));
    assert.deepEqual(korean.comments.map(({ finding, path, line }) => [finding, path, line]), english.comments.map(({ finding, path, line }) => [finding, path, line]));
  });

  it('gives a finding\'s status, a question\'s status and a departure\'s review distinct labels, and a decided fix none of the words of an applied one (R3, R4 of the consistency fixes of the review on a pull request)', () => {
    for (const language of pullRequestLanguages) {
      const table = pullRequestWordTables[language];
      assert.equal(new Set([table.currentStatusLabel, table.questionStatusLabel, table.departureStatusLabel]).size, 3, language);
      assert.equal(new Set(Object.values(table.departureStatus)).size, 3, language);
      for (const decided of Object.values(table.decisionValues)) {
        assert.ok(decided !== table.statusValues.fixed && decided !== table.statusValues['fixed-against-rule'], `${language} ${decided}`);
      }
    }
    const { en, ko } = pullRequestWordTables;
    assert.deepEqual([en.currentStatusLabel, en.questionStatusLabel, en.departureStatusLabel, en.departureStatus.stands], ['Current status', 'Question status', 'Departure review', 'not reviewed, stands']);
    assert.deepEqual([ko.currentStatusLabel, ko.questionStatusLabel, ko.departureStatusLabel, ko.departureStatus.stands], ['현재 상태', '질문 상태', '규칙과 다른 수정 검토', '검토 전, 결정대로 진행']);
    assert.deepEqual([ko.decisionValues.fix, ko.decisionValues['fix-against-rule'], ko.statusValues.fixed, ko.statusValues['fixed-against-rule']], ['고칠 것', '명문화된 규칙과 다르게 고칠 것', '고침', '명문화된 규칙과 다르게 고침']);
    const comment = korean.comments[0]!.body;
    assert.match(comment, /^규칙과 다른 수정 검토: 검토 전, 결정대로 진행\.$/m);
    assert.ok(!/(?:^|\. )상태: /m.test(textOf(korean)), 'no bare status label in Korean');
    assert.ok(!/(?:^|\. )Status: /m.test(textOf(english)), 'no bare status label in English');
  });

  it('heads the code a finding rests on as the code it references, over a link at the head and one at the merge base, in each language (R5 of the consistency fixes)', () => {
    for (const [form, words] of [[english, pullRequestWordTables.en], [korean, pullRequestWordTables.ko]] as const) {
      const comment = form.comments[0]!.body;
      assert.ok(comment.includes(`${words.codeLabel}:\n- [\`src/a.ts:3-4\`](`), comment);
      assert.ok(comment.includes(`- ${words.atBaseLabel}: [\`src/gone.ts:2\`](`), comment);
    }
    assert.deepEqual([pullRequestWordTables.en.codeLabel, pullRequestWordTables.ko.codeLabel], ['Referenced code', '근거 코드']);
  });

  it('keeps the engine\'s words in English for a language with no table', () => {
    const french = formOf(inLanguage('fr'));
    assert.equal(french.body, english.body);
  });

  it('define the three values a severity is read from in the run report, each one the rubric defines, in its order (finding 23 of the review of the severity rubric; R6 of the consistency fixes of the review on a pull request)', () => {
    const list = readFileSync(join(repositoryRolesRoot(), fragmentsDirectoryName, 'phase4-list.md'), 'utf8');
    const values = [...list.matchAll(/^- `([a-z-]+)`: /gm)].map((match) => match[1]);
    assert.equal(values.length, 10, 'the rubric defines ten values');
    assert.deepEqual([...severityValuesParagraph.matchAll(/`([a-z-]+)`/g)].map((match) => match[1]), values);
  });

  it('leave the values a severity is read from out of how the review worked, in every language, since the review shows no reason (R6 of the consistency fixes)', () => {
    for (const [form, words] of [[english, pullRequestWordTables.en], [korean, pullRequestWordTables.ko]] as const) {
      const from = form.body.indexOf(`${aboutStart(words)}\n`);
      const how = form.body.slice(from, form.body.indexOf('\n### ', from + 1));
      assert.ok(how.includes(words.severityMeanings), how);
      for (const value of ['`loss`', '`costly`', '`self-fixed`', '`unnoticed`', 'effect', 'recovery']) assert.ok(!how.includes(value), `${value} in:\n${how}`);
    }
  });
});
