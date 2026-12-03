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

/** Price trackers and review sites: they are not where you buy, and their prices are often old. */
const NOT_SELLERS = ['pricehistory.app', 'mysmartprice.com', 'gadgets360.com', 'smartprix.com', 'pricebefore.com',
  '91mobiles.com', 'pricee.com', 'buyhatke.com', 'keepa.com', 'youtube.com', 'reddit.com', 'quora.com'];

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
{"offers":[{"item":0,"source":0,"title":"product name and pack size as written in that result","price_inr":123,"match":"same","note":"offer or delivery detail, or empty"}]}
Rules:
- "same": the result clearly shows the same brand, the same product and the same pack size as the item (1 L is
  not 500 ml, 1 kg is not a pack of 2 or 5 kg). If the size is not shown, it is not "same".
- "similar": the same product in another size or pack, or the same type of product from another brand in the same
  size (e.g. another toned milk 1 L). Never a different type of product (flavoured milk is not milk, rock salt is
  not iodised salt, pomace oil is not sunflower oil).
- Each result is one product page: its product is the one in its address and title. The page text also shows
  ads ("AD"), "similar products" and other items with their own prices: ignore those. Use only the price shown
  for the page's own product, and skip the result if you cannot tell which price that is.
- Skip anything else.
- Only a selling price written in that numbered result for that pack: no MRP, no EMI, no price per kg or litre,
  no prices you know from elsewhere. At most one offer per result. If none, reply {"offers":[]}.`;

/** The reply's shape, enforced by Gemini. */
const OFFERS_SCHEMA = {
  type: 'OBJECT',
  properties: {
    offers: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          item: { type: 'INTEGER' },
          source: { type: 'INTEGER' },
          title: { type: 'STRING' },
          price_inr: { type: 'NUMBER' },
          match: { type: 'STRING', enum: ['same', 'similar'] },
          note: { type: 'STRING' },
        },
        required: ['item', 'source', 'title', 'price_inr', 'match'],
      },
    },
  },
  required: ['offers'],
};

/** `{"offers":[...]}`, or a bare list of offers, possibly with text around it. */
export function parseOffers(text: string): { offers?: unknown[] } {
  const attempt = (raw: string): unknown => {
    try {
      return JSON.parse(raw);
    } catch {
      return undefined;
    }
  };
  const value =
    attempt(text.trim()) ??
    attempt(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)) ??
    attempt(text.slice(text.indexOf('['), text.lastIndexOf(']') + 1));
  if (Array.isArray(value)) return { offers: value };
  if (value && typeof value === 'object' && Array.isArray((value as { offers?: unknown }).offers))
    return { offers: (value as { offers: unknown[] }).offers };
  return {};
}

/**
 * "Same" prices far from the others are usually a multi-pack or a wrong page: with three or more, drop those under
 * half or over 1.6 times the median. Similar ones are kept, as they are shown as similar with their size.
 */
export function withoutOutliers(offers: WebOffer[]): WebOffer[] {
  const same = offers.filter((o) => o.match === 'same').map((o) => o.priceInr).sort((a, b) => a - b);
  if (same.length < 3) return offers;
  const median = same[Math.floor(same.length / 2)] ?? 0;
  return offers.filter((o) => o.match !== 'same' || (o.priceInr >= median / 2 && o.priceInr <= median * 1.6));
}

export function createWebPrices({
  apiKey,
  searchKey,
  model = 'gemini-3.5-flash-lite',
  fallbackModel = 'gemini-flash-lite-latest',
  retryDelayMs = 1500,
  fetch: fetchFn = fetch,
}: {
  /** Gemini, for reading the results. */
  apiKey: string;
  fallbackModel?: string;
  retryDelayMs?: number;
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
      .filter((h) => !NOT_SELLERS.some((d) => domain(h.url) === d || domain(h.url).endsWith(`.${d}`)))
      .map((h) => ({ url: h.url, title: String(h.title ?? '').slice(0, 200), content: h.content.slice(0, 1200) }))
      .slice(0, 10);
    return { query, hits };
  };

  /** One Gemini call reads the results for every item; only prices written on the result's page survive. */
  const read = async (lists: { item: string; hits: SearchHit[] }[], signal?: AbortSignal): Promise<WebOffer[][]> => {
    const found: WebOffer[][] = lists.map(() => []);
    if (!lists.some((l) => l.hits.length)) return found;
    // The free tier is sometimes busy (503) or briefly limited (429): try again, then the other free model.
    let response: Response | null = null;
    for (const [n, m] of [model, model, fallbackModel].entries()) {
      if (n) await new Promise((r) => setTimeout(r, retryDelayMs));
      response = await fetchFn(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent`,
        {
          method: 'POST',
          ...(signal ? { signal } : {}),
          headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: PROMPT(lists) }] }],
            generationConfig: { temperature: 0, responseMimeType: 'application/json', responseSchema: OFFERS_SCHEMA },
          }),
        },
      );
      if (response.status !== 503 && response.status !== 429) break;
    }
    if (!response) throw new Error('Gemini did not answer');
    if (!response.ok) throw new Error(`Gemini returned ${response.status}`);
    const body = (await response.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    const text = (body.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? '').join('');
    let parsed: {
      offers?: { item?: unknown; source?: unknown; title?: unknown; price_inr?: unknown; note?: unknown; match?: unknown }[];
    } = {};
    parsed = parseOffers(text) as typeof parsed;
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
    return found.map((offers) => withoutOutliers(offers).sort((a, b) => a.priceInr - b.priceInr).slice(0, 8));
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
