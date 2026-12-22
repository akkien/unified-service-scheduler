import { Test, type TestingModule } from '@nestjs/testing';
import { Logger } from 'nestjs-pino';
import { Client } from 'pg';
import { CLOCK } from '../../src/common/clock';
import { FixedClock } from '../../src/common/clock/fixed-clock';
import { AppModule } from '../../src/app.module';
import {
  AppointmentsRepository,
  BOOKING_LOCK_TIMEOUT_MS,
} from '../../src/modules/appointments/appointments.repository';
import {
  BookingService,
  type BookAppointmentCommand,
} from '../../src/modules/appointments/booking.service';
import { insertAppointment, type AppointmentRow } from '../db/fixtures';
import { migrate, startPostgres, type TestDatabase } from '../support/db';
import { BOOKING_IDS as B, insertBookingReferenceData } from './fixtures';

/** Friday 2027-01-01; Monday 2027-01-04 is the booking day (London = UTC in January). */
const NOW = new Date('2027-01-01T00:00:00Z');
const at = (hhmm: string, day = '2027-01-04') => new Date(`${day}T${hhmm}:00Z`);
const slot = (from: string, to: string) => ({
  startAt: `2027-01-04T${from}:00Z`,
  endAt: `2027-01-04T${to}:00Z`,
});

const command = (overrides: Partial<BookAppointmentCommand> = {}): BookAppointmentCommand => ({
  dealershipId: B.d1,
  serviceTypeId: B.oilService,
  customerId: B.customer,
  vehicleId: B.vehicle1,
  startTime: at('09:00'),
  ...overrides,
});

describe('BookingService against PostgreSQL 17 (FR-2, FR-3)', () => {
  const originalEnv = process.env;
  const clock = new FixedClock(NOW);
  const logLines: Record<string, unknown>[] = [];
  let db: TestDatabase | undefined;
  let pg: Client;
  let moduleRef: TestingModule;
  let service: BookingService;
  let repository: AppointmentsRepository;

  /** A blocking row (vehicle 2 by default so it never clashes with the booked vehicle 1). */
  const block = (overrides: Partial<AppointmentRow>) =>
    insertAppointment(pg, { vehicleId: B.vehicle2, ...overrides });

  const book = (overrides: Partial<BookAppointmentCommand> = {}) =>
    service.book(command(overrides)).then((result) => result.appointment);

  const expectCode = (overrides: Partial<BookAppointmentCommand>, code: string) =>
    expect(book(overrides)).rejects.toMatchObject({ code });

  beforeAll(async () => {
    const started = await startPostgres();
    db = started;
    migrate(started.url);
    pg = new Client({ connectionString: started.url });
    await pg.connect();
    await insertBookingReferenceData(pg);

    process.env = { ...originalEnv, DATABASE_URL: started.url };
    moduleRef = await Test.createTestingModule({
      imports: [
        AppModule.forRoot({
          ignoreEnvFile: true,
          logDestination: {
            write: (line: string) => logLines.push(JSON.parse(line) as Record<string, unknown>),
          },
        }),
      ],
    })
      .overrideProvider(CLOCK)
      .useValue(clock)
      .compile();
    moduleRef.useLogger(moduleRef.get(Logger)); // as configureApp does, so service logs reach pino
    await moduleRef.init();
    service = moduleRef.get(BookingService);
    repository = moduleRef.get(AppointmentsRepository);
  }, 120_000);

  afterAll(async () => {
    await moduleRef.close();
    await pg.end();
    await db?.stop();
    process.env = originalEnv;
  });

  beforeEach(async () => {
    await pg.query('DELETE FROM appointment');
    clock.set(NOW);
    logLines.length = 0;
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('AC-01 books the lowest-code free bay and qualified technician and persists a CONFIRMED row', async () => {
    const booked = await book();

    expect(booked).toMatchObject({
      dealershipId: B.d1,
      vehicleId: B.vehicle1,
      status: 'CONFIRMED',
      startTime: at('09:00'),
      endTime: at('10:00'),
      serviceBay: { id: B.d1Bay1, code: 'BAY-1' },
      technician: { id: B.d1Tech1, code: 'TECH-1' },
      timeZone: 'Europe/London',
    });
    const rows = await pg.query<{ id: string; status: string }>(
      'SELECT id, status FROM appointment',
    );
    expect(rows.rows).toEqual([{ id: booked.id, status: 'CONFIRMED' }]);
  });

  describe('AC-02 qualification', () => {
    it('AC-02 the only free technician is unqualified and the qualified ones are busy → NO_QUALIFIED_TECHNICIAN_AVAILABLE', async () => {
      await block({ serviceBayId: B.d1Bay1, technicianId: B.d1Tech1, ...slot('09:00', '10:00') });
      await block({
        vehicleId: B.vehicle4,
        serviceBayId: B.d1Bay2,
        technicianId: B.d1Tech2,
        ...slot('09:00', '10:00'),
      });

      await expectCode({}, 'NO_QUALIFIED_TECHNICIAN_AVAILABLE');
    });

    it('AC-02 a free qualified technician is assigned over a free unqualified one with a lower code', async () => {
      const booked = await book();

      expect(booked.technician.code).toBe('TECH-1');
      expect(booked.technician.id).not.toBe(B.d1TechUnqualified);
    });
  });

  describe('AC-03 a resource busy during any part of the interval is not assigned', () => {
    // Busy 09:30–10:30; each booked interval overlaps it in a different way.
    const cases: [string, Partial<BookAppointmentCommand>][] = [
      ['overlap at the end (09:00–10:00)', { startTime: at('09:00') }],
      ['overlap at the start (10:00–11:00)', { startTime: at('10:00') }],
      ['contained (09:45–10:15)', { startTime: at('09:45'), serviceTypeId: B.quickService }],
      ['containing (09:00–11:00)', { startTime: at('09:00'), serviceTypeId: B.longService }],
    ];

    it.each(cases)('AC-03 bay busy, booking %s → next bay', async (_name, overrides) => {
      await block({
        serviceBayId: B.d1Bay1,
        technicianId: B.d1TechUnqualified,
        ...slot('09:30', '10:30'),
      });

      const booked = await book(overrides);

      expect(booked.serviceBay.code).toBe('BAY-2');
      expect(booked.technician.code).toBe('TECH-1');
    });

    it.each(cases)(
      'AC-03 technician busy, booking %s → next technician',
      async (_name, overrides) => {
        await block({ serviceBayId: B.d1Bay3, technicianId: B.d1Tech1, ...slot('09:30', '10:30') });

        const booked = await book(overrides);

        expect(booked.serviceBay.code).toBe('BAY-1');
        expect(booked.technician.code).toBe('TECH-2');
      },
    );
  });

  it('AC-04 back-to-back bookings (10:00–11:00 and 08:00–09:00) get the resources busy 09:00–10:00', async () => {
    await block({ serviceBayId: B.d1Bay1, technicianId: B.d1Tech1, ...slot('09:00', '10:00') });

    const after = await book({ startTime: at('10:00') });
    const before = await book({ startTime: at('08:00') });

    for (const booked of [after, before]) {
      expect(booked.serviceBay.code).toBe('BAY-1');
      expect(booked.technician.code).toBe('TECH-1');
    }
  });

  it('AC-10 a CANCELLED appointment does not block the bay, technician or vehicle', async () => {
    await block({
      vehicleId: B.vehicle1,
      serviceBayId: B.d1Bay1,
      technicianId: B.d1Tech1,
      status: 'CANCELLED',
      ...slot('09:00', '10:00'),
    });

    const booked = await book();

    expect(booked.serviceBay.code).toBe('BAY-1');
    expect(booked.technician.code).toBe('TECH-1');
  });

  it('AC-05 every bay busy while a qualified technician is free → NO_BAY_AVAILABLE', async () => {
    await block({
      serviceBayId: B.d1Bay1,
      technicianId: B.d1TechUnqualified,
      ...slot('08:30', '09:30'),
    });
    await block({
      serviceBayId: B.d1Bay2,
      technicianId: B.d1TechUnqualified,
      ...slot('09:30', '10:30'),
    });
    await block({
      vehicleId: B.vehicle4,
      serviceBayId: B.d1Bay3,
      technicianId: B.d1Tech2,
      ...slot('09:00', '10:00'),
    });

    await expectCode({}, 'NO_BAY_AVAILABLE');
  });

  it('AC-06 a bay is free but every qualified technician is busy → NO_QUALIFIED_TECHNICIAN_AVAILABLE', async () => {
    await block({ serviceBayId: B.d1Bay1, technicianId: B.d1Tech1, ...slot('09:00', '10:00') });
    await block({
      vehicleId: B.vehicle4,
      serviceBayId: B.d1Bay2,
      technicianId: B.d1Tech2,
      ...slot('09:00', '10:00'),
    });

    await expectCode({}, 'NO_QUALIFIED_TECHNICIAN_AVAILABLE');
  });

  describe('AC-07 dealership scope: D2 BAY-1 and TECH-1 stay free', () => {
    const expectNoD2Row = async () => {
      const d2Rows = await pg.query('SELECT 1 FROM appointment WHERE dealership_id = $1', [B.d2]);
      expect(d2Rows.rowCount).toBe(0);
    };

    it('AC-07 every D1 bay busy → NO_BAY_AVAILABLE, the free D2 bay is not used', async () => {
      await block({
        serviceBayId: B.d1Bay1,
        technicianId: B.d1TechUnqualified,
        ...slot('08:30', '09:30'),
      });
      await block({
        serviceBayId: B.d1Bay2,
        technicianId: B.d1TechUnqualified,
        ...slot('09:30', '10:30'),
      });
      await block({
        vehicleId: B.vehicle4,
        serviceBayId: B.d1Bay3,
        technicianId: B.d1Tech2,
        ...slot('09:00', '10:00'),
      });

      await expectCode({}, 'NO_BAY_AVAILABLE');
      await expectNoD2Row();
    });

    it('AC-07 every qualified D1 technician busy → NO_QUALIFIED_TECHNICIAN_AVAILABLE, the free D2 technician is not used', async () => {
      await block({ serviceBayId: B.d1Bay1, technicianId: B.d1Tech1, ...slot('09:00', '10:00') });
      await block({
        vehicleId: B.vehicle4,
        serviceBayId: B.d1Bay2,
        technicianId: B.d1Tech2,
        ...slot('09:00', '10:00'),
      });

      await expectCode({}, 'NO_QUALIFIED_TECHNICIAN_AVAILABLE');
      await expectNoD2Row();
    });
  });

  it.each([
    ['all resources free', false],
    ['all qualified resources busy', true],
  ])(
    'AC-08 a service nobody at D1 is qualified for → SERVICE_NOT_SUPPORTED_AT_DEALERSHIP (%s)',
    async (_name, busy) => {
      if (busy) {
        await block({ serviceBayId: B.d1Bay1, technicianId: B.d1Tech1, ...slot('09:00', '10:00') });
      }

      await expectCode({ serviceTypeId: B.brakesService }, 'SERVICE_NOT_SUPPORTED_AT_DEALERSHIP');
    },
  );

  describe('AC-09 vehicle double booking', () => {
    beforeEach(async () => {
      await block({
        dealershipId: B.d2,
        vehicleId: B.vehicle1,
        serviceBayId: B.d2Bay1,
        technicianId: B.d2Tech1,
        ...slot('09:00', '10:00'),
      });
    });

    it('AC-09 the vehicle has an overlapping appointment at another dealership → VEHICLE_ALREADY_BOOKED', async () => {
      await expectCode({ startTime: at('09:30') }, 'VEHICLE_ALREADY_BOOKED');
    });

    it('AC-09 back-to-back for the same vehicle is allowed', async () => {
      await expect(book({ startTime: at('10:00') })).resolves.toMatchObject({
        status: 'CONFIRMED',
      });
    });
  });

  it.each<[string, Partial<BookAppointmentCommand>, string]>([
    ['dealership', { dealershipId: B.unknown }, 'DEALERSHIP_NOT_FOUND'],
    ['service type', { serviceTypeId: B.unknown }, 'SERVICE_TYPE_NOT_FOUND'],
    ['customer', { customerId: B.unknown }, 'CUSTOMER_NOT_FOUND'],
    ['vehicle', { vehicleId: B.unknown }, 'VEHICLE_NOT_FOUND'],
  ])('AC-15 unknown %s → %s', async (_name, overrides, code) => {
    await expect(book(overrides)).rejects.toMatchObject({ code, status: 404 });
  });

  it('AC-16 a vehicle of another customer → VEHICLE_NOT_OWNED_BY_CUSTOMER', async () => {
    await expectCode({ vehicleId: B.vehicle3 }, 'VEHICLE_NOT_OWNED_BY_CUSTOMER');
  });

  it('AC-13 time rules use the injected clock and config: 10 min ahead → START_TIME_TOO_SOON', async () => {
    clock.set(at('08:50'));

    await expectCode({}, 'START_TIME_TOO_SOON');
  });

  it('AC-12 time rules use the dealership opening hours: Sunday → OUTSIDE_OPENING_HOURS', async () => {
    await expectCode({ startTime: at('10:00', '2027-01-03') }, 'OUTSIDE_OPENING_HOURS');
  });

  describe('FR-2 order across steps: the first failing step wins', () => {
    const PAST = at('09:00', '2026-12-07');

    it('FR-2 unknown dealership + past start → DEALERSHIP_NOT_FOUND', async () => {
      await expectCode({ dealershipId: B.unknown, startTime: PAST }, 'DEALERSHIP_NOT_FOUND');
    });

    it('FR-2 vehicle not owned + past start → VEHICLE_NOT_OWNED_BY_CUSTOMER', async () => {
      await expectCode({ vehicleId: B.vehicle3, startTime: PAST }, 'VEHICLE_NOT_OWNED_BY_CUSTOMER');
    });

    it('FR-2 past start + unsupported service → START_TIME_IN_PAST', async () => {
      await expectCode({ serviceTypeId: B.brakesService, startTime: PAST }, 'START_TIME_IN_PAST');
    });

    it('FR-2 unsupported service + vehicle booked → SERVICE_NOT_SUPPORTED_AT_DEALERSHIP', async () => {
      await block({
        vehicleId: B.vehicle1,
        serviceBayId: B.d1Bay1,
        technicianId: B.d1Tech1,
        ...slot('09:00', '10:00'),
      });

      await expectCode({ serviceTypeId: B.brakesService }, 'SERVICE_NOT_SUPPORTED_AT_DEALERSHIP');
    });

    it('FR-2 vehicle booked + no bay → VEHICLE_ALREADY_BOOKED', async () => {
      await block({
        vehicleId: B.vehicle1,
        serviceBayId: B.d1Bay1,
        technicianId: B.d1Tech1,
        ...slot('09:00', '10:00'),
      });
      await block({ serviceBayId: B.d1Bay2, technicianId: B.d1Tech2, ...slot('09:00', '10:00') });
      await block({
        vehicleId: B.vehicle4,
        serviceBayId: B.d1Bay3,
        technicianId: B.d1TechUnqualified,
        ...slot('09:00', '10:00'),
      });

      await expectCode({}, 'VEHICLE_ALREADY_BOOKED');
    });

    it('FR-2 no bay + no qualified technician → NO_BAY_AVAILABLE', async () => {
      await block({ serviceBayId: B.d1Bay1, technicianId: B.d1Tech1, ...slot('09:00', '10:00') });
      await block({
        vehicleId: B.vehicle4,
        serviceBayId: B.d1Bay2,
        technicianId: B.d1Tech2,
        ...slot('09:00', '10:00'),
      });
      await block({
        vehicleId: B.vehicle3,
        serviceBayId: B.d1Bay3,
        technicianId: B.d1TechUnqualified,
        ...slot('09:00', '10:00'),
      });

      await expectCode({}, 'NO_BAY_AVAILABLE');
    });
  });

  it('FR-3 a real exclusion violation rolls back, re-selects the next bay and logs the conflicting resource', async () => {
    const insert = repository.insertAppointment.bind(repository);
    jest.spyOn(repository, 'insertAppointment').mockImplementationOnce(async (tx, appointment) => {
      // A concurrent booking commits BAY-1 between our selection and our insert.
      await block({ serviceBayId: B.d1Bay1, technicianId: B.d1Tech2, ...slot('09:00', '10:00') });
      return insert(tx, appointment);
    });

    const booked = await book();

    expect(booked.serviceBay.code).toBe('BAY-2');
    expect(booked.technician.code).toBe('TECH-1');
    const rows = await pg.query('SELECT 1 FROM appointment');
    expect(rows.rowCount).toBe(2);
    expect(logLines).toContainEqual(
      expect.objectContaining({
        level: 40, // pino warn
        attempt: 1,
        conflict: 'bay',
        dbMessage: expect.stringContaining('appointment_no_bay_overlap') as string,
      }),
    );
  });

  it.each([
    ['the same body hash → replay of the committed appointment', 'hash-a', true],
    ['another body hash → IDEMPOTENCY_KEY_REUSED', 'hash-b', false],
  ])(
    'AC-17 ADR-0008 a real unique violation on the key (P2002) is re-read: %s',
    async (_, winnerHash, replays) => {
      const insert = repository.insertAppointment.bind(repository);
      let winnerId = '';
      jest
        .spyOn(repository, 'insertAppointment')
        .mockImplementationOnce(async (tx, appointment) => {
          // A concurrent request with the same key commits at another dealership between our key lookups and our insert.
          winnerId = await insertAppointment(pg, {
            dealershipId: B.d2,
            serviceBayId: B.d2Bay1,
            technicianId: B.d2Tech1,
            vehicleId: B.vehicle2,
            idempotencyKey: 'race-key',
          });
          await pg.query('UPDATE appointment SET request_hash = $2 WHERE id = $1', [
            winnerId,
            winnerHash,
          ]);
          return insert(tx, appointment);
        });

      const outcome = await service
        .book(command({ idempotency: { key: 'race-key', hash: 'hash-a' } }))
        .then(
          (result) => ({ replayed: result.replayed, id: result.appointment.id }),
          (error: unknown) => ({ code: (error as { code?: string }).code }),
        );

      // Compared after the call: `winnerId` is only known once the spy has run.
      expect(outcome).toEqual(
        replays ? { replayed: true, id: winnerId } : { code: 'IDEMPOTENCY_KEY_REUSED' },
      );
      const rows = await pg.query('SELECT id FROM appointment');
      expect(rows.rows).toEqual([{ id: winnerId }]);
    },
  );

  it('ADR-0009 waiting longer than lock_timeout for the dealership lock → CONCURRENT_BOOKING_CONFLICT; the connection is freed', async () => {
    // Another session holds the dealership booking lock (same key space and key as AppointmentsRepository.lockForBooking).
    const holder = new Client({ connectionString: db?.url });
    await holder.connect();
    await holder.query('BEGIN');
    await holder.query('SELECT pg_advisory_xact_lock(1, hashtext($1))', [B.d1]);
    const started = Date.now();

    try {
      await expectCode({}, 'CONCURRENT_BOOKING_CONFLICT');
      expect(Date.now() - started).toBeGreaterThanOrEqual(BOOKING_LOCK_TIMEOUT_MS - 100);
    } finally {
      await holder.query('ROLLBACK');
      await holder.end();
    }

    await expect(book()).resolves.toMatchObject({ status: 'CONFIRMED' });
  }, 30_000);
});
