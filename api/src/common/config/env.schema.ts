import { z } from 'zod';

const port = z.coerce.number().int().min(1).max(65535);
const positiveInt = z.coerce.number().int().positive();
const nonNegativeInt = z.coerce.number().int().nonnegative();
/** Slots repeat every hour on the local clock only when the granularity divides 60 (spec A-13, A-20). */
const divisorOf60 = positiveInt.refine((minutes) => 60 % minutes === 0, {
  error: 'must divide 60 (1, 2, 3, 4, 5, 6, 10, 12, 15, 20, 30 or 60)',
});
/**
 * A browser `Origin` is `scheme://host[:port]` — never a path, query or fragment, never a trailing slash. Values are normalised to that form
 * (`http://localhost:5173/` and `HTTP://LOCALHOST:5173` both become `http://localhost:5173`, which CORS compares exactly); a value with a
 * path, query or fragment is a misconfiguration and fails at startup instead of silently blocking the page (spec §7 Security).
 */
const origin = z
  .url()
  .refine(
    (value) => {
      // Zod 4 still runs refinements after z.url() failed; that value is already reported.
      if (!URL.canParse(value)) return true;
      const url = new URL(value);
      return url.pathname === '/' && url.search === '' && url.hash === '';
    },
    { error: 'must be an origin like http://localhost:5173 (no path, query or fragment)' },
  )
  .transform((value) => new URL(value).origin);
const commaSeparatedOrigins = z
  .string()
  .transform((value) =>
    value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  )
  .pipe(z.array(origin));

/**
 * Every key in `.env.example`, validated at startup (spec A-20). Non-secret keys default to the
 * `.env.example` values; DATABASE_URL has no default because it carries credentials.
 * POSTGRES_* are consumed by docker-compose only, so they are optional here but checked when set.
 */
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: port.default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  CORS_ORIGINS: commaSeparatedOrigins.default(['http://localhost:5173']),

  POSTGRES_USER: z.string().min(1).optional(),
  POSTGRES_PASSWORD: z.string().min(1).optional(),
  POSTGRES_DB: z.string().min(1).optional(),
  POSTGRES_PORT: port.optional(),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),

  BOOKING_SLOT_GRANULARITY_MINUTES: divisorOf60.default(15),
  BOOKING_MIN_LEAD_MINUTES: nonNegativeInt.default(30),
  BOOKING_HORIZON_DAYS: positiveInt.default(90),
  BOOKING_MAX_ALLOCATION_ATTEMPTS: positiveInt.default(3),

  OTEL_SDK_DISABLED: z.stringbool().default(false),
  OTEL_SERVICE_NAME: z.string().min(1).default('unified-service-scheduler-api'),
  OTEL_EXPORTER_OTLP_ENDPOINT: z.url().default('http://localhost:4318'),
});

export type Env = z.infer<typeof envSchema>;
