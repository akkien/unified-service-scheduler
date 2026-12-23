# Unified Service Scheduler

Keyloop · **Ownership domain** · Service scheduling for dealership after-sales.

A backend service that replaces manual service-appointment booking at car dealerships. A service advisor requests
an appointment for a vehicle, a service type, a dealership and a start time; the API confirms it only if a
**service bay** and a **technician qualified for that service** are both free for the **entire service duration**,
then stores an appointment linking customer, vehicle, technician and bay. Double-booking is prevented even under
concurrent requests by PostgreSQL exclusion constraints.

- **Implemented layer:** backend (NestJS + PostgreSQL), fully tested.
- **Client layer (mocked / stubbed in this release):** Swagger UI + [`docs/api/examples.http`](docs/api/examples.http); a thin React demo page ([ADR-0004](docs/adr/0004-frontend-scope.md)).

## Documentation

| Document | Purpose |
| --- | --- |
| [docs/system-design.md](docs/system-design.md) | **System Design Document**: architecture, components, data flow, tech choices, observability, GenAI usage, data model, concurrency. |
| [docs/spec.md](docs/spec.md) | Requirements, acceptance criteria (AC-01 – AC-28), assumptions, error catalogue, out of scope. |
| [docs/adr/](docs/adr/) | Architecture Decision Records 0001 – 0009. |
| [context/project-overview.md](context/project-overview.md) | Project overview and the ordered Feature Roadmap. |
| [context/features/](context/features/) | One spec per feature (requirements → AC ids, constraints → ADR ids). |
| [context/current-feature.md](context/current-feature.md) | Feature in progress: goals, notes and implementation plan. |
| [context/feature-log.md](context/feature-log.md) | Completed features and project milestones, newest first. |
| [docs/ai-log.md](docs/ai-log.md) | AI collaboration evidence: key prompts, AI mistakes, rejected proposals. |
| [docs/api/examples.http](docs/api/examples.http) | Runnable request examples per scenario. |

## Requirements

- Docker 24+ with Docker Compose v2 (enough to run everything).
- For local development without containers: Node.js 24 LTS (24.15+) with Corepack enabled (`corepack enable`); Yarn 4 is
  pinned by the `packageManager` field in `api/package.json`.
- Integration tests use Testcontainers → Docker must be running.

## Quick start

```bash
cp .env.example .env
docker compose up --build
```

| URL | What |
| --- | --- |
| `http://localhost:3000/health/live` | Liveness |
| `http://localhost:3000/health/ready` | Readiness (`503` while the database is unreachable) |
| `http://localhost:3000/docs` | Swagger UI (OpenAPI generated from the code; JSON at `/docs-json`) |
| `http://localhost:3000/metrics` | Prometheus metrics (text format; scrape it with any Prometheus) |
| `http://localhost:16686` | Jaeger traces *(stretch; `OTEL_SDK_DISABLED=false docker compose --profile observability up --build`, see [Observability](#observability))* |
| `http://localhost:5173` | React demo page *(stretch; `docker compose --profile demo up --build`)* |

Migrations and the deterministic seed run on start (one-shot `migrate` service; the seed never touches appointments); then open
`docs/api/examples.http` in VS Code (REST Client) or a JetBrains IDE and run the scenarios top to bottom (each request states its expected
result). For a parallel same-slot booking from the shell: `DAY=2027-01-11 scripts/concurrent-booking.sh` (bash + curl; exactly one of four
requests is booked; `DAY` = a future weekday within 90 days).
`docker compose down -v` stops the stack and deletes the database volume.

## Local development

```bash
docker compose up -d postgres   # PostgreSQL 17 on localhost:${POSTGRES_PORT:-5432}
cd api
yarn install --immutable
yarn db:generate                # Prisma client
yarn db:migrate
yarn db:seed                    # reference data (idempotent)
yarn start:dev
```

## Observability

- **Logs:** JSON on stdout (`docker compose logs api`). Every line of a request has its `requestId` (the `X-Request-Id` response header,
  also in problem+json bodies); each booking request writes one `booking.outcome` line.
- **Metrics:** `GET /metrics` (Prometheus text format).
- **Traces** *(stretch, off by default)*: `OTEL_SDK_DISABLED=false docker compose --profile observability up --build`, then open
  Jaeger at `http://localhost:16686`, service `unified-service-scheduler-api`. To find one request:
  - by its request id: *Attributes* `request.id=<X-Request-Id>`;
  - by trace id: copy `traceId` from a log line, or from the `traceresponse` response header (`00-<traceId>-<spanId>-01`), into the
    search box.

  A booking shows the HTTP and Nest spans, one `booking.allocate` span per allocation attempt (`attempt`, `outcome`, `bay.id`,
  `technician.id`) and the Prisma / SQL spans of its transaction. Send a `traceparent` header to make the request part of your own trace.
  `scripts/trace-check.sh` checks all of this against a running stack (CI runs it). Tracing runs with `yarn start` and in Compose, not with
  `yarn start:dev`. It is off by default (`OTEL_SDK_DISABLED=true` in `.env.example`): with tracing on and no Jaeger, every stop of the API
  would wait for the span export to time out (≈ 10 s). Compose takes `OTEL_SDK_DISABLED` from the shell first, then `.env`; for
  `yarn start`, export it in the shell, as the SDK starts before `.env` is read.

## Demo page (optional)

A single React + Vite page (Tailwind CSS) that books against the real API: pick dealership, service type, customer / vehicle, a date and a free
slot (from `GET /api/v1/availability`), then see the confirmed appointment or the error `code` / `detail`. "Enter the start time manually"
sends any string, to show validation and rule errors.

```bash
docker compose --profile demo up --build    # API + page on http://localhost:5173
# or, with the API already running:
cd web && yarn install --immutable && yarn dev
```

The browser calls the API directly: its origin must be in `CORS_ORIGINS` (default `http://localhost:5173`).

## Tests

```bash
cd api
yarn test        # unit tests (pure domain logic)
yarn test:int    # integration + e2e + concurrency tests against real PostgreSQL (Testcontainers)
yarn test:cov    # both, with coverage (report in api/coverage/; fails below 80 % lines on modules/appointments)
yarn test path/to/file.spec.ts   # one unit test file (yarn test:int for test/ files)
yarn lint && yarn typecheck
cd ../web && yarn test && yarn lint && yarn typecheck   # demo page (component tests with Vitest)
```

Test names start with the acceptance-criterion id they prove (e.g. `AC-11 …`); strategy in [ADR-0006](docs/adr/0006-testing-strategy.md).

Latency against the spec §7 targets, on a fresh stack (`docker compose down -v && docker compose up --build -d --wait`):
`scripts/load-check.sh` (bash, curl, jq) books 20 appointments at once and sends 200 reads, then prints p95 per request type and
PASS / FAIL. It changes data, so run it on a throwaway stack.

## Repository structure

```text
.
├── api/                  NestJS service
│   ├── prisma/           schema, migrations (incl. exclusion constraints), seed
│   ├── src/modules/      appointments, reference-data, availability, health
│   └── test/             integration / e2e / concurrency tests
├── web/                  optional React demo page
├── docs/                 system design, spec, ADRs, AI log, API examples
├── context/              project overview, coding standards, AI guidelines, feature specs, current feature
├── .claude/              Claude Code settings, skills (feature, cleanup, research), subagents (reviewer, refactor-scanner)
├── CLAUDE.md             entry point loaded by the AI agent every session
└── docker-compose.yml    postgres, migrate, api; profiles observability (Jaeger) and demo (web)
```

## AI Collaboration Narrative

The project was built with Claude Code as a pair: the AI wrote most of the code, tests and documents; I owned the requirements, the
decisions and the final check. The evidence (25 dated entries: prompts, AI mistakes, debugging sessions, rejected proposals) is in
[docs/ai-log.md](docs/ai-log.md); the design-phase view is in [system-design §6](docs/system-design.md#6-how-genai-assisted-the-design-phase).

### 1. Strategy for guiding the AI

- **Spec first, then stop.** At bootstrap the AI had to list every ambiguity with a proposed assumption and wait. I went through the
  24 points one by one and changed several: Prisma instead of its Drizzle proposal, cancellation and `Idempotency-Key` in scope, later
  Yarn 4 instead of npm (spec §4, ai-log 2026-12-20 / 2026-12-21).
- **Persistent context instead of long prompts.** `CLAUDE.md` loads `context/` (overview, coding standards, AI interaction rules, the
  current feature); `docs/spec.md` holds numbered ACs; ADRs are guard-rails the agent may not reverse without asking. A changed decision
  became an ADR (ADR-0009) or an implementation note (ADR-0002, 0004, 0005, 0008), never a silent edit.
- **Feature-sized units of work.** 21 features, each `/feature load` → plan I read → `start` → `test` → `review` → `complete`, one branch
  and one merge each. The plan lists open questions; the AI may not fill a spec gap on its own, so many behaviours were settled by a
  question first (e.g. FR-6 cancel of a started appointment, FR-11 availability responses, AC-19 list filters).
- **How prompting evolved.** Early prompts were instructions ("use Zod as in the NestJS docs"). Later most of my input was questions that
  made the AI re-check its own reasoning: "where is concurrency handled?", "why compare meaning instead of hashing the body?", "what does
  real-time availability actually require?". Each of those changed a design (ai-log 2026-12-21, `idempotent-booking`).
- **Where I decided myself, where I delegated.** I decided scope, the ORM, the package manager, the concurrency approach (a
  per-dealership advisory lock instead of the AI's row-lock recommendation, ADR-0009), the idempotency rule, the lead-time rule and which
  review findings to accept. I delegated implementation, test writing, Swagger docs, Compose / CI wiring and first drafts of documents,
  and checked them through tests and review rather than line by line. A few tests and edits I wrote myself during reviews (noted in the
  log for `demo-web` and `metrics`).

### 2. Verifying and refining AI output

- **Tests named after ACs, on real PostgreSQL.** Every AC has a test whose name starts with its id (`/feature test` checks it);
  integration tests run against PostgreSQL 17 in Testcontainers, so the concurrency guarantee is tested against the real database.
- **A read-only reviewer subagent** reviews each feature against its ACs and ADRs before I complete it, and a full-codebase review ran
  for this release.
- **What the log shows.** About 70 AI mistakes are recorded with how they were found: roughly 20 by failing tests or test runs, 17 by the
  reviewer subagent, 12 by lint / typecheck / coverage / package warnings, 14 by the AI's own self-check and several by me. 37 proposals
  were rejected or changed.
- **Concrete examples:**
  - *Deadlock under concurrency* (`booking-concurrency`): the AC-11 test with 20 parallel bookings failed about one run in four with `500`s.
    The problem+json error logs showed PostgreSQL deadlocks between inserts on the same exclusion constraint, cascading into pool
    timeouts. Fix: advisory locks per dealership and vehicle (ADR-0009); 20 of 20 runs pass with no retries.
  - *The ORM hides the constraint name* (`constraint-error-mapping`): a spike before any booking code showed that Prisma 7 with the pg
    adapter exposes the violated constraint only inside the message text. The AI then proposed parsing it with a regex; I rejected that,
    and detection uses the structured SQLSTATE `23P01` only (ADR-0002 note).
  - *Reviewer MAJORs*: a `startTime` validator that accepted non-RFC 3339 forms (`booking-endpoint`); network errors not shown on the demo
    page (`demo-web`); a case-sensitive path match that skipped the booking log and metrics for `/api/v1/Appointments` (`metrics`); a trace
    tag set on the Express layer span instead of the server span (`tracing`). Each was fixed test-first.
  - *Caught by me*: a cancel designed as read-then-write (two concurrent cancels would both succeed), "start > now" accepted 1 ms before a
    slot (now a minimum lead time), a deprecated metrics package, and `/metrics` added to Swagger against the agreed plan.
  - *Release checks*: graceful shutdown closed the database pool before draining HTTP (`500`s on `docker compose stop` under load); fixed
    with a test that fails on the old order. The same review caught a new test that passed while failing typecheck.

### 3. Ensuring final quality

- **Gates.** CI runs three jobs: `api` (lint, strict typecheck, unit tests, integration tests incl. the migration drift check, build),
  `web` (lint, typecheck, component tests, build) and `compose-smoke` (script syntax, the Compose stack, health checks and a booking trace
  in Jaeger). `/feature complete` refuses to commit unless lint, typecheck, tests and build pass.
- **Numbers at release.** 421 API unit tests, 276 integration / e2e tests, 10 web component tests. Line coverage (`yarn test:cov`):
  99.6 % on `modules/appointments` (target 80 %, now enforced), 98.1 % on `api/src`. Every AC-01 – AC-28 has a named test.
- **Known limitations:**
  - *Latency at 20 concurrent requests* (`scripts/load-check.sh`, fresh Compose stack on a laptop): every request is fast on its own
    (reads p95 6–23 ms, a booking ≈ 10 ms), but the spec §7 targets are not met at 20 concurrent requests: `POST /appointments` p95
    230–574 ms (target < 300 ms), reads p95 87–160 ms (target < 100 ms). The single API process is CPU-bound: `GET /availability` costs
    ≈ 7 ms CPU per call (every candidate slot goes through the booking time policy), tracing adds ≈ 30 %, and bookings at one dealership
    queue on its advisory lock by design (ADR-0009).
  - *Tracing off by default*: the shutdown flush of spans has no time bound, so with tracing on and Jaeger absent a stop waits for the
    export timeout (≈ 10 s, Docker's grace period). Tracing is therefore enabled only together with Jaeger (Observability above).
  - *Accepted edge cases*: two near-4 s lock waits in one booking attempt can exceed Prisma's 5 s transaction timeout and return `500`
    (ai-log `booking-concurrency`); framework 4xx errors other than 400 / 404 are reported with code `VALIDATION_ERROR`; client IP and user
    agent are kept on server spans (local Jaeger only, ADR-0005 note).
  - *Out of scope* for this release: authentication, resource CRUD, rescheduling, shifts and bay types, notifications (spec §9).
