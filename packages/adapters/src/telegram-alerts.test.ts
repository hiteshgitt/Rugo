import { describe, expect, it, vi } from 'vitest';
import { createTelegramAlerts } from './telegram-alerts';

describe('telegram alerts', () => {
  it('posts the text to the chat and never puts the token in the error', async () => {
    const f = vi.fn(async () => new Response('{}', { status: 200 }));
    await createTelegramAlerts({ botToken: '123:abc', chatId: '-42', fetch: f as typeof fetch })('hello');
    expect(f).toHaveBeenCalledWith('https://api.telegram.org/bot123:abc/sendMessage', expect.anything());
    expect(JSON.parse((f.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)).toMatchObject({
      chat_id: '-42',
      text: 'hello',
    });
    const refused = vi.fn(async () => new Response('no', { status: 401 }));
    const send = createTelegramAlerts({ botToken: '123:secret', chatId: '1', fetch: refused as typeof fetch });
    await expect(send('x')).rejects.toThrow('HTTP 401');
    await expect(send('x')).rejects.not.toThrow('secret');
  });
});
