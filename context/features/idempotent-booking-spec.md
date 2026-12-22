# Idempotent Booking

## Overview

Support an optional `Idempotency-Key` header on `POST /appointments` so clients can retry safely after a timeout.

## Requirements

- Same key + same body twice → both `201`, same appointment id, second has `Idempotent-Replayed: true`, one DB row (AC-17)
- Same key + different body → `422 IDEMPOTENCY_KEY_REUSED` (AC-17)
- Two concurrent requests with the same key → one appointment; loser replays the winner (AC-17)
- A request that failed with 4xx stores no key and can be retried with the same key (AC-17)

## Constraints

- ADR-0008: key + SHA-256 of the body as received (spec FR-7: field order and values count, whitespace does not) stored on the appointment row in
  the same transaction; UNIQUE constraint resolves races

## Notes

- Files: request-hash util (unit-tested), idempotency handling in `BookingService`, migration for `idempotency_key` / `request_hash` if not created in `database-schema`
- Replay returns the stored appointment even if it was cancelled since (spec FR-7)
