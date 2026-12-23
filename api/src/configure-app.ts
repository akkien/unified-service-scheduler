import type { HttpServer, INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Logger } from 'nestjs-pino';
import type { Env } from './common/config/env.schema';
import { bookingOutcomeMiddleware } from './observability/booking-outcome/booking-outcome.middleware';
import { httpMetricsMiddleware } from './observability/metrics/http-metrics.middleware';
import { Metrics } from './observability/metrics/metrics';

export const API_PREFIX = 'api/v1';

/** App-level settings shared by `main.ts` and e2e tests. Operations endpoints are not versioned (spec FR-10). */
export function configureApp(app: INestApplication): void {
  const logger = app.get(Logger);
  app.useLogger(logger);
  const metrics = app.get(Metrics);
  // Both before Nest's body parser (registered at init), so requests it rejects (malformed JSON) are timed, logged and counted
  // (spec AC-24, AC-28).
  app.use(httpMetricsMiddleware(metrics));
  app.use(bookingOutcomeMiddleware(`/${API_PREFIX}/appointments`, logger, metrics));
  app.setGlobalPrefix(API_PREFIX, { exclude: ['health/live', 'health/ready', 'metrics'] });
  notFoundEverywhere(app);
  // Only the configured origins (the demo page, AC-27); spec §7 Security. Exposed headers let the page read ids and the replay flag.
  app.enableCors({
    origin: app.get<ConfigService<Env, true>>(ConfigService).get('CORS_ORIGINS', { infer: true }),
    methods: ['GET', 'POST'],
    allowedHeaders: ['Content-Type', 'Idempotency-Key', 'X-Request-Id'],
    exposedHeaders: ['Location', 'X-Request-Id', 'Idempotent-Replayed'],
  });
}

/**
 * Express mounts Nest's 404 handler under the global prefix only, so an unknown path outside `/api/v1` (e.g. `/foo`) got Express's
 * HTML 404 — no problem+json, no `X-Request-Id` (spec FR-9, AC-23). Nest registers the handler during `init()`; this mounts the same
 * handler once more at the root, after the prefix router, so every unknown route goes through the problem+json filter.
 */
function notFoundEverywhere(app: INestApplication): void {
  const adapter: HttpServer = app.getHttpAdapter();
  const register = adapter.setNotFoundHandler?.bind(adapter);
  if (register === undefined) return;
  adapter.setNotFoundHandler = (...args: Parameters<typeof register>) => {
    register(...args);
    const [handler, prefix] = args;
    // `Parameters` sees the last `use` overload, `(path, handler)`: index 1 is the handler type.
    if (prefix) adapter.use(handler as Parameters<HttpServer['use']>[1]);
  };
}
