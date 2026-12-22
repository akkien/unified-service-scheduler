# Current Feature: Seed Data

## Status

In Progress

## Goals

- `yarn db:seed` creates the reference-data scenario from the feature spec; re-running it yields the same state (AC-22)
- IDs are fixed UUIDs identical to the variables in `docs/api/examples.http`; a test fails if the two drift apart (AC-22)
- Scenario lets `examples.http` sections 1–6 reproduce their ACs: no bay (AC-05), no qualified technician (AC-06), unsupported service (AC-08),
  ownership mismatch (AC-16), dealership scope / single-resource Riverside (AC-07, AC-11) (spec A-04, A-05)
- `docker compose up` runs migrations, then the seed, then the api (spec §8)
- Seed never touches appointments, so restarting Compose keeps bookings; a fresh demo is `docker compose down -v`

## Notes

**Spec:** `context/features/seed-data-spec.md`

**ACs:** AC-22 (data part — the `GET /dealerships`, `/service-types`, `/customers` endpoints come in `reference-data-api`). The scenario also enables the
`examples.http` demos of AC-05, AC-06, AC-07, AC-08, AC-11, AC-16 (proved by their own features' tests).

**ADRs:**

- ADR-0002 — seeding through Prisma's seed workflow (`prisma db seed`, configured in `prisma.config.ts` in Prisma 7)

**Plan:**

1. `api/prisma/seed-data.ts` — the scenario as typed constants (single source): `SEED_IDS` (format `<prefix>0000000-0000-4000-8000-00000000000N`),
   dealerships, opening hours, bays, technicians, service types, qualifications, customers, vehicles. IDs not in `examples.http`:
   Northside `BAY-01` `5…01`, `BAY-02` `5…02`, Riverside `BAY-01` `5…03`; Northside `TECH-01` `6…01`, `TECH-02` `6…02`, Riverside `TECH-01` `6…03`
   - Opening hours (local, ISO weekday): Northside Mon–Fri 08:00–18:00, Sat 08:00–12:00, Sun closed; Riverside Mon–Fri 08:00–17:00
   - Qualifications: Northside `TECH-01` = OIL, BRAKE, TYRE; `TECH-02` = OIL, TYRE; Riverside `TECH-01` = all four; EV_BATTERY_CHECK has no Northside technician
   - Customers C1 (V1, V2), C2 (V3, V4); fictional names, `@example.com` emails, made-up VINs — no real personal data
2. `api/prisma/seed.ts` — `export async function seed(prisma: PrismaClient)`: one transaction, `upsert` by fixed id for every row (opening hours by
   `(dealership_id, weekday)`, qualifications by composite key) → idempotent; logs a one-line summary; `main()` runs only when executed as a script
3. Prisma 7 wiring: `prisma.config.ts` `migrations.seed` command; script `db:seed` = `prisma db seed` (verify the Prisma 7 config key with Context7 at start)
4. Compose: the one-shot `migrate` service runs `prisma migrate deploy && prisma db seed`; the Dockerfile `migrate` stage copies `prisma/seed*.ts`
   and the generated client step it needs
5. Docs: CLAUDE.md Commands (seed exists), README Quick start / Local development markers, `examples.http` header line about the seed
   (fresh demo = `docker compose down -v && docker compose up --build`)

**Tests** (`test/db/seed.int-spec.ts`, Testcontainers PostgreSQL 17, migrated):

- `AC-22 seeds the scenario: 2 dealerships, 4 service types, 3 bays, 3 technicians, 2 customers, 4 vehicles, opening hours and qualifications`
- `AC-22 running the seed twice yields the same rows` (counts and a full snapshot of each table equal after run 1 and run 2)
- `AC-22 every UUID variable in docs/api/examples.http exists in the seeded data` (parses the `@name = uuid` lines — guards against drift)
- `AC-22 the seed does not touch existing appointments` (insert one, re-seed, still there)
- Scenario facts the demos rely on: `AC-08 no Northside technician is qualified for EV_BATTERY_CHECK`; `AC-06 Northside TECH-02 is not qualified for
  BRAKE_INSPECTION`; `AC-11 Riverside has exactly one bay and one technician`; `AC-16 V3 is owned by C2, not C1`; `AC-12 Northside is closed on Sunday`
- Compose: manual run (fresh volume → migrate + seed → api healthy; restart → seed re-runs without errors)

**New dependencies** (confirm at `/feature start`): `tsx` (dev) — runs `prisma/seed.ts` incl. the generated client's `./x.js` imports; alternatives considered:
Node 24 type stripping (does not resolve those imports — verify at start), `ts-node` (slower, ESM/CJS friction), compiling the seed with `tsc` (extra build config)

**Order:** 1 → 2 → 3 → tests → 4 → 5

**Open questions:** none

**Decisions (2026-12-22):**

- Seed runner: `tsx` dev dependency (used by `prisma db seed` locally and in the `migrate` container)
- Seed runs on every `docker compose up`: reference data upserted, appointments never touched; fresh demo = `docker compose down -v`
- Upsert only: rows no longer in the seed are left in place (relevant only when seed data changes on an existing volume)

**AI log:**

- Engineer asked what the seed is before deciding | AI explained: the only way reference data enters the system (no CRUD, A-04 / A-05), ids tied to `examples.http` scenarios | fix: none, all proposals accepted
- Verified the dependency claim before installing: Node 24 type stripping fails on the generated client (`ERR_MODULE_NOT_FOUND …/enums.js`) → `tsx` 4.23.16 confirmed by the engineer; Prisma 7 seed key `migrations.seed` checked in the docs
- Compose `migrate` stage needed the generated client and `tsx` on PATH for `prisma db seed` | detected by: plan review of the stage before running | fix: `prisma generate` at build time, `ENV PATH=/app/node_modules/.bin:$PATH`, `CMD sh -c "prisma migrate deploy && prisma db seed"`
- Prisma update banner in the migrate log suggested `npm i @prisma/client@latest` (npm `latest` = 8.0 RC) — misleading | detected by: Compose log | fix: `PRISMA_HIDE_UPDATE_MESSAGE=1` in the migrate stage
- Verified: `yarn db:deploy` + `yarn db:seed` twice on a temp Postgres (same counts); Compose from a working-tree copy: migrate + seed exit 0 → api healthy; an appointment inserted, stack rebuilt / restarted → seed re-ran, appointment kept, no duplicate reference rows, `/health/ready` 200
