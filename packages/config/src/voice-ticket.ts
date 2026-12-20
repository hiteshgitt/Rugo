import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

/**
 * A one-minute pass from the web app to the voice gateway for one call. Staff tickets name the member of staff
 * (browser voice test); customer tickets name the signed-in app customer and their verified number.
 */
const LIFETIME_MS = 60_000;

/** Where the app says the caller is now: area, city and PIN code worked out on the phone; never coordinates. */
export interface CallerPlace {
  area?: string;
  city?: string;
  pinCode?: string;
  /** Rounded to about 1 km on the phone; used only to rank nearby search results. */
  lat?: number;
  lng?: number;
}
export interface CustomerExtras {
  /** From the customer's own profile. */
  name?: string | null;
  pinCode?: string | null;
  place?: CallerPlace | null;
  /** Profile language: mr, hi or en. */
  language?: string | null;
  /** One line about their latest open request or recent call. */
  recent?: string | null;
  /** The quick ask the caller tapped to start the call, e.g. "Kirana near me". */
  ask?: string | null;
  /** What their previous call, minutes ago, was about, so a call that dropped can carry on. */
  previous?: string | null;
}
export type CallTicket =
  | { kind: 'staff'; id: string }
  /** A staff member plays a business so Rugo's AI can phone "them" about one customer question. */
  | { kind: 'business-test'; id: string; questionId: string }
  | {
      kind: 'customer';
      id: string;
      phone: string;
      name: string | null;
      pinCode: string | null;
      place: CallerPlace | null;
      language: string | null;
      recent: string | null;
      ask: string | null;
      previous: string | null;
    };

const sign = (secret: string, payload: string) => createHmac('sha256', secret).update(payload).digest('base64url');
function create(secret: string, body: Record<string, string>, now: number): string {
  const payload = Buffer.from(JSON.stringify({ ...body, exp: now + LIFETIME_MS, nonce: randomUUID() })).toString(
    'base64url',
  );
  return `${payload}.${sign(secret, payload)}`;
}

export const createVoiceTicket = (secret: string, staffId: string, now = Date.now()): string =>
  create(secret, { kind: 'staff', staffId }, now);

/** Staff test of Rugo's AI phoning a business: the staff member answers as the business. */
export const createBusinessTestTicket = (secret: string, staffId: string, questionId: string, now = Date.now()) =>
  create(secret, { kind: 'business-test', staffId, questionId }, now);

/** Customer ticket. Extras let Rugo greet them by name and confirm where they are, instead of asking again. */
export const createCustomerVoiceTicket = (
  secret: string,
  customerId: string,
  phone: string,
  extras: CustomerExtras = {},
  now = Date.now(),
) =>
  create(
    secret,
    {
      kind: 'customer',
      customerId,
      phone,
      ...(extras.name ? { name: extras.name } : {}),
      ...(extras.pinCode ? { pinCode: extras.pinCode } : {}),
      ...(extras.place ? { place: JSON.stringify(extras.place) } : {}),
      ...(extras.language ? { language: extras.language } : {}),
      ...(extras.recent ? { recent: extras.recent.slice(0, 200) } : {}),
      ...(extras.ask ? { ask: extras.ask.slice(0, 80) } : {}),
      ...(extras.previous ? { previous: extras.previous.slice(0, 900) } : {}),
    },
    now,
  );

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
      return {
        kind: 'customer',
        id: t.customerId,
        phone: t.phone,
        name: typeof t.name === 'string' ? t.name : null,
        pinCode: typeof t.pinCode === 'string' ? t.pinCode : null,
        place: typeof t.place === 'string' ? (JSON.parse(t.place) as CallerPlace) : null,
        language: typeof t.language === 'string' ? t.language : null,
        recent: typeof t.recent === 'string' ? t.recent : null,
        ask: typeof t.ask === 'string' ? t.ask : null,
        previous: typeof t.previous === 'string' ? t.previous : null,
      };
    if (t.kind === 'business-test' && typeof t.staffId === 'string' && typeof t.questionId === 'string')
      return { kind: 'business-test', id: t.staffId, questionId: t.questionId };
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
