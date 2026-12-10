export const PACKAGE_NAME = '@familylife/database' as const;

export * as schema from './schema';
export {
  createDatabase,
  withUserTransaction,
  type Database,
  type UserTransaction,
  type VerifiedClaims,
} from './client';
export * from './households';
