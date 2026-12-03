'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { z } from 'zod';
import { FormError } from './form-parts';
import { useAction } from './use-action';

/** What the business said, or that nobody could be reached. Goes to the caller's app. */
export function ShopAnswerForm({ id }: { id: string }) {
  const router = useRouter();
  const { run, busy, error } = useAction();
  const [answer, setAnswer] = useState('');
  const [item, setItem] = useState('');
  const [price, setPrice] = useState('');
  async function send(status: 'answered' | 'unreachable') {
    const quoted = status === 'answered' && item.trim() && Number(price) > 0;
    const body = { status, answer, ...(quoted ? { price: { item: item.trim(), rupees: Number(price) } } : {}) };
    if ((await run('POST', `/shop-questions/${id}/answer`, body, z.unknown())) !== null) router.refresh();
  }
  return (
    <div className="mt-2">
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
