import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/configure-app';
import type { ProblemDetails } from '../src/common/errors';
import { PrismaService } from '../src/prisma/prisma.service';
import { migrate, startPostgres, type TestDatabase } from './support/db';

/** Nothing listens on port 1: connections are refused immediately. */
const UNREACHABLE_DATABASE_URL = 'postgresql://scheduler:scheduler@127.0.0.1:1/scheduler';

async function createApp(databaseUrl: string): Promise<INestApplication<App>> {
  process.env.DATABASE_URL = databaseUrl;
  const moduleRef = await Test.createTestingModule({
    imports: [
      AppModule.forRoot({ ignoreEnvFile: true, logDestination: { write: () => undefined } }),
    ],
  }).compile();
  const app = moduleRef.createNestApplication<INestApplication<App>>();
  configureApp(app);
  await app.init();
  return app;
}

describe('Health (e2e)', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  describe('with a reachable database', () => {
    let db: TestDatabase | undefined;
    let app: INestApplication<App>;

    beforeAll(async () => {
      const started = await startPostgres();
      db = started;
      migrate(started.url);
      app = await createApp(started.url);
    }, 120_000);

    afterAll(async () => {
      await app.close();
      await db?.stop();
    });

    it('AC-25 /health/ready returns 200 when the database is reachable', async () => {
      const res = await request(app.getHttpServer()).get('/health/ready').expect(200);
      expect(res.body).toEqual({ status: 'ok' });
    });

    it('AC-25 the readiness statement_timeout stays inside its transaction (pooled connections keep no timeout)', async () => {
      await request(app.getHttpServer()).get('/health/ready').expect(200);

      const prisma = app.get(PrismaService);
      const [setting] = await prisma.$queryRaw<
        { statement_timeout: string }[]
      >`SHOW statement_timeout`;
      expect(setting?.statement_timeout).toBe('0');
    });
  });

  describe('with an unreachable database', () => {
    let app: INestApplication<App>;

    beforeAll(async () => {
      app = await createApp(UNREACHABLE_DATABASE_URL);
    });

    afterAll(async () => {
      await app.close();
    });

    it('AC-25 the app still starts and /health/live returns 200 while the database is down', async () => {
      await request(app.getHttpServer()).get('/health/live').expect(200);
    });

    it('AC-25 /health/ready returns 503 DATABASE_UNAVAILABLE problem+json when the database is unreachable', async () => {
      const startedAt = Date.now();
      const res = await request(app.getHttpServer()).get('/health/ready').expect(503);
      const body = res.body as ProblemDetails;

      expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
      expect(body.code).toBe('DATABASE_UNAVAILABLE');
      expect(body.requestId).toBe(res.headers['x-request-id']);
      expect(JSON.stringify(body)).not.toContain('127.0.0.1');
      expect(Date.now() - startedAt).toBeLessThan(5_000);
    });
  });
});
