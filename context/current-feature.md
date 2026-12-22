# Current Feature: Booking Endpoint

## Status

In Progress

## Goals

- `POST /api/v1/appointments` with a validated `CreateAppointmentDto`: four UUID ids and `startTime` as ISO-8601 **with** `Z` or `±hh:mm`; no offset → `400`
  (AC-13, AC-14, A-11)
- Missing field, non-UUID id, unparsable date or unknown extra property → `400 VALIDATION_ERROR` with `errors[]` naming the fields (AC-14)
- Valid request → `201` with the appointment body (FR-1) and `Location: /api/v1/appointments/{id}`; times in UTC `Z` plus the dealership `timeZone` (AC-01,
  ADR-0007)
- Thin controller: parse / validate → `BookingService.book()` → map; no allocation logic (ADR-0003)
- HTTP-level tests (status, problem+json `code`) for qualification, overlap, boundaries, no bay, no technician, dealership scope, unsupported service, vehicle double
  booking and cancelled rows (AC-02 – AC-10)
- HTTP-level tests for opening hours and time rules incl. `START_TIME_TOO_SOON` and a `+02:00` request for a London dealership (AC-12, AC-13)
- HTTP-level tests for unknown references and ownership (AC-15, AC-16)
- `docs/api/examples.http`: a `START_TIME_TOO_SOON` request with a start relative to now; the booking examples run against the real endpoint on the seeded
  Compose stack (AC-13)
- Swagger from now on ships with every endpoint (engineer decision): `@nestjs/swagger` set up with Swagger UI at `/docs` and JSON at `/docs-json`
  (FR-10, ADR-0004); `POST /appointments` documented with its DTO, `201` body, `Location` header and every problem+json error (`400`, `404`, `409`, `422`);
  the existing endpoints (`/api/v1/dealerships`, `/service-types`, `/customers`, `/health/live`, `/health/ready`) back-filled; an e2e test checks `/docs-json`
  lists them (FR-10)

## Notes

**Spec:** `context/features/booking-endpoint-spec.md`

**ACs:** AC-01 – AC-10, AC-12 – AC-16 at HTTP level (service-level proofs exist from `booking-allocation`; here one or two cases per AC prove the HTTP mapping).
Also FR-1, FR-9, A-11. Not here: `Idempotency-Key` (FR-7, `idempotent-booking`), `GET /appointments/{id}` behind `Location` (FR-4, `appointment-queries`),
AC-11 (`booking-concurrency`), AC-17.

**ADRs:**

- ADR-0003 — controller delegates to `BookingService`; no allocation logic in the controller
- ADR-0004 — DTOs double as the OpenAPI contract; Swagger UI + `examples.http` are the client harness
- ADR-0007 — ISO-8601 with an explicit offset only; responses in UTC `Z` plus the dealership `timeZone`; parse with Luxon `fromISO(…, { setZone: true })`

**Plan** (`api/src/modules/appointments/`):

1. `dto/create-appointment.dto.ts` — class (class-validator needs a class): `@IsUUID('all')` × 4 (decision 4), `startTime`:
   `@IsISO8601({ strict: true, strictSeparator: true })` (real calendar dates, `T` separator) + `@Matches(/(Z|[+-]\d{2}:\d{2})$/)` (offset required);
   seconds / ms allowed here (non-zero ones are `422 START_TIME_NOT_ALIGNED`, AC-13); all fields required. The global pipe already rejects unknown properties
2. `dto/appointment.response.ts` — interface + `toAppointmentResponse(booked)` (decision 2):
   `{ id, status, dealershipId, customerId, vehicleId, serviceTypeId, serviceBay: { id, code, name }, technician: { id, code, name }, startTime, endTime,
   timeZone, createdAt, cancelledAt: null }`, instants as `toISOString()` (UTC `Z`)
3. `appointments.controller.ts` — `@Post('appointments')`, `@HttpCode(201)`; maps the DTO to `BookAppointmentCommand` (`startTime` via Luxon
   `DateTime.fromISO(value, { setZone: true }).toJSDate()`), calls `bookingService.book()`, sets `Location` via `@Res({ passthrough: true })` (`node:http`
   `ServerResponse`, as the filter does), returns the response mapping. Errors pass through the global problem+json filter unchanged
4. Register the controller in `AppointmentsModule`
5. `docs/api/examples.http` — new `4h` `START_TIME_TOO_SOON` request with `startTime: {{$datetime iso8601 10 m}}` (VS Code REST Client; check JetBrains
   HTTP Client and note the equivalent); check `@day` is a future Monday within 90 days; run the booking scenarios against `docker compose up` and fix any
   expectation that differs from the real responses (scenario 1b replay stays for `idempotent-booking`)
6. Swagger (decision 1):
   - `src/docs/swagger.ts` — `setupSwagger(app)`: `DocumentBuilder` (title, version, description), `SwaggerModule.setup('docs', app)`; called from
     `main.ts` (and the e2e bootstrap). Only these two paths are added; not versioned (FR-10)
   - Request DTO: `@ApiProperty` (format `uuid`, `date-time` with an example offset) on `CreateAppointmentDto`
   - Response schemas: decorators need classes, while the code keeps interfaces (lint `no-unsafe-class-instance-assignment`, `reference-data-api`
     decision). Plan: one documentation class per response, `implements` its interface so the compiler keeps them in sync, used only in
     `@ApiOkResponse({ type })` / `@ApiCreatedResponse({ type })` — files `dto/*.doc.ts`
   - Shared `ProblemDetailsDoc` (+ `FieldErrorDoc`) in `src/common/errors/` and a helper `ApiProblemResponses(...statuses)` that adds the problem+json
     responses with `application/problem+json` content type and example `code`s
   - Back-fill: reference-data (3 list endpoints with the `{ data: [...] }` envelope), health (`live`, `ready` incl. `503`)
   - Rule recorded in `context/coding-standards.md` (NestJS): every new endpoint ships with its Swagger docs; `api-docs-harness` keeps the completeness
     check, the `examples.http` run on a clean clone and the concurrency script

**Tests:**

- Unit: `create-appointment.dto.spec.ts` (`validate()` from class-validator, no HTTP): `AC-14` each field missing, non-UUID, unknown property via the pipe is
  covered in e2e; `AC-13` `startTime` without offset / date only / `2027-02-30T09:00Z` / space separator → error; `Z`, `+02:00`, `+05:30`, with seconds and ms → valid;
  `appointment.response.spec.ts` (`FR-1` mapping, ISO `Z`, `cancelledAt: null`)
- E2E `test/appointments/create-appointment.e2e.int-spec.ts` (full `AppModule` + `configureApp`, Testcontainers, booking fixtures from
  `test/appointments/fixtures.ts`, `FixedClock`; repo naming `*.e2e.int-spec.ts` instead of the spec's `*.e2e-spec.ts` so `yarn test:int` picks it up):
  - `AC-01` `201`, body per FR-1 (BAY-1 / TECH-1, `endTime = startTime + 60 min`, `timeZone`), `Location` = `/api/v1/appointments/<id>`, row in the DB
  - `AC-02` unqualified technician never assigned / `NO_QUALIFIED_TECHNICIAN_AVAILABLE`; `AC-03` busy 09:30–10:30 → next bay; `AC-04` 10:00 after 09:00–10:00 → `201`;
    `AC-05` `409 NO_BAY_AVAILABLE`; `AC-06` `409 NO_QUALIFIED_TECHNICIAN_AVAILABLE`; `AC-07` no D2 resource; `AC-08` `422 SERVICE_NOT_SUPPORTED_AT_DEALERSHIP`;
    `AC-09` `409 VEHICLE_ALREADY_BOOKED`; `AC-10` `CANCELLED` row does not block
  - `AC-12` 17:00 → `201`, 17:30 → `422 OUTSIDE_OPENING_HOURS`, 07:45 → `422`, Sunday → `422`
  - `AC-13` no offset → `400 VALIDATION_ERROR` (`errors[].field = startTime`); past → `START_TIME_IN_PAST`; now + 10 min → `START_TIME_TOO_SOON`;
    > 90 days → `START_TIME_TOO_FAR`; 09:10 and 09:00:30 → `START_TIME_NOT_ALIGNED`; `11:00+02:00` → `201` with `startTime 09:00:00.000Z`
  - `AC-14` missing `serviceTypeId`, non-UUID `dealershipId`, unparsable `startTime`, unknown `technicianId` in one request → `400` with all four fields in `errors[]`;
    non-JSON body / non-object body → `400`
  - `AC-15` each unknown id → `404` + its code; `AC-16` → `422 VEHICLE_NOT_OWNED_BY_CUSTOMER`
  - `FR-9` every error response is `application/problem+json` with `code`, `status`, `requestId`, no stack or SQL
  - `FR-10` `GET /docs-json` is valid OpenAPI 3 and lists `POST /api/v1/appointments` (request schema with the 5 required fields; `201`, `400`, `404`, `409`,
    `422`), the three reference-data paths and both health paths; `GET /docs` serves the UI (`200 text/html`)
- Manual: `examples.http` booking scenarios against the seeded Compose stack (step 5)

**New dependencies** (confirm at `/feature start`):

- Runtime `@nestjs/swagger` 12.1.3 (latest, released 2026-11-26; peers `@nestjs/common` / `core` ^12, class-validator, class-transformer — already present).
  Why: ADR-0004 requires OpenAPI generated from code + Swagger UI at `/docs`. Alternatives: a hand-written `openapi.yaml` (drifts from code, rejected by
  ADR-0004), `nestjs-zod` / `@anatine/zod-openapi` (would mean Zod DTOs instead of class-validator, a bigger change)

**Order:** 1 → 2 → 3/4 → e2e → 6 → 5 (tests first in each step)

**Decisions:**

1. Install `@nestjs/swagger` now; from this feature on, every endpoint ships with its Swagger docs. `/docs` is set up here and the existing endpoints are
   back-filled; `api-docs-harness` keeps the completeness check, the clean-clone run and the concurrency script
2. Response body as proposed (flat ids, nested `serviceBay` / `technician`, ISO `Z` instants, `timeZone`, `cancelledAt: null`); no local-time fields
3. E2E on the booking fixtures; seeded data only in the manual `examples.http` run
4. `@IsUUID('all')`
5. `Idempotency-Key` ignored until `idempotent-booking`

**AI log:**

- Proposal: defer all Swagger work to `api-docs-harness` | Decision: rejected — install now; every endpoint ships with its Swagger docs |
  Reason: engineer wants the API contract complete as each endpoint is finished
- Lint `no-dynamic-delete` on `delete body[field]` in the DTO test | `yarn lint` | build the body without the field instead
- E2E and the response-mapper test written after the code, not before (controller and mapper were small) | self-check | noted
- `examples.http` run on a fresh Compose stack (project `uss-verify`, removed afterwards): every booking scenario of this feature matches, incl. the new
  `4h` `START_TIME_TOO_SOON`; 1b, 1c and 6 need later features → marked in the file | manual verification | —
- `startTime` strings that pass `@IsISO8601` + `@Matches` but fail Luxon (`09:30.5Z`, `09.5Z`, `2027-W53-1`) hit a controller-side 400 that is
  untested and drops the pipe's other field errors (AC-14); parsing logic sits in the controller | detected by: reviewer | fix:
  `@IsOffsetDateTime` in the DTO (RFC 3339 shape + Luxon `isValid` + real offset range), controller only converts; DTO + e2e tests
- Engineer asked to allow only minute precision; options A (keep: `:ss` / `.SSS` accepted, non-zero → `422 START_TIME_NOT_ALIGNED`), B (`HH:mm` only),
  C (zeros only → `400`) | Decision: A | Reason: matches AC-13 and accepts `Date#toISOString()` output; a misaligned time is a business-rule error
- First `@IsOffsetDateTime` draft still accepted `24:00` and `+02:60` (Luxon rolls them over) | DTO unit tests | explicit range check of hour, minute,
  second and offset minute
- First `AssertSameKeys` used `Assert<SameKeys<…>>` in a generic alias (does not resolve) and then required optional keys | `yarn typecheck` |
  constraint-based check of extra keys; missing keys stay with `implements`
- Review NITs (all fixed): non-RFC 3339 forms accepted (with the MAJOR); `500 INTERNAL_ERROR` documented on every operation; schema names without `Doc`
  (`@ApiSchema`); compile-time extra-key check for every documentation class; malformed-JSON e2e asserts problem+json; AC-07 asserts no row at all;
  feature spec file name aligned

