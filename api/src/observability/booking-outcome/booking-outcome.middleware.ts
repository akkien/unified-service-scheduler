import type { IncomingMessage, ServerResponse } from 'node:http';
import type { LoggerService } from '@nestjs/common';
import type { Logger as PinoLogger } from 'pino';
import { problemCodeOf } from '../../common/filters/problem-code';
import { assignRequestId } from '../logger/logger.module';
import { runWithBookingAttempts } from './booking-attempts';
import { bookingIds, bookingOutcome } from './booking-outcome';

/** What the body parser adds to the request by the time it finishes. */
type BookingRequest = IncomingMessage & { body?: unknown };

const MESSAGE = 'Booking outcome';

/** Path without query string or trailing slash, as Express matches routes. */
function pathOf(url: string | undefined): string {
  const path = (url ?? '').split('?')[0] ?? '';
  return path.length > 1 ? path.replace(/\/+$/, '') : path;
}

/**
 * One `booking.outcome` log line per booking request, written when the response finishes (spec AC-28, ADR-0005). Registered with
 * `app.use` before Nest's body parser, so malformed JSON is logged too. Sets `req.id` early with the same function pino-http uses
 * (pino-http keeps an existing id), so the log, the `X-Request-Id` header and the problem body share one `requestId` (AC-23).
 */
export function bookingOutcomeMiddleware(bookingPath: string, appLogger: LoggerService) {
  return (req: BookingRequest, res: ServerResponse, next: () => void): void => {
    if (req.method !== 'POST' || pathOf(req.url) !== bookingPath) {
      next();
      return;
    }
    if (typeof req.id !== 'string') req.id = assignRequestId(req, res);
    const started = process.hrtime.bigint();

    runWithBookingAttempts((attempts) => {
      res.once('finish', () => {
        const fields = {
          event: 'booking.outcome',
          outcome: bookingOutcome({
            status: res.statusCode,
            problemCode: problemCodeOf(res),
            replayed: res.getHeader('Idempotent-Replayed') === 'true',
          }),
          ...bookingIds(req.body),
          attempts: attempts(),
          durationMs: Number(process.hrtime.bigint() - started) / 1e6,
        };
        // pino-http's request logger already carries `requestId`. Its typings declare `req.log` always present, but pino-http's
        // middleware never ran when the body parser rejected the request first.
        const requestLog = (req as { log?: PinoLogger }).log;
        if (requestLog !== undefined) requestLog.info(fields, MESSAGE);
        // Nest's LoggerService treats the last argument as the context, so the message goes before it.
        else appLogger.log({ ...fields, requestId: req.id }, MESSAGE, 'BookingOutcome');
      });
      next();
    });
  };
}
