# Current Feature: Appointment Queries

## Status

In Progress

## Goals

- `GET /api/v1/appointments/{id}` → `200` with the appointment resource (bay, technician, start / end time in UTC `Z`, status, `timeZone`,
  `cancelledAt`) — the same shape as the `201` of FR-1 (AC-18, FR-4)
- Unknown id → `404 APPOINTMENT_NOT_FOUND`; malformed id → `400 VALIDATION_ERROR` with `errors[]` naming `id` (AC-18)
- `GET /api/v1/appointments?dealershipId&from&to` → `200 { "data": [ … ] }` with only that dealership's appointments **starting** in `[from, to)`
  (`from ≤ startTime < to`, end time not considered), sorted by `startTime` asc, then `id` asc (AC-19, FR-5, ADR-0007)
- Optional filters, one value each, combined with AND: `status` ∈ {`CONFIRMED`, `CANCELLED`}, `serviceTypeId`, `serviceBayId`, `technicianId`,
  `customerId`, `vehicleId`; without `status` both statuses are returned (AC-19)
- `from ≥ to`, window > 31 × 24 h, missing / malformed `dealershipId` / `from` / `to`, timestamps without offset, an unknown `status`, a malformed
  filter id or an unknown query parameter → `400 VALIDATION_ERROR` (AC-19, AC-14 conventions)
- Unknown `dealershipId` → `404 DEALERSHIP_NOT_FOUND`; a filter id matching nothing (or another dealership's bay / technician) → `200` with
  `data: []` (AC-19)
- Swagger docs for both endpoints: path / query params, `200` schemas and every problem+json status (coding standard)

## Notes

**Spec:** `context/features/appointment-queries-spec.md`

**ACs:** AC-18, AC-19 (FR-4, FR-5 — both updated 2026-12-22, see decisions). Cancelled rows appear in reads (status `CANCELLED`, `cancelledAt` set);
cancelling itself is `appointment-cancellation`.

**ADRs:**

- ADR-0007 — window is half-open `[from, to)` on UTC instants (applied to `startTime`); `from` / `to` need an explicit offset (`Z` / `±hh:mm`);
  responses in UTC `Z` plus the dealership `timeZone`
- ADR-0003 — reads go through the repository with Prisma only, no raw SQL

**Plan:**

1. Errors: `APPOINTMENT_NOT_FOUND` in `ERROR_CODES` + `AppointmentNotFoundError` (404) in `domain/errors.ts`; unit test in `errors.spec.ts`
2. Response mapping: generalise `toAppointmentResponse` to accept a stored appointment (`status` `CONFIRMED | CANCELLED`, `cancelledAt: Date | null`),
   so FR-1, FR-4 and FR-5 share one shape; `BookedAppointment` keeps `status: 'CONFIRMED'`. Unit tests in `appointment.response.spec.ts`
3. DTOs:
   - `dto/appointment-id.params.ts` — `@IsUUID('all') id` (so a malformed id gives our `400 VALIDATION_ERROR` with `errors[]`, not Nest's
     `ParseUUIDPipe` message)
   - `dto/list-appointments.query.ts` — required `dealershipId` (`@IsUUID('all')`), `from` / `to` (`@IsOffsetDateTime`); optional `status`
     (`@IsIn`) and `serviceTypeId`, `serviceBayId`, `technicianId`, `customerId`, `vehicleId` (`@IsOptional() @IsUUID('all')`); a check that
     `from < to` and `to − from ≤ 31 × 24 h` (absolute, like A-15's 90 days), errors reported on `to`
   - unit tests in `list-appointments.query.spec.ts`: exactly 31 days accepted, 31 days + 1 ms rejected, `from = to` and `from > to` rejected, mixed
     offsets compared as instants (`from` at `+02:00`, `to` at `Z`), no-offset timestamps rejected, malformed filter ids rejected, repeated
     parameter (`technicianId=a&technicianId=b`) rejected
4. Repository: `findAppointment(id)` and `listAppointments(criteria)` with `include` of `serviceBay`, `technician` (id, code, name) and the dealership
   `timeZone`; `where: { dealershipId, startAt: { gte: from, lt: to }, …filters only when given }`, `orderBy: [{ startAt: 'asc' }, { id: 'asc' }]`;
   the `(dealership_id, start_at)` index bounds both ends; `dealershipExists(id)` (a count, lighter than `findDealership`, which loads opening
   hours) for the `404`
5. Service: `AppointmentQueryService` (`appointment-query.service.ts`) — `get(id)` throws `AppointmentNotFoundError`; `list(criteria)` throws
   `DealershipNotFoundError` for an unknown dealership, else returns the rows; unit tests with a fake repository
6. Controller: `@Get(':id')` and `@Get()` on `AppointmentsController`; thin (validate → service → map); `@ApiOkResponse` with `Appointment` and an
   `AppointmentList` (`{ data: Appointment[] }`) schema; `@ApiProblemResponses` for `400`, `404` (and `500` via the shared decorator)
7. E2E `test/appointments/appointment-queries.e2e.int-spec.ts` (real PostgreSQL, booking fixtures, rows inserted directly so cancelled and edge
   cases are exact):
   - `AC-18 200 with bay, technician, times and status for a booked appointment` (booked through `POST`, then read back; body equals the `201` body)
   - `AC-18 a cancelled appointment is returned with status CANCELLED and cancelledAt`
   - `AC-18 unknown id → 404 APPOINTMENT_NOT_FOUND`; `AC-18 malformed id → 400 VALIDATION_ERROR naming id`
   - `AC-19 only the dealership's appointments starting in [from, to), sorted by start` — D1 and D2 rows inserted out of order; edge cases: start
     exactly at `from` (included), start exactly at `to` (excluded), started before `from` and still running at `from` (excluded), D2 row in the
     window (excluded); same start on two bays → ordered by id
   - `AC-19 each filter` (status, service type, bay, technician, customer, vehicle) and `AC-19 filters combine with AND`;
     `AC-19 without status both are returned`; `AC-19 a filter id matching nothing → 200 with an empty list`
   - `AC-19 unknown dealership → 404 DEALERSHIP_NOT_FOUND`
   - `AC-19 400 for from = to, from > to, a window over 31 days, missing dealershipId, a timestamp without offset, status=PENDING, a malformed
     technicianId, an unknown parameter`; `AC-19 exactly 31 days is accepted`
   - docs e2e (`docs.e2e.int-spec.ts`): `/api/v1/appointments/{id}` path listed, GET responses and query params documented, operation count updated
8. Docs: `examples.http` (1c and 6a: drop "Needs feature…", 6a `to` = next day `T00:00:00Z`; add a filter example, a 404 and a 400 example);
   README only if needed

**Tests:** names start with `AC-18` / `AC-19`.

**New dependencies:** none

**Order:** 1 → 2 → 3 → 4/5 → 6 → 7 → 8

**Decisions (engineer, 2026-12-22; recorded in spec FR-5 / AC-19, feature spec, system-design §3.2):**

1. List filters on **start only**: `from ≤ startTime < to`, the end time is not considered (was: overlap with `[from, to)`). A running appointment
   that started before `from` is not listed
2. Extra optional filters `serviceTypeId`, `serviceBayId`, `technicianId`, `customerId`, `vehicleId` (beside `status`), one value each, AND-combined,
   so the service manager can query freely; `dealershipId` + window stay required (per-dealership access, A-02; bounded query)
3. Unknown `dealershipId` → `404 DEALERSHIP_NOT_FOUND`; a filter id matching nothing → `200` empty list
4. Sort tie-break `id` asc
5. Dropped: the `startAt > from − 24 h` index bound (not needed once the filter is on start)

**Open questions:** none

**AI log:**

- Proposal: list returns appointments overlapping `[from, to)` (as in the original AC-19), with `status` as the only filter | Decision: filter on
  start in `[from, to)` only, plus filters by service type, bay, technician, customer and vehicle | Reason: engineer — the service manager should
  query the schedule freely; "starts in the window" is the view they need. Spec FR-5 / AC-19 updated
- Unit tests (errors, response mapping, DTOs, service) were written first and seen failing; the e2e and docs-e2e tests were written after the
  controller, so they were never seen failing | AI self-check | noted; they assert exact rows, order and fields, not just status codes
- First draft of the e2e filter assertion was a nested ternary that could pass for the wrong order | AI self-check before running | replaced by an
  `ordered()` helper deriving the FR-5 order (start, then id) from the fixture
- A raw `+` in a query-string offset is decoded as a space and gives `400` | found while writing the ADR-0007 offset test | documented in the
  Swagger description of `from` / `to` and in `examples.http` (encode as `%2B`); e2e case for both forms
