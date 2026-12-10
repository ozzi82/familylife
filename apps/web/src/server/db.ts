/**
 * One database client per server process, for the application login user (app_user).
 * Never the owner role (ADR-0003).
 */
import { createDatabase, type Database } from '@familylife/database';
import { readServerConfig } from './config';

const globalForDb = globalThis as typeof globalThis & { __familylifeDb?: Database };

export function getDb(): Database {
  if (globalForDb.__familylifeDb) return globalForDb.__familylifeDb;
  const { databaseUrl } = readServerConfig();
  if (!databaseUrl) throw new Error('DATABASE_URL is not configured');
  const { db } = createDatabase(databaseUrl);
  globalForDb.__familylifeDb = db;
  return db;
}
