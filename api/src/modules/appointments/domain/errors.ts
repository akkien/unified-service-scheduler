import { DomainError } from '../../../common/errors/domain-error';
import { ERROR_CODES } from '../../../common/errors/error-codes';

/** Booking errors of spec FR-2 / FR-3, read errors of FR-4 and cancel errors of FR-6 (catalogue in docs/spec.md). Details are safe for clients: ids only, no PII. */

// --- FR-2 step 3: references (404) ---

export class DealershipNotFoundError extends DomainError {
  readonly code = ERROR_CODES.DEALERSHIP_NOT_FOUND;
  readonly status = 404;

  constructor(id: string) {
    super(`Dealership ${id} was not found.`);
  }
}

export class ServiceTypeNotFoundError extends DomainError {
  readonly code = ERROR_CODES.SERVICE_TYPE_NOT_FOUND;
  readonly status = 404;

  constructor(id: string) {
    super(`Service type ${id} was not found.`);
  }
}

export class CustomerNotFoundError extends DomainError {
  readonly code = ERROR_CODES.CUSTOMER_NOT_FOUND;
  readonly status = 404;

  constructor(id: string) {
    super(`Customer ${id} was not found.`);
  }
}

export class VehicleNotFoundError extends DomainError {
  readonly code = ERROR_CODES.VEHICLE_NOT_FOUND;
  readonly status = 404;

  constructor(id: string) {
    super(`Vehicle ${id} was not found.`);
  }
}

// --- FR-2 step 2 / FR-7: idempotency (422) ---

export class IdempotencyKeyReusedError extends DomainError {
  readonly code = ERROR_CODES.IDEMPOTENCY_KEY_REUSED;
  readonly status = 422;

  constructor() {
    super('This Idempotency-Key was already used with a different request body.');
  }
}

// --- FR-4: read by id (404) ---

export class AppointmentNotFoundError extends DomainError {
  readonly code = ERROR_CODES.APPOINTMENT_NOT_FOUND;
  readonly status = 404;

  constructor(id: string) {
    super(`Appointment ${id} was not found.`);
  }
}

// --- FR-2 step 4: ownership (422) ---

export class VehicleNotOwnedByCustomerError extends DomainError {
  readonly code = ERROR_CODES.VEHICLE_NOT_OWNED_BY_CUSTOMER;
  readonly status = 422;

  constructor() {
    super('The vehicle does not belong to the customer.');
  }
}

// --- FR-2 step 5: time rules (422; A-12, A-13, A-15) ---

export class StartTimeInPastError extends DomainError {
  readonly code = ERROR_CODES.START_TIME_IN_PAST;
  readonly status = 422;

  constructor() {
    super('The start time must be in the future.');
  }
}

export class StartTimeTooSoonError extends DomainError {
  readonly code = ERROR_CODES.START_TIME_TOO_SOON;
  readonly status = 422;

  constructor(minLeadMinutes: number) {
    super(`The start time must be at least ${String(minLeadMinutes)} minutes from now.`);
  }
}

export class StartTimeTooFarError extends DomainError {
  readonly code = ERROR_CODES.START_TIME_TOO_FAR;
  readonly status = 422;

  constructor(horizonDays: number) {
    super(`The start time must be within ${String(horizonDays)} days from now.`);
  }
}

export class StartTimeNotAlignedError extends DomainError {
  readonly code = ERROR_CODES.START_TIME_NOT_ALIGNED;
  readonly status = 422;

  constructor(granularityMinutes: number) {
    super(
      `The start time must be on a ${String(granularityMinutes)}-minute boundary in the dealership's local time.`,
    );
  }
}

export class OutsideOpeningHoursError extends DomainError {
  readonly code = ERROR_CODES.OUTSIDE_OPENING_HOURS;
  readonly status = 422;

  constructor() {
    super("The appointment must fit within the dealership's opening hours on its start date.");
  }
}

// --- FR-2 step 6: service support (422) ---

export class ServiceNotSupportedAtDealershipError extends DomainError {
  readonly code = ERROR_CODES.SERVICE_NOT_SUPPORTED_AT_DEALERSHIP;
  readonly status = 422;

  constructor() {
    super('No technician at this dealership is qualified for the service type.');
  }
}

// --- FR-2 steps 7–9 and FR-3: availability (409) ---

export class VehicleAlreadyBookedError extends DomainError {
  readonly code = ERROR_CODES.VEHICLE_ALREADY_BOOKED;
  readonly status = 409;

  constructor() {
    super('The vehicle already has a confirmed appointment that overlaps this time.');
  }
}

export class NoBayAvailableError extends DomainError {
  readonly code = ERROR_CODES.NO_BAY_AVAILABLE;
  readonly status = 409;

  constructor() {
    super('No service bay is free for the whole service duration.');
  }
}

export class NoQualifiedTechnicianAvailableError extends DomainError {
  readonly code = ERROR_CODES.NO_QUALIFIED_TECHNICIAN_AVAILABLE;
  readonly status = 409;

  constructor() {
    super('No qualified technician is free for the whole service duration.');
  }
}

export class ConcurrentBookingConflictError extends DomainError {
  readonly code = ERROR_CODES.CONCURRENT_BOOKING_CONFLICT;
  readonly status = 409;

  constructor() {
    super('The slot was taken by concurrent bookings; please try again.');
  }
}

// --- FR-6: cancel (409 / 422) ---

export class AppointmentAlreadyCancelledError extends DomainError {
  readonly code = ERROR_CODES.APPOINTMENT_ALREADY_CANCELLED;
  readonly status = 409;

  constructor() {
    super('The appointment is already cancelled.');
  }
}

export class AppointmentAlreadyStartedError extends DomainError {
  readonly code = ERROR_CODES.APPOINTMENT_ALREADY_STARTED;
  readonly status = 422;

  constructor() {
    super('The appointment has already started and can no longer be cancelled.');
  }
}
