import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ERROR_CODES as E } from '../../common/errors/error-codes';
import { ApiProblemResponses } from '../../docs/api-problem-responses';
import { AvailabilityService } from './availability.service';
import { AvailabilityQueryDto } from './dto/availability.query';
import {
  AvailabilityDoc,
  type AvailabilityResponse,
  toAvailabilityResponse,
} from './dto/availability.response';

/** Spec FR-11 (stretch). Thin: validate → AvailabilityService → map. */
@ApiTags('availability')
@Controller('availability')
export class AvailabilityController {
  constructor(private readonly availability: AvailabilityService) {}

  @Get()
  @ApiOperation({
    summary: 'Bookable start times for a dealership, service type and local date',
    description:
      'Starts on the 15-minute grid of the local date where booking would pass the time rules and find a free bay and a free qualified ' +
      'technician (vehicle ignored). Advisory: a booking still decides. A closed, past or too-far day returns an empty list.',
  })
  @ApiOkResponse({ type: AvailabilityDoc })
  @ApiProblemResponses(
    { status: 400, codes: [E.VALIDATION_ERROR] },
    { status: 404, codes: [E.DEALERSHIP_NOT_FOUND, E.SERVICE_TYPE_NOT_FOUND] },
    { status: 422, codes: [E.SERVICE_NOT_SUPPORTED_AT_DEALERSHIP] },
  )
  async find(@Query() query: AvailabilityQueryDto): Promise<AvailabilityResponse> {
    return toAvailabilityResponse(await this.availability.findSlots(query));
  }
}
