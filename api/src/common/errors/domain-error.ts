import type { ErrorCode } from './error-codes';

/**
 * Base class for expected business errors (spec FR-9). The message becomes the problem+json `detail`,
 * so it must be safe to show to clients. Framework-free: usable from `domain/` folders.
 */
export abstract class DomainError extends Error {
  abstract readonly code: ErrorCode;
  abstract readonly status: number;

  constructor(detail: string) {
    super(detail);
    this.name = new.target.name;
  }
}
