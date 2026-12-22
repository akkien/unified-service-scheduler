# Current Feature: Scheduling Rules

## Status

In Progress

## Goals

- Half-open interval `[start, end)` with `overlaps` and `addMinutes`; full overlap matrix tested (AC-03)
- Touching intervals do not overlap (AC-04)
- Start ≤ now → `START_TIME_IN_PAST`; now < start < now + lead time (default 30 min) → `START_TIME_TOO_SOON`; start > now + horizon (absolute
  90 × 24 h) → `START_TIME_TOO_FAR`; exact boundaries tested (AC-13, A-15)
- Start not on a 15-minute boundary in **dealership local time** (incl. seconds / ms, requests at odd offsets like `+05:30` or `+02:00`) → `START_TIME_NOT_ALIGNED` (AC-13, A-13)
- Appointment must fit inside the opening interval of its local start date; ending exactly at closing is OK; starting before opening, ending after closing,
  closed weekday and crossing midnight rejected; DST-change dates tested → `OUTSIDE_OPENING_HOURS` (AC-12, A-12)
- Rules evaluated in FR-2 step 5 order (past → too soon → too far → not aligned → opening hours); first failure wins (FR-2)
- Domain error classes carry the spec codes and statuses (`422`); a test checks them against the spec error catalogue (FR-9)
- Pure, framework-free code in `modules/appointments/domain/` with 100 % branch coverage; "now" is a parameter (from the injected `Clock`, ADR-0007)

## Notes

**Spec:** `context/features/scheduling-rules-spec.md`

**ACs:** AC-03, AC-04 (interval maths — the resource-level behaviour is proved again in `booking-allocation`), AC-12, AC-13 (domain part — "`startTime`
without offset → `400`" is DTO validation in `booking-endpoint`). Also FR-2 step 5, FR-9, A-12, A-13, A-15.

**ADRs:**

- ADR-0007 — store / compare in UTC; half-open intervals everywhere; Luxon for dealership-zone rules (`setZone`); "now" only from the injected `Clock`;
  never mix Luxon and `Date` arithmetic in one computation

**Plan** (`api/src/modules/appointments/domain/`, no Nest / Prisma imports):

1. `interval.ts` — `class Interval { start: Date; end: Date }` (immutable, `end > start` enforced), `Interval.ofDuration(start, minutes)`,
   `overlaps(other)` = `a.start < b.end && b.start < a.end`, `addMinutes(n)`; plain epoch-ms arithmetic (no Luxon here)
2. `opening-hours.ts` — `interface OpeningHours { weekday: 1–7; opensAt: 'HH:mm'; closesAt: 'HH:mm' }` (same shape as the API, FR-8);
   `fitsOpeningHours(interval, hours[], timeZone): boolean` via Luxon: local date of `start`, find that weekday's entry, build local open / close instants
   on that date (`DateTime.fromObject(…, { zone })`), require `open ≤ start` and `end ≤ close` (compared as instants, so DST days are correct)
3. `time-policy.ts` — `assertBookableTime({ interval, now, timeZone, openingHours, minLeadMinutes, horizonDays, granularityMinutes })`: throws the first
   failing rule in FR-2 step 5 order; past = `start ≤ now`; too soon = `start < now + minLead` (exactly `now + minLead` is OK); too far =
   `start > now + horizonDays × 24 h` (absolute ms, no zone); alignment = local `minute % granularity === 0 && second === 0 && millisecond === 0` in the dealership zone
4. `errors.ts` — one class per code: `StartTimeInPastError`, `StartTimeTooSoonError`, `StartTimeTooFarError`, `StartTimeNotAlignedError`, `OutsideOpeningHoursError` (extend the framework-free
   `DomainError`, status `422`); codes added to `ERROR_CODES`
5. Config: add `BOOKING_MIN_LEAD_MINUTES` (non-negative int, default 30; `0` disables the rule) to `env.schema.ts` + its spec (`.env.example` already
   updated); `BOOKING_SLOT_GRANULARITY_MINUTES` must divide 60 (review NIT)
6. No wiring yet — `booking-allocation` calls `assertBookableTime` with `clock.now()` and the config values (`BOOKING_MIN_LEAD_MINUTES`,
   `BOOKING_HORIZON_DAYS`, `BOOKING_SLOT_GRANULARITY_MINUTES`)

**Tests** (co-located unit tests, fixed instants — no system clock):

- `interval.spec.ts`: `AC-03 overlaps at the end / at the start / contained / containing / identical`; `AC-04 touching intervals (before / after) do not overlap`;
  `addMinutes`, `ofDuration`; rejects `end ≤ start`
- `time-policy.spec.ts` (London dealership, opening hours Mon–Fri 08:00–18:00, Sat 08:00–12:00, Sun open only in the DST fixtures):
  - `AC-13 start == now → START_TIME_IN_PAST`; `start = now + 1 ms` passes the past rule
  - `AC-13 start exactly at now + 30 min passes (08:15 slot booked at 07:45:00.000); one ms later now → START_TIME_TOO_SOON`; lead time 0 → only the
    past rule applies; the same boundary pair for `BOOKING_MIN_LEAD_MINUTES` = 60 and 1440 (24 h)
  - `AC-13 start exactly at now + 90 × 24 h passes; one ms later → START_TIME_TOO_FAR` (incl. a window crossing a DST change)
  - `AC-13 09:10 / 09:00:30 / 09:00:00.001 local → START_TIME_NOT_ALIGNED`; `AC-13 a request at +02:00 for a London dealership is aligned in London time`;
    `AC-13 a +05:30 request that is on a local 15-minute boundary passes`; a dealership in a `+05:45` zone (Asia/Kathmandu) aligns on local minutes; aligned / not aligned cases for
    `BOOKING_SLOT_GRANULARITY_MINUTES` = 10 and 30 (incl. a `+05:30` request at 30)
  - `AC-12 17:00–18:00 ends exactly at closing → ok`; `17:30–18:30 → OUTSIDE_OPENING_HOURS`; `07:45 start → OUTSIDE_OPENING_HOURS`; `Sunday → OUTSIDE_OPENING_HOURS`;
    crossing midnight → rejected
  - `AC-12 DST start (2027-03-28, London): 09:00 local = 08:00Z fits; 17:30 local + 60 min → outside`; same for DST end (2027-10-31)
  - `FR-2 order: a start that is both in the past and unaligned → START_TIME_IN_PAST` (and the other pairs)
- `errors.spec.ts`: `FR-9 each scheduling error has the spec code and status 422` — reads the catalogue table in `docs/spec.md` to compare

**New dependencies** (confirm at `/feature start`):

- Runtime `luxon` 3.7.2, dev `@types/luxon` 3.7.6 — chosen in ADR-0007 (alternatives there: native `Date` + `Intl`, `date-fns-tz`; Temporal is not available
  in Node 24 — `globalThis.Temporal` is `undefined`, checked)

**Order:** 1 → 4 → 5 → 2 → 3 (tests first in each step)

**Decisions** (recorded in `docs/spec.md` A-15, A-20, FR-2, AC-13, error catalogue):

1. Horizon = absolute 90 × 24 h from now (not calendar days in the dealership zone)
2. One error class per code
3. New minimum lead time rule: `start ≥ now + 30 min` (env `BOOKING_MIN_LEAD_MINUTES`), new code `START_TIME_TOO_SOON` (`422`), checked right after
   `START_TIME_IN_PAST`

**AI log:**

- Missed at load: the spec allowed booking a slot up to 1 ms before it starts (no preparation time). User raised it; added a 30-min minimum
  lead time with `START_TIME_TOO_SOON` (spec A-15 / AC-13 updated)
- Malformed `HH:mm` passed `NaN` to `DateTime.fromObject`, which throws Luxon's `InvalidArgumentError` instead of returning an invalid DateTime |
  unit test (expected `RangeError`) | validate the `HH:mm` format before calling Luxon
- `if (!value.isValid)` does not narrow `DateTime<boolean>` to `DateTime<true>` in @types/luxon | typecheck | small `isValidDateTime` type guard
- `invalidExplanation ?? 'unknown reason'` left a branch no input can reach (100 % branch goal) | coverage report | use `invalidReason`
- Review NITs (all fixed): spec A-20 did not say lead time 0 disables the rule; granularity not dividing 60 (e.g. 45) gave odd minute-of-day slots →
  env schema now only accepts divisors of 60; `weekday: number` → `IsoWeekday` union
- Used Zod's deprecated `refine(..., { message })` | lint (`no-deprecated`) | Zod 4 `{ error }`
