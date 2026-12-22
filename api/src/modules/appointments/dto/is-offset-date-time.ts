import { ValidateBy, type ValidationOptions } from 'class-validator';
import { DateTime } from 'luxon';

/**
 * RFC 3339 shape with an explicit offset (spec A-11): `YYYY-MM-DDTHH:mm[:ss[.SSS]](Z|±hh:mm)`. Seconds and up to 3 fraction
 * digits are allowed so `Date#toISOString()` output works; non-zero ones are rejected later as `START_TIME_NOT_ALIGNED` (A-13).
 */
const OFFSET_DATE_TIME =
  /^\d{4}-\d{2}-\d{2}T(?<hour>\d{2}):(?<minute>\d{2})(:(?<second>\d{2})(\.\d{1,3})?)?(Z|[+-]\d{2}:(?<offsetMinute>\d{2}))$/;

/** Real UTC offsets range from -12:00 to +14:00. */
const MIN_OFFSET_MINUTES = -12 * 60;
const MAX_OFFSET_MINUTES = 14 * 60;

/** Luxon rolls `24:00` over to the next day and accepts `+02:60`; RFC 3339 does not (hour ≤ 23, minute and second ≤ 59). */
function inRange(groups: Record<string, string | undefined>): boolean {
  const { hour, minute, second, offsetMinute } = groups;
  return (
    Number(hour) <= 23 &&
    Number(minute) <= 59 &&
    Number(second ?? 0) <= 59 &&
    Number(offsetMinute ?? 0) <= 59
  );
}

export function isOffsetDateTime(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const groups = OFFSET_DATE_TIME.exec(value)?.groups;
  if (groups === undefined || !inRange(groups)) return false;
  const parsed = DateTime.fromISO(value, { setZone: true });
  return (
    parsed.isValid && parsed.offset >= MIN_OFFSET_MINUTES && parsed.offset <= MAX_OFFSET_MINUTES
  );
}

/**
 * Validates an instant the controller can convert without further checks: the shape above, a real calendar date and time
 * (Luxon, ADR-0007) and a real offset. All `startTime` validation lives here, so the global pipe reports it together with
 * the other field errors (AC-14).
 */
export function IsOffsetDateTime(options?: ValidationOptions): PropertyDecorator {
  return ValidateBy(
    {
      name: 'isOffsetDateTime',
      validator: {
        validate: (value: unknown) => isOffsetDateTime(value),
        defaultMessage: () =>
          '$property must be an ISO-8601 date-time like 2027-01-11T09:00:00+00:00 (YYYY-MM-DDTHH:mm[:ss[.SSS]] with Z or ±hh:mm)',
      },
    },
    options,
  );
}
