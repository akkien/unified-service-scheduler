# Current Feature: Containerization

## Status

In Progress

## Goals

- Multi-stage `api/Dockerfile` (build → slim runtime, non-root user) + `.dockerignore` (spec §8)
- `docker-compose.yml` with `postgres` (healthcheck) and `api`; `api` starts only after `postgres` is healthy (spec §8)
- Migration step wired before the app starts, ready for `database-schema` to fill in (spec §7 Reliability; no-op until Prisma exists)
- `GET /health/live` and `GET /health/ready` reachable from the host via Compose (AC-25)
- README Quick start / Local development and the `CLAUDE.md` Commands block verified against the real stack; markers for features not built yet kept accurate (spec §8)
- Done when: clean clone → `cp .env.example .env && docker compose up --build` → `/health/live` = `200`

## Notes

**Spec:** `context/features/containerization-spec.md`

**ACs:** AC-25 (health reachable through Compose; readiness `503` on DB loss arrives with `database-schema`). Also spec §7 Reliability (graceful shutdown, readiness), §8 (Docker only).

**ADRs:**

- ADR-0005 — Prometheus and Jaeger join later under the Compose profile `observability` (`metrics`, stretch `tracing`); default stack = `api` + `postgres`; keep the file easy to extend

**Plan:**

1. `api/.dockerignore` (build context is `api/`, so the file lives there): `node_modules`, `dist`, `coverage`, `test`, `*.spec.ts`, `.env*`, `.yarn/*` (keep
   `.yarn/releases` / `plugins` if ever added), `.git`, editor files — keeps secrets and host `node_modules` out of the image
2. `api/Dockerfile` (base `node:24-alpine`; extra Alpine packages, e.g. `openssl` for Prisma's engines, are added with `apk add --no-cache` when a feature needs them)
   - `base`: `corepack enable`, `COREPACK_ENABLE_DOWNLOAD_PROMPT=0`, `WORKDIR /app`
   - `deps`: copy `package.json`, `yarn.lock`, `.yarnrc.yml` → `yarn install --immutable` (layer cached until the lockfile changes)
   - `build`: copy sources → `yarn build`
   - `prod-deps`: manifests → `yarn workspaces focus --production` (built into Yarn 4; verify with docs at start)
   - `runtime`: `NODE_ENV=production`, copy `node_modules` from `prod-deps` + `dist` from `build`, `USER node` (non-root, uid 1000), `EXPOSE 3000`,
     `HEALTHCHECK` via `node -e "fetch('http://127.0.0.1:3000/health/live')…"` (no curl in the base image), `CMD ["node", "dist/main"]` (exec form → SIGTERM reaches
     Nest `enableShutdownHooks`)
3. `docker-compose.yml` (repo root)
   - `postgres`: `postgres:17-alpine` (same major as Testcontainers), env from `.env`, named volume `pgdata`, `healthcheck: pg_isready -U $POSTGRES_USER -d $POSTGRES_DB`,
     port `${POSTGRES_PORT:-5432}:5432` (needed by Local development)
   - `api`: `build: ./api`, `env_file: .env`, `DATABASE_URL` overridden to host `postgres` (the `.env` value points at `localhost` for local dev),
     `depends_on: postgres: condition: service_healthy`, port `${PORT:-3000}:3000`, `init: true`, `restart: unless-stopped`
   - Migration slot: `api` `command` stays `node dist/main`; `database-schema` adds `prisma migrate deploy` before it (one-shot `migrate` service with
     `service_completed_successfully`, or an entrypoint) — documented in a comment, nothing runs now
   - Comment marking where `prometheus` / `jaeger` go under `profiles: [observability]`
4. Docs
   - README Quick start: drop the feature marker for what now works (`/health/live`, `/health/ready`); keep markers on `/docs` (`api-docs-harness`),
     migrations / seed on start (`database-schema`, `seed-data`), metrics / Prometheus / Jaeger / demo; add `docker compose down -v` (reset DB)
   - README Local development: `docker compose up -d postgres` now real; `db:migrate` / `db:seed` stay marked
   - `CLAUDE.md` Commands: Full stack / Infra only now exist; migrate / seed still later
5. CI: `compose-smoke` job in `.github/workflows/ci.yml` — `cp .env.example .env`, `docker compose up --build -d --wait`, `curl -fsS /health/live` and
   `/health/ready`, `docker compose logs` on failure, `docker compose down -v` always
6. Verification (manual, recorded in AI log): clean clone in a temp dir → `cp .env.example .env && docker compose up --build -d` → `curl -i /health/live`
   and `/health/ready` = `200` with `X-Request-Id`; `docker compose ps` shows both healthy; container runs as `node`; `docker compose stop api` exits
   on SIGTERM within the grace period (exit code 143 — Nest re-raises the signal after closing; 137 would mean a forced kill); image size noted

**Tests:** no new Jest tests — AC-25 behaviour is already covered by `test/http-foundation.e2e.int-spec.ts`; this feature's check is the Compose smoke
run (CI job `compose-smoke` + manual run in step 6).

**New dependencies:** none (Docker images only: `node:24-alpine`, `postgres:17-alpine`)

**Order:** 1 → 2 (build image alone first) → 3 → 6 → 5 → 4

**Open questions:** none

**Decisions (2026-12-22):**

- Base image `node:24-alpine`; missing Alpine packages are installed when a feature needs them (rejected: `node:24-bookworm-slim` proposed by AI)
- CI job `compose-smoke` builds the stack and checks `/health/live` and `/health/ready`
- `postgres` port published to the host by default (`${POSTGRES_PORT:-5432}`)
- `.dockerignore` lives in `api/` (build context); feature spec path corrected

**AI log:**

- Rejected proposal: AI proposed `node:24-bookworm-slim` (glibc / OpenSSL for Prisma) | engineer chose `node:24-alpine`, adding packages when needed | fix: plan updated
- Plan expected exit code 0 on `docker compose stop api`; actual 143 | detected by: manual Compose run | fix: none needed — Nest's shutdown hooks close the app and re-raise SIGTERM (graceful; 137 would be a forced kill); plan corrected
- Combined write-file + `rm -rf` + clone shell command was blocked by the permission check | detected by: tool denial | fix: compose file written with the editor tool; clean clone made in the session scratchpad
- Verified (2026-12-22): clean clone → `cp .env.example .env && docker compose up --build -d --wait` → both healthy; `/health/live`, `/health/ready` 200 with `X-Request-Id`; unknown route 404 `ROUTE_NOT_FOUND`; JSON logs with `requestId`; container user `node`; image 207 MB, no dev dependencies
- Engineer asked to stop logging `/health/*` (Docker healthcheck wrote a line every 10 s) | AI chose pino-http `customLogLevel` (decided when the response finishes) over `autoLogging.ignore` (decided at request start, would also hide a failing probe) | fix: successful `/health/*` → `silent`, failures still logged; unit + e2e tests
- AI typed test fakes as `IncomingMessage` / `ServerResponse` casts | detected by: `yarn lint` (`no-unsafe-class-instance-assignment`) | fix: `requestLogLevel` takes `Pick<…, 'url'>` / `Pick<…, 'statusCode'>`
