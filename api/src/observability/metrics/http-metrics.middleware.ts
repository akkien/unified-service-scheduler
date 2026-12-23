import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Metrics } from './metrics';

/** Label for requests no route handled: the 404 handler, or the body parser rejecting the request before routing. */
export const UNMATCHED_ROUTE = 'unmatched';

/** What Express adds to the request while routing: the mount path and the matched route. */
interface RoutedRequest {
  baseUrl?: string;
  route?: { path?: unknown };
}

/** The matched route template (`/api/v1/appointments/:id`), or {@link UNMATCHED_ROUTE}; never the raw path (unbounded labels). */
export function routeLabel(req: RoutedRequest): string {
  const path = req.route?.path;
  return typeof path === 'string' ? `${req.baseUrl ?? ''}${path}` : UNMATCHED_ROUTE;
}

/**
 * Observes `http_server_request_duration_seconds` for every request, `/metrics` and `/health/*` included (spec AC-24). Registered with
 * `app.use` first, so requests rejected by the body parser are timed too; the route is read on `finish`, after routing.
 */
export function httpMetricsMiddleware(metrics: Metrics) {
  return (req: IncomingMessage & RoutedRequest, res: ServerResponse, next: () => void): void => {
    const started = process.hrtime.bigint();
    res.once('finish', () => {
      metrics.observeHttp(
        { method: req.method ?? 'UNKNOWN', route: routeLabel(req), status: String(res.statusCode) },
        Number(process.hrtime.bigint() - started) / 1e9,
      );
    });
    next();
  };
}
