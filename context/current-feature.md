# Current Feature: Tracing *(stretch)*

## Status

In Progress

## Goals

- The OpenTelemetry SDK starts before Nest and exports spans over OTLP/HTTP; HTTP, Express, Nest and Prisma / pg are instrumented
  (spec §7 Observability, ADR-0005)
- A manual span `booking.allocate` per allocation attempt, with `attempt`, `outcome`, `bay.id`, `technician.id` (system-design §5)
- Every log line written inside a traced request carries `traceId` and `spanId`, next to `requestId` (AC-23)
- An inbound `traceparent` makes the request a child of the caller's trace; the trace can be found back from the response (spec §7, system-design §5)
- A `jaeger` service under the Compose profile `observability`; a booking made through Compose shows as one trace with its database spans
  (spec §7 Observability)
- Tracing off when `OTEL_SDK_DISABLED=true`; unit and integration tests never start the SDK (spec §7 Maintainability)

## Notes

- **Spec:** `context/features/tracing-spec.md`
- **ACs:** AC-23 (`traceId` in log lines when tracing is enabled); AC-28 (log line unchanged apart from the added ids)
- **ADRs:**
  - ADR-0005: OTel Node SDK started before Nest bootstraps (`tracing.ts`). Auto-instrumentation for HTTP / Express / Nest, Prisma's
    instrumentation for queries, manual span `booking.allocate`. OTLP/HTTP to Jaeger all-in-one. Disabled via `OTEL_SDK_DISABLED=true`.
    Jaeger sits under the `observability` profile (implementation notes 2026-12-21, 2026-12-23).
- **Findings at load (2026-12-23):**
  - NestJS 12 is ESM-only (`@nestjs/core` `"type": "module"`), while `dist/` is CommonJS and loads Nest via `require(esm)`.
    `@opentelemetry/instrumentation-nestjs-core` 0.74 supports Nest `>=12.0.1 <13`. Its README requires the OTel ESM loader before the
    app, "including when the application uses CommonJS": `node --import ./register.mjs --import ./instrumentation.cjs ./dist/main.js`.
  - `env.schema.ts` and `.env.example` already have `OTEL_SDK_DISABLED`, `OTEL_SERVICE_NAME` and `OTEL_EXPORTER_OTLP_ENDPOINT`. The SDK
    reads them from `process.env` itself, before Nest and Zod run, so `.env` is not loaded yet at that point (Compose's `env_file` does
    set them).
  - `@prisma/instrumentation` 7.10.1 depends on `@opentelemetry/instrumentation` `^0.207`, while the SDK line is `0.303`. Yarn installs
    two copies. This works: they share the global `@opentelemetry/api`.
- **Plan:**
  1. **Dependencies** (all Apache-2.0, OpenTelemetry org except Prisma's):
     - Runtime:
       - `@opentelemetry/api` `^1.10.0`
       - `@opentelemetry/sdk-node` `^0.303.0` (includes the OTLP/HTTP trace exporter)
       - `@opentelemetry/instrumentation` `^0.303.0` (the ESM loader `hook.mjs`)
       - `@opentelemetry/instrumentation-http` `^0.303.0`
       - `-express` `^0.75.0`
       - `-nestjs-core` `^0.74.0`
       - `-pg` `^0.80.0`
       - `@prisma/instrumentation` `7.10.1` (pinned like Prisma)
     - Dev: `@opentelemetry/sdk-trace` `^3.2.0` and `@opentelemetry/context-async-hooks` `^3.2.0` (in-memory exporter and context
       manager for tests; both are already pulled in by `sdk-node` at these versions). `@opentelemetry/sdk-trace-base` is deprecated on npm
       ("Use @opentelemetry/sdk-trace package"); every package above was checked for a `deprecated` field.
     - Why: ADR-0005 names the OTel Node SDK, HTTP/Express/Nest auto-instrumentation and Prisma's instrumentation.
     - Alternatives considered:
       - `@opentelemetry/auto-instrumentations-node`: one package, but about 40 instrumentations we do not use. Rejected for its size and
         surprise spans.
       - `@opentelemetry/instrumentation-pino`: injects `trace_id` / `span_id` (snake_case) by patching pino, and supports pino `<11` only
         (we have 10, close to the limit). Rejected for a 5-line pino `mixin` (Plan 3).
       - Vendor agents: rejected in ADR-0005.
  2. **`api/src/tracing.ts`** (compiled to `dist/tracing.js`) plus **`api/otel-register.mjs`** (the documented `register(...)` line).
     - `tracing.ts` builds a `NodeSDK`: service name from `OTEL_SERVICE_NAME`, `OTLPTraceExporter` (`OTEL_EXPORTER_OTLP_ENDPOINT`), the
       five instrumentations and the W3C trace-context propagator (the default). It calls `sdk.start()`.
     - On `SIGTERM`, `sdk.shutdown()` flushes the spans.
     - `OTEL_SDK_DISABLED=true` → the SDK starts nothing (built-in behaviour).
     - HTTP instrumentation ignores `/health/*` and `/metrics`. Probes and scrapes every few seconds would bury bookings in Jaeger.
       Logs already silence successful probes the same way (open question 4).
     - Start command, both in `package.json` (`start`) and in the `Dockerfile` CMD:
       `node --import ./otel-register.mjs --require ./dist/tracing.js dist/main`. The Dockerfile copies `otel-register.mjs`.
  3. **Log ↔ trace link (AC-23):**
     - A pino `mixin` in `AppLoggerModule` adds `traceId` and `spanId` from `trace.getActiveSpan()?.spanContext()` when the span context
       is valid. Otherwise it adds nothing, so lines stay as today with tracing off.
     - camelCase, like `requestId`. Applies to every line written in the request, including `booking.outcome` (AC-28).
  4. **`booking.allocate` span** in `BookingService.allocate`: one span per attempt (per transaction, ADR-0003) via
     `trace.getTracer('booking').startActiveSpan`.
     - Attributes: `attempt`, `outcome` (`confirmed`, `replayed`, `overlap` → retried, or the error code), `bay.id`, `technician.id`
       when chosen.
     - Status `ERROR` on an error. Ended in `finally`.
     - Prisma and pg spans of the attempt nest under it.
  5. **`traceparent` in and out:**
     - **In:** the HTTP instrumentation extracts it, so the server span is a child of the caller's span. The Nest, Prisma, pg and
       `booking.allocate` spans follow.
     - **Out:** the API makes no outgoing calls. Proposed: a `traceresponse` response header with the trace id and server span id (W3C
       Trace Context Level 2 format `00-<traceId>-<spanId>-01`), added to CORS `exposedHeaders` (open question 2).
     - The server span gets attribute `request.id` = `requestId`, so Jaeger can search by the id from the response or a problem body.
  6. **Compose:**
     - `jaeger` service: `jaegertracing/jaeger:2.x` all-in-one (exact tag pinned at start), `profiles: [observability]`, UI `16686`,
       OTLP/HTTP `4318`.
     - `api` gets `OTEL_EXPORTER_OTLP_ENDPOINT: http://jaeger:4318`. Without the profile, export fails silently (OTel's diag logger is a
       no-op). Check at start that nothing is logged and the API is not slowed.
     - Replace the placeholder comment.
  7. **Docs:**
     - README "Observability" how-to: start with `--profile observability`, open `http://localhost:16686`, find a trace by `request.id`
       or by `traceId` from a log line.
     - CLAUDE.md Commands: observability profile; the start command.
     - system-design §1 / §2 / §5 to match (Jaeger now real; NIT 3 of `metrics` becomes moot).
     - ADR-0005 implementation note: ESM loader, mixin instead of pino instrumentation, `traceresponse`, ignored paths.
     - spec AC-23: name `spanId` too.
     - `examples.http`: a request with a `traceparent` header and `# Expect`.
- **Tests (names start with the AC id):**
  - Unit `logger` mixin:
    - AC-23 inside an active span it returns `traceId` / `spanId` of that span.
    - AC-23 with no span, or an invalid span context, it returns `{}`.
  - Unit `traceresponse` value format (if Q2 = yes).
  - Integration `test/observability/tracing.int-spec.ts`. It registers a tracer provider from `@opentelemetry/sdk-trace` with `InMemorySpanExporter` and an
    `AsyncLocalStorageContextManager` in the test. No SDK and no patching, which ESM Jest would not support anyway.
    - AC-23 a booking request's log lines (`booking.outcome` and the request line) carry the `traceId` of the active span, if the e2e
      app can be given a parent span.
    - spec §7 a confirmed booking records one `booking.allocate` span: `attempt=1`, `outcome=confirmed`, `bay.id` and `technician.id`.
    - spec §7 FR-3 an exclusion violation retried once records two spans: `outcome=overlap` then `confirmed`.
    - spec §7 a 409 `NO_BAY_AVAILABLE` gives `outcome=NO_BAY_AVAILABLE` and status `ERROR`.
    - AC-23 with no tracer provider, log lines have no `traceId` (tracing disabled).
  - End-to-end (the real loader and SDK, which Jest cannot run), on a fresh Compose stack with `--profile observability`:
    - book with a `traceparent` header;
    - read Jaeger's HTTP API `GET /api/traces/<traceId>`;
    - check one trace: server span (parent = the caller's span id), Nest, `booking.allocate`, Prisma / pg spans;
    - check the `traceId` in the api log line.
    - Manual check recorded in the AI log, plus an optional CI step in the existing Compose smoke job (open question 3).
- **Order:** dependencies → mixin + tests → `booking.allocate` + tests → `tracing.ts` + loader + start commands → `traceresponse` /
  `request.id` → Compose Jaeger → fresh-stack check → docs.
- **Open questions:** none; all answered by the engineer on 2026-12-23:
  1. **Approved (engineer, 2026-12-23):** the dependencies in Plan 1 (eight runtime packages, two dev). Engineer asked (2026-12-23) whether `instrumentation` /
     `instrumentation-http` are stale and `sdk-node` missing: those are the unscoped names (`instrumentation` 0.0.4 from 2015, 46
     downloads/week; `instrumentation-http` 0.27.0 from 2022; `sdk-node` does not exist). The plan uses the `@opentelemetry/` scoped
     packages: all published 2026-12-16 (Prisma's 2026-10-15), 12–176 million downloads/week (registry.yarnpkg.com + api.npmjs.org).
  2. **Answered (engineer, 2026-12-23):** add the `traceresponse` response header (W3C Trace Context Level 2), exposed via CORS.
  3. **Answered (engineer, 2026-12-23):** add the Jaeger trace check to the CI Compose smoke job (`--profile observability`).
  4. ~~Leave `/health/*` and `/metrics` out of traces?~~ **Answered (engineer, 2026-12-23):** yes, ignored by the HTTP instrumentation.
  5. ~~`yarn start:dev`?~~ **Answered (engineer, 2026-12-23):** unchanged, no tracing; tracing runs in `yarn start` and Compose.
- **AI log:**
  - Load: `@opentelemetry/sdk-trace-base` was in the first plan | detected by the AI checking npm `deprecated` (lesson from `metrics`) |
    replaced by `@opentelemetry/sdk-trace` before asking for approval.
  - Load: the engineer asked whether `instrumentation` / `instrumentation-http` are stale and `sdk-node` missing | checked: those are the
    unscoped names; the scoped `@opentelemetry/*` packages were published 2026-12-16 with 12–176 M downloads/week | approved.
  - Start: the first span tests wrote `new SimpleSpanProcessor(exporter)` (the sdk-trace 2 signature) and read spans synchronously |
    detected by the tests (no spans; reproduced in plain Node) | sdk-trace 3 takes `{ exporter }` and exports asynchronously: tests flush
    before reading. ts-jest did not flag the wrong argument type.
  - Start: the plan named `NodeSDK`; sdk-node 0.303 also offers `startNodeSdk()` | read its README / types | kept `NodeSDK`
    (`startNodeSdk` is marked `@experimental`).
  - Start: mutation checks — without the pino mixin the AC-23 integration test fails; without `inAllocateSpan` 3 span tests fail.
  - Start: fresh Compose stack (`--profile observability`): one trace per booking as a child of the caller's `traceparent` span, Nest
    handler span present (the ESM loader works), `booking.allocate` with bay / technician, Prisma + pg spans (SQL with `$n` placeholders
    only), log lines with the same `traceId`; no traces for `/health/*` or `/metrics`; without Jaeger no error lines; `docker compose stop`
    in 1 s. `scripts/trace-check.sh` passed on a second fresh stack.
  - Review: `request.id` and the `traceresponse` span id land on the Express layer span `middleware - traceCorrelationMiddleware`, not on
    the HTTP server span (instrumentation-express wraps every `app.use` layer in its own active span); docs say "server span", and the
    integration test's stand-in server span has no Express layer spans, so it passes; the fresh-stack Jaeger dump even showed the tag on
    the middleware span, unnoticed by the AI | detected by: reviewer | fix: the HTTP instrumentation's `requestHook` records the server
    span per request (`server-span.ts`) and the middleware tags / returns that span; the unit and integration stand-ins now open an
    Express-like layer span (3 tests failed before the fix); `trace-check.sh` also asserts the `traceresponse` span id is the server span
    and its `request.id` tag; passed on a fresh stack.
  - Review NITs (engineer: 1–5 as proposed, 6 accepted): SIGTERM listener replaced by a Nest `onApplicationShutdown` hook
    (`TracingShutdown`); `.env.example` / README say `yarn start` needs the OTEL variables exported in the shell; `AttemptStep` uses
    `BookingResult` / `PendingConflict`; dead `req.id` fallback removed from the booking-outcome middleware; client IP / user agent on
    server spans accepted and noted in ADR-0005.
  - Second review (APPROVE WITH NITS), engineer: fix both | `trace-check.sh` polled until any trace existed, though the server span ends
    last (CI flake window) → waits for the `POST /api/v1/appointments` span; the shutdown comment / ADR-0005 now say "a SIGTERM before
    `enableShutdownHooks()`" instead of "during boot".
