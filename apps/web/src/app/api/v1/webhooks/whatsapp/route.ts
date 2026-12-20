import { incomingTexts, whatsappSignatureValid, whatsappSubscribeChallenge } from '@rugo/adapters';
import { readText } from '../../../../../server/api';
import { container } from '../../../../../server/container';

export const dynamic = 'force-dynamic';

const REPLIES: Partial<Record<'proven' | 'no-match', string>> = {
  proven: 'Thank you, your number is confirmed. Go back to the Rugo app to finish signing in.',
  'no-match':
    'This sign-in code has expired or was made for another number. Start again in the Rugo app, from the phone that has this WhatsApp number.',
};

/** Meta's one-time check when the webhook address is saved in the WhatsApp settings. */
export function GET(request: Request): Response {
  const { whatsapp } = container();
  const challenge = whatsapp ? whatsappSubscribeChallenge(new URL(request.url), whatsapp.verifyToken) : null;
  return challenge === null
    ? new Response('Forbidden', { status: 403 })
    : new Response(challenge, { headers: { 'content-type': 'text/plain' } });
}

/**
 * Messages to Rugo's WhatsApp number. A sign-in code proves the sender's number. Always answers 200 once the
 * signature is good: Meta retries anything else for days.
 */
export async function POST(request: Request): Promise<Response> {
  const { whatsapp, appAuth, log } = container();
  if (!whatsapp) return new Response('Not found', { status: 404 });
  const raw = await readText(request).catch(() => null);
  if (raw === null || !whatsappSignatureValid(whatsapp.appSecret, raw, request.headers.get('x-hub-signature-256')))
    return new Response('Forbidden', { status: 403 });
  let body: unknown = null;
  try {
    body = JSON.parse(raw);
  } catch {
    return new Response('ok');
  }
  for (const message of incomingTexts(body)) {
    try {
      const outcome = await appAuth.proveWhatsApp(message.from, message.text);
      log.info({ id: message.id, outcome }, 'whatsapp message');
      const reply = outcome === 'proven' || outcome === 'no-match' ? REPLIES[outcome] : undefined;
      if (reply && whatsapp.replies) await whatsapp.replies.send(message.from, reply);
    } catch (error) {
      log.error({ id: message.id, err: error }, 'whatsapp message failed');
    }
  }
  return new Response('ok');
}
