import type { UnitOfWork } from '../../shared/ports';
import type { PushTarget } from '../app-auth/app-auth';
import { customerUpdates, say, type CustomerUpdate } from './updates';

export interface PushMessage {
  to: string;
  title: string;
  body: string;
  /** What the app opens when the notification is tapped. */
  data: { updateId: string | null; requestId: string | null };
}
export type PushResult = 'sent' | 'unregistered' | 'failed';

/** Sends phone notifications (Expo's push service). One result per message, in order. */
export interface PushSender {
  send(messages: PushMessage[]): Promise<PushResult[]>;
}

/** More new updates than this at once become one "N new updates" notification. */
const MAX_SEPARATE = 3;
/** Updates newer than this may still be committing; they go out on the next run. */
const SETTLE_MS = 10_000;

/**
 * Tells customers' phones about new updates: the same ones the app's Updates feed shows, in their language. The
 * notification names only what happened (for example "Hotel Sunrise answered"), never the answer or a price, since it
 * shows on a locked screen. Each sign-in with notifications on gets each update once; signing out stops them.
 */
export function createPushNotifier(
  uow: UnitOfWork,
  sender: PushSender,
  { clock = () => new Date(), settleMs = SETTLE_MS }: { clock?: () => Date; settleMs?: number } = {},
) {
  return {
    async run(): Promise<{ sent: number; dropped: number }> {
      const now = clock();
      const until = new Date(now.getTime() - settleMs);
      const targets = await uow.run((repos) => repos.appAuth.pushTargets(now));
      const byCustomer = new Map<string, PushTarget[]>();
      for (const t of targets) byCustomer.set(t.customerId, [...(byCustomer.get(t.customerId) ?? []), t]);

      const messages: PushMessage[] = [];
      const sessionOf: string[] = [];
      const done: PushTarget[] = [];
      for (const [customerId, sessions] of byCustomer) {
        const { language, updates } = await uow.run(async (repos) => {
          const customer = await repos.customers.findById(customerId);
          const language = customer?.preferredLanguage ?? 'en';
          return { language, updates: await customerUpdates(repos, customerId, language) };
        });
        for (const t of sessions) {
          const fresh = updates.filter((u) => u.at.getTime() > t.pushedUntil.getTime() && u.at <= until);
          if (fresh.length === 0) continue;
          for (const m of toMessages(t.pushToken, fresh, language)) {
            messages.push(m);
            sessionOf.push(t.sessionId);
          }
          done.push(t);
        }
      }
      if (messages.length === 0) return { sent: 0, dropped: 0 };

      const results = await sender.send(messages);
      const failed = new Set(sessionOf.filter((_, i) => results[i] === 'failed'));
      const gone = new Set(messages.filter((_, i) => results[i] === 'unregistered').map((m) => m.to));
      await uow.run(async (repos) => {
        for (const token of gone) await repos.appAuth.dropPushToken(token);
        // A failed send is tried again next run; everything else moves on.
        for (const t of done) if (!failed.has(t.sessionId)) await repos.appAuth.markPushed(t.sessionId, until);
      });
      return { sent: results.filter((r) => r === 'sent').length, dropped: gone.size };
    },
  };
}
export type PushNotifier = ReturnType<typeof createPushNotifier>;

function toMessages(to: string, fresh: CustomerUpdate[], language: 'mr' | 'hi' | 'en'): PushMessage[] {
  const body = say(language, 'Open Rugo to see it');
  if (fresh.length > MAX_SEPARATE)
    return [
      {
        to,
        title: say(language, '{n} new updates', { n: fresh.length }),
        body,
        data: { updateId: null, requestId: null },
      },
    ];
  // Oldest first, so they arrive in order.
  return [...fresh]
    .reverse()
    .map((u) => ({ to, title: u.title, body, data: { updateId: u.id, requestId: u.requestId } }));
}
