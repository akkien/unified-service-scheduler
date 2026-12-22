import type { INestApplication } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import { bookingOutcomeMiddleware } from './observability/booking-outcome/booking-outcome.middleware';

export const API_PREFIX = 'api/v1';

/** App-level settings shared by `main.ts` and e2e tests. Operations endpoints are not versioned (spec FR-10). */
export function configureApp(app: INestApplication): void {
  const logger = app.get(Logger);
  app.useLogger(logger);
  // Before Nest's body parser (registered at init), so the booking outcome log also sees malformed JSON (spec AC-28).
  app.use(bookingOutcomeMiddleware(`/${API_PREFIX}/appointments`, logger));
  app.setGlobalPrefix(API_PREFIX, { exclude: ['health/live', 'health/ready'] });
}
