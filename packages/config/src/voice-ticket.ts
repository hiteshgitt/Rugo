import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

/** A one-minute pass from the web app to the voice gateway, naming the member of staff who may open one call. */
const LIFETIME_MS = 60_000;

const sign = (secret: string, payload: string) => createHmac('sha256', secret).update(payload).digest('base64url');

export function createVoiceTicket(secret: string, staffId: string, now = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({ staffId, exp: now + LIFETIME_MS, nonce: randomUUID() })).toString(
    'base64url',
  );
  return `${payload}.${sign(secret, payload)}`;
}

/** The staff id, or null if the ticket is forged, malformed or expired. */
export function verifyVoiceTicket(secret: string, ticket: string, now = Date.now()): string | null {
  const [payload, signature, extra] = ticket.split('.');
  if (!payload || !signature || extra !== undefined) return null;
  const expected = Buffer.from(sign(secret, payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const { staffId, exp } = JSON.parse(Buffer.from(payload, 'base64url').toString()) as {
      staffId?: unknown;
      exp?: unknown;
    };
    return typeof staffId === 'string' && typeof exp === 'number' && exp > now ? staffId : null;
  } catch {
    return null;
  }
}
