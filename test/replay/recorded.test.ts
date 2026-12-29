import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ReplayRefusedError } from '../../src/replay/errors.ts';
import { groupKey, isReplayable, recordedGroups, type RecordedGroup } from '../../src/replay/recorded.ts';
import { promptReader, twiceVerified, verifierLabel } from '../helpers/replay-history.ts';
import { found, History, swept, verified, worker } from '../helpers/review-history.ts';

describe('recordedGroups', () => {
  it('gives each planned group its candidates in the plan\'s order and the launch that answered', () => {
    const groups = recordedGroups(twiceVerified().fold(), promptReader());
    assert.deepEqual(groups.map(groupKey), ['verification:g1', 'sweep-verification:g1']);
    const [first] = groups;
    assert.deepEqual(first!.candidates.map((candidate) => candidate.id), ['SCAN-1', 'RIPPLE-1']);
    // Worker 21 failed first; the answer on the ledger is worker 22's, whose task names no refusal.
    assert.equal(first!.launch?.workerId, worker(22));
    assert.equal(first!.launch?.label, verifierLabel('verification', 'g1'));
  });

  it('goes back to the nearest earlier launch whose prompt names no refusal when the answering one names one, also after a re-entry cleared the failures', () => {
    const label = verifierLabel('verification', 'g1');
    const verdicts = [{ id: 'SCAN-1', verdict: 'CONFIRMED', evidence: 'line 3 dereferences null' }];
    const refusal = (n: number): Record<string, unknown> => ({ phase: 'verification', key: 'g1', workerId: worker(n), reason: 'structural check: No verdict for index 1 of the 2 candidates in the group' });
    const planned = found()
      .start('deduplication').worker(20, 'deduplication deduplication:deduplication').add('deduplication.recorded', { phase: 'deduplication', workerId: worker(20), groups: [] }).finish('deduplication')
      .start('verification').add('verification.planned', { phase: 'verification', groups: [{ id: 'g1', candidateIds: ['SCAN-1'] }] })
      .worker(21, label).add('attempt.failed', refusal(21))
      .worker(22, label).add('attempt.failed', refusal(22))
      .finish('verification', 'blocked', 1, { code: 'worker-failed', detail: 'stopped', action: 'resume' }).start('verification', 2)
      .worker(23, label);
    const answeredBy = (history: History, n: number): History => history.add('verdicts.recorded', { phase: 'verification', groupId: 'g1', workerId: worker(n), verdicts });
    const launchOf = (history: History): string | undefined => recordedGroups(history.fold(), promptReader([worker(22), worker(24)]))[0]!.launch?.workerId;

    // The resume wrote the task again, and the answer is to that task.
    assert.equal(launchOf(answeredBy(planned.clone(), 23)), worker(23));

    // Worker 24 is told of the refusal of worker 23, whose prompt is of the same invocation.
    const refusedAgain = answeredBy(planned.clone().add('attempt.failed', refusal(23)).worker(24, label), 24);
    assert.equal(launchOf(refusedAgain), worker(23));
    refusedAgain.finish('verification', 'blocked', 2, { code: 'worker-failed', detail: 'stopped', action: 'resume' }).start('verification', 3);
    assert.deepEqual(refusedAgain.review().units.verification.g1!.failures, [], 'the fold no longer holds the refusal');
    assert.equal(launchOf(refusedAgain), worker(23));
  });

  it('takes the first launch when every prompt seems to name a refusal, as when a candidate quotes the section', () => {
    assert.equal(recordedGroups(twiceVerified().fold(), promptReader([worker(21), worker(22)]))[0]!.launch?.workerId, worker(21));
  });

  it('keeps the answering launch when the ledger holds a later launch under the same label', () => {
    const state = verified().worker(52, verifierLabel('verification', 'g1')).fold();
    assert.equal(recordedGroups(state, promptReader())[0]!.launch?.workerId, worker(21));
  });

  it('gives a group that went unverified its last launch whose prompt names no refusal', () => {
    const sweepOf = (toldOfRefusal: readonly string[]): RecordedGroup => recordedGroups(twiceVerified().fold(), promptReader(toldOfRefusal))[1]!;
    const sweep = sweepOf([]);
    assert.deepEqual(sweep.candidates.map((candidate) => candidate.id), ['SWEEP-1', 'SWEEP-2']);
    assert.equal(sweep.launch?.workerId, worker(33));
    assert.equal(sweepOf([worker(33)]).launch?.workerId, worker(32));
    assert.equal(isReplayable(sweep), true);
  });

  it('keeps a group no verifier was launched for, with no launch, so a replay can name it', () => {
    // The synthetic sweep verification records its two failures without their launches.
    const groups = recordedGroups(swept().fold(), promptReader());
    assert.deepEqual(groups.map((group) => [groupKey(group), group.launch?.workerId ?? null]), [['verification:g1', worker(21)], ['sweep-verification:g1', null]]);
    assert.deepEqual(groups.filter(isReplayable).map(groupKey), ['verification:g1']);
  });

  it('takes only verifier launches of the group\'s own phase and id', () => {
    // A launch of another role under the group's unit, and a verifier of the same group id in the other phase, are not the group's.
    const state = verified()
      .worker(50, 'sweep verification:g1')
      .worker(51, verifierLabel('sweep-verification', 'g1'))
      .fold();
    assert.deepEqual(recordedGroups(state, promptReader()).map((group) => group.launch?.workerId), [worker(21)]);
  });

  it('gives no group for a phase the run never planned, and refuses a run that is not a review', () => {
    assert.deepEqual(recordedGroups(verified().fold(), promptReader()).map(groupKey), ['verification:g1']);
    assert.throws(() => recordedGroups(new History().add('run.created', { worktree: '/w' }).fold(), promptReader()), (error: unknown) => {
      assert.ok(error instanceof ReplayRefusedError);
      assert.match(error.message, /^Run run-1 is not a review, so it has no verification to replay$/);
      return true;
    });
  });
});
