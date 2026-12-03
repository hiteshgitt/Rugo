/**
 * Current online prices in India, on free tiers only: Tavily's web search finds the pages (1,000 free searches a
 * month), then Gemini (free tier, no tools) reads only what those pages said. An offer is kept only when its price
 * appears word for word in the page text the search returned, and it links to that page: the model may not invent
 * a seller, a price or a link. Groceries search the quick-commerce and grocery stores only, and a whole list is
 * read in one Gemini call.
 */
export interface WebOffer {
  seller: string;
  title: string;
  priceInr: number;
  url: string;
  note: string | null;
  /** `similar`: another size or variant of the same kind of product; the title says which. */
  match: 'same' | 'similar';
}
export interface WebPrices {
  offers: WebOffer[];
  /** What was searched, shown with the results. */
  searches: string[];
  checkedAt: string;
}

/** No search key, or the free monthly searches are used up: Rugo says it cannot check online prices. */
export class WebSearchUnavailable extends Error {}

interface SearchHit {
  url: string;
  title: string;
  content: string;
}

/** Quick commerce and online grocery in India. */
export const GROCERY_STORES = [
  'blinkit.com',
  'zeptonow.com',
  'bigbasket.com',
  'swiggy.com',
  'flipkart.com',
  'jiomart.com',
  'amazon.in',
  'dmart.in',
];

const domain = (s: string) =>
  s
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0]
    ?.trim() ?? '';

/** True when `price` is written on the page, as 33990, 33,990 or 33,990.00, and not as part of a longer number. */
export function pageShowsPrice(text: string, price: number): boolean {
  const plain = text.replace(/(\d),(?=\d)/g, '$1');
  const [whole, cents = '00'] = price.toFixed(2).split('.');
  const fraction = cents === '00' ? '' : cents.endsWith('0') ? `\\.${cents[0]}0?` : `\\.${cents}`;
  return new RegExp(`(?<![\\d.])${whole}${fraction}(?!\\d|,\\d)`).test(plain);
}

const PROMPT = (lists: { item: string; hits: SearchHit[] }[]) => `Prices in India. For each item below there are
web search results, numbered. Use only what they say.
${lists
  .map(
    ({ item, hits }, i) =>
      `=== ITEM ${i}: ${item}\n${hits.map((h, j) => `[${i}.${j}] ${h.url}\n${h.title}\n${h.content}`).join('\n\n')}`,
  )
  .join('\n\n')}

Reply with JSON only, no other text:
{"offers":[{"item":0,"source":0,"title":"product name and size as written in that result","price_inr":123,"match":"same","note":"offer or delivery detail, or empty"}]}
Rules: "match" is "same" when brand, variant and size match the item, "similar" for the same kind of product in
another brand or size (the title must then say the size). Skip anything else. Only a selling price written in that
numbered result: no MRP, no EMI, no price per kg or litre, no prices you know from elsewhere. At most one offer per
result. If none, reply {"offers":[]}.`;

export function createWebPrices({
  apiKey,
  searchKey,
  model = 'gemini-3.5-flash-lite',
  fetch: fetchFn = fetch,
}: {
  /** Gemini, for reading the results. */
  apiKey: string;
  /** Tavily. Without it, online prices are off. */
  searchKey?: string | undefined;
  model?: string;
  fetch?: typeof fetch;
}) {
  if (!apiKey) throw new Error('GEMINI_API_KEY is required');

  const search = async (item: string, grocery: boolean, signal?: AbortSignal) => {
    if (!searchKey) throw new WebSearchUnavailable('no search key');
    const query = grocery ? `${item.slice(0, 160)} price` : `${item.slice(0, 160)} price in India buy online`;
    const searched = await fetchFn('https://api.tavily.com/search', {
      method: 'POST',
      ...(signal ? { signal } : {}),
      headers: { 'content-type': 'application/json', authorization: `Bearer ${searchKey}` },
      body: JSON.stringify({
        query,
        search_depth: 'basic',
        max_results: grocery ? 10 : 8,
        include_answer: false,
        ...(grocery ? { include_domains: GROCERY_STORES } : {}),
      }),
    });
    // 401 bad key, 429 too fast, 432/433 free searches used up.
    if ([401, 403, 429, 432, 433].includes(searched.status))
      throw new WebSearchUnavailable(`search status ${searched.status}`);
    if (!searched.ok) throw new Error(`Search returned ${searched.status}`);
    const hits = (((await searched.json()) as { results?: Partial<SearchHit>[] }).results ?? [])
      .filter((h): h is SearchHit => typeof h.url === 'string' && h.url.startsWith('https://') && !!h.content)
      .map((h) => ({ url: h.url, title: String(h.title ?? '').slice(0, 200), content: h.content.slice(0, 1200) }))
      .slice(0, 10);
    return { query, hits };
  };

  /** One Gemini call reads the results for every item; only prices written on the result's page survive. */
  const read = async (lists: { item: string; hits: SearchHit[] }[], signal?: AbortSignal): Promise<WebOffer[][]> => {
    const found: WebOffer[][] = lists.map(() => []);
    if (!lists.some((l) => l.hits.length)) return found;
    const response = await fetchFn(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        ...(signal ? { signal } : {}),
        headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: PROMPT(lists) }] }],
          generationConfig: { temperature: 0, responseMimeType: 'application/json' },
        }),
      },
    );
    if (!response.ok) throw new Error(`Gemini returned ${response.status}`);
    const body = (await response.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    const text = (body.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? '').join('');
    let parsed: {
      offers?: { item?: unknown; source?: unknown; title?: unknown; price_inr?: unknown; note?: unknown; match?: unknown }[];
    } = {};
    try {
      parsed = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)) as typeof parsed;
    } catch {
      parsed = {};
    }
    const used = new Set<string>();
    for (const o of Array.isArray(parsed.offers) ? parsed.offers : []) {
      const i = Number(o.item ?? 0);
      const j = Number(o.source);
      const hit = Number.isInteger(i) && Number.isInteger(j) ? lists[i]?.hits[j] : undefined;
      const price = typeof o.price_inr === 'number' ? o.price_inr : Number(String(o.price_inr).replace(/[^\d.]/g, ''));
      if (!hit || used.has(`${i}.${j}`) || !Number.isFinite(price) || price < 1 || price > 10_000_000) continue;
      const rounded = Math.round(price * 100) / 100;
      // The price must be on the page the search returned, or it is not shown.
      if (!pageShowsPrice(`${hit.title}\n${hit.content}`, rounded)) continue;
      used.add(`${i}.${j}`);
      found[i]?.push({
        seller: domain(hit.url),
        title: typeof o.title === 'string' && o.title.trim() ? o.title.trim().slice(0, 160) : hit.title,
        priceInr: rounded,
        url: hit.url,
        note: typeof o.note === 'string' && o.note.trim() ? o.note.trim().slice(0, 120) : null,
        match: o.match === 'similar' ? 'similar' : 'same',
      });
    }
    return found.map((offers) => offers.sort((a, b) => a.priceInr - b.priceInr).slice(0, 8));
  };

  /** One item. `grocery` searches quick-commerce and grocery stores only. */
  const prices = async (item: string, signal?: AbortSignal, grocery = false): Promise<WebPrices> => {
    const { query, hits } = await search(item, grocery, signal);
    const [offers = []] = await read([{ item, hits }], signal);
    return { offers, searches: [query], checkedAt: new Date().toISOString() };
  };
  /** A whole grocery list: one search per item (a few at a time), then one read for all of them. */
  prices.basket = async (items: string[], signal?: AbortSignal): Promise<WebPrices[]> => {
    const searched: { query: string; hits: SearchHit[] }[] = [];
    for (let k = 0; k < items.length; k += 4) {
      searched.push(
        ...(await Promise.all(
          items.slice(k, k + 4).map((item) =>
            search(item, true, signal).catch((e: unknown) => {
              if (e instanceof WebSearchUnavailable) throw e;
              return { query: item, hits: [] as SearchHit[] };
            }),
          ),
        )),
      );
    }
    const offers = await read(
      items.map((item, i) => ({ item, hits: searched[i]?.hits ?? [] })),
      signal,
    );
    const checkedAt = new Date().toISOString();
    return items.map((_, i) => ({ offers: offers[i] ?? [], searches: [searched[i]?.query ?? ''], checkedAt }));
  };
  return prices;
}
export type WebPriceSearch = ReturnType<typeof createWebPrices>;
