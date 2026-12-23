# Unified Service Scheduler

Keyloop · **Ownership domain** · Service scheduling for dealership after-sales.

A backend service that replaces manual service-appointment booking at car dealerships. A service advisor requests
an appointment for a vehicle, a service type, a dealership and a start time; the API confirms it only if a
**service bay** and a **technician qualified for that service** are both free for the **entire service duration**,
then stores an appointment linking customer, vehicle, technician and bay. Double-booking is prevented even under
concurrent requests by PostgreSQL exclusion constraints.

- **Implemented layer:** backend (NestJS + PostgreSQL), fully tested.
- **Client layer (mocked / stubbed in this release):** Swagger UI + [`docs/api/examples.http`](docs/api/examples.http); optional thin React demo page later ([ADR-0004](docs/adr/0004-frontend-scope.md)).

> **Status:** documentation complete; application code is built feature by feature following the
> [Feature Roadmap](context/project-overview.md#feature-roadmap). Items marked *(feature `x`)* below work once that feature is complete.

## Documentation

| Document | Purpose |
| --- | --- |
| [docs/system-design.md](docs/system-design.md) | **System Design Document**: architecture, components, data flow, tech choices, observability, GenAI usage, data model, concurrency. |
| [docs/spec.md](docs/spec.md) | Requirements, acceptance criteria (AC-01 – AC-27), assumptions, error catalogue, out of scope. |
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
| `http://localhost:16686` | Jaeger traces *(stretch; `docker compose --profile observability up --build`, see [Observability](#observability))* |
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
- **Traces** *(stretch)*: `docker compose --profile observability up --build`, then open Jaeger at `http://localhost:16686`, service
  `unified-service-scheduler-api`. To find one request:
  - by its request id: *Tags* `request.id=<X-Request-Id>`;
  - by trace id: copy `traceId` from a log line, or from the `traceresponse` response header (`00-<traceId>-<spanId>-01`), into the
    search box.

  A booking shows the HTTP and Nest spans, one `booking.allocate` span per allocation attempt (`attempt`, `outcome`, `bay.id`,
  `technician.id`) and the Prisma / SQL spans of its transaction. Send a `traceparent` header to make the request part of your own trace.
  `scripts/trace-check.sh` checks all of this against a running stack (CI runs it). Tracing runs with `yarn start` and in Compose, not with
  `yarn start:dev`; `OTEL_SDK_DISABLED=true` in the process environment turns it off (Compose passes `.env`; for `yarn start`, export it in
  the shell, as the SDK starts before `.env` is read). Without the profile, spans are dropped silently.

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
yarn test path/to/file.spec.ts   # one unit test file (yarn test:int for test/ files)
yarn lint && yarn typecheck
cd ../web && yarn test && yarn lint && yarn typecheck   # demo page (component tests with Vitest)
```

Test names start with the acceptance-criterion id they prove (e.g. `AC-11 …`); strategy in [ADR-0006](docs/adr/0006-testing-strategy.md).

## Repository structure

```text
.
├── api/                  NestJS service (feature api-scaffold onward)
│   ├── prisma/           schema, migrations (incl. exclusion constraints), seed
│   ├── src/modules/      appointments, reference-data, availability, health
│   └── test/             integration / e2e / concurrency tests
├── web/                  optional React demo page (feature demo-web)
├── docs/                 system design, spec, ADRs, AI log, API examples
├── context/              project overview, coding standards, AI guidelines, feature specs, current feature
├── .claude/              Claude Code settings, skills (feature, cleanup, research), subagents (reviewer, refactor-scanner)
├── CLAUDE.md             entry point loaded by the AI agent every session
└── docker-compose.yml    (feature containerization)
```

## AI Collaboration Narrative

> Framework — to be completed at the end of the project from the evidence in [docs/ai-log.md](docs/ai-log.md).

### 1. Strategy for guiding the AI

- Spec-first: the AI had to list ambiguities and proposed assumptions and **stop** before writing anything; I confirmed or corrected each (spec §4, ai-log 2026-12-20).
- Persistent context instead of long prompts: `CLAUDE.md` loads `context/` (overview, coding standards, AI interaction rules, current feature); `docs/spec.md` holds numbered ACs; ADRs are guard-rails the agent may not reverse without asking.
- Feature-sized units of work: each feature spec lists its ACs and ADRs; `/feature load` writes goals and a plan I read before `/feature start`, then `test` → `review` → `complete` (one branch and one merge per feature).
- _To complete: how prompting evolved, where I wrote code myself, where I delegated fully._

### 2. Verifying and refining AI output

- Every AC has an automated test named after it (`/feature test` enforces it); integration tests run against real PostgreSQL, so AI-written concurrency code is checked against the real guarantee.
- A read-only `reviewer` subagent reviews each feature against its ACs and ADRs (`/feature review`) before I complete it.
- AI mistakes and rejected proposals are logged with how they were detected ([docs/ai-log.md](docs/ai-log.md)).
- _To complete: concrete examples of bugs caught and how._

### 3. Ensuring final quality

- CI gate: lint, strict typecheck, unit + integration tests, migration drift check.
- Definition of Done per feature ([context/ai-interaction.md](context/ai-interaction.md)); `/feature complete` refuses to commit unless lint, typecheck, tests and build pass.
- _To complete: final coverage, known limitations, what I would do next._
