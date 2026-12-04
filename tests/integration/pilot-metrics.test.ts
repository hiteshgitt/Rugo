import { createInsightService, createPriceService, createShopInbox } from '@rugo/core';
import { createDatabase, createUnitOfWork, schema } from '@rugo/db';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { appUrl } from '../support/database';

const { db, pool } = createDatabase(appUrl('rugo_test'), () => undefined);
const uow = createUnitOfWork(db);
afterAll(() => pool.end());

describe('pilot numbers', () => {
  it('counts real calls, questions and who answered them', async () => {
    const [op] = await db
      .insert(schema.staffUsers)
      .values({ name: 'op', email: `${randomUUID()}@example.test`, role: 'admin' })
      .returning();
    const staff = { actor: { type: 'staff' as const, id: op?.id ?? '', role: 'admin' as const }, requestId: 'x' };
    const insights = createInsightService(uow);
    const before = await insights.pilot(staff, 7);

    const place = `place-${randomUUID()}`;
    const { token } = await createPriceService(uow).createShopLink(staff, {
      shop: 'Hotel Sunrise',
      pinCode: '411045',
      placeId: place,
    });
    const call = (provider: string) =>
      uow.run((repos) => repos.conversations.start({ channel: 'phone', provider, sessionRef: `x.${randomUUID()}` }));
    const ask = (conversationId: string) =>
      uow.run((repos) =>
        repos.conversations.addShopQuestion({
          conversationId,
          placeId: place,
          shop: 'Hotel Sunrise',
          question: 'Rate?',
        }),
      );

    const app = await call('app');
    const phone = await call('exotel');
    await call('app');
    const test = await call('voice-test-live');
    const byShop = await ask(app.id);
    const byStaff = await ask(phone.id);
    await ask(app.id);
    await ask(test.id); // a staff test: not counted
    await createShopInbox(uow).answer(
      token,
      byShop.id,
      { answer: 'Yes, ₹1,400', price: { item: 'Room', rupees: 1400 } },
      'r',
    );
    // Staff answered an hour later, after Rugo's AI had phoned.
    await uow.run(async (repos) => {
      await repos.conversations.answerShopQuestion(byStaff.id, {
        status: 'answered',
        answer: 'Full tonight',
        answeredBy: op?.id ?? null,
      });
    });
    await db
      .update(schema.shopQuestions)
      .set({
        createdAt: new Date(Date.now() - 60 * 60_000),
        aiAnswer: {
          outcome: 'answered',
          answer: 'Full',
          item: null,
          priceInr: null,
          at: new Date().toISOString(),
          test: false,
        },
      })
      .where(eq(schema.shopQuestions.id, byStaff.id));

    const after = await insights.pilot(staff, 7);
    const d = (f: (p: typeof after) => number) => f(after) - f(before);
    expect(d((p) => p.calls.app)).toBe(2);
    expect(d((p) => p.calls.phone)).toBe(1);
    expect(d((p) => p.calls.withQuestion)).toBe(2);
    expect(d((p) => p.questions.asked)).toBe(3);
    expect(d((p) => p.questions.answered)).toBe(2);
    expect(d((p) => p.questions.open)).toBe(1);
    expect(d((p) => p.questions.byShop)).toBe(1);
    expect(d((p) => p.questions.byStaff)).toBe(1);
    expect(d((p) => p.questions.byStaffFromAi)).toBe(1);
    expect(d((p) => p.questions.over30Minutes)).toBe(1);
    expect(d((p) => p.shops.invited)).toBe(1);
    expect(d((p) => p.shops.answeredOnce)).toBe(1);
    const shopPrices = (p: typeof after) => p.prices.find((x) => x.source === 'shop')?.count ?? 0;
    expect(d(shopPrices)).toBe(1);
    expect(after.questions.medianMinutes).not.toBeNull();
    expect(JSON.stringify(after)).not.toMatch(/Hotel Sunrise|Rate\?|1,400/);

    const caller = { actor: { type: 'customer' as const, id: randomUUID() }, requestId: 'x' };
    await expect(insights.pilot(caller, 7)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
