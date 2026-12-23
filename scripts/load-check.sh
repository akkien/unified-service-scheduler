#!/usr/bin/env bash
# Latency check against the spec §7 performance targets (dev laptop): `POST /appointments` p95 < 300 ms at 20 concurrent
# requests; reads p95 < 100 ms. A repeatable measurement for the first release, not a load test (spec §9).
#
# 1. Finds the first free Northside oil-service slot on each of the next days (GET /availability) until it has one per request.
# 2. Books them all at once: CONCURRENCY parallel POST /appointments, one slot per day, the four seeded vehicles in turn. All
#    target one dealership, so they queue on its advisory lock (ADR-0009): the worst case for booking latency.
# 3. Sends READS read requests, CONCURRENCY at a time, spread over the read endpoints: availability, the appointment list
#    (31-day window), one appointment by id, dealerships, service types, customers.
# Latency is curl's `time_total` per request (client side, includes the local network); p95 is the nearest-rank percentile.
#
# Usage:  scripts/load-check.sh     (on a fresh stack: `docker compose down -v && docker compose up --build -d --wait`)
#   BASE_URL     default http://localhost:3000
#   CONCURRENCY  default 20 (parallel requests per phase; also the number of bookings)
#   READS        default 200
# It books CONCURRENCY appointments; a second run on the same stack can hit 409 VEHICLE_ALREADY_BOOKED, so use a throwaway stack.
# Exit code 0 only when every request succeeded and both p95 values meet their targets. Needs bash, curl, jq and xargs.

set -euo pipefail

BASE_URL="${BASE_URL:-http://localhost:3000}"
CONCURRENCY="${CONCURRENCY:-20}"
READS="${READS:-200}"
API="$BASE_URL/api/v1"
WRITE_TARGET_MS=300
READ_TARGET_MS=100

# Seed ids: api/prisma/seed-data.ts
DEALERSHIP='10000000-0000-4000-8000-000000000001'
SERVICE='20000000-0000-4000-8000-000000000001'
VEHICLES=(
  '30000000-0000-4000-8000-000000000001 40000000-0000-4000-8000-000000000001'
  '30000000-0000-4000-8000-000000000001 40000000-0000-4000-8000-000000000002'
  '30000000-0000-4000-8000-000000000002 40000000-0000-4000-8000-000000000003'
  '30000000-0000-4000-8000-000000000002 40000000-0000-4000-8000-000000000004'
)

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

fail() {
  echo "FAIL: $*" >&2
  exit 1
}

# Nearest-rank p95 of the millisecond values on stdin.
p95() {
  sort -n | awk '{ v[NR] = $1 } END { if (NR == 0) exit 1; r = int(0.95 * NR); if (r < 0.95 * NR) r++; print v[r] }'
}

# One request; prints "<http status> <milliseconds> <endpoint>" (endpoint: path without query, ids as {id}).
# Arguments: method, url, optional JSON body file.
timed() {
  local args=(-sS -o /dev/null -w '%{http_code} %{time_total}' -X "$1" "$2")
  [[ $# -ge 3 ]] && args+=(-H 'Content-Type: application/json' -d "@$3")
  local endpoint="${2#*/api/v1}"
  endpoint="${endpoint%%\?*}"
  [[ "$endpoint" =~ ^/appointments/[0-9a-f-]{36}$ ]] && endpoint='/appointments/{id}'
  curl "${args[@]}" | awk -v e="$1 $endpoint" '{ printf "%s %.1f %s\n", $1, $2 * 1000, e }'
}
export -f timed

# Phase 1: one free slot per day.
day_of() { jq -nr --argjson d "$1" '(now + $d * 86400) | strftime("%Y-%m-%d")'; }
: >"$work/slots"
for offset in $(seq 1 90); do
  [[ $(wc -l <"$work/slots") -ge "$CONCURRENCY" ]] && break
  day=$(day_of "$offset")
  curl -fsS "$API/availability?dealershipId=$DEALERSHIP&serviceTypeId=$SERVICE&date=$day" |
    jq -r --arg day "$day" '.data[0].startTime // empty | "\($day) \(.)"' >>"$work/slots"
done
[[ $(wc -l <"$work/slots") -ge "$CONCURRENCY" ]] || fail "found only $(wc -l <"$work/slots") free days in the 90-day horizon"

# Phase 2: CONCURRENCY bookings at once.
i=0
while read -r day start; do
  read -r customer vehicle <<<"${VEHICLES[$((i % ${#VEHICLES[@]}))]}"
  jq -nc --arg d "$DEALERSHIP" --arg s "$SERVICE" --arg c "$customer" --arg v "$vehicle" --arg t "$start" \
    '{dealershipId: $d, serviceTypeId: $s, customerId: $c, vehicleId: $v, startTime: $t}' >"$work/body-$i.json"
  i=$((i + 1))
done < <(head -n "$CONCURRENCY" "$work/slots")
echo "POST /appointments x$CONCURRENCY in parallel (Northside, one slot per day)"
export API
ls "$work"/body-*.json | xargs -P "$CONCURRENCY" -n 1 bash -c 'timed POST "$API/appointments" "$0"' >"$work/writes"
write_errors=$(awk '$1 != 201' "$work/writes" | wc -l | tr -d ' ')

# Phase 3: READS read requests, CONCURRENCY at a time.
first_day=$(head -1 "$work/slots" | cut -d' ' -f1)
to_day=$(jq -nr --arg d "$first_day" '($d + "T00:00:00Z" | fromdate) + 31 * 86400 | strftime("%Y-%m-%d")')
appointment_id=$(curl -fsS "$API/appointments?dealershipId=$DEALERSHIP&from=${first_day}T00:00:00Z&to=${to_day}T00:00:00Z" |
  jq -r '.data[0].id // empty')
[[ -n "$appointment_id" ]] || fail "no appointment to read back after the bookings"
read_urls=(
  "$API/availability?dealershipId=$DEALERSHIP&serviceTypeId=$SERVICE&date=$first_day"
  "$API/appointments?dealershipId=$DEALERSHIP&from=${first_day}T00:00:00Z&to=${to_day}T00:00:00Z"
  "$API/appointments/$appointment_id"
  "$API/dealerships"
  "$API/service-types"
  "$API/customers"
)
for n in $(seq 0 $((READS - 1))); do echo "${read_urls[$((n % ${#read_urls[@]}))]}"; done >"$work/read-urls"
echo "GET x$READS, $CONCURRENCY at a time (availability, appointment list and by id, reference data)"
xargs -P "$CONCURRENCY" -n 1 bash -c 'timed GET "$0"' <"$work/read-urls" >"$work/reads"
read_errors=$(awk '$1 != 200' "$work/reads" | wc -l | tr -d ' ')

write_p95=$(cut -d' ' -f2 "$work/writes" | p95)
read_p95=$(cut -d' ' -f2 "$work/reads" | p95)
verdict() { awk -v v="$1" -v t="$2" 'BEGIN { print (v < t ? "PASS" : "FAIL") }'; }
write_verdict=$(verdict "$write_p95" "$WRITE_TARGET_MS")
read_verdict=$(verdict "$read_p95" "$READ_TARGET_MS")

echo
printf '%-28s %8s %10s %8s %s\n' 'request' 'count' 'p95 (ms)' 'target' 'result'
printf '%-28s %8s %10s %8s %s\n' "POST /appointments" "$CONCURRENCY" "$write_p95" "<$WRITE_TARGET_MS" "$write_verdict"
printf '%-28s %8s %10s %8s %s\n' "reads" "$READS" "$read_p95" "<$READ_TARGET_MS" "$read_verdict"
for endpoint in $(cut -d' ' -f4 "$work/reads" | sort -u); do
  printf '  %-26s %8s %10s\n' "GET $endpoint" "$(awk -v e="$endpoint" '$4 == e' "$work/reads" | wc -l | tr -d ' ')" \
    "$(awk -v e="$endpoint" '$4 == e { print $2 }' "$work/reads" | p95)"
done
[[ "$write_errors" -eq 0 ]] || echo "  $write_errors booking(s) not 201: $(awk '$1 != 201 { print $1 }' "$work/writes" | sort | uniq -c | xargs)"
[[ "$read_errors" -eq 0 ]] || echo "  $read_errors read(s) not 200: $(awk '$1 != 200 { print $1 }' "$work/reads" | sort | uniq -c | xargs)"

[[ "$write_errors" -eq 0 && "$read_errors" -eq 0 && "$write_verdict" == PASS && "$read_verdict" == PASS ]]
