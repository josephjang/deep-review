import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { englishModals, englishNames, koreanNames, languageFailures, primarySubtag } from '../../src/review/language-rules.ts';
import { requestsWords, requestsWordTables } from '../../src/review/requests-words.ts';

/** A sentence of `count` words with a period, in English or in Korean. */
const sentence = (count: number, word: string): string => `${Array.from({ length: count }, () => word).join(' ')}.`;

describe('primarySubtag', () => {
  it('gives the language of a tag in lower case, with or without a region', () => {
    assert.deepEqual(['en', 'ko-KR', 'KO-kr', 'zh-Hant-TW', ''].map(primarySubtag), ['en', 'ko', 'ko', 'zh', '']);
  });

  it('gives the rules of a tag and the fixed words of the form one language', () => {
    for (const tag of ['ko', 'ko-KR', 'KO-kr']) {
      assert.deepEqual(languageFailures(`여기서 ${koreanNames[0]} 봅니다.`, tag), ['name'], tag);
      assert.equal(requestsWords(tag), requestsWordTables.ko, tag);
    }
  });
});

// R14, TD7 of the review that gives requests: each rule of Table 2 of its design.
describe('languageFailures', () => {
  it('counts the characters of the full text, its code spans too, against the limit of the text', () => {
    for (const language of ['en', 'ko', 'ja']) {
      assert.deepEqual(languageFailures('a'.repeat(120), language, { characters: 120 }), [], language);
      assert.deepEqual(languageFailures('a'.repeat(121), language, { characters: 120 }), ['length'], language);
      assert.deepEqual(languageFailures(`Call \`${'a'.repeat(120)}\`.`, language, { characters: 120 }), ['length'], `${language}: a code span has its characters`);
      assert.deepEqual(languageFailures('가'.repeat(120), language, { characters: 120 }), [], `${language}: a character of Korean is one`);
    }
  });

  it('counts the sentences by a mark before a space, a bracket, a quotation mark or `**`, at the end, by a full-width stop, and by a line break', () => {
    const two = { sentences: 2 };
    for (const text of [
      'The export stops. The user sees no message.',
      'Does the export stop? It does!',
      'The export (it stops.) gives no message.',
      'The log says "it stopped." The user sees no message.',
      '**The export stops.** The user sees no message.',
      'The export stops\nThe user sees no message',
      '내보내기가 멈춥니다. 사용자는 메시지를 보지 못합니다.',
    ]) {
      assert.deepEqual(languageFailures(text, 'en', two), [], text);
      assert.deepEqual(languageFailures(text, 'en', { sentences: 1 }), ['sentences'], text);
      assert.deepEqual(languageFailures(text, 'ja', { sentences: 1 }), ['sentences'], text);
    }
    for (const [language, text] of [['ja', '保存に失敗します。再試行も失敗します！ログも残りません。'], ['zh', '保存失败。重试也失败！没有日志？']] as const) {
      assert.deepEqual(languageFailures(text, language, { sentences: 3 }), [], text);
      assert.deepEqual(languageFailures(text, language, two), ['sentences'], text);
      assert.deepEqual(languageFailures(text, language, { sentences: 1 }), ['sentences'], text);
    }
    for (const text of ['保存に失敗します。', '（保存に失敗します。）', '「保存に失敗します。」', '保存に失敗しますか？！']) assert.deepEqual(languageFailures(text, 'ja', { sentences: 1 }), [], `${text} is one sentence`);
    assert.deepEqual(languageFailures('The version 1.2.3 of src/a.ts stops.', 'en', { sentences: 1 }), [], 'a period in a number or a path ends no sentence');
    assert.deepEqual(languageFailures('The export stops (always).', 'en', { sentences: 1 }), [], 'a bracket alone is no sentence');
    assert.deepEqual(languageFailures('A tool, e.g. an editor, stops.', 'en', { sentences: 1 }), ['sentences'], 'a known wrong failure: the period of an abbreviation');
  });

  it('holds a sentence to 25 words in English, or to the limit of its field, and to 20 word units in Korean', () => {
    assert.deepEqual(languageFailures(sentence(25, 'word'), 'en'), []);
    assert.deepEqual(languageFailures(sentence(26, 'word'), 'en'), ['sentence-length']);
    assert.deepEqual(languageFailures(sentence(20, 'word'), 'en', { englishWords: 20 }), []);
    assert.deepEqual(languageFailures(sentence(21, 'word'), 'en', { englishWords: 20 }), ['sentence-length']);
    assert.deepEqual(languageFailures(sentence(17, 'word'), 'en-US', { englishWords: 16 }), ['sentence-length']);
    assert.deepEqual(languageFailures(sentence(20, '단어를'), 'ko', { englishWords: 16 }), [], 'the limit of a field is a limit of English');
    assert.deepEqual(languageFailures(sentence(21, '단어를'), 'ko-KR'), ['sentence-length']);
    assert.deepEqual(languageFailures(`${sentence(25, 'word')} ${sentence(25, 'word')}`, 'en'), [], 'each sentence is counted alone');
    assert.deepEqual(languageFailures(sentence(40, 'word'), 'ja'), [], 'a language with no list has no limit of a sentence');
  });

  it('finds each of the 6 words in English, in upper or lower case, and not in a different word or language', () => {
    for (const word of englishModals) {
      assert.deepEqual(languageFailures(`The export ${word} stop.`, 'en'), ['word'], word);
      assert.deepEqual(languageFailures(`${word[0]!.toUpperCase()}${word.slice(1)} the export stop?`, 'en'), ['word'], word);
      assert.deepEqual(languageFailures(`내보내기가 ${word} 멈춥니다.`, 'ko'), [], word);
    }
    assert.deepEqual(languageFailures('The mayor shoulders the work.', 'en'), []);
  });

  it('finds a semicolon in each language', () => {
    for (const [text, language] of [['The export stops; the user waits.', 'en'], ['내보내기가 멈춥니다; 사용자는 기다립니다.', 'ko'], ['書き出しが止まる; 利用者は待つ', 'ja'], ['書き出しが止まる；利用者は待つ', 'ja'], ['保存失败；用户等待', 'zh']] as const) assert.deepEqual(languageFailures(text, language), ['semicolon'], text);
  });

  it('finds a contraction in English and no possessive', () => {
    for (const text of ['The export doesn\'t stop.', 'They\'re late.', 'It\'ll stop.', 'We\'ve seen it.', 'They\'d stop.', 'It\'s late.', 'That\'s the case.', 'There\'s a case.', 'The export doesn’t stop.', 'I\'m sure.', 'I’m sure.', 'Let\'s guard the input.', 'What\'s this?', 'Who\'s the caller?', 'Who’s the caller?', 'Here\'s a case.', 'Where\'s the file?', 'How\'s it called?', 'He\'s late.', 'She\'s late.']) assert.deepEqual(languageFailures(text, 'en'), ['contraction'], text);
    for (const text of ['The author\'s file stops.', 'The users\' files stop.', 'The file \'rest\' stops.', 'The cache\'s size grows.', 'The outlet\'s name changes.']) assert.deepEqual(languageFailures(text, 'en'), [], text);
  });

  it('finds each name of a part of deep-review as a full word, in English in upper or lower case and in Korean with or without particles', () => {
    for (const name of englishNames) {
      assert.deepEqual(languageFailures(`Read what ${name} says.`, 'en'), ['name'], name);
      assert.deepEqual(languageFailures(`${name.toUpperCase()} is here.`, 'en'), ['name'], name);
      assert.deepEqual(languageFailures(`이것은 ${name} 입니다.`, 'ko'), [], `${name} is a name of the English list`);
    }
    for (const text of ['The 2 verifiers disagree.', 'The finders report it.', 'The deciders stop.', 'The fix passes change the file.', 'The writers of the library stop.']) assert.deepEqual(languageFailures(text, 'en'), ['name'], `${text} has the plural of a name`);
    assert.deepEqual(languageFailures('Two writers close the files, and the prefix passes.', 'en'), [], 'a plural without "the", and a word that ends in a part of a name');
    assert.deepEqual(languageFailures('A writer closes the file, and a finder of files reads it.', 'en'), [], 'without "the" the 2 words are words of the repository');
    for (const name of koreanNames) {
      for (const after of ['', '이', '를', '에서는', '으로도', '에게서', '께서', '로서', '이란', '이나', '이라도', '입니다', '이며', '이라는', '이지만', '이었습니다', '인', '뿐', '만큼', '마저', '대로', '에겐', '이야말로', '이든지', '이었던', '임', '이거나', '이면서', '이에요', '이기']) assert.deepEqual(languageFailures(`여기서 ${name}${after} 봅니다.`, 'ko'), ['name'], `${name}${after}`);
      assert.deepEqual(languageFailures(`여기서 새${name} 봅니다.`, 'ko'), [], `새${name} is a different word`);
      assert.deepEqual(languageFailures(`여기서 ${name}판 봅니다.`, 'ko'), [], `${name}판 is a different word`);
      assert.deepEqual(languageFailures(`Read ${name} here.`, 'en'), []);
    }
    for (const text of ['작업자란 말입니다.', '작업자였습니다.', '작업자하고 봅니다.', '작업자예요.', '작업자였던 것입니다.']) assert.deepEqual(languageFailures(text, 'ko'), ['name'], text);
    for (const text of ['병합합니다.', '병합하면 멈춥니다.', '병합하고 멈춥니다.', '병합됩니다.', '댓글란에 씁니다.', '병합기를 씁니다.']) assert.deepEqual(languageFailures(text, 'ko'), [], `${text} has a different word`);
  });

  it('fails no rule for the text of a code span and counts it as one word', () => {
    const span = '`the verifier may stop; it doesn\'t. And. The fix pass; 병합 댓글`';
    for (const [language, before, after] of [['en', 'Call', 'here.'], ['ko', '여기서', '봅니다.']] as const) {
      assert.deepEqual(languageFailures(`${before} ${span} ${after}`, language, { sentences: 1 }), [], language);
    }
    assert.deepEqual(languageFailures(`${sentence(24, 'word').slice(0, -1)} ${span}.`, 'en'), []);
    assert.deepEqual(languageFailures(`${sentence(25, 'word').slice(0, -1)} ${span}.`, 'en'), ['sentence-length']);
    assert.deepEqual(languageFailures('Call ``a ` b; c`` here.', 'en'), [], 'a span of 2 backticks');
    assert.deepEqual(languageFailures('Call `a; b here.', 'en'), ['semicolon'], 'one backtick opens no span');
  });

  it('gives each failed rule once, in the order of the rules', () => {
    assert.deepEqual(languageFailures('It doesn\'t stop; the verifier should stop; the writer may stop. And again.', 'en', { characters: 10, sentences: 1 }), ['length', 'sentences', 'word', 'semicolon', 'contraction', 'name']);
  });
});
