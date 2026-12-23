import { Injectable } from '@nestjs/common';
import { collectDefaultMetrics, Counter, Histogram, Registry } from '@prometheus-io/client';

export interface HttpLabels {
  method: string;
  /** Route template (`/api/v1/appointments/:id`) or `unmatched`: never a raw path, so the label set stays bounded. */
  route: string;
  status: string;
}

/**
 * Prometheus metrics of one app instance (spec AC-24, ADR-0005, system-design §5). Each instance owns its registry, so two apps in one
 * process (e2e tests) neither collide on metric names nor share counters; in production there is one app, so one registry.
 */
@Injectable()
export class Metrics {
  private readonly registry = new Registry();

  private readonly httpDuration = new Histogram<keyof HttpLabels>({
    name: 'http_server_request_duration_seconds',
    help: 'Duration of HTTP requests, from arrival to the response finishing',
    labelNames: ['method', 'route', 'status'],
    registers: [this.registry],
  });

  private readonly bookingRequests = new Counter<'outcome'>({
    name: 'booking_requests_total',
    help: 'Booking requests by outcome: confirmed, replayed or the error code (one per POST /api/v1/appointments response)',
    labelNames: ['outcome'],
    registers: [this.registry],
  });

  private readonly retries = new Counter({
    name: 'booking_allocation_retries_total',
    help: 'Allocation attempts started after an exclusion-constraint violation (FR-3)',
    registers: [this.registry],
  });

  private readonly cancellations = new Counter({
    name: 'appointments_cancelled_total',
    help: 'Appointments cancelled (FR-6)',
    registers: [this.registry],
  });

  constructor() {
    collectDefaultMetrics({ register: this.registry });
  }

  get contentType(): string {
    return this.registry.contentType;
  }

  render(): Promise<string> {
    return this.registry.metrics();
  }

  observeHttp(labels: HttpLabels, seconds: number): void {
    this.httpDuration.observe({ ...labels }, seconds);
  }

  /** The same `outcome` as the `booking.outcome` log line (AC-28). */
  bookingOutcome(outcome: string): void {
    this.bookingRequests.inc({ outcome });
  }

  allocationRetries(count: number): void {
    if (count > 0) this.retries.inc(count);
  }

  appointmentCancelled(): void {
    this.cancellations.inc();
  }
}
