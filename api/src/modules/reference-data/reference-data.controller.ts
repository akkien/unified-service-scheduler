import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiProblemResponses } from '../../docs/api-problem-responses';
import { type ListResponse, toListResponse } from '../../common/http/list-response';
import type { CustomerResponse, DealershipResponse, ServiceTypeResponse } from './dto';
import { CustomerListDoc, DealershipListDoc, ServiceTypeListDoc } from './dto/reference-data.doc';
import { ReferenceDataService } from './reference-data.service';

/** Read-only reference data (spec FR-8, A-05): ids to use in `POST /appointments`. */
@ApiTags('reference-data')
@ApiProblemResponses()
@Controller()
export class ReferenceDataController {
  constructor(private readonly service: ReferenceDataService) {}

  @Get('dealerships')
  @ApiOperation({ summary: 'List dealerships with time zone and opening hours' })
  @ApiOkResponse({ type: DealershipListDoc })
  async dealerships(): Promise<ListResponse<DealershipResponse>> {
    return toListResponse(await this.service.listDealerships());
  }

  @Get('service-types')
  @ApiOperation({ summary: 'List service types with their duration' })
  @ApiOkResponse({ type: ServiceTypeListDoc })
  async serviceTypes(): Promise<ListResponse<ServiceTypeResponse>> {
    return toListResponse(await this.service.listServiceTypes());
  }

  @Get('customers')
  @ApiOperation({ summary: 'List customers with their vehicles (no email, A-02)' })
  @ApiOkResponse({ type: CustomerListDoc })
  async customers(): Promise<ListResponse<CustomerResponse>> {
    return toListResponse(await this.service.listCustomers());
  }
}
