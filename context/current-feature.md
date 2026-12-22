# Current Feature: Appointment Cancellation

## Status

In Progress

## Goals

- `POST /api/v1/appointments/{id}/cancel` on a `CONFIRMED` appointment whose start is after now → `200` with the appointment resource,
  `status: CANCELLED`, `cancelledAt` = now from the injected `Clock` (AC-20, FR-6, ADR-0007)
- Right after cancelling, the same bay / technician / vehicle slot can be booked again (AC-10, AC-20)
- Already cancelled → `409 APPOINTMENT_ALREADY_CANCELLED`; start ≤ now → `422 APPOINTMENT_ALREADY_STARTED` (start exactly at now included);
  unknown id → `404 APPOINTMENT_NOT_FOUND`; malformed id → `400 VALIDATION_ERROR` naming `id` (AC-21)
- Two concurrent cancels of the same appointment → exactly one `200`, the other `409 APPOINTMENT_ALREADY_CANCELLED`; `cancelledAt` is the
  winner's and is never overwritten (AC-21)
- Check and write are one conditional `UPDATE … WHERE status = 'CONFIRMED' AND start_at > now`, never read-then-write (ADR-0003)
- Swagger docs: path param, `200` schema, `400` / `404` / `409` / `422` problems (coding standard)

## Notes

**Spec:** `context/features/appointment-cancellation-spec.md`

**ACs:** AC-10 (cancelled rows do not block, at HTTP level through the real cancel), AC-20, AC-21 (FR-6). Not here: `appointments_cancelled_total`
(`metrics`), rescheduling (out of scope, A-17).

**ADRs:**

- ADR-0003 — the database decides races: one conditional `updateMany`, then a re-read only to choose the error; the partial exclusion constraints
  (`WHERE status = 'CONFIRMED'`) free the slot with no extra cleanup
- ADR-0007 — "started" means `start_at ≤ now`, with `now` from the injected `Clock`; `cancelledAt` is that same `now`, returned in UTC `Z`
- ADR-0009 — bookings take advisory locks; cancel does not need them (single-row atomic update; a booking racing a cancel at worst sees the slot
  still busy and returns its `409`)

**Plan:**

1. Errors: `APPOINTMENT_ALREADY_CANCELLED` (409) and `APPOINTMENT_ALREADY_STARTED` (422) in `ERROR_CODES` + `AppointmentAlreadyCancelledError`,
   `AppointmentAlreadyStartedError` in `domain/errors.ts`; unit tests in `errors.spec.ts` (code, status, in the spec catalogue)
2. Repository: `cancelAppointment(id, now): Promise<boolean>` — `updateMany({ where: { id, status: 'CONFIRMED', startAt: { gt: now } },
   data: { status: 'CANCELLED', cancelledAt: now } })`, returns `count === 1`; reuses `findAppointment(id)` for the result and the error choice
3. Service: `CancellationService` (`cancellation.service.ts`) — `cancel(id)`: `now = clock.now()`; if the update changed a row → return
   `findAppointment(id)`; else re-read and pick the error: `null` → `404`, `CANCELLED` → `409`, otherwise (start ≤ now) → `422`. Unit tests with a
   fake repository and `FixedClock` for each branch (incl. `now` passed to the repository equals `cancelledAt`)
4. Controller: `@Post(':id/cancel')` `@HttpCode(200)` on `AppointmentsController` with `AppointmentIdParams`; no body; `@ApiOkResponse(Appointment)`,
   `@ApiProblemResponses` 400 / 404 / 409 / 422
5. E2E `test/appointments/appointment-cancellation.e2e.int-spec.ts` (real PostgreSQL, `FixedClock`):
   - `AC-20 200 CANCELLED with cancelledAt = now; the row is CANCELLED in the DB`
   - `AC-20 / AC-10 after cancelling, the same slot (bay, technician, vehicle) is booked again → 201 with the same bay and technician`
   - `AC-21 already cancelled → 409 APPOINTMENT_ALREADY_CANCELLED, cancelledAt unchanged`
   - `AC-21 start ≤ now → 422 APPOINTMENT_ALREADY_STARTED` (clock exactly at start, and after start); row stays `CONFIRMED`
   - `AC-21 unknown id → 404 APPOINTMENT_NOT_FOUND`; `AC-21 malformed id → 400 VALIDATION_ERROR naming id`
   - `AC-21 cancelled and started → 409` (decision 1)
   - `AC-20 a request body (e.g. `{}` or `{ "reason": "x" }`) is ignored → 200` (decision 2)
   - `AC-21 two concurrent cancels → exactly one 200, the other 409; cancelledAt is the winner's` — repeated over several rounds (and with 10
     concurrent cancels) like the AC-11 test, no sleeps (ADR-0006)
   - docs e2e: `/api/v1/appointments/{id}/cancel` listed with `200`, `400`, `404`, `409`, `422`, `500`; operation count 9
6. Docs: `examples.http` 6d – 6f (drop "Needs feature…", check 6f books the freed slot), system-design §3.2 only if the flow differs

**Tests:** names start with `AC-10` / `AC-20` / `AC-21`.

**New dependencies:** none

**Order:** 1 → 2/3 → 4 → 5 → 6

**Decisions (engineer, 2026-12-22; recorded in spec FR-6):**

1. Cancelled and started → `409 APPOINTMENT_ALREADY_CANCELLED` (the state is final)
2. No request body; any body is ignored, not rejected

**Open questions:** none

**AI log:**

- Error tests were written first and seen failing; the service test and the service were written before the first run, so the service test was
  never seen failing; the e2e tests were written after the controller | AI self-check | compensated by a mutation check: removing
  `status: 'CONFIRMED'` from the conditional update (a cancel that no longer guards the state) makes 3 e2e tests fail (already cancelled, 2 and
  10 concurrent cancels); code restored
- system-design §3.2 said the row is re-read only when no row changed; the implementation also re-reads on success to build the `200` | AI
  self-check against the docs | system-design wording updated
- Review NITs (both fixed): system-design §2 module row still showed cancel going through `BookingService` (and omitted `AppointmentQueryService`);
  `examples.http` 6f had no `# Expect` line | detected by: reviewer subagent | fix: row lists the three services; `# Expect 201 (BAY-01, TECH-01).`
