import { describe, expect, it } from 'vitest';
import { createAlertNotifier, type Alert } from './index';

const worker: Alert = { key: 'worker', severity: 'urgent', text: 'The background worker is not running' };
const stale: Alert = { key: 'stale', severity: 'warning', text: '2 open request(s) unchanged for 48 hours' };

describe('alert notifier', () => {
  it('sends an alert once, reminds while it lasts, and says when it clears', async () => {
    let now = 0;
    const sent: string[] = [];
    const n = createAlertNotifier(async (t) => void sent.push(t), { place: 'demo', clock: () => new Date(now) });
    await n.check([worker, stale]);
    expect(sent).toEqual([
      'Rugo (demo)\n🔴 The background worker is not running\n🟠 2 open request(s) unchanged for 48 hours',
    ]);
    now = 60_000;
    expect(await n.check([worker, stale])).toEqual([]);
    now = 2 * 3_600_000;
    expect(await n.check([worker, stale])).toEqual(['⏰ Still: The background worker is not running']);
    now += 60_000;
    expect(await n.check([stale])).toEqual(['✅ Cleared: The background worker is not running']);
    expect(await n.check([worker])).toEqual([
      '🔴 The background worker is not running',
      '✅ Cleared: 2 open request(s) unchanged for 48 hours',
    ]);
    expect(sent).toHaveLength(4);
  });

  it('sends a counting alert again each time its count changes', async () => {
    const sent: string[] = [];
    const n = createAlertNotifier(async (t) => void sent.push(t));
    const q = (count: number): Alert => ({
      key: 'questions',
      severity: 'warning',
      text: `${count} caller question(s) to a business to answer`,
      resendOnChange: true,
    });
    await n.check([q(1)]);
    expect(await n.check([q(1)])).toEqual([]);
    expect(await n.check([q(2)])).toEqual(['🟠 2 caller question(s) to a business to answer']);
    expect(await n.check([])).toEqual(['✅ Cleared: 2 caller question(s) to a business to answer']);
    expect(sent).toHaveLength(3);
  });

  it('sends a failed task once an hour at most, with its name only', async () => {
    let now = 0;
    const sent: string[] = [];
    const n = createAlertNotifier(async (t) => void sent.push(t), { clock: () => new Date(now) });
    expect(await n.failed('transcript purge')).toBe(true);
    now = 30 * 60_000;
    expect(await n.failed('transcript purge')).toBe(false);
    expect(await n.failed('outbox dispatch')).toBe(true);
    now = 61 * 60_000;
    expect(await n.failed('transcript purge')).toBe(true);
    expect(sent[0]).toBe('Rugo\n⚠️ transcript purge failed. See the worker logs.');
    expect(sent).toHaveLength(3);
  });

  it('remembers nothing it could not send, so the next check tries again', async () => {
    let up = false;
    const n = createAlertNotifier(async () => {
      if (!up) throw new Error('offline');
    });
    await expect(n.check([worker])).rejects.toThrow('offline');
    up = true;
    expect(await n.check([worker])).toEqual(['🔴 The background worker is not running']);
  });
});
