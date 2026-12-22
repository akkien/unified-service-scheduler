import { isUUID } from 'class-validator';

export const CONFIRMED = 'confirmed';
export const REPLAYED = 'replayed';
/** A non-2xx response the problem+json filter did not write: should not happen; logged as such rather than hidden. */
export const UNKNOWN = 'UNKNOWN';

/** `outcome` of the `booking.outcome` log (spec AC-28): `confirmed`, `replayed` (FR-7) or the problem `code`. */
export function bookingOutcome(response: {
  status: number;
  problemCode: string | undefined;
  replayed: boolean;
}): string {
  if (response.problemCode !== undefined) return response.problemCode;
  if (response.status >= 200 && response.status < 300)
    return response.replayed ? REPLAYED : CONFIRMED;
  return UNKNOWN;
}

/** The two ids the log may carry, only when the body has them as UUID strings: never other body content (no PII, spec §7). */
export function bookingIds(body: unknown): { dealershipId?: string; serviceTypeId?: string } {
  const fields = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  const uuid = (value: unknown) => (typeof value === 'string' && isUUID(value) ? value : undefined);
  return { dealershipId: uuid(fields.dealershipId), serviceTypeId: uuid(fields.serviceTypeId) };
}
