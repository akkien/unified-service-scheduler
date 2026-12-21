# Appointment Cancellation

## Overview

Let a service advisor cancel a confirmed future appointment, freeing its bay, technician and vehicle slot.

## Requirements

- `POST /api/v1/appointments/{id}/cancel` on a confirmed future appointment → `200`, `status: CANCELLED`, `cancelledAt` set (AC-20)
- The same slot can be booked again right after cancelling (AC-10, AC-20)
- Already cancelled → `409 APPOINTMENT_ALREADY_CANCELLED` (AC-21)
- Start ≤ now → `422 APPOINTMENT_ALREADY_STARTED`; unknown id → `404` (AC-21)
- Two concurrent cancels of the same appointment → exactly one `200`, the other `409`; `cancelledAt` not overwritten (AC-21)

## Constraints

- ADR-0003: the database decides races — cancel is a single conditional `UPDATE … WHERE status = 'CONFIRMED' AND start_at > now`, never read-then-write; exclusion constraints are partial (`WHERE status = 'CONFIRMED'`), so cancelling frees the resources with no extra cleanup
- ADR-0007: "started" is decided with the injected `Clock`

## Notes

- Files: cancel method in `booking.service.ts` (or `cancellation.service.ts`), controller route, e2e tests, concurrent-cancel test in `api/test/appointments/`
- Prisma: `updateMany` with the conditions, then `count === 0` → re-read to pick the error (design: system-design §3.2)
- Concurrent cancel + rebook is not required beyond AC-10/AC-20
