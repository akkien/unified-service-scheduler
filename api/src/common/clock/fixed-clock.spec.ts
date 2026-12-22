import { FixedClock } from './fixed-clock';

describe('FixedClock', () => {
  const instant = new Date('2027-03-01T09:00:00.000Z');

  it('returns the instant it was created with', () => {
    const clock = new FixedClock(instant);

    expect(clock.now().toISOString()).toBe('2027-03-01T09:00:00.000Z');
  });

  it('returns a copy so callers cannot mutate the clock', () => {
    const clock = new FixedClock(instant);

    clock.now().setUTCFullYear(2000);

    expect(clock.now().toISOString()).toBe('2027-03-01T09:00:00.000Z');
  });

  it('moves to a new instant with set()', () => {
    const clock = new FixedClock(instant);

    clock.set(new Date('2027-03-02T10:30:00.000Z'));

    expect(clock.now().toISOString()).toBe('2027-03-02T10:30:00.000Z');
  });

  it('advances deterministically by a number of milliseconds', () => {
    const clock = new FixedClock(instant);

    clock.advance(15 * 60 * 1000);

    expect(clock.now().toISOString()).toBe('2027-03-01T09:15:00.000Z');
  });
});
