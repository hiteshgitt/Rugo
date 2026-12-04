'use client';

import { useState } from 'react';
import { z } from 'zod';
import { FormError } from './form-parts';
import { shopLocale, shopWords, type ShopLanguage } from './shop-words';
import { useAction } from './use-action';

export interface InboxItem {
  id: string;
  question: string;
  askedAt: string;
}

/** One customer question, answered by the shop itself. */
function Answer({
  token,
  q,
  language,
  onDone,
}: {
  token: string;
  q: InboxItem;
  language: ShopLanguage;
  onDone(): void;
}) {
  const w = shopWords(language);
  const { run, busy, error } = useAction();
  const [answer, setAnswer] = useState('');
  const [item, setItem] = useState('');
  const [price, setPrice] = useState('');
  async function send() {
    const quoted = item.trim().length >= 2 && Number(price) >= 1;
    const body = {
      token,
      questionId: q.id,
      answer,
      ...(quoted ? { price: { item: item.trim(), rupees: Number(price) } } : {}),
    };
    if ((await run('POST', '/shop-inbox/answer', body, z.unknown())) !== null) onDone();
  }
  return (
    <li className="mb-4 rounded-lg border border-black/10 bg-white/60 p-4">
      <p className="font-semibold">{q.question}</p>
      <p className="mb-2 text-sm text-[#6A7180]">
        {w('Asked {when}', {
          when: new Date(q.askedAt).toLocaleString(shopLocale(language), { timeZone: 'Asia/Kolkata' }),
        })}
      </p>
      <FormError message={error && w(error)} />
      <label className="block">
        {w('Your answer')}
        <textarea
          className="mt-1 block w-full"
          maxLength={1000}
          onChange={(e) => setAnswer(e.target.value)}
          placeholder={w('Double room ₹1,400 a night with breakfast, available today')}
          rows={2}
          value={answer}
        />
      </label>
      <div className="mt-2 flex flex-wrap gap-2">
        <label>
          {w('Price for (optional)')}
          <input className="mt-1 block" maxLength={160} onChange={(e) => setItem(e.target.value)} value={item} />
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
      <button
        className="button mt-2"
        disabled={busy || answer.trim().length < 2}
        onClick={() => void send()}
        type="button"
      >
        {w('Send to the customer')}
      </button>
    </li>
  );
}

/** Customer questions for this shop, and a way to hear about new ones on Telegram. */
export function ShopInbox({
  token,
  questions,
  telegram,
  language,
}: {
  token: string;
  questions: InboxItem[];
  telegram: boolean;
  language: ShopLanguage;
}) {
  const w = shopWords(language);
  const [open, setOpen] = useState(questions);
  const [answered, setAnswered] = useState(0);
  const { run, busy, error } = useAction();
  async function linkTelegram() {
    const result = await run('POST', '/shop-inbox/telegram', { token }, z.object({ url: z.string() }));
    if (result) window.location.href = result.url;
  }
  return (
    <section className="mb-10" aria-label={w('Questions from customers')}>
      <h2 className="mb-2 text-xl font-semibold">{w('Questions from customers')}</h2>
      <p className="mb-4 text-[#4A5160]">
        {w(
          "People asked Rugo about your shop. Your answer goes straight to them, with your shop's name. Rugo never shares who asked.",
        )}
      </p>
      {answered > 0 && <p className="mb-3">{w('Thank you! {n} answer(s) sent.', { n: answered })}</p>}
      {open.length === 0 ? (
        <p className="mb-4">{w('No questions waiting right now.')}</p>
      ) : (
        <ul>
          {open.map((q) => (
            <Answer
              key={q.id}
              token={token}
              q={q}
              language={language}
              onDone={() => {
                setOpen((all) => all.filter((x) => x.id !== q.id));
                setAnswered((n) => n + 1);
              }}
            />
          ))}
        </ul>
      )}
      {telegram ? (
        <div className="mt-2">
          <FormError message={error && w(error)} />
          <button className="button" disabled={busy} onClick={() => void linkTelegram()} type="button">
            {w('Get new questions on Telegram')}
          </button>
          <p className="mt-1 text-sm text-[#6A7180]">
            {w('Opens Telegram; press Start. Send /stop there to turn it off.')}
          </p>
        </div>
      ) : null}
    </section>
  );
}
