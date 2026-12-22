import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { seed } from '../prisma/seed';
import { SEED_IDS } from '../prisma/seed-data';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/configure-app';
import type {
  CustomerResponse,
  DealershipResponse,
  ServiceTypeResponse,
} from '../src/modules/reference-data/dto';
import { createPrismaClient, migrate, startPostgres, type TestDatabase } from './support/db';
import { exampleIdVariables } from './support/examples-http';

interface List<T> {
  data: T[];
}

describe('Reference data API (e2e, AC-22)', () => {
  const originalEnv = process.env;
  let db: TestDatabase | undefined;
  let app: INestApplication<App>;

  beforeAll(async () => {
    const started = await startPostgres();
    db = started;
    migrate(started.url);
    const prisma = createPrismaClient(started.url);
    await seed(prisma);
    await prisma.$disconnect();

    process.env = { ...originalEnv, DATABASE_URL: started.url };
    const moduleRef = await Test.createTestingModule({
      imports: [
        AppModule.forRoot({ ignoreEnvFile: true, logDestination: { write: () => undefined } }),
      ],
    }).compile();
    app = moduleRef.createNestApplication<INestApplication<App>>();
    configureApp(app);
    await app.init();
  }, 120_000);

  afterAll(async () => {
    await app.close();
    await db?.stop();
    process.env = originalEnv;
  });

  const get = <T>(path: string) =>
    request(app.getHttpServer()).get(`/api/v1${path}`).expect(200) as unknown as Promise<{
      body: List<T>;
      headers: Record<string, string>;
    }>;

  it('AC-22 GET /api/v1/dealerships returns the seeded dealerships with time zone and opening hours', async () => {
    const { body } = await get<DealershipResponse>('/dealerships');

    expect(body.data.map((d) => d.name)).toEqual(['Northside Motors', 'Riverside Auto']);
    const northside = body.data[0];
    expect(northside).toMatchObject({
      id: SEED_IDS.dealershipNorthside,
      timeZone: 'Europe/London',
    });
    expect(northside?.openingHours).toEqual([
      { weekday: 1, opensAt: '08:00', closesAt: '18:00' },
      { weekday: 2, opensAt: '08:00', closesAt: '18:00' },
      { weekday: 3, opensAt: '08:00', closesAt: '18:00' },
      { weekday: 4, opensAt: '08:00', closesAt: '18:00' },
      { weekday: 5, opensAt: '08:00', closesAt: '18:00' },
      { weekday: 6, opensAt: '08:00', closesAt: '12:00' },
    ]);
  });

  it('AC-22 GET /api/v1/service-types returns code, name and duration ordered by code', async () => {
    const { body } = await get<ServiceTypeResponse>('/service-types');

    expect(body.data).toEqual([
      {
        id: SEED_IDS.svcBrake,
        code: 'BRAKE_INSPECTION',
        name: 'Brake inspection',
        durationMinutes: 90,
      },
      {
        id: SEED_IDS.svcEvBattery,
        code: 'EV_BATTERY_CHECK',
        name: 'EV battery check',
        durationMinutes: 120,
      },
      { id: SEED_IDS.svcOil, code: 'OIL_SERVICE', name: 'Oil service', durationMinutes: 60 },
      {
        id: SEED_IDS.svcTyre,
        code: 'TYRE_REPLACEMENT',
        name: 'Tyre replacement',
        durationMinutes: 45,
      },
    ]);
  });

  it('AC-22 GET /api/v1/customers returns customers by name with their vehicles by VIN, without emails (A-02)', async () => {
    const { body } = await get<CustomerResponse>('/customers');

    // VIN order: C2's Tesla (5YJ…) sorts before the BMW (WBA…).
    expect(body.data.map((c) => ({ name: c.name, vehicles: c.vehicles.map((v) => v.id) }))).toEqual(
      [
        { name: 'Ada Lovelace', vehicles: [SEED_IDS.vehicle1, SEED_IDS.vehicle2] },
        { name: 'Grace Hopper', vehicles: [SEED_IDS.vehicle4, SEED_IDS.vehicle3] },
      ],
    );
    expect(JSON.stringify(body)).not.toContain('@');
    expect(body.data[0]?.vehicles[0]).toEqual({
      id: SEED_IDS.vehicle1,
      vin: 'WVWZZZ1KZDEMO0001',
      make: 'Volkswagen',
      model: 'Golf',
    });
  });

  it('AC-22 every id in docs/api/examples.http is returned by one of the endpoints', async () => {
    const [dealerships, serviceTypes, customers] = await Promise.all([
      get<DealershipResponse>('/dealerships'),
      get<ServiceTypeResponse>('/service-types'),
      get<CustomerResponse>('/customers'),
    ]);
    const returned = new Set([
      ...dealerships.body.data.map((d) => d.id),
      ...serviceTypes.body.data.map((s) => s.id),
      ...customers.body.data.flatMap((c) => [c.id, ...c.vehicles.map((v) => v.id)]),
    ]);

    const missing = exampleIdVariables().filter(({ id }) => !returned.has(id));
    expect(missing).toEqual([]);
  });

  it('AC-22 responses are deterministic across calls', async () => {
    const first = await get<CustomerResponse>('/customers');
    const second = await get<CustomerResponse>('/customers');

    expect(second.body).toEqual(first.body);
  });

  it('FR-8 list responses are wrapped in { data: [...] } and carry X-Request-Id', async () => {
    const res = await get<ServiceTypeResponse>('/service-types');

    expect(Object.keys(res.body)).toEqual(['data']);
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.headers['x-request-id']).toBeDefined();
  });

  it.each(['post', 'put', 'patch', 'delete'] as const)(
    'A-05 %s /api/v1/dealerships is not routed (read-only)',
    async (method) => {
      const res = await request(app.getHttpServer())[method]('/api/v1/dealerships').expect(404);
      expect((res.body as { code: string }).code).toBe('ROUTE_NOT_FOUND');
    },
  );
});
