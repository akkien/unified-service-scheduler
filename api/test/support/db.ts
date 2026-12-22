import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';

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
