# ADR-0006: Testing strategy — pure unit tests + real-Postgres integration tests

- **Status:** Accepted (2026-12-20)

## Context
The product requirements call for "a suite of tests that validate the core business logic". The riskiest logic (overlap,
exclusion constraints, concurrency, time zones) cannot be trusted with mocked databases.

## Decision
| Layer | Tool | Scope | Command |
|---|---|---|---|
| Unit | Jest | Pure domain: interval overlap, time policy (past/lead time/horizon/alignment/opening hours/DST), error mapping, request hashing. Injected `Clock`. | `yarn test` |
| Integration | Jest + Testcontainers (PostgreSQL 17) + Prisma migrate deploy | Repositories, constraints (direct overlapping insert rejected), allocation service, idempotency races. | `yarn test:int` |
| E2E (HTTP) | Jest + Supertest on the Nest app + Testcontainers | Every AC's HTTP contract: status codes, problem+json, headers. | `yarn test:int` |
| Concurrency | Same harness, `Promise.all` of N requests | AC-11, AC-17 concurrent same key. | `yarn test:int` |

Rules: test names start with the AC id (`AC-03 rejects overlap at end`); each test file gets a fresh schema or
truncation; no sleeps — time via `Clock`; coverage threshold 80 % lines on `modules/appointments`.

## Alternatives considered
- **SQLite / pg-mem:** no GiST exclusion constraints → would hide the core guarantee.
- **Shared docker-compose DB for tests:** state leakage and order dependence; Testcontainers is isolated and CI-friendly.
- **Vitest:** fine, but Jest is Nest's default and well supported by `@nestjs/testing`.

## Consequences
- + Tests prove the real guarantee, not a mock of it.
- − Integration suite needs Docker and is slower (~tens of seconds); unit suite stays fast for the edit loop.
