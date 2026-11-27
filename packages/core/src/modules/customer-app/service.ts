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
        return (await repos.conversations.listAppCalls(id))
          .filter((c) => c.startedAt.getTime() >= since)
          .map((c) => ({
            id: c.id,
            startedAt: c.startedAt,
            state: c.state,
            handedOver: c.handoffReason !== null,
            noted: c.draft,
            requestId: c.requestId,
          }));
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
