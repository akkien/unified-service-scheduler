import { Type } from 'class-transformer';
import { IsISO8601, IsString, IsUUID, ValidateNested } from 'class-validator';
import { ERROR_CODES, ValidationFailedError } from '../errors';
import { createValidationPipe } from './validation.pipe';

class VehicleDto {
  @IsUUID()
  id!: string;
}

class SampleDto {
  @IsString()
  name!: string;

  @IsISO8601({ strict: true })
  startTime!: string;

  @ValidateNested()
  @Type(() => VehicleDto)
  vehicle!: VehicleDto;
}

const metadata = { type: 'body', metatype: SampleDto } as const;

async function validationErrorFor(value: unknown): Promise<ValidationFailedError> {
  try {
    await createValidationPipe().transform(value, metadata);
  } catch (error) {
    if (error instanceof ValidationFailedError) return error;
    throw error;
  }
  throw new Error('expected validation to fail');
}

describe('createValidationPipe', () => {
  it('AC-14 flattens nested errors into errors[] with dotted field names', async () => {
    const error = await validationErrorFor({
      name: 'x',
      startTime: 'not-a-date',
      vehicle: { id: 'nope' },
    });

    expect(error.code).toBe(ERROR_CODES.VALIDATION_ERROR);
    expect(error.status).toBe(400);
    expect(error.errors.map((e) => e.field).sort()).toEqual(['startTime', 'vehicle.id']);
    expect(error.errors.every((e) => e.messages.length > 0)).toBe(true);
  });

  it('AC-14 reports an unknown extra property by name', async () => {
    const error = await validationErrorFor({
      name: 'x',
      startTime: '2027-01-04T09:00:00Z',
      vehicle: { id: '3f2c9a1e-7b4d-4c3e-9f1a-2b6d8e0c4a11' },
      extra: true,
    });

    expect(error.errors.map((e) => e.field)).toEqual(['extra']);
  });

  it('AC-14 transforms a valid payload into the DTO class', async () => {
    const result: unknown = await createValidationPipe().transform(
      {
        name: 'x',
        startTime: '2027-01-04T09:00:00Z',
        vehicle: { id: '3f2c9a1e-7b4d-4c3e-9f1a-2b6d8e0c4a11' },
      },
      metadata,
    );

    expect(result).toBeInstanceOf(SampleDto);
  });
});
