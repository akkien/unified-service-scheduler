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
