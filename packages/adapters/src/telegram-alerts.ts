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
