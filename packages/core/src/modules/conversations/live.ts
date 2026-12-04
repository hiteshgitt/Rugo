import type { RequestContext } from '../../shared/actor';
import { AppError } from '../../shared/errors';
import type { Repositories, UnitOfWork } from '../../shared/ports';
import { hasConsent, PROFILE_PURPOSE } from '../consent/consent';
import { isOn } from '../controls/controls';
import { normalizeIndianMobile } from '../identity/phone';
import { draftFields, shopQuestionInput, type CallFound, type Conversation, type HandoffReason } from './model';
import { asksForHuman, asksForSecret, consentAnswer, isUnsafeReply, mentionsDanger, redactSecrets } from './safety';
import { SCRIPT } from './service';

/**
 * Live (speech-to-speech) calls. The model listens and speaks on its own; this module decides what is stored, what
 * the model may change, and when the call must stop. The gateway plays the fixed SCRIPT lines itself, word for word.
 */

const MAX_LIVE_TURNS = 40;
/** What a live model may give as its own reason to hand over. */
export const LIVE_HANDOFF_REASONS = ['complete', 'unsupported', 'uncertain', 'sensitive', 'customer_asked'] as const;
export type LiveHandoffReason = (typeof LIVE_HANDOFF_REASONS)[number];

export type CallerCheck = 'danger' | 'human' | 'secret' | null;
/** Checks caller speech as it arrives, before the model's reply is trusted. Danger wins over everything. */
export function checkCaller(text: string): CallerCheck {
  if (mentionsDanger(text)) return 'danger';
  if (asksForHuman(text)) return 'human';
  if (asksForSecret(text)) return 'secret';
  return null;
}

export type ConsentStep =
  | { next: 'start'; say: string }
  | { next: 'ask_again'; say: string }
  | { next: 'handoff'; say: string; reason: HandoffReason };

export function createLiveConversations(uow: UnitOfWork) {
  const audit = (repos: Repositories, ctx: RequestContext, action: string, id: string, reason?: string) =>
    repos.audit.append({
      actorType: ctx.actor.type,
      actorId: ctx.actor.id,
      action,
      objectType: 'conversation',
      objectId: id,
      requestId: ctx.requestId,
      metadata: reason ? { reason } : {},
    });

  async function lockActive(repos: Repositories, id: string): Promise<Conversation | null> {
    const c = await repos.conversations.lock(id);
    if (!c) throw new AppError('NOT_FOUND', 'Conversation not found');
    return c.state === 'ACTIVE' ? c : null;
  }

  async function handOffIn(repos: Repositories, ctx: RequestContext, c: Conversation, reason: HandoffReason) {
    const say = reason === 'sensitive' ? SCRIPT.danger : SCRIPT.handoff;
    await repos.conversations.update(c.id, { state: 'HANDOFF', handoffReason: reason });
    await audit(repos, ctx, 'conversation.handoff', c.id, reason);
    await repos.outbox.add({ topic: 'conversation.handoff', payload: { conversationId: c.id, reason } });
    if (c.consent === 'given') await repos.conversations.addTurn(c.id, { role: 'agent', text: say });
    return say;
  }

  return {
    /** Null when live calls are switched off: the gateway then plays the handoff line and transfers. */
    start(ctx: RequestContext, provider: string, sessionRef: string): Promise<{ id: string } | null> {
      return uow.run(async (repos) => {
        const c = await repos.conversations.start({ channel: 'phone', provider, sessionRef });
        await audit(repos, ctx, 'conversation.started', c.id);
        if (!(await isOn(repos, 'voice_agent'))) {
          await handOffIn(repos, ctx, c, 'channel_not_automated');
          return null;
        }
        return { id: c.id };
      });
    },

    /**
     * A signed-in app caller. Their account already holds consent to keep what they share (accepted with the privacy
     * notice at sign-up), so the call needs no spoken consent question; `consented` is false when that consent has
     * been withdrawn, and the gateway then falls back to asking.
     */
    startForCustomer(
      ctx: RequestContext,
      provider: string,
      sessionRef: string,
      customerId: string,
      phone: string,
    ): Promise<{ id: string; consented: boolean } | null> {
      return uow.run(async (repos) => {
        const c = await repos.conversations.start({ channel: 'phone', provider, sessionRef });
        await audit(repos, ctx, 'conversation.started', c.id);
        if (!(await isOn(repos, 'voice_agent'))) {
          await handOffIn(repos, ctx, c, 'channel_not_automated');
          return null;
        }
        const customer = await repos.customers.findById(customerId);
        const consented =
          customer?.status === 'active' && hasConsent(await repos.consents.list(customerId), PROFILE_PURPOSE);
        if (consented) {
          await repos.conversations.update(c.id, { consent: 'given', caller: normalizeIndianMobile(phone) });
          await audit(repos, ctx, 'conversation.consent_from_app', c.id);
        }
        return { id: c.id, consented };
      });
    },

    /** The caller's answer to the consent question. Nothing they said is kept unless they agree. */
    consent(ctx: RequestContext, id: string, answer: string, from: string): Promise<ConsentStep> {
      return uow.run(async (repos) => {
        const c = await lockActive(repos, id);
        if (!c) return { next: 'handoff', say: '', reason: 'agent_failed' };
        const check = checkCaller(answer);
        if (check === 'danger')
          return { next: 'handoff', say: await handOffIn(repos, ctx, c, 'sensitive'), reason: 'sensitive' };
        if (check === 'human')
          return { next: 'handoff', say: await handOffIn(repos, ctx, c, 'customer_asked'), reason: 'customer_asked' };
        const result = consentAnswer(answer);
        if (result === 'yes') {
          await repos.conversations.update(id, { consent: 'given', caller: normalizeIndianMobile(from) });
          await audit(repos, ctx, 'conversation.consent_given', id);
          await repos.conversations.addTurn(id, { role: 'agent', text: SCRIPT.start });
          return { next: 'start', say: SCRIPT.start };
        }
        if (result === 'no') {
          await repos.conversations.update(id, { consent: 'declined' });
          return {
            next: 'handoff',
            say: await handOffIn(repos, ctx, c, 'consent_declined'),
            reason: 'consent_declined',
          };
        }
        if (c.consentTries >= 1)
          return { next: 'handoff', say: await handOffIn(repos, ctx, c, 'consent_unclear'), reason: 'consent_unclear' };
        await repos.conversations.update(id, { consentTries: c.consentTries + 1 });
        return { next: 'ask_again', say: SCRIPT.askAgain };
      });
    },

    /** A finished caller utterance. Stored with secrets removed; the check tells the gateway what to do. */
    callerSaid(
      ctx: RequestContext,
      id: string,
      text: string,
    ): Promise<{ check: CallerCheck; say?: string; ended: boolean }> {
      return uow.run(async (repos) => {
        const c = await lockActive(repos, id);
        if (!c || c.consent !== 'given') return { check: null, ended: !c };
        const check = checkCaller(text);
        await repos.conversations.addTurn(id, { role: 'customer', text: redactSecrets(text) });
        const updated = await repos.conversations.update(id, { turnCount: c.turnCount + 1 });
        if (check === 'danger') return { check, say: await handOffIn(repos, ctx, updated, 'sensitive'), ended: true };
        if (check === 'human')
          return { check, say: await handOffIn(repos, ctx, updated, 'customer_asked'), ended: true };
        if (check === 'secret') {
          await repos.conversations.addTurn(id, { role: 'agent', text: SCRIPT.secret });
          return { check, say: SCRIPT.secret, ended: false };
        }
        if (updated.turnCount > MAX_LIVE_TURNS)
          return { check, say: await handOffIn(repos, ctx, updated, 'too_long'), ended: true };
        return { check, ended: false };
      });
    },

    /** What the model said. An unsafe line ends the call: the gateway has already cut its audio. */
    agentSaid(ctx: RequestContext, id: string, text: string): Promise<{ unsafe: boolean; say?: string }> {
      return uow.run(async (repos) => {
        const c = await lockActive(repos, id);
        if (!c || c.consent !== 'given') return { unsafe: false };
        if (isUnsafeReply(text)) return { unsafe: true, say: await handOffIn(repos, ctx, c, 'unsafe_reply') };
        await repos.conversations.addTurn(id, { role: 'agent', text: text.slice(0, 1000) });
        return { unsafe: false };
      });
    },

    /** The model's "record details" tool. Invalid fields are refused and nothing changes. */
    updateDraft(ctx: RequestContext, id: string, fields: unknown): Promise<{ ok: boolean }> {
      return uow.run(async (repos) => {
        const c = await lockActive(repos, id);
        const parsed = draftFields.safeParse(fields);
        if (!c || c.consent !== 'given' || !parsed.success) return { ok: false };
        await repos.conversations.update(id, { draft: { ...c.draft, ...parsed.data } });
        return { ok: true };
      });
    },

    /**
     * The caller asks Rugo to find something out from a business it showed them. Staff call the business and the
     * answer reaches the caller's app. Needs consent to keep what they say; at most 3 a call.
     */
    askShop(
      ctx: RequestContext,
      id: string,
      placeId: string,
      input: unknown,
    ): Promise<{ ok: true } | { ok: false; reason: 'invalid' | 'limit' | 'not_active' }> {
      return uow.run(async (repos) => {
        const c = await lockActive(repos, id);
        if (!c || c.consent !== 'given') return { ok: false, reason: 'not_active' };
        const parsed = shopQuestionInput.safeParse(input);
        if (!parsed.success || !placeId || placeId.length > 300) return { ok: false, reason: 'invalid' };
        if ((await repos.conversations.shopQuestions({ conversationIds: [id] })).length >= 3)
          return { ok: false, reason: 'limit' };
        const q = await repos.conversations.addShopQuestion({
          conversationId: id,
          placeId,
          shop: redactSecrets(parsed.data.shop),
          question: redactSecrets(parsed.data.question),
        });
        await audit(repos, ctx, 'conversation.shop_question', id);
        await repos.outbox.add({
          topic: 'shop_question.created',
          payload: { shopQuestionId: q.id, conversationId: id },
        });
        return { ok: true };
      });
    },

    /** The model's "hand to a person" tool, or the gateway's own decision. */
    handOff(ctx: RequestContext, id: string, reason: HandoffReason): Promise<{ say: string } | null> {
      return uow.run(async (repos) => {
        const c = await lockActive(repos, id);
        return c ? { say: await handOffIn(repos, ctx, c, reason) } : null;
      });
    },

    /**
     * App callers only (signed in with a verified number): saves their name and PIN code to their own profile, each
     * only if the profile has none yet. Never overwrites, and never used for phone-line callers.
     */
    rememberCustomerDetails(
      ctx: RequestContext,
      customerId: string,
      details: { name?: unknown; pinCode?: unknown },
    ): Promise<string[]> {
      const name =
        typeof details.name === 'string'
          ? details.name
              .replace(/[\p{C}"<>]/gu, '')
              .trim()
              .slice(0, 80)
          : '';
      const pinCode =
        typeof details.pinCode === 'string' && /^[1-9]\d{5}$/.test(details.pinCode) ? details.pinCode : '';
      if (!name && !pinCode) return Promise.resolve([]);
      return uow.run(async (repos) => {
        if (!(await repos.customers.lock(customerId))) return [];
        const customer = await repos.customers.findById(customerId);
        if (customer?.status !== 'active') return [];
        const change = {
          ...(name && !customer.displayName ? { displayName: name } : {}),
          ...(pinCode && !customer.pinCode ? { pinCode } : {}),
        };
        const saved = Object.keys(change);
        if (!saved.length) return [];
        await repos.customers.update(customerId, change);
        await repos.audit.append({
          actorType: ctx.actor.type,
          actorId: ctx.actor.id,
          action: 'customer.details_from_call',
          objectType: 'customer',
          objectId: customerId,
          requestId: ctx.requestId,
          metadata: { fields: saved.join(',') },
        });
        return saved;
      });
    },

    /**
     * Keeps what Rugo looked up on the call (the latest of each kind; up to 3 price checks) so the caller can see it
     * again in the app. Only with consent to keep what they share; purged with the rest of the call.
     */
    saveFound<K extends keyof CallFound>(
      id: string,
      kind: K,
      value: NonNullable<CallFound[K]>,
    ): Promise<{ ok: boolean }> {
      return uow.run(async (repos) => {
        const c = await repos.conversations.lock(id);
        if (!c || c.consent !== 'given') return { ok: false };
        const found: CallFound =
          kind === 'prices'
            ? {
                ...c.found,
                prices: [...(c.found.prices ?? []), ...(value as NonNullable<CallFound['prices']>)].slice(-3),
              }
            : { ...c.found, [kind]: value };
        if (JSON.stringify(found).length > 40_000) return { ok: false };
        await repos.conversations.update(id, { found });
        return { ok: true };
      });
    },

    end(ctx: RequestContext, id: string): Promise<void> {
      return uow.run(async (repos) => {
        const c = await repos.conversations.lock(id);
        if (c && c.state !== 'ENDED') {
          await repos.conversations.update(id, { state: 'ENDED' });
          await audit(repos, ctx, 'conversation.ended', id);
        }
      });
    },
  };
}
export type LiveConversations = ReturnType<typeof createLiveConversations>;
