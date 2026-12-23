---
name: accepted-booking-decisions
description: Booking-allocation design choices the user explicitly accepted; do not re-raise them as findings in later reviews
metadata:
  type: project
---

Accepted by the user during `booking-allocation` (2026-12-22); not findings:

- FR-2 steps 3–6 run outside the transaction (reference data read-only, A-05); only steps 7–9 + insert are in the READ COMMITTED tx and retried.
- `LIMIT 1` free-bay/technician selection; the conflicting resource for logs is derived by comparing the next attempt's first free resource with the previous choice (rare log imprecision accepted).
- FR-3 retry is proven deterministically via a Jest spy on `insertAppointment` that commits a conflicting row first; parallel requests belong to `booking-concurrency` (AC-11).
- Booking service returns `BookedAppointment` with bay/technician `{id,code,name}` + dealership `timeZone`.

**Why:** caller passed these as agreed decisions; flagging them wastes the review.
**How to apply:** skip these in later reviews (booking-endpoint, booking-concurrency, metrics) unless the code deviates from them.

Accepted for `booking-endpoint` (2026-12-22); not findings:

- `@nestjs/swagger` 12.1.3 installed early; every endpoint ships with Swagger docs (coding-standards rule); reference-data + health back-filled.
- Response schemas are documentation-only `*Doc` classes that `implements` the response interfaces (lint `no-unsafe-class-instance-assignment` forbids class DTOs as return values).
- Response body: flat ids + nested `serviceBay`/`technician` `{id,code,name}`, `toISOString()` instants, `timeZone`, `cancelledAt: null`.
- `@IsUUID('all')`; `Idempotency-Key` ignored until `idempotent-booking`; e2e files named `*.e2e.int-spec.ts`; e2e uses booking fixtures, not seed.
- HTTP e2e proves one or two cases per AC; full matrices live in `booking.service.int-spec.ts`.

Accepted for `booking-concurrency` (2026-12-22); not findings:

- ADR-0009: per-attempt advisory locks on dealership, then vehicle, separate key spaces `pg_advisory_xact_lock(1|2, hashtext(id))` (user chose over FOR UPDATE row locks and over retrying `40P01`); bookings serialised per dealership.
- Transaction-local `lock_timeout` 4 s; `55P03` → `lock-timeout` → immediate `409 CONCURRENT_BOOKING_CONFLICT`, no retry (engineer-approved, in spec FR-3). Pool `maxWait` 2 s → `500` under a burst is a documented, accepted limit (system-design risk table).
- AC-11 proven at HTTP level, 10 rounds per scenario inside the test; pool defaults kept (no DATABASE_POOL_SIZE); concurrency test asserts zero retries (`conflictLogs` empty).
- FR-3 int test's spy inserts the conflicting row through a raw `pg` client (bypasses the advisory lock), which is how the retry path stays proven.

Engineer decisions for `appointment-queries` (2026-12-22, in spec FR-5/AC-19); not findings:

- List filters on START only (`from ≤ startTime < to`), not overlap; running appts that started before `from` are excluded.
- Extra AND filters serviceTypeId/serviceBayId/technicianId/customerId/vehicleId beside status; unknown dealership → 404, unmatched filter → 200 [].
- Tie-break id asc; window = absolute 31 × 24 h; raw `+` in query offset → 400 (documented: encode as %2B).

Intentional for `appointment-cancellation` (2026-12-22); not findings:

- Cancel takes no advisory lock (ADR-0009 scope is bookings only); single conditional `updateMany`, then re-read on BOTH paths (success builds the 200, failure picks 404/409/422).
- Separate `CancellationService` (not a method on BookingService); no cancel log line / metric until `metrics` feature.
- Cancelled-and-started → 409; request body ignored, not rejected (spec FR-6).

Engineer decisions for `idempotent-booking` (2026-12-22, in spec FR-1/FR-7, ADR-0008 note); not findings:

- Key = 1–128 chars 0x21–0x7E, validated by a custom param decorator (`400` naming `Idempotency-Key`); hash = SHA-256 of `JSON.stringify(request.body)` computed in the controller (field order/values count, no normalisation; ADR-0008 "canonical" wording kept).
- Second key lookup inside the booking tx right after the advisory locks (same body ⇒ same locks ⇒ twin already committed); P2002 re-read kept for different-body races across dealerships.

Engineer decisions for `tracing` (2026-12-23); not findings:

- Deps: @opentelemetry/api, sdk-node, instrumentation (+http/express/nestjs-core/pg), @prisma/instrumentation 7.10.1; dev sdk-trace,
  context-async-hooks. `traceresponse` header (W3C L2) exposed via CORS; `traceparent` allowed. Jaeger check in CI compose job.
- `/health/*` and `/metrics` untraced; `yarn start:dev` has no tracing; pino `mixin` instead of instrumentation-pino; SIGTERM flush best effort.
- Second pass (2026-12-23): HTTP server span default attributes incl. client IP / user agent accepted (noted in ADR-0005) — never re-raise.
  Span flush via Nest `onApplicationShutdown` provider (`TracingShutdown`) fed by a module-level registry set in `tracing.ts`.
