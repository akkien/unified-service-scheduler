import {
  toCustomerResponse,
  toDealershipResponse,
  toLocalTime,
  toServiceTypeResponse,
} from './reference-data.mapper';

const time = (hhmm: string) => new Date(`1970-01-01T${hhmm}:00Z`);

describe('reference-data mapper', () => {
  it.each([
    ['08:00', '08:00'],
    ['17:30', '17:30'],
    ['00:00', '00:00'],
  ])('FR-8 toLocalTime maps a time column value %s to "%s"', (stored, expected) => {
    expect(toLocalTime(time(stored))).toBe(expected);
  });

  it('FR-8 maps a dealership with opening hours as ISO weekday + local HH:mm, keeping the repository order', () => {
    const response = toDealershipResponse({
      id: 'd1',
      name: 'Northside Motors',
      timeZone: 'Europe/London',
      openingHours: [
        {
          id: 'h1',
          dealershipId: 'd1',
          weekday: 1,
          opensAt: time('08:00'),
          closesAt: time('18:00'),
        },
        {
          id: 'h6',
          dealershipId: 'd1',
          weekday: 6,
          opensAt: time('08:00'),
          closesAt: time('12:00'),
        },
      ],
    });

    expect(response).toEqual({
      id: 'd1',
      name: 'Northside Motors',
      timeZone: 'Europe/London',
      openingHours: [
        { weekday: 1, opensAt: '08:00', closesAt: '18:00' },
        { weekday: 6, opensAt: '08:00', closesAt: '12:00' },
      ],
    });
  });

  it('FR-8 maps a service type to id, code, name and duration', () => {
    expect(
      toServiceTypeResponse({
        id: 's1',
        code: 'OIL_SERVICE',
        name: 'Oil service',
        durationMinutes: 60,
      }),
    ).toEqual({
      id: 's1',
      code: 'OIL_SERVICE',
      name: 'Oil service',
      durationMinutes: 60,
    });
  });

  it('A-02 maps a customer without the email, keeping the repository order of vehicles', () => {
    const response = toCustomerResponse({
      id: 'c1',
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      vehicles: [
        { id: 'v1', customerId: 'c1', vin: 'VIN-A', make: 'VW', model: 'Golf' },
        { id: 'v2', customerId: 'c1', vin: 'VIN-B', make: 'VW', model: 'Polo' },
      ],
    });

    expect(response).toEqual({
      id: 'c1',
      name: 'Ada Lovelace',
      vehicles: [
        { id: 'v1', vin: 'VIN-A', make: 'VW', model: 'Golf' },
        { id: 'v2', vin: 'VIN-B', make: 'VW', model: 'Polo' },
      ],
    });
    expect(response).not.toHaveProperty('email');
  });
});
