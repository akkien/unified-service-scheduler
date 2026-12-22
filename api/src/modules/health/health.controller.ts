import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiProperty, ApiSchema, ApiTags } from '@nestjs/swagger';
import type { AssertSameKeys } from '../../docs/same-keys';
import { ERROR_CODES } from '../../common/errors/error-codes';
import { ApiProblemResponses } from '../../docs/api-problem-responses';
import { PrismaService } from '../../prisma/prisma.service';
import { DatabaseUnavailableError } from './database-unavailable.error';

export interface HealthStatus {
  status: 'ok';
}

/** OpenAPI schema of {@link HealthStatus}. Documentation only. */
@ApiSchema({ name: 'HealthStatus' })
class HealthStatusDoc implements HealthStatus {
  @ApiProperty({ enum: ['ok'], example: 'ok' })
  status!: 'ok';
}

/** Spec FR-10 / AC-25; not versioned under `/api/v1`. */
@ApiTags('health')
@ApiProblemResponses()
@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  /** Process is up; never touches the database. */
  @Get('live')
  @ApiOperation({
    summary: 'Liveness: the process is up (no database check)',
    description:
      'For the container orchestrator: 200 while the process runs, even when the database is down (AC-25).',
  })
  @ApiOkResponse({ type: HealthStatusDoc })
  live(): HealthStatus {
    return { status: 'ok' };
  }

  /** Database reachable (`SELECT 1`) → 200; otherwise 503 `DATABASE_UNAVAILABLE`. */
  @Get('ready')
  @ApiOperation({
    summary: 'Readiness: the database answers SELECT 1',
    description:
      'For the load balancer: 503 DATABASE_UNAVAILABLE while the database is unreachable, so no traffic is sent (AC-25).',
  })
  @ApiOkResponse({ type: HealthStatusDoc })
  @ApiProblemResponses({ status: 503, codes: [ERROR_CODES.DATABASE_UNAVAILABLE] })
  async ready(): Promise<HealthStatus> {
    if (!(await this.prisma.isReachable())) {
      throw new DatabaseUnavailableError();
    }
    return { status: 'ok' };
  }
}

export type HealthStatusDocKeys = AssertSameKeys<HealthStatusDoc, HealthStatus>;
