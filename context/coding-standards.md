# Coding Standards

## Markdown

Update on .md files must follow rules at <https://github.com/DavidAnson/markdownlint/tree/v0.40.0/doc>

## TypeScript

- Strict mode enabled (`strict: true`)
- No `any` types - use proper typing or `unknown`
- Define interfaces for all DTOs, API responses, and data models
- Use type inference where obvious, explicit types where helpful

## NestJS

- One NestJS module per domain area under `api/src/modules/<name>/`
- Pure domain logic in `domain/` with no Nest/Prisma imports
- Controllers are thin: parse/validate DTO → call one service method → map result. No business rules in controllers
- Database access only through repositories / `PrismaService`
- Inject `Clock` instead of calling `new Date()` / `DateTime.now()` in domain code
- Every endpoint ships with its Swagger docs (`@nestjs/swagger`): request DTO, success response and every problem+json error status.
  Exception: `GET /metrics` (Prometheus text for the scraper, not the JSON API; engineer, 2026-12-23)

## File Organization

- Module: `api/src/modules/<name>/<name>.module.ts`
- Controller / Service / Repository: `api/src/modules/<name>/<name>.controller.ts`, `.service.ts`, `.repository.ts`
- DTOs: `api/src/modules/<name>/dto/<action>-<entity>.dto.ts`
- Domain rules: `api/src/modules/<name>/domain/<rule>.ts`
- Cross-cutting: `api/src/common/`, `api/src/observability/`, `api/src/prisma/`
- Prisma: `api/prisma/schema.prisma`, `api/prisma/migrations/`, `api/prisma/seed.ts`

## Naming

- Files: kebab-case (`booking.service.ts`)
- Classes / Types / Interfaces: PascalCase (no prefix)
- Functions / variables: camelCase
- Constants: SCREAMING_SNAKE_CASE
- DB tables / columns: snake_case (Prisma `@@map` / `@map`)
- Error codes: SCREAMING_SNAKE_CASE, exactly as in the `docs/spec.md` error catalogue

## Database

- Use Prisma ORM for all database operations
- Raw SQL only where Prisma cannot express it (range / exclusion / check constraints, ADR-0002), always parameterised
- Always use `prisma migrate dev` for schema changes (not `db push`)
- Range and exclusion constraints go in customised migrations (`prisma migrate dev --create-only`, then append SQL)
- Run `prisma migrate status` before committing to verify migrations are in sync
- Production deployments must run `prisma migrate deploy` before the app starts

## Time

- Store and compute in UTC (`timestamptz`); convert to dealership local time only for opening-hours / alignment rules (ADR-0007)
- Intervals are half-open `[start, end)` everywhere: code, SQL `tstzrange(start_at, end_at, '[)')`, tests
- Never mix Luxon and `Date` arithmetic in domain code

## Error Handling

- Throw domain errors carrying a stable `code` from the spec error catalogue
- One global exception filter maps them to RFC 9457 `application/problem+json` with `requestId` (spec FR-9)
- Never leak stack traces or SQL to clients

## Logging

- Structured JSON via pino; every line carries `requestId` (and `traceId` once tracing exists)
- No PII beyond IDs; never log request bodies with customer data
- No `console.log` — use the injected logger

## Testing

- **Runner**: Jest — `yarn test` (unit) and `yarn test:int` (integration / e2e / concurrency, needs Docker)
- **Strategy**: [ADR-0006](../docs/adr/0006-testing-strategy.md) — pure unit tests for domain; real PostgreSQL via Testcontainers wherever constraints or HTTP behaviour matter
- **Location**: unit tests co-located as `*.spec.ts`; integration / e2e tests in `api/test/`
- **Naming**: test names start with the AC id they prove (`AC-03 rejects overlap at end`)
- Deterministic time via a fixed `Clock`; no sleeps
- Never weaken, skip or delete a test to make it pass

## Package Manager

- Use **Yarn 4** via Corepack (`corepack enable`); the version is pinned by `packageManager` in `api/package.json`
- `nodeLinker: node-modules` in `api/.yarnrc.yml` (no Plug'n'Play — NestJS CLI, Prisma and Jest expect `node_modules`)
- Commands: `yarn install --immutable` (CI, Docker, clean setup), `yarn <script>`, `yarn add [-D] <pkg>`, `yarn <bin>`
  for local binaries (`yarn jest`, `yarn prisma`); never `npm` / `npx`
- `yarn.lock` committed; never commit `package-lock.json`

## Code Quality

- No commented-out code unless specified
- No unused imports or variables
- Keep functions under 50 lines when possible
- No secrets in code or docs; config comes from env, `.env.example` holds placeholders only
