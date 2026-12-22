#!/usr/bin/env bash
# Parallel same-slot booking against the seeded stack (ADR-0004 client harness, spec AC-11 demo).
#
# Riverside has one bay and one technician. The script sends one booking per seeded vehicle (4) for the same slot at the same time
# and expects exactly one 201; the others get 409 (NO_BAY_AVAILABLE, or CONCURRENT_BOOKING_CONFLICT under extreme timing).
# The automated proof is api/test/appointments/concurrency.int-spec.ts; this is a manual demo.
#
# Usage:  DAY=2027-01-11 scripts/concurrent-booking.sh
#   DAY       required: a Monday–Friday in the future and within 90 days (A-15), like @day in docs/api/examples.http
#   TIME      start time, UTC, default 16:00 (Riverside is open 08:00–17:00 London; Tyre replacement takes 45 min;
#             docs/api/examples.http books no Riverside slot at that time)
#   BASE_URL  default http://localhost:3000
# Exit code 0 only when exactly one request was booked. Running it twice for the same slot gives 0 bookings (the slot is taken).
# Needs bash, curl and xargs only.

set -euo pipefail

: "${DAY:?Set DAY to a future weekday within 90 days, e.g. DAY=2027-01-11}"
TIME="${TIME:-16:00}"
BASE_URL="${BASE_URL:-http://localhost:3000}"

# Seed ids: api/prisma/seed-data.ts
DEALERSHIP_RIVERSIDE='10000000-0000-4000-8000-000000000002'
SERVICE_TYRE='20000000-0000-4000-8000-000000000003'
CUSTOMER_1='30000000-0000-4000-8000-000000000001'
CUSTOMER_2='30000000-0000-4000-8000-000000000002'

# "customerId vehicleId" — each vehicle with its owner (A-04).
REQUESTS=(
  "$CUSTOMER_1 40000000-0000-4000-8000-000000000001"
  "$CUSTOMER_1 40000000-0000-4000-8000-000000000002"
  "$CUSTOMER_2 40000000-0000-4000-8000-000000000003"
  "$CUSTOMER_2 40000000-0000-4000-8000-000000000004"
)

# One booking; prints "<status> <code or booked bay>".
book() {
  local customer="$1" vehicle="$2" body response status
  body=$(printf '{"dealershipId":"%s","serviceTypeId":"%s","customerId":"%s","vehicleId":"%s","startTime":"%sT%s:00Z"}' \
    "$DEALERSHIP_RIVERSIDE" "$SERVICE_TYRE" "$customer" "$vehicle" "$DAY" "$TIME")
  response=$(curl -sS -w '\n%{http_code}' -H 'Content-Type: application/json' -d "$body" "$BASE_URL/api/v1/appointments")
  status="${response##*$'\n'}"
  if [[ "$status" == 201 ]]; then
    printf '%s booked %s\n' "$status" "$vehicle"
  else
    printf '%s %s %s\n' "$status" "$(grep -o '"code":"[A-Z_]*"' <<<"$response" | cut -d'"' -f4 || true)" "$vehicle"
  fi
}
export -f book
export DEALERSHIP_RIVERSIDE SERVICE_TYRE DAY TIME BASE_URL

echo "POST ${BASE_URL}/api/v1/appointments x${#REQUESTS[@]} in parallel — Riverside, ${DAY}T${TIME}Z"
results=$(printf '%s\n' "${REQUESTS[@]}" | xargs -P "${#REQUESTS[@]}" -L 1 bash -c 'book "$0" "$1"')
echo "$results"

booked=$(grep -c '^201 ' <<<"$results" || true)
echo "Summary: ${booked} booked, $(( ${#REQUESTS[@]} - booked )) refused"
[[ "$booked" -eq 1 ]]
