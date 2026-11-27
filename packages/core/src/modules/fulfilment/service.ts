import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { z } from 'zod';
import type { RequestContext } from '../../shared/actor';
import { AppError } from '../../shared/errors';
import { runIdempotent } from '../../shared/idempotency';
import type { Repositories, UnitOfWork } from '../../shared/ports';
import { assertCan, type Permission } from '../access/permissions';
import { requireOn } from '../controls/controls';
import { scopeHash, type ServiceRequest } from '../requests/requests';
import {
  enabledCapability,
  hashToken,
  lockRequest,
  recordTaskEvent,
  requireConsent,
  requireExecutionApproval,
} from '../requests/service';
import { assertTransition, type RequestState } from '../requests/state-machine';
import {
  currentQuotes,
  MAX_LINK_ATTEMPTS,
  quoteHash,
  type Booking,
  type BookingAction,
  type closeoutInput,
  type linkApprovalInput,
  type openCaseInput,
  type purchaseApprovalInput,
  type Quote,
  type QuoteInput,
  type resolveCaseInput,
  type withdrawQuoteInput,
} from './model';

const HOUR = 60 * 60 * 1000;
const QUOTE_EVIDENCE_AGE_MS = 24 * HOUR;
const MAX_QUOTE_LIFE_MS = 30 * 24 * HOUR;
const MAX_APPOINTMENT_AHEAD_MS = 60 * 24 * HOUR;
const APPROVAL_LINK_TTL_MS = 24 * HOUR;
const LINK_UNAVAILABLE = 'This link is not available. Ask Rugo for a new one.';

const view = (r: ServiceRequest) => ({ id: r.id, reference: r.reference, state: r.state, version: r.version });

export function createFulfilmentService(
  uow: UnitOfWork,
  simulationAllowed: boolean,
  clock: () => Date = () => new Date(),
) {
  const mutate = <T>(
    ctx: RequestContext,
    action: string,
    id: string,
    key: string | null,
    request: unknown,
    work: (repos: Repositories) => Promise<T>,
    permission: Permission = 'request:write',
  ) => {
    assertCan(ctx.actor, permission);
    return runIdempotent(uow, { scope: `${action}:${ctx.actor.id}:${id}`, key, request }, work);
  };

  async function moveTo(
    repos: Repositories,
    ctx: RequestContext,
    request: ServiceRequest,
    to: RequestState,
    closeReason: ServiceRequest['closeReason'] = null,
  ) {
    assertTransition(request.state, to);
    const updated = await repos.requests.update(request.id, { state: to, closeReason });
    await recordTaskEvent(repos, ctx, request.id, 'request.state_changed', { from: request.state, to });
    return updated;
  }

  async function assertNoOpenCase(repos: Repositories, requestId: string) {
    if ((await repos.fulfilment.cases(requestId)).some((c) => c.state === 'OPEN')) {
      throw new AppError('NOT_PERMITTED_BY_POLICY', 'Resolve the open support case first');
    }
  }

  async function usableQuotes(repos: Repositories, request: ServiceRequest): Promise<Quote[]> {
    const capability = await enabledCapability(repos, request.capabilityId);
    const candidates = await repos.businesses.candidates(request.id);
    return currentQuotes(
      await repos.fulfilment.quotes(request.id),
      scopeHash(request, capability.executionFeePaise),
      clock(),
    ).filter(
      (q) =>
        (simulationAllowed || !q.simulated) &&
        candidates.some((c) => c.business.id === q.businessId && !c.business.doNotContact),
    );
  }

  /** An operator's recorded contact that reached this business on this request, no earlier than `since`. */
  async function requireAttempt(
    repos: Repositories,
    requestId: string,
    businessId: string,
    attemptId: string,
    since: Date,
    accept: readonly string[] = ['reached'],
    purpose = 'enquiry',
  ) {
    const candidate = (await repos.businesses.candidates(requestId)).find((c) => c.business.id === businessId);
    const attempt = candidate?.attempts.find((a) => a.id === attemptId);
    if (
      !candidate ||
      !attempt ||
      !accept.includes(attempt.outcome) ||
      attempt.purpose !== purpose ||
      attempt.occurredAt < since
    ) {
      throw new AppError('NOT_PERMITTED_BY_POLICY', 'Record a recent contact that reached this provider first');
    }
    if (candidate.business.simulated && !simulationAllowed)
      throw new AppError('NOT_PERMITTED_BY_POLICY', 'Simulation is disabled');
    return { ...attempt, simulated: attempt.simulated || candidate.business.simulated };
  }

  async function approvePurchase(
    repos: Repositories,
    ctx: RequestContext,
    request: ServiceRequest,
    input: { quoteId: string; quoteHash: string; channel: string; evidenceRef: string },
  ) {
    await requireOn(repos, 'purchase_approval');
    assertTransition(request.state, 'PURCHASE_APPROVED');
    await assertNoOpenCase(repos, request.id);
    await requireExecutionApproval(repos, request, await enabledCapability(repos, request.capabilityId));
    await requireConsent(repos, request.customerId, 'provider_contact');
    const quote = (await usableQuotes(repos, request)).find((q) => q.id === input.quoteId);
    if (!quote) throw new AppError('APPROVAL_REQUIRED', 'This quote is no longer current. Review the options again.');
    const hash = quoteHash(quote);
    if (hash !== input.quoteHash) throw new AppError('VERSION_CONFLICT', 'The quote changed. Review it again.');
    const approval = await repos.requests.addApproval(request.id, {
      type: 'purchase',
      quoteId: quote.id,
      scopeHash: hash,
      feePaise: quote.totalPaise,
      channel: input.channel,
      evidenceRef: input.evidenceRef,
      recordedBy: ctx.actor.id,
    });
    const booking = await repos.fulfilment.addBooking({
      requestId: request.id,
      quoteId: quote.id,
      businessId: quote.businessId,
      approvalId: approval.id,
      simulated: quote.simulated,
    });
    await recordTaskEvent(repos, ctx, request.id, 'purchase.approved', {
      approvalId: approval.id,
      quoteId: quote.id,
      totalPaise: quote.totalPaise,
      bookingId: booking.id,
    });
    return moveTo(repos, ctx, request, 'PURCHASE_APPROVED');
  }

  /** Customer-safe list of current quotes. Null when the capability is switched off. */
  async function optionsView(repos: Repositories, request: ServiceRequest) {
    const capability = await repos.capabilities.findById(request.capabilityId);
    if (!capability?.enabled) return null;
    const candidates = await repos.businesses.candidates(request.id);
    const open = request.state === 'OPTIONS_READY';
    return {
      reference: request.reference,
      category: capability.category,
      open,
      options: (open ? await usableQuotes(repos, request) : []).flatMap((q) => {
        const business = candidates.find((c) => c.business.id === q.businessId)?.business;
        if (!business) return [];
        return [
          {
            quoteId: q.id,
            quoteHash: quoteHash(q),
            totalPaise: q.totalPaise,
            taxIncluded: q.taxIncluded,
            includes: q.includes,
            availability: q.availability,
            warranty: q.warranty,
            cancellationTerms: q.cancellationTerms,
            paymentTiming: q.paymentTiming,
            expiresAt: q.expiresAt,
            confirmedAt: q.createdAt,
            simulated: q.simulated,
            businessName: business.name,
            locality: business.locality,
            trust: business.trust,
            sourceName: business.source.name,
          },
        ];
      }),
    };
  }

  const ownerOf = (ctx: RequestContext) => {
    if (ctx.actor.type !== 'customer') throw new AppError('FORBIDDEN', 'Customers only');
    return ctx.actor.id;
  };
  /** Another customer's request looks exactly like one that does not exist. */
  async function ownRequest(repos: Repositories, ctx: RequestContext, id: string, lock = false) {
    const customerId = ownerOf(ctx);
    const request = lock ? await repos.requests.lock(id) : await repos.requests.find(id);
    if (!request || request.customerId !== customerId) throw new AppError('NOT_FOUND', 'Request not found');
    return request;
  }

  function assertWindow(start: Date, end: Date) {
    const now = clock().getTime();
    const valid = start.getTime() > now && end > start && end.getTime() - start.getTime() <= 12 * HOUR;
    if (!valid || start.getTime() > now + MAX_APPOINTMENT_AHEAD_MS) {
      throw new AppError('VALIDATION_FAILED', 'Give a future appointment window of at most 12 hours');
    }
  }

  async function requireBooking(repos: Repositories, requestId: string, states: readonly Booking['state'][]) {
    const booking = await repos.fulfilment.latestBooking(requestId);
    if (!booking || !states.includes(booking.state))
      throw new AppError('INVALID_TRANSITION', 'The booking does not allow this');
    return booking;
  }

  return {
    addQuote(ctx: RequestContext, id: string, input: QuoteInput, key: string | null) {
      return mutate(ctx, 'quote.add', id, key, input, async (repos) => {
        const { version, ...quote } = input;
        const request = await lockRequest(repos, id, version);
        if (request.state !== 'SOURCING' && request.state !== 'OPTIONS_READY') {
          throw new AppError('INVALID_TRANSITION', 'Quotes are recorded while finding providers');
        }
        const capability = await enabledCapability(repos, request.capabilityId);
        await requireExecutionApproval(repos, request, capability);
        const now = clock().getTime();
        if (quote.expiresAt.getTime() <= now || quote.expiresAt.getTime() > now + MAX_QUOTE_LIFE_MS) {
          throw new AppError('VALIDATION_FAILED', 'Quote expiry must be in the future and within 30 days');
        }
        const attempt = await requireAttempt(
          repos,
          id,
          quote.businessId,
          quote.attemptId,
          new Date(now - QUOTE_EVIDENCE_AGE_MS),
        );
        const saved = await repos.fulfilment.addQuote({
          ...quote,
          requestId: id,
          scopeHash: scopeHash(request, capability.executionFeePaise),
          status: 'active',
          simulated: attempt.simulated,
          recordedBy: ctx.actor.id,
        });
        await recordTaskEvent(repos, ctx, id, 'quote.recorded', {
          quoteId: saved.id,
          businessId: saved.businessId,
          totalPaise: saved.totalPaise,
          simulated: saved.simulated,
        });
        return { id: saved.id };
      });
    },

    withdrawQuote(ctx: RequestContext, id: string, input: z.infer<typeof withdrawQuoteInput>, key: string | null) {
      return mutate(ctx, 'quote.withdraw', id, key, input, async (repos) => {
        const request = await lockRequest(repos, id, input.version);
        if (request.state !== 'SOURCING' && request.state !== 'OPTIONS_READY') {
          throw new AppError('INVALID_TRANSITION', 'Quotes cannot be withdrawn now');
        }
        const quotes = await repos.fulfilment.quotes(id);
        const quote = quotes.find((q) => q.id === input.quoteId);
        if (!quote) throw new AppError('NOT_FOUND', 'Quote not found');
        if (quotes.filter((q) => q.businessId === quote.businessId).at(-1)?.id !== quote.id) {
          throw new AppError('VERSION_CONFLICT', 'A newer quote replaced this one');
        }
        const row = await repos.fulfilment.addQuote({ ...quote, status: 'withdrawn', recordedBy: ctx.actor.id });
        await recordTaskEvent(repos, ctx, id, 'quote.withdrawn', { quoteId: quote.id, revisionId: row.id });
        return { id: row.id };
      });
    },

    /** Everything staff need after discovery. */
    async overview(ctx: RequestContext, id: string) {
      assertCan(ctx.actor, 'request:read');
      return uow.run(async (repos) => {
        const request = await repos.requests.find(id);
        if (!request) throw new AppError('NOT_FOUND', 'Request not found');
        const capability = await repos.capabilities.findById(request.capabilityId);
        const current = capability?.enabled ? await usableQuotes(repos, request) : [];
        return {
          quotes: (await repos.fulfilment.quotes(id)).map((q) => ({
            ...q,
            hash: quoteHash(q),
            current: current.some((c) => c.id === q.id),
          })),
          booking: await repos.fulfilment.latestBooking(id),
          cases: await repos.fulfilment.cases(id),
        };
      });
    },

    followUpsDue(ctx: RequestContext) {
      assertCan(ctx.actor, 'request:read');
      return uow.run((repos) => repos.fulfilment.followUpsDue(clock()));
    },

    /** The customer approved by phone or in person; the operator records the evidence. */
    recordPurchaseApproval(
      ctx: RequestContext,
      id: string,
      input: z.infer<typeof purchaseApprovalInput>,
      key: string | null,
    ) {
      return mutate(ctx, 'purchase.approve', id, key, input, async (repos) =>
        view(await approvePurchase(repos, ctx, await lockRequest(repos, id, input.version), input)),
      );
    },

    async createApprovalLink(ctx: RequestContext, id: string) {
      assertCan(ctx.actor, 'request:write');
      const token = randomBytes(32).toString('base64url');
      const expiresAt = new Date(clock().getTime() + APPROVAL_LINK_TTL_MS);
      await uow.run(async (repos) => {
        const request = await lockRequest(repos, id);
        if (request.state !== 'OPTIONS_READY')
          throw new AppError('INVALID_TRANSITION', 'Options are not ready to review');
        await repos.fulfilment.replaceApprovalLink({
          requestId: id,
          tokenHash: hashToken(token),
          expiresAt,
          createdBy: ctx.actor.id,
        });
        await recordTaskEvent(repos, ctx, id, 'request.approval_link_created');
      });
      return { token, expiresAt };
    },

    async optionsByToken(token: string) {
      return uow.run(async (repos) => {
        const link = await repos.fulfilment.lockApprovalLink(hashToken(token), clock());
        const request = link && (await repos.requests.find(link.requestId));
        if (!link || !request || link.failedAttempts >= MAX_LINK_ATTEMPTS) return null;
        const view = await optionsView(repos, request);
        return view && { ...view, approved: link.approvedQuoteId !== null };
      });
    },

    /** The signed-in app customer's own quotes. */
    async optionsForCustomer(ctx: RequestContext, id: string) {
      return uow.run(async (repos) => {
        const request = await ownRequest(repos, ctx, id);
        const view = await optionsView(repos, request);
        if (!view) throw new AppError('NOT_FOUND', 'Request not found');
        // Every purchase approval creates a booking.
        const approved = (await repos.fulfilment.latestBooking(request.id)) !== null;
        return { ...view, approved };
      });
    },

    /** The signed-in app customer approves one of their own quotes. Same checks as every other approval. */
    approveForCustomer(
      ctx: RequestContext,
      id: string,
      input: { quoteId: string; quoteHash: string },
      key: string | null,
    ) {
      const customerId = ownerOf(ctx);
      return runIdempotent(uow, { scope: `app.approve:${customerId}:${id}`, key, request: input }, async (repos) => {
        const request = await ownRequest(repos, ctx, id, true);
        await approvePurchase(repos, ctx, request, {
          quoteId: input.quoteId,
          quoteHash: input.quoteHash,
          channel: 'app',
          evidenceRef: `app:${ctx.requestId}`,
        });
        return { reference: request.reference };
      });
    },

    /**
     * Customer approval through a one-time link plus the last four digits of their number. Repeating the same
     * approval succeeds without acting again. Failed checks are counted in a committed transaction.
     */
    async approveByLink(input: z.infer<typeof linkApprovalInput>, httpRequestId: string) {
      const outcome = await uow.run(async (repos): Promise<{ error: AppError } | { reference: string }> => {
        const link = await repos.fulfilment.lockApprovalLink(hashToken(input.token), clock());
        if (!link || link.failedAttempts >= MAX_LINK_ATTEMPTS)
          return { error: new AppError('NOT_FOUND', LINK_UNAVAILABLE) };
        const request = await lockRequest(repos, link.requestId);
        const customer = await repos.customers.findById(request.customerId);
        const matches = customer?.contacts.some((c) =>
          timingSafeEqual(Buffer.from(c.normalized.slice(-4)), Buffer.from(input.phoneLast4)),
        );
        if (!customer || !matches) {
          await repos.fulfilment.updateApprovalLink(link.id, { failedAttempts: link.failedAttempts + 1 });
          return { error: new AppError('FORBIDDEN', 'Those digits do not match our record') };
        }
        if (link.approvedQuoteId) {
          return link.approvedQuoteId === input.quoteId
            ? { reference: request.reference }
            : { error: new AppError('CONFLICT', 'An option was already approved with this link') };
        }
        const ctx: RequestContext = { actor: { type: 'customer', id: customer.id }, requestId: httpRequestId };
        await approvePurchase(repos, ctx, request, {
          quoteId: input.quoteId,
          quoteHash: input.quoteHash,
          channel: 'web',
          evidenceRef: `link:${link.id}`,
        });
        await repos.fulfilment.updateApprovalLink(link.id, { approvedQuoteId: input.quoteId });
        return { reference: request.reference };
      });
      if ('error' in outcome) throw outcome.error;
      return outcome;
    },

    bookingAction(ctx: RequestContext, id: string, input: BookingAction, key: string | null) {
      return mutate(ctx, 'booking.action', id, key, input, async (repos) => {
        const request = await lockRequest(repos, id, input.version);
        const note = async (booking: Booking, type: string, ref: string | null = null) => {
          await repos.fulfilment.addBookingEvent(booking.id, {
            type,
            actorId: ctx.actor.id,
            attemptId: input.attemptId,
            evidenceRef: ref,
          });
          await recordTaskEvent(repos, ctx, id, `booking.${type.toLowerCase()}`, {
            bookingId: booking.id,
            simulated: booking.simulated,
          });
        };

        if (input.action === 'confirm') {
          const booking = await requireBooking(repos, id, ['PENDING']);
          await assertNoOpenCase(repos, id);
          await requireExecutionApproval(repos, request, await enabledCapability(repos, request.capabilityId));
          await requireConsent(repos, request.customerId, 'provider_contact');
          if (input.customerDetailsShared) await requireConsent(repos, request.customerId, 'share_with_provider');
          await requireAttempt(repos, id, booking.businessId, input.attemptId, booking.createdAt);
          const quote = (await repos.fulfilment.quotes(id)).find((q) => q.id === booking.quoteId);
          if (quote?.totalPaise !== input.confirmedTotalPaise) {
            throw new AppError(
              'APPROVAL_REQUIRED',
              'The provider changed the price. Record a decline, a new quote and a new approval.',
            );
          }
          assertWindow(input.appointmentStart, input.appointmentEnd);
          await repos.fulfilment.updateBooking(booking.id, {
            state: 'CONFIRMED',
            appointmentStart: input.appointmentStart,
            appointmentEnd: input.appointmentEnd,
          });
          await note(booking, 'CONFIRMED', `role:${input.confirmerRole}`);
          return view(await moveTo(repos, ctx, request, 'FULFILLING'));
        }

        if (input.action === 'decline') {
          const booking = await requireBooking(repos, id, ['PENDING', 'CONFIRMED']);
          await requireAttempt(repos, id, booking.businessId, input.attemptId, booking.createdAt, [
            'reached',
            'refused',
            'opted_out',
          ]);
          await repos.fulfilment.updateBooking(booking.id, { state: 'DECLINED' });
          const latest = (await repos.fulfilment.quotes(id)).filter((q) => q.businessId === booking.businessId).at(-1);
          if (latest?.status === 'active') {
            await repos.fulfilment.addQuote({ ...latest, status: 'withdrawn', recordedBy: ctx.actor.id });
          }
          await note(booking, 'DECLINED');
          return view(await moveTo(repos, ctx, request, 'OPTIONS_READY'));
        }

        if (input.action === 'reschedule') {
          const booking = await requireBooking(repos, id, ['CONFIRMED']);
          await requireAttempt(repos, id, booking.businessId, input.attemptId, booking.createdAt);
          assertWindow(input.appointmentStart, input.appointmentEnd);
          await repos.fulfilment.updateBooking(booking.id, {
            appointmentStart: input.appointmentStart,
            appointmentEnd: input.appointmentEnd,
          });
          await note(booking, 'RESCHEDULED', input.customerAgreedRef);
          return view(await repos.requests.update(id, {}));
        }

        const booking = await requireBooking(repos, id, ['CANCEL_REQUESTED']);
        await requireAttempt(
          repos,
          id,
          booking.businessId,
          input.attemptId,
          booking.createdAt,
          ['reached', 'refused'],
          'cancel_booking',
        );
        await repos.fulfilment.updateBooking(booking.id, { state: 'CANCELLED' });
        await note(booking, 'CANCELLED');
        return view(await repos.requests.update(id, {}));
      });
    },

    closeOut(ctx: RequestContext, id: string, input: z.infer<typeof closeoutInput>, key: string | null) {
      return mutate(ctx, 'request.closeout', id, key, input, async (repos) => {
        const request = await lockRequest(repos, id, input.version);
        const booking = await requireBooking(repos, id, ['CONFIRMED']);
        await assertNoOpenCase(repos, id);
        if (!booking.appointmentStart || booking.appointmentStart > clock()) {
          throw new AppError('INVALID_TRANSITION', 'The appointment has not started yet');
        }
        const done = input.outcome === 'completed';
        const state = done ? 'COMPLETED' : 'NOT_DELIVERED';
        await repos.fulfilment.updateBooking(booking.id, { state });
        await repos.fulfilment.addBookingEvent(booking.id, {
          type: state,
          actorId: ctx.actor.id,
          attemptId: null,
          evidenceRef: input.customerEvidenceRef,
        });
        if (input.rating || input.comment) {
          await repos.fulfilment.addFeedback({
            requestId: id,
            rating: input.rating ?? null,
            comment: input.comment ?? null,
          });
        }
        return view(
          await moveTo(repos, ctx, request, done ? 'COMPLETED' : 'FAILED', done ? null : 'service_not_delivered'),
        );
      });
    },

    openCase(ctx: RequestContext, id: string, input: z.infer<typeof openCaseInput>, key: string | null) {
      return mutate(ctx, 'case.open', id, key, input, async (repos) => {
        await lockRequest(repos, id);
        const opened = await repos.fulfilment.addCase({ requestId: id, ...input, openedBy: ctx.actor.id });
        await recordTaskEvent(repos, ctx, id, 'case.opened', { caseId: opened.id, category: input.category });
        return opened;
      });
    },

    resolveCase(ctx: RequestContext, caseId: string, input: z.infer<typeof resolveCaseInput>, key: string | null) {
      return mutate(
        ctx,
        'case.resolve',
        caseId,
        key,
        input,
        async (repos) => {
          const found = await repos.fulfilment.findCase(caseId);
          if (!found) throw new AppError('NOT_FOUND', 'Case not found');
          await lockRequest(repos, found.requestId);
          if ((await repos.fulfilment.findCase(caseId))?.state !== 'OPEN')
            throw new AppError('CONFLICT', 'Case is already resolved');
          await repos.fulfilment.resolveCase(caseId, input.resolution, ctx.actor.id);
          await recordTaskEvent(repos, ctx, found.requestId, 'case.resolved', { caseId });
          return { id: caseId };
        },
        'case:resolve',
      );
    },
  };
}
export type FulfilmentService = ReturnType<typeof createFulfilmentService>;
