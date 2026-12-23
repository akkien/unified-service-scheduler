# Feature Log

Completed features and project milestones, newest first. Written by `/feature complete`; features follow the
Feature Roadmap in [project-overview.md](project-overview.md).

<!-- Entry format — prepend new entries directly below this comment
## <feature-name> (YYYY-MM-DD)

- **Built:** <what was built, one or two lines>
- **ACs covered:** AC-xx, AC-yy (or "—")
- **Tests:** <n> unit, <n> integration / e2e
-->

## release-readiness (2026-12-23)

- **Built:** full-codebase review and fixes (graceful shutdown now drains HTTP before closing Prisma; doc drift); spec §7 checks —
  coverage gate `yarn test:cov` (80 % lines on `modules/appointments`, measured 99.55 %), `scripts/load-check.sh` (latency targets missed
  at 20 concurrent requests, reported as a known limitation), shutdown under load; tracing off by default in Compose; system-design §6
  and README AI Collaboration Narrative; demo outline (kept outside the repo) dry-run; clean clone → Compose → tests pass
- **ACs covered:** — (re-checked all AC-01 – AC-28; spec §7 Reliability / Maintainability / Performance, §8)
- **Tests:** 421 unit (1 renamed), 1 new integration / e2e (276 total), 10 web

## tracing (2026-12-23, stretch)

- **Built:** OpenTelemetry SDK preloaded behind the ESM loader (`yarn start`, Docker image): HTTP / Express / Nest / pg / Prisma spans,
  `booking.allocate` per attempt, `traceId` / `spanId` in log lines (pino mixin), inbound `traceparent`, `traceresponse` header and
  `request.id` on the server span, `/health/*` and `/metrics` untraced, flush on Nest shutdown; Jaeger 2.23 under profile `observability`;
  CI trace check `scripts/trace-check.sh`; README "Observability"; ADR-0005 note
- **ACs covered:** AC-23; spec §7 Observability / Maintainability; AC-28 unchanged
- **Tests:** 32 new unit (421 total), 7 new integration / e2e (275 total), plus the Compose trace check in CI

## metrics (2026-12-23, stretch)

- **Built:** `GET /metrics` (unversioned, not in Swagger) via `@prometheus-io/client`, one registry per app: Node default metrics,
  `http_server_request_duration_seconds` (method, route template or `unmatched`, status; every request), `booking_requests_total{outcome}`
  (same outcome as the AC-28 log), `booking_allocation_retries_total`, `appointments_cancelled_total`; booking path matched
  case-insensitively; no Prometheus container; ADR-0005 note
- **ACs covered:** AC-24; AC-28 (case-insensitive path fix); FR-10
- **Tests:** 10 new unit (389 total), 16 new integration / e2e (268 total)

## demo-web (2026-12-23, stretch)

- **Built:** `web/` React 19 + Vite + Tailwind v4 demo page (FR-8 selects, slots from FR-11, manual ISO field; appointment or problem panel,
  network / non-JSON errors shown); CORS from `CORS_ORIGINS` (normalised, paths rejected); Compose `web` (nginx) under profile `demo`; CI job
  `web`; ADR-0004 note on Tailwind
- **ACs covered:** AC-27; spec §7 Security (CORS allow-list)
- **Tests:** 10 web component / unit (Vitest); 6 new api unit (379 total), 3 new integration / e2e (252 total)

## availability-endpoint (2026-12-22, stretch)

- **Built:** `GET /api/v1/availability?dealershipId&serviceTypeId&date` — local-date 15-min starts that pass booking's time policy and have a
  free bay and qualified technician (one query of the day's confirmed appointments); `{ data, date, timeZone }`; `404` / `422` like booking;
  empty list for closed / past / too-far days; Swagger; `examples.http` 0d
- **ACs covered:** AC-26; FR-11
- **Tests:** 18 new unit (373 total), 15 new integration / e2e (249 total)

## api-docs-harness (2026-12-22)

- **Built:** Swagger examples per problem code and contract tests over every operation / schema; `examples.http` with an `# Expect` line on every
  request, verified on a fresh stack (34/34); `scripts/concurrent-booking.sh` (bash + curl + xargs, `bash -n` in CI); fix: unknown routes
  outside `/api/v1` return `404 ROUTE_NOT_FOUND` problem+json with `X-Request-Id`. Clean-clone README check deferred (engineer)
- **ACs covered:** FR-9, FR-10 (contract), AC-23 (header on early rejections); AC-11 demo script
- **Tests:** 2 new unit (355 total), 7 new integration / e2e (234 total)

## booking-outcome-log (2026-12-22)

- **Built:** one `booking.outcome` JSON log line per `POST /api/v1/appointments` response (outcome `confirmed` / `replayed` / error code,
  ids, attempts, durationMs, requestId), written on response finish by a middleware before the body parser (malformed JSON included); scope
  split: `metrics` moved to stretch (roadmap #17), spec AC-28 added, AC-24 under Stretch, ADR-0005 implementation note
- **ACs covered:** AC-28 (and AC-23 for its `requestId`)
- **Tests:** 15 new unit (353 total), 10 new integration / e2e (227 total)

## idempotent-booking (2026-12-22)

- **Built:** optional `Idempotency-Key` on `POST /api/v1/appointments` (1–128 printable ASCII); key + SHA-256 of the body as received stored with
  the appointment; replay (`201`, `Idempotent-Replayed: true`, even if cancelled), `422 IDEMPOTENCY_KEY_REUSED`, no key stored on 4xx; key checked
  at FR-2 step 2 and again inside the transaction after the ADR-0009 locks, `P2002` re-read; Swagger; ADR-0008 implementation note
- **ACs covered:** AC-17; FR-1 (header), FR-7
- **Tests:** 27 new unit (338 total), 20 new integration / e2e (217 total)

## appointment-cancellation (2026-12-22)

- **Built:** `POST /api/v1/appointments/{id}/cancel` — one conditional update (`CONFIRMED` and start > now, `now` from the `Clock`) decides the
  cancel, the re-read builds the `200` or picks `404` / `409 APPOINTMENT_ALREADY_CANCELLED` / `422 APPOINTMENT_ALREADY_STARTED`; cancelled and
  started → `409`, body ignored (spec FR-6); `CancellationService`; Swagger; `examples.http` 6d – 6f
- **ACs covered:** AC-10 (via the real cancel), AC-20, AC-21; FR-6
- **Tests:** 7 new unit (311 total), 13 new integration / e2e (197 total)

## appointment-queries (2026-12-22)

- **Built:** `GET /api/v1/appointments/{id}` (incl. cancelled, `404 APPOINTMENT_NOT_FOUND`) and `GET /api/v1/appointments` — a dealership's
  appointments **starting** in `[from, to)` (≤ 31 days), sorted by start then id, with optional AND filters status, service type, bay, technician,
  customer, vehicle; unknown dealership `404`; Swagger for both; spec FR-5 / AC-19 changed to the start-only window and extra filters
- **ACs covered:** AC-18, AC-19; FR-4, FR-5
- **Tests:** 35 new unit (304 total), 31 new integration / e2e (184 total)

## booking-concurrency (2026-12-22)

- **Built:** HTTP-level concurrency test (20 parallel bookings × 10 rounds, 1-bay and 2-bay scenarios, overlap self-join, no `500`); transaction-scoped
  advisory locks per dealership, then per vehicle, in separate key spaces (ADR-0009, amends ADR-0003) after the test exposed deadlocks on the
  exclusion constraints; transaction-local `lock_timeout` 4 s with `55P03` → `409 CONCURRENT_BOOKING_CONFLICT` without retry (FR-3)
- **ACs covered:** AC-11 (API level), A-18 across dealerships; FR-3
- **Tests:** 4 new unit (269 total), 4 new integration / e2e (153 total)

## booking-endpoint (2026-12-22)

- **Built:** `POST /api/v1/appointments` (DTO with `@IsOffsetDateTime` for an RFC 3339 `startTime` with explicit offset; thin controller → `201` +
  `Location`); `@nestjs/swagger` with Swagger UI at `/docs` and `/docs-json`, every endpoint documented incl. problem+json errors (rule: every endpoint
  ships with its Swagger docs); `examples.http` `START_TIME_TOO_SOON` request, verified on a fresh Compose stack
- **ACs covered:** AC-01 – AC-10, AC-12 – AC-16 at HTTP level; FR-1, FR-9, FR-10
- **Tests:** 47 new unit (265 total), 40 new integration / e2e (149 total)

## booking-allocation (2026-12-22)

- **Built:** `AppointmentsModule` with `BookingService` + `AppointmentsRepository` (Prisma only): FR-2 steps 3–6 once outside the transaction,
  steps 7–9 + insert per attempt in a `READ COMMITTED` transaction, lowest-`code` free bay and qualified technician, bounded retry on exclusion
  violations with the conflicting resource derived from the re-selection; 10 new domain errors; `toLocalTime` moved to `common/time`. No HTTP yet
  (`booking-endpoint`)
- **ACs covered:** AC-01, AC-02, AC-03, AC-05 – AC-09, AC-15, AC-16 (service level), plus AC-04, AC-10 at resource level; FR-2 steps 3–9, FR-3
- **Tests:** 30 new unit (218 total), 35 new integration (109 total)

## scheduling-rules (2026-12-22)

- **Built:** framework-free time rules in `modules/appointments/domain/`: half-open `Interval`, `fitsOpeningHours` (Luxon,
  local start date, DST-safe), `assertBookableTime` (past → too soon → too far → not aligned → opening hours) and one
  error class per code; new 30-min minimum lead time (`START_TIME_TOO_SOON`, `BOOKING_MIN_LEAD_MINUTES`); granularity
  must divide 60. Not wired yet (`booking-allocation`)
- **ACs covered:** AC-03, AC-04 (interval maths), AC-12, AC-13 (domain part); FR-2 step 5, FR-9
- **Tests:** 103 new unit (188 total, 100 % branch coverage of `domain/`), integration unchanged (74)

## reference-data-api (2026-12-22)

- **Built:** read-only `GET /api/v1/dealerships`, `/service-types`, `/customers` in a `reference-data` module
  (repository → mapper → thin controller); `{ "data": [...] }` envelope as the list convention (spec §5); no email (A-02)
- **ACs covered:** AC-22 (endpoints; data from `seed-data`)
- **Tests:** 8 unit (85 total), 10 e2e (74 integration total)

## seed-data (2026-12-22)

- **Built:** deterministic, idempotent seed (`prisma/seed-data.ts`, `prisma/seed.ts`, `yarn db:seed` via `tsx`) of the
  spec scenario with ids matching `examples.http`; Compose `migrate` service runs migrations + seed before the api;
  appointments never touched. Open: engineer asked for more diverse seed data — options proposed, not yet chosen
- **ACs covered:** AC-22 (data part; endpoints in `reference-data-api`); scenario enables the AC-05/06/07/08/11/16 demos
- **Tests:** 10 integration (64 total), unit unchanged (77)

## constraint-error-mapping (2026-12-22)

- **Built:** spike on how Prisma 7.10.1 + adapter-pg surfaces constraint violations (exclusion name only in message text);
  `mapPrismaError()` → neutral `ConstraintViolation` (`overlap` + `dbMessage`, `unique` + `idempotency_key` target) from
  structured fields only; ADR-0002 / ADR-0003 implementation notes; resource derivation moved to `booking-allocation` spec
- **ACs covered:** AC-11, AC-17 (detection only; retry and replay come in `booking-allocation` / `idempotent-booking`)
- **Tests:** 15 unit (77 total), 9 integration (54 total)

## database-schema (2026-12-22)

- **Built:** Prisma 7.10.1 schema for all ERD tables (composite FKs for dealership scope); hand-written migration with
  `btree_gist`, check constraints and 3 exclusion constraints on `CONFIRMED` appointments; `PrismaService`;
  `/health/ready` with `SELECT 1` → `503 DATABASE_UNAVAILABLE`; Compose `migrate` service; migration drift test
- **ACs covered:** AC-04, AC-07, AC-10, AC-11 (database level; concurrency test in `booking-concurrency`), AC-25
- **Tests:** 5 unit (62 total), 27 integration (45 total)

## containerization (2026-12-22)

- **Built:** multi-stage `api/Dockerfile` (`node:24-alpine`, production deps only, non-root, healthcheck), `api/.dockerignore`,
  `docker-compose.yml` (postgres 17 with healthcheck + api waiting for it; slots for migrations and the `observability`
  profile), CI `compose-smoke` job; successful `/health/*` probes no longer logged; README / CLAUDE.md run docs updated
- **ACs covered:** AC-25 (health reachable through Compose; readiness DB check in `database-schema`)
- **Tests:** 7 unit (57 total), 1 e2e (18 integration total); Compose smoke run (manual + CI job)

## http-foundation (2026-12-22)

- **Built:** `X-Request-Id` correlation shared by response, pino JSON logs and error bodies; global `ValidationPipe`;
  `DomainError` + RFC 9457 problem+json filter (`ROUTE_NOT_FOUND`, `INTERNAL_ERROR`); `/health/live`, stubbed
  `/health/ready`; `/api/v1` prefix. Open: code for framework 4xx other than 400 / 404 (currently `VALIDATION_ERROR`)
- **ACs covered:** AC-14, AC-23 (without `traceId`), AC-25 (liveness; readiness DB check in `database-schema`)
- **Tests:** 22 unit (50 total), 16 e2e (17 integration total)

## api-scaffold (2026-12-22)

- **Built:** NestJS 12 app in `api/` (strict TS, ESLint, Prettier); Zod env schema validated at startup via
  `@nestjs/config` `validationSchema`; `Clock` token with `SystemClock` / `FixedClock`; Jest `unit` / `int` projects;
  Testcontainers PostgreSQL 17 helper + smoke test; Yarn 4 via Corepack; GitHub Actions CI
- **ACs covered:** — (supports spec §7 and A-20)
- **Tests:** 28 unit, 1 integration

## Workflow restructure (2026-12-21)

- **Built:** adopted the devstash feature workflow: `context/` (project-overview, coding-standards, ai-interaction,
  current-feature, 20 feature specs), `.claude/skills/feature` (load/start/test/review/explain/complete), skills
  `cleanup` and `research`, agent `refactor-scanner`; removed `docs/plan.md`, `docs/tasks.md`, `docs/progress.md`
  and the `/next-task`, `/end-session` commands; main branch is `master`
- **ACs covered:** —
- **Tests:** none (docs and configuration only)

## Project bootstrap (2026-12-20)

- **Built:** analysed the product requirements; agreed assumptions A-01 – A-20 with the engineering lead; created
  README, spec (FR-1 – FR-11, AC-01 – AC-27, error catalogue), system design, ADR-0001 – ADR-0008, `examples.http`
  skeleton, Claude settings and `reviewer` subagent. Decisions: cancellation + idempotency in scope; frontend =
  Swagger UI + `.http` with optional React; ORM = Prisma (overriding the AI's Drizzle proposal). Open risk: Prisma's
  surfacing of `23P01` → feature `constraint-error-mapping`
- **ACs covered:** — (all ACs defined, none implemented)
- **Tests:** none (docs and configuration only)
