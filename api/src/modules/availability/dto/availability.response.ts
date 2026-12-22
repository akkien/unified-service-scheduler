import { ApiProperty, ApiSchema } from '@nestjs/swagger';
import type { AssertSameKeys } from '../../../docs/same-keys';
import type { Availability } from '../availability.service';

export interface SlotResponse {
  startTime: string;
  endTime: string;
}

/** Spec FR-11: `{ data, date, timeZone }`; UTC instants, no bay / technician (assigned at booking, A-09). */
export interface AvailabilityResponse {
  data: SlotResponse[];
  date: string;
  timeZone: string;
}

export function toAvailabilityResponse(availability: Availability): AvailabilityResponse {
  return {
    data: availability.slots.map((slot) => ({
      startTime: slot.start.toISOString(),
      endTime: slot.end.toISOString(),
    })),
    date: availability.date,
    timeZone: availability.timeZone,
  };
}

/** OpenAPI schema of {@link SlotResponse}. Documentation only. */
@ApiSchema({ name: 'Slot' })
export class SlotDoc implements SlotResponse {
  @ApiProperty({ format: 'date-time', example: '2027-01-11T09:00:00.000Z', description: 'UTC' })
  startTime!: string;

  @ApiProperty({
    format: 'date-time',
    example: '2027-01-11T10:00:00.000Z',
    description: 'UTC; start + duration',
  })
  endTime!: string;
}

/** OpenAPI schema of {@link AvailabilityResponse}. Documentation only. */
@ApiSchema({ name: 'Availability' })
export class AvailabilityDoc implements AvailabilityResponse {
  @ApiProperty({
    type: [SlotDoc],
    description: 'Bookable starts, ascending; advisory — a booking still decides',
  })
  data!: SlotDoc[];

  @ApiProperty({ format: 'date', example: '2027-01-11', description: 'The local date asked for' })
  date!: string;

  @ApiProperty({ example: 'Europe/London', description: 'Dealership IANA time zone (A-11)' })
  timeZone!: string;
}

export type SlotDocKeys = AssertSameKeys<SlotDoc, SlotResponse>;
export type AvailabilityDocKeys = AssertSameKeys<AvailabilityDoc, AvailabilityResponse>;
