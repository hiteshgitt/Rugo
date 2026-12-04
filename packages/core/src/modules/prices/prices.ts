import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { RequestContext } from '../../shared/actor';
import { AppError } from '../../shared/errors';
import type { UnitOfWork } from '../../shared/ports';
import { assertCan } from '../access/permissions';
import { hashToken } from '../requests/service';

/**
 * One price Rugo learned: `shop` from a shop staff called, `listed` from a shop's own price list, `bill` from a
 * customer's bill, `online` from an online store found by search.
 */
export interface PriceQuote {
  id: string;
  item: string;
  pricePaise: number;
  source: 'shop' | 'online' | 'listed' | 'bill';
  seller: string;
  placeId: string | null;
  url: string | null;
  shopQuestionId: string | null;
  pinCode: string | null;
  note: string | null;
  recordedBy: string | null;
  observedAt: Date;
  /** The shop's price link, for `listed`. */
  shopLinkId: string | null;
  /** The customer who shared a bill: kept only for limits and their own export, never shown. */
  customerId: string | null;
}
export type NewPriceQuote = Omit<PriceQuote, 'id' | 'observedAt' | 'shopLinkId' | 'customerId'> & {
  observedAt?: Date;
  shopLinkId?: string | null;
  customerId?: string | null;
};

/** A private link a shop uses to send Rugo its prices. Only the hash of its token is stored. */
export interface ShopLink {
  id: string;
  shop: string;
  area: string | null;
  pinCode: string;
  createdBy: string | null;
  createdAt: Date;
  revokedAt: Date | null;
  lastUsedAt: Date | null;
  /** The Google business it belongs to: customer questions about it go to the shop's page. */
  placeId: string | null;
  /** The shop gets a Telegram message when a question arrives. */
  telegramLinked: boolean;
  /** The language of its page and Telegram messages. */
  language: 'mr' | 'hi' | 'en';
}

/** A customer question waiting on a shop that linked Telegram. */
export interface ShopNotification {
  questionId: string;
  linkId: string;
  chatId: string;
  shop: string;
  question: string;
  language: 'mr' | 'hi' | 'en';
}

/** Reads items and prices from a photo or typed text (Gemini, in the adapters). */
export interface PriceReaderPort {
  (
    kind: 'bill' | 'list',
    source:
      | { text: string }
      | { image: { mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf'; base64: string } },
    signal?: AbortSignal,
  ): Promise<{
    shop: string | null;
    area: string | null;
    date: string | null;
    items: { item: string; priceInr: number }[];
  }>;
}

export interface PriceRepository {
  add(quotes: NewPriceQuote[]): Promise<void>;
  /** Newest first: quotes whose item contains every word, seen since the date, optionally near a PIN code. */
  find(filter: {
    words: string[];
    since: Date;
    pinPrefix?: string | null;
    sources?: PriceQuote['source'][];
  }): Promise<PriceQuote[]>;
  recent(limit: number): Promise<PriceQuote[]>;
  /** How many prices a shop link or a customer added since the date. */
  countSince(by: { shopLinkId: string } | { customerId: string }, since: Date): Promise<number>;
  remove(id: string): Promise<boolean>;
  addLink(link: {
    shop: string;
    area: string | null;
    pinCode: string;
    tokenHash: string;
    createdBy: string;
    placeId: string | null;
    language: 'mr' | 'hi' | 'en';
  }): Promise<ShopLink>;
  /** A link that is not revoked. */
  liveLink(tokenHash: string): Promise<ShopLink | null>;
  /** The live link for a Google business, if it joined. */
  liveLinkForPlace(placeId: string): Promise<ShopLink | null>;
  setTelegramCode(linkId: string, codeHash: string): Promise<void>;
  /** Links the chat to the live link with this code, and uses the code up. Null if no such code. */
  linkTelegram(codeHash: string, chatId: string): Promise<ShopLink | null>;
  /** Returns the language of the shop(s) that chat belonged to, or null. */
  unlinkTelegram(chatId: string): Promise<'mr' | 'hi' | 'en' | null>;
  setLanguage(linkId: string, language: 'mr' | 'hi' | 'en'): Promise<void>;
  /** Open questions whose shop linked Telegram and was not told yet. */
  questionsToNotify(): Promise<ShopNotification[]>;
  markNotified(questionIds: string[], at: Date): Promise<void>;
  links(): Promise<ShopLink[]>;
  revokeLink(id: string, at: Date): Promise<boolean>;
  touchLink(id: string, at: Date): Promise<void>;
}

/** Price a staff member heard on the phone, recorded with the shop's answer. */
export const shopPriceInput = z
  .strictObject({
    item: z.string().trim().min(2).max(160),
    rupees: z.coerce.number().min(1).max(10_000_000),
  })
  .optional();

const pinCode = z.string().regex(/^[1-9]\d{5}$/, 'A 6-digit PIN code');
export const shopLinkInput = z.strictObject({
  shop: z.string().trim().min(2).max(120),
  area: z.string().trim().max(80).optional(),
  pinCode,
  /** Google's id for the business, when inviting one that a caller asked about. */
  placeId: z
    .string()
    .regex(/^[A-Za-z0-9_-]{8,300}$/)
    .optional(),
  language: z.enum(['mr', 'hi', 'en']).default('en'),
});
const priceItems = (max: number) =>
  z
    .array(
      z.strictObject({
        item: z.string().trim().min(2).max(160),
        priceInr: z.coerce.number().min(1).max(10_000_000),
      }),
    )
    .min(1)
    .max(max);
/** What a shop confirms after checking the list Rugo read. */
export const listedPricesInput = z.strictObject({ items: priceItems(60) });
/** What a customer confirms after checking their bill. */
export const billPricesInput = z.strictObject({
  shop: z.string().trim().min(2).max(120),
  area: z.string().trim().max(80).optional(),
  pinCode,
  date: z.iso.date().optional(),
  items: priceItems(40),
});
/** A photo (base64, at most about 1.5 MB) or typed text to read prices from. */
export const readPricesInput = z.union([
  z.strictObject({ text: z.string().trim().min(3).max(6000) }),
  z.strictObject({
    image: z.strictObject({
      mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
      base64: z
        .string()
        .regex(/^[A-Za-z0-9+/=]+$/)
        .max(2_000_000),
    }),
  }),
]);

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

/** Shop prices Rugo trusts for a comparison. */
const LOCAL: PriceQuote['source'][] = ['shop', 'listed', 'bill'];

export function createPriceService(
  uow: UnitOfWork,
  clock: () => Date = () => new Date(),
  reader: PriceReaderPort | null = null,
) {
  // Reading uses the free Gemini quota: 10 reads per person or link an hour, counted in the database.
  const allowRead = (key: string) =>
    uow.run((repos) => repos.limits.take(`price-read:${key}`, new Date(clock().getTime() - 3_600_000), 10));
  const read = async (key: string, kind: 'bill' | 'list', input: unknown) => {
    if (!reader) throw new AppError('UNAVAILABLE', 'Reading prices is not switched on');
    const source = readPricesInput.parse(input);
    if (!(await allowRead(key))) throw new AppError('RATE_LIMITED', 'Too many in a short time. Try again in an hour.');
    try {
      return await reader(kind, source, AbortSignal.timeout(30_000));
    } catch {
      throw new AppError('UNAVAILABLE', 'Could not read it just now. Try again in a minute, or type the prices.');
    }
  };
  const audit = (
    repos: Parameters<Parameters<UnitOfWork['run']>[0]>[0],
    ctx: RequestContext,
    action: string,
    id: string,
    metadata: Record<string, string | number> = {},
  ) =>
    repos.audit.append({
      actorType: ctx.actor.type,
      actorId: ctx.actor.id,
      action,
      objectType: 'shop_link',
      objectId: id,
      requestId: ctx.requestId,
      metadata,
    });
  const DAY_AGO = () => new Date(clock().getTime() - DAY);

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
            sources: LOCAL,
            pinPrefix: pinCode?.slice(0, 3) ?? null,
          })
        ).slice(0, 10),
        online: (await repos.prices.find({ words, since: new Date(now - 3 * DAY), sources: ['online'] })).slice(0, 10),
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

    /** Staff take a wrong or abusive price out of the price book. */
    async removePrice(ctx: RequestContext, id: string) {
      assertCan(ctx.actor, 'request:write');
      return uow.run(async (repos) => {
        if (!(await repos.prices.remove(id))) throw new AppError('NOT_FOUND', 'Price not found');
        await audit(repos, ctx, 'price.removed', id);
      });
    },

    /** A private link for one shop to send its prices. The token is shown once. */
    async createShopLink(ctx: RequestContext, input: unknown) {
      assertCan(ctx.actor, 'request:write');
      const { shop, area, pinCode, placeId, language } = shopLinkInput.parse(input);
      const token = randomBytes(32).toString('base64url');
      return uow.run(async (repos) => {
        const link = await repos.prices.addLink({
          shop,
          area: area || null,
          pinCode,
          tokenHash: hashToken(token),
          createdBy: ctx.actor.id,
          placeId: placeId ?? null,
          language,
        });
        await audit(repos, ctx, 'shop_link.created', link.id);
        return { link, token };
      });
    },
    shopLinks(ctx: RequestContext) {
      assertCan(ctx.actor, 'request:read');
      return uow.run((repos) => repos.prices.links());
    },
    async revokeShopLink(ctx: RequestContext, id: string) {
      assertCan(ctx.actor, 'request:write');
      return uow.run(async (repos) => {
        if (!(await repos.prices.revokeLink(id, clock()))) throw new AppError('NOT_FOUND', 'Link not found');
        await audit(repos, ctx, 'shop_link.revoked', id);
      });
    },

    /** The shop a price link belongs to, or null. Opening the page changes nothing. */
    shopForLink(token: string) {
      return uow.run(async (repos) => {
        const link = await repos.prices.liveLink(hashToken(token));
        return link ? { shop: link.shop, area: link.area, language: link.language } : null;
      });
    },
    async readShopList(token: string, input: unknown) {
      const link = await uow.run((repos) => repos.prices.liveLink(hashToken(token)));
      if (!link) throw new AppError('NOT_FOUND', 'This link is not available');
      return read(`link:${link.id}`, 'list', input);
    },
    /** A shop's own prices, after the shop checked them. Kept as "listed" for its PIN code. */
    async addShopList(token: string, input: unknown, requestId: string) {
      const { items } = listedPricesInput.parse(input);
      return uow.run(async (repos) => {
        const link = await repos.prices.liveLink(hashToken(token));
        if (!link) throw new AppError('NOT_FOUND', 'This link is not available');
        if ((await repos.prices.countSince({ shopLinkId: link.id }, DAY_AGO())) + items.length > 200)
          throw new AppError('RATE_LIMITED', 'That is a lot of prices for one day. Send the rest tomorrow.');
        await repos.prices.add(
          items.map((i) => ({
            item: i.item,
            pricePaise: Math.round(i.priceInr * 100),
            source: 'listed' as const,
            seller: link.shop,
            placeId: null,
            url: null,
            shopQuestionId: null,
            pinCode: link.pinCode,
            note: link.area ? `Shop's own price list, ${link.area}` : "Shop's own price list",
            recordedBy: null,
            shopLinkId: link.id,
          })),
        );
        await repos.prices.touchLink(link.id, clock());
        await repos.audit.append({
          actorType: 'system',
          actorId: 'shop-link',
          action: 'shop_link.prices_added',
          objectType: 'shop_link',
          objectId: link.id,
          requestId,
          metadata: { count: items.length },
        });
        return { added: items.length };
      });
    },

    /** A customer's bill photo, read for them to check. The photo is not kept. */
    readBill(ctx: RequestContext, input: unknown) {
      if (ctx.actor.type !== 'customer') throw new AppError('FORBIDDEN', 'Customers only');
      return read(`customer:${ctx.actor.id}`, 'bill', input);
    },
    /** Prices from a customer's bill, after they checked them. Only items, prices, shop, area and date are kept. */
    async addBill(ctx: RequestContext, input: unknown) {
      if (ctx.actor.type !== 'customer') throw new AppError('FORBIDDEN', 'Customers only');
      const customerId = ctx.actor.id;
      const bill = billPricesInput.parse(input);
      const now = clock();
      const billDate = bill.date ? new Date(`${bill.date}T12:00:00+05:30`) : now;
      if (billDate.getTime() > now.getTime() + DAY || billDate.getTime() < now.getTime() - 90 * DAY)
        throw new AppError('VALIDATION_FAILED', 'Only bills from the last 90 days help others');
      return uow.run(async (repos) => {
        if ((await repos.prices.countSince({ customerId }, DAY_AGO())) + bill.items.length > 120)
          throw new AppError('RATE_LIMITED', 'Thanks! That is plenty for today. Share more tomorrow.');
        await repos.prices.add(
          bill.items.map((i) => ({
            item: i.item,
            pricePaise: Math.round(i.priceInr * 100),
            source: 'bill' as const,
            seller: bill.shop,
            placeId: null,
            url: null,
            shopQuestionId: null,
            pinCode: bill.pinCode,
            note: bill.area ? `From a customer's bill, ${bill.area}` : "From a customer's bill",
            recordedBy: null,
            customerId,
            observedAt: billDate.getTime() > now.getTime() ? now : billDate,
          })),
        );
        return { added: bill.items.length };
      });
    },
  };
}
export type PriceService = ReturnType<typeof createPriceService>;
