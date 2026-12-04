import { createPriceComparer, createPriceService, createShopBot, createShopInbox } from '@rugo/core';
import { createDatabase, createUnitOfWork, schema } from '@rugo/db';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { appUrl } from '../support/database';
import { POST as setLanguage } from '../../apps/web/src/app/api/v1/shop-inbox/language/route';

const { db, pool } = createDatabase(appUrl('rugo_test'), () => undefined);
const uow = createUnitOfWork(db);
const prices = createPriceService(uow);
const inbox = createShopInbox(uow);
afterAll(() => pool.end());

async function staff() {
  const [op] = await db
    .insert(schema.staffUsers)
    .values({ name: 'op', email: `${randomUUID()}@example.test`, role: 'operator' })
    .returning();
  return { actor: { type: 'staff' as const, id: op?.id ?? '', role: 'operator' as const }, requestId: 'x' };
}
async function ask(placeId: string, question: string) {
  return uow.run(async (repos) => {
    const c = await repos.conversations.start({ channel: 'phone', provider: 'app', sessionRef: `x.${randomUUID()}` });
    await repos.conversations.update(c.id, { consent: 'given', caller: '+919812300099' });
    return repos.conversations.addShopQuestion({ conversationId: c.id, placeId, shop: 'Hotel Sunrise', question });
  });
}

describe('shop inbox', () => {
  it("lets a business that joined answer its own customers' questions, straight to them", async () => {
    const place = `place-${randomUUID()}`;
    const { token } = await prices.createShopLink(await staff(), {
      shop: 'Hotel Sunrise',
      area: 'Baner',
      pinCode: '411045',
      placeId: place,
    });
    const room = `Deluxe room ${randomUUID().slice(0, 6)}`;
    const mine = await ask(place, `Rate for a ${room} tonight?`);
    const theirs = await ask(`place-${randomUUID()}`, 'Someone else?');

    const open = await inbox.questions(token);
    // Only this business's questions, and nothing about who asked.
    expect(open).toEqual([{ id: mine.id, question: `Rate for a ${room} tonight?`, askedAt: expect.any(Date) }]);
    await expect(inbox.answer(token, theirs.id, { answer: 'Yes' }, 'r')).rejects.toMatchObject({ code: 'NOT_FOUND' });

    await inbox.answer(token, mine.id, { answer: '₹1,400 with breakfast', price: { item: room, rupees: 1400 } }, 'r');
    const [row] = await db.select().from(schema.shopQuestions).where(eq(schema.shopQuestions.id, mine.id));
    expect(row).toMatchObject({ status: 'answered', answer: '₹1,400 with breakfast', answeredBy: null });
    expect(row?.answeredByLink).toBeTruthy();
    // The price is in the price book for people nearby.
    expect((await createPriceComparer(prices, null)(room, '411007')).shops[0]).toMatchObject({
      seller: 'Hotel Sunrise',
      priceInr: 1400,
      from: 'shop',
    });
    await expect(inbox.answer(token, mine.id, { answer: 'again' }, 'r')).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await inbox.questions(token)).toEqual([]);
    expect(await inbox.questions('x'.repeat(43))).toBeNull();
  });

  it('tells a shop on Telegram once per question, and stops when asked or blocked', async () => {
    const place = `place-${randomUUID()}`;
    const { token } = await prices.createShopLink(await staff(), {
      shop: 'Sai Kirana',
      pinCode: '411045',
      placeId: place,
    });
    const code = (await inbox.telegramCode(token)) ?? '';
    const chat = String(Math.floor(Math.random() * 1e9));
    const sent: { chatId: string; text: string }[] = [];
    let incoming = [{ updateId: 1, chatId: chat, text: `/start ${code}` }];
    let blocked = false;
    const bot = createShopBot(inbox, {
      updates: async () => {
        const now = incoming;
        incoming = [];
        return now;
      },
      send: async (chatId, text) => {
        sent.push({ chatId, text });
        return blocked ? 'blocked' : 'sent';
      },
    });
    expect((await bot.poll()).linked).toBe(1);
    expect(sent.at(-1)?.text).toContain('Sai Kirana');
    // The code works once.
    expect(await inbox.linkTelegram(code, 'someone-else')).toBeNull();

    const q = await ask(place, 'Do you have Amul Taaza 1 L?');
    await bot.poll();
    const told = sent.filter((m) => m.text.includes('Amul Taaza'));
    expect(told).toHaveLength(1);
    expect(told[0]?.text).not.toContain(token);
    await bot.poll();
    expect(sent.filter((m) => m.text.includes('Amul Taaza'))).toHaveLength(1);
    const [row] = await db.select().from(schema.shopQuestions).where(eq(schema.shopQuestions.id, q.id));
    expect(row?.shopNotifiedAt).toBeInstanceOf(Date);

    // A shop that blocked the bot is unlinked.
    blocked = true;
    await ask(place, 'Open on Sunday?');
    await bot.poll();
    const [link] = await db.select().from(schema.shopLinks).where(eq(schema.shopLinks.placeId, place));
    expect(link?.telegramChatId).toBeNull();
  });

  it("speaks the shop's language on its page and on Telegram, and the shop can change it", async () => {
    const place = `place-${randomUUID()}`;
    const { token } = await prices.createShopLink(await staff(), {
      shop: 'Joshi Kirana',
      pinCode: '411045',
      placeId: place,
      language: 'mr',
    });
    expect(await prices.shopForLink(token)).toMatchObject({ language: 'mr' });
    const code = (await inbox.telegramCode(token)) ?? '';
    const chat = String(Math.floor(Math.random() * 1e9));
    const sent: string[] = [];
    let incoming = [{ updateId: 1, chatId: chat, text: `/start ${code}` }];
    const bot = createShopBot(inbox, {
      updates: async () => {
        const now = incoming;
        incoming = [];
        return now;
      },
      send: async (_chat, text) => {
        sent.push(text);
        return 'sent';
      },
    });
    await bot.poll();
    expect(sent.at(-1)).toContain('Joshi Kirana ला काही विचारले');
    await ask(place, 'अमूल ताजा आहे का?');
    await bot.poll();
    expect(sent.at(-1)).toContain('Joshi Kirana साठी Rugo ग्राहकाचा नवीन प्रश्न');

    // The shop switches to Hindi.
    const res = await setLanguage(
      new Request('http://localhost:3000/api/v1/shop-inbox/language', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': randomUUID(),
          origin: 'http://localhost:3000',
        },
        body: JSON.stringify({ token, language: 'hi' }),
      }),
    );
    expect(res.status).toBe(200);
    expect(await prices.shopForLink(token)).toMatchObject({ language: 'hi' });
    await ask(place, 'रविवार को खुला है?');
    await bot.poll();
    expect(sent.at(-1)).toContain('Joshi Kirana के लिए Rugo ग्राहक का नया सवाल');
    await expect(inbox.setLanguage('x'.repeat(43), { language: 'mr' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
