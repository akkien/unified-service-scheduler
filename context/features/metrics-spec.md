# Metrics *(stretch)*

## Overview

Expose Prometheus metrics for HTTP traffic and booking outcomes; optionally scrape them from a Prometheus container. Stretch since 2026-12-22
(engineer decision, ADR-0005 implementation note); the per-request `booking.outcome` log shipped separately (`booking-outcome-log`, AC-28).

## Requirements

- `/metrics` exposes `http_server_request_duration_seconds` (method, route, status) and Node default metrics (AC-24)
- `booking_requests_total{outcome}` increments exactly once per booking request (`confirmed` or the error code) (AC-24)
- `booking_allocation_retries_total` and `appointments_cancelled_total` counters (AC-24)
- Optional: Prometheus service in Compose under the profile `observability` scrapes the API; `docker compose up` without the profile still works (spec §7 Observability)

## Constraints

- ADR-0005: prom-client + Prometheus; metric names and labels as in system-design §5

## Notes

- Files: `api/src/observability/metrics/`, HTTP duration middleware, `ops/prometheus.yml`, Compose `prometheus` service
- Tests: e2e asserting the right outcome label increments for success and for at least one 409/422 path
- Reuse the outcome recording of `booking-outcome-log` (response `finish`, problem code from the filter, attempts context)
- Open at load time (2026-12-22, unanswered): replay label (`replayed` recommended), one registry per app instance, `prom-client` approval,
  `/metrics` counted in the histogram
