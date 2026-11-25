import { createHash, randomBytes, randomInt } from 'node:crypto';
import type { z } from 'zod';
import type { RequestContext } from '../../shared/actor';
import { AppError } from '../../shared/errors';
import { runIdempotent } from '../../shared/idempotency';
import type { Repositories, SafeMetadata, UnitOfWork } from '../../shared/ports';
import { assertCan } from '../access/permissions';
import { hasConsent, PROFILE_PURPOSE, type ConsentPurpose } from '../consent/consent';
import { requireIntakeCapacity } from '../controls/controls';
import { currentQuotes } from '../fulfilment/model';
import { releaseBooking } from '../fulfilment/release';
import { providerStatus } from '../discovery/businesses';
import {
  scopeHash,
  type Capability,
  type CreateRequestInput,
  type executionApprovalInput,
  type Requirements,
  type ServiceRequest,
  type transitionInput,
  type updateRequirementsInput,
} from './requests';
import { assertTransition, isEditable, type RequestState } from './state-machine';

const LINK_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const REFERENCE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';

export const newReference = (): string =>
  `RG-${Array.from({ length: 8 }, () => REFERENCE_ALPHABET[randomInt(REFERENCE_ALPHABET.length)]).join('')}`;
export const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');

export async function recordTaskEvent(
  repos: Repositories,
  ctx: RequestContext,
  id: string,
  type: string,
  payload: SafeMetadata = {},
) {
  await repos.requests.addEvent(id, { type, actorType: ctx.actor.type, actorId: ctx.actor.id, payload });
  await repos.audit.append({
    actorType: ctx.actor.type,
    actorId: ctx.actor.id,
    action: type,
    objectType: 'service_request',
    objectId: id,
    requestId: ctx.requestId,
    metadata: payload,
  });
  await repos.outbox.add({ topic: type, payload: { serviceRequestId: id } });
}

export async function lockRequest(repos: Repositories, id: string, version?: number): Promise<ServiceRequest> {
  const request = await repos.requests.lock(id);
  if (!request) throw new AppError('NOT_FOUND', 'Request not found');
  if (version !== undefined && request.version !== version) {
    throw new AppError('VERSION_CONFLICT', 'Someone else changed this request. Reload and try again.');
  }
  return request;
}

/** Locks the customer too, so a concurrent consent withdrawal is either seen here or waits. */
export async function requireConsent(repos: Repositories, customerId: string, purpose: ConsentPurpose) {
  await repos.customers.lock(customerId);
  if (!hasConsent(await repos.consents.list(customerId), purpose)) {
    throw new AppError('CONSENT_REQUIRED', `Customer consent for ${purpose} is required`);
  }
}

export async function enabledCapability(repos: Repositories, id: string): Promise<Capability> {
  const capability = await repos.capabilities.findById(id);
  if (!capability?.enabled) throw new AppError('UNSUPPORTED_REQUEST', 'This service is not currently supported');
  return capability;
}

/** Fails unless the latest approval matches the current scope and fee exactly. */
export async function requireExecutionApproval(repos: Repositories, request: ServiceRequest, capability: Capability) {
  const approval = await repos.requests.latestApproval(request.id);
  if (approval?.scopeHash !== scopeHash(request, capability.executionFeePaise)) {
    throw new AppError('APPROVAL_REQUIRED', 'The customer must approve this exact scope first');
  }
}

function assertInArea(capability: Capability, requirements: Requirements) {
  if (!requirements.pinCode.startsWith(capability.pinPrefix)) {
    throw new AppError('UNSUPPORTED_REQUEST', `Only ${capability.city} PIN codes are supported`);
  }
}

const view = (r: ServiceRequest) => ({ id: r.id, reference: r.reference, state: r.state, version: r.version });

export function createRequestService(uow: UnitOfWork) {
  const mutate = <T>(
    ctx: RequestContext,
    action: string,
    id: string,
    key: string | null,
    request: unknown,
    work: (repos: Repositories) => Promise<T>,
  ) => {
    assertCan(ctx.actor, 'request:write');
    return runIdempotent(uow, { scope: `${action}:${ctx.actor.id}:${id}`, key, request }, work);
  };

  return {
    capabilities(ctx: RequestContext) {
      assertCan(ctx.actor, 'request:read');
      return uow.run((repos) => repos.capabilities.list());
    },

    create(ctx: RequestContext, input: CreateRequestInput, key: string | null) {
      return mutate(ctx, 'request.create', input.customerId, key, input, async (repos) => {
        if ((await repos.customers.findById(input.customerId))?.status !== 'active') {
          throw new AppError('NOT_FOUND', 'Customer not found');
        }
        await requireIntakeCapacity(repos, new Date());
        await requireConsent(repos, input.customerId, PROFILE_PURPOSE);
        const found = await repos.capabilities.findByKey(input.capabilityKey);
        if (!found) throw new AppError('UNSUPPORTED_REQUEST', 'This service is not currently supported');
        const capability = await enabledCapability(repos, found.id);
        assertInArea(capability, input.requirements);
        const request = await repos.requests.insert({
          reference: newReference(),
          customerId: input.customerId,
          capabilityId: capability.id,
          channel: input.channel,
          requirements: input.requirements,
        });
        await recordTaskEvent(repos, ctx, request.id, 'request.created', {
          capability: capability.key,
          channel: input.channel,
        });
        return view(request);
      });
    },

    list(ctx: RequestContext, filter: { open: boolean }) {
      assertCan(ctx.actor, 'request:read');
      return uow.run((repos) => repos.requests.list(filter));
    },

    async get(ctx: RequestContext, id: string) {
      assertCan(ctx.actor, 'request:read');
      return uow.run(async (repos) => {
        const request = await repos.requests.find(id);
        if (!request) throw new AppError('NOT_FOUND', 'Request not found');
        const capability = await repos.capabilities.findById(request.capabilityId);
        const approval = await repos.requests.latestApproval(id);
        const candidates = await repos.businesses.candidates(id);
        await repos.audit.append({
          actorType: ctx.actor.type,
          actorId: ctx.actor.id,
          action: 'request.viewed',
          objectType: 'service_request',
          objectId: id,
          requestId: ctx.requestId,
          metadata: {},
        });
        return {
          request,
          capability,
          consents: await repos.consents.list(request.customerId),
          approvalValid: Boolean(
            capability && approval?.scopeHash === scopeHash(request, capability.executionFeePaise),
          ),
          candidates: candidates.map((c) => ({ ...c, status: providerStatus(c.business, c.attempts) })),
          events: await repos.requests.events(id),
          notes: await repos.requests.notes(id),
        };
      });
    },

    updateRequirements(
      ctx: RequestContext,
      id: string,
      input: z.infer<typeof updateRequirementsInput>,
      key: string | null,
    ) {
      return mutate(ctx, 'request.requirements', id, key, input, async (repos) => {
        const request = await lockRequest(repos, id, input.version);
        if (!isEditable(request.state)) {
          throw new AppError('INVALID_TRANSITION', 'Move the request back to CLARIFYING before editing it');
        }
        assertInArea(await enabledCapability(repos, request.capabilityId), input.requirements);
        const updated = await repos.requests.update(id, { requirements: input.requirements });
        await recordTaskEvent(repos, ctx, id, 'request.requirements_updated', { version: updated.version });
        return view(updated);
      });
    },

    transition(ctx: RequestContext, id: string, input: z.infer<typeof transitionInput>, key: string | null) {
      return mutate(ctx, 'request.transition', id, key, input, async (repos) => {
        const request = await lockRequest(repos, id, input.version);
        const to: RequestState = input.to;
        assertTransition(request.state, to);
        if (to === 'SOURCING') {
          await requireExecutionApproval(repos, request, await enabledCapability(repos, request.capabilityId));
        }
        if (request.state === 'PURCHASE_APPROVED' || request.state === 'FULFILLING') {
          // Leaving these states for another option needs the provider's decline, not a manual move.
          if (to === 'OPTIONS_READY') {
            throw new AppError('INVALID_TRANSITION', 'Record the provider declining or cancelling instead');
          }
          await releaseBooking(repos, ctx, id);
        }
        if (to === 'OPTIONS_READY') {
          const quotes = await repos.fulfilment.quotes(id);
          const scope = scopeHash(request, (await enabledCapability(repos, request.capabilityId)).executionFeePaise);
          if (!currentQuotes(quotes, scope, new Date()).length) {
            throw new AppError('INVALID_TRANSITION', 'Record at least one current quote first');
          }
        }
        const updated = await repos.requests.update(id, { state: to, closeReason: input.reason ?? null });
        await recordTaskEvent(repos, ctx, id, 'request.state_changed', {
          from: request.state,
          to,
          ...(input.reason ? { reason: input.reason } : {}),
        });
        return view(updated);
      });
    },

    /** Records the customer's approval of scope and fee. It approves no purchase or booking. */
    approveExecution(
      ctx: RequestContext,
      id: string,
      input: z.infer<typeof executionApprovalInput>,
      key: string | null,
    ) {
      return mutate(ctx, 'request.approve_execution', id, key, input, async (repos) => {
        const request = await lockRequest(repos, id, input.version);
        assertTransition(request.state, 'EXECUTION_APPROVED');
        const capability = await enabledCapability(repos, request.capabilityId);
        if (capability.executionFeePaise !== 0) {
          throw new AppError('NOT_PERMITTED_BY_POLICY', 'Chargeable execution is not available yet');
        }
        if (input.feePaise !== capability.executionFeePaise) {
          throw new AppError('VERSION_CONFLICT', 'The fee shown to the customer is not the current fee');
        }
        await requireConsent(repos, request.customerId, 'provider_contact');
        const approval = await repos.requests.addApproval(id, {
          scopeHash: scopeHash(request, input.feePaise),
          feePaise: input.feePaise,
          channel: input.channel,
          evidenceRef: input.evidenceRef,
          recordedBy: ctx.actor.id,
        });
        const updated = await repos.requests.update(id, { state: 'EXECUTION_APPROVED' });
        await recordTaskEvent(repos, ctx, id, 'request.execution_approved', {
          approvalId: approval.id,
          feePaise: input.feePaise,
        });
        return view(updated);
      });
    },

    assignToMe(ctx: RequestContext, id: string, input: { version: number }, key: string | null) {
      return mutate(ctx, 'request.assign', id, key, input, async (repos) => {
        await lockRequest(repos, id, input.version);
        const updated = await repos.requests.update(id, { assignedTo: ctx.actor.id });
        await recordTaskEvent(repos, ctx, id, 'request.assigned', { staffId: ctx.actor.id });
        return view(updated);
      });
    },

    addNote(ctx: RequestContext, id: string, input: { body: string }, key: string | null) {
      return mutate(ctx, 'request.note', id, key, input, async (repos) => {
        await lockRequest(repos, id);
        const note = await repos.requests.addNote(id, { body: input.body, authorId: ctx.actor.id });
        await recordTaskEvent(repos, ctx, id, 'request.note_added', { noteId: note.id });
        return note;
      });
    },

    /** Not idempotency-keyed: storing the response would store the token. Repeating replaces the link. */
    async createStatusLink(ctx: RequestContext, id: string, now = new Date()) {
      assertCan(ctx.actor, 'request:write');
      const token = randomBytes(32).toString('base64url');
      const expiresAt = new Date(now.getTime() + LINK_TTL_MS);
      await uow.run(async (repos) => {
        await lockRequest(repos, id);
        await repos.requests.replaceLink({
          requestId: id,
          tokenHash: hashToken(token),
          expiresAt,
          createdBy: ctx.actor.id,
        });
        await recordTaskEvent(repos, ctx, id, 'request.status_link_created');
      });
      return { token, expiresAt };
    },

    /** Customer view. Holds no personal data, because a link can be forwarded. */
    async statusByToken(token: string, now = new Date()) {
      if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
      return uow.run(async (repos) => {
        const link = await repos.requests.findLiveLink(hashToken(token), now);
        const request = link && (await repos.requests.find(link.requestId));
        if (!request) return null;
        const capability = await repos.capabilities.findById(request.capabilityId);
        const booking = await repos.fulfilment.latestBooking(request.id);
        const statuses = (await repos.businesses.candidates(request.id))
          .filter((c) => !c.business.simulated)
          .map((c) => providerStatus(c.business, c.attempts));
        return {
          reference: request.reference,
          category: capability?.category ?? 'service',
          city: capability?.city ?? '',
          state: request.state,
          updatedAt: request.updatedAt,
          booking: booking && {
            state: booking.state,
            simulated: booking.simulated,
            start: booking.appointmentStart,
            end: booking.appointmentEnd,
          },
          found: statuses.length,
          spokenTo: statuses.filter((s) => s === 'contacted').length,
        };
      });
    },
  };
}
export type RequestService = ReturnType<typeof createRequestService>;
