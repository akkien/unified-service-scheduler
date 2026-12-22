import { Client } from 'pg';
import { Prisma, type PrismaClient } from '../../src/generated/prisma/client';
import { IDEMPOTENCY_KEY_CONSTRAINT, mapPrismaError } from '../../src/prisma/map-prisma-error';
import { createPrismaClient, migrate, startPostgres, type TestDatabase } from '../support/db';
import { IDS, insertReferenceData } from './fixtures';

/**
 * Pins how Prisma 7.10.1 + @prisma/adapter-pg surfaces constraint violations (spike for ADR-0002).
 * If a Prisma upgrade changes the error shape, these tests fail before booking logic silently mis-maps.
 */
const SLOT = { startAt: new Date('2027-01-04T09:00:00Z'), endAt: new Date('2027-01-04T10:00:00Z') };
const BASE = {
  dealershipId: IDS.d1,
  customerId: IDS.customer,
  vehicleId: IDS.vehicle1,
  serviceTypeId: IDS.oilService,
  serviceBayId: IDS.d1Bay1,
  technicianId: IDS.d1Tech1,
  ...SLOT,
};

async function rejection(operation: Promise<unknown>): Promise<unknown> {
  try {
    await operation;
  } catch (error) {
    return error;
  }
  throw new Error('expected the database to reject the write');
}

/** Pins the Prisma error code documented in the ADR-0002 implementation note. */
function prismaCode(error: unknown): string | undefined {
  return error instanceof Prisma.PrismaClientKnownRequestError ? error.code : undefined;
}

describe('mapPrismaError against PostgreSQL 17 (ADR-0002 spike)', () => {
  let db: TestDatabase | undefined;
  let prisma: PrismaClient;

  beforeAll(async () => {
    const started = await startPostgres();
    db = started;
    migrate(started.url);
    const client = new Client({ connectionString: started.url });
    await client.connect();
    await insertReferenceData(client);
    await client.end();
    prisma = createPrismaClient(started.url);
  }, 120_000);

  afterAll(async () => {
    await prisma.$disconnect();
    await db?.stop();
  });

  beforeEach(async () => {
    await prisma.appointment.deleteMany();
    await prisma.appointment.create({ data: { ...BASE, idempotencyKey: 'existing-key' } });
  });

  it.each([
    ['bay', { vehicleId: IDS.vehicle2, technicianId: IDS.d1Tech2 }, 'appointment_no_bay_overlap'],
    [
      'technician',
      { vehicleId: IDS.vehicle2, serviceBayId: IDS.d1Bay2 },
      'appointment_no_technician_overlap',
    ],
    [
      'vehicle',
      { serviceBayId: IDS.d1Bay2, technicianId: IDS.d1Tech2 },
      'appointment_no_vehicle_overlap',
    ],
  ])(
    'AC-11 a conflicting create on the same %s maps to overlap with the database message',
    async (_resource, change, constraint) => {
      const error = await rejection(prisma.appointment.create({ data: { ...BASE, ...change } }));

      expect(prismaCode(error)).toBe('P2039');
      expect(mapPrismaError(error)).toEqual({
        kind: 'overlap',
        dbMessage: expect.stringContaining(constraint) as string,
      });
    },
  );

  it('AC-11 a conflicting create inside an interactive transaction maps to overlap', async () => {
    const error = await rejection(
      prisma.$transaction((tx) =>
        tx.appointment.create({
          data: { ...BASE, vehicleId: IDS.vehicle2, technicianId: IDS.d1Tech2 },
        }),
      ),
    );

    expect(prismaCode(error)).toBe('P2039');
    expect(mapPrismaError(error)).toMatchObject({ kind: 'overlap' });
  });

  it('AC-11 a conflicting $executeRaw insert maps to overlap the same way', async () => {
    const error = await rejection(prisma.$executeRaw`
      INSERT INTO appointment (dealership_id, customer_id, vehicle_id, service_type_id, service_bay_id, technician_id, start_at, end_at)
      VALUES (${IDS.d1}::uuid, ${IDS.customer}::uuid, ${IDS.vehicle2}::uuid, ${IDS.oilService}::uuid,
              ${IDS.d1Bay1}::uuid, ${IDS.d1Tech2}::uuid, ${SLOT.startAt}, ${SLOT.endAt})`);

    expect(prismaCode(error)).toBe('P2010');
    expect(mapPrismaError(error)).toMatchObject({ kind: 'overlap' });
  });

  it('AC-11 the transaction is rolled back after a mapped violation (no partial row)', async () => {
    const error = await rejection(
      prisma.$transaction(async (tx) => {
        await tx.appointment.create({
          data: {
            ...BASE,
            vehicleId: IDS.vehicle2,
            serviceBayId: IDS.d1Bay2,
            technicianId: IDS.d1Tech2,
            startAt: new Date('2027-01-04T12:00:00Z'),
            endAt: new Date('2027-01-04T13:00:00Z'),
          },
        });
        await tx.appointment.create({
          data: { ...BASE, vehicleId: IDS.vehicle2, technicianId: IDS.d1Tech2 },
        });
      }),
    );

    expect(mapPrismaError(error)).toMatchObject({ kind: 'overlap' });
    expect(await prisma.appointment.count()).toBe(1);
  });

  it('AC-17 a duplicate idempotency key maps to unique/idempotency_key', async () => {
    const error = await rejection(
      prisma.appointment.create({
        data: {
          ...BASE,
          idempotencyKey: 'existing-key',
          startAt: new Date('2027-01-04T12:00:00Z'),
          endAt: new Date('2027-01-04T13:00:00Z'),
        },
      }),
    );

    expect(prismaCode(error)).toBe('P2002');
    expect(mapPrismaError(error)).toEqual({
      kind: 'unique',
      constraint: IDEMPOTENCY_KEY_CONSTRAINT,
      target: 'idempotency_key',
    });
  });

  it('FR-9 a foreign key violation (bay of another dealership) stays unmapped', async () => {
    const error = await rejection(
      prisma.appointment.create({
        data: {
          ...BASE,
          serviceBayId: IDS.d2Bay1,
          startAt: new Date('2027-01-05T12:00:00Z'),
          endAt: new Date('2027-01-05T13:00:00Z'),
        },
      }),
    );

    expect(prismaCode(error)).toBe('P2003');
    expect(mapPrismaError(error)).toBeUndefined();
  });

  it('FR-9 a check violation stays unmapped', async () => {
    const error = await rejection(
      prisma.appointment.create({
        data: {
          ...BASE,
          vehicleId: IDS.vehicle2,
          serviceBayId: IDS.d1Bay2,
          technicianId: IDS.d1Tech2,
          endAt: SLOT.startAt,
        },
      }),
    );

    expect(mapPrismaError(error)).toBeUndefined();
  });
});
