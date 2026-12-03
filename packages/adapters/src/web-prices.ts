/**
 * Current online prices in India for a product or service, through Gemini with Google Search grounding. Only offers
 * whose seller matches a page Google Search actually returned are kept, each linked to that page: the model may
 * not invent a seller, a price without a source, or a link.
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
  /** Google's search queries, shown as "Searched on Google" with the results (grounding terms). */
  searches: string[];
  checkedAt: string;
}

export class WebSearchUnavailable extends Error {}

interface Grounded {
  candidates?: {
    content?: { parts?: { text?: string }[] };
    groundingMetadata?: {
      webSearchQueries?: string[];
      groundingChunks?: { web?: { uri?: string; title?: string } }[];
    };
  }[];
  error?: { code?: number; message?: string };
}

const PROMPT = (item: string) => `Find the current price in India of: ${item}
Use Google Search. Look at well-known Indian online stores and the brand's own site.
Reply with JSON only, no other text:
{"offers":[{"seller":"store domain, e.g. amazon.in","title":"exact product name on the page","price_inr":12345,"note":"offer, EMI or delivery detail, or empty"}]}
Rules: at most 6 offers, cheapest first. Only prices you saw on a page in these search results. If you found none, reply {"offers":[]}.`;

const domain = (s: string) =>
  s
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0]
    ?.trim() ?? '';

export function createWebPrices({
  apiKey,
  model = 'gemini-3.5-flash',
  fetch: fetchFn = fetch,
}: {
  apiKey: string;
  model?: string;
  fetch?: typeof fetch;
}) {
  if (!apiKey) throw new Error('GEMINI_API_KEY is required');
  return async (item: string, signal?: AbortSignal): Promise<WebPrices> => {
    const response = await fetchFn(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        ...(signal ? { signal } : {}),
        headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: PROMPT(item.slice(0, 200)) }] }],
          tools: [{ google_search: {} }],
          generationConfig: { temperature: 0 },
        }),
      },
    );
    // The free tier has no search quota: say so plainly instead of failing the call.
    if (response.status === 429 || response.status === 403) throw new WebSearchUnavailable(`status ${response.status}`);
    if (!response.ok) throw new Error(`Gemini returned ${response.status}`);
    const body = (await response.json()) as Grounded;
    const candidate = body.candidates?.[0];
    const text = (candidate?.content?.parts ?? []).map((p) => p.text ?? '').join('');
    const sources = (candidate?.groundingMetadata?.groundingChunks ?? [])
      .map((c) => ({ uri: c.web?.uri ?? '', site: domain(c.web?.title ?? '') }))
      .filter((s) => s.uri.startsWith('https://') && s.site);
    let parsed: { offers?: { seller?: unknown; title?: unknown; price_inr?: unknown; note?: unknown }[] } = {};
    try {
      parsed = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)) as typeof parsed;
    } catch {
      parsed = {};
    }
    const offers: WebOffer[] = [];
    for (const o of parsed.offers ?? []) {
      const seller = typeof o.seller === 'string' ? domain(o.seller) : '';
      const price = typeof o.price_inr === 'number' ? o.price_inr : Number(String(o.price_inr).replace(/[^\d.]/g, ''));
      const source = sources.find((s) => seller && (s.site === seller || s.site.endsWith(`.${seller}`)));
      if (!source || !Number.isFinite(price) || price < 1 || price > 10_000_000) continue;
      offers.push({
        seller,
        title: typeof o.title === 'string' ? o.title.slice(0, 160) : item,
        priceInr: Math.round(price),
        url: source.uri,
        note: typeof o.note === 'string' && o.note.trim() ? o.note.trim().slice(0, 120) : null,
      });
    }
    return {
      offers: offers.sort((a, b) => a.priceInr - b.priceInr).slice(0, 6),
      searches: (candidate?.groundingMetadata?.webSearchQueries ?? []).slice(0, 3),
      checkedAt: new Date().toISOString(),
    };
  };
}
export type WebPriceSearch = ReturnType<typeof createWebPrices>;
