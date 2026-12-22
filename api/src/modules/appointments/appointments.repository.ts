import { Injectable } from '@nestjs/common';
import { toLocalTime } from '../../common/time/to-local-time';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  type AppointmentStatus,
  type AppointmentView,
  type AssignedResource,
  isAppointmentStatus,
} from './appointment-view';
import type { Interval } from './domain/interval';
import { isIsoWeekday, type OpeningHours } from './domain/opening-hours';

/** The app client or the client of an open interactive transaction. */
export type Db = PrismaService | Prisma.TransactionClient;

export interface DealershipSchedule {
  readonly id: string;
  readonly timeZone: string;
  readonly openingHours: OpeningHours[];
}

export interface NewAppointment {
  readonly dealershipId: string;
  readonly customerId: string;
  readonly vehicleId: string;
  readonly serviceTypeId: string;
  readonly serviceBayId: string;
  readonly technicianId: string;
  readonly interval: Interval;
  /** Stored with the row in the same transaction (ADR-0008); absent when the request had no `Idempotency-Key`. */
  readonly idempotency?: IdempotencyRecord;
}

/** An `Idempotency-Key` and the SHA-256 of the request body it was first used with (spec FR-7). */
export interface IdempotencyRecord {
  readonly key: string;
  readonly hash: string;
}

/** The appointment created with an idempotency key, and the body hash stored with it (ADR-0008). */
export interface StoredIdempotentAppointment {
  readonly requestHash: string | null;
  readonly appointment: AppointmentView;
}

const RESOURCE = { id: true, code: true, name: true } as const;

export type InsertedAppointment = Prisma.AppointmentGetPayload<object>;

/** List criteria of spec FR-5: appointments starting in `[from, to)`; each optional filter narrows the result (AND). */
export interface AppointmentCriteria {
  readonly dealershipId: string;
  readonly from: Date;
  readonly to: Date;
  readonly status?: AppointmentStatus;
  readonly serviceTypeId?: string;
  readonly serviceBayId?: string;
  readonly technicianId?: string;
  readonly customerId?: string;
  readonly vehicleId?: string;
}

/** What a read needs beside the row: assigned bay and technician, and the dealership time zone (A-11). */
const VIEW_INCLUDE = {
  serviceBay: { select: RESOURCE },
  technician: { select: RESOURCE },
  dealership: { select: { timeZone: true } },
} as const satisfies Prisma.AppointmentInclude;

type AppointmentWithResources = Prisma.AppointmentGetPayload<{ include: typeof VIEW_INCLUDE }>;

function toView(row: AppointmentWithResources): AppointmentView {
  if (!isAppointmentStatus(row.status)) {
    throw new RangeError(`Invalid status ${row.status} for appointment ${row.id}`);
  }
  return {
    id: row.id,
    dealershipId: row.dealershipId,
    customerId: row.customerId,
    vehicleId: row.vehicleId,
    serviceTypeId: row.serviceTypeId,
    serviceBay: row.serviceBay,
    technician: row.technician,
    startTime: row.startAt,
    endTime: row.endAt,
    status: row.status,
    createdAt: row.createdAt,
    cancelledAt: row.cancelledAt,
    timeZone: row.dealership.timeZone,
  };
}

/** A `CONFIRMED` appointment overlapping the half-open interval (A-10, ADR-0007); cancelled rows never block (AC-10). */
function overlapping(interval: Interval): Prisma.AppointmentWhereInput {
  return { status: 'CONFIRMED', startAt: { lt: interval.end }, endAt: { gt: interval.start } };
}

/** Lock waits fail with `55P03` before Prisma's 5 s interactive-transaction timeout, so the connection is freed (ADR-0009). */
export const BOOKING_LOCK_TIMEOUT_MS = 4_000;

/** Separate advisory-lock key spaces, so a dealership key can never equal a vehicle key and break the lock order (ADR-0009). */
const LOCK_SPACE = { dealership: 1, vehicle: 2 } as const;

/** Database access for booking and reads (ADR-0003). Prisma only, except the advisory locks (ADR-0009), which Prisma cannot express. */
@Injectable()
export class AppointmentsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Runs `fn` in one `READ COMMITTED` transaction; any error rolls it back (ADR-0003). */
  withTransaction<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(fn, {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
    });
  }

  /**
   * Serialises bookings per dealership and per vehicle for the rest of the transaction (ADR-0009). Always the dealership lock
   * first, then the vehicle lock, each in its own key space: one fixed order, so two bookings can never wait on each other in
   * a cycle. The vehicle lock covers A-18 across dealerships. A transaction-local `lock_timeout` bounds every lock wait on the
   * server; a wait beyond it fails with `55P03` (mapped to `lock-timeout`). Locks are released at commit / rollback; the raw
   * SQL is parameterised. A hash collision within one key space only makes unrelated bookings wait for each other.
   */
  async lockForBooking(
    tx: Prisma.TransactionClient,
    dealershipId: string,
    vehicleId: string,
  ): Promise<void> {
    await tx.$queryRaw`SELECT set_config('lock_timeout', ${`${String(BOOKING_LOCK_TIMEOUT_MS)}ms`}, true)`;
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(${LOCK_SPACE.dealership}::int, hashtext(${dealershipId}))`;
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(${LOCK_SPACE.vehicle}::int, hashtext(${vehicleId}))`;
  }

  async findDealership(id: string): Promise<DealershipSchedule | null> {
    const row = await this.prisma.dealership.findUnique({
      where: { id },
      include: { openingHours: true },
    });
    if (row === null) return null;
    return {
      id: row.id,
      timeZone: row.timeZone,
      openingHours: row.openingHours.map(({ weekday, opensAt, closesAt }) => {
        if (!isIsoWeekday(weekday)) {
          throw new RangeError(`Invalid ISO weekday ${String(weekday)} for dealership ${row.id}`);
        }
        return { weekday, opensAt: toLocalTime(opensAt), closesAt: toLocalTime(closesAt) };
      }),
    };
  }

  findServiceType(id: string): Promise<{ id: string; durationMinutes: number } | null> {
    return this.prisma.serviceType.findUnique({
      where: { id },
      select: { id: true, durationMinutes: true },
    });
  }

  async customerExists(id: string): Promise<boolean> {
    return (await this.prisma.customer.count({ where: { id } })) > 0;
  }

  findVehicle(id: string): Promise<{ id: string; customerId: string } | null> {
    return this.prisma.vehicle.findUnique({
      where: { id },
      select: { id: true, customerId: true },
    });
  }

  /** FR-2 step 6: any technician of the dealership with the qualification, busy or not (A-07). */
  async hasQualifiedTechnician(dealershipId: string, serviceTypeId: string): Promise<boolean> {
    const count = await this.prisma.technician.count({
      where: { dealershipId, qualifications: { some: { serviceTypeId } } },
    });
    return count > 0;
  }

  /** FR-2 step 7: the vehicle at any dealership (A-18). `db`: a transaction client, or the app client by default. */
  async isVehicleBooked(
    vehicleId: string,
    interval: Interval,
    db: Db = this.prisma,
  ): Promise<boolean> {
    const clash = await db.appointment.findFirst({
      where: { vehicleId, ...overlapping(interval) },
      select: { id: true },
    });
    return clash !== null;
  }

  /** FR-2 step 8: lowest-`code` bay of the dealership free for the whole interval (A-03, A-09). */
  findFirstFreeBay(
    dealershipId: string,
    interval: Interval,
    db: Db = this.prisma,
  ): Promise<AssignedResource | null> {
    return db.serviceBay.findFirst({
      where: { dealershipId, appointments: { none: overlapping(interval) } },
      orderBy: { code: 'asc' },
      select: RESOURCE,
    });
  }

  /** FR-2 step 9: lowest-`code` qualified technician of the dealership free for the whole interval (A-07, A-09). */
  findFirstFreeQualifiedTechnician(
    dealershipId: string,
    serviceTypeId: string,
    interval: Interval,
    db: Db = this.prisma,
  ): Promise<AssignedResource | null> {
    return db.technician.findFirst({
      where: {
        dealershipId,
        qualifications: { some: { serviceTypeId } },
        appointments: { none: overlapping(interval) },
      },
      orderBy: { code: 'asc' },
      select: RESOURCE,
    });
  }

  /** FR-4: one appointment with its bay, technician and dealership time zone. */
  async findAppointment(id: string): Promise<AppointmentView | null> {
    const row = await this.prisma.appointment.findUnique({ where: { id }, include: VIEW_INCLUDE });
    return row === null ? null : toView(row);
  }

  async dealershipExists(id: string): Promise<boolean> {
    return (await this.prisma.dealership.count({ where: { id } })) > 0;
  }

  /**
   * FR-5: appointments of the dealership **starting** in `[from, to)` (end time not considered), sorted by start, then id.
   * The `(dealership_id, start_at)` index bounds both ends of the window; filters left `undefined` are ignored by Prisma.
   */
  async listAppointments(criteria: AppointmentCriteria): Promise<AppointmentView[]> {
    const rows = await this.prisma.appointment.findMany({
      where: {
        dealershipId: criteria.dealershipId,
        startAt: { gte: criteria.from, lt: criteria.to },
        status: criteria.status,
        serviceTypeId: criteria.serviceTypeId,
        serviceBayId: criteria.serviceBayId,
        technicianId: criteria.technicianId,
        customerId: criteria.customerId,
        vehicleId: criteria.vehicleId,
      },
      include: VIEW_INCLUDE,
      orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map(toView);
  }

  /**
   * FR-6: `CONFIRMED` → `CANCELLED` in one conditional statement (ADR-0003): the row changes only if it is still `CONFIRMED`
   * and starts after `now` (ADR-0007). The row lock makes a concurrent second update re-check the condition and change
   * nothing (AC-21). The partial exclusion constraints stop counting the row at once (AC-10). `true` when this call cancelled it.
   */
  async cancelAppointment(id: string, now: Date): Promise<boolean> {
    const { count } = await this.prisma.appointment.updateMany({
      where: { id, status: 'CONFIRMED', startAt: { gt: now } },
      data: { status: 'CANCELLED', cancelledAt: now },
    });
    return count === 1;
  }

  /** Inserts a `CONFIRMED` appointment; the exclusion constraints reject a concurrent overlap (ADR-0003). */
  insertAppointment(db: Db, appointment: NewAppointment): Promise<InsertedAppointment> {
    // Columns listed one by one: a spread would pass any extra property of the caller's object to Prisma.
    return db.appointment.create({
      data: {
        dealershipId: appointment.dealershipId,
        customerId: appointment.customerId,
        vehicleId: appointment.vehicleId,
        serviceTypeId: appointment.serviceTypeId,
        serviceBayId: appointment.serviceBayId,
        technicianId: appointment.technicianId,
        startAt: appointment.interval.start,
        endAt: appointment.interval.end,
        idempotencyKey: appointment.idempotency?.key ?? null,
        requestHash: appointment.idempotency?.hash ?? null,
      },
    });
  }

  /** FR-7: the appointment created with this key, if any. `db`: a transaction client, or the app client by default. */
  async findByIdempotencyKey(
    key: string,
    db: Db = this.prisma,
  ): Promise<StoredIdempotentAppointment | null> {
    const row = await db.appointment.findUnique({
      where: { idempotencyKey: key },
      include: VIEW_INCLUDE,
    });
    return row === null ? null : { requestHash: row.requestHash, appointment: toView(row) };
  }
}
