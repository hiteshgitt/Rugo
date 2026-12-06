import { createInsightService, createReadiness } from '@rugo/core';
import { createDatabase, createUnitOfWork, schema } from '@rugo/db';
import { eq, like } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { appUrl } from '../support/database';

const { db, pool } = createDatabase(appUrl('rugo_test'), () => undefined);
const uow = createUnitOfWork(db);
afterAll(() => pool.end());
beforeEach(async () => {
  await db.delete(schema.opsMarks);
  await db.delete(schema.rateHits).where(like(schema.rateHits.key, 'weekly-summary:%'));
});

const staff = (role: 'admin' | 'operator') => ({
  actor: { type: 'staff' as const, id: randomUUID(), role },
  requestId: 'x',
});
const web = { testPhones: true, simulation: false, shopBotName: true, placesKey: true, geminiKey: false };

describe('pilot readiness', () => {
  it('checks the setup, and lets an admin confirm what only a person can', async () => {
    const readiness = createReadiness(uow, web);
    const byKey = async () => new Map((await readiness.items(staff('operator'))).map((i) => [i.key, i]));

    let items = await byKey();
    expect(items.get('test_phones')).toMatchObject({ ok: false, manual: false });
    expect(items.get('simulation')?.ok).toBe(true);
    expect(items.get('worker')?.ok).toBe(false);
    expect(items.get('backup')?.detail).toContain('No backup');
    expect(items.get('gemini')?.ok).toBe(false);
    expect(items.get('gemini_paid')).toMatchObject({ ok: false, manual: true });

    await createInsightService(uow).recordWorkerSetup({ alerts: true, healthPing: false, shopBot: true, push: true });
    await db.insert(schema.opsMarks).values({ key: 'backup', at: new Date(Date.now() - 3 * 3_600_000) });
    items = await byKey();
    expect(items.get('worker')?.ok).toBe(true);
    expect(items.get('alerts')?.ok).toBe(true);
    expect(items.get('health_ping')?.ok).toBe(false);
    expect(items.get('shop_bot')?.ok).toBe(true);
    expect(items.get('backup')?.ok).toBe(true);

    // An old worker report does not count.
    await db
      .update(schema.opsMarks)
      .set({ at: new Date(Date.now() - 3 * 3_600_000) })
      .where(eq(schema.opsMarks.key, 'worker-setup'));
    expect((await byKey()).get('alerts')?.ok).toBe(false);

    await expect(
      readiness.confirm(staff('operator'), { check: 'gemini_paid', done: true }, 'Op'),
    ).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await readiness.confirm(staff('admin'), { check: 'gemini_paid', done: true }, 'Asha');
    expect((await byKey()).get('gemini_paid')).toMatchObject({ ok: true, detail: expect.stringContaining('Asha') });
    await readiness.confirm(staff('admin'), { check: 'gemini_paid', done: false }, 'Asha');
    expect((await byKey()).get('gemini_paid')?.ok).toBe(false);
    await expect(readiness.confirm(staff('admin'), { check: 'nope', done: true }, 'Asha')).rejects.toThrow();
    await expect(
      readiness.items({ actor: { type: 'customer', id: randomUUID() }, requestId: 'x' }),
    ).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  it('sends the weekly summary on Monday morning India time, once', async () => {
    // Monday 1 Dec 2025, 08:30 and 09:30 in India.
    const before = createInsightService(uow, () => new Date('2025-12-01T03:00:00Z'));
    const monday = createInsightService(uow, () => new Date('2025-12-01T04:00:00Z'));
    const tuesday = createInsightService(uow, () => new Date('2025-12-02T04:00:00Z'));
    expect(await before.weeklySummaryDue()).toBeNull();
    expect(await tuesday.weeklySummaryDue()).toBeNull();
    const text = await monday.weeklySummaryDue();
    expect(text).toContain('Rugo: last 7 days');
    expect(text).toContain('Questions to businesses:');
    expect(await monday.weeklySummaryDue()).toBeNull();
  });
});
