import type { IncomingMessage, ServerResponse } from 'node:http';
import { ROOT_CONTEXT, trace } from '@opentelemetry/api';
import { assignRequestId } from '../logger/logger.module';
import { serverSpanOf } from './server-span';
import { TRACE_RESPONSE_HEADER, traceResponseHeader } from './trace-context';

/**
 * Links a request to its trace (spec AC-23, §7 Observability, ADR-0005). Registered with `app.use` first:
 * - sets `req.id` with the same function pino-http uses (pino-http keeps an existing id), so every component reads one `requestId`;
 * - tags the HTTP server span with `request.id`, so Jaeger finds the trace from an `X-Request-Id` or a problem body;
 * - hands that span back in the `traceresponse` header (W3C Trace Context Level 2).
 * The server span comes from the HTTP instrumentation's `requestHook` (`server-span.ts`): the span active here is the Express layer span.
 * With tracing off, or on a path the instrumentation ignores (`/health/*`, `/metrics`), there is no server span: only `req.id` is set.
 */
export function traceCorrelationMiddleware(
  req: IncomingMessage & { id?: unknown },
  res: ServerResponse,
  next: () => void,
): void {
  if (typeof req.id !== 'string') req.id = assignRequestId(req, res);
  const server = serverSpanOf(req);
  const header = server && traceResponseHeader(trace.setSpan(ROOT_CONTEXT, server));
  if (server !== undefined && header !== undefined) {
    res.setHeader(TRACE_RESPONSE_HEADER, header);
    server.setAttribute('request.id', req.id);
  }
  next();
}
