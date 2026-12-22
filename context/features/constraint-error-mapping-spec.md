# Constraint Error Mapping (Spike)

## Overview

Prove, before any booking logic exists, that Prisma surfaces exclusion-constraint and unique-constraint violations in a way the application can reliably detect and map to domain errors.

## Requirements

> **Superseded after the spike (2026-12-22):** Prisma 7 does not expose the exclusion constraint's name as a structured field (also not via `$executeRaw`).
> `mapPrismaError()` therefore returns a neutral `ConstraintViolation` (`overlap` + `dbMessage` / `unique` + constraint), not domain errors and not the resource;
> the resource is derived by `booking-allocation` from the re-selection, and the `$executeRaw` fallback is not adopted. See the ADR-0002 / ADR-0003 implementation notes.
> Bullets 1, 3 and 4 below are kept as originally written.

- `mapPrismaError()` detects `SQLSTATE 23P01` and identifies which exclusion constraint fired (bay / technician / vehicle) (AC-11)
- `mapPrismaError()` detects unique violations (`P2002`) incl. the `idempotency_key` constraint (AC-17)
- Integration test forces each violation against real Postgres and asserts the mapped domain error (AC-11)
- Fallback documented and implemented if the typed API cannot surface the code: insert via parameterised `tx.$executeRaw` (AC-11)

## Constraints

- ADR-0002: error mapping is isolated in one function; behaviour is Prisma-version-sensitive and must be verified by test
- ADR-0003: retry logic depends on recognising `23P01` per resource
- ADR-0008: concurrent idempotency duplicates are detected via the unique constraint (`P2002`)

## Notes

- Open risk carried from project bootstrap: how `23P01` surfaces depends on the Prisma version (known-request error `meta`, driver-adapter error, or message only)
- If the chosen approach differs from ADR-0002's description, record the finding in ADR-0002 and in `docs/ai-log.md`
- Files: `api/src/prisma/map-prisma-error.ts`, `api/test/db/map-prisma-error.int-spec.ts`
