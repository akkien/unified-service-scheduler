import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

export type DealershipRow = Prisma.DealershipGetPayload<{ include: { openingHours: true } }>;
export type ServiceTypeRow = Prisma.ServiceTypeGetPayload<object>;
export type CustomerRow = Prisma.CustomerGetPayload<{ include: { vehicles: true } }>;

/** Read-only access to seeded reference data (A-05). One query per list; relations loaded with `include` (no N+1). */
@Injectable()
export class ReferenceDataRepository {
  constructor(private readonly prisma: PrismaService) {}

  findDealerships(): Promise<DealershipRow[]> {
    return this.prisma.dealership.findMany({
      include: { openingHours: { orderBy: { weekday: 'asc' } } },
      orderBy: { name: 'asc' },
    });
  }

  findServiceTypes(): Promise<ServiceTypeRow[]> {
    return this.prisma.serviceType.findMany({ orderBy: { code: 'asc' } });
  }

  findCustomers(): Promise<CustomerRow[]> {
    return this.prisma.customer.findMany({
      include: { vehicles: { orderBy: { vin: 'asc' } } },
      orderBy: { name: 'asc' },
    });
  }
}
