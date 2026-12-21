# Seed Data

## Overview

Create a deterministic, idempotent seed (`api/prisma/seed.ts`) whose fixed UUIDs and scenario let every example in `docs/api/examples.http` reproduce its AC.

## Requirements

- `yarn db:seed` creates the scenario below; re-running it yields the same state (AC-22)
- IDs are fixed UUIDs identical to the variables in `docs/api/examples.http` (AC-22)
- Scenario data lets `examples.http` sections 2–5 reproduce no bay, no qualified technician, unsupported service, ownership mismatch and dealership scope (spec A-05)
- Compose start runs migrations then seed (spec §8)

## Constraints

- ADR-0002: seeding through Prisma's seed workflow

## Notes

### Dealerships

| ID suffix | Name | Time zone | Opening hours (local) | Bays | Technicians |
| --- | --- | --- | --- | --- | --- |
| `…0001` | Northside Motors | Europe/London | Mon–Fri 08:00–18:00, Sat 08:00–12:00, Sun closed | `BAY-01`, `BAY-02` | `TECH-01` (OIL_SERVICE, BRAKE_INSPECTION, TYRE_REPLACEMENT), `TECH-02` (OIL_SERVICE, TYRE_REPLACEMENT) |
| `…0002` | Riverside Auto | Europe/London | Mon–Fri 08:00–17:00 | `BAY-01` | `TECH-01` (all four service types) |

### Service types

| Code | Duration |
| --- | --- |
| `OIL_SERVICE` | 60 min |
| `BRAKE_INSPECTION` | 90 min |
| `TYRE_REPLACEMENT` | 45 min |
| `EV_BATTERY_CHECK` | 120 min (no Northside technician qualified → AC-08) |

### Customers and vehicles

- C1 owns V1, V2; C2 owns V3, V4

### ID prefixes (format `<prefix>0000000-0000-4000-8000-00000000000N`)

- Dealerships `1…`, service types `2…`, customers `3…`, vehicles `4…`, bays `5…`, technicians `6…`
