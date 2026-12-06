import type {
  Control,
  ControlKey,
  OpsMark,
  PilotMetrics,
  ControlRepository,
  HealthSignals,
  InsightRepository,
  Metrics,
  PrivacyRepository,
  PrivacyRequest,
} from '@rugo/core';
import { and, asc, count, desc, eq, gte, inArray, isNotNull, or, sql } from 'drizzle-orm';
import * as s from './schema';
import { one, type Tx } from './unit-of-work';

export function controlRepository(tx: Tx): ControlRepository {
  const k = s.platformControls;
  const toControl = (row: typeof k.$inferSelect): Control => ({
    key: row.key as ControlKey,
    enabled: row.enabled,
    dailyLimit: row.dailyLimit,
  });
  return {
    list: async () => (await tx.select().from(k).orderBy(asc(k.key))).map(toControl),
    async find(key) {
      const [row] = await tx.select().from(k).where(eq(k.key, key));
      return row ? toControl(row) : null;
    },
    async lock(key) {
      const [row] = await tx.select().from(k).where(eq(k.key, key)).for('update');
      return row ? toControl(row) : null;
    },
    update: async (key, change) =>
      void (await tx
        .update(k)
        .set({ ...change, updatedAt: new Date() })
        .where(eq(k.key, key))),
    async requestsCreatedSince(since) {
      const [row] = await tx
        .select({ n: count() })
        .from(s.serviceRequests)
        .where(gte(s.serviceRequests.createdAt, since));
      return row?.n ?? 0;
    },
  };
}

const ERASED = '[erased]';
const ERASED_REQUIREMENTS = {
  applianceType: 'unknown',
  issue: 'other',
  description: ERASED,
  locality: ERASED,
  pinCode: ERASED,
  preferredTime: ERASED,
};

export function privacyRepository(tx: Tx): PrivacyRepository {
  const p = s.privacyRequests;
  const toPrivacy = (row: typeof p.$inferSelect): PrivacyRequest => ({
    ...row,
    kind: row.kind as PrivacyRequest['kind'],
    state: row.state as PrivacyRequest['state'],
  });
  const requestIds = (customerId: string) =>
    tx.select({ id: s.serviceRequests.id }).from(s.serviceRequests).where(eq(s.serviceRequests.customerId, customerId));
  /** Linked conversations, plus those from a number this customer has verified as theirs. */
  const conversationIds = (customerId: string) =>
    tx
      .select({ id: s.conversations.id })
      .from(s.conversations)
      .where(
        or(
          inArray(s.conversations.requestId, requestIds(customerId)),
          inArray(
            s.conversations.caller,
            tx
              .select({ n: s.customerContacts.normalized })
              .from(s.customerContacts)
              .where(and(eq(s.customerContacts.customerId, customerId), isNotNull(s.customerContacts.verifiedAt))),
          ),
        ),
      );

  return {
    open: async (values) => one(await tx.insert(p).values(values).returning({ id: p.id })),
    async lock(id) {
      const [row] = await tx.select().from(p).where(eq(p.id, id)).for('update');
      return row ? toPrivacy(row) : null;
    },
    list: async () => (await tx.select().from(p).orderBy(desc(p.createdAt)).limit(100)).map(toPrivacy),
    close: async (id, state, reason) =>
      void (await tx.update(p).set({ state, reason, closedAt: new Date() }).where(eq(p.id, id))),
    correct: async (customerId, change) =>
      void (await tx
        .update(s.customers)
        .set({ ...change, updatedAt: new Date() })
        .where(eq(s.customers.id, customerId))),
    async export(customerId) {
      const requests = requestIds(customerId);
      const talks = conversationIds(customerId);
      return {
        customer: await tx.select().from(s.customers).where(eq(s.customers.id, customerId)),
        contacts: await tx.select().from(s.customerContacts).where(eq(s.customerContacts.customerId, customerId)),
        consents: await tx
          .select()
          .from(s.consentRecords)
          .where(eq(s.consentRecords.customerId, customerId))
          .orderBy(asc(s.consentRecords.seq)),
        requests: await tx.select().from(s.serviceRequests).where(eq(s.serviceRequests.customerId, customerId)),
        history: await tx
          .select()
          .from(s.taskEvents)
          .where(inArray(s.taskEvents.requestId, requests))
          .orderBy(asc(s.taskEvents.seq)),
        approvals: await tx.select().from(s.approvals).where(inArray(s.approvals.requestId, requests)),
        quotes: await tx.select().from(s.providerQuotes).where(inArray(s.providerQuotes.requestId, requests)),
        bookings: await tx.select().from(s.bookings).where(inArray(s.bookings.requestId, requests)),
        notes: await tx.select().from(s.operatorNotes).where(inArray(s.operatorNotes.requestId, requests)),
        cases: await tx.select().from(s.supportCases).where(inArray(s.supportCases.requestId, requests)),
        feedback: await tx.select().from(s.feedback).where(inArray(s.feedback.requestId, requests)),
        messages: await tx.select().from(s.messages).where(eq(s.messages.customerId, customerId)),
        conversations: await tx.select().from(s.conversations).where(inArray(s.conversations.id, talks)),
        transcripts: await tx
          .select()
          .from(s.conversationTurns)
          .where(inArray(s.conversationTurns.conversationId, talks))
          .orderBy(asc(s.conversationTurns.seq)),
        shopQuestions: await tx.select().from(s.shopQuestions).where(inArray(s.shopQuestions.conversationId, talks)),
        sharedBillPrices: await tx
          .select({
            item: s.priceQuotes.item,
            pricePaise: s.priceQuotes.pricePaise,
            seller: s.priceQuotes.seller,
            pinCode: s.priceQuotes.pinCode,
            observedAt: s.priceQuotes.observedAt,
          })
          .from(s.priceQuotes)
          .where(eq(s.priceQuotes.customerId, customerId)),
      };
    },
    async blockers(customerId) {
      const requests = requestIds(customerId);
      const [open] = await tx
        .select({ n: count() })
        .from(s.serviceRequests)
        .where(
          and(
            eq(s.serviceRequests.customerId, customerId),
            sql`${s.serviceRequests.state} not in ('COMPLETED','CANCELLED','FAILED')`,
          ),
        );
      const [booked] = await tx
        .select({ n: count() })
        .from(s.bookings)
        .where(
          and(
            inArray(s.bookings.requestId, requests),
            inArray(s.bookings.state, ['PENDING', 'CONFIRMED', 'CANCEL_REQUESTED']),
          ),
        );
      const [cases] = await tx
        .select({ n: count() })
        .from(s.supportCases)
        .where(and(inArray(s.supportCases.requestId, requests), eq(s.supportCases.state, 'OPEN')));
      return (open?.n ?? 0) + (booked?.n ?? 0) + (cases?.n ?? 0);
    },
    async erase(customerId) {
      const requests = requestIds(customerId);
      const talks = (await conversationIds(customerId)).map((row) => row.id);
      if (talks.length) {
        await tx.delete(s.conversationTurns).where(inArray(s.conversationTurns.conversationId, talks));
        await tx.delete(s.shopQuestions).where(inArray(s.shopQuestions.conversationId, talks));
        await tx
          .update(s.conversations)
          .set({
            caller: null,
            draft: {},
            found: {},
            state: 'ENDED',
            endedAt: sql`coalesce(${s.conversations.endedAt}, now())`,
            version: sql`${s.conversations.version} + 1`,
          })
          .where(inArray(s.conversations.id, talks));
      }
      await tx.delete(s.messages).where(eq(s.messages.customerId, customerId));
      // Prices from their bills stay in the price book, no longer linked to them.
      await tx.update(s.priceQuotes).set({ customerId: null }).where(eq(s.priceQuotes.customerId, customerId));
      await tx.delete(s.operatorNotes).where(inArray(s.operatorNotes.requestId, requests));
      await tx.delete(s.feedback).where(inArray(s.feedback.requestId, requests));
      await tx.delete(s.statusLinks).where(inArray(s.statusLinks.requestId, requests));
      await tx.delete(s.approvalLinks).where(inArray(s.approvalLinks.requestId, requests));
      await tx
        .update(s.supportCases)
        .set({ description: ERASED, resolution: ERASED })
        .where(and(inArray(s.supportCases.requestId, requests), eq(s.supportCases.state, 'RESOLVED')));
      await tx
        .update(s.serviceRequests)
        .set({ requirements: ERASED_REQUIREMENTS })
        .where(eq(s.serviceRequests.customerId, customerId));
      const contacts = tx
        .select({ id: s.customerContacts.id })
        .from(s.customerContacts)
        .where(eq(s.customerContacts.customerId, customerId));
      // App sign-in: end every session and remove codes sent to this customer's numbers.
      await tx.delete(s.customerSessions).where(eq(s.customerSessions.customerId, customerId));
      const numbers = tx
        .select({ n: s.customerContacts.normalized })
        .from(s.customerContacts)
        .where(eq(s.customerContacts.customerId, customerId));
      await tx.delete(s.customerSignInCodes).where(inArray(s.customerSignInCodes.phone, numbers));
      await tx.delete(s.contactVerifications).where(inArray(s.contactVerifications.contactId, contacts));
      await tx.delete(s.customerContacts).where(eq(s.customerContacts.customerId, customerId));
      await tx
        .update(s.customers)
        .set({ displayName: null, city: null, pinCode: null, status: 'erased', updatedAt: new Date() })
        .where(eq(s.customers.id, customerId));
    },
  };
}

export function insightRepository(tx: Tx): InsightRepository {
  const rows = async <T>(query: ReturnType<typeof sql>): Promise<T> => one((await tx.execute(query)).rows) as T;
  return {
    async metrics(since) {
      const m = await rows<Record<string, string | null>>(sql`
        with flagged as (
          select r.*, exists (select 1 from provider_contact_attempts a where a.request_id = r.id and a.simulated)
                   or exists (select 1 from provider_quotes q where q.request_id = r.id and q.simulated)
                   or exists (select 1 from bookings b where b.request_id = r.id and b.simulated) as is_simulated
          from service_requests r where r.created_at >= ${since}
        ), real as (select * from flagged where not is_simulated)
        select
          (select count(*) from real) as created,
          (select count(*) from flagged where is_simulated) as simulated,
          (select count(*) from real r where exists (select 1 from approvals a where a.request_id = r.id and a.type = 'execution')) as accepted,
          (select count(*) from real where state = 'COMPLETED') as completed,
          (select count(*) from real r where state = 'COMPLETED' and exists (
             select 1 from bookings b join booking_events e on e.booking_id = b.id
             where b.request_id = r.id and e.type = 'COMPLETED' and e.evidence_ref is not null)) as completed_with_evidence,
          (select count(*) from real where state = 'FAILED') as failed,
          (select count(*) from real where state = 'CANCELLED') as cancelled,
          (select count(*) from provider_contact_attempts a join real r on r.id = a.request_id) as contact_attempts,
          (select count(*) from real r where not exists (select 1 from task_costs c where c.request_id = r.id)) as requests_without_cost,
          (select coalesce(sum(c.amount_paise), 0) from task_costs c join real r on r.id = c.request_id) as cost_paise,
          (select coalesce(sum(c.minutes), 0) from task_costs c join real r on r.id = c.request_id) as operator_minutes,
          (select coalesce(sum(case c.kind when 'charge' then c.amount_paise else -c.amount_paise end), 0)
             from execution_charges c join real r on r.id = c.request_id) as fees_paise,
          (select count(distinct customer_id) from real where state = 'COMPLETED') as customers_completed,
          (select count(distinct a.customer_id) from real a join real b on a.customer_id = b.customer_id and a.id <> b.id
             where a.state = 'COMPLETED' and b.created_at > a.created_at and b.created_at <= a.created_at + interval '30 days') as repeated,
          (select avg(f.rating) from feedback f join real r on r.id = f.request_id) as average_rating,
          (select count(f.rating) from feedback f join real r on r.id = f.request_id) as ratings`);
      const reasons = await tx.execute(sql`
        select close_reason as reason, count(*)::int as count from service_requests r
        where created_at >= ${since} and close_reason is not null
          and not exists (select 1 from provider_contact_attempts a where a.request_id = r.id and a.simulated)
          and not exists (select 1 from provider_quotes q where q.request_id = r.id and q.simulated)
        group by 1 order by 2 desc, 1`);
      const n = (key: string) => Number(m[key] ?? 0);
      return {
        created: n('created'),
        accepted: n('accepted'),
        completed: n('completed'),
        completedWithEvidence: n('completed_with_evidence'),
        failed: n('failed'),
        cancelled: n('cancelled'),
        simulated: n('simulated'),
        contactAttempts: n('contact_attempts'),
        requestsWithoutCost: n('requests_without_cost'),
        costPaise: n('cost_paise'),
        operatorMinutes: n('operator_minutes'),
        feesPaise: n('fees_paise'),
        customersCompleted: n('customers_completed'),
        customersRepeatedIn30Days: n('repeated'),
        averageRating: m.average_rating === null ? null : n('average_rating'),
        ratings: n('ratings'),
        closeReasons: reasons.rows as Metrics['closeReasons'],
      };
    },
    async pilot(since) {
      // Real calls only: staff voice tests use their own providers.
      const m = await rows<Record<string, string | null>>(sql`
        with calls as (
          select id, provider, channel from conversations where started_at >= ${since} and provider in ('app', 'exotel')
        ), qs as (
          select q.* from shop_questions q join calls c on c.id = q.conversation_id
        )
        select
          (select count(*) from calls where provider = 'app' and channel <> 'app') as calls_app,
          (select count(*) from calls where channel = 'app') as typed,
          (select count(*) from calls where provider = 'exotel') as calls_phone,
          (select count(distinct q.conversation_id) from qs q join calls c on c.id = q.conversation_id
             where c.channel <> 'app') as calls_with_question,
          (select count(*) from qs) as asked,
          (select count(*) from qs where status = 'answered') as answered,
          (select count(*) from qs where status = 'unreachable') as unreachable,
          (select count(*) from qs where status = 'open') as open,
          (select count(*) from qs where status = 'answered' and answered_by_link is not null) as by_shop,
          (select count(*) from qs where status = 'answered' and answered_by_link is null) as by_staff,
          (select count(*) from qs where status = 'answered' and answered_by_link is null
             and ai_answer is not null and coalesce((ai_answer->>'test')::boolean, false) = false) as by_staff_from_ai,
          (select percentile_cont(0.5) within group (order by extract(epoch from answered_at - created_at) / 60)
             from qs where status = 'answered' and answered_at is not null) as median_minutes,
          (select count(*) from qs where (answered_at is not null and answered_at - created_at > interval '30 minutes')
             or (status = 'open' and now() - created_at > interval '30 minutes')) as over_30,
          (select count(*) from shop_links where created_at >= ${since}) as invited,
          (select count(distinct answered_by_link) from shop_questions
             where answered_by_link is not null and answered_at >= ${since}) as answered_once,
          (select count(*) from shop_links where revoked_at is null and telegram_chat_id is not null) as on_telegram,
          (select count(*) from qs where rating = 'helpful') as helpful,
          (select count(*) from qs where rating = 'wrong') as wrong,
          (select count(*) from qs where rating = 'helpful' and answered_by_link is not null) as shop_helpful,
          (select count(*) from qs where rating is not null and answered_by_link is not null) as shop_rated,
          (select count(*) from qs where rating = 'helpful' and answered_by_link is null) as staff_helpful,
          (select count(*) from qs where rating is not null and answered_by_link is null) as staff_rated`);
      const wrongShops = await tx.execute(sql`
        select q.shop, count(*)::int as wrong from shop_questions q
        join conversations c on c.id = q.conversation_id and c.provider in ('app', 'exotel')
        where q.rating = 'wrong' and q.rated_at >= ${since}
        group by q.place_id, q.shop having count(*) > 1 order by 2 desc, 1 limit 20`);
      const sources = await tx.execute(sql`
        select source, count(*)::int as count from price_quotes where observed_at >= ${since} group by 1 order by 2 desc`);
      const n = (key: string) => Number(m[key] ?? 0);
      return {
        calls: {
          app: n('calls_app'),
          phone: n('calls_phone'),
          withQuestion: n('calls_with_question'),
          typed: n('typed'),
        },
        questions: {
          asked: n('asked'),
          answered: n('answered'),
          unreachable: n('unreachable'),
          open: n('open'),
          byShop: n('by_shop'),
          byStaff: n('by_staff'),
          byStaffFromAi: n('by_staff_from_ai'),
          medianMinutes: m.median_minutes === null ? null : Math.round(n('median_minutes')),
          over30Minutes: n('over_30'),
        },
        shops: { invited: n('invited'), answeredOnce: n('answered_once'), onTelegram: n('on_telegram') },
        ratings: {
          helpful: n('helpful'),
          wrong: n('wrong'),
          shopHelpful: n('shop_helpful'),
          shopRated: n('shop_rated'),
          staffHelpful: n('staff_helpful'),
          staffRated: n('staff_rated'),
        },
        wrongShops: wrongShops.rows as PilotMetrics['wrongShops'],
        prices: sources.rows as PilotMetrics['prices'],
      };
    },
    async health(now) {
      const h = await rows<Record<string, string | null>>(sql`
        select
          (select coalesce(extract(epoch from ${now}::timestamptz - min(created_at)), 0) from outbox where dispatched_at is null) as outbox_oldest,
          (select count(*) from pgboss.job where name = 'domain-events-dead' and state < 'completed') as dead,
          (select count(*) from messages where state = 'QUEUED' and created_at < ${now}::timestamptz - interval '15 minutes') as messages_stuck,
          (select count(*) from service_requests where state not in ('COMPLETED','CANCELLED','FAILED')
             and updated_at < ${now}::timestamptz - interval '48 hours') as stale,
          (select count(*) from bookings where state = 'CANCEL_REQUESTED') as cancellations,
          (select count(*) from conversations where state = 'HANDOFF' and assigned_to is null
             and started_at < ${now}::timestamptz - interval '10 minutes') as handoffs,
          (select count(*) from bookings where state = 'CONFIRMED' and appointment_end < ${now}::timestamptz) as follow_ups,
          (select count(*) from support_cases where state = 'OPEN' and category in ('safety','privacy')) as safety,
          (select coalesce(extract(epoch from ${now}::timestamptz - min(created_at)) / 86400, 0) from privacy_requests where state = 'OPEN') as privacy_days,
          (select extract(epoch from ${now}::timestamptz - max(seen_at)) from worker_heartbeats) as worker_silent,
          (select count(*) from shop_questions where status = 'open') as questions_open,
          (select count(*) from shop_questions where status = 'open'
             and created_at < ${now}::timestamptz - interval '30 minutes') as questions_late`);
      const n = (key: string) => Number(h[key] ?? 0);
      const signals: HealthSignals = {
        outboxOldestSeconds: n('outbox_oldest'),
        deadJobs: n('dead'),
        messagesStuck: n('messages_stuck'),
        requestsStale: n('stale'),
        cancellationsWaiting: n('cancellations'),
        handoffsWaiting: n('handoffs'),
        followUpsDue: n('follow_ups'),
        openSafetyCases: n('safety'),
        privacyOldestDays: n('privacy_days'),
        workerSilentSeconds: h.worker_silent === null ? null : n('worker_silent'),
        questionsOpen: n('questions_open'),
        questionsLate: n('questions_late'),
      };
      return signals;
    },
    addCost: async (c) => one(await tx.insert(s.taskCosts).values(c).returning({ id: s.taskCosts.id })),
    mark: async (key, detail) =>
      void (await tx
        .insert(s.opsMarks)
        .values({ key, detail, at: new Date() })
        .onConflictDoUpdate({ target: s.opsMarks.key, set: { detail, at: new Date() } })),
    unmark: async (key) => void (await tx.delete(s.opsMarks).where(eq(s.opsMarks.key, key))),
    marks: async () =>
      (await tx.select().from(s.opsMarks)).map((m) => ({ ...m, detail: m.detail as OpsMark['detail'] })),
    heartbeat: async (worker) =>
      void (await tx
        .insert(s.workerHeartbeats)
        .values({ worker, seenAt: new Date() })
        .onConflictDoUpdate({ target: s.workerHeartbeats.worker, set: { seenAt: new Date() } })),
  };
}
