import { DomainError } from './domain-error';
import { ERROR_CODES } from './error-codes';
import type { FieldError } from './problem-details';

export class ValidationFailedError extends DomainError {
  readonly code = ERROR_CODES.VALIDATION_ERROR;
  readonly status = 400;

  constructor(readonly errors: FieldError[]) {
    super('The request is invalid.');
  }
}
