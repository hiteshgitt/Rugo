import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { RequestContext } from '../../shared/actor';
import { AppError } from '../../shared/errors';
import type { UnitOfWork } from '../../shared/ports';
import { redactSecrets } from '../conversations/safety';

/** Searches a customer may run in a day (Google Places costs past its free allowance). */
const SEARCHES_PER_DAY = 30;
/** Typed questions a customer may send in a day: each one may mean a phone call for staff. */
const QUESTIONS_PER_DAY = 5;

export const businessSearchInput = z.strictObject({
  query: z.string().trim().min(2).max(120),
  near: z
    .strictObject({ lat: z.number().min(6).max(37), lng: z.number().min(68).max(98) })
    .nullable()
    .optional(),
});
export const typedQuestionInput = z.strictObject({
  placeId: z.string().regex(/^[\w-]{8,300}$/),
  shop: z.string().trim().min(1).max(120),
  /** From the search result: proves the name belongs to the place and to this customer's search. */
  ref: z.string().regex(/^[\w-]{20,64}$/),
  question: z.string().trim().min(3).max(300),
});

export interface FoundBusiness {
  placeId: string;
  name: string;
  address: string | null;
  rating: number | null;
  openNow: boolean | null;
  mapsUrl: string | null;
  distanceKm: number | null;
}

/** Google Places, in the adapters. */
export interface BusinessSearch {
  (query: string, near: { lat: number; lng: number } | null): Promise<FoundBusiness[]>;
}

/**
 * Asking a business by typing, from the app: the customer finds a business and types a question. It then follows
 * the same path as one asked during a call (the business's own page, its Telegram, staff phoning, Rugo's AI), and
 * the answer reaches the app. Stored as a short typed "conversation" so export and account deletion cover it.
 */
export function createTypedQuestions(
  uow: UnitOfWork,
  search: BusinessSearch | null,
  secret: string,
  clock: () => Date = () => new Date(),
) {
  const sign = (customerId: string, placeId: string, name: string) =>
    createHmac('sha256', `typed-question:${secret}`)
      .update(`${customerId}\n${placeId}\n${name}`)
      .digest('base64url')
      .slice(0, 32);
  const ownId = (ctx: RequestContext) => {
    if (ctx.actor.type !== 'customer') throw new AppError('FORBIDDEN', 'Customers only');
    return ctx.actor.id;
  };
  const dayAgo = () => new Date(clock().getTime() - 86_400_000);

  return {
    available: search !== null,

    async findBusinesses(ctx: RequestContext, input: unknown): Promise<(FoundBusiness & { ref: string })[]> {
      const id = ownId(ctx);
      const { query, near } = businessSearchInput.parse(input);
      if (!search) throw new AppError('UNAVAILABLE', 'Business search is not switched on');
      if (!(await uow.run((repos) => repos.limits.take(`business-search:${id}`, dayAgo(), SEARCHES_PER_DAY))))
        throw new AppError('RATE_LIMITED', 'That is a lot of searches for today. Try again tomorrow.');
      let found: FoundBusiness[];
      try {
        found = await search(query, near ?? null);
      } catch {
        throw new AppError('UNAVAILABLE', 'Could not search just now. Try again in a minute.');
      }
      return found.map((b) => ({ ...b, ref: sign(id, b.placeId, b.name) }));
    },

    async ask(ctx: RequestContext, input: unknown): Promise<{ id: string }> {
      const id = ownId(ctx);
      const { placeId, shop, ref, question } = typedQuestionInput.parse(input);
      const expected = Buffer.from(sign(id, placeId, shop));
      const given = Buffer.from(ref);
      if (expected.length !== given.length || !timingSafeEqual(expected, given))
        throw new AppError('VALIDATION_FAILED', 'Search for the business again, then ask');
      return uow.run(async (repos) => {
        const customer = await repos.customers.findById(id);
        const phone = customer?.contacts.find((c) => c.channel === 'phone' && c.verifiedAt)?.normalized;
        if (customer?.status !== 'active' || !phone) throw new AppError('NOT_FOUND', 'Account not found');
        if (!(await repos.limits.take(`typed-question:${id}`, dayAgo(), QUESTIONS_PER_DAY)))
          throw new AppError('RATE_LIMITED', 'You can ask 5 questions a day. Ask again tomorrow.');
        const c = await repos.conversations.start({
          channel: 'app',
          provider: 'app',
          sessionRef: `${id}.${randomUUID()}`,
        });
        // Signed in with a verified number and the privacy notice accepted: no spoken consent needed.
        await repos.conversations.update(c.id, { consent: 'given', caller: phone, state: 'ENDED' });
        const q = await repos.conversations.addShopQuestion({
          conversationId: c.id,
          placeId,
          shop: redactSecrets(shop),
          question: redactSecrets(question),
        });
        await repos.audit.append({
          actorType: 'customer',
          actorId: id,
          action: 'conversation.shop_question',
          objectType: 'conversation',
          objectId: c.id,
          requestId: ctx.requestId,
          metadata: { typed: true },
        });
        await repos.outbox.add({
          topic: 'shop_question.created',
          payload: { shopQuestionId: q.id, conversationId: c.id },
        });
        return { id: q.id };
      });
    },
  };
}
export type TypedQuestions = ReturnType<typeof createTypedQuestions>;
