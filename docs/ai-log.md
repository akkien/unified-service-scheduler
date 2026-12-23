# AI Collaboration Log

Evidence for the README "AI Collaboration Narrative" and system-design §6. Newest entry first.
Record: pivotal prompts, AI mistakes (what / how detected / fix), debugging (symptom / root cause / fix), proposals rejected or
changed (and why), verification done. Inside a feature, items are collected in `AI log:` of `context/current-feature.md`
and copied here by `/feature complete`; decisions outside a feature are written here directly.

<!-- Template — copy below this comment
## YYYY-MM-DD — <topic / feature>
**Tool / mode:** <e.g. Claude Code, plan-then-implement>
**Key prompts:** <short paraphrase or quote of the prompts that shaped the outcome>
**AI mistakes:**
- What: … | Detected by: <test / review / reading docs / reviewer subagent> | Fix: …
**Debugging:**
- Symptom: … | Root cause: … | How found: <logs / failing test / trace / AI hypothesis checked> | Fix: …
**Rejected or changed proposals:**
- Proposal: … | Decision: … | Reason: …
**Verification performed:** <tests run, manual checks, docs consulted>
-->

## 2026-12-23 — Feature `release-readiness`

**Tool / mode:** Claude Code (VS Code), `/feature load` → `start` → spec §7 checks → full-codebase `reviewer` pass (changes requested) →
fixes → demo dry run → clean clone → `complete`.

**Key prompts:**

- "Demo outline outside the repo; AI drafts the first-person texts; add tests if coverage is low; may copy `.env.example`" and "what latency
  is this?" → the AI explained the spec §7 targets (p95 per request type, 20 concurrent bookings); engineer chose a committed
  `scripts/load-check.sh`.
- Latency targets missed at 20 concurrent requests → "report only" (no optimisation in this release).
- Review: "fix 3, 5, 6–12 as proposed"; for the unbounded tracing flush the engineer asked for a fuller explanation and chose to turn
  tracing off by default (option C) over bounding the flush in code (option A, recommended).

**AI mistakes:**

- What: graceful shutdown closed the Prisma pool before draining HTTP — `PrismaService` disconnected in `onModuleDestroy`, which Nest runs
  before closing the HTTP server, so `docker compose stop api` under load gave `500` "Cannot use a pool after calling end on the pool"
  (since `database-schema`; earlier checks only looked at the exit code). | Detected by: the spec §7 shutdown check under load. | Fix:
  `onApplicationShutdown`; e2e `test/graceful-shutdown.e2e.int-spec.ts` failed first (server still listening during the pool drain).
- What: that new test typed the server as supertest's `App` (`.address()`, `.listening`): typecheck and lint failed while the test passed
  (ts-jest only transpiles with `isolatedModules`); the AI had run only the test. | Detected by: reviewer subagent (BLOCKER). | Fix:
  `INestApplication<Server>`.
- What: the first per-endpoint latency probe used `xargs -I%`, which also replaced the `%` in curl's `-w '%{time_total}'`. | Detected by:
  implausible output (30 000 ms on `/health/live`). | Fix: another placeholder; the script uses `xargs -n 1` (also avoids BSD `xargs -I`'s
  255-byte limit on the JSON bodies).
- What (review): ADR-0006's 80 % coverage rule was not enforced; system-design / README drift (metrics "once shipped", constraint names
  "matched", AC range, feature tags, status block); new script and `test:cov` undocumented and not in CI's `bash -n`; one framing word in
  this log; the shutdown test did not assert the pool closed. | Detected by: reviewer subagent. | Fix: `coverageThreshold`, wording, docs,
  CI, assertion (fails without the fix).

**Debugging:**

- Symptom: spec §7 latency missed at 20 concurrent requests although each request alone is fast. | Root cause: the API container is
  CPU-bound (≈ 100 % of one core, Postgres ≈ 20 %); `GET /availability` costs ≈ 7 ms CPU (`freeSlots` ≈ 3.6 ms on the host: 96 candidates
  through `assertBookableTime`, Luxon zone conversions, a thrown `DomainError` for ≈ 60 of them), so concurrent calls queue on the event
  loop; tracing adds ≈ 30 %; bookings at one dealership serialise on its advisory lock (ADR-0009). | How found: per-endpoint probes at
  concurrency 1 vs 20, `docker stats`, a tracing-off override, a micro-benchmark of `freeSlots`. | Fix: none (engineer: report only).
- Symptom: `docker compose stop api` took 9 s. | Root cause: tracing on (the old default) without Jaeger; the SDK flush on shutdown waits
  for the OTLP export timeout. | How found: stop timed with Jaeger (0 s), tracing off (1 s), neither (9 s). | Fix: tracing off by default.

**Rejected or changed proposals:**

- Proposal: optimise `freeSlots` (pre-filter opening hours, non-throwing time policy). | Decision: report only. | Reason: engineer — no
  behaviour or performance work in the release feature; documented as a known limitation with next steps.
- Proposal (review MAJOR 2): bound the tracing flush to 2 s in `TracingShutdown`. | Decision: tracing off by default
  (`OTEL_SDK_DISABLED=true`; `OTEL_SDK_DISABLED=false docker compose --profile observability up` turns it on; CI does). | Reason:
  engineer's choice.
- Proposal (review MAJOR 4): state the measured latency in system-design §10 / §11.2. | Decision: not taken; README §3 states it.

**Verification performed:** coverage (`yarn test:cov`, 697 tests): `modules/appointments` 99.55 % lines, threshold check proven to fail at
100 %; `scripts/load-check.sh` on six fresh stacks (POST p95 229–574 ms, reads 87–160 ms); shutdown under 100 concurrent requests before /
after the fix; reviewer full-codebase pass (1 BLOCKER, 4 MAJOR, 7 NIT; all AC-01 – AC-28 have named tests, 23 error codes match, raw SQL
parameterised); demo dry run on a fresh stack with both profiles (book, replay, `409`, `concurrent-booking.sh` 1 of 4, demo page via
Playwright, Jaeger attribute search, log line by `requestId`); clean clone + feature changes → `docker compose up` → unit 421, integration
276, web 10; tracing default checked on Compose (off: no `traceresponse`, stop 0 s; on with Jaeger: `trace-check.sh` OK, stop 1 s);
lint, typecheck, Prettier, build.

## 2026-12-23 — Feature `tracing` (stretch)

**Tool / mode:** Claude Code (VS Code), `/feature load` → `start` → fresh-stack checks → `review` (changes requested) → fixes →
`review` (approve with nits) → fixes → `complete`.

**Key prompts:**

- "instrumentation / instrumentation-http look stale and sdk-node is not on npm — still needed?" → the AI showed those were the unscoped
  names; the `@opentelemetry/*` packages (published 2026-12-16, millions of weekly downloads) were approved.
- "What does propagating the trace out mean? Explain the CI problem and what tracing is" → explained; engineer chose the `traceresponse`
  header and a Jaeger check in the CI Compose job; `/health/*` and `/metrics` untraced; `yarn start:dev` without tracing.
- Reviews: "1–5 as proposed, accept client IP / user agent" and "fix both NITs".

**AI mistakes:**

- What: the first plan listed `@opentelemetry/sdk-trace-base`, deprecated on npm. | Detected by: the AI checking `deprecated` for every
  package (lesson from `metrics`). | Fix: `@opentelemetry/sdk-trace` before asking for approval.
- What: span tests used the sdk-trace 2 constructor (`new SimpleSpanProcessor(exporter)`) and read spans synchronously. | Detected by: the
  tests (no spans; reproduced in plain Node). | Fix: `{ exporter }` and flush before reading. ts-jest did not flag the argument type.
- What: `request.id` and the `traceresponse` span id were set on the active span, which inside `app.use` is the Express layer span, not
  the HTTP server span; the AI's own Jaeger dump showed the tag on `middleware - traceCorrelationMiddleware` without being noticed, and the
  integration stand-in had no layer spans. | Detected by: reviewer subagent (MAJOR). | Fix: the HTTP instrumentation's `requestHook`
  records the server span; stand-ins open an Express-like layer span (3 tests failed first); `trace-check.sh` asserts the span id and tag.
- What (review NITs): own SIGTERM listener (swallowed a boot-time SIGTERM, raced Nest's re-kill); `.env.example` implied `yarn start` reads
  `.env`; duplicated types in `allocate-span.ts`; a dead `req.id` fallback; `trace-check.sh` could stop polling before the server span was
  exported; an overstated shutdown comment. | Detected by: reviewer subagent. | Fix: Nest `onApplicationShutdown` hook (`TracingShutdown`),
  wording, type imports, removal, poll for the server span, wording.

**Debugging:**

- Symptom: NestJS 12 is ESM-only while `dist/` is CommonJS. | Root cause: OTel patches ESM only through its loader hook. | How found:
  `instrumentation-nestjs-core` README at load. | Fix: `node --import ./otel-register.mjs --require ./dist/tracing.js dist/main` in
  `yarn start` and the Dockerfile; Jest cannot run it, so CI checks a real trace on the Compose stack (`scripts/trace-check.sh`).

**Rejected or changed proposals:**

- Proposal: `@opentelemetry/instrumentation-pino`. | Decision: a pino `mixin`. | Reason: camelCase `traceId` like `requestId`; that
  package supports pino below 11 only.
- Proposal: `startNodeSdk()` (newer sdk-node API). | Decision: `NodeSDK`. | Reason: `startNodeSdk` is marked `@experimental`.
- Proposal (review NIT): strip client IP / user agent from server spans. | Decision: keep (noted in ADR-0005). | Reason: engineer — local
  Jaeger only.

**Verification performed:** lint, typecheck, Prettier, build, unit (421), integration (275) incl. 7 tracing tests; mutation checks (no mixin
→ AC-23 test fails; no `inAllocateSpan` → 3 fail; old middleware → 3 fail). Fresh Compose stacks with `--profile observability` (four
runs): one 86-span trace per booking as a child of the caller's `traceparent`, Nest handler span present, `booking.allocate` with bay /
technician, Prisma + pg spans with `$n` placeholders only, the same `traceId` in log lines, `traceresponse` = server span with
`request.id`; no traces for `/health/*` / `/metrics`; no error lines without Jaeger; `scripts/trace-check.sh` passed. The reviewer also ran
the built app with the real loader read-only and confirmed the server-span fix.

## 2026-12-23 — Feature `metrics` (stretch)

**Tool / mode:** Claude Code (VS Code), `/feature load` → `start` → `review` (reviewer subagent, changes requested) → fixes → `complete`.

**Key prompts:**

- "prom-client is deprecated, propose another package" → `@prometheus-io/client` (same codebase under the Prometheus org); ADR-0005
  implementation note instead of a new ADR.
- "Replay label, registry: as proposed; observe every request; no Prometheus container" — spec AC-24 now names `replayed`, the route
  template / `unmatched`, the retries and cancelled counters; README / Compose comments / system-design drop the Prometheus container.
- "Hide /metrics from Swagger" — exception recorded in `context/coding-standards.md`.
- "Review: fix the MAJOR, NIT 2 and NIT 4 as proposed"; "merge the reviewer memory into the root folder".

**AI mistakes:**

- What: proposed `prom-client` `^15.1.3` (the name in ADR-0005) without checking npm's `deprecated` field. | Detected by: the engineer. |
  Fix: `yarn npm info` confirmed "replaced by @prometheus-io/client"; switched, pinned `~0.16.1` (0.x, Apache-2.0).
- What: documented `/metrics` in Swagger (following "every endpoint ships with Swagger docs"), departing from the agreed plan. | Detected
  by: the engineer. | Fix: `@ApiExcludeController`; the exception is written into the coding standards.
- What: the booking-outcome middleware matched the path case-sensitively while Express / Nest route case-insensitively, so
  `POST /api/v1/Appointments` booked without a `booking.outcome` line or a `booking_requests_total` increment (AC-24, AC-28; since
  `booking-outcome-log`). | Detected by: reviewer subagent (MAJOR). | Fix: compare lower-cased; e2e tests for both ACs failed first.
- What (review NITs): each `new Metrics()` in unit tests started default-metrics timers that cannot be stopped; ADR note omitted the
  licence change. | Detected by: reviewer subagent. | Fix: a stub in `cancellation.service.spec.ts`; ADR-0005 note states Apache-2.0 and
  the process-long timers.

**Debugging:**

- Symptom: full `test:int` 265/266 — `http-foundation` "unknown route a stretch endpoint not built yet" got 200. | Root cause: the test used
  `GET /metrics` as its example of a missing route; the route now exists. | How found: failing test; the AI stopped and asked instead of
  editing it. | Fix (engineer-approved): the example became `POST /metrics` (wrong method, same coverage).

**Rejected or changed proposals:**

- Proposal: an optional Prometheus container under the `observability` profile. | Decision: not built. | Reason: engineer — `/metrics` is
  what we ship; any Prometheus can scrape it.
- Proposal (review NIT 3): reword system-design "Jaeger runs locally in Compose" as future tense. | Decision: not taken in this feature.

**Verification performed:** lint, typecheck, Prettier, build, unit (389), integration (268) incl. 15 metrics e2e tests (deltas of
`/metrics` before / after each request) and the AC-28 log suite; a mutation check (retries counted as `attempts` instead of
`attempts - 1`) failed 2 tests. Note: the e2e test "AC-24 a DTO validation 400 …" was written outside the AI's actions during the review
(its first version failed lint with an unused `_omitted`; the committed version uses `Partial` + `delete`).

## 2026-12-23 — Feature `demo-web` (stretch)

**Tool / mode:** Claude Code (VS Code), `/feature load` → `start` → browser check (Playwright) → `review` (reviewer subagent, changes
requested) → fixes → `complete`.

**Key prompts:**

- "Use Tailwind CSS for the UI; the rest as proposed" — dependencies approved (React, Vite, Vitest, Testing Library, jsdom, minimal ESLint)
  plus Tailwind v4 via `@tailwindcss/vite`; ADR-0004 implementation note (a utility CSS framework, not a design system). Compose `web` under
  the profile `demo`; start time picked from the availability endpoint, plus a manual ISO field to demo errors.
- "Fix the MAJOR first; NITs 1, 2, 4 as proposed" / "NIT 3 as proposed (accept both forms, reject paths); NIT 5 keep as is (low real risk)".

**AI mistakes:**

- What: `yarn add typescript` took 7.1, outside `typescript-eslint`'s range. | Detected by: Yarn peer warning. | Fix: `~6.0.3` like `api/`.
- What: `@testing-library/dom` (required peer) was missing from the approved list. | Detected by: Yarn peer warning. | Fix: added, recorded.
- What: component tests written after the page; the first version forgot `render(<App />)`. | Detected by: the test run. | Fix: mutation
  checks (dropping the error `code` or the slot refresh fails tests).
- What: network failures and non-JSON error bodies were re-thrown from `submit` (nothing shown) while the previous "Booked" panel stayed
  visible. | Detected by: reviewer subagent (MAJOR). | Fix: clear the old result, show `NETWORK_ERROR` / `UNEXPECTED_RESPONSE`; tests first.
- What (review NITs): availability errors shown as "No free slot"; stale slots after a new choice; ICU-dependent date assertion; `CORS_ORIGINS`
  with a trailing slash never matched a browser `Origin`. | Detected by: reviewer subagent. | Fix: as proposed; Zod 4 runs `refine` after a
  failed `z.url()`, caught by an existing test and guarded with `URL.canParse`.

**Debugging:**

- Symptom: `CORS_ORIGINS` had been validated since `api-scaffold` but the page would be blocked. | Root cause: `enableCors` was never
  called. | How found: planning this feature. | Fix: CORS from `CORS_ORIGINS` in `configureApp` (GET / POST, `Idempotency-Key` allowed, ids
  and the replay flag exposed); e2e tests first.

**Rejected or changed proposals:**

- Proposal (review NIT 5): run nginx unprivileged on 8080 and build the `web` image in CI. | Decision: keep as is. | Reason: engineer — low
  real risk for a local, static, profile-gated demo page.

**Verification performed:** `api/`: lint, typecheck, Prettier, unit (379), integration (252), build; `web/`: install `--immutable`, lint,
typecheck, Vitest (10), build; browser check with Playwright on a fresh `demo`-profile stack (reference data via CORS, 37 slots, booking
BAY-01 / TECH-01, `409 VEHICLE_ALREADY_BOOKED`, `400 VALIDATION_ERROR` with the field error), which found the stale slot list (fixed).
Note: `web/src/time.test.ts` and an edit of `time.ts` were added by the engineer during the review.

## 2026-12-22 — Feature `availability-endpoint` (stretch)

**Tool / mode:** Claude Code (VS Code), `/feature load` → `start` → `complete` (no reviewer run).

**Key prompts:**

- "As proposed" for the three spec gaps the AI raised: a service nobody at the dealership is qualified for → `422
  SERVICE_NOT_SUPPORTED_AT_DEALERSHIP` (same rule order as booking); response `{ data: [{ startTime, endTime }], date, timeZone }` without bay /
  technician ids (A-09, advisory list); a closed, past or beyond-horizon date → `200` with empty `data`. Recorded in spec FR-11.

**AI mistakes / changes:**

- What: the plan's "one range query per resource type" became one query of the day's `CONFIRMED` appointments, filtered in memory. | Detected
  by: AI design choice during implementation. | Fix: system-design §3.2 updated to match.
- What: service / repository / controller tests (e2e) were written after the code; the domain unit tests were first and seen failing. |
  Detected by: AI self-check. | Fix: noted; the e2e test books every returned slot to prove consistency with booking.

**Verification performed:** `yarn lint`, `yarn typecheck`, Prettier check, `yarn test` (373), `yarn test:int` (249), `yarn build`; the
docs contract tests passed for the new endpoint unchanged (only the endpoint list / count was updated); `examples.http` 0d on a fresh stack:
37 slots 08:00Z–17:00Z.

## 2026-12-22 — Feature `api-docs-harness`

**Tool / mode:** Claude Code (VS Code), `/feature load` → `start` → `complete` (no reviewer run).

**Key prompts:**

- "As proposed": one Swagger example per error code (generic `detail`, no copied message text); the concurrency script verified manually with
  only `bash -n` in CI; fresh-stack checks on a separate Compose project (ports 3100 / 5433), removed afterwards.
- "Skip the clean-clone README check for now; fix the 404 in this feature" — after the AI reported both.

**AI mistakes:**

- What: the throwaway `.http` runner parsed a comment line as a header and crashed mid-run, after some bookings had been sent. | Detected by:
  the run. | Fix: runner fixed; stack reset (`down -v`) before the full run.
- What: first `configureApp` change typed `use`'s handler via `Parameters<…>[0]`, which is the path of the last overload. | Detected by:
  `yarn typecheck`. | Fix: index 1, with a comment.

**Debugging:**

- Symptom: `GET /metrics` (and any path outside `/api/v1`) returned Express's HTML 404 without `X-Request-Id`. | Root cause:
  `@nestjs/platform-express` mounts Nest's 404 handler under the global prefix only, and pino-http (Nest middleware) does not run for those
  requests. | How found: fresh-stack run of `examples.http`, then the adapter source. | Fix: `configureApp` also mounts Nest's 404 handler at the
  root; the problem filter sets `X-Request-Id` when no middleware did (also covers malformed JSON on any route). Tests first: 3 new e2e cases
  failed, then the header assertion until the filter change.

**Verification performed:** audit of `/docs-json` (gaps: problem examples on all 9 operations, `Idempotency-Key` example, 5 descriptions);
3 contract tests over all operations / schemas; `examples.http` on a fresh stack: 34/34 requests matched, every one now with an `# Expect`
line; `scripts/concurrent-booking.sh`: 1 × `201` + 3 × `409` (exit 0), rerun 4 × `409` (exit 1); `yarn lint`, `yarn typecheck`, Prettier,
`yarn test` (355), `yarn test:int` (234), `yarn build`. Not done: README on a clean clone (`cp .env.example .env` blocked by the `.env`
permission rule; engineer: skip for now — the CI `compose-smoke` job covers the Compose quick start).

## 2026-12-22 — Roadmap order: observability stretch features last

**Key prompts:** "Can metrics and tracing go last, just before release-readiness?" — yes: roadmap now runs `api-docs-harness` (#16) →
`availability-endpoint` (#17) → `demo-web` (#18) → `metrics` (#19) → `tracing` (#20) → `release-readiness` (#21). No AC or ADR decision
changed; the ADR-0005 implementation notes now name the features instead of roadmap numbers, so they do not go stale on reordering.

## 2026-12-22 — Feature `booking-outcome-log` (split from `metrics`)

**Tool / mode:** Claude Code (VS Code), `/feature load metrics` → scope change → load + start in one step → `complete` (no reviewer run).

**Key prompts:**

- "Can this feature be stretch and done last?" — the AI listed what treats metrics as core (AC-24, FR-10, ADR-0005 note, roadmap) and offered A
  (all stretch) or B (split). Decision: B — the per-request `booking.outcome` log is core (new AC-28, roadmap #15); `/metrics`, counters and
  Prometheus are the stretch feature `metrics` (roadmap #17, before `tracing`). Spec, roadmap, ADR-0005 implementation note, system-design,
  README and feature specs updated.
- "Update the docs and do the booking.outcome log now" — the two metrics questions that shape the log were taken as recommended (a replay logs
  `replayed`; every booking response is logged, incl. `400` / `500`) and recorded in AC-28.

**AI mistakes:**

- What: the fallback logger call lost its message (nestjs-pino's `Logger` treats the last argument as the context). | Detected by: the
  malformed-JSON e2e case. | Fix: context passed as a third argument.
- What: relied on pino-http's typing of `req.log` as always present; it is absent when the body parser rejects the request first. | Detected
  by: `yarn lint`. | Fix: a type that admits its absence.
- What: the e2e test was written after the middleware (unit tests were first and seen failing). | Detected by: AI self-check. | Fix: noted.

**Rejected or changed proposals:**

- Proposal: ship `metrics` (prom-client, Prometheus) as roadmap #15. | Decision: split; log now, metrics stretch. | Reason: engineer —
  metrics infrastructure can wait; the log already answers "why was this booking rejected".

**Verification performed:** `yarn lint`, `yarn typecheck`, Prettier check, `yarn test` (353), `yarn test:int` (227), `yarn build`. Not
verified: whether malformed JSON on other routes returns `X-Request-Id` (pino-http runs after the body parser) — open observation.

## 2026-12-22 — Feature `idempotent-booking`

**Tool / mode:** Claude Code (VS Code), `/feature load` (spec questions) → `start` → `review` (reviewer subagent, approve with nits) → fixes →
`complete`.

**Key prompts:**

- "Same body means hashing the body — why compare meaning?" then "No — reordered fields count as a different body": the AI's proposal of a
  semantically normalised hash was rejected; the hash is of the body as received (spec FR-7). Key characters: printable ASCII without spaces;
  a replay logs the appointment id, not the key.
- At load the AI flagged that ADR-0009's advisory locks serialise same-key twins, so the second would fail with `409 VEHICLE_ALREADY_BOOKED`
  before ever reaching ADR-0008's `P2002`; the plan added a key lookup inside the transaction (ADR-0008 implementation note).

**AI mistakes:**

- What: a unit test for "upper-case UUID is a different body" used a UUID without letters. | Detected by: test run. | Fix: UUID with letters.
- What: the plan read the header with `@Headers()` + a pipe; Nest's `@Headers()` takes no pipes. | Detected by: `yarn typecheck`. | Fix: a
  custom `@IdempotencyKey()` param decorator.
- What: the new `P2002` integration test built its expectation before the id it compares was known. | Detected by: test run. | Fix: compare
  after the call (the service was correct).
- What: e2e tests were written after the controller. | Detected by: AI self-check. | Fix: mutation check — without the in-transaction lookup,
  10 concurrent same-key requests give 1 × `201` + 9 × `409 VEHICLE_ALREADY_BOOKED`; code restored.
- What (review NITs, all fixed): an array "repeated header" case Node never produces (→ `a, b` + a real two-line e2e case); no `pattern` on the
  Swagger header; no deterministic integration test of the `P2002` branch; ADR-0008 "canonical" wording. | Detected by: reviewer subagent.

**Rejected or changed proposals:**

- Proposal: canonical hash with semantic normalisation (sorted keys, lower-case UUIDs, `startTime` as an instant). | Decision: hash the body as
  received. | Reason: engineer — an accidental retry resends the identical payload; simpler rule.

**Verification performed:** `yarn lint`, `yarn typecheck`, Prettier check, `yarn test` (338), `yarn test:int` (217), `yarn build`; mutation check
of the in-transaction key lookup; reviewer subagent (4 NITs, fixed).

## 2026-12-22 — Feature `appointment-cancellation`

**Tool / mode:** Claude Code (VS Code), `/feature load` → `start` → `review` (reviewer subagent, approve with nits) → fixes → `complete`.

**Key prompts:**

- "As proposed" for the two spec gaps the AI raised at load: an appointment both cancelled and started gets `409 APPOINTMENT_ALREADY_CANCELLED`
  (the state is final); `POST …/cancel` has no body and ignores any body. Recorded in spec FR-6.
- "I restarted the machine; just test again as usual, change nothing" — after one failed integration run (below).

**AI mistakes:**

- What: the service test was written together with the service and never seen failing; the e2e tests were written after the controller. |
  Detected by: AI self-check. | Fix: a mutation check instead: without `status: 'CONFIRMED'` in the conditional update, 3 e2e tests fail
  (already cancelled, 2 and 10 concurrent cancels); code restored.
- What: system-design §3.2 said the row is re-read only when no row changed (the code also re-reads on success to build the `200`). | Detected by:
  AI self-check against the docs. | Fix: wording updated.
- What: while explaining the failed run, the AI first blamed parallel test containers, but `test:int` runs with `--runInBand` (one container at a
  time). | Detected by: AI, reading the script. | Fix: corrected before any change was made.
- What (review NITs, both fixed): system-design module row still routed cancel through `BookingService`; `examples.http` 6f had no `# Expect`
  line. | Detected by: reviewer subagent. | Fix: as proposed.

**Debugging:**

- Symptom: during `/feature complete`, one `yarn test:int` run failed: `concurrency.int-spec.ts` (from `booking-concurrency`), 3 of 3 tests, file
  time 120.7 s (normal full suite ≈ 45 s). Re-runs: the file alone passed, then 4 full runs passed. | Root cause: not confirmed (the detailed
  failure output was not kept); the timing matches the 120 s `beforeAll` timeout (container start + migrate + app init), so a slow Docker start is
  the likely cause. | How found: comparing file times across runs. | Fix: none in code (engineer: restart the machine); the next full run passed
  (197, 46 s). If it recurs: keep the full log; a hook timeout points to the environment, an assertion diff to the lock logic.

**Verification performed:** `yarn lint`, `yarn typecheck`, Prettier check, `yarn test` (311), `yarn test:int` (197, six full runs in total, one
failure as above), `yarn build`; mutation check of the conditional update; reviewer subagent (2 NITs, fixed).

## 2026-12-22 — Feature `appointment-queries`

**Tool / mode:** Claude Code (VS Code), `/feature load` (spec questions, scope change) → `start` → `test` → `complete`.

**Key prompts:**

- "What do from and to mean?" / "Where does the end time come from?" / "Who queries this — the customer or the dealership?" — the AI explained the
  half-open window, `end = start + durationMinutes` (A-06, A-10) and the users (service advisor by id, service manager by list; spec §2, A-01).
- "The list should only consider the start inside [from, to), not the end; and allow querying by service type, bay, customer, technician, vehicle
  so the service manager can query freely." — changed FR-5 / AC-19 (start-only window, five extra AND filters); unknown dealership → `404`,
  unmatched filter → empty list, tie-break by id; recorded in the spec, the feature spec and system-design §3.2.

**AI mistakes:**

- What: the e2e and docs-e2e tests were written after the controller, so they were never seen failing (unit tests were written first and seen
  failing). | Detected by: AI self-check. | Fix: noted; the e2e tests assert exact rows, order and fields.
- What: first draft of the e2e filter assertion was a nested ternary that could pass for a wrong order. | Detected by: AI self-check before
  running. | Fix: an `ordered()` helper derives the FR-5 order (start, then id) from the fixture.

**Debugging:**

- Symptom: an offset like `+01:00` in `from` / `to` gives `400`. | Root cause: in a query string a raw `+` is decoded as a space. | How found:
  writing the ADR-0007 offset e2e test. | Fix: documented in Swagger and `examples.http` (encode as `%2B`); e2e cases for both forms.

**Rejected or changed proposals:**

- Proposal: list appointments overlapping `[from, to)` with `status` as the only filter (original AC-19), plus a `startAt > from − 24 h` bound for
  the index. | Decision: start-only window and five extra filters; the extra bound dropped as unnecessary. | Reason: engineer — the service
  manager's view is "appointments starting in the window", queried freely.

**Verification performed:** `yarn lint`, `yarn typecheck`, Prettier check, `yarn test` (304), `yarn test:int` (184), `yarn build`; unit and
integration coverage of the new code (controller and service 100 % lines, repository 95 %: two lines guarded by DB CHECK constraints).

## 2026-12-22 — Feature `booking-concurrency`

**Tool / mode:** Claude Code (VS Code), `/feature load` → `start` → `test` → `review` (reviewer subagent, approve with nits) → fixes → second
`review` (approve with nits) → `complete`.

**Key prompts:**

- "Are 10 requests on different tables / endpoints also counted as concurrent?" — the AI clarified that AC-11 means N bookings for the same slot
  racing for the same bay / technician; the test fires 20 parallel `POST /api/v1/appointments` through the full HTTP stack, 10 rounds per scenario.
- "Choose C — this system does not need that much concurrency; booking one at a time is fine." — picked the per-dealership advisory lock over the
  AI's recommended row locks (ADR-0009).
- "All as proposed" (first review) — `lock_timeout` 4 s with `55P03` → `409 CONCURRENT_BOOKING_CONFLICT`, separate lock key spaces, doc fixes.

**AI mistakes:**

- What: a Python edit re-opened the test file for writing before reading it and emptied it. | Detected by: AI (0-line file). | Fix: file rewritten
  from the conversation.
- What: the "at least one retry happened" assertion lost its premise once bookings were serialised (0 retries). | Detected by: test run after the
  fix. | Fix: replaced by the equally strict "no retry at all" (`conflictLogs` empty), which proves the locks serialise the bookings.
- What: the vehicle lock had no test. | Detected by: AI self-check in `/feature test`. | Fix: `A-18 one vehicle booked at two dealerships at once`.
- What (first review NITs, all fixed): unbounded server-side lock wait; dealership and vehicle keys in one key space; system-design limits row,
  sequence diagram and "no distributed locks" wording; stale repository comment; AI-log formatting. | Detected by: reviewer subagent. | Fix: as
  listed above, plus spec FR-3, ADR-0009 and a real-PostgreSQL lock-timeout test.
- What (second review NITs): ADR-0009 still said "two parameterised statements" (fixed: three); the working-file plan still named
  `hashtextextended` (left, file reset at complete); `lock_timeout` bounds each lock wait, so two near-4 s waits in one attempt could exceed Prisma's
  default 5 s transaction timeout and return `500` (left as a known edge case by the engineer: the second wait is normally milliseconds, because the
  holder of the vehicle lock already holds its own dealership lock). | Detected by: reviewer subagent. | Fix: as noted.

**Debugging:**

- Symptom: with the defaults (pg pool 10, Prisma `maxWait` 2 s / `timeout` 5 s) most runs passed (1 bay: ~23 real `23P01` retries per 10 rounds,
  2 bays: ~38), but about 1 run in 4 failed with `500`s; in one run only 1 of 2 slots was booked. | Root cause: concurrent inserts conflicting on
  the **same** exclusion constraint wait on each other's uncommitted rows and **deadlock** (Prisma `P2034`, PG `40P01`); detection takes
  `deadlock_timeout` (1 s), connections stay held, and the rest cascades into pool / transaction timeouts (`timeout exceeded when trying to connect`,
  `P2028`, expired transaction); a deadlock is not mapped by `mapPrismaError`, so it surfaced as `500`. | How found: the problem+json filter's error
  logs captured by the AC-11 test. | Fix: transaction-scoped advisory locks per dealership, then per vehicle (ADR-0009, amends ADR-0003); afterwards
  20/20 runs pass with no `500` and no retries.

**Rejected or changed proposals:**

- Proposal: row locks `SELECT … FOR UPDATE` in a fixed order (A, AI's recommendation). | Decision: per-dealership advisory lock (C) plus a vehicle
  lock the AI added because A-18 crosses dealerships. | Reason: booking volume per dealership is low; serial booking is simpler.
- Proposal: retry deadlocks (B). | Decision: rejected. | Reason: treats the symptom only.

**Verification performed:** `yarn lint`, `yarn typecheck`, Prettier check, `yarn test` (269), `yarn test:int` (153), `yarn build`; concurrency file
run 20/20, then 10/10 and 5/5 times after later changes; reviewer subagent twice (7 + 3 NITs).

## 2026-12-22 — Feature `booking-endpoint`

**Tool / mode:** Claude Code (VS Code), `/feature load` → `start` → `review` (reviewer subagent, changes requested) → fixes → `test` → `complete`.

**Key prompts:**

- "Install Swagger now — every endpoint must ship with its Swagger docs" — rejected the AI's proposal to defer Swagger to `api-docs-harness`;
  `@nestjs/swagger` 12.1.3 set up at `/docs` / `/docs-json`, existing endpoints back-filled, rule added to `context/coding-standards.md`.
- "startTime is the slot the customer picks — can we allow minutes only, seconds and ms must be 0?" — the AI showed that A-13 already rejects
  non-zero seconds / ms (`422 START_TIME_NOT_ALIGNED`) and offered A (keep), B (`HH:mm` only) and C (zeros only → `400`). Decision: A (matches AC-13,
  accepts `Date#toISOString()` output).
- Accepted: response shape (flat ids, nested bay / technician, ISO `Z`, `timeZone`, `cancelledAt: null`), e2e on the booking fixtures, `@IsUUID('all')`,
  `Idempotency-Key` ignored until `idempotent-booking`.

**AI mistakes:**

- What: `startTime` validated with `@IsISO8601` + an offset regex; strings like `09:30.5Z` or `2027-W53-1T09:00Z` passed it, then failed Luxon in an
  untested controller-side 400 that dropped the other field errors (AC-14); non-RFC 3339 forms (basic format, week dates, `.0004`) were accepted. |
  Detected by: reviewer subagent (MAJOR). | Fix: `@IsOffsetDateTime` in the DTO (RFC 3339 shape, field ranges, Luxon `isValid`, real offsets); the
  controller only converts; 17 new DTO cases and a combined-errors e2e case.
- What: the first validator draft still accepted `24:00` and `+02:60` (Luxon rolls them over). | Detected by: DTO unit tests. | Fix: explicit ranges.
- What: `AssertSameKeys` first written as an unresolvable generic alias, then required optional keys. | Detected by: `yarn typecheck`. | Fix:
  constraint-based extra-key check.
- What: unreachable default values in the range check. | Detected by: coverage report in `/feature test`. | Fix: removed; minute-60 case added.
- What: `delete body[field]` in a test. | Detected by: `yarn lint`. | Fix: build the body without the field.
- What: e2e and mapper tests written after the code. | Detected by: AI self-check. | Fix: noted.
- What (review NITs, all fixed): `500` undocumented; `Doc` suffix in public schema names; doc classes could keep stale keys; malformed-JSON test did not
  assert problem+json; vacuous AC-07 row check; feature spec file name. | Detected by: reviewer subagent. | Fix: as proposed.

**Rejected or changed proposals:**

- Proposal: defer all Swagger work to `api-docs-harness`. | Decision: rejected. | Reason: the contract should be complete when each endpoint ships.

**Verification performed:** `yarn lint`, `yarn typecheck`, Prettier check, `yarn test` (265), `yarn test:int` (149), `yarn build`; every
`examples.http` booking scenario run on a fresh Compose stack (separate project, removed afterwards), incl. the new `4h` `START_TIME_TOO_SOON`;
reviewer subagent (1 MAJOR + 6 NITs, all fixed); class-validator, Luxon edge cases and @nestjs/swagger setup checked against their docs.

## 2026-12-22 — Feature `booking-allocation`

**Tool / mode:** Claude Code (VS Code), `/feature load` → `start` → `test` → `review` (reviewer subagent) → `complete`.

**Key prompts:**

- "Why can steps 1–4 (references, ownership, time rules, qualification) be outside the transaction but not 5–7?" — the AI explained that
  only steps 7–9 read data concurrent bookings change (`appointment`); under `READ COMMITTED` the transaction locks nothing and the exclusion
  constraints are the guard (ADR-0003). Decision: steps 3–6 once, outside; steps 7–9 + insert per attempt, inside.
- "Isn't taking only the first row cheaper? On error just query again" — led to `LIMIT 1` selection, with the conflicting resource derived by
  comparing the next attempt's first free bay / technician with the previous choice.
- Accepted: deterministic retry test (a Jest spy commits a conflicting row before the real insert), `toLocalTime` moved to `src/common/time/`,
  service result = appointment + bay / technician + dealership time zone.

**AI mistakes:**

- What: the booking command was spread into the insert, so `startTime` reached `appointment.create`. | Detected by: integration test
  (`PrismaClientValidationError`; the fake-repository unit test could not see it). | Fix: columns listed one by one; ids passed explicitly.
- What: service logs did not reach pino in the integration test (a bare `TestingModule` keeps Nest's console logger). | Detected by: integration
  test. | Fix: `moduleRef.useLogger(Logger)` as `configureApp` does.
- What: test expected pino `level: 'warn'`; pino writes `40`. | Detected by: integration test. | Fix: expectation corrected.
- What: `conflict-resource` written without a failing test first. | Detected by: AI self-check. | Fix: noted.
- What (review NITs, all fixed): ids still spread into the insert; "one snapshot" comment wrong under `READ COMMITTED` and the final
  re-evaluation needlessly in a transaction; insert re-read bay / technician via `include`; AC-07 proved only technician scope with a bare `409`;
  a defensive test labelled AC-01; `undefined` vs `null` from `findDealership`. | Detected by: reviewer subagent. | Fix: as proposed.
- What: the reviewer subagent wrote its memory under `api/.claude/agent-memory/`. | Detected by: AI reading the report. | Fix: merged into
  the repo-root `.claude/agent-memory/reviewer/`.

**Rejected or changed proposals:**

- Proposal: load all free bays / technicians to know which one a concurrent booking took. | Decision: `LIMIT 1` + compare with the previous
  choice. | Reason: cheaper and enough; only a rare log imprecision if a lower-`code` resource is freed at the same moment.

**Verification performed:** `yarn lint`, `yarn typecheck`, Prettier check, `yarn test` (218), `yarn test:int` (109, incl. 35 booking tests on
PostgreSQL 17 with a real `23P01` retry), `yarn build`; coverage of the booking service 100 % lines / 94 % branches (unit + integration);
reviewer subagent: approved with 6 NITs (fixed); nestjs-pino structured logging checked in its docs.

## 2026-12-22 — Feature `scheduling-rules`

**Tool / mode:** Claude Code (VS Code), `/feature load` → `start` → `test` → `review` (reviewer subagent) → `complete`.

**Key prompts:**

- "Do we allow booking right before the slot? The workshop needs time to prepare — e.g. a 08:15 slot must be booked by
  07:45" — led to a new minimum lead time rule: `start ≥ now + BOOKING_MIN_LEAD_MINUTES` (default 30, 0 disables),
  new code `START_TIME_TOO_SOON` (`422`) checked right after `START_TIME_IN_PAST` (spec A-15, A-20, FR-2, AC-13).
- Decisions on open questions: horizon = absolute 90 × 24 h (not calendar days in the dealership zone); one error class
  per code.
- "Explain the feature and its rules" — the AI wrote a rule-by-rule explanation.
- "Test other lead times (60 min, 24 h) and other granularities (10, 30 min)" — boundary tests added for each value.

**AI mistakes:**

- What: the load plan kept the spec's "start > now" without questioning it, so a slot could be booked 1 ms before it
  starts. | Detected by: engineer. | Fix: lead time rule above.
- What: a malformed `HH:mm` passed `NaN` to Luxon `DateTime.fromObject`, which throws its own `InvalidArgumentError`
  instead of returning an invalid DateTime. | Detected by: unit test (expected `RangeError`). | Fix: validate `HH:mm`
  before calling Luxon.
- What: `if (!value.isValid)` does not narrow `DateTime<boolean>` to `DateTime<true>` in @types/luxon. | Detected by:
  `yarn typecheck`. | Fix: small `isValidDateTime` type guard.
- What: `invalidExplanation ?? 'unknown reason'` left a branch no input can reach. | Detected by: coverage report (100 %
  branch goal). | Fix: use `invalidReason`.
- What: Zod's deprecated `refine(..., { message })`. | Detected by: `yarn lint` (`no-deprecated`). | Fix: Zod 4
  `{ error }`.
- What (review NITs, all fixed): spec A-20 did not say lead time 0 disables the rule; a granularity not dividing 60
  (e.g. 45) would give odd minute-of-day slots; `weekday: number` instead of an ISO weekday type. | Detected by: reviewer
  subagent. | Fix: A-20 wording; env schema accepts only divisors of 60; `IsoWeekday` union.

**Rejected or changed proposals:**

- Proposal: fold "too close to now" into `START_TIME_IN_PAST`. | Decision: separate `START_TIME_TOO_SOON`. | Reason: a
  client would otherwise report "time has passed" for a future slot.

**Verification performed:** `yarn lint`, `yarn typecheck`, Prettier check, `yarn test` (188), `yarn test:int` (74),
`yarn build`; 100 % statement / branch coverage of `modules/appointments/domain/`; reviewer subagent: approved with 3 NITs
(fixed); Luxon DST-gap / ambiguous-time behaviour checked in the Luxon 3.7.2 docs.

## 2026-12-22 — Feature `reference-data-api`

**Tool / mode:** Claude Code (VS Code), `/feature load` → `start` → manual-test instructions → `complete` (no `/feature review` run).

**Key prompts:**

- Decisions on the AI's open questions: list responses wrapped in `{ "data": [...] }` as the convention for every list
  endpoint (incl. `GET /appointments`), no customer email (no authentication, A-02), ordering by name / code / VIN /
  weekday, opening hours as ISO weekday + local `HH:mm` — recorded in `docs/spec.md` (§5 intro, FR-8).
- "I want to test manually, give me the steps" — the AI wrote Compose and local-dev run instructions with `curl` checks.

**AI mistakes:**

- What: response DTOs written as classes, built from object literals. | Detected by: `yarn lint`
  (`no-unsafe-class-instance-assignment`); coding standards ask for interfaces. | Fix: interfaces; `api-docs-harness`
  decides whether Swagger needs classes.
- What: e2e test expected C2's vehicles in id order, but the agreed rule is VIN order. | Detected by: failing e2e test. |
  Fix: expectation corrected (code was right).
- What: ordering implemented twice (SQL `ORDER BY` and a JS sort), risking different collations. | Detected by: AI while
  fixing the test. | Fix: ordering only in the repository.
- What: a scripted edit to a unit test silently missed after Prettier had re-wrapped the lines. | Detected by: failing
  unit test. | Fix: edited from the current file content.

**Rejected or changed proposals:**

- Proposal: bare JSON arrays for list endpoints. | Decision: `{ "data": [...] }` envelope. | Reason: engineer's choice —
  room for pagination, one convention for all lists.

**Verification performed:** 8 unit tests (mapper, envelope) and 10 e2e tests on a seeded PostgreSQL 17 (data and order
of all three endpoints, every `examples.http` id returned, no email, `{ data }` envelope, `X-Request-Id`, write methods
→ `404 ROUTE_NOT_FOUND`); `yarn lint`, `yarn typecheck`, Prettier, `yarn test` (85), `yarn test:int` (74), `yarn build`.
Manual-test steps provided to the engineer; their outcome was not reported back to the AI.

## 2026-12-22 — Feature `seed-data`

**Tool / mode:** Claude Code (VS Code), `/feature load` → `start` → `complete` (no `/feature review` run).

**Key prompts:**

- "Is the seed the initial data for the database?" — clarified that it is the only way reference data enters the
  system (no CRUD endpoints, spec A-04 / A-05) and that its fixed ids drive the `examples.http` scenarios.
- Decisions: `tsx` as seed runner; the seed runs on every `docker compose up`, upserts reference data and never touches
  appointments (fresh demo = `docker compose down -v`); rows dropped from the seed are left in place.
- "Do you have test scenarios for this seed data? I want it more diverse." — the AI listed the existing tests and
  proposed additive, separate data (DST time zone, irregular opening hours, odd durations, edge technicians / customers,
  ~20 vehicles for concurrency demos); **not yet decided** — the feature was completed with the current scenario.

**AI mistakes / verification-driven changes:**

- Claim checked before installing a dependency: Node 24 type stripping cannot load the generated Prisma client
  (`ERR_MODULE_NOT_FOUND …/enums.js`), so `tsx` is needed.
- The Compose `migrate` stage needed the generated client and `tsx` on `PATH` for `prisma db seed`. | Fix: `prisma generate`
  at build time, `PATH` set, `prisma migrate deploy && prisma db seed`.
- Prisma's update banner in the migrate log suggested `npm i @prisma/client@latest` (npm `latest` is an 8.0 RC). |
  Detected by: Compose log. | Fix: `PRISMA_HIDE_UPDATE_MESSAGE=1`.

**Verification performed:** 10 seed integration tests (counts, idempotency by full snapshot, every UUID in
`examples.http` exists, appointments untouched, scenario facts for AC-05/06/08/11/12/16); `yarn db:deploy` + `yarn db:seed`
twice on a temp Postgres; Compose from a working-tree copy (migrate + seed → api healthy; rebuild / restart keeps an
existing appointment, no duplicate reference rows); `yarn lint`, `yarn typecheck`, Prettier, `yarn test` (77),
`yarn test:int` (64), `yarn build`.

## 2026-12-22 — Feature `constraint-error-mapping` (spike)

**Tool / mode:** Claude Code (VS Code), `/feature load` → `start` (spike first) → `review` (`reviewer` subagent) → `complete`.

**Key prompts:**

- "Explain the trade-offs of the two result shapes" and "In which use case does a `P2003` happen?" — before deciding on a
  neutral `ConstraintViolation` and leaving FK violations unmapped.
- "What is a spike? Isn't `mapPrismaError` just mapping a DB error to a client error?" — clarified that the mapper only
  says *what* the database rejected; the use case decides the response (retry, replay with `201`, or a `409`).
- "Relying on regex for diagnosis isn't great — is there another way? Can we just read `originalMessage` when
  diagnosing?" and "Why is the new proposal better? Compare." — led to the final design.

**AI mistakes / wrong assumptions:**

- What: the plan (and ADR-0002) assumed the exclusion constraint name could be read from the error; the spike showed
  Prisma 7.10.1 + adapter-pg exposes it only inside the message text, also via `$executeRaw` (`P2039` / `P2010`, structured
  `cause.code = '23P01'`). | Detected by: spike against PostgreSQL 17. | Fix: structured detection only; ADR-0002 / ADR-0003
  implementation notes; `$executeRaw` fallback not adopted.
- What: unnecessary type assertion in `mapPrismaError`. | Detected by: `yarn lint`. | Fix: removed.

**Rejected or changed proposals:**

- Proposal: `mapPrismaError()` throws domain errors. | Decision: neutral `ConstraintViolation`. | Reason: a bay /
  technician conflict means "retry" before FR-3 picks the `409` code; an idempotency `P2002` means "replay with 201"
  (ADR-0008); keeps booking codes out of the Prisma layer.
- Proposal (AI, after the spike): parse the constraint name from the message with a regex, `unknown` on no match. |
  Decision: `{ kind: 'overlap', dbMessage }` from structured fields; the message is logged for humans, never parsed; the
  resource for metrics is derived by `booking-allocation` from the re-selection (requirement added to its spec). |
  Reason: no code depends on human-readable, localisable text; same diagnostic value. Also rejected: overlap-only
  without diagnostics; direct `pg` insert (breaks FR-3's single Prisma transaction).
- `P2003` stays unmapped (→ 500): no use case can trigger it today, so it signals a bug.

**Verification performed:** spike dumped real error shapes; 15 unit tests (incl. a German message to prove language
independence) and 9 integration tests on PostgreSQL 17 pin codes and fields (`P2039`, `P2010`, `P2002`, `P2003`), so a
Prisma upgrade that changes them fails; rollback after a violation verified; `reviewer` APPROVED (0 BLOCKER / 0 MAJOR,
5 NITs fixed: stale pre-spike text, ADR wording, codes pinned, doc comment on unmapped `P2002`); `yarn lint`,
`yarn typecheck`, Prettier, `yarn test` (77), `yarn test:int` (54), `yarn build`.

## 2026-12-22 — Feature `database-schema`

**Tool / mode:** Claude Code (VS Code), `/feature load` → `start` → `review` (`reviewer` subagent) → `complete`.

**Key prompts:**

- Decisions on the AI's open questions: `appointment.status` as `text` + `CHECK` (not a Prisma enum), `503
  DATABASE_UNAVAILABLE` for readiness, Prisma 7.10.1 stable (npm's `latest` tag pointed at an 8.0 release candidate).
- "Why do we need a shadow database? Explain drift and how to solve it." — led to replacing the AI's
  `SHADOW_DATABASE_URL` + Compose init script with a drift check that runs as a Testcontainers integration test.
- Review follow-up: the engineer chose a server-side bound for the readiness ping and asked for stale commands to be
  removed from ADR-0002 rather than annotated.

**AI mistakes:**

- What: Jest could not load the generated Prisma client (`./internal/class.js`). | Detected by: `yarn test`. | Fix:
  `moduleNameMapper` strips `.js` from relative imports.
- What: readiness ping kept running on the server after the client-side timeout. | Detected by: `reviewer`. | Fix: ping in
  a transaction with transaction-local `statement_timeout`; e2e test proves it does not leak to pooled connections.
- What: `isReachable` could reject when `$transaction` threw synchronously. | Detected by: unit test. | Fix: try / catch
  inside an async ping.
- What: `@types/pg` loosened to `^8` as a side effect of moving `pg`; "accepts" constraint tests had no assertion;
  ADR-0002 still quoted removed Prisma flags; `src/generated` in the Docker build context. | Detected by: `reviewer`. |
  Fix: all corrected.

**Debugging:**

- Symptom: Compose `migrate` exited 1, "Can't write to /app/node_modules/@prisma/engines". | Root cause: the Prisma CLI
  downloads its native schema engine (linux-musl) on first use, not at `yarn install`; `node_modules` is root-owned and
  the container runs as `node`. OpenSSL was present, so no `apk add` was needed. | How found: ran the container once as
  root and listed `@prisma/engines`. | Fix: `prisma version` in the `migrate` build stage fetches the engine.

**Rejected or changed proposals:**

- Proposal: Prisma enum for `status`. | Decision: `text` + `CHECK`. | Reason: engineer's choice, matches the ERD.
- Proposal: `SHADOW_DATABASE_URL` + init script. | Decision: Testcontainers drift test. | Reason: no new variable,
  Compose change or CI step; runs in `yarn test:int`.

**Existing test changed:** the http-foundation stub test `AC-25 GET /health/ready returns 200 (stub …)` was removed;
real readiness behaviour (200 / 503 / live while DB down) is covered in `api/test/health.e2e.int-spec.ts`. Confirmed
justified by `reviewer`.

**Verification performed:** constraint tests on PostgreSQL 17 (AC-04, AC-07, AC-10, AC-11 DB part, checks, uniques);
drift test proven to fail on an un-migrated schema change; Compose run (migrate exit 0 → api healthy; Postgres stopped →
ready 503 in 0.33 s, live 200; restart → 200); `reviewer` APPROVED (0 BLOCKER / 0 MAJOR, 5 NITs fixed); `yarn lint`,
`yarn typecheck`, Prettier, `yarn test` (62), `yarn test:int` (45), `yarn build`, `docker build` (runtime + migrate).
New CI steps and the `migrate` service have not run on GitHub yet.

## 2026-12-22 — Feature `containerization`

**Tool / mode:** Claude Code (VS Code), `/feature load` → `start` → `complete`.

**Key prompts:**

- Decisions on the AI's open questions: base image `node:24-alpine` ("install missing packages later"), CI `compose-smoke`
  job, `postgres` port published, `api/.dockerignore` (feature spec path corrected).
- "Stop logging `/health/*`" — after the AI pointed out the Docker healthcheck wrote a log line every 10 s.

**AI mistakes:**

- What: plan expected exit code 0 on `docker compose stop api`; actual 143. | Detected by: manual Compose run. | Fix: none
  needed — Nest's shutdown hooks close the app, then re-raise SIGTERM (graceful; 137 would be a forced kill); plan corrected.
- What: test fakes cast to `IncomingMessage` / `ServerResponse`. | Detected by: `yarn lint`
  (`no-unsafe-class-instance-assignment`). | Fix: `requestLogLevel` takes `Pick<…, 'url'>` / `Pick<…, 'statusCode'>`.

**Rejected or changed proposals:**

- Proposal: `node:24-bookworm-slim` (glibc / OpenSSL for Prisma). | Decision: `node:24-alpine`. | Reason: engineer's
  choice, smaller image; Alpine packages (e.g. `openssl`) added when a feature needs them.
- Proposal (AI, own design choice): silence health logs with pino-http `autoLogging.ignore`. | Decision: `customLogLevel`.
  | Reason: `ignore` is decided at request start and would also hide a failing readiness probe (`503`); `customLogLevel`
  runs at response finish, so only successful probes are silenced.

**Verification performed:** clean clone → `cp .env.example .env && docker compose up --build -d --wait` → both services
healthy; `/health/live`, `/health/ready` `200` with `X-Request-Id` (inbound value echoed); unknown route `404
ROUTE_NOT_FOUND`; JSON logs with `requestId`; container user `node`; image 207 MB without dev dependencies; graceful stop
(143). `yarn lint`, `yarn typecheck`, Prettier, `yarn test` (57), `yarn test:int` (18), `yarn build`, `docker build`.
`compose-smoke` CI job not yet run on GitHub (first run on this push).

## 2026-12-22 — Feature `http-foundation`

**Tool / mode:** Claude Code (VS Code), `/feature load` → `start` → `complete`; `refactor-scanner` subagent on `api/src/common`.

**Key prompts:**

- Spec gaps settled before coding: valid inbound `X-Request-Id` (1–128 chars of `[A-Za-z0-9._-]`), `404 ROUTE_NOT_FOUND`,
  problem `type: about:blank`, `/api/v1` prefix in this feature — recorded in `docs/spec.md` (AC-23, FR-9).
- "Do we use OpenTelemetry? Is pino redundant with it? Other logging choices?" — asked before approving the dependencies.

**AI mistakes:**

- What: error filter typed with `express` `Request` / `Response`, but `@types/express` is not installed. | Detected by:
  `yarn typecheck` / `yarn build` (TS7016). | Fix: `node:http` `IncomingMessage` / `ServerResponse`, no new dependency.
- What: unit test passed `Logger.prototype.error` to `expect` (`unbound-method`). | Detected by: `yarn lint`. | Fix: spy kept
  in a variable.

**Debugging:**

- Symptom: `yarn lint` rejected `NestFactory.create(…, { bufferLogs: true })`. | Root cause: typescript-eslint
  `no-unsafe-class-instance-assignment` — Nest types its options as a class. | How found: lint output. | Fix: one justified
  inline disable in `main.ts`; the e2e app does not need `bufferLogs`.

**Rejected or changed proposals:**

- Proposal: `nestjs-pino` for logs. | Decision: kept after the engineer questioned it. | Reason: OpenTelemetry is tracing
  only (stretch #17) and later adds `traceId` to pino lines; Nest `ConsoleLogger` / winston lack automatic per-request
  binding; changing it would need an ADR superseding ADR-0005.
- Proposal (`refactor-scanner`): extract `requestIdFromHeaders` and a shared UUID test regex. | Decision: not done. |
  Reason: 1-line / 2-use similarities; revisit at a third use.

**Open item:** framework 4xx errors other than 400 / 404 (e.g. `413`) keep their status with code `VALIDATION_ERROR` and a
fixed `detail`; not yet confirmed by the engineer or recorded in the spec.

**Verification performed:** `yarn lint`, `yarn typecheck`, Prettier check, `yarn test` (50), `yarn test:int` (17, incl.
16 e2e for AC-14 / AC-23 / AC-25 / FR-9 / FR-10), `yarn build`; nestjs-pino and pino-http options checked in their docs;
peer ranges checked against NestJS 12.

## 2026-12-22 — Feature `api-scaffold`

**Tool / mode:** Claude Code (VS Code), `/feature load` → `start` → `test` → `complete`.

**Key prompts:** "Use Zod for env validation, as in the NestJS configuration docs" (overriding the AI's class-validator
proposal).

**AI mistakes:**

- What: dependencies first installed with a global Yarn 1 binary instead of the Corepack-pinned Yarn 4. | Detected by:
  checking the Yarn version / lockfile during setup. | Fix: run through Corepack (`packageManager: yarn@4.19.0`), Yarn 4
  `yarn.lock` committed.
- What: env test helper reported list-item errors as `CORS_ORIGINS.1`, so the "error lists every failing key" assertion
  did not match the top-level key. | Detected by: failing unit test. | Fix: helper maps an issue path to its top-level key.
- What: custom `validate` function (`validate-env.ts`) planned, although `@nestjs/config` accepts the Zod schema directly.
  | Detected by: reading the NestJS configuration docs during implementation. | Fix: `validationSchema: envSchema`;
  `validate-env.ts` dropped, tests moved to `env.schema.spec.ts`.

**Debugging:**

- Symptom: Jest could not load NestJS 12 packages. | Root cause: NestJS 12 ships ESM-only. | How found: Jest error
  output. | Fix: `test` / `test:int` scripts set `NODE_OPTIONS=--experimental-vm-modules`; CLAUDE.md says to run single
  files via `yarn test <file>`, not bare `yarn jest`.

**Rejected or changed proposals:**

- Proposal: class-validator for env validation (reuse an existing dependency). | Decision: Zod. | Reason: user's choice
  per the NestJS configuration docs; inferred `Env` type without decorator classes.

**Verification performed:** `yarn lint`, `yarn typecheck`, `yarn test --coverage` (28 tests, 100 % lines),
`yarn test:int` (Testcontainers PostgreSQL 17 smoke test), `yarn build`; CLAUDE.md, README and project-overview checked
against the scripts.

## 2026-12-21 — Package manager: npm → Yarn 4

**Tool / mode:** Claude Code (VS Code), repo-wide review-and-replace.

**Key prompts:** "Use yarn as the package manager; review and fix everything."

**Rejected or changed proposals:**

- Proposal (bootstrap): npm. | Decision: **Yarn 4 via Corepack**, `nodeLinker: node-modules`. | Reason: engineering
  lead's choice. Plug'n'Play not used because NestJS CLI, Prisma and Jest expect `node_modules`. Not an ADR decision
  (no ADR covered the package manager); recorded in `context/coding-standards.md` → Package Manager.

**Verification performed:** grep for `npm` / `npx` across docs, `context/`, `.claude/` (incl. permission rules) and
`.gitignore`; only intentional mentions remain (`npm-debug.log*`, the "never npm / npx" rule).

## 2026-12-21 — Design review: concurrency, caching, observability scope

**Tool / mode:** Claude Code (VS Code), question-driven design review before the first feature.

**Key prompts:**

- "Where is concurrency handled in this project, and how?" — made the AI re-walk every write path.
- "Do we need a cache?" and "What does *real-time availability check* actually require?" — checked against the
  original product requirements text instead of the AI's paraphrase.
- "Is Prometheus / Jaeger worth the effort?" — scope versus time trade-off.

**AI mistakes:**

- What: bootstrap design described cancel as read-then-write (load → check status → `UPDATE`), so two concurrent cancels could both return `200` and overwrite `cancelledAt` (violates AC-21). | Detected by: engineer asking where concurrency is handled; AI re-walked every write path. | Fix: single conditional `UPDATE … WHERE status = 'CONFIRMED' AND start_at > now`, concurrent case added to AC-21 / FR-6, system-design §3.2 and §8, `appointment-cancellation` spec.
- What: AI said real-time availability rules out caching in general; on re-reading the requirement, it only rules out
  caching occupancy data (reference data may be cached). | Detected by: engineer asking what the requirement means. |
  Fix: answer corrected; no doc change needed (no cache in this release).

**Rejected or changed proposals:**

- Proposal: application cache (in-memory / Redis). | Decision: not in this release. | Reason: booking must read live
  state in its transaction; PostgreSQL with GiST indexes meets the spec §7 targets; a cache adds invalidation and a
  second source of truth. Revisit only when metrics show read pressure.
- Proposal: tracing as a core feature. | Decision: moved to stretch (roadmap #17); Prometheus and Jaeger containers
  run under the Compose profile `observability`. | Reason: `/metrics`, JSON logs and `requestId` cover AC-23 – AC-25
  for little effort; tracing is the costliest and riskiest observability item. ADR-0005 decision unchanged.
- Proposal: inline the `examples.http` scenarios into system-design §9. | Decision: rejected. | Reason: the `.http`
  file is executable and changes often; the design doc links to it.
- Accepted: AI evidence is logged as it happens (`AI log:` in current-feature Notes, copied by `/feature complete`),
  with a Debugging field, so debugging work is not lost.

**Verification performed:** requirement wording re-read from the source document; concurrency paths checked against
PostgreSQL row-lock and exclusion-constraint semantics; cross-references re-checked after edits.

## 2026-12-21 — Workflow restructure to the devstash feature workflow

**Tool / mode:** Claude Code (VS Code), "map first, stop for approval, then edit" workflow.

**Key prompts:**

- Restructure docs and AI config to match a reference project (devstash): feature skill (`load/start/review/test/explain/complete`), `context/current-feature.md`, one spec per feature; merge duplicates, keep project-only content, list reference-only items as proposals, never change ADR decisions.
- Feature spec format: devstash-style Overview / Requirements (one line + AC id) / Constraints (ADR id + one-line reminder); `docs/spec.md` and `docs/adr/` stay the source of truth.

**AI mistakes:**

- What: first draft of the `metrics` spec tagged the `booking.outcome` log line with AC-23 (AC-23 is correlation ids). | Detected by: self cross-check of AC meaning while writing specs. | Fix: referenced spec §7 Observability instead.

**Rejected or changed proposals:**

- Proposal: keep "present plan → wait for approval" inside `/feature start`. | Decision: rejected. | Reason: `/feature load` writes the plan into `context/current-feature.md`, which the engineer reads before `start`.
- Proposal: rename the main branch to `main`. | Decision: rejected — keep `master`.
- Proposal: move `git push` from deny to ask. | Decision: follow devstash (no explicit rule; `complete` pushes).
- Proposal: keep the Claude `Co-Authored-By` trailer. | Decision: rejected — "Do not add Claude to any commit messages" (devstash).
- Accepted: optional `## Notes` in feature specs; roadmap in `context/project-overview.md`; devstash `ai-interaction` / `coding-standards` rules; skills `cleanup`, `research`; agent `refactor-scanner`; project memory for agents. Dropped: devstash single-file skill variants.

**Verification performed:** every AC / ADR id referenced in `context/` and `.claude/` checked against `docs/spec.md` and `docs/adr/`; all relative links resolved; `/feature` invoked without arguments.

## 2026-12-20 — Bootstrap: requirements analysis and project docs

**Tool / mode:** Claude Code (VS Code), two-step "ask before writing" workflow.

**Key prompts:**

- Role prompt: senior Keyloop engineer with Ownership-domain knowledge; read the *entire* requirements document (system design expectations, implementation scope, expected outputs, quality criteria), not just the core booking requirements.
- Step 1 instruction: list every ambiguity with a proposed assumption + rationale, then **stop and wait** for confirmation.
- Step 2: generate only documentation and configuration (no `api/` / `web/` code), with a fixed file structure, cross-references by AC id / ADR number, one source of truth per fact.

**AI mistakes:** none identified yet — pending engineer review of the generated documents.

**Rejected or changed proposals:**

- Proposal: Drizzle ORM (better pass-through of PostgreSQL error codes for exclusion constraints). | Decision: **Prisma**. | Reason: engineering lead's choice for maturity/tooling. Consequence captured in ADR-0002: constraints added via custom SQL migrations, drift check in CI, spike (feature `constraint-error-mapping`) to verify `23P01` detection before building booking logic.
- Proposal: cancellation and `Idempotency-Key` support as optional extras. | Decision: accepted, both in scope (spec A-17, A-19; ADR-0008).
- Proposal: frontend = Swagger UI + `examples.http`, optional thin React page only after backend phases. | Decision: accepted (ADR-0004).
- Proposal: defaults — 15-min alignment, 0 buffer, 90-day horizon, sample opening hours. | Decision: accepted (spec A-12 – A-15).
- All other assumptions (staff users, no auth, seeded reference data, qualification as technician↔service-type mapping, interchangeable bays, auto-assignment by lowest code, UTC + dealership IANA zone, vehicle cannot be double-booked, DB exclusion constraints for concurrency): accepted as proposed.

**Verification performed:** the engineering lead reviewed the 24-point assumption list item by item before any file was written; documents to be reviewed before first commit.
