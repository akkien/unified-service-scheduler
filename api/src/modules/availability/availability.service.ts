import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DateTime } from 'luxon';
import { CLOCK, type Clock } from '../../common/clock';
import type { Env } from '../../common/config/env.schema';
import { AppointmentsRepository } from '../appointments/appointments.repository';
import {
  DealershipNotFoundError,
  ServiceNotSupportedAtDealershipError,
  ServiceTypeNotFoundError,
} from '../appointments/domain/errors';
import { Interval } from '../appointments/domain/interval';
import { AvailabilityRepository } from './availability.repository';
import { candidateStarts, freeSlots } from './domain/free-slots';

export interface AvailabilityQuery {
  readonly dealershipId: string;
  readonly serviceTypeId: string;
  /** Local calendar date of the dealership, `YYYY-MM-DD`. */
  readonly date: string;
}

export interface Availability {
  readonly slots: Interval[];
  readonly date: string;
  readonly timeZone: string;
}

/**
 * FR-11: bookable starts of one local day, where FR-2 steps 5–9 would pass (vehicle ignored). Same rule order and errors as booking:
 * `404` for unknown references, `422 SERVICE_NOT_SUPPORTED_AT_DEALERSHIP`, then slots; a closed, past or too-far day gives no slots.
 */
@Injectable()
export class AvailabilityService {
  constructor(
    private readonly appointments: AppointmentsRepository,
    private readonly repository: AvailabilityRepository,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async findSlots(query: AvailabilityQuery): Promise<Availability> {
    const [dealership, serviceType] = await Promise.all([
      this.appointments.findDealership(query.dealershipId),
      this.appointments.findServiceType(query.serviceTypeId),
    ]);
    if (dealership === null) throw new DealershipNotFoundError(query.dealershipId);
    if (serviceType === null) throw new ServiceTypeNotFoundError(query.serviceTypeId);

    const technicianIds = await this.repository.qualifiedTechnicianIds(
      dealership.id,
      serviceType.id,
    );
    if (technicianIds.length === 0) throw new ServiceNotSupportedAtDealershipError();

    const day = DateTime.fromISO(query.date, { zone: dealership.timeZone }).startOf('day');
    const window = new Interval(day.toJSDate(), day.plus({ days: 1 }).toJSDate());
    const [bayIds, busy] = await Promise.all([
      this.repository.bayIds(dealership.id),
      this.repository.busyIntervals(dealership.id, window),
    ]);
    const granularityMinutes = this.config.get('BOOKING_SLOT_GRANULARITY_MINUTES', { infer: true });

    const slots = freeSlots({
      candidates: candidateStarts(query.date, dealership.timeZone, granularityMinutes),
      durationMinutes: serviceType.durationMinutes,
      rules: {
        now: this.clock.now(),
        timeZone: dealership.timeZone,
        openingHours: dealership.openingHours,
        minLeadMinutes: this.config.get('BOOKING_MIN_LEAD_MINUTES', { infer: true }),
        horizonDays: this.config.get('BOOKING_HORIZON_DAYS', { infer: true }),
        granularityMinutes,
      },
      bayIds,
      technicianIds,
      busy,
    });
    return { slots, date: query.date, timeZone: dealership.timeZone };
  }
}
