/**
 * Server-only configuration, read from the environment and validated.
 * Fails closed: anything other than SAFETY_MODE=non_production is treated as production.
 */
export type AuthProvider = 'local_stub' | 'supabase';

export interface ServerConfig {
  databaseUrl: string | null;
  authProvider: AuthProvider;
  localAuthSecret: string | null;
  safetyMode: 'production' | 'non_production';
}

export function readServerConfig(
  env: Record<string, string | undefined> = process.env,
): ServerConfig {
  return {
    databaseUrl: env['DATABASE_URL'] || null,
    authProvider: env['AUTH_PROVIDER'] === 'local_stub' ? 'local_stub' : 'supabase',
    localAuthSecret: env['LOCAL_AUTH_SECRET'] || null,
    safetyMode: env['SAFETY_MODE'] === 'non_production' ? 'non_production' : 'production',
  };
}

/**
 * The local stand-in sign-in exists only for development on the founder's machine.
 * It needs an explicit opt-in, non-production safety mode and a strong signing secret.
 * docker-compose.yml pins AUTH_PROVIDER=supabase for deployed containers.
 */
export function localStubAllowed(config: ServerConfig): boolean {
  return (
    config.authProvider === 'local_stub' &&
    config.safetyMode === 'non_production' &&
    config.localAuthSecret !== null &&
    config.localAuthSecret.length >= 32
  );
}
