'use client';

import { useState } from 'react';
import { z } from 'zod';
import { FormError } from './form-parts';
import { shopWords, type ShopLanguage } from './shop-words';
import { useAction } from './use-action';

const read = z.object({ items: z.array(z.object({ item: z.string(), priceInr: z.number() })) });
type Row = { item: string; price: string };

/** A photo, shrunk to at most 1600 px so it uploads quickly on a phone. */
async function photo(file: File): Promise<{ mimeType: 'image/jpeg'; base64: string }> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const url = canvas.toDataURL('image/jpeg', 0.8);
  return { mimeType: 'image/jpeg', base64: url.slice(url.indexOf(',') + 1) };
}

/** Rate card photo or typed list → Rugo reads it → the shop checks every line → saved. */
export function ShopPriceList({ token, language }: { token: string; language: ShopLanguage }) {
  const w = shopWords(language);
  const { run, busy, error } = useAction();
  const [typed, setTyped] = useState('');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [saved, setSaved] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function readFrom(source: unknown) {
    setProblem(null);
    const result = await run('POST', '/shop-prices/read', { token, source }, read);
    if (!result) return;
    if (!result.items.length)
      return setProblem(w('Rugo could not find prices in that. Try a clearer photo or type them.'));
    setRows(result.items.map((i) => ({ item: i.item, price: String(i.priceInr) })));
  }
  async function save() {
    const items = (rows ?? [])
      .filter((r) => r.item.trim().length >= 2 && Number(r.price) >= 1)
      .map((r) => ({ item: r.item.trim(), priceInr: Number(r.price) }));
    const result = await run('POST', '/shop-prices', { token, items }, z.object({ added: z.number() }));
    if (result) setSaved(result.added);
  }
  const edit = (i: number, change: Partial<Row>) =>
    setRows((all) => (all ?? []).map((r, j) => (j === i ? { ...r, ...change } : r)));

  if (saved !== null)
    return (
      <div role="status">
        <p className="text-lg font-semibold">{w('Thank you. {n} prices saved.', { n: saved })}</p>
        <p className="mt-2">{w('Rugo will tell people near you. Open this link again whenever your prices change.')}</p>
        <button className="button mt-4" onClick={() => (setSaved(null), setRows(null), setTyped(''))} type="button">
          {w('Send more prices')}
        </button>
      </div>
    );

  if (rows)
    return (
      <div>
        <h2 className="mb-2 text-lg font-semibold">{w('Check your prices')}</h2>
        <p className="mb-3 text-sm text-[#4A5160]">
          {w('Correct anything Rugo read wrongly. Remove what you do not sell.')}
        </p>
        <FormError message={error && w(error)} />
        <ul className="space-y-2">
          {rows.map((r, i) => (
            <li className="flex gap-2" key={i}>
              <input
                aria-label={w('Item')}
                className="min-w-0 flex-1"
                maxLength={160}
                onChange={(e) => edit(i, { item: e.target.value })}
                value={r.item}
              />
              <label className="flex items-center gap-1">
                ₹
                <input
                  aria-label={w('Price in rupees')}
                  className="w-24"
                  inputMode="decimal"
                  onChange={(e) => edit(i, { price: e.target.value.replace(/[^\d.]/g, '') })}
                  value={r.price}
                />
              </label>
              <button
                aria-label={w('Remove {item}', { item: r.item })}
                className="px-2"
                onClick={() => setRows((all) => (all ?? []).filter((_, j) => j !== i))}
                type="button"
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            className="button"
            disabled={rows.length >= 60}
            onClick={() => setRows((all) => [...(all ?? []), { item: '', price: '' }])}
            type="button"
          >
            {w('Add a line')}
          </button>
          <button className="button" disabled={busy || !rows.length} onClick={() => void save()} type="button">
            {busy ? w('Saving…') : w('Save {n} prices', { n: rows.length })}
          </button>
        </div>
      </div>
    );

  return (
    <div>
      <FormError message={error ? w(error) : problem} />
      <label className="button inline-block cursor-pointer">
        {busy ? w('Reading…') : w('Take or upload a photo of your rate card')}
        <input
          accept="image/*"
          capture="environment"
          className="sr-only"
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file)
              void photo(file).then(
                (image) => readFrom({ image }),
                () => setProblem(w('Could not open that photo.')),
              );
          }}
          type="file"
        />
      </label>
      <p className="my-4 text-sm text-[#4A5160]">{w('Or type them, one per line, like “Amul milk 1 L - 68”.')}</p>
      <textarea
        aria-label={w('Your prices')}
        className="block w-full"
        maxLength={6000}
        onChange={(e) => setTyped(e.target.value)}
        rows={6}
        value={typed}
      />
      <button
        className="button mt-2"
        disabled={busy || typed.trim().length < 3}
        onClick={() => void readFrom({ text: typed })}
        type="button"
      >
        {busy ? w('Reading…') : w('Next')}
      </button>
    </div>
  );
}
