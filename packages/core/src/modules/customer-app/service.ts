import { z } from 'zod';
import type { RequestContext } from '../../shared/actor';
import { AppError } from '../../shared/errors';
import type { UnitOfWork } from '../../shared/ports';
import { currentConsents } from '../consent/consent';
import { APP_NOTICE_VERSION } from '../app-auth/app-auth';

/** Consents a customer may give or withdraw in the app. Keeping their details (service delivery) is withdrawn by
 * deleting the account instead. */
export const appConsentInput = z.strictObject({
  purpose: z.enum(['provider_contact', 'messaging']),
  granted: z.boolean(),
});

export const updateProfileInput = z.strictObject({
  displayName: z.string().trim().min(1).max(120).nullable().optional(),
  preferredLanguage: z.enum(['mr', 'hi', 'en']).optional(),
  city: z.string().trim().min(1).max(80).nullable().optional(),
  pinCode: z
    .string()
    .regex(/^[1-9]\d{5}$/)
    .nullable()
    .optional(),
});

/** Plain-language updates a customer is told about. Anything not listed here (notes, contact attempts, staff
 * assignments, internal links) is never shown. */
const STATE_UPDATES: Record<string, { kind: string; title: string }> = {
  SOURCING: { kind: 'progress', title: 'We are finding providers for your request' },
  OPTIONS_READY: { kind: 'action', title: 'Options are ready: choose one' },
  PURCHASE_APPROVED: { kind: 'progress', title: 'You chose an option. We are arranging the visit' },
  FULFILLING: { kind: 'progress', title: 'Your visit is being arranged' },
  COMPLETED: { kind: 'done', title: 'Done. Tell us how it went' },
  CANCELLED: { kind: 'closed', title: 'Your request was cancelled' },
  FAILED: { kind: 'closed', title: 'We could not complete this request' },
};
const BOOKING_UPDATES: Record<string, { kind: string; title: string }> = {
  'booking.confirmed': { kind: 'good', title: 'Your visit is confirmed' },
  'booking.declined': { kind: 'progress', title: 'The provider could not take it. We are finding another' },
  'booking.cancelled': { kind: 'closed', title: 'Your visit was cancelled' },
  'booking.completed': { kind: 'done', title: 'The visit is done' },
  'booking.not_delivered': { kind: 'progress', title: 'The visit did not happen. We are looking into it' },
};

/** What a signed-in customer may see and change about themselves in the app. Never another customer's data. */
export function createCustomerAppService(uow: UnitOfWork) {
  const ownId = (ctx: RequestContext) => {
    if (ctx.actor.type !== 'customer') throw new AppError('FORBIDDEN', 'Customers only');
    return ctx.actor.id;
  };
  const audit = (ctx: RequestContext, action: string, objectType: string, objectId: string) => ({
    actorType: ctx.actor.type,
    actorId: ctx.actor.id,
    action,
    objectType,
    objectId,
    requestId: ctx.requestId,
    metadata: {},
  });

  return {
    async me(ctx: RequestContext) {
      const id = ownId(ctx);
      return uow.run(async (repos) => {
        const customer = await repos.customers.findById(id);
        if (customer?.status !== 'active') throw new AppError('NOT_FOUND', 'Account not found');
        return {
          id: customer.id,
          displayName: customer.displayName,
          preferredLanguage: customer.preferredLanguage,
          city: customer.city,
          pinCode: customer.pinCode,
          phones: customer.contacts
            .filter((c) => c.channel === 'phone')
            .map((c) => ({ number: c.normalized, verified: c.verifiedAt !== null })),
          consents: currentConsents(await repos.consents.list(id)),
        };
      });
    },

    async updateMe(ctx: RequestContext, input: unknown) {
      const id = ownId(ctx);
      const change = updateProfileInput.parse(input);
      await uow.run(async (repos) => {
        if (!(await repos.customers.lock(id))) throw new AppError('NOT_FOUND', 'Account not found');
        await repos.customers.update(id, change);
        await repos.audit.append(audit(ctx, 'customer.updated_in_app', 'customer', id));
      });
      return this.me(ctx);
    },

    async setConsent(ctx: RequestContext, input: unknown) {
      const id = ownId(ctx);
      const { purpose, granted } = appConsentInput.parse(input);
      await uow.run(async (repos) => {
        if (!(await repos.customers.lock(id))) throw new AppError('NOT_FOUND', 'Account not found');
        const event = await repos.consents.append(id, {
          purpose,
          status: granted ? 'granted' : 'withdrawn',
          channel: 'app',
          noticeVersion: APP_NOTICE_VERSION,
          evidenceRef: `app:${ctx.requestId}`,
          recordedBy: `customer:${id}`,
        });
        await repos.audit.append({
          ...audit(ctx, `consent.${granted ? 'granted' : 'withdrawn'}`, 'customer', id),
          metadata: { consentId: event.id, purpose },
        });
      });
      return this.me(ctx);
    },

    /** The customer's requests, as on a status link: no provider contact details, no staff notes. */
    async myRequests(ctx: RequestContext) {
      const id = ownId(ctx);
      return uow.run(async (repos) => {
        const requests = await repos.requests.listByCustomer(id);
        return Promise.all(
          requests.map(async (r) => ({
            id: r.id,
            reference: r.reference,
            category: (await repos.capabilities.findById(r.capabilityId))?.category ?? 'service',
            state: r.state,
            closeReason: r.closeReason,
            updatedAt: r.updatedAt,
          })),
        );
      });
    },

    /**
     * The customer's own app calls from the last 30 days: what Rugo noted and whether a request was made from it.
     * Phone-line calls are not shown: a number does not prove who called.
     */
    async myCalls(ctx: RequestContext) {
      const id = ownId(ctx);
      return uow.run(async (repos) => {
        const since = Date.now() - 30 * 24 * 60 * 60_000;
        const calls = (await repos.conversations.listAppCalls(id)).filter((c) => c.startedAt.getTime() >= since);
        const questions = await repos.conversations.shopQuestions({ conversationIds: calls.map((c) => c.id) });
        return calls.map((c) => ({
          id: c.id,
          startedAt: c.startedAt,
          state: c.state,
          handedOver: c.handoffReason !== null,
          noted: c.draft,
          requestId: c.requestId,
          found: c.found,
          questions: questions
            .filter((q) => q.conversationId === c.id)
            .map((q) => ({ id: q.id, shop: q.shop, question: q.question, status: q.status, answer: q.answer })),
        }));
      });
    },

    /**
     * One line about the customer's latest open request, or else their latest app call in the last 30 days, so Rugo
     * can ask whether they are calling about it. Null when there is nothing recent.
     */
    async recentSummary(ctx: RequestContext): Promise<string | null> {
      const id = ownId(ctx);
      return uow.run(async (repos) => {
        const open = (await repos.requests.listByCustomer(id)).find(
          (r) => !['COMPLETED', 'CANCELLED', 'FAILED'].includes(r.state),
        );
        if (open) {
          const category = (await repos.capabilities.findById(open.capabilityId))?.category ?? 'service';
          const what = category === 'ac_repair' ? 'AC repair' : category.replaceAll('_', ' ');
          const status = STATE_UPDATES[open.state]?.title ?? 'received';
          return `${what} request ${open.reference}, status: ${status.toLowerCase()}`;
        }
        const since = Date.now() - 30 * 24 * 60 * 60_000;
        const call = (await repos.conversations.listAppCalls(id)).find(
          (c) => c.startedAt.getTime() >= since && !c.requestId && Object.keys(c.draft).length > 0,
        );
        if (!call) return null;
        const d = call.draft;
        const what =
          d.need ??
          [d.applianceType && `${d.applianceType} AC`, d.issue?.replaceAll('_', ' ')].filter(Boolean).join(', ');
        return what
          ? `a call on ${call.startedAt.toISOString().slice(0, 10)} about: ${what}; Rugo's team is still working on it`
          : null;
      });
    },

    /** The customer's own updates, newest first, for the app's Updates feed and banner. */
    async myUpdates(ctx: RequestContext) {
      const id = ownId(ctx);
      return uow.run(async (repos) => {
        const updates: {
          id: string;
          requestId: string | null;
          reference: string;
          kind: string;
          title: string;
          detail: string | null;
          at: Date;
        }[] = [];
        for (const request of await repos.requests.listByCustomer(id)) {
          const booking = await repos.fulfilment.latestBooking(request.id);
          const visit = booking?.appointmentStart
            ? `Visit: ${booking.appointmentStart.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}`
            : null;
          for (const event of await repos.requests.events(request.id)) {
            const known =
              event.type === 'request.created'
                ? { kind: 'progress', title: 'We have your request' }
                : event.type === 'request.state_changed'
                  ? STATE_UPDATES[String(event.payload.to)]
                  : BOOKING_UPDATES[event.type];
            if (!known) continue;
            updates.push({
              id: event.id,
              requestId: request.id,
              reference: request.reference,
              ...known,
              detail: event.type === 'booking.confirmed' ? visit : null,
              at: event.occurredAt,
            });
          }
        }
        const calls = await repos.conversations.listAppCalls(id);
        for (const q of await repos.conversations.shopQuestions({ conversationIds: calls.map((c) => c.id) })) {
          if (q.status === 'open') continue;
          updates.push({
            id: q.id,
            requestId: null,
            reference: q.shop,
            kind: q.status === 'answered' ? 'good' : 'closed',
            title: q.status === 'answered' ? `${q.shop} answered` : `We could not reach ${q.shop}`,
            detail:
              q.status === 'answered' ? `You asked: ${q.question}\n${q.answer ?? ''}` : `You asked: ${q.question}`,
            at: q.answeredAt ?? q.createdAt,
          });
        }
        return updates.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, 50);
      });
    },

    async myRequest(ctx: RequestContext, requestId: string) {
      const id = ownId(ctx);
      return uow.run(async (repos) => {
        const r = await repos.requests.find(requestId);
        // Another customer's request looks exactly like one that does not exist.
        if (!r || r.customerId !== id) throw new AppError('NOT_FOUND', 'Request not found');
        const capability = await repos.capabilities.findById(r.capabilityId);
        const booking = await repos.fulfilment.latestBooking(r.id);
        await repos.audit.append(audit(ctx, 'request.viewed_in_app', 'service_request', r.id));
        return {
          id: r.id,
          reference: r.reference,
          category: capability?.category ?? 'service',
          state: r.state,
          closeReason: r.closeReason,
          requirements: r.requirements,
          updatedAt: r.updatedAt,
          booking: booking && {
            state: booking.state,
            start: booking.appointmentStart,
            end: booking.appointmentEnd,
            simulated: booking.simulated,
          },
        };
      });
    },
  };
}
