import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createWhatsAppReplies, incomingTexts, whatsappSignatureValid, whatsappSubscribeChallenge } from './whatsapp';

const SECRET = 'test-only-app-secret';
const sign = (body: string) => `sha256=${createHmac('sha256', SECRET).update(body).digest('hex')}`;

/** The shape Meta posts for one incoming text message. */
const delivery = (from: string, body: string, type = 'text') => ({
  object: 'whatsapp_business_account',
  entry: [
    {
      id: 'waba-id',
      changes: [
        {
          field: 'messages',
          value: {
            messaging_product: 'whatsapp',
            metadata: { display_phone_number: '919000000001', phone_number_id: '123' },
            contacts: [{ wa_id: from, profile: { name: 'Test' } }],
            messages: [{ id: 'wamid.1', from, timestamp: '1800000000', type, text: { body } }],
          },
        },
      ],
    },
  ],
});

describe('WhatsApp webhook', () => {
  it('accepts only bodies signed with the app secret', () => {
    const body = JSON.stringify(delivery('919812345678', 'hi'));
    expect(whatsappSignatureValid(SECRET, body, sign(body))).toBe(true);
    expect(whatsappSignatureValid(SECRET, `${body} `, sign(body))).toBe(false);
    expect(whatsappSignatureValid('another-secret', body, sign(body))).toBe(false);
    expect(whatsappSignatureValid(SECRET, body, null)).toBe(false);
    expect(whatsappSignatureValid(SECRET, body, 'sha256=abc')).toBe(false);
  });

  it('answers the subscription check only with the verify token', () => {
    const url = (token: string) =>
      new URL(`https://rugo.test/api?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=1158201444`);
    expect(whatsappSubscribeChallenge(url('our-verify-token'), 'our-verify-token')).toBe('1158201444');
    expect(whatsappSubscribeChallenge(url('wrong-token'), 'our-verify-token')).toBeNull();
  });

  it('reads text messages and skips statuses, media and junk', () => {
    expect(incomingTexts(delivery('919812345678', 'Rugo sign-in code: K7QM-2XPA'))).toEqual([
      { id: 'wamid.1', from: '919812345678', text: 'Rugo sign-in code: K7QM-2XPA' },
    ]);
    expect(incomingTexts(delivery('919812345678', 'x', 'image'))).toEqual([]);
    expect(incomingTexts({ entry: [{ changes: [{ value: { statuses: [{ id: 'x' }] } }] }] })).toEqual([]);
    expect(incomingTexts(delivery('not-a-number', 'x'))).toEqual([]);
    expect(incomingTexts(null)).toEqual([]);
  });

  it('sends a reply through the Graph API', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const replies = createWhatsAppReplies({
      accessToken: 'test-token',
      phoneNumberId: '123',
      fetch: (async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response('{}');
      }) as unknown as typeof fetch,
    });
    await replies.send('919812345678', 'Done');
    expect(calls[0]?.url).toBe('https://graph.facebook.com/v27.0/123/messages');
    expect(JSON.parse(String(calls[0]?.init.body))).toMatchObject({ to: '919812345678', text: { body: 'Done' } });
  });
});
