import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RunState } from '../../src/checkpoint/fold.ts';
import { approvalOf, type ApprovalOutcome } from '../../src/review/approval.ts';
import { briefChatForm, briefMarkdown, briefOf, candidateCounts } from '../../src/review/brief.ts';
import { languageFailures } from '../../src/review/language-rules.ts';
import { pullRequestWordTables } from '../../src/review/pull-request-words.ts';
import { renderReport } from '../../src/review/report.ts';
import { filled, requestsWordTables } from '../../src/review/requests-words.ts';
import { maxCandidates } from '../../src/review/schemas.ts';
import { searches, type Search } from '../../src/review/vocabulary.ts';
import { writerTask, type WriterTaskInput } from '../../src/review/writer-task.ts';
import { jsonOf } from '../helpers/brief-json.ts';
import { atLimit, fiveSearches, limitedState, withCandidates, withNoOtherGap } from '../helpers/candidate-limit.ts';
import { inKorean } from '../helpers/minor-form.ts';
import { dryRunOf, machine, renderedOf, stepsOf } from '../helpers/pull-request-review.ts';
import { partOf, requestsOf, requestsRun, shortAnswer, shortAsk, shortFix } from '../helpers/requests-form.ts';
import { approvingPullRequest, found, leftAlone, lowRisk, reported, reportInput, statistics, verified } from '../helpers/review-history.ts';
import { statsText } from '../helpers/stats.ts';

// A search at its limit (docs/changes/2027-01-03-search-at-its-limit.md): one entry of what the run did not examine names each search that returned as many candidates as the limit.

const limitOf = (state: RunState): string[] => briefOf(state).notExamined.filter((gap) => gap.kind === 'candidate-limit').map((gap) => gap.text);
/** The whole run with the candidates of `counts`. */
const run = (counts: Partial<Record<Search, number>>): RunState => withCandidates(reported(), counts).fold();
/** The run of a pull request in the form `requests` with the candidates of `counts`. */
const requests = (counts: Partial<Record<Search, number>>): RunState => withCandidates(requestsRun(), counts).fold();
const lines = (text: string): string[] => text.split('\n');

const one = (name: string): string => `The review pass for this kind of problem returned 12 candidates, which is its limit. There can be more: ${name}.`;
const many = (names: string): string => `The review pass for each of these kinds of problem returned 12 candidates, which is its limit. There can be more: ${names}.`;
const five = 'errors in changed lines, effects on other code, design problems, changes that treat only a symptom, problems that the other searches missed';
const fiveKorean = '바뀐 줄의 오류, 다른 코드에 미치는 영향, 설계 문제, 증상만 고친 변경, 다른 탐색이 놓친 문제';

describe('the count of the candidates of each search (R2)', () => {
  it('is the number in the record, before the deduplication, in the order in which the searches run', () => {
    const counts = candidateCounts(run({ SCAN: 12, DESIGN: 5 }).review!);
    assert.deepEqual(Object.entries(counts), [['SCAN', 12], ['REMOVALS', 0], ['RIPPLE', 1], ['FOOTGUNS', null], ['WRAPPERS', 0], ['EFFICIENCY', 0], ['DESIGN', 5], ['DUPLICATION', 0], ['ALTITUDE', 0], ['CONVENTIONS', 0], ['SWEEP', 2]]);
  });

  it('gives a candidate of the sweep to the sweep, and not to the angle that it names', () => {
    const state = run({ DESIGN: 11, SWEEP: 10 });
    assert.equal(Object.values(state.review!.candidates).filter((candidate) => candidate.angle === 'DESIGN').length > 12, true);
    assert.equal(candidateCounts(state.review!).DESIGN, 11);
    assert.equal(candidateCounts(state.review!).SWEEP, 10);
    assert.deepEqual(limitOf(state), []);
  });

  it('is absent for a search with no recorded answer: one that failed, and each one after the stop of a run', () => {
    assert.equal(candidateCounts(run({}).review!).FOOTGUNS, null);
    const stopped = candidateCounts(withCandidates(verified(), { RIPPLE: 12 }).fold().review!);
    assert.equal(stopped.SWEEP, null);
    assert.equal(stopped.RIPPLE, 12);
  });
});

describe('the entry of the brief and of the report (R1, R3)', () => {
  it('is absent when no search is at the limit, and for 11 candidates', () => {
    assert.deepEqual(limitOf(run({})), []);
    assert.deepEqual(limitOf(run({ SCAN: 11, DESIGN: 11, SWEEP: 11 })), []);
  });

  it('names one search, and the sweep when it is alone', () => {
    assert.deepEqual(limitOf(run({ DESIGN: 12 })), [one('design problems')]);
    assert.deepEqual(limitOf(run({ SWEEP: 12 })), [one('problems that the other searches missed')]);
  });

  it('names more searches in one entry, in the order in which they run, as the last entry', () => {
    const state = run(atLimit([...fiveSearches].reverse()));
    assert.deepEqual(limitOf(state), [many(five)]);
    assert.equal(briefOf(state).notExamined.at(-1)!.text, many(five));
  });

  it('is in the report 2 times, in the short form of the chat and in the JSON form, which stays at version 12', () => {
    const state = run(atLimit(fiveSearches));
    const report = renderReport(state, reportInput);
    assert.ok(lines(report).includes(`- ${many(five)}`), report);
    assert.equal(report.split(many(five)).length - 1, 2);
    assert.ok(briefChatForm(briefOf(state)).join('\n').includes(many(five)));
    const local = { copy: null, record: '/w/record', repository: '/w', store: '/w/store', continueCommand: null };
    const json = jsonOf(state, local);
    assert.equal(json.version, 12);
    assert.equal(json.notExamined.at(-1), many(five));
    assert.deepEqual(json.notExamined.slice(0, -1), jsonOf(run({}), local).notExamined);
  });

  it('follows the sentence that each pass ran when it is alone, and another entry takes the place of that sentence (PD3)', () => {
    const ran = 'Every review pass ran, and a verifier examined each candidate.';
    const merge = (state: RunState): string => briefMarkdown(briefOf(state)).find((line) => line.includes('No check ran'))!;
    assert.ok(merge(withNoOtherGap(run({}))).includes(ran));
    assert.ok(merge(withNoOtherGap(run({ DESIGN: 12 }))).includes(`${ran} ${one('design problems')}`));
    const beside = merge(run({ DESIGN: 12 }));
    assert.ok(!beside.includes(ran), beside);
    assert.ok(beside.includes('The footguns review pass did not run') && beside.includes(one('design problems')), beside);
  });

  it('is there for a run with the first version of the event, and for one that stopped before its sweep', () => {
    const history = withCandidates(reported(), { ALTITUDE: 12 });
    assert.ok(history.events.filter((event) => event.kind === 'candidates.recorded').every((event) => event.version === 1));
    assert.deepEqual(limitOf(history.fold()), [one('changes that treat only a symptom')]);
    assert.deepEqual(limitOf(withCandidates(found(), { SCAN: 12 }).fold()), [one('errors in changed lines')]);
  });

  it('has the same limit as the schemas of the answers', () => {
    assert.equal(maxCandidates, 12);
  });
});

describe('the task of the writer (R5)', () => {
  const input = { worktree: '/w', evidence: { read: () => null } as never, machine, commitMessages: { kind: 'working-tree' }, version: 5 } as unknown as WriterTaskInput;
  const gapOf = (state: RunState): string[] => lines(writerTask({ ...state, review: { ...state.review!, explanation: null } } as RunState, input)).filter((line) => line.startsWith('- searches that ran'));

  it('has one line with the plain names, and says that nobody knows if there are more', () => {
    assert.deepEqual(gapOf(requests({})), []);
    assert.deepEqual(gapOf(requests(atLimit(fiveSearches))), [`- searches that ran and returned 12 candidates, which is the limit for each, by what each looks for: ${five}; nobody knows if there are more, so do not write that the review missed one`]);
  });
});

describe('the posted review in the form `requests` (R4)', () => {
  const itemsOf = (state: RunState, korean = false, answer = shortAnswer()): string[] => lines(partOf(requestsOf(korean ? inKorean(state) : state, answer).body, korean ? '이 리뷰가 검토하지 않은 것' : 'What this review did not examine')).filter((line) => line.startsWith('- '));
  const limitLines = (state: RunState, korean = false): string[] => itemsOf(state, korean).filter((line) => /its limit of|한도인/.test(line));

  it('has no line when no search is at the limit', () => {
    assert.deepEqual(limitLines(requests({})), []);
    assert.deepEqual(limitLines(requests({}), true), []);
  });

  it('has one line for one search and one for more, in the 2 languages', () => {
    assert.deepEqual(limitLines(requests({ SWEEP: 12 })), ['- The search for this kind of problem reached its limit of 12 possible defects. There can be more: problems that the other searches missed.']);
    assert.deepEqual(limitLines(requests(atLimit(fiveSearches))), ['- The search for each of these kinds of problem reached its limit of 12 possible defects. There can be more: errors in changed lines, effects on other code, design problems. There can be more: changes that treat only a symptom, problems that the other searches missed.']);
    assert.deepEqual(limitLines(requests({ SWEEP: 12 }), true), ['- 다음 종류의 문제를 찾는 탐색은 결함 후보를 한도인 12건까지 찾았습니다. 문제가 더 있을 수 있습니다: 다른 탐색이 놓친 문제.']);
    assert.deepEqual(limitLines(requests(atLimit(fiveSearches)), true), ['- 다음 종류의 문제를 찾는 탐색은 각각 결함 후보를 한도인 12건까지 찾았습니다. 문제가 더 있을 수 있습니다: 바뀐 줄의 오류, 다른 코드에 미치는 영향, 설계 문제. 문제가 더 있을 수 있습니다: 증상만 고친 변경, 다른 탐색이 놓친 문제.']);
  });

  it('passes the rules of the language with the real names, for each search alone, for the 5 of the largest recorded case and for all', () => {
    for (const limited of [...searches.map((search) => [search]), fiveSearches, searches]) {
      for (const korean of [false, true]) {
        const language = korean ? 'ko' : 'en';
        const line = limitLines(limitedState(requestsRun(), limited), korean)[0] ?? '';
        for (const search of limited) assert.ok(line.includes(pullRequestWordTables[language].searches[search]), `${search} in ${language}: ${line}`);
        assert.deepEqual(languageFailures(line.slice(2), language), [], line);
      }
    }
  });

  it('keeps the limit of a sentence for any 3 names, the most that one sentence gives, in the 2 languages', () => {
    const sets = searches.flatMap((first, index) => searches.slice(index + 1).flatMap((second, next) => searches.slice(index + next + 2).map((third) => [first, second, third])));
    assert.equal(sets.length, 165);
    for (const language of ['en', 'ko'] as const) {
      for (const set of sets) {
        const sentence = filled(requestsWordTables[language].gapCandidateLimitNames, { names: set.map((search) => pullRequestWordTables[language].searches[search]).join(', ') });
        assert.deepEqual(languageFailures(sentence, language), [], sentence);
      }
    }
  });

  it('gives in the shortest form the number of the searches, and that there can be more', () => {
    const long = shortAnswer({ findings: [{ ...shortFix, title: `${'x'.repeat(70_000)}.` }, shortAsk] });
    assert.ok(itemsOf(requests(atLimit(fiveSearches)), false, long).includes('- Kinds of problem for which the search reached its limit of possible defects, so there can be more: 5.'));
    assert.ok(itemsOf(requests(atLimit(fiveSearches)), true, long).includes('- 탐색이 결함 후보 한도에 도달해서 더 있을 수 있는 문제의 종류: 5개.'));
  });

  it('is in the dry run of `publish`, in the 2 languages', () => {
    assert.ok(dryRunOf(requests({ DESIGN: 12 })).join('\n').includes('There can be more: design problems.'));
    assert.ok(dryRunOf(inKorean(requests({ DESIGN: 12 }))).join('\n').includes('문제가 더 있을 수 있습니다: 설계 문제.'));
  });
});

describe('the posted review in the form `report` (R4)', () => {
  const report = (counts: Partial<Record<Search, number>>): RunState => withCandidates(requestsRun({ form: 'report' }), counts).fold();
  const english = `- Searches that reached their limit of candidates, so there can be more: ${five}. Limit for each search: 12.`;
  const korean = `- 후보 한도에 도달해서 문제가 더 있을 수 있는 탐색: ${fiveKorean}. 탐색마다의 한도: 12.`;

  it('has the entry as facts in the 2 languages, and none when no search is at the limit', () => {
    assert.ok(lines(renderedOf(report(atLimit(fiveSearches))).body).includes(english));
    assert.ok(lines(renderedOf(inKorean(report(atLimit(fiveSearches)))).body).includes(korean));
    assert.ok(!renderedOf(report({})).body.includes('limit of candidates'));
    assert.ok(!renderedOf(inKorean(report({}))).body.includes('후보 한도'));
  });

  it('takes the place of the line that the review has no gap (PD3)', () => {
    const none = '- Gaps: none.';
    assert.ok(lines(renderedOf(withNoOtherGap(report({}))).body).includes(none));
    const body = lines(renderedOf(withNoOtherGap(report({ SWEEP: 12 }))).body);
    assert.ok(!body.includes(none));
    assert.ok(body.includes('- Searches that reached their limit of candidates, so there can be more: problems that the other searches missed. Limit for each search: 12.'));
  });

  it('has the label alone in the shortest form, in the 2 languages', () => {
    const state = report(atLimit(fiveSearches));
    const reading = { title: 'x', what: 'w'.repeat(70_000), why: null, whyFrom: [], restsOn: [] };
    // The account of the triage leaves only with the shortest form.
    const padded = { ...state, review: { ...state.review!, change: { kind: 'given', reading } } } as unknown as RunState;
    for (const [given, label] of [[padded, 'Searches that reached their limit of candidates, so there can be more'], [inKorean(padded), '후보 한도에 도달해서 문제가 더 있을 수 있는 탐색']] as const) {
      const form = renderedOf(given, null);
      assert.equal(stepsOf(form).at(-1), 'floor');
      assert.ok(lines(form.body).includes(`- ${label}`), label);
    }
  });

  it('is in the dry run of `publish`, in the 2 languages', () => {
    assert.ok(dryRunOf(report(atLimit(fiveSearches))).join('\n').includes(english.slice(2)));
    assert.ok(dryRunOf(inKorean(report(atLimit(fiveSearches)))).join('\n').includes(korean.slice(2)));
  });
});

describe('the approval (PD2)', () => {
  const approving = (counts: Partial<Record<Search, number>>): RunState => withCandidates(approvingPullRequest('clean', lowRisk, leftAlone), counts).fold();
  const outcomeOf = (state: RunState): ApprovalOutcome => approvalOf({ reviewed: state, run: state, policy: { policy: 'clean', layer: 'repository' }, author: 'octo-author', readAccount: () => 'acme-review-bot' });

  it('has the same outcome and conditions with a search at the limit', () => {
    const outcome = outcomeOf(approving(atLimit(fiveSearches)));
    assert.deepEqual(outcome, outcomeOf(approving({})));
    assert.equal(outcome.event, 'APPROVE');
  });

  it('is in a review that shows the entry, in the 2 forms', () => {
    const state = approving({ DESIGN: 12 });
    const approval = outcomeOf(state);
    assert.ok(renderedOf(state, null, undefined, { approval }).body.includes('so there can be more: design problems.'));
    assert.ok(requestsOf(state, null, undefined, { approval }).body.includes('There can be more: design problems.'));
  });
});

describe('`report --stats` (R6)', () => {
  const rows = (state: RunState): string[] => lines(statsText(state, statistics)).filter((line) => /^\| (Search|[A-Z]+|Sweep) \|/.test(line) && line.split('|').length === 6);

  it('gives the number of the candidates of each search, and marks the ones at the limit', () => {
    const shown = rows(run({ SCAN: 12, DESIGN: 11, SWEEP: 12 }));
    assert.equal(shown[0], '| Search | Ran | Candidates | Lead from SCAN |');
    assert.ok(shown.includes('| SCAN | run (as the triage) | 12 (the limit) | - |'), shown.join('\n'));
    assert.ok(shown.includes('| RIPPLE | run | 1 | the callers of parse() |'));
    assert.ok(shown.includes('| DESIGN | run | 11 | none |'));
    assert.ok(shown.some((row) => /^\| FOOTGUNS \| not run \(.*\) \| - \| none \|$/.test(row)));
    assert.equal(shown.at(-1), '| Sweep | run | 12 (the limit) | - |');
    assert.equal(shown.length, 12);
  });

  it('has no number for the sweep of a run that stopped before it', () => {
    assert.equal(rows(withCandidates(verified(), { RIPPLE: 12 }).fold()).at(-1), '| Sweep | not run | - | - |');
  });
});
