import {
  type Context,
  context,
  isSpanContextValid,
  type SpanContext,
  trace,
} from '@opentelemetry/api';

/** The valid span context active in `ctx`, or undefined when tracing is off (no SDK: the API's no-op tracer gives invalid ids). */
function activeSpanContext(ctx: Context): SpanContext | undefined {
  const spanContext = trace.getSpanContext(ctx);
  return spanContext !== undefined && isSpanContextValid(spanContext) ? spanContext : undefined;
}

/**
 * `traceId` / `spanId` for a log line written inside a traced request (spec AC-23, ADR-0005), camelCase like `requestId`; `{}` when tracing
 * is off, so log lines are unchanged. Used as the pino `mixin`.
 */
export function traceLogFields(ctx: Context = context.active()): {
  traceId?: string;
  spanId?: string;
} {
  const spanContext = activeSpanContext(ctx);
  return spanContext === undefined
    ? {}
    : { traceId: spanContext.traceId, spanId: spanContext.spanId };
}

/** Response header that hands the trace back to the caller (W3C Trace Context Level 2 `traceresponse`), so it can be opened in Jaeger. */
export const TRACE_RESPONSE_HEADER = 'traceresponse';

/** `00-<traceId>-<spanId>-<flags>` of the active span, or undefined when tracing is off. */
export function traceResponseHeader(ctx: Context = context.active()): string | undefined {
  const spanContext = activeSpanContext(ctx);
  if (spanContext === undefined) return undefined;
  const flags = spanContext.traceFlags.toString(16).padStart(2, '0');
  return `00-${spanContext.traceId}-${spanContext.spanId}-${flags}`;
}
