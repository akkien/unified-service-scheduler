# Current Feature: Booking Allocation

## Status

In Progress

## Goals

- Unknown dealership / service type / customer / vehicle → `DEALERSHIP_NOT_FOUND` / `SERVICE_TYPE_NOT_FOUND` / `CUSTOMER_NOT_FOUND` / `VEHICLE_NOT_FOUND`
  (`404`), checked in that order (AC-15, FR-2 step 3)
- Vehicle not owned by the customer → `422 VEHICLE_NOT_OWNED_BY_CUSTOMER` (AC-16, FR-2 step 4)
- Time rules from `scheduling-rules` applied with `clock.now()` and the env config (FR-2 step 5, AC-12, AC-13 wiring)
- No technician of the dealership qualified for the service type at all → `422 SERVICE_NOT_SUPPORTED_AT_DEALERSHIP`, regardless of time (AC-08, FR-2 step 6)
- Vehicle with an overlapping `CONFIRMED` appointment at any dealership → `409 VEHICLE_ALREADY_BOOKED`; back-to-back allowed (AC-09, FR-2 step 7)
- Only the requested dealership's bays / technicians are candidates (AC-07)
- A resource busy during any part of `[start, end)` is not eligible; touching and `CANCELLED` appointments do not block (AC-03, AC-04, AC-10)
- Only technicians qualified for the service type are assigned; a free unqualified one is never used (AC-02)
- No free bay → `409 NO_BAY_AVAILABLE` (even if a technician is free); bay free but no qualified technician free → `409 NO_QUALIFIED_TECHNICIAN_AVAILABLE`
  (AC-05, AC-06, FR-2 steps 8–9)
- Success persists a `CONFIRMED` appointment with `end = start + durationMinutes`, the lowest-`code` free bay and qualified technician (AC-01, A-09, A-10)
- Selection + insert in one `READ COMMITTED` transaction; on an exclusion violation (`mapPrismaError` → `overlap`) roll back and re-select, up to
  `BOOKING_MAX_ALLOCATION_ATTEMPTS`; then re-evaluate steps 7–9 and return their error, or `409 CONCURRENT_BOOKING_CONFLICT` (FR-3, ADR-0003)
- Each retry is logged with `attempt`, the derived conflicting resource (`bay` / `technician` / `vehicle` / `unknown`) and `dbMessage`; the database message
  is never parsed (ADR-0002 / ADR-0003 implementation notes)

## Notes

**Spec:** `context/features/booking-allocation-spec.md`

**ACs:** AC-01, AC-02, AC-03, AC-05, AC-06, AC-07, AC-08, AC-09, AC-15, AC-16 (service level; HTTP level in `booking-endpoint`). Also AC-04, AC-10 at resource
level (cheap, same queries), FR-2 steps 3–9, FR-3, A-03, A-07, A-09, A-10, A-18. Not here: idempotency (FR-2 step 2, `idempotent-booking`), 20-request
concurrency (AC-11, `booking-concurrency`), retry metric (`metrics`).

**ADRs:**

- ADR-0003 — selection + insert in one `READ COMMITTED` transaction; exclusion constraints are the final guard; bounded retry on `23P01`; FR-3 decides the 409
- ADR-0007 — time rules via `assertBookableTime` in the dealership zone; "now" from the injected `Clock`
- ADR-0002 (note) — conflicts detected only through `mapPrismaError()`; resource derived from the re-selection, never from the message

**Plan** (`api/src/modules/appointments/`):

1. `domain/errors.ts` — add one class per code: `DealershipNotFoundError`, `ServiceTypeNotFoundError`, `CustomerNotFoundError`, `VehicleNotFoundError` (404),
   `VehicleNotOwnedByCustomerError`, `ServiceNotSupportedAtDealershipError` (422), `VehicleAlreadyBookedError`, `NoBayAvailableError`,
   `NoQualifiedTechnicianAvailableError`, `ConcurrentBookingConflictError` (409); codes added to `ERROR_CODES`; `errors.spec.ts` extended (catalogue check)
2. `domain/conflict-resource.ts` — pure `deriveConflictResource({ previous: { bayId, technicianId }, vehicleBooked, firstFreeBayId, firstFreeTechnicianId })`
   → `'vehicle' | 'bay' | 'technician' | 'unknown'`: vehicle booked now → `vehicle`; first free bay differs from the previous one (or none) → `bay`; same for
   technician; otherwise `unknown` (unit-tested). Imprecise only if a lower-`code` resource was freed at the same moment — logs only, booking stays correct
3. `appointments.repository.ts` (Prisma only, no raw SQL — the overlap filter is expressible):
   - `findDealership(id)` with opening hours → mapped to domain `OpeningHours` (`IsoWeekday` checked, `HH:mm` via the shared `toLocalTime`, decision 4); `findServiceType`, `findCustomer`, `findVehicle`
   - `hasQualifiedTechnician(dealershipId, serviceTypeId)`
   - inside a transaction client: `isVehicleBooked(vehicleId, interval)`, `findFirstFreeBay(dealershipId, interval)`,
     `findFirstFreeQualifiedTechnician(dealershipId, serviceTypeId, interval)` — `findFirst` with `appointments: { none: { status: 'CONFIRMED',
     startAt: { lt: end }, endAt: { gt: start } } }`, ordered by `code` (`LIMIT 1`); `insertAppointment(...)` returning the row with bay and technician
   - `withTransaction(fn)` = `prisma.$transaction(fn, { isolationLevel: ReadCommitted })`
4. `booking.service.ts` — `book(command: { dealershipId, serviceTypeId, customerId, vehicleId, startTime: Date }): Promise<BookedAppointment>`:
   steps 3–6 outside the transaction (decision 1), then `allocate()` loop: per attempt one transaction running steps 7–9 + insert; on `overlap` log
   `warn` and retry; other errors rethrown; after the last failed attempt a read-only re-evaluation of steps 7–9 → their error or `CONCURRENT_BOOKING_CONFLICT`.
   Config via typed `ConfigService` (`BOOKING_MIN_LEAD_MINUTES`, `BOOKING_HORIZON_DAYS`, `BOOKING_SLOT_GRANULARITY_MINUTES`, `BOOKING_MAX_ALLOCATION_ATTEMPTS`);
   `Clock` via `CLOCK`; Nest `Logger` (pino), IDs only. Methods kept under 50 lines
5. `BookedAppointment` (interface): appointment fields + `serviceBay { id, code, name }`, `technician { id, code, name }`, dealership `timeZone`
   (decision 5); response mapping is `booking-endpoint`
6. `appointments.module.ts` — provides service + repository, exports `BookingService`; registered in `AppModule` (no controller yet)

**Tests:**

- Unit: `conflict-resource.spec.ts` (each resource + `unknown`); `errors.spec.ts` (`FR-9` new codes vs catalogue); `booking.service.spec.ts` with a fake
  repository for the retry loop only: `FR-3 retries after an overlap and succeeds`, `FR-3 after N overlaps re-evaluates steps 7–9 → NO_BAY_AVAILABLE`,
  `FR-3 … all still free → CONCURRENT_BOOKING_CONFLICT`, `FR-3 a non-overlap database error is rethrown, not retried`, each retry logged with
  attempt / resource / dbMessage
- Integration `test/appointments/booking.service.int-spec.ts` (Testcontainers, Nest testing module with `FixedClock`, real `BookingService` + repository);
  fixtures in `test/appointments/fixtures.ts` extend `test/db/fixtures.ts` with opening hours (Mon–Fri 08:00–18:00), qualifications, an unqualified
  technician, a second service type nobody at D1 is qualified for, a second customer:
  - `AC-01` 201-equivalent: CONFIRMED row, `end = start + 60`, BAY-1 + TECH-1 (lowest code), both of D1, technician qualified
  - `AC-02` only free technician unqualified + qualified one busy → `NO_QUALIFIED_TECHNICIAN_AVAILABLE`; both free → the qualified one, even with a higher code
  - `AC-03` busy 09:30–10:30: booking 09:00 (end overlap), 10:00 (start overlap), 09:45-contained (30-min service), 09:00–11:00 containing (120-min service) →
    that resource not assigned (next code chosen)
  - `AC-04` confirmed 09:00–10:00 on the only bay / technician: 10:00 and 08:00 succeed; `AC-10` a `CANCELLED` row does not block
  - `AC-05` all D1 bays busy, a qualified technician free → `NO_BAY_AVAILABLE`; `AC-06` bay free, qualified technicians busy → `NO_QUALIFIED_TECHNICIAN_AVAILABLE`
  - `AC-07` D1 busy, D2 free → `409`, no D2 resource used
  - `AC-08` service nobody at D1 is qualified for → `SERVICE_NOT_SUPPORTED_AT_DEALERSHIP`, also at a time when every resource is busy
  - `AC-09` vehicle booked at D2 overlapping → `VEHICLE_ALREADY_BOOKED`; back-to-back for the same vehicle succeeds
  - `AC-15` each unknown id → its `*_NOT_FOUND`; `AC-16` vehicle of another customer → `VEHICLE_NOT_OWNED_BY_CUSTOMER`
  - `AC-13` / `AC-12` wiring: start 10 min after the fixed now → `START_TIME_TOO_SOON`; Sunday → `OUTSIDE_OPENING_HOURS`
  - `FR-2` order across steps: unknown dealership + past time → 404; not owned + past → 422 ownership; past + unsupported service → `START_TIME_IN_PAST`;
    unsupported + vehicle booked → `SERVICE_NOT_SUPPORTED_AT_DEALERSHIP`; vehicle booked + no bay → `VEHICLE_ALREADY_BOOKED`; no bay + no technician → `NO_BAY_AVAILABLE`
  - `FR-3` deterministic conflict (decision 3): a spy on `insertAppointment` first commits a conflicting BAY-1 row through a separate connection → real
    `23P01` → retry assigns BAY-2; log line has `attempt: 1`, `conflict: 'bay'`, `dbMessage`; no partial row

**New dependencies:** none

**Order:** 0 → 1 → 2 → 3 → 4 → 5/6 (tests first in each step); step 0 = move `toLocalTime` from `reference-data.mapper.ts` to
`src/common/time/to-local-time.ts` (+ its tests), reference-data imports it from there

**Decisions:**

1. Steps 3–6 (references, ownership, time rules, "any qualified technician") run **outside** the transaction: they read only `now` and read-only reference
   data (A-05), so a retry would give the same answer. Only steps 7–9 + insert run in the transaction and are retried. The transaction does not lock
   anything under `READ COMMITTED`; the exclusion constraints are the guard (ADR-0003)
2. `LIMIT 1` selection (cheapest); the conflicting resource is derived by comparing the next attempt's first free bay / technician with the previous choice
   (engineer preferred this over loading all free resources)
3. Retry test: deterministic injection via a Jest spy in the integration test; parallel requests stay in `booking-concurrency` (AC-11)
4. Move `toLocalTime` to `src/common/time/`, shared by reference-data and appointments
5. Service result: appointment + bay / technician `{ id, code, name }` + dealership `timeZone`; exact JSON fixed in `booking-endpoint`

**AI log:**

- Proposal: load all free bays / technicians to derive the conflicting resource | Decision: changed to `LIMIT 1` + compare with the previous
  choice | Reason: engineer asked whether the first row is cheaper and enough — it is, at the cost of rare log imprecision
- Spread the booking command into the insert, so `startTime` leaked into `appointment.create` (TypeScript does not flag extra properties of a
  spread) | integration test (`PrismaClientValidationError`; the fake-repository unit test could not see it) | insert columns listed one by one
- Service logs missing in the integration test: a bare `TestingModule` keeps Nest's console logger | integration test | `moduleRef.useLogger(Logger)`
  as `configureApp` does
- Test expected pino `level: 'warn'`, but pino writes the numeric level (`40`) | integration test | expectation corrected (code was right)
- `conflict-resource` test and code written in one step instead of test first (small pure function) | self-check | noted
- Review NITs (all fixed): command still spread into the insert → ids passed explicitly; "one snapshot" comment wrong under READ COMMITTED and
  the final re-evaluation needlessly in a transaction → comment reworded, app client used; insert re-read bay / technician via `include` →
  built from the chosen resources; AC-07 proved only technician scope with a bare `409` → bay and technician variants with exact codes; defensive
  status test labelled AC-01 → `invariant:`; `findDealership` returned `undefined` vs `null` elsewhere → `null`
- Reviewer subagent wrote its memory to `api/.claude/agent-memory/` (wrong cwd) | engineer review of the report | merged into the repo-root
  `.claude/agent-memory/reviewer/`
