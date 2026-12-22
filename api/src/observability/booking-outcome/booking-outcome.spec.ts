import { bookingIds, bookingOutcome } from './booking-outcome';

describe('bookingOutcome (AC-28)', () => {
  it('AC-28 a 201 is confirmed', () => {
    expect(bookingOutcome({ status: 201, problemCode: undefined, replayed: false })).toBe(
      'confirmed',
    );
  });

  it('AC-28 a 201 replay (Idempotent-Replayed) is replayed', () => {
    expect(bookingOutcome({ status: 201, problemCode: undefined, replayed: true })).toBe(
      'replayed',
    );
  });

  it.each(['VALIDATION_ERROR', 'NO_BAY_AVAILABLE', 'INTERNAL_ERROR'])(
    'AC-28 a problem response is its code (%s)',
    (code) => {
      expect(bookingOutcome({ status: 409, problemCode: code, replayed: false })).toBe(code);
    },
  );

  it('AC-28 a non-2xx response without a recorded code is UNKNOWN (never silently confirmed)', () => {
    expect(bookingOutcome({ status: 500, problemCode: undefined, replayed: false })).toBe(
      'UNKNOWN',
    );
  });
});

describe('bookingIds (AC-28)', () => {
  const D = '10000000-0000-4000-8000-000000000001';
  const S = '20000000-0000-4000-8000-000000000001';

  it('AC-28 takes the dealership and service type ids when they are UUIDs', () => {
    expect(bookingIds({ dealershipId: D, serviceTypeId: S, customerId: 'x' })).toEqual({
      dealershipId: D,
      serviceTypeId: S,
    });
  });

  it.each([
    ['no body', undefined],
    ['a non-object body', 'text'],
    ['non-UUID values', { dealershipId: 'Bob Smith', serviceTypeId: 42 }],
  ])('AC-28 drops anything else (%s): ids only, never other body content', (_, body) => {
    expect(bookingIds(body)).toEqual({ dealershipId: undefined, serviceTypeId: undefined });
  });
});
