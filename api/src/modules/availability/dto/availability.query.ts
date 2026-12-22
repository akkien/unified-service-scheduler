import { ApiProperty } from '@nestjs/swagger';
import { IsUUID, ValidateBy } from 'class-validator';
import { DateTime } from 'luxon';

const LOCAL_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** `YYYY-MM-DD` that is a real calendar date (no time, no offset: it is the dealership's local date, FR-11). */
export function isLocalDate(value: unknown): value is string {
  return typeof value === 'string' && LOCAL_DATE.test(value) && DateTime.fromISO(value).isValid;
}

function IsLocalDate(): PropertyDecorator {
  return ValidateBy({
    name: 'isLocalDate',
    validator: {
      validate: (value: unknown) => isLocalDate(value),
      defaultMessage: () => '$property must be a calendar date YYYY-MM-DD',
    },
  });
}

/** Query of `GET /api/v1/availability` (spec FR-11). Unknown parameters are rejected by the global pipe. */
export class AvailabilityQueryDto {
  @ApiProperty({ format: 'uuid', example: '10000000-0000-4000-8000-000000000001' })
  @IsUUID('all')
  readonly dealershipId!: string;

  @ApiProperty({ format: 'uuid', example: '20000000-0000-4000-8000-000000000001' })
  @IsUUID('all')
  readonly serviceTypeId!: string;

  @ApiProperty({
    format: 'date',
    example: '2027-01-11',
    description: "The dealership's local calendar date (no time, no offset)",
  })
  @IsLocalDate()
  readonly date!: string;
}
