import { createExpoPush } from '@rugo/adapters';
import { STATE_UPDATES, UPDATE_PHRASES, say } from '@rugo/core';
import { describe, expect, it } from 'vitest';

describe('update wording', () => {
  it('has every update in Hindi and Marathi', () => {
    const english = Object.keys(UPDATE_PHRASES.hi);
    expect(Object.keys(UPDATE_PHRASES.mr).sort()).toEqual([...english].sort());
    for (const { title } of Object.values(STATE_UPDATES)) expect(english).toContain(title);
    expect(say('mr', '{shop} answered', { shop: 'Sai Kirana' })).toBe('Sai Kirana यांनी उत्तर दिले');
    expect(say('en', '{n} new updates', { n: 4 })).toBe('4 new updates');
  });
});

describe('Expo push', () => {
  it('reads one result per message and spots phones that uninstalled the app', async () => {
    const calls: string[] = [];
    const push = createExpoPush({
      accessToken: 'test-access-token-000000',
      fetch: async (_url, init) => {
        calls.push(String((init?.headers as Record<string, string>).authorization));
        return Response.json({
          data: [{ status: 'ok' }, { status: 'error', details: { error: 'DeviceNotRegistered' } }, { status: 'error' }],
        });
      },
    });
    const m = { to: 'ExponentPushToken[x]', title: 't', body: 'b', data: { updateId: null, requestId: null } };
    expect(await push.send([m, m, m])).toEqual(['sent', 'unregistered', 'failed']);
    expect(calls).toEqual(['Bearer test-access-token-000000']);
    const down = createExpoPush({ fetch: async () => Promise.reject(new Error('offline')) });
    expect(await down.send([m])).toEqual(['failed']);
  });
});
