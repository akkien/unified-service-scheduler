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

type LogLine = Record<string, unknown>;

describe('booking.outcome log (e2e, AC-28)', () => {
  const originalEnv = process.env;
  const clock = new FixedClock(NOW);
  const lines: LogLine[] = [];
  let db: TestDatabase | undefined;
  let pg: Client;
  let app: INestApplication;
  let url: string;

  const post = (body: object | string, key?: string) => {
    const req = request(url).post(PATH).set('Content-Type', 'application/json');
    return (key === undefined ? req : req.set('Idempotency-Key', key)).send(body);
  };
  const outcomeLines = () => lines.filter((line) => line.event === 'booking.outcome');

  /** The single outcome line of the last request, checked against the response's request id (AC-23). */
  function onlyOutcome(response: request.Response): LogLine {
    const found = outcomeLines();
    expect(found).toHaveLength(1);
    const line = found[0] ?? {};
    expect(line.requestId).toBe(response.headers['x-request-id']);
    expect(line.durationMs).toEqual(expect.any(Number));
    expect(line.durationMs as number).toBeGreaterThanOrEqual(0);
    expect(line.msg).toBe('Booking outcome');
    return line;
  }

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
    lines.length = 0;
  });

  it('AC-28 a confirmed booking logs one line: outcome confirmed, the ids, 1 attempt, duration and requestId', async () => {
    const response = await post(BODY);
    expect(response.status).toBe(201);

    expect(onlyOutcome(response)).toMatchObject({
      outcome: 'confirmed',
      dealershipId: B.d1,
      serviceTypeId: B.oilService,
      attempts: 1,
      level: 30,
    });
  });

  it('AC-28 a booking posted with another letter case (/api/v1/Appointments/, routed case-insensitively) logs one line too', async () => {
    const response = await request(url)
      .post('/api/v1/Appointments/')
      .set('Content-Type', 'application/json')
      .send(BODY);

    expect(response.status).toBe(201);
    expect(onlyOutcome(response)).toMatchObject({ outcome: 'confirmed', attempts: 1 });
  });

  it('AC-28 the line carries ids only: no body, no customer or vehicle data, no idempotency key', async () => {
    const response = await post(BODY, 'secret-client-key');

    const line = onlyOutcome(response);
    const text = JSON.stringify(line);
    for (const value of [B.customer, B.vehicle1, BODY.startTime, 'secret-client-key']) {
      expect(text).not.toContain(value);
    }
    expect(line).not.toHaveProperty('body');
    expect(line).not.toHaveProperty('req');
  });

  it('AC-28 an idempotent replay logs outcome replayed with 0 attempts', async () => {
    expect((await post(BODY, 'k-1')).status).toBe(201);
    lines.length = 0;

    const replay = await post(BODY, 'k-1');

    expect(replay.headers['idempotent-replayed']).toBe('true');
    expect(onlyOutcome(replay)).toMatchObject({ outcome: 'replayed', attempts: 0 });
  });

  it('AC-28 a 409 after allocation logs its code with 1 attempt', async () => {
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

    const response = await post(BODY);

    expect(response.status).toBe(409);
    expect(onlyOutcome(response)).toMatchObject({ outcome: 'NO_BAY_AVAILABLE', attempts: 1 });
  });

  it.each<[string, () => void, object, number, string]>([
    [
      '422 START_TIME_IN_PAST',
      () => {
        clock.set(new Date('2027-01-04T09:00:00Z'));
      },
      BODY,
      422,
      'START_TIME_IN_PAST',
    ],
    [
      '404 DEALERSHIP_NOT_FOUND',
      () => undefined,
      { ...BODY, dealershipId: B.unknown },
      404,
      'DEALERSHIP_NOT_FOUND',
    ],
  ])(
    'AC-28 a %s before allocation logs its code with 0 attempts',
    async (_, arrange, body, status, code) => {
      arrange();

      const response = await post(body);

      expect(response.status).toBe(status);
      expect(onlyOutcome(response)).toMatchObject({ outcome: code, attempts: 0 });
    },
  );

  it('AC-28 a 400 from validation logs VALIDATION_ERROR, keeping only the ids that are UUIDs', async () => {
    const response = await post({ ...BODY, serviceTypeId: 'not-a-uuid', startTime: 'tomorrow' });

    expect(response.status).toBe(400);
    const line = onlyOutcome(response);
    expect(line).toMatchObject({ outcome: 'VALIDATION_ERROR', dealershipId: B.d1, attempts: 0 });
    expect(line).not.toHaveProperty('serviceTypeId');
    expect(JSON.stringify(line)).not.toContain('not-a-uuid');
  });

  it('AC-28 AC-23 malformed JSON (rejected by the body parser) logs VALIDATION_ERROR with the same requestId as the response', async () => {
    const response = await post('{"dealershipId": ').set('X-Request-Id', 'malformed-1');

    expect(response.status).toBe(400);
    expect(response.headers['x-request-id']).toBe('malformed-1');
    expect((response.body as { requestId: string }).requestId).toBe('malformed-1');
    expect(onlyOutcome(response)).toMatchObject({ outcome: 'VALIDATION_ERROR', attempts: 0 });
  });

  it('AC-28 a retry after an exclusion violation logs 2 attempts (FR-3)', async () => {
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

    const response = await post(BODY);

    expect(response.status).toBe(201);
    expect((response.body as AppointmentResponse).serviceBay.code).toBe('BAY-2');
    expect(onlyOutcome(response)).toMatchObject({ outcome: 'confirmed', attempts: 2 });
  });

  it('AC-28 other routes log no booking outcome line', async () => {
    const booked = await post(BODY);
    const { id } = booked.body as AppointmentResponse;
    lines.length = 0;

    await request(url).get(`${PATH}/${id}`);
    await request(url).post(`${PATH}/${id}/cancel`);
    await request(url).get(
      `${PATH}?dealershipId=${B.d1}&from=2027-01-04T00:00:00Z&to=2027-01-05T00:00:00Z`,
    );

    expect(outcomeLines()).toEqual([]);
  });
});
