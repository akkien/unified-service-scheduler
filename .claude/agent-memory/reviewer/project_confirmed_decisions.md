---
name: project-confirmed-decisions
description: Engineer decisions confirmed intentional in this repo; do not re-raise as deviations in reviews
metadata:
  type: project
---

Confirmed intentional (database-schema review, 2026-12-22):

- `appointment.status` is `text` + CHECK, not a Prisma/Postgres enum.
- Drift check = integration test on Testcontainers (`migrate deploy` then `migrate diff --from-config-datasource --to-schema`), no shadow DB variable, no separate CI step. Prisma diff ignores hand-written CHECK/EXCLUDE constraints; constraint tests cover those.
- Prisma pinned to 7.10.1 (8.x was RC on npm `latest`); driver adapter `@prisma/adapter-pg`, generated client in gitignored `src/generated`.
- Base image node:24-alpine; Compose `migrate` one-shot service prefetches Prisma schema engine at build time as root.
- Lazy Prisma connect (no `$connect` on boot) so liveness works while DB is down.

Confirmed intentional (constraint-error-mapping review, 2026-12-22):

- `mapPrismaError()` returns a neutral `ConstraintViolation` (`overlap` with `dbMessage` / `unique` with target), not domain errors.
- `23P01` detected from `cause.code` only; constraint name NOT extracted (Prisma 7 exposes it only in message text); no regex on messages. Resource (bay/tech/vehicle) is derived by booking-allocation from re-selection.
- `P2003` FK violations deliberately unmapped (→ 500). `$executeRaw` fallback from ADR-0002 not adopted (same fields).

Confirmed intentional (scheduling-rules review, 2026-12-22):

- Extra rule START_TIME_TOO_SOON (`start ≥ now + BOOKING_MIN_LEAD_MINUTES`, default 30, 0 disables) right after START_TIME_IN_PAST — user decision, not scope creep.
- Horizon = absolute 90 × 24 h (not calendar days in dealership zone).
- One DomainError subclass per scheduling code; domain/ may import framework-free `common/errors`.

**Why:** caller stated these as made decisions; flagging them wastes review cycles.
**How to apply:** skip these in future reviews unless the code contradicts them.
