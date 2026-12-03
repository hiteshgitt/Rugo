import type { PriceQuote, PriceRepository } from '@rugo/core';
import { and, desc, eq, gte, ilike, sql } from 'drizzle-orm';
import type { Tx } from './unit-of-work';
import * as s from './schema';

const q = s.priceQuotes;
const toQuote = (row: typeof q.$inferSelect): PriceQuote => ({ ...row, source: row.source as PriceQuote['source'] });
const like = (w: string) => `%${w.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export function priceRepository(tx: Tx): PriceRepository {
  return {
    async add(quotes) {
      if (quotes.length) await tx.insert(q).values(quotes);
    },
    async find({ words, since, pinPrefix, source }) {
      return (
        await tx
          .select()
          .from(q)
          .where(
            and(
              gte(q.observedAt, since),
              source ? eq(q.source, source) : undefined,
              pinPrefix ? sql`starts_with(coalesce(${q.pinCode}, ''), ${pinPrefix})` : undefined,
              ...words.map((w) => ilike(q.item, like(w))),
            ),
          )
          .orderBy(desc(q.observedAt))
          .limit(50)
      ).map(toQuote);
    },
    recent: async (limit) => (await tx.select().from(q).orderBy(desc(q.observedAt)).limit(limit)).map(toQuote),
  };
}
