import { requestHash } from './request-hash';

const BODY = {
  dealershipId: '10000000-0000-4000-8000-000000000001',
  serviceTypeId: '20000000-0000-4000-8000-000000000001',
  customerId: '30000000-0000-4000-8000-000000000001',
  vehicleId: '40000000-0000-4000-8000-000000000001',
  startTime: '2027-01-04T09:00:00Z',
};

describe('requestHash (FR-7)', () => {
  it('AC-17 is a SHA-256 hex digest, the same for the same body', () => {
    expect(requestHash(BODY)).toMatch(/^[0-9a-f]{64}$/);
    expect(requestHash({ ...BODY })).toBe(requestHash(BODY));
  });

  it('AC-17 whitespace of the original JSON does not matter (the body is parsed first)', () => {
    const compact = JSON.parse(JSON.stringify(BODY)) as unknown;
    const spaced = JSON.parse(JSON.stringify(BODY, null, 4)) as unknown;
    expect(requestHash(spaced)).toBe(requestHash(compact));
  });

  it('AC-17 reordered fields are a different body (decision 2)', () => {
    const { dealershipId, ...rest } = BODY;
    expect(requestHash({ ...rest, dealershipId })).not.toBe(requestHash(BODY));
  });

  it.each([
    ['a reformatted startTime (same instant)', { startTime: '2027-01-04T10:00:00+01:00' }],
    ['another vehicle', { vehicleId: '40000000-0000-4000-8000-000000000002' }],
  ])('AC-17 %s is a different body', (_, change) => {
    expect(requestHash({ ...BODY, ...change })).not.toBe(requestHash(BODY));
  });

  it('AC-17 the same UUID in upper case is a different body (no normalisation)', () => {
    const lower = { ...BODY, vehicleId: '4a5b6c7d-0000-4000-8000-00000000000f' };
    expect(requestHash({ ...lower, vehicleId: lower.vehicleId.toUpperCase() })).not.toBe(
      requestHash(lower),
    );
  });
});
