import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { FixState } from '../../src/checkpoint/fix-state.ts';
import type { VerdictRun } from '../../src/checkpoint/events.ts';
import type { RunState } from '../../src/checkpoint/fold.ts';
import type { CandidateState } from '../../src/checkpoint/review-fold.ts';
import { budgetStoppedRun, choicesShown, compareFindings, currentPhase, findingIdOf, hasCurrentReport, mergeRankInput, mergedResolution, nextPendingPhase, noFindingPastTheLast, openChoices, ranAgain, rankedFindings, refuted, resolutionOf, reviewStatus, shownChoiceLines, survivors, workingList, type ReportFinding } from '../../src/review/state.ts';
import { baselined, configured, mergeRanked, ranked, reported, swept, triaged, verified, worker } from '../helpers/review-history.ts';

const candidate = (id: string, angle: CandidateState['angle'], change: Partial<CandidateState> = {}): CandidateState => ({
  id, angle, file: 'a.ts', line: 1, located: true, inScope: true, rawFile: 'a.ts', rawLine: 1, summary: 's', detail: 'd', phase: 'finders', workerId: worker(1), duplicateOf: null, verdict: null, unverified: false, ...change,
});
const confirmed = (id: string, angle: CandidateState['angle']): CandidateState => candidate(id, angle, { verdict: { unconfirmed: null, authorChoice: null, verdict: 'CONFIRMED', evidence: `${id} evidence`, basis: null, runs: [] } });
const plausible = (id: string, angle: CandidateState['angle']): CandidateState => candidate(id, angle, { verdict: { unconfirmed: null, authorChoice: null, verdict: 'PLAUSIBLE', evidence: `${id} evidence`, basis: null, runs: [] } });
const unverifiedOne = (id: string, angle: CandidateState['angle']): CandidateState => candidate(id, angle, { unverified: true });

describe('reviewStatus', () => {
  it('is active until a blocker or a report, and abandoned over both', () => {
    assert.equal(reviewStatus(configured().fold()), 'active');
    assert.equal(reviewStatus(configured().add('run.abandoned', { reason: 'r' }).fold()), 'abandoned');
    assert.equal(reviewStatus(reported().fold()), 'complete');
    const blocked = configured().start('triage').finish('triage', 'blocked', 1, { code: 'budget', detail: 'd', action: 'a' }).fold();
    assert.equal(reviewStatus(blocked), 'blocked');
    assert.equal(reviewStatus(configured().events.length > 0 ? { ...configured().fold(), review: null } : configured().fold()), 'active');
  });
});

describe('hasCurrentReport', () => {
  it('holds for a run whose review wrote its report, not for one with no review or a review with none yet', () => {
    assert.equal(hasCurrentReport(reported().fold()), true);
    assert.equal(hasCurrentReport(configured().fold()), false, 'a review with no report');
    assert.equal(hasCurrentReport({ ...configured().fold(), review: null }), false, 'a run with no review, whose report is undefined rather than null');
  });
});

describe('budgetStoppedRun', () => {
  const fixing = baselined().fold();
  const report = reported().fold().review!.report;
  type Settled = FixState['notAttempted'];
  const run = (notAttempted: Pick<Settled, 'fixes' | 'repair'> & Partial<Pick<Settled, 'documentation'>>, change: { report?: boolean; fix?: boolean } = {}): RunState => ({
    ...fixing, review: { ...fixing.review!, report: change.report === false ? null : report, fix: change.fix === false ? null : { ...fixing.review!.fix!, notAttempted: { documentation: {}, ...notAttempted, answer: {} } } },
  });
  const spent = { cause: 'budget', reason: 'spent' } as const;

  it('holds for a complete fix run the budget left a batch, the documentation step or the repair of', () => {
    assert.equal(budgetStoppedRun(run({ fixes: { 'c1-2': spent }, repair: {} })), true);
    assert.equal(budgetStoppedRun(run({ fixes: {}, repair: { repair: spent } })), true);
    assert.equal(budgetStoppedRun(run({ fixes: {}, documentation: { documentation: spent }, repair: {} })), true);
  });

  it('holds for none that is not complete, not fixing, or left nothing for the budget', () => {
    assert.equal(budgetStoppedRun(run({ fixes: { 'c1-2': spent }, repair: {} }, { report: false })), false, 'no report yet');
    assert.equal(budgetStoppedRun(run({ fixes: { 'c1-2': spent }, repair: {} }, { fix: false })), false, 'a read-only run');
    assert.equal(budgetStoppedRun(run({ fixes: { 'c1-2': { cause: 'failures', reason: 'failed twice' } }, repair: {} })), false, 'left after failures, not the budget');
    assert.equal(budgetStoppedRun(run({ fixes: {}, repair: {} })), false);
    assert.equal(budgetStoppedRun({ ...run({ fixes: { 'c1-2': spent }, repair: {} }), status: 'abandoned' }), false, 'abandoned');
  });
});

describe('ranAgain', () => {
  type WorkerState = RunState['workers'][string];
  const launched = (workerId: string, label: string | null, launchedAt: string): WorkerState => ({ launch: { workerId, label }, launchedAt }) as unknown as WorkerState;

  it('holds only for a later worker of the same label', () => {
    const first = launched('w1', 'finder finders:WRAPPERS', '2026-10-01T00:00:01.000Z');
    const rerun = launched('w2', 'finder finders:WRAPPERS', '2026-10-01T00:00:02.000Z');
    const other = launched('w3', 'finder finders:RIPPLE', '2026-10-01T00:00:03.000Z');
    assert.equal(ranAgain([first, rerun, other], first), true);
    assert.equal(ranAgain([first, rerun, other], rerun), false, 'an earlier worker of the label is not its rerun');
    assert.equal(ranAgain([first, other], first), false, 'a later worker of another label');
    assert.equal(ranAgain([first], first), false, 'the worker alone');
  });

  it('matches no worker with no label, not even a later one with none', () => {
    const unlabelled = launched('w1', null, '2026-10-01T00:00:01.000Z');
    assert.equal(ranAgain([unlabelled, launched('w2', null, '2026-10-01T00:00:02.000Z')], unlabelled), false);
  });
});

describe('the phase selectors', () => {
  it('find the running or blocked phase and the next pending one', () => {
    assert.equal(currentPhase(configured().review()), null);
    assert.equal(nextPendingPhase(configured().review()), 'triage');
    assert.equal(currentPhase(configured().start('triage').review()), 'triage');
    assert.equal(currentPhase(configured().start('triage').finish('triage', 'blocked', 1, { code: 'budget', detail: 'd', action: 'a' }).review()), 'triage');
    assert.equal(nextPendingPhase(triaged().review()), 'finders');
    assert.equal(nextPendingPhase(reported().review()), null);
  });
});

describe('the working list and resolutions', () => {
  it('drops duplicates from the working list of each pool', () => {
    const review = verified().review();
    assert.deepEqual(workingList(review, 'verification').map((candidate) => candidate.id), ['RIPPLE-1']);
    assert.deepEqual(workingList(review, 'deduplication').map((candidate) => candidate.id), ['RIPPLE-1']);
    assert.deepEqual(workingList(swept().review(), 'sweep-verification').map((candidate) => candidate.id), ['SWEEP-1', 'SWEEP-2']);
  });

  it('resolves a verdict, an unverified mark as PLAUSIBLE without evidence, and nothing otherwise', () => {
    assert.deepEqual(resolutionOf(confirmed('A-1', 'SCAN')), { verdict: 'CONFIRMED', unverified: false, evidence: 'A-1 evidence', basis: null, runs: [], unconfirmed: null, authorChoice: null });
    assert.deepEqual(resolutionOf(unverifiedOne('A-2', 'SCAN')), { verdict: 'PLAUSIBLE', unverified: true, evidence: null, basis: null, runs: [], unconfirmed: null, authorChoice: null });
    assert.equal(resolutionOf(candidate('A-3', 'SCAN')), null);
  });

  it('lists survivors and the refuted, and feeds merge-rank both pools in order', () => {
    const review = swept().review();
    assert.deepEqual(survivors(review, 'verification').map(({ candidate, resolution }) => [candidate.id, resolution.verdict, resolution.unverified]), [['RIPPLE-1', 'CONFIRMED', false]]);
    assert.deepEqual(survivors(review, 'sweep-verification').map(({ candidate, resolution }) => [candidate.id, resolution.verdict, resolution.unverified]), [['SWEEP-1', 'PLAUSIBLE', true], ['SWEEP-2', 'PLAUSIBLE', true]]);
    assert.deepEqual(mergeRankInput(review).map(({ candidate }) => candidate.id), ['RIPPLE-1', 'SWEEP-1', 'SWEEP-2']);
    assert.deepEqual(refuted(review), []);
    const withRefuted = triaged().start('finders');
    for (const angle of ['REMOVALS', 'RIPPLE', 'FOOTGUNS', 'WRAPPERS', 'EFFICIENCY', 'DESIGN', 'DUPLICATION', 'ALTITUDE', 'CONVENTIONS']) withRefuted.add('candidates.recorded', { phase: 'finders', key: angle, workerId: worker(2), candidates: [], leads: null });
    withRefuted.finish('finders').start('deduplication').finish('deduplication').start('verification')
      .add('verification.planned', { phase: 'verification', groups: [{ id: 'g1', candidateIds: ['SCAN-1'] }] })
      .add('verdicts.recorded', { phase: 'verification', groupId: 'g1', workerId: worker(21), verdicts: [{ id: 'SCAN-1', verdict: 'REFUTED', evidence: 'a comment' }] });
    assert.deepEqual(refuted(withRefuted.review()).map(({ candidate, evidence }) => [candidate.id, evidence]), [['SCAN-1', 'a comment']]);
    assert.deepEqual(mergeRankInput(withRefuted.review()), []);
  });
});

describe('mergedResolution and the ranking order', () => {
  it('escalates to CONFIRMED when any member is, and is unverified only when every member is', () => {
    assert.deepEqual(mergedResolution([confirmed('A-1', 'SCAN'), plausible('A-2', 'SCAN')]), { verdict: 'CONFIRMED', unverified: false, evidence: 'A-1 evidence', basis: null, runs: [], unconfirmed: null });
    assert.deepEqual(mergedResolution([unverifiedOne('A-1', 'SCAN'), unverifiedOne('A-2', 'SCAN')]), { verdict: 'PLAUSIBLE', unverified: true, evidence: null, basis: null, runs: [], unconfirmed: null });
    assert.deepEqual(mergedResolution([unverifiedOne('A-1', 'SCAN'), plausible('A-2', 'SCAN')]), { verdict: 'PLAUSIBLE', unverified: false, evidence: 'A-2 evidence', basis: null, runs: [], unconfirmed: null });
    assert.deepEqual(mergedResolution([plausible('A-1', 'SCAN'), plausible('A-2', 'SCAN')]), { verdict: 'PLAUSIBLE', unverified: false, evidence: 'A-1 evidence', basis: null, runs: [], unconfirmed: null });
  });

  it('takes the basis and the runs of the candidate whose evidence it shows, never another\'s (R5 of runs on the record)', () => {
    const run = (at: number): VerdictRun => ({ command: `node probe-${String(at)}.mjs`, printed: ['threw'], probe: null, at, exitCode: 1 });
    const ran = (id: string, verdict: 'CONFIRMED' | 'PLAUSIBLE', at: number): CandidateState => candidate(id, 'SCAN', { verdict: { unconfirmed: null, authorChoice: null, verdict, evidence: `${id} evidence`, basis: 'ran', runs: [run(at)] } });
    const traced = candidate('A-2', 'SCAN', { verdict: { unconfirmed: null, authorChoice: null, verdict: 'CONFIRMED', evidence: 'A-2 evidence', basis: 'traced', runs: [] } });
    assert.deepEqual(mergedResolution([ran('A-1', 'PLAUSIBLE', 4), traced, ran('A-3', 'CONFIRMED', 9)]), { verdict: 'CONFIRMED', unverified: false, evidence: 'A-2 evidence', basis: 'traced', runs: [], unconfirmed: null });
    assert.deepEqual(mergedResolution([ran('A-1', 'PLAUSIBLE', 4), ran('A-3', 'CONFIRMED', 9)]), { verdict: 'CONFIRMED', unverified: false, evidence: 'A-3 evidence', basis: 'ran', runs: [run(9)], unconfirmed: null });
    assert.deepEqual(resolutionOf(ran('A-1', 'PLAUSIBLE', 4)), { verdict: 'PLAUSIBLE', unverified: false, evidence: 'A-1 evidence', basis: 'ran', runs: [run(4)], unconfirmed: null, authorChoice: null });
  });

  it('takes what keeps the verdict from CONFIRMED from the candidate whose evidence it shows (R7 of the review that reads as a report)', () => {
    const noted = (id: string, verdict: 'CONFIRMED' | 'PLAUSIBLE', authorChoice: string | null): CandidateState => candidate(id, 'SCAN', { verdict: { verdict, evidence: `${id} evidence`, basis: 'read', runs: [], unconfirmed: verdict === 'PLAUSIBLE' ? { kind: 'choice', text: `${id} leaves a choice` } : null, authorChoice } });
    const plausibleOnly = mergedResolution([noted('A-1', 'PLAUSIBLE', 'keep it, or drop it'), noted('A-2', 'PLAUSIBLE', null)]);
    assert.deepEqual(plausibleOnly.unconfirmed, { kind: 'choice', text: 'A-1 leaves a choice' });
    const escalated = mergedResolution([noted('A-1', 'PLAUSIBLE', null), noted('A-2', 'CONFIRMED', null)]);
    assert.deepEqual([escalated.evidence, escalated.unconfirmed], ['A-2 evidence', null], 'a CONFIRMED finding shows no PLAUSIBLE member\'s reason');
  });

  it('keeps the choice each candidate\'s verifier left to the author with the candidate\'s id, primary first, and merges none into the resolution (PD9 of the settled choice)', () => {
    const review = mergeRanked().review();
    const noted = (id: string, authorChoice: string | null): CandidateState => ({ ...review.candidates[id]!, verdict: { verdict: 'CONFIRMED', evidence: `${id} evidence`, basis: 'read', runs: [], unconfirmed: null, authorChoice } });
    const withChoices = { ...review, candidates: { ...review.candidates, 'RIPPLE-1': noted('RIPPLE-1', null), 'SWEEP-2': noted('SWEEP-2', 'export the helper, or keep it private') } };
    const merged = rankedFindings(withChoices).find((entry) => entry.finding.id === 'RIPPLE-1')!;
    assert.deepEqual(merged.choices, [{ id: 'RIPPLE-1', choice: null }, { id: 'SWEEP-2', choice: 'export the helper, or keep it private' }]);
    assert.equal('authorChoice' in merged.resolution, false);
  });

  it('shows beside a decision each settled choice after the verifiers\' choices it answers, deduplicated, then each choice no entry answers (PD9 of the settled choice)', () => {
    const settled = (ids: readonly string[], choice: string) => ({ for: [...ids], choice, by: 'intent' as const, source: 'the change says so' });
    const candidates = [{ id: 'A-1', choice: 'throw, or return null' }, { id: 'A-2', choice: 'throw, or return null' }, { id: 'A-3', choice: 'guard the helper, or not' }, { id: 'A-4', choice: null }];
    assert.deepEqual(choicesShown(candidates, [settled(['A-1', 'A-2'], 'Parse returns null.'), settled([], 'The helper keeps its name.')]), [
      { verifiers: ['throw, or return null'], settled: settled(['A-1', 'A-2'], 'Parse returns null.') },
      { verifiers: [], settled: settled([], 'The helper keeps its name.') },
      { verifiers: ['guard the helper, or not'], settled: null },
    ]);
    assert.deepEqual(choicesShown(candidates, []), [{ verifiers: ['throw, or return null'], settled: null }, { verifiers: ['guard the helper, or not'], settled: null }]);
    assert.deepEqual(choicesShown([{ id: 'A-1', choice: 'x' }, { id: 'A-2', choice: 'x' }], [settled(['A-1'], 'X.')]), [{ verifiers: ['x'], settled: settled(['A-1'], 'X.') }], 'a choice an entry already shows is not shown again as unsettled');
  });

  it('gives as open the verifiers\' choices that no settled choice answers, each once', () => {
    const candidates = [{ id: 'A-1', choice: 'throw, or return null' }, { id: 'A-2', choice: 'guard the helper, or not' }, { id: 'A-3', choice: 'guard the helper, or not' }, { id: 'A-4', choice: null }];
    const settled = (ids: readonly string[]) => ({ for: [...ids], choice: 'Settled.', by: 'intent' as const, source: 'the change says so' });
    assert.deepEqual(openChoices(candidates, []), ['throw, or return null', 'guard the helper, or not']);
    assert.deepEqual(openChoices(candidates, [settled(['A-1']), settled([])]), ['guard the helper, or not'], 'a settled choice for no verifier answers none');
    assert.deepEqual(openChoices(candidates, [settled(['A-1', 'A-2'])]), [], 'the same choice of 2 verifiers is answered once');
    assert.deepEqual(openChoices([], []), []);
  });

  it('gives the choices beside a decision one line each, in the order choicesShown gives them, each text as said cleans it (PD8, PD9 of the settled choice)', () => {
    const candidates = [{ id: 'A-1', choice: 'throw, or return null' }, { id: 'A-2', choice: 'guard the helper, or not' }, { id: 'A-3', choice: null }];
    const settled = [{ for: ['A-1'], choice: 'Parse returns null.', by: 'intent' as const, source: 'the change says so' }, { for: [], choice: 'The helper keeps its name.', by: 'shape' as const, source: 'the module names its helpers so' }];
    assert.deepEqual(shownChoiceLines(candidates, settled, (text) => text.toUpperCase(), 'settled'), [
      '        the verifier\'s choice for the author: THROW, OR RETURN NULL',
      '        settled: PARSE RETURNS NULL; settled by the stated intent of the change: THE CHANGE SAYS SO',
      '        settled: THE HELPER KEEPS ITS NAME; settled by the shape the code around it already uses, or else the one that adds less: THE MODULE NAMES ITS HELPERS SO',
      '        the verifier\'s choice for the author, which the decision did not settle: GUARD THE HELPER, OR NOT',
    ]);
    assert.deepEqual(shownChoiceLines(candidates.slice(2), [], (text) => text, 'settled'), [], 'no line when no verifier named a choice and nothing is settled');
  });

  it('takes the evidence of a CONFIRMED member over a PLAUSIBLE primary, so the verdict and its evidence agree', () => {
    assert.deepEqual(mergedResolution([plausible('A-1', 'SCAN'), unverifiedOne('A-2', 'SCAN'), confirmed('A-3', 'SCAN'), confirmed('A-4', 'SCAN')]), { verdict: 'CONFIRMED', unverified: false, evidence: 'A-3 evidence', basis: null, runs: [], unconfirmed: null });
  });

  const finding = (id: string, severity: 'critical' | 'major' | 'minor', primary: CandidateState): ReportFinding => ({
    finding: { id, members: [], severity, summary: 's', reason: 'r' },
    primary,
    members: [],
    candidates: [{ candidate: primary, resolution: resolutionOf(primary)! }],
    resolution: resolutionOf(primary)!,
    choices: [{ id: primary.id, choice: null }],
  });

  it('orders by severity, then CONFIRMED before PLAUSIBLE, then correctness angles before design angles, then the id with its number', () => {
    const entries = [
      finding('DESIGN-1', 'major', confirmed('DESIGN-1', 'DESIGN')),
      finding('RIPPLE-10', 'major', confirmed('RIPPLE-10', 'RIPPLE')),
      finding('RIPPLE-2', 'major', confirmed('RIPPLE-2', 'RIPPLE')),
      finding('SCAN-1', 'minor', confirmed('SCAN-1', 'SCAN')),
      finding('FOOTGUNS-1', 'major', plausible('FOOTGUNS-1', 'FOOTGUNS')),
      finding('SWEEP-1', 'critical', plausible('SWEEP-1', 'ALTITUDE')),
      finding('CONVENTIONS-1', 'major', plausible('CONVENTIONS-1', 'CONVENTIONS')),
    ];
    const ordered = [...entries].sort(compareFindings).map((entry) => entry.finding.id);
    assert.deepEqual(ordered, ['SWEEP-1', 'RIPPLE-2', 'RIPPLE-10', 'DESIGN-1', 'CONVENTIONS-1', 'FOOTGUNS-1', 'SCAN-1']);
  });

  it('resolves the recorded ranking against the candidates in the engine\'s order, whatever order the worker gave', () => {
    const review = ranked().review();
    const findings = rankedFindings(review);
    assert.deepEqual(findings.map((entry) => [entry.finding.id, entry.resolution.verdict, entry.resolution.unverified, entry.members.map((member) => member.id)]), [
      ['RIPPLE-1', 'CONFIRMED', false, ['SWEEP-2']],
      ['SWEEP-1', 'PLAUSIBLE', true, []],
    ]);
    const reversed = rankedFindings(review, [...review.ranking!].reverse());
    assert.deepEqual(reversed.map((entry) => entry.finding.id), ['RIPPLE-1', 'SWEEP-1']);
    assert.throws(() => rankedFindings(review, [{ id: 'GHOST-1', members: [], severity: 'minor', summary: 's', reason: 'r' }]), /never recorded/);
  });
});

describe('findingIdOf (R7 of the report for the person)', () => {
  const review = ranked().review();

  it('takes a number for the finding of that rank, and none past the last', () => {
    assert.equal(findingIdOf(review, '1'), 'RIPPLE-1');
    assert.equal(findingIdOf(review, '2'), 'SWEEP-1');
    assert.equal(findingIdOf(review, '3'), null);
  });

  it('takes the id of a candidate merged into a finding for that finding\'s id, as the numbers key it', () => {
    assert.equal(findingIdOf(review, 'SWEEP-2'), 'RIPPLE-1');
    assert.equal(findingIdOf(review, 'RIPPLE-1'), 'RIPPLE-1');
  });

  it('leaves an id the run does not rank as it is, for the caller to refuse', () => {
    assert.equal(findingIdOf(review, 'SCAN-99'), 'SCAN-99');
  });

  it('words a number past the last finding the same for answer and report, one finding in the singular', () => {
    assert.equal(noFindingPastTheLast('run-1', review, '3'), 'run run-1 has 2 findings, so it has no finding 3');
    assert.equal(noFindingPastTheLast('run-1', { ...review, ranking: review.ranking!.slice(0, 1) }, '2'), 'run run-1 has 1 finding, so it has no finding 2');
    assert.equal(noFindingPastTheLast('run-1', { ...review, ranking: null }, '1'), 'run run-1 has 0 findings, so it has no finding 1');
  });
});
