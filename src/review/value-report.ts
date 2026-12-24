/**
 * The review value in the report (R11 of the review value of a finding):
 * the field `Review value` in the block of each finding that the valuer
 * got, from `reviewValueOf`, and the paragraph that explains it once,
 * before the first block that has it. The field gives the value that
 * applies and who gave it, then one sentence for each fact and for the
 * part `response`, each fact with its basis. The field of a finding whose
 * entry the engine refused gives the reason in place of the sentences.
 */
import type { StatementSource } from '../checkpoint/events.ts';
import type { RunState } from '../checkpoint/fold.ts';
import { reviewValueOf, type FindingValue, type ValueFacts } from '../checkpoint/value-state.ts';
import { holds } from '../related/names.ts';
import { shownCommitLength, sourceSpan } from '../related/scope.ts';
import { closedText, inlineText, sentenceText } from './markdown.ts';
import { valueSentences, type Severity } from './vocabulary.ts';

/** What the review value means, once in the report, before the first block with the field; code read the part `response`, and no worker judged the size of the response (PD22 of the review value of a finding). */
export const reviewValueParagraph = 'The review value of a finding says whether what the review asks about it is worth the time of its reader: `high` or `low`. Code reads the value from the severity and from three facts that a model gave and that no verifier examined: whether the change already states the result (`not-stated` or `already-stated`), whether this change can remove the defect (`removes`) or only limit it (`limits`), and where the evidence is that a reader must open (`cited-lines`, `other-code` or `outside-fact`). That place is the part `check` of the action cost, which is what the request costs its reader. The other part, `response`, says what the review asked for: an edit (`edit`) or an answer (`answer`). Code read it from the decision, and no worker judged the size of the response. No other part of the review uses the review value.';

/** Where the words of a statement are, as the sentence of `already-stated` names the place after `in`. The record says that the words are in the title or in the description of the pull request, and the title is in the scope of the run, so the words are in the description when the title does not hold them. */
function placeOf(source: StatementSource, quote: string, title: string | null): string {
  switch (source.kind) {
    case 'pull-request':
      return title !== null && holds(title, quote) ? 'the title of the pull request' : 'the description of the pull request';
    case 'commit':
      return `a commit message of the change (${source.commit.slice(0, shownCommitLength)})`;
    case 'file':
      return source.part === 'document' ? `the document ${sourceSpan(source.path)}` : `a ${source.part} in the file ${sourceSpan(source.path)}`;
  }
}

/** The added information in its sentence: with the basis when the change states nothing, and with the statement as code and its source in place of the basis when it does. */
function addedInformationWords(given: ValueFacts['addedInformation'], title: string | null, told: (text: string) => string): string {
  if (given.value === 'not-stated') return `${valueSentences.addedInformation['not-stated']} ${told(given.basis)}`;
  // The record keeps the quote as the model gave it; the report shows it on one line, with no blanks at its ends.
  const shown = inlineText(given.quote).trim();
  // A quote that ends a sentence keeps its own stop, as `sentenceText` reads it.
  const span = `${sourceSpan(shown)}${sentenceText(shown) === shown ? '' : '.'}`;
  return valueSentences.addedInformation[given.older ? 'already-stated-before' : 'already-stated'](placeOf(given.source, given.quote, title), span);
}

/** The 4 sentences of a finding with facts, in the order of Table 7: the 3 facts, then the part `response`. */
const factWords = (facts: ValueFacts, response: FindingValue['response'], title: string | null, told: (text: string) => string): string => [
  addedInformationWords(facts.addedInformation, title, told),
  `${valueSentences.actionability[facts.actionability.value]} ${told(facts.actionability.basis)}`,
  `${valueSentences.check[facts.actionCost.check]} ${told(facts.actionCost.basis)}`,
  valueSentences.response[response],
].join(' ');

/**
 * The field `Review value` of the finding `id`, in the one of its 6 forms
 * that applies (R11), or null for a finding with none: the value of the
 * facts, with the severity as the reason for a critical finding; the
 * value of a person, with the time, the note and what deep-review read; or
 * no value, for a finding whose entry the engine refused, until a person
 * records one. `said` quotes the text of a worker or a person as the rest
 * of the block does, and each such text is closed, so a sign of Markdown
 * in it changes none of the words after it.
 */
export function reviewValueField(state: RunState, id: string, severity: Severity, said: (text: string) => string): string | null {
  const value = reviewValueOf(state.review!, id);
  if (value === null) return null;
  const told = (text: string): string => closedText(sentenceText(said(text)));
  const { facts, person, fromFacts, refused } = value;
  const recorded = person === null ? null : `Review value: \`${person.value}\`, recorded by a person on ${person.at}.${person.note === null ? '' : ` Note: ${told(person.note)}`}`;
  if (facts === null) return `${recorded ?? 'Review value: none.'} A model gave no valid facts for this finding: ${told(refused)}`;
  const words = factWords(facts, value.response, state.scope?.pullRequest?.title ?? null, told);
  const unexamined = 'A model gave these facts, and no verifier examined them.';
  const because = severity === 'critical' ? ', because the severity is `critical`' : '';
  if (recorded === null) return `Review value: \`${fromFacts}\`${because}. ${unexamined} ${words}`;
  return because === ''
    ? `${recorded} deep-review read \`${fromFacts}\` from these facts, which a model gave and no verifier examined: ${words}`
    : `${recorded} deep-review read \`${fromFacts}\`${because}. ${unexamined} ${words}`;
}
