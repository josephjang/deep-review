import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { relatedContextV1, type RelatedContext } from '../../src/checkpoint/events.ts';
import { InvalidHistoryError } from '../../src/checkpoint/errors.ts';
import { History, launch, namedEntry, permittedList, reference, relatedConfigured, surveyAnswer, worker } from '../helpers/review-history.ts';

const ready: RelatedContext = {
  position: 1, repository: 'docs/team', commit: 'a'.repeat(40), by: 'remote', from: 'store',
  startedAt: '2026-12-12T01:01:00Z', endedAt: '2026-12-12T01:01:01Z',
  documents: [{ path: 'a.md', blob: reference('a', 1) }], cause: null, detail: null,
};
const failure = { ...ready, cause: 'invalid-document', documents: [], detail: 'Not text' };
const label = 'namer related:related';

function started(): History {
  const history = new History();
  for (const event of relatedConfigured().events) {
    if (event.kind !== 'review.configured') history.add(event.kind, event.payload, event.version);
    else {
      const payload = structuredClone(event.payload) as { settings: { values: Record<string, unknown>; layers: Record<string, unknown> } };
      payload.settings.values['related.context'] = [ready.repository];
      payload.settings.layers['related.context'] = 'clone';
      history.add(event.kind, payload, 22);
    }
  }
  return history.start('survey').worker(30, 'survey').add('survey.recorded', surveyAnswer(worker(30))).finish('survey').start('related');
}

const prepared = () => started().add('related.context', ready);
const answer = (history: History, document = 'C1D1', target = permittedList[0]!) =>
  history.add('related.named', { workerId: worker(31), entries: [namedEntry(target, { source: { kind: 'context', document, quote: 'original' }, found: null })], note: '' }, 2);

describe('the context record', () => {
  it('types completed provenance and rejects incomplete stages at construction', () => {
    // @ts-expect-error: success always has a commit
    const missingCommit: RelatedContext = { ...ready, commit: null };
    // @ts-expect-error: a failed lookup cannot have an object source
    const prematureSource: RelatedContext = { ...ready, commit: null, by: null, documents: [], cause: 'unresolved', detail: 'missing' };
    // @ts-expect-error: a transfer failure cannot retain documents
    const prematureDocuments: RelatedContext = { ...ready, from: null, cause: 'not-found', detail: 'missing' };
    // @ts-expect-error: success cannot have a failure detail
    const unexpectedDetail: RelatedContext = { ...ready, detail: 'failed' };
    for (const invalid of [missingCommit, prematureSource, prematureDocuments, unexpectedDetail]) {
      assert.equal(relatedContextV1.safeParse(invalid).success, false);
    }
    const parsed = relatedContextV1.parse(ready);
    if (parsed.cause !== null) assert.fail('expected successful preparation');
    assert.equal(parsed.commit.toUpperCase(), ready.commit.toUpperCase());
    assert.equal(parsed.by.toUpperCase(), 'REMOTE');
    assert.equal(parsed.from.toUpperCase(), 'STORE');
  });

  it('accepts only the facts known at each step and whole ordered inputs', () => {
    for (const result of [ready, failure, { ...failure, from: null, cause: 'not-found' }, { ...failure, from: null, by: null, commit: null, cause: 'unresolved' }]) {
      assert.deepEqual(relatedContextV1.parse(result), result);
      assert.ok(relatedContextV1.safeParse({ ...result, cause: 'timeout', detail: 'late', documents: [] }).success);
    }
    const doc = ready.documents[0]!;
    for (const change of [
      { documents: [] }, { documents: [doc, doc] }, { documents: [{ ...doc, path: 'b.md' }, doc] },
      { documents: [{ ...doc, blob: reference('a', 1048577) }] }, { documents: [{ ...doc, path: '../x.md' }] },
      { documents: Array.from({ length: 129 }, (_, i) => ({ ...doc, path: String(i).padStart(3, '0') + '.md' })) },
      { commit: null }, { commit: 'abc' }, { by: null }, { from: null }, { detail: 'extra' },
      { ...failure, documents: [doc] }, { ...failure, detail: null }, { ...failure, from: null }, { ...failure, cause: 'unresolved' },
    ]) assert.ok(!relatedContextV1.safeParse({ ...ready, ...change }).success);
  });

  it('requires ordered preparation and the latest completed namer of the current attempt', () => {
    const named = () => prepared().worker(31, label);
    for (const history of [
      started().worker(31, label), started().add('related.failed', { reason: 'bad' }),
      started().add('related.context', { ...ready, position: 2 }), started().add('related.context', { ...ready, repository: 'docs/other' }),
      prepared().add('related.context', ready), prepared().finish('related'), prepared().finish('related', 'degraded'),
      answer(prepared()), answer(prepared().worker(31, 'triage triage:SCAN')), answer(prepared().add('worker.launched', launch(worker(31), label))),
      answer(prepared().worker(31, label, { outcome: 'failed' })), answer(named().worker(32, label)), answer(named().start('related', 2)),
      answer(named(), 'C1D2'), answer(named(), 'C1D1', 'github.com/acme/api'), answer(named()).finish('related'),
      named().add('related.named', { workerId: worker(31), entries: [], note: '' }),
      started().add('related.context', failure).worker(31, label).add('related.named', { workerId: worker(31), entries: [], note: '' }, 2),
    ]) assert.throws(() => history.fold(), InvalidHistoryError);
    assert.ok(answer(named()).review().related!.named);
    const resumed = started().finish('related', 'blocked', 1, { code: 'worker-failed', detail: 'retry', action: 'retry' }).start('related', 2);
    assert.ok(answer(resumed.add('related.context', ready).worker(31, label)).review().related!.named);
  });
});
