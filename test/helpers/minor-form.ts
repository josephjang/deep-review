// The review of a pull request with minor findings placed by the settings
// of the minor findings, for the tests of the form (R4 to R9 of the minor
// findings in the posted review): a read-only run of a pull request whose
// RIPPLE-1 is a minor fix on line 4 of the diff and whose SWEEP-1 is a
// minor question with no line, with more minor findings on `src/a.ts`,
// and the settings recorded in its state as a run at version 24 records
// them.
import type { RunState } from '../../src/checkpoint/fold.ts';
import type { PullRequestFile } from '../../src/github/pull-request.ts';
import type { WriterAnswer } from '../../src/review/explanation.ts';
import type { PullRequestForm } from '../../src/review/pull-request-form.ts';
import { placeFindings, type MinorValues } from '../../src/review/pull-request-view.ts';
import type { MinorValue } from '../../src/review/vocabulary.ts';
import { filesWith, pullRequestRun, renderedOf, reranked, writerAnswer } from './pull-request-review.ts';
import { askDecision, decisions, unconfirmedFact } from './review-history.ts';

/** A minor finding more, on `line` of `src/a.ts`: lines 1 to 6 are on the diff, a line after them is not. */
export interface MinorFinding {
  readonly id: string;
  readonly line: number;
  readonly decision: 'fix' | 'ask';
  readonly verdict?: 'CONFIRMED' | 'PLAUSIBLE';
  /** The question of an ask, in place of the one `askDecision` gives. */
  readonly question?: string;
  /** The finder's detail, in place of one that names the finding. */
  readonly detail?: string;
  /** Its severity, minor unless this says major. */
  readonly severity?: 'major';
}

/** RIPPLE-1, minor, to fix, CONFIRMED, with no departure, on line 4 of the diff; SWEEP-1, minor, never verified and with no line, asked or, with `sweep`, left as is; with `more` after them in rank. */
export function minorState(more: readonly MinorFinding[] = [], sweep: 'ask' | 'leave' = 'ask'): RunState {
  const history = reranked(pullRequestRun([decisions[0], sweep === 'ask' ? askDecision('SWEEP-1', false) : decisions[1]]), (finding) => ({ ...finding, severity: 'minor' }));
  const state = history.fold();
  const review = state.review!;
  const candidate = review.candidates['RIPPLE-1']!;
  const fix = review.decisions!.find((decision) => decision.id === 'RIPPLE-1')!;
  const ask = { ...fix, ...askDecision('SWEEP-1', false) };
  const candidates = { ...review.candidates, ...Object.fromEntries(more.map((finding) => [finding.id, {
    ...candidate,
    id: finding.id,
    line: finding.line,
    rawLine: finding.line,
    summary: `${finding.id} summary`,
    detail: finding.detail ?? `${finding.id} detail`,
    verdict: { ...candidate.verdict!, verdict: finding.verdict ?? 'CONFIRMED', ...(finding.verdict === 'PLAUSIBLE' ? { unconfirmed: unconfirmedFact } : {}) },
  }])) };
  const ranking = [...review.ranking!, ...more.map((finding) => ({ id: finding.id, members: [], severity: finding.severity ?? ('minor' as const), summary: `${finding.id} summary`, reason: 'r' }))];
  const decided = [...review.decisions!, ...more.map((finding) => (finding.decision === 'fix' ? { ...fix, id: finding.id } : { ...ask, id: finding.id, ask: { ...ask.ask!, question: finding.question ?? ask.ask!.question } }))];
  return { ...state, review: { ...review, candidates, ranking, decisions: decided } as RunState['review'] };
}

/** The settings of the minor findings as a run at version 24 records them: each of the 2 with its value, set by `layer`, and the general setting with `general`, set by the same layer, or none. */
export function recording(state: RunState, values: MinorValues, layer = 'repository', general: MinorValue | null = null): RunState {
  const review = state.review!;
  const settings = review.configuration.settings!;
  return {
    ...state,
    review: {
      ...review,
      configuration: {
        ...review.configuration,
        settings: {
          ...settings,
          values: { ...settings.values, 'publish.minor.all': general, 'publish.minor.fix': values.fix, 'publish.minor.ask': values.ask },
          layers: { ...settings.layers, 'publish.minor.all': general === null ? 'default' : layer, 'publish.minor.fix': layer, 'publish.minor.ask': layer },
        },
      },
    } as RunState['review'],
  };
}

/** The review of `state` with `values` recorded and applied, against `files`, with `answer`, in English or, with `language`, in the language the run recorded. */
export function minorForm(state: RunState, values: MinorValues, answer: WriterAnswer | null = writerAnswer(), files: PullRequestFile[] = filesWith(), general: MinorValue | null = null): PullRequestForm {
  const recorded = recording(state, values, 'repository', general);
  return renderedOf(recorded, answer, files, { places: placeFindings(recorded.review!, files, values, 'report') });
}

/** The same state in Korean, as the repository's file sets `review.language`. */
export function inKorean(state: RunState): RunState {
  const review = state.review!;
  const settings = review.configuration.settings!;
  return { ...state, review: { ...review, configuration: { ...review.configuration, settings: { ...settings, values: { ...settings.values, 'review.language': 'ko' }, layers: { ...settings.layers, 'review.language': 'repository' } } } } as RunState['review'] };
}
