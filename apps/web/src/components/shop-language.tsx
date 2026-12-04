'use client';

import { useRouter } from 'next/navigation';
import { z } from 'zod';
import { useAction } from './use-action';
import { LANGUAGE_NAMES, shopWords, type ShopLanguage } from './shop-words';

/** The shop picks its language; its page and Telegram messages follow. */
export function ShopLanguagePicker({ token, language }: { token: string; language: ShopLanguage }) {
  const router = useRouter();
  const { run, busy } = useAction();
  async function pick(next: ShopLanguage) {
    if ((await run('POST', '/shop-inbox/language', { token, language: next }, z.unknown())) !== null) router.refresh();
  }
  return (
    <nav aria-label={shopWords(language)('Language')} className="mb-6 flex gap-2 text-sm">
      {(Object.keys(LANGUAGE_NAMES) as ShopLanguage[]).map((l) => (
        <button
          aria-pressed={l === language}
          className={l === language ? 'button' : 'underline'}
          disabled={busy || l === language}
          key={l}
          lang={l}
          onClick={() => void pick(l)}
          type="button"
        >
          {LANGUAGE_NAMES[l]}
        </button>
      ))}
    </nav>
  );
}

/** Staff choose the shop's language when making its link (Marathi first: most Pune shops). */
export function ShopLanguageSelect({ value, onChange }: { value: ShopLanguage; onChange(l: ShopLanguage): void }) {
  return (
    <label>
      Shop&apos;s language
      <select className="mt-1 block" onChange={(e) => onChange(e.target.value as ShopLanguage)} value={value}>
        {(Object.keys(LANGUAGE_NAMES) as ShopLanguage[]).map((l) => (
          <option key={l} value={l}>
            {LANGUAGE_NAMES[l]}
          </option>
        ))}
      </select>
    </label>
  );
}
