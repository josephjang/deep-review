import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RunState } from '../../src/checkpoint/fold.ts';
import { recordedMinorOf } from '../../src/checkpoint/publish-fold.ts';
import { recordedFormOf } from '../../src/checkpoint/settings-state.ts';
import type { WriterAnswer } from '../../src/review/explanation.ts';
import { placeFindings, recordedValuesOf } from '../../src/review/pull-request-view.ts';
import { dryRunLines, formOfReview } from '../../src/review/publish.ts';
import { publishForms, type PublishForm } from '../../src/review/vocabulary.ts';
import { filesWith, machine, writerAnswer } from '../helpers/pull-request-review.ts';
import { askDecision, originDecisions, originOfValue, type History } from '../helpers/review-history.ts';
import { requestsRun, shortAnswer, threeDecisions, type RequestsRun } from '../helpers/requests-form.ts';

// R1, R2, R16, R18 and R19 of the review that gives requests: what `publish` reads of the form that a run recorded.

/** The dry run of `state` in the form it recorded, or `report` for a run that recorded none, as `publish` makes it. */
function dryRunOf(state: RunState, answer: WriterAnswer | null = null): string[] {
  const review = state.review!;
  const form = recordedFormOf(review)?.value ?? 'report';
  const places = placeFindings(review, filesWith(), recordedValuesOf(review), form);
  const made = formOfReview(form, { state, fixPass: 'to-come', answer, places, machine, engine: '0.0.0+dev', serial: 1, approval: null });
  return dryRunLines(state, places, made, [], null, recordedMinorOf(review));
}

/** The state with the values of the settings of the minor findings, each set by the repository's file. */
const withMinor = (state: RunState, fix: string, ask: string): RunState => {
  const { configuration } = state.review!;
  const settings = configuration.settings!;
  return { ...state, review: { ...state.review!, configuration: { ...configuration, settings: { ...settings, values: { ...settings.values, 'publish.minor.fix': fix, 'publish.minor.ask': ask }, layers: { ...settings.layers, 'publish.minor.fix': 'repository', 'publish.minor.ask': 'repository' } } } } as RunState['review'] };
};

/** The lines of a dry run that say where each finding goes. */
const placesOf = (lines: readonly string[]): string[] => lines.slice(lines.indexOf('Where each finding goes:') + 1).filter((line) => line.startsWith('- '))
  .slice(0, 3);

describe('the dry run of each form (R18)', () => {
  /** RIPPLE-1 a major fix that a setting leaves, SWEEP-1 a minor question, and SWEEP-2 left as outside the change; the questions have the value `counted`. */
  const run = (form: PublishForm): RunState => withMinor(requestsRun({
    form,
    decided: [{ ...originDecisions[0]!, origin: originOfValue('existing') }, { ...askDecision('SWEEP-1', false), settled: [], origin: originOfValue('introduced') }, { ...originDecisions[1]!, id: 'SWEEP-2' }],
    severity: { 'RIPPLE-1': 'major' },
    verdict: {},
    responses: { major: 'leave' },
  }).fold(), 'individual', 'counted');

  it('names the setting, its value and its layer, and says why each finding is where it is', () => {
    const requests = dryRunOf(run('requests'));
    assert.ok(requests.includes('The form of the review: publish.form = requests, set by the repository\'s file.'), requests.slice(0, 8).join('\n'));
    assert.deepEqual(placesOf(requests), [
      '- 1 (RIPPLE-1): not in the review, because the review asks nothing about it',
      '- 2 (SWEEP-2): not in the review, because the review asks nothing about it',
      '- 3 (SWEEP-1): not in the review, because publish.minor.ask is counted (the repository\'s file)',
    ]);
    const report = dryRunOf(run('report'));
    assert.ok(report.includes('The form of the review: publish.form = report, set by the repository\'s file.'), report.slice(0, 8).join('\n'));
    assert.deepEqual(placesOf(report).map((line) => line.replace(/ \(src.*$/, '')), [
      '- 1 (RIPPLE-1): in the body, left as is',
      '- 2 (SWEEP-2): in the body, left as is',
      '- 3 (SWEEP-1): not in the review, because publish.minor.ask is counted (the repository\'s file)',
    ]);
    assert.match(requests.find((line) => line.startsWith('## '))!, /^## deep-review: /);
    assert.match(report.find((line) => line.startsWith('## '))!, /^## deep-review/);
    assert.ok(requests.join('\n').includes('**Where an engineer must look**') && !report.join('\n').includes('**Where an engineer must look**'));
  });

  it('names the recorded form and the form of its text when the 2 differ, as the replay of the decider makes them', () => {
    const settingLine = 'The form of the review: publish.form = requests, set by the repository\'s file.';
    const otherLine = 'The text below has the form report, and the run would post the form requests.';
    const state = requestsRun().fold();
    const places = placeFindings(state.review!, filesWith(), recordedValuesOf(state.review!), 'report');
    const made = formOfReview('report', { state, fixPass: 'to-come', answer: null, places, machine, engine: '0.0.0+dev', serial: 1, approval: null });
    const lines = dryRunLines(state, places, made, []);
    assert.deepEqual(lines.slice(1, 4), [settingLine, otherLine, 'Where each finding goes:']);
    assert.deepEqual(dryRunOf(state).slice(1, 3), [settingLine, 'Where each finding goes:'], 'the dry run of publish has the recorded form, so it names no other');
  });

  it('says why a finding that deep-review left is in the body', () => {
    assert.equal(placesOf(dryRunOf(requestsRun().fold()))[1], '- 2 (SWEEP-2): in the body, because the change accepts its result (src/a.ts:7)');
    const brought = requestsRun({ decided: [threeDecisions[0]!, threeDecisions[1]!, { ...originDecisions[1]!, id: 'SWEEP-2' }] }).add('origin.judged', { id: 'SWEEP-2', value: 'introduced', note: null });
    assert.equal(placesOf(dryRunOf(brought.fold()))[1], '- 2 (SWEEP-2): in the body, because a person brought it back (src/a.ts:7)');
  });

  it('names what each form left out to fit in the pieces of that form', () => {
    const long = shortAnswer();
    const body = { ...long, short: { ...long.short!, change: 'x'.repeat(70_000) } };
    const lines = dryRunOf(withMinor(requestsRun().fold(), 'individual', 'listed'), body);
    assert.ok(lines.includes('Left out of the body to fit: the places to look, then the text of finding 3, then everything but the shortest form.'), lines.filter((line) => line.startsWith('Left out')).join('\n'));
    const comment = { ...long, short: { ...long.short!, findings: long.short!.findings!.map((finding) => ({ ...finding, problem: 'x'.repeat(70_000) })) } };
    assert.ok(dryRunOf(requestsRun().fold(), comment).includes('Left out of the comment of finding 1 (RIPPLE-1) to fit: its problem and what is not confirmed.'));
    assert.ok(dryRunOf(requestsRun().fold()).includes('Left out of the body to fit: nothing.'));
  });
});

describe('a run with the form report, and one that recorded no form (R2, R19)', () => {
  const run = (form: PublishForm | null, change: Omit<RequestsRun, 'form'> = {}): History => requestsRun({ ...change, form });

  it('have the same body, the same comments and the same places, for each value of the settings of the minor findings', () => {
    for (const minor of ['individual', 'listed', 'counted']) {
      for (const answer of [writerAnswer(), null]) {
        const [recorded, older] = (['report', null] as const).map((form) => {
          const state = withMinor(run(form).fold(), minor, minor);
          assert.equal(recordedFormOf(state.review!)?.value ?? null, form);
          return dryRunOf(state, answer);
        });
        assert.deepEqual(recorded!.filter((line) => !line.startsWith('The form of the review: ')), older, minor);
        assert.equal(recorded!.length, older!.length + 1, 'only the line of the form is new, and a run that recorded none has no such line');
      }
    }
  });

  it('give the form of the record and no other, so a run that recorded no form has the form report', () => {
    const none = dryRunOf(run(null).fold()).join('\n');
    assert.ok(!none.includes('**Where an engineer must look**'), none);
    for (const form of publishForms) assert.equal(dryRunOf(run(form).fold()).join('\n').includes('**Where an engineer must look**'), form === 'requests', form);
  });
});
