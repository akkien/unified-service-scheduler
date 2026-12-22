# Current Feature: Constraint Error Mapping

## Status

In Progress

## Goals

- Spike: find out, against real PostgreSQL 17, how Prisma 7.10.1 + `@prisma/adapter-pg` surfaces an exclusion violation (`23P01`) and a unique violation (`P2002`), for both the typed API (`appointment.create`, also inside `$transaction`) and `$executeRaw` (AC-11, AC-17)
- `mapPrismaError()` recognises `23P01` from structured fields → `{ kind: 'overlap', dbMessage }`; the resource is derived later by `booking-allocation` (AC-11, ADR-0003)
  — *superseded the pre-spike goal "says which exclusion constraint fired" (see Decisions, after the spike)*
- `mapPrismaError()` recognises unique violations incl. `appointment.idempotency_key` (AC-17, ADR-0008)
- Anything else is "not a constraint violation" so the caller rethrows it (→ `500 INTERNAL_ERROR`) (FR-9)
- Integration test forces each violation through Prisma against real Postgres and asserts the mapped result (AC-11, AC-17)
- ~~If the typed API cannot surface the code / constraint reliably: appointment insert via parameterised `tx.$executeRaw`~~ — *not adopted: the spike showed `$executeRaw` exposes the same fields (ADR-0002 note)*
- Finding recorded in ADR-0002 (implementation note) and `docs/ai-log.md`

## Notes

**Spec:** `context/features/constraint-error-mapping-spec.md`

**ACs:** AC-11 (detection part — the retry loop and the 20-request test are `booking-allocation` / `booking-concurrency`), AC-17 (detection of the concurrent-duplicate
key — replay logic is `idempotent-booking`). Also FR-3, FR-7, FR-9.

**ADRs:**

- ADR-0002 — one `mapPrismaError()`; `23P01` matched by constraint name; behaviour is Prisma-version-sensitive → verified by integration test; fallback `tx.$executeRaw`
- ADR-0003 — retry on `23P01` needs to know which resource conflicted (bay / technician / vehicle)
- ADR-0008 — concurrent idempotency duplicates detected through the unique constraint (`P2002`), loser re-reads and replays

**Plan:** *(written before the spike; steps 2–4 superseded — see Decisions, after the spike)*

1. Spike (throwaway test first, kept as the integration test): with a migrated Testcontainers DB, trigger each violation through
   (a) `prisma.appointment.create`, (b) `prisma.$transaction(async (tx) => tx.appointment.create(…))`, (c) `prisma.$executeRaw` INSERT; dump the error class, `code`,
   `meta` (incl. any `driverAdapterError` / `cause`), `message`. Check Prisma 7 docs (Context7) for the documented shape. Record the findings in Notes
2. *(dropped — the mapper needs no exclusion names; `IDEMPOTENCY_KEY_CONSTRAINT` lives in `map-prisma-error.ts`)* `api/src/prisma/constraint-names.ts`: `EXCLUSION_CONSTRAINTS` (the 3 names from the migration) and the unique index name `appointment_idempotency_key_key` — one place,
   shared by mapping and tests
3. `api/src/prisma/map-prisma-error.ts` (pure, no Nest imports): `mapPrismaError(error: unknown): ConstraintViolation | undefined` — neutral value, discriminated union
   (callers use an exhaustive `switch`)
   - `{ kind: 'overlap', resource: 'bay' | 'technician' | 'vehicle' }` for `23P01`, matched by constraint name from the structured fields found in the spike;
     message parsing only if the spike shows no structured field (then the fallback in step 4 is preferred)
   - `{ kind: 'unique', target: 'idempotency_key' | 'other', fields: string[] }` for `P2002`
   - `undefined` for anything else, incl. an unknown exclusion constraint name and FK violations `P2003` (decision 2) — safer to surface as 500 than to mis-map
4. Fallback (only if step 1 shows the typed API loses the constraint name): `insertAppointment(tx, data)` in `api/src/prisma/` using `tx.$executeRaw` with tagged-template
   parameters; same mapping applied to its error
5. Test support: `test/support/db.ts` gains `createPrismaClient(url)` (PrismaClient + `PrismaPg`, no Nest) and reuses `test/db/fixtures.ts` reference data
6. Docs: ADR-0002 implementation note with the observed error shape and the chosen path; system-design §8 one-line pointer if the insert path changes

**Tests:** *(as planned before the spike; implemented names follow the decisions — overlap tests assert `dbMessage`, no "unknown constraint name" case)*

- Unit `src/prisma/map-prisma-error.spec.ts` (error objects shaped like the ones captured in the spike, kept as fixtures):
  - `AC-11 maps 23P01 on appointment_no_bay_overlap to overlap/bay` (same for technician, vehicle)
  - `AC-11 returns undefined for an unknown exclusion constraint name`
  - `AC-17 maps P2002 on idempotency_key to unique/idempotency_key`; other unique fields → `unique/other`
  - `FR-9 returns undefined for non-Prisma errors, FK violations (P2003) and plain Error`
- Integration `test/db/map-prisma-error.int-spec.ts` (Testcontainers PostgreSQL 17, migrated):
  - `AC-11 a conflicting create through Prisma maps to overlap/bay` (and `technician`, `vehicle`), via the typed API and inside an interactive transaction
  - `AC-11 a conflicting $executeRaw insert maps to the same resource` (whether or not it becomes the main path)
  - `AC-17 a duplicate idempotency key through Prisma maps to unique/idempotency_key`
  - `AC-11 the transaction is rolled back after a mapped violation` (no partial row)

**New dependencies:** none

**Order:** 1 → 2 → 3 → (4 if needed) → 5 → 6

**Spike findings (2026-12-22, Prisma 7.10.1 + adapter-pg, PostgreSQL 17):**

- Exclusion violation via typed `create` (also inside `$transaction`): `PrismaClientKnownRequestError` code `P2039` (unmapped driver error);
  `meta.driverAdapterError.cause` = `{ kind: 'postgres', code: '23P01', originalCode: '23P01', message, originalMessage, detail, severity }` —
  the constraint name appears **only in the text** (`message` / `originalMessage`: `…violates exclusion constraint "appointment_no_bay_overlap"`); no structured field
- Same violation via `$executeRaw`: code `P2010`, identical `cause` — the raw fallback from ADR-0002 does **not** expose the name either
- Unique violation: code `P2002`, `cause` = `{ kind: 'UniqueConstraintViolation', constraint: { index: 'appointment_idempotency_key_key' }, table }` — structured ✅ (no `meta.target`)
- FK violation: code `P2003`, `cause` = `{ kind: 'ForeignKeyConstraintViolation', constraint: { index: '<fk name>' } }`

**Open questions:** none

**Decisions (2026-12-22):**

- `mapPrismaError()` returns a neutral `ConstraintViolation` (`overlap` + `dbMessage` / `unique` + constraint + target) or `undefined`; it never throws domain errors.
  Reason: a bay / technician `23P01` means "retry" before FR-3 decides the `409` code, and an `idempotency_key` `P2002` means "replay with 201" (ADR-0008) —
  only the caller has that context; keeps booking codes out of the Prisma layer (rejected: throwing domain errors directly)
- FK violations (`P2003`) stay unmapped → `500 INTERNAL_ERROR` with the stack in the log: no use case can trigger them today (references checked in FR-2 step 3,
  bay / technician picked from the dealership, no delete endpoints, FKs `RESTRICT`), so one signals a bug. Revisit if delete endpoints are added (race → `404`)

- `23P01` resource identification (after the spike): `mapPrismaError()` uses **structured fields only** — `cause.code === '23P01'` →
  `{ kind: 'overlap', dbMessage }` (Postgres message passed through for logs, never parsed, never sent to clients); `P2002` → `{ kind: 'unique', constraint, target }`
  from `cause.constraint.index`. The resource (bay / technician / vehicle) for metrics is derived by `booking-allocation` from the re-selection data
  (requirement added to its spec). Rejected: regex on the message (AI's first proposal — code depending on human-readable, localisable text),
  overlap-only without diagnostics, direct `pg` insert (breaks the single Prisma transaction of FR-3). The ADR-0002 `$executeRaw` fallback is not adopted:
  it exposes the same fields

**AI log:**

- Engineer asked for the trade-offs of neutral value vs domain errors and for the use cases that can raise `P2003` before deciding | AI explained (FR-3 retry, ADR-0008 replay, dependency direction; `P2003` only on bugs) | fix: decisions recorded
- Spike result contradicted ADR-0002's assumption ("matched by constraint name"): the exclusion constraint name is only in the message text, also via `$executeRaw` | detected by: spike | fix: structured detection + derivation in `booking-allocation`; ADR-0002 / ADR-0003 implementation notes
- Changed proposal: AI proposed regex parsing of the constraint name from the message (option A) | engineer questioned relying on regex for diagnosis and asked whether `originalMessage` could just be read when diagnosing; after a comparison of all options chose structured detection + `dbMessage` in logs + derivation at re-selection | fix: decision recorded
- Lint caught an unnecessary type assertion in `mapPrismaError` | detected by: `yarn lint` | fix: removed
- Spike test (`test/db/spike.int-spec.ts`, printed raw error shapes) deleted after its findings were pinned by `test/db/map-prisma-error.int-spec.ts`
- Docs: ADR-0002 note (error-shape table, `$executeRaw` fallback not adopted), ADR-0003 note (resource derived at re-selection), system-design §8 pointer, `booking-allocation` spec requirement
- Review (`reviewer` subagent): APPROVED, 0 BLOCKER / 0 MAJOR, 5 NITs — all fixed: stale pre-spike text in the feature spec and current-feature.md marked superseded; ADR-0002 note states the neutral result; Prisma codes (`P2039` / `P2010` / `P2002` / `P2003`) now asserted by the integration test so the ADR table is really pinned; doc comment warns that a `P2002` without `driverAdapterError` is unmapped (→ 500, relevant for `idempotent-booking`)
