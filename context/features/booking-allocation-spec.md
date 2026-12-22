# Booking Allocation

## Overview

Implement the booking service and repository: resolve references, apply the FR-2 evaluation order, select a free bay and a free qualified technician inside one transaction, and retry on concurrent conflicts.

## Requirements

- Unknown dealership / service type / customer / vehicle → matching `*_NOT_FOUND` (AC-15)
- Vehicle not owned by customer → `VEHICLE_NOT_OWNED_BY_CUSTOMER` (AC-16)
- No technician at the dealership qualified at all → `SERVICE_NOT_SUPPORTED_AT_DEALERSHIP` (AC-08)
- Vehicle with an overlapping confirmed appointment (any dealership) → `VEHICLE_ALREADY_BOOKED` (AC-09)
- Only resources of the requested dealership are considered (AC-07)
- Resources busy during any part of `[start, end)` are not eligible (AC-03)
- Only technicians qualified for the service type are assigned (AC-02)
- No free bay → `NO_BAY_AVAILABLE`; bay free but no qualified technician free → `NO_QUALIFIED_TECHNICIAN_AVAILABLE` (AC-05, AC-06)
- Success persists a `CONFIRMED` appointment with `end = start + duration`, lowest-`code` bay and technician (AC-01)
- On `23P01`, roll back and re-select up to `BOOKING_MAX_ALLOCATION_ATTEMPTS`; then FR-3 decides the error (FR-3)
- Detect conflicts only through `mapPrismaError()` (`overlap` / `unique`); log each retry with `attempt` and the `dbMessage` it returns. Derive the conflicting
  resource (bay / technician / vehicle, or `unknown`) from the re-selection — the previously chosen bay / technician no longer free, or step 7 finds the vehicle booked —
  for logs and the per-resource retry metric (`metrics`); never parse the database message (decision in `constraint-error-mapping`, ADR-0002 / ADR-0003 notes)

## Constraints

- ADR-0003: selection + insert in one `READ COMMITTED` transaction; exclusion constraints are the final guard; bounded retry
- ADR-0007: time rules from `scheduling-rules`, evaluated in the dealership time zone

## Notes

- Files: `api/src/modules/appointments/booking.service.ts`, `appointments.repository.ts`, `appointments.module.ts`
- Tests: integration (service + repository against Testcontainers) per FR-2 step; HTTP-level tests come in `booking-endpoint`
- Allocation order: lowest `code` first (spec A-09)
