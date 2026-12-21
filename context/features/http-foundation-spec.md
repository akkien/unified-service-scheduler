# HTTP Foundation

## Overview

Add the cross-cutting HTTP plumbing every endpoint relies on: correlation ids, structured logging, input validation, the RFC 9457 error model and liveness/readiness endpoints.

## Requirements

- Every response carries `X-Request-Id` (echo valid inbound value, else generate UUID) (AC-23)
- Every log line for a request contains the same `requestId` (nestjs-pino) (AC-23)
- Global `ValidationPipe` with whitelist, forbidNonWhitelisted, transform; invalid input → `400 VALIDATION_ERROR` with `errors[]` (AC-14)
- Domain error base class with spec `code`; global filter returns `application/problem+json` incl. `requestId`, no stack traces (FR-9)
- Unknown route returns problem+json `404` (FR-9)
- `GET /health/live` → `200`; `GET /health/ready` stubbed until the database exists (AC-25)

## Constraints

- ADR-0005: pino JSON logs to stdout, correlation via `X-Request-Id`, no PII beyond ids

## Notes

- Files: `api/src/common/correlation/`, `api/src/common/errors/`, `api/src/common/filters/problem-details.filter.ts`, `api/src/observability/logger/`, `api/src/modules/health/`
- Tests: unit — filter mapping, correlation id echo/generation; e2e — `/health/live`, unknown route body has `requestId`, validation error shape
- `/health/ready` gets its real DB check in `database-schema`
