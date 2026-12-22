import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Client } from 'pg';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { CLOCK } from '../../src/common/clock';
import { FixedClock } from '../../src/common/clock/fixed-clock';
import { configureApp } from '../../src/configure-app';
import type { AppointmentResponse } from '../../src/modules/appointments/dto/appointment.response';
import { insertAppointment } from '../db/fixtures';
import { migrate, startPostgres, type TestDatabase } from '../support/db';
import { BOOKING_IDS as B, insertBookingReferenceData } from './fixtures';

/** Friday 2027-01-01; the appointment is Monday 2027-01-04 09:00–10:00 UTC (London = UTC in January). */
const NOW = new Date('2027-01-01T00:00:00Z');
const START = new Date('2027-01-04T09:00:00Z');
const PATH = '/api/v1/appointments';
const ROUNDS = 10;

interface Problem {
  status: number;
  code: string;
  type: string;
  requestId: string;
  errors?: { field: string; messages: string[] }[];
}

describe('POST /api/v1/appointments/{id}/cancel (e2e, FR-6)', () => {
  const originalEnv = process.env;
  const clock = new FixedClock(NOW);
  let db: TestDatabase | undefined;
  let pg: Client;
  let app: INestApplication;
  let url: string;

  const cancel = (id: string) => request(url).post(`${PATH}/${id}/cancel`);
  const book = (vehicleId: string, customerId: string = B.customer) =>
    request(url).post(PATH).send({
      dealershipId: B.d1,
      serviceTypeId: B.oilService,
      customerId,
      vehicleId,
      startTime: START.toISOString(),
    });

  async function row(id: string): Promise<{ status: string; cancelled_at: Date | null }> {
    const result = await pg.query<{ status: string; cancelled_at: Date | null }>(
      'SELECT status, cancelled_at FROM appointment WHERE id = $1',
      [id],
    );
    return result.rows[0] ?? { status: 'MISSING', cancelled_at: null };
  }

  function expectProblem(response: request.Response, status: number, code: string): Problem {
    expect(response.status).toBe(status);
    expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
    const problem = response.body as Problem;
    expect(problem).toMatchObject({ status, code, type: 'about:blank' });
    expect(problem.requestId).toEqual(expect.any(String));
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
  });

  it('AC-20 200 CANCELLED with cancelledAt = now from the Clock; the row is CANCELLED in the DB', async () => {
    const id = await insertAppointment(pg);

    const response = await cancel(id);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      id,
      status: 'CANCELLED',
      cancelledAt: NOW.toISOString(),
      startTime: START.toISOString(),
      serviceBay: { id: B.d1Bay1 },
      technician: { id: B.d1Tech1 },
      timeZone: 'Europe/London',
    });
    await expect(row(id)).resolves.toEqual({ status: 'CANCELLED', cancelled_at: NOW });
  });

  it('AC-20 a request body is ignored (no body in the spec)', async () => {
    const first = await insertAppointment(pg);
    const second = await insertAppointment(pg, {
      vehicleId: B.vehicle2,
      serviceBayId: B.d1Bay2,
      technicianId: B.d1Tech2,
    });

    expect((await cancel(first).send({})).status).toBe(200);
    expect((await cancel(second).send({ reason: 'customer called' })).status).toBe(200);
  });

  it('AC-10 AC-20 after cancelling, the same bay, technician and vehicle slot is booked again', async () => {
    // Every other bay and the other qualified technician are busy, so only BAY-1 / TECH-1 can take 09:00.
    await insertAppointment(pg, {
      vehicleId: B.vehicle2,
      serviceBayId: B.d1Bay2,
      technicianId: B.d1Tech2,
    });
    await insertAppointment(pg, {
      vehicleId: B.vehicle4,
      serviceBayId: B.d1Bay3,
      technicianId: B.d1TechUnqualified,
    });
    const booked = await book(B.vehicle1);
    expect(booked.status).toBe(201);
    const { id } = booked.body as AppointmentResponse;
    expectProblem(await book(B.vehicle3, B.customer2), 409, 'NO_BAY_AVAILABLE');

    expect((await cancel(id)).status).toBe(200);
    const rebooked = await book(B.vehicle1);

    expect(rebooked.status).toBe(201);
    expect(rebooked.body).toMatchObject({
      vehicleId: B.vehicle1,
      serviceBay: { id: B.d1Bay1 },
      technician: { id: B.d1Tech1 },
      status: 'CONFIRMED',
    });
    expect((rebooked.body as AppointmentResponse).id).not.toBe(id);
  });

  it('AC-21 already cancelled → 409 APPOINTMENT_ALREADY_CANCELLED; cancelledAt is not overwritten', async () => {
    const id = await insertAppointment(pg);
    expect((await cancel(id)).status).toBe(200);
    clock.advance(60 * 60 * 1000);

    expectProblem(await cancel(id), 409, 'APPOINTMENT_ALREADY_CANCELLED');
    await expect(row(id)).resolves.toEqual({ status: 'CANCELLED', cancelled_at: NOW });
  });

  it.each([
    ['exactly at the start', 0],
    ['after the start', 30 * 60 * 1000],
  ])(
    'AC-21 now %s → 422 APPOINTMENT_ALREADY_STARTED; the row stays CONFIRMED',
    async (_, offset) => {
      const id = await insertAppointment(pg);
      clock.set(new Date(START.getTime() + offset));

      expectProblem(await cancel(id), 422, 'APPOINTMENT_ALREADY_STARTED');
      await expect(row(id)).resolves.toEqual({ status: 'CONFIRMED', cancelled_at: null });
    },
  );

  it('AC-21 one minute before the start can still be cancelled', async () => {
    const id = await insertAppointment(pg);
    clock.set(new Date(START.getTime() - 60 * 1000));

    expect((await cancel(id)).status).toBe(200);
  });

  it('AC-21 cancelled and started → 409 APPOINTMENT_ALREADY_CANCELLED (the state is final)', async () => {
    const id = await insertAppointment(pg, { status: 'CANCELLED' });
    await pg.query('UPDATE appointment SET cancelled_at = $2 WHERE id = $1', [id, NOW]);
    clock.set(new Date(START.getTime() + 60 * 1000));

    expectProblem(await cancel(id), 409, 'APPOINTMENT_ALREADY_CANCELLED');
  });

  it('AC-21 unknown id → 404 APPOINTMENT_NOT_FOUND', async () => {
    expectProblem(await cancel(B.unknown), 404, 'APPOINTMENT_NOT_FOUND');
  });

  it('AC-21 malformed id → 400 VALIDATION_ERROR naming id', async () => {
    const problem = expectProblem(await cancel('not-a-uuid'), 400, 'VALIDATION_ERROR');

    expect(problem.errors?.map((error) => error.field)).toEqual(['id']);
  });

  it.each([2, 10])(
    `AC-21 %i concurrent cancels of one appointment → exactly one 200, the rest 409 APPOINTMENT_ALREADY_CANCELLED, in each of ${String(ROUNDS)} rounds`,
    async (concurrent) => {
      for (let round = 1; round <= ROUNDS; round++) {
        await pg.query('DELETE FROM appointment');
        const id = await insertAppointment(pg);

        const responses = await Promise.all(Array.from({ length: concurrent }, () => cancel(id)));
        const distribution: Record<string, number> = {};
        for (const response of responses) {
          const { code } = response.body as { code?: string };
          const key =
            code === undefined ? String(response.status) : `${String(response.status)} ${code}`;
          distribution[key] = (distribution[key] ?? 0) + 1;
        }

        expect({ round, distribution }).toEqual({
          round,
          distribution: { '200': 1, '409 APPOINTMENT_ALREADY_CANCELLED': concurrent - 1 },
        });
        // The winner's cancelledAt is the one stored: the losers' updates matched no row (status is no longer CONFIRMED).
        const winner = responses.find((response) => response.status === 200);
        await expect(row(id)).resolves.toEqual({
          status: 'CANCELLED',
          cancelled_at: new Date((winner?.body as AppointmentResponse).cancelledAt ?? ''),
        });
      }
    },
    60_000,
  );
});
