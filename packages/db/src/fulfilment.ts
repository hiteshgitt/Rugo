import type {
  ApprovalLink,
  Booking,
  BookingState,
  FulfilmentRepository,
  LedgerEntry,
  Payment,
  PaymentRepository,
  PaymentState,
  Quote,
  SupportCase,
} from '@rugo/core';
import { and, asc, desc, eq, gt, isNull, lt } from 'drizzle-orm';
import * as s from './schema';
import { one, type Tx } from './unit-of-work';

const toQuote = (row: typeof s.providerQuotes.$inferSelect): Quote => ({
  id: row.id,
  requestId: row.requestId,
  businessId: row.businessId,
  attemptId: row.attemptId,
  scopeHash: row.scopeHash,
  status: row.status as Quote['status'],
  simulated: row.simulated,
  totalPaise: row.totalPaise,
  taxIncluded: row.taxIncluded,
  includes: row.includes,
  availability: row.availability,
  warranty: row.warranty,
  cancellationTerms: row.cancellationTerms,
  paymentTiming: row.paymentTiming as Quote['paymentTiming'],
  confirmerRole: row.confirmerRole as Quote['confirmerRole'],
  expiresAt: row.expiresAt,
  recordedBy: row.recordedBy,
  createdAt: row.createdAt,
});
const toBooking = (row: typeof s.bookings.$inferSelect): Booking => ({ ...row, state: row.state as BookingState });
const toCase = (row: typeof s.supportCases.$inferSelect): SupportCase => ({
  ...row,
  category: row.category as SupportCase['category'],
  state: row.state as SupportCase['state'],
});

export function fulfilmentRepository(tx: Tx): FulfilmentRepository {
  return {
    async addQuote(q) {
      // Withdrawals spread an existing quote; its identity must not be reused.
      const { id, createdAt, ...values } = q as Partial<Quote> & typeof q;
      void id;
      void createdAt;
      return toQuote(one(await tx.insert(s.providerQuotes).values(values).returning()));
    },
    quotes: async (requestId) =>
      (
        await tx
          .select()
          .from(s.providerQuotes)
          .where(eq(s.providerQuotes.requestId, requestId))
          .orderBy(asc(s.providerQuotes.seq))
      ).map(toQuote),
    addBooking: async (b) => toBooking(one(await tx.insert(s.bookings).values(b).returning())),
    async latestBooking(requestId) {
      const [row] = await tx
        .select()
        .from(s.bookings)
        .where(eq(s.bookings.requestId, requestId))
        .orderBy(desc(s.bookings.seq))
        .limit(1);
      return row ? toBooking(row) : null;
    },
    updateBooking: async (id, change) => void (await tx.update(s.bookings).set(change).where(eq(s.bookings.id, id))),
    addBookingEvent: async (bookingId, e) => void (await tx.insert(s.bookingEvents).values({ bookingId, ...e })),
    async followUpsDue(now) {
      const rows = await tx
        .select({ id: s.bookings.requestId })
        .from(s.bookings)
        .where(and(eq(s.bookings.state, 'CONFIRMED'), lt(s.bookings.appointmentEnd, now)));
      return rows.map((r) => r.id);
    },
    addCase: async (c) => one(await tx.insert(s.supportCases).values(c).returning({ id: s.supportCases.id })),
    async findCase(id) {
      const [row] = await tx.select().from(s.supportCases).where(eq(s.supportCases.id, id));
      return row ? toCase(row) : null;
    },
    cases: async (requestId) =>
      (
        await tx
          .select()
          .from(s.supportCases)
          .where(eq(s.supportCases.requestId, requestId))
          .orderBy(asc(s.supportCases.createdAt))
      ).map(toCase),
    resolveCase: async (id, resolution, resolvedBy) =>
      void (await tx
        .update(s.supportCases)
        .set({ state: 'RESOLVED', resolution, resolvedBy, resolvedAt: new Date() })
        .where(eq(s.supportCases.id, id))),
    addFeedback: async (f) => void (await tx.insert(s.feedback).values(f)),
    async replaceApprovalLink(link) {
      await tx
        .update(s.approvalLinks)
        .set({ revokedAt: new Date() })
        .where(and(eq(s.approvalLinks.requestId, link.requestId), isNull(s.approvalLinks.revokedAt)));
      await tx.insert(s.approvalLinks).values(link);
    },
    async lockApprovalLink(tokenHash, now): Promise<ApprovalLink | null> {
      const l = s.approvalLinks;
      const [row] = await tx
        .select()
        .from(l)
        .where(and(eq(l.tokenHash, tokenHash), isNull(l.revokedAt), gt(l.expiresAt, now)))
        .for('update');
      return row ?? null;
    },
    updateApprovalLink: async (id, change) =>
      void (await tx.update(s.approvalLinks).set(change).where(eq(s.approvalLinks.id, id))),
  };
}

const toPayment = (row: typeof s.payments.$inferSelect): Payment => ({ ...row, state: row.state as PaymentState });
const toEntry = (row: typeof s.executionCharges.$inferSelect): LedgerEntry => ({
  id: row.id,
  kind: row.kind as LedgerEntry['kind'],
  amountPaise: row.amountPaise,
  reversesId: row.reversesId,
});

export function paymentRepository(tx: Tx): PaymentRepository {
  const c = s.executionCharges;
  const p = s.payments;
  return {
    addCharge: async (charge) =>
      one(
        await tx
          .insert(c)
          .values({ kind: 'charge', ...charge })
          .returning({ id: c.id }),
      ),
    async addReversal(chargeId, reason) {
      const charge = one(await tx.select().from(c).where(eq(c.id, chargeId)));
      const rows = await tx
        .insert(c)
        .values({
          kind: 'reversal',
          requestId: charge.requestId,
          reversesId: chargeId,
          amountPaise: charge.amountPaise,
          reason,
        })
        .onConflictDoNothing()
        .returning({ id: c.id });
      return rows[0] ?? null;
    },
    async findCharge(id) {
      const [row] = await tx.select().from(c).where(eq(c.id, id));
      if (!row) return null;
      const reversal = await tx.select({ id: c.id }).from(c).where(eq(c.reversesId, id));
      return { ...toEntry(row), requestId: row.requestId, reversed: reversal.length > 0 };
    },
    ledger: async (requestId) =>
      (await tx.select().from(c).where(eq(c.requestId, requestId)).orderBy(asc(c.seq))).map(toEntry),
    async openPayment(chargeId, provider, amountPaise) {
      await tx.insert(p).values({ chargeId, provider, amountPaise }).onConflictDoNothing({ target: p.chargeId });
      return toPayment(one(await tx.select().from(p).where(eq(p.chargeId, chargeId)).for('update')));
    },
    async lockPayment(by) {
      const where = 'id' in by ? eq(p.id, by.id) : and(eq(p.provider, by.provider), eq(p.providerRef, by.providerRef));
      const [row] = await tx.select().from(p).where(where).for('update');
      return row ? toPayment(row) : null;
    },
    updatePayment: async (id, change) =>
      void (await tx
        .update(p)
        .set({ ...change, updatedAt: new Date() })
        .where(eq(p.id, id))),
    async addEvent(e) {
      const rows = await tx
        .insert(s.paymentEvents)
        .values(e)
        .onConflictDoNothing()
        .returning({ id: s.paymentEvents.id });
      return rows.length === 1;
    },
    addRefund: async (paymentId, amountPaise) =>
      one(await tx.insert(s.refunds).values({ paymentId, amountPaise }).returning({ id: s.refunds.id })),
    refunds: async (paymentId) =>
      (await tx.select().from(s.refunds).where(eq(s.refunds.paymentId, paymentId))).map((r) => ({
        id: r.id,
        amountPaise: r.amountPaise,
        state: r.state as 'PENDING' | 'SUCCEEDED',
      })),
    markRefunded: async (id) =>
      void (await tx.update(s.refunds).set({ state: 'SUCCEEDED' }).where(eq(s.refunds.id, id))),
  };
}
