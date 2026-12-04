import type { PriceQuote, PriceRepository, ShopLink } from '@rugo/core';
import { and, count, desc, eq, gte, ilike, inArray, isNull, sql } from 'drizzle-orm';
import type { Tx } from './unit-of-work';
import * as s from './schema';

const q = s.priceQuotes;
const toQuote = (row: typeof q.$inferSelect): PriceQuote => ({ ...row, source: row.source as PriceQuote['source'] });
const toLink = (r: typeof s.shopLinks.$inferSelect): ShopLink => ({
  id: r.id,
  shop: r.shop,
  area: r.area,
  pinCode: r.pinCode,
  createdBy: r.createdBy,
  createdAt: r.createdAt,
  revokedAt: r.revokedAt,
  lastUsedAt: r.lastUsedAt,
});
const like = (w: string) => `%${w.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export function priceRepository(tx: Tx): PriceRepository {
  return {
    async add(quotes) {
      if (quotes.length) await tx.insert(q).values(quotes);
    },
    async find({ words, since, pinPrefix, sources }) {
      return (
        await tx
          .select()
          .from(q)
          .where(
            and(
              gte(q.observedAt, since),
              sources?.length ? inArray(q.source, sources) : undefined,
              pinPrefix ? sql`starts_with(coalesce(${q.pinCode}, ''), ${pinPrefix})` : undefined,
              ...words.map((w) => ilike(q.item, like(w))),
            ),
          )
          .orderBy(desc(q.observedAt))
          .limit(50)
      ).map(toQuote);
    },
    recent: async (limit) => (await tx.select().from(q).orderBy(desc(q.observedAt)).limit(limit)).map(toQuote),
    async countSince(by, since) {
      const [row] = await tx
        .select({ n: count() })
        .from(q)
        .where(
          and(
            gte(q.observedAt, since),
            'shopLinkId' in by ? eq(q.shopLinkId, by.shopLinkId) : eq(q.customerId, by.customerId),
          ),
        );
      return row?.n ?? 0;
    },
    remove: async (id) => (await tx.delete(q).where(eq(q.id, id)).returning({ id: q.id })).length > 0,
    async addLink(link) {
      const [row] = await tx.insert(s.shopLinks).values(link).returning();
      if (!row) throw new Error('shop link not saved');
      return toLink(row);
    },
    async liveLink(tokenHash) {
      const [row] = await tx
        .select()
        .from(s.shopLinks)
        .where(and(eq(s.shopLinks.tokenHash, tokenHash), isNull(s.shopLinks.revokedAt)));
      return row ? toLink(row) : null;
    },
    links: async () =>
      (await tx.select().from(s.shopLinks).orderBy(desc(s.shopLinks.createdAt)).limit(200)).map(toLink),
    revokeLink: async (id, at) =>
      (
        await tx
          .update(s.shopLinks)
          .set({ revokedAt: at })
          .where(and(eq(s.shopLinks.id, id), isNull(s.shopLinks.revokedAt)))
          .returning({ id: s.shopLinks.id })
      ).length > 0,
    async touchLink(id, at) {
      await tx.update(s.shopLinks).set({ lastUsedAt: at }).where(eq(s.shopLinks.id, id));
    },
  };
}
