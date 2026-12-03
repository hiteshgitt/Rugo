import { WebSearchUnavailable, type WebPriceSearch } from '@rugo/adapters';
import { rupees, type PriceService } from '@rugo/core';

/** One answer to "how much is X?": online offers and what shops told Rugo, side by side. */
export interface PriceComparison {
  item: string;
  online: { seller: string; title: string; priceInr: number; url: string; note: string | null }[];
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
  return async (item: string, pinCode: string | null): Promise<PriceComparison> => {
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
          }))
          .sort((a, b) => a.priceInr - b.priceInr),
        online_status: cached.size ? 'cached' : 'unavailable',
      };
    try {
      const found = await web(item, AbortSignal.timeout(20_000));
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
