const MS_PER_MINUTE = 60_000;

/**
 * Immutable half-open time interval `[start, end)` on absolute instants (ADR-0007, spec A-10).
 * Plain epoch-ms arithmetic: no time zone is involved, so no Luxon here.
 */
export class Interval {
  readonly start: Date;
  readonly end: Date;

  constructor(start: Date, end: Date) {
    const startMs = start.getTime();
    const endMs = end.getTime();
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
      throw new RangeError('Interval end must be a valid instant after its start');
    }
    this.start = new Date(startMs);
    this.end = new Date(endMs);
  }

  /** `[start, start + minutes)`, e.g. an appointment of a service type's duration. */
  static ofDuration(start: Date, minutes: number): Interval {
    if (!Number.isInteger(minutes) || minutes <= 0) {
      throw new RangeError('Interval duration must be a positive whole number of minutes');
    }
    return new Interval(start, new Date(start.getTime() + minutes * MS_PER_MINUTE));
  }

  /** Half-open overlap: touching intervals (`a.end == b.start`) do not overlap (AC-04). */
  overlaps(other: Interval): boolean {
    return this.start < other.end && other.start < this.end;
  }

  addMinutes(minutes: number): Interval {
    const offsetMs = minutes * MS_PER_MINUTE;
    return new Interval(
      new Date(this.start.getTime() + offsetMs),
      new Date(this.end.getTime() + offsetMs),
    );
  }
}
