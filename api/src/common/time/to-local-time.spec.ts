import { toLocalTime } from './to-local-time';

const time = (hhmm: string) => new Date(`1970-01-01T${hhmm}:00Z`);

describe('toLocalTime', () => {
  it.each([
    ['08:00', '08:00'],
    ['17:30', '17:30'],
    ['00:00', '00:00'],
  ])('FR-8 toLocalTime maps a time column value %s to "%s"', (stored, expected) => {
    expect(toLocalTime(time(stored))).toBe(expected);
  });
});
