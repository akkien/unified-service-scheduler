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
import { migrate, startPostgres, type TestDatabase } from '../support/db';
import { BOOKING_IDS as B, insertBookingReferenceData } from './fixtures';

/** Friday 2027-01-01; Monday 2027-01-04 is the day queried (London = UTC in January). */
const NOW = new Date('2027-01-01T00:00:00Z');
const PATH = '/api/v1/appointments';
const MONDAY = '2027-01-04';

interface Row {
  dealershipId: string;
  customerId: string;
  vehicleId: string;
  serviceTypeId: string;
  serviceBayId: string;
  technicianId: string;
  start: string;
  end: string;
  cancelledAt?: string;
}

interface Problem {
  status: number;
  code: string;
  type: string;
  requestId: string;
  errors?: { field: string; messages: string[] }[];
}

const D1_CUSTOMER1 = { dealershipId: B.d1, customerId: B.customer, serviceTypeId: B.oilService };

/**
 * The list window used below is Monday [09:00, 12:00) UTC. Rows (bays / technicians / vehicles chosen so no CONFIRMED rows overlap):
 * - `atFrom` starts exactly at `from` → in; `atTo` starts exactly at `to` → out; `running` started 08:00 and runs past `from` → out
 * - `tieBay1`, `tieBay3`, `cancelled` all start at 10:00 → in, ordered by id; `late` 11:00 → in; `otherDealership` (D2) → out
 */
const ROWS: Record<string, Row> = {
  late: {
    ...D1_CUSTOMER1,
    vehicleId: B.vehicle2,
    serviceBayId: B.d1Bay2,
    technicianId: B.d1Tech2,
    start: '11:00',
    end: '12:00',
  },
  atTo: {
    ...D1_CUSTOMER1,
    vehicleId: B.vehicle1,
    serviceBayId: B.d1Bay1,
    technicianId: B.d1Tech1,
    start: '12:00',
    end: '13:00',
  },
  atFrom: {
    ...D1_CUSTOMER1,
    vehicleId: B.vehicle1,
    serviceBayId: B.d1Bay1,
    technicianId: B.d1Tech1,
    start: '09:00',
    end: '10:00',
  },
  running: {
    ...D1_CUSTOMER1,
    vehicleId: B.vehicle4,
    serviceBayId: B.d1Bay3,
    technicianId: B.d1TechUnqualified,
    start: '08:00',
    end: '09:30',
  },
  tieBay1: {
    ...D1_CUSTOMER1,
    serviceTypeId: B.quickService,
    vehicleId: B.vehicle1,
    serviceBayId: B.d1Bay1,
    technicianId: B.d1Tech1,
    start: '10:00',
    end: '10:30',
  },
  tieBay3: {
    ...D1_CUSTOMER1,
    vehicleId: B.vehicle4,
    serviceBayId: B.d1Bay3,
    technicianId: B.d1TechUnqualified,
    start: '10:00',
    end: '11:00',
  },
  cancelled: {
    dealershipId: B.d1,
    customerId: B.customer2,
    serviceTypeId: B.longService,
    vehicleId: B.vehicle3,
    serviceBayId: B.d1Bay2,
    technicianId: B.d1Tech2,
    start: '10:00',
    end: '11:00',
    cancelledAt: '2027-01-02T08:15:00Z',
  },
  otherDealership: {
    dealershipId: B.d2,
    customerId: B.customer2,
    serviceTypeId: B.oilService,
    vehicleId: B.vehicle3,
    serviceBayId: B.d2Bay1,
    technicianId: B.d2Tech1,
    start: '09:30',
    end: '10:30',
  },
};

describe('GET /api/v1/appointments[/{id}] (e2e, FR-4, FR-5)', () => {
  const originalEnv = process.env;
  let db: TestDatabase | undefined;
  let pg: Client;
  let app: INestApplication<App>;

  const get = (path: string) => request(app.getHttpServer()).get(path);

  async function insertRow(row: Row): Promise<string> {
    const result = await pg.query<{ id: string }>(
      `INSERT INTO appointment (dealership_id, customer_id, vehicle_id, service_type_id, service_bay_id, technician_id,
                                start_at, end_at, status, cancelled_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
      [
        row.dealershipId,
        row.customerId,
        row.vehicleId,
        row.serviceTypeId,
        row.serviceBayId,
        row.technicianId,
        `${MONDAY}T${row.start}:00Z`,
        `${MONDAY}T${row.end}:00Z`,
        row.cancelledAt === undefined ? 'CONFIRMED' : 'CANCELLED',
        row.cancelledAt ?? null,
      ],
    );
    return result.rows[0]?.id ?? '';
  }

  /** Asserts a problem+json response with the status and code (FR-9). */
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
      .useValue(new FixedClock(NOW))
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

  describe('GET /appointments/{id} (AC-18)', () => {
    beforeEach(async () => {
      await pg.query('DELETE FROM appointment');
    });

    it('AC-18 200 with bay, technician, times and status for a booked appointment (same body as the 201)', async () => {
      const created = await request(app.getHttpServer())
        .post(PATH)
        .send({
          dealershipId: B.d1,
          serviceTypeId: B.oilService,
          customerId: B.customer,
          vehicleId: B.vehicle1,
          startTime: `${MONDAY}T09:00:00Z`,
        });
      expect(created.status).toBe(201);
      const booked = created.body as AppointmentResponse;

      const response = await get(`${PATH}/${booked.id}`);

      expect(response.status).toBe(200);
      expect(response.body).toEqual(booked);
      expect(booked).toMatchObject({
        status: 'CONFIRMED',
        serviceBay: { code: 'BAY-1' },
        technician: { code: 'TECH-1' },
        startTime: `${MONDAY}T09:00:00.000Z`,
        endTime: `${MONDAY}T10:00:00.000Z`,
        timeZone: 'Europe/London',
        cancelledAt: null,
      });
    });

    it('AC-18 a cancelled appointment is returned with status CANCELLED and cancelledAt', async () => {
      const id = await insertRow(ROWS.cancelled as Row);

      const response = await get(`${PATH}/${id}`);

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        id,
        status: 'CANCELLED',
        cancelledAt: '2027-01-02T08:15:00.000Z',
        customerId: B.customer2,
        serviceBay: { id: B.d1Bay2, code: 'BAY-2' },
        technician: { id: B.d1Tech2 },
      });
    });

    it('AC-18 unknown id → 404 APPOINTMENT_NOT_FOUND', async () => {
      expectProblem(await get(`${PATH}/${B.unknown}`), 404, 'APPOINTMENT_NOT_FOUND');
    });

    it('AC-18 malformed id → 400 VALIDATION_ERROR naming id', async () => {
      const problem = expectProblem(await get(`${PATH}/not-a-uuid`), 400, 'VALIDATION_ERROR');

      expect(problem.errors?.map((error) => error.field)).toEqual(['id']);
    });
  });

  describe('GET /appointments (AC-19)', () => {
    /** Row label by appointment id, to read results as labels. */
    const labelOf = new Map<string, string>();
    const window = { dealershipId: B.d1, from: `${MONDAY}T09:00:00Z`, to: `${MONDAY}T12:00:00Z` };

    beforeAll(async () => {
      await pg.query('DELETE FROM appointment');
      for (const [label, row] of Object.entries(ROWS)) {
        labelOf.set(await insertRow(row), label);
      }
    });

    /** Labels of the listed appointments, in response order. */
    async function list(query: Record<string, string>): Promise<string[]> {
      const response = await get(PATH).query(query);
      expect(response.status).toBe(200);
      return (response.body as { data: AppointmentResponse[] }).data.map(
        (appointment) => labelOf.get(appointment.id) ?? appointment.id,
      );
    }

    /** The labels in the order FR-5 prescribes: start time, then id (ids are generated, so same-start rows are sorted here). */
    const ordered = (labels: string[]) =>
      [...labelOf.entries()]
        .filter(([, label]) => labels.includes(label))
        .sort(
          ([idA, a], [idB, b]) =>
            (ROWS[a]?.start ?? '').localeCompare(ROWS[b]?.start ?? '') || idA.localeCompare(idB),
        )
        .map(([, label]) => label);

    it("AC-19 only the dealership's appointments starting in [from, to), both statuses when unfiltered, sorted by start, then id", async () => {
      const labels = await list(window);

      // Out: atTo (starts at `to`), running (started before `from`), otherDealership (D2).
      expect(labels).toEqual(ordered(['atFrom', 'tieBay1', 'tieBay3', 'cancelled', 'late']));
      expect(labels[0]).toBe('atFrom');
      expect(labels[4]).toBe('late');
    });

    it('AC-19 the response items have the appointment shape with UTC times and the time zone', async () => {
      const response = await get(PATH).query({ ...window, vehicleId: B.vehicle2 });

      expect(response.body).toEqual({
        data: [
          expect.objectContaining({
            status: 'CONFIRMED',
            vehicleId: B.vehicle2,
            serviceBay: { id: B.d1Bay2, code: 'BAY-2', name: expect.any(String) as string },
            startTime: `${MONDAY}T11:00:00.000Z`,
            endTime: `${MONDAY}T12:00:00.000Z`,
            timeZone: 'Europe/London',
            cancelledAt: null,
          }) as AppointmentResponse,
        ],
      });
    });

    it.each<[string, Record<string, string>, string[]]>([
      ['status=CONFIRMED', { status: 'CONFIRMED' }, ['atFrom', 'tieBay1', 'tieBay3', 'late']],
      ['status=CANCELLED', { status: 'CANCELLED' }, ['cancelled']],
      ['serviceTypeId', { serviceTypeId: B.quickService }, ['tieBay1']],
      ['serviceBayId', { serviceBayId: B.d1Bay3 }, ['tieBay3']],
      ['technicianId', { technicianId: B.d1Tech2 }, ['cancelled', 'late']],
      ['customerId', { customerId: B.customer2 }, ['cancelled']],
      ['vehicleId', { vehicleId: B.vehicle1 }, ['atFrom', 'tieBay1']],
    ])('AC-19 filter %s', async (_, filter, expected) => {
      await expect(list({ ...window, ...filter })).resolves.toEqual(ordered(expected));
    });

    it('AC-19 filters combine with AND', async () => {
      await expect(
        list({ ...window, technicianId: B.d1Tech2, status: 'CONFIRMED' }),
      ).resolves.toEqual(['late']);
      await expect(
        list({ ...window, vehicleId: B.vehicle1, serviceTypeId: B.oilService }),
      ).resolves.toEqual(['atFrom']);
    });

    it.each([
      ['an unknown id', B.unknown],
      ["another dealership's bay", B.d2Bay1],
    ])(
      'AC-19 a filter id matching nothing (%s) → 200 with an empty list',
      async (_, serviceBayId) => {
        await expect(list({ ...window, serviceBayId })).resolves.toEqual([]);
      },
    );

    it('AC-19 (ADR-0007) from / to with an offset are compared as instants (%2B-encoded +01:00)', async () => {
      // 10:00+01:00 = 09:00Z and 13:00+01:00 = 12:00Z: the same window as above.
      const response = await get(
        `${PATH}?dealershipId=${B.d1}&from=${MONDAY}T10:00:00%2B01:00&to=${MONDAY}T13:00:00%2B01:00`,
      );

      expect(response.status).toBe(200);
      expect((response.body as { data: unknown[] }).data).toHaveLength(5);
    });

    it('AC-19 a window of exactly 31 days is accepted', async () => {
      await expect(
        list({ dealershipId: B.d1, from: `${MONDAY}T00:00:00Z`, to: '2027-02-04T00:00:00Z' }),
      ).resolves.toHaveLength(7);
    });

    it('AC-19 unknown dealership → 404 DEALERSHIP_NOT_FOUND', async () => {
      expectProblem(
        await get(PATH).query({ ...window, dealershipId: B.unknown }),
        404,
        'DEALERSHIP_NOT_FOUND',
      );
    });

    it.each<[string, string, string]>([
      ['from = to', `dealershipId=${B.d1}&from=${MONDAY}T09:00:00Z&to=${MONDAY}T09:00:00Z`, 'to'],
      ['from > to', `dealershipId=${B.d1}&from=${MONDAY}T12:00:00Z&to=${MONDAY}T09:00:00Z`, 'to'],
      [
        'a window over 31 days',
        `dealershipId=${B.d1}&from=${MONDAY}T00:00:00Z&to=2027-02-04T00:00:01Z`,
        'to',
      ],
      ['a missing dealershipId', `from=${MONDAY}T09:00:00Z&to=${MONDAY}T12:00:00Z`, 'dealershipId'],
      [
        'a timestamp without offset',
        `dealershipId=${B.d1}&from=${MONDAY}T09:00:00&to=${MONDAY}T12:00:00Z`,
        'from',
      ],
      [
        'an unencoded + (decoded as a space)',
        `dealershipId=${B.d1}&from=${MONDAY}T10:00:00+01:00&to=${MONDAY}T12:00:00Z`,
        'from',
      ],
      [
        'status=PENDING',
        `dealershipId=${B.d1}&from=${MONDAY}T09:00:00Z&to=${MONDAY}T12:00:00Z&status=PENDING`,
        'status',
      ],
      [
        'a malformed technicianId',
        `dealershipId=${B.d1}&from=${MONDAY}T09:00:00Z&to=${MONDAY}T12:00:00Z&technicianId=x`,
        'technicianId',
      ],
      [
        'a repeated technicianId',
        `dealershipId=${B.d1}&from=${MONDAY}T09:00:00Z&to=${MONDAY}T12:00:00Z&technicianId=${B.d1Tech1}&technicianId=${B.d1Tech2}`,
        'technicianId',
      ],
      [
        'an unknown parameter',
        `dealershipId=${B.d1}&from=${MONDAY}T09:00:00Z&to=${MONDAY}T12:00:00Z&bay=1`,
        'bay',
      ],
    ])('AC-19 400 VALIDATION_ERROR for %s', async (_, query, field) => {
      const problem = expectProblem(await get(`${PATH}?${query}`), 400, 'VALIDATION_ERROR');

      expect(problem.errors?.map((error) => error.field)).toEqual([field]);
    });
  });
});
