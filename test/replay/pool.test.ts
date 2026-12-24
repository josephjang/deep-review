import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { setImmediate as turn } from 'node:timers/promises';
import { runPool } from '../../src/replay/pool.ts';

/** A pool over `items` whose items each end when the test says so, with the items it took, in order. */
function heldPool(items: readonly number[], concurrency: number) {
  const taken: number[] = [];
  const held = new Map<number, PromiseWithResolvers<void>>();
  let settled = false;
  const pool = runPool(items, concurrency, (item) => {
    taken.push(item);
    const ending = Promise.withResolvers<void>();
    held.set(item, ending);
    return ending.promise;
  });
  const outcome = pool.then(() => null, (error: unknown) => error).finally(() => {
    settled = true;
  });
  return {
    taken,
    outcome,
    settled: () => settled,
    end: async (item: number): Promise<void> => {
      held.get(item)!.resolve();
      await turn();
    },
    fail: async (item: number, error: Error): Promise<void> => {
      held.get(item)!.reject(error);
      await turn();
    },
  };
}

describe('runPool', () => {
  it('takes each item once, in order, with at most the concurrency at a time', async () => {
    const pool = heldPool([1, 2, 3, 4], 2);
    assert.deepEqual(pool.taken, [1, 2]);
    await pool.end(2);
    assert.deepEqual(pool.taken, [1, 2, 3], 'an item that ends makes room for one other');
    await pool.end(1);
    await pool.end(3);
    assert.deepEqual([pool.taken, pool.settled()], [[1, 2, 3, 4], false]);
    await pool.end(4);
    assert.equal(await pool.outcome, null);
  });

  it('takes no other item after a throw, and rejects with the first error once the items in flight have ended', async () => {
    const pool = heldPool([1, 2, 3, 4, 5], 3);
    const first = new Error('first');
    await pool.fail(2, first);
    assert.equal(pool.settled(), false, 'items 1 and 3 are in flight');
    await pool.fail(1, new Error('second'));
    assert.equal(pool.settled(), false, 'item 3 is in flight');
    await pool.end(3);
    assert.equal(pool.settled(), true);
    assert.equal(await pool.outcome, first);
    assert.deepEqual(pool.taken, [1, 2, 3]);
  });

  it('ends with no item to take, and takes all at once when the concurrency is above their number', async () => {
    assert.equal(await heldPool([], 2).outcome, null);
    const pool = heldPool([1, 2], 8);
    assert.deepEqual(pool.taken, [1, 2]);
    await pool.end(1);
    await pool.end(2);
    assert.equal(await pool.outcome, null);
  });
});
