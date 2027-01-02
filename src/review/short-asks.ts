/**
 * The section of the writer's task that asks for the short texts of the
 * form `requests` (R13, R14, TD4 of the review that gives requests). The
 * role prompt of the writer has the same bytes for the 2 forms, so this
 * section defines the part `short`, gives its limits and the rules of its
 * language, and says which statements of the role prompt do not apply to
 * it. The limits and the lists of words come from `language-rules.ts`,
 * which the engine counts with, so the task and the check are one reading.
 * The fixed words of the form that the task quotes come from
 * `requests-words.ts`, so the task names the words that the review shows.
 *
 * The text is a prompt: a change to it changes what a writer is asked.
 */
import type { ReviewState } from '../checkpoint/review-fold.ts';
import type { ScopeState } from '../checkpoint/events.ts';
import { heldConditions, maxShortLook } from './explanation-checks.ts';
import { decisionFactsOf, findingsToExplain, shortCheckInputOf } from './explanation.ts';
import { englishModals, englishNames, koreanNames, primarySubtag, sentenceWords, shortLimits } from './language-rules.ts';
import { counted, idList } from './markdown.ts';
import { countedText, requestsWords, type Counted, type RequestsWords } from './requests-words.ts';
import { confirmedInPart, rankedFindings } from './state.ts';
import type { ShortField } from './vocabulary.ts';

const quoted = (words: readonly string[]): string => words.map((word) => `"${word}"`).join(', ');

/** Each form of `text` that the review shows for one of the numbers, quoted, once when 2 numbers have one form. */
const formsShown = (text: Counted, numbers: readonly number[]): string => [...new Set(numbers.map((n) => `"${countedText(text, n)}"`))].join(' or ');

/** The line on the findings to explain that are confirmed in part, with the words that the review shows for them (R5, R7 of the unconfirmed part of a merged finding); none when there is no such finding. */
function inPartLine(review: ReviewState, ids: readonly string[], fixed: RequestsWords): string[] {
  const parts = rankedFindings(review).flatMap((entry) => {
    const part = ids.includes(entry.finding.id) ? confirmedInPart(entry) : null;
    return part === null ? [] : [{ id: entry.finding.id, open: part.unconfirmed.length, unexamined: part.unconfirmed.filter(({ resolution }) => resolution.unverified).length }];
  });
  if (parts.length === 0) return [];
  const one = parts.length === 1;
  const unexamined = parts.map((part) => part.unexamined).filter((n) => n > 0);
  const sentence = unexamined.length === 0 ? '' : `, and the sentence ${formsShown(fixed.partNotExamined, unexamined)} after your text for a part that no verifier examined`;
  return [`- ${one ? 'The finding' : 'The findings'} ${idList(parts.map((part) => part.id))} ${one ? 'is' : 'are'} confirmed in part. In \`title\`, \`problem\` and \`fix\` or \`ask\`, state as a fact only what is confirmed, and ask in \`unconfirmed\` about the part that is not. The review shows the words ${formsShown(fixed.partNotConfirmed, parts.map((part) => part.open))} beside the title${sentence}.`];
}

/** The limit of one short text in words, from the limits the engine counts; the words of a sentence only in English, which alone has that limit. */
function limitWords(field: ShortField, english: boolean): string {
  const limits: { readonly characters: number; readonly sentences?: number; readonly englishWords?: number } = shortLimits[field];
  const size = [...(limits.sentences === undefined ? [] : [counted(limits.sentences, 'sentence', 'sentences')]), `${String(limits.characters)} characters`].join(' and ');
  return `${size} at most${english && limits.englishWords !== undefined ? `, with ${String(limits.englishWords)} words at most in a sentence` : ''}`;
}

/** Which findings a field that can be null is due for: the ids, or none. */
const dueFor = (ids: readonly string[], none: string): string => (ids.length === 0 ? none : `Give it for ${idList(ids)}, and give null for each other finding.`);

/** The rules that hold in each language, which no program counts. */
const commonRules = [
  '- A paragraph has 6 sentences at most and one topic.',
  '- A sentence is in the active voice and names who acts.',
  '- No text has a metaphor or an idiom. Use the plain word.',
  '- One word names one thing in all the texts of `short`.',
] as const;

/** The line of a verdict in the words to use: each way deep-review checked a finding, as the form says it in `fixed`, with the finding that no verifier examined last. */
function verdictLine({ checked: { 'not-examined': notExamined, ...examined } }: RequestsWords): string {
  return `- A verdict: ${quoted(Object.values(examined))} or "${notExamined}".`;
}

/** The names of deep-review that a reader of the pull request does not know, each with the words to use in English. */
const englishWordsFor = (fixed: RequestsWords): string[] => [
  '- A part of deep-review, such as the verifier, the decider, the assessor, the finder, the fixer or the writer: "deep-review".',
  '- The fix pass: "deep-review makes the fixes".',
  verdictLine(fixed),
  '- The person with the right to decide: "engineer".',
  '- A departure: "a fix against a written rule".',
  '- A finding left as is: deep-review "asks for no fix".',
  '- The ledger or the checkpoint: "the record of the run".',
];

/** The same names with the words to use in Korean. */
const koreanWordsFor = (fixed: RequestsWords): string[] => [
  '- A part of deep-review, such as the verifier, the decider, the assessor, the finder, the fixer or the writer: "deep-review".',
  '- The fix pass: "deep-review가 수정합니다".',
  verdictLine(fixed),
  '- The person with the right to decide: "엔지니어".',
  '- A departure: "적힌 규칙과 다른 수정".',
  '- A finding left as is: "수정을 요청하지 않음".',
  '- The ledger or the checkpoint: "실행 기록".',
  '- A pull request, a merge and a comment: "PR", "머지" and "코멘트".',
];

/** The rules of the language of `short`, those the engine counts first, for the language the writer writes in (R14): English, Korean, or another, which has only the rules that do not depend on English. `fixed` has the words of the form in that language. */
function languageAsks(language: string, fixed: RequestsWords): string[] {
  const primary = primarySubtag(language);
  const countedLine = 'The engine counts these rules in each text of `short`, and the record of the run keeps each failure. A code span counts as one word, and no word in it is a failure:';
  if (primary === 'en') {
    return [
      countedLine,
      '',
      `- A sentence has ${String(sentenceWords.en)} words at most. A sentence that tells the reader to do something has 20 words at most.`,
      `- No text has one of these words: ${quoted(englishModals)}.`,
      '- No text has a semicolon.',
      '- No text has a contraction, such as "don\'t" or "it\'s".',
      `- No text has one of these names: ${quoted(englishNames)}.`,
      '',
      'Keep these rules too:',
      '',
      '- A verb is in the simple present, the simple past, the future with "will", the imperative or the infinitive.',
      ...commonRules,
      '',
      'Use these words for the things of deep-review:',
      '',
      ...englishWordsFor(fixed),
    ];
  }
  if (primary === 'ko') {
    return [
      countedLine,
      '',
      `- A sentence has ${String(sentenceWords.ko)} word units (어절) at most and says one thing.`,
      '- No text has a semicolon.',
      `- No text has one of these names: ${quoted(koreanNames)}.`,
      '',
      'Keep these rules too:',
      '',
      '- A sentence ends with a predicate.',
      '- No sentence drops a particle or an ending.',
      '- Use the words of an engineer who speaks Korean, and a plain word where a figurative word is possible.',
      ...commonRules,
      '',
      'Use these words for the things of deep-review:',
      '',
      ...koreanWordsFor(fixed),
    ];
  }
  return [
    countedLine,
    '',
    '- No text has a semicolon.',
    '',
    'Keep these rules too:',
    '',
    '- A sentence is short and says one thing.',
    ...commonRules,
    '- Name no part of deep-review, such as a worker, its fix pass or its ledger: say "deep-review", or say what the thing means for the reader.',
  ];
}

/**
 * The section "The short form of the review" of the task of an answer of
 * version 6: who reads the short texts, which statements of the role
 * prompt do not apply to them, what each field says with its limit and the
 * ids it is due for, and the rules of the language. The ids come from the
 * facts the engine checks the answer against (`shortCheckInputOf`,
 * `decisionFactsOf`).
 */
export function shortAsks(review: ReviewState, scope: Pick<ScopeState, 'files'>, language: string): string[] {
  const ids = findingsToExplain(review);
  const facts = decisionFactsOf(review);
  const { accepted, openChoices, unconfirmed } = shortCheckInputOf(review, scope);
  const held = heldConditions(review).map((entry) => `\`${entry.condition}\``);
  const having = (test: (id: string) => boolean): string[] => ids.filter(test);
  const primary = primarySubtag(language);
  const fixed = requestsWords(language);
  const limit = (field: ShortField): string => limitWords(field, primary === 'en');
  const fixes = having((id) => facts.get(id)?.decision === 'fix');
  const asks = having((id) => facts.get(id)?.decision === 'ask');
  return [
    '### The short form of the review',
    '',
    'The review on the pull request of this run shows only the texts of the part `short`. Its reader is an engineer who did not run the review and does not know deep-review. This reader wants to know what to do and what to decide. The run keeps your whole answer in its record, so write the nine other parts as your role prompt defines them, and write `short` too.',
    '',
    'Your role prompt makes four statements that are correct for the nine other parts and that do not apply to `short`:',
    '',
    '- It says that being understood comes before being short. In `short`, the limits come first: select what to say, so that a reader understands it within the limit.',
    '- It says that the size of a text is a guide and that no check holds a text to a length. In `short`, each size is a limit, and the engine counts it.',
    '- It says that the engine does not judge how a text is written. In `short`, the engine counts the rules of the language below.',
    '- It says that the review on the pull request posts the nine parts in their order. The review of this run posts the texts of `short`, and it shows a text of a different part only when `short` does not have the text.',
    '',
    'Give these fields in `short`:',
    '',
    `- \`change\`: what the change does, and why when the change says why. ${limit('change')}. This text is about the change as submitted, so name no finding and no candidate.`,
    `- \`look\`: the places where an engineer must look, ${String(maxShortLook)} items at most. Give each item its \`path\`, which is a file at the head or a file that the change removes, from the root of the repository. Give its \`name\`, a name from the code in that file, or null when no name helps. Give its \`text\`: what goes wrong for a user or an engineer if the change is wrong there. ${limit('text')}. Give its \`condition\`, or null. ${held.length === 0
      ? 'No condition is true for this change, so give each `condition` null.'
      : `${held.length === 1 ? 'This condition is' : 'These conditions are'} true for this change: ${held.join(', ')}. Give one item for each of them, with its name in \`condition\`, and give null in each other item. When you give \`unexplained\` for a condition in \`conditions\`, it needs no item here.`} ${review.assessment?.kind === 'recorded' ? 'Take the other items from the reasons for the grade of the risk.' : 'Take the other items from the code of the change.'}`,
    unconfirmed === 0
      ? '- `risk`: this run has no fact not confirmed of the risk, so give it empty.'
      : `- \`risk\`: one sentence for ${unconfirmed === 1 ? 'the one fact' : `each of the ${String(unconfirmed)} facts`} not confirmed of the risk, in the order of your task. ${limit('risk')} for each. The review shows it after the words "${fixed.unconfirmedRisk}".`,
    ids.length === 0
      ? '- `findings`: the review asks about no finding, so give it empty.'
      : `- \`findings\`: one entry for each of these ${counted(ids.length, 'finding', 'findings')}, by its \`id\`, and for no other: ${idList(ids)}. When you give \`unexplained\` for a finding in the part \`findings\`, give it no entry here.`,
    accepted.length === 0
      ? '- `accepted`: the change accepts no critical or major finding, so give it empty.'
      : `- \`accepted\`: one entry for each of these ${counted(accepted.length, 'finding', 'findings')}, by its \`id\`, and for no other: ${idList(accepted)}. deep-review asks for no fix of them, because the change says that it accepts the result, and the review says so before your \`text\`. In \`text\`, say what goes wrong and what the change states. ${limit('text')}.`,
    ...(ids.length === 0 ? [] : [
      '',
      'Give these fields in an entry of `short.findings`:',
      '',
      `- \`title\`: the result that a user or an engineer sees, and not the code that causes it. ${limit('title')}.`,
      `- \`problem\`: what goes wrong, for whom, and in which condition. Name a thing from the code by what it does, and give its identifier in parentheses. ${limit('problem')}.`,
      `- \`unconfirmed\`: the fact that deep-review did not confirm, as a question that the author of the change can answer. ${limit('unconfirmed')}. ${dueFor(having((id) => (facts.get(id)?.unconfirmed ?? null) !== null), 'No finding needs it, so give null.')}`,
      ...inPartLine(review, ids, fixed),
      ...(fixes.length === 0 ? ['- `fix`: null in each entry, because deep-review decided no fix.'] : [
        `- \`fix\`, for a finding decided \`fix\` (${idList(fixes)}), with \`ask\` null. Give:`,
        `  - \`request\`: what to change, as an instruction to the engineer. ${limit('request')}.`,
        primary === 'ko'
          ? `  - \`done\`: one condition that a reader can test, such as a test that passes, as a full sentence. The review shows it after the words "${fixed.complete.thread}". ${limit('done')}.`
          : `  - \`done\`: one condition that a reader can test, such as "the 2 tests are on the branch and pass.". The review shows it after the words "${fixed.complete.thread}", and the two make one sentence. ${limit('done')}.`,
        `  - \`departure\`: the written rule, the fact against it, and what the fix does. ${limit('departure')}. ${dueFor(having((id) => facts.get(id)?.departs === true), 'No fix goes against a written rule, so give null.')}`,
        `  - \`choice\`: each choice that the decision did not settle, and what each side of it means. ${limit('choice')}. ${dueFor(having((id) => openChoices.has(id)), 'No fix has such a choice, so give null.')}`,
      ]),
      ...(asks.length === 0 ? ['- `ask`: null in each entry, because deep-review asks no question.'] : [
        `- \`ask\`, for a finding decided \`ask\` (${idList(asks)}), with \`fix\` null. Give:`,
        `  - \`question\`: what the engineer must decide. ${limit('question')}.`,
        `  - \`options\`: one for each option of the decision, by its \`number\`. Say what the option \`means\`, what it \`cost\`s, and the \`rule\` from then on. ${limit('means')} for each of the 3 texts.`,
        `  - \`recommendation\`: why deep-review recommends its option. ${limit('recommendation')}.`,
      ]),
    ]),
    '',
    'No text of `short` is empty, and no text of `short` has the word CONFIRMED, PLAUSIBLE or REFUTED, also not in `unconfirmed`. The review says in other words how deep-review checked a finding. An entry that fails one of these 2 checks, or that does not agree with the lists above, goes back to a new writer one time, as each other part does.',
    '',
    ...languageAsks(language, fixed),
    '',
  ];
}
