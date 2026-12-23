import type { IncomingMessage, ServerResponse } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { context, SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import {
  InMemorySpanExporter,
  type ReadableSpan,
  SimpleSpanProcessor,
  TracerProvider,
} from '@opentelemetry/sdk-trace';
import { Client } from 'pg';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { CLOCK } from '../../src/common/clock';
import { FixedClock } from '../../src/common/clock/fixed-clock';
import { configureApp } from '../../src/configure-app';
import { rememberServerSpan } from '../../src/observability/tracing/server-span';
import { AppointmentsRepository } from '../../src/modules/appointments/appointments.repository';
import type { AppointmentResponse } from '../../src/modules/appointments/dto/appointment.response';
import { insertAppointment } from '../db/fixtures';
import { BOOKING_IDS as B, insertBookingReferenceData } from '../appointments/fixtures';
import { migrate, startPostgres, type TestDatabase } from '../support/db';

/** Friday 2027-01-01; the slot is Monday 2027-01-04 09:00 London (= UTC in January). */
const NOW = new Date('2027-01-01T00:00:00Z');
const PATH = '/api/v1/appointments';
const ORIGIN = 'http://localhost:5173';
const BODY = {
  dealershipId: B.d1,
  serviceTypeId: B.oilService,
  customerId: B.customer,
  vehicleId: B.vehicle1,
  startTime: '2027-01-04T09:00:00Z',
};

type LogLine = Record<string, unknown>;

/**
 * Tracing inside the app (AC-23, spec §7 Observability, ADR-0005), with a real tracer provider but no SDK: Jest cannot run the ESM loader
 * that patches http / Express / Nest (`tracing.ts`), so a first middleware opens the server span the HTTP instrumentation would open,
 * binding the request and response to its context as that instrumentation does. The real loader is checked on the Compose stack (CI).
 */
describe('tracing (integration, AC-23, spec §7 Observability)', () => {
  const originalEnv = process.env;
  const clock = new FixedClock(NOW);
  const lines: LogLine[] = [];
  const exporter = new InMemorySpanExporter();
  const provider = new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter })] });
  const contextManager = new AsyncLocalStorageContextManager();
  let tracing = true;
  let db: TestDatabase | undefined;
  let pg: Client;
  let app: INestApplication;
  let url: string;

  const post = (body: object) =>
    request(url).post(PATH).set('Content-Type', 'application/json').send(body);
  const spans = async (): Promise<ReadableSpan[]> => {
    await provider.forceFlush();
    return exporter.getFinishedSpans();
  };
  const named = (all: ReadableSpan[], name: string) => all.filter((span) => span.name === name);
  const outcomeLine = () => lines.find((line) => line.event === 'booking.outcome');
  /** Span ids from the parent of `span` up to the root. */
  const ancestors = (span: ReadableSpan | undefined, all: ReadableSpan[]): string[] => {
    const ids: string[] = [];
    let parent = span?.parentSpanContext?.spanId;
    while (parent !== undefined) {
      ids.push(parent);
      parent = all.find((candidate) => candidate.spanContext().spanId === parent)?.parentSpanContext
        ?.spanId;
    }
    return ids;
  };

  /**
   * Stands in for `@opentelemetry/instrumentation-http` (one active server span per request, recorded by its `requestHook`, ended when the
   * response finishes) and for `instrumentation-express`, which runs every later `app.use` layer inside its own active span.
   */
  function serverSpan(req: IncomingMessage, res: ServerResponse, next: () => void): void {
    if (!tracing) {
      next();
      return;
    }
    trace.getTracer('test-http').startActiveSpan('POST', { kind: SpanKind.SERVER }, (span) => {
      context.bind(context.active(), req);
      context.bind(context.active(), res);
      rememberServerSpan(req, span);
      res.once('finish', () => {
        span.end();
      });
      trace.getTracer('test-express').startActiveSpan('middleware - stand-in', (layer) => {
        next();
        layer.end();
      });
    });
  }

  beforeAll(async () => {
    context.setGlobalContextManager(contextManager.enable());
    trace.setGlobalTracerProvider(provider);

    const started = await startPostgres();
    db = started;
    migrate(started.url);
    pg = new Client({ connectionString: started.url });
    await pg.connect();
    await insertBookingReferenceData(pg);

    process.env = { ...originalEnv, DATABASE_URL: started.url, CORS_ORIGINS: ORIGIN };
    const moduleRef = await Test.createTestingModule({
      imports: [
        AppModule.forRoot({
          ignoreEnvFile: true,
          logDestination: {
            write: (line: string) => {
              lines.push(JSON.parse(line) as LogLine);
            },
          },
        }),
      ],
    })
      .overrideProvider(CLOCK)
      .useValue(clock)
      .compile();
    app = moduleRef.createNestApplication();
    app.use(serverSpan);
    configureApp(app);
    await app.listen(0);
    url = await app.getUrl();
  }, 120_000);

  afterAll(async () => {
    await app.close();
    await pg.end();
    await db?.stop();
    process.env = originalEnv;
    trace.disable();
    context.disable();
  });

  beforeEach(async () => {
    await pg.query('DELETE FROM appointment');
    clock.set(NOW);
    jest.restoreAllMocks();
    tracing = true;
    lines.length = 0;
    exporter.reset();
  });

  it('AC-23 every log line of a traced booking carries the traceId and spanId of the server span, next to its requestId', async () => {
    const response = await post(BODY);
    expect(response.status).toBe(201);

    const [server] = named(await spans(), 'POST');
    const { traceId, spanId } = server?.spanContext() ?? {};
    const requestLines = lines.filter(
      (line) => line.requestId === response.headers['x-request-id'],
    );
    expect(requestLines.length).toBeGreaterThanOrEqual(2); // the booking.outcome line and pino-http's "request completed"
    for (const line of requestLines) {
      expect(line).toMatchObject({ traceId, spanId });
    }
    expect(outcomeLine()).toMatchObject({ outcome: 'confirmed', traceId });
  });

  it('spec §7 the response hands the trace back (traceresponse), and the server span is tagged with request.id', async () => {
    const response = await post(BODY).set('X-Request-Id', 'trace-req-1');

    const [server] = named(await spans(), 'POST');
    const { traceId, spanId } = server?.spanContext() ?? {};
    expect(response.headers.traceresponse).toBe(`00-${String(traceId)}-${String(spanId)}-01`);
    expect(server?.attributes['request.id']).toBe('trace-req-1');
  });

  it('spec §7 a confirmed booking records one booking.allocate span under the server span: attempt 1, confirmed, the bay and technician', async () => {
    const response = await post(BODY);
    const { serviceBay, technician } = response.body as AppointmentResponse;

    const all = await spans();
    const [server] = named(all, 'POST');
    const allocate = named(all, 'booking.allocate');
    expect(allocate).toHaveLength(1);
    expect(allocate[0]?.attributes).toEqual({
      attempt: 1,
      outcome: 'confirmed',
      'bay.id': serviceBay.id,
      'technician.id': technician.id,
    });
    expect(allocate[0]?.spanContext().traceId).toBe(server?.spanContext().traceId);
    expect(ancestors(allocate[0], all)).toContain(server?.spanContext().spanId);
  });

  it('spec §7 FR-3 an exclusion violation retried once records two booking.allocate spans: overlap, then confirmed', async () => {
    const repository = app.get(AppointmentsRepository);
    const insert = repository.insertAppointment.bind(repository);
    jest.spyOn(repository, 'insertAppointment').mockImplementationOnce(async (tx, appointment) => {
      // A concurrent booking commits BAY-1 between our selection and our insert.
      await insertAppointment(pg, {
        serviceBayId: B.d1Bay1,
        technicianId: B.d1Tech2,
        vehicleId: B.vehicle2,
      });
      return insert(tx, appointment);
    });

    expect((await post(BODY)).status).toBe(201);

    const allocate = named(await spans(), 'booking.allocate');
    expect(allocate.map((span) => [span.attributes.attempt, span.attributes.outcome])).toEqual([
      [1, 'overlap'],
      [2, 'confirmed'],
    ]);
    expect(allocate[0]?.attributes['bay.id']).toBe(B.d1Bay1);
    expect(allocate.map((span) => span.status.code)).toEqual([
      SpanStatusCode.UNSET,
      SpanStatusCode.UNSET,
    ]);
  });

  it('spec §7 a 409 NO_BAY_AVAILABLE: booking.allocate has outcome NO_BAY_AVAILABLE and status ERROR', async () => {
    for (const [bay, technician, vehicle] of [
      [B.d1Bay1, B.d1Tech1, B.vehicle2],
      [B.d1Bay2, B.d1Tech2, B.vehicle4],
      [B.d1Bay3, B.d1TechUnqualified, B.vehicle3],
    ] as const) {
      await insertAppointment(pg, {
        serviceBayId: bay,
        technicianId: technician,
        vehicleId: vehicle,
      });
    }

    expect((await post(BODY)).status).toBe(409);

    const [allocate] = named(await spans(), 'booking.allocate');
    expect(allocate?.attributes).toEqual({ attempt: 1, outcome: 'NO_BAY_AVAILABLE' });
    expect(allocate?.status.code).toBe(SpanStatusCode.ERROR);
  });

  it('AC-23 with no active span (tracing disabled): log lines have no traceId and the response no traceresponse', async () => {
    tracing = false;

    const response = await post(BODY);

    expect(response.status).toBe(201);
    expect(response.headers.traceresponse).toBeUndefined();
    expect(lines.filter((line) => 'traceId' in line || 'spanId' in line)).toEqual([]);
    expect(outcomeLine()).toMatchObject({ outcome: 'confirmed' });
  });

  it('spec §7 CORS: a browser may send traceparent and read traceresponse', async () => {
    const preflight = await request(url)
      .options(PATH)
      .set('Origin', ORIGIN)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type,traceparent');
    const response = await post(BODY).set('Origin', ORIGIN);

    expect(preflight.headers['access-control-allow-headers']?.toLowerCase()).toMatch(/traceparent/);
    expect(response.headers['access-control-expose-headers']).toMatch(/traceresponse/);
  });
});
