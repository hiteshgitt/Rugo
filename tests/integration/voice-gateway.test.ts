import type { LiveHandlers, LiveSession } from '@rugo/adapters';
import { createBusinessTestTicket, createCustomerVoiceTicket, createVoiceTicket } from '@rugo/config';
import { createBusinessCalls, createLiveConversations, SCRIPT } from '@rugo/core';
import { createDatabase, createUnitOfWork, schema } from '@rugo/db';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { createGateway } from '../../apps/voice-gateway/src/server';
import { appUrl } from '../support/database';

const { db, pool } = createDatabase(appUrl('rugo_test'), () => undefined);
const TICKETS = 'gateway-test-ticket-secret-000000000';
const EXOTEL = 'gateway-test-exotel-secret-0000';
const ORIGIN = 'http://localhost:3000';

/** Fake Gemini sessions, newest last, so a test can drive the model and transcriber by hand. */
const sessions: {
  mode: string;
  handlers: LiveHandlers;
  audio: Buffer[];
  context?: string | undefined;
  texts: string[];
}[] = [];
const fakeOpen = async (
  mode: 'live' | 'transcribe' | 'business',
  handlers: LiveHandlers,
  options?: { context?: string },
): Promise<LiveSession> => {
  const s = { mode, handlers, audio: [] as Buffer[], context: options?.context, texts: [] as string[] };
  sessions.push(s);
  return {
    sendAudio: (p) => s.audio.push(p),
    sendText: (t) => s.texts.push(t),
    sendToolResponses: () => undefined,
    close: () => undefined,
  };
};
const latest = (mode: string) => {
  const s = sessions.filter((x) => x.mode === mode).at(-1);
  if (!s) throw new Error(`no ${mode} session`);
  return s;
};

let port = 0;
const server = createGateway({
  live: createLiveConversations(createUnitOfWork(db)),
  open: fakeOpen,
  // 0.3 s of 24 kHz audio for every fixed line.
  scriptAudio: async () => Buffer.alloc(14_400),
  origin: ORIGIN,
  ticketSecret: TICKETS,
  exotelSecret: EXOTEL,
  maxCalls: 2,
  businessCalls: createBusinessCalls(createUnitOfWork(db)),
  openBusiness: (mode, handlers, options) => fakeOpen(mode, handlers, options),
  log: () => undefined,
});
beforeAll(
  () =>
    new Promise<void>((resolve) =>
      server.listen(0, () => ((port = (server.address() as AddressInfo).port), resolve())),
    ),
);
afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  await pool.end();
});

const until = async (check: () => boolean, ms = 3_000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 20));
  }
};
/** Resolves with the HTTP status when the upgrade is refused, or 101 when it is accepted. */
const status = (ws: WebSocket) =>
  new Promise<number>((resolve) => {
    ws.on('unexpected-response', (_req, res) => resolve(res.statusCode ?? 0));
    ws.on('open', () => resolve(101));
  });

function exotel(password = EXOTEL) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/phone/exotel?sample-rate=16000`, {
    headers: { authorization: `Basic ${Buffer.from(`rugo:${password}`).toString('base64')}` },
  });
  const received: Record<string, unknown>[] = [];
  ws.on('message', (d) => received.push(JSON.parse(String(d)) as Record<string, unknown>));
  ws.on('error', () => undefined);
  return { ws, received };
}

describe('voice gateway', () => {
  it('refuses phone streams without the right password, and browsers without a ticket and origin', async () => {
    expect(await status(exotel('wrong-password-wrong-password').ws)).toBe(403);
    const noTicket = new WebSocket(`ws://127.0.0.1:${port}/live`, { origin: ORIGIN });
    noTicket.on('error', () => undefined);
    expect(await status(noTicket)).toBe(403);
    const ticket = encodeURIComponent(createVoiceTicket(TICKETS, 'staff-1'));
    const wrongOrigin = new WebSocket(`ws://127.0.0.1:${port}/live?ticket=${ticket}`, { origin: 'https://evil.test' });
    wrongOrigin.on('error', () => undefined);
    expect(await status(wrongOrigin)).toBe(403);
    const ok = new WebSocket(`ws://127.0.0.1:${port}/live?ticket=${ticket}`, { origin: ORIGIN });
    const events: string[] = [];
    ok.on('message', (d, binary) => !binary && events.push(String(d)));
    expect(await status(ok)).toBe(101);
    await until(() => events.some((e) => e.includes('"state":"consent"')));
    ok.close();
  });

  it('runs a phone call: 100 ms chunks, consent from the real number, barge-in, then a clean handover', async () => {
    const callSid = `CA${randomUUID().replaceAll('-', '')}`;
    const { ws, received } = exotel();
    await status(ws);
    ws.send(JSON.stringify({ event: 'connected' }));
    ws.send(
      JSON.stringify({
        event: 'start',
        stream_sid: 'MZ1',
        start: { stream_sid: 'MZ1', call_sid: callSid, from: '09812345678', media_format: { sample_rate: 16000 } },
      }),
    );
    // The disclosure is sent as Exotel media in whole 100 ms chunks of 16 kHz audio.
    await until(() => received.some((m) => m.event === 'media'));
    const chunk = Buffer.from(
      ((received.find((m) => m.event === 'media')?.media ?? {}) as { payload: string }).payload,
      'base64',
    );
    expect(chunk.length).toBe(3_200);
    expect(received.every((m) => m.stream_sid === 'MZ1')).toBe(true);

    // Caller audio reaches the transcriber; "yes" gives consent and opens the model.
    await until(() => sessions.some((s) => s.mode === 'transcribe'));
    // Caller audio is ignored while the disclosure plays; keep sending, as a phone line does.
    const frame = JSON.stringify({
      event: 'media',
      stream_sid: 'MZ1',
      media: { payload: Buffer.alloc(3_200).toString('base64') },
    });
    const feed = setInterval(() => ws.send(frame), 100);
    await until(() => latest('transcribe').audio.length > 0);
    clearInterval(feed);
    latest('transcribe').handlers.onCallerText?.('हो');
    await until(() => sessions.at(-1)?.mode === 'live');
    const model = latest('live');

    // The caller talks over the model: Exotel is told to clear queued audio.
    model.handlers.onAudio?.(Buffer.alloc(9_600));
    model.handlers.onInterrupted?.();
    await until(() => received.some((m) => m.event === 'clear'));

    // Danger: the fixed line plays, then an end mark; Exotel's mark closes the stream for the next flow step.
    model.handlers.onCallerText?.('there is smoke from the AC');
    await until(() => received.some((m) => m.event === 'mark'));
    expect((received.find((m) => m.event === 'mark')?.mark as { name: string }).name).toBe('rugo-end');
    const closed = new Promise((resolve) => ws.on('close', resolve));
    ws.send(JSON.stringify({ event: 'mark', stream_sid: 'MZ1', mark: { name: 'rugo-end' } }));
    await closed;

    const [row] = await db.select().from(schema.conversations).where(eq(schema.conversations.sessionRef, callSid));
    expect(row).toMatchObject({
      provider: 'exotel',
      consent: 'given',
      caller: '+919812345678',
      handoffReason: 'sensitive',
    });
    const turns = await db
      .select()
      .from(schema.conversationTurns)
      .where(eq(schema.conversationTurns.conversationId, row?.id ?? ''));
    expect(turns.map((t) => t.text)).toContain(SCRIPT.danger);
  });

  it("takes an app customer's call under their own number", async () => {
    const [customer] = await db.insert(schema.customers).values({ preferredLanguage: 'mr' }).returning();
    const customerId = customer?.id ?? '';
    const ticket = encodeURIComponent(createCustomerVoiceTicket(TICKETS, customerId, '+919812300011'));
    const ws = new WebSocket(`ws://127.0.0.1:${port}/live?ticket=${ticket}`, { origin: ORIGIN });
    expect(await status(ws)).toBe(101);
    await until(() => sessions.at(-1)?.mode === 'transcribe');
    const feed = setInterval(() => ws.send(Buffer.alloc(640)), 50);
    await until(() => latest('transcribe').audio.length > 0);
    clearInterval(feed);
    latest('transcribe').handlers.onCallerText?.('yes');
    await until(() => sessions.at(-1)?.mode === 'live');
    const rows = await db.select().from(schema.conversations).where(eq(schema.conversations.provider, 'app'));
    const row = rows.find((r) => r.sessionRef.startsWith(`${customerId}.`));
    expect(row).toMatchObject({ consent: 'given', caller: '+919812300011' });
    // Rugo does not know this customer's name yet, so it is told to ask; the name given is saved to their profile.
    expect(latest('live').context).toContain('does not know their name');
    latest('live').handlers.onToolCalls?.([{ id: '1', name: 'record_details', args: { customerName: 'Asha' } }]);
    await until(() => false, 300).catch(() => undefined);
    const [saved] = await db.select().from(schema.customers).where(eq(schema.customers.id, customerId));
    expect(saved?.displayName).toBe('Asha');
    // Wait until the gateway has let go of this call, so later tests start with free lines.
    const closed = new Promise((resolve) => ws.on('close', resolve));
    ws.close();
    await closed;
    await new Promise((resolve) => setTimeout(resolve, 100));
  });

  it('starts a consented app call at once, greets by name, confirms the place, and never overwrites a name', async () => {
    const [customer] = await db
      .insert(schema.customers)
      .values({ preferredLanguage: 'en', displayName: 'Meera' })
      .returning();
    const id = customer?.id ?? '';
    // Consent given at app sign-up: the call starts without the spoken consent question.
    await db.insert(schema.consentRecords).values({
      customerId: id,
      purpose: 'service_delivery',
      status: 'granted',
      channel: 'app',
      noticeVersion: 'draft-1',
      evidenceRef: 'app-sign-in:test',
      recordedBy: `customer:${id}`,
    });
    const before = sessions.length;
    const ticket = encodeURIComponent(
      createCustomerVoiceTicket(TICKETS, id, '+919812300022', {
        name: 'Meera',
        place: { area: 'Baner', city: 'Pune', pinCode: '411045', lat: 18.56, lng: 73.79 },
        language: 'mr',
        recent: 'AC repair request RG-123, status: options are ready',
        ask: 'Find a kirana shop near me',
      }),
    );
    const ws = new WebSocket(`ws://127.0.0.1:${port}/live?ticket=${ticket}`, { origin: ORIGIN });
    expect(await status(ws)).toBe(101);
    await until(() => sessions.length > before && sessions.at(-1)?.mode === 'live');
    // No transcriber: the consent question is skipped, and the model is asked to greet first.
    expect(sessions.slice(before).map((x) => x.mode)).toEqual(['live']);
    const model = latest('live');
    await until(() => model.texts.length > 0);
    expect(model.context).toContain('Their name is Meera');
    expect(model.context).toContain('near Baner, Pune, 411045');
    expect(model.context).toContain('Greet them in Marathi');
    expect(model.context).toContain('Their most recent request with Rugo: AC repair request RG-123');
    expect(model.context).toContain('ranked around their current location');
    // Where the phone is today wins over the saved PIN code for anything nearby.
    expect(model.context).toContain('not their saved PIN code');
    expect(model.context).toContain('with no area or city name');
    expect(model.context).toContain('They started this call by tapping "Find a kirana shop near me"');
    expect(model.context).not.toContain('73.79');
    expect(model.context).toContain('calling about that or about something new');
    const rows = await db.select().from(schema.conversations).where(eq(schema.conversations.provider, 'app'));
    expect(rows.find((r) => r.sessionRef.startsWith(`${id}.`))).toMatchObject({
      consent: 'given',
      caller: '+919812300022',
    });
    model.handlers.onToolCalls?.([
      { id: '1', name: 'record_details', args: { customerName: 'Someone Else', pinCode: '411045' } },
    ]);
    await until(() => false, 300).catch(() => undefined);
    const [kept] = await db.select().from(schema.customers).where(eq(schema.customers.id, id));
    // The existing name is kept; the empty PIN code is filled.
    expect(kept).toMatchObject({ displayName: 'Meera', pinCode: '411045' });
    const closed = new Promise((resolve) => ws.on('close', resolve));
    ws.close();
    await closed;
    await new Promise((resolve) => setTimeout(resolve, 100));
    // The phone-line call in the earlier test had no caller context at all.
    expect(sessions.filter((s) => s.mode === 'live' && s.context === undefined).length).toBeGreaterThan(0);
  });

  it("lets staff play a business while Rugo's AI asks the customer's question, and keeps only the answer", async () => {
    const uow = createUnitOfWork(db);
    const q = await uow.run(async (repos) => {
      const c = await repos.conversations.start({ channel: 'phone', provider: 'app', sessionRef: `x.${randomUUID()}` });
      await repos.conversations.update(c.id, { consent: 'given', draft: { locality: 'Baner' } });
      return repos.conversations.addShopQuestion({
        conversationId: c.id,
        placeId: `place-${randomUUID()}`,
        shop: 'Hotel Sunrise',
        question: 'Rate for a double room tonight, under 1500?',
      });
    });
    const ticket = encodeURIComponent(createBusinessTestTicket(TICKETS, randomUUID(), q.id));
    const ws = new WebSocket(`ws://127.0.0.1:${port}/live?ticket=${ticket}`, { origin: ORIGIN });
    const events: Record<string, unknown>[] = [];
    ws.on('message', (d, binary) => !binary && events.push(JSON.parse(String(d)) as Record<string, unknown>));
    expect(await status(ws)).toBe(101);
    await until(() => sessions.at(-1)?.mode === 'business');
    const s = latest('business');
    // The model knows the business, the question and the area, and nothing else about the customer.
    expect(s.context).toContain('Hotel Sunrise');
    expect(s.context).toContain('double room tonight');
    expect(s.context).toContain('Baner');
    expect(s.texts[0]).toContain('picked up');
    ws.send(Buffer.alloc(640));
    await until(() => s.audio.length > 0);
    s.handlers.onToolCalls?.([
      {
        id: '1',
        name: 'record_answer',
        args: {
          outcome: 'answered',
          answer: 'Double room is 1400 a night with breakfast.',
          item: 'Double room, one night',
          price_inr: 1400,
        },
      },
    ]);
    s.handlers.onToolCalls?.([{ id: '2', name: 'end_call', args: {} }]);
    const closed = new Promise((resolve) => ws.on('close', resolve));
    await closed;
    const [row] = await db.select().from(schema.shopQuestions).where(eq(schema.shopQuestions.id, q.id));
    expect(row?.status).toBe('open');
    expect(row?.aiAnswer).toMatchObject({ outcome: 'answered', priceInr: 1400, test: true });
    // A staff test never counts as a real call to the business.
    expect(row?.aiAttempts).toBe(0);
    expect(events.some((e) => e.type === 'state' && e.state === 'ended')).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 100));
  });

  it('accepts each call ticket once', async () => {
    const ticket = encodeURIComponent(createVoiceTicket(TICKETS, 'staff-once'));
    const first = new WebSocket(`ws://127.0.0.1:${port}/live?ticket=${ticket}`, { origin: ORIGIN });
    expect(await status(first)).toBe(101);
    const closed = new Promise((resolve) => first.on('close', resolve));
    first.close();
    await closed;
    await new Promise((resolve) => setTimeout(resolve, 100));
    const again = new WebSocket(`ws://127.0.0.1:${port}/live?ticket=${ticket}`, { origin: ORIGIN });
    again.on('error', () => undefined);
    expect(await status(again)).toBe(403);
  });

  it('lets one account have one call at a time, so it cannot fill every line', async () => {
    const ticket = () => encodeURIComponent(createCustomerVoiceTicket(TICKETS, 'customer-one-line', '+919812300012'));
    const first = new WebSocket(`ws://127.0.0.1:${port}/live?ticket=${ticket()}`, { origin: ORIGIN });
    expect(await status(first)).toBe(101);
    const second = new WebSocket(`ws://127.0.0.1:${port}/live?ticket=${ticket()}`, { origin: ORIGIN });
    second.on('error', () => undefined);
    expect(await new Promise<number>((resolve) => second.on('close', (n) => resolve(n)))).toBe(1008);
    const closed = new Promise((resolve) => first.on('close', resolve));
    first.close();
    await closed;
    await new Promise((resolve) => setTimeout(resolve, 100));
    const again = new WebSocket(`ws://127.0.0.1:${port}/live?ticket=${ticket()}`, { origin: ORIGIN });
    const ended = new Promise((resolve) => again.on('close', resolve));
    expect(await status(again)).toBe(101);
    again.close();
    await ended;
    await new Promise((resolve) => setTimeout(resolve, 100));
  });

  it('turns callers away politely when every line is busy', async () => {
    const a = exotel();
    const b = exotel();
    await Promise.all([status(a.ws), status(b.ws)]);
    const c = exotel();
    const code = await new Promise<number>((resolve) => c.ws.on('close', (n) => resolve(n)));
    expect(code).toBe(1013);
    a.ws.close();
    b.ws.close();
  });
});
