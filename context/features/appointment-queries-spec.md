# Appointment Queries

## Overview

Add read endpoints for a single appointment and for a dealership's appointments in a time window, with optional filters so a service manager can
query the schedule freely.

## Requirements

- `GET /api/v1/appointments/{id}` → `200` with bay, technician, times, status (AC-18)
- Unknown id → `404 APPOINTMENT_NOT_FOUND`; malformed id → `400` (AC-18)
- `GET /api/v1/appointments?dealershipId&from&to` returns only that dealership's appointments **starting** in `[from, to)` (end time not considered),
  sorted by start, then id (AC-19, FR-5)
- Optional filters, one value each, combined with AND: `status`, `serviceTypeId`, `serviceBayId`, `technicianId`, `customerId`, `vehicleId` (AC-19)
- `from ≥ to`, window > 31 days or malformed values → `400`; unknown dealership → `404 DEALERSHIP_NOT_FOUND`; a filter id matching nothing → `200`
  with an empty list (AC-19)

## Constraints

- ADR-0007: window is half-open `[from, to)`, timestamps with offset, responses in UTC

## Notes

- Files: `api/src/modules/appointments/dto/list-appointments.query.ts`, controller + repository additions, e2e tests
- Uses the `(dealership_id, start_at)` index (system-design §3.2, §7)
- Decided 2026-12-22 by the engineer: filter on start only (not overlap); the extra filters; unknown dealership → `404`; tie-break by id
