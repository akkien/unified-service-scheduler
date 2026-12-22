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

**Why:** caller stated these as made decisions; flagging them wastes review cycles.
**How to apply:** skip these in future reviews unless the code contradicts them.
