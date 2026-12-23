/**
 * What a review in the form `requests` reads of a run beside the view that
 * the 2 forms share (`FormView`): the short texts of the writer's answer,
 * and what the review asks about each finding at the time of the post (R4,
 * R7, R13 of the review that gives requests). The forms differ in what
 * they show, so this module selects and `requests-form.ts` writes.
 */
import { demandAsks } from '../checkpoint/demand-state.ts';
import { formViewOf, isMinor, needOf, type FindingView, type FormView, type PullRequestFormInput } from './pull-request-view.ts';
import type { ShortFinding, ShortLook, WriterAnswer } from './explanation.ts';
import type { Checked, RequestKind } from './requests-words.ts';
import { acceptedByTheChange } from './state.ts';

/**
 * The short texts of a review (R13). A piece is null, or has no entry, when
 * the record does not have it: the engine dropped it, the writer gave no
 * answer, or the answer is of a version before 6. The form then takes the
 * text of version 5 for the pieces that the header of `requests-form.ts`
 * names, and for a fact not confirmed and an open choice the recorded words
 * of the run.
 */
export interface ShortTexts {
  readonly change: string | null;
  readonly look: readonly ShortLook[] | null;
  readonly risk: readonly string[] | null;
  readonly findings: ReadonlyMap<string, ShortFinding>;
  readonly accepted: ReadonlyMap<string, string>;
}

/** The short texts that `answer` holds, each null or absent when it has none. */
export function shortTextsOf(answer: WriterAnswer | null): ShortTexts {
  const short = answer?.short ?? null;
  return {
    change: short?.change ?? null,
    look: short?.look ?? null,
    risk: short?.risk ?? null,
    findings: new Map((short?.findings ?? []).map((finding) => [finding.id, finding])),
    accepted: new Map((short?.accepted ?? []).map((finding) => [finding.id, finding.text])),
  };
}

/**
 * What the review asks about a finding as its demand stands, or null when
 * it asks nothing (R4, `demandAsks`): the first need of `needOf`, and `fix`
 * for a fix that waits for nobody. So each finding has one kind of request,
 * and the heading, the count lines and "To do" count it one time.
 */
export function requestOf(finding: FindingView): RequestKind | null {
  if (!demandAsks(finding.demand.current)) return null;
  const need = needOf(finding);
  return need === 'nothing' ? 'fix' : need;
}

/** Whether a finding with a request waits for a person, so the form keeps its text longest when the review is too long (R16). */
export const waits = (finding: FindingView): boolean => requestOf(finding) !== null && requestOf(finding) !== 'fix';

/** How deep-review checked a finding (Table 5 of the requirements): the first row that applies, since a finding that no verifier examined has the verdict PLAUSIBLE too. */
export function checkedOf(finding: FindingView): Checked {
  const { unverified, basis } = finding.entry.resolution;
  if (unverified) return 'not-examined';
  if (finding.finding.verdict !== 'CONFIRMED') return 'not-confirmed';
  if (basis === null) return 'confirmed';
  return basis === 'ran' ? 'reproduced' : 'confirmed-in-the-code';
}

/** The run as the form `requests` reads it, built once. */
export interface RequestsView extends FormView {
  readonly short: ShortTexts;
  /** Each finding that the review asks about, in rank order. */
  readonly asked: readonly FindingView[];
  /** The findings of the exception of R9 that the review asks nothing about, in rank order. */
  readonly accepted: readonly FindingView[];
}

/** The view of the run of `input`. */
export function requestsViewOf(input: PullRequestFormInput): RequestsView {
  const view = formViewOf(input);
  return {
    ...view,
    short: shortTextsOf(input.answer),
    asked: view.findings.filter((finding) => requestOf(finding) !== null),
    accepted: view.findings.filter((finding) => requestOf(finding) === null && acceptedByTheChange(view.review, finding.entry)),
  };
}

/** The minor findings whose fix waits for nobody, which "To do" gives in one line (R7). */
export const minorFixes = (view: RequestsView): FindingView[] => view.asked.filter((finding) => isMinor(finding) && requestOf(finding) === 'fix');
