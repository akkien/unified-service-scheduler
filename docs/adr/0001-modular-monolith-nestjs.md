# ADR-0001: Modular monolith on NestJS

- **Status:** Accepted (2026-12-20)

## Context
The platform standard for this service is NestJS + PostgreSQL. Service scheduling is one bounded context whose core
invariant — a bay, a technician and a vehicle cannot be double-booked — spans several entities and must hold
transactionally. The priority is clarity and maintainability, not service count.

## Decision
One deployable NestJS application (`api/`) structured as modules per domain area:
`appointments` (booking, cancel, list, idempotency), `reference-data` (dealerships, service types, customers),
`availability` (stretch), `health`, plus shared `prisma`, `observability` and `common` (errors, clock, correlation).
Domain rules live in framework-free `domain/` folders. The app is stateless and can run as N replicas.

## Alternatives considered
- **Microservices (booking / resources / customers):** the core invariant would need distributed coordination (sagas, locks) for no benefit at this scale.
- **Flat NestJS app without module boundaries:** faster initially, but harder to extract services later and harder to review.

## Consequences
- + Single ACID transaction for allocation; simple local dev and testing.
- + Clear seams (modules, repositories) to split later, e.g. a `resources` service, if scale requires.
- − All modules scale together; acceptable for the expected load (spec §7).
