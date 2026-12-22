import type { Client } from 'pg';
import { IDS, insertReferenceData } from '../db/fixtures';

/**
 * Booking scenario on top of test/db/fixtures.ts:
 * - D1: BAY-1..3; TECH-0 (unqualified, lowest code), TECH-1, TECH-2 (qualified for OIL, QUICK, LONG)
 * - D2: BAY-1, TECH-1 (qualified for OIL and BRAKES)
 * - BRAKES: nobody at D1 is qualified (AC-08)
 * - customer 2 owns vehicle 3 (AC-16); vehicle 4 is a spare vehicle of customer 1 for blocking rows
 * - both dealerships open Mon–Fri 08:00–18:00, Europe/London
 */
export const BOOKING_IDS = {
  ...IDS,
  d1Bay3: '50000000-0000-4000-8000-000000000004',
  d1TechUnqualified: '60000000-0000-4000-8000-000000000004',
  quickService: '20000000-0000-4000-8000-000000000002',
  longService: '20000000-0000-4000-8000-000000000003',
  brakesService: '20000000-0000-4000-8000-000000000004',
  customer2: '30000000-0000-4000-8000-000000000002',
  vehicle3: '40000000-0000-4000-8000-000000000003',
  vehicle4: '40000000-0000-4000-8000-000000000004',
  unknown: '99999999-0000-4000-8000-000000000000',
} as const;

const B = BOOKING_IDS;

export async function insertBookingReferenceData(client: Client): Promise<void> {
  await insertReferenceData(client);
  await client.query(
    `INSERT INTO service_bay (id, dealership_id, code, name) VALUES ($1, $2, 'BAY-3', 'Bay 3')`,
    [B.d1Bay3, B.d1],
  );
  await client.query(
    `INSERT INTO technician (id, dealership_id, code, name) VALUES ($1, $2, 'TECH-0', 'Apprentice')`,
    [B.d1TechUnqualified, B.d1],
  );
  await client.query(
    `INSERT INTO service_type (id, code, name, duration_minutes) VALUES
       ($1, 'QUICK', 'Quick check', 30), ($2, 'LONG', 'Major service', 120), ($3, 'BRAKES', 'Brakes', 60)`,
    [B.quickService, B.longService, B.brakesService],
  );
  await client.query(
    `INSERT INTO technician_qualification (technician_id, service_type_id)
     SELECT t, s FROM unnest($1::uuid[]) AS t CROSS JOIN unnest($2::uuid[]) AS s`,
    [
      [B.d1Tech1, B.d1Tech2],
      [B.oilService, B.quickService, B.longService],
    ],
  );
  await client.query(
    `INSERT INTO technician_qualification (technician_id, service_type_id) VALUES ($1, $2), ($1, $3)`,
    [B.d2Tech1, B.oilService, B.brakesService],
  );
  await client.query(
    `INSERT INTO opening_hours (dealership_id, weekday, opens_at, closes_at)
     SELECT d, w, '08:00', '18:00' FROM unnest($1::uuid[]) AS d CROSS JOIN generate_series(1, 5) AS w`,
    [[B.d1, B.d2]],
  );
  await client.query(
    `INSERT INTO customer (id, name, email) VALUES ($1, 'Grace', 'grace@example.com')`,
    [B.customer2],
  );
  await client.query(
    `INSERT INTO vehicle (id, customer_id, vin, make, model) VALUES
       ($1, $3, 'VIN0000000000003', 'Ford', 'Focus'), ($2, $4, 'VIN0000000000004', 'VW', 'Up')`,
    [B.vehicle3, B.vehicle4, B.customer2, B.customer],
  );
}
