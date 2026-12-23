import { SpanStatusCode, trace } from '@opentelemetry/api';
import { DomainError } from '../../common/errors/domain-error';
import { ERROR_CODES } from '../../common/errors/error-codes';
import type { BookingResult, PendingConflict } from './booking.service';

/** One allocation attempt (FR-3): booked or replayed (`done`), or lost an exclusion violation and must be retried (`retry`). */
export type AttemptStep =
  | { readonly kind: 'done'; readonly result: BookingResult }
  | { readonly kind: 'retry'; readonly pending: PendingConflict };

/** A no-op until the OTel SDK registers a provider (`tracing.ts`); the API's proxy tracer delegates to it lazily. */
const tracer = trace.getTracer('booking');

/**
 * Runs one allocation attempt inside the span `booking.allocate` (spec §7, system-design §5, ADR-0005), so the Prisma / pg spans of its
 * transaction nest under it. Attributes: `attempt`, `outcome` (`confirmed`, `replayed`, `overlap` or the error code) and the chosen
 * `bay.id` / `technician.id`. A thrown error sets status ERROR; its message is not recorded (it may carry SQL).
 */
export function inAllocateSpan(
  attempt: number,
  run: () => Promise<AttemptStep>,
): Promise<AttemptStep> {
  return tracer.startActiveSpan('booking.allocate', { attributes: { attempt } }, async (span) => {
    try {
      const step = await run();
      if (step.kind === 'done') {
        const { appointment, replayed } = step.result;
        span.setAttributes({
          outcome: replayed ? 'replayed' : 'confirmed',
          'bay.id': appointment.serviceBay.id,
          'technician.id': appointment.technician.id,
        });
      } else {
        const { bay, technician } = step.pending.previous;
        span.setAttributes({
          outcome: 'overlap',
          'bay.id': bay.id,
          'technician.id': technician.id,
        });
      }
      return step;
    } catch (error) {
      span.setAttribute(
        'outcome',
        error instanceof DomainError ? error.code : ERROR_CODES.INTERNAL_ERROR,
      );
      span.setStatus({ code: SpanStatusCode.ERROR });
      throw error;
    } finally {
      span.end();
    }
  });
}
