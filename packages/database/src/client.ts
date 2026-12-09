import { sql } from 'drizzle-orm';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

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
  if (!/^[0-9a-f-]{36}$/i.test(claims.sub)) throw new Error('Invalid subject claim');
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('request.jwt.claims', ${JSON.stringify(claims)}, true)`);
    await tx.execute(sql`set local role app_user`);
    return fn(tx);
  });
}
