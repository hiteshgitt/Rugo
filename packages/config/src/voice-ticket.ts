import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

/**
 * A one-minute pass from the web app to the voice gateway for one call. Staff tickets name the member of staff
 * (browser voice test); customer tickets name the signed-in app customer and their verified number.
 */
const LIFETIME_MS = 60_000;

export type CallTicket =
  { kind: 'staff'; id: string } | { kind: 'customer'; id: string; phone: string; name: string | null };

const sign = (secret: string, payload: string) => createHmac('sha256', secret).update(payload).digest('base64url');
function create(secret: string, body: Record<string, string>, now: number): string {
  const payload = Buffer.from(JSON.stringify({ ...body, exp: now + LIFETIME_MS, nonce: randomUUID() })).toString(
    'base64url',
  );
  return `${payload}.${sign(secret, payload)}`;
}

export const createVoiceTicket = (secret: string, staffId: string, now = Date.now()): string =>
  create(secret, { kind: 'staff', staffId }, now);

/** `name` is the customer's profile name, if any, so Rugo can greet them by it. */
export const createCustomerVoiceTicket = (
  secret: string,
  customerId: string,
  phone: string,
  name: string | null = null,
  now = Date.now(),
) => create(secret, { kind: 'customer', customerId, phone, ...(name ? { name } : {}) }, now);

/** The ticket's holder, or null if it is forged, malformed or expired. */
export function verifyCallTicket(secret: string, ticket: string, now = Date.now()): CallTicket | null {
  const [payload, signature, extra] = ticket.split('.');
  if (!payload || !signature || extra !== undefined) return null;
  const expected = Buffer.from(sign(secret, payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const t = JSON.parse(Buffer.from(payload, 'base64url').toString()) as Record<string, unknown>;
    if (typeof t.exp !== 'number' || t.exp <= now) return null;
    if (t.kind === 'customer' && typeof t.customerId === 'string' && typeof t.phone === 'string')
      return { kind: 'customer', id: t.customerId, phone: t.phone, name: typeof t.name === 'string' ? t.name : null };
    if ((t.kind === 'staff' || t.kind === undefined) && typeof t.staffId === 'string')
      return { kind: 'staff', id: t.staffId };
    return null;
  } catch {
    return null;
  }
}

/** The staff id for a staff ticket; null for anything else, including customer tickets. */
export function verifyVoiceTicket(secret: string, ticket: string, now = Date.now()): string | null {
  const t = verifyCallTicket(secret, ticket, now);
  return t?.kind === 'staff' ? t.id : null;
}
