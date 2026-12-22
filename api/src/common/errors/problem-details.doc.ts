import { ApiProperty, ApiPropertyOptional, ApiSchema } from '@nestjs/swagger';
import type { AssertSameKeys } from '../../docs/same-keys';
import { ERROR_CODES, type ErrorCode } from './error-codes';
import type { FieldError, ProblemDetails } from './problem-details';

/** OpenAPI schema of {@link FieldError}; `implements` keeps it in sync with the interface. */
@ApiSchema({ name: 'FieldError' })
export class FieldErrorDoc implements FieldError {
  @ApiProperty({ example: 'startTime' })
  field!: string;

  @ApiProperty({ type: [String], example: ['startTime must end with Z or an offset like +02:00'] })
  messages!: string[];
}

/** OpenAPI schema of the RFC 9457 problem+json body (spec FR-9). Documentation only. */
@ApiSchema({ name: 'ProblemDetails' })
export class ProblemDetailsDoc implements ProblemDetails {
  @ApiProperty({ example: 'about:blank' })
  type!: string;

  @ApiProperty({ example: 'Conflict', description: 'HTTP status phrase' })
  title!: string;

  @ApiProperty({ example: 409 })
  status!: number;

  @ApiProperty({ example: 'No service bay is free for the whole service duration.' })
  detail!: string;

  @ApiProperty({
    enum: Object.values(ERROR_CODES),
    example: ERROR_CODES.NO_BAY_AVAILABLE,
    description: 'Stable code from the error catalogue; clients act on this',
  })
  code!: ErrorCode;

  @ApiProperty({ example: 'demo-req-001', description: 'Same value as the X-Request-Id header' })
  requestId!: string;

  @ApiPropertyOptional({
    type: [FieldErrorDoc],
    description: 'Field errors, `400 VALIDATION_ERROR` only',
  })
  errors?: FieldErrorDoc[];
}

export type FieldErrorDocKeys = AssertSameKeys<FieldErrorDoc, FieldError>;
export type ProblemDetailsDocKeys = AssertSameKeys<ProblemDetailsDoc, ProblemDetails>;
