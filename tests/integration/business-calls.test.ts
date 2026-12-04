import { createBusinessCalls } from '@rugo/core';
import { createDatabase, createUnitOfWork, schema } from '@rugo/db';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { appUrl } from '../support/database';

const { db, pool } = createDatabase(appUrl('rugo_test'), () => undefined);
const uow = createUnitOfWork(db);
afterAll(() => pool.end());

const system = { actor: { type: 'system' as const, id: 'dialler' }, requestId: 'x' };
const staff = { actor: { type: 'staff' as const, id: randomUUID(), role: 'operator' as const }, requestId: 'x' };
/** 11:00 and 22:00 in India. */
const day = () => new Date('2026-12-04T05:30:00Z');
const night = () => new Date('2026-12-04T16:30:00Z');

async function question(placeId = `place-${randomUUID()}`) {
  return uow.run(async (repos) => {
    const c = await repos.conversations.start({ channel: 'phone', provider: 'app', sessionRef: `x.${randomUUID()}` });
    await repos.conversations.update(c.id, { consent: 'given' });
    return repos.conversations.addShopQuestion({
      conversationId: c.id,
      placeId,
      shop: 'Hotel Test',
      question: 'Rate tonight?',
    });
  });
}
const row = async (id: string) =>
  (await db.select().from(schema.shopQuestions).where(eq(schema.shopQuestions.id, id)))[0];

describe("Rugo's AI phoning businesses", () => {
  it('calls in business hours only, once a day per business, twice per question at most', async () => {
    const place = `place-${randomUUID()}`;
    const q = await question(place);
    await expect(createBusinessCalls(uow, night).start(system, q.id, false)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    const calls = createBusinessCalls(uow, day);
    expect(await calls.start(system, q.id, false)).toMatchObject({ shop: 'Hotel Test', question: 'Rate tonight?' });
    // Another customer's question to the same business waits for tomorrow.
    const other = await question(place);
    await expect(calls.start(system, other.id, false)).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    const tomorrow = createBusinessCalls(uow, () => new Date(day().getTime() + 86_400_000 + 60_000));
    await tomorrow.start(system, q.id, false);
    const later = createBusinessCalls(uow, () => new Date(day().getTime() + 2 * 86_400_000 + 120_000));
    await expect(later.start(system, q.id, false)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect((await row(q.id))?.aiAttempts).toBe(2);
    // Staff and customers cannot place real calls; staff can test at any hour without counting one.
    await expect(calls.start(staff, other.id, false)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await createBusinessCalls(uow, night).start(staff, other.id, true);
    expect((await row(other.id))?.aiAttempts).toBe(0);
  });

  it('keeps the answer for staff to confirm, and never calls a business again once it says so', async () => {
    const place = `place-${randomUUID()}`;
    const q = await question(place);
    const calls = createBusinessCalls(uow, day);
    await calls.start(staff, q.id, true);
    // In a staff test, "do not call" never opts a real business out.
    expect(await calls.record(staff, q.id, { outcome: 'do_not_call', answer: 'test' }, true)).toEqual({ ok: true });
    await calls.start(system, q.id, false);
    expect(
      await calls.record(system, q.id, { outcome: 'answered', answer: 'Rs 1400 a night', price_inr: 1400 }, false),
    ).toEqual({ ok: true });
    expect(await row(q.id)).toMatchObject({ status: 'open', aiAnswer: { outcome: 'answered', priceInr: 1400 } });
    expect(await calls.record(system, q.id, { outcome: 'answered', answer: '' }, false)).toEqual({ ok: false });

    await calls.record(system, q.id, { outcome: 'do_not_call', answer: 'Please do not call' }, false);
    const next = await question(place);
    await expect(
      createBusinessCalls(uow, () => new Date(day().getTime() + 86_400_000 + 60_000)).start(system, next.id, false),
    ).rejects.toMatchObject({ code: 'CONFLICT', message: expect.stringContaining('not to call') });
    await expect(calls.start(staff, next.id, true)).rejects.toMatchObject({ code: 'CONFLICT' });
  });
});
