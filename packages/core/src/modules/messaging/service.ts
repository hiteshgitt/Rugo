import { randomBytes } from 'node:crypto';
import type { z } from 'zod';
import type { RequestContext } from '../../shared/actor';
import { AppError } from '../../shared/errors';
import { runIdempotent } from '../../shared/idempotency';
import type { Repositories, SafeMetadata, UnitOfWork } from '../../shared/ports';
import { assertCan } from '../access/permissions';
import { isOn } from '../controls/controls';
import { hasConsent } from '../consent/consent';
import { hashToken, lockRequest, recordTaskEvent } from '../requests/service';
import type { RequestState } from '../requests/state-machine';
import type { Message, MessageProvider, MessageTemplate, sendMessageInput, SuppressReason } from './model';

const VERIFY_TTL_MS = 15 * 60 * 1000;
const MAX_PER_DAY = 5;

/** States are described exactly; a message never says more than the record proves. */
const STATUS_TEXT: Record<RequestState, string> = {
  NEW: 'We have your request.',
  CLARIFYING: 'We need a few more details.',
  READY: 'We need your approval before contacting providers.',
  EXECUTION_APPROVED: 'You approved us to contact providers.',
  SOURCING: 'We are looking for providers. Nothing is booked.',
  OPTIONS_READY: 'Options are ready to review. Nothing is booked.',
  PURCHASE_APPROVED: 'You approved an option. The provider has not confirmed yet.',
  FULFILLING: 'The provider confirmed your appointment.',
  COMPLETED: 'You told us the service was completed.',
  CANCELLED: 'Your request was cancelled.',
  FAILED: 'We could not complete your request.',
};

/** Pilot wording, English only. Real sending needs registered templates (DLT, WhatsApp) and translation. */
export function render(
  template: MessageTemplate,
  data: { reference: string; state: RequestState; simulated: boolean; url: string },
): string {
  const prefix = data.simulated ? 'SIMULATED. ' : '';
  if (template === 'contact_verify')
    return `${prefix}Rugo: confirm this number within 15 minutes: ${data.url} Ignore this if it was not you.`;
  return `${prefix}Rugo ${data.reference}: ${STATUS_TEXT[data.state]} Reply STOP to opt out.`;
}

export function createMessagingService(
  uow: UnitOfWork,
  provider: MessageProvider | null,
  appUrl: string,
  clock: () => Date = () => new Date(),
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
      objectType: 'message',
      objectId,
      requestId: ctx.requestId,
      metadata,
    });
  function assertSystem(ctx: RequestContext) {
    if (ctx.actor.type !== 'system') throw new AppError('FORBIDDEN', 'System operation');
  }

  async function blocked(
    repos: Repositories,
    m: Pick<Message, 'customerId' | 'contactId' | 'template'>,
  ): Promise<{ reason: SuppressReason } | { to: string }> {
    if (!(await isOn(repos, 'messaging'))) return { reason: 'switched_off' };
    await repos.customers.lock(m.customerId);
    const contact = (await repos.customers.findById(m.customerId))?.contacts.find((c) => c.id === m.contactId);
    if (!contact) return { reason: 'no_contact' };
    if (!hasConsent(await repos.consents.list(m.customerId), 'messaging')) return { reason: 'no_consent' };
    if (await repos.messages.isOptedOut(contact.normalized)) return { reason: 'opted_out' };
    if (m.template !== 'contact_verify' && !contact.verifiedAt) return { reason: 'not_verified' };
    return { to: contact.normalized };
  }

  return {
    queue(ctx: RequestContext, requestId: string, input: z.infer<typeof sendMessageInput>, key: string | null) {
      assertCan(ctx.actor, 'request:write');
      return runIdempotent(
        uow,
        { scope: `message.queue:${ctx.actor.id}:${requestId}`, key, request: input },
        async (repos) => {
          const request = await lockRequest(repos, requestId);
          const customer = await repos.customers.findById(request.customerId);
          const wanted = input.channel === 'sms' ? 'phone' : 'whatsapp';
          const contact = customer?.contacts.find((c) => c.channel === wanted);
          if (!contact) throw new AppError('NOT_PERMITTED_BY_POLICY', 'The customer has no contact for this channel');
          const check = await blocked(repos, {
            customerId: request.customerId,
            contactId: contact.id,
            template: input.template,
          });
          if ('reason' in check)
            throw new AppError('NOT_PERMITTED_BY_POLICY', `Cannot send: ${check.reason.replaceAll('_', ' ')}`);
          if ((await repos.messages.countSince(contact.id, new Date(clock().getTime() - 86_400_000))) >= MAX_PER_DAY) {
            throw new AppError('NOT_PERMITTED_BY_POLICY', 'Daily message limit reached for this customer');
          }
          const message = await repos.messages.add({
            requestId,
            customerId: request.customerId,
            contactId: contact.id,
            channel: input.channel,
            template: input.template,
          });
          await recordTaskEvent(repos, ctx, requestId, 'message.requested', {
            messageId: message.id,
            template: input.template,
            channel: input.channel,
          });
          await repos.outbox.add({ topic: 'message.queued', payload: { messageId: message.id } });
          return message;
        },
      );
    },

    list(ctx: RequestContext, requestId: string) {
      assertCan(ctx.actor, 'request:read');
      return uow.run((repos) => repos.messages.list(requestId));
    },

    /** Worker step. Permission is checked again here because consent can change after queueing. */
    async dispatch(ctx: RequestContext, messageId: string) {
      assertSystem(ctx);
      const ready = await uow.run(async (repos) => {
        const m = await repos.messages.lock(messageId);
        if (!m || m.state !== 'QUEUED') return null;
        const check = provider ? await blocked(repos, m) : { reason: 'no_provider' as const };
        if ('reason' in check) {
          await repos.messages.update(m.id, { state: 'SUPPRESSED', reason: check.reason });
          await audit(repos, ctx, 'message.suppressed', m.id, { reason: check.reason });
          return null;
        }
        const request = await repos.requests.find(m.requestId);
        if (!request) return null;
        let url = '';
        if (m.template === 'contact_verify') {
          const token = randomBytes(32).toString('base64url');
          await repos.messages.replaceVerification({
            contactId: m.contactId,
            tokenHash: hashToken(token),
            expiresAt: new Date(clock().getTime() + VERIFY_TTL_MS),
          });
          url = new URL(`/v/${token}`, appUrl).toString();
        }
        const simulated = provider?.simulated ?? false;
        return {
          m,
          to: check.to,
          simulated,
          text: render(m.template, { reference: request.reference, state: request.state, simulated, url }),
        };
      });
      if (!ready || !provider) return;
      // A failure throws so the queue retries with the same message id.
      const { providerRef } = await provider.send({
        messageId,
        channel: ready.m.channel,
        to: ready.to,
        text: ready.text,
      });
      await uow.run(async (repos) => {
        const m = await repos.messages.lock(messageId);
        if (m?.state !== 'QUEUED') return;
        await repos.messages.update(messageId, {
          state: 'SENT',
          provider: provider.name,
          providerRef,
          simulated: ready.simulated,
        });
        await audit(repos, ctx, 'message.sent', messageId, { simulated: ready.simulated });
      });
    },

    async handleReceipt(ctx: RequestContext, rawBody: string, signature: string) {
      assertSystem(ctx);
      const receipt = provider?.verifyReceipt(rawBody, signature);
      if (!provider || !receipt) throw new AppError('UNAUTHENTICATED', 'Invalid webhook signature');
      await uow.run(async (repos) => {
        const m = await repos.messages.lockByRef(provider.name, receipt.providerRef);
        if (!m) throw new AppError('NOT_FOUND', 'Unknown message');
        // DELIVERED is final; a late failure notice does not undo it.
        if (m.state !== 'SENT') return;
        await repos.messages.update(m.id, { state: receipt.status === 'delivered' ? 'DELIVERED' : 'FAILED' });
        await audit(repos, ctx, `message.${receipt.status}`, m.id);
      });
    },

    verificationIsLive(token: string) {
      return uow.run((repos) => repos.messages.hasLiveVerification(hashToken(token), clock()));
    },

    /** Pressing the button proves access to the phone that got the link. No code is ever spoken. */
    async confirmContact(token: string, httpRequestId: string) {
      return uow.run(async (repos) => {
        const contactId = await repos.messages.consumeVerification(hashToken(token), clock());
        if (!contactId) throw new AppError('NOT_FOUND', 'This link is not available. Ask Rugo for a new one.');
        const verified = await repos.messages.markVerified(contactId, clock());
        await repos.audit.append({
          actorType: 'customer',
          actorId: contactId,
          action: verified ? 'contact.verified' : 'contact.verification_conflict',
          objectType: 'contact',
          objectId: contactId,
          requestId: httpRequestId,
          metadata: {},
        });
        return { verified };
      });
    },
  };
}
export type MessagingService = ReturnType<typeof createMessagingService>;
