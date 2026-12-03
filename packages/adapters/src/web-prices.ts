/**
 * Current online prices in India for a product or service, on free tiers only: Tavily's web search finds the pages
 * (1,000 free searches a month), then Gemini (free tier, no tools) reads only what those pages said. An offer is kept
 * only when its price appears word for word in the page text the search returned, and it links to that page: the
 * model may not invent a seller, a price or a link.
 */
export interface WebOffer {
  seller: string;
  title: string;
  priceInr: number;
  url: string;
  note: string | null;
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
  return new RegExp(`(?<![\\d.])${price}(?!\\d|,\\d)`).test(plain);
}

const PROMPT = (item: string, hits: SearchHit[]) => `Prices in India for: ${item}
Below are web search results, numbered. Use only what they say.
${hits.map((h, i) => `[${i}] ${h.url}\n${h.title}\n${h.content}`).join('\n\n')}

Reply with JSON only, no other text:
{"offers":[{"source":0,"title":"product name as written in that result","price_inr":12345,"note":"offer or delivery detail, or empty"}]}
Rules: only a selling price written in that numbered result for this product or a very close variant. No MRP, no EMI per month, no prices you know from elsewhere. At most one offer per result. If none, reply {"offers":[]}.`;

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
  return async (item: string, signal?: AbortSignal): Promise<WebPrices> => {
    if (!searchKey) throw new WebSearchUnavailable('no search key');
    const query = `${item.slice(0, 160)} price in India buy online`;
    const searched = await fetchFn('https://api.tavily.com/search', {
      method: 'POST',
      ...(signal ? { signal } : {}),
      headers: { 'content-type': 'application/json', authorization: `Bearer ${searchKey}` },
      body: JSON.stringify({ query, search_depth: 'basic', max_results: 8, include_answer: false }),
    });
    // 401 bad key, 429 too fast, 432/433 free searches used up.
    if ([401, 403, 429, 432, 433].includes(searched.status))
      throw new WebSearchUnavailable(`search status ${searched.status}`);
    if (!searched.ok) throw new Error(`Search returned ${searched.status}`);
    const hits = (((await searched.json()) as { results?: Partial<SearchHit>[] }).results ?? [])
      .filter((h): h is SearchHit => typeof h.url === 'string' && h.url.startsWith('https://') && !!h.content)
      .map((h) => ({ url: h.url, title: String(h.title ?? '').slice(0, 200), content: h.content.slice(0, 1500) }))
      .slice(0, 8);
    const done = (offers: WebOffer[]): WebPrices => ({
      offers: offers.sort((a, b) => a.priceInr - b.priceInr).slice(0, 6),
      searches: [query],
      checkedAt: new Date().toISOString(),
    });
    if (!hits.length) return done([]);

    const response = await fetchFn(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        ...(signal ? { signal } : {}),
        headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: PROMPT(item.slice(0, 200), hits) }] }],
          generationConfig: { temperature: 0, responseMimeType: 'application/json' },
        }),
      },
    );
    if (!response.ok) throw new Error(`Gemini returned ${response.status}`);
    const body = (await response.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    const text = (body.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? '').join('');
    let parsed: { offers?: { source?: unknown; title?: unknown; price_inr?: unknown; note?: unknown }[] } = {};
    try {
      parsed = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)) as typeof parsed;
    } catch {
      parsed = {};
    }
    const offers: WebOffer[] = [];
    const used = new Set<number>();
    for (const o of Array.isArray(parsed.offers) ? parsed.offers : []) {
      const index = Number(o.source);
      const hit = Number.isInteger(index) ? hits[index] : undefined;
      const price = typeof o.price_inr === 'number' ? o.price_inr : Number(String(o.price_inr).replace(/[^\d.]/g, ''));
      if (!hit || used.has(index) || !Number.isFinite(price) || price < 1 || price > 10_000_000) continue;
      const rounded = Math.round(price);
      // The price must be on the page the search returned, or it is not shown.
      if (!pageShowsPrice(`${hit.title}\n${hit.content}`, rounded)) continue;
      used.add(index);
      offers.push({
        seller: domain(hit.url),
        title: typeof o.title === 'string' && o.title.trim() ? o.title.trim().slice(0, 160) : hit.title || item,
        priceInr: rounded,
        url: hit.url,
        note: typeof o.note === 'string' && o.note.trim() ? o.note.trim().slice(0, 120) : null,
      });
    }
    return done(offers);
  };
}
export type WebPriceSearch = ReturnType<typeof createWebPrices>;
