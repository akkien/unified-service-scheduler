# API Docs and Client Harness

## Overview

Complete the client harness that stands in for the booking UI in this release: accurate OpenAPI docs, a runnable `.http` file and a concurrency script, all verified against the seeded Compose stack.

## Requirements

- Swagger docs complete for every endpoint, DTO, success and problem+json error response, with examples (FR-1 – FR-10) — each endpoint feature
  already ships its docs (set up in `booking-endpoint`); here: audit for gaps and examples
- e2e test checks `/docs-json` lists every endpoint (FR-10)
- `docs/api/examples.http` reproduces every scenario it lists on a freshly seeded stack (ADR-0004 client harness)
- `scripts/concurrent-booking.sh` (curl + `xargs -P`) demonstrates parallel same-slot booking manually (ADR-0004 client harness)
- README run / test / demo instructions verified on a clean clone (spec §8)

## Constraints

- ADR-0004: Swagger UI + `examples.http` are the required client; OpenAPI generated from code

## Notes

- Update `@day` in `examples.http` to a future Monday within 90 days before a demo
