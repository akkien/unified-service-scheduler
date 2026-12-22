# ADR-0002: Prisma ORM with hand-written SQL for range constraints

- **Status:** Accepted (2026-12-20) — chosen by the engineering lead over the AI's initial Drizzle proposal (see `docs/ai-log.md`).

## Context
We need typed data access, versioned migrations and a seed for PostgreSQL. The anti-double-booking design
(ADR-0003) relies on PostgreSQL features Prisma's schema language does not model: the `btree_gist` extension,
`EXCLUDE USING gist` constraints over `tstzrange`, and check constraints.

## Decision
- Use **Prisma ORM** (latest stable major at scaffold time, pinned in `package.json`) for schema, client, migrations (`prisma migrate`) and seeding.
- Model all tables in `schema.prisma`. Add range/exclusion/check constraints via **customised migrations** (`prisma migrate dev --create-only`, then append SQL). Constraints use the expression `tstzrange(start_at, end_at, '[)')` so no unsupported column type is needed in the Prisma schema.
- Guard against drift: an integration test applies the migrations to a throwaway PostgreSQL and `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` must report no difference; it runs in CI with the other integration tests (feature `database-schema`, see implementation note).
- Conflict detection: a single `mapPrismaError()` translates exclusion violations (`SQLSTATE 23P01`, matched by constraint name) and unique violations (`P2002`) into domain errors. Whether the code surfaces via `PrismaClientKnownRequestError.meta`, a driver-adapter error, or only the message depends on the Prisma version — **verified by a spike with an integration test before booking logic is built (feature `constraint-error-mapping`)**. If the typed API cannot surface it reliably, the appointment insert uses `tx.$executeRaw` (parameterised).

## Alternatives considered
- **Drizzle ORM** (AI's first proposal): SQL-first, passes `pg` errors through untouched; rejected by the engineering lead in favour of Prisma's maturity, tooling and familiarity.
- **TypeORM:** Nest's traditional default; weaker type safety, decorator-heavy entities, migration generation less predictable.
- **Raw `pg` / Kysely:** maximal control, more boilerplate, no schema-driven client.

## Consequences
- + Strong typing, readable schema, first-class migrations and seed workflow.
- − Constraints exist only in SQL migrations, invisible in `schema.prisma`; documented in system-design §7 and protected by integration tests (feature `database-schema`) and the drift check.
- − Error mapping is version-sensitive; isolated in one function with tests.

## Implementation note (2026-12-22)

Decision unchanged; mechanism fixed in the Decision section above. The drift check runs as an integration test (`api/test/db/migration-drift.int-spec.ts`): the
migrations are applied to a Testcontainers PostgreSQL 17 with `prisma migrate deploy`, then
`prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` must report no difference.
It runs in `yarn test:int` locally and in CI, so no shadow-database variable or separate CI step is needed. Prisma's diff
ignores the hand-written check and exclusion constraints; those are covered by `api/test/db/constraints.int-spec.ts`.
Prisma 7.10.1 (driver adapter `@prisma/adapter-pg`, `prisma-client` generator with `moduleFormat = "cjs"`).

## Implementation note (2026-12-22, feature `constraint-error-mapping`)

Spike result (Prisma 7.10.1 + `@prisma/adapter-pg`, PostgreSQL 17); error codes and fields pinned by `api/test/db/map-prisma-error.int-spec.ts`:

| Violation | Prisma error | Structured data in `meta.driverAdapterError.cause` |
| --- | --- | --- |
| Exclusion, typed API (also in `$transaction`) | `P2039` (unmapped driver error) | `code: '23P01'`; constraint name **only in the message text** |
| Exclusion, `$executeRaw` | `P2010` | same as above |
| Unique | `P2002` | `constraint.index` (index name) |
| Foreign key | `P2003` | `constraint.index` |

Consequences: `mapPrismaError()` (`api/src/prisma/map-prisma-error.ts`) returns a neutral `ConstraintViolation`, not a domain
error — callers (`booking-allocation`, `idempotent-booking`) decide retry / replay / `409`. It detects exclusion violations by `cause.code`
and returns `{ kind: 'overlap', dbMessage }` without naming the constraint; the message is logged for humans and never
parsed. The `$executeRaw` fallback is not adopted — it exposes exactly the same fields. Matching "by constraint name"
therefore applies to unique violations only (`appointment_idempotency_key_key`, ADR-0008). Which resource conflicted is
derived by `booking-allocation` from the re-selection (ADR-0003 note).
