import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CLOCK, type Clock } from '../../common/clock';
import type { Env } from '../../common/config/env.schema';
import { mapPrismaError } from '../../prisma/map-prisma-error';
import {
  AppointmentsRepository,
  type DealershipSchedule,
  type Db,
  type InsertedAppointment,
} from './appointments.repository';
import type { AssignedResource, BookedAppointment } from './appointment-view';
import { deriveConflictResource } from './domain/conflict-resource';
import {
  ConcurrentBookingConflictError,
  CustomerNotFoundError,
  DealershipNotFoundError,
  NoBayAvailableError,
  NoQualifiedTechnicianAvailableError,
  ServiceNotSupportedAtDealershipError,
  ServiceTypeNotFoundError,
  VehicleAlreadyBookedError,
  VehicleNotFoundError,
  VehicleNotOwnedByCustomerError,
} from './domain/errors';
import { Interval } from './domain/interval';
import { assertBookableTime } from './domain/time-policy';

export interface BookAppointmentCommand {
  readonly dealershipId: string;
  readonly serviceTypeId: string;
  readonly customerId: string;
  readonly vehicleId: string;
  readonly startTime: Date;
}

/** A request that passed FR-2 steps 3–6; only availability (steps 7–9) is left. */
interface Allocation {
  readonly command: BookAppointmentCommand;
  readonly dealership: DealershipSchedule;
  readonly interval: Interval;
}

interface Availability {
  readonly vehicleBooked: boolean;
  readonly bay: AssignedResource | null;
  readonly technician: AssignedResource | null;
}

interface Resources {
  readonly bay: AssignedResource;
  readonly technician: AssignedResource;
}

/** An attempt rejected by an exclusion constraint, logged once the next selection shows which resource was taken. */
interface PendingConflict {
  readonly attempt: number;
  readonly previous: Resources;
  readonly dbMessage: string;
}

/**
 * Books an appointment (FR-1 – FR-3, ADR-0003, ADR-0009): FR-2 steps 3–6 once, outside any transaction (they read only "now"
 * and read-only reference data, A-05); then, per attempt, one READ COMMITTED transaction that first takes the dealership and
 * vehicle advisory locks (bookings of one dealership / one vehicle run one at a time, so concurrent inserts cannot deadlock on
 * the exclusion constraints), then runs steps 7–9 + insert. The exclusion constraints stay the final guard; an exclusion
 * violation is still retried up to BOOKING_MAX_ALLOCATION_ATTEMPTS.
 */
@Injectable()
export class BookingService {
  private readonly logger = new Logger(BookingService.name);

  constructor(
    private readonly repository: AppointmentsRepository,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async book(command: BookAppointmentCommand): Promise<BookedAppointment> {
    return this.allocate(await this.checkRequest(command));
  }

  /** FR-2 steps 3–6, first failing rule wins. */
  private async checkRequest(command: BookAppointmentCommand): Promise<Allocation> {
    const [dealership, serviceType, customerFound, vehicle] = await Promise.all([
      this.repository.findDealership(command.dealershipId),
      this.repository.findServiceType(command.serviceTypeId),
      this.repository.customerExists(command.customerId),
      this.repository.findVehicle(command.vehicleId),
    ]);
    if (dealership === null) throw new DealershipNotFoundError(command.dealershipId);
    if (serviceType === null) throw new ServiceTypeNotFoundError(command.serviceTypeId);
    if (!customerFound) throw new CustomerNotFoundError(command.customerId);
    if (vehicle === null) throw new VehicleNotFoundError(command.vehicleId);
    if (vehicle.customerId !== command.customerId) throw new VehicleNotOwnedByCustomerError();

    const interval = Interval.ofDuration(command.startTime, serviceType.durationMinutes);
    assertBookableTime({
      interval,
      now: this.clock.now(),
      timeZone: dealership.timeZone,
      openingHours: dealership.openingHours,
      minLeadMinutes: this.config.get('BOOKING_MIN_LEAD_MINUTES', { infer: true }),
      horizonDays: this.config.get('BOOKING_HORIZON_DAYS', { infer: true }),
      granularityMinutes: this.config.get('BOOKING_SLOT_GRANULARITY_MINUTES', { infer: true }),
    });

    if (!(await this.repository.hasQualifiedTechnician(dealership.id, command.serviceTypeId))) {
      throw new ServiceNotSupportedAtDealershipError();
    }
    return { command, dealership, interval };
  }

  /** FR-3: select + insert per attempt; after the last overlap, re-evaluate steps 7–9 or report a concurrent conflict. */
  private async allocate(allocation: Allocation): Promise<BookedAppointment> {
    const maxAttempts = this.config.get('BOOKING_MAX_ALLOCATION_ATTEMPTS', { infer: true });
    let pending: PendingConflict | undefined;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      let chosen: Resources | undefined;
      try {
        return await this.repository.withTransaction(async (tx) => {
          const { command, interval, dealership } = allocation;
          await this.repository.lockForBooking(tx, dealership.id, command.vehicleId);
          chosen = requireResources(await this.checkAvailability(allocation, pending, tx));
          const row = await this.repository.insertAppointment(tx, {
            dealershipId: command.dealershipId,
            customerId: command.customerId,
            vehicleId: command.vehicleId,
            serviceTypeId: command.serviceTypeId,
            serviceBayId: chosen.bay.id,
            technicianId: chosen.technician.id,
            interval,
          });
          return toBookedAppointment(row, chosen, dealership.timeZone);
        });
      } catch (error) {
        const violation = mapPrismaError(error);
        // Waited longer than lock_timeout for the dealership / vehicle lock: the slot could not be secured; no retry (ADR-0009).
        if (violation?.kind === 'lock-timeout') throw new ConcurrentBookingConflictError();
        if (violation?.kind !== 'overlap' || chosen === undefined) throw error;
        pending = { attempt, previous: chosen, dbMessage: violation.dbMessage };
      }
    }

    requireResources(await this.checkAvailability(allocation, pending));
    throw new ConcurrentBookingConflictError();
  }

  /**
   * FR-2 steps 7–9. Under READ COMMITTED each read sees its own snapshot, so the three reads are not mutually consistent;
   * correctness comes from the exclusion constraints at insert (ADR-0003). Also logs the previous attempt's conflict, now
   * that the re-selection reveals which resource was taken. `db` defaults to the app client (final re-evaluation).
   */
  private async checkAvailability(
    { command, dealership, interval }: Allocation,
    pending: PendingConflict | undefined,
    db?: Db,
  ): Promise<Availability> {
    const availability: Availability = {
      vehicleBooked: await this.repository.isVehicleBooked(command.vehicleId, interval, db),
      bay: await this.repository.findFirstFreeBay(dealership.id, interval, db),
      technician: await this.repository.findFirstFreeQualifiedTechnician(
        dealership.id,
        command.serviceTypeId,
        interval,
        db,
      ),
    };
    if (pending !== undefined) {
      const conflict = deriveConflictResource({
        previous: { bayId: pending.previous.bay.id, technicianId: pending.previous.technician.id },
        vehicleBooked: availability.vehicleBooked,
        firstFreeBayId: availability.bay?.id,
        firstFreeTechnicianId: availability.technician?.id,
      });
      this.logger.warn(
        { attempt: pending.attempt, conflict, dbMessage: pending.dbMessage },
        'Booking allocation hit a concurrent conflict; re-selecting',
      );
    }
    return availability;
  }
}

/** FR-2 steps 7–9 in order: vehicle, then bay (even if a technician is free), then qualified technician. */
function requireResources({ vehicleBooked, bay, technician }: Availability): Resources {
  if (vehicleBooked) throw new VehicleAlreadyBookedError();
  if (bay === null) throw new NoBayAvailableError();
  if (technician === null) throw new NoQualifiedTechnicianAvailableError();
  return { bay, technician };
}

function toBookedAppointment(
  row: InsertedAppointment,
  { bay, technician }: Resources,
  timeZone: string,
): BookedAppointment {
  if (row.status !== 'CONFIRMED') {
    throw new Error(`A new appointment must be CONFIRMED, got ${row.status}`);
  }
  return {
    id: row.id,
    dealershipId: row.dealershipId,
    customerId: row.customerId,
    vehicleId: row.vehicleId,
    serviceTypeId: row.serviceTypeId,
    serviceBay: bay,
    technician,
    startTime: row.startAt,
    endTime: row.endAt,
    status: row.status,
    createdAt: row.createdAt,
    cancelledAt: null,
    timeZone,
  };
}
