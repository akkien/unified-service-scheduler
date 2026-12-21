# Reference Data API

## Overview

Expose read-only endpoints for the seeded reference data so clients (Swagger, `.http`, demo page) can discover ids for booking.

## Requirements

- `GET /api/v1/dealerships` returns dealerships with time zone and opening hours (AC-22)
- `GET /api/v1/service-types` returns code, name, duration (AC-22)
- `GET /api/v1/customers` returns customers with their vehicles (AC-22)
- Returned ids are usable in `POST /appointments` (AC-22)

## Constraints

- ADR-0001: separate `reference-data` module; thin controllers, repository for data access

## Notes

- Files: `api/src/modules/reference-data/`
- Tests: e2e against the seeded Testcontainers DB
- Read-only by design (spec A-05); no CRUD
