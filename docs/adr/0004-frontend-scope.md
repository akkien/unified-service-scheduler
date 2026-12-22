# ADR-0004: Frontend scope — Swagger UI + examples.http, optional thin React page last

- **Status:** Accepted (2026-12-20)

## Context
This release fully implements the scheduling backend; the client layer is mocked or stubbed until a booking UI is
built. A simple test harness, cURL examples or an API contract is enough to exercise the API, but stakeholder
demos need a convincing walkthrough.

## Decision
1. **Required:** OpenAPI generated from NestJS (`@nestjs/swagger`) served as Swagger UI at `/docs`, plus
   `docs/api/examples.http` covering every AC-relevant scenario, plus a small concurrent-request script.
2. **Optional (stretch feature `demo-web`, only after the non-stretch features of the roadmap are done):** a single-page React + Vite app in `web/` with one booking
   form and result/error display (AC-27). No routing, state library or design system.

## Alternatives considered
- **Swagger/HTTP only:** least effort, but a weaker visual demo.
- **Full React app first:** time taken from the backend quality that matters most in this release (concurrency, tests, observability).
- **Mock server (Prism) from OpenAPI:** unnecessary, the real API is available.

## Consequences
- + Effort goes to the layer in scope; the API contract is always in sync with code.
- + React page, if built, stays tiny and talks to the real API (needs CORS origin config).
- − If time runs out, the demo uses Swagger UI and the `.http` file.

## Implementation note (2026-12-22)

Decision unchanged. The demo page (`demo-web`) is styled with Tailwind CSS (engineer's choice): a utility CSS framework compiled at build time
through its first-party Vite plugin, not a component library or design system, so the page still has no design system, routing or state
library. Its start-time picker uses the stretch availability endpoint (FR-11), so the page needs no time-zone maths.
