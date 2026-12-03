import { WebSearchUnavailable, type WebPriceSearch } from '@rugo/adapters';
import { rupees, type PriceService } from '@rugo/core';

/** One answer to "how much is X?": online offers and what shops told Rugo, side by side. */
export interface PriceComparison {
  item: string;
  online: {
    seller: string;
    title: string;
    priceInr: number;
    url: string;
    note: string | null;
    match: 'same' | 'similar';
  }[];
  /** Prices from shops near the caller, newest first: told Rugo by phone, the shop's own list, or a customer's bill. */
  shops: { seller: string; priceInr: number; when: string; note: string | null; from: 'shop' | 'listed' | 'bill' }[];
  /** Web searches behind the online prices, shown with them. */
  searches: string[];
  online_status: 'ok' | 'cached' | 'unavailable' | 'failed';
}

/**
 * Online prices come from a fresh search unless Rugo saw at least three for the same item in the last three days;
 * new ones are added to the price book. Shop prices come only from the price book.
 */
export function createPriceComparer(prices: PriceService, web: WebPriceSearch | null) {
  return async (item: string, pinCode: string | null, grocery = false): Promise<PriceComparison> => {
    const known = await prices.known(item, pinCode);
    const shops = known.shops.map((q) => ({
      seller: q.seller,
      priceInr: rupees(q.pricePaise),
      when: q.observedAt.toISOString().slice(0, 10),
      note: q.note,
      from: q.source === 'online' ? 'shop' : q.source,
    }));
    const cached = new Map<string, (typeof known.online)[number]>();
    for (const q of known.online) if (!cached.has(q.seller)) cached.set(q.seller, q);
    if (cached.size >= 3 || !web)
      return {
        item,
        shops,
        searches: [],
        online: [...cached.values()]
          .map((q) => ({
            seller: q.seller,
            title: q.item,
            priceInr: rupees(q.pricePaise),
            url: q.url ?? '',
            note: q.note,
            match: 'same' as const,
          }))
          .sort((a, b) => a.priceInr - b.priceInr),
        online_status: cached.size ? 'cached' : 'unavailable',
      };
    try {
      const found = await web(item, AbortSignal.timeout(20_000), grocery);
      await prices.recordOnline(item, found.offers);
      return { item, shops, online: found.offers, searches: found.searches, online_status: 'ok' };
    } catch (error) {
      return {
        item,
        shops,
        online: [],
        searches: [],
        online_status: error instanceof WebSearchUnavailable ? 'unavailable' : 'failed',
      };
    }
  };
}

/** A grocery list priced across stores: each store's total for what it has, and the cheapest item by item. */
export interface BasketComparison {
  items: {
    item: string;
    cheapest: { seller: string; title: string; priceInr: number; url: string | null; match: 'same' | 'similar' } | null;
    offers: number;
  }[];
  /** Stores with the most items first, then the lowest total. */
  stores: { seller: string; total: number; found: number }[];
  /** Buying each item where it is cheapest. */
  cheapestTotal: number;
  missing: string[];
  online_status: 'ok' | 'unavailable' | 'failed';
  checkedAt: string;
}

const money = (n: number) => Math.round(n * 100) / 100;

/**
 * Prices a grocery list: Rugo's price book first (shops near the caller), then one grocery search per item not
 * already priced online in the last three days, all read together. Exact matches are preferred over similar ones.
 */
export function createBasketComparer(prices: PriceService, web: WebPriceSearch | null) {
  return async (list: string[], pinCode: string | null): Promise<BasketComparison> => {
    const items = [...new Set(list.map((i) => i.trim().slice(0, 120)).filter((i) => i.length >= 2))].slice(0, 15);
    const known = await Promise.all(items.map((item) => prices.known(item, pinCode)));
    type Offer = { seller: string; title: string; priceInr: number; url: string | null; match: 'same' | 'similar' };
    const offers: Offer[][] = known.map((k) => [
      ...k.shops.map((q) => ({ seller: q.seller, title: q.item, priceInr: rupees(q.pricePaise), url: null, match: 'same' as const })),
      ...k.online.map((q) => ({ seller: q.seller, title: q.item, priceInr: q.pricePaise / 100, url: q.url, match: 'same' as const })),
    ]);
    let status: BasketComparison['online_status'] = web ? 'ok' : 'unavailable';
    const todo = items.filter((_, i) => !known[i]?.online.length);
    if (web && todo.length) {
      try {
        const found = await web.basket(todo, AbortSignal.timeout(45_000));
        for (const [k, item] of todo.entries()) {
          const got = found[k]?.offers ?? [];
          await prices.recordOnline(item, got.filter((o) => o.match === 'same'));
          offers[items.indexOf(item)]?.push(...got);
        }
      } catch (error) {
        status = error instanceof WebSearchUnavailable ? 'unavailable' : 'failed';
      }
    }
    // Per item: the cheapest exact match, else the cheapest similar one; per store, its best offer for each item.
    const best = (o: Offer[]) => {
      const same = o.filter((x) => x.match === 'same');
      return [...(same.length ? same : o)].sort((a, b) => a.priceInr - b.priceInr)[0] ?? null;
    };
    const perStore = new Map<string, { total: number; found: number }>();
    offers.forEach((o) => {
      const bySeller = new Map<string, Offer>();
      for (const x of o) {
        const had = bySeller.get(x.seller);
        if (!had || (x.match === 'same' && had.match === 'similar') || (x.match === had.match && x.priceInr < had.priceInr))
          bySeller.set(x.seller, x);
      }
      for (const [seller, x] of bySeller) {
        const s = perStore.get(seller) ?? { total: 0, found: 0 };
        perStore.set(seller, { total: money(s.total + x.priceInr), found: s.found + 1 });
      }
    });
    const rows = items.map((item, i) => ({ item, cheapest: best(offers[i] ?? []), offers: offers[i]?.length ?? 0 }));
    return {
      items: rows,
      stores: [...perStore.entries()]
        .map(([seller, v]) => ({ seller, ...v }))
        .sort((a, b) => b.found - a.found || a.total - b.total)
        .slice(0, 8),
      cheapestTotal: money(rows.reduce((sum, r) => sum + (r.cheapest?.priceInr ?? 0), 0)),
      missing: rows.filter((r) => !r.cheapest).map((r) => r.item),
      online_status: status,
      checkedAt: new Date().toISOString(),
    };
  };
}
