/**
 * The posted review of a recorded run in a form that a person names (R20,
 * TD11 of the review that gives requests), as `npm run form-of` prints it.
 * It reads a copy of the ledger, appends nothing, starts no worker and
 * calls no GitHub: the files of the change come from the patch that the
 * run froze, and the approval decision, the serial and the engine from the
 * record of the publication. It reads the run as `publish` read it for
 * that publication (`postedRunOf`). In the recorded form, and with no
 * `--answer`, it compares the places and the text with those of the post,
 * so a person sees if this engine gives the same review. The record does
 * not hold the paths of the machine that posted, so the comparison reads
 * each mark of a local path as the same mark.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import * as z from 'zod';
import { evidenceDirectoryName } from '../checkpoint/checkpoint.ts';
import type { RunState } from '../checkpoint/fold.ts';
import { explanationVersionOf } from '../checkpoint/review-fold.ts';
import { recordedFormOf } from '../checkpoint/settings-state.ts';
import { EvidenceStore } from '../evidence/store.ts';
import type { ApprovalOutcome } from '../review/approval.ts';
import { briefOf } from '../review/brief.ts';
import { recordedAnswerOf, recordedAnswerSchemaV6, type WriterAnswer } from '../review/explanation.ts';
import { capitalized, counted, listed } from '../review/markdown.ts';
import { findingMarker, lastLineMarker } from '../review/markers.ts';
import { capturedFiles } from '../review/patch-files.ts';
import { machineContextOf, withOnePlaceMark } from '../review/public-text.ts';
import { formOfReview } from '../review/publish.ts';
import { placeFindings, recordedValuesOf } from '../review/pull-request-view.ts';
import { rankedFindings } from '../review/state.ts';
import { defaultPublishForm, publishForms, type PublishForm } from '../review/vocabulary.ts';
import { commitIdsOrNull } from '../scope/git.ts';
import { readRecordedRun } from './decider.ts';
import { ReplayRefusedError } from './errors.ts';
import { postedRunOf, type PostedRun } from './posted.ts';
import { writeWhole } from './run.ts';
import { replayVersionsOf, writerFactsFileName } from './writer.ts';

/** What the script reads: the checkpoint, the run and the form; a clone with the commits of the change, or null; the file of a kept answer of version 6, or null; and the directory for the text, or null. */
export interface FormOfOptions {
  readonly checkpoint: string;
  readonly run: string;
  readonly form: string;
  readonly tree: string | null;
  readonly answer: string | null;
  readonly output: string | null;
  /** The environment whose secret values the text does not hold, this process's by default. */
  readonly environment?: NodeJS.ProcessEnv;
}

/** A text of the review: its name, such as `the body`, the name of its file, and its 2 counts. */
export interface FormText {
  readonly name: string;
  readonly file: string;
  readonly text: string;
  readonly characters: number;
  readonly inView: number;
}

/** What the comparison of the recorded form with the post gives: the places that differ, one line each; the first difference of the texts, as lines, or null for texts that are equal but for the marks of local paths; and whether those marks are all that differs. */
export interface PostComparison {
  readonly places: readonly string[];
  readonly difference: readonly string[] | null;
  readonly onlyPlaceMarks: boolean;
}

/** What the script gives: the 2 forms, the body and the line comments, what a reader of them must know, and the comparison with the post, null in the form that the run did not record and with `--answer`, which the post did not use. */
export interface FormOfResult {
  readonly runId: string;
  /** The form that the run recorded, or null for a run that recorded none, whose review has the form `report`. */
  readonly recorded: PublishForm | null;
  readonly given: PublishForm;
  readonly texts: readonly FormText[];
  readonly notes: readonly string[];
  readonly compared: PostComparison | null;
}

/** `--form` as a value of `publish.form`. */
function formOfFlag(value: string): PublishForm {
  if (!(publishForms as readonly string[]).includes(value)) throw new ReplayRefusedError(`--form takes ${listed(publishForms, 'or')}; not ${JSON.stringify(value)}`);
  return value as PublishForm;
}

/** `text` without its `<details>` elements: what a reader sees before opening one. A tag counts only at the start of a line, where each form writes it, so a tag that a text names in code is no element. */
export function textInView(text: string): string {
  let depth = 0;
  let from = 0;
  let shown = '';
  for (const match of text.matchAll(/^[ \t]*(<details>|<\/details>)/gm)) {
    if (match[1] === '<details>') {
      if (depth === 0) shown += text.slice(from, match.index);
      depth += 1;
    } else if (depth > 0) {
      depth -= 1;
      if (depth === 0) from = match.index + match[0].length;
    }
  }
  return depth === 0 ? shown + text.slice(from) : shown;
}

/** What the script reads of the facts of a replay of the writer: the run that it replayed. */
const replayFactsSchema = z.looseObject({ run: z.string().optional() });

/** The parsed JSON of the file `path`, refused when the file is no JSON. */
function jsonOf(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as unknown;
  } catch (error) {
    throw new ReplayRefusedError(`${path} is not JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** The run that the facts of the replay in `directory` name, or null when it has no facts, as for a kept answer that a person copied alone, or when they name no run. */
function replayedRunOf(directory: string): string | null {
  const path = join(directory, writerFactsFileName);
  if (!existsSync(path)) return null;
  const facts = replayFactsSchema.safeParse(jsonOf(path));
  if (!facts.success) throw new ReplayRefusedError(`${path} is not the facts of a replay of the writer: ${z.prettifyError(facts.error)}`);
  return facts.data.run ?? null;
}

/**
 * The answer of version 6 in the file that `npm run replay-writer` wrote.
 * Refused when it is not one; when the facts of the replay, in the same
 * directory, name another run; and when the answer or its short texts name
 * a finding that the run did not rank. The ids alone do not tell 2 runs
 * apart, since most runs have a finding such as SCAN-1.
 */
function answerOfFile(path: string, posted: PostedRun): WriterAnswer {
  if (!existsSync(path)) throw new ReplayRefusedError(`--answer names no file: ${path}`);
  const parsed = recordedAnswerSchemaV6.safeParse(jsonOf(path));
  if (!parsed.success) throw new ReplayRefusedError(`${path} is not a kept answer of version 6, which npm run replay-writer writes with --version 6: ${z.prettifyError(parsed.error)}`);
  const directory = dirname(path);
  const replayed = replayedRunOf(directory);
  if (replayed !== null && replayed !== posted.run.id) throw new ReplayRefusedError(`${directory} holds a replay of run ${replayed}, not of run ${posted.run.id}`);
  const ranked = new Set(rankedFindings(posted.reviewed.review!).map((entry) => entry.finding.id));
  const { findings, short } = parsed.data;
  const strange = [...new Set([...findings, ...short.findings, ...short.accepted].map(({ id }) => id))].filter((id) => !ranked.has(id));
  if (strange.length > 0) throw new ReplayRefusedError(`${path} explains ${strange.join(', ')}, which run ${posted.run.id} did not rank, so it is the answer of another run`);
  return parsed.data;
}

/**
 * The writer's answer that the form reads: the recorded one for `report`;
 * for `requests`, the recorded one in a run that recorded that form, else
 * the one of `--answer`. A run that recorded `requests` can have no kept
 * answer, since its writer gave no part that passed: the form then has the
 * recorded words of the run, as `publish` posted it, unless `--answer`
 * gives an answer. Refused when a run that did not record `requests` has no
 * `--answer`, since the comparison of the 2 forms is about the short texts;
 * when no replay of the writer can give the run those texts, as for a run
 * configured for version 4 or earlier; and when `--answer` would not be
 * read.
 */
function answerFor(form: PublishForm, posted: PostedRun, evidence: EvidenceStore, file: string | null): WriterAnswer | null {
  const { explanation, review } = posted.reviewed;
  const recordedAnswer = (): WriterAnswer | null => (explanation === null ? null : recordedAnswerOf(explanation, evidence, review!));
  if (form === 'report') {
    if (file !== null) throw new ReplayRefusedError('--answer is for the form requests; the form report always reads the recorded answer');
    return recordedAnswer();
  }
  if (recordedFormOf(review!)?.value === 'requests') {
    const recorded = recordedAnswer();
    if (file === null) return recorded;
    if (recorded !== null) throw new ReplayRefusedError(`Run ${posted.run.id} has an answer of version 6 in its record, which the form requests reads, so --answer has no use`);
  } else {
    const configured = explanationVersionOf(review!);
    if (!replayVersionsOf(configured).includes(6)) throw new ReplayRefusedError(`Run ${posted.run.id} was configured for the writer's answer of version ${String(configured)}, and npm run replay-writer cannot give it an answer of version 6, so it has no short text for the form requests; the script gives only the form report for it`);
    if (file === null) throw new ReplayRefusedError(`Run ${posted.run.id} has no answer of version 6 in its record, so it has no short text for the form requests; run npm run replay-writer with --version 6 on it, and give --answer the file of the kept answer`);
  }
  return answerOfFile(resolve(file), posted);
}

/**
 * `state` with an explanation that describes the answer of `--answer` in
 * place of the recorded one: version 6 with no dropped part, so the form
 * reads each text of that answer, also one of a part that the recorded
 * explanation dropped. A finding that the answer does not hold still reads
 * as unexplained. The answer is not in the evidence store of the run, so
 * the explanation names none; the form gets it beside the state.
 */
function describedBy(state: RunState, answer: WriterAnswer): RunState {
  const unexplained = answer.findings.filter((finding) => finding.unexplained).map((finding) => finding.id);
  return { ...state, explanation: { version: 6, workerId: null, answer: null, dropped: [], unexplained, language: [] } };
}

/** What the script reads of the recorded text of a post, the JSON body that `reviewInput` gave. */
const postedInputSchema = z.looseObject({ body: z.string(), comments: z.array(z.looseObject({ path: z.string(), line: z.number(), body: z.string() })) });

/** A text of a post or of a form, by the name of the text and, for a comment, its line. */
interface PlacedText {
  readonly name: string;
  readonly text: string;
}

/** The first line on which 2 texts differ in more than the marks of local paths, as lines that show each one there; null when there is none. */
function firstDifference(name: string, posted: string, given: string): string[] | null {
  const [before, after] = [posted.split('\n'), given.split('\n')];
  const at = before.findIndex((line, index) => index >= after.length || withOnePlaceMark(line) !== withOnePlaceMark(after[index]!));
  if (at === -1 && before.length === after.length) return null;
  const line = at === -1 ? before.length : at;
  const shown = (lines: readonly string[]): string => (line < lines.length ? JSON.stringify(lines[line]) : 'no such line');
  return [`The first difference from the text of the post is in line ${String(line + 1)} of ${name}.`, `- The post: ${shown(before)}`, `- This text: ${shown(after)}`];
}

/** The first difference between the texts of the post and the given ones, by finding for a comment, or null. */
function textDifference(posted: ReadonlyMap<string, PlacedText>, given: ReadonlyMap<string, PlacedText>): string[] | null {
  for (const [key, text] of given) {
    const other = posted.get(key);
    if (other === undefined) return [`The post has no text for ${text.name}, which this review has.`];
    if (other.name !== text.name) return [`The post has ${other.name}, where this review has ${text.name}.`];
    const difference = firstDifference(text.name, other.text, text.text);
    if (difference !== null) return difference;
  }
  const missing = [...posted].find(([key]) => !given.has(key));
  return missing === undefined ? null : [`The post has ${missing[1].name}, which this review does not have.`];
}

/**
 * The git directory of the repository when `root` is its checkpoint, else
 * an empty name, which the cleaning reads as none: a copy of a checkpoint
 * can be in any directory, also in one that holds the worktree, and each
 * path of the worktree would then get the mark of the git directory.
 */
function gitCommonOf(root: string): string {
  const directory = dirname(root);
  return existsSync(join(directory, 'HEAD')) ? directory : '';
}

/** The review of the posted publication of run `options.run` of `options.checkpoint` in the given form, with its counts and, in the recorded form with no `answer`, what differs from the post. With `output`, each text is written there. */
export function formOfRecorded(options: FormOfOptions): FormOfResult {
  const root = resolve(options.checkpoint);
  const given = formOfFlag(options.form);
  const posted = postedRunOf(readRecordedRun(root, options.run));
  const { publication, run, reviewed } = posted;
  const { prepared } = publication;
  const review = reviewed.review!;
  const scope = reviewed.scope!;
  const evidence = new EvidenceStore(join(root, evidenceDirectoryName));
  const recorded = recordedFormOf(review)?.value ?? null;
  const answer = answerFor(given, posted, evidence, options.answer);
  // `answerFor` refuses a file that the form does not read, so with a file the answer is the one of the file.
  const state = options.answer === null || answer === null ? reviewed : describedBy(reviewed, answer);
  const output = options.output === null ? null : resolve(options.output);
  if (output !== null && existsSync(output) && readdirSync(output).length > 0) throw new ReplayRefusedError(`The output directory ${output} is not empty; give each review a directory of its own`);

  const notes: string[] = [];
  // Only the form `report` shows the reason of the core, so only its text can hold a commit of that reason.
  const showsReason = given === 'report';
  if (options.tree === null && showsReason) notes.push('With no --tree, a commit in the reason of the core is code with no link.');
  const commits = options.tree === null ? null : commitIdsOrNull(resolve(options.tree), scope.base, scope.head, (reason) => {
    if (showsReason) notes.push(`Git could not read the commits of the change in ${options.tree!}, so a commit in the reason of the core is code with no link: ${reason}`);
  });
  const places = placeFindings(review, capturedFiles(scope, evidence), recordedValuesOf(review), given);
  const made = formOfReview(given, {
    state,
    fixPass: run.review!.continuedFrom === null ? 'to-come' : 'continued',
    answer,
    places,
    // The engine that posted is not this one, and the record does not name its directory, so the cleaning gets none.
    machine: machineContextOf({ worktree: run.worktree, checkpoint: root, gitCommon: gitCommonOf(root), engine: '', workers: run.workers, environment: options.environment ?? process.env, platform: process.platform }),
    engine: posted.event.engine,
    // The publications of a run have the serials 1, 2 and so on, in their order.
    serial: run.publications.length + 1,
    commits,
    approval: 'approval' in prepared ? ({ event: prepared.event, approval: prepared.approval } satisfies ApprovalOutcome) : null,
  }).review;

  const numbers = briefOf(reviewed).numbers;
  const commentName = (finding: string, path: string, line: number): string => `the comment of finding ${String(numbers.get(finding) ?? '?')} (${finding}) on ${path}:${String(line)}`;
  const comments = made.comments.map((comment) => ({ finding: comment.finding, name: commentName(comment.finding, comment.path, comment.line), text: comment.body }));
  const sized = (name: string, file: string, text: string): FormText => ({ name, file, text, characters: text.length, inView: textInView(text).length });
  const texts = [sized('the body', 'body.md', made.body), ...comments.map(({ finding, name, text }) => sized(name, `comment-${String(numbers.get(finding) ?? 0)}-${finding}.md`, text))];

  let compared: PostComparison | null = null;
  if (given === (recorded ?? defaultPublishForm) && options.answer === null) {
    const input = postedInputSchema.parse(JSON.parse(evidence.read(prepared.payload).toString('utf8')));
    const findingOf = new Map(prepared.places.map((place) => [findingMarker(run.id, place.finding), place.finding]));
    const postedTexts = new Map<string, PlacedText>([['', { name: 'the body', text: input.body }]]);
    for (const comment of input.comments) {
      const finding = findingOf.get(lastLineMarker(comment.body) ?? '') ?? `${comment.path}:${String(comment.line)}`;
      postedTexts.set(finding, { name: commentName(finding, comment.path, comment.line), text: comment.body });
    }
    const words = (place: { readonly place: string; readonly reason: string } | undefined): string => (place === undefined ? 'none' : `${place.place} (${place.reason})`);
    const placed = new Map(places.map((place) => [place.finding, words(place)]));
    const before = new Map(prepared.places.map((place) => [place.finding, words(place)]));
    const givenTexts = new Map<string, PlacedText>([['', { name: 'the body', text: made.body }], ...comments.map(({ finding, name, text }): [string, PlacedText] => [finding, { name, text }])]);
    const difference = textDifference(postedTexts, givenTexts);
    compared = {
      places: [...new Set([...before.keys(), ...placed.keys()])].filter((finding) => before.get(finding) !== placed.get(finding)).map((finding) => `The place of ${finding} is ${placed.get(finding) ?? words(undefined)}, and the record has ${before.get(finding) ?? words(undefined)}.`),
      difference,
      onlyPlaceMarks: difference === null && [...givenTexts].some(([key, { text }]) => postedTexts.get(key)!.text !== text),
    };
  }

  if (output !== null) {
    mkdirSync(output, { recursive: true });
    for (const { file, text } of texts) writeWhole(join(output, file), text);
  }
  return { runId: run.id, recorded, given, texts, notes, compared };
}

/** The lines on the text of the post in the recorded form: the first difference, or that there is none, and if the marks of local paths differ. */
function differenceLines({ difference, onlyPlaceMarks }: PostComparison): readonly string[] {
  if (difference !== null) return difference;
  if (!onlyPlaceMarks) return ['The text is the same as the text of the post.'];
  return ['The text differs from the text of the post only in the marks of local paths, because the script reads a copy of the ledger and does not know the paths of the machine that posted.'];
}

/** The lines that the script prints: the 2 forms, the 2 counts of each text, the comparison with the post, and, unless they are in files, the texts. */
export function formOfLines(result: FormOfResult, output: string | null): string[] {
  const { compared } = result;
  return [
    `Run ${result.runId}. The recorded form: ${result.recorded ?? `none, which gives ${defaultPublishForm}`}. The given form: ${result.given}.`,
    ...result.notes,
    ...result.texts.map((text) => `${capitalized(text.name)}: ${counted(text.characters, 'character', 'characters')}, ${String(text.inView)} in view.`),
    ...(compared === null ? [] : [
      ...(compared.places.length === 0 ? ['Each finding has the recorded place.'] : compared.places),
      ...differenceLines(compared),
    ]),
    ...(output === null
      ? result.texts.flatMap(({ name, text }) => ['', `--- ${capitalized(name)} ---`, text, `--- The end of ${name} ---`])
      : [`The text is in ${output}: ${result.texts.map(({ file }) => file).join(', ')}.`]),
  ];
}
