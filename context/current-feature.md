# Current Feature: Release Readiness

## Status

In Progress

## Goals

- system-design §6 "How GenAI assisted the design phase" filled from `docs/ai-log.md`: tooling, requirement analysis, design
  exploration, validation of AI output, what the engineer decided vs delegated, lessons (system-design §6)
- README "AI Collaboration Narrative" completed: strategy for guiding the AI, verifying and refining its output (concrete bugs caught),
  ensuring final quality (coverage, known limitations, next steps); the `_To complete_` placeholders gone (README)
- A full-codebase `reviewer` pass; each finding fixed or recorded as an accepted risk (spec §7)
- The measurable non-functional targets of spec §7 checked and reported: `POST /appointments` p95 < 300 ms at 20 concurrent requests, reads
  p95 < 100 ms, ≥ 80 % line coverage on `modules/appointments`, graceful shutdown (spec §7)
- A 5–10 min stakeholder demo outline (context, design and implementation highlights, AI collaboration story 1–2 min, live demo, lessons
  and challenges) and a dry run of its live part (spec §8)
- Clean clone → `docker compose up` → tests pass (spec §8)

## Notes

- **Spec:** `context/features/release-readiness-spec.md`
- **ACs:** none new. Supports all of them; the review and the clean-clone run re-check them. spec §7 (non-functional), §8 (constraints).
- **ADRs:** no ADR changes (spec constraint). Every decision that changed during the project must already have a superseding ADR or an
  implementation note: ADR-0004 (Tailwind), ADR-0005 (four notes), ADR-0008, ADR-0009. The review checks this.
- **Wording:** docs read as a Keyloop project (engineering lead, first release, stakeholder demo), never as an assessment (memory
  `docs-framed-as-keyloop-project`).
- **Findings at load (2026-12-23):**
  - System-design §6 is an empty framework ("to be completed by the engineering team"). README narrative sections 1–3 have bullets plus
    `_To complete_` lines. Both ask for first-person judgement ("what I decided myself", "lessons"), which only the engineer can own.
  - `docs/ai-log.md` has 25 dated entries (843 lines), from bootstrap (2026-12-20) to `tracing`: enough evidence for both texts.
  - Spec §7 states measurable targets (p95 latency, 80 % coverage on `modules/appointments`) that nothing has measured yet. There is no
    coverage script in `api/package.json` (Jest's `collectCoverageFrom` exists) and no load test.
  - The clean-clone check was skipped in `api-docs-harness`: `cp .env.example .env` in a fresh clone was denied by the permission rules,
    and "do not read `.env`" applies.
- **Plan:**
  1. **Evidence pass:** read `docs/ai-log.md` and `context/feature-log.md` in full. Pick concrete examples:
     - ambiguities surfaced at bootstrap and assumptions corrected (ORM choice, npm → Yarn);
     - concurrency design alternatives (ADR-0003 / ADR-0009);
     - bugs caught by tests, by the reviewer or by the engineer, e.g. the case-sensitive path, the Express span, the deprecated packages;
     - proposals the engineer rejected.

     Count them per category (AI mistakes, rejected proposals, reviewer MAJORs).
  2. **system-design §6:** replace the placeholders with short evidence-backed paragraphs that link ai-log entries by date / feature. The
     first-person parts ("decided myself vs delegated", "lessons") are drafted as proposals for the engineer to edit (open question 2).
  3. **README narrative:** complete sections 1–3 in the same way. Section 3 gets final numbers:
     - test counts (api unit / integration, web), coverage, CI jobs;
     - known limitations (accepted risks from the review; out of scope §9);
     - next steps (system-design §11 production notes).
  4. **Non-functional checks (spec §7):**
     - **Coverage:** `yarn test --coverage` plus `yarn test:int --coverage` (or one merged run) over `modules/appointments`. Report the line
       percentage; below 80 % → add tests or report the gap (open question 3).
     - **Latency:** a small, repeatable load check on a fresh Compose stack: 20 concurrent `POST /appointments` (distinct vehicles /
       slots) and reads (`GET /availability`, `GET /appointments`). Report p95 against the targets in README section 3 and the AI log
       (open question 4).
     - **Graceful shutdown:** `docker compose stop api` during an in-flight request; it completes, and logs show Prisma disconnect.
  5. **Full-codebase review:** run the `reviewer` subagent over the whole repo, not a diff: `api/`, `web/`, Compose, CI, docs. It checks the
     spec §7 NFR checklist, ADR consistency and doc / code drift. Fix BLOCKER / MAJOR findings (asking first if a fix is large). Record the
     rest as accepted risks in README section 3 (known limitations) and the AI log.
  6. **Demo outline:** 5–10 min script with timings. Live part:
     - Swagger or `examples.http`: book, 409 conflict, idempotent replay;
     - `scripts/concurrent-booking.sh`: one of four booked;
     - availability on the demo page;
     - a trace in Jaeger and its log line by `requestId`.

     Dry run on a fresh stack following the script; record timings and any snags. Location per open question 1.
  7. **Clean clone:** `git clone` into the scratchpad, `cp .env.example .env`, `docker compose up --build --wait`, then
     `yarn install --immutable`, `yarn test` and `yarn test:int` in `api/`, and the `web/` tests. It needs the engineer's permission for the `.env` copy (open question 5).
  8. **Docs touch-ups** found on the way (e.g. system-design §2 / §5 small drifts, `metrics` NIT 3 already moot). No behaviour changes.
- **Tests:** no new behaviour. Coverage tests only if `modules/appointments` is below 80 %; `scripts/load-check.sh` is approved (decision 4).
- **Order:** evidence pass → coverage + latency + shutdown checks → full review → fixes / accepted risks → §6 + README narrative (with
  final numbers) → demo outline + dry run → clean clone last (on the final commit content).
- **Decisions (engineer, 2026-12-23):**
  1. Demo outline lives outside the repo: `/Users/kienle/Documents/Laptrinh/Personal/demo-outline.md` (not committed).
  2. The AI drafts the first-person texts (§6 "decided vs delegated", "lessons", README narrative) from the AI log; the engineer edits them.
  3. Coverage below 80 % on `modules/appointments` → add tests in this feature; add a `test:cov` script to `api/package.json` (no new
     dependency).
  4. Latency check: add and commit `scripts/load-check.sh` (bash + curl + `xargs -P`, no new dependency): 20 concurrent
     `POST /appointments` plus reads on a fresh Compose stack, p95 against the spec §7 targets (dev laptop), PASS / FAIL.
  5. The AI may run `cp .env.example .env` in the scratchpad clone (it never reads the file).
  6. Latency targets missed at 20 concurrent requests: report only, no code change. README §3 and the AI log record the numbers and
     causes as a known limitation; next steps per system-design §11.1 (replicas, optimise `freeSlots`).
- **Measurements (2026-12-23):**
  - Coverage (`yarn test:cov`, unit + integration merged, 696 tests): `modules/appointments` 99.55 % lines (442/444), 89.8 % branches;
    whole `src/` 98.1 % lines. No extra tests needed (decision 3).
  - Latency (`scripts/load-check.sh`, fresh Compose stack, Docker Desktop 4 CPUs): per request with no concurrency every endpoint is
    fast (reads p95 6–23 ms, a booking ≈ 10 ms). At 20 concurrent requests the targets are not met reliably: `POST` p95 230–574 ms
    (tracing on 274–574, off 229–288), reads p95 87–160 ms (on 133–160, off 87–133). Cause: the API container is CPU-bound (≈ 100 %
    of one core, Postgres ≈ 20 %); `GET /availability` costs ≈ 7 ms CPU per call (`freeSlots` ≈ 3.6 ms on the host: 96 candidates, each
    through `assertBookableTime` with Luxon zone conversions and a thrown `DomainError` for the ≈ 60 outside opening hours), so 20 at
    once queue on the event loop and slow every other read; tracing adds ≈ 30 %; the 20 bookings serialise on one dealership's
    advisory lock (ADR-0009, by design).
  - Graceful shutdown (Compose, `docker compose stop api` during 100 concurrent requests): **defect found** — 2 × `500` "Cannot use a
    pool after calling end on the pool". Nest runs `onModuleDestroy` (where `PrismaService` disconnected) **before** it closes the HTTP
    server, so the pool closed while requests were still accepted. Fixed: disconnect in `onApplicationShutdown` (after the HTTP drain);
    new e2e `test/graceful-shutdown.e2e.int-spec.ts` (failed first: server still listening during the pool drain). Re-run: no `500`, no
    error lines, exit 143.
  - Shutdown time: with Jaeger 0 s, tracing off 1 s, but **tracing on without Jaeger (the default `docker compose up`) 9 s**: the SDK
    flush waits for the OTLP export timeout (10 s default), right at Docker's 10 s grace before `SIGKILL`. Open finding for the review.
- **Full review (reviewer subagent, 2026-12-23): CHANGES REQUESTED** — 1 BLOCKER (fixed: test typing), 4 MAJOR, 7 NIT. Engineer: fix 3, 5,
  6–12 as proposed; **not** fixed: 2 (unbounded OTel flush on shutdown, ≈ 9–10 s without Jaeger — recorded as a known limitation in
  README §3 and the Observability section) and 4 (system-design §10 / §11.2 still say the spec §7 targets are met; README §3 states
  the measured numbers).
  - Done: `coverageThreshold` 80 % lines on `modules/appointments` (3); README status / AC range / feature tags / narrative (5);
    system-design metrics and constraint-name wording (6, 7); `test:cov` and `load-check.sh` in CLAUDE.md and README, jq documented
    (8, 10); CI `bash -n scripts/load-check.sh` (9); ai-log wording (11); the shutdown test asserts the app's pool is closed after
    `app.close()` (12; fails without the fix).
- **Finding 2, revisited (engineer, 2026-12-23): option C** — tracing off by default instead of bounding the flush. `.env.example`
  `OTEL_SDK_DISABLED=true`; Compose passes `OTEL_SDK_DISABLED: ${OTEL_SDK_DISABLED:-true}` (shell wins over `.env`), so tracing is
  turned on with `OTEL_SDK_DISABLED=false docker compose --profile observability up`; CI's compose job does that. README, CLAUDE.md,
  system-design §5, examples.http 7d, `trace-check.sh` and the `TracingShutdown` docstring (no longer claims "never blocks") updated;
  no ADR change (ADR-0005 does not fix the default). Checked on Compose: default → no `traceresponse`, stop 0 s; tracing + Jaeger →
  `trace-check.sh` OK (86 spans), stop 1 s.
- **Demo dry run (2026-12-23, fresh stack, both profiles):** up 38 s; §1 book / §1b replay / §2b `409 NO_BAY_AVAILABLE`,
  `concurrent-booking.sh` 1 of 4 booked, demo page booking, Jaeger attribute search `request.id=demo-req-001` (1 trace, 101 spans), the
  `booking.outcome` log line with the same `traceId`. Snags folded into the outline: first booking cold (325 ms → warm up), the slot
  stays listed while a second bay is free, Jaeger 2 says *Attributes* not *Tags* (README fixed).
- **Clean clone (2026-12-23):** `git clone` + this feature's working-tree changes in the scratchpad, `cp .env.example .env`,
  `docker compose up --build --wait` (30 s, ready 200, `/docs` 200, seeded dealerships), `yarn install --immutable` + `db:generate`,
  unit 421, integration 276 (20 suites), web 10: all pass. `load-check.sh` there: POST p95 252 ms, reads p95 106 ms; stop 9 s.
- **AI log:**
  - Graceful shutdown closed the Prisma pool before draining HTTP (`onModuleDestroy` since `database-schema`; tests and the
    `containerization` check only looked at the exit code) | detected by: the spec §7 shutdown check under load in this feature | fix:
    `onApplicationShutdown` + e2e test (seen failing first).
  - First per-endpoint latency probe used `xargs -I%`, which also replaced the `%` in curl's `-w '%{time_total}'` (every "latency"
    was the sequence number) | detected by: implausible output (30 000 ms on `/health/live`) | fix: another placeholder; the script
    uses `xargs -n 1` (also avoids BSD `xargs -I`'s 255-byte limit on the JSON bodies).
  - The new shutdown e2e test typed the server as supertest's `App` (`.address()`, `.listening` do not exist): typecheck and lint failed,
    while the test passed (ts-jest only transpiles with `isolatedModules`); the AI had run only the test | detected by: reviewer
    subagent (BLOCKER) | fix: `INestApplication<Server>` (node:http); typecheck and lint clean.
