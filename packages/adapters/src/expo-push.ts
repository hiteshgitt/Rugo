import type { PushMessage, PushResult, PushSender } from '@rugo/core';

const URL = 'https://exp.host/--/api/v2/push/send';
/** Expo takes at most 100 messages per request. */
const CHUNK = 100;

/**
 * Phone notifications through Expo's free push service, which hands them to Google (Android) and Apple. Messages
 * carry a short title and ids only. An optional access token (from expo.dev) stops others sending to our app's phones.
 */
export function createExpoPush(o: { accessToken?: string; fetch?: typeof fetch } = {}): PushSender {
  const f = o.fetch ?? fetch;
  return {
    async send(messages: PushMessage[]): Promise<PushResult[]> {
      const results: PushResult[] = [];
      for (let i = 0; i < messages.length; i += CHUNK) {
        const chunk = messages.slice(i, i + CHUNK);
        try {
          const res = await f(URL, {
            method: 'POST',
            headers: {
              accept: 'application/json',
              'content-type': 'application/json',
              ...(o.accessToken ? { authorization: `Bearer ${o.accessToken}` } : {}),
            },
            body: JSON.stringify(
              chunk.map((m) => ({ ...m, sound: 'default', priority: 'high', channelId: 'updates' })),
            ),
            signal: AbortSignal.timeout(15_000),
          });
          const body = (await res.json().catch(() => ({}))) as {
            data?: { status?: string; details?: { error?: string } }[];
          };
          for (let j = 0; j < chunk.length; j++) {
            const r = res.ok ? body.data?.[j] : undefined;
            results.push(
              r?.status === 'ok' ? 'sent' : r?.details?.error === 'DeviceNotRegistered' ? 'unregistered' : 'failed',
            );
          }
        } catch {
          for (let j = 0; j < chunk.length; j++) results.push('failed');
        }
      }
      return results;
    },
  };
}
