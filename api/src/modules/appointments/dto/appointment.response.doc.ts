import { ApiProperty, ApiSchema } from '@nestjs/swagger';
import type { ListResponse } from '../../../common/http/list-response';
import type { AssertSameKeys } from '../../../docs/same-keys';
import {
  APPOINTMENT_STATUSES,
  type AppointmentStatus,
  type AssignedResource,
} from '../appointment-view';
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

  @ApiProperty({ enum: APPOINTMENT_STATUSES, example: 'CONFIRMED' })
  status!: AppointmentStatus;

  @ApiProperty({ format: 'uuid' })
  dealershipId!: string;

  @ApiProperty({ format: 'uuid' })
  customerId!: string;

  @ApiProperty({ format: 'uuid' })
  vehicleId!: string;

  @ApiProperty({ format: 'uuid' })
  serviceTypeId!: string;

  @ApiProperty({
    type: AssignedResourceDoc,
    description: 'Assigned bay (chosen per A-09 at booking)',
  })
  serviceBay!: AssignedResourceDoc;

  @ApiProperty({
    type: AssignedResourceDoc,
    description: 'Assigned qualified technician (chosen per A-09 at booking)',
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

/** OpenAPI schema of the list envelope of spec FR-5. Documentation only. */
@ApiSchema({ name: 'AppointmentList' })
export class AppointmentListDoc implements ListResponse<AppointmentResponse> {
  @ApiProperty({ type: [AppointmentResponseDoc], description: 'Sorted by startTime, then id' })
  data!: AppointmentResponseDoc[];
}

export type AssignedResourceDocKeys = AssertSameKeys<AssignedResourceDoc, AssignedResource>;
export type AppointmentResponseDocKeys = AssertSameKeys<
  AppointmentResponseDoc,
  AppointmentResponse
>;
export type AppointmentListDocKeys = AssertSameKeys<
  AppointmentListDoc,
  ListResponse<AppointmentResponse>
>;
