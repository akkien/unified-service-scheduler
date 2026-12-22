# Feature Log

Completed features and project milestones, newest first. Written by `/feature complete`; features follow the
Feature Roadmap in [project-overview.md](project-overview.md).

<!-- Entry format — prepend new entries directly below this comment
## <feature-name> (YYYY-MM-DD)

- **Built:** <what was built, one or two lines>
- **ACs covered:** AC-xx, AC-yy (or "—")
- **Tests:** <n> unit, <n> integration / e2e
-->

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
