#!/usr/bin/env bash
# End-to-end trace check against the Compose stack started with tracing on and `--profile observability` (feature `tracing`, ADR-0005).
#
# Jest cannot run the OpenTelemetry ESM loader that `api/Dockerfile` starts the app with, so this is the check that the real image
# traces: one booking sent with a caller `traceparent` must come back with a `traceresponse` of the same trace, and Jaeger must hold
# that trace as a child of the caller's span, with the Nest handler, `booking.allocate`, Prisma and pg spans inside it. The span id in
# `traceresponse` must be the HTTP server span, tagged with the request's `request.id`.
# Run by the CI `compose` job; locally: `OTEL_SDK_DISABLED=false docker compose --profile observability up --build -d`, then
# `scripts/trace-check.sh`.
#
#   BASE_URL    default http://localhost:3000
#   JAEGER_URL  default http://localhost:16686
# Books the first free Northside oil-service slot in the next 14 days (it changes data; use a throwaway stack).
# Needs bash, curl, jq and openssl.

set -euo pipefail

BASE_URL="${BASE_URL:-http://localhost:3000}"
JAEGER_URL="${JAEGER_URL:-http://localhost:16686}"

# Seed ids: api/prisma/seed-data.ts
DEALERSHIP='10000000-0000-4000-8000-000000000001'
SERVICE='20000000-0000-4000-8000-000000000001'
CUSTOMER='30000000-0000-4000-8000-000000000001'
VEHICLE='40000000-0000-4000-8000-000000000001'

fail() {
  echo "FAIL: $*" >&2
  exit 1
}

# First bookable start time (FR-11) from tomorrow on.
start=''
for offset in $(seq 1 14); do
  day=$(jq -nr --argjson d "$offset" '(now + $d * 86400) | strftime("%Y-%m-%d")')
  start=$(curl -fsS "$BASE_URL/api/v1/availability?dealershipId=$DEALERSHIP&serviceTypeId=$SERVICE&date=$day" |
    jq -r '.data[0].startTime // empty')
  [[ -n "$start" ]] && break
done
[[ -n "$start" ]] || fail "no free slot in the next 14 days"

trace_id=$(openssl rand -hex 16)
parent_id=$(openssl rand -hex 8)
request_id="trace-check-$(openssl rand -hex 4)"
body=$(jq -nc --arg d "$DEALERSHIP" --arg s "$SERVICE" --arg c "$CUSTOMER" --arg v "$VEHICLE" --arg t "$start" \
  '{dealershipId: $d, serviceTypeId: $s, customerId: $c, vehicleId: $v, startTime: $t}')

headers=$(curl -sS -o /dev/null -D - -X POST "$BASE_URL/api/v1/appointments" \
  -H 'Content-Type: application/json' -H "traceparent: 00-$trace_id-$parent_id-01" -H "X-Request-Id: $request_id" -d "$body")
grep -q '^HTTP/[0-9.]* 201' <<<"$headers" || fail "booking at $start was not 201: $(head -1 <<<"$headers")"
traceresponse=$(grep -i '^traceresponse:' <<<"$headers" | tr -d '\r' | awk '{print $2}' || true)
[[ "$traceresponse" =~ ^00-$trace_id-([0-9a-f]{16})-01$ ]] || fail "traceresponse '$traceresponse' does not carry trace $trace_id"
returned_span="${BASH_REMATCH[1]}"
echo "booked $start in trace $trace_id"

# Spans are exported in batches (about every 5 s), and the server span ends last (on response finish): a batch can hold the child spans
# without it. Wait until the trace has the server span.
trace=''
for _ in $(seq 1 30); do
  trace=$(curl -fsS "$JAEGER_URL/api/traces/$trace_id" 2>/dev/null || true)
  [[ -n "$trace" ]] &&
    jq -e '.data[0].spans | any(.operationName == "POST /api/v1/appointments")' <<<"$trace" >/dev/null && break
  trace=''
  sleep 1
done
[[ -n "$trace" ]] || fail "Jaeger has no trace $trace_id with its server span"

names=$(jq -r '.data[0].spans[].operationName' <<<"$trace")
for expected in 'POST /api/v1/appointments' 'AppointmentsController.create' 'booking.allocate' 'prisma:client:operation'; do
  grep -qxF "$expected" <<<"$names" || fail "span '$expected' missing from trace $trace_id"
done
grep -q '^pg\.query' <<<"$names" || fail "no pg.query span in trace $trace_id"

server=$(jq -c '.data[0].spans[] | select(.operationName == "POST /api/v1/appointments")' <<<"$trace")
parent=$(jq -r '.references[] | select(.refType == "CHILD_OF") | .spanID' <<<"$server")
[[ "$parent" == "$parent_id" ]] || fail "server span parent is '$parent', expected the caller span $parent_id"
[[ $(jq -r '.spanID' <<<"$server") == "$returned_span" ]] ||
  fail "traceresponse span $returned_span is not the server span $(jq -r '.spanID' <<<"$server")"
[[ $(jq -r '.tags[] | select(.key == "request.id") | .value' <<<"$server") == "$request_id" ]] ||
  fail "server span is not tagged request.id=$request_id"

echo "OK: trace $trace_id has $(wc -l <<<"$names" | tr -d ' ') spans under the caller span"
