import { DomainError } from '../../../common/errors/domain-error';
import { ERROR_CODES } from '../../../common/errors/error-codes';

/** Time rules of spec FR-2 step 5 (A-12, A-13, A-15); all `422`. Details are safe for clients. */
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
