# syntax=docker/dockerfile:1
# Demo page (spec AC-27, ADR-0004): Vite build, then static files served by nginx (Compose profile `demo`).
# VITE_API_URL is compiled into the bundle: it must be a URL the *browser* can reach (the API's host port), not the Compose service name.

FROM node:24-alpine AS build
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /app
COPY package.json yarn.lock .yarnrc.yml ./
RUN --mount=type=cache,target=/root/.yarn/berry/cache \
    yarn install --immutable
COPY . .
ARG VITE_API_URL=http://localhost:3000
ENV VITE_API_URL=$VITE_API_URL
RUN yarn build

FROM nginx:1.28-alpine AS runtime
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
