import {
  APP_NOTICE_VERSION,
  createCustomerAppService,
  createInsightService,
  createPriceComparer,
  createPriceService,
  createShopInbox,
} from '@rugo/core';
import { createUnitOfWork, schema } from '@rugo/db';
import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { POST as start } from '../../apps/web/src/app/api/v1/app/auth/start/route';
import { POST as verify } from '../../apps/web/src/app/api/v1/app/auth/verify/route';
import { PUT as rate } from '../../apps/web/src/app/api/v1/app/answers/[id]/rating/route';
import { container } from '../../apps/web/src/server/container';

const { db, pool } = container();
const uow = createUnitOfWork(db);
afterAll(() => pool.end());

let n = 0;
const req = (method: string, body: unknown, token?: string) =>
  new Request('http://localhost:3000/api/v1/app', {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
async function signIn() {
  const phone = `+9195${String(Date.now() % 1e6).padStart(6, '0')}${String((n += 1) % 100).padStart(2, '0')}`;
  const s = (await (await start(req('POST', { phone }))).json()) as { data: { challengeId: string; devCode: string } };
  const v = (await (
    await verify(
      req('POST', { challengeId: s.data.challengeId, code: s.data.devCode, acceptNotice: APP_NOTICE_VERSION }),
    )
  ).json()) as { data: { token: string; customerId: string } };
  return v.data;
}
const rateAs = (token: string, id: string, rating: string) =>
  rate(req('PUT', { rating }, token), { params: Promise.resolve({ id }) });

describe('rating an answer', () => {
  it("lets a customer rate their own answer once; a wrong answer's price leaves the price book", async () => {
    const [op] = await db
      .insert(schema.staffUsers)
      .values({ name: 'op', email: `${randomUUID()}@example.test`, role: 'admin' })
      .returning();
    const staff = { actor: { type: 'staff' as const, id: op?.id ?? '', role: 'admin' as const }, requestId: 'x' };
    const prices = createPriceService(uow);
    const place = `place-${randomUUID()}`;
    const { token: link } = await prices.createShopLink(staff, {
      shop: 'Hotel Sunrise',
      pinCode: '411045',
      placeId: place,
    });
    const before = await createInsightService(uow).pilot(staff, 7);

    const me = await signIn();
    const other = await signIn();
    const ask = () =>
      uow.run(async (repos) => {
        const c = await repos.conversations.start({
          channel: 'phone',
          provider: 'app',
          sessionRef: `${me.customerId}.${randomUUID()}`,
        });
        return repos.conversations.addShopQuestion({
          conversationId: c.id,
          placeId: place,
          shop: 'Hotel Sunrise',
          question: 'Rate?',
        });
      });
    const room = `Suite ${randomUUID().slice(0, 6)}`;
    const wrong = await ask();
    const good = await ask();
    const open = await ask();
    const inbox = createShopInbox(uow);
    await inbox.answer(link, wrong.id, { answer: '₹900', price: { item: room, rupees: 900 } }, 'r');
    await inbox.answer(link, good.id, { answer: 'Yes, free parking' }, 'r');
    const compare = createPriceComparer(prices, null);
    expect((await compare(room, '411045')).shops).toHaveLength(1);

    // Not yet answered, someone else's, or nonsense: refused.
    expect((await rateAs(me.token, open.id, 'helpful')).status).toBe(409);
    expect((await rateAs(other.token, wrong.id, 'wrong')).status).toBe(404);
    expect((await rateAs(me.token, wrong.id, 'meh')).status).toBe(400);

    expect((await rateAs(me.token, wrong.id, 'wrong')).status).toBe(200);
    expect((await compare(room, '411045')).shops).toHaveLength(0);
    expect((await rateAs(me.token, wrong.id, 'helpful')).status).toBe(409);
    expect((await rateAs(me.token, good.id, 'helpful')).status).toBe(200);

    const app = createCustomerAppService(uow);
    const mine = { actor: { type: 'customer' as const, id: me.customerId }, requestId: 'x' };
    const updates = await app.myUpdates(mine);
    expect(updates.find((u) => u.id === wrong.id)?.answer).toEqual({ rating: 'wrong' });
    expect(updates.find((u) => u.id === good.id)?.answer).toEqual({ rating: 'helpful' });
    const questions = (await app.myCalls(mine)).flatMap((c) => c.questions);
    expect(questions.find((q) => q.id === open.id)?.rating).toBeNull();

    const after = await createInsightService(uow).pilot(staff, 7);
    expect(after.ratings.helpful - before.ratings.helpful).toBe(1);
    expect(after.ratings.wrong - before.ratings.wrong).toBe(1);
    expect(after.ratings.shopRated - before.ratings.shopRated).toBe(2);
  });
});
