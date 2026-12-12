import { setTimeout } from 'node:timers/promises';

/** Wait for a background task to reach a test assertion. */
export async function eventually(assertion, { timeout = 1_000, interval = 10 } = {}) {
  const deadline = performance.now() + timeout;
  for (;;) {
    try {
      return assertion();
    } catch (error) {
      if (performance.now() >= deadline) throw error;
      await setTimeout(interval);
    }
  }
}
