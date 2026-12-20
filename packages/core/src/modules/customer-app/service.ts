import { z } from 'zod';
import type { RequestContext } from '../../shared/actor';
import { AppError } from '../../shared/errors';
import type { UnitOfWork } from '../../shared/ports';
import { currentConsents } from '../consent/consent';
import { APP_NOTICE_VERSION } from '../app-auth/app-auth';
import { STATE_UPDATES, customerUpdates } from './updates';

/** A new call within this long of the last one is told what that call was about. */
const PREVIOUS_CALL_MS = 20 * 60_000;

/** Consents a customer may give or withdraw in the app. Keeping their details (service delivery) is withdrawn by
 * deleting the account instead. */
export const appConsentInput = z.strictObject({
  purpose: z.enum(['provider_contact', 'messaging']),
  granted: z.boolean(),
});

export const rateAnswerInput = z.strictObject({ rating: z.enum(['helpful', 'wrong']) });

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
          /** A question typed in the app, not a call. */
          typed: c.channel === 'app',
          state: c.state,
          handedOver: c.handoffReason !== null,
          noted: c.draft,
          requestId: c.requestId,
          found: c.found,
          questions: questions
            .filter((q) => q.conversationId === c.id)
            .map((q) => ({
              id: q.id,
              shop: q.shop,
              question: q.question,
              status: q.status,
              answer: q.answer,
              rating: q.rating,
            })),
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

    /**
     * What the customer's previous app call was about, when it started in the last 20 minutes (a call lasts at most
     * 10), so a call that dropped can carry on where it stopped: their last few words and the places Rugo found.
     * Null when there is no such call.
     */
    async previousCall(ctx: RequestContext, now = new Date()): Promise<string | null> {
      const id = ownId(ctx);
      return uow.run(async (repos) => {
        const [last] = await repos.conversations.listAppCalls(id);
        if (!last || now.getTime() - last.startedAt.getTime() > PREVIOUS_CALL_MS) return null;
        const said = (await repos.conversations.turns(last.id))
          .filter((t) => t.role === 'customer')
          .slice(-3)
          .map((t) => t.text.trim().slice(0, 120));
        const places = last.found.places;
        const found = places?.results
          .slice(0, 5)
          .map((p) => (p.address ? `${p.name} (${p.address.slice(0, 80)})` : p.name));
        if (!said.length && !found?.length) return null;
        const minutes = Math.max(1, Math.round((now.getTime() - last.startedAt.getTime()) / 60_000));
        return [
          `Their previous call started ${minutes} minute${minutes === 1 ? '' : 's'} ago and may have dropped.`,
          said.length ? `Their last words on it: ${said.join(' | ')}.` : '',
          found?.length ? `Rugo had searched for ${places!.query} and found: ${found.join('; ')}.` : '',
        ]
          .filter(Boolean)
          .join(' ');
      });
    },

    /** The customer's own updates, newest first, for the app's Updates feed and banner. */
    async myUpdates(ctx: RequestContext) {
      const id = ownId(ctx);
      return uow.run(async (repos) => {
        const customer = await repos.customers.findById(id);
        return customerUpdates(repos, id, customer?.preferredLanguage ?? 'en');
      });
    },

    /**
     * The customer says a business's answer was helpful, or wrong / out of date. Once per answer, only for their own
     * questions. A wrong answer's price leaves the price book, and staff see it flagged. The business is never told
     * who rated it.
     */
    async rateAnswer(
      ctx: RequestContext,
      questionId: string,
      input: unknown,
    ): Promise<{ rating: 'helpful' | 'wrong' }> {
      const id = ownId(ctx);
      const { rating } = rateAnswerInput.parse(input);
      return uow.run(async (repos) => {
        const q = await repos.conversations.lockShopQuestion(questionId);
        const mine = q && (await repos.conversations.listAppCalls(id)).some((c) => c.id === q.conversationId);
        // Another customer's question looks exactly like one that does not exist.
        if (!q || !mine) throw new AppError('NOT_FOUND', 'Answer not found');
        if (q.status !== 'answered') throw new AppError('CONFLICT', 'There is no answer to rate yet');
        if (q.rating) throw new AppError('CONFLICT', 'You already rated this answer');
        await repos.conversations.rateShopQuestion(q.id, rating, new Date());
        await repos.audit.append({
          ...audit(ctx, 'shop_question.rated', 'shop_question', q.id),
          metadata: { rating, byShop: q.answeredByLink !== null },
        });
        return { rating };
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
