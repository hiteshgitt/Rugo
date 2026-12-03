import { describe, expect, it } from 'vitest';
import { createPriceReader, ReaderBusy } from './price-reader';

const gemini = (text: string, status = 200) => {
  const sent: string[] = [];
  const fn = (async (_url: string, init: RequestInit) => {
    sent.push(String(init.body));
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), { status });
  }) as unknown as typeof fetch;
  return { fn, sent };
};

describe('reading prices from a bill or price list', () => {
  it('keeps items with sane prices and drops anything that looks like a phone number', async () => {
    const { fn, sent } = gemini(
      JSON.stringify({
        shop: 'Sai Kirana, call 98765 43210',
        area: 'Baner',
        date: '2026-11-30',
        items: [
          { item: 'Amul Taaza milk 1 L', price_inr: 68 },
          { item: 'Tata salt 1 kg', price_inr: '₹28.50' },
          { item: 'x', price_inr: 5 },
          { item: 'Free bag', price_inr: 0 },
          { item: 'Delivery', price_inr: 'abc' },
        ],
      }),
    );
    const read = await createPriceReader({ apiKey: 'k', fetch: fn })('bill', {
      image: { mimeType: 'image/jpeg', base64: 'AAAA' },
    });
    expect(read).toEqual({
      shop: 'Sai Kirana, call',
      area: 'Baner',
      date: '2026-11-30',
      items: [
        { item: 'Amul Taaza milk 1 L', priceInr: 68 },
        { item: 'Tata salt 1 kg', priceInr: 28.5 },
      ],
    });
    expect(sent[0]).toContain('inline_data');
  });

  it('reads typed lists, copes with replies that are not JSON, and says when Gemini is busy', async () => {
    const typed = gemini('{"shop":"","area":"","date":"30/11","items":[{"item":"Gas refill","price_inr":2500}]}');
    expect(await createPriceReader({ apiKey: 'k', fetch: typed.fn })('list', { text: 'Gas refill 2500' })).toEqual({
      shop: null,
      area: null,
      date: null,
      items: [{ item: 'Gas refill', priceInr: 2500 }],
    });
    expect(typed.sent[0]).toContain('Gas refill 2500');
    expect((await createPriceReader({ apiKey: 'k', fetch: gemini('no idea').fn })('list', { text: 'x' })).items).toEqual(
      [],
    );
    await expect(
      createPriceReader({ apiKey: 'k', fetch: gemini('', 429).fn })('list', { text: 'x' }),
    ).rejects.toBeInstanceOf(ReaderBusy);
  });
});
