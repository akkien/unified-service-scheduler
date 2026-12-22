import { Injectable, type OnModuleDestroy } from '@nestjs/common';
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
export class PrismaService extends PrismaClient implements OnModuleDestroy {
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

  /** Graceful shutdown (spec §7 Reliability): Nest calls this on SIGTERM via enableShutdownHooks. */
  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
