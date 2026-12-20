import { createCustomerAppService, createLiveConversations } from '@rugo/core';
import { createDatabase, createUnitOfWork, schema } from '@rugo/db';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { appUrl } from '../support/database';

const { db, pool } = createDatabase(appUrl('rugo_test'), () => undefined);
const uow = createUnitOfWork(db);
const live = createLiveConversations(uow);
const app = createCustomerAppService(uow);
afterAll(() => pool.end());

async function appCall(consent: 'given' | 'pending') {
  const [customer] = await db.insert(schema.customers).values({ preferredLanguage: 'en' }).returning();
  const customerId = customer?.id ?? '';
  const call = await uow.run(async (repos) => {
    const c = await repos.conversations.start({
      channel: 'phone',
      provider: 'app',
      sessionRef: `${customerId}.${randomUUID()}`,
    });
    await repos.conversations.update(c.id, { consent });
    return c;
  });
  return { customerId, callId: call.id, ctx: { actor: { type: 'customer' as const, id: customerId }, requestId: 'x' } };
}

const price = (item: string, priceInr: number) => [
  { item, offers: [{ seller: 'blinkit.com', title: item, priceInr, url: 'https://blinkit.com/p', from: 'online' }] },
];

describe('call results in the app', () => {
  it("keeps what Rugo looked up for the caller's history, the last three price checks, then purges it", async () => {
    const { callId, ctx } = await appCall('given');
    for (const [i, item] of ['milk', 'atta', 'salt', 'sugar'].entries())
      expect(await live.saveFound(callId, 'prices', price(item, 10 + i))).toEqual({ ok: true });
    const basket = {
      items: [{ item: 'milk', qty: 2, seller: 'zeptonow.com', priceInr: 34, url: 'https://zeptonow.com/p' }],
      cheapestTotal: 68,
      stores: [{ seller: 'zeptonow.com', total: 68, found: 1 }],
    };
    await live.saveFound(callId, 'basket', basket);

    const [call] = (await app.myCalls(ctx)).filter((c) => c.id === callId);
    expect(call?.found.prices?.map((p) => p.item)).toEqual(['atta', 'salt', 'sugar']);
    expect(call?.found.basket).toEqual(basket);

    await live.end(ctx, callId);
    await db
      .update(schema.conversations)
      .set({ endedAt: new Date('2020-01-01') })
      .where(eq(schema.conversations.id, callId));
    await uow.run((repos) => repos.conversations.purgeEndedBefore(new Date('2021-01-01')));
    const [purged] = await db.select().from(schema.conversations).where(eq(schema.conversations.id, callId));
    expect(purged?.found).toEqual({});
  });

  it('keeps nothing without consent to keep what the caller shares', async () => {
    const { callId } = await appCall('pending');
    expect(await live.saveFound(callId, 'prices', price('milk', 30))).toEqual({ ok: false });
    const [row] = await db.select().from(schema.conversations).where(eq(schema.conversations.id, callId));
    expect(row?.found).toEqual({});
  });
});

describe('the previous call, for a call that dropped', () => {
  const places = {
    query: 'pathology lab near Parvani clinic Ravet',
    results: [{ name: 'SP Hitech Pathology', rating: 4.6, address: 'Mukai Chowk, Ravet', mapsUrl: null }],
  };

  it("tells a new call what the last one was about: the caller's last words and the places found", async () => {
    const { callId, ctx } = await appCall('given');
    await uow.run(async (repos) => {
      await repos.conversations.addTurn(callId, { role: 'customer', text: 'pathology lab near Kiwale' });
      await repos.conversations.addTurn(callId, { role: 'agent', text: 'Here are three labs.' });
      await repos.conversations.addTurn(callId, { role: 'customer', text: 'the one near Parvani clinic' });
    });
    await live.saveFound(callId, 'places', places);

    const brief = await app.previousCall(ctx, new Date(Date.now() + 3 * 60_000));
    expect(brief).toContain('started 3 minutes ago');
    expect(brief).toContain('pathology lab near Kiwale | the one near Parvani clinic');
    expect(brief).not.toContain('Here are three labs');
    expect(brief).toContain('SP Hitech Pathology (Mukai Chowk, Ravet)');
  });

  it('says nothing about a call from more than 20 minutes ago, or one where nothing was said', async () => {
    const { callId, ctx } = await appCall('given');
    await uow.run((repos) => repos.conversations.addTurn(callId, { role: 'customer', text: 'hello' }));
    expect(await app.previousCall(ctx, new Date(Date.now() + 21 * 60_000))).toBeNull();

    const quiet = await appCall('given');
    expect(await app.previousCall(quiet.ctx)).toBeNull();
  });
});
