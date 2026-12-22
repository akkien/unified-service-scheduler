import { requestLogLevel } from './logger.module';

const req = (url: string) => ({ url });
const res = (statusCode: number) => ({ statusCode });

describe('requestLogLevel', () => {
  it.each(['/health/live', '/health/ready', '/health/ready?probe=k8s'])(
    'silences a successful health check (%s)',
    (url) => {
      expect(requestLogLevel(req(url), res(200))).toBe('silent');
    },
  );

  it('AC-25 still logs a failed health check (e.g. readiness 503)', () => {
    expect(requestLogLevel(req('/health/ready'), res(503))).toBe('info');
  });

  it.each(['/api/v1/appointments', '/api/v1/health/live', '/healthz'])(
    'logs other requests (%s)',
    (url) => {
      expect(requestLogLevel(req(url), res(200))).toBe('info');
    },
  );
});
