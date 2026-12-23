import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import type { Env } from '../common/config/env.schema';
import { PrismaClient } from '../generated/prisma/client';

const CONNECTION_TIMEOUT_MS = 2_000;

/**
 * Single Prisma client for the app (ADR-0002). Connects lazily on first query, so the process starts and
 * answers `/health/live` even while the database is down; readiness reports it (spec AC-25).
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnApplicationShutdown {
  constructor(config: ConfigService<Env, true>) {
    super({
      adapter: new PrismaPg({
        connectionString: config.get('DATABASE_URL', { infer: true }),
        connectionTimeoutMillis: CONNECTION_TIMEOUT_MS,
      }),
    });
  }

  /**
   * `SELECT 1` bounded by `timeoutMs` on both sides; never throws. The server-side bound
   * (`statement_timeout`, transaction-local) makes Postgres cancel a stalled ping and free the pooled connection;
   * the client-side race bounds the HTTP answer even when the server cannot reply at all.
   */
  async isReachable(timeoutMs = CONNECTION_TIMEOUT_MS): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<false>((resolve) => {
      timer = setTimeout(() => {
        resolve(false);
      }, timeoutMs);
    });
    const ping = (async (): Promise<boolean> => {
      try {
        await this.$transaction([
          this.$queryRaw`SELECT set_config('statement_timeout', ${String(timeoutMs)}, true)`,
          this.$queryRaw`SELECT 1`,
        ]);
        return true;
      } catch {
        return false;
      }
    })();
    try {
      return await Promise.race([ping, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Graceful shutdown (spec §7 Reliability: drain HTTP, then close Prisma). On SIGTERM (`enableShutdownHooks`) Nest runs
   * `onModuleDestroy`, then closes the HTTP server (waiting for the requests still running), then `onApplicationShutdown`: disconnecting
   * here keeps the pool open for those requests and the server from accepting new ones while the pool drains.
   */
  async onApplicationShutdown(): Promise<void> {
    await this.$disconnect();
  }
}
