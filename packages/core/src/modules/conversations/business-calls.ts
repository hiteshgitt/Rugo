import { z } from 'zod';
import type { RequestContext } from '../../shared/actor';
import { AppError } from '../../shared/errors';
import type { SafeMetadata, UnitOfWork } from '../../shared/ports';
import { assertCan } from '../access/permissions';
import type { AiAnswer } from './model';

/** Real calls: between 9:30 and 20:30 India time, when shops and hotels expect calls. */
const OPEN_MINUTES: [number, number] = [9 * 60 + 30, 20 * 60 + 30];
const MAX_TRIES_PER_QUESTION = 2;
const MAX_REAL_CALLS_PER_BUSINESS_PER_DAY = 1;

export const aiAnswerInput = z.strictObject({
  outcome: z.enum(['answered', 'no_answer', 'wants_person', 'do_not_call']),
  answer: z.string().trim().max(500).default(''),
  item: z.string().trim().min(1).max(160).optional(),
  price_inr: z.number().positive().max(10_000_000).optional(),
});

/** What the AI is told about the call: the business, the question, and the customer's area only. */
export interface BusinessCallBrief {
  questionId: string;
  shop: string;
  question: string;
  area: string | null;
}

const istMinutes = (d: Date) => {
  const ist = new Date(d.getTime() + 330 * 60_000);
  return ist.getUTCHours() * 60 + ist.getUTCMinutes();
};

/**
 * Rugo's AI phoning a business with a customer's question (e.g. a hotel's rate tonight). The rules live here, not in
 * the model: only open questions, never a business that opted out, two tries per question, and for real calls only
 * business hours and one call per business a day. The answer waits for staff to confirm before the customer sees it.
 */
export function createBusinessCalls(uow: UnitOfWork, clock: () => Date = () => new Date()) {
  const audit = (
    repos: Parameters<Parameters<UnitOfWork['run']>[0]>[0],
    ctx: RequestContext,
    action: string,
    id: string,
    metadata: SafeMetadata = {},
  ) =>
    repos.audit.append({
      actorType: ctx.actor.type,
      actorId: ctx.actor.id,
      action,
      objectType: 'shop_question',
      objectId: id,
      requestId: ctx.requestId,
      metadata,
    });

  return {
    /**
     * Checks the rules and counts the call. `test`: a staff member plays the business in the browser; the hours and
     * daily limits do not apply and nothing is dialled.
     */
    async start(ctx: RequestContext, questionId: string, test: boolean): Promise<BusinessCallBrief> {
      if (test) assertCan(ctx.actor, 'request:write');
      else if (ctx.actor.type !== 'system') throw new AppError('FORBIDDEN', 'Only Rugo places these calls');
      return uow.run(async (repos) => {
        const q = await repos.conversations.lockShopQuestion(questionId);
        if (!q) throw new AppError('NOT_FOUND', 'Question not found');
        if (q.status !== 'open') throw new AppError('CONFLICT', 'This question is already answered');
        if (await repos.conversations.optedOut(q.placeId))
          throw new AppError('CONFLICT', 'This business asked Rugo not to call again');
        if (!test) {
          const now = clock();
          const minutes = istMinutes(now);
          if (minutes < OPEN_MINUTES[0] || minutes > OPEN_MINUTES[1])
            throw new AppError('CONFLICT', 'Rugo calls businesses between 9:30 and 20:30 only');
          if (q.aiAttempts >= MAX_TRIES_PER_QUESTION)
            throw new AppError('CONFLICT', 'Rugo already tried this business twice; a person will call');
          const today = await repos.conversations.aiCallsToPlace(q.placeId, new Date(now.getTime() - 86_400_000));
          if (today >= MAX_REAL_CALLS_PER_BUSINESS_PER_DAY)
            throw new AppError('RATE_LIMITED', 'Rugo already called this business today');
          await repos.conversations.startAiCall(q.id, now);
        }
        await audit(repos, ctx, test ? 'shop_question.ai_test_started' : 'shop_question.ai_call_started', q.id);
        const area = (await repos.conversations.find(q.conversationId))?.draft.locality;
        return { questionId: q.id, shop: q.shop, question: q.question, area: typeof area === 'string' ? area : null };
      });
    },

    /** Keeps what the AI heard. A business that asks not to be called again is never called by the AI again. */
    async record(ctx: RequestContext, questionId: string, input: unknown, test: boolean): Promise<{ ok: boolean }> {
      const parsed = aiAnswerInput.safeParse(input);
      if (!parsed.success) return { ok: false };
      const { outcome, answer, item, price_inr } = parsed.data;
      if (outcome === 'answered' && answer.length < 2) return { ok: false };
      return uow.run(async (repos) => {
        const q = await repos.conversations.lockShopQuestion(questionId);
        if (!q || q.status !== 'open') return { ok: false };
        const result: AiAnswer = {
          outcome,
          answer,
          item: item ?? null,
          priceInr: price_inr ?? null,
          at: clock().toISOString(),
          test,
        };
        await repos.conversations.saveAiAnswer(q.id, result);
        // A staff member playing the business cannot opt a real business out.
        if (outcome === 'do_not_call' && !test) await repos.conversations.optOut(q.placeId, q.shop);
        await audit(repos, ctx, 'shop_question.ai_answer', q.id, { outcome, test });
        return { ok: true };
      });
    },
  };
}
export type BusinessCalls = ReturnType<typeof createBusinessCalls>;

/** The call's facts for the model. */
export function businessCallContext(brief: BusinessCallBrief): string {
  return [
    `You are calling ${brief.shop.replace(/["<>]/g, '')}.`,
    `The customer's question: "${brief.question.replace(/["<>]/g, '')}"`,
    brief.area ? `The customer is in ${brief.area.replace(/["<>]/g, '')}, Pune.` : '',
    'Ask this question for the customer, as instructed.',
  ]
    .filter(Boolean)
    .join(' ');
}
