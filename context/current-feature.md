# Current Feature: Booking Concurrency

## Status

In Progress

## Goals

- One bay + one qualified technician free, 20 concurrent `POST /api/v1/appointments` for the same slot (20 different vehicles) → exactly one `201` and 19 `409`
  with a code in {`NO_BAY_AVAILABLE`, `NO_QUALIFIED_TECHNICIAN_AVAILABLE`, `CONCURRENT_BOOKING_CONFLICT`} (AC-11)
- Two bays + two qualified technicians → exactly two `201` (different bays and technicians), the other 18 `409` with an allowed code (AC-11)
- After each run, a SQL self-join finds no overlapping `CONFIRMED` rows per bay, technician or vehicle, and the row count equals the number of `201`s (AC-11)
- No `500` under contention (pool / transaction timeouts surface here first) (AC-11, FR-3)
- Stable: each scenario repeated 10 rounds inside the test (fresh appointments per round), so every `yarn test:int` run proves stability (AC-11)
- Bookings of one dealership / one vehicle are serialised with transaction-scoped advisory locks (dealership, then vehicle), so concurrent inserts
  cannot deadlock; exclusion constraints + bounded retry stay the final guard; no in-process locks or test-only hooks (ADR-0003, ADR-0009)

## Notes

**Spec:** `context/features/booking-concurrency-spec.md`

**ACs:** AC-11 (API level). The DB-level part "the constraint itself rejects a direct overlapping insert" is already proved by
`test/db/constraints.int-spec.ts` (AC-11 tests from `database-schema`); the deterministic single-conflict retry by the FR-3 test in
`booking.service.int-spec.ts`. Not here: AC-17 concurrent same `Idempotency-Key` (`idempotent-booking`), AC-21 concurrent cancels.

**ADRs:**

- ADR-0003 — exclusion constraints are the final guard; `READ COMMITTED` select + insert; bounded retry; FR-3 decides the 409
- ADR-0009 (new, amends ADR-0003) — advisory locks per dealership, then per vehicle, at the start of each allocation transaction
- ADR-0006 — concurrency tests: same harness, `Promise.all` of N requests, real PostgreSQL via Testcontainers, no sleeps

**Plan:**

1. `api/test/appointments/concurrency.int-spec.ts` — full Nest app (`AppModule` + `configureApp`, `FixedClock`), real Testcontainers PostgreSQL
2. Fixture (in the test file or `test/appointments/fixtures.ts`): two dedicated dealerships so the counts are exact —
   `C1`: 1 bay, 1 qualified technician; `C2`: 2 bays, 2 qualified technicians; opening hours Mon–Fri 08:00–18:00, Europe/London; one service type;
   one customer owning 20 vehicles
3. Each round: `DELETE FROM appointment`, fire 20 requests with `Promise.all` (same slot, vehicle i), collect statuses and codes, then assert:
   count of `201`s, every other response `409` with an allowed code, `SELECT count(*)` = number of `201`s, overlap query returns 0 rows,
   the `201`s use distinct bays and technicians
4. Overlap query (one per resource column, parameterised by column name from a fixed list):
   `SELECT a.id FROM appointment a JOIN appointment b ON a.<col> = b.<col> AND a.id < b.id AND a.status = 'CONFIRMED' AND b.status = 'CONFIRMED'
   AND tstzrange(a.start_at, a.end_at, '[)') && tstzrange(b.start_at, b.end_at, '[)')`
5. 10 rounds per scenario in one `it` each (`AC-11 1 bay + 1 technician: exactly one 201 in 10 rounds of 20 concurrent requests`), with a timeout
   sized for 200 requests; on failure the message names the round and the response distribution
6. The test found `500`s (deadlocks on the exclusion constraints, then pool / transaction timeouts) → decision 4:
   `AppointmentsRepository.lockForBooking(tx, dealershipId, vehicleId)` (two parameterised `pg_advisory_xact_lock(hashtextextended(…))`), called first in
   every attempt's transaction; unit test for the call order; ADR-0009; ADR-0003 status, `system-design.md` (steps, section 8, evolution table), README

**Tests:** the file above; names start with `AC-11`. Plus `yarn test:int` run 3 times in a row locally (on top of the 10 in-test rounds), recorded in AI log

**New dependencies:** none

**Order:** 2 → 1/3/4/5 → run → 6 if needed

**Decisions:**

1. HTTP level: 20 parallel requests through the real controller, pipe and filter (Supertest against the Nest app)
2. Stability: 10 rounds per scenario inside the test, so every `yarn test:int` run proves it
3. Pool / transaction timeouts: measure with the defaults first (pg pool 10 connections shared by every query of the process, Prisma interactive
   transaction `maxWait` 2 s); only if `500`s appear, set `maxWait` / `timeout` explicitly in `withTransaction` and note it in ADR-0003's implementation
   note. No `DATABASE_POOL_SIZE` env for now. The measurement goes in the AI log either way
4. Deadlock fix: option C — per-dealership advisory lock (engineer: "this system does not need that much concurrency; booking one at a time is
   fine"), plus a per-vehicle lock taken second because A-18 spans dealerships. Recorded as ADR-0009 (amends ADR-0003, which had rejected the
   per-dealership lock). Rejected: A row locks `FOR UPDATE` (AI's recommendation; more code for throughput not needed), B retry deadlocks (symptom only)

**AI log:**

- Python edit re-opened the test file for writing before reading it and emptied it | AI noticed (0-line file) | file rewritten from the conversation
- Measurement (defaults: pg pool 10, Prisma `maxWait` 2 s / `timeout` 5 s): most runs pass (1 bay: ~23 real `23P01` retries per 10 rounds, 2 bays: ~38),
  but about 1 run in 4 fails with `500`s. Root cause (from the filter's error logs): concurrent inserts that conflict on the **same** exclusion
  constraint wait on each other's uncommitted rows and **deadlock** (Prisma `P2034`, PG `40P01`); deadlock detection takes `deadlock_timeout` (1 s),
  connections stay held, and the rest cascades into pool / transaction timeouts (`timeout exceeded when trying to connect`, `P2028`, expired
  transaction). A deadlock is not mapped by `mapPrismaError`, so it surfaces as `500`; in one run only 1 of 2 slots was booked |
  detected by: AC-11 concurrency test | fix: advisory locks per dealership, then vehicle (decision 4, ADR-0009); afterwards 20/20 runs pass, no
  `500`, no retries
- Proposal: row locks `SELECT … FOR UPDATE` in a fixed order (A) | Decision: per-dealership advisory lock (C) + vehicle lock | Reason: engineer — booking
  volume per dealership is low, serial booking is fine; simpler. AI added the vehicle lock because A-18 crosses dealerships
- The test's "at least one retry happened" assertion lost its premise once bookings are serialised (0 retries) | test run after the fix | replaced by
  the equally strict "no retry at all" (`conflictLogs` empty), which proves the locks serialise the bookings
- `/feature test`: the vehicle lock (ADR-0009) had no test → added `A-18 one vehicle booked at two dealerships at once` (20 parallel requests alternating
  C1 / C2 for one vehicle: exactly one `201`, 19 `409 VEHICLE_ALREADY_BOOKED`, no retry, no `500`); concurrency file 10/10 runs green | self-check | —
- Review NITs (all fixed): unbounded server-side lock wait → transaction-local `lock_timeout` 4 s, `55P03` mapped to `lock-timeout` →
  `409 CONCURRENT_BOOKING_CONFLICT` without retry (engineer approved; spec FR-3, ADR-0009; real-PG integration test); dealership and vehicle keys in one
  key space → separate spaces `pg_advisory_xact_lock(1|2, hashtext(id))`; system-design limits (`maxWait` vs lock wait), sequence diagram, "no distributed
  locks" wording; stale repository comment; this AI log's formatting | detected by: reviewer subagent | fix: as listed

