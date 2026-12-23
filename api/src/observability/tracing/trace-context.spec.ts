import { ROOT_CONTEXT, type SpanContext, TraceFlags, trace } from '@opentelemetry/api';
import { traceLogFields, traceResponseHeader } from './trace-context';

const SPAN: SpanContext = {
  traceId: '4bf92f3577b34da6a3ce929d0e0e4736',
  spanId: '00f067aa0ba902b7',
  traceFlags: TraceFlags.SAMPLED,
};
const withSpan = (spanContext: SpanContext) => trace.setSpanContext(ROOT_CONTEXT, spanContext);

describe('traceLogFields (AC-23)', () => {
  it('AC-23 inside an active span: the traceId and spanId of that span', () => {
    expect(traceLogFields(withSpan(SPAN))).toEqual({
      traceId: SPAN.traceId,
      spanId: SPAN.spanId,
    });
  });

  it('AC-23 no active span (tracing disabled): no fields, so log lines stay as they are', () => {
    expect(traceLogFields(ROOT_CONTEXT)).toEqual({});
  });

  it('AC-23 an invalid span context (all-zero ids, e.g. a no-op tracer): no fields', () => {
    expect(
      traceLogFields(withSpan({ traceId: '0'.repeat(32), spanId: '0'.repeat(16), traceFlags: 0 })),
    ).toEqual({});
  });
});

describe('traceResponseHeader (spec §7, W3C Trace Context Level 2)', () => {
  it('spec §7 a sampled span gives 00-<traceId>-<spanId>-01', () => {
    expect(traceResponseHeader(withSpan(SPAN))).toBe(
      '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01',
    );
  });

  it('spec §7 an unsampled span gives flags 00', () => {
    expect(traceResponseHeader(withSpan({ ...SPAN, traceFlags: TraceFlags.NONE }))).toBe(
      '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-00',
    );
  });

  it('spec §7 no valid span (tracing disabled): no header', () => {
    expect(traceResponseHeader(ROOT_CONTEXT)).toBeUndefined();
  });
});
