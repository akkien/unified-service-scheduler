# syntax=docker/dockerfile:1
# Multi-stage build (spec §8): full deps to build, production deps only at runtime, non-root user.
# Base: node:24-alpine (decision 2026-12-22). Add Alpine packages with `apk add --no-cache` when a feature needs them.
# Prisma 7 needs no native query engine at runtime (driver adapter + query compiler).

FROM node:24-alpine AS base
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /app

# Manifests first: these layers stay cached until the lockfile changes.
FROM base AS deps
COPY package.json yarn.lock .yarnrc.yml ./
RUN --mount=type=cache,target=/root/.yarn/berry/cache \
    yarn install --immutable

FROM deps AS build
COPY . .
# `yarn build` runs `prisma generate` first; the generated client is compiled into dist/.
RUN yarn build

# One-shot runner for Compose: `prisma migrate deploy`, then the idempotent seed (`prisma db seed` → tsx prisma/seed.ts).
# Dev deps include the Prisma CLI and tsx.
FROM deps AS migrate
ENV PATH=/app/node_modules/.bin:$PATH \
    PRISMA_HIDE_UPDATE_MESSAGE=1
COPY prisma ./prisma
COPY prisma.config.ts ./
# The seed imports the generated client; the CLI downloads its native schema engine (linux-musl) on first use —
# do both at build time, as root, so the container can run as `node` (node_modules is root-owned).
RUN prisma generate && prisma version
USER node
CMD ["sh", "-c", "prisma migrate deploy && prisma db seed"]

FROM base AS prod-deps
COPY package.json yarn.lock .yarnrc.yml ./
RUN --mount=type=cache,target=/root/.yarn/berry/cache \
    yarn workspaces focus --all --production

FROM node:24-alpine AS runtime
ENV NODE_ENV=production \
    PORT=3000
WORKDIR /app
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json otel-register.mjs ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT ?? 3000) + '/health/live').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
# Exec form: node is PID 1's child under `init: true` and receives SIGTERM → Nest enableShutdownHooks.
# The OTel ESM hook, then the SDK, load before the app (tracing, ADR-0005); OTEL_SDK_DISABLED=true turns tracing off.
CMD ["node", "--import", "./otel-register.mjs", "--require", "./dist/tracing.js", "dist/main"]
