import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import { ValidationFailedError } from '../../../common/errors';

export const IDEMPOTENCY_KEY_HEADER = 'Idempotency-Key';
export const IDEMPOTENCY_KEY_MAX_LENGTH = 128;

/** 1–128 printable ASCII characters without spaces, `0x21`–`0x7E` (spec FR-1); also the OpenAPI `pattern` of the header. */
export const IDEMPOTENCY_KEY_PATTERN = `^[\\x21-\\x7E]{1,${String(IDEMPOTENCY_KEY_MAX_LENGTH)}}$`;
const KEY_PATTERN = new RegExp(IDEMPOTENCY_KEY_PATTERN);

/**
 * Validates the optional `Idempotency-Key` header (spec FR-1): absent → `undefined`; anything else that is not a single valid key
 * (empty, too long, spaces, non-ASCII, a repeated header — Node joins it as `a, b`) → `400 VALIDATION_ERROR` naming the header, like a body field (FR-9).
 */
export function parseIdempotencyKey(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value === 'string' && KEY_PATTERN.test(value)) return value;
  throw new ValidationFailedError([
    {
      field: IDEMPOTENCY_KEY_HEADER,
      messages: [
        `${IDEMPOTENCY_KEY_HEADER} must be 1–${String(IDEMPOTENCY_KEY_MAX_LENGTH)} printable ASCII characters without spaces`,
      ],
    },
  ]);
}

/** Handler parameter: the validated `Idempotency-Key` header, or `undefined` when absent (spec FR-1). */
export const IdempotencyKey = createParamDecorator(
  (_: unknown, context: ExecutionContext): string | undefined => {
    const { headers } = context.switchToHttp().getRequest<{ headers: Record<string, unknown> }>();
    return parseIdempotencyKey(headers[IDEMPOTENCY_KEY_HEADER.toLowerCase()]);
  },
);
