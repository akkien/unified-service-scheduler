import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

/** Path of `GET /api/v1/appointments/{id}` (spec FR-4); a malformed id is a `400 VALIDATION_ERROR` naming `id` (AC-18). */
export class AppointmentIdParams {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('all')
  readonly id!: string;
}
