# Current Feature: Demo Web Page (stretch)

## Status

In Progress

## Goals

- A single React + Vite page in `web/` that loads dealerships, service types and customers (with vehicles) from the reference-data endpoints and
  lets the user pick dealership, service type, customer / vehicle and a start time (AC-27, FR-8)
- Submit → `POST /api/v1/appointments`; show the confirmed appointment (bay, technician, start / end in the dealership's local time and UTC), or
  the problem+json `code` and `detail` (and `errors[]` for `400`) (AC-27, FR-9)
- One component test for the success rendering and one for the error rendering (AC-27)
- The API allows the page's origin from `CORS_ORIGINS` (already validated in the env schema, not yet applied) (AC-27, spec §7 Security)
- Compose service `web` under the profile `demo` (decision 3); `docker compose up` without the profile unchanged
- ADR-0004: one page, one form, one result panel; no routing, no state library, no design system

## Notes

**Spec:** `context/features/demo-web-spec.md` (stretch; every non-stretch feature except `release-readiness` is done)

**ACs:** AC-27 (FR-1, FR-8, FR-9 from the client side; FR-11 for the slot picker (decision 4)).

**ADRs:**

- ADR-0004 — optional thin React page, built last, talks to the real API (needs CORS); no routing / state library / design system
- ADR-0007 — the API takes instants with an offset and answers in UTC + `timeZone`; the page converts for display only

**Plan:**

1. API: `app.enableCors({ origin: CORS_ORIGINS, methods: GET/POST, allowedHeaders: Content-Type / Idempotency-Key / X-Request-Id,
   exposedHeaders: Location / X-Request-Id / Idempotent-Replayed })` in `configureApp` (so tests see it); e2e: an allowed origin gets
   `Access-Control-Allow-Origin`, another origin does not; preflight for `POST` with `Content-Type: application/json`
2. `web/` (Vite + React + TypeScript strict, Yarn 4 via Corepack, its own `package.json` / lockfile like `api/`):
   - `src/api.ts` — typed `fetch` wrappers (`VITE_API_URL`, default `http://localhost:3000`); problem+json parsed into a typed error
   - `src/App.tsx` — the form (selects fed by FR-8; vehicles filtered by the chosen customer, A-04), submit, result panel; local-time display via
     `Intl.DateTimeFormat` with the returned `timeZone` (no date library)
   - start time: date → slot from `GET /api/v1/availability`, or an advanced ISO field (decision 4); styling with Tailwind utility classes
3. Tests (Vitest + Testing Library, `fetch` mocked): `AC-27 shows the confirmed appointment after a successful booking`, `AC-27 shows the
   error code and detail of a problem response` (+ `errors[]` fields for a 400)
4. Lint / typecheck / build scripts mirroring `api/` (decision 2); CI job `web` (install, lint, typecheck, test, build)
5. Compose `web` service (decision 3); `.env.example`, README (URL table, how to run), CLAUDE.md Commands
6. Manual check on a fresh stack (ports 3100 / 5433 / 5174 as before): book a slot, see a `409` / `422`, screenshot-free description in the AI
   log

**Tests:** names start with `AC-27`.

**New dependencies (`web/` only):** decision 1

**Order:** 1 → 2 → 3 → 4 → 5 → 6

**Decisions (engineer, 2026-12-22):**

1. Dependencies approved as listed, **plus Tailwind CSS** for the UI (engineer): `tailwindcss` + `@tailwindcss/vite` (v4: the first-party Vite
   plugin and `@import "tailwindcss";` in the CSS, no config file — checked against the Tailwind docs). Tailwind is a utility CSS framework,
   not a component library / design system, so ADR-0004's "no design system" still holds; recorded as an ADR-0004 implementation note.
   Runtime: `react`, `react-dom`; build: `vite`, `@vitejs/plugin-react`, `typescript`, `@types/react`, `@types/react-dom`, `tailwindcss`,
   `@tailwindcss/vite`; tests: `vitest`, `@testing-library/react`, `jsdom`
2. Minimal ESLint flat config in `web/` (`eslint`, `typescript-eslint`, `eslint-plugin-react-hooks`)
3. Compose `web`: multi-stage image (Vite build → `nginx` static) under the profile `demo`, port `5173`, `VITE_API_URL` at build time
4. Start time: pick a date, then a slot from `GET /api/v1/availability`; plus an "advanced" free-text ISO field (with offset) for demoing errors

**Open questions:** none

**AI log:**

- Engineer added Tailwind CSS to the approved dependencies | Decision: Tailwind v4 via `@tailwindcss/vite`; ADR-0004 implementation note
  (a utility CSS framework, not a design system) | Reason: engineer's choice for the UI
- `yarn add typescript` picked 7.1, outside `typescript-eslint`'s supported range (<6.1) | detected by: Yarn peer warning | fix: pinned
  `~6.0.3`, the same as `api/`
- `@testing-library/react` requires `@testing-library/dom` as a peer (not in the approved list) | detected by: Yarn peer warning | fix: added
  as a dev dependency — a required part of the approved library
- CORS was validated in the env schema since `api-scaffold` but never applied | found while planning | `enableCors` in `configureApp`; e2e
  tests first (2 of 3 failed before the change)
- The component tests were written after the page, and the first version forgot `render(<App />)` | detected by: the test run (empty body) |
  fixed; mutation checks: dropping the error `code` from the panel fails 2 tests, dropping the slot refresh fails 1
- Lint: `FormEvent` is deprecated in React 19 typings; `eslint.config.js` outside the project service; test `String(...)` on unknown values |
  detected by: `yarn lint` | fixed
- Browser check (Playwright) on a fresh stack with the `demo` profile: reference data loaded through CORS, 37 slots, a booking showed BAY-01 /
  TECH-01 in London time and UTC, a second click showed `409 VEHICLE_ALREADY_BOOKED`, a manual `2027-01-11T09:00:00` showed
  `400 VALIDATION_ERROR` with the `startTime` field error. Found: the slot list was not refreshed after a booking | fix: re-read slots after
  a booking (+ test); favicon 404 silenced
- A network failure (API down, CORS rejection) or a non-JSON error body during booking is re-thrown from `submit` (unhandled rejection, nothing
  shown), `call()` parses JSON before checking `ok`, and the previous green "Booked" panel stays visible, so a failed booking looks successful |
  detected by: reviewer (MAJOR) | fix: `submit` clears the old result and turns any failure into a problem (`NETWORK_ERROR` for no answer);
  `call()` parses JSON only for JSON content and maps other bodies to `UNEXPECTED_RESPONSE` with the HTTP status; tests first (2 new, both
  failed before the change)
- Review NITs 1, 2, 4 (fixed as proposed): availability errors were swallowed as "No free slot" → shown under
  the slot list (`code: detail`); old slots survived a new dealership / service / date / manual choice → `resetSlots()` in those handlers;
  `time.test.ts` asserted the full `Intl` string (ICU-dependent) → asserts stable parts only. Tests first for 1 and 2 (failed before) |
  detected by: reviewer | fixed
- `web/src/time.test.ts` and an edit of `web/src/time.ts` appeared during the review, not written by the AI (kept by the engineer, who asked
  for NIT 4 on that file) | noticed by: reviewer and AI | —
- Review NIT 3: `CORS_ORIGINS` accepted `http://localhost:5173/`, which never equals a browser `Origin` (no trailing slash), so the page would be
  silently blocked | detected by: reviewer | fix (engineer: accept both forms, reject paths): values are normalised with `new URL(x).origin`
  (trailing slash, upper case) and a value with a path, query or fragment fails at startup; tests first (5 failed before). Zod 4 runs `refine`
  after a failed `z.url()`, so the refine guards with `URL.canParse` (an existing test caught the `TypeError`)
- Review NIT 5 (nginx master process as root on port 80; `web` image not built in CI) | Decision: keep as is | Reason: engineer — low real
  risk for a local, static, profile-gated demo page
