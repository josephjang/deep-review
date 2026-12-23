/**
 * The rules of the language that code can count, for a text of the form
 * `requests` (R14, TD7 of the review that gives requests): the length of
 * a text and of its sentences, the words of a condition or a wish, the
 * semicolon, the contraction, and the names of the parts of deep-review
 * that a reader of the pull request does not know. The check counts and
 * parses no sentence, so it gives the same result for each run, and it
 * gives a wrong failure in known cases: an abbreviation with a period,
 * such as "e.g.", ends a sentence for it.
 *
 * The engine applies it to the short texts of the writer, whose failures
 * the record keeps (M5), and a test applies it to each fixed word of the
 * form. A failure removes no text and starts no second writer (PD16).
 */
import { codeSpans } from './markdown.ts';
import { languageRules, type LanguageRule, type ShortField } from './vocabulary.ts';

/** The limits of one text (Table 6 of the requirements): its characters, its sentences and, for a text with a limit of its own, the words of a sentence in English. */
export interface TextLimits {
  readonly characters?: number;
  readonly sentences?: number;
  readonly englishWords?: number;
}

/** The limits of each short text of the writer (Table 6 of the requirements), by its field. The task of the writer gives them, and the engine counts them (TD12). */
export const shortLimits = {
  change: { characters: 400, sentences: 2 },
  text: { characters: 300 },
  risk: { characters: 200, sentences: 1 },
  title: { characters: 120, sentences: 1 },
  problem: { characters: 600 },
  unconfirmed: { characters: 300 },
  request: { characters: 300, englishWords: 20 },
  done: { characters: 200, sentences: 1, englishWords: 16 },
  departure: { characters: 400 },
  choice: { characters: 300 },
  question: { characters: 300 },
  means: { characters: 200 },
  cost: { characters: 200 },
  rule: { characters: 200 },
  recommendation: { characters: 300 },
} as const satisfies Readonly<Record<ShortField, TextLimits & { readonly characters: number }>>;

/** The primary subtag of a language tag in lower case, as `ko` of `ko-KR`, read as `pullRequestWords` reads it. The rules here, the task of the writer and the fixed words of the form `requests` all read a tag with it, so one tag gives one language to each. */
export const primarySubtag = (language: string): string => language.split('-')[0]!.toLowerCase();

/** What takes the place of a code span before the count: one word, which fails no rule. */
const spanWord = 'code';

/**
 * The end of a sentence: a period, a question mark or an exclamation mark
 * that is before a space, a bracket, a quotation mark or `**`, or at the
 * end of the text; a full-width stop of Japanese or Chinese, which no
 * space follows, before any character; each with the closing marks after
 * it; or a line break.
 */
const sentenceEnd = /(?:[.?!]+(?=\s|$|[()[\]{}"'“”‘’«»「」『』]|\*\*)|[。！？．]+)(?:[)\]}"'”’»」』）］｝】》〉]|\*\*)*|\n/gu;

/** A semicolon, or the full-width one of Japanese and Chinese. */
const semicolon = /[;；]/u;

/** A run of characters that has a letter or a number, so a mark alone is no sentence. */
const hasWord = /[\p{L}\p{N}]/u;

const words = (sentence: string): number => sentence.split(/\s+/u).filter((word) => word !== '').length;

/** The words of a sentence in English and the word units (어절) of a sentence in Korean at most. */
export const sentenceWords = { en: 25, ko: 20 } as const;

/** The words that say a thing is possible, wished or expected, which the rules for English refuse. The task of the writer names them. */
export const englishModals = ['may', 'might', 'should', 'shall', 'would', 'could'] as const;

/** A contraction: a word that ends in n't, 're, 'll, 've or 'd, I'm, and 's after a word that has no possessive with 's, such as it's, let's or who's. A possessive, such as "the author's", is none. */
const englishContraction = /\b(?:\p{L}+n['’]t|\p{L}+['’](?:re|ll|ve|d)|I['’]m|(?:it|that|there|let|what|who|here|where|how|he|she)['’]s)\b/iu;

/** The names of the parts of deep-review in English (the list below Table 7 of the requirements), found in upper or lower case, in the singular or the plural. The task of the writer names them in the singular. */
export const englishNames = ['verifier', 'decider', 'assessor', 'fixer', 'the finder', 'the writer', 'fix pass', 'left as is', 'the ledger', 'the checkpoint'] as const;

/** The particles that follow a Korean noun, but for the copula. 란 follows a vowel alone, so 댓글란, the field of a comment, is a different word. 하고 after 병합 is the verb 병합하다. */
const koreanCaseParticles = ['은', '는', '이', '가', '을', '를', '과', '와', '의', '에', '에서', '에게', '에게서', '한테', '한테서', '께', '께서', '로', '으로', '로서', '으로서', '로써', '으로써', '도', '만', '까지', '부터', '보다', '마다', '처럼', '조차', '밖에', '나', '라도', '들', '(?<![글합])란', '랑', '(?<!병합)하고', '든', '든지', '야', '야말로', '뿐', '만큼', '마저', '대로', '에겐'];

/** The forms of the copula 이다 after a noun, which Korean grammar counts among the particles. A form such as 이며 is here without its 이, which is one of the particles above, because the form has no 이 after a vowel, as in 작업자며. 기 is here only after 이, so 병합기, a machine that merges, is a different word. */
const koreanCopula = ['입니다', '입니까', '다', '며', '고', '면', '라면', '라는', '라고', '라서', '어서', '여서', '지만', '므로', '인', '인데', '인지', '일', '었습니다', '였습니다', '었다', '였다', '었던', '였던', '임', '거나', '면서', '에요', '예요', '(?<=이)기'];

/** What can follow a Korean noun in the same word: its particles, none or more, with the copula among them. A verb made from the noun, such as 병합하다, is a different word, so no form of 하다 or 되다 is here. */
const koreanParticles = `(?:${[...koreanCaseParticles, ...koreanCopula].join('|')})*`;

/** The names of the parts of deep-review in Korean, and the 3 words that an engineer writes in a different way, each found as a full word that a particle can follow. The task of the writer names them. */
export const koreanNames = ['작업자', '수정 단계', '체크포인트', '풀 리퀘스트', '병합', '댓글'] as const;

/** Any of `list` as a full word of English, in upper or lower case, with `ending`, a pattern, after it. */
const englishWord = (list: readonly string[], ending = ''): RegExp => new RegExp(`\\b(?:${list.join('|')})${ending}\\b`, 'iu');

/** The ending of a plural, which a name can have: "verifiers" and "fix passes" are the names too. */
const pluralEnding = '(?:e?s)?';

/** What a language adds to the 3 rules that each language has. */
interface LanguageLists {
  /** The words of a sentence at most. */
  readonly sentenceWords: (limits: TextLimits) => number;
  readonly fails: readonly (readonly [rule: LanguageRule, pattern: RegExp])[];
}

/** The lists of each language that has them, by the primary subtag of its tag; a different language gets the rules `length`, `sentences` and `semicolon` alone. */
const lists: Readonly<Record<string, LanguageLists>> = {
  en: { sentenceWords: (limits) => limits.englishWords ?? sentenceWords.en, fails: [['word', englishWord(englishModals)], ['contraction', englishContraction], ['name', englishWord(englishNames, pluralEnding)]] },
  ko: { sentenceWords: () => sentenceWords.ko, fails: [['name', new RegExp(`(?<!\\p{Script=Hangul})(?:${koreanNames.join('|')})${koreanParticles}(?!\\p{Script=Hangul})`, 'u')]] },
};

/** The sentences of `text`, whose code spans the caller replaced. */
const sentencesOf = (text: string): string[] => text.split(sentenceEnd).filter((sentence) => hasWord.test(sentence));

/**
 * The rules of the language that `text` fails, each once and in the order
 * of `languageRules`, in `language`, a tag such as `ko-KR`, and with
 * `limits`. A code span counts as one word and fails no rule, but its
 * characters count for `length`.
 */
export function languageFailures(text: string, language: string, limits: TextLimits = {}): LanguageRule[] {
  const plain = text.replaceAll(codeSpans, spanWord);
  const sentences = sentencesOf(plain);
  const list = lists[primarySubtag(language)];
  const failed = new Set<LanguageRule>();
  if (limits.characters !== undefined && [...text].length > limits.characters) failed.add('length');
  if (limits.sentences !== undefined && sentences.length > limits.sentences) failed.add('sentences');
  if (semicolon.test(plain)) failed.add('semicolon');
  if (list !== undefined) {
    if (sentences.some((sentence) => words(sentence) > list.sentenceWords(limits))) failed.add('sentence-length');
    for (const [rule, pattern] of list.fails) if (pattern.test(plain)) failed.add(rule);
  }
  return languageRules.filter((rule) => failed.has(rule));
}
