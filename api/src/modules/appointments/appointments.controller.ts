import type { ServerResponse } from 'node:http';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { DateTime } from 'luxon';
import { ERROR_CODES as E } from '../../common/errors/error-codes';
import { type ListResponse, toListResponse } from '../../common/http/list-response';
import { API_PREFIX } from '../../configure-app';
import { ApiProblemResponses } from '../../docs/api-problem-responses';
import { AppointmentQueryService } from './appointment-query.service';
import type { AppointmentCriteria } from './appointments.repository';
import { type BookAppointmentCommand, BookingService } from './booking.service';
import { CancellationService } from './cancellation.service';
import { AppointmentIdParams } from './dto/appointment-id.params';
import { type AppointmentResponse, toAppointmentResponse } from './dto/appointment.response';
import { AppointmentListDoc, AppointmentResponseDoc } from './dto/appointment.response.doc';
import { CreateAppointmentDto } from './dto/create-appointment.dto';
import { ListAppointmentsQuery } from './dto/list-appointments.query';

/** Appointments over HTTP: booking (FR-1), reads (FR-4, FR-5) and cancel (FR-6). Thin: validate → one service call → map (ADR-0003). */
@ApiTags('appointments')
@Controller('appointments')
export class AppointmentsController {
  constructor(
    private readonly booking: BookingService,
    private readonly queries: AppointmentQueryService,
    private readonly cancellation: CancellationService,
  ) {}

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

  @Get()
  @ApiOperation({
    summary: "List a dealership's appointments starting in a time window",
    description:
      'Appointments with from ≤ startTime < to (the end time is not considered), sorted by startTime, then id. ' +
      'Optional filters, one value each, combine with AND; an id that matches nothing gives an empty list.',
  })
  @ApiOkResponse({ type: AppointmentListDoc })
  @ApiProblemResponses(
    { status: 400, codes: [E.VALIDATION_ERROR] },
    { status: 404, codes: [E.DEALERSHIP_NOT_FOUND] },
  )
  async list(@Query() query: ListAppointmentsQuery): Promise<ListResponse<AppointmentResponse>> {
    const appointments = await this.queries.list(toCriteria(query));
    return toListResponse(appointments.map(toAppointmentResponse));
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Cancel a confirmed appointment before it starts',
    description:
      'CONFIRMED → CANCELLED at most once, even under concurrent requests; frees the bay, technician and vehicle slot at once. ' +
      'No request body (any body is ignored). An appointment both cancelled and started gets 409.',
  })
  @ApiOkResponse({ type: AppointmentResponseDoc })
  @ApiProblemResponses(
    { status: 400, codes: [E.VALIDATION_ERROR] },
    { status: 404, codes: [E.APPOINTMENT_NOT_FOUND] },
    { status: 409, codes: [E.APPOINTMENT_ALREADY_CANCELLED] },
    { status: 422, codes: [E.APPOINTMENT_ALREADY_STARTED] },
  )
  async cancel(@Param() params: AppointmentIdParams): Promise<AppointmentResponse> {
    return toAppointmentResponse(await this.cancellation.cancel(params.id));
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get an appointment by id' })
  @ApiOkResponse({ type: AppointmentResponseDoc })
  @ApiProblemResponses(
    { status: 400, codes: [E.VALIDATION_ERROR] },
    { status: 404, codes: [E.APPOINTMENT_NOT_FOUND] },
  )
  async get(@Param() params: AppointmentIdParams): Promise<AppointmentResponse> {
    return toAppointmentResponse(await this.queries.get(params.id));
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

/** Conversion only: the query DTO has already validated the ids, the instants and the window (FR-5). */
function toCriteria(query: ListAppointmentsQuery): AppointmentCriteria {
  return {
    dealershipId: query.dealershipId,
    from: DateTime.fromISO(query.from).toJSDate(),
    to: DateTime.fromISO(query.to).toJSDate(),
    status: query.status,
    serviceTypeId: query.serviceTypeId,
    serviceBayId: query.serviceBayId,
    technicianId: query.technicianId,
    customerId: query.customerId,
    vehicleId: query.vehicleId,
  };
}
