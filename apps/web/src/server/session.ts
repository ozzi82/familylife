/**
 * Resolves the verified identity for the current request. Server components and actions only.
 * Today only the local stand-in exists; Supabase Auth plugs in here (M1-13).
 */
import { cookies } from 'next/headers';
import { localStubAllowed, readServerConfig } from './config';
import {
  LOCAL_SESSION_COOKIE,
  LOCAL_SESSION_TTL_SECONDS,
  signLocalSession,
  verifyLocalSession,
} from './local-session';

export interface SessionIdentity {
  sub: string;
  name: string;
}

export async function getSessionIdentity(): Promise<SessionIdentity | null> {
  const config = readServerConfig();
  if (!localStubAllowed(config)) return null;
  const token = (await cookies()).get(LOCAL_SESSION_COOKIE)?.value;
  const payload = verifyLocalSession(token, config.localAuthSecret!, Date.now());
  return payload ? { sub: payload.sub, name: payload.name } : null;
}

export async function startLocalSession(identity: SessionIdentity): Promise<void> {
  const config = readServerConfig();
  if (!localStubAllowed(config)) throw new Error('Local sign-in is not enabled');
  const exp = Math.floor(Date.now() / 1000) + LOCAL_SESSION_TTL_SECONDS;
  (await cookies()).set(
    LOCAL_SESSION_COOKIE,
    signLocalSession({ ...identity, exp }, config.localAuthSecret!),
    { httpOnly: true, sameSite: 'lax', path: '/', maxAge: LOCAL_SESSION_TTL_SECONDS },
  );
}

export async function endSession(): Promise<void> {
  (await cookies()).delete(LOCAL_SESSION_COOKIE);
}
