import type { INestApplication } from '@nestjs/common';
import { Logger } from 'nestjs-pino';

export const API_PREFIX = 'api/v1';

/** App-level settings shared by `main.ts` and e2e tests. Operations endpoints are not versioned (spec FR-10). */
export function configureApp(app: INestApplication): void {
  app.useLogger(app.get(Logger));
  app.setGlobalPrefix(API_PREFIX, { exclude: ['health/live', 'health/ready'] });
}
