import type { RequestContext } from '../../shared/actor';
import { AppError } from '../../shared/errors';
import type { Repositories, UnitOfWork } from '../../shared/ports';
import { isOn } from '../controls/controls';
import { normalizeIndianMobile } from '../identity/phone';
import { draftFields, type Conversation, type HandoffReason } from './model';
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

    /** The model's "hand to a person" tool, or the gateway's own decision. */
    handOff(ctx: RequestContext, id: string, reason: HandoffReason): Promise<{ say: string } | null> {
      return uow.run(async (repos) => {
        const c = await lockActive(repos, id);
        return c ? { say: await handOffIn(repos, ctx, c, reason) } : null;
      });
    },

    /**
     * App callers only (signed in with a verified number): saves the name they gave to their own profile, if the
     * profile has none yet. Never overwrites a name, and never used for phone-line callers.
     */
    rememberCustomerName(ctx: RequestContext, customerId: string, name: string): Promise<boolean> {
      const clean = name
        .replace(/[\p{C}"<>]/gu, '')
        .trim()
        .slice(0, 80);
      if (!clean) return Promise.resolve(false);
      return uow.run(async (repos) => {
        if (!(await repos.customers.lock(customerId))) return false;
        const customer = await repos.customers.findById(customerId);
        if (customer?.status !== 'active' || customer.displayName) return false;
        await repos.customers.update(customerId, { displayName: clean });
        await repos.audit.append({
          actorType: ctx.actor.type,
          actorId: ctx.actor.id,
          action: 'customer.name_from_call',
          objectType: 'customer',
          objectId: customerId,
          requestId: ctx.requestId,
          metadata: {},
        });
        return true;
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
