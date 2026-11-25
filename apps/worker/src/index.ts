import { createLogger, parseWorkerEnv } from '@rugo/config';
import {
  createDatabase,
  createJobs,
  dispatchOutbox,
  purgeExpiredIdempotencyKeys,
  QUEUES,
  type DomainEventJob,
} from '@rugo/db';

const env = parseWorkerEnv(process.env);
const log = createLogger('worker', env.LOG_LEVEL);
const { pool } = createDatabase(env.DATABASE_URL, (err) => log.error({ err }, 'database pool error'), 4);
const boss = createJobs(env.DATABASE_URL);
boss.on('error', (err) => log.error({ err }, 'job queue error'));

const POLL_MS = 1_000;
const PURGE_MS = 60 * 60 * 1_000;
const stop = new AbortController();

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      stop.signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    stop.signal.addEventListener('abort', done);
  });

async function loop(name: string, everyMs: number, task: () => Promise<void>): Promise<void> {
  while (!stop.signal.aborted) {
    try {
      await task();
    } catch (err) {
      log.error({ err }, `${name} failed`);
    }
    await sleep(everyMs);
  }
}

await boss.start();
// Phase 1 has no event consumers with side effects; this proves delivery end to end.
await boss.work<DomainEventJob>(QUEUES.domainEvents, async (jobs) => {
  for (const { data } of jobs) log.info({ eventId: data.eventId, topic: data.topic }, 'domain event received');
});
log.info('worker started');

const loops = Promise.all([
  loop('outbox dispatch', POLL_MS, async () => {
    const count = await dispatchOutbox(pool, boss);
    if (count) log.info({ count }, 'outbox dispatched');
  }),
  loop('idempotency purge', PURGE_MS, async () => {
    const count = await purgeExpiredIdempotencyKeys(pool);
    if (count) log.info({ count }, 'expired idempotency keys purged');
  }),
]);

for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => stop.abort());
await loops;
await boss.stop({ graceful: true, timeout: 10_000 });
await pool.end();
log.info('worker stopped');
