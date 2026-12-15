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

  it('uses the Korean terms of Table 3 of the design for line comments', () => {
    const texts = textsOf(pullRequestWordTables.ko);
    const expected: Record<string, string> = {
      'waitingLabel': '엔지니어를 기다림',
      'needValues.answer': '답변',
      'needValues.accept-or-reject': '수락 또는 거부',
      'statusWords.answered': '답변함',
      'counts.fix': '수정 필요',
      'counts.ask': '질문',
      'counts.leave': '수정 불필요',
      'currentDemandLabels.fixNow': '지금 수정 필요',
      'currentDemandLabels.openQuestions': '미답변 질문',
      'needsHeading': '### 엔지니어가 할 일',
      'departureItem': '규칙 예외 수정',
      'recommendedLabel': '권장 선택지',
      'standingLabel': '미답변 시 적용되는 선택지',
      'editsLabel': '코드 수정',
      'departureStatusLabel': '규칙 예외 검토',
      'answeredLabel': '답변한 선택지',
      'answeredOnLabel': '답변 시각',
      'questionStatus.open': '미답변',
      'questionStatus.answered': '답변함',
      'departureStatus.accepted': '수락함',
      'departuresLabel': '규칙 예외 수정',
      'shortPlaces.left': '처음에 그대로 둔 지적 사항 목록에 있음',
      'otherNeedsLabel': '엔지니어가 할 일이 있는 다른 지적 사항',
      'looksHeading': '### 엔지니어가 살펴볼 곳',
      'looksNotice': '이 절의 항목을 기다리는 것은 없으며, 답변하는 명령도 없습니다.',
      'diagram.decider': '결정 작업자가 수정할지, 질문할지, 그대로 둘지 정합니다',
      'diagram.answer': '리뷰를 실행한 사람이 질문에 답변합니다',
      'needMeanings.waiting': '엔지니어가 할 일이 있는 지적 사항입니다.',
      'findingsArea': 'deep-review가 수정하거나 질문하는 major 지적 사항',
      'noMajor': '수정하거나 질문할 major 지적 사항은 없습니다.',
      'decisionValues.fix': '수정 필요',
      'decisionValues.fix-against-rule': '수정 필요, 규칙 예외',
      'decisionValues.ask': '질문',
      'decisionValues.leave': '수정 불필요',
      'statusValues.question': '질문',
      'statusValues.fixed': '수정됨',
      'statusValues.fixed-against-rule': '수정됨, 규칙 예외',
      'statusValues.not-fixed': '수정하지 못함',
      'statusValues.planned': '수정 예정',
      'statusValues.planned-against-rule': '수정 예정, 규칙 예외',
      'departureLabel': '**규칙 예외 수정.**',
      'acceptLabel': '수락하는 명령',
      'optionColumns.means': '의미',
      'optionColumns.cost': '비용',
      'costLabel': '비용',
      'optionColumns.rule': '이후 규칙',
      'recommendationLabel': '**deep-review가 권장하는 이유.**',
      'settleSteps.none': '실제로 남은 선택이 없음, 수정 방법이 하나뿐임',
      'minorFoldLabels.fix': '수정 필요',
      'minorFoldLabels.ask': '질문',
      'leftSummary': '처음에 그대로 둔 지적 사항',
      'leftWhyLabel': '**처음에 그대로 둔 이유.**',
      'missingLabel': '이 리뷰에 없는 설명 작업자의 답변',
      'writerParts.left': '처음에 그대로 둔 지적 사항',
      'answeredAfterLabel': '설명 작업자가 쓴 뒤에 답변한 것',
      'leftOutLabels.left': '처음에 그대로 둔 지적 사항 중 적지 않은 것',
      'approvalFindingsRows.clean': '수정하거나 질문할 지적 사항',
      'approvalFindingsRows.minor-ok': '수정하거나 질문할 critical 또는 major 지적 사항',
      'answersUsedLabel': '조건이 쓴 답변',
      'optionValues.keeps': '코드 변경 없음',
      'optionValues.edits': '코드 수정',
      'otherAnswersLabel': '그 밖의 답변',
      'notUsedLabels.left': '결정 작업자가 그대로 두기로 한 지적 사항',
      'findingsReasonLabels.clean': '수정하거나 질문할 지적 사항',
      'findingsReasonLabels.minor-ok': '수정하거나 질문할 critical 또는 major 지적 사항',
    };
    for (const [key, word] of Object.entries(expected)) assert.equal(texts.get(key), word, key);
    // In this notice "댓글을 답니다" means posting a comment.
    for (const [key, text] of texts) assert.doesNotMatch(key === 'noCommentNotice' ? text.replace('댓글을 답니다', '') : text, /(?<!응)답(?!변|글)/, key);
    assert.equal(pullRequestWordTables.ko.statusValues.left, '그대로 둠');
  });

  it('quotes the heading for answers and keeps the notices independent of the fix pass and run values', () => {
    for (const words of Object.values(pullRequestWordTables)) {
      for (const notice of [words.commentAnswerNotice, words.blockAnswerNotice]) assert.ok(notice.includes('"' + words.needsHeading.slice(4) + '"'));
      for (const notice of [...Object.values(words.needSentences), words.recordNotice]) assert.doesNotMatch(notice, /fix pass|수정 단계/);
      for (const [key, text] of textsOf(words)) assert.doesNotMatch(text, /[{}]|%[sd]/, key);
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
    assert.match(korean.body, /^\| 엔지니어를 기다림 \| 수정 필요 \| 질문 \| 수정 불필요 \| 변경의 위험 \|$/m);
    assert.match(korean.body, /^\| 2 \(답변: 1, 수락 또는 거부: 1\) \| 1 \(major 1\) \| 1 \| 0 \| 평가하지 않음, 이전 실행 \|$/m);
    assert.match(korean.body, / 커밋: 11111111\.\.22222222\. 바뀐 파일: 1\. 리뷰 뒤: 바꾼 파일 없음\.$/m);
    assert.match(korean.body, /^\*\*deep-review가 수정하거나 질문하는 major 지적 사항\.\*\*$/m, 'the area of an answer with none, in Korean');
    assert.match(korean.body, /^#### 지적 사항 2 \(minor, 질문, PLAUSIBLE, 검증 안 됨\)$/m);
    assert.match(korean.body, /^### diff 밖의 지적 사항$/m);
    assert.match(korean.comments[0]!.body, /^\*\*지적 사항 1 \(major, 수정 필요, 규칙 예외\): parse\(\) reads the null before any guard\.\*\*$/m);
    assert.match(korean.comments[0]!.body, /^판정: CONFIRMED\. 확인 방법: 코드를 따라가 확인함\.$/m);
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
    assert.deepEqual([ko.currentStatusLabel, ko.questionStatusLabel, ko.departureStatusLabel, ko.departureStatus.stands], ['현재 상태', '질문 상태', '규칙 예외 검토', '검토 전, 결정대로 진행']);
    assert.deepEqual([ko.decisionValues.fix, ko.decisionValues['fix-against-rule'], ko.statusValues.fixed, ko.statusValues['fixed-against-rule']], ['수정 필요', '수정 필요, 규칙 예외', '수정됨', '수정됨, 규칙 예외']);
    const comment = korean.comments[0]!.body;
    assert.match(comment, /^엔지니어가 할 일: 수락 또는 거부\. 아직 검토되지 않은 수정입니다\. 검토 전까지는 결정대로 진행합니다\.$/m);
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
