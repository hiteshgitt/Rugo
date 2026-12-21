import type { AppAuthRepository } from '@rugo/core';
import { and, count, eq, gt, gte, isNotNull, isNull, lt, ne, or, sql } from 'drizzle-orm';
import type { Tx } from './unit-of-work';
import * as s from './schema';

export function appAuthRepository(tx: Tx): AppAuthRepository {
  const codes = s.customerSignInCodes;
  const sessions = s.customerSessions;
  return {
    async countChallengesSince(phone, since) {
      const [row] = await tx
        .select({ n: count() })
        .from(codes)
        .where(and(eq(codes.phone, phone), gte(codes.createdAt, since)));
      return row?.n ?? 0;
    },
    async createChallenge(c) {
      const [row] = await tx.insert(codes).values(c).returning({ id: codes.id });
      if (!row) throw new Error('insert failed');
      return row;
    },
    async lockChallenge(id) {
      const [row] = await tx.select().from(codes).where(eq(codes.id, id)).for('update');
      return row ?? null;
    },
    async recordAttempt(id) {
      await tx
        .update(codes)
        .set({ attempts: sql`least(${codes.attempts} + 1, 10)` })
        .where(eq(codes.id, id));
    },
    async openWhatsAppChallenges(phone, now) {
      return tx
        .select({ id: codes.id, codeHash: codes.codeHash, provenAt: codes.provenAt })
        .from(codes)
        .where(
          and(eq(codes.phone, phone), eq(codes.method, 'whatsapp'), isNull(codes.consumedAt), gt(codes.expiresAt, now)),
        )
        .orderBy(sql`${codes.createdAt} desc`)
        .limit(5);
    },
    async attachTelegram(id, telegramUserId) {
      await tx.update(codes).set({ channelRef: telegramUserId }).where(eq(codes.id, id));
    },
    async openTelegramChallenge(telegramUserId, now) {
      const [row] = await tx
        .select({ id: codes.id, phone: codes.phone, provenAt: codes.provenAt })
        .from(codes)
        .where(
          and(
            eq(codes.channelRef, telegramUserId),
            eq(codes.method, 'telegram'),
            isNull(codes.consumedAt),
            gt(codes.expiresAt, now),
          ),
        )
        .orderBy(sql`${codes.createdAt} desc`)
        .limit(1);
      return row ?? null;
    },
    async markProven(id, at) {
      await tx
        .update(codes)
        .set({ provenAt: at })
        .where(and(eq(codes.id, id), isNull(codes.provenAt)));
    },
    async consumeChallenge(id) {
      await tx.update(codes).set({ consumedAt: new Date() }).where(eq(codes.id, id));
    },
    async phoneMatches(phone) {
      const rows = await tx
        .select({
          customerId: s.customerContacts.customerId,
          contactId: s.customerContacts.id,
          verifiedAt: s.customerContacts.verifiedAt,
          contactCreatedAt: s.customerContacts.createdAt,
          status: s.customers.status,
        })
        .from(s.customerContacts)
        .innerJoin(s.customers, eq(s.customers.id, s.customerContacts.customerId))
        .where(and(eq(s.customerContacts.channel, 'phone'), eq(s.customerContacts.normalized, phone)))
        .limit(20);
      return rows.map((r) => ({
        customerId: r.customerId,
        contactId: r.contactId,
        verified: r.verifiedAt !== null,
        contactCreatedAt: r.contactCreatedAt,
        customerActive: r.status === 'active',
      }));
    },
    async verifyContact(contactId) {
      await tx
        .update(s.customerContacts)
        .set({ verifiedAt: new Date() })
        .where(and(eq(s.customerContacts.id, contactId), isNull(s.customerContacts.verifiedAt)));
    },
    async createSession(session) {
      const [row] = await tx.insert(sessions).values(session).returning({ id: sessions.id });
      if (!row) throw new Error('insert failed');
      return row;
    },
    async findSession(tokenHash) {
      const [row] = await tx.select().from(sessions).where(eq(sessions.tokenHash, tokenHash));
      return row
        ? {
            id: row.id,
            customerId: row.customerId,
            expiresAt: row.expiresAt,
            revokedAt: row.revokedAt,
            lastSeenAt: row.lastSeenAt,
          }
        : null;
    },
    async touchSession(id) {
      await tx.update(sessions).set({ lastSeenAt: new Date() }).where(eq(sessions.id, id));
    },
    async revokeSession(tokenHash) {
      await tx
        .update(sessions)
        .set({ revokedAt: new Date() })
        .where(and(eq(sessions.tokenHash, tokenHash), isNull(sessions.revokedAt)));
    },
    async setPushToken(tokenHash, pushToken, now) {
      if (pushToken)
        await tx
          .update(sessions)
          .set({ pushToken: null })
          .where(and(eq(sessions.pushToken, pushToken), ne(sessions.tokenHash, tokenHash)));
      const rows = await tx
        .update(sessions)
        .set({ pushToken, pushedUntil: now })
        .where(and(eq(sessions.tokenHash, tokenHash), isNull(sessions.revokedAt), gt(sessions.expiresAt, now)))
        .returning({ id: sessions.id });
      return rows.length > 0;
    },
    async pushTargets(now) {
      const rows = await tx
        .select({
          sessionId: sessions.id,
          customerId: sessions.customerId,
          pushToken: sessions.pushToken,
          pushedUntil: sessions.pushedUntil,
        })
        .from(sessions)
        .innerJoin(s.customers, eq(s.customers.id, sessions.customerId))
        .where(
          and(
            isNotNull(sessions.pushToken),
            isNull(sessions.revokedAt),
            gt(sessions.expiresAt, now),
            eq(s.customers.status, 'active'),
          ),
        )
        .limit(1000);
      return rows.flatMap((r) =>
        r.pushToken ? [{ ...r, pushToken: r.pushToken, pushedUntil: r.pushedUntil ?? now }] : [],
      );
    },
    markPushed: async (sessionId, until) =>
      void (await tx.update(sessions).set({ pushedUntil: until }).where(eq(sessions.id, sessionId))),
    dropPushToken: async (pushToken) =>
      void (await tx.update(sessions).set({ pushToken: null }).where(eq(sessions.pushToken, pushToken))),
  };
}

/** Removes sign-in codes older than a day and sessions that ended over a week ago. */
export async function purgeSignInData(tx: Tx): Promise<void> {
  const day = new Date(Date.now() - 24 * 60 * 60_000);
  const week = new Date(Date.now() - 7 * 24 * 60 * 60_000);
  await tx.delete(s.customerSignInCodes).where(lt(s.customerSignInCodes.createdAt, day));
  await tx
    .delete(s.customerSessions)
    .where(or(lt(s.customerSessions.expiresAt, week), lt(s.customerSessions.revokedAt, week)));
}
