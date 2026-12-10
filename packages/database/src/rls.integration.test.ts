/**
 * RLS integration tests (ADR-0003). Synthetic data only.
 *
 * Needs TEST_DATABASE_ADMIN_URL: a Postgres URL for a superuser on a disposable server
 * (for example a local Docker container). The test creates a uniquely named database,
 * migrates it, runs, and drops it. Skipped when the variable is not set.
 *
 * Covers: T-SEC-004 (cross-household), T-SEC-005 / T-ACC-018 (partner health data),
 * T-SEC-025 (screening visibility), M1-19 / T-SEC-019 (append-only audit),
 * M1-25 (who may confirm a screening).
 */
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from './all-schema';
import { withUserTransaction, type Database, type UserTransaction } from './client';

const adminUrl = process.env['TEST_DATABASE_ADMIN_URL'];

describe.skipIf(!adminUrl)('row-level security (ADR-0003)', () => {
  const dbName = `familylife_rls_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  let admin: postgres.Sql;
  let client: postgres.Sql;
  let db: Database;

  // Synthetic identities. auth_* are JWT subjects; others are row IDs.
  const auth = {
    alex: randomUUID(),
    blair: randomUUID(),
    casey: randomUUID(),
    nobody: randomUUID(),
  };
  const ids = {
    users: { alex: randomUUID(), blair: randomUUID(), casey: randomUUID() },
    hh1: randomUUID(),
    hh2: randomUUID(),
    mAlex: randomUUID(),
    mBlair: randomUUID(),
    mCasey: randomUUID(),
    dep: randomUUID(),
  };

  beforeAll(async () => {
    admin = postgres(adminUrl!, { max: 1, onnotice: () => undefined });
    await admin.unsafe(`CREATE DATABASE ${dbName}`);
    const url = new URL(adminUrl!);
    url.pathname = `/${dbName}`;
    client = postgres(url.toString(), { max: 1, onnotice: () => undefined });
    db = drizzle(client, { schema });
    await migrate(db, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });

    // Seed as the owner (bypasses RLS). Household 1: Alex (owner) + Blair (adult) + one child.
    await client`insert into users (id, auth_user_id, display_name, is_synthetic) values
      (${ids.users.alex}, ${auth.alex}, 'Alex (synthetic)', true),
      (${ids.users.blair}, ${auth.blair}, 'Blair (synthetic)', true),
      (${ids.users.casey}, ${auth.casey}, 'Casey (synthetic)', true)`;
    await client`insert into households (id, name, is_synthetic) values
      (${ids.hh1}, 'Synthetic household 1', true), (${ids.hh2}, 'Synthetic household 2', true)`;
    await client`insert into memberships (id, household_id, user_id, role) values
      (${ids.mAlex}, ${ids.hh1}, ${ids.users.alex}, 'owner'),
      (${ids.mBlair}, ${ids.hh1}, ${ids.users.blair}, 'adult'),
      (${ids.mCasey}, ${ids.hh2}, ${ids.users.casey}, 'owner')`;
    await client`insert into dependents (id, household_id, nickname, age_band) values
      (${ids.dep}, ${ids.hh1}, 'Kid A', '4-8')`;
    await client`insert into dependent_guardians (dependent_id, membership_id) values (${ids.dep}, ${ids.mAlex})`;
    await client`insert into health_profiles (membership_id, version, height_cm, age_years)
      values (${ids.mAlex}, 1, 170, 40)`;
    await client`insert into safety_screenings
      (household_id, membership_id, version, completed, conflicting, allergy_status, confirmed_by_membership_id, confirmed_at)
      values (${ids.hh1}, ${ids.mAlex}, 1, true, false, 'NONE_REPORTED', ${ids.mAlex}, now())`;
    await client`insert into safety_screenings
      (household_id, dependent_id, version, completed, conflicting, allergy_status, confirmed_by_membership_id, confirmed_at)
      values (${ids.hh1}, ${ids.dep}, 1, true, false, 'NONE_REPORTED', ${ids.mAlex}, now())`;
    await client`insert into member_preferences (household_id, membership_id) values (${ids.hh1}, ${ids.mAlex})`;
  }, 60_000);

  afterAll(async () => {
    await client?.end();
    if (admin) {
      await admin.unsafe(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
      await admin.end();
    }
  });

  const as = <T>(sub: string, fn: (tx: UserTransaction) => Promise<T>) =>
    withUserTransaction(db, { sub }, fn);
  const count = async (tx: UserTransaction, table: string, where = 'true') => {
    const rows = await tx.execute(
      sql.raw(`select count(*)::int as n from ${table} where ${where}`),
    );
    return (rows as unknown as { n: number }[])[0]!.n;
  };
  // Drizzle wraps driver errors ("Failed query: ..."); assert on the underlying Postgres error.
  const rejectsWithDb = async (promise: Promise<unknown>, pattern: RegExp) => {
    const error: unknown = await promise.then(
      () => undefined,
      (e: unknown) => e,
    );
    expect(error, 'expected the database to refuse the statement').toBeInstanceOf(Error);
    const cause = (error as Error & { cause?: unknown }).cause;
    expect(cause instanceof Error ? cause.message : String(cause)).toMatch(pattern);
  };

  const TENANT_TABLES = [
    'households',
    'memberships',
    'dependents',
    'dependent_guardians',
    'member_preferences',
    'safety_screenings',
    'health_profiles',
    'consents',
    'audit_events',
  ];

  it('T-SEC-004: a member of another household sees zero rows of household 1 in every tenant table', async () => {
    await as(auth.casey, async (tx) => {
      expect(await count(tx, 'households', `id = '${ids.hh1}'`)).toBe(0);
      expect(await count(tx, 'memberships', `household_id = '${ids.hh1}'`)).toBe(0);
      expect(await count(tx, 'dependents', `household_id = '${ids.hh1}'`)).toBe(0);
      expect(await count(tx, 'dependent_guardians')).toBe(0);
      expect(await count(tx, 'member_preferences', `household_id = '${ids.hh1}'`)).toBe(0);
      expect(await count(tx, 'safety_screenings', `household_id = '${ids.hh1}'`)).toBe(0);
      expect(await count(tx, 'health_profiles')).toBe(0);
      expect(await count(tx, 'users', `id in ('${ids.users.alex}', '${ids.users.blair}')`)).toBe(0);
    });
  });

  it('a request without a known identity sees nothing', async () => {
    await as(auth.nobody, async (tx) => {
      for (const table of [...TENANT_TABLES, 'users']) {
        if (table !== 'audit_events') expect(await count(tx, table)).toBe(0);
      }
    });
    await rejectsWithDb(
      as(auth.nobody, (tx) => count(tx, 'audit_events')),
      /permission denied/,
    );
  });

  it('T-SEC-005 / T-ACC-018: the partner cannot read the other adult’s private health profile', async () => {
    await as(auth.blair, async (tx) => {
      expect(await count(tx, 'households', `id = '${ids.hh1}'`)).toBe(1);
      expect(await count(tx, 'health_profiles')).toBe(0);
    });
  });

  it('T-SEC-025: screenings are visible only to the adult concerned or the guardian', async () => {
    await as(auth.blair, async (tx) => {
      expect(await count(tx, 'safety_screenings')).toBe(0);
    });
    await as(auth.alex, async (tx) => {
      expect(await count(tx, 'safety_screenings')).toBe(2);
      expect(await count(tx, 'health_profiles')).toBe(1);
    });
  });

  it('M1-25: an adult cannot record a screening on behalf of another adult', async () => {
    await rejectsWithDb(
      as(auth.blair, (tx) =>
        tx.execute(sql`insert into safety_screenings
          (household_id, membership_id, version, completed, conflicting, allergy_status, confirmed_by_membership_id, confirmed_at)
          values (${ids.hh1}, ${ids.mAlex}, 2, true, false, 'NONE_REPORTED', ${ids.mBlair}, now())`),
      ),
      /row-level security/,
    );
  });

  it('M1-25: only a guardian can record a dependent’s screening', async () => {
    await rejectsWithDb(
      as(auth.blair, (tx) =>
        tx.execute(sql`insert into safety_screenings
          (household_id, dependent_id, version, completed, conflicting, allergy_status, confirmed_by_membership_id, confirmed_at)
          values (${ids.hh1}, ${ids.dep}, 2, true, false, 'NONE_REPORTED', ${ids.mBlair}, now())`),
      ),
      /row-level security/,
    );
    await as(auth.alex, (tx) =>
      tx.execute(sql`insert into safety_screenings
        (household_id, dependent_id, version, completed, conflicting, allergy_status, confirmed_by_membership_id, confirmed_at)
        values (${ids.hh1}, ${ids.dep}, 2, true, false, 'NONE_REPORTED', ${ids.mAlex}, now())`),
    );
  });

  it('an adult cannot write a health profile for someone else', async () => {
    await rejectsWithDb(
      as(auth.blair, (tx) =>
        tx.execute(
          sql`insert into health_profiles (membership_id, version) values (${ids.mAlex}, 2)`,
        ),
      ),
      /row-level security/,
    );
  });

  it('screenings and health profiles are immutable for app_user (no UPDATE or DELETE)', async () => {
    await rejectsWithDb(
      as(auth.alex, (tx) => tx.execute(sql`update health_profiles set height_cm = 171`)),
      /permission denied/,
    );
    await rejectsWithDb(
      as(auth.alex, (tx) => tx.execute(sql`delete from safety_screenings`)),
      /permission denied/,
    );
  });

  it('T-SEC-019: audit events are append-only and unreadable by app_user', async () => {
    await as(auth.alex, (tx) =>
      tx.execute(sql`insert into audit_events (household_id, actor_user_id, action)
        values (${ids.hh1}, ${ids.users.alex}, 'test.synthetic')`),
    );
    await rejectsWithDb(
      as(auth.alex, (tx) => count(tx, 'audit_events')),
      /permission denied for table audit_events/,
    );
    await rejectsWithDb(
      as(auth.alex, (tx) => tx.execute(sql`update audit_events set action = 'tampered'`)),
      /permission denied/,
    );
    await rejectsWithDb(
      as(auth.alex, (tx) => tx.execute(sql`delete from audit_events`)),
      /permission denied/,
    );
    await rejectsWithDb(
      as(auth.alex, (tx) =>
        tx.execute(
          sql`insert into audit_events (actor_user_id, action) values (${ids.users.blair}, 'spoof')`,
        ),
      ),
      /row-level security/,
    );
  });

  it('only the household owner can change memberships', async () => {
    await as(auth.blair, async (tx) => {
      await tx.execute(sql`update memberships set role = 'owner' where id = ${ids.mBlair}`);
    });
    const [row] = await client<
      { role: string }[]
    >`select role from memberships where id = ${ids.mBlair}`;
    expect(row?.role).toBe('adult');
  });

  it('claims are transaction-local and do not leak to the next query on the connection', async () => {
    await as(auth.alex, async (tx) => {
      expect(await count(tx, 'health_profiles')).toBe(1);
    });
    const [row] = await client<{ claims: string | null; role: string }[]>`
      select current_setting('request.jwt.claims', true) as claims, current_user as role`;
    expect(row?.claims ?? '').toBe('');
    expect(row?.role).not.toBe('app_user');
  });
});
