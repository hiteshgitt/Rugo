import {
  trustStatus,
  type AttemptOutcome,
  type AttemptPurpose,
  type Business,
  type BusinessRepository,
  type CapabilityRepository,
  type CloseReason,
  type RequestRepository,
  type RequestState,
  type Requirements,
  type SafeMetadata,
  type ServiceRequest,
  type Source,
  type TrustLevel,
} from '@rugo/core';
import { and, asc, desc, eq, gt, inArray, isNull, notInArray, sql, type SQL } from 'drizzle-orm';
import * as s from './schema';
import { one, type Tx } from './unit-of-work';

const CLOSED = ['COMPLETED', 'CANCELLED', 'FAILED'];

const toRequest = (row: typeof s.serviceRequests.$inferSelect): ServiceRequest => ({
  ...row,
  state: row.state as RequestState,
  closeReason: row.closeReason as CloseReason | null,
  requirements: row.requirements as Requirements,
});

export function capabilityRepository(tx: Tx): CapabilityRepository {
  const first = async (where: SQL) => (await tx.select().from(s.capabilities).where(where))[0] ?? null;
  return {
    list: () => tx.select().from(s.capabilities).orderBy(asc(s.capabilities.key)),
    findById: (id) => first(eq(s.capabilities.id, id)),
    findByKey: (key) => first(eq(s.capabilities.key, key)),
  };
}

export function requestRepository(tx: Tx): RequestRepository {
  const r = s.serviceRequests;
  return {
    insert: async (values) => toRequest(one(await tx.insert(r).values(values).returning())),
    async find(id) {
      const [row] = await tx.select().from(r).where(eq(r.id, id));
      return row ? toRequest(row) : null;
    },
    async lock(id) {
      const [row] = await tx.select().from(r).where(eq(r.id, id)).for('update');
      return row ? toRequest(row) : null;
    },
    async listByCustomer(customerId) {
      const rows = await tx.select().from(r).where(eq(r.customerId, customerId)).orderBy(desc(r.createdAt)).limit(100);
      return rows.map(toRequest);
    },
    async list({ open }) {
      const rows = await tx
        .select()
        .from(r)
        .where(open ? notInArray(r.state, CLOSED) : inArray(r.state, CLOSED))
        .orderBy(open ? asc(r.createdAt) : desc(r.createdAt))
        .limit(100);
      return rows.map(toRequest);
    },
    update: async (id, change) =>
      toRequest(
        one(
          await tx
            .update(r)
            .set({ ...change, version: sql`${r.version} + 1`, updatedAt: new Date() })
            .where(eq(r.id, id))
            .returning(),
        ),
      ),
    addEvent: async (requestId, event) => void (await tx.insert(s.taskEvents).values({ requestId, ...event })),
    async events(requestId) {
      const rows = await tx
        .select()
        .from(s.taskEvents)
        .where(eq(s.taskEvents.requestId, requestId))
        .orderBy(asc(s.taskEvents.seq));
      return rows.map((e) => ({ ...e, payload: e.payload as SafeMetadata }));
    },
    addApproval: async (requestId, a) =>
      one(
        await tx
          .insert(s.approvals)
          .values({ requestId, type: 'execution', ...a })
          .returning({ id: s.approvals.id }),
      ),
    async latestApproval(requestId) {
      const [row] = await tx
        .select()
        .from(s.approvals)
        .where(and(eq(s.approvals.requestId, requestId), eq(s.approvals.type, 'execution')))
        .orderBy(desc(s.approvals.seq))
        .limit(1);
      return row ?? null;
    },
    addNote: async (requestId, note) =>
      one(
        await tx
          .insert(s.operatorNotes)
          .values({ requestId, ...note })
          .returning({ id: s.operatorNotes.id }),
      ),
    notes: (requestId) =>
      tx
        .select()
        .from(s.operatorNotes)
        .where(eq(s.operatorNotes.requestId, requestId))
        .orderBy(asc(s.operatorNotes.createdAt)),
    async replaceLink(link) {
      await tx
        .update(s.statusLinks)
        .set({ revokedAt: new Date() })
        .where(and(eq(s.statusLinks.requestId, link.requestId), isNull(s.statusLinks.revokedAt)));
      await tx.insert(s.statusLinks).values(link);
    },
    async findLiveLink(tokenHash, now) {
      const [row] = await tx
        .select()
        .from(s.statusLinks)
        .where(
          and(
            eq(s.statusLinks.tokenHash, tokenHash),
            isNull(s.statusLinks.revokedAt),
            gt(s.statusLinks.expiresAt, now),
          ),
        );
      return row ?? null;
    },
  };
}

export function businessRepository(tx: Tx): BusinessRepository {
  const b = s.businesses;
  const rec = s.businessSourceRecords;

  async function load(where: SQL | undefined): Promise<Business[]> {
    const rows = await tx
      .select({ business: b, record: rec, source: s.sources })
      .from(b)
      .innerJoin(rec, eq(rec.businessId, b.id))
      .innerJoin(s.sources, eq(s.sources.id, rec.sourceId))
      .where(where)
      .orderBy(asc(b.name))
      .limit(200);
    const ids = rows.map((row) => row.business.id);
    const events = ids.length
      ? await tx
          .select()
          .from(s.verificationEvents)
          .where(inArray(s.verificationEvents.businessId, ids))
          .orderBy(asc(s.verificationEvents.seq))
      : [];
    return rows.map(({ business, record, source }) => ({
      id: business.id,
      name: business.name,
      category: business.category,
      city: business.city,
      locality: business.locality,
      phone: business.phone,
      simulated: business.simulated,
      doNotContact: business.doNotContact,
      trust: trustStatus(
        events
          .filter((e) => e.businessId === business.id)
          .map((e) => ({ level: e.level as TrustLevel, status: e.status as 'granted' | 'revoked' })),
      ),
      source: {
        key: source.key,
        name: source.name,
        externalRef: record.externalRef,
        retrievedAt: record.retrievedAt,
        permittedUses: source.permittedUses,
        enabled: source.enabled,
      },
    }));
  }

  return {
    async findSource(key) {
      const [row] = await tx.select().from(s.sources).where(eq(s.sources.key, key));
      return row ? { ...row, kind: row.kind as Source['kind'] } : null;
    },
    async upsert({ externalRef, ...business }, sourceId) {
      // Serialises writers of the same source reference.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`${sourceId}:${externalRef}`}, 0))`);
      const [existing] = await tx
        .update(rec)
        .set({ retrievedAt: new Date() })
        .where(and(eq(rec.sourceId, sourceId), eq(rec.externalRef, externalRef)))
        .returning({ id: rec.businessId });
      if (existing) return { id: existing.id, created: false };
      const { id } = one(await tx.insert(b).values(business).returning({ id: b.id }));
      await tx.insert(rec).values({ businessId: id, sourceId, externalRef });
      return { id, created: true };
    },
    search: ({ category, city }) =>
      load(
        and(
          category ? eq(b.category, category) : undefined,
          city ? eq(sql`lower(${b.city})`, city.toLowerCase()) : undefined,
        ),
      ),
    async lock(id) {
      await tx.select({ id: b.id }).from(b).where(eq(b.id, id)).for('update');
      return (await load(eq(b.id, id)))[0] ?? null;
    },
    setDoNotContact: async (id) =>
      void (await tx.update(b).set({ doNotContact: true, updatedAt: new Date() }).where(eq(b.id, id))),
    addCandidate: async (requestId, businessId) =>
      void (await tx.insert(s.requestCandidates).values({ requestId, businessId }).onConflictDoNothing()),
    async candidates(requestId) {
      const rows = await tx.select().from(s.requestCandidates).where(eq(s.requestCandidates.requestId, requestId));
      if (!rows.length) return [];
      const businesses = await load(
        inArray(
          b.id,
          rows.map((row) => row.businessId),
        ),
      );
      const attempts = await tx
        .select()
        .from(s.providerContactAttempts)
        .where(eq(s.providerContactAttempts.requestId, requestId))
        .orderBy(asc(s.providerContactAttempts.seq));
      return businesses.flatMap((business) => {
        const row = rows.find((x) => x.businessId === business.id);
        if (!row) return [];
        const own = attempts.filter((a) => a.businessId === business.id);
        return [
          {
            business,
            discoveredAt: row.discoveredAt,
            attempts: own.map((a) => ({
              id: a.id,
              outcome: a.outcome as AttemptOutcome,
              purpose: a.purpose as AttemptPurpose,
              simulated: a.simulated,
              staffId: a.staffId,
              occurredAt: a.occurredAt,
            })),
          },
        ];
      });
    },
    addAttempt: async (requestId, a) =>
      one(
        await tx
          .insert(s.providerContactAttempts)
          .values({ requestId, ...a })
          .returning({ id: s.providerContactAttempts.id }),
      ),
    async hasRealContact(businessId) {
      const a = s.providerContactAttempts;
      const rows = await tx
        .select({ id: a.id })
        .from(a)
        .where(and(eq(a.businessId, businessId), eq(a.outcome, 'reached'), eq(a.simulated, false)))
        .limit(1);
      return rows.length === 1;
    },
    addVerification: async (businessId, v) =>
      one(
        await tx
          .insert(s.verificationEvents)
          .values({ businessId, ...v })
          .returning({ id: s.verificationEvents.id }),
      ),
  };
}
