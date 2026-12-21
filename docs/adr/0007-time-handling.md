# ADR-0007: Time handling — UTC storage, half-open intervals, Luxon for dealership time zones

- **Status:** Accepted (2026-12-20)

## Context
Opening hours and 15-minute alignment are local-time rules (spec A-11 – A-13), while overlap must be computed on
absolute instants. DST changes and non-hour offsets (e.g. `+05:30`) are classic sources of bugs.

## Decision
- Persist `start_at`/`end_at` as `timestamptz`; all comparisons and overlap checks in UTC.
- All intervals are half-open `[start, end)` in code and SQL.
- API accepts ISO-8601 strings with an explicit offset or `Z` only; responses use UTC `Z` and include the dealership `timeZone`.
- Use **Luxon** (`DateTime.fromISO(..., { setZone: true })`, `.setZone(dealership.timeZone)`) for local-time rules; opening hours stored as local `TIME` + ISO weekday.
- A `Clock` provider supplies "now" (system clock in prod, fixed clock in tests).

## Alternatives considered
- **Native `Date` + `Intl`:** no safe zone arithmetic; error-prone around DST.
- **date-fns-tz:** workable, but Luxon's zone-aware immutable `DateTime` is clearer for these rules.
- **Temporal API:** not yet universally available in Node LTS without a polyfill.

## Consequences
- + Unambiguous storage; local rules are explicit and unit-testable (incl. DST dates).
- − One extra dependency; must never mix Luxon and `Date` arithmetic in domain code.
