'use client';

import { useState } from 'react';
import { z } from 'zod';
import { FormError } from './form-parts';
import { ShopLanguageSelect } from './shop-language';
import type { ShopLanguage } from './shop-words';
import { useAction } from './use-action';

/** The WhatsApp invitation, in the shop's language. */
const INVITE: Record<ShopLanguage, (shop: string, url: string) => string> = {
  en: (shop, url) =>
    `Namaskar! Rugo customers ask about ${shop}. Answer their questions and share your prices here, free: ${url}`,
  hi: (shop, url) => `नमस्ते! Rugo के ग्राहक ${shop} के बारे में पूछते हैं। उनके सवालों के जवाब दें और अपने दाम यहाँ मुफ़्त में बताएँ: ${url}`,
  mr: (shop, url) =>
    `नमस्कार! Rugo चे ग्राहक ${shop} बद्दल विचारतात. त्यांच्या प्रश्नांची उत्तरे द्या आणि तुमच्या किमती इथे मोफत कळवा: ${url}`,
};

/**
 * Staff invite a business a caller asked about: one private link where it answers customers' questions itself (free,
 * no calls) and keeps its prices up to date. Share it on WhatsApp from your own phone after you have spoken to them.
 */
export function InviteShop({ placeId, shop, pinCode }: { placeId: string; shop: string; pinCode: string | null }) {
  const { run, busy, error } = useAction();
  const [pin, setPin] = useState(pinCode ?? '');
  const [language, setLanguage] = useState<ShopLanguage>('mr');
  const [url, setUrl] = useState<string | null>(null);
  async function invite() {
    const result = await run(
      'POST',
      '/shop-links',
      { shop: shop.slice(0, 120), pinCode: pin, placeId, language },
      z.object({ url: z.string() }),
    );
    if (result) setUrl(result.url);
  }
  if (url) {
    const message = INVITE[language](shop, url);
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
      <ShopLanguageSelect onChange={setLanguage} value={language} />
      <button className="button" disabled={busy || pin.length !== 6} onClick={() => void invite()} type="button">
        Invite this business to answer in Rugo
      </button>
    </div>
  );
}
