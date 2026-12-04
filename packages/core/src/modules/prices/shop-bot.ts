import type { ShopInbox } from './shop-inbox';

export interface ShopBotPort {
  updates(offset: number): Promise<{ updateId: number; chatId: string; text: string }[]>;
  send(chatId: string, text: string): Promise<'sent' | 'blocked' | 'failed'>;
}

/**
 * Rugo's Telegram bot for shops: "/start <code>" (from the shop's Rugo page) links the chat, "/stop" unlinks it, and
 * each new customer question is sent once. The message never contains the shop's private link or who asked.
 */
export function createShopBot(inbox: ShopInbox, bot: ShopBotPort) {
  let offset = 0;
  return {
    async poll(): Promise<{ linked: number; notified: number }> {
      let linked = 0;
      for (const m of await bot.updates(offset)) {
        offset = Math.max(offset, m.updateId + 1);
        if (!m.chatId) continue;
        const start = /^\/start(?:\s+([A-Za-z0-9_-]{16}))?\s*$/.exec(m.text);
        if (start) {
          const shop = start[1] ? await inbox.linkTelegram(start[1], m.chatId) : null;
          if (shop) linked += 1;
          await bot.send(
            m.chatId,
            shop
              ? `Done. Rugo will message you here when a customer asks ${shop} something. Send /stop to turn it off.`
              : 'This link has expired. Open your Rugo page and press "Get new questions on Telegram" again.',
          );
        } else if (/^\/stop\b/.test(m.text)) {
          await inbox.unlinkTelegram(m.chatId);
          await bot.send(m.chatId, 'Stopped. Rugo will not message you here. Your Rugo page still works.');
        }
      }
      const sent: string[] = [];
      for (const n of await inbox.pending()) {
        const result = await bot.send(
          n.chatId,
          `New question from a Rugo customer for ${n.shop}:\n"${n.question}"\n\nOpen your Rugo page (the link Rugo sent you) to answer. Your answer goes straight to them.`,
        );
        if (result === 'sent') sent.push(n.questionId);
        else if (result === 'blocked') await inbox.unlinkTelegram(n.chatId);
      }
      await inbox.markNotified(sent);
      return { linked, notified: sent.length };
    },
  };
}
