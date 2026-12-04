import type { ConsentEvent, ContactChannel, Customer, CustomerContact, Repositories, UnitOfWork } from '@rugo/core';
import { and, asc, count, eq, gte, sql } from 'drizzle-orm';
import type { Database } from './client';
import { businessRepository, capabilityRepository, requestRepository } from './requests';
import { fulfilmentRepository, paymentRepository } from './fulfilment';
import { conversationRepository, messageRepository } from './channels';
import { controlRepository, insightRepository, privacyRepository } from './operations';
import { appAuthRepository } from './app-auth';
import { priceRepository } from './prices';
import * as s from './schema';

export type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

export function one<T>(rows: T[]): T {
  const row = rows[0];
  if (row === undefined) throw new Error('expected one row');
  return row;
}

const toContact = (row: typeof s.customerContacts.$inferSelect): CustomerContact => ({
  id: row.id,
  channel: row.channel as ContactChannel,
  normalized: row.normalized,
  verifiedAt: row.verifiedAt,
});

const toConsent = (row: typeof s.consentRecords.$inferSelect): ConsentEvent => ({
  id: row.id,
  purpose: row.purpose as ConsentEvent['purpose'],
  status: row.status as ConsentEvent['status'],
  channel: row.channel as ConsentEvent['channel'],
  noticeVersion: row.noticeVersion,
  evidenceRef: row.evidenceRef,
  recordedBy: row.recordedBy,
  occurredAt: row.occurredAt,
});

function repositories(tx: Tx): Repositories {
  return {
    customers: {
      insert: async (c) => one(await tx.insert(s.customers).values(c).returning({ id: s.customers.id })),
      insertContact: async (customerId, c) =>
        toContact(
          one(
            await tx
              .insert(s.customerContacts)
              .values({ customerId, ...c })
              .returning(),
          ),
        ),
      async findById(id) {
        const [row] = await tx.select().from(s.customers).where(eq(s.customers.id, id));
        if (!row) return null;
        const contacts = await tx.select().from(s.customerContacts).where(eq(s.customerContacts.customerId, id));
        return {
          id: row.id,
          displayName: row.displayName,
          preferredLanguage: row.preferredLanguage as Customer['preferredLanguage'],
          city: row.city,
          pinCode: row.pinCode,
          status: row.status as Customer['status'],
          createdAt: row.createdAt,
          contacts: contacts.map(toContact),
        };
      },
      async findIdsByContact(normalized) {
        const rows = await tx
          .selectDistinct({ id: s.customerContacts.customerId })
          .from(s.customerContacts)
          .where(eq(s.customerContacts.normalized, normalized))
          .limit(10);
        return rows.map((r) => r.id);
      },
      async update(id, change) {
        const fields = Object.fromEntries(Object.entries(change).filter(([, v]) => v !== undefined));
        if (!Object.keys(fields).length) return;
        await tx
          .update(s.customers)
          .set({ ...fields, updatedAt: new Date() })
          .where(eq(s.customers.id, id));
      },
      async lock(id) {
        const rows = await tx
          .select({ id: s.customers.id })
          .from(s.customers)
          .where(eq(s.customers.id, id))
          .for('update');
        return rows.length === 1;
      },
    },
    consents: {
      append: async (customerId, event) =>
        toConsent(
          one(
            await tx
              .insert(s.consentRecords)
              .values({ customerId, ...event })
              .returning(),
          ),
        ),
      list: async (customerId) =>
        (
          await tx
            .select()
            .from(s.consentRecords)
            .where(eq(s.consentRecords.customerId, customerId))
            .orderBy(asc(s.consentRecords.seq))
        ).map(toConsent),
    },
    requests: requestRepository(tx),
    capabilities: capabilityRepository(tx),
    businesses: businessRepository(tx),
    fulfilment: fulfilmentRepository(tx),
    payments: paymentRepository(tx),
    conversations: conversationRepository(tx),
    messages: messageRepository(tx),
    controls: controlRepository(tx),
    privacy: privacyRepository(tx),
    appAuth: appAuthRepository(tx),
    prices: priceRepository(tx),
    insights: insightRepository(tx),
    audit: { append: async (event) => void (await tx.insert(s.auditEvents).values(event)) },
    outbox: { add: async (message) => void (await tx.insert(s.outbox).values(message)) },
    limits: {
      async take(key, since, max) {
        // One at a time per key, so two requests at once cannot both take the last use.
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${key}))`);
        const [row] = await tx
          .select({ n: count() })
          .from(s.rateHits)
          .where(and(eq(s.rateHits.key, key), gte(s.rateHits.at, since)));
        if ((row?.n ?? 0) >= max) return false;
        await tx.insert(s.rateHits).values({ key });
        return true;
      },
      async count(key, since) {
        const [row] = await tx
          .select({ n: count() })
          .from(s.rateHits)
          .where(and(eq(s.rateHits.key, key), gte(s.rateHits.at, since)));
        return row?.n ?? 0;
      },
      add: async (key) => void (await tx.insert(s.rateHits).values({ key })),
    },
    idempotency: {
      async claim(scope, key, requestHash) {
        const rows = await tx
          .insert(s.idempotencyKeys)
          .values({ scope, key, requestHash, expiresAt: new Date(Date.now() + IDEMPOTENCY_TTL_MS) })
          .onConflictDoNothing()
          .returning({ key: s.idempotencyKeys.key });
        return rows.length === 1;
      },
      async find(scope, key) {
        const [row] = await tx
          .select()
          .from(s.idempotencyKeys)
          .where(and(eq(s.idempotencyKeys.scope, scope), eq(s.idempotencyKeys.key, key)));
        return row ? { requestHash: row.requestHash, response: row.response } : null;
      },
      async complete(scope, key, response) {
        await tx
          .update(s.idempotencyKeys)
          .set({ response })
          .where(and(eq(s.idempotencyKeys.scope, scope), eq(s.idempotencyKeys.key, key)));
      },
    },
  };
}

export const createUnitOfWork = (db: Database): UnitOfWork => ({
  run: (work) => db.transaction((tx) => work(repositories(tx))),
});
