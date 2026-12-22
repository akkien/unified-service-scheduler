import { DateTime } from 'luxon';
import type { Interval } from './interval';

/** ISO weekday: 1 = Monday … 7 = Sunday (Luxon's `weekday`; not JavaScript's 0 = Sunday). */
export type IsoWeekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export function isIsoWeekday(value: number): value is IsoWeekday {
  return Number.isInteger(value) && value >= 1 && value <= 7;
}

/** One opening interval of a dealership, in its local time (spec A-12, same shape as FR-8). */
export interface OpeningHours {
  readonly weekday: IsoWeekday;
  /** Local time `HH:mm`. */
  readonly opensAt: string;
  /** Local time `HH:mm`; an appointment may end exactly at closing. */
  readonly closesAt: string;
}

const HH_MM = /^(\d{2}):(\d{2})$/;

/** Throws for invalid reference data (bad zone or time); these are bugs, not client errors. */
function requireValid(value: DateTime, what: string): DateTime<true> {
  if (!isValidDateTime(value)) {
    throw new RangeError(`Invalid ${what}: ${String(value.invalidReason)}`);
  }
  return value;
}

/** `isValid` alone does not narrow `DateTime<boolean>` to `DateTime<true>` in @types/luxon. */
function isValidDateTime(value: DateTime): value is DateTime<true> {
  return value.isValid;
}

/** `instant` as a Luxon DateTime in the dealership's IANA zone; throws a RangeError for an unknown zone. */
export function inDealershipZone(instant: Date, timeZone: string): DateTime<true> {
  return requireValid(DateTime.fromJSDate(instant, { zone: timeZone }), `time zone "${timeZone}"`);
}

/** The instant of local time `hhmm` on the local calendar date of `day` (in `day`'s zone). */
function atLocalTime(day: DateTime<true>, hhmm: string): DateTime<true> {
  const match = HH_MM.exec(hhmm);
  if (match === null) {
    throw new RangeError(`Invalid opening time "${hhmm}": expected HH:mm`);
  }
  return requireValid(
    DateTime.fromObject(
      {
        year: day.year,
        month: day.month,
        day: day.day,
        hour: Number(match[1]),
        minute: Number(match[2]),
      },
      { zone: day.zone },
    ),
    `opening time "${hhmm}"`,
  );
}

/**
 * True when `interval` lies inside the opening interval of its local start date (spec A-12):
 * `open ≤ start` and `end ≤ close`. Open / close are built as local times on that date and compared
 * as instants, so DST-change days are handled; an appointment crossing local midnight never fits.
 */
export function fitsOpeningHours(
  interval: Interval,
  hours: readonly OpeningHours[],
  timeZone: string,
): boolean {
  const localStart = inDealershipZone(interval.start, timeZone);
  const day = hours.find((entry) => entry.weekday === localStart.weekday);
  if (day === undefined) {
    return false;
  }
  const opens = atLocalTime(localStart, day.opensAt).toMillis();
  const closes = atLocalTime(localStart, day.closesAt).toMillis();
  return opens <= localStart.toMillis() && interval.end.getTime() <= closes;
}
