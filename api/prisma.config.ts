import { existsSync } from 'node:fs';
import { defineConfig } from 'prisma/config';

// Prisma 7 no longer reads .env itself. Local runs use the repo-root .env; Docker / CI pass DATABASE_URL directly.
for (const file of ['.env', '../.env']) {
  if (existsSync(file)) {
    process.loadEnvFile(file);
    break;
  }
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations', seed: 'tsx prisma/seed.ts' },
  // `prisma generate` needs no database; migrate commands fail clearly if DATABASE_URL is missing.
  datasource: { url: process.env.DATABASE_URL ?? '' },
});
