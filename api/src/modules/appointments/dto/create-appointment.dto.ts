import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';
import { IsOffsetDateTime } from './is-offset-date-time';

/** Body of `POST /api/v1/appointments` (spec FR-1). Unknown properties are rejected by the global pipe (AC-14). */
export class CreateAppointmentDto {
  @ApiProperty({ format: 'uuid', example: '10000000-0000-4000-8000-000000000001' })
  @IsUUID('all')
  readonly dealershipId!: string;

  @ApiProperty({ format: 'uuid', example: '20000000-0000-4000-8000-000000000001' })
  @IsUUID('all')
  readonly serviceTypeId!: string;

  @ApiProperty({ format: 'uuid', example: '30000000-0000-4000-8000-000000000001' })
  @IsUUID('all')
  readonly customerId!: string;

  @ApiProperty({ format: 'uuid', example: '40000000-0000-4000-8000-000000000001' })
  @IsUUID('all')
  readonly vehicleId!: string;

  @ApiProperty({
    format: 'date-time',
    example: '2027-01-11T09:00:00+00:00',
    description:
      "ISO-8601 with an explicit offset (`Z` or `±hh:mm`). Must be on a 15-minute boundary in the dealership's local time, " +
      'at least 30 minutes and at most 90 days ahead, and fit the opening hours (A-11 – A-15).',
  })
  @IsOffsetDateTime()
  readonly startTime!: string;
}
