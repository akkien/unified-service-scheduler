import type { IncomingMessage, ServerResponse } from 'node:http';
import { context, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider,
} from '@opentelemetry/sdk-trace';
import { rememberServerSpan } from './server-span';
import { traceCorrelationMiddleware } from './trace-correlation.middleware';

type Req = IncomingMessage & { id?: unknown };

function fakeExchange(headers: Record<string, string> = {}) {
  const set = new Map<string, unknown>();
  const req = { headers } as unknown as Req;
  const res = {
    setHeader: (name: string, value: unknown) => set.set(name.toLowerCase(), value),
  } as unknown as ServerResponse;
  return { req, res, set };
}

describe('traceCorrelationMiddleware (AC-23, spec §7 Observability)', () => {
  const exporter = new InMemorySpanExporter();
  const provider = new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter })] });

  beforeAll(() => {
    context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
    trace.setGlobalTracerProvider(provider);
  });

  afterAll(() => {
    trace.disable();
    context.disable();
  });

  beforeEach(() => {
    exporter.reset();
  });

  it('spec §7 tags the HTTP server span, not the Express layer span active around the middleware, and returns its traceresponse', async () => {
    const { req, res, set } = fakeExchange({ 'x-request-id': 'req-1' });
    const next = jest.fn();
    const tracer = trace.getTracer('test');

    tracer.startActiveSpan('POST', (server) => {
      rememberServerSpan(req, server); // what the HTTP instrumentation's requestHook does (tracing.ts)
      // instrumentation-express runs each `app.use` layer inside its own active span
      tracer.startActiveSpan('middleware - traceCorrelationMiddleware', (layer) => {
        traceCorrelationMiddleware(req, res, next);
        layer.end();
      });
      server.end();
    });
    await provider.forceFlush();

    const spans = exporter.getFinishedSpans();
    const server = spans.find((span) => span.name === 'POST');
    const layer = spans.find((span) => span.name.startsWith('middleware'));
    const { traceId, spanId } = server?.spanContext() ?? {};
    expect(set.get('traceresponse')).toBe(`00-${String(traceId)}-${String(spanId)}-01`);
    expect(server?.attributes['request.id']).toBe('req-1');
    expect(layer?.attributes).not.toHaveProperty('request.id');
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('spec §7 an active span that is not a recorded server span gets nothing (no traceresponse, no tag)', async () => {
    const { req, res, set } = fakeExchange({ 'x-request-id': 'req-3' });

    trace.getTracer('test').startActiveSpan('other', (span) => {
      traceCorrelationMiddleware(req, res, jest.fn());
      span.end();
    });
    await provider.forceFlush();

    expect(set.has('traceresponse')).toBe(false);
    expect(exporter.getFinishedSpans()[0]?.attributes).not.toHaveProperty('request.id');
  });

  it('AC-23 sets req.id (and X-Request-Id) once, with the same rule pino-http uses, so log, header and span share it', () => {
    const { req, res, set } = fakeExchange({ 'x-request-id': 'req-2' });

    traceCorrelationMiddleware(req, res, jest.fn());

    expect(req.id).toBe('req-2');
    expect(set.get('x-request-id')).toBe('req-2');
  });

  it('AC-23 keeps an id already set by an earlier middleware', () => {
    const { req, res, set } = fakeExchange({ 'x-request-id': 'other' });
    req.id = 'already';

    traceCorrelationMiddleware(req, res, jest.fn());

    expect(req.id).toBe('already');
    expect(set.has('x-request-id')).toBe(false);
  });

  it('spec §7 no active span (tracing disabled, or an ignored path like /health): no traceresponse header', () => {
    const { req, res, set } = fakeExchange();

    traceCorrelationMiddleware(req, res, jest.fn());

    expect(set.has('traceresponse')).toBe(false);
  });
});
