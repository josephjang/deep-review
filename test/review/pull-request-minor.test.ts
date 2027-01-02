import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RunState } from '../../src/checkpoint/fold.ts';
import { approvalOf, type ApprovalOutcome } from '../../src/review/approval.ts';
import { diagramFailures } from '../../src/review/explanation-checks.ts';
import { maxPostedLength, type PullRequestForm } from '../../src/review/pull-request-form.ts';
import { individualValues, placeFindings, recordedValuesOf, type MinorValues } from '../../src/review/pull-request-view.ts';
import { pullRequestWordTables, type PullRequestWords } from '../../src/review/pull-request-words.ts';
import { minorValues, type MinorValue } from '../../src/review/vocabulary.ts';
import { withVerdicts } from '../helpers/merged-verdicts.ts';
import { inKorean, minorForm, minorState, type MinorFinding } from '../helpers/minor-form.ts';
import { filesWith, renderedOf, statesOf, stepsOf, writerAnswer } from '../helpers/pull-request-review.ts';
import { askDecision, lowRisk, minorPullRequest, originDecisions, originOfValue, withSeverity, worstCaseLimitsPullRequest, type MinorSettings } from '../helpers/review-history.ts';

// The form of a review whose minor findings the settings of the minor findings place (R3 to R9 of the minor findings in the posted review).

const includes = (text: string, part: string): void => assert.ok(text.includes(part), `${JSON.stringify(part)} in:\n${text}`);
const excludes = (text: string, part: string): void => assert.ok(!text.includes(part), `no ${JSON.stringify(part)} in:\n${text}`);
/** That each part is in the text, in the order given. */
const inOrder = (text: string, parts: readonly string[]): void => {
  const at = parts.map((part) => text.indexOf(part));
  assert.deepEqual(parts.filter((_, index) => at[index] === -1), [], text);
  assert.deepEqual([...at].sort((a, b) => a - b), at, `in order:\n${text}`);
};

type Language = 'en' | 'ko';
const languages: readonly Language[] = ['en', 'ko'];

/** The state in `language`. */
const speaking = (state: RunState, language: Language): RunState => (language === 'ko' ? inKorean(state) : state);

/** The form of `state` with `values` in `language`, with the writer's answer, or `answer`. */
const formIn = (language: Language, state: RunState, values: MinorValues, answer = writerAnswer(), general: MinorValue | null = null): PullRequestForm => minorForm(speaking(state, language), values, answer, filesWith(), general);

/** The same form at its floor: the writer's summary is longer than the limit. */
const floorIn = (language: Language, state: RunState, values: MinorValues): PullRequestForm => {
  const form = formIn(language, state, values, { ...writerAnswer(), summary: 's'.repeat(70_000) });
  assert.equal(stepsOf(form).at(-1), 'floor');
  return form;
};

/** The list of the minor findings in a body: from its title to the next heading of a section. */
function minorList(body: string, words: PullRequestWords): string {
  const from = body.indexOf(`<details><summary>${words.minorLabels.total}`);
  assert.ok(from !== -1, `the list of the minor findings in:\n${body}`);
  const ends = ['\n### ', '\n<a id="where-to-look">'].map((end) => body.indexOf(end, from)).filter((at) => at !== -1);
  return body.slice(from, ends.length === 0 ? undefined : Math.min(...ends));
}

/** The section of what needs a person: from its heading to the next heading of a section. */
function needs(body: string, words: PullRequestWords): string {
  const from = body.indexOf(words.needsHeading);
  assert.ok(from !== -1, `what needs a person in:\n${body}`);
  const end = body.indexOf('\n### ', from + 4);
  return body.slice(from, end === -1 ? undefined : end);
}

/** That `text` is a whole line of `body`. */
const hasLine = (body: string, text: string): void => assert.ok(body.split('\n').includes(text), `the line ${JSON.stringify(text)} in:\n${body}`);

/** The sentences of the requirements, as the review must give them, with the counts of the cases here and the repository's file as the layer. */
interface Required {
  readonly fixListed: string;
  readonly askListed: string;
  readonly fixCountedNotice: string;
  readonly texts: string;
  readonly fixLine1: string;
  readonly fixLine2: string;
  readonly askLine1: string;
  readonly questionsFact1: string;
  readonly cuts: readonly string[];
  readonly needCut: string;
  readonly needSummary: string;
  readonly listPlace: string;
  readonly foldPlace: string;
  readonly generalFixLine2: string;
  readonly generalFixNotice: string;
}

const required: Readonly<Record<Language, Required>> = {
  en: {
    fixListed: "This review puts no line comment on a minor finding to fix. Setting: `publish.minor.fix` = `listed`, set by the repository's file.",
    askListed: "This review puts no line comment on a minor finding to ask about. Setting: `publish.minor.ask` = `listed`, set by the repository's file.",
    fixCountedNotice: "This review puts no line comment on a minor finding to fix. Setting: `publish.minor.fix` = `counted`, set by the repository's file.",
    texts: 'This list holds the text of each such finding that is in this review.',
    fixLine1: "Minor fixes not in this review: 1. Each one has the verdict `CONFIRMED` and needs nothing from a person. Setting: `publish.minor.fix` = `counted`, set by the repository's file. The report of the run holds each one, and that report is only on the machine that ran the review.",
    fixLine2: "Minor fixes not in this review: 2. Each one has the verdict `CONFIRMED` and needs nothing from a person. Setting: `publish.minor.fix` = `counted`, set by the repository's file. The report of the run holds each one, and that report is only on the machine that ran the review.",
    askLine1: "Minor questions not in this review: 1. Setting: `publish.minor.ask` = `counted`, set by the repository's file. The report of the run holds each one, and that report is only on the machine that ran the review. The operator answers with `deep-review answer`.",
    questionsFact1: 'Questions not in this review: 1.',
    cuts: [1, 2, 3].map((count) => `To fit the length that GitHub takes, this list does not hold the text of ${String(count)} of these findings. The line of each one gives the command that prints it.`),
    needCut: 'To fit the length that GitHub takes, the list of the minor findings is left out. Only the minor findings that need a person stay, in the fold below. The report of the run holds them all.',
    needSummary: 'The minor findings that need a person',
    listPlace: 'text in the list of the minor findings',
    foldPlace: 'text in the fold of the minor findings that need a person',
    generalFixLine2: "Minor fixes not in this review: 2. Each one has the verdict `CONFIRMED` and needs nothing from a person. Setting: `publish.minor.fix` = `counted`, set by `publish.minor.all` in the repository's file. The report of the run holds each one, and that report is only on the machine that ran the review.",
    generalFixNotice: "This review puts no line comment on a minor finding to fix. Setting: `publish.minor.fix` = `counted`, set by `publish.minor.all` in the repository's file.",
  },
  ko: {
    fixListed: '이 리뷰는 수정이 필요한 minor 지적 사항에 줄 댓글을 달지 않습니다. 설정: `publish.minor.fix` = `listed`, 정한 곳: 저장소 설정 파일.',
    askListed: '이 리뷰는 질문이 있는 minor 지적 사항에 줄 댓글을 달지 않습니다. 설정: `publish.minor.ask` = `listed`, 정한 곳: 저장소 설정 파일.',
    fixCountedNotice: '이 리뷰는 수정이 필요한 minor 지적 사항에 줄 댓글을 달지 않습니다. 설정: `publish.minor.fix` = `counted`, 정한 곳: 저장소 설정 파일.',
    texts: '이 리뷰에 있는 그런 지적 사항의 본문은 이 목록에 있습니다.',
    fixLine1: '이 리뷰에 없는 minor 수정 필요 지적 사항: 1건. 각각 판정이 `CONFIRMED`이고 엔지니어가 할 일이 없습니다. 설정: `publish.minor.fix` = `counted`, 정한 곳: 저장소 설정 파일. 실행 보고서에 모두 있으며, 그 보고서는 리뷰를 실행한 컴퓨터에만 있습니다.',
    fixLine2: '이 리뷰에 없는 minor 수정 필요 지적 사항: 2건. 각각 판정이 `CONFIRMED`이고 엔지니어가 할 일이 없습니다. 설정: `publish.minor.fix` = `counted`, 정한 곳: 저장소 설정 파일. 실행 보고서에 모두 있으며, 그 보고서는 리뷰를 실행한 컴퓨터에만 있습니다.',
    askLine1: '이 리뷰에 없는 minor 질문: 1건. 설정: `publish.minor.ask` = `counted`, 정한 곳: 저장소 설정 파일. 실행 보고서에 모두 있으며, 그 보고서는 리뷰를 실행한 컴퓨터에만 있습니다. 운영자가 `deep-review answer`로 답변합니다.',
    questionsFact1: '이 리뷰에 없는 질문: 1.',
    cuts: [1, 2, 3].map((count) => `GitHub가 받는 길이에 맞추느라 이 목록에는 그런 지적 사항 ${String(count)}건의 본문이 없습니다. 각 지적 사항의 줄에 본문을 출력하는 명령이 있습니다.`),
    needCut: 'GitHub가 받는 길이에 맞추느라 minor 지적 사항 목록은 뺐습니다. 엔지니어가 할 일이 있는 minor 지적 사항만 아래 목록에 남겼습니다. 실행 보고서에 모두 있습니다.',
    needSummary: '엔지니어가 할 일이 있는 minor 지적 사항',
    listPlace: 'minor 지적 사항 목록에 있음',
    foldPlace: '엔지니어가 할 일이 있는 minor 지적 사항 목록에 있음',
    generalFixLine2: '이 리뷰에 없는 minor 수정 필요 지적 사항: 2건. 각각 판정이 `CONFIRMED`이고 엔지니어가 할 일이 없습니다. 설정: `publish.minor.fix` = `counted`, 정한 곳: 저장소 설정 파일의 `publish.minor.all`. 실행 보고서에 모두 있으며, 그 보고서는 리뷰를 실행한 컴퓨터에만 있습니다.',
    generalFixNotice: '이 리뷰는 수정이 필요한 minor 지적 사항에 줄 댓글을 달지 않습니다. 설정: `publish.minor.fix` = `counted`, 정한 곳: 저장소 설정 파일의 `publish.minor.all`.',
  },
};

/** The anchor of the block of finding `number`. */
const anchor = (number: number): string => `<a id="finding-${String(number)}"></a>`;

/** The heading of the block of finding `number`, up to its facts. */
const blockHeading = (words: PullRequestWords, number: number): string => `#### ${words.findingLabel} ${String(number)} (`;

/** The ids of the comments of a form. */
const commented = (form: PullRequestForm): string[] => form.comments.map((comment) => comment.finding);

/** A line with the target of each link to a finding left out. */
const unlinked = (line: string): string => line.replace(/\]\((#finding-\d+|https:\/\/github\.com\/[^)]*)\)/g, ']');

/** A body with each fold, from `<details>` to its `</details>`, nested ones with it, left out, as lines. */
function unfolded(body: string): string[] {
  let out = '';
  let depth = 0;
  for (const part of body.split(/(<details>|<\/details>)/)) {
    if (part === '<details>') depth += 1;
    else if (part === '</details>') depth -= 1;
    else if (depth === 0) out += part;
  }
  return out.split('\n').filter((line) => line.trim() !== '');
}

// Case 1: RIPPLE-1 (1), RIPPLE-3 (2) and RIPPLE-4 (3) are minor fixes, RIPPLE-4 off the diff; RIPPLE-5 (4) a minor question on the diff; SWEEP-1 left as is.
const caseOne: readonly MinorFinding[] = [{ id: 'RIPPLE-3', line: 2, decision: 'fix' }, { id: 'RIPPLE-4', line: 20, decision: 'fix' }, { id: 'RIPPLE-5', line: 5, decision: 'ask' }];
// Case 2: RIPPLE-1 (1) and RIPPLE-3 (2) are minor fixes CONFIRMED, RIPPLE-4 (3) a minor fix PLAUSIBLE, SWEEP-1 (4) a minor question with no answer.
const caseTwo: readonly MinorFinding[] = [{ id: 'RIPPLE-3', line: 2, decision: 'fix' }, { id: 'RIPPLE-4', line: 5, decision: 'fix', verdict: 'PLAUSIBLE' }];

for (const language of languages) {
  const words = pullRequestWordTables[language];
  const said = required[language];

  describe(`the list of the minor findings and the lines of counted, in ${language} (R4 to R8 of the minor findings in the posted review)`, () => {
    it('case 1: with listed for the fixes, puts no comment on a minor fix and holds each one in full in the list below the notice of the fixes; the question keeps its comment and has its one line', () => {
      const form = formIn(language, minorState(caseOne, 'leave'), { fix: 'listed', ask: 'individual' });
      assert.deepEqual(commented(form), ['RIPPLE-5']);
      const list = minorList(form.body, words);
      includes(list, `${words.minorLabels.total}: 4 (${words.minorFoldLabels.fix}: 3, ${words.minorFoldLabels.ask}: 1)`);
      inOrder(list, [said.fixListed, said.texts, anchor(1), anchor(2), anchor(3)]);
      hasLine(list, said.fixListed);
      hasLine(list, said.texts);
      excludes(list, words.minorListNotices.ask);
      excludes(list, anchor(4));
      // The question has its one line in the list, and its text is in its comment.
      assert.equal(list.split('\n').filter((line) => line.startsWith('- ') && line.includes(`${words.findingLabel} 4`)).length, 1, list);
      excludes(form.body, words.outsideHeading);
      assert.deepEqual(stepsOf(form), []);
    });

    it('case 2: with counted for the fixes and listed for the questions, gives the line of R5 with 2, counts 3 to fix, and holds the third fix and the question in full below the 2 notices; the item of the question links its block in the list', () => {
      const form = formIn(language, minorState(caseTwo), { fix: 'counted', ask: 'listed' });
      assert.deepEqual(commented(form), []);
      includes(form.body, `\n\n${said.fixLine2}\n\n`);
      assert.match(form.body, /\n\| [^|]+ \| 3 \([^|]*3\) \|/);
      const list = minorList(form.body, words);
      includes(list, `${words.minorLabels.total}: 2 (${words.minorFoldLabels.fix}: 1, ${words.minorFoldLabels.ask}: 1)`);
      inOrder(list, [said.fixCountedNotice, said.askListed, said.texts]);
      for (const line of [said.fixCountedNotice, said.askListed, said.texts]) hasLine(list, line);
      includes(list, anchor(3));
      includes(list, anchor(4));
      excludes(list, anchor(1));
      excludes(list, anchor(2));
      includes(needs(form.body, words), `](#finding-4)`);
      includes(needs(form.body, words), `(${said.listPlace}).`);
    });

    it('case 3: with counted for the fixes and no other minor finding, gives the line of R5 and no list', () => {
      const form = formIn(language, minorState([{ id: 'RIPPLE-3', line: 2, decision: 'fix' }], 'leave'), { fix: 'counted', ask: 'individual' });
      hasLine(form.body, said.fixLine2);
      excludes(form.body, `<details><summary>${words.minorLabels.total}`);
      assert.deepEqual(commented(form), []);
    });

    it('case 4: gives the line of R5 in the shortest form of case 2', () => {
      const floor = floorIn(language, minorState(caseTwo), { fix: 'counted', ask: 'listed' });
      hasLine(floor.body, said.fixLine2);
    });

    it('case 5: with listed for the fixes and a body over the limit, takes the texts of the list before the list, the last-ranked first, and ends the notices with the sentence of R8', () => {
      const render = (pad: number): PullRequestForm => formIn(language, minorState(caseOne, 'leave'), { fix: 'listed', ask: 'individual' }, { ...writerAnswer(), summary: 's'.repeat(pad) });
      const forms = statesOf(render, maxPostedLength);
      const texts = forms.filter((form) => stepsOf(form).at(-1)?.startsWith('text:') === true && !stepsOf(form).includes('minor-index'));
      assert.deepEqual(texts.map((form) => stepsOf(form).filter((step) => step.startsWith('text:'))), [['text:RIPPLE-4'], ['text:RIPPLE-4', 'text:RIPPLE-3'], ['text:RIPPLE-4', 'text:RIPPLE-3', 'text:RIPPLE-1']]);
      for (const [index, form] of texts.entries()) {
        const list = minorList(form.body, words);
        inOrder(list, [said.fixListed, said.cuts[index]!]);
        hasLine(list, said.cuts[index]!);
        excludes(list, said.texts);
        assert.deepEqual([1, 2, 3].filter((number) => list.includes(blockHeading(words, number))), [1, 2, 3].slice(0, 2 - index));
      }
    });

    it('case 6: with listed for each setting and a body over the limit, keeps the block of the question with no answer after the list leaves, in the fold of R8, and the item of the question links its block with the words of its place at each step', () => {
      const render = (pad: number): PullRequestForm => formIn(language, minorState(caseOne, 'leave'), { fix: 'listed', ask: 'listed' }, { ...writerAnswer(), summary: 's'.repeat(pad) });
      const forms = statesOf(render, maxPostedLength);
      assert.ok(forms.some((form) => stepsOf(form).includes('minor-index') && stepsOf(form).at(-1) !== 'floor'));
      for (const form of forms.filter((each) => stepsOf(each).at(-1) !== 'floor')) {
        const item = needs(form.body, words);
        includes(item, '](#finding-4)');
        includes(form.body, anchor(4));
        const index = stepsOf(form).includes('minor-index');
        includes(item, `(${index ? said.foldPlace : said.listPlace}).`);
        if (index) {
          inOrder(form.body, [`${words.minorLabels.total}: 4.`, said.needCut, `<details><summary>${said.needSummary}</summary>`, anchor(4), blockHeading(words, 4)]);
          hasLine(form.body, said.needCut);
          for (const number of [1, 2, 3]) excludes(form.body, blockHeading(words, number));
        } else includes(minorList(form.body, words), blockHeading(words, 4));
      }
    });

    it('case 7: with counted for each setting, gives the 2 lines of R5, no text and no item of the question, and the fact of the questions not shown in place of no questions; the first cell counts the question', () => {
      const form = formIn(language, minorState(), { fix: 'counted', ask: 'counted' });
      inOrder(form.body, [said.fixLine1, said.askLine1]);
      hasLine(form.body, said.fixLine1);
      hasLine(form.body, said.askLine1);
      excludes(form.body, anchor(2));
      const section = needs(form.body, words);
      excludes(section, `${words.findingLabel} 2`);
      includes(section, said.questionsFact1);
      excludes(section, `${words.questionsLabel}: ${words.none}`);
      assert.match(form.body, new RegExp(`\\n\\| 1 \\(${words.needValues.answer}: 1\\) \\|`));
      excludes(form.body, `<details><summary>${words.minorLabels.total}`);
      assert.deepEqual(commented(form), []);
    });

    it('case 8: with counted for the questions, keeps the item of the major question and gives the fact of the questions not shown after the items, and the shortest form gives it below the heading', () => {
      const state = minorState([{ id: 'RIPPLE-3', line: 2, decision: 'ask', severity: 'major' }], 'ask');
      const form = formIn(language, state, { fix: 'individual', ask: 'counted' });
      const section = needs(form.body, words);
      // The major question ranks first.
      inOrder(section, [`${words.findingLabel} 1`, said.questionsFact1]);
      excludes(section, `${words.findingLabel} 2`);
      const floor = floorIn(language, state, { fix: 'individual', ask: 'counted' });
      includes(needs(floor.body, words), said.questionsFact1);
    });

    it('case 9: with listed for each setting and minor questions whose blocks alone are over the limit, gives the shortest form with no text of a question; with individual, a body that is not the shortest form and a comment with each question', () => {
      const long = (id: string, line: number): MinorFinding => ({ id, line, decision: 'ask', detail: `${id} ${'w'.repeat(25_000)}` });
      const state = minorState([long('RIPPLE-3', 2), long('RIPPLE-4', 3), long('RIPPLE-5', 5)], 'leave');
      const listed = formIn(language, state, { fix: 'listed', ask: 'listed' });
      assert.equal(stepsOf(listed).at(-1), 'floor');
      excludes(listed.body, 'w'.repeat(100));
      const individual = formIn(language, state, individualValues);
      assert.notEqual(stepsOf(individual).at(-1), 'floor');
      assert.deepEqual(commented(individual), ['RIPPLE-1', 'RIPPLE-3', 'RIPPLE-4', 'RIPPLE-5']);
      for (const comment of individual.comments.slice(1)) includes(comment.body, 'w'.repeat(100));
    });
  });

  describe(`the meaning of a verdict confirmed in part, in ${language} (PD11 of the unconfirmed part of a merged finding)`, () => {
    it('is in the review once when a finding with that verdict is in it, and not when counted leaves out the only one', () => {
      const words = pullRequestWordTables[language];
      const ask = { ...askDecision('RIPPLE-1', false), settled: [], origin: originOfValue('introduced') };
      const state = withVerdicts(minorPullRequest({}, [ask, originDecisions[1]!]).fold(), { 'RIPPLE-1': 'confirmed', 'SWEEP-2': 'fact' });
      for (const value of minorValues) {
        const form = formIn(language, state, { fix: 'individual', ask: value });
        const shown = value !== 'counted';
        assert.equal(form.body.split(words.inPartMeaning).length - 1, shown ? 1 : 0, `the meaning with ${value}`);
        assert.equal([form.body, ...form.comments.map((comment) => comment.body)].join('\n').includes(words.inPartVerdict), shown, `the words with ${value}`);
        includes(form.body, words.verdictMeanings);
      }
    });
  });

  describe(`the names of a finding the review does not show, in ${language} (R7 of the minor findings in the posted review)`, () => {
    // The name of finding 1 at the start of a text, and inside a sentence.
    const startName = `${words.findingLabel} 1`;
    const innerName = language === 'en' ? 'finding 1' : startName;

    it('names with no link and no words after the name a finding the review does not show that supersedes a finding left as is', () => {
      const state = minorState([], 'leave');
      const review = state.review!;
      const superseded = { ...state, review: { ...review, decisions: review.decisions!.map((decision) => (decision.id === 'SWEEP-1' ? { ...decision, leave: { reason: 'superseded', supersededBy: 'RIPPLE-1' } } : decision)) } as RunState['review'] };
      const form = formIn(language, superseded, { fix: 'counted', ask: 'individual' });
      includes(form.body, `${words.supersededByLabel}: ${startName}.`);
      excludes(form.body, '](#finding-1)');
    });

    it('names with no link and no words after the name a finding the review does not show that a sentence of the writer names by its id', () => {
      const form = formIn(language, minorState([], 'leave'), { fix: 'counted', ask: 'individual' }, { ...writerAnswer(), summary: 'The guard of RIPPLE-1 is missing.' });
      hasLine(form.body, `The guard of ${innerName} is missing.`);
      excludes(form.body, 'RIPPLE-1');
      excludes(form.body, '](#finding-1)');
    });

    it('names with no words a finding the review does not show in the label of a node and in the title of a subgraph of the writer\'s diagram, which stays valid', () => {
      const diagram = 'flowchart LR\n  subgraph S ["RIPPLE-1 area"]\n  A["parse, see RIPPLE-1"] --> B["RIPPLE-1 guard"]\n  end';
      const core = { title: 'parse() accepts an empty file', what: 'parse() now returns null for an empty file.', why: null, whyFrom: [], diagram };
      const form = formIn(language, minorState([], 'leave'), { fix: 'counted', ask: 'individual' }, { ...writerAnswer(), core });
      const named = `flowchart LR\n  subgraph S ["${startName} area"]\n  A["parse, see ${innerName}"] --> B["${startName} guard"]\n  end`;
      includes(form.body, `\`\`\`mermaid\n${named}\n\`\`\``);
      assert.deepEqual(diagramFailures(named), []);
      excludes(form.body, 'RIPPLE-1');
    });

    it('lists no finding the review does not show among the parts of the writer\'s answer this review lacks, and a shown one with its link', () => {
      const missing = (body: string): string => body.split('\n').find((line) => line.startsWith(`${words.missingLabel}: `)) ?? '';
      const counted = missing(formIn(language, minorState(), { fix: 'individual', ask: 'counted' }).body);
      const individual = missing(formIn(language, minorState(), individualValues).body);
      includes(individual, '](#finding-2)');
      includes(counted, words.writerParts.core);
      excludes(counted, `${words.findingLabel} 2`);
      excludes(counted, '](#finding-2)');
    });
  });

  describe(`the comparison with individual, in ${language} (R4 of the minor findings in the posted review)`, () => {
    it('gives with listed no line out of the folds that the body with individual does not give, but the words that name and place a minor finding that waits for a person', () => {
      const state = minorState(caseOne, 'leave');
      // A name links the text of its finding, in a comment or in the list, so the target of a link may differ.
      const individual = new Set(unfolded(formIn(language, state, individualValues).body).map(unlinked));
      const listed = unfolded(formIn(language, state, { fix: 'listed', ask: 'listed' }).body).map(unlinked);
      assert.deepEqual(listed.filter((line) => !individual.has(line) && !line.includes(`[${words.findingLabel} 4]`)), []);
    });

    it('changes with listed for one minor question on the diff only its item in what needs a person: its name links its block and its place is the list', () => {
      const state = minorState([{ id: 'RIPPLE-3', line: 2, decision: 'ask' }], 'leave');
      const major = { ...state, review: { ...state.review!, ranking: state.review!.ranking!.map((finding) => (finding.id === 'RIPPLE-1' ? { ...finding, severity: 'major' as const } : finding)) } as RunState['review'] };
      const individual = unfolded(formIn(language, major, individualValues).body);
      const listed = unfolded(formIn(language, major, { fix: 'listed', ask: 'listed' }).body);
      assert.equal(listed.length, individual.length);
      const differ = listed.flatMap((line, index) => (line === individual[index] ? [] : [[individual[index]!, line] as const]));
      assert.equal(differ.length, 1, JSON.stringify(differ));
      const [before, after] = differ[0]!;
      includes(before, words.shortPlaces.line);
      includes(after, '](#finding-2)');
      includes(after, words.shortPlaces.list);
    });
  });
}

describe('a review with individual (R3 of the minor findings in the posted review)', () => {
  const decided = [originDecisions[0]!, { ...askDecision('SWEEP-1', false), settled: [], origin: originOfValue('existing') }];

  it('gives the same body and comments, byte for byte, for a run at version 23 and a run at version 24 with individual for each setting', () => {
    const older = withSeverity(worstCaseLimitsPullRequest('clean', lowRisk, decided), 'RIPPLE-1', 'minor').fold();
    const newer = minorPullRequest({ fix: 'individual', ask: 'individual' }, decided).fold();
    assert.equal(older.review!.configuration.settings!.values['publish.minor.fix' as never], undefined);
    assert.deepEqual(recordedValuesOf(newer.review!), individualValues);
    for (const language of languages) {
      const before = renderedOf(speaking(older, language), writerAnswer(), filesWith());
      const after = renderedOf(speaking(newer, language), writerAnswer(), filesWith(), { places: placeFindings(newer.review!, filesWith(), recordedValuesOf(newer.review!), 'report') });
      assert.equal(after.body, before.body);
      assert.deepEqual(after.comments, before.comments);
      assert.deepEqual(commented(after), ['RIPPLE-1']);
    }
  });
});

for (const language of languages) {
  const said = required[language];
  // Row 2 of Table 4 of the requirements: `all` in the repository's file gives the value of the fixes, and `ask` in the same file the value of the questions.
  it(`names the general setting with its layer in the line of R5 and in the notices when it gave the value, in ${language} (R16 of the minor findings in the posted review)`, () => {
    const form = formIn(language, minorState(caseTwo), { fix: 'counted', ask: 'listed' }, writerAnswer(), 'counted');
    const words = pullRequestWordTables[language];
    hasLine(form.body, said.generalFixLine2);
    hasLine(minorList(form.body, words), said.generalFixNotice);
    hasLine(minorList(form.body, words), said.askListed);
  });
}

// R9 of the minor findings in the posted review.
describe('the approval decision with each pair of values', () => {
  const pairs = minorValues.flatMap((fix) => minorValues.map((ask) => ({ fix, ask }) as const));
  const sweepAsked = { ...askDecision('SWEEP-1', false), settled: [], origin: originOfValue('existing') };
  const decisionOf = (state: RunState, policy: string): ApprovalOutcome => approvalOf({ reviewed: state, run: state, policy: { policy: policy as never, layer: 'repository' }, author: 'octo-author', readAccount: () => 'acme-review-bot' });
  /** The lines of the body from the status table to the core, with the lines of R5 left out. */
  const head = (body: string, words: PullRequestWords): string[] => body
    .slice(body.indexOf(`| ${words.waitingLabel} |`), body.indexOf(words.coreHeading))
    .split('\n')
    .filter((line) => line !== '' && !line.startsWith(`${words.notShownLines.fix}: `) && !line.startsWith(`${words.notShownLines.ask}: `));

  for (const policy of ['clean', 'minor-ok', 'minor-ok-any-worst-case'] as const) {
    it(`makes the same decision under ${policy} with each pair, and the same lines of the approval block`, () => {
      const states = pairs.map((pair) => {
        const settings: MinorSettings = { fix: pair.fix, ask: pair.ask };
        return minorPullRequest(settings, [originDecisions[0]!, sweepAsked], policy).fold();
      });
      const decisions = states.map((state) => decisionOf(state, policy));
      for (const decision of decisions) assert.deepEqual(decision, decisions[0]);
      const words = pullRequestWordTables.en;
      const heads = states.map((state, index) => {
        const values = { fix: pairs[index]!.fix, ask: pairs[index]!.ask };
        return head(renderedOf(state, null, filesWith(), { approval: decisions[index]!, places: placeFindings(state.review!, filesWith(), values, 'report') }).body, words);
      });
      for (const each of heads) assert.deepEqual(each, heads[0]);
    });
  }

  it('names an answer the conditions used for a finding the review does not show as for a shown finding, with no words after the name', () => {
    const words = pullRequestWordTables.en;
    /** The line of the answers the conditions used, when they used SWEEP-1's option 1. */
    const answersLine = (ask: MinorValue): string => {
      const state = minorPullRequest({ fix: 'individual', ask }, [originDecisions[0]!, sweepAsked], 'minor-ok').fold();
      const decided = decisionOf(state, 'minor-ok');
      const { findings } = decided.approval.conditions;
      assert.ok(decided.event === 'APPROVE' && findings !== null, 'an approval with the condition of the findings');
      // The spread keeps the version of the recorded decision, which a union of the versions cannot say.
      const approval = { ...decided, approval: { ...decided.approval, conditions: { ...decided.approval.conditions, findings: { ...findings, answers: [{ finding: 'SWEEP-1', option: 0, edits: false }] } } } } as ApprovalOutcome;
      const body = renderedOf(state, null, filesWith(), { approval, places: placeFindings(state.review!, filesWith(), { fix: 'individual', ask }, 'report') }).body;
      return body.split('\n').find((line) => line.includes(words.answersUsedLabel)) ?? '';
    };
    includes(answersLine('counted'), `${words.findingLabel} 2: ${words.optionLabel} 1`);
    assert.equal(answersLine('counted'), answersLine('individual'));
  });
});
