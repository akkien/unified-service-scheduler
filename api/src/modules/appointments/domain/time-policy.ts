import {
  OutsideOpeningHoursError,
  StartTimeInPastError,
  StartTimeNotAlignedError,
  StartTimeTooFarError,
  StartTimeTooSoonError,
} from './errors';
import type { Interval } from './interval';
import { fitsOpeningHours, inDealershipZone, type OpeningHours } from './opening-hours';

const MS_PER_MINUTE = 60_000;
const MS_PER_DAY = 24 * 60 * MS_PER_MINUTE;

export interface BookableTimeInput {
  /** The appointment `[start, start + duration)`. */
  readonly interval: Interval;
  /** From the injected `Clock` (ADR-0007). */
  readonly now: Date;
  /** Dealership IANA time zone (spec A-11). */
  readonly timeZone: string;
  readonly openingHours: readonly OpeningHours[];
  /** `BOOKING_MIN_LEAD_MINUTES`; 0 disables the lead time rule (spec A-15). */
  readonly minLeadMinutes: number;
  /** `BOOKING_HORIZON_DAYS`, counted as absolute 24 h days (spec A-15). */
  readonly horizonDays: number;
  /** `BOOKING_SLOT_GRANULARITY_MINUTES` (spec A-13). */
  readonly granularityMinutes: number;
}

/** Start on a granularity boundary of the dealership's local clock, with zero seconds and ms (A-13). */
function isAligned(start: Date, timeZone: string, granularityMinutes: number): boolean {
  const local = inDealershipZone(start, timeZone);
  const minuteOfDay = local.hour * 60 + local.minute;
  return local.second === 0 && local.millisecond === 0 && minuteOfDay % granularityMinutes === 0;
}

/**
 * Throws the first failing time rule in spec FR-2 step 5 order: past → too soon → too far →
 * not aligned → outside opening hours. Instant rules use epoch ms; local rules use Luxon.
 */
export function assertBookableTime(input: BookableTimeInput): void {
  const { interval, now, timeZone } = input;
  const startMs = interval.start.getTime();
  const nowMs = now.getTime();

  if (startMs <= nowMs) {
    throw new StartTimeInPastError();
  }
  if (startMs < nowMs + input.minLeadMinutes * MS_PER_MINUTE) {
    throw new StartTimeTooSoonError(input.minLeadMinutes);
  }
  if (startMs > nowMs + input.horizonDays * MS_PER_DAY) {
    throw new StartTimeTooFarError(input.horizonDays);
  }
  if (!isAligned(interval.start, timeZone, input.granularityMinutes)) {
    throw new StartTimeNotAlignedError(input.granularityMinutes);
  }
  if (!fitsOpeningHours(interval, input.openingHours, timeZone)) {
    throw new OutsideOpeningHoursError();
  }
}
