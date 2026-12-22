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

/** Friday 2027-01-01; the slot is Monday 2027-01-04 09:00 London (= UTC in January). */
const NOW = new Date('2027-01-01T00:00:00Z');
const PATH = '/api/v1/appointments';
const KEY = 'demo-ok-001';
const ROUNDS = 10;

const BODY = {
  dealershipId: B.d1,
  serviceTypeId: B.oilService,
  customerId: B.customer,
  vehicleId: B.vehicle1,
  startTime: '2027-01-04T09:00:00Z',
};

interface Problem {
  status: number;
  code: string;
  type: string;
  errors?: { field: string; messages: string[] }[];
}

describe('Idempotency-Key on POST /api/v1/appointments (e2e, FR-7, AC-17)', () => {
  const originalEnv = process.env;
  const clock = new FixedClock(NOW);
  let db: TestDatabase | undefined;
  let pg: Client;
  let app: INestApplication;
  let url: string;

  /** A booking with an optional key; `body` may be an object or a raw JSON string (to control field order and whitespace). */
  const post = (body: object | string, key?: string | string[]) => {
    const req = request(url).post(PATH).set('Content-Type', 'application/json');
    if (key === undefined) return req.send(body);
    // An array sends one header line per value (superagent passes it to Node's setHeader); its typings only allow that for Cookie.
    return req.set('Idempotency-Key', key as string).send(body);
  };

  const rowCount = async () =>
    Number((await pg.query<{ count: string }>('SELECT count(*) FROM appointment')).rows[0]?.count);

  function expectProblem(response: request.Response, status: number, code: string): Problem {
    expect(response.status).toBe(status);
    expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
    const problem = response.body as Problem;
    expect(problem).toMatchObject({ status, code, type: 'about:blank' });
    return problem;
  }

  /** Response status plus the replay header, e.g. `201` or `201 replayed`, or `422 IDEMPOTENCY_KEY_REUSED`. */
  function outcome(response: request.Response): string {
    const { code } = response.body as { code?: string };
    if (code !== undefined) return `${String(response.status)} ${code}`;
    return response.headers['idempotent-replayed'] === 'true'
      ? `${String(response.status)} replayed`
      : String(response.status);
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

  it('AC-17 same key + same body twice → both 201, same id, the second with Idempotent-Replayed: true, one row', async () => {
    const first = await post(BODY, KEY);
    const second = await post(BODY, KEY);

    expect(first.status).toBe(201);
    expect(first.headers['idempotent-replayed']).toBeUndefined();
    expect(second.status).toBe(201);
    expect(second.headers['idempotent-replayed']).toBe('true');
    expect(second.body).toEqual(first.body);
    expect(second.headers.location).toBe(first.headers.location);
    await expect(rowCount()).resolves.toBe(1);
    const stored = await pg.query<{ idempotency_key: string; request_hash: string }>(
      'SELECT idempotency_key, request_hash FROM appointment',
    );
    expect(stored.rows[0]).toEqual({
      idempotency_key: KEY,
      request_hash: expect.stringMatching(/^[0-9a-f]{64}$/) as string,
    });
  });

  it('AC-17 the same body with other whitespace is the same body → replay (decision 2)', async () => {
    expect((await post(JSON.stringify(BODY), KEY)).status).toBe(201);

    const replay = await post(JSON.stringify(BODY, null, 2), KEY);

    expect(outcome(replay)).toBe('201 replayed');
  });

  it.each([
    [
      'reordered fields',
      (() => {
        const { dealershipId, ...rest } = BODY;
        return { ...rest, dealershipId };
      })(),
    ],
    ['a reformatted startTime (same instant)', { ...BODY, startTime: '2027-01-04T10:00:00+01:00' }],
    ['another vehicle', { ...BODY, vehicleId: B.vehicle2 }],
  ])('AC-17 same key + %s → 422 IDEMPOTENCY_KEY_REUSED, no new row', async (_, other) => {
    expect((await post(BODY, KEY)).status).toBe(201);

    expectProblem(await post(other, KEY), 422, 'IDEMPOTENCY_KEY_REUSED');
    await expect(rowCount()).resolves.toBe(1);
  });

  it('AC-17 a request that failed with 409 stores no key; the retry with the same key → 201', async () => {
    // Every bay busy at 09:00 → 409 NO_BAY_AVAILABLE.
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
    expectProblem(await post(BODY, KEY), 409, 'NO_BAY_AVAILABLE');
    await pg.query('DELETE FROM appointment');

    const retry = await post(BODY, KEY);

    expect(outcome(retry)).toBe('201');
  });

  it('AC-17 a request that failed with 422 stores no key; the retry with the same key → 201', async () => {
    clock.set(new Date('2027-01-04T09:00:00Z'));
    expectProblem(await post(BODY, KEY), 422, 'START_TIME_IN_PAST');
    clock.set(NOW);

    expect(outcome(await post(BODY, KEY))).toBe('201');
  });

  it('AC-17 the replay returns the stored appointment even after it was cancelled (FR-7)', async () => {
    const first = await post(BODY, KEY);
    const { id } = first.body as AppointmentResponse;
    expect((await request(url).post(`${PATH}/${id}/cancel`)).status).toBe(200);

    const replay = await post(BODY, KEY);

    expect(outcome(replay)).toBe('201 replayed');
    expect(replay.body).toMatchObject({ id, status: 'CANCELLED', cancelledAt: NOW.toISOString() });
  });

  it('AC-17 the key is checked at FR-2 step 2: the replay wins over rules that would fail now', async () => {
    const first = await post(BODY, KEY);
    clock.set(new Date('2027-01-04T09:30:00Z')); // the slot has started: a new request would be START_TIME_IN_PAST

    const replay = await post(BODY, KEY);

    expect(outcome(replay)).toBe('201 replayed');
    expect((replay.body as AppointmentResponse).id).toBe((first.body as AppointmentResponse).id);
  });

  it('FR-1 without a key the booking is processed normally and has no replay header', async () => {
    const response = await post(BODY);

    expect(outcome(response)).toBe('201');
    const stored = await pg.query<{ idempotency_key: string | null }>(
      'SELECT idempotency_key FROM appointment',
    );
    expect(stored.rows).toEqual([{ idempotency_key: null }]);
  });

  it.each<[string, string | string[]]>([
    ['empty', ''],
    ['129 characters', 'k'.repeat(129)],
    ['a space', 'demo key'],
    ['sent twice (two header lines)', ['key-a', 'key-b']],
  ])(
    'FR-1 an Idempotency-Key that is %s → 400 VALIDATION_ERROR naming the header',
    async (_, key) => {
      const problem = expectProblem(await post(BODY, key), 400, 'VALIDATION_ERROR');

      expect(problem.errors?.map((error) => error.field)).toEqual(['Idempotency-Key']);
      await expect(rowCount()).resolves.toBe(0);
    },
  );

  it('FR-1 a key of exactly 128 characters is accepted', async () => {
    expect(outcome(await post(BODY, 'k'.repeat(128)))).toBe('201');
  });

  it(`AC-17 10 concurrent requests with the same key and body → one row, one 201, nine replays of it, in each of ${String(ROUNDS)} rounds`, async () => {
    for (let round = 1; round <= ROUNDS; round++) {
      await pg.query('DELETE FROM appointment');
      const key = `concurrent-${String(round)}`;

      const responses = await Promise.all(Array.from({ length: 10 }, () => post(BODY, key)));

      const counts: Record<string, number> = {};
      for (const response of responses)
        counts[outcome(response)] = (counts[outcome(response)] ?? 0) + 1;
      expect({ round, counts }).toEqual({ round, counts: { '201': 1, '201 replayed': 9 } });
      expect(
        new Set(responses.map((response) => (response.body as AppointmentResponse).id)).size,
      ).toBe(1);
      await expect(rowCount()).resolves.toBe(1);
    }
  }, 60_000);

  it(`AC-17 concurrent requests with the same key and different bodies at two dealerships → one 201, the rest 422, one row, in each of ${String(ROUNDS)} rounds`, async () => {
    // Different dealerships and vehicles take different advisory locks, so the inserts can race: the UNIQUE index decides (ADR-0008).
    const bodies = [
      BODY,
      { ...BODY, dealershipId: B.d2, vehicleId: B.vehicle2 },
      { ...BODY, vehicleId: B.vehicle4 },
      { ...BODY, dealershipId: B.d2, customerId: B.customer2, vehicleId: B.vehicle3 },
    ];
    for (let round = 1; round <= ROUNDS; round++) {
      await pg.query('DELETE FROM appointment');
      const key = `different-${String(round)}`;

      const responses = await Promise.all(bodies.map((body) => post(body, key)));

      const counts: Record<string, number> = {};
      for (const response of responses)
        counts[outcome(response)] = (counts[outcome(response)] ?? 0) + 1;
      expect({ round, counts }).toEqual({
        round,
        counts: { '201': 1, '422 IDEMPOTENCY_KEY_REUSED': 3 },
      });
      await expect(rowCount()).resolves.toBe(1);
    }
  }, 60_000);
});
