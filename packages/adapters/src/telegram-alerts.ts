/**
 * Sends operations alerts to a Telegram chat through a bot (free). Alert text carries counts and states only, never
 * customer details, so nothing personal leaves India this way.
 */
export function createTelegramAlerts(o: {
  botToken: string;
  chatId: string;
  fetch?: typeof fetch;
}): (text: string) => Promise<void> {
  const send = o.fetch ?? fetch;
  return async (text) => {
    const res = await send(`https://api.telegram.org/bot${o.botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: o.chatId, text: text.slice(0, 4000), disable_web_page_preview: true }),
      signal: AbortSignal.timeout(10_000),
    });
    // The status only: the URL holds the bot token.
    if (!res.ok) throw new Error(`Telegram refused the alert (HTTP ${res.status})`);
  };
}

/** Tells an outside dead-man's switch (e.g. Healthchecks.io) that the worker is alive; it alerts when pings stop. */
export function createPing(url: string, f: typeof fetch = fetch): () => Promise<void> {
  return async () => {
    await f(url, { method: 'POST', signal: AbortSignal.timeout(10_000) });
  };
}

export interface BotMessage {
  updateId: number;
  chatId: string;
  text: string;
}

/**
 * A Telegram bot read by polling (no public webhook needed). Errors name the HTTP status only: URLs hold the token.
 */
export function createTelegramBot(o: { botToken: string; fetch?: typeof fetch }) {
  const call = async (method: string, body: Record<string, unknown>) => {
    const res = await (o.fetch ?? fetch)(`https://api.telegram.org/bot${o.botToken}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    return { status: res.status, body: res.ok ? ((await res.json()) as { result?: unknown }) : null };
  };
  return {
    /** Messages after `offset` (pass the last update id + 1). */
    async updates(offset: number): Promise<BotMessage[]> {
      const { status, body } = await call('getUpdates', { offset, timeout: 0, allowed_updates: ['message'] });
      if (!body) throw new Error(`Telegram getUpdates failed (HTTP ${status})`);
      const result = (body.result ?? []) as {
        update_id: number;
        message?: { chat?: { id?: number }; text?: string };
      }[];
      return result.map((u) => ({
        updateId: u.update_id,
        chatId: String(u.message?.chat?.id ?? ''),
        text: String(u.message?.text ?? '').slice(0, 200),
      }));
    },
    /** 'sent', 'blocked' (the person stopped or blocked the bot) or 'failed'. */
    async send(chatId: string, text: string): Promise<'sent' | 'blocked' | 'failed'> {
      const { status } = await call('sendMessage', {
        chat_id: chatId,
        text: text.slice(0, 4000),
        disable_web_page_preview: true,
      });
      return status === 200 ? 'sent' : status === 403 ? 'blocked' : 'failed';
    },
  };
}
export type TelegramBot = ReturnType<typeof createTelegramBot>;
