/**
 * Deployment migration step (ADR-0003, ADR-0008).
 * Runs as the owner role, in a one-shot container that no other service shares.
 * 1. Applies Drizzle migrations (creates NOLOGIN roles app_user, publisher, curator, worker).
 * 2. Creates or updates the runtime login users and grants them only their roles.
 * Never prints connection strings or passwords.
 */
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';

const ownerUrl = process.env['DATABASE_OWNER_URL'];
if (!ownerUrl) throw new Error('DATABASE_OWNER_URL is not set');

const LOGIN_USERS = [
  { name: 'familylife_app', passwordEnv: 'APP_DB_PASSWORD', roles: ['app_user'], optional: false },
  {
    name: 'familylife_worker',
    passwordEnv: 'WORKER_DB_PASSWORD',
    roles: ['worker'],
    optional: false,
  },
  // Publication service only (ADR-0003, SAFETY_ENGINE §7). Never given to the AI layer.
  {
    name: 'familylife_publisher',
    passwordEnv: 'PUBLISHER_DB_PASSWORD',
    roles: ['publisher'],
    optional: true,
  },
] as const;

// Passwords are interpolated into DDL (Postgres cannot bind them), so only a safe alphabet is accepted.
const SAFE_PASSWORD = /^[A-Za-z0-9_-]{32,128}$/;

const sql = postgres(ownerUrl, { max: 1, onnotice: () => undefined });
try {
  await migrate(drizzle(sql), {
    migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)),
  });
  console.info('migrations applied');

  const [dbRow] = await sql<{ db: string }[]>`select current_database() as db`;
  if (!dbRow) throw new Error('could not read current database');
  const { db } = dbRow;
  for (const user of LOGIN_USERS) {
    const password = process.env[user.passwordEnv];
    if (!password && user.optional) {
      // Fails closed: without this login nothing can be published.
      console.info(`login user ${user.name} skipped (${user.passwordEnv} not set)`);
      continue;
    }
    if (!password || !SAFE_PASSWORD.test(password)) {
      throw new Error(`${user.passwordEnv} must be 32–128 characters of A–Z, a–z, 0–9, _ or -`);
    }
    const [roleRow] = await sql<{ exists: boolean }[]>`
      select exists(select 1 from pg_roles where rolname = ${user.name}) as exists`;
    const exists = roleRow?.exists === true;
    const verb = exists ? 'ALTER' : 'CREATE';
    await sql.unsafe(
      `${verb} ROLE ${user.name} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD '${password}'`,
    );
    await sql.unsafe(`GRANT CONNECT ON DATABASE "${db}" TO ${user.name}`);
    for (const role of user.roles) await sql.unsafe(`GRANT ${role} TO ${user.name}`);
    console.info(`login user ${user.name} ${exists ? 'updated' : 'created'}`);
  }

  // pg-boss keeps its queue tables in its own schema, owned by the worker login (ADR-0005).
  await sql.unsafe('CREATE SCHEMA IF NOT EXISTS pgboss AUTHORIZATION familylife_worker');
  console.info('deploy step complete');
} finally {
  await sql.end();
}
