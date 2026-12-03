import type { LiveHandlers, LiveSession, PlaceResult, PlaceReviews } from '@rugo/adapters';
import type { PriceComparison } from '../../apps/voice-gateway/src/prices';
import { createLiveConversations, SCRIPT } from '@rugo/core';
import { createDatabase, createUnitOfWork, schema } from '@rugo/db';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { Call } from '../../apps/voice-gateway/src/call';
import { appUrl } from '../support/database';

const { db, pool } = createDatabase(appUrl('rugo_test'), () => undefined);
const live = createLiveConversations(createUnitOfWork(db));
afterAll(() => pool.end());

/** A fake Gemini session the test drives by hand. */
class FakeSession implements LiveSession {
  audio: Buffer[] = [];
  toolResponses: { id: string; name: string; response: Record<string, unknown> }[] = [];
  closed = false;
  constructor(readonly handlers: LiveHandlers) {}
  sendAudio(pcm: Buffer) {
    this.audio.push(pcm);
  }
  sendText() {}
  sendToolResponses(r: FakeSession['toolResponses']) {
    this.toolResponses.push(...r);
  }
  close() {
    this.closed = true;
  }
}

function setup(
  consentWaitMs = 60_000,
  searchPlaces?: (q: string) => Promise<PlaceResult[]>,
  placeReviews?: (id: string) => Promise<PlaceReviews>,
  comparePrices?: (item: string) => Promise<PriceComparison>,
) {
  const sessions: Record<'live' | 'transcribe', FakeSession | null> = { live: null, transcribe: null };
  const events: Record<string, unknown>[] = [];
  const played: string[] = [];
  const audioOut: Buffer[] = [];
  let closed = false;
  const sessionRef = `test.${randomUUID()}`;
  const call = new Call({
    live,
    ctx: { actor: { type: 'system', id: 'test' }, requestId: randomUUID() },
    provider: 'voice-test-live',
    sessionRef,
    caller: '+919000000001',
    open: async (mode, handlers) => (sessions[mode] = new FakeSession(handlers)),
    scriptAudio: async (text) => {
      played.push(text);
      return Buffer.from(`script:${text}`);
    },
    client: {
      audio: (pcm) => audioOut.push(pcm),
      event: (e) => events.push(e),
      close: () => (closed = true),
    },
    log: () => undefined,
    consentWaitMs,
    ...(searchPlaces ? { searchPlaces } : {}),
    ...(placeReviews ? { placeReviews } : {}),
    ...(comparePrices ? { comparePrices } : {}),
  });
  const row = async () => {
    const [c] = await db.select().from(schema.conversations).where(eq(schema.conversations.sessionRef, sessionRef));
    if (!c) throw new Error('no conversation');
    return c;
  };
  const turns = async () =>
    db
      .select()
      .from(schema.conversationTurns)
      .where(eq(schema.conversationTurns.conversationId, (await row()).id));
  const model = () => {
    if (!sessions.live) throw new Error('model not open');
    return sessions.live;
  };
  /** Starts the call and answers the consent question. */
  async function consented(answer = 'हो, चालेल') {
    call.start();
    await call.settled();
    sessions.transcribe?.handlers.onCallerText?.(answer);
    await call.settled();
  }
  return { call, sessions, events, played, audioOut, row, turns, model, consented, isClosed: () => closed };
}

describe('live calls', () => {
  it('plays the fixed disclosure and keeps nothing until the caller agrees', async () => {
    const t = setup();
    t.call.start();
    await t.call.settled();
    expect(t.played).toEqual([SCRIPT.opening]);
    // While the line plays (plus a margin) the caller's audio is ignored, so Rugo cannot hear itself.
    t.call.audio(Buffer.from('echo'));
    expect(t.sessions.transcribe?.audio).toHaveLength(0);
    await new Promise((r) => setTimeout(r, 450));
    t.call.audio(Buffer.from('caller'));
    expect(t.sessions.transcribe?.audio).toHaveLength(1);
    expect(t.sessions.live).toBeNull();
    expect(await t.turns()).toHaveLength(0);
    expect((await t.row()).caller).toBeNull();
  });

  it('runs a call: consent, details through the tool, then hands over once the model has finished', async () => {
    const t = setup();
    await t.consented();
    expect(t.played).toEqual([SCRIPT.opening, SCRIPT.start]);
    expect((await t.row()).consent).toBe('given');
    const m = t.model().handlers;
    m.onCallerText?.('माझा स्प्लिट एसी थंड होत नाही, बाणेर ');
    m.onCallerText?.('पिन कोड 411045');
    m.onToolCalls?.([
      { id: '1', name: 'record_details', args: { applianceType: 'split', issue: 'not_cooling', pinCode: '411045' } },
    ]);
    m.onAgentText?.('धन्यवाद. ');
    m.onAudio?.(Buffer.from('model-audio'));
    m.onToolCalls?.([{ id: '2', name: 'hand_to_person', args: { reason: 'complete' } }]);
    await t.call.settled();
    expect(t.model().toolResponses.map((r) => r.response.result)).toEqual(['recorded', 'passing to a person']);
    expect(t.audioOut.map(String)).toContain('model-audio');
    // Handover waits for the model to finish its turn.
    expect((await t.row()).state).toBe('ACTIVE');
    m.onTurnComplete?.();
    await t.call.settled();
    expect(await t.row()).toMatchObject({
      state: 'ENDED',
      handoffReason: 'complete',
      draft: { applianceType: 'split', issue: 'not_cooling', pinCode: '411045' },
    });
    expect((await t.turns()).map((x) => [x.role, x.text])).toEqual([
      ['agent', SCRIPT.start],
      ['customer', 'माझा स्प्लिट एसी थंड होत नाही, बाणेर पिन कोड 411045'],
      ['agent', 'धन्यवाद.'],
      ['agent', SCRIPT.handoff],
    ]);
    expect(t.events.at(-1)).toMatchObject({ type: 'state', state: 'ended', then: 'transfer', reason: 'complete' });
  });

  it('asks again once when the caller is silent, then hands over', async () => {
    const t = setup(30);
    t.call.start();
    await t.call.settled();
    await new Promise((r) => setTimeout(r, 600));
    await t.call.settled();
    expect(t.played).toContain(SCRIPT.askAgain);
    await new Promise((r) => setTimeout(r, 600));
    await t.call.settled();
    expect(await t.row()).toMatchObject({ handoffReason: 'consent_unclear', consent: 'pending' });
    expect(await t.turns()).toHaveLength(0);
  });

  it("records the caller's name without asking for their number", async () => {
    const t = setup();
    await t.consented();
    t.model().handlers.onToolCalls?.([
      { id: '1', name: 'record_details', args: { customerName: 'Asha', locality: 'Baner' } },
    ]);
    await t.call.settled();
    expect((await t.row()).draft).toEqual({ customerName: 'Asha', locality: 'Baner' });
  });

  it('ends without keeping anything when the caller refuses', async () => {
    const t = setup();
    await t.consented('नाही');
    expect(await t.row()).toMatchObject({ consent: 'declined', handoffReason: 'consent_declined', caller: null });
    expect(await t.turns()).toHaveLength(0);
    expect(t.sessions.live).toBeNull();
  });

  it('acts on danger at once, cutting the model off', async () => {
    const t = setup();
    await t.consented();
    const m = t.model().handlers;
    m.onCallerText?.('एसीमधून धूर येतोय');
    await t.call.settled();
    m.onAudio?.(Buffer.from('late-model-audio'));
    await t.call.settled();
    expect(t.played.at(-1)).toBe(SCRIPT.danger);
    expect(t.events.some((e) => e.type === 'clear')).toBe(true);
    expect(t.audioOut.map(String)).not.toContain('late-model-audio');
    expect((await t.row()).handoffReason).toBe('sensitive');
    expect(t.model().closed).toBe(true);
  });

  it('cuts the model off the moment it starts an unsafe promise', async () => {
    const t = setup();
    await t.consented();
    const m = t.model().handlers;
    m.onAgentText?.('Your visit is ');
    m.onAgentText?.('booked for tomorrow');
    await t.call.settled();
    expect((await t.row()).handoffReason).toBe('unsafe_reply');
    expect(t.events.some((e) => e.type === 'clear')).toBe(true);
    expect(t.played.at(-1)).toBe(SCRIPT.handoff);
  });

  it('warns about a bank code, keeps the call going and does not store the digits', async () => {
    const t = setup();
    await t.consented();
    t.model().handlers.onCallerText?.('my OTP is 482913');
    await t.call.settled();
    expect(t.played.at(-1)).toBe(SCRIPT.secret);
    expect((await t.row()).state).toBe('ACTIVE');
    expect(JSON.stringify(await t.turns())).not.toContain('482913');
  });

  it('records needs beyond AC repair', async () => {
    const t = setup();
    await t.consented();
    t.model().handlers.onToolCalls?.([
      {
        id: '1',
        name: 'record_details',
        args: { need: 'Rice and oil delivered today', category: 'grocery', locality: 'Baner' },
      },
    ]);
    await t.call.settled();
    expect((await t.row()).draft).toEqual({
      need: 'Rice and oil delivered today',
      category: 'grocery',
      locality: 'Baner',
    });
  });

  it('searches Google Places: cards to the screen, facts to the model, only place IDs kept, at most 5 searches', async () => {
    const place = (n: number): PlaceResult => ({
      placeId: `place-${n}`,
      name: `Shop ${n}`,
      rating: 4.5,
      ratingCount: 100 + n,
      openNow: true,
      address: 'Baner, Pune',
      phone: '020 1111 2222',
      mapsUrl: 'https://maps.google.com/?cid=1',
    });
    const queries: string[] = [];
    const t = setup(60_000, async (q) => {
      queries.push(q);
      return [place(1), place(2)];
    });
    await t.consented();
    for (let i = 0; i < 6; i += 1)
      t.model().handlers.onToolCalls?.([
        { id: `s${i}`, name: 'search_places', args: { query: 'grocery near Baner Pune' } },
      ]);
    await t.call.settled();
    expect(queries).toHaveLength(5);
    const first = t.model().toolResponses[0]?.response as { source: string; places: Record<string, unknown>[] };
    expect(first.source).toBe('Google');
    expect(first.places[0]).toEqual({
      rank: 1,
      name: 'Shop 1',
      rating: 4.5,
      reviews: 101,
      openNow: true,
      area: 'Baner, Pune',
    });
    expect(t.model().toolResponses.at(-1)?.response).toEqual({ result: 'search limit reached for this call' });
    expect(t.events.find((e) => e.type === 'places')).toMatchObject({ query: 'grocery near Baner Pune' });
    expect((await t.row()).draft).toEqual({ placeIds: ['place-1', 'place-2'] });
  });

  it('gives reviews and takes questions only for places found on the call', async () => {
    const shop = (n: number, name: string): PlaceResult => ({
      placeId: `place-${n}`,
      name,
      rating: 4.6,
      ratingCount: 300,
      openNow: true,
      address: 'Baner, Pune',
      phone: null,
      mapsUrl: null,
    });
    const looked: string[] = [];
    const t = setup(
      60_000,
      async () => [shop(1, 'Public Mart'), shop(2, 'Shivanjali Super Market')],
      async (id) => {
        looked.push(id);
        return {
          summary: { text: 'People like the fresh stock.', disclosure: 'Summarized with Gemini', flagUrl: null },
          reviews: [],
          reviewsUrl: 'https://maps.google.com/?cid=2',
        };
      },
    );
    await t.consented();
    const tool = (name: string, args: Record<string, unknown>) =>
      t.model().handlers.onToolCalls?.([{ id: randomUUID(), name, args }]);
    tool('ask_shop', { shop: 'Public Mart', question: 'Do you deliver?' });
    tool('search_places', { query: 'kirana near Baner' });
    tool('place_reviews', { shop: 'second' });
    tool('place_reviews', { shop: 'Nowhere Stores' });
    tool('ask_shop', { shop: 'public mart', question: 'Do you deliver rice to Baner today?' });
    tool('ask_shop', { shop: '1', question: 'x' });
    await t.call.settled();
    const replies = t.model().toolResponses.map((r) => r.response);
    expect(String(replies[0]?.result)).toContain('not one of the places found');
    expect(looked).toEqual(['place-2']);
    expect(replies[2]).toMatchObject({
      source: 'Google',
      name: 'Shivanjali Super Market',
      googleSummary: 'People like the fresh stock.',
    });
    expect(String(replies[3]?.result)).toContain('not one of the places found');
    expect(String(replies[4]?.result)).toContain("Rugo's team will call Public Mart");
    expect(String(replies[5]?.result)).toContain('short, clear question');
    expect(t.events.find((e) => e.type === 'reviews')).toMatchObject({
      placeId: 'place-2',
      name: 'Shivanjali Super Market',
    });
    expect(t.events.find((e) => e.type === 'asked')).toMatchObject({ name: 'Public Mart' });
    const saved = await db
      .select()
      .from(schema.shopQuestions)
      .where(eq(schema.shopQuestions.conversationId, (await t.row()).id));
    expect(saved.map((q) => [q.placeId, q.shop, q.question, q.status])).toEqual([
      ['place-1', 'Public Mart', 'Do you deliver rice to Baner today?', 'open'],
    ]);
  });

  it('compares prices through the gateway at most 3 times a call, never quoting what search did not find', async () => {
    const compared: string[] = [];
    const t = setup(60_000, undefined, undefined, async (item: string) => {
      compared.push(item);
      return {
        item,
        online: [],
        shops: [{ seller: 'Cool Co', priceInr: 2500, when: '2026-12-01', note: null, from: 'shop' as const }],
        searches: [],
        online_status: 'unavailable' as const,
      };
    });
    await t.consented();
    for (let i = 0; i < 4; i += 1)
      t.model().handlers.onToolCalls?.([{ id: `p${i}`, name: 'compare_prices', args: { item: 'AC gas refill' } }]);
    await t.call.settled();
    expect(compared).toHaveLength(3);
    expect(t.model().toolResponses[0]?.response).toEqual({
      item: 'AC gas refill',
      online: 'online price search is not switched on yet: do not quote online prices',
      quotesFromShopsNearby: [{ shop: 'Cool Co', priceInr: 2500, date: '2026-12-01', from: 'the shop told Rugo' }],
    });
    expect(t.model().toolResponses.at(-1)?.response).toEqual({ result: 'price limit reached for this call' });
    expect(t.events.find((e) => e.type === 'prices')).toMatchObject({ item: 'AC gas refill' });
  });

  it('tells the model when search is not available', async () => {
    const t = setup();
    await t.consented();
    t.model().handlers.onToolCalls?.([{ id: '1', name: 'search_places', args: { query: 'hotel near Aundh' } }]);
    await t.call.settled();
    expect(String(t.model().toolResponses[0]?.response.result)).toContain('not available');
  });

  it('refuses invalid details and unknown tools, changing nothing', async () => {
    const t = setup();
    await t.consented();
    t.model().handlers.onToolCalls?.([
      { id: '1', name: 'record_details', args: { pinCode: 'abc' } },
      { id: '2', name: 'record_details', args: { state: 'COMPLETED' } },
      { id: '3', name: 'book_visit', args: {} },
    ]);
    await t.call.settled();
    expect(t.model().toolResponses.map((r) => r.response.result)).toEqual([
      'refused: invalid details',
      'refused: invalid details',
      'refused: unknown tool',
    ]);
    expect((await t.row()).draft).toEqual({});
  });

  it('hands over when the model connection drops', async () => {
    const t = setup();
    await t.consented();
    t.model().handlers.onClose?.('1011');
    await t.call.settled();
    expect((await t.row()).handoffReason).toBe('agent_failed');
  });
});
