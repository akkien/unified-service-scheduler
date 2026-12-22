# Current Feature: Availability Endpoint (stretch)

## Status

In Progress

## Goals

- `GET /api/v1/availability?dealershipId&serviceTypeId&date=YYYY-MM-DD` returns the start times on the dealership's **local** date, on the
  `BOOKING_SLOT_GRANULARITY_MINUTES` grid (15 min), where FR-2 steps 5–9 would pass, ignoring the vehicle (FR-11, ADR-0007)
- A slot is returned only if: it passes the time policy (past / lead time / horizon / alignment / opening hours, step 5, same `assertBookableTime`
  as booking) and at least one bay **and** one qualified technician of the dealership are free for the whole `[start, start + duration)`
  (steps 8–9, half-open, cancelled appointments ignored) (AC-26, A-10, AC-04, AC-10)
- Busy or out-of-hours slots are absent; a closed day or a day outside the horizon gives an empty list (AC-26)
- Consistency: booking any returned slot (with a free vehicle) on an otherwise idle DB succeeds (AC-26)
- Errors: malformed query → `400`; unknown dealership / service type → `404`; service not supported at the dealership → `422 SERVICE_NOT_SUPPORTED_AT_DEALERSHIP` (decision 1)
- Swagger for the endpoint (coding standard; the contract tests from `api-docs-harness` enforce it)

## Notes

**Spec:** `context/features/availability-endpoint-spec.md` (stretch; every non-stretch feature except `release-readiness` is done)

**ACs:** AC-26 (FR-11).

**ADRs:**

- ADR-0007 — slots generated in dealership local time (Luxon, DST-safe), compared and returned as UTC instants plus `timeZone`; half-open
  intervals
- ADR-0003 — reads outside any transaction: the list is advisory; a booking still decides inside its transaction (system-design §11 "never
  cached", "POST stays the authority")
- ADR-0006 — e2e against real PostgreSQL; a DST date (London 2027-03-28 is a Sunday, so the next Monday 2027-03-29 is the first BST weekday) is
  covered via the time policy

**Plan:**

1. Domain (pure, `src/modules/availability/domain/`):
   - `candidateStarts(date, timeZone, granularityMinutes)` — every local `HH:mm` on the grid for that local date as UTC instants (Luxon; skips
     non-existent local times on a spring-forward day)
   - `freeSlots({ candidates, durationMinutes, policy, bays, technicians, busy })` — keeps a candidate if `assertBookableTime` passes (reused,
     not copied) and some bay and some qualified technician have no busy interval overlapping it
   - unit tests: grid size, closing boundary (ends exactly at closing → kept, A-12), lead time / past / horizon cut-offs, a busy bay with a free
     second bay, a busy only-qualified technician, back-to-back (AC-04), DST spring-forward date, closed weekday → none
2. Repository (`availability.repository.ts`, Prisma only): bays of the dealership; technicians qualified for the service type; `CONFIRMED`
   appointments of the dealership overlapping the local day (one query, bay / technician ids + interval) — the "one range query per resource
   type" of system-design §3.2 folded into one query on `(dealership_id, start_at)`
3. Service: loads dealership (opening hours, zone) and service type (`404`s), service-supported check (`422`, decision 1), calls the domain
4. DTO `dto/availability.query.ts`: `dealershipId`, `serviceTypeId` (`@IsUUID('all')`), `date` (`YYYY-MM-DD`, a real calendar date)
5. Controller `GET availability` (prefix `/api/v1`), response per decision 2, Swagger
6. E2E `test/availability/availability.e2e.int-spec.ts` (real PostgreSQL, booking fixtures, `FixedClock`):
   - `AC-26 an idle Monday returns every 15-min start from opening to closing − duration`
   - `AC-26 slots blocked by busy bays (all bays) or the only qualified technician are absent; a second free bay keeps them`
   - `AC-26 cancelled appointments do not block (AC-10)`; `AC-26 back-to-back with a busy slot is available (AC-04)`
   - `AC-26 closed day (Sunday) → empty`; `past / within lead time / beyond horizon → absent`
   - `AC-26 every returned slot can be booked` (book each on a reset DB, all `201`)
   - `400` malformed date / ids; `404` unknown dealership / service type; `422 SERVICE_NOT_SUPPORTED_AT_DEALERSHIP` (BRAKES at D1)
7. Docs: `examples.http` (a seeded day at Northside), system-design §3.2 availability line, README URL table if needed

**Tests:** names start with `AC-26`.

**New dependencies:** none

**Order:** 1 → 2/3 → 4/5 → 6 → 7

**Decisions (engineer, 2026-12-22; recorded in spec FR-11):**

1. Service not supported at the dealership → `422 SERVICE_NOT_SUPPORTED_AT_DEALERSHIP` (same rule order as booking)
2. Response `{ "data": [ { "startTime", "endTime" } ], "date", "timeZone" }`; no bay / technician ids
3. Past or beyond-horizon date → `200` with empty `data`

**Open questions:** none

**AI log:**

- Domain unit tests (candidates, free slots, local date) were written first and seen failing; service / repository / controller are covered by
  the e2e test written after them | AI self-check | noted
- Plan said "one range query per resource type"; implemented as one query of the day's `CONFIRMED` appointments (both resource ids per row),
  filtered in memory | AI design choice | system-design §3.2 updated to match
- The docs e2e endpoint list / operation count (9 → 10) had to be updated for the new endpoint; the contract checks themselves passed for it
  unchanged | test run | expected update, not a weakened test
- `examples.http` 0d verified on a fresh stack (ports 3100 / 5433, removed afterwards): 37 slots 08:00Z–17:00Z, `timeZone` Europe/London |
  manual check | —
