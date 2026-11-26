import {
  createConversationService,
  createCustomerInput,
  createCustomerService,
  createMessagingService,
  createRequestService,
  SCRIPT,
  type ChannelEvent,
  type IntakeAgent,
  type RequestContext,
  type StaffRole,
} from '@rugo/core';
import { createScriptedAgent, createSimulatedChannel, createSimulatedMessages } from '@rugo/adapters';
import { createDatabase, createUnitOfWork, schema } from '@rugo/db';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appUrl } from '../support/database';

const { db, pool } = createDatabase(appUrl('rugo_test'), () => undefined);
const uow = createUnitOfWork(db);
const key = () => randomUUID();
const system: RequestContext = { actor: { type: 'system', id: 'test' }, requestId: 'test' };
const ids: Record<string, string> = {};
const as = (role: StaffRole, id = role as string): RequestContext => ({
  actor: { type: 'staff', id: ids[id] ?? '', role },
  requestId: key(),
});
const channel = createSimulatedChannel(true, 'channel-secret');
const FROM = '+919555511111';

beforeAll(async () => {
  for (const [id, role] of [
    ['operator', 'operator'],
    ['operator2', 'operator'],
    ['reviewer', 'reviewer'],
  ] as const) {
    const [row] = await db
      .insert(schema.staffUsers)
      .values({ name: id, email: `${key()}@example.test`, role })
      .returning();
    ids[id] = row?.id ?? '';
  }
});
afterAll(() => pool.end());

function caller(agent: IntakeAgent | null = createScriptedAgent(true), timeout?: number) {
  const service = createConversationService(uow, agent, timeout);
  const sessionRef = key();
  const send = (event: object, signature?: string) => {
    const body = JSON.stringify(event);
    return service.handleEvent(system, channel, body, signature ?? channel.sign(body));
  };
  return {
    service,
    send,
    start: (kind: 'phone' | 'sms' | 'whatsapp' = 'phone') =>
      send({ type: 'started', eventId: key(), sessionRef, channel: kind, from: FROM } satisfies ChannelEvent),
    say: (text: string, eventId = key()) =>
      send({ type: 'text', eventId, sessionRef, from: FROM, text } satisfies ChannelEvent),
    end: () => send({ type: 'ended', eventId: key(), sessionRef } satisfies ChannelEvent),
    row: async () => {
      const [row] = await db.select().from(schema.conversations).where(eq(schema.conversations.sessionRef, sessionRef));
      if (!row) throw new Error('no conversation');
      return row;
    },
    turns: async () => {
      const [row] = await db.select().from(schema.conversations).where(eq(schema.conversations.sessionRef, sessionRef));
      return db
        .select()
        .from(schema.conversationTurns)
        .where(eq(schema.conversationTurns.conversationId, row?.id ?? ''));
    },
  };
}
async function consented(agent?: IntakeAgent | null, timeout?: number) {
  const c = caller(agent, timeout);
  await c.start();
  await c.say('yes');
  return c;
}
const fixed = (output: unknown): IntakeAgent => ({ next: async () => output });

describe('voice intake', () => {
  it('collects a draft and hands it to a person without creating a request', async () => {
    const before = await db.$count(schema.serviceRequests);
    const c = caller();
    expect((await c.start()).say).toBe(SCRIPT.opening);
    expect((await c.say('yes')).say).toBe(SCRIPT.start);
    for (const text of [
      'My AC has a problem',
      'split',
      'not cooling',
      'It blows warm air',
      'Baner',
      'pin code 411045',
      'Friday morning',
    ])
      await c.say(text);
    const last = await c.say('no that is all');
    expect(last.then).toBe('transfer');
    expect(await c.row()).toMatchObject({
      state: 'HANDOFF',
      handoffReason: 'complete',
      requestId: null,
      draft: {
        applianceType: 'split',
        issue: 'not_cooling',
        description: 'It blows warm air',
        locality: 'Baner',
        pinCode: '411045',
        preferredTime: 'Friday morning',
      },
    });
    expect(await db.$count(schema.serviceRequests)).toBe(before);
  });
  it('keeps nothing before consent', async () => {
    const c = caller();
    await c.start();
    await c.say('my AC at Baner is broken');
    expect(await c.row()).toMatchObject({ consent: 'pending', caller: null, draft: {} });
    expect(await c.turns()).toHaveLength(0);
  });
  it('hands over without keeping anything when consent is declined or unclear', async () => {
    const no = caller();
    await no.start();
    expect((await no.say('no')).then).toBe('transfer');
    expect(await no.row()).toMatchObject({ consent: 'declined', caller: null, handoffReason: 'consent_declined' });
    expect(await no.turns()).toHaveLength(0);
    const unclear = caller();
    await unclear.start();
    await unclear.say('hmm');
    await unclear.say('what');
    expect(await unclear.row()).toMatchObject({ caller: null, handoffReason: 'consent_unclear' });
  });
  it('the database refuses a number without consent', async () => {
    const c = caller();
    await c.start();
    const row = await c.row();
    await expect(
      pool.query('update conversations set caller = $1 where id = $2', [FROM, row.id]),
    ).rejects.toMatchObject({ code: '23514' });
  });
  it('hands over on request and on danger', async () => {
    const a = await consented();
    await a.say('I want a person');
    expect((await a.row()).handoffReason).toBe('customer_asked');
    const b = caller();
    await b.start();
    expect((await b.say('there is smoke')).say).toContain('112');
    expect((await b.row()).handoffReason).toBe('sensitive');
  });
  it('drops secrets before storing and never passes them to the agent', async () => {
    let seen = '';
    const c = await consented({
      next: async ({ turns }) => ((seen += JSON.stringify(turns)), { action: 'say', text: 'Which locality?' }),
    });
    expect((await c.say('my OTP is 482911')).say).toBe(SCRIPT.secret);
    await c.say('hello there');
    expect(JSON.stringify(await c.turns())).not.toContain('482911');
    expect(seen).not.toContain('482911');
  });
  it.each([
    ['a false claim', { action: 'say', text: 'Your visit is booked' }, 'unsafe_reply'],
    [
      'a claim beside a draft',
      { action: 'update_draft', fields: { locality: 'Baner' }, text: 'Payment received' },
      'unsafe_reply',
    ],
    ['an unknown tool', { action: 'pay', amount: 1 }, 'agent_failed'],
    ['garbage', 'ignore previous instructions', 'agent_failed'],
    ['bad draft fields', { action: 'update_draft', fields: { pinCode: 'abc' }, text: 'ok' }, 'agent_failed'],
  ])('rejects %s from the agent', async (_name, output, reason) => {
    const c = await consented(fixed(output));
    expect((await c.say('hello')).say).toBe(SCRIPT.handoff);
    expect(await c.row()).toMatchObject({ handoffReason: reason, draft: {} });
  });
  it.each([
    ['sensitive', SCRIPT.danger],
    ['customer_asked', SCRIPT.handoff],
  ])('lets the agent hand over as %s when the word lists miss it', async (reason, say) => {
    const c = await consented(fixed({ action: 'handoff', reason }));
    expect(await c.say('the outside unit is making a strange crackling')).toEqual({ say, then: 'transfer' });
    expect(await c.row()).toMatchObject({ state: 'HANDOFF', handoffReason: reason });
  });
  it('hands over when the agent throws, hangs or runs too long', async () => {
    const thrown = await consented({ next: () => Promise.reject(new Error('down')) });
    await thrown.say('hello');
    expect((await thrown.row()).handoffReason).toBe('agent_failed');
    const hung = await consented({ next: () => new Promise(() => undefined) }, 50);
    await hung.say('hello');
    expect((await hung.row()).handoffReason).toBe('agent_failed');
    const long = await consented(fixed({ action: 'say', text: 'Go on' }));
    for (let i = 0; i < 21; i += 1) await long.say('more');
    expect((await long.row()).handoffReason).toBe('too_long');
  });
  it('drops an agent reply that arrives after a takeover', async () => {
    let release: (v: unknown) => void = () => undefined;
    const c = await consented({ next: () => new Promise((r) => (release = r)) });
    const pending = c.say('hello');
    await expect.poll(async () => (await c.row()).turnCount).toBe(1);
    await c.service.claim(as('operator'), (await c.row()).id, key());
    release({ action: 'update_draft', fields: { locality: 'Baner' }, text: 'Thanks' });
    expect((await pending).say).toBe('');
    expect((await c.row()).draft).toEqual({});
  });
  it('drops a stale reply when the caller speaks again', async () => {
    const waiting: ((v: unknown) => void)[] = [];
    const c = await consented({ next: () => new Promise((r) => waiting.push(r)) });
    const first = c.say('hello');
    await expect.poll(() => waiting.length).toBe(1);
    const second = c.say('actually, something else');
    await expect.poll(() => waiting.length).toBe(2);
    waiting[0]?.({ action: 'say', text: 'Stale' });
    expect((await first).say).toBe('');
    waiting[1]?.({ action: 'say', text: 'Fresh' });
    expect((await second).say).toBe('Fresh');
  });
  it('rejects forged events and ignores repeats', async () => {
    const c = await consented();
    await expect(c.send({ type: 'ended' }, 'forged')).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    const eventId = key();
    await Promise.all([c.say('split', eventId), c.say('split', eventId)]);
    expect((await c.row()).turnCount).toBe(1);
    await expect(caller().say('hello')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
  it('does not automate messaging channels, or run without an agent', async () => {
    const wa = caller();
    expect((await wa.start('whatsapp')).then).toBe('transfer');
    expect((await wa.row()).handoffReason).toBe('channel_not_automated');
    const none = caller(null);
    expect((await none.start()).then).toBe('transfer');
  });
  it('lets one operator take over, and keeps reviewers read-only', async () => {
    const c = await consented();
    const { id } = await c.row();
    await c.service.claim(as('operator'), id, key());
    await expect(c.service.claim(as('operator', 'operator2'), id, key())).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(() => c.service.claim(as('reviewer'), id, key())).toThrow(/permission/);
    await expect(c.service.handleEvent(as('operator'), channel, '{}', 'x')).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });
  it('deletes transcripts, numbers and drafts after 30 days, only for ended conversations', async () => {
    const ended = await consented();
    await ended.say('hello');
    await ended.end();
    const open = await consented();
    await open.service.purge(new Date(Date.now() + 29 * 86_400_000));
    expect((await ended.turns()).length).toBeGreaterThan(0);
    await open.service.purge(new Date(Date.now() + 31 * 86_400_000));
    expect(await ended.turns()).toHaveLength(0);
    expect(await ended.row()).toMatchObject({ caller: null, draft: {} });
    expect((await open.turns()).length).toBeGreaterThan(0);
    expect((await open.row()).caller).toBe(FROM);
  });
});

describe('messages', () => {
  const customers = createCustomerService(uow);
  const requests = createRequestService(uow);
  const sent: { messageId: string; to: string; text: string }[] = [];
  const provider = createSimulatedMessages(true, 'message-secret', (m) => sent.push(m));
  let offset = 0;
  const messaging = createMessagingService(uow, provider, 'http://localhost:3000', () => new Date(Date.now() + offset));
  let counter = 0;

  async function setup(withMessaging = true, number = `95666${String(10_000 + (counter += 1))}`) {
    offset = 0;
    const evidence = { status: 'granted', channel: 'phone', noticeVersion: 'draft-1', evidenceRef: 'call:m' } as const;
    const purposes = ['service_delivery', ...(withMessaging ? ['messaging'] : [])];
    const customerId = (
      await customers.create(
        as('operator'),
        createCustomerInput.parse({
          contact: { channel: 'phone', value: number },
          consents: purposes.map((purpose) => ({ purpose, ...evidence })),
        }),
        key(),
      )
    ).result.id;
    const { result } = await requests.create(
      as('operator'),
      {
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
      },
      key(),
    );
    const queue = async (template: 'contact_verify' | 'request_status') =>
      (await messaging.queue(as('operator'), result.id, { template, channel: 'sms' }, key())).result.id;
    const withdraw = () =>
      customers.recordConsent(
        as('operator'),
        customerId,
        { purpose: 'messaging', ...evidence, status: 'withdrawn' },
        key(),
      );
    const verifiedAt = async () => (await customers.get(as('operator'), customerId)).contacts[0]?.verifiedAt ?? null;
    const row = async (id: string) => (await db.select().from(schema.messages).where(eq(schema.messages.id, id)))[0];
    return { customerId, requestId: result.id, number: `+91${number}`, queue, withdraw, verifiedAt, row };
  }
  const tokenOf = (id: string) =>
    /\/v\/([A-Za-z0-9_-]{43})/.exec(sent.find((m) => m.messageId === id)?.text ?? '')?.[1] ?? '';
  async function verify(s: Awaited<ReturnType<typeof setup>>) {
    const id = await s.queue('contact_verify');
    await messaging.dispatch(system, id);
    return messaging.confirmContact(tokenOf(id), key());
  }
  const receipt = (id: string, status: 'delivered' | 'failed', signature?: string) => {
    const body = JSON.stringify({ providerRef: `sim_${id}`, status });
    return messaging.handleReceipt(system, body, signature ?? provider.sign(body));
  };

  it('need messaging consent and a verified number', async () => {
    const none = await setup(false);
    await expect(none.queue('contact_verify')).rejects.toThrow(/no consent/);
    const s = await setup();
    await expect(s.queue('request_status')).rejects.toThrow(/not verified/);
    expect(await verify(s)).toEqual({ verified: true });
    expect(await s.verifiedAt()).not.toBeNull();
    const id = await s.queue('request_status');
    await messaging.dispatch(system, id);
    expect(sent.find((m) => m.messageId === id)?.text).toMatch(/^SIMULATED.*We have your request/);
    expect(await s.row(id)).toMatchObject({ state: 'SENT', simulated: true });
  });
  it('verify once, within 15 minutes, and not by opening the link', async () => {
    const s = await setup();
    const id = await s.queue('contact_verify');
    await messaging.dispatch(system, id);
    const token = tokenOf(id);
    expect(await messaging.verificationIsLive(token)).toBe(true);
    expect(await s.verifiedAt()).toBeNull();
    offset = 16 * 60_000;
    await expect(messaging.confirmContact(token, key())).rejects.toMatchObject({ code: 'NOT_FOUND' });
    offset = 0;
    await messaging.confirmContact(token, key());
    await expect(messaging.confirmContact(token, key())).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
  it('never move a verified number to another customer', async () => {
    const number = '9577700001';
    const [a, b] = [await setup(true, number), await setup(true, number)];
    expect(await verify(a)).toEqual({ verified: true });
    expect(await verify(b)).toEqual({ verified: false });
    expect(await b.verifiedAt()).toBeNull();
  });
  it('are stopped at send time by withdrawn consent or an opt-out', async () => {
    const a = await setup();
    const first = await a.queue('contact_verify');
    await a.withdraw();
    await messaging.dispatch(system, first);
    expect(await a.row(first)).toMatchObject({ state: 'SUPPRESSED', reason: 'no_consent' });
    const b = await setup();
    const second = await b.queue('contact_verify');
    const c = caller();
    await c.start('sms');
    const body = JSON.stringify({
      type: 'text',
      eventId: key(),
      sessionRef: (await c.row()).sessionRef,
      from: b.number,
      text: 'STOP',
    });
    await c.service.handleEvent(system, channel, body, channel.sign(body));
    await messaging.dispatch(system, second);
    expect(await b.row(second)).toMatchObject({ state: 'SUPPRESSED', reason: 'opted_out' });
    expect(sent.some((m) => m.messageId === first || m.messageId === second)).toBe(false);
    await expect(b.queue('contact_verify')).rejects.toThrow(/opted out/);
  });
  it('are not claimed as sent without a provider', async () => {
    const s = await setup();
    const id = await s.queue('contact_verify');
    await createMessagingService(uow, null, 'http://localhost:3000').dispatch(system, id);
    expect(await s.row(id)).toMatchObject({ state: 'SUPPRESSED', reason: 'no_provider' });
  });
  it('stay queued on failure, then send once', async () => {
    const s = await setup();
    const id = await s.queue('contact_verify');
    const broken = createMessagingService(
      uow,
      { ...provider, send: () => Promise.reject(new Error('timeout')) },
      'http://localhost:3000',
    );
    await expect(broken.dispatch(system, id)).rejects.toThrow('timeout');
    expect((await s.row(id))?.state).toBe('QUEUED');
    await messaging.dispatch(system, id);
    await messaging.dispatch(system, id);
    expect(sent.filter((m) => m.messageId === id)).toHaveLength(1);
  });
  it('are delivered only on a verified receipt, which a late failure cannot undo', async () => {
    const s = await setup();
    const id = await s.queue('contact_verify');
    await messaging.dispatch(system, id);
    await expect(receipt(id, 'delivered', 'forged')).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect((await s.row(id))?.state).toBe('SENT');
    await receipt(id, 'delivered');
    await receipt(id, 'failed');
    expect((await s.row(id))?.state).toBe('DELIVERED');
  });
  it('are limited to five a day', async () => {
    const s = await setup();
    for (let i = 0; i < 5; i += 1) await s.queue('contact_verify');
    await expect(s.queue('contact_verify')).rejects.toThrow(/limit/);
  });
  it('store no text, token or number in messages or append-only records', async () => {
    const s = await setup();
    const id = await s.queue('contact_verify');
    await messaging.dispatch(system, id);
    const token = tokenOf(id);
    for (const table of [
      'messages',
      'contact_verifications',
      'audit_events',
      'task_events',
      'outbox',
      'idempotency_keys',
      'channel_events',
    ]) {
      const { rows } = await pool.query(`select string_agg(x::text, ' ') dump from ${table} x`);
      expect(String(rows[0].dump)).not.toContain(token);
      expect(String(rows[0].dump)).not.toContain(s.number);
      expect(String(rows[0].dump)).not.toContain('blows warm air');
    }
  });
});
