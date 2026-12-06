import { createLogger, parseWorkerEnv } from '@rugo/config';
import {
  createExpoPush,
  createPing,
  createSimulatedMessages,
  createTelegramAlerts,
  createTelegramBot,
} from '@rugo/adapters';
import {
  createAlertNotifier,
  createConversationService,
  createInsightService,
  createShopBot,
  createShopInbox,
  createMessagingService,
  createPushNotifier,
  type RequestContext,
} from '@rugo/core';
import { randomUUID } from 'node:crypto';
import {
  createDatabase,
  createUnitOfWork,
  createJobs,
  dispatchOutbox,
  purgeExpiredIdempotencyKeys,
  purgeRateHits,
  purgeSignInData,
  QUEUES,
  type DomainEventJob,
} from '@rugo/db';

const env = parseWorkerEnv(process.env);
const log = createLogger('worker', env.LOG_LEVEL);
const { db, pool } = createDatabase(env.DATABASE_URL, (err) => log.error({ err }, 'database pool error'), 4);
const boss = createJobs(env.DATABASE_URL);
boss.on('error', (err) => log.error({ err }, 'job queue error'));

const uow = createUnitOfWork(db);
// No real message provider exists yet: without simulation every message is marked as not sent.
const provider = env.SIMULATION_ENABLED ? createSimulatedMessages(true, randomUUID()) : null;
const messaging = createMessagingService(uow, provider, env.APP_URL);
const conversations = createConversationService(uow, null);
const insights = createInsightService(uow);
// Alerts reach a person through a Telegram bot when configured; otherwise logs only.
const alertChat =
  env.ALERT_TELEGRAM_BOT_TOKEN && env.ALERT_TELEGRAM_CHAT_ID
    ? createTelegramAlerts({ botToken: env.ALERT_TELEGRAM_BOT_TOKEN, chatId: env.ALERT_TELEGRAM_CHAT_ID })
    : null;
const notifier = alertChat ? createAlertNotifier(alertChat, { place: new URL(env.APP_URL).hostname }) : null;
// App users hear about their updates on their phone (Expo's free push service).
const push = env.PUSH_ENABLED
  ? createPushNotifier(
      uow,
      createExpoPush({ ...(env.EXPO_ACCESS_TOKEN ? { accessToken: env.EXPO_ACCESS_TOKEN } : {}) }),
    )
  : null;
// Shops that joined hear about new customer questions on Telegram (free), through a bot separate from alerts.
const shopBot = env.SHOP_TELEGRAM_BOT_TOKEN
  ? createShopBot(createShopInbox(uow), createTelegramBot({ botToken: env.SHOP_TELEGRAM_BOT_TOKEN }))
  : null;
const ping = env.HEALTHCHECK_PING_URL ? createPing(env.HEALTHCHECK_PING_URL) : null;
const tell = (what: string, send: () => Promise<unknown>) =>
  send().catch((err: unknown) => log.error({ err }, `could not send ${what}`));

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
      if (notifier) await tell('failure alert', () => notifier.failed(name));
    }
    await sleep(everyMs);
  }
}

await boss.start();
await boss.work<DomainEventJob>(QUEUES.domainEvents, async (jobs) => {
  for (const { data } of jobs) {
    if (data.topic === 'message.queued') {
      const { messageId } = data.payload as { messageId: string };
      const ctx: RequestContext = { actor: { type: 'system', id: 'worker' }, requestId: data.eventId };
      await messaging.dispatch(ctx, messageId);
    }
    log.info({ eventId: data.eventId, topic: data.topic }, 'domain event handled');
  }
});
log.info('worker started');

const loops = Promise.all([
  loop('outbox dispatch', POLL_MS, async () => {
    const count = await dispatchOutbox(pool, boss);
    if (count) log.info({ count }, 'outbox dispatched');
  }),
  loop('heartbeat', 30_000, () => insights.heartbeat('worker')),
  // What is switched on, for Staff > Operations > Pilot readiness (settings only, never their values).
  loop('setup record', 30 * 60_000, () =>
    insights.recordWorkerSetup({
      alerts: Boolean(notifier),
      healthPing: Boolean(ping),
      shopBot: Boolean(shopBot),
      push: Boolean(push),
    }),
  ),
  ...(alertChat
    ? [
        loop('weekly summary', 15 * 60_000, async () => {
          const text = await insights.weeklySummaryDue();
          if (text) await tell('weekly summary', () => alertChat(text));
        }),
      ]
    : []),
  loop('alert check', 60_000, async () => {
    const { alerts } = await insights.health({ actor: { type: 'system', id: 'worker' }, requestId: randomUUID() });
    for (const alert of alerts) log.warn({ alert: alert.key, severity: alert.severity }, alert.text);
    if (notifier) await tell('alerts', () => notifier.check(alerts));
    // Only after a health check worked: a silent switch means the worker, database or server is down.
    if (ping) await tell('health ping', ping);
  }),
  loop('transcript purge', PURGE_MS, async () => {
    const count = await conversations.purge(new Date());
    if (count) log.info({ count }, 'expired transcripts purged');
  }),
  loop('idempotency purge', PURGE_MS, async () => {
    const count = await purgeExpiredIdempotencyKeys(pool);
    if (count) log.info({ count }, 'expired idempotency keys purged');
  }),
  ...(shopBot
    ? [
        loop('shop bot', 15_000, async () => {
          const { linked, notified } = await shopBot.poll();
          if (linked || notified) log.info({ linked, notified }, 'shop bot');
        }),
      ]
    : []),
  ...(push
    ? [
        loop('phone notifications', 20_000, async () => {
          const { sent, dropped } = await push.run();
          if (sent || dropped) log.info({ sent, dropped }, 'phone notifications');
        }),
      ]
    : []),
  loop('rate limit purge', PURGE_MS, async () => {
    const count = await purgeRateHits(pool);
    if (count) log.info({ count }, 'old rate limit records purged');
  }),
  loop('app sign-in purge', PURGE_MS, () => db.transaction((tx) => purgeSignInData(tx))),
]);

for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => stop.abort());
await loops;
await boss.stop({ graceful: true, timeout: 10_000 });
await pool.end();
log.info('worker stopped');
