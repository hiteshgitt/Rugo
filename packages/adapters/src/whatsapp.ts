/**
 * WhatsApp Cloud API (Meta), used for free sign-in: people send Rugo's business number a message, which costs
 * nothing, and Meta posts it to Rugo's webhook. Replies are optional (each business number gets 1,000 free service
 * messages a month, then Meta charges per message).
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

const GRAPH = 'https://graph.facebook.com/v27.0';

/** Meta signs each webhook with the app secret: X-Hub-Signature-256: sha256=<hex HMAC of the raw body>. */
export function whatsappSignatureValid(appSecret: string, rawBody: string, header: string | null): boolean {
  if (!header?.startsWith('sha256=')) return false;
  const expected = Buffer.from(createHmac('sha256', appSecret).update(rawBody, 'utf8').digest('hex'));
  const given = Buffer.from(header.slice('sha256='.length));
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Meta's check when the webhook is set up: echo hub.challenge only for our verify token. */
export function whatsappSubscribeChallenge(url: URL, verifyToken: string): string | null {
  const p = url.searchParams;
  const token = Buffer.from(p.get('hub.verify_token') ?? '');
  const ours = Buffer.from(verifyToken);
  const tokenOk = token.length === ours.length && timingSafeEqual(token, ours);
  return p.get('hub.mode') === 'subscribe' && tokenOk ? (p.get('hub.challenge') ?? '').slice(0, 200) : null;
}

export interface IncomingText {
  /** Message id, for logs. */
  id: string;
  /** Sender's number in digits, e.g. 919812345678. */
  from: string;
  text: string;
}

/** The text messages in one webhook delivery (statuses, media and other events are skipped). */
export function incomingTexts(body: unknown): IncomingText[] {
  const out: IncomingText[] = [];
  const entries = (body as { entry?: unknown[] } | null)?.entry;
  if (!Array.isArray(entries)) return out;
  for (const entry of entries) {
    const changes = (entry as { changes?: unknown[] }).changes;
    if (!Array.isArray(changes)) continue;
    for (const change of changes) {
      const messages = (change as { value?: { messages?: unknown[] } }).value?.messages;
      if (!Array.isArray(messages)) continue;
      for (const m of messages as { id?: unknown; from?: unknown; type?: unknown; text?: { body?: unknown } }[]) {
        if (m.type !== 'text' || typeof m.from !== 'string' || typeof m.text?.body !== 'string') continue;
        if (!/^\d{8,15}$/.test(m.from)) continue;
        out.push({ id: typeof m.id === 'string' ? m.id : '', from: m.from, text: m.text.body.slice(0, 1000) });
      }
    }
  }
  return out;
}

/** Sends a text reply inside the 24-hour window the person's own message opened. */
export function createWhatsAppReplies(o: { accessToken: string; phoneNumberId: string; fetch?: typeof fetch }) {
  const fetchFn = o.fetch ?? fetch;
  return {
    async send(to: string, body: string): Promise<void> {
      const response = await fetchFn(`${GRAPH}/${encodeURIComponent(o.phoneNumberId)}/messages`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${o.accessToken}` },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to,
          type: 'text',
          text: { preview_url: false, body },
        }),
        signal: AbortSignal.timeout(8_000),
      });
      if (!response.ok) throw new Error(`WhatsApp reply failed with ${response.status}`);
    },
  };
}
export type WhatsAppReplies = ReturnType<typeof createWhatsAppReplies>;
