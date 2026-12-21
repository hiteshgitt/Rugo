import { describe, expect, it } from 'vitest';
import { createSignInBot, signInBotUpdate, telegramSecretValid } from './telegram-sign-in';

const update = (message: object) => ({ update_id: 1, message });
const from = { id: 111, is_bot: false, first_name: 'Test' };
const chat = { id: 111, type: 'private' };

describe('Telegram sign-in bot', () => {
  it('accepts only the secret token given to setWebhook', () => {
    expect(telegramSecretValid('our-secret-token', 'our-secret-token')).toBe(true);
    expect(telegramSecretValid('our-secret-token', 'other-secret-tok')).toBe(false);
    expect(telegramSecretValid('our-secret-token', null)).toBe(false);
  });

  it('reads texts and shared contacts from private chats only', () => {
    expect(signInBotUpdate(update({ from, chat, text: '/start abc' }))).toEqual({
      kind: 'text',
      userId: '111',
      chatId: '111',
      text: '/start abc',
    });
    expect(
      signInBotUpdate(update({ from, chat, contact: { phone_number: '919812345678', user_id: 111, first_name: 'T' } })),
    ).toEqual({ kind: 'contact', userId: '111', chatId: '111', contactUserId: '111', phone: '919812345678' });
    // A forwarded contact card has no user id, or someone else's.
    expect(signInBotUpdate(update({ from, chat, contact: { phone_number: '+919812345678' } }))).toMatchObject({
      contactUserId: null,
    });
    expect(signInBotUpdate(update({ from, chat: { id: -5, type: 'group' }, text: 'hi' }))).toBeNull();
    expect(signInBotUpdate(update({ from: { id: 9, is_bot: true }, chat, text: 'hi' }))).toBeNull();
    expect(signInBotUpdate({ update_id: 2, edited_message: {} })).toBeNull();
    expect(signInBotUpdate(null)).toBeNull();
  });

  it('asks for the number with Telegram’s share button', async () => {
    const sent: { url: string; body: unknown }[] = [];
    const bot = createSignInBot({
      botToken: '123:test',
      fetch: (async (url: string, init: RequestInit) => {
        sent.push({ url, body: JSON.parse(String(init.body)) });
        return new Response('{"ok":true}');
      }) as unknown as typeof fetch,
    });
    await bot.askContact('111', 'Share your number', 'Share my phone number');
    expect(sent[0]?.url).toBe('https://api.telegram.org/bot123:test/sendMessage');
    expect(sent[0]?.body).toMatchObject({
      chat_id: '111',
      reply_markup: { keyboard: [[{ text: 'Share my phone number', request_contact: true }]] },
    });
  });
});
