import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RunState } from '../../src/checkpoint/fold.ts';
import type { WriterAnswer } from '../../src/review/explanation.ts';
import { pullRequestWordTables } from '../../src/review/pull-request-words.ts';
import type { PublishForm } from '../../src/review/vocabulary.ts';
import { choiceOf, factOf, mergedRun, summaryOf, withAngle, withNothingMerged, withThirdCandidate, withVerdicts, type CandidateVerdict } from '../helpers/merged-verdicts.ts';
import { dryRunOf, writerAnswer } from '../helpers/pull-request-review.ts';
import { head, shortAnswer, shortFix } from '../helpers/requests-form.ts';
import { originDecisions } from '../helpers/review-history.ts';

// The unconfirmed part of a merged finding in what `publish --dry-run` prints: the form `report` (R4) and the form `requests` (R5), each in English and in Korean (R10).

type Language = 'en' | 'ko';
const languages: readonly Language[] = ['en', 'ko'];

const verdicts = (state: RunState, primary: CandidateVerdict, merged: CandidateVerdict): RunState => withVerdicts(state, { 'RIPPLE-1': primary, 'SWEEP-2': merged });
const dryRun = (state: RunState, answer: WriterAnswer | null = null): string => dryRunOf(state, answer).join('\n');
/** The blocks of the line comment of finding 1. */
function commentOf(state: RunState, answer: WriterAnswer | null = null): string[] {
  const lines = dryRunOf(state, answer).join('\n').split('\n');
  const start = lines.findIndex((line) => line.startsWith('--- The comment of finding 1 (RIPPLE-1)'));
  return lines.slice(start + 1, lines.indexOf('--- The end of the comment ---')).join('\n').split('\n\n');
}
const excludes = (text: string, parts: readonly string[], what: string): void => { for (const part of parts) assert.ok(!text.includes(part), `${what}: no ${JSON.stringify(part)}`); };

/** A recorded text as the start of a sentence, where the name of a function keeps its bytes. */
const capital = (text: string): string => (text.startsWith('parse()') ? text : `${text[0]!.toUpperCase()}${text.slice(1)}`);
const place = (line: number): string => `[\`src/a.ts:${String(line)}\`](https://github.com/octo/parse/blob/${head}/src/a.ts#L${String(line)})`;

describe('a finding that is confirmed in part in the form `report` (R4, R6)', () => {
  const written = 'Nobody knows if a caller gives an empty file.';
  const answerWith = (unconfirmed: string | null): WriterAnswer => {
    const answer = writerAnswer();
    return { ...answer, findings: answer.findings.map((finding) => (finding.id === 'RIPPLE-1' ? { ...finding, unconfirmed } : finding)) } as WriterAnswer;
  };
  const expected = {
    en: {
      heading: '**Finding 1 (major, fix, CONFIRMED in part)**',
      verdict: 'Verdict: CONFIRMED in part. Checked by: tracing the code.',
      summary: 'What is not CONFIRMED, and why',
      fact: 'a fact not settled',
      unexamined: 'unverified',
      verifier: (text: string) => `In the words of its verifier: ${text}.`,
      finder: (text: string) => `In the words of the finder: ${text}.`,
      choice: 'The problem is there, and a choice remains',
      noVerifier: 'No verifier examined this part, since its verifier failed twice.',
      before: 'The verdict of this part was recorded before verifiers gave their reason on its own; the report of the run holds its evidence.',
      notExamined: (places: string) => `Not examined by a verifier, since its verifier failed twice: ${places}.`,
      recordedBefore: (places: string) => `Verdict recorded before verifiers gave their reason on its own, with its evidence in the report of the run: ${places}.`,
      look: 'Fixes on a verdict CONFIRMED in part: ',
      summaryLine: '- **Finding 1** (major, fix, CONFIRMED in part): ',
      left: '**Finding 1 (major, leave as is, CONFIRMED in part)**',
      marks: ['in part', 'What is not CONFIRMED'],
    },
    ko: {
      heading: '**지적 사항 1 (major, 수정 필요, 일부만 CONFIRMED)**',
      verdict: '판정: 일부만 CONFIRMED. 확인 방법: 코드를 따라가 확인함.',
      summary: 'CONFIRMED가 아닌 부분과 그 이유',
      fact: '확인하지 못한 사실',
      unexamined: '검증 안 됨',
      verifier: (text: string) => `검증 작업자의 원문: ${text}.`,
      finder: (text: string) => `찾는 작업자의 원문: ${text}.`,
      choice: '문제는 확인했고 선택이 남음',
      noVerifier: '이 부분은 검증 작업자가 두 번 실패해 아무도 검토하지 않았습니다.',
      before: '이 부분의 판정은 검증 작업자가 이유를 따로 밝히기 전에 기록되었습니다. 근거는 실행 보고서에 있습니다.',
      notExamined: (places: string) => `검증 작업자가 두 번 실패해 아무도 검토하지 않은 곳: ${places}.`,
      recordedBefore: (places: string) => `검증 작업자가 이유를 따로 밝히기 전에 판정이 기록된 곳(근거는 실행 보고서에 있음): ${places}.`,
      look: '일부만 CONFIRMED인 판정에 기대는 수정: ',
      summaryLine: '- **지적 사항 1** (major, 수정 필요, 일부만 CONFIRMED): ',
      left: '**지적 사항 1 (major, 수정 불필요, 일부만 CONFIRMED)**',
      marks: ['일부만', 'CONFIRMED가 아닌 부분'],
    },
  } as const;
  /** The fold below the verdict of a comment: its summary, then each block in it. */
  const foldOf = (blocks: readonly string[], words: (typeof expected)[Language]): string[] => {
    const start = blocks.findIndex((block) => block.startsWith(`<details><summary>${words.summary}`));
    assert.equal(blocks[start - 1], words.verdict, 'the fold is below the verdict');
    return [blocks[start]!.replace('<details><summary>', '').replace('</summary>', ''), ...blocks.slice(start + 1, blocks.indexOf('</details>', start))];
  };

  for (const language of languages) {
    const words = expected[language];
    const run = (): RunState => mergedRun('report', language);

    it(`says in the title and in the verdict that a part is not confirmed, and below it which part and why, in ${language}`, () => {
      const primary = commentOf(verdicts(run(), 'fact', 'confirmed'));
      assert.equal(primary[0], words.heading, 'the primary candidate is PLAUSIBLE');
      assert.deepEqual(foldOf(primary, words), [`${words.summary}: ${words.fact}`, `CONFIRMED: ${place(7)}. PLAUSIBLE: ${place(4)}.`, words.verifier(factOf('RIPPLE-1'))]);
      const merged = commentOf(verdicts(run(), 'confirmed', 'fact'));
      assert.equal(merged[0], words.heading, 'the primary candidate is CONFIRMED');
      assert.deepEqual(foldOf(merged, words), [`${words.summary}: ${words.fact}`, `CONFIRMED: ${place(4)}. PLAUSIBLE: ${place(7)}.`, words.verifier(factOf('SWEEP-2'))]);
    });

    it(`gives the text of the writer in the place of the recorded words, in ${language}`, () => {
      const state = verdicts(run(), 'fact', 'confirmed');
      const places = `CONFIRMED: ${place(7)}. PLAUSIBLE: ${place(4)}.`;
      assert.deepEqual(foldOf(commentOf(state, answerWith(written)), words), [`${words.summary}: ${words.fact}`, places, written]);
      // An answer that an older engine recorded has no text for the part, and the recorded words take its place (PD7).
      assert.deepEqual(foldOf(commentOf(state, answerWith(null)), words), [`${words.summary}: ${words.fact}`, places, words.verifier(factOf('RIPPLE-1'))]);
    });

    it(`gives each part that is not confirmed, and names a candidate with a choice as one whose problem is there, in ${language}`, () => {
      const fold = (third: CandidateVerdict): string[] => foldOf(commentOf(withThirdCandidate(verdicts(run(), 'confirmed', 'fact'), third)), words);
      assert.deepEqual(fold('fact'), [`${words.summary}: ${words.fact}`, `CONFIRMED: ${place(4)}. PLAUSIBLE: ${place(7)}, ${place(9)}.`, words.verifier(factOf('SWEEP-2')), words.verifier(factOf('SWEEP-3'))]);
      assert.deepEqual(fold('choice'), [`${words.summary}: ${words.fact}`, `CONFIRMED: ${place(4)}. PLAUSIBLE: ${place(7)}. ${words.choice}: ${place(9)}.`, words.verifier(factOf('SWEEP-2'))]);
      assert.deepEqual(fold('unexamined'), [`${words.summary}: ${words.fact}, ${words.unexamined}`, `CONFIRMED: ${place(4)}. PLAUSIBLE: ${place(7)}, ${place(9)}.`, words.verifier(factOf('SWEEP-2')), words.finder(summaryOf('SWEEP-3')), words.notExamined(place(9))]);
      const factLast = withThirdCandidate(verdicts(run(), 'confirmed', 'unexamined'), 'fact');
      assert.deepEqual(foldOf(commentOf(factLast), words).slice(2), [words.verifier(factOf('SWEEP-3')), words.finder(summaryOf('SWEEP-2')), words.notExamined(place(7))], 'this form gives the facts first');
    });

    it(`says by its place which candidate no verifier examined when the fold is about more than one, in ${language} (PD4)`, () => {
      const fold = (merged: CandidateVerdict, third: CandidateVerdict, answer: WriterAnswer | null = null): string[] => foldOf(commentOf(withThirdCandidate(verdicts(run(), 'confirmed', merged), third), answer), words).slice(2);
      // The writer's text can end with the part that a verifier examined, so the words after it name the other one.
      assert.deepEqual(fold('fact', 'unexamined', answerWith(written)), [written, words.notExamined(place(9))]);
      assert.deepEqual(fold('unexamined', 'fact', answerWith(written)), [written, words.notExamined(place(7))]);
      assert.deepEqual(fold('unexamined', 'unexamined', answerWith(written)), [written, words.notExamined(`${place(7)}, ${place(9)}`)]);
      assert.deepEqual(fold('unexamined', 'no-kind'), [words.finder(summaryOf('SWEEP-2')), words.notExamined(place(7)), words.recordedBefore(place(9))]);
      // No text is about a candidate with a recorded choice, so the sentence has one part to be about.
      assert.deepEqual(fold('unexamined', 'choice', answerWith(written)), [written, words.noVerifier]);
    });

    it(`says for a part with no recorded reason what the record holds, in ${language} (R3, PD13)`, () => {
      const places = `CONFIRMED: ${place(4)}. PLAUSIBLE: ${place(7)}.`;
      assert.deepEqual(foldOf(commentOf(verdicts(run(), 'confirmed', 'unexamined')), words), [`${words.summary}: ${words.unexamined}`, places, words.finder(summaryOf('SWEEP-2')), words.noVerifier]);
      assert.deepEqual(foldOf(commentOf(verdicts(run(), 'confirmed', 'no-kind')), words), [words.summary, places, words.before]);
      // A candidate that only its angle reads as a choice stands by its verdict, since no record says that its problem is there.
      const byAngle = withAngle(withThirdCandidate(verdicts(run(), 'confirmed', 'fact'), 'no-kind'), 'SWEEP-3', 'DESIGN');
      assert.deepEqual(foldOf(commentOf(byAngle), words), [`${words.summary}: ${words.fact}`, `CONFIRMED: ${place(4)}. PLAUSIBLE: ${place(7)}, ${place(9)}.`, words.verifier(factOf('SWEEP-2')), words.recordedBefore(place(9))]);
    });

    it(`gives the mark in the list of the findings and in the list of the fixes to look at, and says what it means, in ${language} (R8, PD11)`, () => {
      const text = dryRun(verdicts(run(), 'fact', 'confirmed'));
      for (const part of [words.summaryLine, `- ${words.look}[`, pullRequestWordTables[language].inPartMeaning]) assert.equal(text.split(part).length, 2, `${JSON.stringify(part)} once`);
    });

    it(`gives a finding left as is the mark and no fold, in ${language}`, () => {
      const left = mergedRun('report', language, [{ ...originDecisions[1]!, id: 'RIPPLE-1' }, originDecisions[1]!]);
      const blocks = dryRun(verdicts(left, 'fact', 'confirmed')).split('\n\n');
      const start = blocks.indexOf(words.left);
      assert.notEqual(start, -1, 'the title has the mark');
      assert.equal(blocks.indexOf(words.verdict, start), blocks.indexOf('<a id="finding-2"></a>') - 1, 'the verdict has the mark and ends the finding');
      excludes(blocks.join('\n\n'), [words.summary, factOf('RIPPLE-1')], 'the reason');
    });

    it(`changes nothing for a mixed finding with only a choice, for one verdict and for a finding that is not merged, in ${language} (R6, R11)`, () => {
      const one = verdicts(run(), 'confirmed', 'confirmed');
      excludes(dryRun(one), words.marks, 'one verdict');
      for (const answer of [null, answerWith(null)]) {
        assert.equal(dryRun(verdicts(run(), 'confirmed', 'choice'), answer), dryRun(one, answer), 'a choice only');
        assert.equal(dryRun(withAngle(verdicts(run(), 'confirmed', 'no-kind'), 'SWEEP-2', 'ALTITUDE'), answer), dryRun(one, answer), 'no kind, from a design angle');
        assert.deepEqual(commentOf(withNothingMerged(one), answer), commentOf(one, answer), 'not merged');
      }
      const plausible = dryRun(verdicts(run(), 'fact', 'fact'));
      excludes(plausible, words.marks, 'each candidate is PLAUSIBLE');
      assert.ok(plausible.includes(words.verifier(factOf('RIPPLE-1'))), 'a PLAUSIBLE finding gives its reason as before');
    });
  }
});

describe('a finding that is confirmed in part in the form `requests` (R5, R6)', () => {
  const expected = {
    en: { name: 'Finding 1', checked: 'confirmed in the code', part: 'one part not confirmed', parts: 'some parts not confirmed', label: '**Not confirmed.**', recorded: 'Recorded during the review: ', noVerifier: 'deep-review did not examine one part of this finding.', noVerifierOfSome: 'deep-review did not examine some parts of this finding.' },
    ko: { name: '지적 사항 1', checked: '코드에서 확인함', part: '일부 미확인', parts: '일부 미확인', label: '**미확인.**', recorded: '리뷰 중에 기록한 내용: ', noVerifier: '이 지적 사항의 일부를 검토하지 않았습니다.', noVerifierOfSome: '이 지적 사항의 일부를 검토하지 않았습니다.' },
  } as const;
  const written = 'Does a caller give an empty file?';
  const answerWith = (unconfirmed: string | null): WriterAnswer => shortAnswer({ findings: [{ ...shortFix, fix: { ...shortFix.fix!, departure: null }, unconfirmed }] });

  for (const language of languages) {
    const words = expected[language];
    const run = (form: PublishForm = 'requests'): RunState => mergedRun(form, language);
    /** The block that says what is not confirmed, or null. */
    const partOf = (state: RunState, answer: WriterAnswer | null = null): string | null => commentOf(state, answer).find((block) => block.startsWith(words.label)) ?? null;
    const recorded = (...texts: readonly string[]): string => `${words.label} ${words.recorded}${texts.map((text) => `${capital(text)}.`).join(' ')}`;

    it(`says in the first line that one part is not confirmed, and gives that part, in ${language}`, () => {
      for (const [primary, merged, open] of [['fact', 'confirmed', 'RIPPLE-1'], ['confirmed', 'fact', 'SWEEP-2']] as const) {
        const state = verdicts(run(), primary, merged);
        assert.equal(commentOf(state)[0], `**${words.name}** (major, ${words.checked}, ${words.part})`);
        assert.equal(partOf(state), recorded(factOf(open)));
        assert.equal(partOf(state, answerWith(written)), `${words.label} ${written}`, 'the text of the writer');
        assert.equal(partOf(state, answerWith(null)), recorded(factOf(open)), 'an answer with no text for the part');
        excludes(dryRun(state, answerWith(written)).split('--- The comment of finding 1')[1]!, ['PLAUSIBLE', 'CONFIRMED', 'SWEEP-2'], 'the comment names no verdict and no candidate');
      }
    });

    it(`gives each part that is not confirmed and no choice, in ${language}`, () => {
      const part = (third: CandidateVerdict, answer: WriterAnswer | null = null): string | null => partOf(withThirdCandidate(verdicts(run(), 'confirmed', 'fact'), third), answer);
      assert.equal(part('fact'), recorded(factOf('SWEEP-2'), factOf('SWEEP-3')));
      assert.equal(part('choice'), recorded(factOf('SWEEP-2')));
      assert.equal(part('unexamined'), `${recorded(factOf('SWEEP-2'), summaryOf('SWEEP-3'))} ${words.noVerifier}`);
      assert.equal(part('unexamined', answerWith(written)), `${words.label} ${written} ${words.noVerifier}`);
      assert.equal(partOf(verdicts(run(), 'confirmed', 'unexamined')), `${recorded(summaryOf('SWEEP-2'))} ${words.noVerifier}`);
      assert.equal(partOf(withThirdCandidate(verdicts(run(), 'confirmed', 'unexamined'), 'fact')), `${recorded(summaryOf('SWEEP-2'), factOf('SWEEP-3'))} ${words.noVerifier}`, 'this form keeps the order of the candidates');
    });

    it(`says that some parts are open, with no number, when more than one is, in ${language}`, () => {
      const stateOf = (merged: CandidateVerdict, third: CandidateVerdict): RunState => withThirdCandidate(verdicts(run(), 'confirmed', merged), third);
      const first = (part: string): string => `**${words.name}** (major, ${words.checked}, ${part})`;
      assert.equal(commentOf(stateOf('fact', 'fact'))[0], first(words.parts), 'two facts');
      assert.equal(commentOf(stateOf('unexamined', 'unexamined'))[0], first(words.parts), 'two candidates that no verifier examined');
      assert.equal(partOf(stateOf('unexamined', 'unexamined')), `${recorded(summaryOf('SWEEP-2'), summaryOf('SWEEP-3'))} ${words.noVerifierOfSome}`);
      assert.equal(partOf(stateOf('unexamined', 'unexamined'), answerWith(written)), `${words.label} ${written} ${words.noVerifierOfSome}`);
      // The first line counts each open part, and the sentence only those that no verifier examined.
      assert.equal(commentOf(stateOf('fact', 'unexamined'))[0], first(words.parts), 'a fact and a candidate that no verifier examined');
      assert.equal(commentOf(stateOf('fact', 'choice'))[0], first(words.part), 'a choice is no open part');
    });

    it(`changes nothing for a mixed finding with only a choice, for one verdict and for a finding that is not merged, in ${language} (R6, R11)`, () => {
      const one = verdicts(run(), 'confirmed', 'confirmed');
      assert.equal(commentOf(one)[0], `**${words.name}** (major, ${words.checked})`);
      for (const answer of [null, answerWith(null)]) {
        assert.equal(dryRun(verdicts(run(), 'confirmed', 'choice'), answer), dryRun(one, answer), 'a choice only');
        assert.deepEqual(commentOf(withNothingMerged(one), answer), commentOf(one, answer), 'not merged');
      }
      excludes(dryRun(verdicts(run(), 'confirmed', 'choice')), [words.part, choiceOf('SWEEP-2')], 'a choice only');
      const plausible = verdicts(run(), 'fact', 'fact');
      excludes(dryRun(plausible), [words.part], 'each candidate is PLAUSIBLE');
      assert.equal(partOf(plausible), recorded(factOf('RIPPLE-1')), 'a PLAUSIBLE finding gives its reason as before');
    });
  }
});
