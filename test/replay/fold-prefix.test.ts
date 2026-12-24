import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { foldRun } from '../../src/checkpoint/fold.ts';
import { ReplayRefusedError } from '../../src/replay/errors.ts';
import { foldPrefix } from '../../src/replay/fold-prefix.ts';
import { valuedPullRequest } from '../helpers/review-history.ts';

describe('foldPrefix', () => {
  const { events } = valuedPullRequest((same) => same);
  const cut = 5;
  /** The events with the one at `index` in a version that no engine declares, written by another engine. */
  const unreadableAt = (index: number): typeof events => events.map((event, at) => (at === index ? { ...event, version: 99, engine: '9.9.9-other' } : event));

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
