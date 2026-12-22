# Current Feature: Reference Data API

## Status

In Progress

## Goals

- `GET /api/v1/dealerships` returns dealerships with IANA time zone and opening hours (local times) (AC-22, FR-8, A-11, A-12)
- `GET /api/v1/service-types` returns id, code, name, duration in minutes (AC-22, FR-8)
- `GET /api/v1/customers` returns customers (id, name — no email) with their vehicles (AC-22, FR-8, A-02)
- Returned ids are the seeded ids usable in `POST /appointments` (AC-22) — proven against the seeded DB and the `examples.http` ids
- Read-only by design: no create / update / delete routes (A-05); deterministic ordering; list responses wrapped in `{ "data": [...] }`

## Notes

**Spec:** `context/features/reference-data-api-spec.md`

**ACs:** AC-22 (endpoint part; the data comes from `seed-data`). "Usable in `POST /appointments`" is proven here by id equality with the seed / `examples.http`;
the actual booking call arrives with `booking-endpoint`. Also FR-8.

**ADRs:**

- ADR-0001 — separate `reference-data` module under `modules/`; thin controllers, data access only through a repository

**Plan:**

1. `api/src/modules/reference-data/`
   - `reference-data.repository.ts` — Prisma reads (`findMany` with `include` for opening hours / vehicles, `orderBy`: dealerships `name`, service types `code`, customers `name`, vehicles `vin`, opening hours `weekday`); no N+1 (one query
     per endpoint, relations loaded with `include`)
   - `reference-data.service.ts` — maps rows to response DTOs (opening hours `time` columns → local `"HH:mm"`); no business rules
   - `reference-data.controller.ts` — 3 `GET` handlers, each one service call, returning `ListResponse<T>` = `{ data: T[] }`
   - `api/src/common/http/list-response.ts` — shared `ListResponse<T>` type + `toListResponse()` (reused by `GET /appointments`, FR-5)
   - `dto/` — response classes `DealershipResponse` (`id`, `name`, `timeZone`, `openingHours[]: { weekday, opensAt, closesAt }`), `ServiceTypeResponse`
     (`id`, `code`, `name`, `durationMinutes`), `CustomerResponse` (`id`, `name`, `vehicles[]: { id, vin, make, model }`, no email);
     plain classes now, Swagger decorators added in `api-docs-harness`
   - `reference-data.module.ts`, imported by `AppModule`
2. Pure mapping helper `toLocalTime(date: Date): string` (`time` column → `"HH:mm"`) with a unit test
3. Docs: `examples.http` section 0 already calls the three endpoints (expected-response comments added); README endpoint list if one exists

**Tests:**

- Unit: `toLocalTime` (`08:00`, `17:30`, midnight); service mapping (opening hours sorted by weekday)
- E2E `test/reference-data.e2e.int-spec.ts` (Testcontainers PostgreSQL 17, migrated + `seed()`, in-process app via `configureApp`):
  - `AC-22 GET /api/v1/dealerships returns the seeded dealerships with time zone and opening hours` (Northside Mon–Fri 08:00–18:00, Sat 08:00–12:00, no Sunday)
  - `AC-22 GET /api/v1/service-types returns code, name and duration` (4 types, durations from the seed)
  - `AC-22 GET /api/v1/customers returns customers with their vehicles` (C1 → V1, V2; C2 → V3, V4)
  - `AC-22 every id in docs/api/examples.http is returned by one of the endpoints` (same parser as the seed test, shared helper in `test/support/`)
  - `AC-22 responses are ordered deterministically`
  - `FR-8 list responses are wrapped in { data: [...] }`; `A-02 GET /api/v1/customers does not expose emails`
  - `A-05 write methods are not routed` (`POST /api/v1/dealerships` → `404 ROUTE_NOT_FOUND`)
  - Each response carries `X-Request-Id` (already global, one assertion)

**New dependencies:** none

**Order:** 2 → 1 (repository → service → controller → module) → tests → 3

**Open questions:** none

**Decisions (2026-12-22):** recorded in `docs/spec.md` (§5 intro, FR-8)

- List endpoints return an envelope `{ "data": [...] }` — convention for all list endpoints incl. `GET /appointments` (FR-5); single resources unwrapped
  (rejected: bare array proposed by AI)
- `GET /customers` omits email (no authentication in this release, A-02)
- Ordering: dealerships `name`, service types `code`, customers `name`, vehicles `vin`, opening hours `weekday`
- Opening hours `{ weekday (ISO 1–7), opensAt, closesAt }` in local `HH:mm`; closed days absent

**AI log:**

- Rejected proposal: AI proposed bare JSON arrays for list responses | engineer chose the `{ data: [...] }` envelope | fix: spec §5 convention, plan updated
- Response DTOs written as classes were rejected by `yarn lint` (`no-unsafe-class-instance-assignment` on object literals); coding standards ask for interfaces | detected by: lint | fix: DTOs are interfaces; `api-docs-harness` decides whether Swagger needs classes
- AI's e2e test expected C2's vehicles in id order, but the agreed rule is VIN order (`5YJ…` Tesla before `WBA…` BMW) | detected by: failing e2e test | fix: test expectation corrected to the decision (the code was right)
- Ordering was implemented twice (SQL `ORDER BY` and a JS sort in the mapper) — risk of different collations | detected by: AI while fixing the test | fix: ordering only in the repository; mapper keeps order
- Refactor: the `examples.http` id parser moved from the seed test to `test/support/examples-http.ts`, shared by the seed and reference-data tests
