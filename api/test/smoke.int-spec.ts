import { Client } from 'pg';
import { startPostgres, type TestDatabase } from './support/db';

describe('Testcontainers PostgreSQL harness', () => {
  let db: TestDatabase;

  beforeAll(async () => {
    db = await startPostgres();
  }, 120_000);

  afterAll(async () => {
    await db.stop();
  });

  it('starts a reachable PostgreSQL 17 server', async () => {
    const client = new Client({ connectionString: db.url });
    await client.connect();
    try {
      const result = await client.query<{ server_version_num: string }>('SHOW server_version_num');
      const major = Math.floor(Number(result.rows[0]?.server_version_num) / 10_000);

      expect(major).toBe(17);
    } finally {
      await client.end();
    }
  });
});
