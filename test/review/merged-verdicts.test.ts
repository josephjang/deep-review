import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RunState } from '../../src/checkpoint/fold.ts';
import { briefMarkdown, briefOf, type Brief } from '../../src/review/brief.ts';
import { commitRun } from '../../src/review/commit.ts';
import { findingBlockOf, renderReport } from '../../src/review/report.ts';
import { confirmedInPart, mergedVerdictWords, mixedVerdicts, rankedFindings, recordedReason, type Resolved } from '../../src/review/state.ts';
import { angles, type Angle } from '../../src/review/vocabulary.ts';
import { jsonOf } from '../helpers/brief-json.ts';
import { fixerAnswer } from '../helpers/fake-runtime.ts';
import { choiceOf, evidenceOf, factOf, summaryOf, withAngle, withNothingMerged, withThirdCandidate, withVerdicts, type CandidateVerdict } from '../helpers/merged-verdicts.ts';
import { git } from '../helpers/repository.ts';
import { decidedFixRun, decidedOf, decisions, reportInput, reported, worker } from '../helpers/review-history.ts';
import { ReviewSandbox } from '../helpers/review-sandbox.ts';

// The unconfirmed part of a merged finding: what the engine reads of the verdicts, and what the report, the brief, the JSON and the trailer of a commit show of them.

/** A run that only reviewed, to its report: RIPPLE-1 with SWEEP-2 merged in, a major fix, and SWEEP-1, not merged, left as is. */
const run = (): RunState => decidedOf(reported()).fold();
/** The run with the verdicts of the 2 candidates of finding 1. */
const verdicts = (primary: CandidateVerdict, merged: CandidateVerdict, state = run()): RunState => withVerdicts(state, { 'RIPPLE-1': primary, 'SWEEP-2': merged });

/** The lines of the block of finding 1 from its status to its evidence, as `report --finding` prints them; the whole report has the same block. */
function blockOf(state: RunState): string[] {
  const block = findingBlockOf(state, 'RIPPLE-1', true)!;
  assert.ok(renderReport(state, reportInput).includes(`\n${block.join('\n')}\n`), 'the report holds the block that `report --finding` prints');
  return block.slice(block.findIndex((line) => line.startsWith('To fix')), block.findIndex((line) => line.startsWith('- Evidence: ')) + 1);
}

const status = (verdict: string): string => `To fix when the fix pass runs. Major, ${verdict}.`;
const where = '- Where: src/a.ts:4 (RIPPLE-1; merged into it: SWEEP-2 at src/a.ts:7)';
const reason = '- Reason: same root cause at lines 4 and 7';
const evidence = (id: string, given: CandidateVerdict = 'confirmed'): string => `- Evidence: ${evidenceOf(id, given)}`;
const confirmed = (id: string, shown = true): string => `- Verdict of ${id}: CONFIRMED.${shown ? ' The evidence below is the evidence of this candidate.' : ''}`;
const fact = (id: string): string => `- Verdict of ${id}: PLAUSIBLE. A fact is not settled: ${factOf(id)}`;
const choice = (id: string): string => `- Verdict of ${id}: PLAUSIBLE. The problem is there, and a choice remains: ${choiceOf(id)}`;
const unexamined = (id: string): string => `- Verdict of ${id}: PLAUSIBLE. No verifier examined it, since its verifier failed twice. It says: ${summaryOf(id)}`;

describe('the candidates of a finding by what their verdicts establish (PD1, PD2, PD13)', () => {
  const ids = (candidates: readonly Resolved[]): string[] => candidates.map(({ candidate }) => candidate.id);
  const entryOf = (state: RunState) => rankedFindings(state.review!).find((entry) => entry.finding.id === 'RIPPLE-1')!;

  it('puts each candidate of a mixed finding where its verdict puts it, and gives a mark only for an unconfirmed fact', () => {
    const cases: readonly (readonly [CandidateVerdict, CandidateVerdict, { readonly confirmed: string[]; readonly unconfirmed: string[]; readonly choices: string[] } | null])[] = [
      ['fact', 'confirmed', { confirmed: ['SWEEP-2'], unconfirmed: ['RIPPLE-1'], choices: [] }],
      ['confirmed', 'fact', { confirmed: ['RIPPLE-1'], unconfirmed: ['SWEEP-2'], choices: [] }],
      ['confirmed', 'no-kind', { confirmed: ['RIPPLE-1'], unconfirmed: ['SWEEP-2'], choices: [] }],
      ['confirmed', 'unexamined', { confirmed: ['RIPPLE-1'], unconfirmed: ['SWEEP-2'], choices: [] }],
      ['confirmed', 'choice', { confirmed: ['RIPPLE-1'], unconfirmed: [], choices: ['SWEEP-2'] }],
      ['choice', 'confirmed', { confirmed: ['SWEEP-2'], unconfirmed: [], choices: ['RIPPLE-1'] }],
      ['confirmed', 'confirmed', null],
      ['fact', 'choice', null],
      ['fact', 'unexamined', null],
    ];
    for (const [primary, merged, expected] of cases) {
      const entry = entryOf(verdicts(primary, merged));
      const mixed = mixedVerdicts(entry);
      assert.deepEqual(mixed === null ? null : { confirmed: ids(mixed.confirmed), unconfirmed: ids(mixed.unconfirmed), choices: ids(mixed.choices), choicesByAngle: ids(mixed.choicesByAngle) }, expected === null ? null : { ...expected, choicesByAngle: [] }, `${primary}, ${merged}`);
      assert.equal(confirmedInPart(entry) !== null, expected !== null && expected.unconfirmed.length > 0, `${primary}, ${merged}`);
    }
    assert.equal(mixedVerdicts(entryOf(withNothingMerged(verdicts('confirmed', 'fact')))), null, 'a finding that is not merged');
  });

  it('reads a verdict with no kind by the class of its angle, apart from the recorded choices, and no other verdict', () => {
    const places = (merged: CandidateVerdict, angle: Angle): { readonly unconfirmed: string[]; readonly choices: string[]; readonly choicesByAngle: string[] } => {
      const mixed = mixedVerdicts(entryOf(withAngle(verdicts('confirmed', merged), 'SWEEP-2', angle)))!;
      return { unconfirmed: ids(mixed.unconfirmed), choices: ids(mixed.choices), choicesByAngle: ids(mixed.choicesByAngle) };
    };
    const none = { unconfirmed: [], choices: [], choicesByAngle: [] };
    const [asFact, asChoice, asChoiceByAngle] = [{ ...none, unconfirmed: ['SWEEP-2'] }, { ...none, choices: ['SWEEP-2'] }, { ...none, choicesByAngle: ['SWEEP-2'] }];
    for (const angle of angles) {
      assert.deepEqual(places('no-kind', angle), ['DESIGN', 'DUPLICATION', 'ALTITUDE'].includes(angle) ? asChoiceByAngle : asFact, `${angle}, no kind`);
      assert.deepEqual(places('fact', angle), asFact, `${angle}, the kind fact`);
      assert.deepEqual(places('choice', angle), asChoice, `${angle}, the kind choice`);
      assert.deepEqual(places('unexamined', angle), asFact, `${angle}, no verifier`);
    }
  });

  it('gives what the record says of one candidate that is not confirmed, with the worker who said it (R3)', () => {
    const reasonOf = (given: CandidateVerdict) => recordedReason(entryOf(verdicts('confirmed', given)).candidates[1]!);
    assert.deepEqual(reasonOf('unexamined'), { speaker: 'finder', text: summaryOf('SWEEP-2') });
    assert.deepEqual(reasonOf('fact'), { speaker: 'verifier', text: factOf('SWEEP-2') });
    assert.deepEqual(reasonOf('choice'), { speaker: 'verifier', text: choiceOf('SWEEP-2') });
    assert.equal(reasonOf('no-kind'), null, 'the reason is only in the evidence');
  });

  it('gives the merged verdict in words, in part only for a finding with an unconfirmed fact beside a CONFIRMED candidate', () => {
    const wordsOf = (primary: CandidateVerdict, merged: CandidateVerdict): string => mergedVerdictWords(entryOf(verdicts(primary, merged)));
    for (const merged of ['fact', 'no-kind', 'unexamined'] as const) assert.equal(wordsOf('confirmed', merged), 'CONFIRMED in part', merged);
    for (const merged of ['choice', 'confirmed'] as const) assert.equal(wordsOf('confirmed', merged), 'CONFIRMED', merged);
    for (const merged of ['fact', 'unexamined'] as const) assert.equal(wordsOf('fact', merged), 'PLAUSIBLE', merged);
  });

  it('changes neither the merged verdict nor the order of the findings', () => {
    for (const [primary, merged] of [['fact', 'confirmed'], ['confirmed', 'fact']] as const) {
      const ranked = rankedFindings(verdicts(primary, merged).review!);
      assert.deepEqual(ranked.map((entry) => [entry.finding.id, entry.resolution.verdict]), [['RIPPLE-1', 'CONFIRMED'], ['SWEEP-1', 'PLAUSIBLE']]);
    }
  });
});

describe('a merged finding in the report and in `report --finding` (R1, R2, R3)', () => {
  it('gives a mixed finding with an unconfirmed fact its status in part, and the verdict of each candidate with its reason', () => {
    assert.deepEqual(blockOf(verdicts('fact', 'confirmed')), [status('CONFIRMED in part'), '', where, fact('RIPPLE-1'), confirmed('SWEEP-2'), reason, evidence('SWEEP-2')], 'the primary candidate is PLAUSIBLE');
    assert.deepEqual(blockOf(verdicts('confirmed', 'fact')), [status('CONFIRMED in part'), '', where, confirmed('RIPPLE-1'), fact('SWEEP-2'), reason, evidence('RIPPLE-1')], 'the primary candidate is CONFIRMED');
  });

  it('gives a mixed finding with a choice only the verdict of each candidate, and the status of today', () => {
    assert.deepEqual(blockOf(verdicts('confirmed', 'choice')), [status('CONFIRMED'), '', where, confirmed('RIPPLE-1'), choice('SWEEP-2'), reason, evidence('RIPPLE-1')]);
  });

  it('says for a candidate that no verifier examined what it claims, and for a verdict with no kind its evidence', () => {
    assert.deepEqual(blockOf(verdicts('confirmed', 'unexamined')), [status('CONFIRMED in part'), '', where, confirmed('RIPPLE-1'), unexamined('SWEEP-2'), reason, evidence('RIPPLE-1')]);
    const noKind = `- Verdict of SWEEP-2: PLAUSIBLE. Its evidence: ${evidenceOf('SWEEP-2', 'no-kind')}`;
    assert.deepEqual(blockOf(verdicts('confirmed', 'no-kind')), [status('CONFIRMED in part'), '', where, confirmed('RIPPLE-1'), noKind, reason, evidence('RIPPLE-1')]);
    // The angle says that a choice remains, so the status has no mark, and the line says no more than the record (PD13).
    assert.deepEqual(blockOf(withAngle(verdicts('confirmed', 'no-kind'), 'SWEEP-2', 'ALTITUDE')), [status('CONFIRMED'), '', where, confirmed('RIPPLE-1'), noKind, reason, evidence('RIPPLE-1')]);
  });

  it('gives each of 3 candidates its own line, and says of one CONFIRMED candidate alone that the evidence is its', () => {
    const linesOf = (merged: CandidateVerdict, third: CandidateVerdict): string[] => blockOf(withThirdCandidate(verdicts('confirmed', merged), third)).filter((line) => line.startsWith('- Verdict of '));
    assert.deepEqual(linesOf('fact', 'fact'), [confirmed('RIPPLE-1'), fact('SWEEP-2'), fact('SWEEP-3')]);
    assert.deepEqual(linesOf('fact', 'choice'), [confirmed('RIPPLE-1'), fact('SWEEP-2'), choice('SWEEP-3')]);
    assert.deepEqual(linesOf('fact', 'unexamined'), [confirmed('RIPPLE-1'), fact('SWEEP-2'), unexamined('SWEEP-3')]);
    assert.deepEqual(linesOf('fact', 'confirmed'), [confirmed('RIPPLE-1'), fact('SWEEP-2'), confirmed('SWEEP-3', false)]);
  });

  it('keeps the text of a merged finding with one verdict and of a finding that is not merged (R11)', () => {
    assert.deepEqual(blockOf(verdicts('confirmed', 'confirmed')), [status('CONFIRMED'), '', where, reason, evidence('RIPPLE-1')], 'each candidate is CONFIRMED');
    assert.deepEqual(blockOf(verdicts('fact', 'fact')), [status('PLAUSIBLE'), '', where, reason, evidence('RIPPLE-1')], 'each candidate is PLAUSIBLE');
    assert.deepEqual(blockOf(withNothingMerged(verdicts('confirmed', 'fact'))), [status('CONFIRMED'), '', '- Where: src/a.ts:4 (RIPPLE-1)', reason, evidence('RIPPLE-1')], 'not merged');
  });
});

describe('the lists of the fixes in the brief (R8)', () => {
  const meaning = 'A finding confirmed in part has a part that deep-review did not confirm, which `report --finding <number>` gives.';
  const tableOf = (brief: Brief): string[] => {
    const lines = briefMarkdown(brief);
    return lines.slice(lines.findIndex((line) => line.startsWith('| [1]')));
  };

  it('marks the fix of a finding that is confirmed in part in the table, and says below it what the mark means', () => {
    const row = '| [1](#finding-1), Major, confirmed in part | guard the null once, before parse reads it |';
    assert.deepEqual(tableOf(briefOf(verdicts('fact', 'confirmed'))), [row, '', meaning]);
    assert.deepEqual(tableOf(briefOf(verdicts('confirmed', 'fact'))), [row, '', meaning]);
    for (const merged of ['choice', 'confirmed'] as const) assert.deepEqual(tableOf(briefOf(verdicts('confirmed', merged))), ['| [1](#finding-1), Major | guard the null once, before parse reads it |'], merged);
  });

  it('marks it in the row of the fixes that the table does not show, and gives the meanings of the 2 marks in one paragraph', () => {
    const brief = briefOf(decidedFixRun().fold());
    const fixes = Array.from({ length: 13 }, (_, index) => ({ finding: index + 1, severity: 'minor' as const, plausible: index === 12, inPart: index === 11, againstRule: false, subject: `fix ${String(index + 1)}`, kinds: [], patches: [index + 1] }));
    const lines = briefMarkdown({ ...brief, fixes });
    assert.equal(lines.find((line) => line.startsWith('| 3 more: ')), '| 3 more: findings 11 to 13 | finding 12, confirmed in part; finding 13, plausible | | |');
    assert.equal(lines.at(-1), `A plausible finding is one that the verifier did not confirm. ${meaning}`);
  });

  it('names a patch of such a finding to read first, after each patch of a finding that is not confirmed, and names no patch when each finding is confirmed', () => {
    const fixed = decidedFixRun([decisions[0], decisions[1]]).fold();
    const itemOf = (state: RunState): string => briefOf(state).needs.find((need) => need.condition === 'uncommitted')!.lines[0]!;
    const readOf = (state: RunState): string => {
      const fix = state.review!.fix!;
      const patch = fix.revisions[0]!;
      // Patch 1 fixes RIPPLE-1, and patch 2 SWEEP-1, which no verifier examined.
      const revisions = [patch, { ...patch, change: { ...patch.change, findings: ['SWEEP-1'] }, source: { kind: 'fix' as const, key: 'c2-1', workerId: worker(61) } }];
      return /Read first (.*?)\. If you do nothing/.exec(itemOf({ ...state, review: { ...state.review!, fix: { ...fix, revisions } } } as RunState))![1]!;
    };
    const plausible = 'patch 2, the fix of finding 2, which the verifier did not confirm';
    assert.equal(readOf(verdicts('confirmed', 'fact', fixed)), `${plausible} and patch 1, the fix of finding 1, which deep-review confirmed only in part`);
    assert.equal(readOf(verdicts('confirmed', 'choice', fixed)), plausible);
    assert.equal(readOf(verdicts('confirmed', 'confirmed', fixed)), plausible);
    // The run itself has patch 1 only.
    assert.equal(itemOf(verdicts('confirmed', 'confirmed', fixed)), '**Review the 1 uncommitted patch, then commit it.** If you do nothing, the fixes stay uncommitted in your working tree. To commit them: `deep-review commit --run run-1`.');
  });

  it('names a patch of a finding that is not confirmed and of one confirmed in part once, with the finding that is not confirmed (PD12)', () => {
    const state = verdicts('confirmed', 'fact', decidedFixRun([decisions[0], decisions[1]]).fold());
    const fix = state.review!.fix!;
    const patch = fix.revisions[0]!;
    const revisions = [{ ...patch, change: { ...patch.change, findings: ['RIPPLE-1', 'SWEEP-1'] } }];
    const brief = briefOf({ ...state, review: { ...state.review!, fix: { ...fix, revisions } } } as RunState);
    assert.match(brief.needs.find((need) => need.condition === 'uncommitted')!.lines[0]!, / Read first patch 1, the fix of finding 2, which the verifier did not confirm\. If you do nothing/);
  });
});

describe('the JSON of a run with a finding that is confirmed in part (PD8)', () => {
  it('has the version, the fields and the kinds of values of version 12, with the merged verdict', () => {
    const local = { copy: '/repo/reports/run-1.md', record: '/repo/artifacts/abc', repository: '/repo', store: '/repo/artifacts', continueCommand: null };
    const json = jsonOf(verdicts('fact', 'confirmed'), local);
    const one = jsonOf(verdicts('confirmed', 'confirmed'), local);
    assert.equal(json.version, 12);
    assert.equal(json.findings[0]!.verdict, 'CONFIRMED');
    assert.equal(json.fixes[0]!.plausible, false);
    assert.deepEqual(json, one, 'a run with no patch to commit has the same JSON for each verdict of a candidate');
  });
});

describe('the trailer of a commit of a fix (PD10)', { timeout: 900_000 }, () => {
  it('says that the finding is confirmed in part', async (t) => {
    const box = ReviewSandbox.forTest(t);
    const candidate = (line: number, summary: string): Record<string, unknown> => ({ file: 'src/a.ts', line, summary, detail: `${summary}: the failure` });
    const verdict = (index: number, given: 'CONFIRMED' | 'PLAUSIBLE'): Record<string, unknown> => ({ index, verdict: given, evidence: 'line 2 reads it', basis: 'traced', runs: [] });
    box.script({
      triage: { output: { candidates: [candidate(2, 'text is null'), candidate(6, 'other() passes null')], leads: ['REMOVALS', 'RIPPLE', 'FOOTGUNS', 'WRAPPERS', 'EFFICIENCY', 'DESIGN', 'DUPLICATION', 'ALTITUDE', 'CONVENTIONS'].map((angle) => ({ angle, lead: null })), change: null } },
      'verifier:verification:g1': { output: { verdicts: [verdict(0, 'CONFIRMED'), verdict(1, 'PLAUSIBLE')] } },
      'merge-rank': { output: { findings: [{ primary: 0, members: [1], severity: 'major', summary: 'null is read', reason: 'one cause' }] } },
      'fixer:fixes:c1-1': { edits: [{ writes: { 'src/a.ts': 'export function parse(text: string | null) {\n  return text?.length ?? 0;\n}\n' } }], output: fixerAnswer([{ files: ['src/a.ts'], subject: 'fix(a): Return 0 for a null text' }]) },
    });
    const outcome = await box.fix('claude', { flags: { concurrency: 1 } });
    assert.equal(outcome.kind, 'report', JSON.stringify(outcome));
    const { commits } = commitRun({ checkpoint: box.checkpoint, worktree: box.repo });
    assert.match(git(box.repo, 'log', '-1', '--format=%B', commits[0]!.sha), /^Deep-review: run [0-9a-f-]+, SCAN-1 \(SCAN, CONFIRMED in part\)$/m);
  });
});
