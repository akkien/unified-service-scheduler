# Current Feature: Idempotent Booking

## Status

In Progress

## Goals

- Optional `Idempotency-Key` header on `POST /api/v1/appointments`: 1–128 printable ASCII characters without spaces (`0x21`–`0x7E`);
  otherwise `400 VALIDATION_ERROR` naming `Idempotency-Key` (FR-1, FR-9)
- Same key + same body twice → both `201`, same appointment id, the second with header `Idempotent-Replayed: true`, one row in the DB (AC-17, FR-7)
- Same key + different body → `422 IDEMPOTENCY_KEY_REUSED`; no new row (AC-17)
- Two concurrent requests with the same key and body → one appointment; every other request replays it (`201`, `Idempotent-Replayed: true`) (AC-17)
- A request that failed with 4xx stores no key; a retry with the same key is processed normally (AC-17, FR-7)
- The replay returns the stored appointment even if it was cancelled since (`status: CANCELLED`) (FR-7)
- The check runs at FR-2 step 2: after request validation, before reference / time / availability checks (FR-2)
- Key + SHA-256 of the request body as received (parsed JSON re-serialised compactly: whitespace ignored, field order and values count) are written on the appointment row in the same transaction as the insert; the UNIQUE index
  settles races (ADR-0008)
- Swagger: the header (optional, max length), `Idempotent-Replayed` on `201`, `422 IDEMPOTENCY_KEY_REUSED` (coding standard)

## Notes

**Spec:** `context/features/idempotent-booking-spec.md`

**ACs:** AC-17 (FR-1 header, FR-2 step 2, FR-7). Already in place from `database-schema` / `constraint-error-mapping`: columns
`idempotency_key` (UNIQUE) / `request_hash`, and `mapPrismaError` → `{ kind: 'unique', target: 'idempotency_key' }` for `P2002` — no migration.

**ADRs:**

- ADR-0008 — key + request hash on the appointment row, same transaction; lookup → replay / `422` / continue; concurrent duplicate → `P2002`
  → re-read and replay; only successful creations store a key; key scope global, kept indefinitely
- ADR-0009 — bookings of one dealership / vehicle are serialised by advisory locks. Consequence for idempotency: two concurrent requests with the
  same key and body take the **same** locks, so the second runs after the first commits and would fail step 7 (`409 VEHICLE_ALREADY_BOOKED`)
  before ever reaching the insert's `P2002`. So the key must be looked up again **inside** the transaction, right after the locks; the `P2002`
  path stays for same key + different body (different locks)
- ADR-0003 — the insert transaction and retry loop are unchanged; the key check is one more read inside it

**Plan:**

1. Errors: `IDEMPOTENCY_KEY_REUSED` (422) in `ERROR_CODES` + `IdempotencyKeyReusedError`; unit test in `errors.spec.ts`
2. `common/http/request-hash.ts` (pure): `requestHash(body: unknown)` = SHA-256 hex (`node:crypto`) of `JSON.stringify(body)` — the body as
   Express parsed it, in the client's field order (decision 2); read in the controller from the raw request body (`@Req().body`), not from the
   DTO instance (class fields would impose their own order). Unit tests: same hash for the same body; different hash for reordered fields, a
   reformatted `startTime`, an upper-case UUID or any changed value; whitespace in the original JSON does not matter (parsed first)
3. Header: `dto/idempotency-key.ts` — read with `@Headers('idempotency-key')`, validated by a small pipe / function (1–128 printable ASCII,
   decision 1) that throws `ValidationFailedError` naming `Idempotency-Key`; unit tests (absent → `undefined`, empty, 129 chars, 128 chars,
   control / non-ASCII character)
4. Repository: `findByIdempotencyKey(key, db?)` → `{ requestHash, appointment: AppointmentView }` or `null` (reuses `VIEW_INCLUDE` / `toView`);
   `insertAppointment` also writes `idempotencyKey` / `requestHash` when given
5. `BookingService.book(command, idempotency?)` where `idempotency = { key, hash }`; returns `{ appointment, replayed }`:
   - step 2 (before steps 3–6, outside the transaction): lookup → same hash: replay; different hash: `IdempotencyKeyReusedError`
   - inside each attempt's transaction, right after `lockForBooking`: the same lookup (ADR-0009 consequence above)
   - catch `P2002` on `idempotency_key` (same key, different body, concurrent): re-read by key → replay or `422`
   - unit tests with the fake repository: replay at step 2 skips steps 3–9; `422` at step 2; replay found inside the transaction; `P2002` →
     replay / `422`; no key → no lookup; the insert receives key and hash
6. Controller: pass the header; on replay set `Idempotent-Replayed: true` (and `Location` as for a new booking); Swagger: `@ApiHeader`
   (`required: false`, `maxLength: 128`), `Idempotent-Replayed` header on `201`, `422 IDEMPOTENCY_KEY_REUSED` added
7. E2E `test/appointments/idempotent-booking.e2e.int-spec.ts` (real PostgreSQL):
   - `AC-17 same key + same body twice → both 201, same id, second has Idempotent-Replayed: true, one row`
   - `AC-17 same key + the same body with reordered fields or a reformatted startTime → 422` and `… with different whitespace → replay` (decision 2)
   - `AC-17 same key + different body → 422 IDEMPOTENCY_KEY_REUSED, one row`
   - `AC-17 a request that failed with 4xx (e.g. 409 NO_BAY_AVAILABLE, 422 START_TIME_IN_PAST) stores no key; the retry with the same key → 201`
   - `AC-17 replay after the appointment was cancelled → 201 with status CANCELLED, Idempotent-Replayed: true`
   - `AC-17 replay wins over later rule failures` (the slot is now in the past / fully booked → still the replay, FR-2 step 2)
   - `AC-17 N concurrent requests with the same key and body → one row, one 201 without the header, the rest 201 replays with the same id` —
     several rounds, like AC-11 (ADR-0006, no sleeps)
   - `AC-17 concurrent same key + different vehicles → one 201, the rest 422 IDEMPOTENCY_KEY_REUSED, one row` (the `P2002` path)
   - `FR-1 invalid Idempotency-Key (empty, 129 chars) → 400 VALIDATION_ERROR naming Idempotency-Key`; no key → normal booking, no header
   - docs e2e: header parameter, `Idempotent-Replayed` response header, `422` codes include `IDEMPOTENCY_KEY_REUSED`
8. Docs: `examples.http` 1b (drop "Needs feature…"), add a `422 IDEMPOTENCY_KEY_REUSED` example; system-design §3.1 steps / sequence diagram
   gain the in-transaction lookup; spec FR-1 / FR-7 record decisions 1 and 2

**Tests:** names start with `AC-17` (header validation: `FR-1`).

**New dependencies:** none (`node:crypto` for SHA-256)

**Order:** 1 → 2/3 → 4 → 5 → 6 → 7 → 8

**Decisions (engineer, 2026-12-22; recorded in spec FR-1 / FR-7):**

1. Key characters: printable ASCII without spaces (`0x21`–`0x7E`), 1–128; otherwise `400`
2. "Same body" = same SHA-256 of the body as received (parsed JSON re-serialised): whitespace ignored, but reordered fields or reformatted values
   are a different body (`422`). No semantic normalisation (engineer: an accidental retry resends the same payload in the same order)
3. A replay logs one `info` line with the appointment id and `replayed: true`; the key value is not logged

**Open questions:** none

**AI log:**

- Proposal: canonical hash with semantic normalisation (fixed key order, lower-case UUIDs, `startTime` as an instant) | Decision: hash the body as
  received; reordered fields or reformatted values are a different body | Reason: engineer — an accidental retry resends the identical payload;
  simpler rule. Spec FR-7 updated
- The first "upper-case UUID is a different body" unit test used a fixture UUID without letters (`toUpperCase()` changed nothing), so it failed
  for the wrong reason | detected by: the test run | fix: the test compares a UUID with letters against its upper-case form
- Plan step 3 said "read with `@Headers('idempotency-key')` + a pipe"; Nest's `@Headers()` takes no pipes | detected by: `yarn typecheck` | fix: a
  custom param decorator `@IdempotencyKey()` that reads and validates the header (global pipes skip custom decorators, so no double validation)
- Unit tests (error, request hash, header, service) were written first and seen failing; the e2e tests after the controller | AI self-check |
  mutation check: without the in-transaction key lookup, 10 concurrent same-key requests give 1 × `201` + 9 × `409 VEHICLE_ALREADY_BOOKED`
  (the ADR-0009 consequence predicted at load) and the different-body race also fails; code restored. ADR-0008 implementation note added
- Review NITs (all fixed): the "repeated header" unit case used an array Node never produces → case `a, b` + e2e with two header lines; Swagger
  header schema had no `pattern` → `IDEMPOTENCY_KEY_PATTERN` shared with the validator; the `P2002` branch had no deterministic integration test
  → `booking.service.int-spec.ts` inserts the same key just before our insert (replay / `422`, one row); ADR-0008 "canonical" wording clarified
  in its implementation note and the feature spec | detected by: reviewer subagent | fix: as listed
- The new `P2002` integration test built its expected object before the call, while `winnerId` was still `''`, so it failed although the
  service replayed correctly | detected by: the test run | fix: compare after the call
