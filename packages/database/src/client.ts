import { sql } from 'drizzle-orm';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './all-schema';

export type Database = PostgresJsDatabase<typeof schema>;
export type UserTransaction = Parameters<Parameters<Database['transaction']>[0]>[0];

/**
 * Create a database client for the application's login user (never the owner role).
 * The login user must be a member of app_user (and publisher/worker where applicable).
 */
export function createDatabase(url: string): { db: Database; close: () => Promise<void> } {
  if (!url) throw new Error('Database URL is not configured');
  const client = postgres(url, { prepare: false });
  return { db: drizzle(client, { schema }), close: () => client.end() };
}

/** Verified identity of the caller; `sub` is the Supabase Auth user id from a server-verified session. */
export interface VerifiedClaims {
  sub: string;
  role?: string;
}

/**
 * Run `fn` as `app_user` with the caller's claims, inside one transaction (ADR-0003).
 * RLS policies resolve identity through app.current_user_id(). The settings are
 * transaction-local, so they can never leak to another request on a pooled connection.
 */
export async function withUserTransaction<T>(
  db: Database,
  claims: VerifiedClaims,
  fn: (tx: UserTransaction) => Promise<T>,
): Promise<T> {
  return withRoleTransaction(db, 'app_user', claims, fn);
}

/**
 * Run `fn` as the `publisher` role (publication service only, SAFETY_ENGINE §7). The claims are
 * those of the authenticated adult who approved the plan; RLS limits the publisher to that
 * adult's household. `db` must be the publication service's own connection.
 */
export async function withPublisherTransaction<T>(
  db: Database,
  claims: VerifiedClaims,
  fn: (tx: UserTransaction) => Promise<T>,
): Promise<T> {
  return withRoleTransaction(db, 'publisher', claims, fn);
}

/** Run `fn` as the `curator` role (catalog review tooling; every write is audited). */
export async function withCuratorTransaction<T>(
  db: Database,
  claims: VerifiedClaims,
  fn: (tx: UserTransaction) => Promise<T>,
): Promise<T> {
  return withRoleTransaction(db, 'curator', claims, fn);
}

const RUNTIME_ROLES = ['app_user', 'publisher', 'curator'] as const;

async function withRoleTransaction<T>(
  db: Database,
  role: (typeof RUNTIME_ROLES)[number],
  claims: VerifiedClaims,
  fn: (tx: UserTransaction) => Promise<T>,
): Promise<T> {
  if (!/^[0-9a-f-]{36}$/i.test(claims.sub)) throw new Error('Invalid subject claim');
  if (!RUNTIME_ROLES.includes(role)) throw new Error('Unknown role');
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('request.jwt.claims', ${JSON.stringify(claims)}, true)`);
    // Role names come from the fixed list above, never from input.
    await tx.execute(sql.raw(`set local role ${role}`));
    return fn(tx);
  });
}
