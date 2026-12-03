import { WebSearchUnavailable, type WebPriceSearch } from '@rugo/adapters';
import { createConversationService, createPriceService } from '@rugo/core';
import { createDatabase, createUnitOfWork, schema } from '@rugo/db';
import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { createPriceComparer } from '../../apps/voice-gateway/src/prices';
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
      { seller: 'Cool Co', priceInr: 2500, when: expect.any(String), note: 'Rs 2,500 including visit' },
    ]);
    expect(near.online_status).toBe('unavailable');
    expect((await compare(what, '400001')).shops).toEqual([]);
    expect((await prices.recent(staff)).some((p) => p.item === what && p.source === 'shop')).toBe(true);
  });

  it('searches online once, then answers from the price book for three days', async () => {
    const what = item();
    let searches = 0;
    const web: WebPriceSearch = async () => {
      searches += 1;
      return {
        offers: ['amazon.in', 'croma.com', 'flipkart.com'].map((seller, i) => ({
          seller,
          title: what,
          priceInr: 1000 + i,
          url: `https://example.test/${seller}`,
          note: null,
        })),
        searches: ['q'],
        checkedAt: new Date().toISOString(),
      };
    };
    const compare = createPriceComparer(prices, web);
    expect((await compare(what, null)).online_status).toBe('ok');
    const again = await compare(what, null);
    expect(again.online_status).toBe('cached');
    expect(again.online.map((o) => o.priceInr)).toEqual([1000, 1001, 1002]);
    expect(searches).toBe(1);
  });

  it('says online search is unavailable rather than failing', async () => {
    const compare = createPriceComparer(prices, async () => {
      throw new WebSearchUnavailable('429');
    });
    expect(await compare(item(), null)).toMatchObject({ online: [], online_status: 'unavailable' });
  });
});
