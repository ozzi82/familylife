import { describe, expect, it } from 'vitest';
import { localStubAllowed, readServerConfig } from './config';
import { signLocalSession, verifyLocalSession } from './local-session';

const SECRET = 'x'.repeat(40);
const SUB = '5d1f8f8e-2c3a-4a51-9d0e-0a1b2c3d4e01';
const NOW = Date.UTC(2026, 11, 10, 12);
const exp = NOW / 1000 + 3600;

describe('local stand-in session tokens', () => {
  it('round-trips a valid token', () => {
    const token = signLocalSession({ sub: SUB, name: 'Alex (demo)', exp }, SECRET);
    expect(verifyLocalSession(token, SECRET, NOW)).toEqual({ sub: SUB, name: 'Alex (demo)', exp });
  });

  it('rejects a tampered payload, a wrong secret, an expired token and junk', () => {
    const token = signLocalSession({ sub: SUB, name: 'Alex (demo)', exp }, SECRET);
    const [body, sig] = token.split('.');
    const forged = Buffer.from(
      JSON.stringify({ sub: '5d1f8f8e-2c3a-4a51-9d0e-0a1b2c3d4e02', name: 'Blair', exp }),
    ).toString('base64url');
    expect(verifyLocalSession(`${forged}.${sig}`, SECRET, NOW)).toBeNull();
    expect(verifyLocalSession(token, 'y'.repeat(40), NOW)).toBeNull();
    expect(verifyLocalSession(token, SECRET, exp * 1000)).toBeNull();
    expect(verifyLocalSession(`${body}.${sig}.extra`, SECRET, NOW)).toBeNull();
    expect(verifyLocalSession('not-a-token', SECRET, NOW)).toBeNull();
    expect(verifyLocalSession(undefined, SECRET, NOW)).toBeNull();
  });

  it('refuses to sign a payload that is not a UUID subject', () => {
    expect(() => signLocalSession({ sub: 'admin', name: 'x', exp }, SECRET)).toThrow();
  });
});

describe('local stand-in guard', () => {
  const base = {
    AUTH_PROVIDER: 'local_stub',
    SAFETY_MODE: 'non_production',
    LOCAL_AUTH_SECRET: SECRET,
  };

  it('is allowed only with explicit opt-in, non-production mode and a strong secret', () => {
    expect(localStubAllowed(readServerConfig(base))).toBe(true);
    expect(localStubAllowed(readServerConfig({ ...base, AUTH_PROVIDER: 'supabase' }))).toBe(false);
    expect(localStubAllowed(readServerConfig({ ...base, AUTH_PROVIDER: undefined }))).toBe(false);
    expect(localStubAllowed(readServerConfig({ ...base, SAFETY_MODE: 'production' }))).toBe(false);
    expect(localStubAllowed(readServerConfig({ ...base, SAFETY_MODE: undefined }))).toBe(false);
    expect(localStubAllowed(readServerConfig({ ...base, LOCAL_AUTH_SECRET: 'short' }))).toBe(false);
    expect(localStubAllowed(readServerConfig({ ...base, LOCAL_AUTH_SECRET: undefined }))).toBe(
      false,
    );
  });

  it('treats any unrecognised safety mode as production', () => {
    expect(readServerConfig({ SAFETY_MODE: 'NON_PRODUCTION' }).safetyMode).toBe('production');
    expect(readServerConfig({}).safetyMode).toBe('production');
  });
});
