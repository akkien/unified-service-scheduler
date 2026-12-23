import { Metrics } from './metrics';

/** The value of one sample line, e.g. `booking_requests_total{outcome="confirmed"} 2` → 2; undefined when the line is absent. */
function sample(text: string, series: string): number | undefined {
  const line = text.split('\n').find((candidate) => candidate.startsWith(`${series} `));
  return line === undefined ? undefined : Number(line.slice(series.length + 1));
}

describe('Metrics (AC-24, ADR-0005)', () => {
  it('AC-24 the registry exposes the HTTP histogram, the three booking counters and Node default metrics', async () => {
    const text = await new Metrics().render();

    for (const name of [
      'http_server_request_duration_seconds',
      'booking_requests_total',
      'booking_allocation_retries_total',
      'appointments_cancelled_total',
      'process_cpu_seconds_total',
      'nodejs_eventloop_lag_seconds',
    ]) {
      expect(text).toContain(`# TYPE ${name} `);
    }
    expect(text).toContain('# TYPE http_server_request_duration_seconds histogram');
  });

  it('AC-24 serves the Prometheus text content type', () => {
    expect(new Metrics().contentType).toMatch(/^text\/plain; version=0\.0\.4/);
  });

  it('AC-24 counts booking outcomes by label, retries by amount and cancellations by one', async () => {
    const metrics = new Metrics();

    metrics.bookingOutcome('confirmed');
    metrics.bookingOutcome('confirmed');
    metrics.bookingOutcome('NO_BAY_AVAILABLE');
    metrics.allocationRetries(2);
    metrics.allocationRetries(0);
    metrics.appointmentCancelled();
    const text = await metrics.render();

    expect(sample(text, 'booking_requests_total{outcome="confirmed"}')).toBe(2);
    expect(sample(text, 'booking_requests_total{outcome="NO_BAY_AVAILABLE"}')).toBe(1);
    expect(sample(text, 'booking_allocation_retries_total')).toBe(2);
    expect(sample(text, 'appointments_cancelled_total')).toBe(1);
  });

  it('AC-24 observes a request duration under its method, route and status', async () => {
    const metrics = new Metrics();

    metrics.observeHttp({ method: 'GET', route: '/api/v1/appointments/:id', status: '200' }, 0.02);
    const text = await metrics.render();

    expect(
      sample(
        text,
        'http_server_request_duration_seconds_count{method="GET",route="/api/v1/appointments/:id",status="200"}',
      ),
    ).toBe(1);
  });

  it('AC-24 two instances (two apps in one process) neither collide nor share counters', async () => {
    const first = new Metrics();
    const second = new Metrics();

    first.appointmentCancelled();

    expect(sample(await first.render(), 'appointments_cancelled_total')).toBe(1);
    expect(sample(await second.render(), 'appointments_cancelled_total')).toBe(0);
  });
});
