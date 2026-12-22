import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RunState } from '../../src/checkpoint/fold.ts';
import { approvalOf } from '../../src/review/approval.ts';
import { briefOf } from '../../src/review/brief.ts';
import { briefJson, briefJsonV11 } from '../../src/review/brief-json.ts';
import { planFixes } from '../../src/review/fixes.ts';
import { individualValues, placeFindings } from '../../src/review/pull-request-view.ts';
import { findingBlockOf } from '../../src/review/report.ts';
import { rankedFindings } from '../../src/review/state.ts';
import { origins } from '../../src/review/vocabulary.ts';
import { filesWith, pullRequestRun } from '../helpers/pull-request-review.ts';
import { approvingPullRequest, decisions, leftAlone, lowRisk, originDecisions, originOfValue, readOnlyReported, withOrigins, type History } from '../helpers/review-history.ts';

const local = { copy: '/repo/.git/deep-review-checkpoint/reports/2026-09-27-run-1.md', record: '/repo/.git/deep-review-checkpoint/artifacts/abc', repository: '/repo', store: '/repo/.git/deep-review-checkpoint/artifacts', continueCommand: null };

/** A basis with the characters of Markdown, and the name of the other finding. */
const markdownBasis = 'the `parse` call at src/a.ts:4 *already* divides <by> zero | twice, as RIPPLE-1 says_';

/** The decisions at version 3, with SWEEP-1's basis `markdownBasis`. */
const withMarkdown = originDecisions.map((decision) => (decision.id === 'SWEEP-1' ? { ...decision, origin: originOfValue('existing', markdownBasis) } : decision));

/** The lines of a finding's block from `Origin` to the line before its decision, less the line of its demand, which test/review/demand-report.test.ts holds. */
const originPart = (state: RunState, id: string): string[] => {
  const block = findingBlockOf(state, id)!;
  const from = block.findIndex((line) => line.startsWith('- Origin: '));
  return from === -1 ? [] : block.slice(from, block.findIndex((line) => line.startsWith('- Decision: '))).filter((line) => !line.startsWith('- No decision applies: '));
};

describe('the origin in the report (R7, R10 of the origin of a finding)', () => {
  it('shows the origin of deep-review with its basis, quoted as other text of the decider is, before the decision', () => {
    const state = withOrigins(readOnlyReported(), withMarkdown).fold();
    assert.deepEqual(originPart(state, 'RIPPLE-1'), ['- Origin: `introduced`, recorded by deep-review. compared the base with the head at src/a.ts:4 (introduced).']);
    assert.deepEqual(originPart(state, 'SWEEP-1'), ['- Origin: `existing`, recorded by deep-review. the `parse` call at src/a.ts:4 \\*already\\* divides \\<by> zero | twice, as RIPPLE-1 (finding 1) says_.']);
  });

  it('shows the origin of a person, with the time the ledger recorded, its note and what deep-review recorded', () => {
    const history = withOrigins(readOnlyReported(), withMarkdown).add('origin.judged', { id: 'SWEEP-1', value: 'introduced', note: 'the new caller of *parse* reaches it' }).add('origin.judged', { id: 'RIPPLE-1', value: 'worsened', note: null });
    const state = history.fold();
    const [first, last] = history.events.slice(-2).map((event) => event.recordedAt);
    assert.deepEqual(originPart(state, 'SWEEP-1'), [`- Origin: \`introduced\`, recorded by a person on ${first!}. Note: the new caller of \\*parse\\* reaches it. deep-review recorded \`existing\`: the \`parse\` call at src/a.ts:4 \\*already\\* divides \\<by> zero | twice, as RIPPLE-1 (finding 1) says_.`]);
    assert.deepEqual(originPart(state, 'RIPPLE-1'), [`- Origin: \`worsened\`, recorded by a person on ${last!}. deep-review recorded \`introduced\`: compared the base with the head at src/a.ts:4 (introduced).`]);
  });

  it('shows the time of the last origin of a person, so two origins of one day show which applies', () => {
    const history = withOrigins(readOnlyReported()).add('origin.judged', { id: 'SWEEP-1', value: 'worsened', note: null });
    const earlier = history.events.at(-1)!.recordedAt;
    history.add('origin.judged', { id: 'SWEEP-1', value: 'introduced', note: null });
    const later = history.events.at(-1)!.recordedAt;
    assert.equal(earlier.slice(0, 10), later.slice(0, 10), 'one day');
    assert.notEqual(earlier, later);
    assert.match(originPart(history.fold(), 'SWEEP-1')[0]!, new RegExp(`^- Origin: \`introduced\`, recorded by a person on ${later.replaceAll('.', '\\.')}\\. deep-review recorded \`existing\`: `));
  });

  it('adds the note of an added line after the origin of an existing finding the change added, and only then', () => {
    const added = withOrigins(readOnlyReported(), originDecisions, ['RIPPLE-1', 'SWEEP-1']);
    assert.deepEqual(originPart(added.fold(), 'SWEEP-1').slice(1), ['- Check this origin: the change added the line of this finding.']);
    assert.deepEqual(originPart(added.fold(), 'RIPPLE-1').slice(1), [], 'introduced');
    assert.deepEqual(originPart(added.clone().add('origin.judged', { id: 'SWEEP-1', value: 'worsened', note: null }).fold(), 'SWEEP-1').slice(1), [], 'a person gave worsened');
    assert.deepEqual(originPart(withOrigins(readOnlyReported()).fold(), 'SWEEP-1').slice(1), [], 'a line the change did not add');
  });

  it('shows no origin for a run whose decisions have none', () => {
    const state = readOnlyReported().fold();
    for (const id of ['RIPPLE-1', 'SWEEP-1']) assert.equal(findingBlockOf(state, id)!.some((line) => line.includes('Origin')), false, id);
  });
});

describe('the origin in the JSON form (R11 of the origin of a finding; version 11 since the owner list of the related repositories)', () => {
  it('gives the origin of deep-review, with no person, and the note of an added line', () => {
    const json = briefJson(briefOf(withOrigins(readOnlyReported(), originDecisions, ['SWEEP-1']).fold()), local, [], null);
    assert.equal(briefJsonV11.safeParse(json).success, true);
    assert.deepEqual(json.findings.map((finding) => [finding.id, finding.origin]), [
      ['RIPPLE-1', { value: 'introduced', by: 'decider', decider: originOfValue('introduced'), person: null, addedLine: false, carried: null }],
      ['SWEEP-1', { value: 'existing', by: 'decider', decider: originOfValue('existing'), person: null, addedLine: true, carried: null }],
    ]);
  });

  it('gives the origin of a person over the origin of deep-review, with both', () => {
    const history = withOrigins(readOnlyReported(), originDecisions, ['SWEEP-1']).add('origin.judged', { id: 'SWEEP-1', value: 'worsened', note: 'a new path' });
    const json = briefJson(briefOf(history.fold()), local, [], null);
    assert.equal(briefJsonV11.safeParse(json).success, true);
    assert.deepEqual(json.findings[1]!.origin, { value: 'worsened', by: 'person', decider: originOfValue('existing'), person: { value: 'worsened', note: 'a new path', at: history.events.at(-1)!.recordedAt }, addedLine: false, carried: null });
  });

  it('gives null for each finding of an older run', () => {
    const json = briefJson(briefOf(readOnlyReported().fold()), local, [], null);
    assert.equal(briefJsonV11.safeParse(json).success, true);
    assert.deepEqual(json.findings.map((finding) => finding.origin), [null, null]);
  });
});

/** The 4 results that R14 keeps from the origin: the places of the findings, the fix plan, the status of each finding, and the approval decision. */
const resultsOf = (state: RunState): unknown => {
  const review = state.review!;
  const brief = briefOf(state);
  return {
    places: placeFindings(review, filesWith(), individualValues, 'report'),
    plan: planFixes(rankedFindings(review), review, 4),
    status: [brief.status, brief.findings.map((finding) => [finding.number, finding.status])],
  };
};

const approvalResult = (state: RunState): unknown => approvalOf({ reviewed: state, run: state, policy: { policy: 'clean', layer: 'repository' }, author: 'octo-author', readAccount: () => 'acme-review-bot' });

/** Each variant of the origin of `history`'s decisions `decided`: each value the case allows for each finding, the findings on an added line, and each origin of a person for each finding. */
function variants(history: History, decided: readonly Record<string, unknown>[]): [string, History][] {
  const valuesOf = (decision: Record<string, unknown>): readonly string[] => ((decision.leave as { reason: string } | null)?.reason === 'outside-change-not-regression' ? ['existing'] : origins);
  const ids = decided.map((decision) => decision.id as string);
  const result: [string, History][] = [];
  for (const first of valuesOf(decided[0]!)) {
    for (const second of valuesOf(decided[1]!)) {
      const withValues = decided.map((decision, at) => ({ ...decision, settled: [], origin: originOfValue(at === 0 ? first : second) }));
      for (const addedLines of [[], ids]) {
        const base = withOrigins(history, withValues, addedLines);
        const name = `${first}, ${second}, ${String(addedLines.length)} added`;
        result.push([name, base]);
        for (const id of ids) for (const value of origins) result.push([`${name}, a person gave ${id} ${value}`, base.clone().add('origin.judged', { id, value, note: null })]);
      }
    }
  }
  return result;
}

describe('the origin changes no other result of a review (R14, TD7 of the origin of a finding)', () => {
  it('keeps the places, the fix plan and the status of each finding for each origin', () => {
    const decided = [decisions[0]!, { ...decisions[1]!, decision: 'leave', leave: { reason: 'intended', supersededBy: null } }];
    for (const run of [pullRequestRun(decided), pullRequestRun(decisions)]) {
      const before = resultsOf(run.fold());
      const shown = variants(run, (run.events.find((event) => event.kind === 'decisions.recorded')!.payload as { decisions: Record<string, unknown>[] }).decisions);
      assert.ok(shown.length > 10);
      for (const [name, variant] of shown) assert.deepEqual(resultsOf(variant.fold()), before, name);
    }
  });

  it('keeps the approval decision for each origin that contradicts no decision, and a contradicted one prevents it (R20 of what a review asks)', () => {
    const run = approvingPullRequest('clean', lowRisk, leftAlone);
    const before = approvalResult(run.fold());
    assert.equal((before as { event: string }).event, 'APPROVE', 'the run approves');
    for (const [name, variant] of variants(run, leftAlone)) {
      const contradicted = /a person gave (\S+) (introduced|worsened)$/.exec(name)?.[1];
      const result = approvalResult(variant.fold()) as { event: string; approval: { conditions: { findings: { findings: string[] } } } };
      // Each decision leaves its finding as outside the change, so a person's `introduced` or `worsened` contradicts it, and the finding has no decision that applies.
      if (contradicted === undefined) assert.deepEqual(result, before, name);
      else assert.deepEqual([result.event, result.approval.conditions.findings.findings], ['COMMENT', [contradicted]], name);
    }
  });
});
