'use client';

import { useState } from 'react';
import { FIELD_NAMES, useLiveCall, type Ticket } from './live-call';
import { PlaceCards } from './place-cards';
import { BasketCard } from './basket-card';
import { PriceCard } from './price-card';
import { StaysCard } from './stays-card';

/** Staff browser test: a ticket from the staff session. */
async function staffTicket(): Promise<Ticket> {
  const response = await fetch('/api/v1/voice-test/live-ticket', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
  const payload = (await response.json()) as { data?: Ticket; error?: { message: string } };
  if (!payload.data) throw new Error(payload.error?.message ?? 'Could not start the call');
  return payload.data;
}

export function LiveVoiceTest() {
  const { lines, draft, places, reviews, asked, prices, basket, stays, status, call, hangUp } =
    useLiveCall(staffTicket);
  const [phone, setPhone] = useState(true);
  return (
    <section aria-label="Live test call">
      <p className="mb-4">
        Talk as on a phone call. Rugo answers as soon as you pause, and you can interrupt it at any time. Use headphones
        if it hears itself.
      </p>
      <label className="mb-4 flex items-center gap-2">
        <input
          type="checkbox"
          checked={phone}
          disabled={status === 'on-call' || status === 'connecting'}
          onChange={(e) => setPhone(e.target.checked)}
        />
        Phone quality (8 kHz), like a real call
      </label>
      <div className="mb-6 flex flex-wrap gap-3">
        {status === 'idle' || status === 'ended' ? (
          <button className="button" type="button" onClick={() => void call(phone)}>
            Start live call
          </button>
        ) : (
          <button className="button" type="button" onClick={hangUp}>
            Hang up
          </button>
        )}
        {status === 'connecting' && <p role="status">Connecting…</p>}
        {status === 'on-call' && <p role="status">On call: speak now</p>}
      </div>
      {Object.keys(draft).length > 0 && (
        <dl className="mb-6 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded border border-ink/30 p-3">
          {Object.entries(draft)
            .filter(([k]) => k !== 'placeIds')
            .map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="font-semibold">{FIELD_NAMES[k] ?? k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
        </dl>
      )}
      {prices ? <PriceCard info={prices} /> : null}
      {basket ? <BasketCard info={basket} /> : null}
      {stays ? <StaysCard info={stays} /> : null}
      {places ? <PlaceCards query={places.query} results={places.results} reviews={reviews} asked={asked} /> : null}
      <ol aria-live="polite" className="space-y-2">
        {lines.map((line) => (
          <li key={line.id} className={line.who === 'Note' ? 'text-sm opacity-70' : line.final ? '' : 'opacity-70'}>
            {line.who !== 'Note' && <strong>{line.who}: </strong>}
            {line.text}
          </li>
        ))}
      </ol>
    </section>
  );
}
