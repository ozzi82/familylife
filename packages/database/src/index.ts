export const PACKAGE_NAME = '@familylife/database' as const;

export * as schema from './all-schema';
export {
  createDatabase,
  withCuratorTransaction,
  withPublisherTransaction,
  withUserTransaction,
  type Database,
  type UserTransaction,
  type VerifiedClaims,
} from './client';
export * from './households';
export * from './safety-catalog';
export * from './recommendations';
// publishValidated stays internal: production code publishes only through publishPlan.
export {
  failClosed,
  publishPlan,
  reasonForError,
  type PublishOutcome,
  type PublishRequest,
} from './publication';
