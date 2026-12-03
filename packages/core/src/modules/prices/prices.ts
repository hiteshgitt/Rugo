import { z } from 'zod';
import type { RequestContext } from '../../shared/actor';
import type { UnitOfWork } from '../../shared/ports';
import { assertCan } from '../access/permissions';

/** One price Rugo learned: from a shop staff called, or from an online store found by search. */
export interface PriceQuote {
  id: string;
  item: string;
  pricePaise: number;
  source: 'shop' | 'online';
  seller: string;
  placeId: string | null;
  url: string | null;
  shopQuestionId: string | null;
  pinCode: string | null;
  note: string | null;
  recordedBy: string | null;
  observedAt: Date;
}
export type NewPriceQuote = Omit<PriceQuote, 'id' | 'observedAt'>;

export interface PriceRepository {
  add(quotes: NewPriceQuote[]): Promise<void>;
  /** Newest first: quotes whose item contains every word, seen since the date, optionally near a PIN code. */
  find(filter: {
    words: string[];
    since: Date;
    pinPrefix?: string | null;
    source?: PriceQuote['source'];
  }): Promise<PriceQuote[]>;
  recent(limit: number): Promise<PriceQuote[]>;
}

/** Price a staff member heard on the phone, recorded with the shop's answer. */
export const shopPriceInput = z
  .strictObject({
    item: z.string().trim().min(2).max(160),
    rupees: z.coerce.number().min(1).max(10_000_000),
  })
  .optional();

const STOP = new Set(['the', 'and', 'for', 'with', 'near', 'price', 'cost', 'of', 'in', 'me', 'a', 'an', 'rate']);
/** Words that identify an item: "Voltas 1.5 ton inverter AC" → voltas, 1.5, ton, inverter. */
export function itemWords(item: string): string[] {
  return [
    ...new Set(
      item
        .toLowerCase()
        .replace(/[^\p{L}\p{N}.]+/gu, ' ')
        .split(' ')
        .filter((w) => w.length >= 2 && !STOP.has(w)),
    ),
  ].slice(0, 5);
}

const DAY = 86_400_000;
export const rupees = (paise: number) => Math.round(paise / 100);

export function createPriceService(uow: UnitOfWork, clock: () => Date = () => new Date()) {
  return {
    /**
     * What Rugo already knows about an item's price: shop quotes near the caller (same first three PIN digits) from
     * the last 90 days, and online prices from the last 3 days. The gateway calls this during a call.
     */
    known(item: string, pinCode: string | null) {
      const words = itemWords(item);
      if (!words.length) return Promise.resolve({ shops: [], online: [] });
      const now = clock().getTime();
      return uow.run(async (repos) => ({
        shops: (
          await repos.prices.find({
            words,
            since: new Date(now - 90 * DAY),
            source: 'shop',
            pinPrefix: pinCode?.slice(0, 3) ?? null,
          })
        ).slice(0, 10),
        online: (await repos.prices.find({ words, since: new Date(now - 3 * DAY), source: 'online' })).slice(0, 10),
      }));
    },

    /** Online prices found during a call, kept so the next caller gets them at once and trends build up. */
    recordOnline(item: string, offers: { seller: string; priceInr: number; url: string; note: string | null }[]) {
      if (!offers.length) return Promise.resolve();
      return uow.run((repos) =>
        repos.prices.add(
          offers.map((o) => ({
            item: item.slice(0, 160),
            pricePaise: Math.round(o.priceInr * 100),
            source: 'online' as const,
            seller: o.seller.slice(0, 120),
            placeId: null,
            url: o.url,
            shopQuestionId: null,
            pinCode: null,
            note: o.note?.slice(0, 200) ?? null,
            recordedBy: null,
          })),
        ),
      );
    },

    /** The price book, for staff. */
    recent(ctx: RequestContext) {
      assertCan(ctx.actor, 'request:read');
      return uow.run((repos) => repos.prices.recent(200));
    },
  };
}
export type PriceService = ReturnType<typeof createPriceService>;
