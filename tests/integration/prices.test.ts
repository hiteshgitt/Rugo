import {
  createBasketComparer,
  createConversationService,
  createPriceComparer,
  createPriceService,
  createShoppingLists,
  WebSearchUnavailable,
  type WebPriceSearch,
} from '@rugo/core';
import { createDatabase, createUnitOfWork, schema } from '@rugo/db';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { appUrl } from '../support/database';

const { db, pool } = createDatabase(appUrl('rugo_test'), () => undefined);
const uow = createUnitOfWork(db);
const prices = createPriceService(uow);
const conversations = createConversationService(uow, null);
afterAll(() => pool.end());

/** A unique item per test, so tests sharing the database never see each other's prices. */
const item = () => `Testbrand ${randomUUID().slice(0, 8)} gas refill`;

async function shopQuestion(pinCode: string) {
  return uow.run(async (repos) => {
    const c = await repos.conversations.start({ channel: 'phone', provider: 'app', sessionRef: `x.${randomUUID()}` });
    await repos.conversations.update(c.id, { consent: 'given', draft: { pinCode } });
    return repos.conversations.addShopQuestion({
      conversationId: c.id,
      placeId: 'place-1',
      shop: 'Cool Co',
      question: 'Price of a gas refill?',
    });
  });
}

describe('price comparison', () => {
  it('learns a shop price from a staff answer and offers it to callers nearby only', async () => {
    const [op] = await db
      .insert(schema.staffUsers)
      .values({ name: 'op', email: `${randomUUID()}@example.test`, role: 'operator' })
      .returning();
    const staff = { actor: { type: 'staff' as const, id: op?.id ?? '', role: 'operator' as const }, requestId: 'x' };
    const what = item();
    const q = await shopQuestion('411045');
    await conversations.answerShopQuestion(
      staff,
      q.id,
      { status: 'answered', answer: 'Rs 2,500 including visit', price: { item: what, rupees: 2500 } },
      randomUUID(),
    );
    const compare = createPriceComparer(prices, null);
    const near = await compare(what, '411057');
    expect(near.shops).toEqual([
      { seller: 'Cool Co', priceInr: 2500, when: expect.any(String), note: 'Rs 2,500 including visit', from: 'shop' },
    ]);
    expect(near.online_status).toBe('unavailable');
    expect((await compare(what, '400001')).shops).toEqual([]);
    expect((await prices.recent(staff)).some((p) => p.item === what && p.source === 'shop')).toBe(true);
  });

  it('searches online once, then answers from the price book for three days', async () => {
    const what = item();
    let searches = 0;
    const web: WebPriceSearch = Object.assign(
      async () => {
        searches += 1;
        return {
          offers: ['amazon.in', 'croma.com', 'flipkart.com'].map((seller, i) => ({
            seller,
            title: what,
            priceInr: 1000 + i,
            url: `https://example.test/${seller}`,
            note: null,
            match: 'same' as const,
          })),
          searches: ['q'],
          checkedAt: new Date().toISOString(),
        };
      },
      { basket: async () => [] },
    );
    const compare = createPriceComparer(prices, web);
    expect((await compare(what, null)).online_status).toBe('ok');
    const again = await compare(what, null);
    expect(again.online_status).toBe('cached');
    expect(again.online.map((o) => o.priceInr)).toEqual([1000, 1001, 1002]);
    expect(searches).toBe(1);
  });

  it("adds a shop's own price list through its private link, and only while the link is on", async () => {
    const [op] = await db
      .insert(schema.staffUsers)
      .values({ name: 'op', email: `${randomUUID()}@example.test`, role: 'operator' })
      .returning();
    const staff = { actor: { type: 'staff' as const, id: op?.id ?? '', role: 'operator' as const }, requestId: 'x' };
    const read = vi.fn(async () => ({ shop: null, area: null, date: null, items: [{ item: 'x', priceInr: 5 }] }));
    const service = createPriceService(uow, undefined, read);
    const what = item();
    const { link, token } = await service.createShopLink(staff, {
      shop: 'Sai Kirana',
      area: 'Baner',
      pinCode: '411045',
    });
    expect(await service.shopForLink(token)).toEqual({ shop: 'Sai Kirana', area: 'Baner', language: 'en' });
    expect((await service.readShopList(token, { text: 'milk 68' })).items).toHaveLength(1);
    expect(read).toHaveBeenCalledWith('list', { text: 'milk 68' }, expect.anything());
    await expect(service.readShopList('nope', { text: 'milk 68' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await service.addShopList(token, { items: [{ item: what, priceInr: 68.5 }] }, 'r')).toEqual({ added: 1 });

    const near = await createPriceComparer(service, null)(what, '411057');
    expect(near.shops).toEqual([
      {
        seller: 'Sai Kirana',
        priceInr: 69,
        when: expect.any(String),
        note: "Shop's own price list, Baner",
        from: 'listed',
      },
    ]);
    expect((await service.shopLinks(staff)).find((l) => l.id === link.id)?.lastUsedAt).toBeInstanceOf(Date);

    await service.revokeShopLink(staff, link.id);
    expect(await service.shopForLink(token)).toBeNull();
    await expect(service.addShopList(token, { items: [{ item: what, priceInr: 1 }] }, 'r')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    const customer = { actor: { type: 'customer' as const, id: randomUUID() }, requestId: 'x' };
    await expect(service.createShopLink(customer, { shop: 'x', pinCode: '411045' })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  it("adds prices from a customer's bill, keeps them after the customer is erased, and limits how many", async () => {
    const [c] = await db.insert(schema.customers).values({ preferredLanguage: 'en' }).returning();
    const customer = { actor: { type: 'customer' as const, id: c?.id ?? '' }, requestId: 'x' };
    const service = createPriceService(uow);
    const what = item();
    const today = new Date().toISOString().slice(0, 10);
    const bill = {
      shop: 'Fresh Mart',
      area: 'Aundh',
      pinCode: '411007',
      date: today,
      items: [{ item: what, priceInr: 120 }],
    };
    expect(await service.addBill(customer, bill)).toEqual({ added: 1 });
    expect((await createPriceComparer(service, null)(what, '411045')).shops[0]).toMatchObject({
      seller: 'Fresh Mart',
      from: 'bill',
      note: "From a customer's bill, Aundh",
    });
    await expect(service.addBill(customer, { ...bill, date: '2020-01-01' })).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    const many = Array.from({ length: 40 }, (_, i) => ({ item: `${what} ${i}`, priceInr: 10 }));
    await service.addBill(customer, { ...bill, items: many });
    await service.addBill(customer, { ...bill, items: many });
    await expect(service.addBill(customer, { ...bill, items: many })).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    await expect(service.readBill(customer, { text: 'x y z' })).rejects.toMatchObject({ code: 'UNAVAILABLE' });

    await uow.run((repos) => repos.privacy.erase(c?.id ?? ''));
    const kept = await db.select().from(schema.priceQuotes).where(eq(schema.priceQuotes.item, what));
    expect(kept).toHaveLength(1);
    expect(kept[0]?.customerId).toBeNull();
  });

  it('says online search is unavailable rather than failing', async () => {
    const down = async () => {
      throw new WebSearchUnavailable('429');
    };
    const compare = createPriceComparer(prices, Object.assign(down, { basket: down }));
    expect(await compare(item(), null)).toMatchObject({ online: [], online_status: 'unavailable' });
    const list = await createBasketComparer(prices, Object.assign(down, { basket: down }))([item(), item()], null);
    expect(list).toMatchObject({ cheapestTotal: 0, stores: [], online_status: 'unavailable' });
    expect(list.missing).toHaveLength(2);
  });

  it("prices a grocery list: cheapest item by item, each store's total, shops nearby included", async () => {
    const [milk, atta, salt] = [item(), item(), item()];
    await createPriceService(uow).recordOnline(salt, [
      { seller: 'jiomart.com', priceInr: 25, url: 'https://www.jiomart.com/salt', note: null },
    ]);
    const asked: string[][] = [];
    const offer = (seller: string, priceInr: number, match: 'same' | 'similar' = 'same') => ({
      seller,
      title: `${seller} product`,
      priceInr,
      url: `https://${seller}/p`,
      note: null,
      match,
    });
    const web = Object.assign(async () => ({ offers: [], searches: [], checkedAt: '' }), {
      basket: async (items: string[]) => {
        asked.push(items);
        return [
          { offers: [offer('blinkit.com', 68), offer('zeptonow.com', 67.5)], searches: [], checkedAt: '' },
          { offers: [offer('blinkit.com', 455, 'similar'), offer('bigbasket.com', 289)], searches: [], checkedAt: '' },
        ];
      },
    });
    const found = await createBasketComparer(prices, web)([milk, atta, { item: salt, qty: 2 }, milk, ' '], null);
    // The salt price was already known from the last three days: not searched again; duplicates and blanks dropped.
    expect(asked).toEqual([[milk, atta]]);
    expect(found.items.map((i) => [i.cheapest?.seller, i.cheapest?.priceInr])).toEqual([
      ['zeptonow.com', 67.5],
      ['bigbasket.com', 289],
      ['jiomart.com', 25],
    ]);
    // Milk twice in the list and two packs of salt: 2 × 67.5 + 289 + 2 × 25.
    expect(found.items.map((i) => i.qty)).toEqual([2, 1, 2]);
    expect(found.cheapestTotal).toBe(474);
    expect(found.stores[0]).toEqual({ seller: 'blinkit.com', total: 591, found: 2 });
    expect(found.missing).toEqual([]);
    // Exact matches found online are kept for the next caller.
    expect((await createPriceService(uow).known(milk, null)).online).toHaveLength(2);
  });

  it("prices the app's shopping list for customers only, within hourly limits", async () => {
    const reader = vi.fn(async () => ({ items: [{ item: 'Tata salt 1 kg', qty: 2 }] }));
    const lists = createShoppingLists(createBasketComparer(prices, null), reader, uow);
    const customer = { actor: { type: 'customer' as const, id: randomUUID() }, requestId: 'x' };
    expect(await lists.read(customer, { text: 'tata salt x2' })).toEqual({
      items: [{ item: 'Tata salt 1 kg', qty: 2 }],
    });
    const what = item();
    const result = await lists.compare(customer, { items: [{ item: what, qty: 3 }], pinCode: '411045' });
    expect(result.items).toEqual([{ item: what, qty: 3, cheapest: null, offers: 0 }]);
    expect(result.online_status).toBe('unavailable');
    for (let i = 0; i < 4; i += 1) await lists.compare(customer, { items: [{ item: what, qty: 1 }] });
    await expect(lists.compare(customer, { items: [{ item: what, qty: 1 }] })).rejects.toMatchObject({
      code: 'RATE_LIMITED',
    });
    await expect(lists.compare(customer, { items: [] })).rejects.toThrow();
    const staff = { actor: { type: 'staff' as const, id: randomUUID(), role: 'operator' as const }, requestId: 'x' };
    await expect(lists.read(staff, { text: 'x y z' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
