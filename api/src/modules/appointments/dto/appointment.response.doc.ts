import { ApiProperty, ApiSchema } from '@nestjs/swagger';
import type { AssertSameKeys } from '../../../docs/same-keys';
import type { AssignedResource } from '../booked-appointment';
import type { AppointmentResponse } from './appointment.response';

/** OpenAPI schema of {@link AssignedResource}. Documentation only. */
@ApiSchema({ name: 'AssignedResource' })
export class AssignedResourceDoc implements AssignedResource {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'BAY-01' })
  code!: string;

  @ApiProperty({ example: 'Bay 1' })
  name!: string;
}

/** OpenAPI schema of {@link AppointmentResponse}; `implements` keeps it in sync. Documentation only. */
@ApiSchema({ name: 'Appointment' })
export class AppointmentResponseDoc implements AppointmentResponse {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: ['CONFIRMED', 'CANCELLED'], example: 'CONFIRMED' })
  status!: 'CONFIRMED' | 'CANCELLED';

  @ApiProperty({ format: 'uuid' })
  dealershipId!: string;

  @ApiProperty({ format: 'uuid' })
  customerId!: string;

  @ApiProperty({ format: 'uuid' })
  vehicleId!: string;

  @ApiProperty({ format: 'uuid' })
  serviceTypeId!: string;

  @ApiProperty({ type: AssignedResourceDoc, description: 'Lowest-code free bay (A-09)' })
  serviceBay!: AssignedResourceDoc;

  @ApiProperty({
    type: AssignedResourceDoc,
    description: 'Lowest-code free qualified technician (A-09)',
  })
  technician!: AssignedResourceDoc;

  @ApiProperty({ format: 'date-time', example: '2027-01-11T09:00:00.000Z', description: 'UTC' })
  startTime!: string;

  @ApiProperty({
    format: 'date-time',
    example: '2027-01-11T10:00:00.000Z',
    description: 'UTC; start + duration',
  })
  endTime!: string;

  @ApiProperty({ example: 'Europe/London', description: 'Dealership IANA time zone (A-11)' })
  timeZone!: string;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true, example: null })
  cancelledAt!: string | null;
}

export type AssignedResourceDocKeys = AssertSameKeys<AssignedResourceDoc, AssignedResource>;
export type AppointmentResponseDocKeys = AssertSameKeys<
  AppointmentResponseDoc,
  AppointmentResponse
>;
