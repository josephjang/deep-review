/**
 * Run `take` on each of `items`, in their order, with at most `concurrency`
 * at a time, which is 1 or more. After the first throw no other item is
 * taken, so a replay stops paying for workers once an error that is no
 * failure of a sample ends it, such as a preflight that fails. The items in
 * flight end first, so what they were paid for is written, and the pool
 * then rejects with that first error.
 */
export async function runPool<T>(items: readonly T[], concurrency: number, take: (item: T) => Promise<void>): Promise<void> {
  const queue = items.values();
  const errors: unknown[] = [];
  const worker = async (): Promise<void> => {
    while (errors.length === 0) {
      const next = queue.next();
      if (next.done === true) return;
      try {
        await take(next.value);
      } catch (error) {
        errors.push(error);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  if (errors.length > 0) throw errors[0];
}
