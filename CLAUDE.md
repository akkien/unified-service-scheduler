# Unified Service Scheduler

Keyloop Ownership domain — dealership service scheduling. A NestJS REST API that books a dealership service
appointment only when a ServiceBay **and** a qualified Technician are free for the whole service duration, using
PostgreSQL exclusion constraints as the final guard against double-booking.

## Context Files

Read the following to get the full context of the project:

- @context/project-overview.md
- @context/coding-standards.md
- @context/ai-interaction.md
- @context/current-feature.md

Source of truth for behaviour: `docs/spec.md` (AC-xx). Architecture decisions: `docs/adr/`.
Architecture: `docs/system-design.md`. Reference table: `context/project-overview.md` → Reference Documents.

## Commands

> `yarn` commands run from `api/`, `docker compose` from the repo root. Keep this block accurate.

- **Full stack**: `cp .env.example .env && docker compose up --build` (postgres → migrate + seed → api); `docker compose down -v` resets the DB;
  `OTEL_SDK_DISABLED=false docker compose --profile observability up --build` for tracing to Jaeger (off by default; http://localhost:16686; `scripts/trace-check.sh` checks a booking trace); Prometheus metrics at
  `GET /metrics` (no Prometheus container)
- **Infra only**: `docker compose up -d postgres`
- **Install**: `cd api && yarn install --immutable && yarn db:generate` (Prisma client → `src/generated/prisma`, gitignored)
- **Migrate**: `yarn db:migrate` (prisma migrate dev; new constraint SQL: `yarn prisma migrate dev --create-only --name <x>`, then edit);
  `yarn db:deploy` applies migrations without prompts (Compose / CI)
- **Seed**: `yarn db:seed` (idempotent upsert of reference data, never touches appointments; IDs used by `docs/api/examples.http`)
- **Dev server**: `yarn start:dev` (runs on `http://localhost:3000`, no tracing); `yarn start` runs `dist/` with the OpenTelemetry loader
  (`node --import ./otel-register.mjs --require ./dist/tracing.js dist/main`)
- **Unit tests**: `yarn test`
- **Integration / e2e tests**: `yarn test:int` (needs Docker for Testcontainers)
- **Coverage**: `yarn test:cov` (unit + integration merged, needs Docker; report in `api/coverage/`; fails below 80 % lines on
  `modules/appointments`, ADR-0006)
- **Single test file**: `yarn test src/common/clock/fixed-clock.spec.ts` / `yarn test:int test/smoke.int-spec.ts`
  (not bare `yarn jest`: the scripts set `NODE_OPTIONS=--experimental-vm-modules`, which Jest needs to load the ESM-only NestJS 12 packages)
- **Lint / typecheck**: `yarn lint` / `yarn typecheck`
- **Build**: `yarn build`
- **Latency check** (repo root, spec §7): `scripts/load-check.sh` on a fresh Compose stack (books 20 appointments; bash, curl, jq)
- **Demo page** (`web/`, run from `web/`): `yarn install --immutable`, `yarn dev` (http://localhost:5173), `yarn test`, `yarn lint`, `yarn typecheck`,
  `yarn build`; in Compose: `docker compose --profile demo up --build`

## Workflow

- `/feature load <name>` → `start` → `test` → `review` → `explain` (optional) → `complete` — see `.claude/skills/feature/`
- Subagents: `reviewer` (read-only review, used by `/feature review`), `refactor-scanner` (duplicate-code scan of one folder)
- Skills: `/cleanup check|run`, `/research <prompt-name>`

**IMPORTANT:** Do not add Claude to any commit messages
