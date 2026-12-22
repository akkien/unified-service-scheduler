import { Controller, Get } from '@nestjs/common';
import { type ListResponse, toListResponse } from '../../common/http/list-response';
import type { CustomerResponse, DealershipResponse, ServiceTypeResponse } from './dto';
import { ReferenceDataService } from './reference-data.service';

/** Read-only reference data (spec FR-8, A-05): ids to use in `POST /appointments`. */
@Controller()
export class ReferenceDataController {
  constructor(private readonly service: ReferenceDataService) {}

  @Get('dealerships')
  async dealerships(): Promise<ListResponse<DealershipResponse>> {
    return toListResponse(await this.service.listDealerships());
  }

  @Get('service-types')
  async serviceTypes(): Promise<ListResponse<ServiceTypeResponse>> {
    return toListResponse(await this.service.listServiceTypes());
  }

  @Get('customers')
  async customers(): Promise<ListResponse<CustomerResponse>> {
    return toListResponse(await this.service.listCustomers());
  }
}
