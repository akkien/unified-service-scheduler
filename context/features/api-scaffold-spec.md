# API Scaffold

## Overview

Create the empty, strictly typed NestJS application in `api/` with lint, test runners, config validation, a `Clock`, a Testcontainers harness and CI, so every later feature starts from a green pipeline.

## Requirements

- Scaffold NestJS app in `api/` with `strict: true`, ESLint + Prettier (spec §7 Maintainability)
- `package.json` scripts: `build`, `start:dev`, `lint`, `typecheck`, `test`, `test:int` (spec §7 Maintainability)
- Jest split into `unit` and `int` projects (spec §7 Maintainability)
- Config module validates every key in `.env.example` at startup; app fails fast on invalid config (spec A-20)
- `Clock` provider: system clock in prod, fixed clock for tests (spec §7 Reliability)
- Testcontainers PostgreSQL 17 helper in `api/test/support/db.ts` + one smoke integration test (spec §7 Correctness)
- Yarn 4 via Corepack: `packageManager` field, `api/.yarnrc.yml` with `nodeLinker: node-modules`, `yarn.lock` committed (coding-standards → Package Manager)
- GitHub Actions CI: `corepack enable`, `yarn install --immutable`, lint, typecheck, unit, integration (spec §7 Maintainability)

## Constraints

- ADR-0001: one NestJS modular monolith; modules per domain area, pure `domain/` folders
- ADR-0006: Jest + Testcontainers with real PostgreSQL; unit and integration suites separate
- ADR-0007: time comes from an injected `Clock`, never `new Date()` in domain code

## Notes

- Files: `api/package.json`, `api/tsconfig*.json`, `api/eslint.config.*`, `api/jest.config.*`, `api/src/main.ts`, `api/src/app.module.ts`, `api/src/common/config/`, `api/src/common/clock/`, `api/test/support/db.ts`, `.github/workflows/ci.yml`
- Update the Commands block in `CLAUDE.md` with the real script names
- Done when: `yarn lint && yarn typecheck && yarn test && yarn test:int` pass locally and in CI
