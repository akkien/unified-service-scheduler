import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/configure-app';
import { setupSwagger } from '../src/docs/swagger';

interface OpenApiDocument {
  openapi: string;
  paths: Record<string, Record<string, { responses: Record<string, unknown> }>>;
  components: { schemas: Record<string, { required?: string[] }> };
}

/** Swagger needs no database: Prisma connects lazily, so a placeholder URL is enough (FR-10, ADR-0004). */
describe('API docs (e2e, FR-10)', () => {
  const originalEnv = process.env;
  let app: INestApplication<App>;
  let document: OpenApiDocument;

  beforeAll(async () => {
    process.env = {
      ...originalEnv,
      DATABASE_URL: 'postgresql://unused:unused@127.0.0.1:1/unused',
    };
    const moduleRef = await Test.createTestingModule({
      imports: [
        AppModule.forRoot({ ignoreEnvFile: true, logDestination: { write: () => undefined } }),
      ],
    }).compile();
    app = moduleRef.createNestApplication<INestApplication<App>>();
    configureApp(app);
    setupSwagger(app);
    await app.init();
    const response = await request(app.getHttpServer()).get('/docs-json');
    expect(response.status).toBe(200);
    document = response.body as OpenApiDocument;
  });

  afterAll(async () => {
    await app.close();
    process.env = originalEnv;
  });

  it('FR-10 /docs serves the Swagger UI', async () => {
    const response = await request(app.getHttpServer()).get('/docs');

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toMatch(/text\/html/);
  });

  it('FR-10 /docs-json is an OpenAPI 3 document listing every endpoint', () => {
    expect(document.openapi).toMatch(/^3\./);
    expect(Object.keys(document.paths).sort()).toEqual([
      '/api/v1/appointments',
      '/api/v1/customers',
      '/api/v1/dealerships',
      '/api/v1/service-types',
      '/health/live',
      '/health/ready',
    ]);
  });

  it('FR-1 POST /api/v1/appointments documents the body, 201 and every problem status', () => {
    const post = document.paths['/api/v1/appointments']?.post;

    expect(Object.keys(post?.responses ?? {}).sort()).toEqual([
      '201',
      '400',
      '404',
      '409',
      '422',
      '500',
    ]);
    expect(document.components.schemas.CreateAppointmentDto?.required?.sort()).toEqual([
      'customerId',
      'dealershipId',
      'serviceTypeId',
      'startTime',
      'vehicleId',
    ]);
  });

  it('FR-9 error responses use the shared problem+json schema', () => {
    const response = document.paths['/api/v1/appointments']?.post?.responses['409'];

    expect(JSON.stringify(response)).toContain('application/problem+json');
    expect(JSON.stringify(response)).toContain('#/components/schemas/ProblemDetails"');
  });

  it('FR-9 every operation documents 500 INTERNAL_ERROR', () => {
    const operations = Object.values(document.paths).flatMap((path) => Object.values(path));

    expect(operations.length).toBe(6);
    for (const operation of operations) {
      expect(Object.keys(operation.responses)).toContain('500');
    }
  });

  it('ADR-0004 public schema names carry no Doc suffix', () => {
    expect(Object.keys(document.components.schemas).filter((name) => name.endsWith('Doc'))).toEqual(
      [],
    );
    expect(Object.keys(document.components.schemas)).toEqual(
      expect.arrayContaining(['Appointment', 'ProblemDetails', 'DealershipList', 'HealthStatus']),
    );
  });

  it('FR-10 /health/ready documents the 503 problem', () => {
    expect(Object.keys(document.paths['/health/ready']?.get?.responses ?? {}).sort()).toEqual([
      '200',
      '500',
      '503',
    ]);
  });
});
