# Current Feature: API Scaffold

## Status

In Progress

## Goals

- NestJS app in `api/` with `strict: true`, ESLint + Prettier, lint clean (spec §7 Maintainability)
- `package.json` scripts `build`, `start:dev`, `lint`, `typecheck`, `test`, `test:int` (spec §7 Maintainability)
- Jest split into `unit` and `int` projects (spec §7 Maintainability, ADR-0006)
- Config module validates every key in `.env.example` at startup; app fails fast on invalid config (spec A-20)
- `Clock` provider: system clock in prod, fixed clock for tests (spec §7 Reliability, ADR-0007)
- Testcontainers PostgreSQL 17 helper in `api/test/support/db.ts` + one smoke integration test (spec §7 Correctness, ADR-0006)
- Yarn 4 via Corepack: `packageManager` field, `api/.yarnrc.yml` with `nodeLinker: node-modules`, `yarn.lock` committed
- GitHub Actions CI: `corepack enable`, `yarn install --immutable`, lint, typecheck, unit, integration
- `CLAUDE.md` Commands block matches the real script names

## Notes

**Spec:** `context/features/api-scaffold-spec.md`

**ACs:** none (infrastructure feature; supports spec §7 Maintainability / Reliability / Correctness and A-20)

**ADRs:**

- ADR-0001 — one NestJS modular monolith; modules per domain area; framework-free `domain/` folders
- ADR-0006 — Jest unit (`yarn test`) vs Testcontainers PostgreSQL 17 integration (`yarn test:int`), kept separate; no sleeps
- ADR-0007 — "now" only from an injected `Clock`; never `new Date()` in domain code

**Plan:**

1. Yarn / package setup
   - `api/package.json` with `packageManager: "yarn@4.x"`, `engines.node: ">=24"`; `api/.yarnrc.yml` (`nodeLinker: node-modules`)
   - Scripts: `build` (`nest build`), `start:dev` (`nest start --watch`), `start` (`node dist/main`), `lint` (`eslint .`),
     `typecheck` (`tsc --noEmit -p tsconfig.json`), `test` (`jest --selectProjects unit`), `test:int` (`jest --selectProjects int --runInBand`), `format`
   - `.gitignore` for `api/node_modules`, `api/dist`, `api/coverage`, `.yarn/*` (keep `.yarn/releases` only if used)
2. TypeScript + lint
   - `api/tsconfig.json` (`strict: true`, `noUncheckedIndexedAccess`, `emitDecoratorMetadata`, `experimentalDecorators`, target ES2023) and `api/tsconfig.build.json` (excludes tests)
   - `api/eslint.config.mjs` (flat config, `typescript-eslint` type-checked rules, `no-explicit-any: error`, `no-console: error`, `eslint-config-prettier`); `api/.prettierrc`
3. Jest
   - `api/jest.config.ts` with two projects: `unit` (`src/**/*.spec.ts`) and `int` (`test/**/*.int-spec.ts`, longer timeout), `ts-jest`
4. Config (`api/src/common/config/`)
   - `env.schema.ts`: Zod schema (`z.object`) for every `.env.example` key, coercing strings (`NODE_ENV` enum, `PORT` int, `LOG_LEVEL` enum,
     `CORS_ORIGINS` comma list of URLs, `POSTGRES_*`, `DATABASE_URL` postgres URL, `BOOKING_SLOT_GRANULARITY_MINUTES` / `BOOKING_HORIZON_DAYS` /
     `BOOKING_MAX_ALLOCATION_ATTEMPTS` positive ints, `OTEL_SDK_DISABLED` boolean, `OTEL_SERVICE_NAME`, `OTEL_EXPORTER_OTLP_ENDPOINT` URL); `type Env = z.infer<typeof envSchema>`
   - `validate-env.ts`: custom `validate(config)` function for `ConfigModule` (NestJS "Custom validate function" pattern) using `envSchema.safeParse`;
     throws one error listing every invalid key and Zod message (no values echoed — no secrets in logs); returns the parsed, typed object
   - `app-config.module.ts`: `ConfigModule.forRoot({ isGlobal: true, validate })`; typed `AppConfig` accessor (`ConfigService<Env, true>`)
5. Clock (`api/src/common/clock/`)
   - `clock.ts`: `interface Clock { now(): Date }` + `CLOCK` injection token (pure, no Nest imports — usable by `domain/`)
   - `system-clock.ts`, `fixed-clock.ts` (settable/advanceable for tests), `clock.module.ts` (global, provides `SystemClock`)
6. App
   - `api/src/app.module.ts` (imports config + clock), `api/src/main.ts` (bootstrap, port from config, `enableShutdownHooks`)
7. Testcontainers (`api/test/support/db.ts`)
   - `startPostgres()` → starts `postgres:17-alpine` via `@testcontainers/postgresql`, returns connection URL + `stop()`
   - `test/smoke.int-spec.ts`: starts container, runs `SELECT version()` through `pg`, asserts PostgreSQL 17
8. CI `.github/workflows/ci.yml`: Node 24, `corepack enable`, cache, `yarn install --immutable` in `api/`, lint, typecheck, `yarn test`, `yarn test:int` (Docker available on `ubuntu-latest`)
9. Update `CLAUDE.md` Commands block (mark scaffold scripts as existing; keep db/docker ones flagged as later features); add Zod (env validation) to Tech Stack in `context/project-overview.md`

**Tests** (no AC ids — this feature lists none; names describe the behaviour):

- `validate-env.spec.ts`: accepts the `.env.example` values; rejects missing key; rejects non-integer / zero `BOOKING_*`; rejects invalid `DATABASE_URL`;
  rejects unknown `NODE_ENV` / `LOG_LEVEL`; error lists all failing keys and never contains secret values
- `fixed-clock.spec.ts` / `system-clock.spec.ts`: fixed clock returns set instant and advances deterministically; system clock returns a `Date`
- `app.module.spec.ts`: app compiles with valid env; bootstrap fails fast with invalid env
- `test/smoke.int-spec.ts`: Testcontainers PostgreSQL 17 reachable

**New dependencies** (to confirm at `/feature start`):

- Runtime: `@nestjs/core`, `@nestjs/common`, `@nestjs/platform-express`, `reflect-metadata`, `rxjs` (Nest baseline); `@nestjs/config` (env loading + `validate` hook — Nest standard);
  `zod` (env schema validation via the `validate` hook, per the NestJS configuration docs; inferred `Env` type; alternatives considered: Joi — no static types,
  class-validator — decorator classes, more boilerplate for env)
- Dev: `@nestjs/cli`, `@nestjs/testing`, `typescript`, `ts-jest`, `jest`, `@types/jest`, `@types/node`, `eslint`, `typescript-eslint`, `eslint-config-prettier`, `prettier`,
  `testcontainers`, `@testcontainers/postgresql`, `pg` + `@types/pg` (smoke query only; Prisma arrives in `database-schema`)

**Order:** 1 → 2 → 3 → 5 → 4 → 6 → 7 → 8 → 9

**Open questions:** none

**Decisions (2026-12-22):**

- Env validation uses Zod through `ConfigModule`'s custom `validate` function (NestJS configuration docs, schema validation)
- `OTEL_*` and `CORS_ORIGINS` are validated now, although their features come later — spec requires every `.env.example` key

**AI log:**

- Rejected proposal: AI proposed class-validator for env validation (reuse of existing dependency); user chose Zod per the NestJS configuration docs
