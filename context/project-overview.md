# Unified Service Scheduler — Project Overview

> Keyloop Ownership domain — dealership after-sales: book service appointments only
> when a ServiceBay **and** a qualified Technician are free for the entire service duration.

## Problem Statement

Dealerships book service appointments manually. This service replaces that with a REST API that checks
bay and technician availability for the whole service duration, prevents double-booking under concurrent
requests, and persists an appointment linking customer, vehicle, technician and bay.
Full goal, users and user stories: [docs/spec.md §1–§3](../docs/spec.md).

## Scope

- **Backend (fully implemented):** NestJS REST API + PostgreSQL, tested core business logic.
- **Client (mocked / stubbed in this release):** Swagger UI + `docs/api/examples.http`; optional thin React page as a stretch feature ([ADR-0004](../docs/adr/0004-frontend-scope.md)).
- Assumptions: [docs/spec.md §4](../docs/spec.md) (A-01 – A-20). Out of scope: [docs/spec.md §9](../docs/spec.md).

## Tech Stack

- Node.js 24 LTS, TypeScript (strict), NestJS, Yarn 4 (Corepack).
- PostgreSQL 17 + Prisma ORM; exclusion constraints in hand-written SQL migrations (ADR-0002, ADR-0003).
- class-validator / class-transformer, `@nestjs/swagger` (OpenAPI at `/docs`); Zod for env validation (`@nestjs/config` `validationSchema`).
- Luxon for time-zone maths (ADR-0007).
- Jest + Supertest + Testcontainers (ADR-0006).
- nestjs-pino, `@prometheus-io/client`, OpenTelemetry → Jaeger (ADR-0005; metrics and tracing are stretch features).
- Docker Compose, GitHub Actions.

Justifications: [docs/system-design.md §4](../docs/system-design.md).

## Project Structure

Top-level layout: [README.md — Repository structure](../README.md#repository-structure). Code layout inside `api/`:

```text
api/
├── prisma/                 schema.prisma, migrations/ (incl. custom SQL constraints), seed.ts
├── src/
│   ├── main.ts, tracing.ts, app.module.ts
│   ├── common/             config, Clock, correlation middleware, errors + problem+json filter
│   ├── observability/      logger, metrics
│   ├── prisma/             PrismaService, mapPrismaError
│   └── modules/<name>/     appointments, reference-data, availability, health
│       ├── domain/         pure TypeScript rules (no Nest/Prisma imports)
│       ├── dto/
│       └── <name>.controller.ts / .service.ts / .repository.ts / .module.ts
└── test/                   integration, e2e, concurrency tests + support/
```

## Reference Documents

| File | Read it when |
| --- | --- |
| `docs/spec.md` | Source of truth for behaviour: FR-x, AC-xx, A-xx, error catalogue. Read the ACs a feature lists. |
| `docs/system-design.md` | Touching architecture, data model, concurrency or observability. Architecture reference for the team. |
| `docs/adr/` | Before changing anything an ADR decides. Read the ADRs a feature lists under Constraints. |
| `docs/api/examples.http` | Manual API checks; keep in sync with endpoints and seed IDs. |
| `docs/ai-log.md` | Append AI mistakes, rejected proposals, pivotal prompts. |
| `context/features/*-spec.md` | One spec per feature; loaded with `/feature load <name>`. |

## Feature Roadmap

Implement in this order, one feature per `/feature load` → `/feature complete` cycle.
Completed features are recorded in `context/feature-log.md`.

| # | Feature (`/feature load …`) | AC | ADR |
| --- | --- | --- | --- |
| 1 | `api-scaffold` | — | 0001, 0006, 0007 |
| 2 | `http-foundation` | AC-14, AC-23, AC-25 | 0005 |
| 3 | `containerization` | AC-25 | 0005 |
| 4 | `database-schema` | AC-04, AC-07, AC-10, AC-11, AC-25 | 0002, 0003 |
| 5 | `constraint-error-mapping` | AC-11, AC-17 | 0002, 0003, 0008 |
| 6 | `seed-data` | AC-22 | 0002 |
| 7 | `reference-data-api` | AC-22 | 0001 |
| 8 | `scheduling-rules` | AC-03, AC-04, AC-12, AC-13 | 0007 |
| 9 | `booking-allocation` | AC-01 – AC-03, AC-05 – AC-09, AC-15, AC-16 | 0003, 0007 |
| 10 | `booking-endpoint` | AC-01 – AC-10, AC-12 – AC-16 | 0003, 0004, 0007 |
| 11 | `booking-concurrency` | AC-11 | 0003, 0006 |
| 12 | `appointment-queries` | AC-18, AC-19 | 0007 |
| 13 | `appointment-cancellation` | AC-10, AC-20, AC-21 | 0003, 0007 |
| 14 | `idempotent-booking` | AC-17 | 0008 |
| 15 | `booking-outcome-log` | AC-28 | 0005 |
| 16 | `api-docs-harness` | — (supports all) | 0004 |
| 17 | `availability-endpoint` *(stretch)* | AC-26 | 0007 |
| 18 | `demo-web` *(stretch)* | AC-27 | 0004 |
| 19 | `metrics` *(stretch)* | AC-24 | 0005 |
| 20 | `tracing` *(stretch)* | AC-23 | 0005 |
| 21 | `release-readiness` | — | — |
