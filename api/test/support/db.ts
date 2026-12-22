import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { PrismaClient } from '../../src/generated/prisma/client';

const API_ROOT = join(__dirname, '..', '..');
const PRISMA_CLI = join(API_ROOT, 'node_modules', 'prisma', 'build', 'index.js');

/** Same major version as docker-compose and production (ADR-0006). */
export const POSTGRES_IMAGE = 'postgres:17-alpine';

export interface TestDatabase {
  /** `postgresql://` URL for DATABASE_URL / Prisma / pg. */
  readonly url: string;
  readonly container: StartedPostgreSqlContainer;
  stop(): Promise<void>;
}

/**
 * Starts an isolated, throwaway PostgreSQL 17 container for one test file.
 * Call in `beforeAll` and `stop()` in `afterAll`. Needs a running Docker daemon.
 */
export async function startPostgres(): Promise<TestDatabase> {
  const container = await new PostgreSqlContainer(POSTGRES_IMAGE)
    .withDatabase('scheduler_test')
    .withUsername('scheduler')
    .withPassword('scheduler')
    .start();

  return {
    url: container.getConnectionUri(),
    container,
    stop: async () => {
      await container.stop();
    },
  };
}

export interface PrismaCliResult {
  status: number | null;
  output: string;
}

/** Runs the Prisma CLI (from this package) against `databaseUrl`; never throws on a non-zero exit. */
export function runPrismaCli(args: string[], databaseUrl: string): PrismaCliResult {
  const result = spawnSync(process.execPath, [PRISMA_CLI, ...args], {
    cwd: API_ROOT,
    env: { ...process.env, DATABASE_URL: databaseUrl },
    encoding: 'utf8',
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

/** Applies every migration in `prisma/migrations` (same command as the Compose `migrate` service). */
export function migrate(databaseUrl: string): void {
  const { status, output } = runPrismaCli(['migrate', 'deploy'], databaseUrl);
  if (status !== 0) {
    throw new Error(`prisma migrate deploy failed (exit ${String(status)}):\n${output}`);
  }
}

/** Prisma client on the driver adapter, without Nest — for repository / mapping integration tests. */
export function createPrismaClient(databaseUrl: string): PrismaClient {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
}
