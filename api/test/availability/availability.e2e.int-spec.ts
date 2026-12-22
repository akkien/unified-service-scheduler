import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Client } from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../../src/app.module';
import { CLOCK } from '../../src/common/clock';
import { FixedClock } from '../../src/common/clock/fixed-clock';
import { configureApp } from '../../src/configure-app';
import type { AvailabilityResponse } from '../../src/modules/availability/dto/availability.response';
import { BOOKING_IDS as B, insertBookingReferenceData } from '../appointments/fixtures';
import { insertAppointment } from '../db/fixtures';
import { migrate, startPostgres, type TestDatabase } from '../support/db';

/**
 * Fixtures (test/appointments/fixtures.ts): D1 has BAY-1..3, TECH-1 / TECH-2 qualified for OIL (60 min), TECH-0 unqualified; D2 has one bay and
 * one technician; both open Mon–Fri 08:00–18:00 Europe/London (= UTC in January). Nobody at D1 is qualified for BRAKES.
 */
const NOW = new Date('2027-01-01T00:00:00Z');
const MONDAY = '2027-01-04';
const PATH = '/api/v1/availability';
const at = (hhmm: string) => `${MONDAY}T${hhmm}:00Z`;

describe('GET /api/v1/availability (e2e, FR-11, AC-26)', () => {
  const originalEnv = process.env;
  const clock = new FixedClock(NOW);
  let db: TestDatabase | undefined;
  let pg: Client;
  let app: INestApplication<App>;

  const query = (params: Record<string, string>) =>
    request(app.getHttpServer()).get(PATH).query(params);
  const starts = async (params: Record<string, string> = {}) => {
    const response = await query({
      dealershipId: B.d2,
      serviceTypeId: B.oilService,
      date: MONDAY,
      ...params,
    });
    expect(response.status).toBe(200);
    return (response.body as AvailabilityResponse).data.map((slot) => slot.startTime.slice(11, 16));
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

  it('AC-26 an idle Monday returns every 15-min start from opening to closing − duration, with UTC end times and the time zone', async () => {
    const response = await query({ dealershipId: B.d1, serviceTypeId: B.oilService, date: MONDAY });

    expect(response.status).toBe(200);
    const body = response.body as AvailabilityResponse;
    expect(body).toMatchObject({ date: MONDAY, timeZone: 'Europe/London' });
    expect(body.data).toHaveLength(37);
    expect(body.data[0]).toEqual({
      startTime: '2027-01-04T08:00:00.000Z',
      endTime: '2027-01-04T09:00:00.000Z',
    });
    expect(body.data.at(-1)).toEqual({
      startTime: '2027-01-04T17:00:00.000Z',
      endTime: '2027-01-04T18:00:00.000Z',
    });
  });

  it('AC-26 a slot blocked by the only bay is absent; back-to-back stays (AC-04)', async () => {
    await insertAppointment(pg, {
      dealershipId: B.d2,
      serviceBayId: B.d2Bay1,
      technicianId: B.d2Tech1,
      startAt: at('10:00'),
      endAt: at('11:00'),
    });

    const result = await starts();

    expect(result).toEqual(expect.arrayContaining(['09:00', '11:00']));
    expect(result).not.toEqual(expect.arrayContaining(['09:15']));
    expect(result.filter((start) => start > '09:00' && start < '11:00')).toEqual([]);
  });

  it('AC-26 at D1 a busy bay leaves the slot (two other bays free); both qualified technicians busy removes it', async () => {
    await insertAppointment(pg, {
      serviceBayId: B.d1Bay1,
      technicianId: B.d1Tech1,
      startAt: at('10:00'),
      endAt: at('11:00'),
    });
    expect(await starts({ dealershipId: B.d1 })).toContain('10:00');

    await insertAppointment(pg, {
      vehicleId: B.vehicle2,
      serviceBayId: B.d1Bay2,
      technicianId: B.d1Tech2,
      startAt: at('10:00'),
      endAt: at('11:00'),
    });

    // BAY-3 is still free, but TECH-0 is not qualified for OIL.
    expect(await starts({ dealershipId: B.d1 })).not.toContain('10:00');
  });

  it('AC-26 AC-10 a cancelled appointment does not block', async () => {
    await insertAppointment(pg, {
      dealershipId: B.d2,
      serviceBayId: B.d2Bay1,
      technicianId: B.d2Tech1,
      startAt: at('10:00'),
      endAt: at('11:00'),
      status: 'CANCELLED',
    });

    expect(await starts()).toContain('10:00');
  });

  it.each([
    ['a closed day (Sunday)', { date: '2027-01-03' }, NOW],
    ['a past day', { date: '2026-12-28' }, NOW],
    ['a day beyond the 90-day horizon', { date: '2027-04-05' }, NOW],
  ])('AC-26 %s → 200 with no slots', async (_, params, now) => {
    clock.set(now);

    expect(await starts(params)).toEqual([]);
  });

  it('AC-26 starts in the past or within the 30-minute lead time are absent', async () => {
    clock.set(new Date('2027-01-04T09:50:00Z'));

    expect((await starts())[0]).toBe('10:30');
  });

  it('AC-26 every returned slot is accepted by POST /appointments on an otherwise idle DB', async () => {
    const slots = (
      (await query({ dealershipId: B.d2, serviceTypeId: B.oilService, date: MONDAY }))
        .body as AvailabilityResponse
    ).data;
    expect(slots.length).toBeGreaterThan(0);

    for (const slot of slots) {
      await pg.query('DELETE FROM appointment');
      const booked = await request(app.getHttpServer()).post('/api/v1/appointments').send({
        dealershipId: B.d2,
        serviceTypeId: B.oilService,
        customerId: B.customer,
        vehicleId: B.vehicle1,
        startTime: slot.startTime,
      });
      expect({ slot: slot.startTime, status: booked.status }).toEqual({
        slot: slot.startTime,
        status: 201,
      });
    }
  });

  it('AC-26 a service nobody at the dealership is qualified for → 422 SERVICE_NOT_SUPPORTED_AT_DEALERSHIP', async () => {
    const response = await query({
      dealershipId: B.d1,
      serviceTypeId: B.brakesService,
      date: MONDAY,
    });

    expect(response.status).toBe(422);
    expect(response.body).toMatchObject({ code: 'SERVICE_NOT_SUPPORTED_AT_DEALERSHIP' });
  });

  it.each([
    ['dealership', { dealershipId: B.unknown }, 'DEALERSHIP_NOT_FOUND'],
    ['service type', { serviceTypeId: B.unknown }, 'SERVICE_TYPE_NOT_FOUND'],
  ])('AC-26 unknown %s → 404', async (_, params, code) => {
    const response = await query({
      dealershipId: B.d1,
      serviceTypeId: B.oilService,
      date: MONDAY,
      ...params,
    });

    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({ code });
  });

  it.each([
    ['an impossible date', { date: '2027-02-30' }, 'date'],
    ['a date-time instead of a date', { date: '2027-01-04T09:00:00Z' }, 'date'],
    ['a malformed dealershipId', { dealershipId: 'x' }, 'dealershipId'],
  ])('AC-26 %s → 400 VALIDATION_ERROR naming the field', async (_, params, field) => {
    const response = await query({
      dealershipId: B.d1,
      serviceTypeId: B.oilService,
      date: MONDAY,
      ...params,
    });

    expect(response.status).toBe(400);
    expect(
      (response.body as { errors: { field: string }[] }).errors.map((error) => error.field),
    ).toEqual([field]);
  });
});
