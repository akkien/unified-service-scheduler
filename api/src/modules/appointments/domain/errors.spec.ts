import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DomainError } from '../../../common/errors';
import {
  AppointmentAlreadyCancelledError,
  AppointmentAlreadyStartedError,
  AppointmentNotFoundError,
  ConcurrentBookingConflictError,
  CustomerNotFoundError,
  IdempotencyKeyReusedError,
  DealershipNotFoundError,
  NoBayAvailableError,
  NoQualifiedTechnicianAvailableError,
  OutsideOpeningHoursError,
  ServiceNotSupportedAtDealershipError,
  ServiceTypeNotFoundError,
  StartTimeInPastError,
  StartTimeNotAlignedError,
  StartTimeTooFarError,
  StartTimeTooSoonError,
  VehicleAlreadyBookedError,
  VehicleNotFoundError,
  VehicleNotOwnedByCustomerError,
} from './errors';

const SPEC_PATH = join(__dirname, '..', '..', '..', '..', '..', 'docs', 'spec.md');

/** Codes listed for `status` in the docs/spec.md error catalogue table (`| 422 | \`A\`, \`B\` |`). */
function catalogueCodes(status: number): string[] {
  const row = readFileSync(SPEC_PATH, 'utf8')
    .split('\n')
    .find((line) => line.startsWith(`| ${String(status)} |`));
  if (row === undefined) {
    throw new Error(`docs/spec.md has no error catalogue row for ${String(status)}`);
  }
  return [...row.matchAll(/`([A-Z_]+)`/g)].map((match) => match[1] ?? '');
}

describe('appointment errors', () => {
  it.each<[string, DomainError, string]>([
    ['StartTimeInPastError', new StartTimeInPastError(), 'START_TIME_IN_PAST'],
    ['StartTimeTooSoonError', new StartTimeTooSoonError(30), 'START_TIME_TOO_SOON'],
    ['StartTimeTooFarError', new StartTimeTooFarError(90), 'START_TIME_TOO_FAR'],
    ['StartTimeNotAlignedError', new StartTimeNotAlignedError(15), 'START_TIME_NOT_ALIGNED'],
    ['OutsideOpeningHoursError', new OutsideOpeningHoursError(), 'OUTSIDE_OPENING_HOURS'],
    ['IdempotencyKeyReusedError', new IdempotencyKeyReusedError(), 'IDEMPOTENCY_KEY_REUSED'],
  ])('FR-9 %s has the spec code and status 422', (name, error, code) => {
    expect(error.name).toBe(name);
    expect(error.code).toBe(code);
    expect(error.status).toBe(422);
    expect(catalogueCodes(422)).toContain(code);
  });

  it('FR-9 details name the configured limits and contain no request data', () => {
    expect(new StartTimeTooSoonError(30).message).toContain('30 minutes');
    expect(new StartTimeTooFarError(90).message).toContain('90 days');
    expect(new StartTimeNotAlignedError(15).message).toContain('15-minute');
  });

  const ID = '10000000-0000-4000-8000-000000000001';

  it.each<[string, DomainError, string, number]>([
    ['DealershipNotFoundError', new DealershipNotFoundError(ID), 'DEALERSHIP_NOT_FOUND', 404],
    ['ServiceTypeNotFoundError', new ServiceTypeNotFoundError(ID), 'SERVICE_TYPE_NOT_FOUND', 404],
    ['CustomerNotFoundError', new CustomerNotFoundError(ID), 'CUSTOMER_NOT_FOUND', 404],
    ['VehicleNotFoundError', new VehicleNotFoundError(ID), 'VEHICLE_NOT_FOUND', 404],
    ['AppointmentNotFoundError', new AppointmentNotFoundError(ID), 'APPOINTMENT_NOT_FOUND', 404],
    [
      'VehicleNotOwnedByCustomerError',
      new VehicleNotOwnedByCustomerError(),
      'VEHICLE_NOT_OWNED_BY_CUSTOMER',
      422,
    ],
    [
      'ServiceNotSupportedAtDealershipError',
      new ServiceNotSupportedAtDealershipError(),
      'SERVICE_NOT_SUPPORTED_AT_DEALERSHIP',
      422,
    ],
    ['VehicleAlreadyBookedError', new VehicleAlreadyBookedError(), 'VEHICLE_ALREADY_BOOKED', 409],
    ['NoBayAvailableError', new NoBayAvailableError(), 'NO_BAY_AVAILABLE', 409],
    [
      'NoQualifiedTechnicianAvailableError',
      new NoQualifiedTechnicianAvailableError(),
      'NO_QUALIFIED_TECHNICIAN_AVAILABLE',
      409,
    ],
    [
      'AppointmentAlreadyCancelledError',
      new AppointmentAlreadyCancelledError(),
      'APPOINTMENT_ALREADY_CANCELLED',
      409,
    ],
    [
      'AppointmentAlreadyStartedError',
      new AppointmentAlreadyStartedError(),
      'APPOINTMENT_ALREADY_STARTED',
      422,
    ],
    [
      'ConcurrentBookingConflictError',
      new ConcurrentBookingConflictError(),
      'CONCURRENT_BOOKING_CONFLICT',
      409,
    ],
  ])('FR-9 %s has the spec code and status', (name, error, code, status) => {
    expect(error.name).toBe(name);
    expect(error.code).toBe(code);
    expect(error.status).toBe(status);
    expect(catalogueCodes(status)).toContain(code);
  });

  it('FR-9 not-found details name only the missing id', () => {
    expect(new VehicleNotFoundError(ID).message).toBe(`Vehicle ${ID} was not found.`);
  });
});
