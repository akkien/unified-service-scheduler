import { Body, Controller, Get, type INestApplication, Logger, Post } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { IsISO8601, IsString, IsUUID } from 'class-validator';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/configure-app';
import type { ProblemDetails } from '../src/common/errors';

class CreateSampleDto {
  @IsString()
  name!: string;

  @IsUUID()
  vehicleId!: string;

  @IsISO8601({ strict: true })
  startTime!: string;
}

/** Test-only routes: no real endpoint validates input or fails yet. */
@Controller('samples')
class SampleController {
  private readonly logger = new Logger(SampleController.name);

  @Post()
  create(@Body() dto: CreateSampleDto): CreateSampleDto {
    this.logger.log('sample created');
    return dto;
  }

  @Get('boom')
  boom(): never {
    throw new Error('SELECT * FROM secret_table failed');
  }
}

const VALID_BODY = {
  name: 'Oil change',
  vehicleId: '3f2c9a1e-7b4d-4c3e-9f1a-2b6d8e0c4a11',
  startTime: '2027-01-04T09:00:00Z',
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('HTTP foundation (e2e)', () => {
  const logLines: Record<string, unknown>[] = [];
  const originalEnv = process.env;
  let app: INestApplication<App>;

  beforeAll(async () => {
    process.env = {
      ...originalEnv,
      DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
      LOG_LEVEL: 'info',
    };
    const moduleRef = await Test.createTestingModule({
      imports: [
        AppModule.forRoot({
          ignoreEnvFile: true,
          logDestination: {
            write: (line: string) => logLines.push(JSON.parse(line) as Record<string, unknown>),
          },
        }),
      ],
      controllers: [SampleController],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    process.env = originalEnv;
  });

  beforeEach(() => {
    logLines.length = 0;
  });

  const problem = (res: request.Response): ProblemDetails => res.body as ProblemDetails;

  it('AC-25 GET /health/live returns 200', async () => {
    const res = await request(app.getHttpServer()).get('/health/live').expect(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('ADR-0005 successful health checks write no request log but still get an X-Request-Id', async () => {
    const res = await request(app.getHttpServer()).get('/health/live').expect(200);

    expect(res.headers['x-request-id']).toMatch(UUID);
    expect(logLines).toEqual([]);
  });

  it('FR-10 health endpoints are not versioned under /api/v1', async () => {
    await request(app.getHttpServer()).get('/api/v1/health/live').expect(404);
  });

  it('AC-23 response echoes a valid inbound X-Request-Id', async () => {
    const res = await request(app.getHttpServer())
      .get('/health/live')
      .set('X-Request-Id', 'gw-123.abc')
      .expect(200);
    expect(res.headers['x-request-id']).toBe('gw-123.abc');
  });

  it('AC-23 response generates an X-Request-Id when none or an invalid one is sent', async () => {
    const generated = await request(app.getHttpServer()).get('/health/live').expect(200);
    const replaced = await request(app.getHttpServer())
      .get('/health/live')
      .set('X-Request-Id', 'bad id!')
      .expect(200);

    expect(generated.headers['x-request-id']).toMatch(UUID);
    expect(replaced.headers['x-request-id']).toMatch(UUID);
  });

  it('AC-23 problem+json requestId equals the X-Request-Id header', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/nope')
      .set('X-Request-Id', 'trace-me-1')
      .expect(404);
    expect(problem(res).requestId).toBe('trace-me-1');
    expect(res.headers['x-request-id']).toBe('trace-me-1');
  });

  it('AC-23 every log line for the request has the same requestId', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/samples')
      .set('X-Request-Id', 'log-check-1')
      .send(VALID_BODY)
      .expect(201);

    const messages = logLines.map((line) => line.msg);
    expect(messages).toEqual(expect.arrayContaining(['sample created', 'request completed']));
    expect(logLines.every((line) => line.requestId === 'log-check-1')).toBe(true);
  });

  it('AC-23 the error log line of a failed request has the same requestId as the body', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/samples/boom').expect(500);

    expect(logLines.length).toBeGreaterThan(0);
    expect(logLines.every((line) => line.requestId === problem(res).requestId)).toBe(true);
  });

  it('ADR-0005 log lines carry no headers or bodies', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/samples')
      .set('Authorization', 'Bearer secret-token')
      .send(VALID_BODY)
      .expect(201);

    const serialized = JSON.stringify(logLines);
    expect(serialized).not.toContain('secret-token');
    expect(serialized).not.toContain('Oil change');
  });

  it.each([
    [
      'missing field',
      { vehicleId: VALID_BODY.vehicleId, startTime: VALID_BODY.startTime },
      ['name'],
    ],
    ['non-UUID id', { ...VALID_BODY, vehicleId: 'not-a-uuid' }, ['vehicleId']],
    ['unparsable date', { ...VALID_BODY, startTime: '2027-13-45 9am' }, ['startTime']],
    ['unknown extra property', { ...VALID_BODY, isAdmin: true }, ['isAdmin']],
  ])(
    'AC-14 %s → 400 VALIDATION_ERROR with errors[] naming the field',
    async (_case, body, fields) => {
      const res = await request(app.getHttpServer()).post('/api/v1/samples').send(body).expect(400);

      expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
      expect(problem(res).code).toBe('VALIDATION_ERROR');
      expect(problem(res).errors?.map((e) => e.field)).toEqual(fields);
      expect(problem(res).requestId).toBe(res.headers['x-request-id']);
    },
  );

  it('AC-14 malformed JSON body → 400 VALIDATION_ERROR without echoing the body', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/samples')
      .set('Content-Type', 'application/json')
      .send('{"name": "secret-fragment",')
      .expect(400);

    expect(problem(res).code).toBe('VALIDATION_ERROR');
    expect(JSON.stringify(res.body)).not.toContain('secret-fragment');
  });

  it('FR-9 unknown route → 404 ROUTE_NOT_FOUND problem+json with type about:blank and requestId', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/does-not-exist').expect(404);

    expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(res.body).toEqual({
      type: 'about:blank',
      title: 'Not Found',
      status: 404,
      detail: expect.any(String) as string,
      code: 'ROUTE_NOT_FOUND',
      requestId: res.headers['x-request-id'],
    });
  });

  it.each([
    ['outside the /api/v1 prefix', 'get', '/does-not-exist'],
    ['a stretch endpoint not built yet', 'get', '/metrics'],
    ['under an excluded path', 'get', '/health/unknown'],
    ['a wrong method on an excluded route', 'post', '/health/live'],
  ] as const)(
    'FR-9 AC-23 unknown route %s → 404 ROUTE_NOT_FOUND problem+json with X-Request-Id',
    async (_, method, path) => {
      const res = await request(app.getHttpServer())
        [method](path)
        .set('X-Request-Id', 'outside-1')
        .expect(404);

      expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
      expect(res.headers['x-request-id']).toBe('outside-1');
      expect(res.body).toMatchObject({
        status: 404,
        code: 'ROUTE_NOT_FOUND',
        requestId: 'outside-1',
      });
    },
  );

  describe('CORS (spec §7 Security, AC-27)', () => {
    const ALLOWED = 'http://localhost:5173'; // CORS_ORIGINS default

    it('AC-27 an allowed origin gets Access-Control-Allow-Origin and the exposed headers', async () => {
      const res = await request(app.getHttpServer())
        .get('/health/live')
        .set('Origin', ALLOWED)
        .expect(200);

      expect(res.headers['access-control-allow-origin']).toBe(ALLOWED);
      expect(res.headers['access-control-expose-headers']).toMatch(/X-Request-Id/);
    });

    it('AC-27 a preflight for a JSON POST with Idempotency-Key from an allowed origin is answered', async () => {
      const res = await request(app.getHttpServer())
        .options('/api/v1/appointments')
        .set('Origin', ALLOWED)
        .set('Access-Control-Request-Method', 'POST')
        .set('Access-Control-Request-Headers', 'content-type,idempotency-key')
        .expect(204);

      expect(res.headers['access-control-allow-origin']).toBe(ALLOWED);
      expect(res.headers['access-control-allow-methods']).toMatch(/POST/);
      expect(res.headers['access-control-allow-headers']?.toLowerCase()).toMatch(/idempotency-key/);
    });

    it('AC-27 another origin gets no Access-Control-Allow-Origin', async () => {
      const res = await request(app.getHttpServer())
        .get('/health/live')
        .set('Origin', 'https://evil.example.com');

      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    });
  });

  it('FR-9 unexpected error → 500 INTERNAL_ERROR with no stack trace or SQL', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/samples/boom').expect(500);
    const serialized = JSON.stringify(res.body);

    expect(problem(res).code).toBe('INTERNAL_ERROR');
    expect(serialized).not.toContain('SELECT');
    expect(serialized).not.toContain('.ts:');
  });
});
