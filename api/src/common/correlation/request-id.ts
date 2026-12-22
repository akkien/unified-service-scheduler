import { randomUUID } from 'node:crypto';

export const REQUEST_ID_HEADER = 'X-Request-Id';

/** Spec AC-23: 1–128 characters of `[A-Za-z0-9._-]` (accepts UUIDs and gateway ids, blocks log injection). */
const VALID_REQUEST_ID = /^[A-Za-z0-9._-]{1,128}$/;

/** Echoes a valid inbound `X-Request-Id`, otherwise generates a UUID. */
export function resolveRequestId(inbound: string | string[] | undefined): string {
  const value = Array.isArray(inbound) ? inbound[0] : inbound;
  return value !== undefined && VALID_REQUEST_ID.test(value) ? value : randomUUID();
}
