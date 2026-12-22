import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FixedClock } from '../../common/clock/fixed-clock';
import type { Env } from '../../common/config/env.schema';
import { Prisma } from '../../generated/prisma/client';
import type { AppointmentsRepository, InsertedAppointment } from './appointments.repository';
import type { AssignedResource } from './booked-appointment';
import { BookingService } from './booking.service';

/**
 * Retry loop only (FR-3), with a fake repository: database behaviour, FR-2 steps and the real `23P01`
 * are covered by test/appointments/booking.service.int-spec.ts.
 */
const BAY_1: AssignedResource = { id: 'bay-1', code: 'BAY-1', name: 'Bay 1' };
const BAY_2: AssignedResource = { id: 'bay-2', code: 'BAY-2', name: 'Bay 2' };
const TECH_1: AssignedResource = { id: 'tech-1', code: 'TECH-1', name: 'Tech 1' };

const COMMAND = {
  dealershipId: 'd1',
  serviceTypeId: 's1',
  customerId: 'c1',
  vehicleId: 'v1',
  startTime: new Date('2027-01-04T09:00:00Z'),
};

function overlapError(): Prisma.PrismaClientKnownRequestError {
  const cause = { kind: 'postgres', code: '23P01', originalMessage: 'exclusion constraint' };
  return new Prisma.PrismaClientKnownRequestError('conflict', {
    code: 'P2039',
    clientVersion: '7.10.1',
    meta: { driverAdapterError: Object.assign(new Error('conflict'), { cause }) },
  });
}

function insertedRow(bay: AssignedResource): InsertedAppointment {
  return {
    id: 'a1',
    dealershipId: 'd1',
    customerId: 'c1',
    vehicleId: 'v1',
    serviceTypeId: 's1',
    serviceBayId: bay.id,
    technicianId: TECH_1.id,
    startAt: new Date('2027-01-04T09:00:00Z'),
    endAt: new Date('2027-01-04T10:00:00Z'),
    status: 'CONFIRMED',
    idempotencyKey: null,
    requestHash: null,
    createdAt: new Date('2027-01-01T00:00:00Z'),
    cancelledAt: null,
  };
}

function fakeRepository() {
  return {
    withTransaction: jest.fn((fn: (tx: Prisma.TransactionClient) => Promise<unknown>) =>
      fn({} as Prisma.TransactionClient),
    ),
    lockForBooking: jest.fn().mockResolvedValue(undefined),
    findDealership: jest.fn().mockResolvedValue({
      id: 'd1',
      timeZone: 'Europe/London',
      openingHours: [{ weekday: 1, opensAt: '08:00', closesAt: '18:00' }],
    }),
    findServiceType: jest.fn().mockResolvedValue({ id: 's1', durationMinutes: 60 }),
    customerExists: jest.fn().mockResolvedValue(true),
    findVehicle: jest.fn().mockResolvedValue({ id: 'v1', customerId: 'c1' }),
    hasQualifiedTechnician: jest.fn().mockResolvedValue(true),
    isVehicleBooked: jest.fn().mockResolvedValue(false),
    findFirstFreeBay: jest.fn().mockResolvedValue(BAY_1),
    findFirstFreeQualifiedTechnician: jest.fn().mockResolvedValue(TECH_1),
    insertAppointment: jest.fn(),
  };
}

describe('BookingService retry loop', () => {
  let repo: ReturnType<typeof fakeRepository>;
  let service: BookingService;
  let warn: jest.SpyInstance;

  beforeEach(() => {
    repo = fakeRepository();
    const config = new ConfigService<Env, true>({
      BOOKING_MIN_LEAD_MINUTES: 30,
      BOOKING_HORIZON_DAYS: 90,
      BOOKING_SLOT_GRANULARITY_MINUTES: 15,
      BOOKING_MAX_ALLOCATION_ATTEMPTS: 3,
    });
    service = new BookingService(
      repo as unknown as AppointmentsRepository,
      new FixedClock(new Date('2027-01-01T00:00:00Z')),
      config,
    );
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  it('FR-3 retries after an overlap and books the re-selected bay, logging the conflicting resource', async () => {
    repo.findFirstFreeBay.mockResolvedValueOnce(BAY_1).mockResolvedValue(BAY_2);
    repo.insertAppointment
      .mockRejectedValueOnce(overlapError())
      .mockResolvedValueOnce(insertedRow(BAY_2));

    const booked = await service.book(COMMAND);

    expect(booked.serviceBay).toEqual(BAY_2);
    expect(repo.withTransaction).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledWith(
      { attempt: 1, conflict: 'bay', dbMessage: 'exclusion constraint' },
      expect.any(String),
    );
  });

  it('FR-3 after the last failed attempt re-evaluates steps 7–9 and returns their error', async () => {
    repo.findFirstFreeBay
      .mockResolvedValueOnce(BAY_1)
      .mockResolvedValueOnce(BAY_1)
      .mockResolvedValueOnce(BAY_1)
      .mockResolvedValue(null);
    repo.insertAppointment.mockRejectedValue(overlapError());

    await expect(service.book(COMMAND)).rejects.toMatchObject({ code: 'NO_BAY_AVAILABLE' });
    expect(repo.insertAppointment).toHaveBeenCalledTimes(3);
    expect(warn).toHaveBeenLastCalledWith(
      { attempt: 3, conflict: 'bay', dbMessage: 'exclusion constraint' },
      expect.any(String),
    );
  });

  it('FR-3 after the last failed attempt with resources still free → CONCURRENT_BOOKING_CONFLICT', async () => {
    repo.insertAppointment.mockRejectedValue(overlapError());

    await expect(service.book(COMMAND)).rejects.toMatchObject({
      code: 'CONCURRENT_BOOKING_CONFLICT',
    });
    expect(repo.insertAppointment).toHaveBeenCalledTimes(3);
    expect(warn).toHaveBeenLastCalledWith(
      { attempt: 3, conflict: 'unknown', dbMessage: 'exclusion constraint' },
      expect.any(String),
    );
  });

  it('FR-3 a vehicle booked by the concurrent request is reported as VEHICLE_ALREADY_BOOKED', async () => {
    repo.isVehicleBooked.mockResolvedValueOnce(false).mockResolvedValue(true);
    repo.insertAppointment.mockRejectedValueOnce(overlapError());

    await expect(service.book(COMMAND)).rejects.toMatchObject({ code: 'VEHICLE_ALREADY_BOOKED' });
    expect(warn).toHaveBeenCalledWith(
      { attempt: 1, conflict: 'vehicle', dbMessage: 'exclusion constraint' },
      expect.any(String),
    );
  });

  it.each([
    ['a non-constraint error', new Error('connection lost')],
    [
      'a unique violation',
      new Prisma.PrismaClientKnownRequestError('unique', {
        code: 'P2002',
        clientVersion: '7.10.1',
        meta: { driverAdapterError: { cause: { constraint: { index: 'x' } } } },
      }),
    ],
  ])('FR-3 %s is rethrown, not retried', async (_name, error) => {
    repo.insertAppointment.mockRejectedValue(error);

    await expect(service.book(COMMAND)).rejects.toBe(error);
    expect(repo.insertAppointment).toHaveBeenCalledTimes(1);
  });

  it('invariant: refuses to report a booking whose stored status is not CONFIRMED (a bug, not a client error)', async () => {
    repo.insertAppointment.mockResolvedValue({ ...insertedRow(BAY_1), status: 'CANCELLED' });

    await expect(service.book(COMMAND)).rejects.toThrow('must be CONFIRMED');
  });

  it('ADR-0009 every attempt takes the dealership and vehicle locks before steps 7–9 and the insert', async () => {
    repo.findFirstFreeBay.mockResolvedValueOnce(BAY_1).mockResolvedValue(BAY_2);
    repo.insertAppointment
      .mockRejectedValueOnce(overlapError())
      .mockResolvedValueOnce(insertedRow(BAY_2));

    await service.book(COMMAND);

    expect(repo.lockForBooking).toHaveBeenCalledTimes(2);
    expect(repo.lockForBooking).toHaveBeenCalledWith(expect.anything(), 'd1', 'v1');
    const lockOrder = repo.lockForBooking.mock.invocationCallOrder;
    const vehicleCheckOrder = repo.isVehicleBooked.mock.invocationCallOrder;
    expect(lockOrder[0]).toBeLessThan(vehicleCheckOrder[0] ?? 0);
    expect(lockOrder[1]).toBeLessThan(vehicleCheckOrder[1] ?? 0);
  });

  it('ADR-0009 a lock wait beyond lock_timeout → CONCURRENT_BOOKING_CONFLICT at once, without another attempt', async () => {
    const lockTimeout = new Prisma.PrismaClientKnownRequestError('lock timeout', {
      code: 'P2010',
      clientVersion: '7.10.1',
      meta: {
        driverAdapterError: Object.assign(new Error('lock timeout'), { cause: { code: '55P03' } }),
      },
    });
    repo.lockForBooking.mockRejectedValue(lockTimeout);

    await expect(service.book(COMMAND)).rejects.toMatchObject({
      code: 'CONCURRENT_BOOKING_CONFLICT',
    });
    expect(repo.lockForBooking).toHaveBeenCalledTimes(1);
    expect(repo.insertAppointment).not.toHaveBeenCalled();
  });
});
