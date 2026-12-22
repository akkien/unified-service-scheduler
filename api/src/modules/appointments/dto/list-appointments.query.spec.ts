import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { AppointmentIdParams } from './appointment-id.params';
import { ListAppointmentsQuery } from './list-appointments.query';

const UUID = '10000000-0000-4000-8000-000000000001';
const VALID = {
  dealershipId: UUID,
  from: '2027-01-04T00:00:00Z',
  to: '2027-01-05T00:00:00Z',
};
const FILTERS = ['serviceTypeId', 'serviceBayId', 'technicianId', 'customerId', 'vehicleId'];

/** Fields with a validation error (same check the global ValidationPipe runs). */
function invalidFields(query: Record<string, unknown>): string[] {
  return validateSync(plainToInstance(ListAppointmentsQuery, query)).map((error) => error.property);
}

describe('ListAppointmentsQuery', () => {
  it('AC-19 accepts the required parameters alone', () => {
    expect(invalidFields(VALID)).toEqual([]);
  });

  it('AC-19 accepts every optional filter', () => {
    const filters = Object.fromEntries(FILTERS.map((field) => [field, UUID]));
    expect(invalidFields({ ...VALID, ...filters, status: 'CANCELLED' })).toEqual([]);
  });

  it.each(['dealershipId', 'from', 'to'])('AC-19 rejects a missing %s', (field) => {
    const query = Object.fromEntries(Object.entries(VALID).filter(([key]) => key !== field));
    expect(invalidFields(query)).toEqual([field]);
  });

  it.each(['dealershipId', ...FILTERS])('AC-19 rejects a malformed %s', (field) => {
    expect(invalidFields({ ...VALID, [field]: 'not-a-uuid' })).toEqual([field]);
  });

  it('AC-19 rejects a repeated filter (one value per filter)', () => {
    expect(invalidFields({ ...VALID, technicianId: [UUID, UUID] })).toEqual(['technicianId']);
  });

  it.each(['PENDING', 'confirmed', ''])('AC-19 rejects status %p', (status) => {
    expect(invalidFields({ ...VALID, status })).toEqual(['status']);
  });

  it.each(['CONFIRMED', 'CANCELLED'])('AC-19 accepts status %s', (status) => {
    expect(invalidFields({ ...VALID, status })).toEqual([]);
  });

  it.each([
    ['without an offset', '2027-01-04T00:00:00'],
    ['date only', '2027-01-04'],
    ['not a date', 'monday'],
  ])('AC-19 (ADR-0007) rejects from %s', (_, from) => {
    expect(invalidFields({ ...VALID, from })).toEqual(['from']);
  });

  it('AC-19 rejects from = to (empty half-open window)', () => {
    expect(invalidFields({ ...VALID, to: VALID.from })).toEqual(['to']);
  });

  it('AC-19 rejects from > to', () => {
    expect(invalidFields({ ...VALID, from: VALID.to, to: VALID.from })).toEqual(['to']);
  });

  it('AC-19 accepts a window of exactly 31 days', () => {
    expect(invalidFields({ ...VALID, to: '2027-02-04T00:00:00Z' })).toEqual([]);
  });

  it('AC-19 rejects a window of 31 days + 1 ms', () => {
    expect(invalidFields({ ...VALID, to: '2027-02-04T00:00:00.001Z' })).toEqual(['to']);
  });

  it('AC-19 (ADR-0007) compares from and to as instants across offsets', () => {
    // 2027-01-04T01:00+02:00 is 2027-01-03T23:00Z, so a `to` of 00:00Z on the 4th is one hour later.
    expect(
      invalidFields({ ...VALID, from: '2027-01-04T01:00:00+02:00', to: '2027-01-04T00:00:00Z' }),
    ).toEqual([]);
    // 2027-01-04T03:00+02:00 is 01:00Z, after a `to` of 00:00Z.
    expect(
      invalidFields({ ...VALID, from: '2027-01-04T03:00:00+02:00', to: '2027-01-04T00:00:00Z' }),
    ).toEqual(['to']);
  });

  it('AC-19 reports only the malformed field when from is invalid, not a window error on to', () => {
    expect(invalidFields({ ...VALID, from: 'monday' })).toEqual(['from']);
  });
});

describe('AppointmentIdParams', () => {
  it('AC-18 accepts a UUID', () => {
    expect(validateSync(plainToInstance(AppointmentIdParams, { id: UUID }))).toEqual([]);
  });

  it.each(['not-a-uuid', '123'])('AC-18 rejects a malformed id (%p)', (id) => {
    const errors = validateSync(plainToInstance(AppointmentIdParams, { id }));
    expect(errors.map((error) => error.property)).toEqual(['id']);
  });
});
