import { ApiProperty, ApiSchema } from '@nestjs/swagger';
import type { AssertSameKeys } from '../../../docs/same-keys';
import type { ListResponse } from '../../../common/http/list-response';
import type { CustomerResponse, VehicleResponse } from './customer.response';
import type { DealershipResponse, OpeningHoursResponse } from './dealership.response';
import type { ServiceTypeResponse } from './service-type.response';

/** OpenAPI schemas of the reference-data responses (spec FR-8); `implements` keeps them in sync. Documentation only. */

@ApiSchema({ name: 'OpeningHours' })
export class OpeningHoursDoc implements OpeningHoursResponse {
  @ApiProperty({ minimum: 1, maximum: 7, example: 1, description: 'ISO weekday, 1 = Monday' })
  weekday!: number;

  @ApiProperty({ example: '08:00', description: 'Local time HH:mm' })
  opensAt!: string;

  @ApiProperty({ example: '18:00', description: 'Local time HH:mm' })
  closesAt!: string;
}

@ApiSchema({ name: 'Dealership' })
export class DealershipDoc implements DealershipResponse {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Northside Motors' })
  name!: string;

  @ApiProperty({ example: 'Europe/London', description: 'IANA time zone (A-11)' })
  timeZone!: string;

  @ApiProperty({ type: [OpeningHoursDoc], description: 'Closed weekdays are absent (A-12)' })
  openingHours!: OpeningHoursDoc[];
}

@ApiSchema({ name: 'ServiceType' })
export class ServiceTypeDoc implements ServiceTypeResponse {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'OIL_SERVICE' })
  code!: string;

  @ApiProperty({ example: 'Oil service' })
  name!: string;

  @ApiProperty({ example: 60 })
  durationMinutes!: number;
}

@ApiSchema({ name: 'Vehicle' })
export class VehicleDoc implements VehicleResponse {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'WVWZZZ1KZAW000001' })
  vin!: string;

  @ApiProperty({ example: 'Volkswagen' })
  make!: string;

  @ApiProperty({ example: 'Golf' })
  model!: string;
}

@ApiSchema({ name: 'Customer' })
export class CustomerDoc implements CustomerResponse {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Ada Lovelace' })
  name!: string;

  @ApiProperty({ type: [VehicleDoc] })
  vehicles!: VehicleDoc[];
}

@ApiSchema({ name: 'DealershipList' })
export class DealershipListDoc implements ListResponse<DealershipResponse> {
  @ApiProperty({ type: [DealershipDoc] })
  data!: DealershipDoc[];
}

@ApiSchema({ name: 'ServiceTypeList' })
export class ServiceTypeListDoc implements ListResponse<ServiceTypeResponse> {
  @ApiProperty({ type: [ServiceTypeDoc] })
  data!: ServiceTypeDoc[];
}

@ApiSchema({ name: 'CustomerList' })
export class CustomerListDoc implements ListResponse<CustomerResponse> {
  @ApiProperty({ type: [CustomerDoc] })
  data!: CustomerDoc[];
}

export type OpeningHoursDocKeys = AssertSameKeys<OpeningHoursDoc, OpeningHoursResponse>;
export type DealershipDocKeys = AssertSameKeys<DealershipDoc, DealershipResponse>;
export type ServiceTypeDocKeys = AssertSameKeys<ServiceTypeDoc, ServiceTypeResponse>;
export type VehicleDocKeys = AssertSameKeys<VehicleDoc, VehicleResponse>;
export type CustomerDocKeys = AssertSameKeys<CustomerDoc, CustomerResponse>;
export type DealershipListDocKeys = AssertSameKeys<
  DealershipListDoc,
  ListResponse<DealershipResponse>
>;
export type ServiceTypeListDocKeys = AssertSameKeys<
  ServiceTypeListDoc,
  ListResponse<ServiceTypeResponse>
>;
export type CustomerListDocKeys = AssertSameKeys<CustomerListDoc, ListResponse<CustomerResponse>>;
