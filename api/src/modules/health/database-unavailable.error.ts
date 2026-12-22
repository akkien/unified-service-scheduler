import { DomainError, ERROR_CODES } from '../../common/errors';

/** Readiness failure (spec AC-25). The detail never includes the connection string or driver message. */
export class DatabaseUnavailableError extends DomainError {
  readonly code = ERROR_CODES.DATABASE_UNAVAILABLE;
  readonly status = 503;

  constructor() {
    super('The database is not reachable.');
  }
}
