import type { z } from 'zod';
import type { RequestContext } from '../../shared/actor';
import { AppError } from '../../shared/errors';
import { runIdempotent } from '../../shared/idempotency';
import type { Repositories, SafeMetadata, UnitOfWork } from '../../shared/ports';
import { requireOn } from '../controls/controls';
import { assertCan } from '../access/permissions';
import { normalizeIndianMobile } from '../identity/phone';
import {
  enabledCapability,
  lockRequest,
  recordTaskEvent,
  requireConsent,
  requireExecutionApproval,
} from '../requests/service';
import type {
  contactAttemptInput,
  CreateBusinessInput,
  ProviderDiscovery,
  Source,
  verificationInput,
} from './businesses';

/** `discovery` is null where no external or simulated source is configured; stored businesses still match. */
export function createDiscoveryService(
  uow: UnitOfWork,
  discovery: ProviderDiscovery | null,
  simulationAllowed: boolean,
) {
  const audit = (
    repos: Repositories,
    ctx: RequestContext,
    action: string,
    objectId: string,
    metadata: SafeMetadata = {},
  ) =>
    repos.audit.append({
      actorType: ctx.actor.type,
      actorId: ctx.actor.id,
      action,
      objectType: 'business',
      objectId,
      requestId: ctx.requestId,
      metadata,
    });

  async function usableSource(repos: Repositories, key: string, use: string): Promise<Source> {
    const source = await repos.businesses.findSource(key);
    if (!source?.enabled || !source.permittedUses.includes(use)) {
      throw new AppError('NOT_PERMITTED_BY_POLICY', `The source does not permit: ${use}`);
    }
    return source;
  }

  return {
    listBusinesses(ctx: RequestContext) {
      assertCan(ctx.actor, 'business:read');
      return uow.run((repos) => repos.businesses.search({}));
    },

    createBusiness(ctx: RequestContext, input: CreateBusinessInput, key: string | null) {
      assertCan(ctx.actor, 'business:write');
      const phone = normalizeIndianMobile(input.phone);
      return runIdempotent(uow, { scope: `business.create:${ctx.actor.id}`, key, request: input }, async (repos) => {
        const source = await usableSource(repos, input.sourceKey, 'store');
        if (source.kind === 'simulated')
          throw new AppError('NOT_PERMITTED_BY_POLICY', 'Simulated businesses cannot be added by hand');
        const { id, created } = await repos.businesses.upsert(
          {
            name: input.name,
            category: input.category,
            city: input.city,
            locality: input.locality ?? null,
            phone,
            externalRef: input.externalRef,
            simulated: false,
          },
          source.id,
        );
        if (!created) throw new AppError('CONFLICT', 'This source reference is already recorded');
        await audit(repos, ctx, 'business.created', id, { source: source.key });
        return { id };
      });
    },

    /** Finds candidates. Discovery contacts nobody and confirms nothing. */
    async discover(ctx: RequestContext, requestId: string, key: string | null) {
      assertCan(ctx.actor, 'request:write');
      // The external call happens before the transaction; everything is re-checked inside it.
      const plan = await uow.run(async (repos) => {
        const request = await repos.requests.find(requestId);
        if (!request) throw new AppError('NOT_FOUND', 'Request not found');
        return { request, capability: await enabledCapability(repos, request.capabilityId) };
      });
      const { category, city } = plan.capability;
      const found =
        discovery && plan.request.state === 'SOURCING'
          ? await discovery.search({ category, city, pinCode: plan.request.requirements.pinCode })
          : [];

      return runIdempotent(
        uow,
        { scope: `request.discover:${ctx.actor.id}:${requestId}`, key, request: {} },
        async (repos) => {
          const request = await lockRequest(repos, requestId);
          if (request.state !== 'SOURCING')
            throw new AppError('INVALID_TRANSITION', 'Discovery is available while SOURCING');
          const capability = await enabledCapability(repos, request.capabilityId);
          if (!capability.allowDiscovery)
            throw new AppError('NOT_PERMITTED_BY_POLICY', 'Discovery is not enabled for this service');
          if (discovery && found.length) {
            const source = await usableSource(repos, discovery.sourceKey, 'store');
            if (source.kind === 'simulated' && !simulationAllowed) {
              throw new AppError('NOT_PERMITTED_BY_POLICY', 'Simulation is disabled');
            }
            for (const item of found) {
              await repos.businesses.upsert({ ...item, simulated: source.kind === 'simulated' }, source.id);
            }
          }
          const matches = (await repos.businesses.search({ category, city })).filter(
            (b) =>
              !b.doNotContact &&
              b.source.enabled &&
              b.source.permittedUses.includes('display') &&
              (simulationAllowed || !b.simulated),
          );
          for (const b of matches) await repos.businesses.addCandidate(requestId, b.id);
          const simulated = matches.filter((b) => b.simulated).length;
          await recordTaskEvent(repos, ctx, requestId, 'discovery.completed', { found: matches.length, simulated });
          return { found: matches.length, simulated };
        },
      );
    },

    /** Records what an operator did. The platform itself places no call. */
    recordAttempt(
      ctx: RequestContext,
      requestId: string,
      input: z.infer<typeof contactAttemptInput>,
      key: string | null,
    ) {
      assertCan(ctx.actor, 'request:write');
      return runIdempotent(
        uow,
        { scope: `request.attempt:${ctx.actor.id}:${requestId}`, key, request: input },
        async (repos) => {
          const request = await lockRequest(repos, requestId);
          if (input.purpose === 'cancel_booking') {
            const booking = await repos.fulfilment.latestBooking(requestId);
            if (booking?.state !== 'CANCEL_REQUESTED' || booking.businessId !== input.businessId) {
              throw new AppError('INVALID_TRANSITION', 'There is no booking to cancel with this provider');
            }
          } else {
            await requireOn(repos, 'provider_contact');
            if (!['SOURCING', 'OPTIONS_READY', 'PURCHASE_APPROVED', 'FULFILLING'].includes(request.state)) {
              throw new AppError('INVALID_TRANSITION', 'Contact cannot be recorded in this state');
            }
            const capability = await enabledCapability(repos, request.capabilityId);
            if (!capability.allowContact)
              throw new AppError('NOT_PERMITTED_BY_POLICY', 'Provider contact is not enabled for this service');
            await requireExecutionApproval(repos, request, capability);
            await requireConsent(repos, request.customerId, 'provider_contact');
          }
          const business = await repos.businesses.lock(input.businessId);
          const candidates = await repos.businesses.candidates(requestId);
          if (!business || !candidates.some((c) => c.business.id === input.businessId)) {
            throw new AppError('NOT_FOUND', 'Business is not a candidate for this request');
          }
          if (business.doNotContact)
            throw new AppError('NOT_PERMITTED_BY_POLICY', 'This business asked not to be contacted');
          if (business.simulated && !simulationAllowed)
            throw new AppError('NOT_PERMITTED_BY_POLICY', 'Simulation is disabled');
          await usableSource(repos, business.source.key, 'contact');
          const attempt = await repos.businesses.addAttempt(requestId, {
            ...input,
            simulated: business.simulated,
            staffId: ctx.actor.id,
          });
          if (input.outcome === 'opted_out') await repos.businesses.setDoNotContact(business.id);
          await recordTaskEvent(repos, ctx, requestId, 'provider.contact_attempted', {
            attemptId: attempt.id,
            businessId: business.id,
            outcome: input.outcome,
            simulated: business.simulated,
          });
          return attempt;
        },
      );
    },

    recordVerification(
      ctx: RequestContext,
      businessId: string,
      input: z.infer<typeof verificationInput>,
      key: string | null,
    ) {
      assertCan(ctx.actor, 'business:verify');
      return runIdempotent(
        uow,
        { scope: `business.verify:${ctx.actor.id}:${businessId}`, key, request: input },
        async (repos) => {
          const business = await repos.businesses.lock(businessId);
          if (!business) throw new AppError('NOT_FOUND', 'Business not found');
          if (business.simulated)
            throw new AppError('NOT_PERMITTED_BY_POLICY', 'Simulated businesses cannot be verified');
          if (input.status === 'granted' && !(await repos.businesses.hasRealContact(businessId))) {
            throw new AppError('NOT_PERMITTED_BY_POLICY', 'Trust needs a recorded contact that reached the business');
          }
          const event = await repos.businesses.addVerification(businessId, { ...input, staffId: ctx.actor.id });
          await audit(repos, ctx, `business.verification_${input.status}`, businessId, { level: input.level });
          return event;
        },
      );
    },
  };
}
export type DiscoveryService = ReturnType<typeof createDiscoveryService>;
