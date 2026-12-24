// R15, T6 of the review value of a finding: no other part of a review
// reads the review value. Each output that R15 lists, and the tasks of the
// writer and of the fixer, have the same bytes for a run with no valuer,
// for the same run with facts that give each value, with a value of a
// person, and with a failure of the valuer.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RunState } from '../../src/checkpoint/fold.ts';
import { demandOf } from '../../src/checkpoint/demand-state.ts';
import { recordedMinorOf } from '../../src/checkpoint/publish-fold.ts';
import { recordedFormOf } from '../../src/checkpoint/settings-state.ts';
import { reviewValueOf } from '../../src/checkpoint/value-state.ts';
import { approvalOf } from '../../src/review/approval.ts';
import { briefChatForm, briefMarkdown, briefOf } from '../../src/review/brief.ts';
import { taskFor } from '../../src/review/phases.ts';
import { dryRunLines, formOfReview } from '../../src/review/publish.ts';
import { placeFindings, recordedValuesOf } from '../../src/review/pull-request-view.ts';
import { fixPlanOf, unitsOf } from '../../src/review/steps.ts';
import { publishForms, type PublishForm } from '../../src/review/vocabulary.ts';
import { writerTask } from '../../src/review/writer-task.ts';
import { jsonOf } from '../helpers/brief-json.ts';
import { filesWith, machine, writerAnswer } from '../helpers/pull-request-review.ts';
import { shortAnswer } from '../helpers/requests-form.ts';
import { checksPhase, continuedSurvey, fixAndAsk, formPullRequest, pin, recordedValue, statedResult, valuerAnswers, valuerFails, withSeverity, withValuer, type History } from '../helpers/review-history.ts';

const local = { copy: null, record: 'r', repository: 'r', store: 's', continueCommand: null };
/** A store that a task reads nothing from. */
const evidence = { read: (): Buffer => { throw new Error('the task reads no blob here'); }, pathOf: (): string => '/s/blob' };

/** The run of a pull request in the form `form` with a major fix and a minor question, and no valuer. */
const without = (form: PublishForm): History => withSeverity(formPullRequest(form, {}, fixAndAsk), 'RIPPLE-1', 'major');
/** The words of the valuer, which no text of another part can hold. */
const secret = 'a basis of the valuer';
const facts = (id: string, change: Record<string, unknown> = {}): Record<string, unknown> => recordedValue(id, { actionability: { value: 'removes', basis: secret }, ...change });

/** The same run with a valuer, by what it recorded, each with the review values that apply to the 2 findings. */
function variants(form: PublishForm): { name: string; history: History; values: (string | null)[] }[] {
  const low = facts('RIPPLE-1', { addedInformation: statedResult({ quote: 'a quote of the valuer' }) });
  const valued = (entries: readonly unknown[], refused: readonly unknown[] = []): History => withValuer(without(form), valuerAnswers(entries, refused));
  return [
    { name: 'both high', history: valued([facts('RIPPLE-1'), facts('SWEEP-1')]), values: ['high', 'high'] },
    { name: 'one low', history: valued([low, facts('SWEEP-1')]), values: ['low', 'high'] },
    { name: 'one refused', history: valued([low], [{ id: 'SWEEP-1', reason: secret }]), values: ['low', null] },
    { name: 'a value of a person', history: valued([facts('RIPPLE-1')], [{ id: 'SWEEP-1', reason: secret }]).add('value.judged', { id: 'RIPPLE-1', value: 'low', note: secret, read: 'high' }).add('value.judged', { id: 'SWEEP-1', value: 'low', note: secret, read: null }), values: ['low', 'low'] },
    { name: 'a failure', history: withValuer(without(form), valuerFails), values: [null, null] },
  ];
}

/** The dry run of `publish` for a run in its recorded form, with the decision on its approval. */
function dryRunOf(state: RunState): string {
  const review = state.review!;
  const form = recordedFormOf(review)!.value;
  const approval = approvalOf({ reviewed: state, run: state, policy: { policy: 'clean', layer: 'repository' }, author: 'octo-author', readAccount: () => 'acme-review-bot' });
  const places = placeFindings(review, filesWith(), recordedValuesOf(review), form);
  const made = formOfReview(form, { state, fixPass: 'to-come', answer: form === 'requests' ? shortAnswer() : writerAnswer(), places, machine, engine: '0.0.0+dev', serial: 1, approval: null });
  return dryRunLines(state, places, made, [], approval, recordedMinorOf(review)).join('\n');
}

/** The outputs of a complete run that R15 lists, and the writer's task, which the run gave beside the valuer's. */
function outputsOf(state: RunState): Record<string, unknown> {
  const review = state.review!;
  const brief = briefOf(state);
  const json = jsonOf(state, local);
  return {
    publish: dryRunOf(state),
    demands: review.ranking!.map((finding) => [demandOf(review, finding.id), demandOf(review, finding.id, 'decided')]),
    approval: approvalOf({ reviewed: state, run: state, policy: { policy: 'minor-ok', layer: 'repository' }, author: 'octo-author', readAccount: () => 'acme-review-bot' }),
    status: [json.status, json.findings.map(({ reviewValue: _reviewValue, ...finding }) => finding), briefMarkdown(brief).join('\n'), briefChatForm(brief).join('\n')],
    writer: writerTask(state, { worktree: '/w', evidence, machine, commitMessages: { kind: 'read', messages: [], withTree: false } }),
  };
}

/** The plan of the fix pass that continues the run, and the task of each of its fixers. */
function fixesOf(history: History): { plan: unknown; tasks: string[] } {
  const continued = checksPhase(continuedSurvey(history.clone().add('fix.pinned', pin())), 'baseline-checks').start('fixes');
  const plan = fixPlanOf(continued.review());
  const review = continued.add('fixes.planned', plan).review();
  const editing = { snapshotCommand: 'snapshot', claimCommand: 'claim', unelevatedSandbox: false };
  return { plan, tasks: unitsOf(review, 'fixes').map((unit) => taskFor(unit, review, { editing, evidence })) };
}

describe('the review value changes no other part of a review (R15, T6)', () => {
  for (const form of publishForms) {
    it(`keeps each text of the review in the form ${form}, each demand, the approval, each status and the task of the writer`, () => {
      const before = outputsOf(without(form).fold());
      assert.ok((before.publish as string).includes('--- The body of the review'));
      for (const { name, history, values } of variants(form)) {
        const state = history.fold();
        assert.deepEqual(['RIPPLE-1', 'SWEEP-1'].map((id) => reviewValueOf(state.review!, id)?.value ?? null), values, `${name}: the run has these values`);
        const after = outputsOf(state);
        for (const [output, given] of Object.entries(before)) assert.deepEqual(after[output], given, `${name}: ${output}`);
        assert.ok(!JSON.stringify(after).includes('of the valuer'), `${name}: no word of the valuer is in them`);
      }
    });
  }

  it('keeps the plan of the fix pass that continues the run, and the task of each fixer', () => {
    const before = fixesOf(without('report'));
    assert.equal(before.tasks.length, 1, 'the fix has its batch');
    assert.match(before.tasks[0]!, /RIPPLE-1/);
    for (const { name, history } of variants('report')) assert.deepEqual(fixesOf(history), before, name);
  });
});
