import { context, SpanStatusCode, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider,
} from '@opentelemetry/sdk-trace';
import { type AttemptStep, inAllocateSpan } from './allocate-span';
import type { AppointmentView } from './appointment-view';
import { NoBayAvailableError } from './domain/errors';

const BAY = { id: 'bay-1', code: 'BAY-1', name: 'Bay 1' };
const TECH = { id: 'tech-1', code: 'TECH-1', name: 'Tech 1' };

/** A finished attempt; the span reads only the assigned bay and technician of the appointment. */
const done = (replayed: boolean): Promise<AttemptStep> =>
  Promise.resolve({
    kind: 'done',
    result: { appointment: { serviceBay: BAY, technician: TECH } as AppointmentView, replayed },
  });

describe('booking.allocate span (spec §7 Observability, system-design §5)', () => {
  const exporter = new InMemorySpanExporter();
  const contextManager = new AsyncLocalStorageContextManager();
  // sdk-trace 3: the processor takes `{ exporter }` and exports asynchronously, so tests flush before reading.
  const provider = new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter })] });

  beforeAll(() => {
    context.setGlobalContextManager(contextManager.enable());
    trace.setGlobalTracerProvider(provider);
  });

  afterAll(() => {
    trace.disable();
    context.disable();
  });

  beforeEach(() => {
    exporter.reset();
  });

  /** The single finished span, after flushing the asynchronous export. */
  const only = async () => {
    await provider.forceFlush();
    const spans = exporter.getFinishedSpans();
    expect(spans.map((span) => span.name)).toEqual(['booking.allocate']);
    return spans[0];
  };

  it('spec §7 a confirmed attempt: attempt, outcome confirmed, bay.id and technician.id; status unset', async () => {
    await inAllocateSpan(1, () => done(false));

    expect((await only())?.attributes).toEqual({
      attempt: 1,
      outcome: 'confirmed',
      'bay.id': 'bay-1',
      'technician.id': 'tech-1',
    });
    expect((await only())?.status.code).toBe(SpanStatusCode.UNSET);
  });

  it('spec §7 FR-7 a twin replayed inside the transaction: outcome replayed', async () => {
    await inAllocateSpan(1, () => done(true));

    expect((await only())?.attributes.outcome).toBe('replayed');
  });

  it('spec §7 FR-3 an exclusion violation to retry: outcome overlap with the resources that lost; status unset', async () => {
    await inAllocateSpan(2, () =>
      Promise.resolve({
        kind: 'retry' as const,
        pending: { attempt: 2, previous: { bay: BAY, technician: TECH }, dbMessage: 'x' },
      }),
    );

    expect((await only())?.attributes).toEqual({
      attempt: 2,
      outcome: 'overlap',
      'bay.id': 'bay-1',
      'technician.id': 'tech-1',
    });
    expect((await only())?.status.code).toBe(SpanStatusCode.UNSET);
  });

  it('spec §7 a domain error: outcome is its code, status ERROR, the error is rethrown', async () => {
    await expect(
      inAllocateSpan(1, () => Promise.reject(new NoBayAvailableError())),
    ).rejects.toBeInstanceOf(NoBayAvailableError);

    expect((await only())?.attributes).toEqual({ attempt: 1, outcome: 'NO_BAY_AVAILABLE' });
    expect((await only())?.status.code).toBe(SpanStatusCode.ERROR);
  });

  it('spec §7 an unexpected error: outcome INTERNAL_ERROR, status ERROR, no message recorded (may hold SQL)', async () => {
    await expect(
      inAllocateSpan(1, () => Promise.reject(new Error('SELECT secret'))),
    ).rejects.toThrow('SELECT secret');

    expect((await only())?.attributes).toEqual({ attempt: 1, outcome: 'INTERNAL_ERROR' });
    expect((await only())?.status).toEqual({ code: SpanStatusCode.ERROR });
    expect(JSON.stringify((await only())?.events)).not.toContain('secret');
  });

  it('spec §7 work inside the span (Prisma / pg queries) runs with the span active, so their spans nest under it', async () => {
    let parent: string | undefined;

    await inAllocateSpan(1, () => {
      parent = trace.getActiveSpan()?.spanContext().spanId;
      return done(false);
    });

    expect(parent).toBe((await only())?.spanContext().spanId);
  });
});
