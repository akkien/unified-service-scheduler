# Appointment Queries

## Overview

Add read endpoints for a single appointment and for a dealership's appointments in a time window.

## Requirements

- `GET /api/v1/appointments/{id}` → `200` with bay, technician, times, status (AC-18)
- Unknown id → `404 APPOINTMENT_NOT_FOUND`; malformed id → `400` (AC-18)
- `GET /api/v1/appointments?dealershipId&from&to&status` returns only that dealership's appointments overlapping `[from, to)`, sorted by start (AC-19)
- `status` filter works; `from ≥ to` or window > 31 days → `400` (AC-19)

## Constraints

- ADR-0007: window is half-open `[from, to)`, timestamps with offset, responses in UTC

## Notes

- Files: `api/src/modules/appointments/dto/list-appointments.query.ts`, controller + repository additions, e2e tests
- Uses the `(dealership_id, start_at)` index (system-design §7)
