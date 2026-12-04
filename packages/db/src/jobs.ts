import { PgBoss } from 'pg-boss';
import type pg from 'pg';

export const QUEUES = { domainEvents: 'domain-events', domainEventsDead: 'domain-events-dead' } as const;

export interface DomainEventJob {
  eventId: string;
  topic: string;
  payload: unknown;
}

/** Owner connection only: installs the pg-boss schema and declares queues. */
export async function installJobs(ownerUrl: string): Promise<void> {
  const boss = new PgBoss({ connectionString: ownerUrl, supervise: false, schedule: false });
  boss.on('error', () => undefined);
  await boss.start();
  try {
    await boss.createQueue(QUEUES.domainEventsDead);
    await boss.createQueue(QUEUES.domainEvents, {
      retryLimit: 5,
      retryDelay: 5,
      retryBackoff: true,
      expireInSeconds: 60,
      deadLetter: QUEUES.domainEventsDead,
    });
  } finally {
    await boss.stop({ graceful: false });
  }
}

/** Runtime client. Never alters the schema. */
export const createJobs = (appUrl: string): PgBoss =>
  new PgBoss({ connectionString: appUrl, migrate: false, createSchema: false, schedule: false, max: 4 });

/**
 * Moves pending outbox rows into the queue. The job insert and the dispatched mark share one
 * transaction, so each event is enqueued exactly once; handlers may still see retries.
 */
export async function dispatchOutbox(pool: pg.Pool, boss: PgBoss, batch = 50): Promise<number> {
  const client = await pool.connect();
  try {
    await client.query('begin');
    const { rows } = await client.query<{ seq: string; id: string; topic: string; payload: unknown }>(
      `select seq, id, topic, payload from outbox where dispatched_at is null
       order by seq limit $1 for update skip locked`,
      [batch],
    );
    for (const row of rows) {
      const data: DomainEventJob = { eventId: row.id, topic: row.topic, payload: row.payload };
      const jobId = await boss.send(QUEUES.domainEvents, data, {
        db: { executeSql: (text: string, values?: unknown[]) => client.query(text, values) },
      });
      if (!jobId) throw new Error('outbox event was not enqueued');
    }
    await client.query('update outbox set dispatched_at = now() where seq = any($1::bigint[])', [
      rows.map((r) => r.seq),
    ]);
    await client.query('commit');
    return rows.length;
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** Rate-limit records older than a day: no limit looks further back. */
export async function purgeRateHits(pool: pg.Pool): Promise<number> {
  return (await pool.query("delete from rate_hits where at < now() - interval '1 day'")).rowCount ?? 0;
}

export async function purgeExpiredIdempotencyKeys(pool: pg.Pool): Promise<number> {
  return (await pool.query('delete from idempotency_keys where expires_at < now()')).rowCount ?? 0;
}
