# Demo Web Page (Stretch)

## Overview

A single-page React + Vite app that demonstrates the booking flow against the real API for stakeholder demos.

## Requirements

- Pick dealership, service type, customer/vehicle and start time from reference-data endpoints (AC-27)
- Submit and show the confirmed appointment, or the error `code` / `detail` (AC-27)
- One component test for success and one for error rendering (AC-27)
- API allows the page's origin via `CORS_ORIGINS`; Compose service `web` (AC-27)

## Constraints

- ADR-0004: optional, built last; no routing, state library or design system

## Notes

- Only start after every non-stretch feature except `release-readiness` is complete
- Files: `web/` (Vite + React + TS), CORS config in `api/src/main.ts`, Compose `web` service
