# Database Schema

## Overview

Model all tables in Prisma and add the PostgreSQL constraints that make double-booking impossible at the database level, proven by integration tests against real Postgres.

## Requirements

- `PrismaService` with lifecycle hooks and graceful shutdown (spec §7 Reliability)
- `schema.prisma` matches the ERD in system-design §7 (all tables, FKs, uniques, `(dealership_id, start_at)` index) (FR-1)
- Custom SQL migration: `btree_gist`, check constraints, 3 exclusion constraints (bay, technician, vehicle) on `CONFIRMED` rows (AC-11)
- Composite FKs reject a bay/technician from another dealership (AC-07)
- Direct overlapping insert rejected for bay, technician and vehicle (AC-11)
- Back-to-back appointments accepted (AC-04)
- `CANCELLED` rows never block an insert (AC-10)
- CI drift check: `prisma migrate diff` from migrations to schema is empty (spec §7 Maintainability)
- `/health/ready` runs `SELECT 1`: `200` when DB reachable, `503` otherwise (AC-25)

## Constraints

- ADR-0002: Prisma for schema and client; range/exclusion/check constraints only in hand-written SQL migrations
- ADR-0003: PostgreSQL exclusion constraints over `tstzrange(start_at, end_at, '[)')` are the final guard against double-booking

## Notes

- Files: `api/prisma/schema.prisma`, `api/prisma/migrations/*`, `api/src/prisma/`, `api/test/db/constraints.int-spec.ts`
- Integrity rules to implement: system-design §7 "Integrity rules beyond the diagram"
- Done when: `yarn db:migrate` works from an empty DB, drift check empty, constraint tests green
