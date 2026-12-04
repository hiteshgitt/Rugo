import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SHOP_PHRASES, shopWords } from '../../apps/web/src/components/shop-words';

const files = ['shop-inbox.tsx', 'shop-price-list.tsx', 'shop-language.tsx'].map((f) =>
  readFileSync(new URL(`../../apps/web/src/components/${f}`, import.meta.url), 'utf8'),
);
files.push(readFileSync(new URL('../../apps/web/src/app/p/[token]/page.tsx', import.meta.url), 'utf8'));

describe("the shop page's words", () => {
  it('has every phrase in Hindi and Marathi', () => {
    expect(Object.keys(SHOP_PHRASES.mr).sort()).toEqual(Object.keys(SHOP_PHRASES.hi).sort());
    const used = files.flatMap((f) =>
      [...f.matchAll(/\bw\(\s*(['"`])((?:(?!\1).)+)\1/gs)].map((m) => m[2]?.replace(/\\'/g, "'") ?? ''),
    );
    expect(used.length).toBeGreaterThan(25);
    for (const phrase of used) expect(SHOP_PHRASES.hi, phrase).toHaveProperty([phrase]);
  });
  it('fills in placeholders and leaves unknown text in English', () => {
    expect(shopWords('mr')('Save {n} prices', { n: 3 })).toBe('3 किमती जतन करा');
    expect(shopWords('hi')('Something new')).toBe('Something new');
  });
});
