# Booking Concurrency

## Overview

Prove that concurrent requests for the same slot never double-book, at both the API and database level.

## Requirements

- One bay + one qualified technician, 20 concurrent requests (different vehicles) → exactly one `201`, 19 `409` (AC-11)
- Two bays + two qualified technicians → exactly two `201` (AC-11)
- After each run, a SQL check finds no overlapping `CONFIRMED` rows per bay, technician or vehicle (AC-11)
- Test is stable across 10 consecutive local runs (AC-11)

## Constraints

- ADR-0003: correctness comes from exclusion constraints + bounded retry, not in-process locks
- ADR-0006: concurrency tests run against real PostgreSQL via Testcontainers, no sleeps

## Notes

- Files: `api/test/appointments/concurrency.int-spec.ts`
- Acceptable 409 codes: `NO_BAY_AVAILABLE`, `NO_QUALIFIED_TECHNICIAN_AVAILABLE`, `CONCURRENT_BOOKING_CONFLICT`
