import { DateTime } from 'luxon';
import { DomainError } from '../../../common/errors/domain-error';
import { Interval } from '../../appointments/domain/interval';
import { assertBookableTime, type BookableTimeInput } from '../../appointments/domain/time-policy';

/** The FR-2 step 5 inputs that do not depend on the slot (the time policy of booking, reused as is). */
export type SlotRules = Omit<BookableTimeInput, 'interval'>;

/** A `CONFIRMED` appointment of the dealership on that day (cancelled ones never block, AC-10). */
export interface BusyInterval {
  readonly serviceBayId: string;
  readonly technicianId: string;
  readonly interval: Interval;
}

const MINUTES_PER_DAY = 24 * 60;

/**
 * Every start on the `granularityMinutes` grid of the dealership's **local** date `date` (`YYYY-MM-DD`), as UTC instants (ADR-0007).
 * Local times that do not exist (the skipped hour of a spring-forward day) are left out instead of being shifted by Luxon.
 */
export function candidateStarts(
  date: string,
  timeZone: string,
  granularityMinutes: number,
): Date[] {
  const day = DateTime.fromISO(date, { zone: timeZone });
  if (!day.isValid) throw new RangeError(`Invalid date ${date} or time zone ${timeZone}`);
  const starts: Date[] = [];
  for (let minuteOfDay = 0; minuteOfDay < MINUTES_PER_DAY; minuteOfDay += granularityMinutes) {
    const hour = Math.floor(minuteOfDay / 60);
    const minute = minuteOfDay % 60;
    const local = day.set({ hour, minute, second: 0, millisecond: 0 });
    if (local.hour === hour && local.minute === minute) starts.push(local.toJSDate());
  }
  return starts;
}

function passesTimePolicy(interval: Interval, rules: SlotRules): boolean {
  try {
    assertBookableTime({ ...rules, interval });
    return true;
  } catch (error) {
    if (error instanceof DomainError) return false;
    throw error;
  }
}

/**
 * FR-11: the candidates where FR-2 steps 5, 8 and 9 would pass (step 7, the vehicle, is ignored): the time policy of booking, and at least one
 * bay and one qualified technician with no busy interval overlapping `[start, start + duration)` (half-open, AC-04).
 */
export function freeSlots(input: {
  candidates: readonly Date[];
  durationMinutes: number;
  rules: SlotRules;
  bayIds: readonly string[];
  technicianIds: readonly string[];
  busy: readonly BusyInterval[];
}): Interval[] {
  const isFree = (interval: Interval, id: string, key: 'serviceBayId' | 'technicianId') =>
    !input.busy.some((entry) => entry[key] === id && entry.interval.overlaps(interval));

  return input.candidates
    .map((start) => Interval.ofDuration(start, input.durationMinutes))
    .filter(
      (interval) =>
        passesTimePolicy(interval, input.rules) &&
        input.bayIds.some((id) => isFree(interval, id, 'serviceBayId')) &&
        input.technicianIds.some((id) => isFree(interval, id, 'technicianId')),
    );
}
