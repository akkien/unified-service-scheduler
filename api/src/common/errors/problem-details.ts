import type { ErrorCode } from './error-codes';

export interface FieldError {
  field: string;
  messages: string[];
}

/** RFC 9457 body with the spec FR-9 extension members `code`, `requestId` and `errors`. */
export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  detail: string;
  code: ErrorCode;
  requestId: string;
  errors?: FieldError[];
}
