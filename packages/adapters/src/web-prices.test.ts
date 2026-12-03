import { describe, expect, it } from 'vitest';
import { createWebPrices, pageShowsPrice, WebSearchUnavailable } from './web-prices';

const results = [
  {
    url: 'https://www.amazon.in/voltas-ac',
    title: 'Voltas 1.5 Ton 3 Star Inverter Split AC',
    content: 'Deal price ₹33,990.00 M.R.P. ₹67,990 Free delivery',
  },
  { url: 'https://www.croma.com/voltas', title: 'Voltas 1.5 Ton', content: 'Price ₹36490 inclusive of taxes' },
  { url: 'http://insecure.example/x', title: 'x', content: '₹100' },
];

/** Tavily first, then Gemini; records what was sent. */
function fake(reply: string, searchStatus = 200, hits: object[] = results) {
  const sent: { url: string; body: string }[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    sent.push({ url, body: String(init.body) });
    if (url.includes('tavily'))
      return new Response(JSON.stringify({ results: hits }), { status: searchStatus });
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: reply }] } }] }));
  }) as unknown as typeof fetch;
  return { fn, sent };
}

describe('online prices', () => {
  it('keeps only prices written on the page the search returned, cheapest first, linked to that page', async () => {
    const { fn, sent } = fake(`{"offers":[
      {"source":1,"title":"Voltas 1.5 Ton","price_inr":36490,"note":""},
      {"source":0,"title":"Voltas 1.5 Ton 3 Star","price_inr":"₹33,990","note":"Free delivery"},
      {"source":0,"title":"same page twice","price_inr":33990,"note":""},
      {"source":1,"title":"made-up price","price_inr":31000,"note":""},
      {"source":9,"title":"no such result","price_inr":100,"note":""}]}`);
    const found = await createWebPrices({ apiKey: 'k', searchKey: 't', fetch: fn })('Voltas 1.5 ton AC');
    expect(found.offers).toEqual([
      {
        seller: 'amazon.in',
        title: 'Voltas 1.5 Ton 3 Star',
        priceInr: 33990,
        url: 'https://www.amazon.in/voltas-ac',
        note: 'Free delivery',
      },
      { seller: 'croma.com', title: 'Voltas 1.5 Ton', priceInr: 36490, url: 'https://www.croma.com/voltas', note: null },
    ]);
    expect(found.searches).toEqual(['Voltas 1.5 ton AC price in India buy online']);
    // The insecure result never reaches the model.
    expect(sent[1]?.body).not.toContain('insecure.example');
  });

  it('is off without a search key or when the free searches are used up, and copes with replies that are not JSON', async () => {
    await expect(createWebPrices({ apiKey: 'k', fetch: fake('').fn })('x')).rejects.toBeInstanceOf(WebSearchUnavailable);
    await expect(
      createWebPrices({ apiKey: 'k', searchKey: 't', fetch: fake('', 432).fn })('x'),
    ).rejects.toBeInstanceOf(WebSearchUnavailable);
    expect((await createWebPrices({ apiKey: 'k', searchKey: 't', fetch: fake('Sorry').fn })('x')).offers).toEqual([]);
    const empty = fake('{}', 200, []);
    expect((await createWebPrices({ apiKey: 'k', searchKey: 't', fetch: empty.fn })('x')).offers).toEqual([]);
    expect(empty.sent).toHaveLength(1);
  });

  it('finds a price on a page only as a whole number', () => {
    expect(pageShowsPrice('Now ₹33,990.00', 33990)).toBe(true);
    expect(pageShowsPrice('Rs. 1,23,450 only', 123450)).toBe(true);
    expect(pageShowsPrice('₹133990', 33990)).toBe(false);
    expect(pageShowsPrice('₹33,9901', 33990)).toBe(false);
    expect(pageShowsPrice('was 2.33990', 33990)).toBe(false);
  });
});
