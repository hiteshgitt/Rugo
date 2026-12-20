import { describe, expect, it } from 'vitest';
import { createWebPrices, pageShowsPrice, parseOffers, WebSearchUnavailable, withoutOutliers } from './web-prices';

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
    if (url.includes('tavily')) return new Response(JSON.stringify({ results: hits }), { status: searchStatus });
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
        match: 'same',
      },
      {
        seller: 'croma.com',
        title: 'Voltas 1.5 Ton',
        priceInr: 36490,
        url: 'https://www.croma.com/voltas',
        note: null,
        match: 'same',
      },
    ]);
    expect(found.searches).toEqual(['Voltas 1.5 ton AC price in India buy online']);
    // The insecure result never reaches the model.
    expect(sent[1]?.body).not.toContain('insecure.example');
  });

  it('is off without a search key or when the free searches are used up, and copes with replies that are not JSON', async () => {
    await expect(createWebPrices({ apiKey: 'k', fetch: fake('').fn })('x')).rejects.toBeInstanceOf(
      WebSearchUnavailable,
    );
    await expect(createWebPrices({ apiKey: 'k', searchKey: 't', fetch: fake('', 432).fn })('x')).rejects.toBeInstanceOf(
      WebSearchUnavailable,
    );
    expect((await createWebPrices({ apiKey: 'k', searchKey: 't', fetch: fake('Sorry').fn })('x')).offers).toEqual([]);
    const empty = fake('{}', 200, []);
    expect((await createWebPrices({ apiKey: 'k', searchKey: 't', fetch: empty.fn })('x')).offers).toEqual([]);
    expect(empty.sent).toHaveLength(1);
  });

  it('compares a grocery list with one search per item on grocery stores and one read for all', async () => {
    const sent: { url: string; body: string }[] = [];
    const pages: Record<string, object[]> = {
      'Amul Taaza milk 1 L price': [
        { url: 'https://blinkit.com/prn/amul-taaza', title: 'Amul Taaza Toned Milk 1 L', content: '₹68 in 10 minutes' },
        { url: 'https://www.zeptonow.com/pn/amul', title: 'Amul Taaza 1 L', content: 'Price ₹67' },
      ],
      'Aashirvaad atta 5 kg price': [
        { url: 'https://www.bigbasket.com/pd/1', title: 'Aashirvaad Atta 10 kg', content: '₹455' },
      ],
    };
    const fn = (async (url: string, init: RequestInit) => {
      sent.push({ url, body: String(init.body) });
      if (url.includes('tavily')) {
        const { query } = JSON.parse(String(init.body)) as { query: string };
        return new Response(JSON.stringify({ results: pages[query] ?? [] }));
      }
      const reply = `{"offers":[{"item":0,"source":0,"title":"Amul Taaza 1 L","price_inr":68,"match":"same"},
        {"item":0,"source":1,"title":"Amul Taaza 1 L","price_inr":67,"match":"same"},
        {"item":1,"source":0,"title":"Aashirvaad Atta 10 kg","price_inr":455,"match":"similar"},
        {"item":1,"source":0,"title":"made up","price_inr":199,"match":"same"}]}`;
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: reply }] } }] }));
    }) as unknown as typeof fetch;
    const found = await createWebPrices({ apiKey: 'k', searchKey: 't', fetch: fn }).basket([
      'Amul Taaza milk 1 L',
      'Aashirvaad atta 5 kg',
    ]);
    expect(found.map((f) => f.offers.map((o) => [o.seller, o.priceInr, o.match]))).toEqual([
      [
        ['zeptonow.com', 67, 'same'],
        ['blinkit.com', 68, 'same'],
      ],
      [['bigbasket.com', 455, 'similar']],
    ]);
    // Two searches per item: the quick-commerce apps, then the other grocery stores.
    const searches = sent.filter((x) => x.url.includes('tavily'));
    expect(searches).toHaveLength(4);
    expect(JSON.parse(searches[0]?.body ?? '{}')).toMatchObject({
      include_domains: expect.arrayContaining(['blinkit.com']),
    });
    expect(sent.filter((x) => x.url.includes('generativelanguage'))).toHaveLength(1);
  });

  it('searches quick commerce on its own, so Flipkart and Amazon pages cannot crowd out Blinkit and Zepto', async () => {
    const sent: string[] = [];
    const flipkart = Array.from({ length: 8 }, (_, i) => ({
      url: `https://www.flipkart.com/mix-${i}`,
      title: `Mix ${i}`,
      content: `₹${300 + i}`,
    }));
    const quick = [
      { url: 'https://blinkit.com/prn/trail-mix', title: 'Trail Mix 400 g', content: 'Trail Mix 400 g ₹319' },
      { url: 'https://www.zeptonow.com/pn/farmley-mix', title: 'Farmley Mix 200 g', content: 'Farmley Mix ₹249' },
    ];
    const fn = (async (url: string, init: RequestInit) => {
      if (url.includes('tavily')) {
        const { include_domains: domains } = JSON.parse(String(init.body)) as { include_domains: string[] };
        sent.push(domains.join(','));
        return new Response(JSON.stringify({ results: domains.includes('blinkit.com') ? quick : flipkart }));
      }
      const reply = `{"offers":[{"source":0,"title":"Trail Mix 400 g","price_inr":319,"note":""},
        {"source":1,"title":"Farmley Mix 200 g","price_inr":249,"note":""},
        {"source":2,"title":"Mix 0","price_inr":300,"note":""}]}`;
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: reply }] } }] }));
    }) as unknown as typeof fetch;
    const found = await createWebPrices({ apiKey: 'k', searchKey: 't', fetch: fn })(
      'mixed dry fruits',
      undefined,
      'grocery',
    );
    expect(found.offers.map((o) => o.seller).sort()).toEqual(['blinkit.com', 'flipkart.com', 'zeptonow.com']);
    expect(sent).toEqual(['blinkit.com,zeptonow.com,swiggy.com', expect.stringContaining('flipkart.com')]);
    expect(sent[1]).not.toContain('blinkit.com');
  });

  it('lists stays in budget from pages about the town only, never a number repeated beside many hotels', async () => {
    const pages = [
      {
        url: 'https://www.goibibo.com/hotels/hotels-in-tuljapur',
        title: 'Hotels in Tuljapur',
        content: 'Parmeshwar Lodge ₹1,208 per night. Deals start at ₹1116. Sai Residency ₹2,400. 121 reviews',
      },
      {
        url: 'https://www.makemytrip.com/hotels/latur-hotels.html',
        title: 'Hotels in Latur',
        content: 'Latur Inn ₹900',
      },
    ];
    const reply = JSON.stringify({
      stays: [
        { source: 0, kind: 'hotel', name: 'Parmeshwar Lodge', price_inr: 1208 },
        { source: 0, kind: 'from', name: 'Hotels in Tuljapur', price_inr: 1116 },
        { source: 0, kind: 'hotel', name: 'Sai Residency', price_inr: 2400 },
        { source: 1, kind: 'hotel', name: 'Latur Inn', price_inr: 900 },
        ...['A', 'B', 'C'].map((n) => ({ source: 0, kind: 'hotel', name: n, price_inr: 121 })),
      ],
    });
    const fn = (async (url: string) =>
      url.includes('tavily')
        ? new Response(JSON.stringify({ results: pages }))
        : new Response(
            JSON.stringify({ candidates: [{ content: { parts: [{ text: reply }] } }] }),
          )) as unknown as typeof fetch;
    const found = await createWebPrices({ apiKey: 'k', searchKey: 't', fetch: fn }).stays('Tuljapur', 1500);
    expect(found.stays.map((x) => [x.kind, x.name, x.priceInr, x.seller])).toEqual([
      ['from', 'Hotels in Tuljapur', 1116, 'goibibo.com'],
      ['hotel', 'Parmeshwar Lodge', 1208, 'goibibo.com'],
    ]);
  });

  it('reads offers whether the model wraps them or not', () => {
    expect(parseOffers('{"offers":[{"source":1}]}')).toEqual({ offers: [{ source: 1 }] });
    expect(parseOffers('[\n {"item":0,"source":2}\n]')).toEqual({ offers: [{ item: 0, source: 2 }] });
    expect(parseOffers('Here: {"offers":[]} done')).toEqual({ offers: [] });
    expect(parseOffers('no idea')).toEqual({});
  });

  it('drops exact-match prices far from the others, usually multi-packs', () => {
    const o = (priceInr: number, match: 'same' | 'similar' = 'same') =>
      ({ seller: 's', title: 't', priceInr, url: 'https://x', note: null, match }) as const;
    expect(withoutOutliers([o(30), o(28), o(31), o(280), o(12), o(90, 'similar')]).map((x) => x.priceInr)).toEqual([
      30, 28, 31, 90,
    ]);
    expect(withoutOutliers([o(30), o(280)])).toHaveLength(2);
  });

  it('finds a price on a page only as a whole number', () => {
    expect(pageShowsPrice('Now ₹33,990.00', 33990)).toBe(true);
    expect(pageShowsPrice('Rs. 1,23,450 only', 123450)).toBe(true);
    expect(pageShowsPrice('₹133990', 33990)).toBe(false);
    expect(pageShowsPrice('₹33,9901', 33990)).toBe(false);
    expect(pageShowsPrice('was 2.33990', 33990)).toBe(false);
    expect(pageShowsPrice('Tata salt ₹28.50', 28.5)).toBe(true);
    expect(pageShowsPrice('Tata salt ₹28.5', 28.5)).toBe(true);
    expect(pageShowsPrice('Tata salt ₹28.55', 28.5)).toBe(false);
    expect(pageShowsPrice('₹12.75 off', 12.75)).toBe(true);
  });
});
