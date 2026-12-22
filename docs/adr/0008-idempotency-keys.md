# ADR-0008: Idempotent appointment creation via `Idempotency-Key`

- **Status:** Accepted (2026-12-20)

## Context
A client that times out on `POST /appointments` cannot know whether the booking happened; retrying may create a
second appointment for the same vehicle at another bay/technician (spec US-5, FR-7, AC-17).

## Decision
- Optional `Idempotency-Key` header on `POST /appointments`.
- Store `idempotency_key` (UNIQUE, nullable) and `request_hash` (SHA-256 of the canonical JSON body) on the `appointment` row, written in the same transaction as the insert.
- Before processing: look up the key → same hash: replay stored appointment (`201`, `Idempotent-Replayed: true`); different hash: `422 IDEMPOTENCY_KEY_REUSED`.
- Concurrent duplicates: the loser hits the UNIQUE constraint (`P2002`), then re-reads and replays.
- Only successful creations store a key; failed requests may be retried with the same key.

## Alternatives considered
- **Separate `idempotency_record` table storing full responses:** generic for many endpoints, more code; only one endpoint needs it now.
- **Natural-key dedupe (vehicle + start):** already enforced by the vehicle exclusion constraint, but it returns `409`, not the original result.
- **No idempotency:** simpler, weaker reliability story.

## Consequences
- + Safe retries with ~one table column pair and a unique index.
- − Keys are kept indefinitely (retention out of scope); key scope is global, not per client (no auth yet).

## Implementation note (2026-12-22)

Decision unchanged. With [ADR-0009](0009-serialise-bookings-with-advisory-locks.md), two concurrent requests with the same key and body take
the same dealership and vehicle locks, so the second one runs only after the first has committed and would fail the vehicle check
(`409 VEHICLE_ALREADY_BOOKED`) before reaching the insert. The key is therefore looked up again inside the booking transaction, right after
the locks, and replayed there. The `P2002` re-read stays for the same key used with another body at another dealership / vehicle (different
locks).

"Canonical JSON body" in the Decision means the parsed body re-serialised compactly in the client's field order (spec FR-7, engineer
decision 2026-12-22): whitespace does not matter, field order and values do. There is no semantic normalisation (no sorted keys, no
lower-cased UUIDs, no comparison of `startTime` as an instant).
