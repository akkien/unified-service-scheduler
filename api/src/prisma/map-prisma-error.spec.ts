import { Prisma } from '../generated/prisma/client';
import { IDEMPOTENCY_KEY_CONSTRAINT, mapPrismaError } from './map-prisma-error';

/** Builds errors with the shape Prisma 7.10.1 + adapter-pg produced in the spike (test/db/map-prisma-error.int-spec.ts). */
function prismaError(
  code: string,
  cause: Record<string, unknown>,
): Prisma.PrismaClientKnownRequestError {
  const driverAdapterError = Object.assign(new Error(String(cause.message ?? cause.kind)), {
    cause,
  });
  return new Prisma.PrismaClientKnownRequestError(
    'Invalid `prisma.appointment.create()` invocation',
    {
      code,
      clientVersion: '7.10.1',
      meta: { modelName: 'Appointment', driverAdapterError },
    },
  );
}

const overlapMessage = (constraint: string) =>
  `conflicting key value violates exclusion constraint "${constraint}"`;

function exclusionViolation(
  code: 'P2039' | 'P2010',
  constraint: string,
): Prisma.PrismaClientKnownRequestError {
  return prismaError(code, {
    kind: 'postgres',
    code: '23P01',
    originalCode: '23P01',
    message: overlapMessage(constraint),
    originalMessage: overlapMessage(constraint),
    severity: 'ERROR',
  });
}

function uniqueViolation(index: string | undefined): Prisma.PrismaClientKnownRequestError {
  return prismaError('P2002', {
    kind: 'UniqueConstraintViolation',
    originalCode: '23505',
    originalMessage: `duplicate key value violates unique constraint "${String(index)}"`,
    ...(index === undefined ? {} : { constraint: { index } }),
    table: 'appointment',
  });
}

describe('mapPrismaError', () => {
  it.each([
    'appointment_no_bay_overlap',
    'appointment_no_technician_overlap',
    'appointment_no_vehicle_overlap',
  ])(
    'AC-11 maps an exclusion violation (23P01) on %s to overlap, passing the database message through',
    (constraint) => {
      expect(mapPrismaError(exclusionViolation('P2039', constraint))).toEqual({
        kind: 'overlap',
        dbMessage: overlapMessage(constraint),
      });
    },
  );

  it('AC-11 maps a 23P01 raised by $executeRaw (P2010) the same way', () => {
    expect(mapPrismaError(exclusionViolation('P2010', 'appointment_no_bay_overlap'))).toEqual({
      kind: 'overlap',
      dbMessage: overlapMessage('appointment_no_bay_overlap'),
    });
  });

  it('AC-11 detects 23P01 from the structured code even when the message is not in English', () => {
    const localized = prismaError('P2039', {
      kind: 'postgres',
      code: '23P01',
      originalCode: '23P01',
      originalMessage:
        'kollidierender Schlüsselwert verletzt Exclusion-Constraint »appointment_no_bay_overlap«',
    });

    expect(mapPrismaError(localized)).toEqual({
      kind: 'overlap',
      dbMessage:
        'kollidierender Schlüsselwert verletzt Exclusion-Constraint »appointment_no_bay_overlap«',
    });
  });

  it('AC-17 maps a unique violation on the idempotency key to unique/idempotency_key', () => {
    expect(mapPrismaError(uniqueViolation(IDEMPOTENCY_KEY_CONSTRAINT))).toEqual({
      kind: 'unique',
      constraint: 'appointment_idempotency_key_key',
      target: 'idempotency_key',
    });
  });

  it('AC-17 maps a unique violation on another constraint to unique/other', () => {
    expect(mapPrismaError(uniqueViolation('vehicle_vin_key'))).toEqual({
      kind: 'unique',
      constraint: 'vehicle_vin_key',
      target: 'other',
    });
  });

  it('AC-17 maps a unique violation without a constraint name to unique/other', () => {
    expect(mapPrismaError(uniqueViolation(undefined))).toEqual({
      kind: 'unique',
      constraint: undefined,
      target: 'other',
    });
  });

  it.each(['P2010', 'P2039'])(
    'ADR-0009 maps lock_not_available (55P03, lock_timeout reached) from %s to lock-timeout',
    (code) => {
      const error = prismaError(code, {
        kind: 'postgres',
        code: '55P03',
        originalCode: '55P03',
        message: 'canceling statement due to lock timeout',
      });

      expect(mapPrismaError(error)).toEqual({ kind: 'lock-timeout' });
    },
  );

  it('FR-9 leaves foreign key violations (P2003) unmapped', () => {
    const fk = prismaError('P2003', {
      kind: 'ForeignKeyConstraintViolation',
      originalCode: '23503',
      constraint: { index: 'appointment_service_bay_id_dealership_id_fkey' },
    });

    expect(mapPrismaError(fk)).toBeUndefined();
  });

  it('FR-9 leaves other database errors unmapped (e.g. a check violation)', () => {
    expect(
      mapPrismaError(
        prismaError('P2039', { kind: 'postgres', code: '23514', originalCode: '23514' }),
      ),
    ).toBeUndefined();
  });

  it.each([
    ['a plain Error', new Error('boom')],
    ['a string', 'boom'],
    ['undefined', undefined],
    [
      'an object that only looks like a Prisma error',
      { code: 'P2002', meta: { driverAdapterError: { cause: { code: '23P01' } } } },
    ],
    [
      'a Prisma error without driver adapter details',
      new Prisma.PrismaClientKnownRequestError('x', { code: 'P2039', clientVersion: '7.10.1' }),
    ],
  ])('FR-9 returns undefined for %s', (_case, error) => {
    expect(mapPrismaError(error)).toBeUndefined();
  });
});
