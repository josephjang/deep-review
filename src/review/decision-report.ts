/**
 * The report's account of the decision step (R8 of the decision step; R6
 * of the report for the person), rendered from the fold alone like the
 * rest of the report, in the block of each finding: what it decided and
 * why, the plan of a fix and the rule it goes against, the options of a
 * question, and the answer a person gave (R10 of answers) or the command
 * that answers. A run configured before the decision step has none of
 * these. The block also gives the origin of the finding, from `originOf`
 * (R10 of the origin of a finding), which a run that decided before the
 * origin existed has none of. Above the decision, a line gives the demand
 * when a setting or a person's origin makes it differ from the decision
 * (R14, R20, R21 of what a review asks).
 */
import { answerWords, madeTheEdit, originOf, passOf, standingAnswer, type PersonOriginOf, type RecordedAnswer } from '../checkpoint/answer-state.ts';
import type { CandidateChoice, RecordedDecision } from '../checkpoint/events.ts';
import { appliedOptionOf, lastFixesAnswerOf } from '../checkpoint/fix-state.ts';
import { demandOf, responseOf } from '../checkpoint/demand-state.ts';
import type { ReviewState } from '../checkpoint/review-fold.ts';
import { layerWords } from '../config/settings.ts';
import { lastFixAnswer } from './fix-report.ts';
import { codeSpan, findingNamed, findingWords, inlineText, quoted, sentenceText as sentence } from './markdown.ts';
import { terminalQuoted } from './shell.ts';
import { answerArguments, answerCommand, optionLine } from './needs.ts';
import { choicesShown } from './state.ts';
import { leaveReasonWords, settledChoiceWords } from './vocabulary.ts';

/** The words for a left finding's reason, naming the finding that supersedes one by its number. */
export const leaveWords = (leave: NonNullable<RecordedDecision['leave']>, numbers: ReadonlyMap<string, number>): string => (leave.supersededBy === null ? leaveReasonWords[leave.reason] : `${leaveReasonWords[leave.reason]} by ${findingNamed(numbers, leave.supersededBy)}`);

/** A standing answer as the report says it after its label: the answer, when it was recorded, what applied it, `held` when the tree held it, and its note. */
function answerSummary(review: Pick<ReviewState, 'answerPasses'>, standing: RecordedAnswer, held: string): string {
  return `${answerWords(standing.answer)} on ${standing.at}; ${appliedWords(review, standing, held)}${standing.note === null ? '' : `. Note: ${inlineText(standing.note)}`}`;
}

/**
 * Whether the tree holds an ask's default (R7 of the brief of a run): one
 * that keeps the code does; one that edits it does once the fix pass
 * applied it or found it applied, and never in a run that only reviewed,
 * whatever an answer pass did with a person's answer after. An answer of
 * another option the tree holds took its place.
 */
export function defaultInPlace(review: Pick<ReviewState, 'answers' | 'fix'>, decision: Extract<RecordedDecision, { decision: 'ask' }>): boolean {
  const standing = standingAnswer(review, decision.id);
  if (standing !== null && standing.appliedBy !== null) return standing.answer.kind === 'option' && standing.answer.option === decision.ask.applied;
  if (!appliedOptionOf(decision.ask).edits) return true;
  const fixes = review.fix === null ? null : lastFixesAnswerOf(review.fix, decision.id);
  return fixes !== null && madeTheEdit(fixes.finding.status);
}

/** What applied a standing answer, as the report says it: the fix pass, an answer pass and when it was opened, the tree that held it already, or nothing yet. */
function appliedWords(review: Pick<ReviewState, 'answerPasses'>, answer: RecordedAnswer, held: string): string {
  const by = answer.appliedBy;
  if (by === null) return 'not yet applied';
  if (by === 'tree') return held;
  switch (by.phase) {
    case 'fixes':
      return 'applied by the fix pass';
    case 'answer': {
      const pass = passOf(review, by.key);
      if (pass === null) throw new Error(`Answer ${answer.id} is applied by ${by.key}, which no answer pass has`);
      return `applied by the answer pass of ${pass.at}`;
    }
  }
}

/**
 * How a person runs the answer command (R9, PD5 of the skill surface
 * corrections): at a terminal, `deep-review` is the engine this report's
 * writer ran, named by its path, since no executable of that name is
 * installed; through the skill, the agent runs it. Said once, in the
 * facts of the run, so each command of the brief keeps the short name a
 * reader cites and no other part names a local path. The example names
 * the run as every command of the report does (R7 of the report for the
 * person).
 */
export const answerAtTerminal = (engineEntry: string, run: string): string =>
  `At a terminal, type a command of this report from the repository with the engine that wrote the report in place of \`deep-review\`: ${codeSpan(`node ${terminalQuoted(engineEntry)} ${answerArguments(run, '<number>', '--option <n>')}`)}, with \`--accept\` or \`--reject\` in place of \`--option <n>\` for a departure. Through the deep-review skill, ask the agent to answer the finding with the option you choose.`;

/** What a decision's text can name, for its quotes: the run its commands name, the number of each finding, and the scratch directories of the run's workers, which each quote writes `<scratch>`. */
export interface DecisionQuote {
  readonly run: string;
  readonly numbers: ReadonlyMap<string, number>;
  readonly own: number;
  readonly scratch: readonly string[];
  /** Whether the run reviewed a pull request, whose next review gets the origins of a person (R22 of what a review asks). */
  readonly pullRequest: boolean;
}

/**
 * The lines of a decision on the choices it makes (R6, PD8, PD9 of the
 * settled choice): for each choice it settles, the choices of the
 * candidates' verifiers it answers, then the settled choice, the step in
 * words and its source; then each choice a verifier left to the author
 * that it does not settle, with that deep-review did not settle it.
 */
function choiceLines(choices: readonly CandidateChoice[], settled: RecordedDecision['settled'], said: (text: string) => string): string[] {
  return choicesShown(choices, settled).flatMap((shown) => [
    ...shown.verifiers.map((choice) => `The verifier's choice for the author${shown.settled === null ? ', which deep-review did not settle' : ''}: ${said(choice)}`),
    ...(shown.settled === null ? [] : [`Settled choice: ${settledChoiceWords(said(shown.settled.choice), shown.settled.by, said(shown.settled.source))}`]),
  ]);
}

/**
 * The lines of a finding's block on its origin (R10, R7 of the origin of
 * a finding), from `originOf`: the value that applies and who recorded
 * it, deep-review with its basis, or a person with the time the ledger
 * recorded, as the line of an answer gives it, so two origins of one day
 * show which is later, the note and what deep-review recorded with its
 * basis; then the note of an added line when it shows. A carried origin
 * names the finding and the run of the earlier judgment, and the reason
 * of the match (R24 of what a review asks). None for a finding with no
 * origin.
 */
function originLines(review: ReviewState, id: string, said: (text: string) => string): string[] {
  const origin = originOf(review, id);
  if (origin === null) return [];
  const basis = sentence(said(origin.decider.basis));
  const { person } = origin;
  const carried = person?.carried ?? null;
  const matched = carried === null ? '' : ` deep-review matched that finding to this one: ${sentence(said(carried.reason))}`;
  const first = person === null
    ? `Origin: \`${origin.value}\`, recorded by deep-review. ${basis}`
    : `Origin: \`${origin.value}\`, ${personOriginBy(person)}.${person.note === null ? '' : ` Note: ${sentence(said(person.note))}`}${matched} deep-review recorded \`${origin.decider.value}\`: ${basis}`;
  return [first, ...(origin.addedLine ? ['Check this origin: the change added the line of this finding.'] : [])];
}

/** Who recorded a person's origin, as the report names it: a person on the time the ledger recorded, and for a carried origin the finding and the run of the earlier judgment (R24 of what a review asks). */
export const personOriginBy = (person: PersonOriginOf): string => `recorded by a person on ${person.at}${person.carried === null ? '' : ` for finding ${String(person.carried.number)} of run ${person.carried.run}`}`;

/** What a new review gets of the origins of a person: a run of a pull request names the review that gets them, and a run of no pull request says that none does (R20, R21 of what a review asks). */
const nextReviewWords = (pullRequest: boolean, fix: boolean): string => (pullRequest ? `A new review of the pull request${fix ? ' with `--fix`' : ''} gets this origin.` : 'A new review does not get this origin.');

/**
 * Whether a person's origin lifted the setting from the finding `id`
 * (R21 of what a review asks): a person recorded in this run an origin
 * other than `existing`, which no setting leaves. A carried origin is not
 * one of this run, and a person's answer lifts a setting too (R9), with
 * no origin of a person.
 */
function originLifts(review: ReviewState, id: string): boolean {
  const origin = originOf(review, id);
  const person = origin?.person ?? null;
  return origin !== null && person !== null && person.carried === null && origin.value !== 'existing';
}

/**
 * The line of a finding's block on its demand, when it differs from what
 * the decision says (R14, R20, R21 of what a review asks): a person's
 * origin contradicts the decision; a person's origin made the demand an
 * edit after the fix plan left the finding by a setting; a setting leaves
 * the finding; or a setting does not, since the fix of this finding
 * removes a finding the review asks for (R8). None otherwise, and none
 * when a person's answer made the demand an edit after the fix plan, which
 * the answer's own line gives.
 */
function demandLines(review: ReviewState, id: string, quote: DecisionQuote): string[] {
  const demand = demandOf(review, id);
  const value = originOf(review, id)?.value;
  if (demand.reason === 'contradicted') return [`No decision applies: a person recorded the origin \`${value ?? ''}\`, and the decision says that the change did not make the defect. ${nextReviewWords(quote.pullRequest, false)}`];
  if (review.fix !== null && demand.kind === 'edit' && lastFixAnswer(review, review.fix, id).outcome === 'left by a setting') {
    return originLifts(review, id) ? [`Asked of this change after the fix plan: a person recorded the origin \`${value ?? ''}\` after the fix plan left this finding by a setting, so no fixer saw it. ${nextReviewWords(quote.pullRequest, true)}`] : [];
  }
  if (demand.setting !== null) {
    const { name, value: response, layer } = demand.setting;
    return [`Not asked of this change: ${codeSpan(name)} is ${codeSpan(response)} (${layerWords[layer]}), and the origin is \`${value ?? ''}\`.${demand.later ? ' Listed for a later change.' : ''}`];
  }
  const response = responseOf(review, id);
  if (demand.kept.length > 0 && response !== null) {
    const kept = demand.kept.flatMap((kept) => { const number = quote.numbers.get(kept); return number === undefined ? [] : [number]; });
    return [`Asked of this change: ${codeSpan(response.name)} is ${codeSpan(response.value)}, but the fix of this finding removes ${findingWords(kept)}.`];
  }
  return [];
}

/**
 * The lines of a finding's block on its decision (R6 of the report for the
 * person; R8 of the decision step): the origin of the finding when it
 * has one (`originLines`), the line of its demand (`demandLines`), then
 * what was decided and on what grounds,
 * and for a fix or a finding left as is the choices it makes beside those
 * its candidates' verifiers left to the author (R6, PD8, PD9 of the
 * settled choice); for a fix, its plan, the options it rejected and the
 * rule it goes against; for a question, why it asks, each option with its
 * cost, the rule it makes and its marks, and where deep-review looked; and
 * the answer a person gave, with what applied it, or the command that
 * answers. A decider's text is quoted with the numbers of the findings it
 * names.
 */
export function decisionBlockLines(review: ReviewState, decision: RecordedDecision, quote: DecisionQuote, choices: readonly CandidateChoice[]): string[] {
  const said = (text: string): string => inlineText(quoted(text, { numbers: quote.numbers, own: quote.own, scratch: quote.scratch }));
  return [...originLines(review, decision.id, said), ...demandLines(review, decision.id, quote), ...decisionLines(review, decision, quote, choices, said)];
}

/** The lines of a decision itself, after its origin, as `decisionBlockLines` describes them. */
function decisionLines(review: ReviewState, decision: RecordedDecision, quote: DecisionQuote, choices: readonly CandidateChoice[], said: (text: string) => string): string[] {
  const standing = standingAnswer(review, decision.id);
  switch (decision.decision) {
    case 'leave':
      return [`Decision: left, ${leaveWords(decision.leave, quote.numbers)}: ${said(decision.grounds)}`, ...choiceLines(choices, decision.settled, said)];
    case 'fix': {
      const { fix, departure } = decision;
      const reviewed = departure === null ? [] : standing === null
        ? [`To review: \`${answerCommand(quote.run, quote.own, '--accept')}\` keeps the fix and changes the rule, \`${answerCommand(quote.run, quote.own, '--reject')}\` follows the rule`]
        : [`Answer: ${answerSummary(review, standing, standing.answer.kind === 'reject' ? 'the rule-following fix the tree held' : 'the departure the tree held')}`];
      return [
        `Decision: fix: ${said(decision.grounds)}`,
        ...choiceLines(choices, decision.settled, said),
        `Plan: ${sentence(said(fix.approach))}`,
        ...fix.rejected.map((option) => `Rejected: ${said(option.option)}: ${said(option.reason)}`),
        ...(departure === null ? [] : [`Against a written rule: ${said(departure.rule)} (${said(departure.source)}): ${said(departure.reason)}`]),
        ...reviewed,
      ];
    }
    case 'ask': {
      const { ask } = decision;
      // A default is in place only when the tree holds it (R7 of the brief of a run).
      const held = defaultInPlace(review, decision) ? 'in place now' : 'which the tree does not hold';
      return [
        `Decision: ask you; why it asks: ${said(decision.grounds)}`,
        `Question: ${said(ask.question)}`,
        ...ask.options.map((option, index) => optionLine(index + 1, index === ask.applied ? held : null, index === ask.recommended, { option: said(option.option), cost: said(option.cost), rule: said(option.rule) })),
        `Where deep-review looked: ${ask.searched.map(said).join('; ')}`,
        standing === null ? `To answer: \`${answerCommand(quote.run, quote.own, '--option <n>')}\`, with the number of the option` : `Answer: ${answerSummary(review, standing, 'the option the tree held')}`,
      ];
    }
  }
}

/**
 * How a person at a terminal types a command of the report, for the facts
 * of the run (R9, PD5 of the skill surface corrections; R15 of the brief
 * of a run): no executable named `deep-review` is installed, so the line
 * names the engine that wrote the report by its path. None for a run with
 * no question and no departure, which offers no command to answer.
 */
export function answeringLine(review: ReviewState, engineEntry: string, run: string): string[] {
  const offers = (review.decisions ?? []).some((decision) => decision.decision === 'ask' || (decision.decision === 'fix' && decision.departure !== null));
  return offers ? [answerAtTerminal(engineEntry, run)] : [];
}
