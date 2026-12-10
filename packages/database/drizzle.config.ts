import { defineConfig } from 'drizzle-kit';

// Migrations run as the `owner` role only (ADR-0003). The URL comes from the environment;
// it is never used by the running application.
export default defineConfig({
  dialect: 'postgresql',
  schema: ['./src/schema.ts', './src/safety-schema.ts'],
  out: './drizzle',
  dbCredentials: { url: process.env['DATABASE_OWNER_URL'] ?? '' },
  strict: true,
  verbose: true,
});
