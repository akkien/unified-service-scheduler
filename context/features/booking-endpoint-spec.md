# Booking Endpoint

## Overview

Expose `POST /api/v1/appointments` with a validated DTO and prove every booking AC at the HTTP level.

## Requirements

- `CreateAppointmentDto`: UUID ids, `startTime` ISO-8601 with mandatory offset; no offset → `400` (AC-13, AC-14)
- Missing field, bad UUID, unparsable date, unknown property → `400 VALIDATION_ERROR` with `errors[]` (AC-14)
- Valid request → `201`, body per FR-1, `Location` header (AC-01)
- HTTP-level tests for qualification, overlap, boundaries, no bay, no technician, scope, unsupported service, vehicle double booking, cancelled rows (AC-02 – AC-10)
- HTTP-level tests for opening hours and time rules, incl. `START_TIME_TOO_SOON` (AC-12, AC-13)
- `docs/api/examples.http`: add a `START_TIME_TOO_SOON` request with a start relative to now (e.g. VS Code REST Client
  `{{$datetime iso8601 10 m}}`; check JetBrains HTTP Client support) and run the booking examples against the real endpoint (AC-13)
- HTTP-level tests for unknown references and ownership (AC-15, AC-16)
- Swagger: install `@nestjs/swagger`, serve `/docs` (FR-10); document this endpoint (DTO, `201`, errors) and back-fill the existing endpoints (FR-1, ADR-0004)

## Constraints

- ADR-0003: controller delegates to `BookingService`; no allocation logic in the controller
- ADR-0004: DTOs double as the OpenAPI contract
- ADR-0007: responses in UTC `Z` plus the dealership `timeZone`

## Notes

- Files: `api/src/modules/appointments/dto/create-appointment.dto.ts`, `appointments.controller.ts`, `api/test/appointments/create-appointment.e2e.int-spec.ts` (repo naming, picked up by `yarn test:int`)
- AC-10 at HTTP level only needs a pre-inserted `CANCELLED` row; the cancel endpoint comes in `appointment-cancellation`
