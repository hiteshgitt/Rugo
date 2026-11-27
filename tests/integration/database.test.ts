import {
  createDatabase,
  createJobs,
  createUnitOfWork,
  dispatchOutbox,
  purgeExpiredIdempotencyKeys,
  QUEUES,
} from '@rugo/db';
import { runIdempotent } from '@rugo/core';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { appUrl, ownerUrl } from '../support/database';

const { db, pool } = createDatabase(appUrl('rugo_test'), () => undefined);
const owner = new pg.Pool({ connectionString: ownerUrl('rugo_test') });
const uow = createUnitOfWork(db);
const auditRow = () => ({
  actorType: 'system' as const,
  actorId: 'test',
  action: 'test',
  objectType: 'test',
  objectId: randomUUID(),
  requestId: randomUUID(),
  metadata: {},
});

beforeAll(() => uow.run((r) => r.audit.append(auditRow())));
afterAll(async () => {
  await pool.end();
  await owner.end();
});

describe('append-only tables', () => {
  for (const table of [
    'audit_events',
    'consent_records',
    'task_events',
    'approvals',
    'provider_contact_attempts',
    'verification_events',
    'booking_events',
    'execution_charges',
    'payment_events',
    'task_costs',
  ]) {
    for (const statement of [`update ${table} set id = id`, `delete from ${table}`, `truncate ${table}`]) {
      it(`app role cannot: ${statement}`, () => expect(pool.query(statement)).rejects.toMatchObject({ code: '42501' }));
      it(`even the owner cannot: ${statement}`, () =>
        expect(owner.query(statement)).rejects.toMatchObject({ code: expect.stringMatching(/^(23001|0A000)$/) }));
    }
  }
  it('quotes cannot be edited by anyone', async () => {
    await expect(pool.query('update provider_quotes set total_paise = 1')).rejects.toMatchObject({ code: '42501' });
    await expect(owner.query('update provider_quotes set total_paise = 1')).rejects.toMatchObject({ code: '23001' });
  });
  it('app role cannot drop the trigger or create tables', async () => {
    await expect(pool.query('drop trigger audit_events_append_only on audit_events')).rejects.toMatchObject({
      code: '42501',
    });
    await expect(pool.query('create table x (id int)')).rejects.toMatchObject({ code: '42501' });
  });
});

describe('contact uniqueness', () => {
  it('lets customers share an unverified number but not a verified one', async () => {
    const phone = '+919000000001';
    const ids = await uow.run(async (r) => {
      const c = { displayName: null, preferredLanguage: 'en' as const, city: null, pinCode: null };
      const a = await r.customers.insert(c);
      const b = await r.customers.insert(c);
      await r.customers.insertContact(a.id, { channel: 'phone', normalized: phone });
      await r.customers.insertContact(b.id, { channel: 'phone', normalized: phone });
      return [a.id, b.id];
    });
    const verify = (id?: string) =>
      pool.query('update customer_contacts set verified_at = now() where customer_id = $1', [id]);
    await verify(ids[0]);
    await expect(verify(ids[1])).rejects.toMatchObject({ code: '23505' });
  });
});

describe('transactions', () => {
  it('rolls back audit, outbox and idempotency with the work, so a retry runs', async () => {
    const input = { scope: 'test.rollback', key: randomUUID(), request: {} };
    const audit = auditRow();
    await expect(
      runIdempotent(uow, input, async (r) => {
        await r.audit.append(audit);
        await r.outbox.add({ topic: 'test.rollback', payload: {} });
        throw new Error('fail');
      }),
    ).rejects.toThrow('fail');
    expect((await pool.query('select 1 from audit_events where object_id = $1', [audit.objectId])).rowCount).toBe(0);
    expect((await pool.query("select 1 from outbox where topic = 'test.rollback'")).rowCount).toBe(0);
    expect(await runIdempotent(uow, input, async () => 'ok')).toEqual({ result: 'ok', replayed: false });
  });

  it('runs concurrent calls with one key exactly once', async () => {
    const input = { scope: 'test.concurrent', key: randomUUID(), request: { a: 1 } };
    let runs = 0;
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        runIdempotent(uow, input, async () => {
          runs += 1;
          await new Promise((r) => setTimeout(r, 50));
          return { n: runs };
        }),
      ),
    );
    expect(runs).toBe(1);
    expect(results.filter((r) => !r.replayed)).toHaveLength(1);
    expect(results.every((r) => r.result.n === 1)).toBe(true);
  });

  it('purges only expired keys', async () => {
    await pool.query(
      `insert into idempotency_keys (scope, key, request_hash, expires_at) values
       ('purge','old','h', now() - interval '1 minute'), ('purge','new','h', now() + interval '1 hour')`,
    );
    expect(await purgeExpiredIdempotencyKeys(pool)).toBe(1);
    const left = await pool.query("select key from idempotency_keys where scope = 'purge'");
    expect(left.rows).toEqual([{ key: 'new' }]);
  });
});

describe('outbox', () => {
  const boss = createJobs(appUrl('rugo_test'));
  beforeAll(async () => {
    boss.on('error', () => undefined);
    await boss.start();
  });
  afterAll(() => boss.stop({ graceful: false }));

  const count = async (topic: string) =>
    Number((await pool.query(`select count(*) from pgboss.job where data->>'topic' = $1`, [topic])).rows[0].count);

  it('enqueues each event once even with competing dispatchers', async () => {
    const topic = `test.${randomUUID()}`;
    await uow.run(async (r) => {
      for (let i = 0; i < 10; i += 1) await r.outbox.add({ topic, payload: { i } });
    });
    // Slow the enqueue so the dispatchers genuinely overlap.
    const send = boss.send.bind(boss) as (...args: unknown[]) => Promise<string | null>;
    const slow = vi.spyOn(boss, 'send').mockImplementation(async (...args: unknown[]) => {
      await new Promise((r) => setTimeout(r, 30));
      return send(...args);
    });
    const dispatched = await Promise.all([1, 2].map(() => dispatchOutbox(pool, boss, 5)));
    slow.mockRestore();
    expect(dispatched).toEqual([5, 5]);
    while (await dispatchOutbox(pool, boss));
    expect(await count(topic)).toBe(10);
  });

  it('keeps events pending when enqueueing fails', async () => {
    const topic = `test.${randomUUID()}`;
    await uow.run((r) => r.outbox.add({ topic, payload: {} }));
    const send = boss.send;
    boss.send = () => Promise.reject(new Error('queue down'));
    await expect(dispatchOutbox(pool, boss)).rejects.toThrow('queue down');
    boss.send = send;
    expect(await count(topic)).toBe(0);
    await dispatchOutbox(pool, boss);
    expect(await count(topic)).toBe(1);
  });

  it('delivers to a handler', { timeout: 30_000 }, async () => {
    const topic = `test.${randomUUID()}`;
    const seen: string[] = [];
    await boss.work<{ topic: string }>(
      QUEUES.domainEvents,
      { pollingIntervalSeconds: 0.5, batchSize: 50 },
      async (jobs) => {
        seen.push(...jobs.map((j) => j.data.topic));
      },
    );
    await uow.run((r) => r.outbox.add({ topic, payload: {} }));
    await dispatchOutbox(pool, boss);
    // The queue is shared with every earlier test file, so delivery can lag on a busy machine.
    await expect.poll(() => seen, { timeout: 20_000 }).toContain(topic);
  });
});
