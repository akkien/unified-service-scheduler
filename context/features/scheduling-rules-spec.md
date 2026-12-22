# Scheduling Rules

## Overview

Implement the framework-free domain rules for intervals and time: overlap, past/lead time/horizon, 15-minute alignment and opening hours in the dealership's time zone.

## Requirements

- Half-open interval type with `overlaps` and `addMinutes`; full overlap matrix tested (AC-03)
- Touching intervals do not overlap (AC-04)
- Start ≤ now → `START_TIME_IN_PAST`; start < now + lead time → `START_TIME_TOO_SOON`; start > now + horizon → `START_TIME_TOO_FAR` (exact boundaries tested) (AC-13, A-15)
- Start not on a 15-min local boundary (incl. seconds, odd offsets like `+05:30`) → `START_TIME_NOT_ALIGNED` (AC-13)
- Appointment must fit inside the local day's opening interval; ends exactly at close is OK; closed weekday rejected; DST dates tested → `OUTSIDE_OPENING_HOURS` (AC-12)
- Domain error classes carry spec codes; mapping table to HTTP statuses matches the spec catalogue (FR-9)

## Constraints

- ADR-0007: UTC storage, half-open intervals, Luxon for dealership time-zone rules, injected `Clock`

## Notes

- Files: `api/src/modules/appointments/domain/interval.ts`, `time-policy.ts`, `opening-hours.ts`, `errors.ts` (+ co-located `*.spec.ts`)
- Rule order follows FR-2 step 5
- Done when: 100 % branch coverage of `domain/`
