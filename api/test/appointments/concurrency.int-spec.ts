import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Client } from 'pg';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { CLOCK } from '../../src/common/clock';
import { FixedClock } from '../../src/common/clock/fixed-clock';
import { configureApp } from '../../src/configure-app';
import { migrate, startPostgres, type TestDatabase } from '../support/db';

/**
 * AC-11 at API level: N parallel requests for the same slot through the real controller, pipe, filter, service and database.
 * Bookings of one dealership / vehicle are serialised by advisory locks (ADR-0009); the exclusion constraints stay the final
 * guard (ADR-0003). No hooks or sleeps (ADR-0006).
 */
const REQUESTS = 20;
const ROUNDS = 10;
const ALLOWED_409 = [
  'NO_BAY_AVAILABLE',
  'NO_QUALIFIED_TECHNICIAN_AVAILABLE',
  'CONCURRENT_BOOKING_CONFLICT',
];

/** Friday 2027-01-01; the slot is Monday 2027-01-04 09:00 London (= UTC in January). */
const NOW = new Date('2027-01-01T00:00:00Z');
const SLOT = '2027-01-04T09:00:00Z';

const ID = {
  c1: '70000000-0000-4000-8000-000000000001',
  c2: '70000000-0000-4000-8000-000000000002',
  service: '71000000-0000-4000-8000-000000000001',
  customer: '72000000-0000-4000-8000-000000000001',
} as const;
const id = (prefix: string, n: number) => `${prefix}-0000-4000-8000-${String(n).padStart(12, '0')}`;
const vehicleId = (n: number) => id('73000000', n);

/** C1: 1 bay + 1 qualified technician; C2: 2 bays + 2 qualified technicians; 20 vehicles of one customer. */
async function insertScenario(pg: Client): Promise<void> {
  await pg.query(
    `INSERT INTO dealership (id, name, time_zone) VALUES ($1, 'One Bay', 'Europe/London'), ($2, 'Two Bays', 'Europe/London')`,
    [ID.c1, ID.c2],
  );
  await pg.query(
    `INSERT INTO opening_hours (dealership_id, weekday, opens_at, closes_at)
     SELECT d, w, '08:00', '18:00' FROM unnest($1::uuid[]) AS d CROSS JOIN generate_series(1, 5) AS w`,
    [[ID.c1, ID.c2]],
  );
  await pg.query(
    `INSERT INTO service_type (id, code, name, duration_minutes) VALUES ($1, 'OIL', 'Oil service', 60)`,
    [ID.service],
  );
  const resources: [string, number][] = [
    [ID.c1, 1],
    [ID.c2, 1],
    [ID.c2, 2],
  ];
  for (const [index, [dealershipId, n]] of resources.entries()) {
    const bayId = id('74000000', index + 1);
    const technicianId = id('75000000', index + 1);
    await pg.query(
      `INSERT INTO service_bay (id, dealership_id, code, name) VALUES ($1, $2, $3, $3)`,
      [bayId, dealershipId, `BAY-${String(n)}`],
    );
    await pg.query(
      `INSERT INTO technician (id, dealership_id, code, name) VALUES ($1, $2, $3, $3)`,
      [technicianId, dealershipId, `TECH-${String(n)}`],
    );
    await pg.query(
      `INSERT INTO technician_qualification (technician_id, service_type_id) VALUES ($1, $2)`,
      [technicianId, ID.service],
    );
  }
  await pg.query(
    `INSERT INTO customer (id, name, email) VALUES ($1, 'Fleet', 'fleet@example.com')`,
    [ID.customer],
  );
  await pg.query(
    `INSERT INTO vehicle (id, customer_id, vin, make, model)
     SELECT ('73000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, $1, 'VINCONC' || lpad(n::text, 10, '0'), 'VW', 'Golf'
     FROM generate_series(1, $2::int) AS n`,
    [ID.customer, REQUESTS],
  );
}

/** Pairs of overlapping CONFIRMED appointments on one resource column (must always be empty, AC-11). */
const RESOURCE_COLUMNS = ['service_bay_id', 'technician_id', 'vehicle_id'] as const;
const overlapQuery = (column: (typeof RESOURCE_COLUMNS)[number]) => `
  SELECT a.id FROM appointment a
  JOIN appointment b ON a.${column} = b.${column} AND a.id < b.id
  WHERE a.status = 'CONFIRMED' AND b.status = 'CONFIRMED'
    AND tstzrange(a.start_at, a.end_at, '[)') && tstzrange(b.start_at, b.end_at, '[)')`;

interface Outcome {
  status: number;
  code?: string;
  bay?: string;
  technician?: string;
}

describe('Booking concurrency (e2e, AC-11)', () => {
  const originalEnv = process.env;
  /** Retry warnings of BookingService (FR-3); with the ADR-0009 locks there must be none. */
  const conflictLogs: Record<string, unknown>[] = [];
  /** Unexpected errors logged by the problem+json filter; shown in a failure to explain a `500`. */
  const errorLogs: string[] = [];
  let db: TestDatabase | undefined;
  let pg: Client;
  let app: INestApplication;
  let url: string;

  beforeAll(async () => {
    const started = await startPostgres();
    db = started;
    migrate(started.url);
    pg = new Client({ connectionString: started.url });
    await pg.connect();
    await insertScenario(pg);

    process.env = { ...originalEnv, DATABASE_URL: started.url };
    const moduleRef = await Test.createTestingModule({
      imports: [
        AppModule.forRoot({
          ignoreEnvFile: true,
          logDestination: {
            write: (line: string) => {
              const entry = JSON.parse(line) as Record<string, unknown>;
              if (entry.conflict !== undefined) conflictLogs.push(entry);
              const err = entry.err as { type?: string; message?: string } | undefined;
              if (err !== undefined) errorLogs.push(`${err.type ?? ''}: ${err.message ?? ''}`);
            },
          },
        }),
      ],
    })
      .overrideProvider(CLOCK)
      .useValue(new FixedClock(NOW))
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

  beforeEach(() => {
    conflictLogs.length = 0;
    errorLogs.length = 0;
  });

  /** Fires `REQUESTS` bookings for the same slot at once, one vehicle each. */
  async function fireRound(
    pick: (i: number) => { dealershipId: string; vehicleId: string },
  ): Promise<Outcome[]> {
    await pg.query('DELETE FROM appointment');
    const responses = await Promise.all(
      Array.from({ length: REQUESTS }, (_, i) =>
        request(url)
          .post('/api/v1/appointments')
          .send({
            ...pick(i),
            serviceTypeId: ID.service,
            customerId: ID.customer,
            startTime: SLOT,
          }),
      ),
    );
    return responses.map((response) => {
      const body = response.body as {
        code?: string;
        serviceBay?: { code: string };
        technician?: { code: string };
      };
      return {
        status: response.status,
        code: body.code,
        bay: body.serviceBay?.code,
        technician: body.technician?.code,
      };
    });
  }

  /** Counts outcomes per `status code`, e.g. `{ '201': 1, '409 NO_BAY_AVAILABLE': 19 }`, for readable failures. */
  function distribution(outcomes: Outcome[]): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const { status, code } of outcomes) {
      const key = code === undefined ? String(status) : `${String(status)} ${code}`;
      counts[key] = (counts[key] ?? 0) + 1;
    }
    return counts;
  }

  async function databaseState(): Promise<{ rows: number; overlaps: number }> {
    const rows = await pg.query<{ count: string }>('SELECT count(*) FROM appointment');
    let overlaps = 0;
    for (const column of RESOURCE_COLUMNS) {
      overlaps += (await pg.query(overlapQuery(column))).rowCount ?? 0;
    }
    return { rows: Number(rows.rows[0]?.count), overlaps };
  }

  async function expectRounds(dealershipId: string, expectedCreated: number): Promise<void> {
    for (let round = 1; round <= ROUNDS; round++) {
      const outcomes = await fireRound((i) => ({ dealershipId, vehicleId: vehicleId(i + 1) }));
      const created = outcomes.filter((outcome) => outcome.status === 201);
      const unexpected = outcomes.filter(
        (outcome) =>
          outcome.status !== 201 &&
          (outcome.status !== 409 || !ALLOWED_409.includes(outcome.code ?? '')),
      );

      // One comparison with the round, the distribution and any logged error, so a failure shows all of them.
      expect({
        round,
        created: created.length,
        unexpected: unexpected.length,
        distribution: distribution(outcomes),
        errors: [...new Set(errorLogs)],
      }).toEqual({
        round,
        created: expectedCreated,
        unexpected: 0,
        distribution: expect.any(Object) as Record<string, number>,
        errors: [],
      });
      expect(new Set(created.map((outcome) => outcome.bay)).size).toBe(expectedCreated);
      expect(new Set(created.map((outcome) => outcome.technician)).size).toBe(expectedCreated);
      expect({ round, ...(await databaseState()) }).toEqual({
        round,
        rows: expectedCreated,
        overlaps: 0,
      });
    }
  }

  it(`AC-11 1 bay + 1 qualified technician: exactly one 201 and ${String(REQUESTS - 1)} 409 in each of ${String(ROUNDS)} rounds of ${String(REQUESTS)} concurrent requests`, async () => {
    await expectRounds(ID.c1, 1);
    // ADR-0009: the dealership / vehicle advisory locks run the bookings one at a time, so no insert ever loses a race.
    expect(conflictLogs).toEqual([]);
  }, 120_000);

  it(`AC-11 2 bays + 2 qualified technicians: exactly two 201 in each of ${String(ROUNDS)} rounds of ${String(REQUESTS)} concurrent requests`, async () => {
    await expectRounds(ID.c2, 2);
    // ADR-0009: the dealership / vehicle advisory locks run the bookings one at a time, so no insert ever loses a race.
    expect(conflictLogs).toEqual([]);
  }, 120_000);

  it(`A-18 one vehicle booked at two dealerships at once: exactly one 201, the rest 409 VEHICLE_ALREADY_BOOKED, in each of ${String(ROUNDS)} rounds`, async () => {
    for (let round = 1; round <= ROUNDS; round++) {
      // Alternate C1 / C2 so the bookings hold different dealership locks and meet only on the vehicle lock (ADR-0009).
      const outcomes = await fireRound((i) => ({
        dealershipId: i % 2 === 0 ? ID.c1 : ID.c2,
        vehicleId: vehicleId(1),
      }));

      expect({
        round,
        distribution: distribution(outcomes),
        errors: [...new Set(errorLogs)],
      }).toEqual({
        round,
        distribution: { '201': 1, '409 VEHICLE_ALREADY_BOOKED': REQUESTS - 1 },
        errors: [],
      });
      expect({ round, ...(await databaseState()) }).toEqual({ round, rows: 1, overlaps: 0 });
    }
    expect(conflictLogs).toEqual([]);
  }, 120_000);
});
