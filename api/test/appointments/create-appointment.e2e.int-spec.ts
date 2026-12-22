import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Client } from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../../src/app.module';
import { CLOCK } from '../../src/common/clock';
import { FixedClock } from '../../src/common/clock/fixed-clock';
import { configureApp } from '../../src/configure-app';
import type { AppointmentResponse } from '../../src/modules/appointments/dto/appointment.response';
import { insertAppointment, type AppointmentRow } from '../db/fixtures';
import { migrate, startPostgres, type TestDatabase } from '../support/db';
import { BOOKING_IDS as B, insertBookingReferenceData } from './fixtures';

/** Friday 2027-01-01; Monday 2027-01-04 is the booking day (London = UTC in January). */
const NOW = new Date('2027-01-01T00:00:00Z');
const PATH = '/api/v1/appointments';

const body = (overrides: Record<string, unknown> = {}) => ({
  dealershipId: B.d1,
  serviceTypeId: B.oilService,
  customerId: B.customer,
  vehicleId: B.vehicle1,
  startTime: '2027-01-04T09:00:00Z',
  ...overrides,
});
const slot = (from: string, to: string) => ({
  startAt: `2027-01-04T${from}:00Z`,
  endAt: `2027-01-04T${to}:00Z`,
});

interface Problem {
  type: string;
  title: string;
  status: number;
  code: string;
  detail: string;
  requestId: string;
  errors?: { field: string; messages: string[] }[];
}

describe('POST /api/v1/appointments (e2e, FR-1)', () => {
  const originalEnv = process.env;
  const clock = new FixedClock(NOW);
  let db: TestDatabase | undefined;
  let pg: Client;
  let app: INestApplication<App>;

  const post = (payload: unknown) =>
    request(app.getHttpServer())
      .post(PATH)
      .send(payload as object);
  const block = (overrides: Partial<AppointmentRow>) =>
    insertAppointment(pg, { vehicleId: B.vehicle2, ...overrides });

  /** Asserts a problem+json response with the status and code (FR-9); `payload` is a body or a prepared request. */
  async function expectProblem(payload: unknown, status: number, code: string): Promise<Problem> {
    const response = await (payload instanceof request.Test ? payload : post(payload));
    expect(response.status).toBe(status);
    expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
    const problem = response.body as Problem;
    expect(problem).toMatchObject({ status, code, type: 'about:blank' });
    expect(problem.requestId).toEqual(expect.any(String));
    expect(JSON.stringify(problem)).not.toMatch(/stack|SELECT|INSERT|prisma/i);
    return problem;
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
        AppModule.forRoot({ ignoreEnvFile: true, logDestination: { write: () => undefined } }),
      ],
    })
      .overrideProvider(CLOCK)
      .useValue(clock)
      .compile();
    app = moduleRef.createNestApplication<INestApplication<App>>();
    configureApp(app);
    await app.init();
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
  });

  it('AC-01 201 with the appointment body, Location header and a persisted row', async () => {
    const response = await post(body());

    expect(response.status).toBe(201);
    const appointment = response.body as AppointmentResponse;
    expect(appointment).toEqual({
      id: expect.any(String) as string,
      status: 'CONFIRMED',
      dealershipId: B.d1,
      customerId: B.customer,
      vehicleId: B.vehicle1,
      serviceTypeId: B.oilService,
      serviceBay: { id: B.d1Bay1, code: 'BAY-1', name: 'Bay 1' },
      technician: { id: B.d1Tech1, code: 'TECH-1', name: 'Tech 1' },
      startTime: '2027-01-04T09:00:00.000Z',
      endTime: '2027-01-04T10:00:00.000Z',
      timeZone: 'Europe/London',
      createdAt: expect.any(String) as string,
      cancelledAt: null,
    });
    expect(response.headers.location).toBe(`${PATH}/${appointment.id}`);
    const rows = await pg.query('SELECT 1 FROM appointment WHERE id = $1', [appointment.id]);
    expect(rows.rowCount).toBe(1);
  });

  it('AC-02 the qualified technician is assigned, never the free unqualified TECH-0 with a lower code', async () => {
    const response = await post(body());

    expect((response.body as AppointmentResponse).technician.code).toBe('TECH-1');
  });

  it('AC-02 the only free technician is unqualified → 409 NO_QUALIFIED_TECHNICIAN_AVAILABLE', async () => {
    await block({ serviceBayId: B.d1Bay1, technicianId: B.d1Tech1, ...slot('09:00', '10:00') });
    await block({
      vehicleId: B.vehicle4,
      serviceBayId: B.d1Bay2,
      technicianId: B.d1Tech2,
      ...slot('09:00', '10:00'),
    });

    await expectProblem(body(), 409, 'NO_QUALIFIED_TECHNICIAN_AVAILABLE');
  });

  it('AC-03 a bay busy 09:30–10:30 is not assigned to 09:00–10:00', async () => {
    await block({
      serviceBayId: B.d1Bay1,
      technicianId: B.d1TechUnqualified,
      ...slot('09:30', '10:30'),
    });

    const response = await post(body());

    expect(response.status).toBe(201);
    expect((response.body as AppointmentResponse).serviceBay.code).toBe('BAY-2');
  });

  it('AC-04 10:00–11:00 right after a 09:00–10:00 booking on the same bay and technician → 201', async () => {
    await block({ serviceBayId: B.d1Bay1, technicianId: B.d1Tech1, ...slot('09:00', '10:00') });

    const response = await post(body({ startTime: '2027-01-04T10:00:00Z' }));

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      serviceBay: { code: 'BAY-1' },
      technician: { code: 'TECH-1' },
    });
  });

  it('AC-05 every bay busy → 409 NO_BAY_AVAILABLE', async () => {
    await block({
      serviceBayId: B.d1Bay1,
      technicianId: B.d1TechUnqualified,
      ...slot('08:30', '09:30'),
    });
    await block({
      serviceBayId: B.d1Bay2,
      technicianId: B.d1TechUnqualified,
      ...slot('09:30', '10:30'),
    });
    await block({
      vehicleId: B.vehicle4,
      serviceBayId: B.d1Bay3,
      technicianId: B.d1Tech2,
      ...slot('09:00', '10:00'),
    });

    await expectProblem(body(), 409, 'NO_BAY_AVAILABLE');
  });

  it('AC-06 a bay free but every qualified technician busy → 409 NO_QUALIFIED_TECHNICIAN_AVAILABLE', async () => {
    await block({ serviceBayId: B.d1Bay1, technicianId: B.d1Tech1, ...slot('09:00', '10:00') });
    await block({
      vehicleId: B.vehicle4,
      serviceBayId: B.d1Bay2,
      technicianId: B.d1Tech2,
      ...slot('09:00', '10:00'),
    });

    await expectProblem(body(), 409, 'NO_QUALIFIED_TECHNICIAN_AVAILABLE');
  });

  it('AC-07 D1 busy while D2 is free → 409, nothing is booked at D2 or anywhere else', async () => {
    await block({ serviceBayId: B.d1Bay1, technicianId: B.d1Tech1, ...slot('09:00', '10:00') });
    await block({
      vehicleId: B.vehicle4,
      serviceBayId: B.d1Bay2,
      technicianId: B.d1Tech2,
      ...slot('09:00', '10:00'),
    });

    await expectProblem(body(), 409, 'NO_QUALIFIED_TECHNICIAN_AVAILABLE');
    const rows = await pg.query<{ count: string }>(
      'SELECT count(*) FROM appointment WHERE dealership_id = $1 OR vehicle_id = $2',
      [B.d2, B.vehicle1],
    );
    expect(rows.rows[0]?.count).toBe('0');
  });

  it('AC-08 a service nobody at D1 is qualified for → 422 SERVICE_NOT_SUPPORTED_AT_DEALERSHIP', async () => {
    await expectProblem(
      body({ serviceTypeId: B.brakesService }),
      422,
      'SERVICE_NOT_SUPPORTED_AT_DEALERSHIP',
    );
  });

  it('AC-09 the vehicle already booked at another dealership → 409 VEHICLE_ALREADY_BOOKED', async () => {
    await block({
      dealershipId: B.d2,
      vehicleId: B.vehicle1,
      serviceBayId: B.d2Bay1,
      technicianId: B.d2Tech1,
      ...slot('09:00', '10:00'),
    });

    await expectProblem(body({ startTime: '2027-01-04T09:30:00Z' }), 409, 'VEHICLE_ALREADY_BOOKED');
  });

  it('AC-10 a CANCELLED appointment on the same bay, technician and vehicle does not block', async () => {
    await block({
      vehicleId: B.vehicle1,
      serviceBayId: B.d1Bay1,
      technicianId: B.d1Tech1,
      status: 'CANCELLED',
      ...slot('09:00', '10:00'),
    });

    const response = await post(body());

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      serviceBay: { code: 'BAY-1' },
      technician: { code: 'TECH-1' },
    });
  });

  describe('AC-12 opening hours in dealership local time', () => {
    it('AC-12 17:00–18:00 ends exactly at closing → 201', async () => {
      expect((await post(body({ startTime: '2027-01-04T17:00:00Z' }))).status).toBe(201);
    });

    it.each([
      ['17:30–18:30 ends after closing', '2027-01-04T17:30:00Z'],
      ['07:45 starts before opening', '2027-01-04T07:45:00Z'],
      ['Sunday is closed', '2027-01-03T10:00:00Z'],
    ])('AC-12 %s → 422 OUTSIDE_OPENING_HOURS', async (_name, startTime) => {
      await expectProblem(body({ startTime }), 422, 'OUTSIDE_OPENING_HOURS');
    });
  });

  describe('AC-13 time rules', () => {
    it('AC-13 startTime without an offset → 400 VALIDATION_ERROR naming startTime', async () => {
      const problem = await expectProblem(
        body({ startTime: '2027-01-04T09:00:00' }),
        400,
        'VALIDATION_ERROR',
      );

      expect(problem.errors?.map((error) => error.field)).toEqual(['startTime']);
    });

    it.each([
      ['in the past', '2026-12-07T09:00:00Z', 'START_TIME_IN_PAST'],
      ['more than 90 days ahead', '2027-04-05T09:00:00Z', 'START_TIME_TOO_FAR'],
      ['09:10, not on a 15-minute boundary', '2027-01-04T09:10:00Z', 'START_TIME_NOT_ALIGNED'],
      ['09:00:30, with seconds', '2027-01-04T09:00:30Z', 'START_TIME_NOT_ALIGNED'],
    ])('AC-13 a start %s → 422 %s', async (_name, startTime, code) => {
      await expectProblem(body({ startTime }), 422, code);
    });

    it('AC-13 a start 10 minutes from now → 422 START_TIME_TOO_SOON', async () => {
      clock.set(new Date('2027-01-04T08:50:00Z'));

      await expectProblem(body(), 422, 'START_TIME_TOO_SOON');
    });

    it('AC-13 11:00+02:00 for a London dealership is 09:00 London → 201 with startTime 09:00Z', async () => {
      const response = await post(body({ startTime: '2027-01-04T11:00:00+02:00' }));

      expect(response.status).toBe(201);
      expect(response.body).toMatchObject({
        startTime: '2027-01-04T09:00:00.000Z',
        endTime: '2027-01-04T10:00:00.000Z',
      });
    });
  });

  describe('AC-14 validation', () => {
    it('AC-14 missing field, non-UUID id, unparsable date and unknown property → 400 naming each field', async () => {
      const problem = await expectProblem(
        {
          dealershipId: 'not-a-uuid',
          customerId: B.customer,
          vehicleId: B.vehicle1,
          startTime: 'tomorrow morning',
          technicianId: B.d1Tech1,
        },
        400,
        'VALIDATION_ERROR',
      );

      expect(problem.errors?.map((error) => error.field).sort()).toEqual([
        'dealershipId',
        'serviceTypeId',
        'startTime',
        'technicianId',
      ]);
    });

    it.each([
      ['a JSON array', [body()]],
      ['an empty object', {}],
    ])('AC-14 %s as the body → 400 VALIDATION_ERROR', async (_name, payload) => {
      await expectProblem(payload, 400, 'VALIDATION_ERROR');
    });

    it('AC-14 malformed JSON → 400 VALIDATION_ERROR problem+json (framework error path of the filter)', async () => {
      const malformed = request(app.getHttpServer())
        .post(PATH)
        .set('Content-Type', 'application/json')
        .send('{"dealershipId": ');

      await expectProblem(malformed, 400, 'VALIDATION_ERROR');
    });

    it('AC-14 an unparsable startTime is reported together with the other field errors', async () => {
      const problem = await expectProblem(
        body({ dealershipId: 'x', startTime: '2027-01-04T09:30.5Z' }),
        400,
        'VALIDATION_ERROR',
      );

      expect(problem.errors?.map((error) => error.field).sort()).toEqual([
        'dealershipId',
        'startTime',
      ]);
    });
  });

  it.each([
    ['dealership', { dealershipId: B.unknown }, 'DEALERSHIP_NOT_FOUND'],
    ['service type', { serviceTypeId: B.unknown }, 'SERVICE_TYPE_NOT_FOUND'],
    ['customer', { customerId: B.unknown }, 'CUSTOMER_NOT_FOUND'],
    ['vehicle', { vehicleId: B.unknown }, 'VEHICLE_NOT_FOUND'],
  ])('AC-15 unknown %s → 404 %s', async (_name, overrides, code) => {
    await expectProblem(body(overrides), 404, code);
  });

  it('AC-16 a vehicle of another customer → 422 VEHICLE_NOT_OWNED_BY_CUSTOMER', async () => {
    await expectProblem(body({ vehicleId: B.vehicle3 }), 422, 'VEHICLE_NOT_OWNED_BY_CUSTOMER');
  });

  it('FR-9 the problem body echoes the X-Request-Id of the request', async () => {
    const response = await post(body({ dealershipId: B.unknown })).set(
      'X-Request-Id',
      'e2e-booking-1',
    );

    expect(response.headers['x-request-id']).toBe('e2e-booking-1');
    expect(response.body).toMatchObject({ requestId: 'e2e-booking-1' });
  });
});
