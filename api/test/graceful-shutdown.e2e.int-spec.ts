import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Client } from 'pg';
import { AppModule } from '../src/app.module';
import { CLOCK } from '../src/common/clock';
import { FixedClock } from '../src/common/clock/fixed-clock';
import { configureApp } from '../src/configure-app';
import { BOOKING_IDS as B, insertBookingReferenceData } from './appointments/fixtures';
import { migrate, startPostgres, type TestDatabase } from './support/db';

/** Friday 2027-01-01; Monday 2027-01-04 09:00 is a free slot of D1 (London = UTC in January). */
const NOW = new Date('2027-01-01T00:00:00Z');
const BOOKING = {
  dealershipId: B.d1,
  serviceTypeId: B.oilService,
  customerId: B.customer,
  vehicleId: B.vehicle1,
  startTime: '2027-01-04T09:00:00Z',
};

/** Polls `condition` every 20 ms; false after `timeoutMs` (a bound, not a sleep: the test goes on as soon as it holds). */
async function eventually(condition: () => Promise<boolean> | boolean, timeoutMs = 3_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await condition()) return true;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return false;
}

/** Connections to the test database other than the test clients: the app's pool. */
async function appConnections(pg: Client, testClientPids: readonly number[]): Promise<number> {
  const { rows } = await pg.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM pg_stat_activity
     WHERE datname = current_database() AND backend_type = 'client backend' AND pid <> ALL($1::int[])`,
    [testClientPids],
  );
  return rows[0]?.n ?? 0;
}

const backendPid = async (client: Client) =>
  (await client.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]?.pid ?? -1;

/**
 * spec §7 Reliability — graceful shutdown: drain HTTP, then close Prisma. A booking in flight when the shutdown starts completes, the
 * server stops accepting new connections at once, and the database pool is closed only after the last request finished.
 */
describe('Graceful shutdown (e2e, spec §7)', () => {
  const originalEnv = process.env;
  let db: TestDatabase | undefined;
  let pg: Client;
  let holder: Client;
  let app: INestApplication<Server>;

  beforeAll(async () => {
    const started = await startPostgres();
    db = started;
    migrate(started.url);
    pg = new Client({ connectionString: started.url });
    await pg.connect();
    await insertBookingReferenceData(pg);
    holder = new Client({ connectionString: started.url });
    await holder.connect();

    process.env = { ...originalEnv, DATABASE_URL: started.url };
    const moduleRef = await Test.createTestingModule({
      imports: [
        AppModule.forRoot({ ignoreEnvFile: true, logDestination: { write: () => undefined } }),
      ],
    })
      .overrideProvider(CLOCK)
      .useValue(new FixedClock(NOW))
      .compile();
    app = moduleRef.createNestApplication<INestApplication<Server>>();
    configureApp(app);
    await app.listen(0, '127.0.0.1');
  }, 120_000);

  afterAll(async () => {
    await holder.end();
    await pg.end();
    await db?.stop();
    process.env = originalEnv;
  });

  it('spec §7 a booking in flight at shutdown completes with 201; new connections are refused; the pool closes after it', async () => {
    const server = app.getHttpServer();
    const testClientPids = [await backendPid(pg), await backendPid(holder)];
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;

    // Hold D1's booking lock (same key as AppointmentsRepository.lockForBooking), so the booking waits inside its transaction.
    await holder.query('BEGIN');
    await holder.query('SELECT pg_advisory_xact_lock(1, hashtext($1))', [B.d1]);
    const booking = fetch(`${base}/appointments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(BOOKING),
    });
    const waiting = await eventually(async () => {
      const { rows } = await pg.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'advisory' AND NOT granted`,
      );
      return rows[0]?.n === 1;
    });
    expect(waiting).toBe(true);
    expect(await appConnections(pg, testClientPids)).toBeGreaterThan(0);

    let closed = false;
    const closing = app.close().then(() => {
      closed = true;
    });

    // The HTTP server stops listening while the booking is still in flight (before any database shutdown).
    expect(await eventually(() => !server.listening)).toBe(true);
    await expect(fetch(`${base}/dealerships`)).rejects.toThrow();
    expect(closed).toBe(false);

    await holder.query('ROLLBACK');
    const response = await booking;
    expect(response.status).toBe(201);
    const created = (await response.json()) as { id: string };
    await closing;
    expect(await appConnections(pg, testClientPids)).toBe(0);

    const { rows } = await pg.query<{ status: string }>(
      'SELECT status FROM appointment WHERE id = $1',
      [created.id],
    );
    expect(rows).toEqual([{ status: 'CONFIRMED' }]);
  });
});
