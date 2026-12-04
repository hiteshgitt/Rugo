import type {
  Conversation,
  ConversationRepository,
  AiAnswer,
  CallFound,
  Draft,
  HandoffReason,
  Message,
  MessageRepository,
  MessageState,
  MessageTemplate,
  ShopQuestion,
  Turn,
} from '@rugo/core';
import { and, asc, count, desc, eq, gt, gte, inArray, isNotNull, lt, ne, sql } from 'drizzle-orm';
import * as s from './schema';
import { one, type Tx } from './unit-of-work';

const c = s.conversations;
const toConversation = (row: typeof c.$inferSelect): Conversation => ({
  id: row.id,
  channel: row.channel as Conversation['channel'],
  provider: row.provider,
  sessionRef: row.sessionRef,
  state: row.state as Conversation['state'],
  consent: row.consent as Conversation['consent'],
  consentTries: row.consentTries,
  caller: row.caller,
  draft: row.draft as Draft,
  turnCount: row.turnCount,
  handoffReason: row.handoffReason as HandoffReason | null,
  assignedTo: row.assignedTo,
  requestId: row.requestId,
  version: row.version,
  startedAt: row.startedAt,
  found: row.found as CallFound,
});

const toShopQuestion = (row: typeof s.shopQuestions.$inferSelect): ShopQuestion => ({
  ...row,
  status: row.status as ShopQuestion['status'],
  aiAnswer: row.aiAnswer as AiAnswer | null,
  rating: row.rating as ShopQuestion['rating'],
});

export function conversationRepository(tx: Tx): ConversationRepository {
  return {
    async claimEvent(provider, eventId, type) {
      const rows = await tx
        .insert(s.channelEvents)
        .values({ provider, eventId, type })
        .onConflictDoNothing()
        .returning({ id: s.channelEvents.eventId });
      return rows.length === 1;
    },
    start: async (values) => toConversation(one(await tx.insert(c).values(values).returning())),
    async lockBySession(provider, sessionRef) {
      const [row] = await tx
        .select()
        .from(c)
        .where(and(eq(c.provider, provider), eq(c.sessionRef, sessionRef)))
        .for('update');
      return row ? toConversation(row) : null;
    },
    async lock(id) {
      const [row] = await tx.select().from(c).where(eq(c.id, id)).for('update');
      return row ? toConversation(row) : null;
    },
    async find(id) {
      const [row] = await tx.select().from(c).where(eq(c.id, id));
      return row ? toConversation(row) : null;
    },
    list: async () => (await tx.select().from(c).orderBy(desc(c.startedAt)).limit(100)).map(toConversation),
    listAppCalls: async (customerId) =>
      (
        await tx
          .select()
          .from(c)
          .where(and(eq(c.provider, 'app'), sql`starts_with(${c.sessionRef}, ${`${customerId}.`})`))
          .orderBy(desc(c.startedAt))
          .limit(20)
      ).map(toConversation),
    addShopQuestion: async (q) => toShopQuestion(one(await tx.insert(s.shopQuestions).values(q).returning())),
    async shopQuestions({ conversationIds, open }) {
      if (conversationIds && !conversationIds.length) return [];
      const q = s.shopQuestions;
      return (
        await tx
          .select()
          .from(q)
          .where(
            and(
              conversationIds ? inArray(q.conversationId, conversationIds) : undefined,
              open ? eq(q.status, 'open') : undefined,
            ),
          )
          .orderBy(desc(q.createdAt))
          .limit(200)
      ).map(toShopQuestion);
    },
    async lockShopQuestion(id) {
      const [row] = await tx.select().from(s.shopQuestions).where(eq(s.shopQuestions.id, id)).for('update');
      return row ? toShopQuestion(row) : null;
    },
    rateShopQuestion: async (id, rating, at) =>
      void (await tx.update(s.shopQuestions).set({ rating, ratedAt: at }).where(eq(s.shopQuestions.id, id))),
    openQuestionsForPlace: async (placeId) =>
      (
        await tx
          .select()
          .from(s.shopQuestions)
          .where(and(eq(s.shopQuestions.placeId, placeId), eq(s.shopQuestions.status, 'open')))
          .orderBy(asc(s.shopQuestions.createdAt))
          .limit(20)
      ).map(toShopQuestion),
    startAiCall: async (id, at) =>
      void (await tx
        .update(s.shopQuestions)
        .set({ aiAttempts: sql`${s.shopQuestions.aiAttempts} + 1`, aiCalledAt: at })
        .where(eq(s.shopQuestions.id, id))),
    saveAiAnswer: async (id, answer) =>
      void (await tx.update(s.shopQuestions).set({ aiAnswer: answer }).where(eq(s.shopQuestions.id, id))),
    async aiCallsToPlace(placeId, since) {
      const [row] = await tx
        .select({ n: count() })
        .from(s.shopQuestions)
        .where(and(eq(s.shopQuestions.placeId, placeId), gte(s.shopQuestions.aiCalledAt, since)));
      return row?.n ?? 0;
    },
    optedOut: async (placeId) =>
      (await tx.select().from(s.businessOptOuts).where(eq(s.businessOptOuts.placeId, placeId))).length > 0,
    optOut: async (placeId, shop) =>
      void (await tx.insert(s.businessOptOuts).values({ placeId, shop }).onConflictDoNothing()),
    async answerShopQuestion(id, a) {
      await tx
        .update(s.shopQuestions)
        .set({ ...a, answeredAt: new Date() })
        .where(eq(s.shopQuestions.id, id));
    },
    update: async (id, change) =>
      toConversation(
        one(
          await tx
            .update(c)
            .set({
              ...change,
              version: sql`${c.version} + 1`,
              ...(change.state === 'ENDED' ? { endedAt: new Date() } : {}),
            })
            .where(eq(c.id, id))
            .returning(),
        ),
      ),
    addTurn: async (conversationId, turn) =>
      void (await tx.insert(s.conversationTurns).values({ conversationId, ...turn })),
    async turns(conversationId) {
      const rows = await tx
        .select()
        .from(s.conversationTurns)
        .where(eq(s.conversationTurns.conversationId, conversationId))
        .orderBy(asc(s.conversationTurns.seq));
      return rows.map((r) => ({ role: r.role as Turn['role'], text: r.text }));
    },
    async purgeEndedBefore(date) {
      const old = tx
        .select({ id: c.id })
        .from(c)
        .where(and(isNotNull(c.endedAt), lt(c.endedAt, date)));
      await tx.delete(s.conversationTurns).where(inArray(s.conversationTurns.conversationId, old));
      await tx.delete(s.shopQuestions).where(inArray(s.shopQuestions.conversationId, old));
      const rows = await tx
        .update(c)
        .set({ caller: null, draft: {}, found: {} })
        .where(
          and(
            isNotNull(c.endedAt),
            lt(c.endedAt, date),
            sql`(${c.caller} is not null or ${c.draft} <> '{}'::jsonb or ${c.found} <> '{}'::jsonb)`,
          ),
        )
        .returning({ id: c.id });
      return rows.length;
    },
  };
}

export function messageRepository(tx: Tx): MessageRepository {
  const m = s.messages;
  const v = s.contactVerifications;
  const toMessage = (row: typeof m.$inferSelect): Message => ({
    id: row.id,
    requestId: row.requestId,
    customerId: row.customerId,
    contactId: row.contactId,
    channel: row.channel as Message['channel'],
    template: row.template as MessageTemplate,
    state: row.state as MessageState,
    reason: row.reason,
    simulated: row.simulated,
    createdAt: row.createdAt,
  });
  return {
    add: async (values) => one(await tx.insert(m).values(values).returning({ id: m.id })),
    async lock(id) {
      const [row] = await tx.select().from(m).where(eq(m.id, id)).for('update');
      return row ? toMessage(row) : null;
    },
    async lockByRef(provider, providerRef) {
      const [row] = await tx
        .select()
        .from(m)
        .where(and(eq(m.provider, provider), eq(m.providerRef, providerRef)))
        .for('update');
      return row ? toMessage(row) : null;
    },
    update: async (id, change) => void (await tx.update(m).set(change).where(eq(m.id, id))),
    list: async (requestId) =>
      (await tx.select().from(m).where(eq(m.requestId, requestId)).orderBy(asc(m.createdAt))).map(toMessage),
    async countSince(contactId, since) {
      const [row] = await tx
        .select({ n: count() })
        .from(m)
        .where(and(eq(m.contactId, contactId), gt(m.createdAt, since), ne(m.state, 'SUPPRESSED')));
      return row?.n ?? 0;
    },
    optOut: async (normalized) => void (await tx.insert(s.messageOptOuts).values({ normalized }).onConflictDoNothing()),
    isOptedOut: async (normalized) =>
      (await tx.select().from(s.messageOptOuts).where(eq(s.messageOptOuts.normalized, normalized))).length > 0,
    replaceVerification: async (values) =>
      void (await tx
        .insert(v)
        .values(values)
        .onConflictDoUpdate({
          target: v.contactId,
          set: { tokenHash: values.tokenHash, expiresAt: values.expiresAt },
        })),
    async consumeVerification(tokenHash, now) {
      const [row] = await tx
        .delete(v)
        .where(and(eq(v.tokenHash, tokenHash), gt(v.expiresAt, now)))
        .returning({ contactId: v.contactId });
      return row?.contactId ?? null;
    },
    hasLiveVerification: async (tokenHash, now) =>
      (
        await tx
          .select({ id: v.id })
          .from(v)
          .where(and(eq(v.tokenHash, tokenHash), gt(v.expiresAt, now)))
      ).length > 0,
    async markVerified(contactId, now) {
      const k = s.customerContacts;
      const [contact] = await tx.select().from(k).where(eq(k.id, contactId));
      if (!contact) return false;
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`verify:${contact.channel}:${contact.normalized}`}, 0))`,
      );
      const holders = await tx
        .select({ id: k.id })
        .from(k)
        .where(
          and(
            eq(k.channel, contact.channel),
            eq(k.normalized, contact.normalized),
            isNotNull(k.verifiedAt),
            ne(k.id, contactId),
          ),
        );
      if (holders.length) return false;
      await tx.update(k).set({ verifiedAt: now }).where(eq(k.id, contactId));
      return true;
    },
  };
}
