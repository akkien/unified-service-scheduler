import { Interval } from './interval';

const at = (hhmm: string) => new Date(`2027-01-04T${hhmm}:00.000Z`);
const interval = (from: string, to: string) => new Interval(at(from), at(to));

describe('Interval', () => {
  const booked = interval('09:00', '10:00');

  it.each([
    ['AC-03 overlaps at the end', interval('09:30', '10:30')],
    ['AC-03 overlaps at the start', interval('08:30', '09:30')],
    ['AC-03 overlaps when contained', interval('09:15', '09:45')],
    ['AC-03 overlaps when containing', interval('08:00', '11:00')],
    ['AC-03 overlaps when identical', interval('09:00', '10:00')],
    [
      'AC-03 overlaps by one millisecond',
      new Interval(new Date(at('10:00').getTime() - 1), at('11:00')),
    ],
  ])('%s', (_name, other) => {
    expect(booked.overlaps(other)).toBe(true);
    expect(other.overlaps(booked)).toBe(true);
  });

  it.each([
    ['AC-04 touching intervals (after) do not overlap', interval('10:00', '11:00')],
    ['AC-04 touching intervals (before) do not overlap', interval('08:00', '09:00')],
    ['AC-04 disjoint intervals do not overlap', interval('12:00', '13:00')],
  ])('%s', (_name, other) => {
    expect(booked.overlaps(other)).toBe(false);
    expect(other.overlaps(booked)).toBe(false);
  });

  it('A-10 ofDuration builds [start, start + minutes)', () => {
    expect(Interval.ofDuration(at('09:00'), 90)).toEqual(interval('09:00', '10:30'));
  });

  it('addMinutes shifts both ends and returns a new interval', () => {
    const shifted = booked.addMinutes(15);

    expect(shifted).toEqual(interval('09:15', '10:15'));
    expect(booked).toEqual(interval('09:00', '10:00'));
  });

  it('copies the input dates, so mutating them later does not change the interval', () => {
    const start = at('09:00');
    const created = new Interval(start, at('10:00'));
    start.setUTCHours(0);

    expect(created.start).toEqual(at('09:00'));
  });

  it.each([
    ['end equals start', at('09:00'), at('09:00')],
    ['end before start', at('10:00'), at('09:00')],
    ['an invalid date', new Date('not a date'), at('09:00')],
  ])('rejects an empty or invalid interval: %s', (_name, start, end) => {
    expect(() => new Interval(start, end)).toThrow(RangeError);
  });

  it.each([0, -15, 1.5])(
    'ofDuration rejects a non-positive or fractional duration (%p)',
    (minutes) => {
      expect(() => Interval.ofDuration(at('09:00'), minutes)).toThrow(RangeError);
    },
  );
});
