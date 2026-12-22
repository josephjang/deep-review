import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { InvalidHistoryError } from '../../src/checkpoint/errors.ts';
import { conditionsJudgeOf, conditionsOf } from '../../src/checkpoint/review-fold.ts';
import type { History } from '../helpers/review-history.ts';
import {
  assessedPullRequest,
  assessedReported,
  assessment,
  assessorAnswers,
  assessorFails,
  candidate,
  changeReading,
  changeReadingV2,
  explanation,
  leads,
  pullRequestReported,
  readOnlyReported,
  settingsConfigured,
  withAssessment,
  withBaseChecks,
  withCitedRuns,
  withDocumentationStep,
  withWrittenForm,
  worker,
} from '../helpers/review-history.ts';

/** Whether folding the history throws the invalid history whose message matches. */
const refuses = (history: History, message: RegExp): void => {
  assert.throws(() => history.fold(), (error: unknown) => error instanceof InvalidHistoryError && message.test(error.message), message.source);
};

/** A run that assesses, configured at version 14, before any phase but its skipped ones, and one configured at version 9. */
const atVersion9 = (): History => withCitedRuns(withBaseChecks(withDocumentationStep(readOnlyReported(), null)));
/** The events of a history before the first that `stop` names. */
const before = (history: History, stop: (kind: string, payload: { readonly phase?: string }) => boolean): History => {
  const copy = history.clone();
  copy.events.splice(copy.events.findIndex((event) => stop(event.kind, event.payload as { readonly phase?: string })));
  return copy;
};
/** The assessed run in its finders phase, its assessor's unit open. */
const open = (): History => before(withAssessment(atVersion9(), (history) => history), (kind, payload) => kind === 'phase.finished' && payload.phase === 'finders');

describe('a run that assesses the risk of its change (TD2 of the risk of a change)', () => {
  it('is configured at version 14 or 15, and no older version is', () => {
    const review = assessedReported().review();
    assert.deepEqual([review.assessmentStep, review.explanationStep, review.citedRuns, review.baseChecksStep], [true, false, true, true]);
    const pull = assessedPullRequest().review();
    assert.deepEqual([pull.assessmentStep, pull.explanationStep, pull.writtenForm, pull.coreForm, pull.reportForm], [true, true, true, true, true]);
    for (const history of [atVersion9(), withWrittenForm(pullRequestReported()), readOnlyReported()]) {
      const older = history.review();
      assert.deepEqual([older.assessmentStep, older.assessment, older.personGrade], [false, null, null]);
    }
  });

  it('at version 15 refuses a run that fixes, or whose scope names no pull request, as versions 10 to 13 do', () => {
    const configuredAt15 = settingsConfigured();
    const event = configuredAt15.events.at(-1)!;
    const pullRequest = withWrittenForm(pullRequestReported()).events.find((candidateEvent) => candidateEvent.kind === 'review.configured')!;
    const given = pullRequest.payload as { readonly settings: { readonly values: Readonly<Record<string, unknown>> } };
    const unconfigured = before(configuredAt15, (kind) => kind === event.kind);
    refuses(unconfigured.clone().add('review.configured', { ...given, fix: true, checks: { timeoutMs: 600_000 }, fixes: { batchSize: 4 }, settings: { ...given.settings, values: { ...given.settings.values, 'checks.build': null, 'checks.typecheck': null, 'checks.lint': null, 'checks.test': null } } }, 15), /is configured to explain its review in a run that fixes, which records version 14/);
    refuses(unconfigured.add('review.configured', pullRequest.payload, 15), /for a pull request, but its scope names none/);
  });
});

describe('the assessment on the ledger (R9, R13, TD3, TD4 of the risk of a change)', () => {
  it('is null until the unit settles, then the recorded answer, which answers the unit', () => {
    assert.equal(open().review().assessment, null);
    const review = assessorAnswers()(open()).review();
    assert.deepEqual(review.assessment, { kind: 'recorded', assessment: assessment(worker(70)) });
    assert.equal(review.units.finders.assessment?.answeredBy, worker(70));
  });

  it('is the failure with its reason after a second failed attempt, and the unit stays unanswered', () => {
    const review = assessorFails(open()).review();
    assert.equal(review.assessment?.kind, 'failed');
    assert.match(review.assessment?.kind === 'failed' ? review.assessment.reason : '', /^2 attempts did not complete/);
    assert.equal(review.units.finders.assessment?.answeredBy, null);
    assert.deepEqual(review.anglesNotRun, { FOOTGUNS: review.anglesNotRun.FOOTGUNS }, 'the assessor is no angle');
  });

  it('is refused in a run without the step, outside the finders phase, and a second time, each way round', () => {
    const older = before(atVersion9(), (kind, payload) => kind === 'phase.finished' && payload.phase === 'finders');
    refuses(assessorAnswers()(older.clone()), /has assessment\.recorded, which only a run configured at review\.configured@14, @15 or @16 has/);
    refuses(older.add('assessment.failed', { reason: 'r' }), /has assessment\.failed, which only a run configured/);
    refuses(before(withAssessment(atVersion9()), (kind, payload) => kind === 'phase.started' && payload.phase === 'finders').add('assessment.recorded', assessment(worker(70))), /for phase finders while it is pending/);
    refuses(assessorAnswers()(open()).add('assessment.recorded', assessment(worker(71))), /finders:assessment, which worker .* already answered/);
    refuses(assessorAnswers()(open()).add('assessment.failed', { reason: 'r' }), /already answered/);
    refuses(assessorFails(open()).add('assessment.recorded', assessment(worker(72))), /after its assessment failed/);
    refuses(assessorFails(open()).add('assessment.failed', { reason: 'r' }), /after its assessment failed/);
  });
});

describe('the candidates of a run, at one version (TD5 of the risk of a change)', () => {
  const triage = { phase: 'triage', key: 'SCAN', workerId: worker(1), candidates: [candidate('SCAN-1', 'SCAN')], leads };

  it('are recorded at version 3 by the triage, a finder and the sweep of a run that assesses, and at version 2 in any other', () => {
    const version3 = assessedReported();
    assert.deepEqual(version3.review().change, { kind: 'given', reading: changeReadingV2 });
    for (const phase of ['triage', 'finders', 'sweep']) {
      const index = version3.events.findIndex((event) => event.kind === 'candidates.recorded' && (event.payload as { phase: string }).phase === phase);
      const mixed = version3.clone();
      mixed.events[index] = { ...mixed.events[index]!, version: 2 };
      if (phase === 'triage') mixed.events[index] = { ...mixed.events[index], payload: { ...triage, change: changeReading } };
      refuses(mixed, /records candidates at version 2, which a run that assesses the risk of its change records at version 3/);
    }
    const older = atVersion9();
    const index = older.events.findIndex((event) => event.kind === 'candidates.recorded');
    older.events[index] = { ...older.events[index]!, version: 3, payload: { ...triage, change: changeReadingV2 } };
    refuses(older, /records candidates at version 3, which only a run that assesses the risk of its change does/);
  });

  it('are never recorded under the assessor\'s unit', () => {
    refuses(open().add('candidates.recorded', { phase: 'finders', key: 'assessment', workerId: worker(2), candidates: [], leads: null, change: null }, 3), /under assessment, which is not a finder angle/);
  });
});

describe('conditionsJudgeOf (R7 of the risk of a change)', () => {
  it('is the assessor in a run with the step, also when its assessment failed, and the triage in one without it', () => {
    assert.equal(conditionsJudgeOf(assessedReported(assessorFails).review()), 'assessor');
    assert.equal(conditionsJudgeOf({ assessmentStep: true }), 'assessor');
    assert.equal(conditionsJudgeOf({ assessmentStep: false }), 'triage');
  });
});

describe('conditionsOf (R7, TD5 of the risk of a change)', () => {
  const triaged = { kind: 'given', reading: changeReading } as unknown as Parameters<typeof conditionsOf>[0]['change'];

  it('gives the assessor\'s of a recorded assessment, the triage\'s of an account at version 2, and null when nobody judged them', () => {
    const recorded = assessedReported().review();
    assert.deepEqual(conditionsOf(recorded), { judge: 'assessor', publicInterface: assessment('').publicInterface, wideEffect: assessment('').wideEffect });
    assert.deepEqual(conditionsOf({ assessment: null, change: triaged }), { judge: 'triage', publicInterface: changeReading.publicInterface, wideEffect: changeReading.wideEffect });
    assert.equal(conditionsOf(assessedReported(assessorFails).review()), null, 'a failed assessment leaves them unjudged, whatever account the triage gave');
    assert.equal(conditionsOf({ assessment: null, change: { kind: 'none' } }), null);
    assert.equal(conditionsOf({ assessment: null, change: { kind: 'unrecorded' } }), null);
  });

  it('gives the assessor\'s in a run whose triage gave no account', () => {
    assert.equal(conditionsOf(withAssessment(atVersion9(), assessorAnswers(), null).review())?.judge, 'assessor');
  });
});

describe('a person\'s grade of the risk (R12, TD7 of the risk of a change)', () => {
  it('is the last one recorded, with when, and is no answer that owes an edit', () => {
    const history = assessedReported().add('risk.graded', { grade: 'medium', note: null }).add('risk.graded', { grade: 'high', note: 'readers elsewhere' });
    const review = history.review();
    assert.deepEqual(review.personGrade, { grade: 'high', note: 'readers elsewhere', at: history.events.at(-1)!.recordedAt });
    assert.deepEqual(review.answers, []);
  });

  it('can be given in a run whose assessment failed, beside no grade of deep-review\'s', () => {
    const review = assessedReported(assessorFails).add('risk.graded', { grade: 'low', note: null }).review();
    assert.deepEqual([review.assessment?.kind, review.personGrade?.grade], ['failed', 'low']);
  });

  it('is refused before the report, in a run without the step, and on an abandoned run', () => {
    refuses(open().add('risk.graded', { grade: 'low', note: null }), /grades the risk while its report is not written/);
    refuses(atVersion9().add('risk.graded', { grade: 'low', note: null }), /grades the risk of a run configured before deep-review assessed risk/);
    refuses(assessedReported().add('run.abandoned', { reason: 'r' }).add('risk.graded', { grade: 'low', note: null }), /was abandoned/);
  });
});

describe('the explanation of a run that assesses (TD9 of the risk of a change)', () => {
  const withWriter = (change: Record<string, unknown>, assess?: (history: History) => History): History => assessedPullRequest(assess, (history) => history.worker(60, 'writer explanation:explanation').add('explanation.recorded', explanation(worker(60), change)));
  const unanswered = (parts: readonly string[]): Record<string, unknown> => ({ workerId: null, answer: null, dropped: parts.map((part) => ({ part, failures: ['f'] })) });
  const written = ['conclusion', 'areas', 'refuted', 'core', 'conditions', 'left', 'not-examined'];

  it('is at version 5, which no other run records and which it alone may record', () => {
    assert.equal(withWriter({}).fold().explanation?.version, 5);
    const at4 = withWriter({});
    const index = at4.events.findIndex((event) => event.kind === 'explanation.recorded');
    at4.events[index] = { ...at4.events[index]!, version: 4 };
    refuses(at4, /records an explanation at version 4, which a run configured at review\.configured@15 or later records at version 5/);
  });

  it('drops what is at stake only where an assessment was recorded, and with no answer does', () => {
    assert.equal(withWriter({ dropped: [{ part: 'risk', failures: ['f'] }] }).review().explanationDegraded, true);
    refuses(withWriter({ dropped: [{ part: 'risk', failures: ['f'] }] }, assessorFails), /drops what is at stake in the change, which a run with no recorded assessment has no part for/);
    refuses(withWriter(unanswered(written)), /with no answer that does not drop what is at stake/);
    assert.equal(withWriter(unanswered([...written, 'risk'])).fold().explanation?.answer, null);
    assert.equal(withWriter(unanswered(written), assessorFails).fold().explanation?.answer, null, 'a run whose assessment failed has no such part to drop');
  });
});
