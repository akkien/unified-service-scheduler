import type { Client } from 'pg';

/** Fixed ids so assertions and error messages are readable. Two dealerships to prove dealership scoping (AC-07). */
export const IDS = {
  d1: '10000000-0000-4000-8000-000000000001',
  d2: '10000000-0000-4000-8000-000000000002',
  d1Bay1: '50000000-0000-4000-8000-000000000001',
  d1Bay2: '50000000-0000-4000-8000-000000000002',
  d2Bay1: '50000000-0000-4000-8000-000000000003',
  d1Tech1: '60000000-0000-4000-8000-000000000001',
  d1Tech2: '60000000-0000-4000-8000-000000000002',
  d2Tech1: '60000000-0000-4000-8000-000000000003',
  oilService: '20000000-0000-4000-8000-000000000001',
  customer: '30000000-0000-4000-8000-000000000001',
  vehicle1: '40000000-0000-4000-8000-000000000001',
  vehicle2: '40000000-0000-4000-8000-000000000002',
} as const;

export async function insertReferenceData(client: Client): Promise<void> {
  await client.query(
    `INSERT INTO dealership (id, name, time_zone) VALUES ($1, 'Northside', 'Europe/London'), ($2, 'Riverside', 'Europe/London')`,
    [IDS.d1, IDS.d2],
  );
  await client.query(
    `INSERT INTO service_bay (id, dealership_id, code, name) VALUES
       ($1, $4, 'BAY-1', 'Bay 1'), ($2, $4, 'BAY-2', 'Bay 2'), ($3, $5, 'BAY-1', 'Bay 1')`,
    [IDS.d1Bay1, IDS.d1Bay2, IDS.d2Bay1, IDS.d1, IDS.d2],
  );
  await client.query(
    `INSERT INTO technician (id, dealership_id, code, name) VALUES
       ($1, $4, 'TECH-1', 'Tech 1'), ($2, $4, 'TECH-2', 'Tech 2'), ($3, $5, 'TECH-1', 'Tech 1')`,
    [IDS.d1Tech1, IDS.d1Tech2, IDS.d2Tech1, IDS.d1, IDS.d2],
  );
  await client.query(
    `INSERT INTO service_type (id, code, name, duration_minutes) VALUES ($1, 'OIL', 'Oil service', 60)`,
    [IDS.oilService],
  );
  await client.query(
    `INSERT INTO customer (id, name, email) VALUES ($1, 'Ada', 'ada@example.com')`,
    [IDS.customer],
  );
  await client.query(
    `INSERT INTO vehicle (id, customer_id, vin, make, model) VALUES
       ($1, $3, 'VIN0000000000001', 'VW', 'Golf'), ($2, $3, 'VIN0000000000002', 'VW', 'Polo')`,
    [IDS.vehicle1, IDS.vehicle2, IDS.customer],
  );
}

export interface AppointmentRow {
  dealershipId: string;
  vehicleId: string;
  serviceBayId: string;
  technicianId: string;
  startAt: string;
  endAt: string;
  status: string;
  idempotencyKey: string | null;
}

/** Default: D1, bay 1, technician 1, vehicle 1, Mon 2027-01-04 09:00–10:00 UTC, CONFIRMED. */
export async function insertAppointment(
  client: Client,
  overrides: Partial<AppointmentRow> = {},
): Promise<string> {
  const row: AppointmentRow = {
    dealershipId: IDS.d1,
    vehicleId: IDS.vehicle1,
    serviceBayId: IDS.d1Bay1,
    technicianId: IDS.d1Tech1,
    startAt: '2027-01-04T09:00:00Z',
    endAt: '2027-01-04T10:00:00Z',
    status: 'CONFIRMED',
    idempotencyKey: null,
    ...overrides,
  };
  const result = await client.query<{ id: string }>(
    `INSERT INTO appointment
       (dealership_id, customer_id, vehicle_id, service_type_id, service_bay_id, technician_id, start_at, end_at, status, idempotency_key)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
    [
      row.dealershipId,
      IDS.customer,
      row.vehicleId,
      IDS.oilService,
      row.serviceBayId,
      row.technicianId,
      row.startAt,
      row.endAt,
      row.status,
      row.idempotencyKey,
    ],
  );
  const id = result.rows[0]?.id;
  if (!id) throw new Error('insert returned no id');
  return id;
}
