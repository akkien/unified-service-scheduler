import type { ServerResponse } from 'node:http';
import { Body, Controller, HttpCode, HttpStatus, Post, Res } from '@nestjs/common';
import { ApiCreatedResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { DateTime } from 'luxon';
import { ERROR_CODES as E } from '../../common/errors/error-codes';
import { API_PREFIX } from '../../configure-app';
import { ApiProblemResponses } from '../../docs/api-problem-responses';
import { type BookAppointmentCommand, BookingService } from './booking.service';
import { type AppointmentResponse, toAppointmentResponse } from './dto/appointment.response';
import { AppointmentResponseDoc } from './dto/appointment.response.doc';
import { CreateAppointmentDto } from './dto/create-appointment.dto';

/** Booking over HTTP (spec FR-1). Thin: validate → BookingService → map (ADR-0003). */
@ApiTags('appointments')
@Controller('appointments')
export class AppointmentsController {
  constructor(private readonly booking: BookingService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Book a service appointment',
    description:
      'Assigns the lowest-code free bay and qualified technician for [start, start + duration). ' +
      'Checks run in the FR-2 order; the first failing one decides the error.',
  })
  @ApiCreatedResponse({
    type: AppointmentResponseDoc,
    headers: {
      Location: { description: 'URL of the new appointment', schema: { type: 'string' } },
    },
  })
  @ApiProblemResponses(
    { status: 400, codes: [E.VALIDATION_ERROR] },
    {
      status: 404,
      codes: [
        E.DEALERSHIP_NOT_FOUND,
        E.SERVICE_TYPE_NOT_FOUND,
        E.CUSTOMER_NOT_FOUND,
        E.VEHICLE_NOT_FOUND,
      ],
    },
    {
      status: 409,
      codes: [
        E.VEHICLE_ALREADY_BOOKED,
        E.NO_BAY_AVAILABLE,
        E.NO_QUALIFIED_TECHNICIAN_AVAILABLE,
        E.CONCURRENT_BOOKING_CONFLICT,
      ],
    },
    {
      status: 422,
      codes: [
        E.VEHICLE_NOT_OWNED_BY_CUSTOMER,
        E.START_TIME_IN_PAST,
        E.START_TIME_TOO_SOON,
        E.START_TIME_TOO_FAR,
        E.START_TIME_NOT_ALIGNED,
        E.OUTSIDE_OPENING_HOURS,
        E.SERVICE_NOT_SUPPORTED_AT_DEALERSHIP,
      ],
    },
  )
  async create(
    @Body() body: CreateAppointmentDto,
    @Res({ passthrough: true }) response: ServerResponse,
  ): Promise<AppointmentResponse> {
    const booked = await this.booking.book(toCommand(body));
    response.setHeader('Location', `/${API_PREFIX}/appointments/${booked.id}`);
    return toAppointmentResponse(booked);
  }
}

/** Conversion only: `@IsOffsetDateTime` has already validated `startTime` (ADR-0007). */
function toCommand(body: CreateAppointmentDto): BookAppointmentCommand {
  return {
    dealershipId: body.dealershipId,
    serviceTypeId: body.serviceTypeId,
    customerId: body.customerId,
    vehicleId: body.vehicleId,
    startTime: DateTime.fromISO(body.startTime, { setZone: true }).toJSDate(),
  };
}
