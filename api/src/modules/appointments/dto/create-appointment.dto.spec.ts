import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { CreateAppointmentDto } from './create-appointment.dto';

const VALID = {
  dealershipId: '10000000-0000-4000-8000-000000000001',
  serviceTypeId: '20000000-0000-4000-8000-000000000001',
  customerId: '30000000-0000-4000-8000-000000000001',
  vehicleId: '40000000-0000-4000-8000-000000000001',
  startTime: '2027-01-04T09:00:00Z',
};

/** Fields with a validation error (same check the global ValidationPipe runs). */
function invalidFields(body: Record<string, unknown>): string[] {
  return validateSync(plainToInstance(CreateAppointmentDto, body)).map((error) => error.property);
}

describe('CreateAppointmentDto', () => {
  it('AC-14 accepts a complete, valid body', () => {
    expect(invalidFields(VALID)).toEqual([]);
  });

  it.each(['dealershipId', 'serviceTypeId', 'customerId', 'vehicleId', 'startTime'])(
    'AC-14 rejects a missing %s',
    (field) => {
      const body = Object.fromEntries(Object.entries(VALID).filter(([key]) => key !== field));
      expect(invalidFields(body)).toEqual([field]);
    },
  );

  it.each(['not-a-uuid', '123', 42])('AC-14 rejects a non-UUID id (%p)', (value) => {
    expect(invalidFields({ ...VALID, vehicleId: value })).toEqual(['vehicleId']);
  });

  it('AC-14 accepts a UUID of any version (not only v4)', () => {
    expect(invalidFields({ ...VALID, customerId: '0190a5b2-7c3d-7e4f-8a9b-0c1d2e3f4a5b' })).toEqual(
      [],
    );
  });

  it.each([
    ['without an offset', '2027-01-04T09:00:00'],
    ['date only', '2027-01-04'],
    ['an impossible date', '2027-02-30T09:00:00Z'],
    ['a space separator', '2027-01-04 09:00:00Z'],
    ['a lower-case z', '2027-01-04T09:00:00z'],
    ['an offset without a colon', '2027-01-04T09:00:00+0200'],
    ['not a date', 'tomorrow morning'],
    ['a number', 1798362000000],
    // Accepted by a plain ISO-8601 check but not RFC 3339 / not what the spec allows (review finding)
    ['with fractional minutes', '2027-01-04T09:30.5Z'],
    ['with fractional hours', '2027-01-04T09.5Z'],
    ['as a week date that does not exist', '2027-W53-1T09:00Z'],
    ['as a week date', '2026-W53-1T09:00Z'],
    ['as an ordinal date', '2027-004T09:00Z'],
    ['in basic format', '20270104T090000Z'],
    ['with a basic-format time', '2027-01-04T0900Z'],
    ['with the hour only', '2027-01-04T09Z'],
    ['without a day', '2027-01T09:00Z'],
    ['with a comma fraction', '2027-01-04T09:00:00,5Z'],
    ['with more than 3 fraction digits', '2027-01-04T09:00:00.0004Z'],
    ['at 24:00', '2027-01-04T24:00:00Z'],
    ['with minute 60', '2027-01-04T09:60:00Z'],
    ['with a leap second', '2027-01-04T23:59:60Z'],
    ['with an offset beyond ±14:00', '2027-01-04T09:00:00+14:59'],
    ['with an offset of -12:30', '2027-01-04T09:00:00-12:30'],
    ['with invalid offset minutes', '2027-01-04T09:00:00+02:60'],
  ])('AC-13 rejects a startTime %s', (_name, startTime) => {
    expect(invalidFields({ ...VALID, startTime })).toEqual(['startTime']);
  });

  it.each([
    ['UTC Z', '2027-01-04T09:00:00Z'],
    ['+02:00', '2027-01-04T11:00:00+02:00'],
    ['+05:30', '2027-01-04T14:30:00+05:30'],
    ['-05:00', '2027-01-04T04:00:00-05:00'],
    ['minutes only', '2027-01-04T09:00Z'],
    ['seconds and ms (alignment is checked later → 422)', '2027-01-04T09:00:30.500Z'],
    ['zero seconds and ms, as JavaScript toISOString() sends them', '2027-01-04T09:00:00.000Z'],
    ['the largest real offset +14:00', '2027-01-04T23:00:00+14:00'],
    ['the smallest real offset -12:00', '2027-01-03T21:00:00-12:00'],
  ])('AC-13 accepts a startTime with an explicit offset: %s', (_name, startTime) => {
    expect(invalidFields({ ...VALID, startTime })).toEqual([]);
  });
});
