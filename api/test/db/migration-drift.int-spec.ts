import { migrate, runPrismaCli, startPostgres, type TestDatabase } from '../support/db';

describe('Prisma migrations (ADR-0002 drift check)', () => {
  let db: TestDatabase | undefined;

  let url = '';

  beforeAll(async () => {
    db = await startPostgres();
    url = db.url;
    migrate(url);
  }, 120_000);

  afterAll(async () => {
    await db?.stop();
  });

  it('migrations applied to an empty PostgreSQL 17 match schema.prisma', () => {
    const { status, output } = runPrismaCli(
      [
        'migrate',
        'diff',
        '--from-config-datasource',
        '--to-schema',
        'prisma/schema.prisma',
        '--script',
        '--exit-code',
      ],
      url,
    );

    // --exit-code: 0 = no difference, 2 = difference (printed as SQL), 1 = error.
    if (status !== 0)
      throw new Error(
        `schema.prisma and prisma/migrations differ (exit ${String(status)}):\n${output}`,
      );
  }, 60_000);
});
