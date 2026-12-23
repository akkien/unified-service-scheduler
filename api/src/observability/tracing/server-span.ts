import type { IncomingMessage } from 'node:http';
import type { Span } from '@opentelemetry/api';

/**
 * The HTTP server span of each request, recorded by the HTTP instrumentation's `requestHook` (`tracing.ts`). Inside `app.use` middleware
 * the active span is the Express layer span (instrumentation-express wraps every layer), so code that must tag the server span or hand
 * back its id looks it up here instead of using `trace.getActiveSpan()`.
 */
const serverSpans = new WeakMap<IncomingMessage, Span>();

export function rememberServerSpan(req: IncomingMessage, span: Span): void {
  serverSpans.set(req, span);
}

export function serverSpanOf(req: IncomingMessage): Span | undefined {
  return serverSpans.get(req);
}
