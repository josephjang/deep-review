// The review of a pull request in the form `requests`, for the tests of
// its body, its comments, its fit and its language: a run with 3 findings
// that records the form, the writer's answer of version 6, the form of a
// state against the files given, and the assertions on its texts.
import assert from 'node:assert/strict';
import type { RunState } from '../../src/checkpoint/fold.ts';
import type { PullRequestFile } from '../../src/github/pull-request.ts';
import type { ShortFinding, WriterAnswer } from '../../src/review/explanation.ts';
import type { FormComment } from '../../src/review/pull-request-form.ts';
import { individualValues, placeFindings, type MinorValues, type PullRequestFormInput } from '../../src/review/pull-request-view.ts';
import { requestsForm, type RequestsForm } from '../../src/review/requests-form.ts';
import type { PublishForm, Severity } from '../../src/review/vocabulary.ts';
import type { Responses } from './demand.ts';
import { filesWith, machine, writerAnswer, type WholeAnswer } from './pull-request-review.ts';
import { askDecision, assessorAnswers, departure, originDecisions, originOfValue, reranked, rewritten, unconfirmedFact, withForm, withMinorSettings, withOwners, worstCaseLimitsPullRequest, type History } from './review-history.ts';

/** The head commit of the pull request, which each link to its code names. */
export const head = '2'.repeat(40);

/** Assert that a text holds a part. A failure shows only the start of the text, because a review can have 60,000 characters. */
export const includes = (text: string, part: string): void => assert.ok(text.includes(part), `${JSON.stringify(part)} in:\n${text.slice(0, 3_000)}`);
/** Assert that a text does not hold a part, and show as much of it as `includes` does. */
export const excludes = (text: string, part: string): void => assert.ok(!text.includes(part), `no ${JSON.stringify(part)} in:\n${text.slice(0, 3_000)}`);

/** The choice that the stated intent of the change settled. */
export const intended = { for: [], choice: 'an empty input gives null', by: 'intent', source: 'the commit message' };

/** RIPPLE-1 a fix against a written rule, SWEEP-1 a question, and SWEEP-2 left because the change accepts its result. */
export const threeDecisions: readonly Record<string, unknown>[] = [
  { ...originDecisions[0]!, departure },
  { ...askDecision('SWEEP-1', false), settled: [], origin: originOfValue('introduced') },
  { id: 'SWEEP-2', decision: 'leave', grounds: 'the commit message states it', fix: null, leave: { reason: 'intended', supersededBy: null }, ask: null, departure: null, settled: [intended], origin: originOfValue('introduced') },
];

/** The verdict of RIPPLE-1 as a verifier gives it that did not confirm one fact and left a choice to the author. */
export const plausible = { verdict: 'PLAUSIBLE', unconfirmed: unconfirmedFact, authorChoice: 'whether an empty input gives null or an error' };

/** What a test changes of `requestsRun`. */
export interface RequestsRun {
  /** The form that the run records, or null for a run at version 26, which records none. */
  readonly form?: PublishForm | null;
  readonly assess?: (history: History) => History;
  /** The verdict of RIPPLE-1, over the recorded one. */
  readonly verdict?: Record<string, unknown>;
  readonly language?: string;
  readonly decided?: readonly Record<string, unknown>[];
  /** The severity of each finding that is not the default: RIPPLE-1 critical, SWEEP-2 major and SWEEP-1 minor. */
  readonly severity?: Readonly<Record<string, Severity>>;
  readonly policy?: string;
  readonly responses?: Responses;
}

/** A read-only run of a pull request with 3 findings, in the order RIPPLE-1, SWEEP-2 and SWEEP-1, that records the form `requests` and an assessment of the risk, to its report. */
export function requestsRun({ form = 'requests', assess = assessorAnswers(), verdict = plausible, language = 'en', decided = threeDecisions, severity = {}, policy = 'clean', responses = {} }: RequestsRun = {}): History {
  const severities: Readonly<Record<string, Severity>> = { 'RIPPLE-1': 'critical', 'SWEEP-2': 'major', 'SWEEP-1': 'minor', ...severity };
  const three = rewritten(worstCaseLimitsPullRequest(policy, assess, decided, responses), (kind, payload) => {
    if (kind === 'ranking.recorded') {
      const findings = (payload.findings as Record<string, unknown>[]).map((finding) => ({ ...finding, members: [] }));
      return { ...payload, findings: [...findings.slice(0, 1), { id: 'SWEEP-2', members: [], severity: 'major', summary: 'an empty input gives null', reason: 'one defect' }, ...findings.slice(1)] };
    }
    if (kind === 'verdicts.recorded' && payload.phase === 'verification') return { ...payload, verdicts: (payload.verdicts as Record<string, unknown>[]).map((entry) => ({ ...entry, ...verdict })) };
    return undefined;
  });
  const owned = withOwners(withMinorSettings(reranked(three, (finding) => ({ ...finding, severity: severities[finding.id as string]! }))), []);
  const configured = form === null ? owned : withForm(owned, form);
  return rewritten(configured, (kind, payload) => {
    if (kind !== 'review.configured') return undefined;
    const settings = payload.settings as { readonly values: Record<string, unknown> };
    return { ...payload, settings: { ...settings, values: { ...settings.values, 'review.language': language } } };
  });
}

/** The short texts of the fix of RIPPLE-1, whose departure is from a written rule. */
export const shortFix: ShortFinding = {
  id: 'RIPPLE-1',
  title: '`parse()` reads a null value before its guard.',
  problem: 'An empty file makes `parse()` stop with an error.',
  unconfirmed: null,
  fix: { request: 'Add one guard to `parse()` before the read.', departure: 'Each caller must guard its input. This fix puts one guard in `parse()`.', choice: null, done: '`parse()` returns no error for an empty file.' },
  ask: null,
};

/** The short texts of a question about SWEEP-1, whose options are those of `askDecision`. */
export const shortAsk: ShortFinding = {
  id: 'SWEEP-1',
  title: 'The behavior for an empty input is not clear.',
  problem: 'The code gives 2 different results for an empty input.',
  unconfirmed: null,
  fix: null,
  ask: {
    question: 'What must `parse()` do with an empty input?',
    options: [
      { number: 1, means: 'The code stays as it is.', cost: 'Each caller must know the 2 results.', rule: 'A caller guards an empty input.' },
      { number: 2, means: '`parse()` returns an empty list.', cost: 'One caller must change.', rule: '`parse()` accepts an empty input.' },
    ],
    recommendation: 'Option 2 gives one result to each caller.',
  },
};

/** The writer's answer of version 6 for the run of `pullRequestRun`: the answer of `writerAnswer` with a short text for each piece, and `change` over the short part. */
export const shortAnswer = (change: Partial<NonNullable<WriterAnswer['short']>> = {}): WholeAnswer => ({
  ...writerAnswer(),
  short: {
    change: 'The change removes a guard from `parse()`.',
    look: [{ path: 'src/a.ts', name: 'parse', condition: null, text: 'Each import of a file calls this function.' }],
    risk: null,
    findings: [shortFix, shortAsk],
    accepted: [],
    ...change,
  },
});

/** The review of `state` in the form `requests`, against `files`, its minor findings placed by `values`. */
export function requestsOf(state: RunState, answer: WriterAnswer | null = shortAnswer(), files: PullRequestFile[] = filesWith(), change: Partial<PullRequestFormInput> = {}, values: MinorValues = individualValues): RequestsForm {
  return requestsForm({ state, fixPass: 'to-come', answer, places: placeFindings(state.review!, files, values, 'requests'), machine, engine: '0.0.0+dev', serial: 1, approval: null, ...change });
}

/** The comment of a finding on its line. */
export function commentFor(form: RequestsForm, finding: string): FormComment {
  const comment = form.comments.find((candidate) => candidate.finding === finding);
  if (comment === undefined) throw new Error(`No comment of ${finding} among ${form.comments.map((candidate) => candidate.finding).join(', ') || 'none'}`);
  return comment;
}

/** The part of a body below a bold heading, up to the next bold line, fold or last line. */
export function partOf(body: string, heading: string): string {
  const blocks = body.split('\n\n');
  const start = blocks.indexOf(`**${heading}**`);
  if (start === -1) throw new Error(`No part ${heading} in:\n${body}`);
  const after = blocks.slice(start + 1);
  const end = after.findIndex((block) => /^\*\*[^*]+\*\*$/.test(block) || block.startsWith('<details>') || /^(Run|실행) `/.test(block));
  return after.slice(0, end === -1 ? undefined : end).join('\n\n');
}
