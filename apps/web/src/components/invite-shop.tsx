'use client';

import { useState } from 'react';
import { z } from 'zod';
import { FormError } from './form-parts';
import { useAction } from './use-action';

/**
 * Staff invite a business a caller asked about: one private link where it answers customers' questions itself (free,
 * no calls) and keeps its prices up to date. Share it on WhatsApp from your own phone after you have spoken to them.
 */
export function InviteShop({ placeId, shop, pinCode }: { placeId: string; shop: string; pinCode: string | null }) {
  const { run, busy, error } = useAction();
  const [pin, setPin] = useState(pinCode ?? '');
  const [url, setUrl] = useState<string | null>(null);
  async function invite() {
    const result = await run(
      'POST',
      '/shop-links',
      { shop: shop.slice(0, 120), pinCode: pin, placeId },
      z.object({ url: z.string() }),
    );
    if (result) setUrl(result.url);
  }
  if (url) {
    const message = `Namaskar! Rugo customers ask about ${shop}. Answer their questions and share your prices here, free: ${url}`;
    return (
      <div className="mt-2 rounded border border-ink/20 p-3 text-sm">
        <p className="mb-1">Private link for {shop} (shown once; anyone with it can answer as this shop):</p>
        <p className="mb-2 break-all font-mono">{url}</p>
        <a
          className="underline"
          href={`https://wa.me/?text=${encodeURIComponent(message)}`}
          rel="noreferrer"
          target="_blank"
        >
          Share on WhatsApp
        </a>
      </div>
    );
  }
  return (
    <div className="mt-2 flex flex-wrap items-end gap-2 text-sm">
      <FormError message={error} />
      <label>
        Shop PIN code
        <input
          className="mt-1 block w-28"
          inputMode="numeric"
          maxLength={6}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
          value={pin}
        />
      </label>
      <button className="button" disabled={busy || pin.length !== 6} onClick={() => void invite()} type="button">
        Invite this business to answer in Rugo
      </button>
    </div>
  );
}
