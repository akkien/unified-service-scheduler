# Tracing (Stretch)

## Overview

Add OpenTelemetry distributed tracing exported to Jaeger, and link logs to traces.

## Requirements

- OTel SDK starts before Nest (`tracing.ts`): HTTP, Nest and Prisma instrumentation (spec §7 Observability)
- Manual span `booking.allocate` with attempt and outcome attributes (spec §7 Observability)
- Log lines contain `traceId` / `spanId` when tracing is enabled (AC-23)
- `traceparent` propagated in and out (spec §7 Observability)
- Jaeger service in Compose under the profile `observability`; a booking made via Compose shows as one trace with Prisma spans (spec §7 Observability)
- Disabled in unit tests via `OTEL_SDK_DISABLED=true` (spec §7 Maintainability)

## Constraints

- ADR-0005: OTLP/HTTP export to Jaeger all-in-one; vendor-neutral

## Notes

- Only start after every non-stretch feature except `release-readiness` is complete. Until then logs carry
  `requestId` only (AC-23 already allows that)
- Files: `api/src/tracing.ts`, logger mixin for trace ids, Compose `jaeger` service
- README: add an "Observability" how-to (where to find a trace by `requestId`)
