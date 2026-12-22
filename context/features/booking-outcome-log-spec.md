# Booking Outcome Log

## Overview

One structured log line per booking request that says what happened, why and how long it took — the core of spec §7 Observability without
metrics infrastructure (split from `metrics` on 2026-12-22, ADR-0005 implementation note).

## Requirements

- Every `POST /api/v1/appointments` response produces exactly one `booking.outcome` JSON log line, incl. `400` (malformed JSON, validation)
  and `500` (AC-28)
- Fields: `event`, `outcome` (`confirmed`, `replayed` or the error `code`), `dealershipId`, `serviceTypeId`, `attempts`, `durationMs`,
  `requestId` (AC-28, AC-23)
- Ids only: no request body, no customer data, no idempotency key (spec §7, coding standards)

## Constraints

- ADR-0005: nestjs-pino JSON logs; one booking outcome log per request
- ADR-0003 / ADR-0009: `attempts` = allocation transactions started

## Notes

- Record when the response finishes (covers errors raised before the controller); problem `code` from the global filter; `attempts` through a
  per-request `AsyncLocalStorage` (Node built-in)
- Tests: e2e reading the captured log lines (like the concurrency test's `logDestination`)
