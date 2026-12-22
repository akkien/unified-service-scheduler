# Containerization

## Overview

Package the API with Docker and run the stack with Docker Compose so a reviewer can start everything with `docker compose up --build`.

## Requirements

- Multi-stage `api/Dockerfile` (build → slim runtime, non-root user) + `.dockerignore` (spec §8)
- `docker-compose.yml` with `postgres` (healthcheck) and `api`; api waits for a healthy DB (spec §8)
- Migrations run before the app starts once Prisma exists (spec §7 Reliability)
- `GET /health/ready` reachable from the host via Compose (AC-25)
- README Quick start and Local development sections verified against the real stack (spec §8)

## Constraints

- ADR-0005: Prometheus and Jaeger are added later under the Compose profile `observability` (`metrics`, stretch `tracing`); keep the file easy to extend

## Notes

- Files: `api/Dockerfile`, `api/.dockerignore` (build context is `api/`), `docker-compose.yml`
- Dockerfile: `corepack enable` then `yarn install --immutable`; copy `package.json`, `yarn.lock`, `.yarnrc.yml` first for layer caching; runtime stage installs production deps only (`yarn workspaces focus --production`)
- Update the Commands block in `CLAUDE.md` and the README run sections; remove "Phase"/feature markers that are now true
- Done when: clean clone → `cp .env.example .env && docker compose up --build` → `/health/live` = 200
