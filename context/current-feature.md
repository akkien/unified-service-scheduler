# Current Feature: Booking Outcome Log

## Status

In Progress

## Goals

- Every `POST /api/v1/appointments` response produces exactly one `booking.outcome` JSON log line, incl. `400` (malformed JSON, validation),
  `404`, `409`, `422` and `500` (AC-28)
- Fields: `event: "booking.outcome"`, `outcome` (`confirmed`, `replayed` or the error `code`), `dealershipId`, `serviceTypeId`, `attempts`,
  `durationMs`, `requestId` — the same `requestId` as the response header and the problem+json body (AC-28, AC-23)
- `attempts` = allocation transactions started (`0` when the request stopped before allocation, e.g. validation, `404`, `422`, replay at step 2)
  (AC-28, ADR-0003, ADR-0009)
- Ids only: `dealershipId` / `serviceTypeId` only when the body carries them as UUID strings; no body, no customer data, no idempotency key
  (spec §7, coding standards)

## Notes

**Spec:** `context/features/booking-outcome-log-spec.md` (split from `metrics` on 2026-12-22; `metrics` is now stretch, roadmap #17)

**ACs:** AC-28 (new), AC-23 (same `requestId`).

**ADRs:**

- ADR-0005 — nestjs-pino JSON logs, one booking outcome log per request; implementation note 2026-12-22 (log core, metrics stretch)
- ADR-0003 / ADR-0009 — an allocation attempt is one transaction (advisory locks, steps 7–9, insert)

**Plan:**

1. `src/observability/booking-outcome/`:
   - `booking-attempts.ts` — a per-request `AsyncLocalStorage` (Node built-in) holding the attempt count; `recordBookingAttempt()` is a no-op
     outside a booking request (unit tests, other callers)
   - `booking-outcome.ts` (pure) — `bookingOutcome(status, problemCode, replayed)` → `confirmed` / `replayed` / code; `bookingIds(body)` → the
     two ids when they are UUID strings
   - `booking-outcome.middleware.ts` — Express middleware registered in `configureApp` (so it runs **before** the body parser and sees malformed
     JSON too), only for `POST /api/v1/appointments`: makes sure `req.id` is set (the same `assignRequestId` pino-http uses — pino-http keeps an
     existing `req.id`), starts the timer, runs the rest of the request inside the attempts context, and logs once on `res` `finish`
2. `ProblemDetailsFilter` records the problem `code` for the response (`WeakMap<ServerResponse, ErrorCode>`, `problemCodeOf(res)`)
3. `BookingService` calls `recordBookingAttempt()` at the start of each allocation transaction
4. Logger: the request's pino child (`req.log`, carries `requestId`) when pino-http ran, otherwise the root pino logger with `requestId` (malformed
   JSON is rejected before pino-http's middleware); level `info`
5. Tests:
   - unit: `bookingOutcome` (201, 201 replay, problem codes), `bookingIds` (UUIDs only; non-strings / other text dropped), attempts context
     (counts inside, no-op outside), filter records the code
   - e2e `test/observability/booking-outcome-log.e2e.int-spec.ts` (real PostgreSQL, captured `logDestination`): `AC-28 exactly one
     booking.outcome line per request` for `confirmed` (attempts 1), `replayed` (attempts 0), `409 NO_BAY_AVAILABLE` (attempts 1), `422
     START_TIME_IN_PAST` (attempts 0), `404 DEALERSHIP_NOT_FOUND`, `400` from validation and from malformed JSON (no ids, attempts 0); `requestId`
     equals the response header / problem body; `durationMs` a non-negative number; no body field, no customer data, no key; other routes log no
     outcome line; a retry after an exclusion violation gives `attempts: 2` (FR-3 spy approach)
6. Docs: already updated with the split (spec AC-28 / AC-24 stretch / FR-10 / §7, roadmap, ADR-0005 note, system-design §3.1 / §5, README,
   feature specs); system-design §5 again if the implementation differs

**Tests:** names start with `AC-28`.

**New dependencies:** none (`node:async_hooks`)

**Order:** 1/2 (tests first) → 3 → 4 → 5 → 6

**Decisions (engineer, 2026-12-22):**

1. Option B: the `booking.outcome` log is core (AC-28, this feature); `/metrics`, counters and Prometheus become the stretch feature `metrics`
   (roadmap #17, before `tracing`)
2. "Do the log now" — loaded and started in one step. The two `metrics` questions that also shape the log were taken as recommended: a replay
   logs `outcome: replayed`; every booking response is logged, incl. `400` and `500` (recorded in spec AC-28)

**Open questions:** none

**AI log:**

- Proposal: ship `metrics` as planned (roadmap #15) | Decision: option B — split; the outcome log now, metrics as a stretch feature before
  `tracing` | Reason: engineer — metrics infrastructure can wait; the log already answers "why was this booking rejected". Spec, roadmap,
  ADR-0005 note, system-design, README updated
- Unit tests (outcome helpers, attempts context, filter code, service attempts) were written first and seen failing; the e2e test after the
  middleware | AI self-check | noted
- The fallback logger call `appLogger.log(fields, 'Booking outcome')` lost its message: nestjs-pino's `Logger` treats the last argument as the
  context | detected by: the malformed-JSON e2e case (`msg` undefined) | fix: pass the context as a third argument
- pino-http's typings declare `req.log` always present, but it is absent when the body parser rejects the request before pino-http's middleware
  | detected by: `yarn lint` (no-unnecessary-condition) | fix: read it through a type that admits its absence, with a comment
