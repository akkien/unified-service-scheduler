import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsUUID, ValidateBy, type ValidationArguments } from 'class-validator';
import { DateTime } from 'luxon';
import { APPOINTMENT_STATUSES, type AppointmentStatus } from '../appointment-view';
import { IsOffsetDateTime, isOffsetDateTime } from './is-offset-date-time';

/** Longest list window (spec FR-5): an absolute 31 × 24 h, like A-15's horizon, not calendar days in a zone. */
export const MAX_LIST_WINDOW_DAYS = 31;
const MAX_LIST_WINDOW_MS = MAX_LIST_WINDOW_DAYS * 24 * 60 * 60 * 1000;

const OFFSET_NOTE =
  'ISO-8601 with an explicit offset (`Z` or `±hh:mm`; encode `+` as `%2B` in a URL).';

/**
 * `to` must be after `from` and at most {@link MAX_LIST_WINDOW_DAYS} days later, compared as instants (ADR-0007). Skipped while
 * either value is malformed: that field reports its own error.
 */
function IsWindowEnd(): PropertyDecorator {
  return ValidateBy({
    name: 'isWindowEnd',
    validator: {
      validate: (to: unknown, args?: ValidationArguments) => {
        const { from } = (args?.object ?? {}) as { from?: unknown };
        if (!isOffsetDateTime(from) || !isOffsetDateTime(to)) return true;
        const length = DateTime.fromISO(to).toMillis() - DateTime.fromISO(from).toMillis();
        return length > 0 && length <= MAX_LIST_WINDOW_MS;
      },
      defaultMessage: () =>
        `$property must be after from and at most ${String(MAX_LIST_WINDOW_DAYS)} days later`,
    },
  });
}

/**
 * Query of `GET /api/v1/appointments` (spec FR-5): the dealership's appointments **starting** in `[from, to)`. Filters are
 * optional, one value each (a repeated parameter is an array and fails), combined with AND. Unknown parameters are rejected by
 * the global pipe.
 */
export class ListAppointmentsQuery {
  @ApiProperty({ format: 'uuid', example: '10000000-0000-4000-8000-000000000001' })
  @IsUUID('all')
  readonly dealershipId!: string;

  @ApiProperty({
    format: 'date-time',
    example: '2027-01-11T00:00:00Z',
    description: `Window start, inclusive: appointments with startTime ≥ from. ${OFFSET_NOTE}`,
  })
  @IsOffsetDateTime()
  readonly from!: string;

  @ApiProperty({
    format: 'date-time',
    example: '2027-01-12T00:00:00Z',
    description: `Window end, exclusive: startTime < to. After from, at most ${String(MAX_LIST_WINDOW_DAYS)} days later. ${OFFSET_NOTE}`,
  })
  @IsOffsetDateTime()
  @IsWindowEnd()
  readonly to!: string;

  @ApiPropertyOptional({ enum: APPOINTMENT_STATUSES, description: 'Default: both statuses' })
  @IsOptional()
  @IsIn(APPOINTMENT_STATUSES)
  readonly status?: AppointmentStatus;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('all')
  readonly serviceTypeId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('all')
  readonly serviceBayId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('all')
  readonly technicianId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('all')
  readonly customerId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('all')
  readonly vehicleId?: string;
}
