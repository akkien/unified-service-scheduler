---
name: defect-patterns
description: Recurring defect patterns seen in reviews of this codebase (lint traps, path-matching gaps) to check first
metadata:
  type: project
---

- Implementers report "lint passes" while `yarn lint` exits 1. Always run lint yourself and check the exit code, not `| tail`
  output. Seen 2026-12-23 (metrics): `const { vehicleId: _omitted, ...rest } = BODY` fails `@typescript-eslint/no-unused-vars`
  (the config has no `_` ignore pattern); fixed during the review with `Partial<typeof BODY>` + `delete`.
- `tsconfig.json` has `isolatedModules: true`, so ts-jest only transpiles: a new test file with type errors still PASSES `yarn test:int`
  and only `yarn typecheck` / `yarn lint` fail. Seen 2026-12-23 (release-readiness: `app.getHttpServer()` typed as supertest `App`,
  `.address()` / `.listening` unresolved). Always run typecheck + lint on new test files.
- Nest shutdown order: `onModuleDestroy` → `beforeApplicationShutdown` → HTTP server close (drain) → `onApplicationShutdown`.
  Anything closing a resource that requests use (Prisma pool) belongs in `onApplicationShutdown` (fixed 2026-12-23).
- OTel `sdk.shutdown()` waits for the OTLP export timeout (10 s default) when the collector is absent (default `docker compose up`
  without the `observability` profile): shutdown took ~9 s, right at Docker's 10 s grace. Check that any flush is time-bounded.
- Hand-rolled path matching in `app.use` middleware (booking-outcome middleware `pathOf(req.url) !== bookingPath`) is
  case-sensitive while Express/Nest routing is case-insensitive (`router.caseSensitive` false), so `/api/v1/APPOINTMENTS` reaches
  the controller but skips the outcome log/metric. Raised 2026-12-23 as MAJOR; accepted and fixed in `metrics` (path compared
  lower-cased; e2e tests for AC-24 and AC-28 post to mixed-case paths).

**Why:** these slipped past the implementer's own test step.
**How to apply:** check them early in every review touching middleware or tests.

- OTel: with `@opentelemetry/instrumentation-express`, code inside an `app.use` middleware sees the Express *middleware* span
  (`middleware - <fnName>`) as `trace.getActiveSpan()`, not the HTTP server span (verified 2026-12-23 with a scratch NodeSDK run).
  Tests that stand in for the HTTP instrumentation with a hand-made server span (tracing.int-spec) cannot catch this. Raised in
  `tracing` review: `request.id` attribute and `traceresponse` span id land on the middleware span. Ignored requests
  (`ignoreIncomingRequestHook`) run under `suppressTracing`, so Prisma/pg spans of `/health/ready` are NOT orphaned — don't flag that.

- Scripts polling Jaeger (`scripts/trace-check.sh`) that stop at "trace exists" race the BatchSpanProcessor: child spans can be exported
  in an earlier batch than the root server span. Poll until the specific span you assert on is present. Raised as NIT 2026-12-23.
- Verifying OTel behaviour for real: run `dist/main` from the scratchpad cwd (so `.env` is not loaded) with
  `node --import <api>/otel-register.mjs --require <api>/dist/tracing.js <api>/dist/main`, `OTEL_TRACES_EXPORTER=console`,
  a dead `DATABASE_URL` and `NODE_PATH=<api>/node_modules`; a GET on `/api/v1/dealerships` (500) still yields the full span tree.
