import { schema } from '@rugo/db';
import { hashPassword } from 'better-auth/crypto';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { StaffRole } from '@rugo/core';
import { GET as getCustomer } from '../../apps/web/src/app/api/v1/customers/[id]/route';
import { GET as getConsents, POST as postConsent } from '../../apps/web/src/app/api/v1/customers/[id]/consents/route';
import { POST as createCustomer } from '../../apps/web/src/app/api/v1/customers/route';
import { POST as createRequest, GET as listRequests } from '../../apps/web/src/app/api/v1/service-requests/route';
import { GET as getRequest } from '../../apps/web/src/app/api/v1/service-requests/[id]/route';
import { POST as transition } from '../../apps/web/src/app/api/v1/service-requests/[id]/transitions/route';
import { POST as customerApproval } from '../../apps/web/src/app/api/v1/customer/purchase-approval/route';
import { POST as addQuote } from '../../apps/web/src/app/api/v1/service-requests/[id]/quotes/route';
import { POST as booking } from '../../apps/web/src/app/api/v1/service-requests/[id]/booking/route';
import { POST as closeout } from '../../apps/web/src/app/api/v1/service-requests/[id]/closeout/route';
import { POST as events } from '../../apps/web/src/app/api/v1/webhooks/simulated/events/route';
import { POST as receipts } from '../../apps/web/src/app/api/v1/webhooks/simulated/receipts/route';
import { POST as verifyContact } from '../../apps/web/src/app/api/v1/customer/contact-verification/route';
import { GET as conversations } from '../../apps/web/src/app/api/v1/conversations/route';
import { PUT as setControl } from '../../apps/web/src/app/api/v1/controls/[key]/route';
import { POST as exportData } from '../../apps/web/src/app/api/v1/privacy-requests/[id]/export/route';
import { POST as erase } from '../../apps/web/src/app/api/v1/privacy-requests/[id]/erase/route';
import { GET as metrics } from '../../apps/web/src/app/api/v1/operations/metrics/route';
import { GET as health } from '../../apps/web/src/app/api/v1/health/route';
import { container } from '../../apps/web/src/server/container';
import { totp } from '../support/totp';

const ORIGIN = 'http://localhost:3000';
const PASSWORD = 'integration-password-1';
const { db, pool, auth } = container();

async function createStaff(role: StaffRole): Promise<{ id: string; email: string }> {
  const id = randomUUID();
  const email = `${id}@example.test`;
  await db.insert(schema.staffUsers).values({ id, email, role, name: 'Test Staff' });
  await db.insert(schema.staffAccounts).values({
    userId: id,
    accountId: id,
    providerId: 'credential',
    password: await hashPassword(PASSWORD),
  });
  return { id, email };
}

const cookiesOf = (response: Response) =>
  response.headers
    .getSetCookie()
    .filter((c) => !/max-age=0/i.test(c))
    .map((c) => c.split(';')[0])
    .join('; ');

const authCall = (path: string, body: unknown, cookie = '') =>
  auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: ORIGIN, cookie },
      body: JSON.stringify(body),
    }),
  );

const signIn = (email: string) => authCall('/sign-in/email', { email, password: PASSWORD });

async function enrol(email: string): Promise<{ cookie: string; secret: string }> {
  const cookie = cookiesOf(await signIn(email));
  const enabled = (await (await authCall('/two-factor/enable', { password: PASSWORD }, cookie)).json()) as {
    totpURI: string;
  };
  const secret = new URL(enabled.totpURI).searchParams.get('secret') ?? '';
  const verified = await authCall('/two-factor/verify-totp', { code: totp(secret) }, cookie);
  expect(verified.status).toBe(200);
  return { cookie: cookiesOf(verified), secret };
}

interface CallOptions {
  cookie?: string | undefined;
  method?: string;
  body?: unknown;
  key?: string | null;
  headers?: Record<string, string>;
}
const call = ({ cookie, method = 'GET', body, key = randomUUID(), headers = {} }: CallOptions) =>
  new Request(`${ORIGIN}/api/v1/test`, {
    method,
    headers: {
      origin: ORIGIN,
      ...(cookie ? { cookie } : {}),
      ...(key ? { 'idempotency-key': key } : {}),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...headers,
    },
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  });
const at = (id: string) => ({ params: Promise.resolve({ id }) });
const code = async (r: Response) => ((await r.json()) as { error: { code: string } }).error.code;

const consent = {
  purpose: 'service_delivery',
  status: 'granted',
  channel: 'phone',
  noticeVersion: 'draft-1',
  evidenceRef: 'call:t1',
};
const customer = { displayName: 'Asha Test', contact: { channel: 'phone', value: '98765 43210' }, consents: [consent] };
const post = (cookie?: string, body: unknown = customer, key?: string | null, headers?: Record<string, string>) =>
  createCustomer(
    call({ cookie, method: 'POST', body, ...(key === undefined ? {} : { key }), ...(headers ? { headers } : {}) }),
  );

let operator: string;
let reviewer: string;
let customerId: string;

beforeAll(async () => {
  operator = (await enrol((await createStaff('operator')).email)).cookie;
  reviewer = (await enrol((await createStaff('reviewer')).email)).cookie;
  customerId = ((await (await post(operator)).json()) as { data: { id: string } }).data.id;
});
afterAll(() => pool.end());

describe('authentication', () => {
  it('rejects anonymous and forged sessions on every endpoint', async () => {
    for (const cookie of [undefined, 'better-auth.session_token=forged.forged']) {
      expect((await post(cookie)).status).toBe(401);
      expect((await getCustomer(call({ cookie }), at(customerId))).status).toBe(401);
      expect((await getConsents(call({ cookie }), at(customerId))).status).toBe(401);
      expect((await postConsent(call({ cookie, method: 'POST', body: consent }), at(customerId))).status).toBe(401);
    }
  });
  it('blocks public sign-up', async () => {
    const r = await authCall('/sign-up/email', {
      email: 'x@example.test',
      password: PASSWORD,
      name: 'X',
      role: 'admin',
    });
    expect(await r.json()).toMatchObject({ code: 'EMAIL_PASSWORD_SIGN_UP_DISABLED' });
  });
  it('blocks staff without MFA', async () => {
    const cookie = cookiesOf(await signIn((await createStaff('admin')).email));
    const r = await post(cookie);
    expect(r.status).toBe(403);
    expect(await code(r)).toBe('MFA_REQUIRED');
  });
  it('needs a valid code after the password once enrolled', async () => {
    const { email } = await createStaff('operator');
    const { secret } = await enrol(email);
    const first = await signIn(email);
    expect(await first.json()).toMatchObject({ twoFactorRedirect: true });
    const pending = cookiesOf(first);
    expect((await post(pending)).status).toBe(401);
    const wrong = totp(secret) === '000000' ? '111111' : '000000';
    expect((await authCall('/two-factor/verify-totp', { code: wrong }, pending)).ok).toBe(false);
    const good = await authCall('/two-factor/verify-totp', { code: totp(secret) }, pending);
    expect((await post(cookiesOf(good))).status).toBe(201);
  });
  it('locks out disabled staff, including live sessions', async () => {
    const { id, email } = await createStaff('operator');
    const { cookie } = await enrol(email);
    await db.update(schema.staffUsers).set({ disabledAt: new Date() }).where(eq(schema.staffUsers.id, id));
    expect((await post(cookie)).status).toBe(401);
    const before = await db.$count(schema.staffSessions, eq(schema.staffSessions.userId, id));
    expect((await signIn(email)).ok).toBe(false);
    expect(await db.$count(schema.staffSessions, eq(schema.staffSessions.userId, id))).toBe(before);
  });
});

describe('authorization', () => {
  it('lets a reviewer read but not write', async () => {
    expect((await getCustomer(call({ cookie: reviewer }), at(customerId))).status).toBe(200);
    expect((await post(reviewer)).status).toBe(403);
    expect((await postConsent(call({ cookie: reviewer, method: 'POST', body: consent }), at(customerId))).status).toBe(
      403,
    );
  });
  it('does not let staff raise their own role', async () => {
    const { id, email } = await createStaff('reviewer');
    const { cookie } = await enrol(email);
    await authCall('/update-user', { name: 'New', role: 'admin' }, cookie);
    const [row] = await db.select().from(schema.staffUsers).where(eq(schema.staffUsers.id, id));
    expect(row?.role).toBe('reviewer');
    expect((await post(cookie)).status).toBe(403);
  });
  it('rejects cross-origin and origin-less writes', async () => {
    expect((await post(operator, customer, undefined, { origin: 'https://evil.test' })).status).toBe(403);
    const bare = call({ cookie: operator, method: 'POST', body: customer });
    bare.headers.delete('origin');
    expect((await createCustomer(bare)).status).toBe(403);
  });
});

describe('customers and consent', () => {
  it('stores an unverified, normalised contact and audits the read', async () => {
    const r = await getCustomer(call({ cookie: operator }), at(customerId));
    const { data } = (await r.json()) as { data: { contacts: unknown[] } };
    expect(data.contacts).toMatchObject([{ normalized: '+919876543210', verifiedAt: null }]);
    const views = await pool.query(`select 1 from audit_events where object_id = $1 and action = 'customer.viewed'`, [
      customerId,
    ]);
    expect(views.rowCount).toBeGreaterThan(0);
  });
  it('refuses to store a profile without consent', async () => {
    const before = await db.$count(schema.customers);
    const r = await post(operator, { ...customer, consents: [{ ...consent, purpose: 'messaging' }] });
    expect(r.status).toBe(422);
    expect(await db.$count(schema.customers)).toBe(before);
  });
  it('replays an idempotent create and rejects key reuse', async () => {
    const key = randomUUID();
    const first = await post(operator, customer, key);
    const second = await post(operator, customer, key);
    expect(second.headers.get('idempotent-replayed')).toBe('true');
    expect(await second.json()).toEqual(await first.json());
    const reused = await post(operator, { ...customer, city: 'Pune' }, key);
    expect(reused.status).toBe(409);
    expect(await code(await post(operator, customer, null))).toBe('IDEMPOTENCY_KEY_REQUIRED');
  });
  it('records withdrawal as a new event', async () => {
    const r = await postConsent(
      call({ cookie: operator, method: 'POST', body: { ...consent, status: 'withdrawn' } }),
      at(customerId),
    );
    expect(r.status).toBe(201);
    const list = (await (await getConsents(call({ cookie: operator }), at(customerId))).json()) as {
      data: { current: Record<string, string>; events: unknown[] };
    };
    expect(list.data.current).toEqual({ service_delivery: 'withdrawn' });
    expect(list.data.events).toHaveLength(2);
  });
  it('keeps personal data out of audit, outbox and idempotency records', async () => {
    for (const table of ['audit_events', 'outbox', 'idempotency_keys', 'consent_records']) {
      const { rows } = await pool.query(`select string_agg(x::text, ' ') as dump from ${table} x`);
      expect(String(rows[0].dump)).not.toMatch(/Asha|9876543210/);
    }
  });
});

describe('input handling', () => {
  it.each([
    ['malformed JSON', '{', 400],
    ['unknown field', { ...customer, status: 'erased' }, 400],
    ['bad phone', { ...customer, contact: { channel: 'phone', value: '123' } }, 400],
    ['oversized body', JSON.stringify({ a: 'x'.repeat(70_000) }), 413],
  ])('%s', async (_name, body, status) => expect((await post(operator, body)).status).toBe(status));

  it('requires JSON', async () =>
    expect((await post(operator, 'a=b', undefined, { 'content-type': 'text/plain' })).status).toBe(415));
  it('returns 400 for a bad id and 404 for a missing one', async () => {
    expect((await getCustomer(call({ cookie: operator }), at("1' or 1=1"))).status).toBe(400);
    expect((await getCustomer(call({ cookie: operator }), at(randomUUID()))).status).toBe(404);
  });
  it('reports health', async () => expect(await (await health()).json()).toEqual({ data: { status: 'ok' } }));
});

describe('service request endpoints', () => {
  const body = () => ({
    customerId,
    capabilityKey: 'ac_repair.pune',
    channel: 'phone',
    requirements: {
      applianceType: 'split',
      issue: 'noise',
      description: 'rattles',
      locality: 'Baner',
      pinCode: '411045',
      preferredTime: 'Friday',
    },
  });
  it('require sign-in', async () => {
    expect((await createRequest(call({ method: 'POST', body: body() }))).status).toBe(401);
    expect((await listRequests(call({}))).status).toBe(401);
    expect((await getRequest(call({}), at(randomUUID()))).status).toBe(401);
    expect((await transition(call({ method: 'POST', body: {} }), at(randomUUID()))).status).toBe(401);
  });
  it('refuse a request after consent was withdrawn', async () => {
    const r = await createRequest(call({ cookie: operator, method: 'POST', body: body() }));
    expect(r.status).toBe(422);
    expect(await code(r)).toBe('CONSENT_REQUIRED');
  });
  it('create, list and reject invalid transitions', async () => {
    await postConsent(call({ cookie: operator, method: 'POST', body: consent }), at(customerId));
    const r = await createRequest(call({ cookie: operator, method: 'POST', body: body() }));
    expect(r.status).toBe(201);
    const { data } = (await r.json()) as { data: { id: string; version: number } };
    expect((await listRequests(call({ cookie: reviewer }))).status).toBe(200);
    const skip = await transition(
      call({ cookie: operator, method: 'POST', body: { version: data.version, to: 'SOURCING' } }),
      at(data.id),
    );
    expect(await code(skip)).toBe('INVALID_TRANSITION');
    const forged = await transition(
      call({ cookie: operator, method: 'POST', body: { version: data.version, to: 'COMPLETED' } }),
      at(data.id),
    );
    expect(forged.status).toBe(400);
  });
});

describe('fulfilment endpoints', () => {
  it('require sign-in', async () => {
    for (const handler of [addQuote, booking, closeout]) {
      expect((await handler(call({ method: 'POST', body: {} }), at(randomUUID()))).status).toBe(401);
    }
  });
  it('validate the customer approval and reject unknown links and other origins', async () => {
    const body = {
      token: 'x'.repeat(43),
      quoteId: randomUUID(),
      quoteHash: '0'.repeat(64),
      phoneLast4: '1234',
      confirmed: true,
    };
    expect((await customerApproval(call({ method: 'POST', body }))).status).toBe(404);
    expect((await customerApproval(call({ method: 'POST', body: { ...body, confirmed: false } }))).status).toBe(400);
    expect(
      (await customerApproval(call({ method: 'POST', body, headers: { origin: 'https://evil.test' } }))).status,
    ).toBe(403);
  });
});

describe('channel endpoints', () => {
  const hook = (body: string, signature?: string) =>
    new Request(`${ORIGIN}/api/v1/webhooks`, {
      method: 'POST',
      body,
      headers: signature ? { 'x-rugo-signature': signature } : {},
    });
  it('reject unsigned and forged webhooks', async () => {
    for (const handler of [events, receipts]) {
      expect((await handler(hook('{}'))).status).toBe(401);
      expect((await handler(hook('{}', 'forged'))).status).toBe(401);
    }
  });
  it('accept a signed event and limit body size', async () => {
    const body = JSON.stringify({
      type: 'started',
      eventId: randomUUID(),
      sessionRef: randomUUID(),
      channel: 'phone',
      from: '+919555522222',
    });
    const signature = container().simulated?.channel.sign(body);
    const r = await events(hook(body, signature));
    expect(((await r.json()) as { data: { say: string } }).data.say).toMatch(/AI assistant/);
    expect((await events(hook('x'.repeat(70_000), 'x'))).status).toBe(413);
  });
  it('require sign-in to read conversations', async () => expect((await conversations(call({}))).status).toBe(401));
  it('reject unknown verification links', async () =>
    expect((await verifyContact(call({ method: 'POST', body: { token: 'x'.repeat(43) } }))).status).toBe(404));
});

describe('operations endpoints', () => {
  it('require sign-in and the right role', async () => {
    const control = (cookie?: string) =>
      setControl(call({ cookie, method: 'PUT', body: { enabled: false, dailyLimit: null, reasonRef: 'x:1' } }), {
        params: Promise.resolve({ key: 'intake' }),
      });
    expect((await control()).status).toBe(401);
    expect((await control(operator)).status).toBe(403);
    for (const handler of [exportData, erase]) {
      expect((await handler(call({ method: 'POST' }), at(randomUUID()))).status).toBe(401);
      expect((await handler(call({ cookie: operator, method: 'POST' }), at(randomUUID()))).status).toBe(403);
    }
    expect((await metrics(call({ cookie: operator }))).status).toBe(403);
  });
  it('audit failed sign-ins without the email tried', async () => {
    const before = await pool.query(`select count(*)::int n from audit_events where action = 'staff.sign_in_failed'`);
    await authCall('/sign-in/email', { email: 'nobody-here@example.test', password: 'wrong-password-123' });
    const after = await pool.query(`select count(*)::int n from audit_events where action = 'staff.sign_in_failed'`);
    expect(after.rows[0].n).toBe(before.rows[0].n + 1);
    const dump = await pool.query(`select string_agg(x::text, ' ') d from audit_events x`);
    expect(dump.rows[0].d).not.toContain('nobody-here');
  });
});
