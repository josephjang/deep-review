import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import type { RunState } from '../../src/checkpoint/fold.ts';
import { EvidenceStore } from '../../src/evidence/store.ts';
import type { DecisionFacts } from '../../src/review/explanation-checks.ts';
import { decisionFactsOf } from '../../src/review/explanation.ts';
import type { PublishForm } from '../../src/review/vocabulary.ts';
import { writerTask, type WriterTaskInput } from '../../src/review/writer-task.ts';
import { factOf, mergedRun, withAngle, withNothingMerged, withThirdCandidate, withVerdicts, type CandidateVerdict } from '../helpers/merged-verdicts.ts';
import { decidedOf, decisions, mergeRanked, originDecisions, withBaseChecks, withCitedRuns, withCoreForm, withDocumentationStep, withPullRequest, withReportForm } from '../helpers/review-history.ts';

// The unconfirmed part of a merged finding in the task of the writer, and which texts the checks of the answer ask for (R7).

describe('a finding that is confirmed in part in the task of the writer (R7)', () => {
  const directory = mkdtempSync(join(tmpdir(), 'deep-review-merged-verdicts-'));
  after(() => rmSync(directory, { recursive: true, force: true }));
  const input: WriterTaskInput = {
    worktree: join(directory, 'no-repository'),
    evidence: new EvidenceStore(join(directory, 'evidence')),
    machine: { worktree: '/repo', checkpoint: '/repo/.git/deep-review-checkpoint', gitCommon: '/repo/.git', engine: '/opt/deep-review', scratch: [], environment: {}, home: '/home/me', rootEntries: ['home', 'opt', 'repo'] },
    commitMessages: { kind: 'read', messages: [{ commit: 'f'.repeat(40), message: 'Accept an empty file' }], withTree: false },
  };
  /** The task for a run with no answer yet, in the version that its form asks for. */
  const taskOf = (state: RunState, form: PublishForm = 'report'): string => writerTask({ ...state, review: { ...state.review!, explanation: null } } as RunState, { ...input, version: form === 'report' ? 5 : 6 });
  const verdicts = (primary: CandidateVerdict, merged: CandidateVerdict, state = mergedRun()): RunState => withVerdicts(state, { 'RIPPLE-1': primary, 'SWEEP-2': merged });
  const lineOf = (task: string, start: string): string | undefined => task.split('\n').find((line) => line.startsWith(start));
  const notListed = 'A finding whose evidence says it is not CONFIRMED and that is not listed here recorded no line of why, so its verdict is shown with no text of yours.';
  /** The line that lists the findings due an `unconfirmed` when one of them is confirmed in part, with what it says of the PLAUSIBLE ones. */
  const dueLine = (ids: readonly string[], plausible = ''): string => `Say in \`unconfirmed\` why each of these ${ids.length === 1 ? '1 finding' : `${String(ids.length)} findings`} is not CONFIRMED, or is CONFIRMED only in part, and give it null for every other: ${ids.join(', ')}.${plausible} For a finding CONFIRMED in part, follow the paragraph below on its \`unconfirmed\`. ${notListed}`;
  /** The lines of finding 1 that give its verdict and what its candidates establish. */
  const verdictLines = (state: RunState): (string | undefined)[] => {
    const task = taskOf(state);
    return [lineOf(task, '    severity: major; '), lineOf(task, '    what its candidates establish: ')];
  };

  it('gives the verdict in part, and names each candidate by what its verdict establishes', () => {
    const verdict = '    severity: major; verdict: CONFIRMED in part';
    const establish = '    what its candidates establish:';
    assert.deepEqual(verdictLines(verdicts('fact', 'confirmed')), [verdict, `${establish} confirmed: SWEEP-2; not confirmed: RIPPLE-1`], 'the primary candidate is PLAUSIBLE');
    assert.deepEqual(verdictLines(verdicts('confirmed', 'fact')), [verdict, `${establish} confirmed: RIPPLE-1; not confirmed: SWEEP-2`], 'the primary candidate is CONFIRMED');
    assert.deepEqual(verdictLines(verdicts('confirmed', 'unexamined')), [verdict, `${establish} confirmed: RIPPLE-1; not confirmed: SWEEP-2`], 'no verifier examined the merged one');
    const fact = verdicts('confirmed', 'fact');
    assert.deepEqual(verdictLines(withThirdCandidate(fact, 'choice')), [verdict, `${establish} confirmed: RIPPLE-1; the problem is there, and a choice remains: SWEEP-3; not confirmed: SWEEP-2`]);
    assert.deepEqual(verdictLines(withAngle(withThirdCandidate(fact, 'no-kind'), 'SWEEP-3', 'DESIGN')), [verdict, `${establish} confirmed: RIPPLE-1; PLAUSIBLE, and its evidence says why: SWEEP-3; not confirmed: SWEEP-2`], 'a choice that only the angle says');
  });

  it('tells the writer to state only what is confirmed, and asks for the text of the part that is not', () => {
    const task = taskOf(verdicts('fact', 'confirmed'));
    assert.match(task, /^This finding is CONFIRMED in part: RIPPLE-1\. .*never state as a fact what only a candidate that is not confirmed claims, also when that candidate is the primary one/m);
    assert.match(task, /^Your role prompt gives `unconfirmed` only to a PLAUSIBLE finding\. The review needs it also for this finding that is CONFIRMED in part: RIPPLE-1\. /m);
    assert.ok(task.includes(`\n${dueLine(['RIPPLE-1'])}\n`), 'the list of the texts that are due');
    assert.ok(task.includes(factOf('RIPPLE-1')), 'the task holds the reason of the verifier');
  });

  it('says of no finding confirmed in part that a verifier recorded why it is not CONFIRMED, since none may have examined the part', () => {
    const task = taskOf(verdicts('confirmed', 'unexamined'));
    assert.ok(task.includes(`\n${dueLine(['RIPPLE-1'])}\n`), 'the list of the texts that are due');
    assert.doesNotMatch(task, /as its verifier recorded|what its verifier recorded/);
    assert.match(task, /^Your role prompt gives `unconfirmed` .*for a candidate that no verifier examined, that nobody examined what it claims\.$/m);
  });

  it('keeps one list of the texts that are due for a PLAUSIBLE finding and one confirmed in part, and the sentence of before when none is in part (R11)', () => {
    const both = mergedRun('report', 'en', [originDecisions[0]!, { ...originDecisions[0]!, id: 'SWEEP-1' }]);
    const state = withVerdicts(both, { 'RIPPLE-1': 'confirmed', 'SWEEP-2': 'unexamined', 'SWEEP-1': 'fact' });
    assert.ok(taskOf(state).includes(`\n${dueLine(['RIPPLE-1', 'SWEEP-1'], ' For a PLAUSIBLE finding, give what its verifier recorded.')}\n`));
    assert.ok(taskOf(verdicts('fact', 'fact')).includes(`\nSay in \`unconfirmed\` why each of these 1 finding is not CONFIRMED, as its verifier recorded, and give it null for every other: RIPPLE-1. ${notListed}\n`));
  });

  it('asks for the same in the short texts of the form `requests`', () => {
    const task = taskOf(verdicts('fact', 'confirmed', mergedRun('requests')), 'requests');
    assert.match(task, /^- The finding RIPPLE-1 is confirmed in part\. In `title`, `problem` and `fix` or `ask`, state as a fact only what is confirmed, and ask in `unconfirmed` about the part that is not\. .*"one part not confirmed" beside the title/m);
    assert.match(task, /^- `unconfirmed`: .*RIPPLE-1/m);
  });

  it('quotes in the short texts the words that the review shows for the findings confirmed in part', () => {
    const shown = (state: RunState): string => /The review shows the words (.*)$/m.exec(taskOf(state, 'requests'))![1]!;
    const state = mergedRun('requests');
    const sentence = (forms: string): string => ` beside the title, and the sentence ${forms} after your text for a part that no verifier examined.`;
    assert.equal(shown(verdicts('confirmed', 'fact', state)), '"one part not confirmed" beside the title.');
    assert.equal(shown(verdicts('confirmed', 'unexamined', state)), `"one part not confirmed"${sentence('"deep-review did not examine one part of this finding."')}`);
    assert.equal(shown(withThirdCandidate(verdicts('confirmed', 'fact', state), 'unexamined')), `"some parts not confirmed"${sentence('"deep-review did not examine one part of this finding."')}`);
    assert.equal(shown(withThirdCandidate(verdicts('confirmed', 'unexamined', state), 'unexamined')), `"some parts not confirmed"${sentence('"deep-review did not examine some parts of this finding."')}`);
    assert.equal(shown(withThirdCandidate(verdicts('confirmed', 'unexamined', mergedRun('requests', 'ko')), 'fact')), `"일부 미확인"${sentence('"이 지적 사항의 일부를 검토하지 않았습니다."')}`);
  });

  it('tells the writer what is confirmed of a finding left as is, and asks for no text of it', () => {
    const left = mergedRun('report', 'en', [{ ...originDecisions[1]!, id: 'RIPPLE-1' }, originDecisions[1]!]);
    const task = taskOf(verdicts('fact', 'confirmed', left));
    assert.match(task, /^This finding is CONFIRMED in part: RIPPLE-1\. /m);
    assert.doesNotMatch(task, /^Your role prompt gives `unconfirmed`/m);
  });

  it('tells the writer of an answer of versions 1 to 3 to state only what is confirmed too, and asks it for no `unconfirmed`, which its answer does not have', () => {
    const first = withPullRequest(withCitedRuns(withBaseChecks(withDocumentationStep(decidedOf(mergeRanked(), decisions), null))));
    const paragraph = (task: string): string | undefined => lineOf(task, 'This finding is CONFIRMED in part: RIPPLE-1. ');
    const later = paragraph(taskOf(verdicts('fact', 'confirmed')));
    assert.match(later!, /never state as a fact what only a candidate that is not confirmed claims/);
    for (const [version, history] of [[1, first], [2, withReportForm(first)], [3, withCoreForm(first)]] as const) {
      const running = history.start('explanation').fold();
      const older = (primary: CandidateVerdict, merged: CandidateVerdict): string => writerTask(verdicts(primary, merged, running), input);
      for (const [primary, merged] of [['fact', 'confirmed'], ['confirmed', 'fact'], ['confirmed', 'unexamined']] as const) {
        const task = older(primary, merged);
        assert.equal(paragraph(task), later, `version ${String(version)}, ${primary}, ${merged}`);
        assert.doesNotMatch(task, /`unconfirmed`/, `version ${String(version)}, ${primary}, ${merged}`);
      }
      for (const [primary, merged] of [['confirmed', 'choice'], ['confirmed', 'confirmed'], ['fact', 'fact']] as const) assert.doesNotMatch(older(primary, merged), /in part|never state as a fact/, `version ${String(version)}, ${primary}, ${merged}`);
    }
  });

  it('asks the checks for `unconfirmed` of each finding that is confirmed in part and of no other finding with a CONFIRMED candidate', () => {
    const due = (state: RunState): DecisionFacts['unconfirmed'] => decisionFactsOf(state.review!).get('RIPPLE-1')!.unconfirmed;
    for (const merged of ['fact', 'no-kind', 'unexamined'] as const) assert.equal(due(verdicts('confirmed', merged)), 'in-part', merged);
    for (const merged of ['choice', 'confirmed'] as const) assert.equal(due(verdicts('confirmed', merged)), null, merged);
    assert.equal(due(withAngle(verdicts('confirmed', 'no-kind'), 'SWEEP-2', 'ALTITUDE')), null, 'no kind, from a design angle');
    assert.equal(due(verdicts('fact', 'fact')), 'plausible', 'each candidate is PLAUSIBLE');
  });

  it('keeps the task for a mixed finding with only a choice, for one verdict and for a finding that is not merged (R6, R11)', () => {
    for (const form of ['report', 'requests'] as const) {
      const state = mergedRun(form);
      for (const [name, other] of [
        ['a choice only', verdicts('confirmed', 'choice', state)],
        ['one verdict', verdicts('confirmed', 'confirmed', state)],
        ['each candidate is PLAUSIBLE', verdicts('fact', 'fact', state)],
        ['not merged', withNothingMerged(verdicts('confirmed', 'fact', state))],
      ] as const) assert.doesNotMatch(taskOf(other, form), /in part|what its candidates establish/, `${name}, ${form}`);
    }
  });
});
