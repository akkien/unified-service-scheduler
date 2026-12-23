import { isUntracedRequest } from './untraced-requests';

describe('isUntracedRequest (spec §7 Observability; engineer decision 2026-12-23)', () => {
  it.each(['/health/live', '/health/ready', '/metrics', '/metrics?x=1', '/metrics/'])(
    'spec §7 probes and scrapes are not traced: %s',
    (url) => {
      expect(isUntracedRequest({ url })).toBe(true);
    },
  );

  it.each([
    '/api/v1/appointments',
    '/api/v1/availability?dealershipId=x',
    '/healthz',
    '/metricsfoo',
    '/api/v1/health/live',
    '/does-not-exist',
  ])('spec §7 every other request is traced: %s', (url) => {
    expect(isUntracedRequest({ url })).toBe(false);
  });

  it('spec §7 a request without a url is traced', () => {
    expect(isUntracedRequest({})).toBe(false);
  });
});
