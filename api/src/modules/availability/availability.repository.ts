import { Injectable } from '@nestjs/common';
import { Interval } from '../appointments/domain/interval';
import { PrismaService } from '../../prisma/prisma.service';
import type { BusyInterval } from './domain/free-slots';

/** Reads for FR-11 (Prisma only, ADR-0003). Outside any transaction: the result is advisory, a booking decides in its own transaction. */
@Injectable()
export class AvailabilityRepository {
  constructor(private readonly prisma: PrismaService) {}

  async bayIds(dealershipId: string): Promise<string[]> {
    const bays = await this.prisma.serviceBay.findMany({
      where: { dealershipId },
      select: { id: true },
    });
    return bays.map(({ id }) => id);
  }

  /** Technicians of the dealership qualified for the service type (A-07). */
  async qualifiedTechnicianIds(dealershipId: string, serviceTypeId: string): Promise<string[]> {
    const technicians = await this.prisma.technician.findMany({
      where: { dealershipId, qualifications: { some: { serviceTypeId } } },
      select: { id: true },
    });
    return technicians.map(({ id }) => id);
  }

  /** `CONFIRMED` appointments of the dealership overlapping `window` (one query on the `(dealership_id, start_at)` index, AC-10). */
  async busyIntervals(dealershipId: string, window: Interval): Promise<BusyInterval[]> {
    const rows = await this.prisma.appointment.findMany({
      where: {
        dealershipId,
        status: 'CONFIRMED',
        startAt: { lt: window.end },
        endAt: { gt: window.start },
      },
      select: { serviceBayId: true, technicianId: true, startAt: true, endAt: true },
    });
    return rows.map((row) => ({
      serviceBayId: row.serviceBayId,
      technicianId: row.technicianId,
      interval: new Interval(row.startAt, row.endAt),
    }));
  }
}
