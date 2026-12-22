import { Client, DatabaseError } from 'pg';
import { migrate, startPostgres, type TestDatabase } from '../support/db';
import { IDS, insertAppointment, insertReferenceData } from './fixtures';

/** Resolves to the Postgres error a statement raised (fails the test if it succeeded). */
async function pgError(statement: Promise<unknown>): Promise<DatabaseError> {
  try {
    await statement;
  } catch (error) {
    if (error instanceof DatabaseError) return error;
    throw error;
  }
  throw new Error('expected the statement to be rejected by the database');
}

describe('Database constraints (ADR-0003)', () => {
  let db: TestDatabase | undefined;
  let client: Client;

  beforeAll(async () => {
    const started = await startPostgres();
    db = started;
    migrate(started.url);
    client = new Client({ connectionString: started.url });
    await client.connect();
    await insertReferenceData(client);
  }, 120_000);

  afterAll(async () => {
    await client.end();
    await db?.stop();
  });

  // Each test runs in a transaction that is rolled back, so appointments never leak between tests.
  beforeEach(async () => {
    await client.query('BEGIN');
  });

  afterEach(async () => {
    await client.query('ROLLBACK');
  });

  async function countAppointments(status: 'CONFIRMED' | 'CANCELLED'): Promise<number> {
    const { rows } = await client.query<{ count: string }>(
      'SELECT count(*) FROM appointment WHERE status = $1',
      [status],
    );
    return Number(rows[0]?.count);
  }

  describe('exclusion constraints on CONFIRMED appointments', () => {
    it('AC-11 rejects an overlapping CONFIRMED appointment on the same bay', async () => {
      await insertAppointment(client);
      const error = await pgError(
        insertAppointment(client, { vehicleId: IDS.vehicle2, technicianId: IDS.d1Tech2 }),
      );

      expect(error.code).toBe('23P01');
      expect(error.constraint).toBe('appointment_no_bay_overlap');
    });

    it('AC-11 rejects an overlapping CONFIRMED appointment on the same technician', async () => {
      await insertAppointment(client);
      const error = await pgError(
        insertAppointment(client, { vehicleId: IDS.vehicle2, serviceBayId: IDS.d1Bay2 }),
      );

      expect(error.code).toBe('23P01');
      expect(error.constraint).toBe('appointment_no_technician_overlap');
    });

    it('AC-11 rejects an overlapping CONFIRMED appointment on the same vehicle', async () => {
      await insertAppointment(client);
      const error = await pgError(
        insertAppointment(client, { serviceBayId: IDS.d1Bay2, technicianId: IDS.d1Tech2 }),
      );

      expect(error.code).toBe('23P01');
      expect(error.constraint).toBe('appointment_no_vehicle_overlap');
    });

    it.each([
      ['a partial overlap at the start', '2027-01-04T08:30:00Z', '2027-01-04T09:30:00Z'],
      ['a partial overlap at the end', '2027-01-04T09:30:00Z', '2027-01-04T10:30:00Z'],
      ['a containing interval', '2027-01-04T08:00:00Z', '2027-01-04T11:00:00Z'],
      ['a contained interval', '2027-01-04T09:15:00Z', '2027-01-04T09:45:00Z'],
      ['an identical interval', '2027-01-04T09:00:00Z', '2027-01-04T10:00:00Z'],
    ])('AC-11 rejects %s on the same bay', async (_case, startAt, endAt) => {
      await insertAppointment(client);
      const error = await pgError(
        insertAppointment(client, {
          vehicleId: IDS.vehicle2,
          technicianId: IDS.d1Tech2,
          startAt,
          endAt,
        }),
      );

      expect(error.constraint).toBe('appointment_no_bay_overlap');
    });

    it('AC-04 accepts back-to-back appointments (10:00–11:00 after 09:00–10:00, and 08:00–09:00 before it)', async () => {
      await insertAppointment(client);
      await insertAppointment(client, {
        startAt: '2027-01-04T10:00:00Z',
        endAt: '2027-01-04T11:00:00Z',
      });
      await insertAppointment(client, {
        startAt: '2027-01-04T08:00:00Z',
        endAt: '2027-01-04T09:00:00Z',
      });

      expect(await countAppointments('CONFIRMED')).toBe(3);
    });

    it('AC-11 allows the same interval on different bays, technicians and vehicles', async () => {
      await insertAppointment(client);
      await insertAppointment(client, {
        vehicleId: IDS.vehicle2,
        serviceBayId: IDS.d1Bay2,
        technicianId: IDS.d1Tech2,
      });

      expect(await countAppointments('CONFIRMED')).toBe(2);
    });
  });

  describe('cancelled appointments', () => {
    it('AC-10 accepts an overlapping appointment on the same bay, technician and vehicle when the existing one is CANCELLED', async () => {
      await insertAppointment(client, { status: 'CANCELLED' });
      await insertAppointment(client);

      expect(await countAppointments('CONFIRMED')).toBe(1);
      expect(await countAppointments('CANCELLED')).toBe(1);
    });

    it('AC-10 rejects re-confirming a cancelled appointment that now overlaps', async () => {
      const cancelled = await insertAppointment(client, { status: 'CANCELLED' });
      await insertAppointment(client);

      const error = await pgError(
        client.query(`UPDATE appointment SET status = 'CONFIRMED' WHERE id = $1`, [cancelled]),
      );
      expect(error.code).toBe('23P01');
    });
  });

  describe('dealership scope (composite foreign keys)', () => {
    it('AC-07 rejects an appointment whose bay belongs to another dealership', async () => {
      const error = await pgError(insertAppointment(client, { serviceBayId: IDS.d2Bay1 }));

      expect(error.code).toBe('23503');
      expect(error.constraint).toBe('appointment_service_bay_id_dealership_id_fkey');
    });

    it('AC-07 rejects an appointment whose technician belongs to another dealership', async () => {
      const error = await pgError(insertAppointment(client, { technicianId: IDS.d2Tech1 }));

      expect(error.code).toBe('23503');
      expect(error.constraint).toBe('appointment_technician_id_dealership_id_fkey');
    });

    it('AC-07 accepts a bay and technician of the appointment dealership', async () => {
      const id = await insertAppointment(client, {
        dealershipId: IDS.d2,
        serviceBayId: IDS.d2Bay1,
        technicianId: IDS.d2Tech1,
      });

      const { rows } = await client.query<{ dealership_id: string }>(
        'SELECT dealership_id FROM appointment WHERE id = $1',
        [id],
      );
      expect(rows[0]?.dealership_id).toBe(IDS.d2);
    });
  });

  describe('check constraints', () => {
    it.each([
      ['end before start', '2027-01-04T10:00:00Z', '2027-01-04T09:00:00Z'],
      ['empty interval', '2027-01-04T09:00:00Z', '2027-01-04T09:00:00Z'],
    ])('rejects an appointment with %s', async (_case, startAt, endAt) => {
      const error = await pgError(insertAppointment(client, { startAt, endAt }));

      expect(error.code).toBe('23514');
      expect(error.constraint).toBe('appointment_end_after_start');
    });

    it('rejects an unknown appointment status', async () => {
      const error = await pgError(insertAppointment(client, { status: 'PENDING' }));

      expect(error.constraint).toBe('appointment_status_valid');
    });

    it('rejects a service type with a non-positive duration', async () => {
      const error = await pgError(
        client.query(
          `INSERT INTO service_type (code, name, duration_minutes) VALUES ('ZERO', 'Zero', 0)`,
        ),
      );

      expect(error.constraint).toBe('service_type_duration_positive');
    });

    it.each([
      ['closing before opening', 1, '18:00', '08:00', 'opening_hours_closes_after_opens'],
      ['an ISO weekday out of range', 8, '08:00', '18:00', 'opening_hours_weekday_iso'],
    ])('rejects opening hours with %s', async (_case, weekday, opensAt, closesAt, constraint) => {
      const error = await pgError(
        client.query(
          `INSERT INTO opening_hours (dealership_id, weekday, opens_at, closes_at) VALUES ($1, $2, $3, $4)`,
          [IDS.d1, weekday, opensAt, closesAt],
        ),
      );

      expect(error.code).toBe('23514');
      expect(error.constraint).toBe(constraint);
    });
  });

  describe('unique constraints', () => {
    it('rejects a duplicate bay code within a dealership', async () => {
      const error = await pgError(
        client.query(
          `INSERT INTO service_bay (dealership_id, code, name) VALUES ($1, 'BAY-1', 'Again')`,
          [IDS.d1],
        ),
      );

      expect(error.code).toBe('23505');
    });

    it('rejects a duplicate idempotency key', async () => {
      await insertAppointment(client, { idempotencyKey: 'key-1' });
      const error = await pgError(
        insertAppointment(client, {
          idempotencyKey: 'key-1',
          startAt: '2027-01-04T12:00:00Z',
          endAt: '2027-01-04T13:00:00Z',
        }),
      );

      expect(error.code).toBe('23505');
      expect(error.constraint).toBe('appointment_idempotency_key_key');
    });
  });
});
