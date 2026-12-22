import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { AppModule } from './app.module';
import { CLOCK, SystemClock } from './common/clock';
import type { Env } from './common/config/env.schema';

const VALID_DATABASE_URL = 'postgresql://scheduler:s3cret-value@localhost:5432/scheduler';

describe('AppModule', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('compiles with a valid environment and exposes typed config and the system clock', async () => {
    process.env.DATABASE_URL = VALID_DATABASE_URL;
    process.env.BOOKING_HORIZON_DAYS = '30';

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule.forRoot({ ignoreEnvFile: true })],
    }).compile();

    const config = moduleRef.get<ConfigService<Env, true>>(ConfigService);
    expect(config.get('BOOKING_HORIZON_DAYS', { infer: true })).toBe(30);
    expect(moduleRef.get(CLOCK)).toBeInstanceOf(SystemClock);
  });

  it('fails fast at startup when the environment is invalid, without echoing secret values', async () => {
    process.env.DATABASE_URL = 'mysql://scheduler:s3cret-value@localhost:3306/scheduler';
    process.env.PORT = 'not-a-port';

    const compile = Test.createTestingModule({
      imports: [AppModule.forRoot({ ignoreEnvFile: true })],
    }).compile();

    await expect(compile).rejects.toThrow(/Config validation error/);
    await expect(compile).rejects.toThrow(/DATABASE_URL/);
    await expect(compile).rejects.toThrow(/PORT/);
    await expect(compile).rejects.not.toThrow(/s3cret-value/);
  });
});
