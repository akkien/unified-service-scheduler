# Availability Endpoint (Stretch)

## Overview

Return bookable start times for a dealership, service type and local date, consistent with what booking would accept.

## Requirements

- `GET /api/v1/availability?dealershipId&serviceTypeId&date=YYYY-MM-DD` returns 15-min-grid start times (FR-11)
- Returned slots pass FR-2 steps 5–9 (ignoring vehicle); busy or out-of-hours slots are absent (AC-26)
- e2e consistency test: booking any returned slot succeeds on an otherwise idle DB (AC-26)

## Constraints

- ADR-0007: slots generated in dealership local time, returned in UTC + time zone

## Notes

- Only start after every non-stretch feature except `release-readiness` is complete
- Files: `api/src/modules/availability/` reusing `scheduling-rules` and repository overlap queries (one range query per resource type per day)
