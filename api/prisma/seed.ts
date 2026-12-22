import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import {
  CUSTOMERS,
  DEALERSHIPS,
  OPENING_HOURS,
  QUALIFICATIONS,
  SERVICE_BAYS,
  SERVICE_TYPES,
  TECHNICIANS,
  VEHICLES,
} from './seed-data';

/** Local "HH:MM" → value for a `time` column (Prisma maps `@db.Time` to a Date on 1970-01-01 UTC). */
function timeOfDay(hhmm: string): Date {
  return new Date(`1970-01-01T${hhmm}:00Z`);
}

/**
 * Upserts the reference data by fixed id (AC-22). Idempotent: re-running yields the same rows.
 * Never touches appointments, so it can run on every `docker compose up`; rows removed from seed-data.ts are left in place.
 */
export async function seed(prisma: PrismaClient): Promise<void> {
  await prisma.$transaction(async (tx) => {
    for (const { id, ...data } of DEALERSHIPS) {
      await tx.dealership.upsert({ where: { id }, create: { id, ...data }, update: data });
    }
    for (const { dealershipId, weekday, opensAt, closesAt } of OPENING_HOURS) {
      const hours = { opensAt: timeOfDay(opensAt), closesAt: timeOfDay(closesAt) };
      await tx.openingHours.upsert({
        where: { dealershipId_weekday: { dealershipId, weekday } },
        create: { dealershipId, weekday, ...hours },
        update: hours,
      });
    }
    for (const { id, ...data } of SERVICE_TYPES) {
      await tx.serviceType.upsert({ where: { id }, create: { id, ...data }, update: data });
    }
    for (const { id, ...data } of SERVICE_BAYS) {
      await tx.serviceBay.upsert({ where: { id }, create: { id, ...data }, update: data });
    }
    for (const { id, ...data } of TECHNICIANS) {
      await tx.technician.upsert({ where: { id }, create: { id, ...data }, update: data });
    }
    for (const key of QUALIFICATIONS) {
      await tx.technicianQualification.upsert({
        where: { technicianId_serviceTypeId: key },
        create: key,
        update: {},
      });
    }
    for (const { id, ...data } of CUSTOMERS) {
      await tx.customer.upsert({ where: { id }, create: { id, ...data }, update: data });
    }
    for (const { id, ...data } of VEHICLES) {
      await tx.vehicle.upsert({ where: { id }, create: { id, ...data }, update: data });
    }
  });
}

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is not set');

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  try {
    await seed(prisma);
    process.stdout.write(
      `Seeded ${String(DEALERSHIPS.length)} dealerships, ${String(SERVICE_TYPES.length)} service types, ` +
        `${String(SERVICE_BAYS.length)} bays, ${String(TECHNICIANS.length)} technicians, ${String(CUSTOMERS.length)} customers, ` +
        `${String(VEHICLES.length)} vehicles\n`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

// Run only when executed by `prisma db seed` (tsx), not when imported by tests.
if (require.main === module) {
  main().catch((error: unknown) => {
    process.stderr.write(
      `Seed failed: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exit(1);
  });
}
