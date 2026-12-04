import {
  createControlService,
  createConversationService,
  createCustomerInput,
  createCustomerService,
  createDiscoveryService,
  createFulfilmentService,
  createInsightService,
  createMessagingService,
  createPrivacyService,
  createRequestService,
  type ControlKey,
  type RequestContext,
  type StaffRole,
} from '@rugo/core';
import {
  createScriptedAgent,
  createSimulatedChannel,
  createSimulatedDiscovery,
  createSimulatedMessages,
} from '@rugo/adapters';
import { createDatabase, createUnitOfWork, schema } from '@rugo/db';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { appUrl } from '../support/database';

const { db, pool } = createDatabase(appUrl('rugo_test'), () => undefined);
const uow = createUnitOfWork(db);
const key = () => randomUUID();
const system: RequestContext = { actor: { type: 'system', id: 'test' }, requestId: 'test' };
const ids: Record<string, string> = {};
const as = (role: StaffRole): RequestContext => ({
  actor: { type: 'staff', id: ids[role] ?? '', role },
  requestId: key(),
});
const customers = createCustomerService(uow);
const requests = createRequestService(uow);
const discovery = createDiscoveryService(uow, null, false);
const fulfilment = createFulfilmentService(uow, false);
const controls = createControlService(uow);
const privacy = createPrivacyService(uow);
const insights = createInsightService(uow);
const messages = createMessagingService(uow, createSimulatedMessages(true, 's'), 'http://localhost:3000');
const channel = createSimulatedChannel(true, 's');
const conversations = createConversationService(uow, createScriptedAgent(true));
const evidence = { channel: 'phone', noticeVersion: 'draft-1', evidenceRef: 'call:o' } as const;
const set = (name: ControlKey, enabled: boolean, dailyLimit: number | null = null) =>
  controls.set(as('admin'), name, { enabled, dailyLimit, reasonRef: 'test:1' }, key());
const off = { code: 'UNAVAILABLE' };

beforeAll(async () => {
  for (const role of ['admin', 'supervisor', 'operator', 'reviewer'] as const) {
    const [row] = await db
      .insert(schema.staffUsers)
      .values({ name: role, email: `${key()}@example.test`, role })
      .returning();
    ids[role] = row?.id ?? '';
  }
});
const reset = async () => {
  for (const name of ['provider_contact', 'purchase_approval', 'messaging', 'voice_agent'] as const)
    await set(name, true);
  await set('intake', true, 10_000);
};
afterEach(reset);
afterAll(() => pool.end());

let counter = 0;
async function customer(number = `96000${String(10_000 + (counter += 1))}`) {
  const purposes = ['service_delivery', 'provider_contact', 'messaging'];
  const input = createCustomerInput.parse({
    displayName: 'Zoya Secret',
    city: 'Pune',
    pinCode: '411001',
    contact: { channel: 'phone', value: number },
    consents: purposes.map((purpose) => ({ purpose, status: 'granted', ...evidence })),
  });
  return { id: (await customers.create(as('operator'), input, key())).result.id, number: `+91${number}` };
}
const requestInput = (customerId: string) =>
  ({
    customerId,
    capabilityKey: 'ac_repair.pune',
    channel: 'phone',
    requirements: {
      applianceType: 'split',
      issue: 'noise',
      description: 'Zoya hears rattling',
      locality: 'Wakad',
      pinCode: '411057',
      preferredTime: 'Friday',
    },
  }) as const;
const create = async (customerId: string) =>
  (await requests.create(as('operator'), requestInput(customerId), key())).result;
const versionOf = async (id: string) => (await requests.get(as('operator'), id)).request.version;
async function sourcing(customerId: string) {
  const { id } = await create(customerId);
  await requests.transition(as('operator'), id, { version: await versionOf(id), to: 'READY' }, key());
  await requests.approveExecution(
    as('operator'),
    id,
    { version: await versionOf(id), feePaise: 0, channel: 'phone', evidenceRef: 'call:a' },
    key(),
  );
  await requests.transition(as('operator'), id, { version: await versionOf(id), to: 'SOURCING' }, key());
  return id;
}
const cancel = async (id: string) =>
  requests.transition(
    as('operator'),
    id,
    { version: await versionOf(id), to: 'CANCELLED', reason: 'customer_cancelled' },
    key(),
  );
async function optionsReady() {
  const c = await customer();
  const id = await sourcing(c.id);
  const businessId = (
    await discovery.createBusiness(
      as('operator'),
      {
        name: 'Ops Co',
        category: 'ac_repair',
        city: 'Pune',
        phone: '9333344445',
        sourceKey: 'provider_direct',
        externalRef: key(),
      },
      key(),
    )
  ).result.id;
  await discovery.discover(as('operator'), id, key());
  const attempt = async () =>
    (await discovery.recordAttempt(as('operator'), id, { businessId, outcome: 'reached', purpose: 'enquiry' }, key()))
      .result.id;
  const attemptId = await attempt();
  await fulfilment.addQuote(
    as('operator'),
    id,
    {
      version: await versionOf(id),
      businessId,
      attemptId,
      totalPaise: 50_000,
      taxIncluded: true,
      includes: 'visit',
      availability: 'Friday',
      warranty: 'none',
      cancellationTerms: 'free',
      paymentTiming: 'after_service',
      confirmerRole: 'owner',
      expiresAt: new Date(Date.now() + 3_600_000),
    },
    key(),
  );
  await requests.transition(as('operator'), id, { version: await versionOf(id), to: 'OPTIONS_READY' }, key());
  const quote = (await fulfilment.overview(as('operator'), id)).quotes[0];
  const approve = async () =>
    fulfilment.recordPurchaseApproval(
      as('operator'),
      id,
      {
        version: await versionOf(id),
        quoteId: quote?.id ?? '',
        quoteHash: quote?.hash ?? '',
        channel: 'phone',
        evidenceRef: 'call:b',
      },
      key(),
    );
  return { id, businessId, attempt, approve };
}

describe('switches', () => {
  it('only an administrator can change them, and changes are audited', async () => {
    for (const role of ['supervisor', 'operator', 'reviewer'] as const) {
      expect(() => controls.set(as(role), 'intake', { enabled: false, dailyLimit: 1, reasonRef: 'x' }, key())).toThrow(
        /permission/,
      );
    }
    await set('messaging', false);
    const { rows } = await pool.query(
      `select metadata from audit_events where action = 'control.changed' and object_id = 'messaging' order by seq desc limit 1`,
    );
    expect(rows[0].metadata).toMatchObject({ enabled: false, reasonRef: 'test:1' });
  });
  it('stop new requests', async () => {
    const c = await customer();
    await set('intake', false, 10_000);
    await expect(create(c.id)).rejects.toMatchObject(off);
  });
  it('enforce the daily limit even when requests race', async () => {
    const people = await Promise.all([customer(), customer(), customer(), customer()]);
    const used = await db.$count(schema.serviceRequests);
    await set('intake', true, used + 2);
    const results = await Promise.allSettled(people.map((c) => create(c.id)));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(2);
  });
  it('stop provider contact but never cancellation contact', async () => {
    const s = await optionsReady();
    await s.approve();
    const booking = (await fulfilment.overview(as('operator'), s.id)).booking;
    await db
      .update(schema.bookings)
      .set({ state: 'CANCEL_REQUESTED' })
      .where(eq(schema.bookings.id, booking?.id ?? ''));
    await set('provider_contact', false);
    await expect(s.attempt()).rejects.toMatchObject(off);
    await discovery.recordAttempt(
      as('operator'),
      s.id,
      { businessId: s.businessId, outcome: 'reached', purpose: 'cancel_booking' },
      key(),
    );
  });
  it('stop purchase approval', async () => {
    const s = await optionsReady();
    await set('purchase_approval', false);
    await expect(s.approve()).rejects.toMatchObject(off);
  });
  it('stop messages, including ones already queued', async () => {
    const c = await customer();
    const r = await create(c.id);
    const queue = () => messages.queue(as('operator'), r.id, { template: 'contact_verify', channel: 'sms' }, key());
    const { id } = (await queue()).result;
    await set('messaging', false);
    await expect(queue()).rejects.toThrow(/switched off/);
    await messages.dispatch(system, id);
    const [row] = await db.select().from(schema.messages).where(eq(schema.messages.id, id));
    expect(row).toMatchObject({ state: 'SUPPRESSED', reason: 'switched_off' });
  });
  it('send callers to a person, even mid-call', async () => {
    const sessionRef = key();
    const send = (event: object) => {
      const body = JSON.stringify({ eventId: key(), sessionRef, ...event });
      return conversations.handleEvent(system, channel, body, channel.sign(body));
    };
    await send({ type: 'started', channel: 'phone', from: '+919600000001' });
    await set('voice_agent', false);
    expect((await send({ type: 'text', from: '+919600000001', text: 'yes' })).then).toBe('transfer');
    const other = JSON.stringify({
      type: 'started',
      eventId: key(),
      sessionRef: key(),
      channel: 'phone',
      from: '+919600000002',
    });
    expect((await conversations.handleEvent(system, channel, other, channel.sign(other))).then).toBe('transfer');
  });
  it('count a missing switch as off', async () => {
    await db.delete(schema.platformControls).where(eq(schema.platformControls.key, 'purchase_approval'));
    const s = await optionsReady();
    await expect(s.approve()).rejects.toMatchObject(off);
    await db.insert(schema.platformControls).values({ key: 'purchase_approval', enabled: true });
  });
});

describe('privacy requests', () => {
  const open = async (customerId: string, kind: 'access' | 'correction' | 'erasure') =>
    (await privacy.open(as('operator'), customerId, { kind, identityEvidenceRef: 'call:id' }, key())).result.id;

  it('operators open them; only supervisors handle them', async () => {
    const c = await customer();
    const id = await open(c.id, 'access');
    await expect(privacy.export(as('operator'), id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(() => privacy.erase(as('operator'), id, key())).toThrow(/permission/);
    expect(() => privacy.open(as('reviewer'), c.id, { kind: 'access', identityEvidenceRef: 'x' }, key())).toThrow(
      /permission/,
    );
  });
  it('export only this customer, and only for an access request', async () => {
    const c = await customer();
    const other = await customer();
    await create(c.id);
    await create(other.id);
    const data = JSON.stringify(await privacy.export(as('supervisor'), await open(c.id, 'access')));
    expect(data).toContain(c.number);
    expect(data).toContain('Zoya hears rattling');
    expect(data).not.toContain(other.id);
    expect(data).not.toContain(other.number);
    await expect(privacy.export(as('supervisor'), await open(c.id, 'correction'))).rejects.toMatchObject({
      code: 'INVALID_TRANSITION',
    });
  });
  it('correct the profile', async () => {
    const c = await customer();
    await privacy.correct(
      as('supervisor'),
      await open(c.id, 'correction'),
      { displayName: 'Zoya Fixed', preferredLanguage: 'mr', city: null, pinCode: null },
      key(),
    );
    expect(await customers.get(as('operator'), c.id)).toMatchObject({
      displayName: 'Zoya Fixed',
      preferredLanguage: 'mr',
      city: null,
    });
  });
  it('refuse to erase while work is open', async () => {
    const c = await customer();
    const requestId = (await create(c.id)).id;
    const id = await open(c.id, 'erasure');
    await expect(privacy.erase(as('supervisor'), id, key())).rejects.toMatchObject({ code: 'NOT_PERMITTED_BY_POLICY' });
    await cancel(requestId);
    const opened = await fulfilment.openCase(
      as('operator'),
      requestId,
      { category: 'other', description: 'Zoya case' },
      key(),
    );
    await expect(privacy.erase(as('supervisor'), id, key())).rejects.toMatchObject({ code: 'NOT_PERMITTED_BY_POLICY' });
    await fulfilment.resolveCase(as('supervisor'), opened.result.id, { resolution: 'Zoya resolved' }, key());
    await privacy.erase(as('supervisor'), id, key());
  });
  it('erase every trace of personal data everywhere, and leave others alone', async () => {
    const number = '9699912345';
    const c = await customer(number);
    const other = await customer();
    const otherRequest = await create(other.id);
    const requestId = (await create(c.id)).id;
    await db
      .update(schema.customerContacts)
      .set({ verifiedAt: new Date() })
      .where(eq(schema.customerContacts.customerId, c.id));
    const sessionRef = key();
    for (const event of [
      { type: 'started', channel: 'phone', from: c.number },
      { type: 'text', from: c.number, text: 'yes' },
      { type: 'text', from: c.number, text: 'Zoya Secret speaking' },
    ]) {
      const body = JSON.stringify({ eventId: key(), sessionRef, ...event });
      await conversations.handleEvent(system, channel, body, channel.sign(body));
    }
    await requests.addNote(as('operator'), requestId, { body: 'Zoya prefers mornings' }, key());
    const { token } = await requests.createStatusLink(as('operator'), requestId);
    await messages.queue(as('operator'), requestId, { template: 'request_status', channel: 'sms' }, key());
    const opened = await fulfilment.openCase(
      as('operator'),
      requestId,
      { category: 'other', description: 'Zoya case' },
      key(),
    );
    await fulfilment.resolveCase(as('supervisor'), opened.result.id, { resolution: 'Zoya resolved' }, key());
    await cancel(requestId);
    await privacy.erase(as('supervisor'), await open(c.id, 'erasure'), key());

    const { rows: tables } = await pool.query(`select tablename from pg_tables where schemaname = 'public'`);
    for (const { tablename } of tables as { tablename: string }[]) {
      const { rows } = await pool.query(`select string_agg(x::text, ' ') dump from "${tablename}" x`);
      expect(String(rows[0].dump), tablename).not.toContain(number);
    }
    const jobs = await pool.query('select string_agg(x::text, $1) dump from pgboss.job x', [' ']);
    expect(String(jobs.rows[0].dump)).not.toContain(number);
    expect((await requests.get(as('operator'), requestId)).request.requirements.description).toBe('[erased]');
    expect((await requests.get(as('operator'), requestId)).notes).toEqual([]);
    expect(await requests.statusByToken(token)).toBeNull();
    const [talk] = await db.select().from(schema.conversations).where(eq(schema.conversations.sessionRef, sessionRef));
    expect(talk).toMatchObject({ caller: null, draft: {}, state: 'ENDED' });
    expect(await db.$count(schema.conversationTurns, eq(schema.conversationTurns.conversationId, talk?.id ?? ''))).toBe(
      0,
    );
    expect((await customers.listConsents(as('operator'), c.id)).current).toMatchObject({
      service_delivery: 'withdrawn',
      messaging: 'withdrawn',
    });
    expect((await customers.lookup(as('operator'), number)).ids).toEqual([]);
    expect((await requests.get(as('operator'), otherRequest.id)).request.requirements.description).toBe(
      'Zoya hears rattling',
    );
  });
  it('block new work and new consent after erasure', async () => {
    const c = await customer();
    await privacy.erase(as('supervisor'), await open(c.id, 'erasure'), key());
    await expect(create(c.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      customers.recordConsent(as('operator'), c.id, { purpose: 'messaging', status: 'granted', ...evidence }, key()),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(open(c.id, 'access')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
  it('reject with a reason, once', async () => {
    const c = await customer();
    const id = await open(c.id, 'erasure');
    await privacy.reject(as('supervisor'), id, { reason: 'identity_not_verified' }, key());
    await expect(privacy.erase(as('supervisor'), id, key())).rejects.toMatchObject({ code: 'INVALID_TRANSITION' });
  });
});

describe('metrics and health', () => {
  it('count real requests and leave simulated ones out', async () => {
    const before = await insights.metrics(as('supervisor'), 30);
    const c = await customer();
    const real = await sourcing(c.id);
    await insights.recordCost(
      as('operator'),
      real,
      { kind: 'human_time', amountPaise: 1_500, minutes: 12, evidenceRef: 'log:1' },
      key(),
    );
    const fake = await sourcing((await customer()).id);
    const simulated = createDiscoveryService(uow, createSimulatedDiscovery(true), true);
    await simulated.discover(as('operator'), fake, key());
    const business =
      (await requests.get(as('operator'), fake)).candidates.find((x) => x.business.simulated)?.business.id ?? '';
    await simulated.recordAttempt(
      as('operator'),
      fake,
      { businessId: business, outcome: 'reached', purpose: 'enquiry' },
      key(),
    );
    const after = await insights.metrics(as('supervisor'), 30);
    expect(after.created - before.created).toBe(1);
    expect(after.simulated - before.simulated).toBe(1);
    expect(after.accepted - before.accepted).toBe(1);
    expect(after.costPaise - before.costPaise).toBe(1_500);
    expect(after.operatorMinutes - before.operatorMinutes).toBe(12);
    await expect(insights.metrics(as('operator'), 30)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
  it('raise and clear alerts', async () => {
    await db.delete(schema.workerHeartbeats);
    const keys = async () => (await insights.health(as('operator'))).alerts.map((a) => a.key);
    expect(await keys()).toContain('worker');
    await insights.heartbeat('worker');
    expect(await keys()).not.toContain('worker');
    const c = await customer();
    const r = await create(c.id);
    const opened = await fulfilment.openCase(
      as('operator'),
      r.id,
      { category: 'safety', description: 'sparks' },
      key(),
    );
    expect(await keys()).toContain('safety');
    await fulfilment.resolveCase(as('supervisor'), opened.result.id, { resolution: 'made safe' }, key());
    expect(await keys()).not.toContain('safety');
  });
  it('counts questions to businesses waiting for a call, and those late', async () => {
    const signals = async () => (await insights.health(as('operator'))).signals;
    const before = await signals();
    const q = await uow.run(async (repos) => {
      const c = await repos.conversations.start({ channel: 'phone', provider: 'app', sessionRef: `x.${randomUUID()}` });
      await repos.conversations.update(c.id, { consent: 'given' });
      return repos.conversations.addShopQuestion({
        conversationId: c.id,
        placeId: 'place-1',
        shop: 'Hotel Test',
        question: 'Rate for tonight under 1500?',
      });
    });
    expect((await signals()).questionsOpen - before.questionsOpen).toBe(1);
    await db
      .update(schema.shopQuestions)
      .set({ createdAt: new Date(Date.now() - 31 * 60_000) })
      .where(eq(schema.shopQuestions.id, q.id));
    expect((await signals()).questionsLate - before.questionsLate).toBe(1);
    await db.delete(schema.shopQuestions).where(eq(schema.shopQuestions.id, q.id));
  });
});
