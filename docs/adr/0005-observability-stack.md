# ADR-0005: Observability — pino logs, Prometheus metrics, OpenTelemetry traces

- **Status:** Accepted (2026-12-20)

## Context
Observability is a core non-functional requirement (spec §7). We need to answer:
why was this booking rejected, how many conflicts happen, where is latency spent — locally via Docker Compose,
with a path to production tooling.

## Decision
- **Logs:** `nestjs-pino` JSON to stdout. Correlation middleware reads/generates `X-Request-Id`; pino adds `requestId` and OTel `traceId`/`spanId` to each line. One structured "booking outcome" log per request (code, dealershipId, attempts, durationMs). No PII beyond ids.
- **Metrics:** `prom-client` exposed at `/metrics`: default process metrics, `http_server_request_duration_seconds` histogram, `booking_requests_total{outcome}`, `booking_allocation_retries_total`, `appointments_cancelled_total`. Prometheus scrapes it in Compose.
- **Traces:** OpenTelemetry Node SDK started before Nest bootstraps (`tracing.ts`), auto-instrumentation for HTTP/Express/Nest, Prisma's instrumentation for queries, manual span `booking.allocate` with attributes (attempt, outcome). Export OTLP/HTTP to Jaeger all-in-one in Compose. Disabled in unit tests via `OTEL_SDK_DISABLED=true`.

## Alternatives considered
- **Winston:** slower and less structured by default than pino.
- **OTel metrics instead of prom-client:** more uniform but more setup; prom-client is simpler and Prometheus-native.
- **Grafana/Loki/Tempo stack:** more complete, too heavy for the first release; production note only.
- **Vendor APM (Datadog/New Relic):** lock-in and accounts needed.

## Consequences
- + Vendor-neutral (OTLP), runnable locally, maps to production stacks.
- + Logs, traces and error bodies share ids → a reviewer can follow one request end-to-end.
- − Three extra containers in Compose (Jaeger, Prometheus); kept optional for `yarn start:dev`.

## Implementation note (2026-12-21)

Delivery order only, decision unchanged: logs and `/metrics` ship with the core features; tracing is a stretch
feature (see the roadmap in `context/project-overview.md`). The Prometheus and Jaeger containers run under the Compose profile `observability`
(`docker compose --profile observability up`), so the default stack is `api` + `postgres`.

## Implementation note (2026-12-22)

Delivery order changed again, decision unchanged (engineer): the one-per-request `booking.outcome` log ships with the core features
(roadmap `booking-outcome-log`, spec AC-28); `/metrics`, the counters and the Prometheus container move to the stretch feature `metrics`
(spec AC-24); `metrics` and `tracing` are the last features before `release-readiness`. The log needs no new dependency, and its "record when the response finishes" design is the
one the metrics will reuse for `booking_requests_total`.
