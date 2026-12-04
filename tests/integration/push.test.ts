import { APP_NOTICE_VERSION, createPushNotifier, type PushMessage, type PushResult } from '@rugo/core';
import { createUnitOfWork } from '@rugo/db';
import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { POST as start } from '../../apps/web/src/app/api/v1/app/auth/start/route';
import { POST as verify } from '../../apps/web/src/app/api/v1/app/auth/verify/route';
import { POST as signOut } from '../../apps/web/src/app/api/v1/app/auth/sign-out/route';
import { PATCH as patchMe } from '../../apps/web/src/app/api/v1/app/me/route';
import { PUT as putPushToken } from '../../apps/web/src/app/api/v1/app/push-token/route';
import { container } from '../../apps/web/src/server/container';

const { db, pool } = container();
const uow = createUnitOfWork(db);
afterAll(() => pool.end());

const phone = `+9196${String(Date.now() % 1e6).padStart(6, '0')}${String(Math.floor(Math.random() * 100)).padStart(2, '0')}`;
const req = (method: string, body: unknown, token?: string) =>
  new Request('http://localhost:3000/api/v1/app', {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
async function signIn() {
  const s = (await (await start(req('POST', { phone }))).json()) as { data: { challengeId: string; devCode: string } };
  const v = (await (
    await verify(
      req('POST', { challengeId: s.data.challengeId, code: s.data.devCode, acceptNotice: APP_NOTICE_VERSION }),
    )
  ).json()) as { data: { token: string; customerId: string } };
  return v.data;
}
/** A shop question from this customer's app call, answered now. */
async function answered(customerId: string, shop: string) {
  return uow.run(async (repos) => {
    const c = await repos.conversations.start({
      channel: 'phone',
      provider: 'app',
      sessionRef: `${customerId}.${randomUUID()}`,
    });
    await repos.conversations.update(c.id, { consent: 'given', caller: phone });
    const q = await repos.conversations.addShopQuestion({
      conversationId: c.id,
      placeId: `p-${randomUUID()}`,
      shop,
      question: 'Rate?',
    });
    await repos.conversations.answerShopQuestion(q.id, {
      status: 'answered',
      answer: '₹1,400 with breakfast',
      answeredBy: null,
    });
    return q;
  });
}

describe('phone notifications', () => {
  it("tells the customer's phone once per update, in their language, and stops when they sign out", async () => {
    const pushToken = `ExponentPushToken[${randomUUID().replaceAll('-', '').slice(0, 22)}]`;
    const sent: PushMessage[] = [];
    let reply: PushResult = 'sent';
    const notifier = createPushNotifier(
      uow,
      {
        send: async (messages) => {
          sent.push(...messages);
          return messages.map(() => reply);
        },
      },
      { settleMs: 0 },
    );
    const mine = () => sent.filter((m) => m.to === pushToken);

    const a = await signIn();
    await answered(a.customerId, 'Old Shop');
    expect((await putPushToken(req('PUT', { token: 'not-a-push-token' }, a.token))).status).toBe(400);
    expect((await putPushToken(req('PUT', { token: pushToken }, a.token))).status).toBe(200);
    expect((await patchMe(req('PATCH', { preferredLanguage: 'hi' }, a.token))).status).toBe(200);

    // Updates from before notifications were turned on are not sent.
    await notifier.run();
    expect(mine()).toEqual([]);

    const q = await answered(a.customerId, 'Hotel Sunrise');
    await notifier.run();
    expect(mine()).toEqual([
      {
        to: pushToken,
        title: 'Hotel Sunrise ने जवाब दिया',
        body: 'देखने के लिए Rugo खोलें',
        data: { updateId: q.id, requestId: null },
      },
    ]);
    // Never the answer or the price on a locked screen.
    expect(JSON.stringify(mine())).not.toContain('1,400');
    await notifier.run();
    expect(mine()).toHaveLength(1);

    // The same phone signs in again: it is told once, through the new sign-in.
    const b = await signIn();
    await putPushToken(req('PUT', { token: pushToken }, b.token));
    await answered(a.customerId, 'Sai Kirana');
    await notifier.run();
    expect(mine().map((m) => m.title)).toEqual(['Hotel Sunrise ने जवाब दिया', 'Sai Kirana ने जवाब दिया']);

    // Many at once become one.
    for (const shop of ['A', 'B', 'C', 'D']) await answered(a.customerId, shop);
    await notifier.run();
    expect(mine().at(-1)?.title).toBe('4 नए अपडेट');

    // A phone that uninstalled the app is forgotten.
    reply = 'unregistered';
    await answered(a.customerId, 'Gone Shop');
    await notifier.run();
    reply = 'sent';
    const before = mine().length;
    await answered(a.customerId, 'After Uninstall');
    await notifier.run();
    expect(mine()).toHaveLength(before);

    // Signed out: nothing more.
    await putPushToken(req('PUT', { token: pushToken }, b.token));
    await signOut(req('POST', {}, b.token));
    await answered(a.customerId, 'After Sign Out');
    await notifier.run();
    expect(mine()).toHaveLength(before);
    expect((await putPushToken(req('PUT', { token: pushToken }, b.token))).status).toBe(401);
  });
});
