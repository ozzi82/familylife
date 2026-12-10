/**
 * Local stand-in session tokens: an HMAC-SHA256 signed payload in an httpOnly cookie.
 * Development only (see localStubAllowed). Replaced by Supabase Auth sessions (M1-13).
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

export const LOCAL_SESSION_COOKIE = 'fl_local_session';
export const LOCAL_SESSION_TTL_SECONDS = 12 * 60 * 60;

const Payload = z.object({
  sub: z.uuid(),
  name: z.string().min(1).max(60),
  exp: z.number().int().positive(),
});
export type LocalSessionPayload = z.infer<typeof Payload>;

const encode = (value: string | Buffer) => Buffer.from(value).toString('base64url');
const mac = (body: string, secret: string) =>
  createHmac('sha256', secret).update(body).digest('base64url');

export function signLocalSession(payload: LocalSessionPayload, secret: string): string {
  const body = encode(JSON.stringify(Payload.parse(payload)));
  return `${body}.${mac(body, secret)}`;
}

/** Returns the payload only if the signature matches and the token has not expired. */
export function verifyLocalSession(
  token: string | undefined,
  secret: string,
  nowMs: number,
): LocalSessionPayload | null {
  if (!token) return null;
  const [body, signature, extra] = token.split('.');
  if (!body || !signature || extra !== undefined) return null;
  const expected = Buffer.from(mac(body, secret));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const parsed = Payload.safeParse(JSON.parse(Buffer.from(body, 'base64url').toString('utf8')));
    if (!parsed.success || parsed.data.exp * 1000 <= nowMs) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

/** Fixed synthetic demo identities for local development. Not real people. */
export const DEMO_PEOPLE = [
  { key: 'alex', name: 'Alex (demo)', sub: '5d1f8f8e-2c3a-4a51-9d0e-0a1b2c3d4e01' },
  { key: 'blair', name: 'Blair (demo)', sub: '5d1f8f8e-2c3a-4a51-9d0e-0a1b2c3d4e02' },
  { key: 'casey', name: 'Casey (demo)', sub: '5d1f8f8e-2c3a-4a51-9d0e-0a1b2c3d4e03' },
] as const;
