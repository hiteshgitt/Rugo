import { z } from 'zod';
import type { RequestContext } from '../../shared/actor';
import type { SafeMetadata, UnitOfWork } from '../../shared/ports';
import { assertCan } from '../access/permissions';

/** A recorded fact about the deployment (see the ops_marks table). */
export interface OpsMark {
  key: string;
  at: Date;
  detail: SafeMetadata;
}

/** What the worker has switched on; it records this when it starts and every half hour. */
export interface WorkerSetup extends SafeMetadata {
  alerts: boolean;
  healthPing: boolean;
  shopBot: boolean;
  push: boolean;
}

/** What the web server can see of its own settings (never the values). */
export interface WebSetup {
  testPhones: boolean;
  simulation: boolean;
  shopBotName: boolean;
  placesKey: boolean;
  geminiKey: boolean;
}

export interface ReadinessItem {
  key: string;
  label: string;
  ok: boolean;
  /** What to do, or who confirmed it and when. */
  detail: string;
  /** A person confirms it; it cannot be checked automatically. */
  manual: boolean;
}

/** Things only a person can confirm. Ticked by an admin, with their name and the date kept. */
export const MANUAL_CHECKS = {
  gemini_paid: 'The Gemini key is on a paid plan (the free plan may use call audio to improve Google’s models)',
  restore_tested: 'A backup was restored on another machine and checked',
  app_built: 'The Android app was built with the EAS project id, and a phone received a notification',
  translations_checked: 'A native speaker checked the Marathi and Hindi text in the app and on business pages',
  lawyer_answered: 'The lawyer answered Q25–Q32 and the privacy notice was updated',
  hosting_india: 'Decided where real customer data is hosted (India region)',
} as const;
export type ManualCheck = keyof typeof MANUAL_CHECKS;
export const confirmCheckInput = z.strictObject({
  check: z.enum(Object.keys(MANUAL_CHECKS) as [ManualCheck, ...ManualCheck[]]),
  done: z.boolean(),
});

const HOUR = 3_600_000;

/**
 * "Are we ready for real customers?" on one page: settings checked automatically, and the rest confirmed by a person.
 */
export function createReadiness(uow: UnitOfWork, web: WebSetup, clock: () => Date = () => new Date()) {
  return {
    async items(ctx: RequestContext): Promise<ReadinessItem[]> {
      assertCan(ctx.actor, 'ops:read');
      const marks = new Map((await uow.run((repos) => repos.insights.marks())).map((m) => [m.key, m]));
      const now = clock().getTime();
      const worker = marks.get('worker-setup');
      const workerFresh = worker && now - worker.at.getTime() < 2 * HOUR;
      const on = (k: keyof WorkerSetup) => Boolean(workerFresh && worker.detail[k] === true);
      const backup = marks.get('backup');
      const backupHours = backup ? (now - backup.at.getTime()) / HOUR : null;
      const auto = (key: string, label: string, ok: boolean, todo: string): ReadinessItem => ({
        key,
        label,
        ok,
        detail: ok ? 'OK' : todo,
        manual: false,
      });
      const items: ReadinessItem[] = [
        auto(
          'test_phones',
          'Test sign-in numbers are off',
          !web.testPhones,
          'Remove APP_TEST_PHONES and APP_TEST_CODE from app.env: anyone who knows the code can sign in as that number.',
        ),
        auto('simulation', 'Simulation is off', !web.simulation, 'Set SIMULATION_ENABLED=false.'),
        auto(
          'worker',
          'The worker is running',
          Boolean(workerFresh),
          'The worker has not reported in the last 2 hours. Check `docker compose ps` and its logs.',
        ),
        auto(
          'alerts',
          'Alerts reach a person on Telegram',
          on('alerts'),
          'Set ALERT_TELEGRAM_BOT_TOKEN and ALERT_TELEGRAM_CHAT_ID (operations runbook, Alerts).',
        ),
        auto(
          'health_ping',
          'An outside monitor notices if the server stops',
          on('healthPing'),
          'Set HEALTHCHECK_PING_URL (Healthchecks.io, free).',
        ),
        auto(
          'backup',
          'The nightly backup ran in the last day',
          backupHours !== null && backupHours < 26,
          backupHours === null
            ? 'No backup has been recorded. Check the cron entry for backup.sh.'
            : `The last backup finished ${Math.round(backupHours)} hours ago. Check backup.log.`,
        ),
        auto(
          'shop_bot',
          'Businesses can get questions on Telegram',
          web.shopBotName && on('shopBot'),
          'Set SHOP_TELEGRAM_BOT_TOKEN and SHOP_TELEGRAM_BOT_NAME (operations runbook, Shop inbox).',
        ),
        auto(
          'push',
          'Phone notifications are on',
          on('push'),
          'PUSH_ENABLED is false. Turn it on, or customers only see answers when they open the app.',
        ),
        auto(
          'places',
          'Business search works (Google Places key)',
          web.placesKey,
          'Set GOOGLE_MAPS_API_KEY: calls and "Ask a business" cannot find businesses without it.',
        ),
        auto('gemini', 'Voice and reading work (Gemini key)', web.geminiKey, 'Set GEMINI_API_KEY.'),
      ];
      for (const [key, label] of Object.entries(MANUAL_CHECKS)) {
        const m = marks.get(`check:${key}`);
        items.push({
          key,
          label,
          ok: Boolean(m),
          detail: m
            ? `Confirmed by ${String(m.detail.by ?? 'staff')} on ${m.at.toISOString().slice(0, 10)}`
            : 'Not confirmed yet',
          manual: true,
        });
      }
      return items;
    },

    /** An admin confirms a manual item (or takes it back). */
    async confirm(ctx: RequestContext, input: unknown, name: string): Promise<void> {
      assertCan(ctx.actor, 'control:manage');
      const { check, done } = confirmCheckInput.parse(input);
      await uow.run(async (repos) => {
        if (done) await repos.insights.mark(`check:${check}`, { by: name.slice(0, 80) });
        else await repos.insights.unmark(`check:${check}`);
        await repos.audit.append({
          actorType: ctx.actor.type,
          actorId: ctx.actor.id,
          action: done ? 'readiness.confirmed' : 'readiness.unconfirmed',
          objectType: 'readiness',
          objectId: check,
          requestId: ctx.requestId,
          metadata: {},
        });
      });
    },
  };
}
export type Readiness = ReturnType<typeof createReadiness>;
