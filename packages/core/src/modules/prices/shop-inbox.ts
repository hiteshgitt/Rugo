import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { AppError } from '../../shared/errors';
import type { UnitOfWork } from '../../shared/ports';
import { hashToken } from '../requests/service';

/** Answers one shop may send in a day: plenty for a real shop, not enough to flood customers. */
const ANSWERS_PER_DAY = 50;

export const shopAnswerFromLinkInput = z.strictObject({
  answer: z.string().trim().min(2).max(1000),
  price: z
    .strictObject({
      item: z.string().trim().min(2).max(160),
      rupees: z.coerce.number().min(1).max(10_000_000),
    })
    .optional(),
});

export const shopLanguageInput = z.strictObject({ language: z.enum(['mr', 'hi', 'en']) });
type Language = z.infer<typeof shopLanguageInput>['language'];

/** What a shop sees: the question and when it was asked. Never who asked. */
export interface InboxQuestion {
  id: string;
  question: string;
  askedAt: Date;
}

/**
 * The shop inbox: a business that joined Rugo answers customer questions about it on its own private page, for free,
 * instead of being phoned. The link is the credential, as for its prices. Its answer reaches the customer at once
 * (it is the shop's own word) and a quoted price goes into the price book. Staff still see the question and can call
 * if the shop is slow.
 */
export function createShopInbox(uow: UnitOfWork, clock: () => Date = () => new Date()) {
  const liveLink = (token: string) =>
    /^[A-Za-z0-9_-]{43}$/.test(token)
      ? uow.run((repos) => repos.prices.liveLink(hashToken(token)))
      : Promise.resolve(null);

  return {
    /** Open questions for the shop behind this link; null for an unknown link. Changes nothing. */
    async questions(token: string): Promise<InboxQuestion[] | null> {
      const link = await liveLink(token);
      if (!link) return null;
      if (!link.placeId) return [];
      const open = await uow.run((repos) => repos.conversations.openQuestionsForPlace(link.placeId ?? ''));
      return open.map((q) => ({ id: q.id, question: q.question, askedAt: q.createdAt }));
    },

    async answer(token: string, questionId: string, input: unknown, requestId: string): Promise<{ id: string }> {
      const { answer, price } = shopAnswerFromLinkInput.parse(input);
      return uow.run(async (repos) => {
        const link = /^[A-Za-z0-9_-]{43}$/.test(token) ? await repos.prices.liveLink(hashToken(token)) : null;
        if (!link) throw new AppError('NOT_FOUND', 'This link is not available');
        const q = await repos.conversations.lockShopQuestion(questionId);
        // Another shop's question looks exactly like one that does not exist.
        if (!q || !link.placeId || q.placeId !== link.placeId) throw new AppError('NOT_FOUND', 'Question not found');
        if (q.status !== 'open') throw new AppError('CONFLICT', 'This question was already answered. Thank you!');
        if (
          !(await repos.limits.take(
            `shop-answer:${link.id}`,
            new Date(clock().getTime() - 86_400_000),
            ANSWERS_PER_DAY,
          ))
        )
          throw new AppError('RATE_LIMITED', 'That is a lot of answers for one day. Thank you!');
        await repos.conversations.answerShopQuestion(q.id, {
          status: 'answered',
          answer,
          answeredBy: null,
          answeredByLink: link.id,
        });
        if (price)
          await repos.prices.add([
            {
              item: price.item,
              pricePaise: Math.round(price.rupees * 100),
              source: 'shop',
              seller: link.shop,
              placeId: link.placeId,
              url: null,
              shopQuestionId: q.id,
              pinCode: link.pinCode,
              note: answer.slice(0, 200),
              recordedBy: null,
              shopLinkId: link.id,
            },
          ]);
        await repos.prices.touchLink(link.id, clock());
        await repos.audit.append({
          actorType: 'system',
          actorId: 'shop-link',
          action: 'shop_question.answered_by_shop',
          objectType: 'shop_question',
          objectId: q.id,
          requestId,
          metadata: { link: link.id, price: Boolean(price) },
        });
        return { id: q.id };
      });
    },

    /** A one-time code the shop sends Rugo's shop bot on Telegram, to get a message when a question arrives. */
    async telegramCode(token: string): Promise<string | null> {
      const link = await liveLink(token);
      if (!link) return null;
      const code = randomBytes(12).toString('base64url');
      await uow.run((repos) => repos.prices.setTelegramCode(link.id, hashToken(code)));
      return code;
    },

    /** The bot received "/start <code>": link that chat to the shop. Returns the shop's name and language, or null. */
    async linkTelegram(code: string, chatId: string): Promise<{ shop: string; language: Language } | null> {
      if (!/^[A-Za-z0-9_-]{16}$/.test(code)) return null;
      const link = await uow.run((repos) => repos.prices.linkTelegram(hashToken(code), chatId));
      return link ? { shop: link.shop, language: link.language } : null;
    },

    /** The shop picks the language of its page and Telegram messages. */
    async setLanguage(token: string, input: unknown): Promise<{ language: Language }> {
      const { language } = shopLanguageInput.parse(input);
      const link = await liveLink(token);
      if (!link) throw new AppError('NOT_FOUND', 'This link is not available');
      await uow.run((repos) => repos.prices.setLanguage(link.id, language));
      return { language };
    },
    unlinkTelegram: (chatId: string) => uow.run((repos) => repos.prices.unlinkTelegram(chatId)),

    /** Questions to tell shops about now. The caller sends, then marks them. */
    pending: () => uow.run((repos) => repos.prices.questionsToNotify()),
    markNotified: (ids: string[]) => uow.run((repos) => repos.prices.markNotified(ids, clock())),
  };
}
export type ShopInbox = ReturnType<typeof createShopInbox>;
