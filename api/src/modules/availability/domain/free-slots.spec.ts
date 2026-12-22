import { Interval } from '../../appointments/domain/interval';
import type { OpeningHours } from '../../appointments/domain/opening-hours';
import { candidateStarts, freeSlots, type SlotRules } from './free-slots';

const LONDON = 'Europe/London';
/** Mon–Fri 08:00–18:00 local. */
const HOURS: OpeningHours[] = [1, 2, 3, 4, 5].map((weekday) => ({
  weekday: weekday as OpeningHours['weekday'],
  opensAt: '08:00',
  closesAt: '18:00',
}));
const RULES: SlotRules = {
  now: new Date('2027-01-01T00:00:00Z'),
  timeZone: LONDON,
  openingHours: HOURS,
  minLeadMinutes: 30,
  horizonDays: 90,
  granularityMinutes: 15,
};
const MONDAY = '2027-01-04';
const utc = (hhmm: string, day = MONDAY) => new Date(`${day}T${hhmm}:00Z`);
const starts = (slots: Interval[]) => slots.map((slot) => slot.start.toISOString().slice(11, 16));

function slots(overrides: Partial<Parameters<typeof freeSlots>[0]> = {}): Interval[] {
  return freeSlots({
    candidates: candidateStarts(MONDAY, LONDON, 15),
    durationMinutes: 60,
    rules: RULES,
    bayIds: ['bay-1'],
    technicianIds: ['tech-1'],
    busy: [],
    ...overrides,
  });
}

describe('candidateStarts (FR-11, ADR-0007)', () => {
  it('AC-26 every 15-min local start of the local date, as UTC instants', () => {
    const candidates = candidateStarts(MONDAY, LONDON, 15);

    expect(candidates).toHaveLength(96);
    expect(candidates[0]).toEqual(utc('00:00'));
    expect(candidates[95]).toEqual(utc('23:45'));
  });

  it('AC-26 uses local time: in BST (UTC+1) 08:00 local is 07:00Z', () => {
    expect(candidateStarts('2027-07-05', LONDON, 15)).toContainEqual(
      new Date('2027-07-05T07:00:00Z'),
    );
  });

  it('AC-26 skips local times that do not exist on a spring-forward day (London 2027-03-28 01:00–02:00)', () => {
    const candidates = candidateStarts('2027-03-28', LONDON, 15);

    expect(candidates).toHaveLength(92);
    expect(new Set(candidates.map((date) => date.getTime())).size).toBe(92);
  });
});

describe('freeSlots (FR-11, AC-26)', () => {
  it('AC-26 an idle day: every start from opening to closing − duration (ends exactly at closing, A-12)', () => {
    const result = slots();

    expect(starts(result)[0]).toBe('08:00');
    expect(starts(result).at(-1)).toBe('17:00');
    expect(result).toHaveLength(37);
    expect(result[0]?.end).toEqual(utc('09:00'));
  });

  it('AC-26 the only bay busy 10:00–11:00 removes every overlapping start, back-to-back stays (AC-04)', () => {
    const result = starts(
      slots({
        busy: [
          {
            serviceBayId: 'bay-1',
            technicianId: 'tech-x',
            interval: new Interval(utc('10:00'), utc('11:00')),
          },
        ],
      }),
    );

    expect(result).toContain('09:00');
    expect(result).not.toContain('09:15');
    expect(result).not.toContain('10:45');
    expect(result).toContain('11:00');
  });

  it('AC-26 a second free bay keeps the slot', () => {
    const result = starts(
      slots({
        bayIds: ['bay-1', 'bay-2'],
        busy: [
          {
            serviceBayId: 'bay-1',
            technicianId: 'tech-x',
            interval: new Interval(utc('10:00'), utc('11:00')),
          },
        ],
      }),
    );

    expect(result).toContain('10:00');
  });

  it('AC-26 the only qualified technician busy removes the slot even with a free bay', () => {
    const result = starts(
      slots({
        bayIds: ['bay-1', 'bay-2'],
        busy: [
          {
            serviceBayId: 'bay-2',
            technicianId: 'tech-1',
            interval: new Interval(utc('10:00'), utc('11:00')),
          },
        ],
      }),
    );

    expect(result).not.toContain('10:00');
    expect(result).toContain('11:00');
  });

  it('AC-26 no bay or no qualified technician at all → nothing', () => {
    expect(slots({ bayIds: [] })).toEqual([]);
    expect(slots({ technicianIds: [] })).toEqual([]);
  });

  it('AC-26 a closed weekday → nothing (A-12)', () => {
    expect(slots({ candidates: candidateStarts('2027-01-03', LONDON, 15) })).toEqual([]);
  });

  it('AC-26 the time policy applies: past, within the lead time and beyond the horizon are absent (A-15)', () => {
    const now = new Date('2027-01-04T09:50:00Z');
    const result = starts(slots({ rules: { ...RULES, now } }));

    expect(result[0]).toBe('10:30');
    expect(slots({ candidates: candidateStarts('2027-04-05', LONDON, 15) })).toEqual([]);
  });
});
