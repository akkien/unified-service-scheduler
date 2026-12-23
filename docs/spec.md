# Specification — Unified Service Scheduler

Source of truth for behaviour. Other documents reference this file by section, `FR-x`, `AC-xx` or `A-xx`.

## 1. Goal
Replace manual service-appointment booking at dealerships with an API that confirms an appointment
only when a **ServiceBay** and a **qualified Technician** of the requested dealership are both free for the
**entire** service duration, and persists the appointment linking customer, vehicle, technician and bay
(product requirements: resource-constrained booking, real-time availability check, confirmed appointment record).

## 2. Users
| User | Need |
|---|---|
| Service Advisor (primary) | Books, views and cancels appointments on behalf of customers (phone / front desk). |
| Workshop / Service Manager | Views the day's appointments per dealership (list endpoint). |
| Integrating client (DMS, customer portal — future) | Calls the same REST API; relies on idempotent create and stable error codes. |

## 3. User stories
- **US-1** As a service advisor, I request an appointment for a customer's vehicle, a service type, a dealership and a start time, so that the customer gets a confirmed slot or a clear reason why not.
- **US-2** As a service advisor, I want the system to pick a free bay and a qualified technician automatically, so that I don't check spreadsheets.
- **US-3** As a service advisor, I can cancel a confirmed appointment so the bay and technician become free again.
- **US-4** As a service manager, I can list appointments for my dealership in a time window.
- **US-5** As an integrating client, I can safely retry a booking request after a timeout without creating duplicates.

## 4. Assumptions (confirmed 2026-12-20)
| ID | Assumption | Rationale |
|---|---|---|
| A-01 | Bookings are made by dealership staff (Service Advisor). | "Replace manual booking systems" implies an internal tool. |
| A-02 | No authentication/authorisation in this implementation; production design puts OIDC/JWT at an API gateway with per-dealership access. | Out of scope for this release; documented in system design. |
| A-03 | Every ServiceBay and Technician belongs to exactly one dealership; only the requested dealership's resources are considered. | Physical reality of a workshop. |
| A-04 | Customers and vehicles already exist (seeded; owned by an upstream DMS). Requests reference them by id. A vehicle has one owning customer; the request's customer must own the vehicle. | Customer/vehicle management belongs to other systems. |
| A-05 | Dealerships, opening hours, bays, technicians, service types and qualifications are seeded reference data, exposed read-only. | Keeps scope on booking. |
| A-06 | Service duration is fixed per ServiceType (`durationMinutes`), identical across dealerships. One service type per appointment. | Simplest model satisfying "entire service duration". |
| A-07 | A technician is qualified for a service type iff a `TechnicianQualification(technician, serviceType)` row exists. | Direct mapping of "qualified Technician". |
| A-08 | All bays within a dealership are interchangeable (no bay types). | Requirements do not distinguish bays. |
| A-09 | The system auto-assigns bay and technician: the free candidate with the lowest `code` (ascending) is chosen. Users cannot choose. | Deterministic and testable. |
| A-10 | Bay and technician are both occupied for the same interval `[start, end)` where `end = start + durationMinutes`. | Requirement: "for the entire service duration". |
| A-11 | Each dealership has an IANA time zone. API accepts ISO-8601 timestamps **with** `Z` or `±hh:mm` offset only; stores UTC; responds in UTC (`Z`) plus the dealership time zone. | Avoid ambiguous local times. |
| A-12 | Each dealership has at most one opening interval per ISO weekday (local time); missing weekday = closed. Appointments must fit entirely within the opening interval of their local start date (no overnight). Technician shifts = dealership opening hours. Holidays, leave and individual shifts are out of scope. | Realistic minimum. |
| A-13 | Start time must be aligned to 15-minute boundaries in dealership local time (seconds and ms = 0). | Matches workshop scheduling. |
| A-14 | No buffer between appointments; with half-open intervals, back-to-back bookings are allowed. | Simplicity; buffer is future work. |
| A-15 | Start must be strictly after "now", at least 30 minutes ahead (minimum lead time: `start ≥ now + 30 min`) and no later than now + 90 days (an absolute 90 × 24 h, not calendar days in the dealership zone). | Prevent past/garbage bookings; give the workshop time to prepare bay, technician and parts. |
| A-16 | A successful booking is immediately `CONFIRMED` (no hold/pending state). | Requirement: "upon success, create a persistent Appointment record". |
| A-17 | Cancellation is supported (`CONFIRMED → CANCELLED`), only before the appointment starts. Rescheduling = cancel + new booking. | Frees resources; reschedule out of scope. |
| A-18 | A vehicle cannot have two overlapping `CONFIRMED` appointments (any dealership). | A car can't be in two bays at once. |
| A-19 | Create supports an optional `Idempotency-Key` header (globally unique, stored with the appointment, kept indefinitely). | Safe client retries. |
| A-20 | Rules are configurable via env with the defaults above (granularity 15 min — must divide 60, minimum lead time 30 min — 0 disables the rule, horizon 90 days, max allocation attempts 3). | Change without code edits. |

## 5. Functional requirements
All endpoints are under `/api/v1`, JSON in/out. List endpoints (FR-5, FR-8) return an envelope `{ "data": [ … ] }` (room for pagination later); single resources are returned unwrapped.

- **FR-1 Book appointment** — `POST /appointments`, optional header `Idempotency-Key` (1–128 printable ASCII characters without spaces, `0x21`–`0x7E`; otherwise `400 VALIDATION_ERROR`).
  Body: `dealershipId`, `serviceTypeId`, `customerId`, `vehicleId` (UUIDs), `startTime` (ISO-8601 with offset).
  Response `201` with the appointment and `Location: /api/v1/appointments/{id}`.
- **FR-2 Evaluation order** (first failing rule wins, so outcomes are deterministic):
  1. Request shape → `400 VALIDATION_ERROR`
  2. Idempotency key (FR-7)
  3. References exist: dealership, service type, customer, vehicle → `404 <ENTITY>_NOT_FOUND`
  4. Vehicle owned by customer → `422 VEHICLE_NOT_OWNED_BY_CUSTOMER`
  5. Time rules, in order: `START_TIME_IN_PAST`, `START_TIME_TOO_SOON`, `START_TIME_TOO_FAR`, `START_TIME_NOT_ALIGNED`, `OUTSIDE_OPENING_HOURS` → `422`
  6. Dealership has ≥1 technician qualified for the service type → else `422 SERVICE_NOT_SUPPORTED_AT_DEALERSHIP`
  7. Vehicle has no overlapping confirmed appointment → else `409 VEHICLE_ALREADY_BOOKED`
  8. A bay of the dealership is free for `[start, end)` → else `409 NO_BAY_AVAILABLE`
  9. A qualified technician of the dealership is free for `[start, end)` → else `409 NO_QUALIFIED_TECHNICIAN_AVAILABLE`
- **FR-3 Allocation** — choose bay and technician per A-09 inside one DB transaction; the database rejects overlaps (ADR-0003). On a concurrent conflict, re-select and retry up to `BOOKING_MAX_ALLOCATION_ATTEMPTS`; if still conflicting, re-evaluate steps 7–9 and return their error, or `409 CONCURRENT_BOOKING_CONFLICT` if resources appear free but could not be secured. Bookings of one dealership and one vehicle are serialised (ADR-0009); a booking that waits longer than the lock timeout (4 s) for its turn also gets `409 CONCURRENT_BOOKING_CONFLICT`.
- **FR-4 Get appointment** — `GET /appointments/{id}` → `200` or `404 APPOINTMENT_NOT_FOUND`.
- **FR-5 List appointments** — `GET /appointments?dealershipId=&from=&to=` plus optional filters `status` ∈ {`CONFIRMED`,`CANCELLED`}, `serviceTypeId`, `serviceBayId`, `technicianId`, `customerId`, `vehicleId` (one value each, combined with AND); returns the dealership's appointments whose **start** lies in `[from, to)` (`from ≤ startTime < to`; the end time is not considered), sorted by `startTime` asc, then `id` asc. `dealershipId`, `from`, `to` required; `from < to`, window ≤ 31 days (31 × 24 h); violations or malformed values → `400 VALIDATION_ERROR`. Unknown `dealershipId` → `404 DEALERSHIP_NOT_FOUND`; a filter id that matches nothing (or belongs to another dealership) → `200` with an empty list.
- **FR-6 Cancel** — `POST /appointments/{id}/cancel` → `200` with `status: CANCELLED`, `cancelledAt` set. Errors: `404 APPOINTMENT_NOT_FOUND`, `409 APPOINTMENT_ALREADY_CANCELLED`, `422 APPOINTMENT_ALREADY_STARTED` (start ≤ now); an appointment both cancelled and started gets `409`. No request body (any body is ignored). The transition happens at most once, even under concurrent cancel requests.
- **FR-7 Idempotency** — key unseen → process normally and store key + SHA-256 of the request body on the created appointment. The body is hashed as received: the parsed JSON re-serialised compactly, so whitespace does not matter but field order and values do (a retry with reordered fields or a reformatted value counts as a different body). Key seen with same body hash → return the stored appointment with `201` and header `Idempotent-Replayed: true` (even if since cancelled). Key seen with a different hash → `422 IDEMPOTENCY_KEY_REUSED`. Failed requests (4xx) do not store the key.
- **FR-8 Reference data (read-only)** — `GET /dealerships` (incl. time zone, opening hours as `{ weekday (ISO 1–7), opensAt, closesAt }` in local `HH:mm`; closed days absent), `GET /service-types`, `GET /customers` (incl. vehicles; no email — no authentication in this release, A-02). Used by the demo client.
- **FR-9 Error model** — all errors are RFC 9457 `application/problem+json`: `type`, `title`, `status`, `detail`, `code` (catalogue below), `requestId`, optional `errors[]` for field validation. No stack traces or SQL. `type` is `about:blank` and `title` the HTTP status phrase (RFC 9457 §4.2.1); clients act on `code`. An unknown route → `404 ROUTE_NOT_FOUND`.
- **FR-10 Operations** — `GET /health/live`, `GET /health/ready` (DB check), `GET /metrics` (Prometheus, stretch: AC-24), `GET /docs` (Swagger UI). Not versioned under `/api/v1`.
- **FR-11 Availability (stretch)** — `GET /availability?dealershipId=&serviceTypeId=&date=YYYY-MM-DD` → start times (15-min grid, local date) where FR-2 steps 5–9 would pass (ignoring vehicle). Response `{ "data": [ { "startTime", "endTime" } ], "date", "timeZone" }` (UTC instants; no bay / technician — assigned at booking, A-09; the list is advisory). Unknown dealership / service type → `404`; a service no technician there is qualified for → `422 SERVICE_NOT_SUPPORTED_AT_DEALERSHIP`; a closed, past or beyond-horizon date → `200` with an empty `data`; malformed query → `400`.

### Error catalogue
| HTTP | code |
|---|---|
| 400 | `VALIDATION_ERROR` |
| 404 | `ROUTE_NOT_FOUND`, `DEALERSHIP_NOT_FOUND`, `SERVICE_TYPE_NOT_FOUND`, `CUSTOMER_NOT_FOUND`, `VEHICLE_NOT_FOUND`, `APPOINTMENT_NOT_FOUND` |
| 409 | `VEHICLE_ALREADY_BOOKED`, `NO_BAY_AVAILABLE`, `NO_QUALIFIED_TECHNICIAN_AVAILABLE`, `CONCURRENT_BOOKING_CONFLICT`, `APPOINTMENT_ALREADY_CANCELLED` |
| 422 | `VEHICLE_NOT_OWNED_BY_CUSTOMER`, `START_TIME_IN_PAST`, `START_TIME_TOO_SOON`, `START_TIME_TOO_FAR`, `START_TIME_NOT_ALIGNED`, `OUTSIDE_OPENING_HOURS`, `SERVICE_NOT_SUPPORTED_AT_DEALERSHIP`, `IDEMPOTENCY_KEY_REUSED`, `APPOINTMENT_ALREADY_STARTED` |
| 500 | `INTERNAL_ERROR` |
| 503 | `DATABASE_UNAVAILABLE` (`/health/ready` only) |

## 6. Acceptance criteria
"Free" means: no `CONFIRMED` appointment whose `[start, end)` overlaps the requested `[start, end)`.
Default context unless stated: dealership D1 open Mon 08:00–18:00 local, service type of 60 min, "now" is before the requested start.

### Booking (FR-1 – FR-3)
- **AC-01 Successful booking** — Given D1 has a free bay and a free technician qualified for the service type, and the vehicle belongs to the customer; When a valid request for Mon 09:00 local is sent; Then `201`, the response has status `CONFIRMED`, `endTime = startTime + duration`, the assigned bay and technician belong to D1, the technician is qualified, a row is persisted, and `Location` points to it.
- **AC-02 Qualification enforced** — Given the only free technician at D1 is not qualified for the service type and a qualified one is busy; When booking; Then `409 NO_QUALIFIED_TECHNICIAN_AVAILABLE`. Given both a qualified and an unqualified technician are free; Then the qualified one is assigned.
- **AC-03 Full-duration overlap** — Given a bay/technician has a confirmed appointment 09:30–10:30; When booking 09:00–10:00 (overlap at end), 10:00–11:00 (overlap at start), 09:45–10:15 (contained) or 09:00–11:00 (containing); Then that resource is not assigned (each case tested).
- **AC-04 Half-open boundaries** — Given confirmed 09:00–10:00 on the only bay and technician; When booking 10:00–11:00 or 08:00–09:00; Then `201` (back-to-back allowed).
- **AC-05 No bay** — Given every bay of D1 is busy for the interval (even if a qualified technician is free); Then `409 NO_BAY_AVAILABLE`.
- **AC-06 No qualified technician** — Given a bay is free but every qualified technician is busy; Then `409 NO_QUALIFIED_TECHNICIAN_AVAILABLE`.
- **AC-07 Dealership scope** — Given D1 resources are busy and D2 has free resources; When booking at D1; Then `409` and no D2 resource is assigned.
- **AC-08 Unsupported service** — Given no technician at D1 has the qualification at all; Then `422 SERVICE_NOT_SUPPORTED_AT_DEALERSHIP` regardless of time.
- **AC-09 Vehicle double booking** — Given the vehicle has a confirmed appointment overlapping the interval (any dealership); Then `409 VEHICLE_ALREADY_BOOKED`. Back-to-back for the same vehicle is allowed.
- **AC-10 Cancelled appointments do not block** — Given a `CANCELLED` appointment occupies the interval; Then booking the same bay/technician/vehicle succeeds.
- **AC-11 Concurrency** — Given exactly one bay and one qualified technician free; When 20 identical-slot requests (different vehicles) arrive concurrently; Then exactly one `201` and 19 `409` (`NO_BAY_AVAILABLE`/`NO_QUALIFIED_TECHNICIAN_AVAILABLE`/`CONCURRENT_BOOKING_CONFLICT`). Given 2 bays and 2 qualified technicians; Then exactly two `201`. In all cases the DB contains no overlapping `CONFIRMED` appointments per bay, technician or vehicle; the DB constraint itself rejects a direct overlapping insert.
- **AC-12 Opening hours** — Ends exactly at closing (17:00–18:00) → `201`; ends after closing (17:30–18:30) → `422 OUTSIDE_OPENING_HOURS`; starts before opening (07:45) → `422`; closed weekday (Sunday) → `422`. Evaluated in dealership local time, including a DST-change date.
- **AC-13 Time rules** — `startTime` without offset → `400`; start ≤ now → `422 START_TIME_IN_PAST`; now < start < now + 30 min → `422 START_TIME_TOO_SOON` (start exactly at now + 30 min is accepted, e.g. a 08:15 slot can be booked until 07:45:00.000); start > now + 90 days → `422 START_TIME_TOO_FAR`; start not on a 15-min local boundary (e.g. 09:10, or 09:00:30) → `422 START_TIME_NOT_ALIGNED`. Request at `+02:00` offset for a London dealership is converted correctly.
- **AC-14 Validation** — missing field, non-UUID id, unparsable date, or unknown extra property → `400 VALIDATION_ERROR` with `errors[]` naming the fields.
- **AC-15 Unknown references** — unknown dealership/service type/customer/vehicle id → `404` with the matching `*_NOT_FOUND` code.
- **AC-16 Ownership** — vehicle not owned by the given customer → `422 VEHICLE_NOT_OWNED_BY_CUSTOMER`.
- **AC-17 Idempotency** — same `Idempotency-Key` + same body twice → both `201`, same appointment id, second has `Idempotent-Replayed: true`, one row in DB. Same key + different body → `422 IDEMPOTENCY_KEY_REUSED`. Two concurrent requests with the same key → one appointment. A request that failed with 4xx can be retried with the same key.

### Read & cancel (FR-4 – FR-6)
- **AC-18 Get by id** — existing id → `200` with bay, technician, times, status; unknown → `404 APPOINTMENT_NOT_FOUND`; malformed id → `400`.
- **AC-19 List** — returns only the dealership's appointments starting in `[from, to)` (one starting exactly at `to`, or before `from` but still running, is excluded), sorted by start; each filter (`status`, `serviceTypeId`, `serviceBayId`, `technicianId`, `customerId`, `vehicleId`) and their combination works; `from ≥ to` or window > 31 days → `400`; unknown dealership → `404 DEALERSHIP_NOT_FOUND`.
- **AC-20 Cancel** — confirmed future appointment → `200 CANCELLED` with `cancelledAt`; the same slot can then be booked again (AC-10).
- **AC-21 Cancel errors** — already cancelled → `409 APPOINTMENT_ALREADY_CANCELLED`; start ≤ now → `422 APPOINTMENT_ALREADY_STARTED`; unknown → `404`. Two concurrent cancels of the same appointment → exactly one `200`, the other `409 APPOINTMENT_ALREADY_CANCELLED`; `cancelledAt` is not overwritten.

### Reference data & operations (FR-8 – FR-10)
- **AC-22 Reference data** — `GET /dealerships`, `/service-types`, `/customers` return seeded data with ids usable in FR-1.
- **AC-23 Correlation** — every response carries `X-Request-Id` (echoes a valid inbound value — 1–128 characters of `[A-Za-z0-9._-]` — else generates a UUID); every log line for the request and every problem+json body contain the same `requestId`; when tracing is enabled, log lines written inside a traced request also contain its `traceId` and `spanId`.
- **AC-28 Booking outcome log** — every `POST /appointments` response, including `400` for malformed JSON or validation and `500`, produces exactly one JSON log line `{ event: "booking.outcome", outcome, dealershipId, serviceTypeId, attempts, durationMs, requestId }`; `outcome` is `confirmed`, `replayed` (idempotent replay, FR-7) or the error `code`; `attempts` counts the allocation transactions started (0 when the request never reached allocation); `dealershipId` / `serviceTypeId` only when the body carries them as UUIDs; no request body or customer data.
- **AC-25 Health** — `/health/live` → `200` while the process runs; `/health/ready` → `200` when DB reachable, `503` problem+json `DATABASE_UNAVAILABLE` otherwise.

### Stretch
- **AC-24 Metrics** — `/metrics` exposes Node default metrics, `http_server_request_duration_seconds` (method, route, status; `route` is the matched route template, or `unmatched` when no route handled the request; every request is observed, `/metrics` and `/health/*` included), `booking_requests_total{outcome}` where `outcome` is the same value as the AC-28 log (`confirmed`, `replayed` or the error code), `booking_allocation_retries_total` (allocation attempts after the first, FR-3) and `appointments_cancelled_total` (successful cancels only, FR-6); each booking request increments exactly one outcome.
- **AC-26 Availability** — for a seeded day, returned slots match what FR-1 would accept; slots blocked by busy bays/technicians or outside hours are absent.
- **AC-27 Demo UI** — the React page lets a user pick dealership, service type, customer/vehicle and start time, submit, and see the confirmed appointment or the error `code`/`detail`.

## 7. Non-functional requirements
- **Correctness under concurrency** — no double-booking with any number of API replicas (AC-11); guaranteed by the database, not by in-process locks.
- **Scalability** — stateless API, horizontally scalable; all state in PostgreSQL; queries on appointment overlap use GiST indexes created by the exclusion constraints; list queries bounded by a 31-day window.
- **Performance (targets, dev laptop)** — `POST /appointments` p95 < 300 ms at 20 concurrent requests; reads p95 < 100 ms.
- **Reliability** — single transaction per booking; bounded retry on conflict; idempotent create; graceful shutdown (drain HTTP, close Prisma); readiness probe; versioned migrations.
- **Maintainability** — strict TypeScript, lint clean, one module per domain area, pure domain logic, ADRs for key decisions, ≥ 80 % line coverage on `modules/appointments`.
- **Observability** — structured JSON logs with correlation ids and one booking outcome log per request (AC-23, AC-28); health probes (AC-25); RED metrics + booking outcome metrics (AC-24) and distributed traces are stretch goals (design in system-design §5).
- **Security (basic)** — input whitelisting, parameterised SQL, no secrets in repo, CORS limited to configured origin, no PII in logs.

## 8. Constraints
- Stack: NestJS (TypeScript), PostgreSQL, React (TypeScript) — platform standard.
- Backend is the fully implemented layer; the frontend is mocked/stubbed in this release (ADR-0004).
- Must run locally with Docker only (`docker compose up`).
- First-release time-box: favour clarity over breadth.

## 9. Out of scope
Authentication/authorisation, customer/vehicle/resource CRUD, rescheduling endpoint, multi-service appointments,
bay types/equipment, technician shifts/leave/holidays, buffers, waitlists, notifications (email/SMS),
payments, pricing, multi-region, data retention policies for idempotency keys, load testing, application/distributed
caching (not needed at this scale — system-design §11.2). How the design can absorb several of these later:
system-design §11.1.
