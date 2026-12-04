import type { ShopInbox } from './shop-inbox';

export interface ShopBotPort {
  updates(offset: number): Promise<{ updateId: number; chatId: string; text: string }[]>;
  send(chatId: string, text: string): Promise<'sent' | 'blocked' | 'failed'>;
}

type Language = 'mr' | 'hi' | 'en';
/** The bot's words, in the shop's language. Drafts: a native speaker must check them before the pilot. */
const WORDS: Record<
  Language,
  { linked(shop: string): string; expired: string; stopped: string; question(shop: string, q: string): string }
> = {
  en: {
    linked: (shop) =>
      `Done. Rugo will message you here when a customer asks ${shop} something. Send /stop to turn it off.`,
    expired: 'This link has expired. Open your Rugo page and press "Get new questions on Telegram" again.',
    stopped: 'Stopped. Rugo will not message you here. Your Rugo page still works.',
    question: (shop, q) =>
      `New question from a Rugo customer for ${shop}:\n"${q}"\n\nOpen your Rugo page (the link Rugo sent you) to answer. Your answer goes straight to them.`,
  },
  hi: {
    linked: (shop) => `हो गया। जब कोई ग्राहक ${shop} से कुछ पूछेगा, Rugo आपको यहाँ संदेश भेजेगा। बंद करने के लिए /stop भेजें।`,
    expired: 'यह लिंक पुराना हो गया है। अपना Rugo पेज खोलें और "Telegram पर नए सवाल पाएँ" फिर से दबाएँ।',
    stopped: 'बंद कर दिया। Rugo आपको यहाँ संदेश नहीं भेजेगा। आपका Rugo पेज चलता रहेगा।',
    question: (shop, q) =>
      `${shop} के लिए Rugo ग्राहक का नया सवाल:\n"${q}"\n\nजवाब देने के लिए अपना Rugo पेज खोलें (जो लिंक Rugo ने भेजा था)। आपका जवाब सीधे ग्राहक तक जाएगा।`,
  },
  mr: {
    linked: (shop) =>
      `झाले. एखाद्या ग्राहकाने ${shop} ला काही विचारले की Rugo तुम्हाला इथे संदेश पाठवेल. बंद करण्यासाठी /stop पाठवा.`,
    expired: 'ही लिंक जुनी झाली आहे. तुमचे Rugo पान उघडा आणि "Telegram वर नवीन प्रश्न मिळवा" पुन्हा दाबा.',
    stopped: 'बंद केले. Rugo तुम्हाला इथे संदेश पाठवणार नाही. तुमचे Rugo पान चालू राहील.',
    question: (shop, q) =>
      `${shop} साठी Rugo ग्राहकाचा नवीन प्रश्न:\n"${q}"\n\nउत्तर देण्यासाठी तुमचे Rugo पान उघडा (Rugo ने पाठवलेली लिंक). तुमचे उत्तर थेट ग्राहकाला जाईल.`,
  },
};

/**
 * Rugo's Telegram bot for shops: "/start <code>" (from the shop's Rugo page) links the chat, "/stop" unlinks it, and
 * each new customer question is sent once, in the shop's language. The message never contains the shop's private
 * link or who asked.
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
          const link = start[1] ? await inbox.linkTelegram(start[1], m.chatId) : null;
          if (link) linked += 1;
          await bot.send(
            m.chatId,
            link
              ? WORDS[link.language].linked(link.shop)
              : // Nothing says which shop this is, so all three.
                [WORDS.mr.expired, WORDS.hi.expired, WORDS.en.expired].join('\n\n'),
          );
        } else if (/^\/stop\b/.test(m.text)) {
          const language = (await inbox.unlinkTelegram(m.chatId)) ?? 'en';
          await bot.send(m.chatId, WORDS[language].stopped);
        }
      }
      const sent: string[] = [];
      for (const n of await inbox.pending()) {
        const result = await bot.send(n.chatId, WORDS[n.language].question(n.shop, n.question));
        if (result === 'sent') sent.push(n.questionId);
        else if (result === 'blocked') await inbox.unlinkTelegram(n.chatId);
      }
      await inbox.markNotified(sent);
      return { linked, notified: sent.length };
    },
  };
}
