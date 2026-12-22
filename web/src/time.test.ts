import { describe, expect, it } from 'vitest';
import { formatLocal, localTime } from './time';

/** ADR-0007: the API answers in UTC + `timeZone`; the page shows the dealership's local time. */
describe('local time display (AC-27, ADR-0007)', () => {
  // 08:00Z in July is 09:00 in London (BST, UTC+1) and 10:00 in Berlin (CEST, UTC+2).
  const SUMMER = '2027-07-12T08:00:00.000Z';

  it('AC-27 formats an instant in the dealership zone, not in UTC (summer time)', () => {
    // Only the parts that do not depend on the ICU version (punctuation between them differs across Node builds).
    const text = formatLocal(SUMMER, 'Europe/London');
    expect(text).toContain('Mon');
    expect(text).toContain('12 Jul 2027');
    expect(text).toContain('09:00');
    expect(text).not.toContain('08:00');
  });

  it('AC-27 slot labels are local HH:mm of the given zone', () => {
    expect(localTime(SUMMER, 'Europe/London')).toBe('09:00');
    expect(localTime(SUMMER, 'Europe/Berlin')).toBe('10:00');
  });

  it('AC-27 in winter London local time equals UTC', () => {
    expect(localTime('2027-01-11T09:00:00.000Z', 'Europe/London')).toBe('09:00');
  });
});
