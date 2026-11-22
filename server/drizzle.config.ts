import { defineConfig } from 'drizzle-kit';
import { directDatabaseUrl } from './scripts/load-env';

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './migrations',
  dialect: 'postgresql',
  dbCredentials: { url: directDatabaseUrl() },
  migrations: {
    table: '__drizzle_migrations',
    schema: 'public',
  },
  strict: true,
  verbose: true,
});
