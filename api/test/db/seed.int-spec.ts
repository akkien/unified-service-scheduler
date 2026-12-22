import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { seed } from '../../prisma/seed';
import { SEED_IDS } from '../../prisma/seed-data';
import { createPrismaClient, migrate, startPostgres, type TestDatabase } from '../support/db';

const EXAMPLES_HTTP = join(__dirname, '..', '..', '..', 'docs', 'api', 'examples.http');
const UUID_VARIABLE =
  /^@(\w+)\s*=\s*([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\s*$/gm;

async function snapshot(prisma: PrismaClient): Promise<unknown> {
  return {
    dealerships: await prisma.dealership.findMany({ orderBy: { id: 'asc' } }),
    openingHours: await prisma.openingHours.findMany({
      orderBy: [{ dealershipId: 'asc' }, { weekday: 'asc' }],
    }),
    serviceTypes: await prisma.serviceType.findMany({ orderBy: { id: 'asc' } }),
    serviceBays: await prisma.serviceBay.findMany({ orderBy: { id: 'asc' } }),
    technicians: await prisma.technician.findMany({ orderBy: { id: 'asc' } }),
    qualifications: await prisma.technicianQualification.findMany({
      orderBy: [{ technicianId: 'asc' }, { serviceTypeId: 'asc' }],
    }),
    customers: await prisma.customer.findMany({ orderBy: { id: 'asc' } }),
    vehicles: await prisma.vehicle.findMany({ orderBy: { id: 'asc' } }),
  };
}

describe('Seed (AC-22)', () => {
  let db: TestDatabase | undefined;
  let prisma: PrismaClient;

  beforeAll(async () => {
    const started = await startPostgres();
    db = started;
    migrate(started.url);
    prisma = createPrismaClient(started.url);
    await seed(prisma);
  }, 120_000);

  afterAll(async () => {
    await prisma.$disconnect();
    await db?.stop();
  });

  it('AC-22 seeds the scenario: 2 dealerships, 4 service types, 3 bays, 3 technicians, 2 customers, 4 vehicles, opening hours and qualifications', async () => {
    expect(await prisma.dealership.count()).toBe(2);
    expect(await prisma.serviceType.count()).toBe(4);
    expect(await prisma.serviceBay.count()).toBe(3);
    expect(await prisma.technician.count()).toBe(3);
    expect(await prisma.customer.count()).toBe(2);
    expect(await prisma.vehicle.count()).toBe(4);
    expect(await prisma.openingHours.count()).toBe(11);
    expect(await prisma.technicianQualification.count()).toBe(9);
  });

  it('AC-22 running the seed twice yields the same rows', async () => {
    const before = await snapshot(prisma);
    await seed(prisma);

    expect(await snapshot(prisma)).toEqual(before);
  });

  it('AC-22 every UUID variable in docs/api/examples.http exists in the seeded data', async () => {
    const variables = [...readFileSync(EXAMPLES_HTTP, 'utf8').matchAll(UUID_VARIABLE)].map(
      ([, name, id]) => ({ name, id }),
    );
    expect(variables.length).toBeGreaterThan(0);

    const seededIds = new Set(
      Object.values((await snapshot(prisma)) as Record<string, { id?: string }[]>)
        .flat()
        .map((row) => row.id),
    );
    const missing = variables.filter(({ id }) => !seededIds.has(id));
    expect(missing).toEqual([]);
  });

  it('AC-22 the seed does not touch existing appointments', async () => {
    const appointment = await prisma.appointment.create({
      data: {
        dealershipId: SEED_IDS.dealershipNorthside,
        customerId: SEED_IDS.customer1,
        vehicleId: SEED_IDS.vehicle1,
        serviceTypeId: SEED_IDS.svcOil,
        serviceBayId: SEED_IDS.northsideBay1,
        technicianId: SEED_IDS.northsideTech1,
        startAt: new Date('2027-01-11T09:00:00Z'),
        endAt: new Date('2027-01-11T10:00:00Z'),
      },
    });

    await seed(prisma);

    expect(await prisma.appointment.findUnique({ where: { id: appointment.id } })).toEqual(
      appointment,
    );
    await prisma.appointment.delete({ where: { id: appointment.id } });
  });

  describe('scenario facts the examples.http demos rely on', () => {
    async function qualifiedTechnicianCodes(
      dealershipId: string,
      serviceTypeId: string,
    ): Promise<string[]> {
      const technicians = await prisma.technician.findMany({
        where: { dealershipId, qualifications: { some: { serviceTypeId } } },
        orderBy: { code: 'asc' },
      });
      return technicians.map((technician) => technician.code);
    }

    it('AC-08 no Northside technician is qualified for EV_BATTERY_CHECK', async () => {
      expect(
        await qualifiedTechnicianCodes(SEED_IDS.dealershipNorthside, SEED_IDS.svcEvBattery),
      ).toEqual([]);
    });

    it('AC-06 only Northside TECH-01 is qualified for BRAKE_INSPECTION (TECH-02 is not)', async () => {
      expect(
        await qualifiedTechnicianCodes(SEED_IDS.dealershipNorthside, SEED_IDS.svcBrake),
      ).toEqual(['TECH-01']);
    });

    it('AC-05 Northside has two bays and two technicians qualified for OIL_SERVICE', async () => {
      expect(
        await prisma.serviceBay.count({ where: { dealershipId: SEED_IDS.dealershipNorthside } }),
      ).toBe(2);
      expect(await qualifiedTechnicianCodes(SEED_IDS.dealershipNorthside, SEED_IDS.svcOil)).toEqual(
        ['TECH-01', 'TECH-02'],
      );
    });

    it('AC-11 Riverside has exactly one bay and one technician', async () => {
      expect(
        await prisma.serviceBay.count({ where: { dealershipId: SEED_IDS.dealershipRiverside } }),
      ).toBe(1);
      expect(
        await prisma.technician.count({ where: { dealershipId: SEED_IDS.dealershipRiverside } }),
      ).toBe(1);
    });

    it('AC-16 V3 is owned by C2, not C1', async () => {
      const vehicle = await prisma.vehicle.findUniqueOrThrow({ where: { id: SEED_IDS.vehicle3 } });
      expect(vehicle.customerId).toBe(SEED_IDS.customer2);
    });

    it('AC-12 Northside opens Mon 08:00–18:00, Sat 08:00–12:00 and is closed on Sunday', async () => {
      const hours = await prisma.openingHours.findMany({
        where: { dealershipId: SEED_IDS.dealershipNorthside },
      });
      const byWeekday = new Map(
        hours.map((h) => [
          h.weekday,
          `${h.opensAt.toISOString().slice(11, 16)}–${h.closesAt.toISOString().slice(11, 16)}`,
        ]),
      );

      expect(byWeekday.get(1)).toBe('08:00–18:00');
      expect(byWeekday.get(6)).toBe('08:00–12:00');
      expect(byWeekday.has(7)).toBe(false);
    });
  });
});
