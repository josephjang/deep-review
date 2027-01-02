// The review of a pull request as the form renders it, for the tests of the
// form and of the tables of its words: a read-only run of a pull request
// with a fix, a question and a refuted candidate, the writer's answer for
// it, the files GitHub gives, and the machine the cleaning works against.
import assert from 'node:assert/strict';
import type { RunState } from '../../src/checkpoint/fold.ts';
import { recordedMinorOf } from '../../src/checkpoint/publish-fold.ts';
import { recordedFormOf } from '../../src/checkpoint/settings-state.ts';
import type { PullRequestFile } from '../../src/github/pull-request.ts';
import type { WriterAnswer, RecordedFinding } from '../../src/review/explanation.ts';
import { pullRequestForm, type PullRequestForm } from '../../src/review/pull-request-form.ts';
import { pullRequestWordTables, type PullRequestWords } from '../../src/review/pull-request-words.ts';
import { individualValues, placeFindings, recordedValuesOf, type PullRequestFormInput } from '../../src/review/pull-request-view.ts';
import { dryRunLines, formOfReview } from '../../src/review/publish.ts';
import type { MachineContext } from '../../src/review/public-text.ts';
import { answerableDecisions, candidate, decisions, changeReading, explanation, History, pullRequestScope, readOnlyReported, reranked, rewritten, settingsBlockV2, withBaseChecks, withCitedRuns, withDocumentationStep, withMergedConfirmed, withPullRequest, worker } from './review-history.ts';

/** The start of the fold of what is the same in each review, whose title names its 3 parts as a full body gives them, to read the fold as a section of the body (R12 of the review body that gives the status first). */
export const aboutStart = (words: PullRequestWords = pullRequestWordTables.en): string => `<details><summary>${words.aboutLabel}: ${words.aboutParts.how}, ${words.aboutParts.words}, ${words.aboutParts.trust}</summary>`;

/** The patch of `src/a.ts` GitHub gives: lines 1 to 3 of the new side are context, line 4 added, 5 and 6 context. */
const patchOfA = '@@ -1,5 +1,6 @@\n line 1\n line 2\n line 3\n+added 4\n line 5\n line 6';

/** The files of the pull request: `src/a.ts` with `patch`, and `src/big.ts` with none, as GitHub gives a large file. */
export const filesWith = (patch: string | null = patchOfA): PullRequestFile[] => [
  { path: 'src/a.ts', status: 'modified', previousPath: null, patch },
  { path: 'src/big.ts', status: 'modified', previousPath: null, patch: null },
];

/** The rewriters of a history live beside it, where the helpers below the form reach them too; they are given here as well, for the tests that read the form. */
export { reranked, rewritten };

/** A run with a refuted candidate beside the findings: RIPPLE-2 at `src/a.ts:9`, which the verifier of RIPPLE-1 refuted. */
const withRefuted = (history: History): History => rewritten(history, (kind, payload) => {
  if (kind === 'candidates.recorded' && payload.key === 'RIPPLE') return { ...payload, candidates: [...(payload.candidates as unknown[]), candidate('RIPPLE-2', 'RIPPLE', { line: 9, rawLine: 9, summary: 'a stale cache entry after logout' })] };
  if (kind === 'verification.planned' && payload.phase === 'verification') return { ...payload, groups: [{ id: 'g1', candidateIds: ['RIPPLE-1', 'RIPPLE-2'] }] };
  if (kind === 'verdicts.recorded' && payload.phase === 'verification') return { ...payload, verdicts: [...(payload.verdicts as unknown[]), { id: 'RIPPLE-2', verdict: 'REFUTED', evidence: 'a guard on line 2 clears the entry first' }] };
  return undefined;
});

/** The history with its `review.configured` given the settings' `values` and `layers` over those of `settingsBlockV2`. */
export const withSettings = (history: History, values: Record<string, unknown>, layers: Record<string, unknown> = {}): History => rewritten(history, (kind, payload) => {
  if (kind !== 'review.configured') return undefined;
  const block = settingsBlockV2() as { values: Record<string, unknown>; layers: Record<string, unknown> };
  return { ...payload, settings: { ...block, values: { ...block.values, ...values }, layers: { ...block.layers, ...layers } } };
});

/** The history with `review.language` set to Korean by the repository's file, its other settings as they are. */
export const korean = (history: History): History => rewritten(history, (kind, payload) => {
  if (kind !== 'review.configured') return undefined;
  const settings = payload.settings as { values: Record<string, unknown>; layers: Record<string, unknown> };
  return { ...payload, settings: { ...settings, values: { ...settings.values, 'review.language': 'ko' }, layers: { ...settings.layers, 'review.language': 'repository' } } };
});

/** What a run here gives SWEEP-2, the candidate merged into RIPPLE-1: a CONFIRMED verdict, or no verifier, as the histories beside this one have it. */
type MergedCandidate = 'confirmed' | 'unexamined';

/** The run before its pull request: decided as `decided` says, with a refuted candidate, its report written. */
const decidedRun = (decided: readonly unknown[], merged: MergedCandidate = 'confirmed'): History => {
  const reported = readOnlyReported(decided);
  return withCitedRuns(withBaseChecks(withDocumentationStep(withRefuted(merged === 'confirmed' ? withMergedConfirmed(reported) : reported), null)));
};

/**
 * A read-only run of the pull request, decided as `decided` says, a fix
 * against a written rule on RIPPLE-1 and a question on SWEEP-1 by
 * default, with a refuted candidate, explained as `recorded` records it,
 * its report written. A verifier confirmed both candidates of RIPPLE-1,
 * so the finding is not confirmed in part, unless `merged` says that none
 * examined SWEEP-2, the one merged into it.
 */
export const pullRequestRun = (decided: readonly unknown[] = answerableDecisions(), recorded: Record<string, unknown> = explanation(worker(60)), merged: MergedCandidate = 'confirmed'): History =>
  withPullRequest(decidedRun(decided, merged), (history) => history.worker(60, 'writer explanation:explanation').add('explanation.recorded', recorded));

/** The run of `pullRequestRun` whose merged candidate SWEEP-2 no verifier examined, for what the review says of such a candidate, and for a test that makes RIPPLE-1 PLAUSIBLE and reads a finding with no CONFIRMED candidate. */
export const runWithUnexaminedMember = (decided: readonly unknown[] = answerableDecisions()): History => pullRequestRun(decided, undefined, 'unexamined');

/** A read-only run of the pull request as an engine before the explanation recorded one: its scope captured at version 3 and configured at version 9, so it plans no writer. */
export function pullRequestRunBeforeExplanation(): History {
  const result = new History();
  for (const event of decidedRun(answerableDecisions()).events) result.add(event.kind, event.kind === 'scope.captured' ? pullRequestScope : event.payload, event.kind === 'scope.captured' ? 3 : event.version);
  return result;
}

/** The run's state with the triage's account of the change, which the histories here record none of. */
export const withAccount = (state: RunState): RunState => ({ ...state, review: { ...state.review!, change: { kind: 'given', reading: changeReading as never } } });

/** A finding the writer explained, as a test edits it. */
export type WrittenFinding = { -readonly [K in keyof RecordedFinding]: RecordedFinding[K] };

/** A recorded answer as a test edits it: every part of the one shape, each list a mutable array. */
export interface WholeAnswer {
  core: WriterAnswer['core'];
  conditions: WriterAnswer['conditions'];
  summary: string | null;
  areas: WriterAnswer['areas'];
  findings: (WrittenFinding | { id: string; unexplained: true; reason: string })[];
  left: WriterAnswer['left'];
  refuted: WriterAnswer['refuted'];
  notExamined: string | null;
  risk: WriterAnswer['risk'];
  short: WriterAnswer['short'];
}

/** The writer's answer for a run whose fix against a written rule is RIPPLE-1 and whose question is SWEEP-1: every part passed, and SWEEP-1 marked unexplained. */
export const writerAnswer = (): WholeAnswer => ({
  core: null,
  conditions: null,
  summary: 'An empty input still crashes parse(), and the author must choose how parse treats one.',
  areas: null,
  findings: [
    {
      id: 'RIPPLE-1',
      unexplained: false,
      title: 'parse() reads the null before any guard.',
      problem: 'A caller that passes an empty file meets a crash.',
      cases: [{ sentence: 'An empty file reaches the read on line 4', lines: { side: 'head', path: 'src/a.ts', from: 3, to: 4 } }, { sentence: 'The removed guard stood here', lines: { side: 'base', path: 'src/gone.ts', from: 2, to: 2 } }],
      diagram: 'sequenceDiagram\n  Caller->>parse: an empty file\n  parse-->>Caller: crash',
      checked: null,
      kind: null,
      action: 'Guard the null before parse reads it.',
      unconfirmed: null,
      fix: { text: 'The fix guards the null once, so every caller is safe.', departure: 'The rule says each caller guards its own input; the fix guards it once in parse() instead, since every caller passes the same file.' },
      ask: null,
    },
    { id: 'SWEEP-1', unexplained: true, reason: 'Its evidence names no line of the head.' },
  ],
  left: null,
  refuted: null,
  notExamined: null,
  risk: null,
  short: null,
});

/** The writer's answer with one area for RIPPLE-1, the major fix, drawn by `diagram`. */
export function answerWithArea(diagram: string | null): WholeAnswer {
  return { ...writerAnswer(), areas: [{ title: 'Parsing an empty input', intro: 'What parse() does with an empty file.', diagram, findings: ['RIPPLE-1'] }] };
}

/** Three findings with long left grounds and minor/refuted summaries, and RIPPLE-1 with no merged members. */
export const longFindingHistory = (): History => rewritten(runWithUnexaminedMember([decisions[0], { ...decisions[1], grounds: 'g'.repeat(1000) }, { ...decisions[0], id: 'SWEEP-2' }]), (kind, payload) => {
  if (kind === 'ranking.recorded') {
    const findings = (payload.findings as Record<string, unknown>[]).map((finding) => (finding.id === 'RIPPLE-1' ? { ...finding, members: [] } : finding));
    return { ...payload, findings: [...findings, { id: 'SWEEP-2', members: [], severity: 'minor', summary: 's'.repeat(400), reason: 'r' }] };
  }
  if (kind === 'candidates.recorded' && payload.key === 'RIPPLE') return { ...payload, candidates: (payload.candidates as Record<string, unknown>[]).map((entry) => (entry.id === 'RIPPLE-2' ? { ...entry, summary: 'c'.repeat(400) } : entry)) };
  return undefined;
});

/** The writer's answer with a long area diagram and the fix's own diagram, or neither, and the fix's problem padded with `pad` characters. */
export const paddedAnswer = (pad: number, diagram = true): WriterAnswer => {
  const said = answerWithArea(diagram ? `flowchart LR\n  A["${'d'.repeat(1000)}"]` : null);
  const fix = said.findings[0] as WrittenFinding;
  return { ...said, findings: [{ ...fix, problem: `${fix.problem} ${'q'.repeat(pad)}`, diagram: diagram ? fix.diagram : null }] };
};

/** The machine of the histories here, whose worktree is `/w`. */
export const machine: MachineContext = { worktree: '/w', checkpoint: '/w/.git/deep-review-checkpoint', gitCommon: '/w/.git', engine: '/opt/deep-review', scratch: [], environment: {}, home: '/home/me', rootEntries: ['home', 'opt', 'tmp', 'w'] };

/** The form of a state against the files given. */
export function renderedOf(state: RunState, answer: WriterAnswer | null = writerAnswer(), files: PullRequestFile[] = filesWith(), change: Partial<PullRequestFormInput> = {}): PullRequestForm {
  return pullRequestForm({ state, fixPass: 'to-come', answer, places: placeFindings(state.review!, files, individualValues, 'report'), machine, engine: '0.0.0+dev', serial: 1, approval: null, ...change });
}

/** The same, under the name the tests written when a form could be refused still call it by. */
export const formOf = renderedOf;

/** The steps the form left out of a body, each as `piece` or `piece:finding`, for expectations a reader can check against the order. */
export const stepsOf = (form: PullRequestForm): string[] => form.leftOut.body.map((step) => ('finding' in step ? `${step.piece}:${step.finding}` : step.piece));

export interface Boundary { below: PullRequestForm; at: PullRequestForm; above: PullRequestForm }

/**
 * The form at each state of the order that a growing padding reaches,
 * one form a state, with no expected states: from the first padding, the
 * padding that puts the body one character over the limit of the form at
 * hand, so the form leaves out one more piece, until the floor or until
 * the padding is over the limit itself.
 */
export function statesOf(render: (pad: number) => PullRequestForm, limit: number): PullRequestForm[] {
  let pad = 1;
  let form = render(pad);
  const forms = [form];
  while (stepsOf(form).at(-1) !== 'floor') {
    const next = pad + limit - form.body.length + 1;
    if (next <= pad || next > limit) break;
    pad = next;
    form = render(pad);
    forms.push(form);
  }
  return forms;
}

/**
 * Calibrate padding for this renderer against a fixed cap and literal
 * expected states, each the steps left out as `stepsOf` gives them: for
 * each state but the last, the padding at which the body is one character
 * under the limit, at it, and one over, where the form leaves out more
 * and reaches the next state.
 */
export function sampleBoundaries(render: (pad: number) => PullRequestForm, limit: number, expected: readonly (readonly string[])[]): Boundary[] {
  let pad = 1;
  let seed = render(pad);
  return expected.slice(0, -1).map((steps, index) => {
    const atPad = pad + limit - seed.body.length;
    assert.ok(atPad > pad, 'each fixed state makes positive progress toward its limit');
    assert.ok(atPad <= limit, 'padding stays within the fixed public cap');
    const below = render(atPad - 1);
    const at = render(atPad);
    const above = render(atPad + 1);
    assert.equal(below.body.length, limit - 1);
    assert.equal(at.body.length, limit);
    assert.deepEqual(stepsOf(below), steps);
    assert.deepEqual(stepsOf(at), steps);
    assert.deepEqual(stepsOf(above), expected[index + 1]);
    pad = atPad + 1;
    seed = above;
    return { below, at, above };
  });
}

/** The dry run of `state` in the form it recorded, or `report` for a run that recorded none, as `publish` makes it. */
export function dryRunOf(state: RunState, answer: WriterAnswer | null = null): string[] {
  const review = state.review!;
  const form = recordedFormOf(review)?.value ?? 'report';
  const places = placeFindings(review, filesWith(), recordedValuesOf(review), form);
  const made = formOfReview(form, { state, fixPass: 'to-come', answer, places, machine, engine: '0.0.0+dev', serial: 1, approval: null });
  return dryRunLines(state, places, made, [], null, recordedMinorOf(review));
}
