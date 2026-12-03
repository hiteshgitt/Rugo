'use client';

import { useEffect, useRef, useState } from 'react';

/** Shared live call logic: ticket, microphone, gateway events and playback. Presentation lives elsewhere. */

export interface Line {
  id: number;
  who: 'Caller' | 'Rugo' | 'Note';
  text: string;
  final: boolean;
}
type GatewayEvent =
  | { type: 'caller' | 'agent'; text: string; final: boolean; scripted?: boolean }
  | { type: 'state'; state: string; then?: string; reason?: string }
  | { type: 'draft'; fields: Record<string, string> }
  | { type: 'clear' }
  | { type: 'busy' }
  | { type: 'places'; query: string; results: PlaceCard[] }
  | ({ type: 'reviews'; placeId: string; name: string } & PlaceReviewInfo)
  | { type: 'asked'; name: string; question: string }
  | ({ type: 'prices' } & PriceComparisonInfo)
  | ({ type: 'basket' } & BasketInfo)
  | ({ type: 'stays' } & StaysInfo);

/** Hotels within a budget from booking sites, from the gateway. */
export interface StaysInfo {
  place: string;
  maxInr: number;
  stays: { kind: 'hotel' | 'from'; name: string; priceInr: number; seller: string; url: string; note: string | null }[];
  checkedAt: string;
}

/** A grocery list priced across stores, from the gateway. */
export interface BasketInfo {
  items: {
    item: string;
    qty?: number;
    cheapest: { seller: string; title: string; priceInr: number; url: string | null; match: 'same' | 'similar' } | null;
    offers: number;
  }[];
  stores: { seller: string; total: number; found: number }[];
  cheapestTotal: number;
  missing: string[];
  online_status: 'ok' | 'unavailable' | 'failed';
  checkedAt: string;
}

/** Online prices and shop quotes for one item, from the gateway. */
export interface PriceComparisonInfo {
  item: string;
  online: {
    seller: string;
    title: string;
    priceInr: number;
    url: string;
    note: string | null;
    match?: 'same' | 'similar';
  }[];
  shops: { seller: string; priceInr: number; when: string; note: string | null; from?: 'shop' | 'listed' | 'bill' }[];
  searches: string[];
  online_status: 'ok' | 'cached' | 'unavailable' | 'failed';
}

/** What people say about a place, from Google. */
export interface PlaceReviewInfo {
  summary: { text: string; disclosure: string; flagUrl: string | null } | null;
  reviews: { rating: number | null; text: string; author: string | null; when: string | null }[];
  reviewsUrl: string | null;
}

/** A business from Google Places, as sent by the gateway. */
export interface PlaceCard {
  placeId: string;
  name: string;
  rating: number | null;
  ratingCount: number | null;
  openNow: boolean | null;
  address: string | null;
  phone: string | null;
  mapsUrl: string | null;
  distanceKm?: number | null;
}

const MIC_RATE = 16_000;
const PLAY_RATE = 24_000;
export const FIELD_NAMES: Record<string, string> = {
  customerName: 'Name',
  applianceType: 'AC type',
  issue: 'Problem',
  description: 'Description',
  locality: 'Area',
  pinCode: 'PIN code',
  preferredTime: 'Visit time',
};

/** Plays 24 kHz PCM as it arrives, and can stop everything at once when the caller interrupts. */
export class Player {
  private context = new AudioContext({ sampleRate: PLAY_RATE });
  private analyser = this.context.createAnalyser();
  private next = 0;
  private sources = new Set<AudioBufferSourceNode>();
  private samples = new Float32Array(512);
  constructor() {
    this.analyser.fftSize = 512;
    this.analyser.connect(this.context.destination);
  }
  /** Loudness of what is playing now, 0–1. */
  level(): number {
    this.analyser.getFloatTimeDomainData(this.samples);
    let sum = 0;
    for (const s of this.samples) sum += s * s;
    return Math.min(1, Math.sqrt(sum / this.samples.length) * 4);
  }
  play(pcm: ArrayBuffer): void {
    // A phone may start the audio paused (no tap yet, or after a call or another app): wake it.
    if (this.context.state !== 'running') void this.context.resume().catch(() => undefined);
    const samples = new Int16Array(pcm);
    const buffer = this.context.createBuffer(1, samples.length, PLAY_RATE);
    const channel = buffer.getChannelData(0);
    samples.forEach((s, i) => (channel[i] = s / 0x8000));
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.analyser);
    this.next = Math.max(this.next, this.context.currentTime + 0.05);
    source.start(this.next);
    this.next += buffer.duration;
    this.sources.add(source);
    source.onended = () => this.sources.delete(source);
  }
  clear(): void {
    this.sources.forEach((s) => s.stop());
    this.sources.clear();
    this.next = 0;
  }
  close(): void {
    void this.context.close();
  }
}

/** Streams the microphone as 16 kHz PCM. "Phone quality" records at 8 kHz and doubles each sample. */
export async function startMic(
  phone: boolean,
  send: (pcm: ArrayBuffer) => void,
  onLevel: (level: number) => void = () => undefined,
) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  const rate = phone ? 8_000 : MIC_RATE;
  const context = new AudioContext({ sampleRate: rate });
  const source = context.createMediaStreamSource(stream);
  // ScriptProcessor needs no extra script file, which the page's security policy would not allow.
  const processor = context.createScriptProcessor(phone ? 512 : 1024, 1, 1);
  processor.onaudioprocess = (e) => {
    const input = e.inputBuffer.getChannelData(0);
    let sum = 0;
    for (const s of input) sum += s * s;
    onLevel(Math.min(1, Math.sqrt(sum / input.length) * 5));
    const factor = MIC_RATE / rate;
    const out = new Int16Array(input.length * factor);
    for (let i = 0; i < out.length; i += 1) {
      const s = input[Math.floor(i / factor)] ?? 0;
      out[i] = Math.max(-1, Math.min(1, s)) * 0x7fff;
    }
    send(out.buffer);
  };
  source.connect(processor);
  processor.connect(context.destination);
  return () => {
    processor.disconnect();
    source.disconnect();
    stream.getTracks().forEach((t) => t.stop());
    void context.close();
  };
}

export interface Ticket {
  url: string;
  ticket: string;
}
export type CallStatus = 'idle' | 'connecting' | 'on-call' | 'ended';

export function useLiveCall(getTicket: () => Promise<Ticket>) {
  const [lines, setLines] = useState<Line[]>([]);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [places, setPlaces] = useState<{ query: string; results: PlaceCard[] } | null>(null);
  const [reviews, setReviews] = useState<Record<string, PlaceReviewInfo>>({});
  const [asked, setAsked] = useState<{ name: string; question: string }[]>([]);
  const [prices, setPrices] = useState<PriceComparisonInfo | null>(null);
  const [basket, setBasket] = useState<BasketInfo | null>(null);
  const [stays, setStays] = useState<StaysInfo | null>(null);
  const [status, setStatus] = useState<CallStatus>('idle');
  const cleanup = useRef<() => void>(() => undefined);
  const ids = useRef(0);
  /** Voice levels 0–1, read every animation frame (no re-render). */
  const levels = useRef({ caller: 0, rugo: 0 });
  const player = useRef<Player | null>(null);
  /** Loudest voice right now, 0–1. A stable function: it reads the levels when called. */
  const [level] = useState(() => () => Math.max(levels.current.caller, levels.current.rugo));

  useEffect(() => () => cleanup.current(), []);
  useEffect(() => {
    let frame = 0;
    const tick = () => {
      levels.current.rugo = player.current?.level() ?? 0;
      levels.current.caller *= 0.85;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  /** Updates the last unfinished line from the same speaker, or starts a new one. */
  const show = (who: Line['who'], text: string, final: boolean) =>
    setLines((all) => {
      const last = all.at(-1);
      if (last && last.who === who && !last.final) return [...all.slice(0, -1), { ...last, text, final }];
      ids.current += 1;
      return [...all, { id: ids.current, who, text, final }];
    });

  async function call(phone: boolean) {
    setLines([]);
    setDraft({});
    setPlaces(null);
    setReviews({});
    setAsked([]);
    setPrices(null);
    setBasket(null);
    setStays(null);
    setStatus('connecting');
    try {
      const pass = await getTicket();
      const audio = new Player();
      player.current = audio;
      const ws = new WebSocket(`${pass.url}?ticket=${encodeURIComponent(pass.ticket)}`);
      ws.binaryType = 'arraybuffer';
      let stopMic = () => undefined as void;
      const end = () => {
        stopMic();
        setStatus('ended');
      };
      cleanup.current = () => {
        if (ws.readyState === WebSocket.OPEN) ws.send('{"type":"hangup"}');
        ws.close();
        stopMic();
        audio.close();
        player.current = null;
      };
      ws.onopen = async () => {
        setStatus('on-call');
        stopMic = await startMic(
          phone,
          (pcm) => ws.readyState === WebSocket.OPEN && ws.send(pcm),
          (level) => (levels.current.caller = Math.max(levels.current.caller, level)),
        );
      };
      ws.onmessage = (e: MessageEvent<ArrayBuffer | string>) => {
        if (typeof e.data !== 'string') return audio.play(e.data);
        const event = JSON.parse(e.data) as GatewayEvent;
        if (event.type === 'clear') audio.clear();
        else if (event.type === 'caller') show('Caller', event.text, event.final);
        else if (event.type === 'agent') show('Rugo', event.text, event.final);
        else if (event.type === 'draft') setDraft((d) => ({ ...d, ...event.fields }));
        else if (event.type === 'places') setPlaces({ query: event.query, results: event.results });
        else if (event.type === 'reviews')
          setReviews((r) => ({
            ...r,
            [event.placeId]: { summary: event.summary, reviews: event.reviews, reviewsUrl: event.reviewsUrl },
          }));
        else if (event.type === 'asked') setAsked((a) => [...a, { name: event.name, question: event.question }]);
        else if (event.type === 'prices')
          setPrices({
            item: event.item,
            online: event.online,
            shops: event.shops,
            searches: event.searches,
            online_status: event.online_status,
          });
        else if (event.type === 'stays')
          setStays({ place: event.place, maxInr: event.maxInr, stays: event.stays, checkedAt: event.checkedAt });
        else if (event.type === 'basket')
          setBasket({
            items: event.items,
            stores: event.stores,
            cheapestTotal: event.cheapestTotal,
            missing: event.missing,
            online_status: event.online_status,
            checkedAt: event.checkedAt,
          });
        else if (event.type === 'busy') show('Note', 'All lines are busy. Try again in a minute.', true);
        else if (event.type === 'state' && event.state === 'ended') {
          show('Note', event.then === 'transfer' ? 'A person at Rugo will take it from here.' : 'Call ended.', true);
          end();
        }
      };
      ws.onclose = (e) => {
        if (e.code === 1008) show('Note', 'You are already on a call with Rugo. End that one first.', true);
        end();
      };
      ws.onerror = () => show('Note', 'The connection failed.', true);
    } catch (error) {
      show('Note', error instanceof Error ? error.message : 'Something went wrong', true);
      setStatus('ended');
    }
  }

  return {
    lines,
    draft,
    places,
    reviews,
    asked,
    prices,
    basket,
    stays,
    status,
    levels,
    level,
    call,
    hangUp: () => cleanup.current(),
  };
}
