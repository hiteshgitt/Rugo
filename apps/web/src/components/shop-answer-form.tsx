'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { z } from 'zod';
import { FormError } from './form-parts';
import { useAction } from './use-action';

/** What Rugo's AI heard when it phoned the business (as the page passes it). */
export interface AiAnswer {
  outcome: 'answered' | 'no_answer' | 'wants_person' | 'do_not_call';
  answer: string;
  item: string | null;
  priceInr: number | null;
  at: string;
  test: boolean;
}

const OUTCOME: Record<AiAnswer['outcome'], string> = {
  answered: 'answered',
  no_answer: 'got no answer',
  wants_person: 'was asked for a person or a callback',
  do_not_call: 'was asked not to call again (Rugo will not call them again)',
};

/**
 * What the business said, or that nobody could be reached. Goes to the caller's app. When Rugo's AI phoned the
 * business, its answer is filled in for a person to check and send.
 */
export function ShopAnswerForm({ id, ai }: { id: string; ai?: AiAnswer | null }) {
  const router = useRouter();
  const { run, busy, error } = useAction();
  const heard = ai?.outcome === 'answered' ? ai : null;
  const [answer, setAnswer] = useState(heard?.answer ?? '');
  const [item, setItem] = useState(heard?.item ?? '');
  const [price, setPrice] = useState(heard?.priceInr ? String(heard.priceInr) : '');
  async function send(status: 'answered' | 'unreachable') {
    const quoted = status === 'answered' && item.trim() && Number(price) > 0;
    const body = { status, answer, ...(quoted ? { price: { item: item.trim(), rupees: Number(price) } } : {}) };
    if ((await run('POST', `/shop-questions/${id}/answer`, body, z.unknown())) !== null) router.refresh();
  }
  return (
    <div className="mt-2">
      {ai ? (
        <p className="mb-2 rounded bg-ink/5 p-2 text-sm">
          Rugo&apos;s AI {OUTCOME[ai.outcome]}
          {ai.test ? ' (staff test, not a real call)' : ''}: {ai.answer || '—'}
          {ai.priceInr ? ` · ₹${ai.priceInr}${ai.item ? ` for ${ai.item}` : ''}` : ''}. Check it, then send.
        </p>
      ) : null}
      <FormError message={error} />
      <label className="block">
        What they said
        <textarea
          className="mt-1 block w-full"
          maxLength={1000}
          onChange={(e) => setAnswer(e.target.value)}
          rows={2}
          value={answer}
        />
      </label>
      <div className="mt-2 flex flex-wrap gap-2">
        <label>
          Price quoted for (optional)
          <input
            className="mt-1 block"
            maxLength={160}
            onChange={(e) => setItem(e.target.value)}
            placeholder="AC gas refill, 1.5 ton"
            value={item}
          />
        </label>
        <label>
          ₹
          <input
            className="mt-1 block w-32"
            inputMode="numeric"
            onChange={(e) => setPrice(e.target.value.replace(/[^\d.]/g, ''))}
            value={price}
          />
        </label>
      </div>
      <div className="mt-2 flex gap-2">
        <button
          className="button"
          disabled={busy || answer.trim().length < 2}
          onClick={() => void send('answered')}
          type="button"
        >
          Send answer
        </button>
        <button className="button" disabled={busy} onClick={() => void send('unreachable')} type="button">
          Could not reach them
        </button>
      </div>
    </div>
  );
}
