import { z } from 'zod';
import type { RequestContext } from '../../shared/actor';
import { AppError } from '../../shared/errors';
import type { UnitOfWork } from '../../shared/ports';
import { readPricesInput, rupees, type PriceService } from './prices';

/** No search key, or the free monthly searches are used up: Rugo says it cannot check online prices. */
export class WebSearchUnavailable extends Error {}

/** One online offer read from a store's page (adapters: web-prices). */
export interface WebOffer {
  seller: string;
  title: string;
  priceInr: number;
  url: string;
  note: string | null;
  match: 'same' | 'similar';
}
export interface WebPrices {
  offers: WebOffer[];
  searches: string[];
  checkedAt: string;
}
/** Hotels from booking sites: a hotel's own price a night, or a site's starting price for the town. */
export interface StaysFound {
  stays: { kind: 'hotel' | 'from'; name: string; priceInr: number; seller: string; url: string; note: string | null }[];
  searches: string[];
  checkedAt: string;
}
/** Online price search: one item, a whole grocery list at once, or hotels within a budget. */
export interface WebPriceSearch {
  (item: string, signal?: AbortSignal, kind?: 'product' | 'grocery' | 'service' | boolean): Promise<WebPrices>;
  basket(items: string[], signal?: AbortSignal): Promise<WebPrices[]>;
  stays?(place: string, maxInr: number, signal?: AbortSignal): Promise<StaysFound>;
}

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
  return async (
    item: string,
    pinCode: string | null,
    kind: 'product' | 'grocery' | 'service' | boolean = 'product',
  ): Promise<PriceComparison> => {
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
      const found = await web(item, AbortSignal.timeout(20_000), kind);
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
    /** How many the list asks for; totals count each one. */
    qty: number;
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
  return async (
    list: (string | { item: string; qty?: number })[],
    pinCode: string | null,
  ): Promise<BasketComparison> => {
    // Same item twice adds up; blanks dropped; at most 15 different items.
    const wanted = new Map<string, number>();
    for (const entry of list) {
      const name = (typeof entry === 'string' ? entry : entry.item).trim().slice(0, 120);
      const qty = typeof entry === 'string' ? 1 : Math.min(99, Math.max(1, Math.round(entry.qty ?? 1)));
      if (name.length < 2 || (!wanted.has(name) && wanted.size >= 15)) continue;
      wanted.set(name, (wanted.get(name) ?? 0) + qty);
    }
    const items = [...wanted.keys()];
    const qtyOf = (i: number) => wanted.get(items[i] ?? '') ?? 1;
    const known = await Promise.all(items.map((item) => prices.known(item, pinCode)));
    type Offer = { seller: string; title: string; priceInr: number; url: string | null; match: 'same' | 'similar' };
    const offers: Offer[][] = known.map((k) => [
      ...k.shops.map((q) => ({
        seller: q.seller,
        title: q.item,
        priceInr: rupees(q.pricePaise),
        url: null,
        match: 'same' as const,
      })),
      ...k.online.map((q) => ({
        seller: q.seller,
        title: q.item,
        priceInr: q.pricePaise / 100,
        url: q.url,
        match: 'same' as const,
      })),
    ]);
    let status: BasketComparison['online_status'] = web ? 'ok' : 'unavailable';
    const todo = items.filter((_, i) => !known[i]?.online.length);
    if (web && todo.length) {
      try {
        const found = await web.basket(todo, AbortSignal.timeout(45_000));
        for (const [k, item] of todo.entries()) {
          const got = found[k]?.offers ?? [];
          await prices.recordOnline(
            item,
            got.filter((o) => o.match === 'same'),
          );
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
    offers.forEach((o, i) => {
      const bySeller = new Map<string, Offer>();
      for (const x of o) {
        const had = bySeller.get(x.seller);
        if (
          !had ||
          (x.match === 'same' && had.match === 'similar') ||
          (x.match === had.match && x.priceInr < had.priceInr)
        )
          bySeller.set(x.seller, x);
      }
      for (const [seller, x] of bySeller) {
        const s = perStore.get(seller) ?? { total: 0, found: 0 };
        perStore.set(seller, { total: money(s.total + x.priceInr * qtyOf(i)), found: s.found + 1 });
      }
    });
    const rows = items.map((item, i) => ({
      item,
      qty: qtyOf(i),
      cheapest: best(offers[i] ?? []),
      offers: offers[i]?.length ?? 0,
    }));
    return {
      items: rows,
      stores: [...perStore.entries()]
        .map(([seller, v]) => ({ seller, ...v }))
        .sort((a, b) => b.found - a.found || a.total - b.total)
        .slice(0, 8),
      cheapestTotal: money(rows.reduce((sum, r) => sum + (r.cheapest?.priceInr ?? 0) * r.qty, 0)),
      missing: rows.filter((r) => !r.cheapest).map((r) => r.item),
      online_status: status,
      checkedAt: new Date().toISOString(),
    };
  };
}

/** Reads a shopping list from a photo or typed text (adapters: price reader). */
export interface ShoppingListReader {
  (
    source:
      | { text: string }
      | { image: { mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf'; base64: string } },
    signal?: AbortSignal,
  ): Promise<{ items: { item: string; qty: number }[] }>;
}

export const shoppingListInput = z.strictObject({
  items: z
    .array(z.strictObject({ item: z.string().trim().min(2).max(120), qty: z.coerce.number().int().min(1).max(99) }))
    .min(1)
    .max(15),
  pinCode: z
    .string()
    .regex(/^[1-9]\d{5}$/)
    .optional(),
});

/**
 * The app's shopping list: a photo, file or typed list is read into items the customer checks, then priced
 * across grocery stores and Rugo's price book. Each person may read 10 and compare 5 lists an hour, as every item
 * uses one of the month's free searches.
 */
export function createShoppingLists(
  basket: ReturnType<typeof createBasketComparer>,
  reader: ShoppingListReader | null,
  uow: UnitOfWork,
  clock: () => Date = () => new Date(),
) {
  /** Counted in the database, so a restart does not reset anyone's hour. */
  const allow = (key: string, perHour: number) =>
    uow.run((repos) => repos.limits.take(`list-${key}`, new Date(clock().getTime() - 3_600_000), perHour));
  const customer = (ctx: RequestContext) => {
    if (ctx.actor.type !== 'customer') throw new AppError('FORBIDDEN', 'Customers only');
    return ctx.actor.id;
  };
  return {
    async read(ctx: RequestContext, input: unknown) {
      const id = customer(ctx);
      if (!reader) throw new AppError('UNAVAILABLE', 'Reading lists is not switched on');
      const source = readPricesInput.parse(input);
      if (!(await allow(`read:${id}`, 10)))
        throw new AppError('RATE_LIMITED', 'Too many in a short time. Try again in an hour.');
      try {
        return await reader(source, AbortSignal.timeout(30_000));
      } catch {
        throw new AppError('UNAVAILABLE', 'Could not read it just now. Try again in a minute, or type the list.');
      }
    },
    async compare(ctx: RequestContext, input: unknown) {
      const id = customer(ctx);
      const { items, pinCode } = shoppingListInput.parse(input);
      if (!(await allow(`compare:${id}`, 5)))
        throw new AppError('RATE_LIMITED', 'You have compared a lot of lists this hour. Try again later.');
      return basket(items, pinCode ?? null);
    },
  };
}
