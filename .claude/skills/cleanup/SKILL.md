---
name: cleanup
description: Clean up project housekeeping tasks (add "run" to execute fixes)
argument-hint: run|check
---

Review the codebase for cleanup tasks:

1. Make sure that `context/feature-log.md` is in order from newest to oldest
2. Find `console.log` / `console.*` statements in `api/src/` and `web/src/` (use the injected logger instead)
3. Find unused imports and variables (`yarn lint`)
4. Check for stale TODO / FIXME comments
5. Find orphaned/unused files (modules not imported, unused DTOs, dead test helpers)
6. Check that context files match actual project state:
   - Commands in `CLAUDE.md` exist in `api/package.json` scripts
   - Feature Roadmap in `context/project-overview.md` matches the files in `context/features/` and `context/feature-log.md`
   - AC ids referenced in `context/features/` exist in `docs/spec.md`; ADR ids exist in `docs/adr/`
7. Check that every key in `.env.example` is validated by the config module and passed in `docker-compose.yml`, and vice versa. Never read `.env`
8. Find `@ts-ignore`, `@ts-expect-error` and `eslint-disable` comments that might be stale

**Mode: $ARGUMENTS**

If no argument or argument is "check":

- Only report findings, don't modify anything
- List what WOULD be cleaned up

If the argument is "run" or "fix":

- First, report all findings with numbered items
- Then ask: "Which items would you like me to fix? (enter numbers like 1,3,5 or 'all' or 'none')"
- Wait for user response before making any changes
- Only fix the items the user specifies
