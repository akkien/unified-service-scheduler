# Current Feature: Metrics *(stretch)*

## Status

In Progress

## Goals

- `GET /metrics` returns Prometheus text with Node default metrics and the `http_server_request_duration_seconds` histogram,
  labelled `method`, `route` (the matched route template, not the raw path) and `status` (AC-24)
- `booking_requests_total{outcome}` goes up by exactly one per `POST /api/v1/appointments` response, malformed JSON and validation `400`s
  included; `outcome` is the same value as the `booking.outcome` log: `confirmed`, `replayed` or the error code (AC-24, AC-28)
- `booking_allocation_retries_total` counts allocation attempts after the first one (FR-3, ADR-0003); `appointments_cancelled_total`
  counts successful cancellations (FR-6) (AC-24, ADR-0005)
- No Prometheus container in this feature (engineer, 2026-12-23): `/metrics` is the deliverable; `docker compose up` is unchanged

## Notes

- **Spec:** `context/features/metrics-spec.md`
- **ACs:** AC-24 (metrics); AC-28 (reused outcome; must still pass unchanged); FR-10 (`/metrics` is not versioned)
- **ADRs:**
  - ADR-0005: prom-client + Prometheus. Metric names, types and labels as in system-design §5. The Prometheus container sits under the
    `observability` profile (implementation note 2026-12-21).
- **Plan:**
  1. **Dependency:** `@prometheus-io/client` `~0.16.1` (Apache-2.0, prom-client was MIT; deps `tdigest`, `@opentelemetry/api`; engines Node 22/24/≥26).
     - Why: `prom-client` (named in ADR-0005) is deprecated on npm: "prom-client has been replaced by @prometheus-io/client". The successor is
       the same codebase moved to the Prometheus org (`prometheus/client_js`), with the same API (`Registry`, `Counter`, `Histogram`,
       `collectDefaultMetrics({ register })`).
     - Alternatives considered:
       - `prom-client` 15.1.3: works today, but deprecated: no fixes from now on.
       - OpenTelemetry metrics + Prometheus exporter: rejected in ADR-0005 (more setup).
       - `@willsoto/nestjs-prometheus`: wraps the deprecated `prom-client`.
     - Risk: a 0.x version, published 2026-08-24, 4 months old. Pin `~0.16.1`.
     - ADR impact: same library under a new name, decision unchanged → an implementation note in ADR-0005.
     - Default metrics: the event-loop-utilization pair is sampled on an interval → check that closing the app stops it (Jest open handles).
  2. **`api/src/observability/metrics/`:**
     - `metrics.ts`: a `Metrics` class that owns one `Registry` per app instance and its four metrics plus default metrics.
       Registered as a provider, so every e2e app in the same Jest process has its own counters and avoids "metric already registered".
     - `http-metrics.middleware.ts`: starts a timer per request and observes the histogram on `finish`.
       - `route`: Express `req.baseUrl + req.route.path` (e.g. `/api/v1/appointments/:id`).
       - Unmatched requests (404 handler, malformed JSON rejected before routing): the constant `unmatched`. Raw paths would make the
         label set unbounded.
       - `status` as a string.
     - `metrics.controller.ts`: `GET /metrics`, `Content-Type` from `registry.contentType`. Kept out of Swagger
       (`@ApiExcludeController`), because Prometheus text is not part of the JSON API. Excluded from the global prefix, as health is.
     - `metrics.module.ts`: global, exports `Metrics`.
  3. **Booking outcome:** `bookingOutcomeMiddleware` already computes `outcome` and `attempts` on `finish`. It also calls
     `metrics.bookingOutcome(outcome)` and `metrics.allocationRetries(max(attempts - 1, 0))`. `attempts - 1` equals the overlap retries,
     because only an exclusion violation starts another attempt (a lock timeout ends after attempt 1, ADR-0009). No change to
     `BookingService`.
  4. **Cancellations:** `CancellationService` calls `metrics.appointmentCancelled()` only when the conditional update changed the row.
     Already cancelled or already started (409/422) does not count.
  5. **`configureApp`:** register the HTTP middleware first, so it times every request, including those that end in body-parser errors.
     Pass `Metrics` to the booking middleware. Add `metrics` to the global prefix exclusions.
  6. **No Compose / ops change** (engineer, 2026-12-23): no `prometheus` service, no `ops/prometheus.yml`. The placeholder comment in
     `docker-compose.yml` is narrowed to `jaeger` (feature `tracing`).
  7. **Docs:**
     - spec AC-24: add the `replayed` outcome and the retries/cancelled counters once answered.
     - README: endpoints table keeps `/metrics` (drop "stretch" placeholder) and removes the `:9090` Prometheus row.
     - CLAUDE.md Commands: the observability profile mentions only `tracing` (jaeger); `metrics` exists.
     - system-design §5 only if a decision changes it.
     - `examples.http`: one `GET /metrics` request with `# Expect`.
     - ADR-0005: implementation note (decision unchanged): `@prometheus-io/client` replaces the deprecated `prom-client`; one registry
       per app instance; route label `unmatched`; no Prometheus container in Compose for now (`/metrics` can be scraped by any
       Prometheus). system-design §5 mentions of Prometheus in Compose follow.
- **Tests (names start with the AC id):**
  - Unit `metrics.spec.ts`:
    - AC-24 the registry exposes the four metric names and default metrics.
    - AC-24 two `Metrics` instances do not share counters.
  - Unit for the route label:
    - AC-24 a matched route gives its template.
    - AC-24 no route gives `unmatched`.
  - E2e `test/observability/metrics.e2e.int-spec.ts` (Testcontainers; read `/metrics` before and after, compare deltas):
    - AC-24 `/metrics` returns 200 `text/plain; version=0.0.4` with `process_cpu_seconds_total`.
    - AC-24 a confirmed booking increments `booking_requests_total{outcome="confirmed"}` by 1 and nothing else.
    - AC-24 an idempotent replay increments `replayed`.
    - AC-24 a 409 `NO_BAY_AVAILABLE` increments that code by 1.
    - AC-24 a 422 `START_TIME_IN_PAST` increments that code.
    - AC-24 malformed JSON increments `VALIDATION_ERROR` by 1.
    - AC-24 an exclusion violation retried once (spy, as in the AC-28 test) increments `booking_allocation_retries_total` by 1.
    - AC-24 a cancel increments `appointments_cancelled_total` by 1; a second cancel (409) does not.
    - AC-24 `GET /api/v1/appointments/{id}` is observed with `route="/api/v1/appointments/:id"`, `method="GET"`, `status="200"`.
    - AC-24 an unknown path gives `route="unmatched"`, `status="404"`.
    - FR-10 `/metrics` is not under `/api/v1` (`/api/v1/metrics` → 404).
  - Existing: the docs contract test must not list `/metrics`, and AC-28 log tests stay green.
- **Order:** dependency → `Metrics` + unit tests → HTTP middleware → controller and module → booking and cancel hooks → e2e → docs.
- **Open questions:** none. Answered by the engineer on 2026-12-23:
  1. Replays count as `outcome="replayed"`, as in the AC-28 log; spec AC-24 text updated in this feature.
  2. One registry per app instance.
  3. Dependency: `@prometheus-io/client` (replaces the deprecated `prom-client`).
  4. The histogram observes every request, `/metrics` and `/health/*` included.
  5. No Prometheus container.
- **AI log:**
  - Load (2026-12-23): the AI proposed `prom-client` `^15.1.3` (the name in ADR-0005) without checking npm's `deprecated` field; the engineer
    pointed out it is deprecated. `yarn npm info` confirms: "prom-client has been replaced by @prometheus-io/client".
  - Start: the AI documented `/metrics` in Swagger (coding-standards: "Every endpoint ships with its Swagger docs"), departing from the plan |
    engineer rejected it | kept out of Swagger (`@ApiExcludeController`) as planned; the exception is recorded in coding-standards.
  - Start: `http-foundation` test "unknown route a stretch endpoint not built yet" used `GET /metrics` as its example, now a real route |
    full `test:int` (200 ≠ 404); the AI stopped and asked | engineer approved replacing the example with `POST /metrics` (wrong method,
    same coverage).
  - Start: `@prometheus-io/client` default metrics start an event-loop-utilization `setInterval` (unref'd, never cleared) per registry |
    detected by reading `lib/metrics/eventLoopUtilization.js` | accepted: unref'd so it does not hold Jest or shutdown open; one per app.
  - Review: the booking-outcome middleware matches the path case-sensitively (`booking-outcome.middleware.ts:33`) while Express/Nest route
    case-insensitively, so `POST /api/v1/Appointments` books without a `booking_requests_total` increment or a `booking.outcome` line
    (AC-24, AC-28; predates this feature) | detected by: reviewer | fix: the path is compared lower-cased; e2e tests for AC-24
    (`/api/v1/APPOINTMENTS`) and AC-28 (`/api/v1/Appointments/`) failed first, then passed
