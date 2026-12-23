# System Design — Unified Service Scheduler

Keyloop · Ownership domain · Dealership service scheduling.

**Scope in one line:** a REST API that confirms a dealership service appointment only when a service bay and a
qualified technician are both free for the entire service duration, and that stays correct under concurrent requests.
Behaviour, acceptance criteria (AC-xx) and assumptions (A-xx) are defined in [spec.md](spec.md); key decisions are in
[adr/](adr/). This document describes *how* the system meets them.

Sections 1–6 cover architecture, components, data flow, technology choices, observability and GenAI usage;
sections 7–11 add the data model, concurrency strategy, API surface, quality attributes, and how the design evolves
and which risks it carries.

## Key assumptions

The product requirements leave several points open. These are the assumptions that shape the design most; all 20,
with rationale, are in [spec §4](spec.md#4-assumptions-confirmed-2026-12-20) (A-01 – A-20, confirmed 2026-12-20).

| Assumption | Effect on the design |
| --- | --- |
| Staff (service advisors) book on the customer's behalf; no authentication in this release (A-01, A-02) | Internal API; OIDC at an API gateway is the production path (section 1) |
| Customers, vehicles and all dealership reference data are seeded and read-only; the customer must own the vehicle (A-04, A-05) | Scope stays on booking; reference-data module is read-only |
| Bays and technicians belong to one dealership; bays are interchangeable; "qualified" = a technician ↔ service-type row (A-03, A-07, A-08) | Composite FKs enforce dealership scope; qualification is a join table (section 7) |
| Fixed duration per service type; bay and technician are both held for `[start, start + duration)` (A-06, A-10) | Half-open ranges everywhere; back-to-back bookings are legal (A-14) |
| The system auto-assigns the free bay and technician with the lowest `code` (A-09) | Deterministic allocation, easy to test; no resource choice in the API |
| Each dealership has an IANA time zone and one opening interval per weekday; starts are 15-min aligned, ≥ 30 min ahead (lead time) and ≤ 90 days ahead (A-11 – A-13, A-15) | Store UTC, evaluate rules in local time with Luxon (ADR-0007) |
| A vehicle cannot be in two overlapping confirmed appointments, at any dealership (A-18) | Third exclusion constraint on `vehicle_id` (section 8) |
| Booking is immediately `CONFIRMED`; cancellation before start frees the slot (A-16, A-17) | No hold state; exclusion constraints count only `CONFIRMED` rows |
| Create accepts an optional `Idempotency-Key` (A-19) | Key + request hash stored on the appointment row (ADR-0008) |

---

## 1. Architecture diagram

```mermaid
flowchart LR
  subgraph Clients
    WEB["React booking page<br/>(optional, ADR-0004)"]
    SWAG["Swagger UI /docs"]
    HTTP["examples.http / curl"]
  end

  GW["API gateway + OIDC IdP<br/>(production only, A-02)"]:::future

  subgraph API["NestJS API — stateless, N replicas (ADR-0001)"]
    MW["Correlation-id middleware<br/>+ pino request logging"]
    VAL["ValidationPipe<br/>+ problem+json filter"]
    APPT["Appointments module<br/>booking · cancel · list · idempotency"]
    DOM["Scheduling domain<br/>time policy · interval rules"]
    REF["Reference-data module<br/>dealerships · service types · customers"]
    AVAIL["Availability module<br/>(stretch)"]
    HEALTH["Health module"]
    OBS["Observability<br/>pino · @prometheus-io/client · OTel SDK"]
    PRISMA["PrismaService"]
  end

  PG[("PostgreSQL 17<br/>exclusion constraints")]
  PROM["Prometheus<br/>(any; not in Compose)"]:::future
  JAEGER["Jaeger"]
  LOGS["stdout → log aggregator<br/>(production)"]:::future

  WEB & SWAG & HTTP -->|HTTPS / JSON| MW
  GW -.-> MW
  MW --> VAL --> APPT & REF & AVAIL
  APPT --> DOM
  AVAIL --> DOM
  APPT & REF & AVAIL & HEALTH --> PRISMA --> PG
  OBS -->|OTLP/HTTP traces| JAEGER
  PROM -->|scrape /metrics| OBS
  OBS -.-> LOGS

  classDef future stroke-dasharray: 5 5
```

Runtime topology in Docker Compose: `api`, `postgres`; `jaeger` under the profile `observability` (+ `web` under `demo`).
Compose runs no Prometheus; any Prometheus can scrape `/metrics` (ADR-0005 implementation notes).

## 2. Components

| Component | Role |
|---|---|
| **Clients** | Swagger UI and `examples.http` are the required client harness; the React page is a thin optional demo (ADR-0004). All use the same public REST contract. |
| **API gateway / IdP** *(future)* | TLS termination, OIDC authentication, per-dealership authorisation, rate limiting. Not implemented (A-02). |
| **Correlation middleware** | Accepts or generates `X-Request-Id`, binds it to the logger and the response; adds trace ids. |
| **ValidationPipe + exception filter** | Whitelists and validates DTOs (`400`); maps domain errors to RFC 9457 problem+json with stable `code` (spec FR-9). |
| **Appointments module** | `AppointmentsController` (thin) → one service per use case: `BookingService` (orchestration, transaction, retry), `AppointmentQueryService` (get, list), `CancellationService` (conditional cancel) → `AppointmentsRepository` (overlap queries, insert, reads, cancel). Owns idempotency (ADR-0008). |
| **Scheduling domain** | Pure TypeScript: half-open interval maths, time policy (past, lead time, horizon, 15-min alignment, opening hours in dealership time zone), error types. No framework imports; fully unit-tested. |
| **Reference-data module** | Read-only endpoints for dealerships (with opening hours), service types and customers/vehicles (FR-8). |
| **Availability module** *(stretch)* | Computes bookable start times for a day by reusing the domain rules and repository overlap queries (FR-11). |
| **Health module** | Liveness and readiness (DB ping) for orchestrators (FR-10). |
| **Observability** | Logger, metrics registry and `/metrics`, OTel SDK bootstrap (section 5). |
| **PrismaService** | Single DB client, transactions, error mapping (ADR-0002). |
| **PostgreSQL** | Source of truth and final guard against double-booking via exclusion constraints (ADR-0003). |
| **Prometheus / Jaeger** | Metrics and tracing back-ends: Jaeger runs locally in Compose (profile `observability`); Prometheus is external (scrapes `/metrics`). Replaceable by any Prometheus/OTLP-compatible service. |

## 3. Data flow

### 3.1 Booking (`POST /api/v1/appointments`)
1. Client sends ids + `startTime` (with offset) and optionally `Idempotency-Key`.
2. Middleware assigns `requestId`; OTel opens the server span.
3. DTO validation; malformed input stops here (`400`).
4. `BookingService` checks the idempotency key (replay / `422` / continue); the hash is of the body as received (spec FR-7).
5. Loads dealership (+ opening hours, time zone), service type, customer, vehicle (`404`), checks ownership (`422`).
6. Domain time policy computes `end = start + duration` and validates past / lead time / horizon / alignment / opening hours in local time (`422`).
7. Checks the dealership has any qualified technician (`422`).
8. Inside a transaction: take the dealership and vehicle advisory locks (ADR-0009), look the idempotency key up again (a concurrent twin with the same key holds the same locks, so it has committed by now and is replayed instead of failing the vehicle check), then the vehicle overlap check, select free bays and free qualified technicians (ordered by `code`), insert the appointment with the first pair. The DB exclusion constraints remain the final guard; on `23P01` the attempt is retried (section 8).
9. Commit → `201` + `Location`; one structured `booking.outcome` log line is emitted for every booking response, success or error (spec AC-28); it also increments `booking_requests_total{outcome}` (AC-24).

The evaluation order is defined once in spec FR-2.

```mermaid
sequenceDiagram
  autonumber
  actor SA as Service Advisor
  participant C as Client (Swagger / React)
  participant CT as AppointmentsController
  participant BS as BookingService
  participant TP as TimePolicy (domain)
  participant DB as PostgreSQL

  SA->>C: dealership, service type, vehicle, start time
  C->>CT: POST /api/v1/appointments (Idempotency-Key, X-Request-Id)
  CT->>CT: validate DTO (400 on failure)
  CT->>BS: book(command)
  BS->>DB: find appointment by idempotency key
  alt key exists with a different request hash
    BS-->>CT: 422 IDEMPOTENCY_KEY_REUSED
  else key exists with same request hash
    BS-->>CT: stored appointment (replay)
    CT-->>C: 201 + Idempotent-Replayed true
  else new request
    BS->>DB: load dealership, hours, service type, customer, vehicle
    BS->>TP: validate time rules in dealership time zone
    TP-->>BS: ok or 422 code
    BS->>DB: any qualified technician at dealership?
    loop attempt 1..MAX_ALLOCATION_ATTEMPTS
      BS->>DB: BEGIN
      BS->>DB: lock_timeout 4 s, advisory lock dealership, then vehicle (ADR-0009)
      alt lock wait beyond lock_timeout (55P03)
        BS->>DB: ROLLBACK
        BS-->>CT: 409 CONCURRENT_BOOKING_CONFLICT
      end
      BS->>DB: idempotency key again (a twin committed meanwhile → replay / 422)
      BS->>DB: vehicle overlap? free bays? free qualified technicians?
      alt nothing free
        BS->>DB: ROLLBACK
        BS-->>CT: 409 VEHICLE_ALREADY_BOOKED / NO_BAY_AVAILABLE / NO_QUALIFIED_TECHNICIAN_AVAILABLE
      else candidates found
        BS->>DB: INSERT appointment (first bay, first technician)
        alt exclusion violation 23P01 (a write that bypassed the service)
          BS->>DB: ROLLBACK and retry
        else inserted
          BS->>DB: COMMIT
          BS-->>CT: appointment
        end
      end
    end
    CT-->>C: 201 Created + Location
  end
```

### 3.2 Other flows
- **Cancel:** one conditional update `UPDATE … SET status = 'CANCELLED', cancelled_at = now WHERE id = $1 AND status = 'CONFIRMED' AND start_at > now` (`now` from the injected `Clock`). Then the row is read back by id: if it changed, that is the `200` response; if not, the re-read chooses `404` / `409 already cancelled` (wins over started) / `422 already started`. Check and write are one atomic statement, so two concurrent cancels cannot both succeed (AC-21). The partial exclusion constraints immediately stop counting the row, so the slot is bookable again (AC-10, AC-20).
- **Get / list:** simple reads; list selects appointments **starting** in `[from, to)` (spec FR-5), so the `(dealership_id, start_at)` index bounds both ends of the 31-day window; optional filters (status, service type, bay, technician, customer, vehicle) apply to the rows it returns.
- **Availability (stretch):** for each 15-min start on the local date that passes the booking time policy (the same function), the slot is available if at least one bay and one qualified technician are free for the whole interval, computed in memory from one range query of the day's `CONFIRMED` appointments (`(dealership_id, start_at)` index). Same `404` / `422 SERVICE_NOT_SUPPORTED_AT_DEALERSHIP` as booking; advisory — a booking still decides in its transaction (spec FR-11).

## 4. Technology choices

| Concern | Choice | Why | ADR |
|---|---|---|---|
| Runtime / framework | Node.js 24 LTS, NestJS, TypeScript strict | Platform standard; modules + DI give clear seams and testability. | 0001 |
| Database | PostgreSQL 17 | Given; `tstzrange` + GiST exclusion constraints solve double-booking declaratively. | 0003 |
| ORM / migrations | Prisma (+ custom SQL in migrations) | Typed client, migrations, seed; SQL for features Prisma can't model. | 0002 |
| Validation / API docs | class-validator, `@nestjs/swagger` | Nest-native; DTOs double as the OpenAPI contract. | 0004 |
| Time | Luxon | Safe IANA time-zone/DST maths. | 0007 |
| Logging | nestjs-pino | Fast structured JSON, request context. | 0005 |
| Metrics | `@prometheus-io/client` (successor of prom-client) + Prometheus | De-facto standard, simple. | 0005 |
| Tracing | OpenTelemetry SDK → Jaeger (OTLP) | Vendor-neutral, auto-instrumentation incl. Prisma. | 0005 |
| Testing | Jest, Supertest, Testcontainers | Real Postgres for constraint/concurrency guarantees. | 0006 |
| Packaging | Docker multi-stage, Docker Compose | One-command local run. | — |
| CI | GitHub Actions | Lint, typecheck, unit, integration (Docker available on runners), migration drift check. | — |
| Client | Swagger UI + `.http`; optional React + Vite | Effort on the backend, the layer in scope for this release. | 0004 |

## 5. Observability strategy
Goal: for any booking, answer *what happened, why, and how long it took* — and see trends (conflict rate, latency).

**Logging** — JSON lines to stdout (pino). Every line has `level`, `time`, `requestId`, `traceId`, `spanId`, `context`.
Each booking request emits exactly one outcome log, written when the response finishes so that errors raised before the controller
(malformed JSON, validation) are included: `{ event: "booking.outcome", outcome, dealershipId, serviceTypeId, attempts, durationMs, requestId }`,
`outcome` = `confirmed`, `replayed` or the error code (spec AC-28).
Errors log `code` and (for 5xx) the stack; request bodies and customer details are not logged. `LOG_LEVEL` is configurable.

**Metrics** *(stretch, spec AC-24)* (`/metrics`, Prometheus):
| Metric | Type | Labels | Use |
|---|---|---|---|
| `http_server_request_duration_seconds` | histogram | method, route (template or `unmatched`), status | RED: rate, errors, latency (p95 target, spec §7); every request |
| `booking_requests_total` | counter | outcome (`confirmed`, `replayed` or error code, as the AC-28 log) | Success rate; capacity pressure (`NO_BAY_AVAILABLE` vs `NO_QUALIFIED_TECHNICIAN_AVAILABLE`) |
| `booking_allocation_retries_total` | counter | — | Contention signal |
| `appointments_cancelled_total` | counter | — | Business trend |
| Node default metrics | various | — | Event-loop lag, heap, GC |

Suggested alerts (production): 5xx rate > 1 % for 5 min; booking p95 > 500 ms; sudden rise in `CONCURRENT_BOOKING_CONFLICT`; readiness failing.

**Tracing** *(stretch)* — OTel SDK started before Nest (`node --import ./otel-register.mjs --require ./dist/tracing.js`: NestJS 12 is
ESM-only, so the ESM loader hook comes first); auto spans for HTTP, Express, Nest handlers, Prisma operations and pg queries
(parameterised SQL text only); manual span `booking.allocate` per allocation attempt (attributes: `attempt`, `outcome` =
`confirmed` / `replayed` / `overlap` / error code, `bay.id`, `technician.id`). An inbound `traceparent` makes the request part of the
caller's trace; the response hands it back in `traceresponse` (W3C Trace Context Level 2), and the server span carries `request.id`.
`/health/*` and `/metrics` are not traced. Exported via OTLP/HTTP to Jaeger (Compose profile `observability`); off by default (`OTEL_SDK_DISABLED=true` in
`.env.example`, `false` turns it on together with Jaeger, as the shutdown flush would otherwise wait for the export timeout). Logs get `traceId` / `spanId` from the active span (a pino mixin).

**Health** — `/health/live` (process) and `/health/ready` (DB) for container orchestration.

Correlation: `requestId` appears in the response header, the problem+json body, every log line and the server span (`request.id`);
`traceId` links logs, the `traceresponse` header and Jaeger.

## 6. How GenAI assisted the design phase

Evidence: [ai-log.md](ai-log.md) (dated entries per feature). The delivery side (testing, review, final quality) is in the README
"AI Collaboration Narrative".

- **Tooling & setup:** Claude Code in VS Code. `CLAUDE.md` loads the project context (`context/`: overview, coding standards, AI
  interaction rules, current feature) every session; `docs/spec.md` (numbered FR / AC / A) and `docs/adr/` are the sources of truth.
  The `/feature` skill runs each roadmap item as load → plan → implement → test → review → complete; a read-only `reviewer` subagent
  checks each feature against its ACs and ADRs; a `refactor-scanner` subagent looks for duplication on request.
- **Requirement analysis:** the AI read the whole requirements document and had to list every ambiguity with a proposed assumption,
  then stop. The engineering lead reviewed the 24 points one by one (spec §4): the ORM proposal (Drizzle) was replaced by Prisma, with
  its consequence recorded in ADR-0002 (custom SQL migrations, drift check, a spike); cancellation and idempotency moved into scope
  (A-17, A-19, ADR-0008). Later questions corrected AI assumptions the analysis had missed: a slot was bookable 1 ms before it starts
  (now a minimum lead time, A-20), and "real-time availability" rules out caching occupancy, not reference data (§11.2).
- **Design exploration:** for double-booking the AI compared an application-level check, row locks (`SELECT … FOR UPDATE`),
  `SERIALIZABLE` isolation, a per-dealership advisory lock, a Redis lock and database exclusion constraints, and recommended the
  constraints as the final guard (ADR-0003). It also compared result shapes for
  constraint errors (domain errors thrown by the mapper vs a neutral `ConstraintViolation`) and, after the spike, ways to identify the
  violated constraint (regex on the message vs structured SQLSTATE). When the concurrency test exposed deadlocks it offered three
  fixes: ordered row locks (its recommendation), retrying deadlocks, or a per-dealership advisory lock; the lead chose the advisory lock
  because booking volume per dealership is low (ADR-0009).
- **Validation of AI output:** designs were challenged with questions rather than accepted as written — "where is concurrency
  handled?" made the AI re-walk every write path and found that cancel was read-then-write (fixed with a conditional `UPDATE`, AC-21).
  Assumptions about libraries were tested before building on them: the `constraint-error-mapping` spike ran against PostgreSQL 17
  before any booking logic, and the AC-11 test fires 20 parallel bookings through the full HTTP stack, ten rounds per scenario, on a
  real database. Package choices were checked against npm (deprecations caught for `prom-client` and `sdk-trace-base`) and library
  docs.
- **What I decided myself vs delegated:** I kept the decisions that shape the system or its risk: scope and assumptions, Prisma, Yarn,
  the concurrency approach, the idempotency rule (hash the body as received), the list-query semantics, the lead-time rule, and which
  review findings to fix or accept. I delegated option analysis, first drafts of the spec, this document, the implementation and
  its tests, and I verified them through the AC-named tests, the reviewer subagent and my own questions.
- **Lessons:**
  - Asking the AI to stop after listing assumptions was the most valuable step: corrections at that point cost minutes.
  - The AI is fluent but over-confident about details (library behaviour, edge cases of time and concurrency). A design claim was only
    trusted once a test against the real dependency proved it; two of the most important design changes (the spike result and the
    advisory lock) came from such tests, not from discussion.
  - Short "why?" questions found more design flaws than long instructions; keeping one source of truth per fact (ACs, ADRs, the AI log)
    made every change traceable.

---

## 7. Data model

```mermaid
erDiagram
  DEALERSHIP ||--o{ OPENING_HOURS : has
  DEALERSHIP ||--o{ SERVICE_BAY : has
  DEALERSHIP ||--o{ TECHNICIAN : employs
  TECHNICIAN ||--o{ TECHNICIAN_QUALIFICATION : holds
  SERVICE_TYPE ||--o{ TECHNICIAN_QUALIFICATION : "requires"
  CUSTOMER ||--o{ VEHICLE : owns
  DEALERSHIP ||--o{ APPOINTMENT : hosts
  CUSTOMER ||--o{ APPOINTMENT : books
  VEHICLE ||--o{ APPOINTMENT : "serviced in"
  SERVICE_TYPE ||--o{ APPOINTMENT : "is for"
  SERVICE_BAY ||--o{ APPOINTMENT : occupies
  TECHNICIAN ||--o{ APPOINTMENT : "assigned to"

  DEALERSHIP {
    uuid id PK
    text name
    text time_zone "IANA, e.g. Europe/London"
  }
  OPENING_HOURS {
    uuid id PK
    uuid dealership_id FK
    int weekday "ISO 1-7, unique per dealership"
    time opens_at "local"
    time closes_at "local, > opens_at"
  }
  SERVICE_BAY {
    uuid id PK
    uuid dealership_id FK
    text code "unique per dealership"
    text name
  }
  TECHNICIAN {
    uuid id PK
    uuid dealership_id FK
    text code "unique per dealership"
    text name
  }
  SERVICE_TYPE {
    uuid id PK
    text code UK
    text name
    int duration_minutes "> 0"
  }
  TECHNICIAN_QUALIFICATION {
    uuid technician_id PK, FK
    uuid service_type_id PK, FK
  }
  CUSTOMER {
    uuid id PK
    text name
    text email UK
  }
  VEHICLE {
    uuid id PK
    uuid customer_id FK
    text vin UK
    text make
    text model
  }
  APPOINTMENT {
    uuid id PK
    uuid dealership_id FK
    uuid customer_id FK
    uuid vehicle_id FK
    uuid service_type_id FK
    uuid service_bay_id FK
    uuid technician_id FK
    timestamptz start_at
    timestamptz end_at
    text status "CONFIRMED or CANCELLED"
    text idempotency_key UK "nullable"
    text request_hash "nullable"
    timestamptz created_at
    timestamptz cancelled_at "nullable"
  }
```

Integrity rules beyond the diagram (SQL in migrations, ADR-0002):
- `CHECK (end_at > start_at)`; `CHECK (duration_minutes > 0)`; `CHECK (closes_at > opens_at)`; `CHECK (status IN ('CONFIRMED', 'CANCELLED'))` (`status` is `text`, not a Postgres enum).
- Exclusion constraints on bay, technician and vehicle over `tstzrange(start_at, end_at, '[)')` where `status = 'CONFIRMED'` (ADR-0003): `appointment_no_bay_overlap`, `appointment_no_technician_overlap`, `appointment_no_vehicle_overlap` (names are stable; violations are detected by SQLSTATE `23P01`, not by name — ADR-0002 note).
- Composite FKs `(service_bay_id, dealership_id)` and `(technician_id, dealership_id)` → resources must belong to the appointment's dealership (AC-07) even if application code is wrong.
- Index `(dealership_id, start_at)` for list queries.
- `end_at` is stored (not derived) so the appointment keeps its duration if a service type's duration changes later.

## 8. Concurrency strategy
Decision and alternatives: ADR-0003, amended by ADR-0009. Summary:
- **Invariant:** for each bay, technician and vehicle, `CONFIRMED` appointments never overlap.
- **Enforcement:** PostgreSQL exclusion constraints — correct across any number of API replicas and any code path.
- **Serialisation:** each attempt first takes transaction-scoped advisory locks on the dealership, then on the vehicle (fixed order, separate key spaces, transaction-local `lock_timeout` 4 s → `409 CONCURRENT_BOOKING_CONFLICT`; ADR-0009). Bookings competing for the same bays, technicians or vehicle run one at a time, so concurrent inserts cannot deadlock on the exclusion constraints (found by the AC-11 test: `40P01` after 1 s, then pool timeouts and `500`s).
- **Allocation:** select free candidates, insert; if the database still reports a conflict (`23P01`, e.g. a write that bypassed the service), roll back and re-select, bounded by `BOOKING_MAX_ALLOCATION_ATTEMPTS`. Conflicts are recognised by `mapPrismaError()` from structured fields; the conflicting resource is derived from the re-selection (ADR-0002 / ADR-0003 notes).
- **Idempotency races:** same key and body → same advisory locks (ADR-0009), so the later request finds the key inside its transaction and replays; same key with another body at another dealership / vehicle → the unique `idempotency_key` rejects the loser's insert, which re-reads and gets `422` (ADR-0008).
- **Cancel races:** conditional `UPDATE … WHERE status = 'CONFIRMED'`; the row lock makes the second cancel see `CANCELLED`, update nothing and return `409` (section 3.2, AC-21).
- **Proof:** AC-11 / AC-17 / AC-21 integration tests fire concurrent requests at a real Postgres and assert exactly-N successes plus a DB-level no-overlap query.

## 9. API surface
Endpoints, error catalogue and evaluation order: spec FR-1 – FR-11. Contract: OpenAPI generated from code at
`/docs` (JSON at `/docs-json`). Executable examples: [api/examples.http](api/examples.http).
Versioning via URL prefix `/api/v1`; errors as RFC 9457 problem+json.

## 10. Quality attributes
| Attribute | How |
|---|---|
| Scalability | Stateless API behind a load balancer; no sticky sessions and no external lock service: the invariant and the booking locks live in PostgreSQL (ADR-0003, ADR-0009). Next steps at scale: section 11.1. |
| Performance | Few round-trips per booking (≈5 queries in one transaction); GiST indexes from exclusion constraints serve overlap queries; bounded list window. |
| Reliability | Single ACID transaction; bounded retry; idempotent create; readiness probe; graceful shutdown; migrations applied before start. |
| Maintainability | Modular monolith, pure domain layer, strict TS, ADRs, AC-named tests, CI gate. |
| Observability | Section 5. |
| Security | Validation whitelist, parameterised SQL, secrets via env, CORS allow-list; auth at gateway in production (A-02). |

Assumptions: spec §4. Out of scope: spec §9.

## 11. Evolution and risks

One place for what the design already prepares for and what could go wrong. Rows link to the document that owns
the detail; sections 11.2 and the triggers in 11.1 are owned here.

### 11.1 Design for change

| When… (trigger, how we notice) | Planned response | Already prepared by | Source |
| --- | --- | --- | --- |
| Booking traffic grows; more replicas needed | Add replicas; no code change | Stateless API; invariant and booking locks live in the database | ADR-0001, ADR-0003, ADR-0009 |
| Read latency above the spec §7 targets (`http_server_request_duration_seconds`) | In order: query/index tuning → PgBouncer → read replica for list/availability → cache reference data (11.2) | GiST and `(dealership_id, start_at)` indexes; `/metrics` | Sections 5, 7 |
| `appointment` table grows very large | Partition by dealership or by month | Every query is scoped by `dealership_id` and a time range | Section 7 |
| Production authentication | OIDC at an API gateway; per-dealership authorisation | Every booking and list call carries `dealershipId` | A-02, section 1 |
| Customer portal or DMS integration | Same API; clients retry safely after timeouts | `Idempotency-Key`, stable error `code`s, `/api/v1` prefix | ADR-0008, FR-9 |
| Buffer time between appointments | Widen the stored range by the buffer | Half-open `tstzrange` built in one place | A-14, ADR-0003 |
| Specialised bays (EV, lift, alignment) | `bay_type` on bay and service type; filter in allocation | Allocation is one repository query | A-08, spec §9 |
| Technician shifts, leave, holidays | Per-technician availability table joined in allocation | Opening hours already modelled per weekday | A-12, spec §9 |
| Rescheduling endpoint | Cancel + rebook in one transaction | Partial constraints free a cancelled slot immediately | A-17, AC-10 |

### 11.2 No application cache in this release

- **Why not:** the booking check must read live occupancy inside its transaction (requirement "Real-Time Availability
  Check"); PostgreSQL with GiST indexes meets the spec §7 targets; a cache adds invalidation on every booking and
  cancel and a second source of truth across replicas.
- **Never cached:** occupancy data, `POST /appointments`, cancel.
- **When to reconsider:** p95 above target for a sustained period **and** profiling shows repeated reference-data
  queries; or database load dominated by reads while writes stay low; or a high-volume read client appears (public
  availability page). Apply the 11.1 order first.
- **What to cache first:** reference data (dealerships, opening hours, service types, qualifications) in memory with a
  short TTL (30–60 s) or HTTP `Cache-Control` / `ETag`; then availability per (dealership, date) with invalidation on
  booking and cancel, labelled advisory — `POST` stays the authority.

### 11.3 Known risks and mitigations

| Risk | Impact | Mitigation | Source |
| --- | --- | --- | --- |
| Prisma hides SQLSTATE `23P01` or the constraint name | Retry and error mapping cannot work | Spike feature `constraint-error-mapping` before any booking logic | ADR-0002 |
| Burst of bookings at one dealership | Requests queue on the dealership advisory lock; a lock wait beyond `lock_timeout` (4 s) returns `409 CONCURRENT_BOOKING_CONFLICT`; waiting more than Prisma's `maxWait` (2 s) for a pool connection still returns `500` | Per-dealership lock held for milliseconds; bounded retry and `409 CONCURRENT_BOOKING_CONFLICT` for writes that bypass the service; if a dealership's rate grows, switch to row locks per bay / technician (ADR-0009 alternative) | ADR-0003, ADR-0009 |
| DST and time-zone bugs | Valid slots rejected or invalid ones accepted | UTC storage, Luxon in dealership zone, DST unit tests | ADR-0007 |
| Clock skew between replicas | "In the past" / "already started" decided slightly differently per replica | Injected `Clock`; NTP on hosts; skew of a few seconds only matters for requests within seconds of a slot's start, an accepted edge | ADR-0007 |
| Schema drift from hand-written SQL | An environment runs without the exclusion constraints | CI drift check; `migrate deploy` before the app starts; constraint integration tests | ADR-0002 |
| First-release time box | Observability extras or stretch features unfinished | Core features first; tracing, availability and demo page are stretch | ADR-0005 note, roadmap |
