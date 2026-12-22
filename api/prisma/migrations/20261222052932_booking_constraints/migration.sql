-- Hand-written constraints Prisma's schema language cannot express (ADR-0002, ADR-0003, system-design §7).
-- Constraint names are stable: error mapping (feature `constraint-error-mapping`) matches on them.

-- Equality on uuid inside a GiST exclusion constraint needs btree_gist.
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Check constraints
ALTER TABLE "appointment"
  ADD CONSTRAINT "appointment_end_after_start" CHECK ("end_at" > "start_at"),
  ADD CONSTRAINT "appointment_status_valid" CHECK ("status" IN ('CONFIRMED', 'CANCELLED'));

ALTER TABLE "service_type"
  ADD CONSTRAINT "service_type_duration_positive" CHECK ("duration_minutes" > 0);

ALTER TABLE "opening_hours"
  ADD CONSTRAINT "opening_hours_closes_after_opens" CHECK ("closes_at" > "opens_at"),
  ADD CONSTRAINT "opening_hours_weekday_iso" CHECK ("weekday" BETWEEN 1 AND 7);

-- No two CONFIRMED appointments may overlap on the same bay, technician or vehicle (AC-11).
-- Half-open ranges '[)' make back-to-back bookings legal (AC-04); the partial WHERE ignores CANCELLED rows (AC-10).
ALTER TABLE "appointment"
  ADD CONSTRAINT "appointment_no_bay_overlap" EXCLUDE USING gist (
    "service_bay_id" WITH =,
    tstzrange("start_at", "end_at", '[)') WITH &&
  ) WHERE ("status" = 'CONFIRMED'),
  ADD CONSTRAINT "appointment_no_technician_overlap" EXCLUDE USING gist (
    "technician_id" WITH =,
    tstzrange("start_at", "end_at", '[)') WITH &&
  ) WHERE ("status" = 'CONFIRMED'),
  ADD CONSTRAINT "appointment_no_vehicle_overlap" EXCLUDE USING gist (
    "vehicle_id" WITH =,
    tstzrange("start_at", "end_at", '[)') WITH &&
  ) WHERE ("status" = 'CONFIRMED');
