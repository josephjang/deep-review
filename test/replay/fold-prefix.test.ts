import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { foldRun } from '../../src/checkpoint/fold.ts';
import { ReplayRefusedError } from '../../src/replay/errors.ts';
import { foldPrefix, foldThroughDecisions } from '../../src/replay/fold-prefix.ts';
import { valuedPullRequest } from '../helpers/review-history.ts';

const { events } = valuedPullRequest((same) => same);

/** The events with the one at `index` in a version that no engine declares, written by another engine. */
const unreadableAt = (index: number): typeof events => events.map((event, at) => (at === index ? { ...event, version: 99, engine: '9.9.9-other' } : event));

describe('foldPrefix', () => {
  const cut = 5;

  it('folds the prefix alone, so an event after the cut that this engine cannot read refuses nothing', () => {
    const run = { runId: 'run-1', events: unreadableAt(cut) };
    assert.deepEqual(foldPrefix(run, run.events.slice(0, cut), 'before its cut'), foldRun(events.slice(0, cut)));
  });

  it('refuses the first event of the prefix that this engine cannot read, with the words for its place', () => {
    const run = { runId: 'run-1', events: unreadableAt(cut - 1) };
    const { kind, sequence } = events[cut - 1]!;
    assert.throws(() => foldPrefix(run, run.events.slice(0, cut), 'before its cut'), (error: unknown) => {
      assert.ok(error instanceof ReplayRefusedError, String(error));
      assert.equal(error.message, `Run run-1 holds ${kind}@99 at sequence ${String(sequence)}, written by engine 9.9.9-other, before its cut, which this engine cannot read`);
      return true;
    });
  });
});

describe('foldThroughDecisions', () => {
  const decided = events.findIndex((event) => event.kind === 'decisions.recorded');

  it('folds the run up to and with its decisions, so an event after them that this engine cannot read refuses nothing', () => {
    const state = foldThroughDecisions({ runId: 'run-1', events: unreadableAt(decided + 1) });
    assert.deepEqual(state, foldRun(events.slice(0, decided + 1)));
    assert.notEqual(state!.review!.decisions, null);
  });

  it('gives null for a run that recorded no decisions', () => {
    assert.equal(foldThroughDecisions({ runId: 'run-1', events: events.slice(0, decided) }), null);
  });

  it('refuses decisions that this engine cannot read, with the words for their place', () => {
    assert.throws(() => foldThroughDecisions({ runId: 'run-1', events: unreadableAt(decided) }), (error: unknown) => error instanceof ReplayRefusedError && /^Run run-1 holds decisions\.recorded@99 at sequence \d+, .*, before or at its decisions, which this engine cannot read$/.test(error.message));
  });
});
