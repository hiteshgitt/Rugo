/**
 * Rugo's Telegram sign-in bot (free). Telegram posts each message to Rugo's webhook with the secret token given
 * to setWebhook in the X-Telegram-Bot-Api-Secret-Token header; the bot asks people to share their phone number
 * with Telegram's own button, which sends the number of their Telegram account.
 * Errors name the HTTP status only: API URLs hold the bot token.
 */
import { timingSafeEqual } from 'node:crypto';

export function telegramSecretValid(expected: string, header: string | null): boolean {
  const given = Buffer.from(header ?? '');
  const ours = Buffer.from(expected);
  return given.length === ours.length && timingSafeEqual(given, ours);
}

export type SignInBotUpdate =
  | { kind: 'text'; userId: string; chatId: string; text: string }
  | { kind: 'contact'; userId: string; chatId: string; contactUserId: string | null; phone: string };

/** The one message in a Telegram update, from a private chat; anything else is null. */
export function signInBotUpdate(body: unknown): SignInBotUpdate | null {
  const message = (body as { message?: unknown } | null)?.message as
    | {
        from?: { id?: unknown; is_bot?: unknown };
        chat?: { id?: unknown; type?: unknown };
        text?: unknown;
        contact?: { phone_number?: unknown; user_id?: unknown };
      }
    | undefined;
  if (!message || message.chat?.type !== 'private' || message.from?.is_bot === true) return null;
  if (typeof message.from?.id !== 'number' || typeof message.chat.id !== 'number') return null;
  const userId = String(message.from.id);
  const chatId = String(message.chat.id);
  const contact = message.contact;
  if (contact && typeof contact.phone_number === 'string')
    return {
      kind: 'contact',
      userId,
      chatId,
      contactUserId: typeof contact.user_id === 'number' ? String(contact.user_id) : null,
      phone: contact.phone_number.slice(0, 32),
    };
  if (typeof message.text === 'string') return { kind: 'text', userId, chatId, text: message.text.slice(0, 300) };
  return null;
}

export function createSignInBot(o: { botToken: string; fetch?: typeof fetch }) {
  const call = async (method: string, body: Record<string, unknown>) => {
    const res = await (o.fetch ?? fetch)(`https://api.telegram.org/bot${o.botToken}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Telegram ${method} failed (HTTP ${res.status})`);
  };
  return {
    /** A message with Telegram's "share my phone number" button. */
    askContact: (chatId: string, text: string, button: string) =>
      call('sendMessage', {
        chat_id: chatId,
        text,
        reply_markup: {
          keyboard: [[{ text: button, request_contact: true }]],
          one_time_keyboard: true,
          resize_keyboard: true,
        },
      }),
    /** A plain message; takes the share button away. */
    say: (chatId: string, text: string) =>
      call('sendMessage', { chat_id: chatId, text, reply_markup: { remove_keyboard: true } }),
  };
}
export type SignInBot = ReturnType<typeof createSignInBot>;
