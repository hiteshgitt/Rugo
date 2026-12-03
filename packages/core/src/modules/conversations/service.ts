import type { RequestContext } from '../../shared/actor';
import { AppError } from '../../shared/errors';
import { runIdempotent } from '../../shared/idempotency';
import type { Repositories, SafeMetadata, UnitOfWork } from '../../shared/ports';
import { hasConsent } from '../consent/consent';
import { isOn } from '../controls/controls';
import { assertCan } from '../access/permissions';
import { normalizeIndianMobile } from '../identity/phone';
import {
  agentOutput,
  channelEvent,
  shopAnswerInput,
  type ChannelProvider,
  type Conversation,
  type HandoffReason,
  type IntakeAgent,
  type Turn,
} from './model';
import {
  asksForHuman,
  asksForSecret,
  consentAnswer,
  isStop,
  isUnsafeReply,
  mentionsDanger,
  redactSecrets,
} from './safety';

/** Draft wording: needs legal review and Marathi/Hindi translation before any real call. */
export const SCRIPT = {
  opening:
    'You are speaking with Rugo’s AI assistant. To help you, Rugo needs to keep what you say and your number. Do you agree? You can also ask for a person.',
  askAgain: 'Sorry, do you agree that Rugo may keep what you say and your number? Please say yes or no.',
  start: 'Thank you. What do you need help with?',
  handoff: 'I will pass this to a person at Rugo. Nothing has been arranged yet.',
  secret: 'Please never share an OTP, PIN or password. I have not kept it. What do you need help with?',
  danger: 'If anyone is in danger, call 112 now. I will pass this to a person at Rugo.',
  stopped: 'You will not get more messages from Rugo.',
} as const;

const MAX_TURNS = 20;
const AGENT_TIMEOUT_MS = 8_000;
export const TRANSCRIPT_RETENTION_DAYS = 30;

export interface ChannelReply {
  say: string;
  then: 'listen' | 'transfer' | 'end';
}
const SILENT: ChannelReply = { say: '', then: 'listen' };

export function createConversationService(
  uow: UnitOfWork,
  agent: IntakeAgent | null,
  agentTimeoutMs = AGENT_TIMEOUT_MS,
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
      objectType: 'conversation',
      objectId,
      requestId: ctx.requestId,
      metadata,
    });

  async function handOff(
    repos: Repositories,
    ctx: RequestContext,
    c: Conversation,
    reason: HandoffReason,
    say: string = SCRIPT.handoff,
  ): Promise<ChannelReply> {
    await repos.conversations.update(c.id, { state: 'HANDOFF', handoffReason: reason });
    await audit(repos, ctx, 'conversation.handoff', c.id, { reason });
    await repos.outbox.add({ topic: 'conversation.handoff', payload: { conversationId: c.id, reason } });
    if (c.consent === 'given') await repos.conversations.addTurn(c.id, { role: 'agent', text: say });
    return { say, then: 'transfer' };
  }

  /** Everything decided without a model. Returns the conversation when the agent should take the turn. */
  async function beforeAgent(
    repos: Repositories,
    ctx: RequestContext,
    provider: string,
    raw: unknown,
  ): Promise<ChannelReply | Conversation> {
    const event = channelEvent.parse(raw);
    if (!(await repos.conversations.claimEvent(provider, event.eventId, event.type))) return SILENT;

    if (event.type === 'started') {
      const c = await repos.conversations.start({ channel: event.channel, provider, sessionRef: event.sessionRef });
      await audit(repos, ctx, 'conversation.started', c.id, { channel: c.channel });
      // Only phone intake is automated: messaging platforms restrict general AI assistants (Phase 0 risk).
      if (c.channel !== 'phone' || !agent || !(await isOn(repos, 'voice_agent')))
        return handOff(repos, ctx, c, 'channel_not_automated');
      return { say: SCRIPT.opening, then: 'listen' };
    }

    const c = await repos.conversations.lockBySession(provider, event.sessionRef);
    // Retryable: events can arrive out of order.
    if (!c) throw new AppError('NOT_FOUND', 'Unknown session');
    if (event.type === 'ended') {
      if (c.state !== 'ENDED') {
        await repos.conversations.update(c.id, { state: 'ENDED' });
        await audit(repos, ctx, 'conversation.ended', c.id);
      }
      return { say: '', then: 'end' };
    }

    const { text } = event;
    if (c.channel !== 'phone' && isStop(text)) {
      await repos.messages.optOut(normalizeIndianMobile(event.from));
      await audit(repos, ctx, 'message.opted_out', c.id, { channel: c.channel });
      return { say: SCRIPT.stopped, then: 'end' };
    }
    if (c.state !== 'ACTIVE') return SILENT;
    if (mentionsDanger(text)) return handOff(repos, ctx, c, 'sensitive', SCRIPT.danger);
    if (!(await isOn(repos, 'voice_agent'))) return handOff(repos, ctx, c, 'channel_not_automated');
    if (asksForHuman(text)) return handOff(repos, ctx, c, 'customer_asked');

    if (c.consent !== 'given') {
      const answer = consentAnswer(text);
      if (answer === 'yes') {
        await repos.conversations.update(c.id, { consent: 'given', caller: normalizeIndianMobile(event.from) });
        await audit(repos, ctx, 'conversation.consent_given', c.id);
        await repos.conversations.addTurn(c.id, { role: 'agent', text: SCRIPT.start });
        return { say: SCRIPT.start, then: 'listen' };
      }
      if (answer === 'no') {
        await repos.conversations.update(c.id, { consent: 'declined' });
        return handOff(repos, ctx, c, 'consent_declined');
      }
      if (c.consentTries >= 1) return handOff(repos, ctx, c, 'consent_unclear');
      await repos.conversations.update(c.id, { consentTries: c.consentTries + 1 });
      return { say: SCRIPT.askAgain, then: 'listen' };
    }

    await repos.conversations.addTurn(c.id, { role: 'customer', text: redactSecrets(text) });
    const updated = await repos.conversations.update(c.id, { turnCount: c.turnCount + 1 });
    if (asksForSecret(text)) {
      await repos.conversations.addTurn(c.id, { role: 'agent', text: SCRIPT.secret });
      return { say: SCRIPT.secret, then: 'listen' };
    }
    if (updated.turnCount > MAX_TURNS) return handOff(repos, ctx, updated, 'too_long');
    return updated;
  }

  async function askAgent(turns: Turn[], c: Conversation) {
    if (!agent) return null;
    const abort = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => {
        abort.abort();
        resolve(null);
      }, agentTimeoutMs);
    });
    try {
      const output = await Promise.race([agent.next({ turns, draft: c.draft, signal: abort.signal }), timeout]);
      const parsed = agentOutput.safeParse(output);
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * For an app call, the signed-in customer who made it. The gateway sets the session ref from the signed call
   * ticket (`<customer id>.<call id>`), so unlike a caller ID this does identify the customer.
   */
  async function appCustomerOf(repos: Repositories, c: Conversation) {
    if (c.provider !== 'app') return null;
    const id = c.sessionRef.split('.')[0] ?? '';
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) return null;
    const customer = await repos.customers.findById(id);
    if (customer?.status !== 'active') return null;
    return {
      id: customer.id,
      displayName: customer.displayName,
      verifiedPhone: customer.contacts.find((x) => x.channel === 'phone' && x.verifiedAt)?.normalized ?? null,
      providerContact: hasConsent(await repos.consents.list(customer.id), 'provider_contact'),
    };
  }

  return {
    async handleEvent(
      ctx: RequestContext,
      provider: ChannelProvider,
      rawBody: string,
      signature: string,
    ): Promise<ChannelReply> {
      if (ctx.actor.type !== 'system') throw new AppError('FORBIDDEN', 'Channel events are system operations');
      const raw = provider.verifyEvent(rawBody, signature);
      if (!raw) throw new AppError('UNAUTHENTICATED', 'Invalid webhook signature');

      const first = await uow.run(async (repos) => {
        const outcome = await beforeAgent(repos, ctx, provider.name, raw);
        return 'say' in outcome
          ? { reply: outcome }
          : { conversation: outcome, turns: await repos.conversations.turns(outcome.id) };
      });
      if ('reply' in first) return first.reply;

      const output = await askAgent(first.turns, first.conversation);
      return uow.run(async (repos) => {
        const c = await repos.conversations.lock(first.conversation.id);
        // The caller spoke again, hung up or was handed over while the agent was thinking.
        if (!c || c.state !== 'ACTIVE' || c.version !== first.conversation.version) return SILENT;
        if (!output) return handOff(repos, ctx, c, 'agent_failed');
        if (output.action === 'handoff')
          return handOff(repos, ctx, c, output.reason, output.reason === 'sensitive' ? SCRIPT.danger : SCRIPT.handoff);
        if (isUnsafeReply(output.text)) return handOff(repos, ctx, c, 'unsafe_reply');
        if (output.action === 'update_draft') {
          await repos.conversations.update(c.id, { draft: { ...c.draft, ...output.fields } });
        }
        await repos.conversations.addTurn(c.id, { role: 'agent', text: output.text });
        return { say: output.text, then: 'listen' };
      });
    },

    list(ctx: RequestContext) {
      assertCan(ctx.actor, 'request:read');
      return uow.run((repos) => repos.conversations.list());
    },

    get(ctx: RequestContext, id: string) {
      assertCan(ctx.actor, 'request:read');
      return uow.run(async (repos) => {
        const conversation = await repos.conversations.find(id);
        if (!conversation) throw new AppError('NOT_FOUND', 'Conversation not found');
        await audit(repos, ctx, 'conversation.viewed', id);
        return {
          conversation,
          turns: await repos.conversations.turns(id),
          appCustomer: await appCustomerOf(repos, conversation),
        };
      });
    },

    /** Takes over. Allowed while the assistant is still talking; its next reply is then dropped. */
    claim(ctx: RequestContext, id: string, key: string | null) {
      assertCan(ctx.actor, 'request:write');
      return runIdempotent(
        uow,
        { scope: `conversation.claim:${ctx.actor.id}:${id}`, key, request: {} },
        async (repos) => {
          const c = await repos.conversations.lock(id);
          if (!c) throw new AppError('NOT_FOUND', 'Conversation not found');
          if (c.assignedTo && c.assignedTo !== ctx.actor.id)
            throw new AppError('CONFLICT', 'Another operator took this conversation');
          await repos.conversations.update(id, {
            assignedTo: ctx.actor.id,
            ...(c.state === 'ACTIVE' ? { state: 'HANDOFF' as const, handoffReason: 'customer_asked' as const } : {}),
          });
          await audit(repos, ctx, 'conversation.claimed', id);
          return { id };
        },
      );
    },

    linkRequest(ctx: RequestContext, id: string, requestId: string, key: string | null) {
      assertCan(ctx.actor, 'request:write');
      return runIdempotent(
        uow,
        { scope: `conversation.link:${ctx.actor.id}:${id}`, key, request: { requestId } },
        async (repos) => {
          const c = await repos.conversations.lock(id);
          if (!c || !(await repos.requests.find(requestId)))
            throw new AppError('NOT_FOUND', 'Conversation or request not found');
          if (c.requestId && c.requestId !== requestId)
            throw new AppError('CONFLICT', 'Already linked to another request');
          await repos.conversations.update(id, { requestId });
          await audit(repos, ctx, 'conversation.linked', id, { serviceRequestId: requestId });
          return { id };
        },
      );
    },

    /** Questions callers asked Rugo to put to a business, open ones first. */
    shopQuestions(ctx: RequestContext, filter: { open?: boolean; conversationId?: string } = {}) {
      assertCan(ctx.actor, 'request:read');
      return uow.run((repos) =>
        repos.conversations.shopQuestions({
          ...(filter.open ? { open: true } : {}),
          ...(filter.conversationId ? { conversationIds: [filter.conversationId] } : {}),
        }),
      );
    },

    /** Staff called the business: records what they said (or that nobody answered) for the caller's app. */
    async answerShopQuestion(ctx: RequestContext, id: string, input: unknown, key: string | null) {
      assertCan(ctx.actor, 'request:write');
      const parsed = shopAnswerInput.safeParse(input);
      if (!parsed.success) throw new AppError('VALIDATION_FAILED', 'Give the answer, or mark the business unreachable');
      const { status, answer } = parsed.data;
      if (status === 'answered' && answer.length < 2)
        throw new AppError('VALIDATION_FAILED', 'Write what the business said');
      return runIdempotent(
        uow,
        { scope: `shop_question.answer:${ctx.actor.id}:${id}`, key, request: parsed.data },
        async (repos) => {
          const q = await repos.conversations.lockShopQuestion(id);
          if (!q) throw new AppError('NOT_FOUND', 'Question not found');
          if (q.status !== 'open') throw new AppError('CONFLICT', 'This question was already answered');
          await repos.conversations.answerShopQuestion(id, {
            status,
            answer: answer || null,
            answeredBy: ctx.actor.id,
          });
          if (status === 'answered' && parsed.data.price) {
            const pin = (await repos.conversations.find(q.conversationId))?.draft.pinCode;
            await repos.prices.add([
              {
                item: parsed.data.price.item,
                pricePaise: Math.round(parsed.data.price.rupees * 100),
                source: 'shop',
                seller: q.shop,
                placeId: q.placeId,
                url: null,
                shopQuestionId: q.id,
                pinCode: typeof pin === 'string' ? pin : null,
                note: answer.slice(0, 200) || null,
                recordedBy: ctx.actor.id,
              },
            ]);
          }
          await audit(repos, ctx, 'conversation.shop_question_answered', q.conversationId, { status });
          return { id };
        },
      );
    },

    purge(now: Date) {
      return uow.run((repos) =>
        repos.conversations.purgeEndedBefore(new Date(now.getTime() - TRANSCRIPT_RETENTION_DAYS * 86_400_000)),
      );
    },
  };
}
export type ConversationService = ReturnType<typeof createConversationService>;
