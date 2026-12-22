import { Controller, Get } from '@nestjs/common';

export interface HealthStatus {
  status: 'ok';
}

/** Spec FR-10 / AC-25; not versioned under `/api/v1`. */
@Controller('health')
export class HealthController {
  @Get('live')
  live(): HealthStatus {
    return { status: 'ok' };
  }

  /** Stub: the database ping (and `503` when unreachable) arrives with `database-schema`. */
  @Get('ready')
  ready(): HealthStatus {
    return { status: 'ok' };
  }
}
