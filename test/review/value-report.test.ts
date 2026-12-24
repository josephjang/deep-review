// The review value in the report, in its statistics and in the JSON form
// (R9, R11, R12, T5, T8 of the review value of a finding): the 6 starts of
// the field, each sentence of Table 7, the paragraph that explains it once,
// the line of a failure, and the field `reviewValue` of version 12.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RunState } from '../../src/checkpoint/fold.ts';
import { briefJsonV11, briefJsonV12, citationPlaceKindsV12, reviewValueWordsV12, type BriefJsonV12 } from '../../src/review/brief-json.ts';
import { briefOf } from '../../src/review/brief.ts';
import { closedText } from '../../src/review/markdown.ts';
import { findingBlockOf, renderReport } from '../../src/review/report.ts';
import { reviewValueParagraph } from '../../src/review/value-report.ts';
import { actionabilityValues, actionCostChecks, addedInformationValues, citationPlaceKinds, reviewValues, statementParts, valueSentences } from '../../src/review/vocabulary.ts';
import { jsonOf } from '../helpers/brief-json.ts';
import { fixAndAsk, formPullRequest, originDecisions, readOnlyReported, recordedValue, reportInput, rewritten, statedResult, statistics, valuedPullRequest, valuerAnswers, valuerFails, withSeverity, withValuer, type History } from '../helpers/review-history.ts';
import { statsText } from '../helpers/stats.ts';

const local = { copy: null, record: '/r/artifacts/abc', repository: '/r', store: '/r/artifacts', continueCommand: null };
/** The time each event of a history has, which the fields of a person give. */
const personAt = (state: RunState, id: string): string => state.review!.personValues[id]!.at;

/** The run of `valuedPullRequest` whose valuer gave RIPPLE-1 the facts of `change` and SWEEP-1 the plain ones, RIPPLE-1 at `severity`. */
const valued = (change: Record<string, unknown> = {}, severity = 'major'): History => valuedPullRequest(valuerAnswers([recordedValue('RIPPLE-1', change), recordedValue('SWEEP-1')]), fixAndAsk, severity);
/** The same with the entry of RIPPLE-1 refused. */
const refusing = (reason = 'the source does not contain the quote; the basis of the actionability is blank'): History => valuedPullRequest(valuerAnswers([recordedValue('SWEEP-1')], [{ id: 'RIPPLE-1', reason }]));
/** The same history once a person recorded a value of RIPPLE-1. */
const judged = (history: History, value: string, read: string | null, note: string | null = null): RunState => history.add('value.judged', { id: 'RIPPLE-1', value, note, read }).fold();

/** The field `Review value` in the block of the finding `id`, or null for a block with none. */
function fieldOf(state: RunState, id = 'RIPPLE-1'): string | null {
  const lines = findingBlockOf(state, id)!.filter((line) => line.startsWith('- Review value: '));
  assert.ok(lines.length <= 1, 'one field at most');
  return lines[0]?.slice(2) ?? null;
}

/** The sentences of the plain facts of `recordedValue` for RIPPLE-1, which the decider gave a fix. */
const plain = 'The change does not state this result (`not-stated`). No text of the change names the result of RIPPLE-1. This change can remove the defect (`removes`). A guard at src/a.ts:4 removes the failure. The evidence is in the cited lines (`cited-lines`). src/a.ts:4 shows the read and the failure. The review asked for an edit (`edit`).';
const unexamined = 'A model gave these facts, and no verifier examined them.';

describe('the field of the review value in the block of a finding (R11, Table 7)', () => {
  it('starts with the value of the facts, and gives the severity as the reason for a critical finding', () => {
    assert.equal(fieldOf(valued().fold()), `Review value: \`high\`. ${unexamined} ${plain}`);
    const stated = 'The change already states this result (`already-stated`), in the description of the pull request: `parse stops with an error`. The author of the change stated this, and the review did not confirm it.';
    const rest = plain.slice(plain.indexOf('This change can remove'));
    assert.equal(fieldOf(valued({ addedInformation: statedResult() }).fold()), `Review value: \`low\`. ${unexamined} ${stated} ${rest}`);
    assert.equal(fieldOf(valued({ addedInformation: statedResult() }, 'critical').fold()), `Review value: \`high\`, because the severity is \`critical\`. ${unexamined} ${stated} ${rest}`);
  });

  it('starts with the value of a person, the time, the note when there is one, and what deep-review read', () => {
    const facts = { addedInformation: statedResult() };
    const sentences = fieldOf(valued(facts).fold())!.split(`${unexamined} `)[1]!;
    const noted = judged(valued(facts), 'high', 'low', 'the reviewer did not know it');
    assert.equal(fieldOf(noted), `Review value: \`high\`, recorded by a person on ${personAt(noted, 'RIPPLE-1')}. Note: the reviewer did not know it. deep-review read \`low\` from these facts, which a model gave and no verifier examined: ${sentences}`);
    const bare = judged(valued(facts), 'high', 'low');
    assert.equal(fieldOf(bare), `Review value: \`high\`, recorded by a person on ${personAt(bare, 'RIPPLE-1')}. deep-review read \`low\` from these facts, which a model gave and no verifier examined: ${sentences}`);
    const critical = judged(valued({}, 'critical'), 'low', 'high');
    assert.equal(fieldOf(critical), `Review value: \`low\`, recorded by a person on ${personAt(critical, 'RIPPLE-1')}. deep-review read \`high\`, because the severity is \`critical\`. ${unexamined} ${plain}`);
  });

  it('gives no value and the reason for an entry the engine refused, until a person records one', () => {
    const why = 'A model gave no valid facts for this finding: the source does not contain the quote; the basis of the actionability is blank.';
    assert.equal(fieldOf(refusing().fold()), `Review value: none. ${why}`);
    const bare = judged(refusing(), 'high', null);
    assert.equal(fieldOf(bare), `Review value: \`high\`, recorded by a person on ${personAt(bare, 'RIPPLE-1')}. ${why}`);
    const noted = judged(refusing(), 'low', null, 'known');
    assert.equal(fieldOf(noted), `Review value: \`low\`, recorded by a person on ${personAt(noted, 'RIPPLE-1')}. Note: known. ${why}`);
  });

  it('comes after the lines of the decision and before those of the fix, in the block of each finding that the valuer got alone', () => {
    const history = valued();
    const labels = (state: RunState, id: string): string[] => findingBlockOf(state, id)!.filter((line) => line.startsWith('- ')).map((line) => line.slice(2).split(/[:,]/)[0]!);
    assert.deepEqual(labels(history.fold(), 'RIPPLE-1').slice(-3), ['Plan', 'Rejected', 'Review value']);
    assert.deepEqual(labels(history.fold(), 'SWEEP-1').slice(-2), ['To answer', 'Review value']);
    const [ripple, sweep] = [originDecisions[0]!, originDecisions[1]!];
    const left = valuedPullRequest(valuerAnswers([recordedValue('RIPPLE-1')]), [ripple, sweep]).fold();
    assert.equal(left.review!.decisions!.find((decision) => decision.id === 'SWEEP-1')!.decision, 'leave');
    assert.equal(fieldOf(left, 'SWEEP-1'), null, 'a finding left as is asks nothing of its reader');
    assert.notEqual(fieldOf(left, 'RIPPLE-1'), null);
  });

  it('has one sentence for each value of each part, which names the value in parentheses', () => {
    const quoted = '`parse stops with an error`.';
    const cases: [change: Record<string, unknown>, sentence: string][] = [
      [{}, 'The change does not state this result (`not-stated`).'],
      [{ addedInformation: statedResult() }, `The change already states this result (\`already-stated\`), in the description of the pull request: ${quoted} The author of the change stated this, and the review did not confirm it.`],
      [{ addedInformation: statedResult({ source: { kind: 'commit', commit: 'c'.repeat(40) } }) }, `in a commit message of the change (${'c'.repeat(12)}): ${quoted} The author of the change stated this`],
      [{ addedInformation: statedResult({ source: { kind: 'file', path: 'docs/plan.md', part: 'document' } }) }, `in the document \`docs/plan.md\`: ${quoted} The author of the change stated this`],
      [{ addedInformation: statedResult({ source: { kind: 'file', path: 'test/a.test.ts', part: 'test' } }) }, `in a test in the file \`test/a.test.ts\`: ${quoted} The author`],
      [{ addedInformation: statedResult({ source: { kind: 'file', path: 'src/a.ts', part: 'comment' } }) }, `in a comment in the file \`src/a.ts\`: ${quoted} The author`],
      [{ addedInformation: statedResult({ source: { kind: 'file', path: 'docs/plan.md', part: 'document' }, older: true }) }, `A document that the change names already states this result (\`already-stated\`), in the document \`docs/plan.md\`: ${quoted} These words are older than the change, and the review did not confirm them.`],
      [{}, 'This change can remove the defect (`removes`). A guard'],
      [{ actionability: { value: 'limits', basis: 'b' } }, 'This change can only limit the defect (`limits`). b. The evidence'],
      [{}, 'The evidence is in the cited lines (`cited-lines`). src/a.ts:4'],
      [{ actionCost: { check: 'other-code', basis: 'b' } }, 'The evidence is in code outside the cited lines (`other-code`). b. The review'],
    ];
    for (const [change, sentence] of cases) {
      const field = fieldOf(valued(change).fold())!;
      assert.ok(field.includes(sentence), `${sentence}\nin ${field}`);
      assert.ok(field.endsWith('The review asked for an edit (`edit`).'));
    }
    assert.ok(fieldOf(valued().fold(), 'SWEEP-1')!.endsWith('The review asked for an answer (`answer`).'));
    // The basis of a statement is in the JSON form alone: its sentence has the quote.
    assert.ok(!fieldOf(valued({ addedInformation: statedResult() }).fold())!.includes('The description names the result.'));
    // An open fact permits the third value of the check.
    const open = rewritten(formPullRequest('report', {}, fixAndAsk), (kind, payload) => (kind === 'verdicts.recorded' && payload.phase === 'verification'
      ? { ...payload, verdicts: (payload.verdicts as Record<string, unknown>[]).map((entry) => ({ ...entry, verdict: 'PLAUSIBLE', unconfirmed: { kind: 'fact', text: 'whether a caller passes null' } })) }
      : undefined));
    const outside = withValuer(open, valuerAnswers([recordedValue('RIPPLE-1', { actionCost: { check: 'outside-fact', basis: 'b' } }), recordedValue('SWEEP-1')])).fold();
    assert.ok(fieldOf(outside)!.includes('The evidence needs a fact from outside the repository (`outside-fact`). b. The review'));
  });

  it('names the title of the pull request when the title holds the statement', () => {
    const title = valued().fold().scope!.pullRequest!.title;
    const field = fieldOf(valued({ addedInformation: statedResult({ quote: title }) }).fold())!;
    assert.ok(field.includes(`in the title of the pull request: \`${title}\``), field);
  });

  it('keeps the words after a quote, a basis, a note and a reason as they are, whatever signs of Markdown these have', () => {
    const quote = 'a `span` and ``two`` ** <b>\n# heading';
    const basis = 'An open ` tick, <b> and **\n- a list';
    const state = judged(valued({ addedInformation: statedResult({ quote }), actionability: { value: 'removes', basis }, actionCost: { check: 'other-code', basis: 'ends in `` two' } }), 'high', 'low', 'a ` note');
    const field = fieldOf(state)!;
    assert.ok(!field.includes('\n'), 'one line');
    assert.ok(field.includes('in the description of the pull request: ```a `span` and ``two`` ** <b> # heading```. The author'), field);
    assert.ok(field.includes('Note: a \\` note. deep-review read `low`'), field);
    assert.ok(field.includes('An open \\` tick, \\<b> and \\*\\* - a list. The evidence is in code outside the cited lines (`other-code`). ends in \\`\\` two. The review asked'), field);
    const refused = fieldOf(refusing('the file docs/`a.md does not contain the quote').fold())!;
    assert.ok(refused.endsWith('the file docs/\\`a.md does not contain the quote.'), refused);
    assert.equal(closedText('a `b` \\` c ` d'), 'a `b` \\` c \\` d', 'a code span and an escaped tick stay as they are');
  });

  it('ends a quote with one stop, its own when it has one, whatever line breaks and blanks the recorded quote has', () => {
    const cases: [quote: string, shown: string][] = [
      ['It stops.', '`It stops.`'],
      ['A free reservation\ngets no refund.', '`A free reservation gets no refund.`'],
      ['gets no refund. ', '`gets no refund.`'],
      ['\n  gets no refund.\n', '`gets no refund.`'],
      ['A free reservation\ngets no refund', '`A free reservation gets no refund`.'],
      [' gets no refund ', '`gets no refund`.'],
    ];
    for (const [quote, shown] of cases) {
      const state = valued({ addedInformation: statedResult({ quote }) }).fold();
      const field = fieldOf(state)!;
      assert.ok(field.includes(`in the description of the pull request: ${shown} The author`), `${JSON.stringify(quote)}\nin ${field}`);
      assert.equal(jsonOf(state, local).findings[0]!.reviewValue!.facts!.addedInformation.statement!.quote, quote, 'the JSON form keeps the quote as recorded');
    }
  });

  it('writes the number of another finding and no scratch directory in a basis, as the rest of the block does', () => {
    const field = fieldOf(valued({ actionability: { value: 'removes', basis: 'The fix of RIPPLE-1 also removes SWEEP-1.' } }).fold())!;
    assert.ok(field.includes('The fix of RIPPLE-1 also removes SWEEP-1 (finding 2).'), field);
  });
});

describe('the explanation of the review value in the report (R11)', () => {
  it('is there once, before the first block with the field, and says what code read and what nobody judged', () => {
    const both = renderReport(valued().fold(), reportInput);
    assert.equal(both.split(reviewValueParagraph).length, 2);
    assert.ok(both.includes(`\n\n${reviewValueParagraph}\n\n<a id="finding-1"></a>`));
    // The decider left the first finding, so its block has no field and the paragraph comes after it.
    const second = valuedPullRequest(valuerAnswers([recordedValue('SWEEP-1')]), [{ ...originDecisions[1]!, id: 'RIPPLE-1' }, fixAndAsk[1]!]).fold();
    assert.ok(renderReport(second, reportInput).includes(`\n\n${reviewValueParagraph}\n\n<a id="finding-2"></a>`));
    assert.match(reviewValueParagraph, /Code read it from the decision, and no worker judged the size of the response\./);
    for (const value of [...reviewValues, ...addedInformationValues, ...actionabilityValues, ...actionCostChecks, ...Object.keys(valueSentences.response)]) assert.ok(reviewValueParagraph.includes(`\`${value}\``), value);
  });

  it('comes with the block that `report --finding` prints, when the block has the field', () => {
    const state = valued().fold();
    const block = findingBlockOf(state, 'RIPPLE-1')!;
    assert.deepEqual(findingBlockOf(state, 'RIPPLE-1', true), [reviewValueParagraph, '', ...block]);
    const older = formPullRequest('report', {}, fixAndAsk).fold();
    assert.deepEqual(findingBlockOf(older, 'RIPPLE-1', true), findingBlockOf(older, 'RIPPLE-1'));
  });

  it('leaves the top of the report as it is in a run with no valuer', () => {
    const without = withSeverity(formPullRequest('report', {}, fixAndAsk), 'RIPPLE-1', 'major').fold();
    const top = (state: RunState): string => renderReport(state, reportInput).split('\n## Findings\n')[0]!;
    for (const state of [valued().fold(), refusing().fold(), judged(valued(), 'low', 'high'), valuedPullRequest(valuerFails).fold()]) {
      assert.equal(top(state), top(without));
      assert.deepEqual(briefOf(state), briefOf(without));
    }
  });
});

describe('a valuer that gave no facts, in the report (R9, T5)', () => {
  const without = (): RunState => withSeverity(formPullRequest('report', {}, fixAndAsk), 'RIPPLE-1', 'major').fold();

  it('is one line of what the review covered with the reason, and no other line of the report changes but the totals', () => {
    const lines = (state: RunState): string[] => renderReport(state, reportInput).split('\n');
    const [failed, none] = [lines(valuedPullRequest(valuerFails).fold()), lines(without())];
    const added = failed.filter((line) => !none.includes(line));
    assert.deepEqual(added.filter((line) => !line.startsWith('Totals: ')), ['- No worker judged the review value of the findings, so no block of a finding gives one. Why: failed: The answer does not match the output schema.']);
    assert.deepEqual(none.filter((line) => !failed.includes(line) && !line.startsWith('Totals: ')), []);
    assert.ok(failed.indexOf(added[0]!) > failed.indexOf('## What the review covered') && failed.indexOf(added[0]!) < failed.indexOf('## Refuted at verification'));
  });

  it('is not among the gaps of the brief, also when a stop ended its worker and it did not run again', () => {
    const lost = (label: string): RunState => {
      const state = without();
      const worker = Object.values(state.workers)[0]!;
      const id = '00000000-0000-4000-8000-000000000099';
      return { ...state, workers: { ...state.workers, [id]: { launch: { ...worker.launch, workerId: id, label }, status: 'lost' } as never } };
    };
    assert.deepEqual(briefOf(lost('valuer explanation:value')).notExamined, briefOf(without()).notExamined);
    assert.equal(briefOf(lost('writer explanation:explanation')).notExamined.length, briefOf(without()).notExamined.length + 1, 'another worker is a gap');
  });
});

describe('the valuer in the statistics (R11)', () => {
  it('has a line with its state, its time and its cost, and none in a run with no valuer', () => {
    assert.match(statsText(valued().fold(), statistics), /^The valuer of the findings: run; 1 worker, [0-9.]+ wall seconds, cost 0\.50 USD\.$/m);
    assert.match(statsText(valuedPullRequest(valuerFails).fold(), statistics), /^The valuer of the findings: not run \(failed: The answer does not match the output schema\); 2 workers, [0-9.]+ wall seconds, cost 1\.00 USD\.$/m);
    assert.doesNotMatch(statsText(formPullRequest('report', {}, fixAndAsk).fold(), statistics), /valuer/);
    const leave = [{ ...originDecisions[1]!, id: 'RIPPLE-1' }, originDecisions[1]!];
    assert.match(statsText(valuedPullRequest((history) => history, leave).fold(), statistics), /^The valuer of the findings: not run, since the review asks about no finding; 0 workers, /m);
  });
});

describe('the review value in version 12 of the JSON form (R12, TD10)', () => {
  const valueJson = (state: RunState, at = 0): BriefJsonV12['findings'][number]['reviewValue'] => jsonOf(state, local).findings[at]!.reviewValue;

  it('gives each part of the record of a finding, and the run\'s answer', () => {
    const state = judged(valued({ addedInformation: statedResult({ source: { kind: 'file', path: 'docs/plan.md', part: 'document' }, older: true }) }), 'high', 'low', 'new to me');
    const json = jsonOf(state, local);
    assert.ok(briefJsonV12.safeParse(json).success);
    assert.deepEqual(json.valuer, { state: 'recorded', reason: null });
    assert.deepEqual(json.findings[0]!.reviewValue, {
      value: 'high',
      by: 'person',
      fromFacts: 'low',
      facts: {
        addedInformation: { value: 'already-stated', basis: 'The description names the result.', statement: { quote: 'parse stops with an error', source: { kind: 'file', path: 'docs/plan.md', part: 'document' }, older: true } },
        actionability: { value: 'removes', basis: 'A guard at src/a.ts:4 removes the failure.' },
        actionCost: { check: 'cited-lines', basis: 'src/a.ts:4 shows the read and the failure.' },
      },
      response: 'edit',
      refused: null,
      person: { value: 'high', note: 'new to me', at: personAt(state, 'RIPPLE-1') },
    });
    const sweep = json.findings[1]!.reviewValue!;
    assert.deepEqual([sweep.value, sweep.by, sweep.fromFacts, sweep.facts!.addedInformation.statement, sweep.response, sweep.person], ['high', 'facts', 'high', null, 'answer', null]);
  });

  it('gives the reason and no facts for an entry the engine refused, with the value of a person', () => {
    const reason = 'the source does not contain the quote; the basis of the actionability is blank';
    const none = { value: null, by: null, fromFacts: null, facts: null, response: 'edit', refused: reason, person: null };
    assert.deepEqual(valueJson(refusing().fold()), none);
    const state = judged(refusing(), 'low', null);
    assert.deepEqual(valueJson(state), { ...none, value: 'low', by: 'person', person: { value: 'low', note: null, at: personAt(state, 'RIPPLE-1') } });
    assert.ok(briefJsonV12.safeParse(jsonOf(state, local)).success);
  });

  it('is null for each finding of a run with a failure or no valuer, whose field of the run says which', () => {
    const failed = jsonOf(valuedPullRequest(valuerFails).fold(), local);
    assert.deepEqual(failed.valuer, { state: 'failed', reason: 'failed: The answer does not match the output schema' });
    const older = jsonOf(readOnlyReported().fold(), local);
    assert.deepEqual(older.valuer, { state: 'none', reason: null });
    for (const json of [failed, older]) {
      assert.deepEqual(json.findings.map((finding) => finding.reviewValue), [null, null]);
      assert.ok(briefJsonV12.safeParse(json).success);
    }
    assert.equal(fieldOf(readOnlyReported().fold()), null, 'nor has a block of an older run the field');
  });

  it('writes out its words, equal to the vocabulary of today, so a new word is a new version', () => {
    assert.deepEqual(reviewValueWordsV12, { values: reviewValues, addedInformation: addedInformationValues, actionability: actionabilityValues, check: actionCostChecks, response: Object.keys(valueSentences.response), parts: statementParts });
    assert.deepEqual([...citationPlaceKindsV12], [...citationPlaceKinds]);
    const kindOf = (version: typeof briefJsonV11 | typeof briefJsonV12): readonly string[] => version.shape.related.unwrap().shape.citations.element.shape.place.shape.kind.options;
    assert.deepEqual([kindOf(briefJsonV11).includes('valuer'), kindOf(briefJsonV12).includes('valuer')], [false, true]);
  });
});
