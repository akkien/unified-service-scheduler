import type { ConfigService } from '@nestjs/config';
import type { Env } from '../common/config/env.schema';
import { PrismaService } from './prisma.service';

function createService(): PrismaService {
  const config = { get: () => 'postgresql://u:p@127.0.0.1:1/db' } as unknown as ConfigService<
    Env,
    true
  >;
  return new PrismaService(config);
}

describe('PrismaService', () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('AC-25 isReachable is true when SELECT 1 succeeds', async () => {
    const service = createService();
    jest.spyOn(service, '$transaction').mockResolvedValue([[], [{ '?column?': 1 }]] as never);

    await expect(service.isReachable()).resolves.toBe(true);
  });

  it('AC-25 isReachable is false when the query fails (e.g. cancelled by statement_timeout)', async () => {
    const service = createService();
    jest.spyOn(service, '$transaction').mockRejectedValue(new Error('ECONNREFUSED'));

    await expect(service.isReachable()).resolves.toBe(false);
  });

  it('AC-25 isReachable is false even when $transaction throws synchronously', async () => {
    const service = createService();
    jest.spyOn(service, '$transaction').mockImplementation(() => {
      throw new Error('invalid transaction');
    });

    await expect(service.isReachable()).resolves.toBe(false);
  });

  it('AC-25 isReachable is false when the query does not answer within the timeout', async () => {
    jest.useFakeTimers();
    const service = createService();
    jest.spyOn(service, '$transaction').mockReturnValue(new Promise(() => undefined));

    const result = service.isReachable(2_000);
    await jest.advanceTimersByTimeAsync(2_000);

    await expect(result).resolves.toBe(false);
  });

  it('spec §7 disconnects on application shutdown, after Nest closed the HTTP server (graceful shutdown)', async () => {
    const service = createService();
    const disconnect = jest.spyOn(service, '$disconnect').mockResolvedValue();

    await service.onApplicationShutdown();

    expect(disconnect).toHaveBeenCalledTimes(1);
  });
});
