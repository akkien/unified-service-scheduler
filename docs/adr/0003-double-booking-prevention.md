# ADR-0003: Prevent double-booking with PostgreSQL exclusion constraints + bounded retry

- **Status:** Accepted (2026-12-20); amended by [ADR-0009](0009-serialise-bookings-with-advisory-locks.md) (2026-12-22): bookings are
  serialised per dealership and vehicle with advisory locks; the constraints below stay the final guard

## Context
A booking must secure a bay **and** a qualified technician for `[start, end)` (spec FR-2, FR-3, A-10, A-18).
A naive "check availability, then insert" is a race: two concurrent requests both see the slot free and both
insert (AC-11). The API must stay correct with several replicas.

## Decision
1. **Database is the final guard.** Migration adds `btree_gist` and three constraints on `appointment`:
   ```sql
   EXCLUDE USING gist (service_bay_id WITH =, tstzrange(start_at, end_at, '[)') WITH &&) WHERE (status = 'CONFIRMED')
   EXCLUDE USING gist (technician_id  WITH =, tstzrange(start_at, end_at, '[)') WITH &&) WHERE (status = 'CONFIRMED')
   EXCLUDE USING gist (vehicle_id     WITH =, tstzrange(start_at, end_at, '[)') WITH &&) WHERE (status = 'CONFIRMED')
   ```
   plus `CHECK (end_at > start_at)`. Half-open ranges make back-to-back bookings legal (AC-04); the partial
   `WHERE` makes cancelled rows irrelevant (AC-10).
2. **Application selects candidates** inside a `READ COMMITTED` transaction: vehicle overlap check, free bays of
   the dealership ordered by `code`, free qualified technicians ordered by `code`; inserts the first pair.
3. **On `23P01`** (a concurrent transaction took the resource) the transaction is rolled back and the selection
   is retried, up to `BOOKING_MAX_ALLOCATION_ATTEMPTS` (default 3). Then FR-3 decides the 409 code.
   A conflicting concurrent insert blocks until the other transaction commits/aborts, so the retry sees fresh data.

## Alternatives considered
- **`SELECT … FOR UPDATE` on bay/technician rows:** locks only existing rows, must lock both resources in a consistent order to avoid deadlocks, and still needs care for the vehicle; more code, same guarantee at best.
- **`SERIALIZABLE` isolation:** correct but aborts more broadly (serialisation failures on unrelated reads); retry logic still required; harder to reason about which resource conflicted.
- **Advisory lock per dealership (`pg_advisory_xact_lock`):** simple and correct, but serialises all bookings of a dealership, including non-conflicting ones.
- **Redis/distributed lock:** extra infrastructure and failure modes; the DB is already the source of truth.
- **App-level check only:** incorrect under concurrency.

## Consequences
- + Invariant holds regardless of replicas, code paths or manual SQL; proven by AC-11 tests against real Postgres.
- + The GiST indexes behind the constraints also speed up overlap queries.
- − Under extreme contention for the same slot a request may exhaust retries → `409 CONCURRENT_BOOKING_CONFLICT` (client may retry).
- − Depends on PostgreSQL-specific features (acceptable: Postgres is the platform standard).

## Implementation note (2026-12-22)

Decision unchanged. Prisma 7 does not expose the violated exclusion constraint's name as a structured field (ADR-0002
note), so a `23P01` is detected without knowing the resource. The retry does not need it (each attempt re-selects bay
and technician). For logs and the per-resource retry metric, `booking-allocation` derives the resource from the
re-selection: the previously chosen bay / technician is no longer free, or step 7 finds the vehicle booked; otherwise
`unknown`.
