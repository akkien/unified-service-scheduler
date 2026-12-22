import { AsyncLocalStorage } from 'node:async_hooks';

/** Allocation attempts of the current booking request (spec AC-28); one store per request. */
const attempts = new AsyncLocalStorage<{ count: number }>();

/** Runs `fn` with a fresh attempt count; `read` returns the count so far (also after `fn` settles). */
export function runWithBookingAttempts<T>(fn: (read: () => number) => T): T {
  const store = { count: 0 };
  return attempts.run(store, () => fn(() => store.count));
}

/** Called by `BookingService` once per allocation transaction (ADR-0003); a no-op outside a booking request. */
export function recordBookingAttempt(): void {
  const store = attempts.getStore();
  if (store !== undefined) store.count += 1;
}
