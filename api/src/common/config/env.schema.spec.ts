import { envSchema } from './env.schema';

const EXAMPLE_ENV = {
  NODE_ENV: 'development',
  PORT: '3000',
  LOG_LEVEL: 'info',
  CORS_ORIGINS: 'http://localhost:5173',
  POSTGRES_USER: 'scheduler',
  POSTGRES_PASSWORD: 'change-me-local-only',
  POSTGRES_DB: 'scheduler',
  POSTGRES_PORT: '5432',
  DATABASE_URL:
    'postgresql://scheduler:change-me-local-only@localhost:5432/scheduler?schema=public',
  BOOKING_SLOT_GRANULARITY_MINUTES: '15',
  BOOKING_MIN_LEAD_MINUTES: '30',
  BOOKING_HORIZON_DAYS: '90',
  BOOKING_MAX_ALLOCATION_ATTEMPTS: '3',
  OTEL_SDK_DISABLED: 'false',
  OTEL_SERVICE_NAME: 'unified-service-scheduler-api',
  OTEL_EXPORTER_OTLP_ENDPOINT: 'http://localhost:4318',
};

/** Top-level env keys that failed validation (a list item error such as `CORS_ORIGINS.1` counts as `CORS_ORIGINS`). */
const failingKeys = (env: Record<string, string | undefined>): string[] => {
  const result = envSchema.safeParse(env);
  return result.success
    ? []
    : [...new Set(result.error.issues.map((issue) => String(issue.path[0])))];
};

describe('envSchema', () => {
  it('accepts the .env.example values and parses them into typed values', () => {
    const env = envSchema.parse(EXAMPLE_ENV);

    expect(env).toEqual({
      NODE_ENV: 'development',
      PORT: 3000,
      LOG_LEVEL: 'info',
      CORS_ORIGINS: ['http://localhost:5173'],
      POSTGRES_USER: 'scheduler',
      POSTGRES_PASSWORD: 'change-me-local-only',
      POSTGRES_DB: 'scheduler',
      POSTGRES_PORT: 5432,
      DATABASE_URL: EXAMPLE_ENV.DATABASE_URL,
      BOOKING_SLOT_GRANULARITY_MINUTES: 15,
      BOOKING_MIN_LEAD_MINUTES: 30,
      BOOKING_HORIZON_DAYS: 90,
      BOOKING_MAX_ALLOCATION_ATTEMPTS: 3,
      OTEL_SDK_DISABLED: false,
      OTEL_SERVICE_NAME: 'unified-service-scheduler-api',
      OTEL_EXPORTER_OTLP_ENDPOINT: 'http://localhost:4318',
    });
  });

  it('applies the A-20 booking rule defaults when the keys are absent', () => {
    const env = envSchema.parse({ DATABASE_URL: EXAMPLE_ENV.DATABASE_URL });

    expect(env.BOOKING_SLOT_GRANULARITY_MINUTES).toBe(15);
    expect(env.BOOKING_MIN_LEAD_MINUTES).toBe(30);
    expect(env.BOOKING_HORIZON_DAYS).toBe(90);
    expect(env.BOOKING_MAX_ALLOCATION_ATTEMPTS).toBe(3);
  });

  it('applies the non-secret defaults when optional keys are absent', () => {
    const env = envSchema.parse({ DATABASE_URL: EXAMPLE_ENV.DATABASE_URL });

    expect(env.NODE_ENV).toBe('development');
    expect(env.PORT).toBe(3000);
    expect(env.LOG_LEVEL).toBe('info');
    expect(env.POSTGRES_PASSWORD).toBeUndefined();
  });

  it.each(['1', '5', '10', '20', '30', '60'])(
    'A-20 accepts BOOKING_SLOT_GRANULARITY_MINUTES=%s (divides 60)',
    (value) => {
      expect(
        envSchema.parse({ ...EXAMPLE_ENV, BOOKING_SLOT_GRANULARITY_MINUTES: value })
          .BOOKING_SLOT_GRANULARITY_MINUTES,
      ).toBe(Number(value));
    },
  );

  it.each(['7', '45', '90'])(
    'A-20 rejects BOOKING_SLOT_GRANULARITY_MINUTES=%s (does not divide 60)',
    (value) => {
      expect(failingKeys({ ...EXAMPLE_ENV, BOOKING_SLOT_GRANULARITY_MINUTES: value })).toEqual([
        'BOOKING_SLOT_GRANULARITY_MINUTES',
      ]);
    },
  );

  it('A-15 accepts BOOKING_MIN_LEAD_MINUTES=0 (lead time rule disabled)', () => {
    expect(
      envSchema.parse({ ...EXAMPLE_ENV, BOOKING_MIN_LEAD_MINUTES: '0' }).BOOKING_MIN_LEAD_MINUTES,
    ).toBe(0);
  });

  it.each(['-1', '7.5', 'thirty'])('A-15 rejects BOOKING_MIN_LEAD_MINUTES=%s', (value) => {
    expect(failingKeys({ ...EXAMPLE_ENV, BOOKING_MIN_LEAD_MINUTES: value })).toEqual([
      'BOOKING_MIN_LEAD_MINUTES',
    ]);
  });

  it('splits CORS_ORIGINS on commas and trims each origin', () => {
    const env = envSchema.parse({
      ...EXAMPLE_ENV,
      CORS_ORIGINS: 'http://localhost:5173, https://demo.example.com',
    });

    expect(env.CORS_ORIGINS).toEqual(['http://localhost:5173', 'https://demo.example.com']);
  });

  it.each([
    ['a trailing slash', 'http://localhost:5173/'],
    ['upper case', 'HTTP://LOCALHOST:5173'],
    ['no trailing slash', 'http://localhost:5173'],
  ])('AC-27 normalises a CORS origin with %s to the browser Origin form', (_, value) => {
    expect(envSchema.parse({ ...EXAMPLE_ENV, CORS_ORIGINS: value }).CORS_ORIGINS).toEqual([
      'http://localhost:5173',
    ]);
  });

  it.each([
    'http://localhost:5173/app',
    'http://localhost:5173/?x=1',
    'http://localhost:5173/#top',
  ])('AC-27 rejects CORS_ORIGINS=%s: an origin has no path, query or fragment', (value) => {
    expect(failingKeys({ ...EXAMPLE_ENV, CORS_ORIGINS: value })).toEqual(['CORS_ORIGINS']);
  });

  it('rejects a missing DATABASE_URL', () => {
    expect(failingKeys({ ...EXAMPLE_ENV, DATABASE_URL: undefined })).toEqual(['DATABASE_URL']);
  });

  it.each(['not-a-url', 'mysql://user:pw@localhost:3306/db'])(
    'rejects DATABASE_URL %s that is not a PostgreSQL URL',
    (value) => {
      expect(failingKeys({ ...EXAMPLE_ENV, DATABASE_URL: value })).toEqual(['DATABASE_URL']);
    },
  );

  it.each([
    ['BOOKING_SLOT_GRANULARITY_MINUTES', '0'],
    ['BOOKING_SLOT_GRANULARITY_MINUTES', '7.5'],
    ['BOOKING_HORIZON_DAYS', '-1'],
    ['BOOKING_HORIZON_DAYS', 'ninety'],
    ['BOOKING_MAX_ALLOCATION_ATTEMPTS', '0'],
    ['PORT', '70000'],
    ['POSTGRES_PORT', 'abc'],
  ])('rejects %s=%s that is not a positive integer in range', (key, value) => {
    expect(failingKeys({ ...EXAMPLE_ENV, [key]: value })).toEqual([key]);
  });

  it.each([
    ['NODE_ENV', 'staging'],
    ['LOG_LEVEL', 'verbose'],
    ['OTEL_SDK_DISABLED', 'maybe'],
    ['OTEL_EXPORTER_OTLP_ENDPOINT', 'localhost'],
    ['CORS_ORIGINS', 'http://localhost:5173,not-a-url'],
    ['OTEL_SERVICE_NAME', ''],
  ])('rejects %s=%s', (key, value) => {
    expect(failingKeys({ ...EXAMPLE_ENV, [key]: value })).toEqual([key]);
  });

  it('reports every invalid key at once, not only the first', () => {
    expect(
      failingKeys({ ...EXAMPLE_ENV, PORT: 'x', NODE_ENV: 'staging', DATABASE_URL: undefined }),
    ).toEqual(expect.arrayContaining(['PORT', 'NODE_ENV', 'DATABASE_URL']));
  });
});
