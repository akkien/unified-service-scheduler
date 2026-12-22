import { Interval } from './interval';
import { fitsOpeningHours, isIsoWeekday, type OpeningHours } from './opening-hours';

const LONDON = 'Europe/London';

/** Mon–Fri 08:00–18:00, Sat 08:00–12:00, Sunday closed (seed-like week). */
const WEEK: OpeningHours[] = [
  ...([1, 2, 3, 4, 5] as const).map((weekday) => ({
    weekday,
    opensAt: '08:00',
    closesAt: '18:00',
  })),
  { weekday: 6, opensAt: '08:00', closesAt: '12:00' },
];

/** The two London DST changes in 2027 fall on Sundays, so these fixtures open on Sunday too. */
const WEEK_WITH_SUNDAY: OpeningHours[] = [
  ...WEEK,
  { weekday: 7, opensAt: '08:00', closesAt: '18:00' },
];

const slot = (isoStart: string, minutes: number) =>
  Interval.ofDuration(new Date(isoStart), minutes);

describe('fitsOpeningHours', () => {
  // 2027-01-04 is a Monday; London is on GMT (UTC+0) in January.
  it.each([
    ['AC-12 ends exactly at closing (17:00–18:00)', '2027-01-04T17:00:00Z', 60, true],
    ['AC-12 starts exactly at opening (08:00–09:00)', '2027-01-04T08:00:00Z', 60, true],
    ['AC-12 ends after closing (17:30–18:30)', '2027-01-04T17:30:00Z', 60, false],
    ['AC-12 starts before opening (07:45)', '2027-01-04T07:45:00Z', 60, false],
    ['AC-12 ends one millisecond after closing', '2027-01-04T17:00:00.001Z', 60, false],
    ['AC-12 Saturday short day: 11:00–12:00 fits', '2027-01-09T11:00:00Z', 60, true],
    ['AC-12 Saturday short day: 11:30–12:30 is outside', '2027-01-09T11:30:00Z', 60, false],
    ['AC-12 closed weekday (Sunday)', '2027-01-10T10:00:00Z', 60, false],
  ])('%s → %p', (_name, start, minutes, expected) => {
    expect(fitsOpeningHours(slot(start, minutes), WEEK, LONDON)).toBe(expected);
  });

  describe('AC-12 DST start (2027-03-28, London: 01:00 GMT → 02:00 BST, UTC+1)', () => {
    it.each([
      ['09:00 local = 08:00Z fits', '2027-03-28T08:00:00Z', 60, true],
      ['08:00 local = 07:00Z starts exactly at opening', '2027-03-28T07:00:00Z', 60, true],
      ['07:45 local = 06:45Z starts before opening', '2027-03-28T06:45:00Z', 60, false],
      ['17:00 local + 60 min ends exactly at closing', '2027-03-28T16:00:00Z', 60, true],
      ['17:30 local + 60 min ends after closing', '2027-03-28T16:30:00Z', 60, false],
    ])('%s → %p', (_name, start, minutes, expected) => {
      expect(fitsOpeningHours(slot(start, minutes), WEEK_WITH_SUNDAY, LONDON)).toBe(expected);
    });
  });

  describe('AC-12 DST end (2027-10-31, London: 02:00 BST → 01:00 GMT, UTC+0)', () => {
    it.each([
      ['09:00 local = 09:00Z fits', '2027-10-31T09:00:00Z', 60, true],
      ['07:45 local = 07:45Z starts before opening', '2027-10-31T07:45:00Z', 60, false],
      ['17:00 local + 60 min ends exactly at closing', '2027-10-31T17:00:00Z', 60, true],
      ['17:30 local + 60 min ends after closing', '2027-10-31T17:30:00Z', 60, false],
    ])('%s → %p', (_name, start, minutes, expected) => {
      expect(fitsOpeningHours(slot(start, minutes), WEEK_WITH_SUNDAY, LONDON)).toBe(expected);
    });
  });

  it('AC-12 uses the local start date, not the UTC date (Tokyo Monday 08:00 = Sunday 23:00Z)', () => {
    expect(fitsOpeningHours(slot('2027-01-03T23:00:00Z', 60), WEEK, 'Asia/Tokyo')).toBe(true);
  });

  it('AC-12 rejects an appointment crossing local midnight even if the next day opens at 00:00', () => {
    const lateHours: OpeningHours[] = [
      { weekday: 1, opensAt: '08:00', closesAt: '23:45' },
      { weekday: 2, opensAt: '00:00', closesAt: '23:45' },
    ];

    expect(fitsOpeningHours(slot('2027-01-04T23:30:00Z', 60), lateHours, LONDON)).toBe(false);
  });

  it.each<[string, OpeningHours[], string]>([
    ['an unknown time zone', WEEK, 'Mars/Olympus_Mons'],
    ['a malformed opening time', [{ weekday: 1, opensAt: '8am', closesAt: '18:00' }], LONDON],
    ['an out-of-range closing time', [{ weekday: 1, opensAt: '08:00', closesAt: '25:00' }], LONDON],
  ])(
    'throws a RangeError for %s (invalid reference data, not a client error)',
    (_name, hours, zone) => {
      expect(() => fitsOpeningHours(slot('2027-01-04T09:00:00Z', 60), hours, zone)).toThrow(
        RangeError,
      );
    },
  );

  it.each([
    [1, true],
    [7, true],
    [0, false],
    [8, false],
    [1.5, false],
  ])('A-12 isIsoWeekday(%p) → %p (database rows are checked before use)', (value, expected) => {
    expect(isIsoWeekday(value)).toBe(expected);
  });
});
