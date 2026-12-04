import {
  APP_NOTICE_VERSION,
  createCustomerAppService,
  createInsightService,
  createPriceService,
  createShopInbox,
  createTypedQuestions,
} from '@rugo/core';
import { createUnitOfWork, schema } from '@rugo/db';
import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { POST as start } from '../../apps/web/src/app/api/v1/app/auth/start/route';
import { POST as verify } from '../../apps/web/src/app/api/v1/app/auth/verify/route';
import { container } from '../../apps/web/src/server/container';

const { db, pool } = container();
const uow = createUnitOfWork(db);
afterAll(() => pool.end());

let n = 0;
const req = (body: unknown) =>
  new Request('http://localhost:3000/api/v1/app', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
async function signIn() {
  const phone = `+9194${String(Date.now() % 1e6).padStart(6, '0')}${String((n += 1) % 100).padStart(2, '0')}`;
  const s = (await (await start(req({ phone }))).json()) as { data: { challengeId: string; devCode: string } };
  const v = (await (
    await verify(req({ challengeId: s.data.challengeId, code: s.data.devCode, acceptNotice: APP_NOTICE_VERSION }))
  ).json()) as { data: { customerId: string } };
  return { actor: { type: 'customer' as const, id: v.data.customerId }, requestId: 'x' };
}

describe('asking a business by typing', () => {
  it('finds a business, sends the question down the same path as a call, and keeps to the limits', async () => {
    const place = `place-${randomUUID()}`;
    const searched: { query: string; near: unknown }[] = [];
    const typed = createTypedQuestions(
      uow,
      async (query, near) => {
        searched.push({ query, near });
        return [
          {
            placeId: place,
            name: 'Hotel Sunrise',
            address: 'Baner',
            rating: 4.2,
            openNow: true,
            mapsUrl: null,
            distanceKm: 1.2,
          },
        ];
      },
      'test-secret-0000000000000000000000000000',
    );
    const [op] = await db
      .insert(schema.staffUsers)
      .values({ name: 'op', email: `${randomUUID()}@example.test`, role: 'admin' })
      .returning();
    const staff = { actor: { type: 'staff' as const, id: op?.id ?? '', role: 'admin' as const }, requestId: 'x' };
    const { token } = await createPriceService(uow).createShopLink(staff, {
      shop: 'Hotel Sunrise',
      pinCode: '411045',
      placeId: place,
    });
    const before = await createInsightService(uow).pilot(staff, 7);

    const me = await signIn();
    const other = await signIn();
    const [found] = await typed.findBusinesses(me, { query: 'hotel sunrise baner', near: { lat: 18.56, lng: 73.78 } });
    expect(found).toMatchObject({ name: 'Hotel Sunrise', ref: expect.any(String) });
    expect(searched[0]).toEqual({ query: 'hotel sunrise baner', near: { lat: 18.56, lng: 73.78 } });
    const ask = { placeId: place, shop: 'Hotel Sunrise', ref: found?.ref ?? '', question: 'Double room free tonight?' };

    // The name must be the one Rugo's search returned, to this customer.
    await expect(typed.ask(me, { ...ask, shop: 'Someone Else' })).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await expect(typed.ask(other, ask)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await expect(typed.ask(staff, ask)).rejects.toMatchObject({ code: 'FORBIDDEN' });

    const { id } = await typed.ask(me, ask);
    // The business sees it on its own page, and answers there.
    expect((await createShopInbox(uow).questions(token))?.map((q) => q.id)).toEqual([id]);
    const calls = await createCustomerAppService(uow).myCalls(me);
    expect(calls[0]).toMatchObject({
      typed: true,
      state: 'ENDED',
      questions: [{ id, shop: 'Hotel Sunrise', question: 'Double room free tonight?', status: 'open' }],
    });
    const after = await createInsightService(uow).pilot(staff, 7);
    expect(after.calls.typed - before.calls.typed).toBe(1);
    expect(after.calls.app - before.calls.app).toBe(0);
    expect(after.questions.asked - before.questions.asked).toBe(1);

    // Five a day.
    for (let i = 0; i < 4; i++) await typed.ask(me, ask);
    await expect(typed.ask(me, ask)).rejects.toMatchObject({ code: 'RATE_LIMITED' });

    const off = createTypedQuestions(uow, null, 'test-secret-0000000000000000000000000000');
    await expect(off.findBusinesses(me, { query: 'hotel' })).rejects.toMatchObject({ code: 'UNAVAILABLE' });
  });
});
