---
name: defect-patterns
description: Recurring defect patterns seen in reviews of this codebase (lint traps, path-matching gaps) to check first
metadata:
  type: project
---

- Implementers report "lint passes" while `yarn lint` exits 1. Always run lint yourself and check the exit code, not `| tail`
  output. Seen 2026-12-23 (metrics): `const { vehicleId: _omitted, ...rest } = BODY` fails `@typescript-eslint/no-unused-vars`
  (the config has no `_` ignore pattern); fixed during the review with `Partial<typeof BODY>` + `delete`.
- Hand-rolled path matching in `app.use` middleware (booking-outcome middleware `pathOf(req.url) !== bookingPath`) is
  case-sensitive while Express/Nest routing is case-insensitive (`router.caseSensitive` false), so `/api/v1/APPOINTMENTS` reaches
  the controller but skips the outcome log/metric. Raised 2026-12-23 as MAJOR; accepted and fixed in `metrics` (path compared
  lower-cased; e2e tests for AC-24 and AC-28 post to mixed-case paths).

**Why:** these slipped past the implementer's own test step.
**How to apply:** check them early in every review touching middleware or tests.
