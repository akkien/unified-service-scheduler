import type { IncomingMessage } from 'node:http';

/** Probes and scrapes arrive every few seconds; tracing them would bury bookings in Jaeger (logs silence probes the same way). */
const UNTRACED_PATH = /^\/(health\/|metrics(\/|\?|$))/;

/** `ignoreIncomingRequestHook` of the HTTP instrumentation (`tracing.ts`): `/health/*` and `/metrics` get no trace. */
export function isUntracedRequest(request: Pick<IncomingMessage, 'url'>): boolean {
  return UNTRACED_PATH.test(request.url ?? '');
}
