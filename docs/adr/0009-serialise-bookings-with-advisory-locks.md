# ADR-0009: Serialise bookings per dealership and vehicle with transaction-scoped advisory locks

- **Status:** Accepted (2026-12-22). Amends [ADR-0003](0003-double-booking-prevention.md): its exclusion constraints stay the final guard; this
  ADR reverses its rejection of a per-dealership advisory lock.

## Context

ADR-0003 relied on optimistic allocation: select free candidates, insert, retry on `23P01`. The AC-11 concurrency test (20 parallel requests for one
slot, 10 rounds) showed that this is not enough. About one run in four returned `500`s:

- Two inserts that conflict on the **same** exclusion constraint (same bay, or same technician, overlapping time) each write their row and then wait
  for the other's uncommitted row. PostgreSQL detects the cycle only after `deadlock_timeout` (1 s) and aborts one with `40P01` (Prisma `P2034`),
  which is not a mapped conflict, so the client gets `500`.
- During that second, connections stay held. The pool of 10 runs dry and the cascade adds pool, `maxWait` (`P2028`) and transaction timeouts.
  In one run only one of two free slots was booked.

Bookings per dealership are low-volume (a few per minute at most, entered by staff — spec A-01), so throughput per dealership does not need parallel
inserts.

## Decision

- Each allocation attempt runs in one `READ COMMITTED` transaction that **first** sets a transaction-local `lock_timeout` of 4 s and then takes two
  transaction-scoped advisory locks, always in this order, each in its own key space:
  1. `pg_advisory_xact_lock(1, hashtext(<dealership id>))`
  2. `pg_advisory_xact_lock(2, hashtext(<vehicle id>))`
- A lock wait longer than `lock_timeout` fails on the server with `55P03`, which frees the connection before Prisma's 5 s interactive-transaction
  timeout. It is mapped to `lock-timeout` and answered with `409 CONCURRENT_BOOKING_CONFLICT` (the slot could not be secured; the client may retry),
  without another attempt.
- Then FR-2 steps 7–9 and the insert run as before. The locks are released at commit / rollback.
- The dealership lock serialises bookings that compete for the same bays and technicians. The vehicle lock covers A-18, which applies across
  dealerships. The fixed order (dealership, then vehicle) means two bookings can never wait on each other in a cycle.
- The exclusion constraints (ADR-0003) and the bounded retry stay in place as the final guard, for writes that bypass the service (manual SQL, future
  code paths).

## Alternatives considered

- **Row locks `SELECT … FOR UPDATE` on vehicle, bay and technician in a fixed order:** no deadlock, and bookings of different bays at one dealership
  could still run in parallel. More queries and more code for throughput this system does not need. Revisit if one dealership's booking rate grows.
- **Treat deadlocks as conflicts and retry (map `P2034` / `40P01`):** least code, but each deadlock still costs about 1 s with connections held, so
  bursts can still exhaust the pool and return `500`. Treats the symptom.
- **SERIALIZABLE isolation:** rejected in ADR-0003 for the same reasons; it would also need retries on serialisation failures.

## Consequences

- + The AC-11 test passes 20 runs out of 20 (it failed about 1 in 4 before). No deadlocks, no `500`s under contention, and no `23P01` retries in the
  test, because each booking sees the previous one committed.
- + Little code: one repository method, three parameterised statements (`set_config` plus two locks); Prisma cannot express advisory locks, so raw SQL is allowed here
  (coding standards).
- − Bookings at one dealership run one at a time, including ones for different bays. Each holds the lock for a few milliseconds; a burst at one
  dealership waits in line and holds pool connections meanwhile: up to `lock_timeout` (4 s) on the lock once it has a connection, up to Prisma's
  `maxWait` (2 s) for a connection from the pool of 10.
- + Lock waits are bounded on the server (`lock_timeout`), so a burst at one dealership answers `409 CONCURRENT_BOOKING_CONFLICT` instead of holding
  connections until Prisma gives up.
- − A hash collision between two dealerships (or two vehicles) only makes unrelated bookings wait for each other; it never changes a result. The two
  key spaces keep a dealership key from ever matching a vehicle key, so the lock order cannot be broken.
