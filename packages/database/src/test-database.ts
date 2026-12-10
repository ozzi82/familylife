/**
 * Test-only helper: creates a uniquely named database on a disposable server, applies every
 * migration as the superuser and returns clients. Requires TEST_DATABASE_ADMIN_URL.
 * Never import this from application code.
 */
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import * as schema from './all-schema';
import type { Database } from './client';

const MIGRATION_LOCK_KEY = 7_340_021;

export interface TestDatabase {
  /** Superuser connection to the test database (bypasses RLS; use for seeding and checks). */
  owner: postgres.Sql;
  /** Drizzle over the same connection; use with withUserTransaction to act as app_user. */
  db: Database;
  /** Connection URL of the test database (superuser), for opening a second session. */
  url: string;
  drop: () => Promise<void>;
}

export async function createTestDatabase(adminUrl: string, prefix: string): Promise<TestDatabase> {
  const name = `${prefix}_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  const admin = postgres(adminUrl, { max: 1, onnotice: () => undefined });
  await admin.unsafe(`CREATE DATABASE ${name}`);
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  const owner = postgres(url.toString(), { max: 1, onnotice: () => undefined });
  const db = drizzle(owner, { schema });
  // Roles are cluster-wide: parallel test files migrating fresh databases would race on
  // CREATE ROLE. Serialize migrations with an advisory lock held on the shared admin database.
  await admin`select pg_advisory_lock(${MIGRATION_LOCK_KEY})`;
  try {
    await migrate(db, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
  } finally {
    await admin`select pg_advisory_unlock(${MIGRATION_LOCK_KEY})`;
  }
  return {
    owner,
    db,
    url: url.toString(),
    drop: async () => {
      await owner.end();
      await admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await admin.end();
    },
  };
}
