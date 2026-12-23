---
name: release-readiness-decisions
description: Engineer decisions from the release-readiness feature (latency targets, coverage measurement) not to re-raise as findings
metadata:
  type: project
---

Engineer decisions in `release-readiness` (2026-12-23):

- spec §7 latency targets are missed at 20 concurrent requests (POST p95 230–574 ms, reads 87–160 ms; CPU-bound `freeSlots` /
  availability, tracing ~+30 %, bookings serialised per dealership by ADR-0009). Decision: report only (README §3 + AI log), no code
  change. Flag only docs that still claim the targets are met (e.g. system-design §11.2).
- Coverage measured via `yarn test:cov` (unit + int merged): `modules/appointments` 99.55 % lines. A missing `coverageThreshold` vs
  ADR-0006 was raised as MAJOR in the full-codebase review; check the user's answer before re-raising.

**Why:** caller stated these as made decisions.
**How to apply:** in later reviews, do not ask for performance fixes; only check that the limitation is documented.
