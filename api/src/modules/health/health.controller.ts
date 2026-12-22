import { Controller, Get } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { DatabaseUnavailableError } from './database-unavailable.error';

export interface HealthStatus {
  status: 'ok';
}

/** Spec FR-10 / AC-25; not versioned under `/api/v1`. */
@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  /** Process is up; never touches the database. */
  @Get('live')
  live(): HealthStatus {
    return { status: 'ok' };
  }

  /** Database reachable (`SELECT 1`) → 200; otherwise 503 `DATABASE_UNAVAILABLE`. */
  @Get('ready')
  async ready(): Promise<HealthStatus> {
    if (!(await this.prisma.isReachable())) {
      throw new DatabaseUnavailableError();
    }
    return { status: 'ok' };
  }
}
