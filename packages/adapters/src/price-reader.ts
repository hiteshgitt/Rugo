/**
 * Reads prices from a shop's rate card or a customer's bill, as a photo or typed text, with Gemini (free tier, no
 * tools). It returns only items and prices plus the shop's name, area and the bill date: never a person's name,
 * phone number or anything else on the paper. Nothing is saved here; the person checks the list before it is kept.
 */
export interface ReadPrices {
  shop: string | null;
  area: string | null;
  /** YYYY-MM-DD as printed on a bill. */
  date: string | null;
  items: { item: string; priceInr: number }[];
}

export type PriceSource =
  | { text: string }
  | { image: { mimeType: 'image/jpeg' | 'image/png' | 'image/webp'; base64: string } };

/** The free tier is busy or used up: try again later. */
export class ReaderBusy extends Error {}

const PROMPT = (kind: 'bill' | 'list') => `This is ${
  kind === 'bill' ? "a shop's bill or receipt from India" : "an Indian shop's price list or rate card"
}.
List what is sold and its price in rupees exactly as written for the item as sold (the pack, piece or service),
never worked out per kg, per litre or per piece. Reply with JSON only:
{"shop":"shop name or empty","area":"locality/area of the shop or empty","date":"YYYY-MM-DD or empty","items":[{"item":"name with brand and size, e.g. Amul Taaza milk 1 L","price_inr":12.5}]}
Rules: at most 40 items. On a bill use the rate for one of the item, not the line total for several. Skip taxes, discounts, totals, delivery
and anything you cannot read clearly. Never copy a customer's name, phone number, address or any ID. If this is
not a ${kind === 'bill' ? 'bill' : 'price list'}, reply {"shop":"","area":"","date":"","items":[]}.`;

const clean = (s: unknown, max: number) =>
  typeof s === 'string'
    ? s
        .replace(/\+?\d[\d\s-]{8,}\d/g, '') // never keep anything that looks like a phone number
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, max) || null
    : null;

export function createPriceReader({
  apiKey,
  model = 'gemini-3.5-flash-lite',
  fetch: fetchFn = fetch,
}: {
  apiKey: string;
  model?: string;
  fetch?: typeof fetch;
}) {
  if (!apiKey) throw new Error('GEMINI_API_KEY is required');
  return async (kind: 'bill' | 'list', source: PriceSource, signal?: AbortSignal): Promise<ReadPrices> => {
    const part =
      'text' in source
        ? { text: `${PROMPT(kind)}\n\nThe text:\n${source.text.slice(0, 6000)}` }
        : { inline_data: { mime_type: source.image.mimeType, data: source.image.base64 } };
    const response = await fetchFn(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        ...(signal ? { signal } : {}),
        headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: 'text' in source ? [part] : [{ text: PROMPT(kind) }, part] }],
          generationConfig: { temperature: 0, responseMimeType: 'application/json' },
        }),
      },
    );
    if (response.status === 429 || response.status === 503) throw new ReaderBusy(`status ${response.status}`);
    if (!response.ok) throw new Error(`Gemini returned ${response.status}`);
    const body = (await response.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    const text = (body.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? '').join('');
    let parsed: { shop?: unknown; area?: unknown; date?: unknown; items?: { item?: unknown; price_inr?: unknown }[] };
    try {
      parsed = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)) as typeof parsed;
    } catch {
      parsed = {};
    }
    const items: ReadPrices['items'] = [];
    for (const i of Array.isArray(parsed.items) ? parsed.items : []) {
      const name = clean(i.item, 160);
      const price =
        typeof i.price_inr === 'number' ? i.price_inr : Number(String(i.price_inr).replace(/[^\d.]/g, ''));
      if (!name || name.length < 2 || !Number.isFinite(price) || price < 1 || price > 10_000_000) continue;
      items.push({ item: name, priceInr: Math.round(price * 100) / 100 });
      if (items.length === 40) break;
    }
    const date = typeof parsed.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date) ? parsed.date : null;
    return { shop: clean(parsed.shop, 120), area: clean(parsed.area, 80), date, items };
  };
}
export type PriceReader = ReturnType<typeof createPriceReader>;
