'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { z } from 'zod';
import { FormError } from './form-parts';
import { ShopLanguageSelect } from './shop-language';
import type { ShopLanguage } from './shop-words';
import { useAction } from './use-action';

/** Make a private link for one shop to send its prices. The link is shown once: copy it and send it to the shop. */
export function ShopLinkForm() {
  const router = useRouter();
  const { run, busy, error } = useAction();
  const [shop, setShop] = useState('');
  const [area, setArea] = useState('');
  const [pinCode, setPinCode] = useState('');
  const [language, setLanguage] = useState<ShopLanguage>('mr');
  const [url, setUrl] = useState<string | null>(null);
  async function create() {
    const body = { shop, pinCode, language, ...(area.trim() ? { area } : {}) };
    const result = await run('POST', '/shop-links', body, z.object({ url: z.string() }));
    if (result) {
      setUrl(result.url);
      setShop('');
      setArea('');
      setPinCode('');
      router.refresh();
    }
  }
  return (
    <div className="mb-6">
      <FormError message={error} />
      <div className="flex flex-wrap items-end gap-2">
        <label>
          Shop name
          <input className="mt-1 block" maxLength={120} onChange={(e) => setShop(e.target.value)} value={shop} />
        </label>
        <label>
          Area (optional)
          <input className="mt-1 block" maxLength={80} onChange={(e) => setArea(e.target.value)} value={area} />
        </label>
        <label>
          PIN code
          <input
            className="mt-1 block w-28"
            inputMode="numeric"
            maxLength={6}
            onChange={(e) => setPinCode(e.target.value.replace(/\D/g, ''))}
            value={pinCode}
          />
        </label>
        <ShopLanguageSelect onChange={setLanguage} value={language} />
        <button
          className="button"
          disabled={busy || shop.trim().length < 2 || pinCode.length !== 6}
          onClick={() => void create()}
          type="button"
        >
          Make link
        </button>
      </div>
      {url ? (
        <p className="mt-3 rounded border border-[#2F7D62] p-3" role="status">
          Send this link to the shop. It is shown only once: <code className="break-all select-all">{url}</code>
        </p>
      ) : null}
    </div>
  );
}

/** A small action button that refreshes the page when it worked. */
export function PriceBookAction({ path, label, confirmLabel }: { path: string; label: string; confirmLabel: string }) {
  const router = useRouter();
  const { run, busy, error } = useAction();
  const [sure, setSure] = useState(false);
  return (
    <span>
      {error ? <span className="mr-2 text-[#B3261E]">{error}</span> : null}
      <button
        className="underline"
        disabled={busy}
        onClick={async () => {
          if (!sure) return setSure(true);
          if ((await run('POST', path, {}, z.unknown())) !== null) router.refresh();
        }}
        type="button"
      >
        {sure ? confirmLabel : label}
      </button>
    </span>
  );
}
