import type { Alert } from './insights';

const HOUR = 3_600_000;
/** How often an alert that is still on is sent again. */
export const REMIND_MS = { urgent: 2 * HOUR, warning: 12 * HOUR } as const;
/** Background failures with the same name are sent at most once an hour. */
const FAILURE_MS = HOUR;

/**
 * Turns the health check's alerts into messages for a person: once when an alert starts, again while it lasts
 * (urgent every 2 hours, warnings every 12), and once when it clears. Kept in memory: a restart re-sends what is on.
 */
export function createAlertNotifier(
  send: (text: string) => Promise<void>,
  options: { place?: string; clock?: () => Date } = {},
) {
  const clock = options.clock ?? (() => new Date());
  const where = options.place ? ` (${options.place})` : '';
  const on = new Map<string, { alert: Alert; sentAt: number }>();
  const failures = new Map<string, number>();

  return {
    /** Call with the current alerts after each health check. Returns what was sent. */
    async check(alerts: Alert[]): Promise<string[]> {
      const now = clock().getTime();
      const lines: string[] = [];
      const sending: Alert[] = [];
      const cleared: string[] = [];
      const current = new Set(alerts.map((a) => a.key));
      for (const alert of alerts) {
        const seen = on.get(alert.key);
        if (!seen || (alert.resendOnChange && seen.alert.text !== alert.text))
          lines.push(`${alert.severity === 'urgent' ? '🔴' : '🟠'} ${alert.text}`);
        else if (now - seen.sentAt >= REMIND_MS[alert.severity]) lines.push(`⏰ Still: ${alert.text}`);
        else continue;
        sending.push(alert);
      }
      for (const [key, { alert }] of on)
        if (!current.has(key)) {
          lines.push(`✅ Cleared: ${alert.text}`);
          cleared.push(key);
        }
      if (!lines.length) return lines;
      await send(`Rugo${where}\n${lines.join('\n')}`);
      // Only once sent: if sending failed, the next check tries again.
      for (const alert of sending) on.set(alert.key, { alert, sentAt: now });
      for (const key of cleared) on.delete(key);
      return lines;
    },
    /** A background task failed. Sends its name only (error details stay in the logs). */
    async failed(name: string): Promise<boolean> {
      const now = clock().getTime();
      const last = failures.get(name);
      if (last !== undefined && now - last < FAILURE_MS) return false;
      // Counted before sending: a task failing every second must not retry Telegram every second.
      failures.set(name, now);
      await send(`Rugo${where}\n⚠️ ${name} failed. See the worker logs.`);
      return true;
    },
  };
}
export type AlertNotifier = ReturnType<typeof createAlertNotifier>;
