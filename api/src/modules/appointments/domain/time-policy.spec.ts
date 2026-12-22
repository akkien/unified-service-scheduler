import { DomainError } from '../../../common/errors/domain-error';
import { Interval } from './interval';
import type { OpeningHours } from './opening-hours';
import { assertBookableTime, type BookableTimeInput } from './time-policy';

/** Mon–Fri 08:00–18:00, Sat 08:00–12:00, Sunday closed. */
const WEEK: OpeningHours[] = [
  ...([1, 2, 3, 4, 5] as const).map((weekday) => ({
    weekday,
    opensAt: '08:00',
    closesAt: '18:00',
  })),
  { weekday: 6, opensAt: '08:00', closesAt: '12:00' },
];

/** Friday 2027-01-01, London on GMT (UTC+0) in January; 2027-01-04 is a Monday. */
const NOW = '2027-01-01T00:00:00Z';

interface Case {
  start: string;
  now?: string;
  minutes?: number;
  timeZone?: string;
  minLeadMinutes?: number;
  granularityMinutes?: number;
}

function input(c: Case): BookableTimeInput {
  return {
    interval: Interval.ofDuration(new Date(c.start), c.minutes ?? 60),
    now: new Date(c.now ?? NOW),
    timeZone: c.timeZone ?? 'Europe/London',
    openingHours: WEEK,
    minLeadMinutes: c.minLeadMinutes ?? 30,
    horizonDays: 90,
    granularityMinutes: c.granularityMinutes ?? 15,
  };
}

/** The spec code of the first failing rule, or `OK`. */
function outcome(c: Case): string {
  try {
    assertBookableTime(input(c));
    return 'OK';
  } catch (error) {
    if (error instanceof DomainError) {
      return error.code;
    }
    throw error;
  }
}

describe('assertBookableTime', () => {
  it('accepts a valid weekday slot', () => {
    expect(outcome({ start: '2027-01-04T09:00:00Z' })).toBe('OK');
  });

  describe('AC-13 past and lead time (A-15)', () => {
    it('AC-13 start == now → START_TIME_IN_PAST', () => {
      expect(outcome({ start: '2027-01-04T09:00:00Z', now: '2027-01-04T09:00:00Z' })).toBe(
        'START_TIME_IN_PAST',
      );
    });

    it('AC-13 start before now → START_TIME_IN_PAST', () => {
      expect(outcome({ start: '2027-01-04T09:00:00Z', now: '2027-01-04T12:00:00Z' })).toBe(
        'START_TIME_IN_PAST',
      );
    });

    it('AC-13 start = now + 1 ms passes the past rule when the lead time is 0', () => {
      expect(
        outcome({
          start: '2027-01-04T09:00:00Z',
          now: '2027-01-04T08:59:59.999Z',
          minLeadMinutes: 0,
        }),
      ).toBe('OK');
    });

    it('AC-13 start exactly at now + 30 min passes (08:15 slot booked at 07:45:00.000)', () => {
      expect(outcome({ start: '2027-01-04T08:15:00Z', now: '2027-01-04T07:45:00.000Z' })).toBe(
        'OK',
      );
    });

    it('AC-13 start one ms closer than now + 30 min → START_TIME_TOO_SOON', () => {
      expect(outcome({ start: '2027-01-04T08:15:00Z', now: '2027-01-04T07:45:00.001Z' })).toBe(
        'START_TIME_TOO_SOON',
      );
    });

    // Start Mon 2027-01-04 09:00 London for every configured lead time.
    describe.each([
      ['60 min', 60, '2027-01-04T08:00:00.000Z', '2027-01-04T08:00:00.001Z'],
      ['24 h', 24 * 60, '2027-01-03T09:00:00.000Z', '2027-01-03T09:00:00.001Z'],
    ])(
      'AC-13 with BOOKING_MIN_LEAD_MINUTES = %s',
      (_name, minLeadMinutes, boundaryNow, lateNow) => {
        const start = '2027-01-04T09:00:00Z';

        it('AC-13 start exactly at now + lead time passes', () => {
          expect(outcome({ start, now: boundaryNow, minLeadMinutes })).toBe('OK');
        });

        it('AC-13 start one ms closer than now + lead time → START_TIME_TOO_SOON', () => {
          expect(outcome({ start, now: lateNow, minLeadMinutes })).toBe('START_TIME_TOO_SOON');
        });
      },
    );

    it('AC-13 a start 45 min ahead passes with the 30-min default but not with 60 min', () => {
      const c = { start: '2027-01-04T09:00:00Z', now: '2027-01-04T08:15:00Z' };

      expect(outcome(c)).toBe('OK');
      expect(outcome({ ...c, minLeadMinutes: 60 })).toBe('START_TIME_TOO_SOON');
    });
  });

  describe('AC-13 horizon: absolute 90 × 24 h (A-15)', () => {
    // Tue 2027-01-05 09:00Z + 90 × 24 h = Mon 2027-04-05 09:00Z = 10:00 BST (crosses the DST start).
    const now = '2027-01-05T09:00:00Z';

    it('AC-13 start exactly at now + 90 days passes, across a DST change', () => {
      expect(outcome({ start: '2027-04-05T09:00:00Z', now })).toBe('OK');
    });

    it('AC-13 start one ms after now + 90 days → START_TIME_TOO_FAR', () => {
      expect(outcome({ start: '2027-04-05T09:00:00.001Z', now })).toBe('START_TIME_TOO_FAR');
    });
  });

  describe('AC-13 alignment in dealership local time (A-13)', () => {
    it.each([
      ['09:10', '2027-01-04T09:10:00Z'],
      ['09:00:30', '2027-01-04T09:00:30Z'],
      ['09:00:00.001', '2027-01-04T09:00:00.001Z'],
    ])('AC-13 %s local → START_TIME_NOT_ALIGNED', (_name, start) => {
      expect(outcome({ start })).toBe('START_TIME_NOT_ALIGNED');
    });

    it('AC-13 a request at +02:00 for a London dealership is aligned in London time (11:00+02:00 = 09:00 London)', () => {
      expect(outcome({ start: '2027-01-04T11:00:00+02:00' })).toBe('OK');
    });

    it.each([
      ['14:45+05:30 (09:15 London) passes', '2027-01-04T14:45:00+05:30', 'OK'],
      [
        '14:40+05:30 (09:10 London) is not aligned',
        '2027-01-04T14:40:00+05:30',
        'START_TIME_NOT_ALIGNED',
      ],
    ])('AC-13 a +05:30 request: %s', (_name, start, expected) => {
      expect(outcome({ start })).toBe(expected);
    });

    describe.each<[number, string[], string[]]>([
      [10, ['09:00', '09:10', '09:20', '09:50'], ['09:05', '09:15', '09:45']],
      [30, ['09:00', '09:30', '10:00'], ['09:10', '09:15', '09:45']],
    ])(
      'AC-13 with BOOKING_SLOT_GRANULARITY_MINUTES = %i',
      (granularityMinutes, aligned, notAligned) => {
        it.each(aligned)('AC-13 %s local is aligned', (hhmm) => {
          expect(outcome({ start: `2027-01-04T${hhmm}:00Z`, granularityMinutes })).toBe('OK');
        });

        it.each(notAligned)('AC-13 %s local → START_TIME_NOT_ALIGNED', (hhmm) => {
          expect(outcome({ start: `2027-01-04T${hhmm}:00Z`, granularityMinutes })).toBe(
            'START_TIME_NOT_ALIGNED',
          );
        });
      },
    );

    it.each([
      ['15:00+05:30 (09:30 London) is aligned', '2027-01-04T15:00:00+05:30', 'OK'],
      [
        '14:45+05:30 (09:15 London) is not aligned',
        '2027-01-04T14:45:00+05:30',
        'START_TIME_NOT_ALIGNED',
      ],
    ])('AC-13 a +05:30 request with 30-min granularity: %s', (_name, start, expected) => {
      expect(outcome({ start, granularityMinutes: 30 })).toBe(expected);
    });

    it.each([
      ['09:00 local (03:15Z) is aligned', '2027-01-04T03:15:00Z', 'OK'],
      [
        '09:45 local (04:00Z, a whole UTC hour) is not aligned',
        '2027-01-04T04:00:00Z',
        'START_TIME_NOT_ALIGNED',
      ],
    ])(
      'AC-13 a +05:45 dealership (Asia/Kathmandu, 60-min granularity): %s',
      (_name, start, expected) => {
        expect(outcome({ start, timeZone: 'Asia/Kathmandu', granularityMinutes: 60 })).toBe(
          expected,
        );
      },
    );
  });

  describe('AC-12 opening hours (A-12)', () => {
    it.each([
      ['17:00–18:00 ends exactly at closing', '2027-01-04T17:00:00Z', 'OK'],
      ['17:30–18:30 ends after closing', '2027-01-04T17:30:00Z', 'OUTSIDE_OPENING_HOURS'],
      ['07:45 starts before opening', '2027-01-04T07:45:00Z', 'OUTSIDE_OPENING_HOURS'],
      ['Sunday is closed', '2027-01-03T10:00:00Z', 'OUTSIDE_OPENING_HOURS'],
    ])('AC-12 %s', (_name, start, expected) => {
      expect(outcome({ start })).toBe(expected);
    });
  });

  describe('FR-2 step 5 order: the first failing rule wins', () => {
    it.each([
      [
        'past + unaligned → START_TIME_IN_PAST',
        { start: '2027-01-04T09:10:00Z', now: '2027-01-04T12:00:00Z' },
        'START_TIME_IN_PAST',
      ],
      [
        'too soon + unaligned → START_TIME_TOO_SOON',
        { start: '2027-01-04T09:10:00Z', now: '2027-01-04T09:00:00Z' },
        'START_TIME_TOO_SOON',
      ],
      [
        'too far + unaligned + closed → START_TIME_TOO_FAR',
        { start: '2027-06-06T03:10:00Z' },
        'START_TIME_TOO_FAR',
      ],
      [
        'unaligned + outside hours → START_TIME_NOT_ALIGNED',
        { start: '2027-01-04T07:10:00Z' },
        'START_TIME_NOT_ALIGNED',
      ],
    ])('FR-2 %s', (_name, c: Case, expected) => {
      expect(outcome(c)).toBe(expected);
    });
  });
});
