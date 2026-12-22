import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/configure-app';
import { setupSwagger } from '../src/docs/swagger';

interface OpenApiOperation {
  responses: Record<string, unknown>;
  parameters?: { name: string; in: string; required?: boolean }[];
}

interface OpenApiDocument {
  openapi: string;
  paths: Record<string, Record<string, OpenApiOperation>>;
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
      '/api/v1/appointments/{id}',
      '/api/v1/appointments/{id}/cancel',
      '/api/v1/availability',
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

  it('AC-18 GET /api/v1/appointments/{id} documents the id path parameter, 200, 400 and 404', () => {
    const operation = document.paths['/api/v1/appointments/{id}']?.get;

    expect(Object.keys(operation?.responses ?? {}).sort()).toEqual(['200', '400', '404', '500']);
    expect(operation?.parameters).toEqual([
      expect.objectContaining({ name: 'id', in: 'path', required: true }),
    ]);
  });

  it('AC-20 AC-21 POST /api/v1/appointments/{id}/cancel documents the id path parameter, 200 and every problem status', () => {
    const operation = document.paths['/api/v1/appointments/{id}/cancel']?.post;

    expect(Object.keys(operation?.responses ?? {}).sort()).toEqual([
      '200',
      '400',
      '404',
      '409',
      '422',
      '500',
    ]);
    expect(operation?.parameters).toEqual([
      expect.objectContaining({ name: 'id', in: 'path', required: true }),
    ]);
  });

  it('AC-19 GET /api/v1/appointments documents the query parameters, 200, 400 and 404', () => {
    const operation = document.paths['/api/v1/appointments']?.get;

    expect(Object.keys(operation?.responses ?? {}).sort()).toEqual(['200', '400', '404', '500']);
    expect(
      operation?.parameters
        ?.filter((parameter) => parameter.in === 'query')
        .map(({ name, required }) => `${name}${required === true ? '*' : ''}`)
        .sort(),
    ).toEqual([
      'customerId',
      'dealershipId*',
      'from*',
      'serviceBayId',
      'serviceTypeId',
      'status',
      'technicianId',
      'to*',
      'vehicleId',
    ]);
    expect(Object.keys(document.components.schemas)).toContain('AppointmentList');
  });

  it('AC-17 POST /api/v1/appointments documents the optional Idempotency-Key header, the replay header and IDEMPOTENCY_KEY_REUSED', () => {
    const post = document.paths['/api/v1/appointments']?.post;

    expect(post?.parameters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'Idempotency-Key',
          in: 'header',
          required: false,
          schema: expect.objectContaining({
            maxLength: 128,
            pattern: '^[\\x21-\\x7E]{1,128}$',
          }) as unknown,
        }),
      ]),
    );
    expect(JSON.stringify(post?.responses['201'])).toContain('Idempotent-Replayed');
    expect(JSON.stringify(post?.responses['422'])).toContain('IDEMPOTENCY_KEY_REUSED');
  });

  it('FR-9 error responses use the shared problem+json schema', () => {
    const response = document.paths['/api/v1/appointments']?.post?.responses['409'];

    expect(JSON.stringify(response)).toContain('application/problem+json');
    expect(JSON.stringify(response)).toContain('#/components/schemas/ProblemDetails"');
  });

  it('FR-9 every operation documents 500 INTERNAL_ERROR', () => {
    const operations = Object.values(document.paths).flatMap((path) => Object.values(path));

    expect(operations.length).toBe(10);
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

  describe('contract completeness (FR-10, ADR-0004)', () => {
    type Json = Record<string, unknown>;
    const operations = () =>
      Object.entries(document.paths).flatMap(([path, methods]) =>
        Object.entries(methods).map(([method, operation]) => ({
          name: `${method.toUpperCase()} ${path}`,
          operation: operation as unknown as Json,
        })),
      );
    /** A value is described when it has an example, a format, an enum, a reference or typed array items. */
    const described = (schema: Json | undefined): boolean =>
      (schema !== undefined &&
        ['example', 'format', 'enum', '$ref', 'allOf'].some((key) => key in schema)) ||
      (schema?.type === 'array' && schema.items !== undefined);

    it('FR-10 every operation has a summary, a description and a 2xx response with a schema', () => {
      const gaps = operations().flatMap(({ name, operation }) => {
        const responses = operation.responses as Record<string, Json>;
        const success = Object.entries(responses).find(([status]) => status.startsWith('2'))?.[1];
        const content = success?.content as Record<string, Json> | undefined;
        return [
          ...(typeof operation.summary === 'string' ? [] : [`${name}: summary`]),
          ...(typeof operation.description === 'string' ? [] : [`${name}: description`]),
          ...(content !== undefined &&
          Object.values(content).every((media) => media.schema !== undefined)
            ? []
            : [`${name}: 2xx schema`]),
        ];
      });

      expect(gaps).toEqual([]);
    });

    it('FR-9 FR-10 every problem status has one example per listed code: a problem+json body with that status and code', () => {
      const gaps = operations().flatMap(({ name, operation }) =>
        Object.entries(operation.responses as Record<string, Json>)
          .filter(([status]) => Number(status) >= 400)
          .flatMap(([status, response]) => {
            const codes = [...String(response.description).matchAll(/`([A-Z_]+)`/g)].map(
              (m) => m[1] ?? '',
            );
            const media = (response.content as Record<string, Json> | undefined)?.[
              'application/problem+json'
            ];
            const examples = (media?.examples ?? {}) as Record<string, { value?: Json }>;
            return codes
              .filter((code) => {
                const value = examples[code]?.value;
                return (
                  value?.code !== code ||
                  value.status !== Number(status) ||
                  typeof value.title !== 'string'
                );
              })
              .map((code) => `${name} ${status}: ${code}`);
          }),
      );

      expect(operations().length).toBe(10);
      expect(gaps).toEqual([]);
    });

    it('FR-10 every parameter and every schema property has an example, a format, an enum or a reference', () => {
      const parameterGaps = operations().flatMap(({ name, operation }) =>
        ((operation.parameters ?? []) as Json[])
          .filter(
            (parameter) =>
              !('example' in parameter) && !described(parameter.schema as Json | undefined),
          )
          .map((parameter) => `${name}: ${String(parameter.name)}`),
      );
      const schemas = document.components.schemas as unknown as Record<
        string,
        { properties?: Record<string, Json> }
      >;
      const propertyGaps = Object.entries(schemas).flatMap(([schema, { properties = {} }]) =>
        Object.entries(properties)
          .filter(([, property]) => !described(property))
          .map(([property]) => `${schema}.${property}`),
      );

      expect([...parameterGaps, ...propertyGaps]).toEqual([]);
    });
  });
});
