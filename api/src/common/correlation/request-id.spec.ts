import { resolveRequestId } from './request-id';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('resolveRequestId', () => {
  it.each(['3f2c9a1e-7b4d-4c3e-9f1a-2b6d8e0c4a11', 'gw-req_42.abc', 'a'.repeat(128)])(
    'AC-23 echoes a valid inbound X-Request-Id (%s)',
    (inbound) => {
      expect(resolveRequestId(inbound)).toBe(inbound);
    },
  );

  it('AC-23 generates a UUID when the header is missing', () => {
    expect(resolveRequestId(undefined)).toMatch(UUID);
  });

  it('AC-23 generates a different UUID for each request', () => {
    expect(resolveRequestId(undefined)).not.toBe(resolveRequestId(undefined));
  });

  it.each(['', 'a'.repeat(129), 'abc def', 'id\nfake-log-line', 'ünïcode', '<script>'])(
    'AC-23 replaces a value with disallowed characters or longer than 128 (%j)',
    (inbound) => {
      const id = resolveRequestId(inbound);
      expect(id).not.toBe(inbound);
      expect(id).toMatch(UUID);
    },
  );

  it('AC-23 uses the first value when the header is repeated', () => {
    expect(resolveRequestId(['first-id', 'second-id'])).toBe('first-id');
  });
});
