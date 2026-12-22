import { Injectable } from '@nestjs/common';
import type { CustomerResponse, DealershipResponse, ServiceTypeResponse } from './dto';
import {
  toCustomerResponse,
  toDealershipResponse,
  toServiceTypeResponse,
} from './reference-data.mapper';
import { ReferenceDataRepository } from './reference-data.repository';

@Injectable()
export class ReferenceDataService {
  constructor(private readonly repository: ReferenceDataRepository) {}

  async listDealerships(): Promise<DealershipResponse[]> {
    return (await this.repository.findDealerships()).map(toDealershipResponse);
  }

  async listServiceTypes(): Promise<ServiceTypeResponse[]> {
    return (await this.repository.findServiceTypes()).map(toServiceTypeResponse);
  }

  async listCustomers(): Promise<CustomerResponse[]> {
    return (await this.repository.findCustomers()).map(toCustomerResponse);
  }
}
