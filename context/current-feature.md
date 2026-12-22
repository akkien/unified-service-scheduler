# Current Feature: HTTP Foundation

## Status

In Progress

## Goals

- Every response carries `X-Request-Id`: a valid inbound value is echoed, otherwise a UUID is generated (AC-23)
- Every log line for a request contains the same `requestId` (nestjs-pino, JSON to stdout) (AC-23)
- Every problem+json body contains the same `requestId` as the header and logs (AC-23, FR-9)
- Global `ValidationPipe` (whitelist, forbidNonWhitelisted, transform); invalid input → `400 VALIDATION_ERROR` with `errors[]` naming the fields (AC-14)
- Domain error base class carrying a catalogue `code`; one global filter returns RFC 9457 `application/problem+json`, no stack traces or SQL; unexpected errors → `500 INTERNAL_ERROR` (FR-9)
- Unknown route → problem+json `404` (FR-9)
- `GET /health/live` → `200`; `GET /health/ready` → `200` stub until `database-schema` adds the DB check (AC-25)

## Notes

**Spec:** `context/features/http-foundation-spec.md`

**ACs:** AC-14, AC-23 (`requestId` parts; `traceId` waits for `tracing`), AC-25 (liveness; readiness `503` arrives with `database-schema`). Also FR-9, FR-10.

**ADRs:**

- ADR-0005 — `nestjs-pino` JSON logs to stdout; correlation via `X-Request-Id`; `requestId` on every line; no PII beyond ids

**Plan:**

1. Correlation (`api/src/common/correlation/`)
   - `request-id.ts`: `REQUEST_ID_HEADER`, `resolveRequestId(inbound: string | undefined): string` (pure: valid → echo, else `randomUUID()`)
   - Wired as pino-http `genReqId` so the logger, the response header and the filter share one id (`req.id`); response header set in `genReqId`
2. Logger (`api/src/observability/logger/logger.module.ts`)
   - `LoggerModule.forRootAsync` from `nestjs-pino`: level from `LOG_LEVEL`, `genReqId`, `customProps` → `requestId`, serializers keep method / url / status only
     (no headers, no bodies — no PII), `quietReqLogger`; `main.ts` uses `bufferLogs: true` + `app.useLogger(app.get(Logger))`
3. Errors (`api/src/common/errors/`)
   - `error-codes.ts`: `ERROR_CODES` from the spec catalogue (only those used now: `VALIDATION_ERROR`, `ROUTE_NOT_FOUND`, `INTERNAL_ERROR`)
   - `domain-error.ts`: `abstract class DomainError extends Error { code; status; detail }` (no Nest imports, usable from `domain/`)
   - `problem-details.ts`: `interface ProblemDetails { type; title; status; detail; code; requestId; errors?: FieldError[] }`
4. Validation (`api/src/common/validation/validation.pipe.ts`)
   - `new ValidationPipe({ whitelist, forbidNonWhitelisted, transform, exceptionFactory })`; factory flattens nested `ValidationError`s into
     `errors: [{ field, messages[] }]` (dotted paths for nested) and throws a `ValidationFailedError` (`DomainError`, `400 VALIDATION_ERROR`)
   - Malformed JSON body (`SyntaxError` from body-parser) → also `400 VALIDATION_ERROR`
5. Filter (`api/src/common/filters/problem-details.filter.ts`)
   - `@Catch()` global: `DomainError` → its status / code; Nest `HttpException` (404 route, 405, 413, …) → status + mapped code; anything else → `500 INTERNAL_ERROR`,
     generic `detail`, logged at `error` with the stack (log only, never in the body)
   - Sets `Content-Type: application/problem+json`, `requestId` from `req.id`
6. Health (`api/src/modules/health/`)
   - `health.controller.ts`: `GET /health/live` → `200 { status: 'ok' }`; `GET /health/ready` → `200 { status: 'ok' }` (TODO for DB ping in `database-schema`)
   - `health.module.ts`; no `@nestjs/terminus` yet (one stub, adds a dependency for nothing — revisit in `database-schema`)
7. App wiring
   - `app.module.ts` imports `LoggerModule`, `HealthModule`; registers the filter and pipe via `APP_FILTER` / `APP_PIPE` (so e2e tests get them through the module)
   - Global prefix `api/v1` with `exclude` for `health/*` (FR-10: operations endpoints not versioned); set in a shared `configureApp(app)` used by `main.ts` and e2e tests
8. Docs: `docs/api/examples.http` — health requests; CLAUDE.md unchanged (no new commands)

**Tests:**

- Unit (`src/**`):
  - `request-id.spec.ts`: `AC-23 echoes a valid inbound X-Request-Id`; `AC-23 generates a UUID when the header is missing`; `AC-23 replaces a value with disallowed characters or longer than 128`
  - `problem-details.filter.spec.ts`: `FR-9 maps a DomainError to its status and code`; `FR-9 maps an unknown error to 500 INTERNAL_ERROR without stack or message`;
    `FR-9 maps NotFoundException to 404 ROUTE_NOT_FOUND`; body always has `requestId`
  - `validation.pipe.spec.ts`: `AC-14 flattens nested errors into errors[] with dotted field names`
- E2E (`test/http-foundation.e2e.int-spec.ts`, Supertest, in-process app with a test-only controller + DTO for validation; no DB):
  - `AC-25 GET /health/live returns 200`; `GET /health/ready returns 200 (stub)`
  - `AC-23 response echoes inbound X-Request-Id`; `AC-23 response generates X-Request-Id`; `AC-23 problem+json requestId equals the header`
  - `AC-23 every log line for the request has the same requestId` (logger destination captured in memory)
  - `AC-14 missing field / non-UUID id / unparsable date / unknown extra property → 400 VALIDATION_ERROR with errors[] naming each field`
  - `AC-14 malformed JSON body → 400 VALIDATION_ERROR`
  - `FR-9 unknown route → 404 ROUTE_NOT_FOUND problem+json with type about:blank and requestId`; `FR-9 500 body has no stack trace`

**New dependencies** (to confirm at `/feature start`; check Nest 12 compatibility via Context7 first):

- Runtime: `nestjs-pino` + `pino-http` + `pino` (ADR-0005; alternative: Nest built-in logger — no JSON / request binding);
  `class-validator` + `class-transformer` (`ValidationPipe`, already chosen in Tech Stack; alternative: Zod pipes — would split DTO validation from the Swagger DTOs)
- Dev: `supertest` + `@types/supertest` (e2e, ADR-0006)

**Order:** 1 → 3 → 2 → 4 → 5 → 6 → 7 → 8 (tests written with each step)

**Open questions:** none

**Decisions (2026-12-22):** recorded in `docs/spec.md` (AC-23, FR-9, error catalogue)

- Valid inbound `X-Request-Id`: 1–128 characters of `[A-Za-z0-9._-]`; anything else is replaced by a generated UUID
- Unknown route → `404 ROUTE_NOT_FOUND` (added to the catalogue)
- Problem `type` is `about:blank`, `title` the HTTP status phrase; `code` is the machine-readable value
- Global prefix `api/v1` lands in this feature, excluding `health/*` (FR-10)

**To confirm (implementation choice, spec silent):** framework 4xx errors other than 400 / 404 (e.g. `413` body too large) keep their status with code
`VALIDATION_ERROR`; framework error messages are replaced by fixed `detail` texts (body-parser messages can echo request content)

**AI log:**

- Dependencies questioned: engineer asked whether pino is redundant with OpenTelemetry; answer: OTel is tracing only (stretch #17), pino stays per ADR-0005 | detected by: engineer | fix: none, plan kept
- AI typed the filter with `express` `Request` / `Response`, but `@types/express` is not installed | detected by: `yarn typecheck` / `yarn build` (TS7016) | fix: `node:http` `IncomingMessage` / `ServerResponse` (no new dependency)
- `typescript-eslint` `no-unsafe-class-instance-assignment` flags Nest's `{ bufferLogs: true }` (options typed as a class) | detected by: `yarn lint` | fix: one justified inline disable in `main.ts`; not needed in the e2e app
- Unit test passed `Logger.prototype.error` to `expect` (`unbound-method`) | detected by: `yarn lint` | fix: keep the spy in a variable
