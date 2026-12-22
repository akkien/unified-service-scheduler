import type { ServerResponse } from 'node:http';
import type { ErrorCode } from '../errors';

/** The problem `code` the global filter sent on a response; read when the response finishes (booking outcome log, spec AC-28). */
const codes = new WeakMap<ServerResponse, ErrorCode>();

export function recordProblemCode(response: ServerResponse, code: ErrorCode): void {
  codes.set(response, code);
}

export function problemCodeOf(response: ServerResponse): ErrorCode | undefined {
  return codes.get(response);
}
