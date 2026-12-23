import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Client } from 'pg';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { CLOCK } from '../../src/common/clock';
import { FixedClock } from '../../src/common/clock/fixed-clock';
import { configureApp } from '../../src/configure-app';
import { AppointmentsRepository } from '../../src/modules/appointments/appointments.repository';
import type { AppointmentResponse } from '../../src/modules/appointments/dto/appointment.response';
import { insertAppointment } from '../db/fixtures';
import { BOOKING_IDS as B, insertBookingReferenceData } from '../appointments/fixtures';
import { migrate, startPostgres, type TestDatabase } from '../support/db';

/** Friday 2027-01-01; the slot is Monday 2027-01-04 09:00 London (= UTC in January). */
const NOW = new Date('2027-01-01T00:00:00Z');
const PATH = '/api/v1/appointments';
const BODY = {
  dealershipId: B.d1,
  serviceTypeId: B.oilService,
  customerId: B.customer,
  vehicleId: B.vehicle1,
  startTime: '2027-01-04T09:00:00Z',
};

type Samples = Map<string, number>;

/** Every sample line of the Prometheus text, keyed by `name{labels}` (labels as the client prints them). */
function parse(text: string): Samples {
  const samples: Samples = new Map();
  for (const line of text.split('\n')) {
    if (line === '' || line.startsWith('#')) continue;
    const space = line.lastIndexOf(' ');
    samples.set(line.slice(0, space), Number(line.slice(space + 1)));
  }
  return samples;
}

/** The series whose value changed between two scrapes, with the change, for one metric name. */
function changed(before: Samples, after: Samples, name: string): Record<string, number> {
  const result: Record<string, number> = {};
  for (const [series, value] of after) {
    if (series !== name && !series.startsWith(`${name}{`)) continue;
    const delta = value - (before.get(series) ?? 0);
    if (delta !== 0) result[series] = delta;
  }
  return result;
}

const outcome = (label: string) => `booking_requests_total{outcome="${label}"}`;

describe('/metrics (e2e, AC-24)', () => {
  const originalEnv = process.env;
  const clock = new FixedClock(NOW);
  let db: TestDatabase | undefined;
  let pg: Client;
  let app: INestApplication;
  let url: string;

  const scrape = async (): Promise<Samples> => parse((await request(url).get('/metrics')).text);
  const post = (body: object | string, key?: string) => {
    const req = request(url).post(PATH).set('Content-Type', 'application/json');
    return (key === undefined ? req : req.set('Idempotency-Key', key)).send(body);
  };

  /** Runs `act` between two scrapes and returns what changed for `name`. */
  async function delta(name: string, act: () => Promise<unknown>): Promise<Record<string, number>> {
    const before = await scrape();
    await act();
    return changed(before, await scrape(), name);
  }

  const fillAllBays = async () => {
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
  };

  beforeAll(async () => {
    const started = await startPostgres();
    db = started;
    migrate(started.url);
    pg = new Client({ connectionString: started.url });
    await pg.connect();
    await insertBookingReferenceData(pg);

    process.env = { ...originalEnv, DATABASE_URL: started.url };
    const moduleRef = await Test.createTestingModule({
      imports: [
        AppModule.forRoot({ ignoreEnvFile: true, logDestination: { write: () => undefined } }),
      ],
    })
      .overrideProvider(CLOCK)
      .useValue(clock)
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.listen(0);
    url = await app.getUrl();
  }, 120_000);

  afterAll(async () => {
    await app.close();
    await pg.end();
    await db?.stop();
    process.env = originalEnv;
  });

  beforeEach(async () => {
    await pg.query('DELETE FROM appointment');
    clock.set(NOW);
    jest.restoreAllMocks();
  });

  it('AC-24 FR-10 GET /metrics → 200 Prometheus text with Node default metrics and the four application metrics', async () => {
    const response = await request(url).get('/metrics');

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toMatch(/^text\/plain; version=0\.0\.4/);
    for (const name of [
      'process_cpu_seconds_total',
      'http_server_request_duration_seconds',
      'booking_requests_total',
      'booking_allocation_retries_total',
      'appointments_cancelled_total',
    ]) {
      expect(response.text).toContain(`# TYPE ${name} `);
    }
  });

  it('FR-10 /metrics is not versioned: /api/v1/metrics → 404', async () => {
    expect((await request(url).get('/api/v1/metrics')).status).toBe(404);
  });

  it('AC-24 a confirmed booking increments outcome="confirmed" by 1 and no other outcome', async () => {
    const found = await delta('booking_requests_total', async () => {
      expect((await post(BODY)).status).toBe(201);
    });

    expect(found).toEqual({ [outcome('confirmed')]: 1 });
  });

  it('AC-24 a booking posted with another letter case (/api/v1/APPOINTMENTS, routed case-insensitively) increments exactly one outcome', async () => {
    const found = await delta('booking_requests_total', async () => {
      const response = await request(url)
        .post('/api/v1/APPOINTMENTS')
        .set('Content-Type', 'application/json')
        .send(BODY);
      expect(response.status).toBe(201);
    });

    expect(found).toEqual({ [outcome('confirmed')]: 1 });
  });

  it('AC-24 an idempotent replay increments outcome="replayed" (same vocabulary as the AC-28 log)', async () => {
    expect((await post(BODY, 'metrics-1')).status).toBe(201);

    const found = await delta('booking_requests_total', async () => {
      expect((await post(BODY, 'metrics-1')).headers['idempotent-replayed']).toBe('true');
    });

    expect(found).toEqual({ [outcome('replayed')]: 1 });
  });

  it('AC-24 a 409 NO_BAY_AVAILABLE increments that code by 1', async () => {
    await fillAllBays();

    const found = await delta('booking_requests_total', async () => {
      expect((await post(BODY)).status).toBe(409);
    });

    expect(found).toEqual({ [outcome('NO_BAY_AVAILABLE')]: 1 });
  });

  it('AC-24 a 422 START_TIME_IN_PAST increments that code by 1', async () => {
    clock.set(new Date('2027-01-04T09:00:00Z'));

    const found = await delta('booking_requests_total', async () => {
      expect((await post(BODY)).status).toBe(422);
    });

    expect(found).toEqual({ [outcome('START_TIME_IN_PAST')]: 1 });
  });

  it('AC-24 malformed JSON (rejected by the body parser) increments VALIDATION_ERROR by 1 and is timed as route="unmatched"', async () => {
    const before = await scrape();

    expect((await post('{"dealershipId": ')).status).toBe(400);
    const after = await scrape();

    expect(changed(before, after, 'booking_requests_total')).toEqual({
      [outcome('VALIDATION_ERROR')]: 1,
    });
    expect(changed(before, after, 'http_server_request_duration_seconds_count')).toMatchObject({
      'http_server_request_duration_seconds_count{method="POST",route="unmatched",status="400"}': 1,
    });
  });

  it('AC-24 a DTO validation 400 (routed, then rejected by the pipe) increments VALIDATION_ERROR by 1 under the route template', async () => {
    const missingVehicle: Partial<typeof BODY> = { ...BODY };
    delete missingVehicle.vehicleId;
    const before = await scrape();

    expect((await post(missingVehicle)).status).toBe(400);
    const after = await scrape();

    expect(changed(before, after, 'booking_requests_total')).toEqual({
      [outcome('VALIDATION_ERROR')]: 1,
    });
    expect(changed(before, after, 'http_server_request_duration_seconds_count')).toMatchObject({
      'http_server_request_duration_seconds_count{method="POST",route="/api/v1/appointments",status="400"}': 1,
    });
  });

  it('AC-24 an exclusion violation retried once increments booking_allocation_retries_total by 1 (FR-3)', async () => {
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

    const found = await delta('booking_allocation_retries_total', async () => {
      expect((await post(BODY)).status).toBe(201);
    });

    expect(found).toEqual({ booking_allocation_retries_total: 1 });
  });

  it('AC-24 a booking without a conflict adds no retry', async () => {
    const found = await delta('booking_allocation_retries_total', async () => {
      expect((await post(BODY)).status).toBe(201);
    });

    expect(found).toEqual({});
  });

  it('AC-24 a cancel increments appointments_cancelled_total by 1; a second cancel (409) does not', async () => {
    const { id } = (await post(BODY)).body as AppointmentResponse;

    const first = await delta('appointments_cancelled_total', async () => {
      expect((await request(url).post(`${PATH}/${id}/cancel`)).status).toBe(200);
    });
    const second = await delta('appointments_cancelled_total', async () => {
      expect((await request(url).post(`${PATH}/${id}/cancel`)).status).toBe(409);
    });

    expect(first).toEqual({ appointments_cancelled_total: 1 });
    expect(second).toEqual({});
  });

  it('AC-24 a request is observed under its route template, method and status, not the raw path', async () => {
    const { id } = (await post(BODY)).body as AppointmentResponse;

    const found = await delta('http_server_request_duration_seconds_count', async () => {
      expect((await request(url).get(`${PATH}/${id}`)).status).toBe(200);
    });

    expect(found).toMatchObject({
      'http_server_request_duration_seconds_count{method="GET",route="/api/v1/appointments/:id",status="200"}': 1,
    });
    expect(JSON.stringify(found)).not.toContain(id);
  });

  it('AC-24 an unknown path is observed as route="unmatched", status="404"', async () => {
    const found = await delta('http_server_request_duration_seconds_count', async () => {
      expect((await request(url).get('/no-such-path/12345')).status).toBe(404);
    });

    expect(found).toMatchObject({
      'http_server_request_duration_seconds_count{method="GET",route="unmatched",status="404"}': 1,
    });
    expect(JSON.stringify(found)).not.toContain('no-such-path');
  });

  it('AC-24 health probes and the scrape itself are observed too (every request, no exceptions)', async () => {
    const found = await delta('http_server_request_duration_seconds_count', async () => {
      await request(url).get('/health/live');
    });

    expect(found).toMatchObject({
      'http_server_request_duration_seconds_count{method="GET",route="/health/live",status="200"}': 1,
      'http_server_request_duration_seconds_count{method="GET",route="/metrics",status="200"}': 1,
    });
  });
});
