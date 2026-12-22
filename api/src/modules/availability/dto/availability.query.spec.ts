import { isLocalDate } from './availability.query';

describe('isLocalDate (FR-11)', () => {
  it.each(['2027-01-11', '2028-02-29'])('AC-26 accepts the calendar date %s', (value) => {
    expect(isLocalDate(value)).toBe(true);
  });

  it.each([
    ['an impossible date', '2027-02-30'],
    ['a non-leap 29 February', '2027-02-29'],
    ['a date-time', '2027-01-11T09:00:00Z'],
    ['another format', '11/01/2027'],
    ['a number', 20270111],
    ['empty', ''],
  ])('AC-26 rejects %s', (_, value) => {
    expect(isLocalDate(value)).toBe(false);
  });
});
