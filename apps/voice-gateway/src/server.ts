import { verifyCallTicket, type CallTicket } from '@rugo/config';
import type { LiveConversations, RequestContext } from '@rugo/core';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import type { PlaceResult } from '@rugo/adapters';
import { Chunker, resample } from './audio';
import type { BasketComparison, PriceComparison, StaysFound } from '@rugo/core';
import { Call, type CallDeps } from './call';
import { BusinessCall, type BusinessCallDeps } from './business-call';

/**
 * Voice gateway server. Two kinds of caller reach the same Call logic:
 * - `/live`: the staff browser test (16 kHz PCM in, 24 kHz PCM out, JSON events), with a one-minute ticket;
 * - `/phone/exotel`: an Exotel Voicebot stream (16 kHz linear PCM both ways, JSON envelopes), with Basic auth.
 */
export interface GatewayOptions {
  live: LiveConversations;
  open: CallDeps['open'];
  scriptAudio: CallDeps['scriptAudio'];
  /** Origin browsers must connect from. */
  origin: string;
  ticketSecret: string;
  /** Exotel stream password (user `rugo`). The phone route is off without it. */
  exotelSecret?: string | undefined;
  maxCalls: number;
  /** Google Places search, when a Maps key is configured. */
  searchPlaces?: (
    query: string,
    near?: { lat: number; lng: number } | null,
    nearOnly?: boolean,
  ) => Promise<PlaceResult[]>;
  placeReviews?: CallDeps['placeReviews'];
  /** Price comparison for an item near a PIN code. */
  comparePrices?: (
    item: string,
    pinCode: string | null,
    kind?: 'product' | 'grocery' | 'service',
  ) => Promise<PriceComparison>;
  compareBasket?: (items: { item: string; qty: number }[], pinCode: string | null) => Promise<BasketComparison>;
  findStays?: (place: string, maxInr: number) => Promise<StaysFound>;
  /** Rugo's AI phoning businesses; the staff test plays the business in the browser. */
  businessCalls?: BusinessCallDeps['calls'];
  openBusiness?: BusinessCallDeps['open'];
  log(level: 'info' | 'warn', message: string, detail?: Record<string, unknown>): void;
}

/** The browser test has no real caller; this made-up number is what consent records. */
export const TEST_CALLER = '+919000000001';
const MODEL_RATE = 24_000;
const PHONE_RATE = 16_000;
/** 100 ms of 16 kHz audio: Exotel wants multiples of 320 bytes and at least 3200. */
const PHONE_CHUNK = 3_200;
const END_MARK = 'rugo-end';

function basicAuthOk(req: IncomingMessage, secret: string | undefined): boolean {
  if (!secret) return false;
  const expected = Buffer.from(`Basic ${Buffer.from(`rugo:${secret}`).toString('base64')}`);
  const given = Buffer.from(req.headers.authorization ?? '');
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** Strips control characters and quotes from text going into the model's instructions. */
const clean = (value: string | null | undefined, max = 80) =>
  value
    ?.replace(/[\p{C}"<>]/gu, '')
    .trim()
    .slice(0, max) ?? '';

/**
 * What the model is told about a signed-in app caller: their name and saved PIN code from their own profile, and where
 * the phone says they are now. Used to greet them and to confirm details instead of asking again.
 */
export function appCallerContext(ticket: Extract<CallTicket, { kind: 'customer' }>): string {
  const name = clean(ticket.name);
  const pin = clean(ticket.pinCode);
  const previous = clean(ticket.previous, 900);
  const place = [clean(ticket.place?.area), clean(ticket.place?.city), clean(ticket.place?.pinCode)]
    .filter(Boolean)
    .join(', ');
  return [
    'The caller is signed in to the Rugo app and has already agreed to Rugo keeping what they share.',
    previous
      ? `They are calling back. ${previous} Do not introduce yourself again or ask how you can help: welcome them back in one short sentence${name ? ` by name (${name})` : ''} and offer to carry on with what they were asking. The places named here are what they meant: use these names and addresses rather than guessing at a similar-sounding name.`
      : name
        ? `Their name is ${name}. Start with a short greeting by name and say you are Rugo's AI assistant, then ask how you can help today. Do not ask for their name.`
        : "Rugo does not know their name yet. Start with a short greeting, say you are Rugo's AI assistant, and ask how you can help today. Ask their name naturally later and record it with record_details.",
    place
      ? `Their phone says they are near ${place} right now. This is where they are today: for anything near them, use it, not their saved PIN code or past requests. For a home visit, confirm the address ("Is it in ${place}?"); the caller's answer decides. AC repair visits are only in Pune.`
      : pin
        ? `Their saved PIN code is ${pin}, but they may be somewhere else today. For a home visit, confirm whether it is for that PIN code. For anything near them, ask where they are now.`
        : '',
    ticket.language === 'mr' || ticket.language === 'hi'
      ? `Greet them in ${ticket.language === 'mr' ? 'Marathi' : 'Hindi'}, their chosen language; after that, follow the language they speak.`
      : '',
    !previous && clean(ticket.recent, 200)
      ? `Their most recent request with Rugo: ${clean(ticket.recent, 200)}. After the greeting, ask whether they are calling about that or about something new.`
      : '',
    ticket.place?.lat !== undefined
      ? 'When they ask for something near them, search right away and do not ask where they are: search_places is ranked around their current location automatically. For these searches put only what they want in the query, like "kirana shop" or "AC repair", with no area or city name. Add a place name only when they ask about a different place.'
      : '',
    clean(ticket.ask)
      ? `They started this call by tapping "${clean(ticket.ask)}". After a short greeting, start helping with that straight away.`
      : '',
    'Never ask for their phone number.',
  ]
    .filter(Boolean)
    .join(' ');
}

export function createGateway(o: GatewayOptions): Server {
  let active = 0;
  /** Accounts on a call now: one call each, so one account cannot fill every line or spend the model quota. */
  const onCall = new Set<string>();
  /** Tickets already used, until they would have expired anyway: each ticket starts one call only. */
  const usedTickets = new Map<string, number>();
  const firstUse = (ticket: string): boolean => {
    const now = Date.now();
    for (const [t, until] of usedTickets) if (until < now) usedTickets.delete(t);
    if (usedTickets.has(ticket)) return false;
    usedTickets.set(ticket, now + 2 * 60_000);
    return true;
  };
  const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });
  const server = createServer((req, res) => {
    const ok = req.url === '/health';
    res.writeHead(ok ? 200 : 404, { 'content-type': 'text/plain' }).end(ok ? 'ok' : '');
  });

  const ctxFor = (who: string): RequestContext => ({
    actor: { type: 'system', id: `voice-gateway:${who}` },
    requestId: randomUUID(),
  });
  const track = (ws: WebSocket): boolean => {
    if (active >= o.maxCalls) {
      ws.close(1013, 'busy');
      return false;
    }
    active += 1;
    ws.on('close', () => (active -= 1));
    return true;
  };

  /** Staff test: the staff member answers as the business, and Rugo's AI asks them the customer's question. */
  function businessTest(ws: WebSocket, ticket: Extract<CallTicket, { kind: 'business-test' }>): void {
    if (!o.businessCalls || !o.openBusiness) return ws.close(1011, 'not available');
    if (!track(ws)) return;
    const ctx: RequestContext = {
      actor: { type: 'staff', id: ticket.id, role: 'operator' },
      requestId: randomUUID(),
    };
    const call = new BusinessCall({
      calls: o.businessCalls,
      ctx,
      questionId: ticket.questionId,
      test: true,
      open: o.openBusiness,
      client: {
        audio: (pcm) => ws.readyState === ws.OPEN && ws.send(pcm, { binary: true }),
        event: (e) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(e)),
        close: () => ws.close(1000),
      },
      log: (m, d) => o.log('warn', m, { requestId: ctx.requestId, ...d }),
    });
    o.log('info', 'business call test started', { requestId: ctx.requestId });
    ws.on('message', (data, binary) => {
      if (binary) call.audio(Buffer.from(data as Buffer));
      else if (String(data) === '{"type":"hangup"}') call.hangUp();
    });
    ws.on('close', () => call.hangUp());
    void call.start();
  }

  /** Browser audio: the staff voice test, or a signed-in customer in the app (their verified number is the caller). */
  function browserCall(ws: WebSocket, ticket: Exclude<CallTicket, { kind: 'business-test' }>): void {
    const account = `${ticket.kind}:${ticket.id}`;
    if (onCall.has(account)) {
      ws.close(1008, 'already on a call');
      return;
    }
    if (!track(ws)) return;
    onCall.add(account);
    ws.on('close', () => onCall.delete(account));
    const ctx = ctxFor(ticket.kind === 'customer' ? `customer:${ticket.id}` : ticket.id);
    const call = new Call({
      live: o.live,
      ctx,
      provider: ticket.kind === 'customer' ? 'app' : 'voice-test-live',
      sessionRef: `${ticket.id}.${ctx.requestId}`,
      caller: ticket.kind === 'customer' ? ticket.phone : TEST_CALLER,
      // App callers signed in with a verified number, so Rugo may use what their own account holds; phone callers never.
      ...(ticket.kind === 'customer' ? { liveContext: appCallerContext(ticket), appCustomer: { id: ticket.id } } : {}),
      ...(o.placeReviews ? { placeReviews: o.placeReviews } : {}),
      ...(o.comparePrices
        ? {
            comparePrices: (item: string, kind: 'product' | 'grocery' | 'service') =>
              o.comparePrices!(
                item,
                ticket.kind === 'customer' ? (ticket.place?.pinCode ?? ticket.pinCode ?? null) : null,
                kind,
              ),
          }
        : {}),
      ...(o.findStays ? { findStays: o.findStays } : {}),
      ...(o.compareBasket
        ? {
            compareBasket: (items: { item: string; qty: number }[]) =>
              o.compareBasket!(
                items,
                ticket.kind === 'customer' ? (ticket.place?.pinCode ?? ticket.pinCode ?? null) : null,
              ),
          }
        : {}),
      ...(o.searchPlaces
        ? {
            searchPlaces: (q: string, nearMe: boolean) => {
              const p = ticket.kind === 'customer' ? ticket.place : null;
              return o.searchPlaces!(
                q,
                p?.lat !== undefined && p.lng !== undefined ? { lat: p.lat, lng: p.lng } : null,
                nearMe,
              );
            },
          }
        : {}),
      open: o.open,
      scriptAudio: o.scriptAudio,
      client: {
        audio: (pcm) => ws.readyState === ws.OPEN && ws.send(pcm, { binary: true }),
        event: (e) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(e)),
        close: () => ws.close(1000),
      },
      log: (m, d) => o.log('warn', m, { requestId: ctx.requestId, ...d }),
    });
    o.log('info', ticket.kind === 'customer' ? 'app call started' : 'browser call started', {
      requestId: ctx.requestId,
    });
    // Who ended it: the caller tapping End, Rugo finishing the call, or the connection dropping (network, the app
    // put in the background). Without this a dropped call looks the same as a finished one.
    let endedBy: 'caller' | null = null;
    ws.on('message', (data, binary) => {
      if (binary) call.audio(Buffer.from(data as Buffer));
      else if (String(data) === '{"type":"hangup"}') {
        endedBy = 'caller';
        call.hangUp();
      }
    });
    ws.on('close', (code) => {
      o.log('info', ticket.kind === 'customer' ? 'app call ended' : 'browser call ended', {
        requestId: ctx.requestId,
        endedBy: endedBy ?? (call.isOver() ? 'rugo' : 'connection'),
        code,
      });
      call.hangUp();
    });
    call.start();
  }

  /** Exotel Voicebot applet. Closing the stream ends this step; the call flow's next step connects a person. */
  function exotelCall(ws: WebSocket): void {
    if (!track(ws)) return;
    let streamSid = '';
    let call: Call | null = null;
    const chunker = new Chunker(PHONE_CHUNK);
    let closing: NodeJS.Timeout | undefined;
    const send = (message: Record<string, unknown>) =>
      ws.readyState === ws.OPEN && ws.send(JSON.stringify({ ...message, stream_sid: streamSid }));
    const media = (pcm: Buffer) => send({ event: 'media', media: { payload: pcm.toString('base64') } });

    ws.on('message', (data) => {
      let event: Record<string, unknown>;
      try {
        event = JSON.parse(String(data)) as Record<string, unknown>;
      } catch {
        return;
      }
      if (event.event === 'start') {
        const start = (event.start ?? {}) as Record<string, unknown>;
        streamSid = String(start.stream_sid ?? event.stream_sid ?? '');
        const callSid = String(start.call_sid ?? '');
        const from = String(start.from ?? '');
        const ctx = ctxFor('exotel');
        call = new Call({
          live: o.live,
          ctx,
          provider: 'exotel',
          sessionRef: callSid || streamSid,
          caller: from,
          open: o.open,
          scriptAudio: o.scriptAudio,
          client: {
            audio: (pcm) => chunker.push(resample(pcm, MODEL_RATE, PHONE_RATE)).forEach(media),
            event: (e) => {
              if (e.type === 'clear') {
                chunker.clear();
                send({ event: 'clear' });
              }
            },
            // Let the last line finish playing, then end the stream; Exotel's flow moves on.
            close: () => {
              const rest = chunker.flush();
              if (rest) media(rest);
              send({ event: 'mark', mark: { name: END_MARK } });
              closing = setTimeout(() => ws.close(1000), 20_000);
            },
          },
          log: (m, d) => o.log('warn', m, { requestId: ctx.requestId, ...d }),
        });
        o.log('info', 'phone call started', { requestId: ctx.requestId });
        call.start();
      } else if (event.event === 'media' && call) {
        const payload = (event.media as { payload?: string } | undefined)?.payload;
        if (payload) call.audio(Buffer.from(payload, 'base64'));
      } else if (event.event === 'mark' && (event.mark as { name?: string } | undefined)?.name === END_MARK) {
        clearTimeout(closing);
        ws.close(1000);
      } else if (event.event === 'stop') {
        call?.hangUp();
      }
    });
    ws.on('close', () => {
      clearTimeout(closing);
      call?.hangUp();
    });
  }

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://gateway');
    if (url.pathname === '/live') {
      const raw = url.searchParams.get('ticket') ?? '';
      const ticket = verifyCallTicket(o.ticketSecret, raw);
      if (req.headers.origin === o.origin && ticket && firstUse(raw))
        return wss.handleUpgrade(req, socket, head, (ws) =>
          ticket.kind === 'business-test' ? businessTest(ws, ticket) : browserCall(ws, ticket),
        );
    } else if (url.pathname === '/phone/exotel' && basicAuthOk(req, o.exotelSecret)) {
      return wss.handleUpgrade(req, socket, head, (ws) => exotelCall(ws));
    }
    socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
  });
  server.on('close', () => wss.clients.forEach((c) => c.close(1001)));
  return server;
}
