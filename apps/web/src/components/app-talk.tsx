'use client';

import { useEffect, useRef, useState } from 'react';
import { FIELD_NAMES, useLiveCall, type Ticket } from './live-call';
import { OrbCanvas } from './orb-canvas';
import { PlaceCards } from './place-cards';
import { BasketCard } from './basket-card';
import { PriceCard } from './price-card';
import { StaysCard } from './stays-card';
import { talkWords } from './talk-strings';

declare global {
  interface Window {
    ReactNativeWebView?: { postMessage(message: string): void };
    __rugoTicket?: (reply: Ticket | { error: string }) => void;
  }
}

/** Asks the Rugo app (around this page) for a fresh one-minute call ticket for the signed-in customer. */
function appTicket(): Promise<Ticket> {
  return new Promise((resolve, reject) => {
    const bridge = window.ReactNativeWebView;
    if (!bridge) return reject(new Error('Open this page from the Rugo app.'));
    const timer = setTimeout(() => reject(new Error('The app did not respond. Try again.')), 10_000);
    window.__rugoTicket = (reply) => {
      clearTimeout(timer);
      if ('error' in reply) reject(new Error(reply.error));
      else resolve(reply);
    };
    bridge.postMessage('ticket');
  });
}

const SHOWN = ['customerName', 'applianceType', 'issue', 'locality', 'pinCode', 'preferredTime'];

/** The customer's Talk to Rugo screen inside the app: the orb follows whoever is speaking. */
export function AppTalk({ lang }: { lang: 'en' | 'hi' | 'mr' }) {
  const { lines, draft, places, reviews, asked, prices, basket, stays, status, levels, level, call, hangUp } =
    useLiveCall(appTicket);
  const [speaker, setSpeaker] = useState<'caller' | 'rugo' | null>(null);
  const started = useRef(false);

  // Opened from the app's Talk to Rugo button (?start=1): connect at once, no second tap.
  useEffect(() => {
    if (started.current || !window.ReactNativeWebView) return;
    if (new URLSearchParams(window.location.search).get('start') !== '1') return;
    started.current = true;
    void call(false);
  }, [call]);

  useEffect(() => {
    const timer = setInterval(() => {
      const { caller, rugo } = levels.current;
      setSpeaker(rugo > 0.08 ? 'rugo' : caller > 0.08 ? 'caller' : null);
    }, 200);
    return () => clearInterval(timer);
  }, [levels]);

  const w = talkWords(lang);
  const lastRugo = [...lines].reverse().find((l) => l.who === 'Rugo');
  const lastCaller = [...lines].reverse().find((l) => l.who === 'Caller');
  const note = lines.at(-1)?.who === 'Note' ? lines.at(-1) : undefined;
  const onCall = status === 'on-call' || status === 'connecting';
  const headline =
    status === 'connecting'
      ? w('Connecting…')
      : status === 'on-call'
        ? speaker === 'rugo'
          ? w('Rugo is speaking')
          : w('Listening…')
        : status === 'ended'
          ? w('Call ended')
          : w('Tap to talk to Rugo');

  return (
    <div className="flex min-h-dvh flex-col items-center bg-[linear-gradient(180deg,#B9C7D4_0%,#CBD6D8_50%,#DDE4DD_100%)] px-6 pb-8 pt-6 text-[#22252E]">
      <div className="mt-6">
        <OrbCanvas size={250} level={level} />
      </div>
      {status === 'idle' ? (
        <p className="mt-4 font-serif text-3xl text-[#3C4150]">
          {lang === 'hi' || lang === 'mr' ? 'नमस्कार,' : 'Namaskar,'}
        </p>
      ) : null}
      <p
        className={`text-center text-2xl font-semibold ${status === 'idle' ? '' : 'mt-4'}`}
        role="status"
        aria-live="polite"
      >
        {status === 'idle' ? w('How can Rugo help today?') : headline}
      </p>
      <div className="mt-4 min-h-28 w-full max-w-sm space-y-3 text-center">
        {lastRugo ? <p className="font-serif text-lg leading-snug text-[#3C4150]">{lastRugo.text}</p> : null}
        {lastCaller ? (
          <p className="text-sm text-[#6A7180]">
            {w('You:')} {lastCaller.text}
          </p>
        ) : null}
        {note ? <p className="text-sm text-[#6A7180]">{note.text}</p> : null}
        {status === 'idle' ? (
          <p className="text-[#6A7180]">
            {w(
              'Speak in Marathi, Hindi or English. Rugo can find shops and services nearby, compare prices, and pass your request to a person at Rugo.',
            )}
          </p>
        ) : null}
      </div>
      {Object.keys(draft).length > 0 ? (
        <div className="mt-3 flex max-w-sm flex-wrap justify-center gap-2">
          {SHOWN.filter((k) => draft[k]).map((k) => (
            <span key={k} className="rounded-full border border-white/70 bg-white/55 px-3 py-1 text-sm text-[#3C4150]">
              {FIELD_NAMES[k]}: {String(draft[k]).replaceAll('_', ' ')}
            </span>
          ))}
        </div>
      ) : null}
      {prices ? <PriceCard info={prices} /> : null}
      {basket ? <BasketCard info={basket} /> : null}
      {stays ? <StaysCard info={stays} /> : null}
      {places ? <PlaceCards query={places.query} results={places.results} reviews={reviews} asked={asked} /> : null}
      {/* Room so the fixed call bar never covers the last card. */}
      <div className="h-44 shrink-0" />
      <div className="fixed inset-x-0 bottom-0 z-10 flex flex-col items-center bg-[linear-gradient(180deg,rgba(221,228,221,0)_0%,#DDE4DD_40%)] pb-6 pt-8">
        <button
          type="button"
          onClick={() => (onCall ? hangUp() : void call(false))}
          aria-label={onCall ? w('End call') : w('Start talking to Rugo')}
          className={`flex h-20 w-20 items-center justify-center rounded-full text-white shadow-[0_12px_30px_rgba(59,60,156,0.28)] transition active:scale-95 ${
            onCall ? 'bg-[#C2453C]' : 'bg-[linear-gradient(135deg,#6E5CE8,#9A8BF7)]'
          }`}
        >
          {onCall ? (
            <svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M12 9c-1.6 0-3.15.25-4.6.72v3.1c0 .39-.23.74-.56.9-.98.49-1.87 1.12-2.66 1.85-.18.18-.43.28-.7.28-.28 0-.53-.11-.71-.29L.29 13.08a.996.996 0 0 1 0-1.41C3.34 8.78 7.46 7 12 7s8.66 1.78 11.71 4.67c.18.18.29.43.29.71 0 .28-.11.53-.29.71l-2.48 2.48c-.18.18-.43.29-.71.29-.27 0-.52-.11-.7-.28a11.27 11.27 0 0 0-2.67-1.85.996.996 0 0 1-.56-.9v-3.1C15.15 9.25 13.6 9 12 9z" />
            </svg>
          ) : (
            <svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2z" />
            </svg>
          )}
        </button>
        <p className="mt-3 text-sm text-[#6A7180]">
          {onCall ? w('Tap to end') : status === 'ended' ? w('Tap to talk again') : w('Tap to start')}
        </p>
      </div>
    </div>
  );
}
