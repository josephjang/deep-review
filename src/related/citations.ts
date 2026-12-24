/**
 * The citations of related trees (R13 of a review that reads related
 * repositories, the section "The citations" of its design): finding each
 * citation `<identity>@<commit>:<path>:<line>` in a text, and checking its
 * 3 facts in the bare repository of its identity. A check records a
 * result; it refuses no answer (TD8).
 */
import { citedLimitV1, relatedLimitsV1, type RelatedCited } from '../checkpoint/events.ts';
import type { RunState } from '../checkpoint/fold.ts';
import { citationPairKey, treesAnyWorkerHad, type RelatedState } from '../checkpoint/related-state.ts';
import type { CitationPlaceKind, CitationResult } from '../review/vocabulary.ts';
import type { RelatedGit } from './git.ts';
import { comparableIdentity, identityText, parseIdentity, sameIdentity } from './identity.ts';
import { storeHas, storePath } from './store.ts';

/** One citation as a text writes it, with its parts. */
export interface FoundCitation {
  readonly text: string;
  readonly repository: string;
  readonly commit: string;
  readonly path: string;
  readonly line: number;
  /** Where the citation starts in its text, and where it ends. */
  readonly start: number;
  readonly end: number;
}

/**
 * A citation: an identity whose path has at least one `/`, so a mail
 * address is never one, then `@`, 7 to 40 hexadecimal characters in lower
 * case, `:`, a path with no white space, no `:` and no backtick, `:` and a
 * line number from 1. No character of an identity comes right before it,
 * and no digit right after it.
 */
const citationPattern = /(?<![A-Za-z0-9._~/@-])([A-Za-z0-9][A-Za-z0-9.-]*(?::[0-9]{1,5})?(?:\/[A-Za-z0-9._~-]+)+)@([0-9a-f]{7,40}):([^\s:`]+):([1-9][0-9]{0,8})(?![0-9])/g;

/** The most characters of a citation the record holds. */
const citationTextLimit = 2000;

/** Each citation in `text`, in order, whose identity is in the form of R1 and whose parts fit the record. */
export function findCitations(text: string): FoundCitation[] {
  const found: FoundCitation[] = [];
  for (const match of text.matchAll(citationPattern)) {
    const identity = parseIdentity(match[1]!);
    if (identity === null || match[0].length > citationTextLimit || match[3]!.length > relatedLimitsV1.path) continue;
    found.push({ text: match[0], repository: identityText(identity), commit: match[2]!, path: match[3]!, line: Number(match[4]), start: match.index, end: match.index + match[0].length });
  }
  return found;
}

/** Each string a value holds, at any depth, one per line. */
function stringsOf(value: unknown): string {
  const strings: string[] = [];
  const walk = (node: unknown): void => {
    if (typeof node === 'string') strings.push(node);
    else if (Array.isArray(node)) for (const item of node) walk(item);
    else if (node !== null && typeof node === 'object') for (const item of Object.values(node)) walk(item);
  };
  walk(value);
  return strings.join('\n');
}

/** A text of a worker the report or the review shows, by its place. */
export interface PlacedText {
  readonly kind: CitationPlaceKind;
  readonly id: string;
  readonly text: string;
}

/**
 * Each text of a worker that the report or the review on a pull request
 * shows, with its place (the section "The citations" of the design): each
 * candidate and its verdict by the candidate's id, each finding by its
 * number, each decision by its id, the account of the triage, the
 * assessment, the explanation of the writer, the facts of the valuer (TD17
 * of the review value of a finding) and the answer of each fixer
 * and of the documentation worker by the id of its worker, or by the name
 * of its kind when the record names none. Each string of a record counts,
 * so a field added later is read too.
 */
export function citedTexts(state: RunState): PlacedText[] {
  const review = state.review;
  if (review === null) return [];
  const texts: PlacedText[] = [];
  for (const candidate of Object.values(review.candidates)) {
    const { verdict, ...rest } = candidate;
    texts.push({ kind: 'candidate', id: candidate.id, text: stringsOf(rest) });
    if (verdict !== null) texts.push({ kind: 'verdict', id: candidate.id, text: stringsOf(verdict) });
  }
  (review.ranking ?? []).forEach((finding, index) => texts.push({ kind: 'finding', id: String(index + 1), text: stringsOf(finding) }));
  for (const decision of review.decisions ?? []) texts.push({ kind: 'decision', id: decision.id, text: stringsOf(decision) });
  if (review.change.kind === 'given') texts.push({ kind: 'triage', id: 'triage', text: stringsOf(review.change.reading) });
  if (review.assessment?.kind === 'recorded') texts.push({ kind: 'assessor', id: review.assessment.assessment.workerId, text: stringsOf(review.assessment.assessment) });
  if (state.explanation !== null) texts.push({ kind: 'writer', id: state.explanation.workerId ?? 'writer', text: stringsOf(state.explanation) });
  if (review.values?.kind === 'recorded') texts.push({ kind: 'valuer', id: review.values.values.workerId, text: stringsOf(review.values.values.entries) });
  for (const [phase, answers] of Object.entries(review.fix?.answers ?? {})) {
    for (const answer of Object.values(answers)) texts.push({ kind: phase === 'documentation' ? 'documentation' : 'fixer', id: answer.workerId, text: stringsOf(answer) });
  }
  return texts.filter((placed) => placed.text.length > 0);
}

/**
 * The identity a citation names (R13, the section "The citations" of the
 * design): its own identity when a tree of the run has it. Else, when its
 * first segment has no `.` and no port, so the rule reads it as no host,
 * the one identity of the trees whose path is the cited identity with no
 * difference of case; 2 trees of one identity at 2 commits count once,
 * and the commit of the citation then selects the tree. Else, with 0 or 2
 * or more such identities, its own identity, which names no tree.
 */
export function citedRepository(related: Pick<RelatedState, 'named' | 'resolved'>, repository: string): string {
  const trees = treesAnyWorkerHad(related);
  if (trees.some(({ entry }) => sameIdentity(entry.repository, repository))) return repository;
  const first = repository.slice(0, repository.indexOf('/'));
  if (first.includes('.') || first.includes(':')) return repository;
  const identities = new Map<string, string>();
  for (const { entry } of trees) {
    const identity = parseIdentity(entry.repository);
    if (identity !== null && sameIdentity(identity.path, repository)) identities.set(comparableIdentity(entry.repository), entry.repository);
  }
  return identities.size === 1 ? [...identities.values()][0]! : repository;
}

/** One citation of `related.cited`. */
export type CheckedCitation = RelatedCited['citations'][number];

/** Whether the store at a path contains a commit. */
type StoreCheck = (store: string, commit: string) => Promise<boolean>;

/** What the check of a citation reads. */
export interface CitationContext {
  readonly git: RelatedGit;
  readonly checkpointRoot: string;
}

/**
 * The result of one citation (Table 6 of the design): `no-tree` when no
 * tree of the run has its identity at a commit its name starts, a tree
 * lost later included, since the workers before the loss read it;
 * `unchecked` when the store does not contain the commit; else
 * `no-file`, `no-line` or `found` by the file at the commit, read only
 * up to the cited line. `stored` answers whether a store contains a
 * commit, so a caller that checks many citations asks git once for each.
 */
export async function checkCitation(context: CitationContext, related: RelatedState, citation: Pick<CheckedCitation, 'repository' | 'commit' | 'path' | 'line'>, stored: StoreCheck = (store, commit) => storeHas(context.git, store, commit)): Promise<CitationResult> {
  const tree = treesAnyWorkerHad(related).find(({ entry, resolution }) => sameIdentity(entry.repository, citation.repository) && resolution.commit!.startsWith(citation.commit));
  if (tree === undefined) return 'no-tree';
  const commit = tree.resolution.commit!;
  const store = storePath(context.checkpointRoot, tree.entry.repository);
  if (!(await stored(store, commit))) return 'unchecked';
  const object = `${commit}:${citation.path}`;
  const type = await context.git.run(store, ['cat-file', '-t', object]);
  if (!type.ok || type.stdout.trim() !== 'blob') return 'no-file';
  const lines = new LineCount();
  const read = await context.git.stream(store, ['cat-file', 'blob', object], (chunk) => {
    lines.add(chunk);
    return lines.lines >= citation.line;
  });
  if (!read.ok) return 'unchecked';
  return lines.lines >= citation.line ? 'found' : 'no-line';
}

/**
 * The lines of a file read in chunks of bytes, numbered as git and the
 * `#L` anchor of a link number them: only a newline ends a line, so a lone
 * carriage return does not, and bytes after the last newline make one more
 * line.
 */
export class LineCount {
  #newlines = 0;
  #open = false;

  add(chunk: Uint8Array): void {
    if (chunk.length === 0) return;
    for (let at = chunk.indexOf(0x0a); at !== -1; at = chunk.indexOf(0x0a, at + 1)) this.#newlines += 1;
    this.#open = chunk[chunk.length - 1] !== 0x0a;
  }

  get lines(): number {
    return this.#newlines + (this.#open ? 1 : 0);
  }
}

/**
 * The citations of `texts` that no earlier record holds, each with its
 * result: a pair of a citation and its place that an earlier record
 * holds is left out, and a citation an earlier record checked at another
 * place takes the earlier result and identity (the section "The
 * citations" of the design). Each citation keeps its text as written, and
 * its identity is the one `citedRepository` gives, which the check uses.
 * At most `limit` pairs, in the order of the texts. Whether a store
 * contains a commit is asked once for the call.
 */
export async function newCitations(context: CitationContext, related: RelatedState, texts: readonly PlacedText[], limit: number = citedLimitV1): Promise<CheckedCitation[]> {
  const recorded = new Set<string>(related.citations.map(citationPairKey));
  const earlier = new Map(related.citations.map((citation) => [citation.text, { repository: citation.repository, result: citation.result }]));
  const storeAnswers = new Map<string, Promise<boolean>>();
  const stored: StoreCheck = (store, commit) => {
    const key = JSON.stringify([store, commit]);
    let answer = storeAnswers.get(key);
    if (answer === undefined) {
      answer = storeHas(context.git, store, commit);
      storeAnswers.set(key, answer);
    }
    return answer;
  };
  const results: CheckedCitation[] = [];
  for (const placed of texts) {
    for (const found of findCitations(placed.text)) {
      if (results.length >= limit) return results;
      const pair = { text: found.text, place: { kind: placed.kind, id: placed.id } };
      const key = citationPairKey(pair);
      if (recorded.has(key)) continue;
      recorded.add(key);
      let checked = earlier.get(found.text);
      if (checked === undefined) {
        const repository = citedRepository(related, found.repository);
        checked = { repository, result: await checkCitation(context, related, { ...found, repository }, stored) };
        earlier.set(found.text, checked);
      }
      results.push({ text: found.text, repository: checked.repository, commit: found.commit, path: found.path, line: found.line, place: pair.place, result: checked.result });
    }
  }
  return results;
}
