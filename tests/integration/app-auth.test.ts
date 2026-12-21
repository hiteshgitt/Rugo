import { APP_NOTICE_VERSION, createAppAuth, type StaffRole } from '@rugo/core';
import { createUnitOfWork, schema } from '@rugo/db';
import { and, eq } from 'drizzle-orm';
import { createHmac, randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { POST as start } from '../../apps/web/src/app/api/v1/app/auth/start/route';
import { POST as verify } from '../../apps/web/src/app/api/v1/app/auth/verify/route';
import { POST as signOut } from '../../apps/web/src/app/api/v1/app/auth/sign-out/route';
import { GET as me, PATCH as patchMe } from '../../apps/web/src/app/api/v1/app/me/route';
import { GET as myRequests } from '../../apps/web/src/app/api/v1/app/requests/route';
import { GET as myRequest } from '../../apps/web/src/app/api/v1/app/requests/[id]/route';
import { container } from '../../apps/web/src/server/container';
import { POST as voiceTicket } from '../../apps/web/src/app/api/v1/app/voice-ticket/route';
import { verifyCallTicket } from '@rugo/config';
import { GET as myCalls } from '../../apps/web/src/app/api/v1/app/calls/route';
import { GET as myPrivacy } from '../../apps/web/src/app/api/v1/app/privacy/route';
import { POST as exportMine } from '../../apps/web/src/app/api/v1/app/privacy/export/route';
import { POST as eraseMine } from '../../apps/web/src/app/api/v1/app/privacy/erasure/route';
import { PUT as setConsent } from '../../apps/web/src/app/api/v1/app/consents/route';
import { GET as whatsappHello, POST as whatsappHook } from '../../apps/web/src/app/api/v1/webhooks/whatsapp/route';
import { POST as telegramHook } from '../../apps/web/src/app/api/v1/webhooks/telegram-sign-in/route';

// Talk to Rugo needs the voice gateway configured; set before the container is first built.
process.env.VOICE_TEST_ENABLED = 'true';
process.env.GEMINI_API_KEY = 'test-only-key-not-used-0000';
process.env.VOICE_GATEWAY_SECRET = 'test-only-gateway-secret-0000000000';
// WhatsApp webhook (made-up values). Local sign-in still shows codes (SIMULATION_ENABLED), so /auth/start is unchanged.
process.env.WHATSAPP_NUMBER = '919000000001';
process.env.WHATSAPP_APP_SECRET = 'test-only-whatsapp-app-secret';
process.env.WHATSAPP_VERIFY_TOKEN = 'test-only-whatsapp-verify-token';
// Telegram sign-in bot (made-up values; the bot's replies go to a stubbed Telegram below).
process.env.SIGNIN_TELEGRAM_BOT_TOKEN = '123456:test-only-token-test-only-token-00';
process.env.SIGNIN_TELEGRAM_BOT_NAME = 'RugoTestBot';
process.env.SIGNIN_TELEGRAM_WEBHOOK_SECRET = 'test-only-telegram-webhook-secret';

const { db, pool } = container();
const uow = createUnitOfWork(db);
afterAll(() => pool.end());

let counter = 0;
/** A fresh made-up mobile number per test. */
const newNumber = () =>
  `+9197${String(Date.now() % 1e6).padStart(6, '0')}${String((counter += 1) % 100).padStart(2, '0')}`;
const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request('http://localhost:3000/api/v1/app', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
const bearer = (token: string) =>
  new Request('http://localhost:3000/api/v1/app/me', { headers: { authorization: `Bearer ${token}` } });
const body = async <T>(r: Response) =>
  (await r.json()) as { data: T; error?: { code: string } } & { error: { code: string } };

async function code(phone: string) {
  const r = await start(post({ phone }));
  expect(r.status).toBe(201);
  return (await body<{ challengeId: string; devCode: string }>(r)).data;
}
async function signIn(phone: string, accept = true) {
  const { challengeId, devCode } = await code(phone);
  const r = await verify(post({ challengeId, code: devCode, ...(accept ? { acceptNotice: APP_NOTICE_VERSION } : {}) }));
  return { r, data: (await body<{ token: string; customerId: string; created: boolean }>(r)).data };
}
async function operatorCustomer(phone: string, daysAgo = 0) {
  const [c] = await db
    .insert(schema.customers)
    .values({ preferredLanguage: 'mr', displayName: 'From a call' })
    .returning();
  const id = c?.id ?? '';
  const created = new Date(Date.now() - daysAgo * 86_400_000);
  await db
    .insert(schema.customerContacts)
    .values({ customerId: id, channel: 'phone', normalized: phone, createdAt: created });
  return id;
}

describe('customer app sign-in', () => {
  it('asks a new number to accept the privacy notice, then creates a verified account', async () => {
    const phone = newNumber();
    const { challengeId, devCode } = await code(phone);
    const refused = await verify(post({ challengeId, code: devCode }));
    expect(refused.status).toBe(422);
    expect((await body(refused)).error.code).toBe('CONSENT_REQUIRED');
    // The same code still works once the notice is accepted.
    const ok = await verify(post({ challengeId, code: devCode, acceptNotice: APP_NOTICE_VERSION }));
    const { token, created } = (await body<{ token: string; created: boolean }>(ok)).data;
    expect(created).toBe(true);
    const profile = (
      await body<{ phones: { number: string; verified: boolean }[]; consents: Record<string, string> }>(
        await me(bearer(token)),
      )
    ).data;
    expect(profile.phones).toEqual([{ number: phone, verified: true }]);
    expect(profile.consents).toEqual({ service_delivery: 'granted' });
  });

  it('links the account an operator made from a recent call, and marks the number verified', async () => {
    const phone = newNumber();
    const id = await operatorCustomer(phone, 10);
    const { data } = await signIn(phone, false);
    expect(data).toMatchObject({ customerId: id, created: false });
    const [contact] = await db.select().from(schema.customerContacts).where(eq(schema.customerContacts.customerId, id));
    expect(contact?.verifiedAt).not.toBeNull();
    // The next sign-in goes straight to the verified holder.
    expect((await signIn(phone, false)).data.customerId).toBe(id);
  });

  it('does not link an old record, which may belong to a recycled number', async () => {
    const phone = newNumber();
    const old = await operatorCustomer(phone, 120);
    const { data } = await signIn(phone);
    expect(data.created).toBe(true);
    expect(data.customerId).not.toBe(old);
    const flags = await db
      .select()
      .from(schema.auditEvents)
      .where(
        and(
          eq(schema.auditEvents.action, 'customer.possible_duplicate'),
          eq(schema.auditEvents.objectId, data.customerId),
        ),
      );
    expect(flags).toHaveLength(1);
  });

  it('locks a code after five wrong tries and refuses expired codes', async () => {
    const phone = newNumber();
    const { challengeId, devCode } = await code(phone);
    const wrong = devCode === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i += 1) expect((await verify(post({ challengeId, code: wrong }))).status).toBe(401);
    expect((await verify(post({ challengeId, code: devCode, acceptNotice: APP_NOTICE_VERSION }))).status).toBe(401);
    const second = await code(phone);
    await db
      .update(schema.customerSignInCodes)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(schema.customerSignInCodes.id, second.challengeId));
    expect(
      (await verify(post({ challengeId: second.challengeId, code: second.devCode, acceptNotice: APP_NOTICE_VERSION })))
        .status,
    ).toBe(401);
  });

  it('allows three codes per number in 15 minutes', async () => {
    const phone = newNumber();
    for (let i = 0; i < 3; i += 1) await code(phone);
    const r = await start(post({ phone }));
    expect(r.status).toBe(429);
  });

  it('limits codes per device across numbers, and caps codes sent in a day', async () => {
    const dayAgo = () => new Date(Date.now() - 86_400_000);
    const sentToday = await uow.run((repos) => repos.limits.count('signin-codes', dayAgo()));
    const appAuth = createAppAuth(uow, { pepper: 'test-pepper', sender: null, revealCodes: true });
    const ip = `10.${counter % 250}.${Date.now() % 250}.7`;
    for (let i = 0; i < 10; i += 1) await appAuth.start({ phone: newNumber() }, ip);
    await expect(appAuth.start({ phone: newNumber() }, ip)).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    // Another device is not held up; the address itself is never stored.
    await appAuth.start({ phone: newNumber() }, '10.0.0.200');
    const keys = await db.select({ key: schema.rateHits.key }).from(schema.rateHits);
    expect(keys.some((k) => k.key.includes(ip))).toBe(false);

    const capped = createAppAuth(uow, {
      pepper: 'test-pepper',
      sender: null,
      revealCodes: true,
      codesPerDay: (await uow.run((repos) => repos.limits.count('signin-codes', dayAgo()))) + 1,
    });
    await capped.start({ phone: newNumber() });
    await expect(capped.start({ phone: newNumber() })).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    expect(await uow.run((repos) => repos.limits.count('signin-codes', dayAgo()))).toBeGreaterThan(sentToday);
  });

  it('a code works once, and stored codes and tokens are hashes', async () => {
    const phone = newNumber();
    const { challengeId, devCode } = await code(phone);
    const first = await verify(post({ challengeId, code: devCode, acceptNotice: APP_NOTICE_VERSION }));
    const { token } = (await body<{ token: string }>(first)).data;
    expect((await verify(post({ challengeId, code: devCode, acceptNotice: APP_NOTICE_VERSION }))).status).toBe(401);
    const [row] = await db
      .select()
      .from(schema.customerSignInCodes)
      .where(eq(schema.customerSignInCodes.id, challengeId));
    expect(row?.codeHash).not.toContain(devCode);
    const sessions = await db.select().from(schema.customerSessions);
    expect(sessions.some((s) => s.tokenHash === token)).toBe(false);
  });

  it('signs out, rejects unknown tokens, and never accepts a staff login', async () => {
    const { data } = await signIn(newNumber());
    expect((await me(bearer(data.token))).status).toBe(200);
    expect((await signOut(post({}, { authorization: `Bearer ${data.token}` }))).status).toBe(200);
    expect((await me(bearer(data.token))).status).toBe(401);
    expect((await me(bearer('x'.repeat(43)))).status).toBe(401);
    const staffCookie = new Request('http://localhost:3000/api/v1/app/me', {
      headers: { cookie: 'better-auth.session_token=abc' },
    });
    expect((await me(staffCookie)).status).toBe(401);
  });

  it('ends app sessions and removes codes when the customer is erased', async () => {
    const phone = newNumber();
    const { data } = await signIn(phone);
    await uow.run((repos) => repos.privacy.erase(data.customerId));
    expect((await me(bearer(data.token))).status).toBe(401);
    expect(
      await db.select().from(schema.customerSignInCodes).where(eq(schema.customerSignInCodes.phone, phone)),
    ).toHaveLength(0);
  });

  it('serves only the signed-in customer over HTTP', async () => {
    const { data } = await signIn(newNumber());
    const auth = { authorization: `Bearer ${data.token}` };
    const list = await myRequests(new Request('http://localhost:3000/api/v1/app/requests', { headers: auth }));
    expect((await body<unknown[]>(list)).data).toEqual([]);
    const other = await myRequest(new Request('http://localhost:3000/api/v1/app/requests/x', { headers: auth }), {
      params: Promise.resolve({ id: randomUUID() }),
    });
    expect(other.status).toBe(404);
    const patched = await patchMe(
      new Request('http://localhost:3000/api/v1/app/me', {
        method: 'PATCH',
        headers: { ...auth, 'content-type': 'application/json' },
        body: JSON.stringify({ displayName: 'Asha', pinCode: '411045' }),
      }),
    );
    expect((await body<{ displayName: string; pinCode: string }>(patched)).data).toMatchObject({
      displayName: 'Asha',
      pinCode: '411045',
    });
    expect((await myRequests(new Request('http://localhost:3000/api/v1/app/requests'))).status).toBe(401);
  });

  it('gives a signed-in customer a one-minute Talk to Rugo ticket for their verified number', async () => {
    const phone = newNumber();
    const { data } = await signIn(phone);
    const r = await voiceTicket(post({}, { authorization: `Bearer ${data.token}` }));
    expect(r.status).toBe(201);
    const pass = (await body<{ url: string; ticket: string }>(r)).data;
    expect(pass.url).toBe('ws://localhost:3000/live');
    expect(verifyCallTicket('test-only-gateway-secret-0000000000', pass.ticket)).toEqual({
      kind: 'customer',
      id: data.customerId,
      phone,
      name: null,
      pinCode: null,
      place: null,
      language: 'en',
      recent: null,
      ask: null,
      previous: null,
    });
    expect((await voiceTicket(post({}))).status).toBe(401);
    // The phone's area, city and PIN code travel in the signed ticket; anything else is refused.
    const withPlace = await voiceTicket(
      post({ place: { area: 'Baner', city: 'Pune', pinCode: '411045' } }, { authorization: `Bearer ${data.token}` }),
    );
    const placed = (await body<{ ticket: string }>(withPlace)).data;
    expect(verifyCallTicket('test-only-gateway-secret-0000000000', placed.ticket)).toMatchObject({
      place: { area: 'Baner', city: 'Pune', pinCode: '411045' },
    });
    // A position is kept only to about 1 km, whatever the phone sends; the quick ask travels too.
    const near = await voiceTicket(
      post(
        { place: { area: 'Baner', lat: 18.559876, lng: 73.786543 }, ask: 'Find a kirana shop near me' },
        { authorization: `Bearer ${data.token}` },
      ),
    );
    expect(
      verifyCallTicket('test-only-gateway-secret-0000000000', (await body<{ ticket: string }>(near)).data.ticket),
    ).toMatchObject({ place: { area: 'Baner', lat: 18.56, lng: 73.79 }, ask: 'Find a kirana shop near me' });
    for (const place of [{ lat: 91 }, { lng: 'x' }, { pinCode: '12345' }, { area: 'x'.repeat(61) }])
      expect((await voiceTicket(post({ place }, { authorization: `Bearer ${data.token}` }))).status).toBe(400);
  });

  it("shows a customer their own app calls only: not someone else's, not phone-line calls from their number", async () => {
    const phone = newNumber();
    const { data } = await signIn(phone);
    const other = await signIn(newNumber());
    const call = async (provider: string, ref: string, draft: object) =>
      uow.run(async (repos) => {
        const c = await repos.conversations.start({ channel: 'phone', provider, sessionRef: ref });
        await repos.conversations.update(c.id, { consent: 'given', caller: phone, draft });
        return c.id;
      });
    const mine = await call('app', `${data.customerId}.${randomUUID()}`, { locality: 'Baner', issue: 'not_cooling' });
    await call('app', `${other.data.customerId}.${randomUUID()}`, { locality: 'Kothrud' });
    await call('exotel', `CA${randomUUID()}`, { locality: 'Aundh' });
    const auth = { authorization: `Bearer ${data.token}` };
    const list = (
      await body<{ id: string; noted: Record<string, string> }[]>(
        await myCalls(new Request('http://localhost:3000/api/v1/app/calls', { headers: auth })),
      )
    ).data;
    expect(list.map((c) => c.id)).toEqual([mine]);
    expect(list[0]?.noted).toEqual({ locality: 'Baner', issue: 'not_cooling' });
  });

  it("puts a caller's question to a business through staff, and shows the answer in their app", async () => {
    const phone = newNumber();
    const { data } = await signIn(phone);
    const other = await signIn(newNumber());
    const { conversations, customerApp } = container();
    const [operator] = await db
      .insert(schema.staffUsers)
      .values({ name: 'op', email: `${randomUUID()}@example.test`, role: 'operator' })
      .returning();
    const staff = {
      actor: { type: 'staff' as const, id: operator?.id ?? '', role: 'operator' as const },
      requestId: 'x',
    };
    const ask = async (customerId: string, shop: string) =>
      uow.run(async (repos) => {
        const c = await repos.conversations.start({
          channel: 'phone',
          provider: 'app',
          sessionRef: `${customerId}.${randomUUID()}`,
        });
        await repos.conversations.update(c.id, { consent: 'given', caller: phone });
        return repos.conversations.addShopQuestion({
          conversationId: c.id,
          placeId: `place-${randomUUID()}`,
          shop,
          question: 'Do you deliver rice to Baner today?',
        });
      });
    const q = await ask(data.customerId, 'Public Mart');
    const theirs = await ask(other.data.customerId, 'Other Shop');
    const mine = { actor: { type: 'customer' as const, id: data.customerId }, requestId: 'x' };

    expect((await customerApp.myCalls(mine))[0]?.questions).toEqual([
      {
        id: q.id,
        shop: 'Public Mart',
        question: 'Do you deliver rice to Baner today?',
        status: 'open',
        answer: null,
        rating: null,
      },
    ]);
    expect(await customerApp.myUpdates(mine)).toEqual([]);
    expect((await conversations.shopQuestions(staff, { open: true })).map((x) => x.id)).toEqual(
      expect.arrayContaining([q.id, theirs.id]),
    );

    await expect(
      conversations.answerShopQuestion(staff, q.id, { status: 'answered', answer: '' }, null),
    ).rejects.toThrow('Write what the business said');
    await conversations.answerShopQuestion(
      staff,
      q.id,
      { status: 'answered', answer: 'Yes, free delivery before 7 pm.' },
      randomUUID(),
    );
    await expect(
      conversations.answerShopQuestion(staff, q.id, { status: 'unreachable' }, randomUUID()),
    ).rejects.toThrow('already answered');
    await expect(
      conversations.answerShopQuestion(
        { actor: { type: 'customer', id: data.customerId }, requestId: 'x' },
        theirs.id,
        { status: 'unreachable' },
        null,
      ),
    ).rejects.toThrow();

    const [update] = await customerApp.myUpdates(mine);
    expect(update).toMatchObject({
      id: q.id,
      requestId: null,
      kind: 'good',
      title: 'Public Mart answered',
      detail: 'You asked: Do you deliver rice to Baner today?\nYes, free delivery before 7 pm.',
    });
    expect(
      (await customerApp.myUpdates({ ...mine, actor: { type: 'customer', id: other.data.customerId } })).length,
    ).toBe(0);
    const exported = JSON.stringify(
      (await body<unknown>(await exportMine(post({}, { authorization: `Bearer ${data.token}` })))).data,
    );
    expect(exported).toContain('free delivery before 7 pm');
  });

  it('lets a customer download their data at once, and keeps a record of it', async () => {
    const phone = newNumber();
    const { data } = await signIn(phone);
    const auth = { authorization: `Bearer ${data.token}` };
    const exported = await exportMine(post({}, auth));
    expect(exported.status).toBe(200);
    expect(JSON.stringify((await body<unknown>(exported)).data)).toContain(phone);
    const requests = (
      await body<{ kind: string; state: string }[]>(
        await myPrivacy(new Request('http://localhost:3000/api/v1/app/privacy', { headers: auth })),
      )
    ).data;
    expect(requests).toEqual([expect.objectContaining({ kind: 'access', state: 'COMPLETED' })]);
  });

  it('lets a customer ask for deletion once; staff complete it and the app is signed out', async () => {
    const { data } = await signIn(newNumber());
    const auth = { authorization: `Bearer ${data.token}` };
    const first = (await body<{ id: string; alreadyRequested: boolean }>(await eraseMine(post({}, auth)))).data;
    const again = (await body<{ id: string; alreadyRequested: boolean }>(await eraseMine(post({}, auth)))).data;
    expect(first.alreadyRequested).toBe(false);
    expect(again).toEqual({ id: first.id, alreadyRequested: true });
    const [admin] = await db
      .insert(schema.staffUsers)
      .values({ name: 'admin', email: `${randomUUID()}@example.test`, role: 'admin' })
      .returning();
    await container().privacy.erase(
      { actor: { type: 'staff', id: admin?.id ?? '', role: 'admin' }, requestId: randomUUID() },
      first.id,
      randomUUID(),
    );
    expect((await me(bearer(data.token))).status).toBe(401);
  });

  it('lets a customer allow and withdraw provider contact and messages, and nothing else', async () => {
    const { data } = await signIn(newNumber());
    const put = (purpose: string, granted: boolean) =>
      setConsent(
        new Request('http://localhost:3000/api/v1/app/consents', {
          method: 'PUT',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${data.token}` },
          body: JSON.stringify({ purpose, granted }),
        }),
      );
    const granted = (await body<{ consents: Record<string, string> }>(await put('provider_contact', true))).data;
    expect(granted.consents).toMatchObject({ service_delivery: 'granted', provider_contact: 'granted' });
    const withdrawn = (await body<{ consents: Record<string, string> }>(await put('provider_contact', false))).data;
    expect(withdrawn.consents.provider_contact).toBe('withdrawn');
    expect((await put('service_delivery', false)).status).toBe(400);
  });

  it('shows staff the signed-in customer behind an app call, but never behind a phone call', async () => {
    const phone = newNumber();
    const { data } = await signIn(phone);
    const [staff] = await db
      .insert(schema.staffUsers)
      .values({ name: 'operator', email: `${randomUUID()}@example.test`, role: 'operator' })
      .returning();
    const op = { actor: { type: 'staff' as const, id: staff?.id ?? '', role: 'operator' as const }, requestId: 'x' };
    const start = (provider: string, ref: string) =>
      uow.run(async (repos) => (await repos.conversations.start({ channel: 'phone', provider, sessionRef: ref })).id);
    const app = await start('app', `${data.customerId}.${randomUUID()}`);
    const viaPhone = await start('exotel', `${data.customerId}.${randomUUID()}`);
    const forged = await start('app', `not-a-uuid.${randomUUID()}`);
    const view = await container().conversations.get(op, app);
    expect(view.appCustomer).toEqual({
      id: data.customerId,
      displayName: null,
      verifiedPhone: phone,
      providerContact: false,
    });
    expect((await container().conversations.get(op, viaPhone)).appCustomer).toBeNull();
    expect((await container().conversations.get(op, forged)).appCustomer).toBeNull();
  });

  it('refuses customer privacy actions to staff', async () => {
    const staff = { actor: { type: 'staff' as const, id: randomUUID(), role: 'admin' as const }, requestId: 'x' };
    await expect(container().privacy.exportForCustomer(staff)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(container().privacy.requestErasureByCustomer(staff)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('test numbers use a fixed code and send nothing; other numbers wait for a sender', async () => {
    const appAuth = createAppAuth(uow, {
      pepper: 'test-pepper',
      sender: null,
      testPhones: { numbers: ['+919000000099'], code: '246810' },
    });
    const started = await appAuth.start({ phone: '9000000099' });
    expect(started).not.toHaveProperty('devCode');
    if (!('challengeId' in started)) throw new Error('expected a code challenge');
    const r = await appAuth.verify({
      challengeId: started.challengeId,
      code: '246810',
      acceptNotice: APP_NOTICE_VERSION,
    });
    expect(r.token.length).toBeGreaterThan(20);
    await expect(appAuth.start({ phone: newNumber() })).rejects.toMatchObject({ code: 'UNAVAILABLE' });
  });

  it('with Firebase, other numbers sign in through the app; test numbers still use their code', async () => {
    const proofs = new Map<string, { uid: string; phone: string }>();
    const appAuth = createAppAuth(uow, {
      pepper: 'test-pepper',
      sender: null,
      testPhones: { numbers: ['+919000000099'], code: '246810' },
      firebase: { verify: async (idToken) => proofs.get(idToken) ?? null },
    });
    expect(await appAuth.start({ phone: '9000000099' })).toHaveProperty('challengeId');
    const phone = newNumber();
    expect(await appAuth.start({ phone: phone.slice(3) })).toEqual({ method: 'firebase', phone });

    // Firebase proved the number on the phone; a new number still has to accept the privacy notice.
    const idToken = `firebase-token-${randomUUID()}`;
    proofs.set(idToken, { uid: `uid-${randomUUID()}`, phone });
    await expect(appAuth.signInWithFirebase({ idToken })).rejects.toMatchObject({ code: 'CONSENT_REQUIRED' });
    const first = await appAuth.signInWithFirebase({ idToken, acceptNotice: APP_NOTICE_VERSION });
    expect(first.created).toBe(true);
    expect(await appAuth.authenticate(first.token)).toMatchObject({ actor: { id: first.customerId } });
    const [consent] = await db
      .select()
      .from(schema.consentRecords)
      .where(eq(schema.consentRecords.customerId, first.customerId));
    expect(consent?.evidenceRef).toMatch(/^app-sign-in:firebase:uid-/);

    // Signing in again finds the same account.
    const again = await appAuth.signInWithFirebase({ idToken });
    expect(again).toMatchObject({ customerId: first.customerId, created: false });

    // A token Firebase did not issue, or for a number outside India, is refused.
    await expect(appAuth.signInWithFirebase({ idToken: 'forged-token-000000000000' })).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
    const abroad = `firebase-token-${randomUUID()}`;
    proofs.set(abroad, { uid: 'uid-abroad', phone: '+14155550123' });
    await expect(
      appAuth.signInWithFirebase({ idToken: abroad, acceptNotice: APP_NOTICE_VERSION }),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_REQUEST' });
  });

  it('with WhatsApp, other numbers prove themselves by sending the code to Rugo', async () => {
    const appAuth = createAppAuth(uow, {
      pepper: 'test-pepper',
      sender: null,
      testPhones: { numbers: ['+919000000099'], code: '246810' },
      whatsapp: { number: '919000000001' },
      firebase: { verify: async () => null },
    });
    // Test numbers keep their fixed code; WhatsApp comes before Firebase for everyone else.
    expect(await appAuth.start({ phone: '9000000099' })).toHaveProperty('challengeId');
    const phone = newNumber();
    const started = await appAuth.start({ phone });
    if (!('method' in started) || started.method !== 'whatsapp') throw new Error('expected WhatsApp');
    expect(started.code).toMatch(/^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
    expect(started.link).toBe(
      `https://wa.me/919000000001?text=${encodeURIComponent(`Rugo sign-in code: ${started.code}`)}`,
    );
    const check = (extra: object = {}) =>
      appAuth.checkProof({ challengeId: started.challengeId, code: started.code, ...extra });

    // The app knows its code, so typing a code in, or asking before the message arrives, does not sign in.
    await expect(
      appAuth.verify({ challengeId: started.challengeId, code: '123456', acceptNotice: APP_NOTICE_VERSION }),
    ).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(await check()).toEqual({ status: 'waiting' });

    // The code from another number proves nothing; from the right number it proves the sign-in once.
    const digits = phone.slice(1);
    expect(await appAuth.proveWhatsApp('919811111111', `Rugo sign-in code: ${started.code}`)).toBe('no-match');
    expect(await appAuth.proveWhatsApp(digits, 'hello')).toBe('no-code');
    expect(await appAuth.proveWhatsApp(digits, 'Rugo sign-in code: AAAA-BBBB')).toBe('no-match');
    expect(await check()).toEqual({ status: 'waiting' });
    expect(await appAuth.proveWhatsApp(digits, `rugo sign-in code: ${started.code.toLowerCase()}`)).toBe('proven');
    expect(await appAuth.proveWhatsApp(digits, `Rugo sign-in code: ${started.code}`)).toBe('repeat');

    // A wrong code from the app is refused; then the new number accepts the notice and is signed in, once.
    await expect(appAuth.checkProof({ challengeId: started.challengeId, code: 'AAAA-BBBB' })).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
    await expect(check()).rejects.toMatchObject({ code: 'CONSENT_REQUIRED' });
    const done = await check({ acceptNotice: APP_NOTICE_VERSION });
    if (done.status !== 'signed-in') throw new Error('expected a session');
    expect(done.created).toBe(true);
    expect(await appAuth.authenticate(done.token)).toMatchObject({ actor: { id: done.customerId } });
    await expect(check({ acceptNotice: APP_NOTICE_VERSION })).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });

  it('the WhatsApp webhook accepts only Meta-signed messages, and proves the sender', async () => {
    const hello = (token: string) =>
      whatsappHello(
        new Request(
          `http://localhost:3000/api/v1/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=42`,
        ),
      );
    const ok = await hello('test-only-whatsapp-verify-token');
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe('42');
    expect((await hello('wrong')).status).toBe(403);

    // A WhatsApp sign-in made directly with the deployment's secret (its /auth/start shows codes locally).
    const appAuth = createAppAuth(uow, {
      pepper: `app-sign-in:${process.env.AUTH_SECRET}`,
      sender: null,
      whatsapp: { number: '919000000001' },
    });
    const phone = newNumber();
    const started = await appAuth.start({ phone });
    if (!('method' in started) || started.method !== 'whatsapp') throw new Error('expected WhatsApp');
    const text = { body: `Rugo sign-in code: ${started.code}` };
    const payload = JSON.stringify({
      entry: [{ changes: [{ value: { messages: [{ id: 'wamid.t', from: phone.slice(1), type: 'text', text }] } }] }],
    });
    const hook = (signature: string) =>
      whatsappHook(
        new Request('http://localhost:3000/api/v1/webhooks/whatsapp', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-hub-signature-256': signature },
          body: payload,
        }),
      );
    const check = () => appAuth.checkProof({ challengeId: started.challengeId, code: started.code });
    expect((await hook('sha256=forged')).status).toBe(403);
    expect(await check()).toEqual({ status: 'waiting' });
    const signed = `sha256=${createHmac('sha256', 'test-only-whatsapp-app-secret').update(payload).digest('hex')}`;
    expect((await hook(signed)).status).toBe(200);
    await expect(check()).rejects.toMatchObject({ code: 'CONSENT_REQUIRED' });
  });

  it('offers WhatsApp and Telegram, and Telegram proves only the account’s own, typed number', async () => {
    const appAuth = createAppAuth(uow, {
      pepper: 'test-pepper',
      sender: null,
      whatsapp: { number: '919000000001' },
      telegram: { botName: 'RugoTestBot' },
    });
    const phone = newNumber();
    expect(await appAuth.start({ phone })).toEqual({ method: 'choose', options: ['whatsapp', 'telegram'] });
    expect(await appAuth.start({ phone, method: 'whatsapp' })).toMatchObject({ method: 'whatsapp' });
    const started = await appAuth.start({ phone, method: 'telegram' });
    if (!('method' in started) || started.method !== 'telegram') throw new Error('expected Telegram');
    const startText = `/start ${started.challengeId.replaceAll('-', '')}_${started.code}`;
    expect(started.link).toBe(`https://t.me/RugoTestBot?start=${startText.slice(7)}`);
    expect(started.link.split('start=')[1]?.length).toBeLessThanOrEqual(64);
    const check = (extra: object = {}) =>
      appAuth.checkProof({ challengeId: started.challengeId, code: started.code, ...extra });

    // Opening the bot ties the sign-in to that Telegram account; junk links and plain messages do not.
    expect(await appAuth.openTelegram('555', '/start nonsense')).toBe('invalid');
    expect(await appAuth.openTelegram('555', 'hello')).toBe('not-start');
    expect(await appAuth.openTelegram('555', startText.replace(started.code, 'AAAA-BBBB'))).toBe('invalid');
    expect(await appAuth.openTelegram('555', startText)).toBe('ask-contact');
    expect(await check()).toEqual({ status: 'waiting' });
    // Typing the number instead of tapping the button is pointed back to the button, and proves nothing.
    expect(await appAuth.openTelegram('555', phone.slice(3))).toBe('use-button');
    expect(await appAuth.openTelegram('556', phone.slice(3))).toBe('not-start');
    expect(await check()).toEqual({ status: 'waiting' });

    // Someone else's contact card, or the account's number when it is not the one typed, proves nothing.
    expect(await appAuth.proveTelegram('555', { userId: '777', phone })).toBe('not-own');
    expect(await appAuth.proveTelegram('555', { userId: null, phone })).toBe('not-own');
    expect(await appAuth.proveTelegram('555', { userId: '555', phone: '+919811111111' })).toBe('other-number');
    expect(await appAuth.proveTelegram('666', { userId: '666', phone })).toBe('no-match');
    expect(await check()).toEqual({ status: 'waiting' });
    // Telegram sends numbers without the plus.
    expect(await appAuth.proveTelegram('555', { userId: '555', phone: phone.slice(1) })).toBe('proven');
    expect(await appAuth.proveTelegram('555', { userId: '555', phone })).toBe('repeat');
    expect(await appAuth.openTelegram('555', startText)).toBe('done');

    await expect(check()).rejects.toMatchObject({ code: 'CONSENT_REQUIRED' });
    const done = await check({ acceptNotice: APP_NOTICE_VERSION });
    expect(done).toMatchObject({ status: 'signed-in', created: true });
    await expect(check({ acceptNotice: APP_NOTICE_VERSION })).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    await expect(
      appAuth.verify({ challengeId: started.challengeId, code: '123456', acceptNotice: APP_NOTICE_VERSION }),
    ).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });

  it('the Telegram webhook needs the secret, and answers in the bot', async () => {
    const appAuth = createAppAuth(uow, {
      pepper: `app-sign-in:${process.env.AUTH_SECRET}`,
      sender: null,
      telegram: { botName: 'RugoTestBot' },
    });
    const phone = newNumber();
    const started = await appAuth.start({ phone });
    if (!('method' in started) || started.method !== 'telegram') throw new Error('expected Telegram');
    const sent: { chat_id: string; text: string; reply_markup?: { keyboard?: unknown } }[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
      if (String(url).startsWith('https://api.telegram.org/')) {
        sent.push(JSON.parse(String(init?.body)));
        return new Response('{"ok":true}');
      }
      return realFetch(url, init);
    }) as typeof fetch;
    try {
      const hook = (message: object, secret = 'test-only-telegram-webhook-secret') =>
        telegramHook(
          new Request('http://localhost:3000/api/v1/webhooks/telegram-sign-in', {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': secret },
            body: JSON.stringify({ update_id: 1, message }),
          }),
        );
      const from = { id: 4242, is_bot: false, first_name: 'T' };
      const chat = { id: 4242, type: 'private' };
      const link = `/start ${started.challengeId.replaceAll('-', '')}_${started.code}`;
      expect((await hook({ from, chat, text: link }, 'wrong-secret-wrong-secret-x')).status).toBe(403);
      expect(sent).toHaveLength(0);
      expect((await hook({ from, chat, text: link })).status).toBe(200);
      expect(sent[0]?.reply_markup?.keyboard).toEqual([[{ text: 'Share my phone number', request_contact: true }]]);
      expect((await hook({ from, chat, contact: { phone_number: phone.slice(1), user_id: 4242 } })).status).toBe(200);
      expect(sent[1]?.text).toMatch(/^Thank you, your number is confirmed/);
      await expect(appAuth.checkProof({ challengeId: started.challengeId, code: started.code })).rejects.toMatchObject({
        code: 'CONSENT_REQUIRED',
      });
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it('is not usable by a staff role', async () => {
    const role: StaffRole = 'admin';
    await expect(
      container().customerApp.me({ actor: { type: 'staff', id: randomUUID(), role }, requestId: 'x' }),
    ).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });
});
