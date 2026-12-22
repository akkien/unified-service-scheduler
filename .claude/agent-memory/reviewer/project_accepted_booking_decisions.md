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
